/**
 * 約會地圖 Date Planner — 完整後端 (Cloudflare Worker v2.3 — 0ms 記憶體快取 + 併發去重 + Quick-Add 版)
 * 支援端點：
 * 1. GET  /ping      — 連線與功能健康檢查
 * 2. GET  /expand    — 既有短網址展開（含提早煞車優化，維持相容）
 * 3. GET  /hours     — 既有營業時間與微卡片查詢（維持相容）
 * 4. GET  /resolve   — 統一高穩定解析（0ms LRU 記憶體快取、併發合併、限流煞車、Server-Timing、Places 錯誤透傳）
 * 5. POST /quick-add — 手機快捷分享靜默收店（平行起跑 + 背景寫入 Firebase RTDB + 10 秒防重複鎖）
 */

import {
  push_handleSubscribe,
  push_handleNotify,
  push_dispatchToPartner
} from './push.js';

// =========================================================================
// 全域常數與 0ms 記憶體快取層
// =========================================================================

const MEM_CACHE = new Map();
const MEM_CACHE_MAX = 80;
const MEM_CACHE_TTL_MS = 15 * 60 * 1000;

// 併發請求合併表（同時間連點同一個連結只打一次外部請求）
const IN_FLIGHT_RESOLVE = new Map();

// 背景寫入空窗期防重複鎖（防止 ctx.waitUntil 尚未寫完時連點造成重複入庫）
const RECENT_ADDED_CACHE = new Map();
const RECENT_ADDED_TTL_MS = 10 * 1000;

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.6,en;q=0.5',
  'Cookie': 'SOCS=CAESHAgBEhJnd3NfMjAyNDA1MjAtMF9SQzIaAnpoIAEaBgiA_LyaBg; CONSENT=YES+cb.20240520-0-RC2.zh-TW+FX+111'
};

const SHORTLINK_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9'
};

const PREVIEW_BOT_HEADERS = {
  'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9'
};

const APPLE_WEB_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.6,en;q=0.5'
};

const APPLE_MEANINGLESS_TITLE_RE = /^(?:標記的位置|已標記的位置|已放置的圖釘|放置的圖釘|目前位置|我的位置|Dropped\s+Pin|Marked\s+Location|Current\s+Location|My\s+Location|Apple\s*(?:地圖|Maps)|Maps)$/i;

const CN_DAY_MAP = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
const EN_DAY_MAP = {
  sunday: 0, sun: 0, su: 0, monday: 1, mon: 1, mo: 1, tuesday: 2, tue: 2, tu: 2,
  wednesday: 3, wed: 3, we: 3, thursday: 4, thu: 4, th: 4, friday: 5, fri: 5, fr: 5,
  saturday: 6, sat: 6, sa: 6
};

const PRICE_LEVEL_MAP = {
  PRICE_LEVEL_FREE: '免費',
  PRICE_LEVEL_INEXPENSIVE: '$',
  PRICE_LEVEL_MODERATE: '$$',
  PRICE_LEVEL_EXPENSIVE: '$$$',
  PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
  0: '免費', 1: '$', 2: '$$', 3: '$$$', 4: '$$$$'
};

const DEFAULT_FIREBASE_DB_URL = 'https://date-routing-default-rtdb.firebaseio.com';

const RV_PLACES_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.regularOpeningHours',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.nationalPhoneNumber',
  'places.primaryTypeDisplayName'
].join(',');

const RV_PLACE_DETAIL_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'regularOpeningHours',
  'rating',
  'userRatingCount',
  'priceLevel',
  'nationalPhoneNumber',
  'primaryTypeDisplayName'
].join(',');

function memCacheGet(key) {
  const hit = MEM_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    MEM_CACHE.delete(key);
    return null;
  }
  // LRU 刷新：命中後移至最新位置
  MEM_CACHE.delete(key);
  MEM_CACHE.set(key, hit);
  return structuredClone(hit.val);
}

function memCacheSet(key, val, ttlMs = MEM_CACHE_TTL_MS) {
  if (MEM_CACHE.has(key)) MEM_CACHE.delete(key);
  if (MEM_CACHE.size >= MEM_CACHE_MAX) {
    const oldestKey = MEM_CACHE.keys().next().value;
    if (oldestKey !== undefined) MEM_CACHE.delete(oldestKey);
  }
  MEM_CACHE.set(key, { val: structuredClone(val), exp: Date.now() + ttlMs });
}

function recentAddedCheck(roomId, placeId, normName) {
  const now = Date.now();
  for (const [k, v] of RECENT_ADDED_CACHE.entries()) {
    if (now > v.exp) RECENT_ADDED_CACHE.delete(k);
  }
  const keys = [];
  if (placeId) keys.push(`${roomId}:pid:${placeId}`);
  if (normName) keys.push(`${roomId}:name:${normName}`);
  for (const k of keys) {
    const hit = RECENT_ADDED_CACHE.get(k);
    if (hit && now <= hit.exp) return hit.spotName;
  }
  return '';
}

function recentAddedMark(roomId, placeId, normName, spotName) {
  const exp = Date.now() + RECENT_ADDED_TTL_MS;
  if (placeId) RECENT_ADDED_CACHE.set(`${roomId}:pid:${placeId}`, { spotName, exp });
  if (normName) RECENT_ADDED_CACHE.set(`${roomId}:name:${normName}`, { spotName, exp });
}

// =========================================================================
// CORS 與主路由進入點
// =========================================================================

function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return true;
  if (origin === 'https://dp-c7a.pages.dev') return true;
  if (/^https:\/\/[a-z0-9-]+\.dp-c7a\.pages\.dev$/i.test(origin)) return true;
  if (origin === 'https://dating-f56.pages.dev' || origin === 'https://date-66r.pages.dev') return true;
  if (/^https:\/\/[a-z0-9-]+\.(?:dating-f56|date-66r)\.pages\.dev$/i.test(origin)) return true;
  if (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return true;
  return false;
}

function buildCorsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': (origin && origin !== 'null') ? origin : '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Quick-Key',
    'Access-Control-Expose-Headers': 'Server-Timing',
    'Content-Type': 'application/json; charset=utf-8',
    'Vary': 'Origin'
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (!isAllowedOrigin(origin)) {
      return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }

    const corsHeaders = buildCorsHeaders(origin);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const reply = (obj, status = 200, extraHeaders = null) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: extraHeaders ? { ...corsHeaders, ...extraHeaders } : corsHeaders
      });

    const reqUrl = new URL(request.url);
    const path = reqUrl.pathname.replace(/\/+$/, '') || '/';

    try {
      if (path === '/' || path === '/ping') {
        return reply({
          ok: true,
          service: 'date-planner-worker',
          version: '2.6-quick-import-inbox',
          cacheMode: 'memory',
          memCacheSize: MEM_CACHE.size,
          hasPlacesKey: Boolean(env && env.GOOGLE_PLACES_API_KEY),
          hasQuickAddSecret: Boolean(env && env.QUICK_ADD_SECRET),
          hasFirebaseUrl: Boolean(env && env.FIREBASE_DB_URL),
          hasVapidKeys: Boolean(env && env.VAPID_PRIVATE_JWK && env.VAPID_PUBLIC_KEY),
          providers: ['google-maps', 'apple-maps'],
          originProtection: true
        });
      }

      if (path === '/expand') {
        const target = (reqUrl.searchParams.get('url') || '').trim();
        if (!/^https?:\/\//i.test(target)) {
          return reply({ ok: false, error: '無效的網址' }, 400);
        }
        return reply(await handleExpandUrl(target));
      }

      if (path === '/hours') {
        const name = (reqUrl.searchParams.get('name') || '').trim();
        const coords = (reqUrl.searchParams.get('coords') || '').trim();
        const ftid = (reqUrl.searchParams.get('ftid') || '').trim();
        const spotUrl = (reqUrl.searchParams.get('url') || '').trim();
        return reply(await handleHoursLookup({ name, coords, ftid, spotUrl }, env));
      }

      if (path === '/resolve') {
        const q = (reqUrl.searchParams.get('q') || reqUrl.searchParams.get('url') || '').trim();
        const nocache = reqUrl.searchParams.get('nocache') === '1';
        if (!q) {
          return reply({ ok: false, status: 'FAILED', errorCode: 'EMPTY_INPUT', error: '請提供網址或地點名稱' }, 400);
        }
        const timingMetrics = [];
        const result = await rv_handleResolve(q, env, { nocache, ctx, timingMetrics });
        const extraHeaders = timingMetrics.length > 0
          ? { 'Server-Timing': timingMetrics.join(', ') }
          : null;
        return reply(result, 200, extraHeaders);
      }

      if (path === '/quick-add') {
        if (request.method !== 'POST') {
          return reply({ ok: false, error: '請使用 POST 請求' }, 405);
        }
        return await qa_handleQuickAdd(request, env, ctx, reqUrl, corsHeaders);
      }

      if (path === '/push/subscribe' || path === '/push/notify') {
        if (request.method !== 'POST') {
          return reply({ ok: false, error: '請使用 POST 請求' }, 405);
        }
        const quickKey = (request.headers.get('X-Quick-Key') || '').trim();
        const hasValidKey = Boolean(env && env.QUICK_ADD_SECRET && quickKey && quickKey === String(env.QUICK_ADD_SECRET).trim());
        const hasBrowserOrigin = Boolean(origin && origin !== 'null' && isAllowedOrigin(origin));
        if (!hasBrowserOrigin && !hasValidKey) {
          return reply({ ok: false, error: 'Forbidden push origin' }, 403);
        }
        if (path === '/push/subscribe') {
          return await push_handleSubscribe(request, env, qa_buildFirebaseUrl, fetchWithTimeout, reply);
        }
        return await push_handleNotify(request, env, ctx, qa_buildFirebaseUrl, fetchWithTimeout, reply);
      }

      return reply({ ok: false, error: 'Not Found' }, 404);
    } catch (err) {
      return reply({ ok: false, error: String((err && err.message) || err) }, 500);
    }
  }
};

// =========================================================================
// POST /quick-add — 手機快捷分享靜默收店引擎
// =========================================================================

function qa_inferCategory(categoryHint, name) {
  const src = `${categoryHint || ''} ${name || ''}`.toLowerCase();
  if (/咖啡|甜點|甜品|蛋糕|烘焙|糕點|麵包|鬆餅|冰品|冰淇淋|豆花|茶飲|飲料|手搖|cafe|coffee|bakery|dessert|tea/.test(src)) {
    return '咖啡甜點';
  }
  if (/餐廳|美食|小吃|拉麵|火鍋|燒肉|牛排|牛肉湯|早午餐|早餐|居酒屋|餐酒|酒吧|夜市|便當|麵館|壽司|韓式|泰式|義式|restaurant|food|bar|ramen|bistro/.test(src)) {
    return '美食餐廳';
  }
  if (/公園|步道|散步|老街|商圈|市場|市集|百貨|商場|書店|選物|購物|park|mall|market|shopping|plaza/.test(src)) {
    return '逛街散步';
  }
  if (/博物館|美術館|展覽|藝文|古蹟|景點|觀景|海灘|溫泉|農場|動物園|水族館|電影院|遊樂|museum|gallery|attraction|viewpoint|cinema/.test(src)) {
    return '景點玩樂';
  }
  return '其他地點';
}

function qa_normalizeNameForDup(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[\s\-_·•|｜()（）「」『』【】,.，。]/g, '');
}

function qa_buildFirebaseUrl(env, path) {
  const base = ((env && env.FIREBASE_DB_URL) || DEFAULT_FIREBASE_DB_URL).replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const auth = env && env.FIREBASE_AUTH_TOKEN ? `?auth=${encodeURIComponent(env.FIREBASE_AUTH_TOKEN)}` : '';
  return `${base}${cleanPath}${auth}`;
}

async function qa_parseIncomingBody(request) {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  const rawBody = await request.text();
  if (!rawBody || !rawBody.trim()) return {};

  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (e) {}
  }

  if (contentType.includes('application/x-www-form-urlencoded') || (!contentType.includes('json') && /(?:^|&)text=|(?:^|&)url=/.test(rawBody))) {
    const params = new URLSearchParams(rawBody);
    const out = {};
    for (const [k, v] of params.entries()) out[k] = v;
    if (Object.keys(out).length > 0) return out;
  }

  return { text: rawBody.trim() };
}

async function qa_handleQuickAdd(request, env, ctx, reqUrl, corsHeaders) {
  const startTs = Date.now();
  const isTextFormat = reqUrl.searchParams.get('format') === 'text';

  const send = (obj, status = 200) => {
    if (isTextFormat) {
      return new Response(obj.message || obj.error || '完成', {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Quick-Status': String(status)
        }
      });
    }
    return new Response(JSON.stringify({ ...obj, timingMs: Date.now() - startTs }), {
      status,
      headers: corsHeaders
    });
  };

  // 1. 驗證密鑰
  const expectedSecret = (env && env.QUICK_ADD_SECRET) ? String(env.QUICK_ADD_SECRET).trim() : '';
  if (!expectedSecret) {
    return send({
      ok: false,
      error: '🔧 捷徑設定有點小狀況，跟我說一聲幫妳調一下！',
      debugError: 'MISSING_QUICK_ADD_SECRET'
    }, 500);
  }

  const body = await qa_parseIncomingBody(request);
  const providedKey = (
    request.headers.get('X-Quick-Key') ||
    body.key ||
    reqUrl.searchParams.get('key') ||
    ''
  ).trim();

  if (!providedKey || providedKey !== expectedSecret) {
    return send({
      ok: false,
      error: '🔧 捷徑驗證沒過，跟我說一聲幫妳重新設定喔！',
      debugError: 'INVALID_QUICK_KEY'
    }, 401);
  }

  // 2. 取得分享內容與使用者
  const rawInput = String(body.text || body.url || body.q || reqUrl.searchParams.get('text') || '').trim();
  const user = String(body.user || reqUrl.searchParams.get('user') || '鋐').trim() || '鋐';
  const requestedRoom = String(body.room || reqUrl.searchParams.get('room') || '').trim();
  const mode = String(body.mode || reqUrl.searchParams.get('mode') || 'inbox').trim().toLowerCase();

  if (!rawInput) {
    return send({
      ok: false,
      error: '🤔 沒讀到地點資訊，請再按一次分享試試看',
      debugError: 'EMPTY_SHARED_TEXT'
    }, 400);
  }

  // 3. 平行起跑：一邊走 0ms 記憶體快取解析地點，一邊讀 Firebase 房號與既有站點
  const timingMetrics = [];

  const resolveTask = (async () => {
    let res = await rv_handleResolve(rawInput, env, { ctx, timingMetrics });
    if ((!res || !res.ok) && (!res || res.errorCode !== 'RATE_LIMITED')) {
      await new Promise(r => setTimeout(r, 500));
      res = await rv_handleResolve(rawInput, env, { ctx, timingMetrics, nocache: true });
    }
    return res;
  })();

  const firebaseTask = (async () => {
    let rId = requestedRoom;
    let rName = requestedRoom || '約會行程';

    if (!rId) {
      const metaRes = await fetchWithTimeout(qa_buildFirebaseUrl(env, '/appMeta/activeRoom.json'), { method: 'GET' }, 4500);
      if (!metaRes.ok) {
        return {
          ok: false,
          status: 502,
          error: '☁️ 網路稍微卡住了，等一下再試試看喔',
          debugError: `FIREBASE_META_HTTP_${metaRes.status}`
        };
      }
      const activeMeta = await metaRes.json();
      if (!activeMeta || !activeMeta.roomId) {
        return {
          ok: false,
          status: 400,
          error: '📍 先打開「約會地圖」點進要存的行程，再回來分享就可以囉！',
          debugError: 'MISSING_ACTIVE_ROOM'
        };
      }
      rId = String(activeMeta.roomId).trim();
      rName = String(activeMeta.roomName || rId).trim();
    }

    const spotsRes = await fetchWithTimeout(qa_buildFirebaseUrl(env, `/rooms/${encodeURIComponent(rId)}/spots.json`), { method: 'GET' }, 4500);
    if (!spotsRes.ok) {
      return {
        ok: false,
        status: 502,
        error: '☁️ 網路稍微卡住了，等一下再試試看喔',
        debugError: `FIREBASE_SPOTS_HTTP_${spotsRes.status}`
      };
    }
    const existingData = await spotsRes.json();
    const existingSpots = existingData
      ? (Array.isArray(existingData) ? existingData : Object.values(existingData)).filter(Boolean)
      : [];

    return { ok: true, roomId: rId, roomName: rName, existingSpots };
  })();

  const [resolved, fb] = await Promise.all([resolveTask, firebaseTask]);

  if (!resolved || !resolved.ok) {
    const isRateLimited = resolved && resolved.errorCode === 'RATE_LIMITED';
    return send({
      ok: false,
      status: isRateLimited ? 'RATE_LIMITED' : 'FAILED',
      error: isRateLimited
        ? '🐢 傳太快囉，稍微等 30 秒再收這家吧！'
        : '🧐 找不到這家店的資料，再試一次或直接貼進約會地圖喔',
      debugError: (resolved && (resolved.errorCode || resolved.error)) || 'RESOLVE_FAILED',
      placesApiError: (resolved && resolved.debug && resolved.debug.placesApiError) || null
    }, isRateLimited ? 429 : 422);
  }

  if (resolved.status === 'ROUTE') {
    return send({
      ok: false,
      status: 'ROUTE_UNSUPPORTED',
      error: '🗺️ 一次只能收一家店喔，整條路線要貼進約會地圖匯入',
      debugError: 'ROUTE_UNSUPPORTED'
    }, 400);
  }

  const spotName = (resolved.title || '').trim();
  if (!spotName) {
    return send({
      ok: false,
      error: '🧐 讀不到這家店的名稱，再試一次看看喔',
      debugError: 'EMPTY_SPOT_NAME'
    }, 422);
  }

  if (!fb.ok) {
    return send({
      ok: false,
      error: fb.error,
      debugError: fb.debugError
    }, fb.status);
  }

  const { roomId, roomName, existingSpots } = fb;

  // 4. 雙層重複防呆：10 秒記憶體連點鎖 ＋ Firebase 既有站點比對（placeId / 店名 / 30m 座標）
  const targetNormName = qa_normalizeNameForDup(spotName);
  const recentDupName = recentAddedCheck(roomId, resolved.placeId, targetNormName);
  if (recentDupName) {
    return send({
      ok: true,
      status: 'duplicate',
      roomId,
      roomName,
      spotName: recentDupName,
      message: `💛〈${roomName}〉裡面已經有《${recentDupName}》囉！`
    }, 200);
  }

  const dupSpot = existingSpots.find((s) => {
    if (!s || typeof s !== 'object') return false;
    if (resolved.placeId && s.placeId && s.placeId === resolved.placeId) return true;
    if (targetNormName && qa_normalizeNameForDup(s.name) === targetNormName) return true;
    if (resolved.coords && s.coords) {
      const dist = rv_haversineMeters(resolved.coords, s.coords);
      if (dist !== null && dist <= 30) return true;
    }
    return false;
  });

  if (dupSpot && mode === 'direct') {
    return send({
      ok: true,
      status: 'duplicate',
      roomId,
      roomName,
      spotName: dupSpot.name || spotName,
      message: `💛〈${roomName}〉裡面已經有《${dupSpot.name || spotName}》囉！`
    }, 200);
  }

  // 5. 標記防連點鎖；依 mode 決定寫入待確認琉璃卡收件匣（inbox，預設）或直接入庫（direct）
  recentAddedMark(roomId, resolved.placeId, targetNormName, spotName);

  const now = Date.now();
  const randHex = Math.random().toString(16).slice(2, 6);

  const fallbackMapsUrl = resolved.placeId
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(spotName)}&query_place_id=${encodeURIComponent(resolved.placeId)}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(spotName)}`;

  const voterKey = user === '鋐' ? 'p1' : 'p2';
  const resolvedUrl = (resolved.finalUrl && /^https?:\/\//i.test(resolved.finalUrl)) ? resolved.finalUrl : fallbackMapsUrl;

  if (mode !== 'direct') {
    const importId = `qi-${now}-${randHex}`;
    const pendingImport = {
      id: importId,
      name: spotName,
      address: resolved.address || '',
      phone: resolved.phone || '',
      rating: resolved.rating || '',
      reviewCount: resolved.reviewCount || '',
      priceLevel: resolved.priceLevel || '',
      categoryHint: resolved.categoryHint || '',
      category: qa_inferCategory(resolved.categoryHint, spotName),
      openingHours: resolved.generalHours || '',
      weeklyHours: resolved.weeklyHours || null,
      url: resolvedUrl,
      placeId: resolved.placeId || '',
      coords: resolved.coords || '',
      coordSource: 'google_places_api',
      sourceProvider: resolved.provider === 'apple' ? 'apple' : 'google',
      metaFetchedAt: now,
      actorRole: voterKey,
      actorName: user,
      source: 'shortcut',
      createdAt: now
    };

    const inboxUrl = qa_buildFirebaseUrl(env, `/rooms/${encodeURIComponent(roomId)}/pendingQuickImports/${encodeURIComponent(importId)}.json`);
    try {
      const inboxRes = await fetchWithTimeout(inboxUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(pendingImport)
      }, 4500);
      if (!inboxRes.ok) {
        return send({
          ok: false,
          error: '☁️ 寫入快速匯入佇列失敗，稍後再試一次喔',
          debugError: `FIREBASE_INBOX_HTTP_${inboxRes.status}`
        }, 502);
      }
    } catch (err) {
      return send({
        ok: false,
        error: '☁️ 網路稍微卡住了，等一下再試試看喔',
        debugError: String((err && err.message) || err)
      }, 502);
    }

    const openUrl = `https://dp-c7a.pages.dev/?room=${encodeURIComponent(roomId)}&qi=${encodeURIComponent(importId)}`;
    return send({
      ok: true,
      status: dupSpot ? 'queued_duplicate' : 'queued',
      importId,
      roomId,
      roomName,
      spotName: dupSpot ? (dupSpot.name || spotName) : spotName,
      openUrl,
      message: dupSpot
        ? `💛〈${roomName}〉已有《${dupSpot.name || spotName}》，打開約會地圖可查看或投「想去」`
        : `✨ 已送出《${spotName}》到〈${roomName}〉，打開約會地圖即可滑卡確認！`
    }, 200);
  }

  const spotId = `spot-${now}-${randHex}`;
  const newSpot = {
    id: spotId,
    name: spotName,
    address: resolved.address || '',
    category: qa_inferCategory(resolved.categoryHint, spotName),
    coords: resolved.coords || '',
    coordSource: 'google_places_api',
    url: resolvedUrl,
    placeId: resolved.placeId || '',
    sourceProvider: resolved.provider === 'apple' ? 'apple' : 'google',
    phone: resolved.phone || '',
    rating: resolved.rating || '',
    reviewCount: resolved.reviewCount || '',
    priceLevel: resolved.priceLevel || '',
    openingHours: resolved.generalHours || '',
    weeklyHours: resolved.weeklyHours || null,
    metaFetchedAt: now,
    note: '',
    checked: false,
    votes: 1,
    voters: { [voterKey]: user },
    lastVotedAt: now,
    createdAt: now,
    comments: []
  };

  const putUrl = qa_buildFirebaseUrl(env, `/rooms/${encodeURIComponent(roomId)}/spots/${encodeURIComponent(spotId)}.json`);
  const putTask = fetchWithTimeout(putUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(newSpot)
  }, 4500).then((res) => {
    if (!res.ok) {
      console.error(`[quick-add] Firebase PUT failed: HTTP ${res.status} (${spotId})`);
      return;
    }
    const actorRole = voterKey === 'p2' ? 'p2' : 'p1';
    return push_dispatchToPartner({
      roomId,
      actorRole,
      actorName: user,
      actionType: 'spot_add',
      spotId,
      spotName,
      roomTitle: roomName
    }, env, ctx, qa_buildFirebaseUrl, fetchWithTimeout).catch(() => {});
  }).catch((err) => {
    console.error(`[quick-add] Firebase PUT error (${spotId}):`, err && err.message ? err.message : err);
  });

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(putTask);
  } else {
    await putTask;
  }

  return send({
    ok: true,
    status: 'added',
    spotId,
    spotName,
    roomId,
    roomName,
    message: `✅ 已加入《${spotName}》到〈${roomName}〉`
  }, 200);
}

// =========================================================================
// 共用工具函式
// =========================================================================

async function fetchWithTimeout(url, options = {}, ms = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isTwCoord(lat, lng) {
  return !isNaN(lat) && !isNaN(lng) && lat >= 21.85 && lat <= 25.35 && lng >= 119.95 && lng <= 122.05;
}

function mapGooglePriceLevel(level) {
  return PRICE_LEVEL_MAP[level] || '';
}

function cleanTaiwanAddress(addr) {
  if (!addr) return '';
  return String(addr)
    .replace(/^(?:台灣|臺灣)?\s*\d{3,6}\s*(?:台灣|臺灣)?\s*/, '')
    .replace(/^(?:台灣|臺灣)\s*/, '')
    .trim();
}

function unwrapConsentUrl(rawUrl) {
  let curr = rawUrl || '';
  for (let i = 0; i < 3; i++) {
    try {
      const u = new URL(curr);
      const next = u.searchParams.get('continue') || u.searchParams.get('url');
      if (next && /^https?:\/\//i.test(next)) {
        curr = next;
        continue;
      }
    } catch (e) {}
    break;
  }
  return curr;
}

function addTaiwanLocale(urlStr) {
  try {
    const u = new URL(urlStr);
    if (/google\.com/i.test(u.hostname) && !/maps\.app\.goo\.gl|goo\.gl/i.test(u.hostname)) {
      u.searchParams.set('hl', 'zh-TW');
      u.searchParams.set('gl', 'TW');
    }
    return u.toString();
  } catch (e) {
    return urlStr;
  }
}

function decodeUnicodeEscapes(str) {
  if (!str) return '';
  return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function normalizePunct(str) {
  return String(str || '')
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/：/g, ':')
    .replace(/[～〜~－—–]/g, '–')
    .replace(/\u202f|\u00a0/g, ' ');
}

function stripHtml(html) {
  const scriptRe = new RegExp('<scr' + 'ipt[\\s\\S]*?<\\/scr' + 'ipt>', 'gi');
  const styleRe = new RegExp('<sty' + 'le[\\s\\S]*?<\\/sty' + 'le>', 'gi');
  return normalizePunct(
    String(html || '')
      .replace(scriptRe, ' ')
      .replace(styleRe, ' ')
      .replace(/<\/?(?:br|p|div|li|tr|td|th|h[1-6]|dt|dd)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&ndash;|&#8211;|&#x2013;|&mdash;|&#8212;/gi, '–')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/[ \t]+/g, ' ')
  );
}

function extractTwCoords(text) {
  const norm = String(text || '').replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&').replace(/\\\//g, '/');
  const patterns = [
    /!3d(2[1-5]\.\d+)!4d(12[0-2]\.\d+|119\.9\d+)/g,
    /@(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/g,
    /\[null,null,(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)\]/g
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(norm)) !== null) {
      const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
      if (isTwCoord(lat, lng)) return `${lat.toFixed(6)},${lng.toFixed(6)}`;
    }
  }
  return '';
}

function to24h(hStr, mStr, period) {
  let h = parseInt(hStr, 10);
  const m = String(mStr || '00').padStart(2, '0');
  const p = String(period || '').toLowerCase();
  if (/下午|晚上|晚間|pm/.test(p) && h < 12) h += 12;
  if (/上午|凌晨|清晨|am/.test(p) && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m}`;
}

function extractTimeRanges(seg) {
  const norm = normalizePunct(seg);
  const out = [];
  const seen = new Set();
  let m;

  const cnRe = /(上午|下午|晚上|晚間|凌晨)\s*([0-1]?\d)(?::([0-5]\d))?\s*(?:–|-|至|到)\s*(上午|下午|晚上|晚間|凌晨)?\s*([0-1]?\d)(?::([0-5]\d))?/g;
  while ((m = cnRe.exec(norm)) !== null) {
    const val = `${to24h(m[2], m[3], m[1])}–${to24h(m[5], m[6], m[4] || m[1])}`;
    if (!seen.has(val)) { seen.add(val); out.push(val); }
  }

  const enRe = /([0-1]?\d)(?::([0-5]\d))?\s*(AM|PM)\s*(?:–|-|to)\s*([0-1]?\d)(?::([0-5]\d))?\s*(AM|PM)/gi;
  while ((m = enRe.exec(norm)) !== null) {
    const val = `${to24h(m[1], m[2], m[3])}–${to24h(m[4], m[5], m[6])}`;
    if (!seen.has(val)) { seen.add(val); out.push(val); }
  }

  if (out.length === 0) {
    const h24Re = /([0-2]?\d:[0-5]\d)\s*(?:–|-|至|到)\s*([0-2]?\d:[0-5]\d)/g;
    while ((m = h24Re.exec(norm)) !== null) {
      const sh = parseInt(m[1].split(':')[0], 10);
      const eh = parseInt(m[2].split(':')[0], 10);
      if (sh <= 24 && eh <= 24) {
        const s = m[1].length === 4 ? '0' + m[1] : m[1];
        const e = m[2].length === 4 ? '0' + m[2] : m[2];
        const val = `${s}–${e}`;
        if (!seen.has(val)) { seen.add(val); out.push(val); }
      }
    }
  }
  return out.slice(0, 3);
}

function expandDays(d1, d2) {
  const res = [];
  let c = d1;
  for (let i = 0; i < 7; i++) {
    res.push(c);
    if (c === d2) break;
    c = (c + 1) % 7;
  }
  return res;
}

function parseGoogleEmbeddedSchedule(html) {
  const decoded = normalizePunct(decodeUnicodeEscapes(html).replace(/\\"/g, '"').replace(/&quot;/g, '"'));
  const weekly = {};
  const re = /\["(?:星期|週)([一二三四五六日天])"\s*,\s*\d\s*,\s*\[\d{4},\d{1,2},\d{1,2}\]\s*,\s*\[\[([^\]]{1,140})\]/g;
  let m;
  while ((m = re.exec(decoded)) !== null) {
    const day = CN_DAY_MAP[m[1]];
    if (day === undefined || weekly[day]) continue;
    const payload = m[2];
    if (/24\s*小時營業|24小時開放|Open 24 hours/i.test(payload)) weekly[day] = '24 小時營業';
    else if (/休息|公休|店休|未營業|Closed/i.test(payload)) weekly[day] = '公休';
    else {
      const ranges = extractTimeRanges(payload);
      if (ranges.length > 0) weekly[day] = ranges.join('、');
    }
  }
  return Object.keys(weekly).length >= 3 ? weekly : null;
}

function parseScheduleFromRaw(raw, isHtml = true) {
  if (!raw) return { weeklyHours: null, generalHours: '' };
  const embedded = parseGoogleEmbeddedSchedule(raw);
  if (embedded) {
    return { weeklyHours: embedded, generalHours: Object.values(embedded)[0] || '' };
  }

  const text = isHtml ? stripHtml(decodeUnicodeEscapes(raw)) : normalizePunct(decodeUnicodeEscapes(raw));
  const weekly = {};

  const dayRe = /(?:星期|週|周)([一二三四五六日天])|\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi;
  const tokens = [];
  let m;
  while ((m = dayRe.exec(text)) !== null) {
    const d = m[1] ? CN_DAY_MAP[m[1]] : EN_DAY_MAP[m[2].toLowerCase()];
    if (d !== undefined) tokens.push({ day: d, index: m.index, end: m.index + m[0].length });
  }
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    if (weekly[cur.day]) continue;
    const endIdx = Math.min(i + 1 < tokens.length ? tokens[i + 1].index : text.length, cur.end + 140);
    const seg = text.slice(cur.end, endIdx);
    if (/^\s*(?:至|到|–|-)\s*(?:星期|週|周)?[一二三四五六日天]/.test(seg)) continue;
    if (/24\s*小時營業|24小時開放|Open 24 hours/i.test(seg.slice(0, 60))) {
      weekly[cur.day] = '24 小時營業';
      continue;
    }
    const ranges = extractTimeRanges(seg);
    if (ranges.length > 0) {
      weekly[cur.day] = ranges.join('、');
    } else if (/^\s*[:|–\-\s]{0,12}(?:休息|公休|店休|休館|未營業|Closed\b)/i.test(seg.slice(0, 40))) {
      weekly[cur.day] = '公休';
    }
  }

  const rangeRe = /(?:星期|週|周)([一二三四五六日天])\s*(?:至|到|–|-)\s*(?:星期|週|周)?([一二三四五六日天])\s*[:]?\s*([^\n。；;]{5,55})/g;
  while ((m = rangeRe.exec(text)) !== null) {
    const d1 = CN_DAY_MAP[m[1]], d2 = CN_DAY_MAP[m[2]];
    const r = extractTimeRanges(m[3]);
    if (d1 !== undefined && d2 !== undefined && r.length > 0) {
      expandDays(d1, d2).forEach(d => { if (!weekly[d]) weekly[d] = r.join('、'); });
    }
  }

  const wkMatch = text.match(/平日\s*[:]?\s*([^\n。；;]{5,50})/);
  if (wkMatch) {
    const r = extractTimeRanges(wkMatch[1]);
    if (r.length > 0) [1, 2, 3, 4, 5].forEach(d => { if (!weekly[d]) weekly[d] = r.join('、'); });
  }
  const weMatch = text.match(/(?:假日|週末|周末|六日|例假日)\s*[:]?\s*([^\n。；;]{5,50})/);
  if (weMatch) {
    const r = extractTimeRanges(weMatch[1]);
    if (r.length > 0) [0, 6].forEach(d => { if (!weekly[d]) weekly[d] = r.join('、'); });
  }

  let generalHours = '';
  if (/24\s*小時營業|24小時開放|全天候開放|Open 24 hours/i.test(text)) {
    generalHours = '24 小時營業';
  } else {
    const lblRe = /(?:營業時間|開放時間|營業時段|每日|每天)\s*[:]?\s*([^\n。；;]{5,70})/g;
    while ((m = lblRe.exec(text)) !== null) {
      const r = extractTimeRanges(m[1]);
      if (r.length > 0) { generalHours = r.join('、'); break; }
    }
  }

  const closedRe1 = /(?:每)?(?:星期|週|周)([一二三四五六日天](?:[、,與及\/]?(?:星期|週|周)?[一二三四五六日天])*)\s*(?:公休|店休|休館|休息)/g;
  while ((m = closedRe1.exec(text)) !== null) {
    (m[1].match(/[一二三四五六日天]/g) || []).forEach(ch => { weekly[CN_DAY_MAP[ch]] = '公休'; });
  }
  const closedRe2 = /(?:公休日|店休日|公休|店休)\s*[:]?\s*(?:每)?(?:星期|週|周)([一二三四五六日天](?:[、,與及\/]?(?:星期|週|周)?[一二三四五六日天])*)/g;
  while ((m = closedRe2.exec(text)) !== null) {
    (m[1].match(/[一二三四五六日天]/g) || []).forEach(ch => { weekly[CN_DAY_MAP[ch]] = '公休'; });
  }

  if (generalHours && Object.keys(weekly).length < 7) {
    for (let d = 0; d < 7; d++) { if (!weekly[d]) weekly[d] = generalHours; }
  }

  const count = Object.keys(weekly).length;
  return {
    weeklyHours: count > 0 ? weekly : null,
    generalHours: generalHours || (count > 0 ? Object.values(weekly)[0] : '')
  };
}

function extractMetaContent(html, attrName, attrVal) {
  if (!html) return '';
  const esc = attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(`<meta[^>]+${attrName}=["']?${esc}["']?[^>]+content=["']([^"']+)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']?${esc}["']?`, 'i');
  const m = html.match(re1) || html.match(re2);
  return (m && m[1]) ? m[1] : '';
}

function extractStoreMetaFromHtml(html) {
  const empty = { address: '', phone: '', rating: '', reviewCount: '', priceLevel: '', categoryHint: '' };
  if (!html || typeof html !== 'string') return empty;

  const ogTitle = extractMetaContent(html, 'property', 'og:title');
  const ogDesc = extractMetaContent(html, 'property', 'og:description')
    || extractMetaContent(html, 'itemprop', 'description')
    || extractMetaContent(html, 'name', 'description');

  const metaCombined = normalizePunct(decodeUnicodeEscapes(`${ogTitle} · ${ogDesc}`).replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
  const plainText = stripHtml(decodeUnicodeEscapes(html));
  const scanSource = `${metaCombined}\n${plainText.slice(0, 12000)}`;

  let rating = '';
  let reviewCount = '';
  let priceLevel = '';
  let phone = '';
  let address = '';

  const ratingMatch = scanSource.match(/([1-5]\.\d)\s*(?:★|⭐|顆星|星|分|\/5)(?:\s*\(([\d,]+)\))?/)
    || scanSource.match(/([1-5]\.\d)\s*\(([\d,]+)\)/)
    || scanSource.match(/[★⭐]\s*([1-5]\.\d)/);
  if (ratingMatch) {
    const val = parseFloat(ratingMatch[1]);
    if (val >= 1 && val <= 5) {
      rating = val.toFixed(1);
      if (ratingMatch[2]) reviewCount = ratingMatch[2];
    }
  }
  if (!reviewCount) {
    const revMatch = scanSource.match(/([\d,]+)\s*(?:則評論|則評價|篇評論|reviews?)/i);
    if (revMatch) reviewCount = revMatch[1];
  }

  const priceRangeMatch = scanSource.match(/((?:NT)?\$[\d,]+\s*[–—\-~]\s*(?:NT)?\$?[\d,]+)/i);
  if (priceRangeMatch) {
    priceLevel = priceRangeMatch[1].replace(/NT\$\s*/gi, '$').replace(/\s*[–—\-~]\s*/g, '–');
  } else {
    const dollarMatch = metaCombined.match(/(?:^|[\s·•|｜,，])(\${1,4})(?=$|[\s·•|｜,，])/);
    if (dollarMatch) priceLevel = dollarMatch[1];
  }

  const phonePatterns = [
    /(?:^|[^\d])(\+886[\s\-]?0?(?:9\d{2}[\s\-]?\d{3}[\s\-]?\d{3}|[2-8][\s\-]?\d{3,4}[\s\-]?\d{4}))(?=$|[^\d])/,
    /(?:^|[^\d])(0800[\s\-]?\d{3}[\s\-]?\d{3})(?=$|[^\d])/,
    /(?:^|[^\d])(09\d{2}[\s\-]?\d{3}[\s\-]?\d{3})(?=$|[^\d])/,
    /(?:^|[^\d])(\(?0[2-8]\d?\)?[\s\-]?\d{3,4}[\s\-]?\d{4})(?=$|[^\d])/
  ];
  for (const re of phonePatterns) {
    const m = scanSource.match(re);
    if (m && m[1]) {
      const digits = m[1].replace(/\D/g, '');
      if (digits.length >= 9 && digits.length <= 12) {
        phone = m[1].trim();
        break;
      }
    }
  }

  const addrMatch = scanSource.match(/(?:\d{3,6}\s*)?(?:台灣|臺灣)?\s*(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)(?:市|縣)[\u4e00-\u9fff0-9\-之巷弄號樓段街路區鄉鎮]{4,40}/);
  if (addrMatch && addrMatch[0]) {
    address = cleanTaiwanAddress(addrMatch[0]);
  }

  return { address, phone, rating, reviewCount, priceLevel, categoryHint: ogDesc || '' };
}

function extractTitleFromMapsUrl(urlStr) {
  if (!urlStr) return '';
  const decodeSafe = (s) => {
    try { return decodeURIComponent(String(s || '').replace(/\+/g, ' ')).trim(); }
    catch (e) { return String(s || '').replace(/\+/g, ' ').trim(); }
  };
  const placeMatch = urlStr.match(/\/maps\/(?:place|search)\/([^\/@?#]+)/i);
  if (placeMatch && placeMatch[1]) {
    const t = decodeSafe(placeMatch[1]);
    if (t && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(t) && !/^data=/i.test(t)) return t;
  }
  try {
    const u = new URL(urlStr);
    const q = u.searchParams.get('name') || u.searchParams.get('q') || u.searchParams.get('query');
    if (q) {
      const t = decodeSafe(q);
      if (t && !/^(?:loc:)?-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(t)) return t;
    }
  } catch (e) {}
  return '';
}

// =========================================================================
// 既有 /expand 與 /hours 端點（維持相容）
// =========================================================================

async function handleExpandUrl(rawUrl) {
  let curr = rawUrl;
  let lastRes = null;
  for (let hop = 0; hop < 6; hop++) {
    const hopRes = await fetchWithTimeout(curr, { redirect: 'manual', headers: BROWSER_HEADERS }, 5000);
    const loc = hopRes.headers.get('location');
    if (hopRes.status >= 300 && hopRes.status < 400 && loc) {
      if (hopRes.body) { try { await hopRes.body.cancel(); } catch (e) {} }
      const nextUrl = unwrapConsentUrl(new URL(loc, curr).toString());
      if (nextUrl === curr) break;
      curr = nextUrl;

      const earlyDir = /google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)/i.test(curr);
      if (earlyDir || (extractTitleFromMapsUrl(curr) && extractTwCoords(curr))) {
        break;
      }
      continue;
    }
    lastRes = hopRes;
    break;
  }

  let finalUrl = unwrapConsentUrl(curr);
  const isDir = /google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)/i.test(finalUrl);
  const urlTitle = extractTitleFromMapsUrl(finalUrl);
  const urlCoords = extractTwCoords(finalUrl);

  if (isDir || (urlTitle && urlCoords)) {
    if (lastRes && lastRes.body) { try { await lastRes.body.cancel(); } catch (e) {} }
    return {
      ok: true, finalUrl, title: urlTitle, coords: urlCoords,
      address: '', phone: '', rating: '', reviewCount: '', priceLevel: '', categoryHint: '',
      weeklyHours: null, generalHours: ''
    };
  }

  let html = '';
  try {
    const canReuse = lastRes && lastRes.ok && !/consent\.google\.com/i.test(lastRes.url || curr);
    const htmlRes = canReuse
      ? lastRes
      : await fetchWithTimeout(addTaiwanLocale(finalUrl), { redirect: 'follow', headers: BROWSER_HEADERS }, 6500);
    if (htmlRes && htmlRes.url) finalUrl = unwrapConsentUrl(htmlRes.url);
    html = htmlRes ? await htmlRes.text() : '';
  } catch (e) {}

  const unescaped = html.replace(/\\\//g, '/').replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&');
  const dirMatch = unescaped.match(/https?:\/\/(?:www\.|maps\.)?google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)[^"'\s<>\\)]+/i);
  const placeMatch = unescaped.match(/https?:\/\/(?:www\.|maps\.)?google\.com(?:\.tw)?\/maps\/place\/[^"'\s<>\\)]+/i);
  const effectiveUrl = (dirMatch && !/\/maps\/dir/i.test(finalUrl))
    ? dirMatch[0]
    : (placeMatch && !/\/maps\/(place|dir)/i.test(finalUrl) ? placeMatch[0] : finalUrl);

  const ogTitle = extractMetaContent(html, 'property', 'og:title')
    || extractMetaContent(html, 'itemprop', 'name')
    || (html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || '';
  const cleanedOgTitle = ogTitle.replace(/\s*[-–—]\s*(?:Google|Apple)\s*(地圖|Maps).*$/i, '').trim();

  const coords = extractTwCoords(effectiveUrl) || extractTwCoords(unescaped) || urlCoords;
  const schedule = parseScheduleFromRaw(html, true);
  const storeMeta = extractStoreMetaFromHtml(html);

  return {
    ok: true,
    finalUrl: effectiveUrl,
    title: extractTitleFromMapsUrl(effectiveUrl) || cleanedOgTitle || urlTitle,
    coords,
    address: storeMeta.address,
    phone: storeMeta.phone,
    rating: storeMeta.rating,
    reviewCount: storeMeta.reviewCount,
    priceLevel: storeMeta.priceLevel,
    categoryHint: storeMeta.categoryHint,
    weeklyHours: schedule.weeklyHours,
    generalHours: schedule.generalHours
  };
}

async function queryGooglePlacesOfficial(name, coords, apiKey) {
  const body = { textQuery: `${name} 台灣`, languageCode: 'zh-TW', regionCode: 'TW', maxResultCount: 1 };
  if (coords && coords.includes(',')) {
    const [lat, lng] = coords.split(',').map(Number);
    if (isTwCoord(lat, lng)) {
      body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 1500.0 } };
    }
  }
  const res = await fetchWithTimeout('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': RV_PLACES_FIELDS
    },
    body: JSON.stringify(body)
  }, 5500);
  if (!res.ok) return null;
  const data = await res.json();
  const place = data && data.places && data.places[0];
  if (!place) return null;

  const loc = place.location;
  const foundCoords = (loc && isTwCoord(loc.latitude, loc.longitude))
    ? `${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`
    : '';
  const descs = place.regularOpeningHours && place.regularOpeningHours.weekdayDescriptions;
  const parsed = (Array.isArray(descs) && descs.length > 0)
    ? parseScheduleFromRaw(descs.join('\n'), false)
    : { weeklyHours: null, generalHours: '' };

  const address = cleanTaiwanAddress(place.formattedAddress || '');
  const phone = place.nationalPhoneNumber || '';
  const rating = typeof place.rating === 'number' ? place.rating.toFixed(1) : '';
  const reviewCount = place.userRatingCount ? Number(place.userRatingCount).toLocaleString('en-US') : '';
  const priceLevel = mapGooglePriceLevel(place.priceLevel);

  if (!parsed.weeklyHours && !parsed.generalHours && !foundCoords && !address && !rating && !phone) {
    return null;
  }

  return {
    ok: true,
    source: 'google-places-api',
    title: (place.displayName && place.displayName.text) || '',
    categoryHint: (place.primaryTypeDisplayName && place.primaryTypeDisplayName.text) || '',
    coords: foundCoords,
    address, phone, rating, reviewCount, priceLevel,
    ...parsed
  };
}

async function queryGoogleMapsDirect({ name, coords, ftid, spotUrl }) {
  const candidates = [];
  if (ftid) candidates.push(`https://www.google.com/maps/place/?ftid=${encodeURIComponent(ftid)}&hl=zh-TW&gl=TW`);
  if (spotUrl && /google\.com(?:\.tw)?\/maps\/place\//i.test(spotUrl)) candidates.push(addTaiwanLocale(spotUrl));
  if (name) {
    const locPart = (coords && coords.includes(',')) ? `/@${coords},17z` : '';
    candidates.push(`https://www.google.com/maps/search/${encodeURIComponent(name)}${locPart}?hl=zh-TW&gl=TW`);
  }

  for (const target of candidates) {
    try {
      const res = await fetchWithTimeout(target, { redirect: 'follow', headers: BROWSER_HEADERS }, 6000);
      if (!res.ok) continue;
      const html = await res.text();
      const foundCoords = extractTwCoords(res.url) || extractTwCoords(html);
      const parsed = parseScheduleFromRaw(html, true);
      const storeMeta = extractStoreMetaFromHtml(html);
      if (parsed.weeklyHours || parsed.generalHours || storeMeta.address || storeMeta.rating || storeMeta.phone) {
        return { ok: true, source: 'google-maps-direct', coords: foundCoords, ...storeMeta, ...parsed };
      }
    } catch (e) {}
  }
  return null;
}

async function querySearchEngines(name) {
  if (!name) return null;
  const urls = [
    `https://www.bing.com/search?q=${encodeURIComponent(name + ' 營業時間 電話 地址')}&mkt=zh-TW&setlang=zh-Hant`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(name + ' 台灣 營業時間 電話')}`
  ];
  const results = await Promise.allSettled(urls.map(async (u) => {
    const res = await fetchWithTimeout(u, { headers: BROWSER_HEADERS }, 5500);
    if (!res.ok) return null;
    const html = await res.text();
    const parsed = parseScheduleFromRaw(html, true);
    const storeMeta = extractStoreMetaFromHtml(html);
    if (!parsed.weeklyHours && !parsed.generalHours && !storeMeta.address && !storeMeta.phone && !storeMeta.rating) {
      return null;
    }
    return { ok: true, source: 'search-engine', ...storeMeta, ...parsed };
  }));
  const valid = results.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value);
  if (valid.length === 0) return null;
  valid.sort((a, b) => Object.keys(b.weeklyHours || {}).length - Object.keys(a.weeklyHours || {}).length);
  return valid[0];
}

async function handleHoursLookup(params, env) {
  const { name, coords, ftid, spotUrl } = params;

  const mergeMeta = (primary, secondary) => {
    if (!primary) return secondary;
    if (!secondary) return primary;
    return {
      ...secondary, ...primary,
      coords: primary.coords || secondary.coords || '',
      address: primary.address || secondary.address || '',
      phone: primary.phone || secondary.phone || '',
      rating: primary.rating || secondary.rating || '',
      reviewCount: primary.reviewCount || secondary.reviewCount || '',
      priceLevel: primary.priceLevel || secondary.priceLevel || '',
      categoryHint: primary.categoryHint || secondary.categoryHint || '',
      weeklyHours: primary.weeklyHours || secondary.weeklyHours || null,
      generalHours: primary.generalHours || secondary.generalHours || ''
    };
  };

  let official = null;
  if (env && env.GOOGLE_PLACES_API_KEY && name) {
    official = await queryGooglePlacesOfficial(name, coords, env.GOOGLE_PLACES_API_KEY);
    if (official && (official.weeklyHours || official.generalHours)) return official;
  }

  const [gmapsRes, searchRes] = await Promise.allSettled([
    queryGoogleMapsDirect({ name, coords, ftid, spotUrl }),
    querySearchEngines(name)
  ]);

  const gmaps = gmapsRes.status === 'fulfilled' ? gmapsRes.value : null;
  const search = searchRes.status === 'fulfilled' ? searchRes.value : null;

  let fallback = null;
  if (gmaps && Object.keys(gmaps.weeklyHours || {}).length >= 3) {
    fallback = mergeMeta(gmaps, search);
  } else if (search && Object.keys(search.weeklyHours || {}).length > Object.keys((gmaps && gmaps.weeklyHours) || {}).length) {
    fallback = mergeMeta(search, gmaps);
  } else {
    fallback = mergeMeta(gmaps, search);
  }

  if (official) return mergeMeta(official, fallback);
  if (fallback) return fallback;
  return { ok: false, weeklyHours: null, generalHours: '' };
}

// =========================================================================
// /resolve 高穩定高速解析引擎（Google 地圖 + Apple 地圖統一解析）
// =========================================================================

function rv_stripInvisible(str) {
  return String(str || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim();
}

function rv_parseCoordPair(str) {
  if (!str) return '';
  const m = String(str).trim().match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (!m) return '';
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  return isTwCoord(lat, lng) ? `${lat.toFixed(6)},${lng.toFixed(6)}` : '';
}

function rv_haversineMeters(c1, c2) {
  if (!c1 || !c2) return null;
  const [lat1, lng1] = c1.split(',').map(Number);
  const [lat2, lng2] = c2.split(',').map(Number);
  if ([lat1, lng1, lat2, lng2].some(isNaN)) return null;
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function rv_isAppleMapsUrl(urlStr) {
  return /(?:^|\/\/)(?:beta\.)?maps\.apple(?:\.com)?(?:\/|\?|$)/i.test(String(urlStr || ''));
}

function rv_isShortMapsUrl(urlStr) {
  return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|goo\.gl\/[A-Za-z0-9_-]+|g\.page\/[^\s/?#]+|g\.co\/kgs\/[^\s/?#]+|(?:beta\.)?maps\.apple(?:\.com)?\/(?:p|t|g)\/[^\s/?#]+)/i.test(String(urlStr || ''));
}

function rv_unwrapUrl(rawUrl) {
  let curr = rv_stripInvisible(rawUrl).replace(/^(?:https?|maps):\/\//i, m => m.toLowerCase());

  if (/^maps:\/\//i.test(curr)) {
    curr = curr.replace(/^maps:\/\//i, 'https://maps.apple.com/');
  } else if (/^maps:\?/i.test(curr)) {
    curr = curr.replace(/^maps:\?/i, 'https://maps.apple.com/?');
  } else if (/^(?:beta\.)?maps\.apple(?:\.com)?(?:\/|\?)/i.test(curr)) {
    curr = `https://${curr}`;
  }

  // maps.apple.com/p/<token> 在 Apple 伺服器會回 404，需正規化為 maps.apple/p/<token> 才能觸發 301 展開
  curr = curr.replace(/^https?:\/\/(?:beta\.)?maps\.apple\.com\/p\/([^\s/?#]+)/i, 'https://maps.apple/p/$1');

  if (/^intent:\/\//i.test(curr)) {
    const m = curr.match(/S\.browser_fallback_url=([^;]+)/i);
    if (m && m[1]) {
      try { curr = decodeURIComponent(m[1]); } catch (e) {}
    } else {
      curr = curr.replace(/^intent:\/\//i, 'https://').split('#Intent;')[0];
    }
  }

  for (let i = 0; i < 4; i++) {
    try {
      const u = new URL(curr);
      const isGoogleRedirect = /(?:consent\.google\.com|google\.com(?:\.tw)?)$/i.test(u.hostname);
      const next = u.searchParams.get('continue')
        || u.searchParams.get('url')
        || u.searchParams.get('link')
        || (isGoogleRedirect && u.pathname === '/url' ? u.searchParams.get('q') : '');
      if (next && /^https?:\/\//i.test(next) && next !== curr) {
        curr = rv_stripInvisible(next).replace(/^https?:\/\//i, m => m.toLowerCase());
        continue;
      }
    } catch (e) {}
    break;
  }
  return curr;
}

function rv_stripShortUrlTracking(rawUrl) {
  const unwrapped = rv_unwrapUrl(rawUrl).replace(/^http:\/\//i, 'https://');
  try {
    const u = new URL(unwrapped);
    if (/^(?:maps\.app\.goo\.gl|goo\.gl|g\.page|g\.co|maps\.apple)$/i.test(u.hostname)) {
      u.search = '';
      u.hash = '';
      return u.toString();
    }
  } catch (e) {}
  return unwrapped;
}

function rv_normalizeAppleLongUrlForCache(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!/^(?:beta\.)?maps\.apple\.com$/i.test(u.hostname)) return urlStr;
    const keepKeys = ['place-id', 'auid', 'coordinate', 'll', 'sll', 'center', 'name', 'q', 'query', 'address', 'source', 'destination', 'waypoint', 'saddr', 'daddr'];
    const clean = new URL(`https://maps.apple.com${u.pathname}`);
    for (const key of keepKeys) {
      const vals = u.searchParams.getAll(key);
      for (const v of vals) clean.searchParams.append(key, v);
    }
    return clean.toString();
  } catch (e) {
    return urlStr;
  }
}

function rv_extractAppleLineUrl(cleaned) {
  const lines = String(cleaned || '').split(/[\r\n]+/);
  for (const line of lines) {
    const trimmed = rv_stripInvisible(line);
    const m = trimmed.match(/((?:https?:\/\/|maps:\/\/|maps:\?)?(?:beta\.)?maps\.apple\.com(?:\/[^\s?#]*)?\?[^\r\n]+)/i);
    if (m && m[1] && /[?&](?:coordinate|ll|sll|center|name|q|query|address|place-id|auid|source|destination|daddr|saddr)=/i.test(m[1])) {
      const rawLineUrl = m[1].replace(/[.,;!?]+$/, '').trim();
      const encodedSpaces = rawLineUrl.replace(/ /g, '%20');
      return { rawToken: m[1], normalizedUrl: encodedSpaces };
    }
  }
  return null;
}

function rv_parseRawInput(rawInput) {
  const cleaned = rv_stripInvisible(rawInput);
  const appleLineHit = rv_extractAppleLineUrl(cleaned);
  const urlMatch = appleLineHit
    ? [appleLineHit.rawToken]
    : cleaned.match(/(?:(?:https?:\/\/|intent:\/\/|maps:\/\/|maps:\?)[^\s<>"'「」『』【】，。！？；：]+|(?:beta\.)?maps\.apple(?:\.com)?(?:\/(?:p|t|g)\/[^\s<>"'「」『』【】，。！？；：]+|(?:\/|\?)[^\s<>"'「」『』【】，。！？；：]*))/i);
  if (!urlMatch) {
    return { inputType: 'text', provider: 'text', rawUrl: '', cleanedUrl: '', leadingText: cleaned };
  }
  const matchedRaw = (appleLineHit ? appleLineHit.normalizedUrl : urlMatch[0]).replace(/[.,;!?]+$/, '');
  const rawUrl = rv_unwrapUrl(matchedRaw);
  const isShort = rv_isShortMapsUrl(rawUrl);
  const cleanedUrl = isShort ? rv_stripShortUrlTracking(rawUrl) : rawUrl;
  const provider = rv_isAppleMapsUrl(rawUrl) ? 'apple' : 'google';

  const leadingLines = cleaned
    .replace(urlMatch[0], '\n')
    .split(/[\r\n]+/)
    .map(l => rv_stripInvisible(l))
    .filter(Boolean)
    .filter(l => !/^[★☆⭐\d.\s(),，]+$/.test(l))
    .filter(l => !/^\d+\s*(?:則評論|則評價|reviews?)$/i.test(l))
    .filter(l => !/^分享自\s*(?:Google|Apple)\s*(地圖|Maps)/i.test(l))
    .filter(l => !APPLE_MEANINGLESS_TITLE_RE.test(l));

  return {
    inputType: isShort ? 'short_url' : 'long_url',
    provider,
    rawUrl,
    cleanedUrl,
    leadingText: leadingLines.join(' ').trim()
  };
}

async function rv_readHeadOnly(res, maxBytes = 40000) {
  if (!res || !res.body) {
    try { return (await res.text()).slice(0, maxBytes); } catch (e) { return ''; }
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let text = '';
  let received = 0;
  try {
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(text)) break;
    }
  } catch (e) {
  } finally {
    try { await reader.cancel(); } catch (e) {}
  }
  return text;
}

function rv_extractHtmlRedirect(headHtml, baseUrl) {
  if (!headHtml) return '';
  const metaRefresh = headHtml.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"';\s]+)/i);
  if (metaRefresh && metaRefresh[1]) {
    try {
      const resolved = new URL(metaRefresh[1].replace(/&amp;/gi, '&'), baseUrl).toString();
      return rv_unwrapUrl(resolved);
    } catch (e) {}
  }
  const jsLoc = headHtml.match(/(?:window\.location(?:\.href)?\s*=\s*|location\.replace\(\s*)["'](https?:\/\/[^"']+)["']/i);
  if (jsLoc && jsLoc[1]) {
    return rv_unwrapUrl(jsLoc[1].replace(/\\\//g, '/').replace(/\\u0026/gi, '&').replace(/&amp;/gi, '&'));
  }
  return '';
}

function rv_isResolvedEnough(clues, urlStr) {
  if (!clues || !urlStr) return false;
  if (rv_isShortMapsUrl(urlStr) || /consent\.google\.com|google\.com\/url/i.test(urlStr)) return false;
  if (clues.isRoute || clues.placeId) return true;
  if (clues.rawQuery) return true;
  if (clues.provider === 'google' && clues.pinCoords) return true;
  return false;
}

async function rv_traceRedirects(startUrl) {
  let curr = rv_unwrapUrl(startUrl);
  let hops = 0;
  let earlyStopped = false;
  let prefetchedHead = '';
  let clues = rv_extractUrlClues(curr);

  if (rv_isResolvedEnough(clues, curr)) {
    return { finalUrl: curr, hops: 0, earlyStopped: true, rateLimited: false, httpStatus: 200, clues, prefetchedHead: '' };
  }

  for (let i = 0; i < 8; i++) {
    const hopHeaders = rv_isShortMapsUrl(curr)
      ? SHORTLINK_HEADERS
      : (rv_isAppleMapsUrl(curr) ? APPLE_WEB_HEADERS : BROWSER_HEADERS);
    const res = await fetchWithTimeout(curr, { redirect: 'manual', headers: hopHeaders }, 3500);
    const loc = res.headers.get('location');

    // 偵測限流或驗證阻擋時立刻煞車，不繼續消耗額度或拉長封鎖期
    if (res.status === 429 || res.status === 403 || /google\.com\/sorry/i.test(loc || curr)) {
      if (res.body) { try { await res.body.cancel(); } catch (e) {} }
      return { finalUrl: curr, hops, earlyStopped: false, rateLimited: true, httpStatus: res.status, clues, prefetchedHead: '' };
    }

    if (res.status >= 300 && res.status < 400 && loc) {
      if (res.body) { try { await res.body.cancel(); } catch (e) {} }
      hops++;
      const nextUrl = rv_unwrapUrl(new URL(loc, curr).toString());
      if (nextUrl === curr) break;
      curr = nextUrl;
      clues = rv_extractUrlClues(curr);

      if (rv_isResolvedEnough(clues, curr)) {
        earlyStopped = true;
        break;
      }
      continue;
    }

    if (res.ok) {
      const isRedirectShell = rv_isShortMapsUrl(curr) || /consent\.google\.com|google\.com\/url/i.test(curr);
      if (isRedirectShell) {
        const headHtml = await rv_readHeadOnly(res, 24000);
        const htmlNext = rv_extractHtmlRedirect(headHtml, curr);
        if (htmlNext && htmlNext !== curr) {
          hops++;
          curr = htmlNext;
          clues = rv_extractUrlClues(curr);
          if (rv_isResolvedEnough(clues, curr)) {
            earlyStopped = true;
            break;
          }
          continue;
        }
        prefetchedHead = headHtml;
      } else {
        clues = rv_extractUrlClues(curr);
        if (!rv_isResolvedEnough(clues, curr)) {
          prefetchedHead = await rv_readHeadOnly(res, 40000);
        } else if (res.body) {
          try { await res.body.cancel(); } catch (e) {}
        }
      }
    } else if (res.body) {
      try { await res.body.cancel(); } catch (e) {}
    }
    break;
  }

  const finalUrl = rv_unwrapUrl(curr);
  return { finalUrl, hops, earlyStopped, rateLimited: false, httpStatus: 200, clues: rv_extractUrlClues(finalUrl), prefetchedHead };
}

function rv_decodeSafe(s) {
  const plusFixed = String(s || '').replace(/\+/g, ' ');
  let out = plusFixed;
  try { out = decodeURIComponent(plusFixed); } catch (e) {}
  return rv_stripInvisible(out).replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function rv_extractUrlClues(urlStr) {
  const norm = String(urlStr || '')
    .replace(/\\u003d/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/%252C/gi, ',')
    .replace(/%2C/gi, ',');

  if (rv_isAppleMapsUrl(norm)) {
    let isRoute = false;
    let routeStops = [];
    let rawQuery = '';
    let extraAddress = '';
    let pinCoords = '';
    let viewCoords = '';
    let applePlaceId = '';

    try {
      const u = new URL(norm);
      const p = u.searchParams;
      const pathname = u.pathname.toLowerCase();

      const source = p.get('source') || p.get('saddr') || '';
      const dest = p.get('destination') || p.get('daddr') || '';
      const waypoints = p.getAll('waypoint') || [];
      if (pathname.startsWith('/directions') || (source && dest) || waypoints.length > 0) {
        isRoute = true;
        const rawStops = [source, ...waypoints, dest]
          .map(s => rv_decodeSafe(s))
          .filter(Boolean)
          .filter(s => !/^Current Location$|^目前位置$|^我的位置$/i.test(s));
        routeStops = rawStops.map(s => {
          const c = rv_parseCoordPair(s);
          return c ? { query: '', coords: c } : { query: s, coords: '' };
        });
      }

      pinCoords = rv_parseCoordPair(p.get('coordinate') || p.get('ll') || '');
      viewCoords = rv_parseCoordPair(p.get('sll') || p.get('center') || '');
      applePlaceId = p.get('place-id') || p.get('auid') || '';

      const rawName = rv_decodeSafe(p.get('name') || p.get('q') || p.get('query') || '');
      const rawAddr = rv_decodeSafe(p.get('address') || '');

      if (rawName && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(rawName) && !APPLE_MEANINGLESS_TITLE_RE.test(rawName)) {
        rawQuery = rawName;
      } else if (!pinCoords && rawName) {
        pinCoords = rv_parseCoordPair(rawName);
      }

      if (rawAddr && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(rawAddr)) {
        extraAddress = rawAddr;
        if (!rawQuery) rawQuery = rawAddr;
      }
    } catch (e) {}

    return {
      provider: 'apple',
      isRoute,
      routeStops,
      rawQuery,
      extraAddress,
      pinCoords,
      viewCoords,
      placeId: '',
      ftid: '',
      applePlaceId
    };
  }

  let pinCoords = '';
  let viewCoords = '';
  const pinMatch = norm.match(/!3d(2[1-5]\.\d+)!4d(12[0-2]\.\d+|119\.9\d+)/);
  if (pinMatch && isTwCoord(parseFloat(pinMatch[1]), parseFloat(pinMatch[2]))) {
    pinCoords = `${parseFloat(pinMatch[1]).toFixed(6)},${parseFloat(pinMatch[2]).toFixed(6)}`;
  } else {
    const qCoord = norm.match(/[?&](?:q|query|ll)=(?:loc:)?(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/i);
    if (qCoord && isTwCoord(parseFloat(qCoord[1]), parseFloat(qCoord[2]))) {
      pinCoords = `${parseFloat(qCoord[1]).toFixed(6)},${parseFloat(qCoord[2]).toFixed(6)}`;
    }
  }

  const viewMatch = norm.match(/@(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/);
  if (viewMatch && isTwCoord(parseFloat(viewMatch[1]), parseFloat(viewMatch[2]))) {
    viewCoords = `${parseFloat(viewMatch[1]).toFixed(6)},${parseFloat(viewMatch[2]).toFixed(6)}`;
  }

  const placeIdMatch = norm.match(/[?&]query_place_id=(ChIJ[A-Za-z0-9_-]{18,40})/)
    || norm.match(/!19s(ChIJ[A-Za-z0-9_-]{18,40})/);
  const placeId = placeIdMatch ? placeIdMatch[1] : '';

  const ftidMatch = norm.match(/[?&]ftid=(0x[0-9a-f]+:0x[0-9a-f]+)/i)
    || norm.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
  const ftid = ftidMatch ? ftidMatch[1] : '';

  let rawQuery = '';
  const placeSeg = norm.match(/\/maps\/(?:place|search)\/([^\/@?#]+)/i);
  if (placeSeg && placeSeg[1] && !/^data=/i.test(placeSeg[1])) {
    const decoded = rv_decodeSafe(placeSeg[1]);
    if (decoded && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(decoded)) {
      rawQuery = decoded;
    }
  }
  if (!rawQuery) {
    try {
      const u = new URL(norm);
      const qParam = u.searchParams.get('q') || u.searchParams.get('query');
      if (qParam) {
        const decoded = rv_decodeSafe(qParam).replace(/^loc:/i, '').trim();
        if (decoded && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(decoded)) {
          rawQuery = decoded;
        }
      }
    } catch (e) {}
  }

  return {
    provider: 'google',
    isRoute: /google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)/i.test(norm),
    routeStops: [],
    rawQuery,
    extraAddress: '',
    pinCoords,
    viewCoords,
    placeId,
    ftid,
    applePlaceId: ''
  };
}

async function rv_parseMetaFromHeadHtml(headHtml, fallbackUrl) {
  if (!headHtml) return null;

  let ogTitle = '';
  let ogDesc = '';
  let ogImage = '';
  let ogUrl = '';
  let placeLat = '';
  let placeLng = '';
  let titleBuf = '';

  const rewriter = new HTMLRewriter()
    .on('meta', {
      element(el) {
        const prop = (el.getAttribute('property') || el.getAttribute('itemprop') || el.getAttribute('name') || '').toLowerCase();
        const content = el.getAttribute('content') || '';
        if (!content) return;
        if ((prop === 'og:title' || prop === 'twitter:title' || prop === 'name') && !ogTitle) ogTitle = content;
        else if ((prop === 'og:description' || prop === 'twitter:description' || prop === 'description') && !ogDesc) ogDesc = content;
        else if ((prop === 'og:image' || prop === 'image') && !ogImage) ogImage = content;
        else if (prop === 'og:url' && !ogUrl) ogUrl = content;
        else if (prop === 'place:location:latitude' && !placeLat) placeLat = content;
        else if (prop === 'place:location:longitude' && !placeLng) placeLng = content;
      }
    })
    .on('title', {
      text(chunk) {
        if (titleBuf.length < 220) titleBuf += chunk.text;
      }
    });

  await rewriter.transform(new Response(headHtml, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();

  const cleanMetaTitle = (s) => rv_stripInvisible(s)
    .replace(/\s*[-–—|｜]\s*(?:Google|Apple)\s*(?:地圖|Maps).*$/i, '')
    .replace(/^(?:Google|Apple)\s*(?:地圖|Maps)$/i, '')
    .replace(APPLE_MEANINGLESS_TITLE_RE, '')
    .trim();

  let descExtractedTitle = '';
  if (ogDesc) {
    const descMatch = ogDesc.match(/(?:在\s*Apple\s*地圖上檢視|View)\s*[「"『]([^「」"『』]{2,60})[」"』]/i);
    if (descMatch && descMatch[1]) {
      descExtractedTitle = cleanMetaTitle(descMatch[1]);
    }
  }

  let imgCoords = '';
  if (placeLat && placeLng) {
    const lat = parseFloat(placeLat);
    const lng = parseFloat(placeLng);
    if (isTwCoord(lat, lng)) {
      imgCoords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    }
  }
  if (!imgCoords && ogImage) {
    const m = ogImage.replace(/&amp;/gi, '&').replace(/%2C/gi, ',').match(/(?:center|markers|ll)=[^&]*?(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/i);
    if (m && isTwCoord(parseFloat(m[1]), parseFloat(m[2]))) {
      imgCoords = `${parseFloat(m[1]).toFixed(6)},${parseFloat(m[2]).toFixed(6)}`;
    }
  }

  return {
    finalUrl: rv_unwrapUrl(ogUrl || fallbackUrl),
    title: cleanMetaTitle(ogTitle) || descExtractedTitle || cleanMetaTitle(titleBuf),
    description: rv_stripInvisible(ogDesc),
    imgCoords
  };
}

async function rv_fetchMetaHeadViaRewriter(targetUrl, customHeaders = null, diagList = null) {
  try {
    const res = await fetchWithTimeout(
      targetUrl,
      { redirect: 'follow', headers: customHeaders || PREVIEW_BOT_HEADERS },
      4000
    );
    if (Array.isArray(diagList)) diagList.push(res.status);
    if (!res.ok) return null;
    if (/maps\.apple\.com\/unsupported/i.test(res.url || '')) return null;
    const headHtml = await rv_readHeadOnly(res, 40000);
    if (!headHtml) return null;
    return await rv_parseMetaFromHeadHtml(headHtml, res.url || targetUrl);
  } catch (e) {
    if (Array.isArray(diagList)) diagList.push(String((e && e.name) || 'ERR'));
    return null;
  }
}

function rv_buildQueryVariants(rawQuery, leadingText, extraAddress = '') {
  const variants = [];
  const pushUnique = (s) => {
    const clean = rv_stripInvisible(s).replace(/[\r\n\s]+/g, ' ').trim();
    if (clean && !variants.includes(clean)) variants.push(clean);
  };

  if (rawQuery && extraAddress && rawQuery !== extraAddress) {
    pushUnique(`${rawQuery} ${extraAddress}`);
  }

  if (rawQuery) {
    pushUnique(rawQuery);

    const engCityMap = {
      taipei: '台北', 'new taipei': '新北', taoyuan: '桃園', taichung: '台中',
      tainan: '台南', kaohsiung: '高雄', keelung: '基隆', hsinchu: '新竹',
      miaoli: '苗栗', changhua: '彰化', nantou: '南投', yunlin: '雲林',
      chiayi: '嘉義', pingtung: '屏東', yilan: '宜蘭', hualien: '花蓮', taitung: '台東'
    };
    const lower = rawQuery.toLowerCase();
    let cityZh = '';
    for (const [en, zh] of Object.entries(engCityMap)) {
      if (lower.includes(en)) { cityZh = zh; break; }
    }

    const afterNoMatch = rawQuery.match(/\d+\s*號\s*([\u4e00-\u9fffA-Za-z0-9].{2,})$/);
    if (afterNoMatch && afterNoMatch[1]) {
      const storePart = afterNoMatch[1].trim();
      pushUnique(cityZh ? `${storePart} ${cityZh}` : storePart);
      if (/[|｜]/.test(storePart)) {
        const firstBrand = storePart.split(/[|｜]/)[0].trim();
        if (firstBrand.length >= 2) {
          pushUnique(cityZh ? `${firstBrand} ${cityZh}` : firstBrand);
        }
      }
    }
  }

  if (leadingText) {
    pushUnique(leadingText);
  }

  if (extraAddress && extraAddress !== rawQuery) {
    pushUnique(extraAddress);
  }

  return variants;
}

function rv_formatPlace(place) {
  if (!place) return null;
  const loc = place.location;
  const coords = (loc && isTwCoord(loc.latitude, loc.longitude))
    ? `${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`
    : '';
  const descs = place.regularOpeningHours && place.regularOpeningHours.weekdayDescriptions;
  const schedule = (Array.isArray(descs) && descs.length > 0)
    ? parseScheduleFromRaw(descs.join('\n'), false)
    : { weeklyHours: null, generalHours: '' };

  return {
    placeId: place.id || '',
    title: (place.displayName && place.displayName.text) || '',
    address: cleanTaiwanAddress(place.formattedAddress || ''),
    phone: place.nationalPhoneNumber || '',
    rating: typeof place.rating === 'number' ? place.rating.toFixed(1) : '',
    reviewCount: place.userRatingCount ? Number(place.userRatingCount).toLocaleString('en-US') : '',
    priceLevel: mapGooglePriceLevel(place.priceLevel),
    categoryHint: (place.primaryTypeDisplayName && place.primaryTypeDisplayName.text) || '',
    coords,
    weeklyHours: schedule.weeklyHours,
    generalHours: schedule.generalHours
  };
}

async function rv_placesGetById(placeId, apiKey, diag = null) {
  if (!placeId || !apiKey) return null;
  try {
    const res = await fetchWithTimeout(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=zh-TW&regionCode=TW`,
      {
        method: 'GET',
        headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': RV_PLACE_DETAIL_FIELDS }
      },
      4500
    );
    if (!res.ok) {
      if (diag) {
        let errBody = '';
        try { errBody = (await res.text()).slice(0, 400); } catch (e) {}
        diag.lastError = { endpoint: 'getById', httpStatus: res.status, body: errBody };
      }
      return null;
    }
    return rv_formatPlace(await res.json());
  } catch (e) {
    if (diag) diag.lastError = { endpoint: 'getById', httpStatus: 'EXCEPTION', body: String((e && e.message) || e) };
    return null;
  }
}

async function rv_placesSearchText(query, biasCoords, apiKey, maxResults = 3, diag = null) {
  if (!query || !apiKey) return [];
  const textQuery = /台灣|臺灣|Taiwan/i.test(query) ? query : `${query} 台灣`;
  const run = async (useBias) => {
    const body = { textQuery, languageCode: 'zh-TW', regionCode: 'TW', maxResultCount: maxResults };
    if (useBias && biasCoords && biasCoords.includes(',')) {
      const [lat, lng] = biasCoords.split(',').map(Number);
      if (isTwCoord(lat, lng)) {
        body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 1500.0 } };
      }
    }
    const res = await fetchWithTimeout(
      'https://places.googleapis.com/v1/places:searchText',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': RV_PLACES_FIELDS
        },
        body: JSON.stringify(body)
      },
      4500
    );
    if (!res.ok) {
      if (diag) {
        let errBody = '';
        try { errBody = (await res.text()).slice(0, 400); } catch (e) {}
        diag.lastError = { endpoint: 'searchText', httpStatus: res.status, body: errBody };
      }
      return [];
    }
    const data = await res.json();
    return Array.isArray(data && data.places) ? data.places.map(rv_formatPlace).filter(Boolean) : [];
  };

  try {
    const hit = await run(Boolean(biasCoords));
    if (hit.length > 0) return hit;
    if (biasCoords) return await run(false);
  } catch (e) {
    if (diag) diag.lastError = { endpoint: 'searchText', httpStatus: 'EXCEPTION', body: String((e && e.message) || e) };
  }
  return [];
}

async function rv_placesSearchNearby(pinCoords, apiKey, diag = null) {
  if (!pinCoords || !pinCoords.includes(',') || !apiKey) return null;
  const [lat, lng] = pinCoords.split(',').map(Number);
  if (!isTwCoord(lat, lng)) return null;
  try {
    const res = await fetchWithTimeout(
      'https://places.googleapis.com/v1/places:searchNearby',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': RV_PLACES_FIELDS
        },
        body: JSON.stringify({
          languageCode: 'zh-TW',
          regionCode: 'TW',
          maxResultCount: 1,
          rankPreference: 'DISTANCE',
          locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: 80.0 } }
        })
      },
      4500
    );
    if (!res.ok) {
      if (diag) {
        let errBody = '';
        try { errBody = (await res.text()).slice(0, 400); } catch (e) {}
        diag.lastError = { endpoint: 'searchNearby', httpStatus: res.status, body: errBody };
      }
      return null;
    }
    const data = await res.json();
    return rv_formatPlace(data && data.places && data.places[0]);
  } catch (e) {
    if (diag) diag.lastError = { endpoint: 'searchNearby', httpStatus: 'EXCEPTION', body: String((e && e.message) || e) };
    return null;
  }
}

async function rv_executeResolveCore(parsed, cacheKey, env) {
  const startTs = Date.now();
  const timingBreakdown = { cacheMs: 0, expandMs: 0, metaMs: 0, placesMs: 0 };
  const apiKey = env && env.GOOGLE_PLACES_API_KEY;

  let finalUrl = parsed.cleanedUrl;
  let hops = 0;
  let earlyStopped = false;
  let usedBotMeta = false;
  let reusedHead = false;
  let prefetchedHead = '';
  let rateLimitedStatus = 0;
  let clues = {
    provider: parsed.provider,
    isRoute: false,
    routeStops: [],
    rawQuery: '',
    extraAddress: '',
    pinCoords: '',
    viewCoords: '',
    placeId: '',
    ftid: '',
    applePlaceId: ''
  };

  if (parsed.inputType === 'short_url') {
    const expandStart = Date.now();
    const candidates = parsed.cleanedUrl !== parsed.rawUrl ? [parsed.cleanedUrl, parsed.rawUrl] : [parsed.cleanedUrl];
    for (const cand of candidates) {
      try {
        const traced = await rv_traceRedirects(cand);
        if (traced.rateLimited) {
          rateLimitedStatus = traced.httpStatus || 429;
          break;
        }
        finalUrl = traced.finalUrl;
        hops += traced.hops;
        earlyStopped = earlyStopped || traced.earlyStopped;
        clues = traced.clues;
        if (traced.prefetchedHead) prefetchedHead = traced.prefetchedHead;
        if (clues.isRoute || clues.rawQuery || clues.pinCoords || clues.placeId) break;
      } catch (e) {}
    }
    timingBreakdown.expandMs = Date.now() - expandStart;

    if (rateLimitedStatus && !parsed.leadingText) {
      return {
        result: {
          ok: false,
          status: 'FAILED',
          errorCode: 'RATE_LIMITED',
          error: `Google 短網址暫時限流 (HTTP ${rateLimitedStatus})`,
          timingMs: Date.now() - startTs,
          finalUrl
        },
        timingBreakdown
      };
    }

    const needsMeta = !rateLimitedStatus && !clues.isRoute && !clues.placeId && (
      (!clues.rawQuery && !clues.pinCoords) ||
      (clues.provider === 'apple' && !clues.rawQuery)
    );
    if (needsMeta) {
      const metaStart = Date.now();
      let meta = null;

      if (prefetchedHead) {
        meta = await rv_parseMetaFromHeadHtml(prefetchedHead, finalUrl);
        if (meta && (meta.title || meta.imgCoords)) reusedHead = true;
      }

      if (!meta || (!meta.title && !meta.imgCoords)) {
        const headerOrder = clues.provider === 'apple'
          ? [APPLE_WEB_HEADERS, SHORTLINK_HEADERS, PREVIEW_BOT_HEADERS]
          : [PREVIEW_BOT_HEADERS];
        for (const hdr of headerOrder) {
          meta = await rv_fetchMetaHeadViaRewriter(finalUrl || parsed.cleanedUrl, hdr);
          if (meta && (meta.title || meta.imgCoords)) {
            usedBotMeta = true;
            break;
          }
        }
      }

      if (meta) {
        if (meta.finalUrl && !rv_isShortMapsUrl(meta.finalUrl)) finalUrl = meta.finalUrl;
        const metaClues = rv_extractUrlClues(finalUrl);
        clues = {
          ...clues,
          ...metaClues,
          rawQuery: clues.rawQuery || metaClues.rawQuery || meta.title || '',
          extraAddress: clues.extraAddress || metaClues.extraAddress || '',
          pinCoords: clues.pinCoords || metaClues.pinCoords || meta.imgCoords || '',
          viewCoords: clues.viewCoords || metaClues.viewCoords || '',
          placeId: clues.placeId || metaClues.placeId || ''
        };
      }
      timingBreakdown.metaMs = Date.now() - metaStart;
    }
  } else if (parsed.inputType === 'long_url') {
    clues = rv_extractUrlClues(finalUrl);
    const needsMeta = !clues.isRoute && !clues.placeId && (
      (!clues.rawQuery && !clues.pinCoords) ||
      (clues.provider === 'apple' && !clues.rawQuery)
    );
    if (needsMeta) {
      const metaStart = Date.now();
      let meta = null;
      const headerOrder = clues.provider === 'apple'
        ? [APPLE_WEB_HEADERS, SHORTLINK_HEADERS, PREVIEW_BOT_HEADERS]
        : [PREVIEW_BOT_HEADERS];
      for (const hdr of headerOrder) {
        meta = await rv_fetchMetaHeadViaRewriter(finalUrl, hdr);
        if (meta && (meta.title || meta.imgCoords)) break;
      }
      if (meta) {
        usedBotMeta = true;
        if (!clues.rawQuery && meta.title) clues.rawQuery = meta.title;
        if (!clues.pinCoords && meta.imgCoords) clues.pinCoords = meta.imgCoords;
      }
      timingBreakdown.metaMs = Date.now() - metaStart;
    }
  }

  if (clues.isRoute) {
    return {
      result: {
        ok: true,
        status: 'ROUTE',
        provider: clues.provider,
        source: clues.provider === 'apple' ? 'apple-maps-dir' : 'redirect-dir',
        cached: false,
        timingMs: Date.now() - startTs,
        finalUrl,
        routeStops: clues.routeStops || [],
        debug: {
          inputType: parsed.inputType,
          provider: clues.provider,
          cleanedUrl: parsed.cleanedUrl,
          hops,
          earlyStopped,
          usedBotMeta,
          reusedHead,
          timingBreakdown
        }
      },
      timingBreakdown
    };
  }

  if (!apiKey) {
    return {
      result: {
        ok: false,
        status: 'FAILED',
        errorCode: 'MISSING_PLACES_KEY',
        error: 'Worker 尚未設定 GOOGLE_PLACES_API_KEY',
        timingMs: Date.now() - startTs,
        finalUrl
      },
      timingBreakdown
    };
  }

  const placesStart = Date.now();
  const placesDiag = { lastError: null };
  let chosen = null;
  let candidatesList = [];
  let rawQueryUsed = '';
  let distanceMeters = null;
  let warning = '';

  const biasCoords = clues.pinCoords || clues.viewCoords;

  if (clues.placeId) {
    chosen = await rv_placesGetById(clues.placeId, apiKey, placesDiag);
    rawQueryUsed = `placeId:${clues.placeId}`;
  }

  if (!chosen) {
    const queryVariants = rv_buildQueryVariants(clues.rawQuery, parsed.leadingText, clues.extraAddress);
    for (const qv of queryVariants) {
      const maxRes = parsed.inputType === 'text' ? 5 : 3;
      const hits = await rv_placesSearchText(qv, biasCoords, apiKey, maxRes, placesDiag);
      if (hits.length > 0) {
        rawQueryUsed = qv;
        candidatesList = hits;
        if (clues.pinCoords) {
          const scored = hits.map(h => ({
            place: h,
            dist: h.coords ? rv_haversineMeters(clues.pinCoords, h.coords) : 999999
          })).sort((a, b) => a.dist - b.dist);
          chosen = scored[0].place;
          distanceMeters = scored[0].dist < 999999 ? scored[0].dist : null;
          if (distanceMeters !== null && distanceMeters > 500) {
            warning = `DISTANCE_MISMATCH_${distanceMeters}M`;
          }
        } else {
          chosen = hits[0];
        }
        break;
      }
    }
  }

  if (!chosen && (clues.pinCoords || clues.viewCoords)) {
    const fallbackCoords = clues.pinCoords || clues.viewCoords;
    chosen = await rv_placesSearchNearby(fallbackCoords, apiKey, placesDiag);
    if (chosen) rawQueryUsed = `nearby:${fallbackCoords}`;
  }
  timingBreakdown.placesMs = Date.now() - placesStart;

  if (!chosen) {
    return {
      result: {
        ok: false,
        status: 'FAILED',
        errorCode: rateLimitedStatus ? 'RATE_LIMITED' : 'NO_MATCH',
        error: rateLimitedStatus
          ? `Google 短網址暫時限流 (HTTP ${rateLimitedStatus})`
          : '無法從 Google Places 查得符合的台灣地點',
        provider: clues.provider,
        cached: false,
        timingMs: Date.now() - startTs,
        finalUrl,
        debug: {
          inputType: parsed.inputType,
          provider: clues.provider,
          cleanedUrl: parsed.cleanedUrl,
          hops,
          earlyStopped,
          usedBotMeta,
          reusedHead,
          extractedRawQuery: clues.rawQuery,
          extraAddress: clues.extraAddress,
          leadingText: parsed.leadingText,
          pinCoords: clues.pinCoords,
          viewCoords: clues.viewCoords,
          placesApiError: placesDiag.lastError,
          timingBreakdown
        }
      },
      timingBreakdown
    };
  }

  const isAmbiguous = parsed.inputType === 'text' && candidatesList.length > 1;
  const responseObj = {
    ok: true,
    status: isAmbiguous ? 'AMBIGUOUS' : 'RESOLVED',
    provider: clues.provider,
    warning,
    source: 'google-places-api',
    cached: false,
    timingMs: Date.now() - startTs,
    finalUrl,
    ...chosen,
    candidates: candidatesList.map(c => ({
      placeId: c.placeId,
      title: c.title,
      address: c.address,
      coords: c.coords,
      rating: c.rating
    })),
    debug: {
      inputType: parsed.inputType,
      provider: clues.provider,
      cleanedUrl: parsed.cleanedUrl,
      hops,
      earlyStopped,
      usedBotMeta,
      reusedHead,
      rawQueryUsed,
      coordType: clues.pinCoords ? 'exact_pin' : (clues.viewCoords ? 'view_bias' : 'places_api'),
      distanceMeters,
      timingBreakdown
    }
  };

  if (!warning) {
    memCacheSet(cacheKey, responseObj);
  }

  return { result: responseObj, timingBreakdown };
}

async function rv_handleResolve(rawInput, env, opts = {}) {
  const startTs = Date.now();
  const pushTiming = (tb) => {
    if (!Array.isArray(opts.timingMetrics)) return;
    opts.timingMetrics.push(
      `cache;dur=${tb.cacheMs || 0}`,
      `expand;dur=${tb.expandMs || 0}`,
      `meta;dur=${tb.metaMs || 0}`,
      `places;dur=${tb.placesMs || 0}`,
      `total;dur=${Date.now() - startTs}`
    );
  };

  const parsed = rv_parseRawInput(rawInput);
  const cacheTarget = parsed.inputType === 'text'
    ? parsed.leadingText.toLowerCase()
    : (parsed.provider === 'apple' && parsed.inputType === 'long_url'
      ? rv_normalizeAppleLongUrlForCache(parsed.cleanedUrl)
      : parsed.cleanedUrl);
  const cacheKey = `rv:v4:${cacheTarget}`;

  // 1. 0ms 記憶體快取命中
  if (!opts.nocache) {
    const cached = memCacheGet(cacheKey);
    if (cached) {
      pushTiming({ cacheMs: 0, expandMs: 0, metaMs: 0, placesMs: 0 });
      return { ...cached, cached: true, timingMs: Date.now() - startTs };
    }
  }

  // 2. 併發去重：同一個連結正在解析中就直接等待同一趟結果
  if (!opts.nocache && IN_FLIGHT_RESOLVE.has(cacheKey)) {
    const { result, timingBreakdown } = await IN_FLIGHT_RESOLVE.get(cacheKey);
    pushTiming(timingBreakdown);
    return { ...structuredClone(result), cached: true, timingMs: Date.now() - startTs };
  }

  const execPromise = rv_executeResolveCore(parsed, cacheKey, env);
  if (!opts.nocache) IN_FLIGHT_RESOLVE.set(cacheKey, execPromise);

  try {
    const { result, timingBreakdown } = await execPromise;
    pushTiming(timingBreakdown);
    return { ...structuredClone(result), timingMs: Date.now() - startTs };
  } finally {
    if (!opts.nocache && IN_FLIGHT_RESOLVE.get(cacheKey) === execPromise) {
      IN_FLIGHT_RESOLVE.delete(cacheKey);
    }
  }
}