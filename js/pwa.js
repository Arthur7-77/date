// ============================================================
// PWA 獨立安裝、Service Worker 靜默更新、桌面捷徑與零重整房間號還原模組
// ============================================================

const LAST_ROOM_STORAGE_KEY = 'date_map_last_room';
const SW_UPDATE_MIN_INTERVAL_MS = 30 * 60 * 1000;

let deferredInstallPrompt = null;
let lastSwUpdateCheckAt = 0;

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

export function isStandalonePwa() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (typeof navigator !== 'undefined' && navigator.standalone === true) return true;
  } catch {
    // 忽略受限環境
  }
  return false;
}

function isIosSafariBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isSafari;
}

/**
 * 必須於初始化 Google Maps 與 Firebase 之前同步呼叫：
 * 若網址缺少 ?room= 參數且本機有上次房間紀錄，透過 history.replaceState 無刷新補齊網址參數，
 * 徹底避免 location.href / location.replace 導致的二次載入與多餘 API 呼叫。
 */
export function restoreLastRoomWithoutReload() {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = sanitizeRoomCode(params.get('room'));
    if (urlRoom) {
      rememberRoomCode(urlRoom);
      return urlRoom;
    }

    const savedRoom = readLastRoomCode();
    if (savedRoom) {
      params.set('room', savedRoom);
      const nextUrl = `?${params.toString()}${window.location.hash || ''}`;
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
 * 消費 PWA 桌面長按捷徑參數（?action=add / ?action=new），並以 replaceState 清除避免重新整理重複觸發
 */
export function consumePwaShortcutAction() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = String(params.get('action') || '').trim().toLowerCase();
    if (raw !== 'add' && raw !== 'new') return '';
    params.delete('action');
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState(null, '', nextUrl);
    }
    return raw;
  } catch {
    return '';
  }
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
