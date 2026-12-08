// ============================================================
// PWA 獨立安裝、Service Worker 靜默更新、桌面捷徑、動態狀態列、
// 連線監控、情境式螢幕常亮鎖、原生分享與零重整房間號還原模組
// ============================================================

const LAST_ROOM_STORAGE_KEY = 'date_map_last_room';
const PINNED_PWA_ROOM_KEY = 'date_map_pwa_pinned_room';
const PWA_SESSION_ACTIVE_KEY = 'date_map_pwa_session_active';
const SW_UPDATE_MIN_INTERVAL_MS = 30 * 60 * 1000;
const THEME_COLOR_DEBOUNCE_MS = 40;
const WAKE_LOCK_IDLE_TIMEOUT_MS = 8 * 60 * 1000;

// 記錄冷啟動當下的原始網址，避免 launchQueue 重播首次啟動 URL 造成 share_target／捷徑重複觸發
const INITIAL_BOOT_URL = (typeof window !== 'undefined' && window.location) ? window.location.href : '';
const MODULE_BOOT_TS = Date.now();

export const PWA_THEME_COLORS = Object.freeze({
  default: '#E9EDF2',
  memory: '#F3ECE1',
  'sort-dim': '#9FA4AE',
  dark: '#0F172A',
  'dark-memory': '#1E1610',
  'dark-sort-dim': '#070B14'
});

let deferredInstallPrompt = null;
let lastSwUpdateCheckAt = 0;

// 動態 <meta name="theme-color"> 協調狀態
let lastAppliedThemeColor = '';
let pendingThemeColor = '';
let themeColorDebounceTimer = null;

// 情境式 Wake Lock 狀態
const activeWakeLockContexts = new Set();
let wakeLockSentinel = null;
let wakeLockRequestInFlight = false;
let wakeLockListenersBound = false;
let wakeLockIdleTimer = null;

function sanitizeRoomCode(raw) {
  const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 4 && clean.length <= 12 ? clean : '';
}

export function rememberRoomCode(roomId) {
  const clean = sanitizeRoomCode(roomId);
  if (!clean) return '';
  try {
    localStorage.setItem(LAST_ROOM_STORAGE_KEY, clean);
  } catch {
    // 忽略私密瀏覽模式儲存限制
  }
  return clean;
}

function readLastRoomCode() {
  try {
    return sanitizeRoomCode(localStorage.getItem(LAST_ROOM_STORAGE_KEY));
  } catch {
    return '';
  }
}

function readPinnedPwaRoom() {
  try {
    return sanitizeRoomCode(localStorage.getItem(PINNED_PWA_ROOM_KEY));
  } catch {
    return '';
  }
}

function rememberPinnedPwaRoom(roomId) {
  const clean = sanitizeRoomCode(roomId);
  if (!clean) return;
  try {
    localStorage.setItem(PINNED_PWA_ROOM_KEY, clean);
  } catch {
    // 忽略私密瀏覽模式儲存限制
  }
}

function hasLocalRoomHistory(roomId) {
  const clean = sanitizeRoomCode(roomId);
  if (!clean) return false;
  try {
    if (localStorage.getItem(`dp_room_${clean}`)) return true;
    const cabinetRaw = localStorage.getItem('date_map_cabinet_v1');
    if (cabinetRaw && cabinetRaw.toUpperCase().includes(clean)) return true;
  } catch {
    // 忽略儲存限制
  }
  return false;
}

function isFreshPwaColdLaunch() {
  try {
    const alreadyActive = sessionStorage.getItem(PWA_SESSION_ACTIVE_KEY) === '1';
    sessionStorage.setItem(PWA_SESSION_ACTIVE_KEY, '1');
    if (alreadyActive) return false;
    const navEntries = typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
      ? performance.getEntriesByType('navigation')
      : null;
    const navType = navEntries && navEntries[0] ? navEntries[0].type : '';
    if (navType === 'reload') return false;
    return true;
  } catch {
    return true;
  }
}

export function isStandalonePwa() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (typeof navigator !== 'undefined' && navigator.standalone === true) return true;
  } catch {
    // 忽略受限環境
  }
  return false;
}

function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isIosSafariBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIosDevice() && isSafari;
}

/**
 * 必須於初始化 Google Maps 與 Firebase 之前同步呼叫：
 * 1. 若網址缺少 ?room= 參數且本機有上次房間紀錄，透過 history.replaceState 無刷新補齊網址參數。
 * 2. 若由主畫面獨立 PWA 冷啟動，且桌面圖示寫死了安裝當下的舊 ?room=（常見於 iOS 加入主畫面或捷徑安裝），
 *    優先還原本機上一次使用的房號，避免每次開 PWA 都被拉回安裝時的舊地圖。
 */
export function restoreLastRoomWithoutReload() {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = sanitizeRoomCode(params.get('room'));
    const savedRoom = readLastRoomCode();
    const standalone = isStandalonePwa();
    const isIosStandalone = Boolean(typeof navigator !== 'undefined' && navigator.standalone === true);

    if (urlRoom) {
      if (standalone) {
        const coldLaunch = isFreshPwaColdLaunch();
        const pinnedRoom = readPinnedPwaRoom();

        // 首次由寫死房號的 PWA 啟動時先記下圖示綁定的房號
        if (coldLaunch && !pinnedRoom && (!savedRoom || savedRoom === urlRoom)) {
          rememberPinnedPwaRoom(urlRoom);
        }

        // iOS Standalone 絕不會攔截外部連結，冷啟動帶 ?room= 一律是安裝時寫死的舊圖示網址；
        // 非 iOS Standalone（Android/Desktop）則於命中已記錄圖示房號或本機既有舊房號時優先還原上次房號，
        // 同時保留點擊旅伴「全新陌生邀請連結」深層開啟的能力。
        const isStalePinnedLaunch = coldLaunch && savedRoom && savedRoom !== urlRoom && (
          isIosStandalone
          || urlRoom === pinnedRoom
          || hasLocalRoomHistory(urlRoom)
        );

        if (isStalePinnedLaunch) {
          rememberPinnedPwaRoom(urlRoom);
          params.set('room', savedRoom);
          const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash || ''}`;
          if (window.history && typeof window.history.replaceState === 'function') {
            window.history.replaceState(null, '', nextUrl);
          }
          return savedRoom;
        }
      }

      rememberRoomCode(urlRoom);
      return urlRoom;
    }

    if (standalone) {
      isFreshPwaColdLaunch();
    }

    if (savedRoom) {
      params.set('room', savedRoom);
      const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash || ''}`;
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', nextUrl);
      }
      return savedRoom;
    }
  } catch {
    // 忽略 file:// 或特殊環境限制
  }
  return '';
}

/**
 * 消費 PWA 桌面長按捷徑參數（?action=add / ?action=new / ?action=nav），
 * 預設以 replaceState 清除避免重新整理重複觸發；若傳入 searchOverride 則僅解析不改寫網址列（供 launchQueue 使用）
 */
export function consumePwaShortcutAction(searchOverride) {
  try {
    const isOverride = typeof searchOverride === 'string';
    const params = new URLSearchParams(isOverride ? searchOverride : window.location.search);
    const raw = String(params.get('action') || '').trim().toLowerCase();
    if (raw !== 'add' && raw !== 'new' && raw !== 'nav') return '';
    if (!isOverride) {
      params.delete('action');
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', nextUrl);
      }
    }
    return raw;
  } catch {
    return '';
  }
}

/**
 * 動態協調 <meta name="theme-color">（內建去重與防抖鎖，避免頻繁寫入 <head> 導致狀態列閃爍）
 * 支援模式：'default'（一般地圖）、'memory'（回憶暖金）、'sort-dim'（排序暗幕）或自訂 #HEX 色票
 * 嚴禁於 touchmove / 彈簧動畫幀內呼叫，僅於模式切換或抽屜落地點觸發
 */
export function setAppThemeColor(mode, options) {
  if (typeof document === 'undefined') return '';
  const raw = String(mode || 'default').trim();
  const nextColor = PWA_THEME_COLORS[raw] || (/^#[0-9a-fA-F]{3,8}$/.test(raw) ? raw : PWA_THEME_COLORS.default);

  if (!lastAppliedThemeColor) {
    const existing = document.querySelector('meta[name="theme-color"]');
    if (existing) {
      lastAppliedThemeColor = String(existing.getAttribute('content') || '').trim();
    }
  }

  if (nextColor === lastAppliedThemeColor) {
    if (themeColorDebounceTimer) {
      clearTimeout(themeColorDebounceTimer);
      themeColorDebounceTimer = null;
    }
    pendingThemeColor = '';
    return nextColor;
  }

  const applyNow = (color) => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    if (meta.getAttribute('content') !== color) {
      meta.setAttribute('content', color);
    }
    lastAppliedThemeColor = color;
    pendingThemeColor = '';
  };

  if (options && options.immediate) {
    if (themeColorDebounceTimer) {
      clearTimeout(themeColorDebounceTimer);
      themeColorDebounceTimer = null;
    }
    applyNow(nextColor);
    return nextColor;
  }

  if (pendingThemeColor === nextColor && themeColorDebounceTimer) {
    return nextColor;
  }
  pendingThemeColor = nextColor;
  if (themeColorDebounceTimer) clearTimeout(themeColorDebounceTimer);
  themeColorDebounceTimer = setTimeout(() => {
    themeColorDebounceTimer = null;
    if (pendingThemeColor) applyNow(pendingThemeColor);
  }, THEME_COLOR_DEBOUNCE_MS);
  return nextColor;
}

/**
 * 統一離線與回前景連線探測：去重 online／offline 事件並補抓背景掛起期間的斷線切換
 */
export function initNetworkStatusMonitor(callbacks) {
  if (typeof window === 'undefined') return () => {};
  const onOffline = callbacks && typeof callbacks.onOffline === 'function' ? callbacks.onOffline : null;
  const onOnline = callbacks && typeof callbacks.onOnline === 'function' ? callbacks.onOnline : null;
  let lastOnlineState = (typeof navigator === 'undefined' || navigator.onLine !== false);

  const handleOffline = () => {
    if (!lastOnlineState) return;
    lastOnlineState = false;
    if (onOffline) onOffline({ initial: false });
  };

  const handleOnline = () => {
    if (lastOnlineState) return;
    lastOnlineState = true;
    if (onOnline) onOnline({ resumed: false });
  };

  const handleVisibility = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    const isNowOnline = (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (isNowOnline === lastOnlineState) return;
    lastOnlineState = isNowOnline;
    if (isNowOnline) {
      if (onOnline) onOnline({ resumed: true });
    } else if (onOffline) {
      onOffline({ initial: false, resumed: true });
    }
  };

  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  if (!lastOnlineState && onOffline) {
    onOffline({ initial: true });
  }

  return () => {
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('online', handleOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

function clearWakeLockIdleTimer() {
  if (wakeLockIdleTimer) {
    clearTimeout(wakeLockIdleTimer);
    wakeLockIdleTimer = null;
  }
}

async function releaseWakeLockNow() {
  clearWakeLockIdleTimer();
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  if (!sentinel) return;
  try {
    await sentinel.release();
  } catch {
    // 忽略系統已先行釋放的狀態
  }
}

function armWakeLockIdleTimer() {
  clearWakeLockIdleTimer();
  if (activeWakeLockContexts.size === 0) return;
  wakeLockIdleTimer = setTimeout(() => {
    wakeLockIdleTimer = null;
    releaseWakeLockNow();
  }, WAKE_LOCK_IDLE_TIMEOUT_MS);
}

async function requestWakeLockIfNeeded() {
  if (activeWakeLockContexts.size === 0) return false;
  if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
    return false;
  }
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  if (wakeLockSentinel || wakeLockRequestInFlight) {
    armWakeLockIdleTimer();
    return Boolean(wakeLockSentinel);
  }
  wakeLockRequestInFlight = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    // 申請期間若情境已被關閉或退到背景，立即釋放避免殘留鎖定
    if (activeWakeLockContexts.size === 0 || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) {
      try { await sentinel.release(); } catch {}
      return false;
    }
    wakeLockSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
      }
    }, { once: true });
    armWakeLockIdleTimer();
    return true;
  } catch {
    // 低電量模式、省電策略或系統拒絕一律靜默處理
    return false;
  } finally {
    wakeLockRequestInFlight = false;
  }
}

function ensureWakeLockListeners() {
  if (wakeLockListenersBound || typeof document === 'undefined') return;
  wakeLockListenersBound = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (activeWakeLockContexts.size > 0) {
        requestWakeLockIfNeeded();
      }
    } else {
      releaseWakeLockNow();
    }
  });

  const onUserActivity = () => {
    if (activeWakeLockContexts.size === 0) return;
    if (wakeLockSentinel) {
      armWakeLockIdleTimer();
    } else if (document.visibilityState === 'visible') {
      requestWakeLockIfNeeded();
    }
  };
  document.addEventListener('pointerdown', onUserActivity, { passive: true });
  document.addEventListener('keydown', onUserActivity, { passive: true });
}

/**
 * 情境式螢幕常亮鎖（僅限主動排程等明確情境啟用，退背景即釋放、閒置 8 分鐘自動釋放）
 */
export function setWakeLockContext(contextKey, active) {
  const key = String(contextKey || '').trim();
  if (!key) return;
  ensureWakeLockListeners();
  if (active) {
    activeWakeLockContexts.add(key);
    requestWakeLockIfNeeded();
  } else {
    activeWakeLockContexts.delete(key);
    if (activeWakeLockContexts.size === 0) {
      releaseWakeLockNow();
    }
  }
}

function shouldPreferNativeShare() {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  try {
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch {}
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod/i.test(ua);
}

/**
 * 原生分享與剪貼簿無縫降級封裝：
 * 行動端優先喚起系統分享表單（直丟 LINE／iMessage），使用者取消回傳 'cancelled'（不誤觸複製）；
 * 桌機或不支援環境無縫降級呼叫 fallbackCopyFn（或 Clipboard API）。
 */
export async function shareContentOrCopy(payload, fallbackCopyFn) {
  const data = payload || {};
  const title = data.title ? String(data.title) : '';
  const text = data.text ? String(data.text) : '';
  const url = data.url ? String(data.url) : '';
  const copyText = data.copyText !== undefined ? String(data.copyText) : (text || url || title);

  if (data.forceNative || shouldPreferNativeShare()) {
    const shareData = {};
    if (title) shareData.title = title;
    if (text) shareData.text = text;
    if (url) shareData.url = url;

    const canUseShare = Object.keys(shareData).length > 0 && (
      typeof navigator.canShare !== 'function' || navigator.canShare(shareData)
    );
    if (canUseShare) {
      try {
        await navigator.share(shareData);
        return { outcome: 'shared' };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { outcome: 'cancelled' };
        }
        // 非使用者取消的系統拒絕／不支援情況，靜默降級至剪貼簿複製
      }
    }
  }

  if (typeof fallbackCopyFn === 'function') {
    const ok = await Promise.resolve(fallbackCopyFn(copyText));
    return { outcome: ok ? 'copied' : 'failed' };
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(copyText);
      return { outcome: 'copied' };
    }
  } catch {}
  return { outcome: 'failed' };
}

/**
 * 消費 Launch Handler（focus-existing）傳入的新目標網址：
 * 讓 Android 背景已開啟的 PWA 被 share_target、桌面捷徑或外部連結喚醒時，能原地接手處理而不重複開視窗；
 * 同時自動過濾冷啟動 4 秒內重複回放的初始網址，避免重複觸發。
 */
export function initPwaLaunchQueue(onLaunch) {
  if (typeof window === 'undefined' || !window.launchQueue || typeof window.launchQueue.setConsumer !== 'function') {
    return false;
  }
  if (typeof onLaunch !== 'function') return false;

  let hasHandledFirst = false;
  window.launchQueue.setConsumer((launchParams) => {
    const rawUrl = launchParams && typeof launchParams.targetURL === 'string'
      ? launchParams.targetURL
      : '';
    if (!rawUrl) return;

    const isFirst = !hasHandledFirst;
    hasHandledFirst = true;

    // 過濾 Chromium 冷啟動時同步回放的初始網址（initApp 已先行處理）
    if (isFirst && rawUrl === INITIAL_BOOT_URL && (Date.now() - MODULE_BOOT_TS) < 4000) {
      return;
    }

    try {
      const parsed = new URL(rawUrl, window.location.href);
      onLaunch({
        url: parsed.href,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash
      });
    } catch {
      // 忽略異常網址格式
    }
  });
  return true;
}

export function getPwaInstallState() {
  if (isStandalonePwa()) return { canInstall: false, mode: 'installed' };
  const supportsWebInstall = typeof Navigator !== 'undefined' && typeof Navigator.prototype?.install === 'function';
  if (supportsWebInstall) return { canInstall: true, mode: 'web-install' };
  if (deferredInstallPrompt) return { canInstall: true, mode: 'prompt' };
  if (isIosSafariBrowser()) return { canInstall: true, mode: 'ios-hint' };
  return { canInstall: false, mode: 'unsupported' };
}

export function initPwaInstallSupport(callbacks) {
  const onChange = callbacks && typeof callbacks.onAvailabilityChange === 'function'
    ? callbacks.onAvailabilityChange
    : null;
  const emit = () => {
    if (onChange) onChange(getPwaInstallState());
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    emit();
  });

  emit();
}

export async function triggerPwaInstall() {
  const st = getPwaInstallState();
  if (!st.canInstall) return { outcome: st.mode };

  if (st.mode === 'web-install' && typeof navigator.install === 'function') {
    try {
      await navigator.install();
      return { outcome: 'accepted' };
    } catch (err) {
      if (err && err.name === 'AbortError') return { outcome: 'dismissed' };
      // 降級嘗試 beforeinstallprompt
    }
  }

  if (deferredInstallPrompt && typeof deferredInstallPrompt.prompt === 'function') {
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        deferredInstallPrompt = null;
      }
      return { outcome: (choice && choice.outcome) || 'dismissed' };
    } catch {
      return { outcome: 'dismissed' };
    }
  }

  if (st.mode === 'ios-hint') {
    return { outcome: 'ios-hint' };
  }
  return { outcome: 'unsupported' };
}

export function registerAppServiceWorker(options) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const proto = window.location && window.location.protocol;
  if (proto !== 'https:' && proto !== 'http:') return;

  const onUpdateReady = options && typeof options.onUpdateReady === 'function'
    ? options.onUpdateReady
    : null;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let updateNotified = false;
  let activeRegistration = null;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateNotified) return;
    updateNotified = true;
    if (onUpdateReady) onUpdateReady();
  });

  const doRegister = () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then((reg) => {
        activeRegistration = reg;
        cachedSwRegistration = reg;
        lastSwUpdateCheckAt = Date.now();
      })
      .catch(() => {});
  };

  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister, { once: true });
  }

  // 獨立安裝 PWA 切回前景時節流檢查更新（>= 30 分鐘一次），確保版本即時跟進不強制中斷編輯
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !activeRegistration) return;
    const now = Date.now();
    if (now - lastSwUpdateCheckAt < SW_UPDATE_MIN_INTERVAL_MS) return;
    lastSwUpdateCheckAt = now;
    try {
      activeRegistration.update().catch(() => {});
    } catch {}
  });
}

// ============================================================
// 雙人即時推播訂閱（Web Push VAPID）與桌面紅點（App Badging）控制
// ============================================================

export const VAPID_PUBLIC_KEY = 'BI8-OIT36jzdlT8rYkppRgCJwsdn2f4W515EmWzWnE51Dmik4blL44dbLK_dH632a122SBKWQI-7Y1N5mXBQmts';

const PUSH_PREF_STORAGE_KEY = 'date_map_push_enabled';
const PUSH_DEVICE_ID_KEY = 'date_map_push_device_id';
const BADGE_CLEAR_MIN_INTERVAL_MS = 3000;

let lastUnreadClearAt = 0;
let cachedSwRegistration = null;

function isSamsungInternetBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /SamsungBrowser\//i.test(navigator.userAgent || '');
}

function withStepTimeout(promise, ms, stepCode) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Step timed out: ${stepCode}`);
      err.name = stepCode;
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function getOrCreatePushDeviceId() {
  try {
    const existing = String(localStorage.getItem(PUSH_DEVICE_ID_KEY) || '').trim();
    if (/^[a-zA-Z0-9_-]{6,48}$/.test(existing)) return existing;
  } catch {}

  let rand = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {}
  if (!rand) {
    rand = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }
  const id = `dev_${rand}`.slice(0, 32);
  try {
    localStorage.setItem(PUSH_DEVICE_ID_KEY, id);
  } catch {}
  return id;
}

export function isPushNotificationSupported() {
  return Boolean(
    typeof window !== 'undefined'
    && typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && typeof Notification !== 'undefined'
  );
}

/**
 * 判斷是否顯示「對方更新時通知我」開關：
 * - iOS / iPadOS 硬性規定僅「加入主畫面的獨立 PWA」才能授權 Web Push，故 iOS 仍限定 Standalone
 * - Android（Chrome / 三星瀏覽器）與桌面瀏覽器一般分頁亦可直接授權推播，且三星瀏覽器一般分頁可繞過 WebAPK 權限彈窗卡死問題
 */
export function shouldShowPushToggle() {
  if (!isPushNotificationSupported()) return false;
  if (isIosDevice()) return isStandalonePwa();
  return true;
}

export function isPushPrefEnabled() {
  try {
    return localStorage.getItem(PUSH_PREF_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function setPushPrefEnabled(enabled) {
  try {
    localStorage.setItem(PUSH_PREF_STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
}

export function getPushStatus() {
  const supported = isPushNotificationSupported();
  const standalone = isStandalonePwa();
  const showToggle = shouldShowPushToggle();
  const permission = (supported && typeof Notification !== 'undefined')
    ? String(Notification.permission || 'default')
    : 'unsupported';
  const enabled = supported && permission === 'granted' && isPushPrefEnabled();
  return {
    supported,
    standalone,
    showToggle,
    permission,
    enabled,
    isSamsung: isSamsungInternetBrowser()
  };
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

async function postPushEndpoint(backendUrl, path, payload, keepalive = false) {
  const base = String(backendUrl || '').trim().replace(/\/+$/, '');
  if (!base) return { ok: false, error: 'missing_backend_url' };
  const controller = (!keepalive && typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
  try {
    const fetchOptions = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: Boolean(keepalive)
    };
    if (controller) fetchOptions.signal = controller.signal;
    const res = await fetch(`${base}${path}`, fetchOptions);
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = { ok: res.ok };
    }
    return { ok: Boolean(res.ok && data && data.ok !== false), status: res.status, data };
  } catch (err) {
    const isAbort = Boolean(err && err.name === 'AbortError');
    return {
      ok: false,
      status: 0,
      error: isAbort ? 'HTTP_TIMEOUT' : ((err && err.name) || 'NetworkError'),
      message: (err && err.message) || ''
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function getReadyPushRegistration() {
  if (!isPushNotificationSupported()) return null;
  let reg = null;
  try {
    reg = await withStepTimeout(navigator.serviceWorker.getRegistration(), 4000, 'SW_GET_TIMEOUT');
  } catch {}
  if (!reg) {
    try {
      reg = await withStepTimeout(navigator.serviceWorker.getRegistration('./'), 4000, 'SW_GET_TIMEOUT');
    } catch {}
  }
  if (!reg && cachedSwRegistration && cachedSwRegistration.pushManager) {
    reg = cachedSwRegistration;
  }
  if (!reg) {
    try {
      reg = await withStepTimeout(navigator.serviceWorker.register('./sw.js', { scope: './' }), 5000, 'SW_REG_TIMEOUT');
    } catch {
      return null;
    }
  }
  if (reg && reg.active) {
    cachedSwRegistration = reg;
    return reg;
  }
  try {
    const readyReg = await withStepTimeout(navigator.serviceWorker.ready, 5000, 'SW_READY_TIMEOUT');
    if (readyReg && readyReg.active) {
      cachedSwRegistration = readyReg;
      return readyReg;
    }
  } catch {}
  return (reg && reg.active) ? reg : null;
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function requestNotificationPermissionSafe({ timeoutMs = 15000, silentDropMs = 0 } = {}) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    let settled = false;
    let sawBlur = false;
    let fullTimer = null;
    let silentTimer = null;

    const onBlurOrHide = () => {
      sawBlur = true;
      if (silentTimer) {
        clearTimeout(silentTimer);
        silentTimer = null;
      }
    };

    const cleanup = () => {
      if (fullTimer) clearTimeout(fullTimer);
      if (silentTimer) clearTimeout(silentTimer);
      fullTimer = null;
      silentTimer = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('blur', onBlurOrHide);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onBlurOrHide);
      }
    };

    const finish = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      const livePerm = (typeof Notification !== 'undefined' && Notification.permission)
        ? String(Notification.permission)
        : 'default';
      const perm = typeof val === 'string' && val ? val : livePerm;
      resolve({ permission: perm, elapsedMs: Date.now() - startedAt, sawBlur });
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', onBlurOrHide);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onBlurOrHide);
    }

    fullTimer = setTimeout(() => {
      const err = new Error('Step timed out: PERM_TIMEOUT');
      err.name = 'PERM_TIMEOUT';
      fail(err);
    }, timeoutMs);

    // 三星主畫面 WebAPK 常見系統未彈出授權窗而永久掛起：若數秒內視窗完全未失焦且權限仍為 default，提前判定為無彈窗
    if (silentDropMs > 0 && silentDropMs < timeoutMs) {
      silentTimer = setTimeout(() => {
        if (settled || sawBlur) return;
        const stillVisibleAndFocused = (
          (typeof document === 'undefined' || document.visibilityState !== 'hidden')
          && (typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus())
        );
        const stillDefault = typeof Notification !== 'undefined' && Notification.permission === 'default';
        if (stillVisibleAndFocused && stillDefault) {
          const err = new Error('Permission prompt never appeared: PERM_TIMEOUT');
          err.name = 'PERM_TIMEOUT';
          fail(err);
        }
      }, silentDropMs);
    }

    try {
      // 同步呼叫 Notification.requestPermission，同時相容 Promise 與舊版 callback 介面
      const maybePromise = Notification.requestPermission((cbResult) => finish(cbResult));
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(finish, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
}

export async function enableRoomPushNotifications({ backendUrl, roomId, role, onStage }) {
  const emitStage = typeof onStage === 'function' ? onStage : () => {};
  const browser = isSamsungInternetBrowser() ? 'samsung' : '';
  const standalone = isStandalonePwa();
  if (!isPushNotificationSupported()) {
    return { ok: false, reason: 'unsupported', browser, standalone };
  }
  const cleanRoom = sanitizeRoomCode(roomId);
  const cleanRole = role === 'p2' ? 'p2' : 'p1';
  if (!cleanRoom) return { ok: false, reason: 'invalid_room', browser, standalone };

  let perm = Notification.permission;
  if (perm === 'default') {
    // 必須在同步使用者手勢內最先呼叫 requestPermission（不可先 await 或先鎖定按鈕 DOM），再通知 UI 切換進度文字
    const permPromise = requestNotificationPermissionSafe({
      timeoutMs: 15000,
      silentDropMs: (browser === 'samsung' && standalone) ? 5500 : 0
    });
    emitStage('permission');
    let permMeta = null;
    try {
      permMeta = await permPromise;
      perm = permMeta.permission;
    } catch (err) {
      if (Notification.permission === 'granted') {
        perm = 'granted';
      } else if (err && err.name === 'PERM_TIMEOUT') {
        setPushPrefEnabled(false);
        return { ok: false, reason: 'perm_timeout', errorCode: 'PERM_TIMEOUT', browser, standalone };
      } else {
        perm = Notification.permission || 'denied';
      }
    }
    if (perm !== 'granted') {
      setPushPrefEnabled(false);
      if (perm === 'denied') {
        return { ok: false, reason: 'denied', browser, standalone };
      }
      // 瀏覽器瞬間回傳 default 且視窗從未失焦，代表系統靜默壓制了授權視窗（非使用者主動取消）
      if (permMeta && permMeta.elapsedMs < 400 && !permMeta.sawBlur) {
        return { ok: false, reason: 'prompt_suppressed', errorCode: 'PROMPT_SUPPRESSED', browser, standalone };
      }
      return { ok: false, reason: 'dismissed', browser, standalone };
    }
  } else if (perm === 'denied') {
    // 不對已為 denied 狀態於 await 後重呼 requestPermission（會失去手勢且 Samsung Internet 可能無限掛起），僅核對是否已於系統設定改回允許
    let liveState = 'denied';
    try {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        const q = await withStepTimeout(navigator.permissions.query({ name: 'notifications' }), 1500, 'PERM_QUERY_TIMEOUT');
        if (q && q.state) liveState = q.state;
      }
    } catch {}
    if (liveState === 'granted') {
      perm = 'granted';
    } else {
      setPushPrefEnabled(false);
      return { ok: false, reason: 'denied', browser, standalone };
    }
  }

  if (perm !== 'granted') {
    setPushPrefEnabled(false);
    return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed', browser, standalone };
  }

  emitStage('sw');
  const reg = await getReadyPushRegistration();
  if (!reg || !reg.active || !reg.pushManager) {
    return { ok: false, reason: 'sw_unavailable', errorCode: 'SW_NOT_ACTIVE', browser, standalone };
  }

  emitStage('subscribe');
  const expectedKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  let subscription = null;
  try {
    subscription = await withStepTimeout(reg.pushManager.getSubscription(), 6000, 'GETSUB_TIMEOUT');
    // 若既有訂閱綁定的是舊 VAPID 公鑰，先主動退訂再以最新公鑰重建，避免 InvalidStateError 或 401
    if (subscription && subscription.options && subscription.options.applicationServerKey) {
      const existingKey = new Uint8Array(subscription.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, expectedKey)) {
        try { await withStepTimeout(subscription.unsubscribe(), 6000, 'UNSUB_TIMEOUT'); } catch {}
        subscription = null;
      }
    }
    if (!subscription) {
      subscription = await withStepTimeout(
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey
        }),
        12000,
        'SUB_TIMEOUT'
      );
    }
  } catch (err) {
    // 遇到 InvalidStateError（瀏覽器殘留不相容訂閱）時自動清掉重試一次
    if (err && err.name === 'InvalidStateError') {
      try {
        const stale = await withStepTimeout(reg.pushManager.getSubscription(), 5000, 'GETSUB_TIMEOUT');
        if (stale) await withStepTimeout(stale.unsubscribe(), 5000, 'UNSUB_TIMEOUT');
        subscription = await withStepTimeout(
          reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: expectedKey
          }),
          12000,
          'SUB_TIMEOUT'
        );
      } catch (retryErr) {
        return {
          ok: false,
          reason: 'subscribe_failed',
          errorCode: (retryErr && retryErr.name) || 'InvalidStateError',
          message: (retryErr && retryErr.message) || '',
          browser,
          standalone
        };
      }
    } else {
      return {
        ok: false,
        reason: (err && err.name === 'NotAllowedError') ? 'denied' : 'subscribe_failed',
        errorCode: (err && err.name) || 'SubscribeError',
        message: (err && err.message) || '',
        browser,
        standalone
      };
    }
  }

  const subJson = subscription && typeof subscription.toJSON === 'function' ? subscription.toJSON() : null;
  if (!subJson || !subJson.endpoint || !subJson.keys || !subJson.keys.p256dh || !subJson.keys.auth) {
    return { ok: false, reason: 'invalid_subscription', browser, standalone };
  }

  emitStage('sync');
  const deviceId = getOrCreatePushDeviceId();
  const res = await postPushEndpoint(backendUrl, '/push/subscribe', {
    action: 'subscribe',
    roomId: cleanRoom,
    role: cleanRole,
    deviceId,
    subscription: {
      endpoint: subJson.endpoint,
      keys: {
        p256dh: subJson.keys.p256dh,
        auth: subJson.keys.auth
      }
    }
  });

  if (!res.ok) {
    return {
      ok: false,
      reason: 'server_error',
      errorCode: res.status ? `HTTP_${res.status}` : (res.error || 'SERVER_ERR'),
      detail: res,
      browser,
      standalone
    };
  }

  setPushPrefEnabled(true);
  return { ok: true, enabled: true, deviceId, browser, standalone };
}

export async function disableRoomPushNotifications({ backendUrl, roomId, role }) {
  setPushPrefEnabled(false);
  const cleanRoom = sanitizeRoomCode(roomId);
  const cleanRole = role === 'p2' ? 'p2' : 'p1';
  const deviceId = getOrCreatePushDeviceId();

  if (cleanRoom && backendUrl) {
    try {
      await postPushEndpoint(backendUrl, '/push/subscribe', {
        action: 'unsubscribe',
        roomId: cleanRoom,
        role: cleanRole,
        deviceId
      });
    } catch {}
  }

  if (isPushNotificationSupported()) {
    try {
      const reg = await getReadyPushRegistration();
      const sub = reg && reg.pushManager
        ? await withStepTimeout(reg.pushManager.getSubscription(), 5000, 'GETSUB_TIMEOUT')
        : null;
      if (sub) await withStepTimeout(sub.unsubscribe(), 5000, 'UNSUB_TIMEOUT');
    } catch {}
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
      await navigator.clearAppBadge();
    }
  } catch {}

  return { ok: true, enabled: false };
}

/**
 * 進房、建立新行程或切換角色時靜默延續推播訂閱：
 * 只要本機曾開啟通知且系統權限仍為 granted，自動將現有裝置訂閱同步到新房／新角色，
 * 無需每次開新約會房間重複手動開啟。
 */
export async function syncRoomPushSubscriptionIfEnabled({ backendUrl, roomId, role, previousRoomId, previousRole }) {
  if (!isPushPrefEnabled() || !isPushNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  const cleanRoom = sanitizeRoomCode(roomId);
  const cleanRole = role === 'p2' ? 'p2' : 'p1';
  if (!cleanRoom || !backendUrl) return false;

  const deviceId = getOrCreatePushDeviceId();
  const prevRoom = sanitizeRoomCode(previousRoomId);
  const prevRole = previousRole === 'p1' || previousRole === 'p2' ? previousRole : '';

  // 若於同一房間內切換角色，先撤除舊角色槽位避免自己收到原角色推播
  if (prevRole && prevRole !== cleanRole) {
    const targetPrevRoom = prevRoom || cleanRoom;
    postPushEndpoint(backendUrl, '/push/subscribe', {
      action: 'unsubscribe',
      roomId: targetPrevRoom,
      role: prevRole,
      deviceId
    }).catch(() => {});
  }

  try {
    const reg = await getReadyPushRegistration();
    if (!reg || !reg.pushManager) return false;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }
    const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
    if (!subJson || !subJson.endpoint || !subJson.keys) return false;
    const res = await postPushEndpoint(backendUrl, '/push/subscribe', {
      action: 'subscribe',
      roomId: cleanRoom,
      role: cleanRole,
      deviceId,
      subscription: {
        endpoint: subJson.endpoint,
        keys: { p256dh: subJson.keys.p256dh, auth: subJson.keys.auth }
      }
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function notifyPartnerPushUpdate({ backendUrl, roomId, actorRole, actorName, actionType, spotId, spotName, preview, roomTitle }) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const cleanRoom = sanitizeRoomCode(roomId);
  const cleanRole = actorRole === 'p2' ? 'p2' : (actorRole === 'p1' ? 'p1' : '');
  if (!backendUrl || !cleanRoom || !cleanRole) return;

  postPushEndpoint(backendUrl, '/push/notify', {
    roomId: cleanRoom,
    actorRole: cleanRole,
    actorName: String(actorName || '').slice(0, 24),
    actionType: String(actionType || 'spot_add'),
    spotId: String(spotId || '').slice(0, 64),
    spotName: String(spotName || '').slice(0, 60),
    preview: String(preview || '').slice(0, 72),
    roomTitle: String(roomTitle || '').slice(0, 40)
  }, true).catch(() => {});
}

export function clearAppBadgeAndUnread({ backendUrl, roomId, role } = {}) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {});
    }
  } catch {}

  const now = Date.now();
  if (now - lastUnreadClearAt < BADGE_CLEAR_MIN_INTERVAL_MS) return;
  const cleanRoom = sanitizeRoomCode(roomId);
  const cleanRole = role === 'p2' ? 'p2' : (role === 'p1' ? 'p1' : '');
  if (!isPushPrefEnabled() || !backendUrl || !cleanRoom || !cleanRole) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  lastUnreadClearAt = now;
  postPushEndpoint(backendUrl, '/push/subscribe', {
    action: 'clear-unread',
    roomId: cleanRoom,
    role: cleanRole
  }, true).catch(() => {});
}

export function initServiceWorkerPushNavigationListener(onNavigate) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof onNavigate !== 'function') {
    return false;
  }
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event && event.data;
    if (!data || data.type !== 'DATE_MAP_PUSH_NAVIGATE') return;
    onNavigate({
      roomId: sanitizeRoomCode(data.roomId),
      spotId: String(data.spotId || '').trim()
    });
  });
  return true;
}
