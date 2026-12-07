// =========================================================================
// 雙人即時 Web Push 引擎（@block65/webcrypto-web-push — VAPID ES256 + RFC 8291 aes128gcm）
// 支援：
// 1. POST /push/subscribe — 訂閱／退訂／未讀歸零（依房間與角色隔離，支援多裝置上限 3 台）
// 2. POST /push/notify    — 加密推播派發（同房 topic + tag 摺疊防連環震動、404/410 自動清除、每房限流）
// =========================================================================

import { buildPushPayload } from '@block65/webcrypto-web-push';

const ROOM_ID_RE = /^[A-Z0-9]{4,12}$/;
const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{6,48}$/;
const ALLOWED_ROLES = new Set(['p1', 'p2']);
const ALLOWED_ACTION_TYPES = new Set(['spot_add', 'spot_note', 'spot_vote', 'route_update']);
const MAX_DEVICES_PER_ROLE = 3;

// 每房滑動視窗頻率限制（60 秒內最多 12 次推播，防異常連打）
const PUSH_RATE_WINDOW_MS = 60 * 1000;
const PUSH_RATE_MAX_PER_WINDOW = 12;
const PUSH_RATE_BUCKETS = new Map();

function sanitizePlain(raw, maxLen) {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeRoomId(raw) {
  const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_ID_RE.test(clean) ? clean : '';
}

function normalizeRole(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  return ALLOWED_ROLES.has(clean) ? clean : '';
}

function normalizeDeviceId(raw) {
  const clean = String(raw || '').trim();
  return DEVICE_ID_RE.test(clean) ? clean : '';
}

function getPartnerRole(role) {
  return role === 'p1' ? 'p2' : 'p1';
}

function checkRoomPushRateLimit(roomId) {
  const now = Date.now();
  const cutoff = now - PUSH_RATE_WINDOW_MS;
  let arr = PUSH_RATE_BUCKETS.get(roomId);
  if (!arr) {
    arr = [];
    PUSH_RATE_BUCKETS.set(roomId, arr);
  }
  while (arr.length > 0 && arr[0] < cutoff) arr.shift();
  if (arr.length >= PUSH_RATE_MAX_PER_WINDOW) {
    return false;
  }
  arr.push(now);
  if (PUSH_RATE_BUCKETS.size > 200) {
    for (const [k, list] of PUSH_RATE_BUCKETS.entries()) {
      if (!list.length || list[list.length - 1] < cutoff) PUSH_RATE_BUCKETS.delete(k);
    }
  }
  return true;
}

function validateSubscriptionObject(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = sub.keys && typeof sub.keys.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = sub.keys && typeof sub.keys.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!endpoint.startsWith('https://') || endpoint.length > 1024) return null;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  if (!p256dh || p256dh.length > 256 || !auth || auth.length > 256) return null;

  return {
    endpoint,
    keys: { p256dh, auth }
  };
}

function buildNotificationCopy({ actionType, actorName, spotName, preview, roomTitle, unreadCount }) {
  const actor = sanitizePlain(actorName, 24) || '旅伴';
  const spot = sanitizePlain(spotName, 60);
  const notePreview = sanitizePlain(preview, 72);
  const title = sanitizePlain(roomTitle, 40) || '約會地圖';

  let body = '';
  if (actionType === 'spot_add') {
    body = spot ? `${actor} 新增了「${spot}」` : `${actor} 新增了一筆地點`;
  } else if (actionType === 'spot_note') {
    if (spot && notePreview) body = `${actor} 在「${spot}」更新備註：${notePreview}`;
    else if (spot) body = `${actor} 更新了「${spot}」的備註`;
    else body = `${actor} 更新了行程備註`;
  } else if (actionType === 'spot_vote') {
    body = spot ? `${actor} 標記想去「${spot}」` : `${actor} 更新了想去投票`;
  } else {
    body = `${actor} 更新了行程路線`;
  }

  if (unreadCount > 1) {
    body = `${body}（${unreadCount} 項未讀更新）`;
  }
  return { title, body };
}

export async function push_handleSubscribe(request, env, buildFirebaseUrl, fetchWithTimeout, reply) {
  let body = null;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: '無效的 JSON 內容' }, 400);
  }

  const roomId = normalizeRoomId(body && body.roomId);
  const role = normalizeRole(body && body.role);
  const deviceId = normalizeDeviceId(body && body.deviceId);
  const action = String((body && body.action) || 'subscribe').trim().toLowerCase();

  if (!roomId || !role) {
    return reply({ ok: false, error: '缺少有效的房號或角色' }, 400);
  }

  // 1. 清除未讀計數（開房或切回前景時呼叫）
  if (action === 'clear-unread') {
    const clearUrl = buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${role}/unreadCount.json`);
    const res = await fetchWithTimeout(clearUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '0'
    }, 4500);
    if (!res.ok) {
      return reply({ ok: false, error: `FIREBASE_CLEAR_HTTP_${res.status}` }, 502);
    }
    return reply({ ok: true, action: 'clear-unread', roomId, role, unreadCount: 0 });
  }

  if (!deviceId) {
    return reply({ ok: false, error: '缺少有效的裝置識別碼' }, 400);
  }

  const devicePath = `/roomPushSubs/${encodeURIComponent(roomId)}/${role}/devices/${encodeURIComponent(deviceId)}.json`;

  // 2. 取消訂閱
  if (action === 'unsubscribe') {
    const delRes = await fetchWithTimeout(buildFirebaseUrl(env, devicePath), { method: 'DELETE' }, 4500);
    if (!delRes.ok && delRes.status !== 404) {
      return reply({ ok: false, error: `FIREBASE_DELETE_HTTP_${delRes.status}` }, 502);
    }
    return reply({ ok: true, action: 'unsubscribe', roomId, role, deviceId });
  }

  // 3. 註冊／更新訂閱
  const validSub = validateSubscriptionObject(body && body.subscription);
  if (!validSub) {
    return reply({ ok: false, error: '無效的推播訂閱物件' }, 400);
  }

  const now = Date.now();
  const record = {
    endpoint: validSub.endpoint,
    keys: validSub.keys,
    updatedAt: now
  };

  const putRes = await fetchWithTimeout(buildFirebaseUrl(env, devicePath), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record)
  }, 5000);

  if (!putRes.ok) {
    return reply({ ok: false, error: `FIREBASE_PUT_HTTP_${putRes.status}` }, 502);
  }

  // 同步更新角色層時間戳並維持單角色最多 3 台裝置（自動掃除最舊裝置避免堆積）
  try {
    const devicesRes = await fetchWithTimeout(
      buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${role}/devices.json`),
      { method: 'GET' },
      3500
    );
    if (devicesRes.ok) {
      const devicesObj = await devicesRes.json();
      if (devicesObj && typeof devicesObj === 'object') {
        const entries = Object.entries(devicesObj)
          .filter(([, v]) => v && typeof v === 'object')
          .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0));
        const staleIds = entries.slice(MAX_DEVICES_PER_ROLE).map(([id]) => id);
        await Promise.allSettled(
          staleIds.map((staleId) => fetchWithTimeout(
            buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${role}/devices/${encodeURIComponent(staleId)}.json`),
            { method: 'DELETE' },
            3000
          ))
        );
      }
    }
  } catch {
    // 掃除失敗不影響主流程
  }

  return reply({ ok: true, action: 'subscribe', roomId, role, deviceId, updatedAt: now });
}

export async function push_dispatchToPartner(params, env, ctx, buildFirebaseUrl, fetchWithTimeout) {
  if (!env || !env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) {
    return { ok: false, skipped: true, reason: 'missing_vapid_secret' };
  }

  let vapidPrivateKey = '';
  try {
    const parsedJwk = typeof env.VAPID_PRIVATE_JWK === 'string'
      ? JSON.parse(env.VAPID_PRIVATE_JWK)
      : env.VAPID_PRIVATE_JWK;
    vapidPrivateKey = parsedJwk && typeof parsedJwk.d === 'string' ? parsedJwk.d : '';
  } catch {
    vapidPrivateKey = '';
  }
  if (!vapidPrivateKey) {
    return { ok: false, skipped: true, reason: 'invalid_vapid_private_jwk' };
  }

  const roomId = normalizeRoomId(params && params.roomId);
  const actorRole = normalizeRole(params && params.actorRole);
  const actionType = ALLOWED_ACTION_TYPES.has(params && params.actionType)
    ? params.actionType
    : 'spot_add';

  if (!roomId || !actorRole) {
    return { ok: false, skipped: true, reason: 'invalid_room_or_role' };
  }

  if (!checkRoomPushRateLimit(roomId)) {
    return { ok: true, throttled: true, sent: 0 };
  }

  const targetRole = getPartnerRole(actorRole);
  const roleUrl = buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${targetRole}.json`);
  const roleRes = await fetchWithTimeout(roleUrl, { method: 'GET' }, 4000);
  if (!roleRes.ok) {
    return { ok: false, error: `FIREBASE_READ_HTTP_${roleRes.status}` };
  }

  const roleData = await roleRes.json();
  const devicesObj = roleData && roleData.devices && typeof roleData.devices === 'object'
    ? roleData.devices
    : null;
  if (!devicesObj) {
    return { ok: true, sent: 0, reason: 'no_subscribers' };
  }

  const validDevices = Object.entries(devicesObj)
    .map(([deviceId, rec]) => ({ deviceId, sub: validateSubscriptionObject(rec) }))
    .filter((item) => item.sub !== null);

  if (validDevices.length === 0) {
    return { ok: true, sent: 0, reason: 'no_valid_subscribers' };
  }

  const nextUnread = Math.min(99, (Number(roleData.unreadCount) || 0) + 1);
  const spotId = sanitizePlain(params && params.spotId, 64);
  const copy = buildNotificationCopy({
    actionType,
    actorName: params && params.actorName,
    spotName: params && params.spotName,
    preview: params && params.preview,
    roomTitle: params && params.roomTitle,
    unreadCount: nextUnread
  });

  const payload = {
    title: copy.title,
    body: copy.body,
    roomId,
    spotId,
    actionType,
    tag: `date-map-room-${roomId}`,
    badgeCount: nextUnread,
    ts: Date.now()
  };

  const adminContact = (env.VAPID_SUBJECT && String(env.VAPID_SUBJECT).trim()) || 'mailto:h3577668@gmail.com';
  // RFC 8030 Topic 限制 <= 32 位元組英數與 -_，用於 APNs/FCM 端同房摺疊防連環震動
  const topic = `dm-${roomId}`.slice(0, 32);

  // 先非同步更新未讀數
  const updateUnreadTask = fetchWithTimeout(
    buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${targetRole}/unreadCount.json`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: String(nextUnread)
    },
    4000
  ).catch(() => {});

  const expiredDeviceIds = [];
  let sentCount = 0;
  let failedCount = 0;

  const vapidKeys = {
    subject: adminContact,
    publicKey: String(env.VAPID_PUBLIC_KEY).trim(),
    privateKey: vapidPrivateKey
  };

  await Promise.allSettled(
    validDevices.map(async ({ deviceId, sub }) => {
      try {
        const pushReq = await buildPushPayload(
          {
            data: payload,
            options: {
              ttl: 86400,
              urgency: 'normal',
              topic
            }
          },
          {
            endpoint: sub.endpoint,
            expirationTime: null,
            keys: sub.keys
          },
          vapidKeys
        );

        const pushRes = await fetchWithTimeout(sub.endpoint, {
          method: 'POST',
          headers: pushReq.headers,
          body: pushReq.body
        }, 8000);

        if (pushRes.ok || pushRes.status === 201 || pushRes.status === 202) {
          sentCount++;
        } else if (pushRes.status === 404 || pushRes.status === 410) {
          expiredDeviceIds.push(deviceId);
        } else {
          failedCount++;
          console.error(`[push] delivery failed HTTP ${pushRes.status} (room=${roomId}, role=${targetRole}, dev=${deviceId})`);
        }
      } catch (err) {
        failedCount++;
        console.error(`[push] send error (room=${roomId}, dev=${deviceId}):`, err && err.message ? err.message : err);
      }
    })
  );

  // 404 / 410 過期訂閱自動掃除
  const pruneTasks = expiredDeviceIds.map((deviceId) => fetchWithTimeout(
    buildFirebaseUrl(env, `/roomPushSubs/${encodeURIComponent(roomId)}/${targetRole}/devices/${encodeURIComponent(deviceId)}.json`),
    { method: 'DELETE' },
    4000
  ).catch(() => {}));

  const bgWork = Promise.allSettled([updateUnreadTask, ...pruneTasks]);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(bgWork);
  } else {
    await bgWork;
  }

  return {
    ok: true,
    roomId,
    targetRole,
    sent: sentCount,
    failed: failedCount,
    pruned: expiredDeviceIds.length,
    unreadCount: nextUnread
  };
}

export async function push_handleNotify(request, env, ctx, buildFirebaseUrl, fetchWithTimeout, reply) {
  let body = null;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: '無效的 JSON 內容' }, 400);
  }

  const roomId = normalizeRoomId(body && body.roomId);
  const actorRole = normalizeRole(body && body.actorRole);
  if (!roomId || !actorRole) {
    return reply({ ok: false, error: '缺少有效的房號或發送角色' }, 400);
  }

  const result = await push_dispatchToPartner(body, env, ctx, buildFirebaseUrl, fetchWithTimeout);
  return reply(result, result.ok ? 200 : 502);
}
