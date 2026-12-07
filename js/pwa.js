// ============================================================
// PWA 獨立安裝、Service Worker 靜默更新、桌面捷徑與零重整房間號還原模組
// ============================================================

const LAST_ROOM_STORAGE_KEY = 'date_map_last_room';
const PINNED_PWA_ROOM_KEY = 'date_map_pwa_pinned_room';
const PWA_SESSION_ACTIVE_KEY = 'date_map_pwa_session_active';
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

function isIosSafariBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isSafari;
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
