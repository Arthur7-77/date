// ============================================================
// PWA 獨立安裝、Service Worker 註冊與零重整房間號還原模組
// ============================================================

export const LAST_ROOM_STORAGE_KEY = 'date_map_last_room';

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

export function readLastRoomCode() {
  try {
    return sanitizeRoomCode(localStorage.getItem(LAST_ROOM_STORAGE_KEY));
  } catch {
    return '';
  }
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

export function registerAppServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const proto = window.location && window.location.protocol;
  if (proto !== 'https:' && proto !== 'http:') return;

  const doRegister = () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  };

  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister, { once: true });
  }
}
