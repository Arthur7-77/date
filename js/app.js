// ============================================================
// 約會地圖 Date Planner — 原生 ES Modules 主控模組（Zero-Build）
// 整合：PWA 無重整房號還原、Web VRR 物理核心、底部雙軌抽屜、
//       純 GPU 虛擬環形站點軌道、頂部淺色液態玻璃微膠囊與 Firebase 同步
// ============================================================

import {
  restoreLastRoomWithoutReload,
  rememberRoomCode,
  registerAppServiceWorker,
  initPwaInstallSupport,
  triggerPwaInstall,
  consumePwaShortcutAction,
  setAppThemeColor,
  initNetworkStatusMonitor,
  setWakeLockContext,
  shareContentOrCopy,
  initPwaLaunchQueue,
  getPushStatus,
  enableRoomPushNotifications,
  disableRoomPushNotifications,
  syncRoomPushSubscriptionIfEnabled,
  notifyPartnerPushUpdate,
  clearAppBadgeAndUnread,
  initServiceWorkerPushNavigationListener
} from './pwa.js';

import {
  probeDisplayRefreshRate,
  createSpringDriver,
  createVelocityTracker,
  applyRubberBand,
  applyCappedRubberBand,
  projectMomentum,
  SNAPPY_SPRING,
  playMicroMotion,
  playLiquidPulse,
  runFlipTransition,
  setMotionBusy,
  isMotionBusy,
  onMotionIdle,
  onVisibilityChange,
  prefersReducedMotion,
  triggerHaptic,
  setReorderLock,
  isReorderLocked
} from './physics.js';
import {
  initLiquidGlassEngine,
  initScrollEdgeFades,
  refreshScrollEdgeFades,
  refreshShellGlass,
  syncGlassTheme,
  animateSegmentedTabTo,
  warmGlassTabsEngine,
  openGlassSelect,
  closeGlassSelect,
  openGlassMenu,
  closeGlassMenu
} from './liquid-glass.js';

import { createBottomSheetController } from './sheet.js';
import { createVirtualRingCarousel } from './carousel.js';
import { renderIcon } from './icons.js';

let detailCarousel = null;
let sheetController = null;
let lastRenderedDetailSpotId = null;
let mapFocusDebounceTimer = null;
let isMapFrozenByFullSheet = false;
let pendingMapRenderAfterUnfreeze = false;

let unsubscribeMapFocusIdle = null;
let unsubscribeUnfreezeMapIdle = null;

function scheduleMapFocus(spot, immediate) {
  if (mapFocusDebounceTimer) {
    clearTimeout(mapFocusDebounceTimer);
    mapFocusDebounceTimer = null;
  }
  if (unsubscribeMapFocusIdle) {
    unsubscribeMapFocusIdle();
    unsubscribeMapFocusIdle = null;
  }
  if (!spot) return;
  if (isMapFrozenByFullSheet) {
    pendingMapRenderAfterUnfreeze = true;
    return;
  }
  const run = () => {
    mapFocusDebounceTimer = null;
    if (!immediate && isMotionBusy()) {
      unsubscribeMapFocusIdle = onMotionIdle(() => {
        if (unsubscribeMapFocusIdle) {
          unsubscribeMapFocusIdle();
          unsubscribeMapFocusIdle = null;
        }
        if (isMapFrozenByFullSheet) {
          pendingMapRenderAfterUnfreeze = true;
          return;
        }
        const curDetent = isMobileSheetViewport()
          ? (getMobileSheetDetent() === 'peek' ? 'peek' : 'half')
          : undefined;
        focusSpotPairOnActiveMap(spot, curDetent);
      });
      return;
    }
    const detent = isMobileSheetViewport()
      ? (getMobileSheetDetent() === 'peek' ? 'peek' : 'half')
      : undefined;
    focusSpotPairOnActiveMap(spot, detent);
  };
  if (immediate) {
    run();
  } else {
    mapFocusDebounceTimer = setTimeout(run, 140);
  }
}

function getMobileSheetDetent() {
  return sheetController ? sheetController.getDetent() : 'peek';
}
function getMobileExpandedPane() {
  return sheetController ? sheetController.getExpandedPane() : 'list';
}
function isMobileSheetViewport() {
  return sheetController ? sheetController.isMobileViewport() : window.innerWidth < 768;
}
function getMobileSheetDetentMetrics() {
  return sheetController ? sheetController.getDetentMetrics() : { vh: window.innerHeight, sheetHeight: 600, yFull: 0, yHalf: 300, yPeek: 450, peekVisible: 188, halfVisible: 320, midUpper: 150, midLower: 375 };
}
function setMobileSheetDetent(detent, options) {
  if (sheetController) sheetController.snapToDetent(detent, 0, options || {});
}
function snapToDetent(detent, vy, options) {
  if (sheetController) sheetController.snapToDetent(detent, vy || 0, options || {});
}
function setMobileExpandedPane(pane, immediate, options) {
  if (sheetController) sheetController.setExpandedPane(pane, Boolean(immediate), options || {});
}
function handleMobileSheetHeaderClick() {
  cancelPendingCardChoreography();
  if (sheetController) sheetController.handleHeaderClick();
}
function handleMobileSheetDetentBtnClick() {
  cancelPendingCardChoreography();
  if (sheetController) sheetController.cycleDetent();
}
function handleMobileSheetScrimClick() {
  cancelPendingCardChoreography();
  if (sheetController) sheetController.handleScrimClick();
}
function handleMobileTabButtonClick(pane) {
  cancelPendingCardChoreography();
  if (sheetController) sheetController.handleTabClick(pane);
}

function setClassIfChanged(el, cls, shouldHave) {
  if (!el) return;
  const want = Boolean(shouldHave);
  if (el.classList.contains(cls) !== want) {
    el.classList.toggle(cls, want);
  }
}

function syncSpotListSelectionInPlace(spotId) {
  const listEl = document.getElementById('spotList');
  if (!listEl) return;
  const prevCard = listEl.querySelector('.rb-spot-card.is-selected');
  const prevRow = prevCard ? prevCard.closest('[data-spot-id]') : null;
  let nextRow = null;
  for (let i = 0; i < listEl.children.length; i++) {
    const child = listEl.children[i];
    if (child.getAttribute && child.getAttribute('data-spot-id') === spotId) {
      nextRow = child;
      break;
    }
  }
  if (prevRow && prevRow === nextRow) return;
  const applyRowSel = (rowEl, isSel) => {
    if (!rowEl) return;
    const isIncluded = rowEl.getAttribute('data-spot-section') === 'included';
    const cardEl = rowEl.querySelector('.rb-spot-card');
    if (cardEl) cardEl.classList.toggle('is-selected', isSel);
    const badgeEl = rowEl.querySelector('[data-spot-order-badge]');
    if (badgeEl) {
      const highlightBadge = isIncluded || isSel;
      badgeEl.classList.toggle('bg-[var(--accent-soft-bg)]', highlightBadge);
      badgeEl.classList.toggle('text-[var(--accent-primary)]', highlightBadge);
      badgeEl.classList.toggle('bg-[var(--bg-recessed)]', !highlightBadge);
      badgeEl.classList.toggle('text-[var(--ink-muted)]', !highlightBadge);
    }
  };
  applyRowSel(prevRow, false);
  applyRowSel(nextRow, true);
}

let cardChoreographyToken = 0;
let pendingCardHandoffRaf1 = 0;
let pendingCardHandoffRaf2 = 0;
function cancelPendingCardChoreography() {
  cardChoreographyToken++;
  if (pendingCardHandoffRaf1) {
    cancelAnimationFrame(pendingCardHandoffRaf1);
    pendingCardHandoffRaf1 = 0;
  }
  if (pendingCardHandoffRaf2) {
    cancelAnimationFrame(pendingCardHandoffRaf2);
    pendingCardHandoffRaf2 = 0;
  }
}

function openSpotDetailFromList(spotId) {
  if (!state.spots.some(s => s.id === spotId)) return;
  cancelPendingCardChoreography();
  if (state.selectedId !== spotId) previewWeeklyDrawerOpen = false;
  state.selectedId = spotId;
  const isMobile = isMobileSheetViewport();
  const alreadyOnDetail = isMobile ? getMobileExpandedPane() === 'detail' : true;
  // 零重建原地切換卡片選中態（僅更新前後選中兩列，0 次 FLIP 量測、0 次清單 innerHTML 重寫）
  syncSpotListSelectionInPlace(spotId);
  if (isMobile && !alreadyOnDetail && getMobileSheetDetent() === 'full' && !prefersReducedMotion()) {
    // 兩拍物理交棒（Lead + Support）：第 1 拍純 GPU 退至半開露地圖並同步觸發觸覺，距目標 <= 10px（onNearTarget ~235ms）離屏填入詳情再跨幀切入右抽屜並與頂部操作列同步 GPU 收折（捲動邊緣遮罩延後至停穩）
    const targetId = spotId;
    const myToken = ++cardChoreographyToken;
    setMobileSheetDetent('half', {
      recenterMap: false,
      fromUserGesture: true,
      onNearTarget: () => {
        if (myToken !== cardChoreographyToken || state.selectedId !== targetId || getMobileSheetDetent() === 'peek') return;
        renderPreview({
          smoothRail: false,
          animateContent: false,
          deferOffscreenDetail: true,
          slideDirection: 1,
          skipMapRebuild: true
        });
        syncMapPinFocusState(targetId);
        pendingCardHandoffRaf1 = requestAnimationFrame(() => {
          pendingCardHandoffRaf1 = 0;
          pendingCardHandoffRaf2 = requestAnimationFrame(() => {
            pendingCardHandoffRaf2 = 0;
            if (myToken !== cardChoreographyToken || state.selectedId !== targetId || getMobileSheetDetent() === 'peek') return;
            setMobileExpandedPane('detail', false, {
              resetDetailScroll: true,
              guideToInfoCard: true,
              fromUserGesture: false,
              skipHaptic: true,
              suppressSummaryAnim: true
            });
          });
        });
      }
    });
    return;
  }
  renderPreview({
    smoothRail: alreadyOnDetail,
    animateContent: alreadyOnDetail,
    deferOffscreenDetail: Boolean(isMobile && !alreadyOnDetail),
    slideDirection: 1,
    skipMapRebuild: true
  });
  syncMapPinFocusState(spotId);
  if (isMobile) {
    if (getMobileSheetDetent() !== 'half') {
      setMobileSheetDetent('half', {
        pane: 'detail',
        recenterMap: false,
        resetDetailScroll: !alreadyOnDetail,
        guideToInfoCard: true,
        fromUserGesture: true
      });
    } else {
      setMobileExpandedPane('detail', false, {
        resetDetailScroll: !alreadyOnDetail,
        guideToInfoCard: true,
        fromUserGesture: true
      });
    }
    if (alreadyOnDetail) {
      updateMobileSheetSummary();
      const spot = state.spots.find(s => s.id === spotId);
      if (spot) scheduleMapFocus(spot, false);
    }
  }
}

function detectTripCityName(spots) {
  const cityRe = /(臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)/;
  const cityFreq = new Map();
  (Array.isArray(spots) ? spots : []).forEach((s) => {
    const m = String((s && s.address) || '').match(cityRe);
    if (m) {
      const city = m[1].replace(/^臺/, '台');
      cityFreq.set(city, (cityFreq.get(city) || 0) + 1);
    }
  });
  let topCity = '';
  let topCount = 0;
  cityFreq.forEach((c, name) => {
    if (c > topCount) {
      topCount = c;
      topCity = name;
    }
  });
  return topCity;
}

// 零依賴原生 Intl 農曆判別 ＋ 跨瀏覽器常見年份容錯表
const LUNAR_FALLBACK_TABLE = {
  '2025-01-28': [12, 29], '2025-01-29': [1, 1], '2025-01-30': [1, 2], '2025-01-31': [1, 3],
  '2025-05-31': [5, 5], '2025-08-29': [7, 7], '2025-10-06': [8, 15],
  '2026-02-16': [12, 29], '2026-02-17': [1, 1], '2026-02-18': [1, 2], '2026-02-19': [1, 3],
  '2026-06-19': [5, 5], '2026-08-19': [7, 7], '2026-09-25': [8, 15],
  '2027-02-05': [12, 29], '2027-02-06': [1, 1], '2027-02-07': [1, 2], '2027-02-08': [1, 3],
  '2027-06-09': [5, 5], '2027-08-08': [7, 7], '2027-09-15': [8, 15],
  '2028-01-25': [12, 29], '2028-01-26': [1, 1], '2028-01-27': [1, 2], '2028-01-28': [1, 3],
  '2028-05-28': [5, 5], '2028-08-26': [7, 7], '2028-10-03': [8, 15],
  '2029-02-12': [12, 29], '2029-02-13': [1, 1], '2029-02-14': [1, 2], '2029-02-15': [1, 3],
  '2029-06-16': [5, 5], '2029-08-16': [7, 7], '2029-09-22': [8, 15]
};

function getLunarMonthDay(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });
    const parts = fmt.formatToParts(new Date(y, m - 1, d, 12, 0, 0));
    const mPart = parts.find(p => p.type === 'month')?.value || '';
    const dPart = parts.find(p => p.type === 'day')?.value || '';
    if (/^\d+$/.test(mPart) && /^\d+$/.test(dPart)) {
      return { month: Number(mPart), day: Number(dPart), isLeap: false };
    }
    if (/^\d+bis$/i.test(mPart)) {
      return { month: parseInt(mPart, 10), day: Number(dPart), isLeap: true };
    }
  } catch (_) {}
  const fb = LUNAR_FALLBACK_TABLE[dateStr];
  return fb ? { month: fb[0], day: fb[1], isLeap: false } : null;
}

function isLunarNewYearEve(dateStr, lunar) {
  if (!lunar || lunar.isLeap || lunar.month !== 12 || (lunar.day !== 29 && lunar.day !== 30)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1, 12, 0, 0);
  const nextStr = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  const nextLunar = getLunarMonthDay(nextStr);
  return Boolean(nextLunar && !nextLunar.isLeap && nextLunar.month === 1 && nextLunar.day === 1);
}

function resolveHolidayForDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
  const mmdd = dateStr.slice(5);
  const lunar = getLunarMonthDay(dateStr);

  // 第一階：浪漫核心節日
  if (mmdd === '02-14') return { title: '情人節約會', theme: 'valentine', tier: 1 };
  if (mmdd === '03-14') return { title: '白色情人節約會', theme: 'white-day', tier: 1 };
  if (lunar && !lunar.isLeap && lunar.month === 7 && lunar.day === 7) return { title: '七夕約會', theme: 'qixi', tier: 1 };
  if (mmdd === '12-24' || mmdd === '12-25') return { title: '聖誕約會', theme: 'christmas', tier: 1 };
  if (mmdd === '12-31') return { title: '跨年約會', theme: 'nye', tier: 1 };

  // 第二階：一般國定與傳統節慶
  if (mmdd === '01-01') return { title: '新年約會', theme: 'newyear', tier: 2 };
  if (isLunarNewYearEve(dateStr, lunar) || (lunar && !lunar.isLeap && lunar.month === 1 && lunar.day >= 1 && lunar.day <= 3)) {
    return { title: '春節約會', theme: 'lunar-ny', tier: 2 };
  }
  if (lunar && !lunar.isLeap && lunar.month === 5 && lunar.day === 5) return { title: '端午約會', theme: 'dragonboat', tier: 2 };
  if (lunar && !lunar.isLeap && lunar.month === 8 && lunar.day === 15) return { title: '中秋約會', theme: 'midautumn', tier: 2 };

  return null;
}

function updateDynamicHeaderTitle(animateChange) {
  const titleEl = document.getElementById('headerDynamicTitle');
  const badgeEl = document.getElementById('headerLogoBadge');
  const spots = Array.isArray(state.spots) ? state.spots : [];
  const holiday = resolveHolidayForDate(state.plannedDate);

  let nextTitle = '約會地圖';
  let nextTheme = '';
  if (holiday) {
    nextTitle = holiday.title;
    nextTheme = holiday.theme;
  } else {
    const customName = String(state.roomName || '').trim();
    const topCity = detectTripCityName(spots);
    if (customName) {
      nextTitle = customName;
    } else if (topCity) {
      nextTitle = `${topCity}約會`;
    } else if (spots.length > 0) {
      nextTitle = '約會行程';
    }
  }

  if (badgeEl) {
    if (nextTheme) badgeEl.setAttribute('data-holiday-theme', nextTheme);
    else badgeEl.removeAttribute('data-holiday-theme');
  }

  if (titleEl) {
    const prevTitle = titleEl.textContent;
    if (prevTitle !== nextTitle) {
      titleEl.textContent = nextTitle;
      if (animateChange && typeof titleEl.animate === 'function' && !prefersReducedMotion()) {
        runTrackedAnim(
          titleEl,
          [
            { transform: 'translate3d(0, 7px, 0)', opacity: 0 },
            { transform: 'translate3d(0, 0, 0)', opacity: 1 }
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
    }
  }
}

const trackedElementAnims = new WeakMap();
function cancelTrackedAnim(el) {
  if (!el) return;
  const prev = trackedElementAnims.get(el);
  if (prev) {
    try { prev.cancel(); } catch (_) {}
    trackedElementAnims.delete(el);
  }
}
function runTrackedAnim(el, keyframes, opts) {
  if (!el || typeof el.animate !== 'function') return null;
  cancelTrackedAnim(el);
  const anim = el.animate(keyframes, opts);
  trackedElementAnims.set(el, anim);
  return anim;
}

let lastHeaderTitleSyncKey = '';
function ensureMobileSheetSummarySlots(summaryEl) {
  let prefixSlot = summaryEl.querySelector(':scope > .rb-sheet-prefix-slot');
  let prefixVal = prefixSlot ? prefixSlot.querySelector(':scope > .rb-sheet-prefix-val') : null;
  let nameVal = summaryEl.querySelector(':scope > .rb-sheet-name-val');
  if (!prefixSlot || !prefixVal || !nameVal) {
    summaryEl.textContent = '';
    prefixSlot = document.createElement('span');
    prefixSlot.className = 'rb-sheet-prefix-slot';
    prefixVal = document.createElement('span');
    prefixVal.className = 'rb-sheet-prefix-val';
    prefixSlot.appendChild(prefixVal);
    nameVal = document.createElement('span');
    nameVal.className = 'rb-sheet-name-val';
    summaryEl.appendChild(prefixSlot);
    summaryEl.appendChild(nameVal);
  }
  return { prefixSlot, prefixVal, nameVal };
}

function updateMobileSheetSummary(options) {
  const suppressAnim = Boolean(options && options.suppressAnim);
  const spots = Array.isArray(state.spots) ? state.spots : [];
  const ordered = getOrderedSpots();
  const includedSpots = ordered.filter(s => s && s.checked);
  const includedCount = includedSpots.length;
  const totalCount = spots.length;

  const totalStr = String(totalCount);
  const badgeEl = document.getElementById('mobileSpotCountBadge');
  if (badgeEl && badgeEl.textContent !== totalStr) badgeEl.textContent = totalStr;

  const tabCountEl = document.getElementById('mobileTabSpotCount');
  if (tabCountEl && tabCountEl.textContent !== totalStr) tabCountEl.textContent = totalStr;

  const navBtn = document.getElementById('mobilePrimaryNavBtn');
  if (navBtn) navBtn.disabled = totalCount === 0;
  if (typeof syncPrimaryNavActionUI === 'function') {
    syncPrimaryNavActionUI();
  }

  const countEl = document.getElementById('mobileSheetSpotCount');
  const summaryEl = document.getElementById('mobileSheetSummaryText');
  const subtextEl = document.getElementById('mobileSheetSubtext');
  if (countEl && countEl.textContent !== totalStr) countEl.textContent = totalStr;

  // 行動端半開／全開「詳情」分頁：頂部常駐把手動態顯示目前焦點店家名稱與摘要，即使自動捲動至資訊卡或收折操作列仍一眼辨識是哪家
  const inMobileDetail = isMobileSheetViewport()
    && getMobileExpandedPane() === 'detail'
    && getMobileSheetDetent() !== 'peek'
    && totalCount > 0;
  const activeDetailSpot = inMobileDetail
    ? (spots.find(s => s && s.id === state.selectedId) || includedSpots[0] || ordered[0] || null)
    : null;

  const syncAnimatedSubtext = (nextSubtext) => {
    if (!subtextEl) return;
    const prevSubtext = subtextEl.dataset.prevSubtext || '';
    const subChanged = Boolean(prevSubtext) && prevSubtext !== nextSubtext;
    subtextEl.dataset.prevSubtext = nextSubtext;
    if (subtextEl.textContent !== nextSubtext) subtextEl.textContent = nextSubtext;
    if (subChanged && !suppressAnim && !prefersReducedMotion() && !document.hidden && typeof subtextEl.animate === 'function') {
      runTrackedAnim(subtextEl, [
        { opacity: 0.32, transform: 'translate3d(0, 3px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
    }
  };

  if (activeDetailSpot) {
    const incIdx = includedSpots.findIndex(s => s && s.id === activeDetailSpot.id);
    const prefix = incIdx >= 0 ? `#${incIdx + 1}` : '候選';
    const cleanName = typeof toTraditionalTW === 'function'
      ? toTraditionalTW(String(activeDetailSpot.name || '未命名地點').trim())
      : String(activeDetailSpot.name || '未命名地點').trim();
    if (summaryEl) {
      const prevMode = summaryEl.dataset.prevMode || '';
      const prevSpotId = summaryEl.dataset.prevSpotId || '';
      const prevPrefix = summaryEl.dataset.prevPrefix || '';
      const prevFull = summaryEl.dataset.prevFull || '';
      const fullText = `${prefix} ${cleanName}`;
      const reduced = prefersReducedMotion() || document.hidden;
      const isSameSpotPrefixToggle = prevMode === 'detail'
        && prevSpotId === activeDetailSpot.id
        && prevPrefix !== ''
        && prevPrefix !== prefix;

      const { prefixSlot, prefixVal, nameVal } = ensureMobileSheetSummarySlots(summaryEl);
      if (prefixSlot.hidden) prefixSlot.hidden = false;
      if (!prefixVal.textContent) prefixVal.textContent = prevPrefix || prefix;
      if (!nameVal.textContent && cleanName) nameVal.textContent = cleanName;

      if (isSameSpotPrefixToggle && !reduced && typeof prefixVal.animate === 'function') {
        const oldNameLeft = nameVal.getBoundingClientRect().left;
        const dir = prefix !== '候選' ? 1 : -1;
        prefixSlot.querySelectorAll('.rb-sheet-prefix-ghost').forEach((g) => g.remove());
        cancelTrackedAnim(prefixVal);
        cancelTrackedAnim(nameVal);

        const ghost = document.createElement('span');
        ghost.className = 'rb-sheet-prefix-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.textContent = prevPrefix;
        prefixSlot.appendChild(ghost);

        prefixVal.textContent = prefix;
        if (nameVal.textContent !== cleanName) nameVal.textContent = cleanName;
        const newNameLeft = nameVal.getBoundingClientRect().left;
        const nameDx = oldNameLeft - newNameLeft;

        const gAnim = ghost.animate([
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          { opacity: 0, transform: `translate3d(0, ${-dir * 9}px, 0)` }
        ], { duration: 150, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' });
        const dropGhost = () => { if (ghost.isConnected) ghost.remove(); };
        gAnim.onfinish = dropGhost;
        gAnim.oncancel = dropGhost;

        runTrackedAnim(prefixVal, [
          { opacity: 0, transform: `translate3d(0, ${dir * 10}px, 0) scale(0.92)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
        ], { duration: 250, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });

        if (Math.abs(nameDx) > 0.5 && typeof nameVal.animate === 'function') {
          runTrackedAnim(nameVal, [
            { transform: `translate3d(${nameDx.toFixed(1)}px, 0, 0)` },
            { transform: 'translate3d(0, 0, 0)' }
          ], { duration: 250, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
        }
      } else {
        if (prevMode !== 'detail' || prevSpotId !== activeDetailSpot.id || prevPrefix !== prefix) {
          prefixSlot.querySelectorAll('.rb-sheet-prefix-ghost').forEach((g) => g.remove());
        }
        if (prefixVal.textContent !== prefix) prefixVal.textContent = prefix;
        if (nameVal.textContent !== cleanName) nameVal.textContent = cleanName;
        if (prevMode !== '' && prevFull !== fullText && !suppressAnim && !reduced && typeof summaryEl.animate === 'function') {
          runTrackedAnim(summaryEl, [
            { opacity: 0.25, transform: 'translate3d(0, 5px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' }
          ], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
        }
      }

      summaryEl.dataset.prevMode = 'detail';
      summaryEl.dataset.prevSpotId = activeDetailSpot.id;
      summaryEl.dataset.prevPrefix = prefix;
      summaryEl.dataset.prevFull = fullText;
    }
    const headerSyncKey = `${state.roomName || ''}|${state.plannedDate || ''}|${totalCount}`;
    if (lastHeaderTitleSyncKey !== headerSyncKey) {
      lastHeaderTitleSyncKey = headerSyncKey;
      updateDynamicHeaderTitle(false);
    }
    if (subtextEl) {
      const metaBits = [];
      const cleanCat = typeof stripUiEmoji === 'function' ? stripUiEmoji(activeDetailSpot.category || '') : (activeDetailSpot.category || '');
      if (cleanCat) metaBits.push(cleanCat);
      const dayH = typeof getSpotHoursForPlannedDate === 'function' ? getSpotHoursForPlannedDate(activeDetailSpot) : null;
      const fmtH = dayH && typeof formatSpotHoursDisplay === 'function' ? formatSpotHoursDisplay(dayH) : null;
      if (fmtH && fmtH.text) metaBits.push(fmtH.text);
      else if (activeDetailSpot.address) {
        const dist = typeof extractTaiwanDistrict === 'function' ? extractTaiwanDistrict(activeDetailSpot.address) : '';
        if (dist) metaBits.push(dist);
      }
      if (activeDetailSpot.rating) metaBits.push(`★ ${activeDetailSpot.rating}`);
      syncAnimatedSubtext(metaBits.length > 0 ? metaBits.join(' · ') : `${totalCount} 個地點`);
    }
    return;
  }

  if (summaryEl) {
    const listSummaryText = `${totalCount} 個地點`;
    const prevMode = summaryEl.dataset.prevMode || '';
    const prevFull = summaryEl.dataset.prevFull || '';
    const { prefixSlot, nameVal } = ensureMobileSheetSummarySlots(summaryEl);
    if (!prefixSlot.hidden) prefixSlot.hidden = true;
    prefixSlot.querySelectorAll('.rb-sheet-prefix-ghost').forEach((g) => g.remove());
    if (nameVal.textContent !== listSummaryText) nameVal.textContent = listSummaryText;
    if (prevMode === 'detail' && prevFull !== listSummaryText && !suppressAnim && !prefersReducedMotion() && !document.hidden && typeof summaryEl.animate === 'function') {
      runTrackedAnim(summaryEl, [
        { opacity: 0.25, transform: 'translate3d(0, 5px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
    }
    summaryEl.dataset.prevMode = 'list';
    summaryEl.dataset.prevSpotId = '';
    summaryEl.dataset.prevPrefix = '';
    summaryEl.dataset.prevFull = listSummaryText;
  }
  const headerSyncKey = `${state.roomName || ''}|${state.plannedDate || ''}|${totalCount}`;
  if (lastHeaderTitleSyncKey !== headerSyncKey) {
    lastHeaderTitleSyncKey = headerSyncKey;
    updateDynamicHeaderTitle(false);
  }

  if (totalCount === 0) {
    syncAnimatedSubtext('貼上 Google 或 Apple 地圖連結，開始規劃第一站');
    return;
  }

  if (subtextEl) {
    // 起終點各自短名清洗並限制字數（各 max 9 字），確保任何長店名下都能同時看清起點與終點
    const capName = (raw) => {
      const cleaned = typeof toTraditionalTW === 'function' ? toTraditionalTW(String(raw || '')) : String(raw || '');
      const short = cleaned.split(/\s+[-–—]\s*|\s*[-–—]\s+|[｜|（(]/)[0].trim() || cleaned.trim();
      const chars = Array.from(short || '未命名地點');
      return chars.length > 9 ? `${chars.slice(0, 9).join('')}…` : chars.join('');
    };
    const listForSub = includedCount > 0 ? includedSpots : ordered;
    const firstName = capName(listForSub[0] && listForSub[0].name);
    if (listForSub.length === 1) {
      syncAnimatedSubtext(includedCount > 0
        ? `#1 ${firstName} · 往上一拉查看路線`
        : `候選 1 個地點 · ${firstName}`);
    } else {
      const lastName = capName(listForSub[listForSub.length - 1] && listForSub[listForSub.length - 1].name);
      syncAnimatedSubtext(includedCount > 0
        ? `#1 ${firstName} → #${includedCount} ${lastName}`
        : `候選 ${listForSub.length} 個地點 · ${firstName}`);
    }
  }
}

    // 1. Firebase 設定與安全儲存工具
    // ==========================================
    const firebaseConfig = {
      apiKey: "AIzaSyD37w322r846BuFTbZBiZPVVEsiQRFUqQ0",
      authDomain: "date-routing.firebaseapp.com",
      databaseURL: "https://date-routing-default-rtdb.firebaseio.com",
      projectId: "date-routing",
      storageBucket: "date-routing.firebasestorage.app",
      messagingSenderId: "339290568718",
      appId: "1:339290568718:web:00029768ffc5e7682b645f",
      measurementId: "G-BZ4LT31C2F"
    };

    let db = null;
    const DEFAULT_BACKEND_URL = 'https://late-bread-e8d2.h3577668.workers.dev';
    let backendHealthState = 'checking';

    function safeGetStorage(key) {
      try {
        return window.localStorage.getItem(key);
      } catch (e) {
        return null;
      }
    }

    function safeSetStorage(key, val) {
      try {
        window.localStorage.setItem(key, val);
      } catch (e) {}
    }

    function getLocalDateString(dateObj) {
      const d = dateObj || new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    const WEEKDAY_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const WEEKDAY_SHORT = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

    function getPlannedDateInfo(dateStr) {
      const safeStr = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') ? dateStr : getLocalDateString();
      const [y, m, d] = safeStr.split('-').map(Number);
      const targetDate = new Date(y, m - 1, d);
      const dayOfWeek = targetDate.getDay();

      const today = new Date();
      const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const diffDays = Math.round((targetDate - todayMid) / 86400000);

      let relativeLabel = '';
      if (diffDays === 0) relativeLabel = '就是今天';
      else if (diffDays === 1) relativeLabel = '明天';
      else if (diffDays === 2) relativeLabel = '後天';
      else if (diffDays > 2) relativeLabel = `${diffDays} 天後`;
      else if (diffDays === -1) relativeLabel = '昨天';
      else relativeLabel = `${Math.abs(diffDays)} 天前`;

      return {
        dateStr: safeStr,
        dayOfWeek,
        weekdayLabel: WEEKDAY_FULL[dayOfWeek],
        shortDay: WEEKDAY_SHORT[dayOfWeek],
        relativeLabel
      };
    }

    function getQuickPlannedDateString(type) {
      const now = new Date();
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (type === 'tomorrow') {
        base.setDate(base.getDate() + 1);
      } else if (type === 'sat') {
        const delta = (6 - base.getDay() + 7) % 7;
        base.setDate(base.getDate() + delta);
      } else if (type === 'sun') {
        const delta = (0 - base.getDay() + 7) % 7;
        base.setDate(base.getDate() + delta);
      }
      return getLocalDateString(base);
    }

    function setPlannedDate(dateStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return;
      const prevDateStr = state.plannedDate || '';
      const dir = prevDateStr && dateStr !== prevDateStr ? (dateStr > prevDateStr ? 1 : -1) : 0;
      state.plannedDate = dateStr;
      syncCalendarViewToDate(dateStr);
      saveState();
      renderAll();
      updateDynamicHeaderTitle(true);
      if (dir !== 0) {
        playDirectionalOrderAnim(document.getElementById('datePickerDisplayLabel'), dir);
        playDirectionalOrderAnim(document.getElementById('plannedWeekdayBadge'), dir);
        playDirectionalOrderAnim(document.getElementById('dateHoursStatusShortLabel'), dir);
      }
      const info = getPlannedDateInfo(dateStr);
      const checkedSpots = (state.spots || []).filter(s => s && s.checked);
      const closedCount = checkedSpots.filter(s => {
        const h = getSpotHoursForPlannedDate(s);
        return h && h.isClosed;
      }).length;
      if (closedCount > 0) {
        showStatusPill(`${info.shortDay} ${closedCount} 站公休`, 1800, 'warning');
      }
    }

    function setQuickPlannedDate(type) {
      triggerHaptic('tick');
      closeAllCustomDropdowns();
      setPlannedDate(getQuickPlannedDateString(type));
    }

    const DEFAULT_SPOT_NOTE = '一起去探索這個地方吧！';

    let state = {
      roomId: '',
      roomName: '',
      nickname: safeGetStorage('dp_nickname') || `旅伴${Math.floor(100 + Math.random() * 900)}號`,
      plannedDate: getLocalDateString(),
      backendUrl: DEFAULT_BACKEND_URL,
      spots: [],
      selectedId: null,
      travelMode: 'transit',
      roles: {
        p1: { name: '我', color: 'coral' },
        p2: { name: '另一半', color: 'mist-blue' }
      },
      activeRoleId: 'p1',
      memoryEditUnlocked: false
    };

    let activeMobileTab = 'list';
    const mobileTabScrollY = { list: null, map: null };
    let previewWeeklyDrawerOpen = false;
    const UNDO_OPTIMIZE_DURATION_MS = 7000;
    let lastOrderBeforeOptimize = null;
    let undoOptimizeExpireTimer = null;

    function clearUndoOptimizeState() {
      if (undoOptimizeExpireTimer) {
        clearTimeout(undoOptimizeExpireTimer);
        undoOptimizeExpireTimer = null;
      }
      lastOrderBeforeOptimize = null;
      dismissStatusMicroPillByTag('undo-optimize');
    }

    function startUndoOptimizeWindow(previousOrderIds, options) {
      if (undoOptimizeExpireTimer) {
        clearTimeout(undoOptimizeExpireTimer);
        undoOptimizeExpireTimer = null;
      }
      const opts = typeof options === 'number' ? { durationMs: options } : (options || {});
      const dur = Math.max(1500, Number(opts.durationMs) || UNDO_OPTIMIZE_DURATION_MS);
      lastOrderBeforeOptimize = Array.isArray(previousOrderIds) ? previousOrderIds.slice() : null;
      if (!lastOrderBeforeOptimize || lastOrderBeforeOptimize.length < 2) {
        clearUndoOptimizeState();
        return;
      }
      const msg = opts.message || '已依動線排程';
      showStatusPill(msg, dur, 'success', {
        tag: 'undo-optimize',
        showProgress: true,
        actionLabel: '復原',
        onAction() {
          undoOptimizeRouteOrder();
        },
        onDismiss() {
          if (lastOrderBeforeOptimize) {
            lastOrderBeforeOptimize = null;
            if (undoOptimizeExpireTimer) {
              clearTimeout(undoOptimizeExpireTimer);
              undoOptimizeExpireTimer = null;
            }
          }
        }
      });
      undoOptimizeExpireTimer = setTimeout(() => {
        undoOptimizeExpireTimer = null;
        lastOrderBeforeOptimize = null;
      }, Math.max(30000, dur + 20000));
    }

    function getMobileTabNavTop() {
      const nav = document.getElementById('mobileTabNav');
      if (!nav || !nav.previousElementSibling) return 0;
      const prevRect = nav.previousElementSibling.getBoundingClientRect();
      return Math.max(0, Math.round(prevRect.bottom + (window.scrollY || window.pageYOffset || 0)));
    }

    // ==========================================
    // 固定雙角色系統（p1 日落珊瑚 ／ p2 霧海藍）＋ 投票向下相容解析
    // ==========================================
    const ROLE_META = {
      p1: { id: 'p1', slotLabel: '角色 1', defaultName: '我', color: 'coral', hex: '#E04858' },
      p2: { id: 'p2', slotLabel: '角色 2', defaultName: '另一半', color: 'mist-blue', hex: '#3B82F6' }
    };
    let editingRoleId = null;
    let rolePromptShownForRoom = '';

    function getRoleStorageKey(roomId) {
      return `date_map_role_${roomId || state.roomId || 'default'}`;
    }

    function readSavedRoleForRoom(roomId) {
      const saved = safeGetStorage(getRoleStorageKey(roomId));
      return saved === 'p1' || saved === 'p2' ? saved : '';
    }

    function saveRoleForRoom(roomId, roleId) {
      if (roleId !== 'p1' && roleId !== 'p2') return;
      safeSetStorage(getRoleStorageKey(roomId), roleId);
    }

    function normalizeRoomRoles(rawRoles, spots) {
      const legacyNames = [];
      const pushUniqueName = (n) => {
        const clean = String(n || '').trim();
        if (!clean || clean === '早期旅伴' || legacyNames.includes(clean)) return;
        legacyNames.push(clean);
      };
      (Array.isArray(spots) ? spots : []).forEach((spot) => {
        if (spot && spot.voters && typeof spot.voters === 'object' && !Array.isArray(spot.voters)) {
          Object.entries(spot.voters).forEach(([k, v]) => {
            if (k !== 'p1' && k !== 'p2' && typeof v === 'string') pushUniqueName(v);
          });
        }
      });

      const curP1 = state.roles && state.roles.p1 && state.roles.p1.name ? state.roles.p1.name : '';
      const curP2 = state.roles && state.roles.p2 && state.roles.p2.name ? state.roles.p2.name : '';
      const rawP1 = rawRoles && rawRoles.p1 && typeof rawRoles.p1.name === 'string' ? rawRoles.p1.name.trim() : '';
      const rawP2 = rawRoles && rawRoles.p2 && typeof rawRoles.p2.name === 'string' ? rawRoles.p2.name.trim() : '';

      const p1Name = rawP1 || legacyNames[0] || (curP1 && curP1 !== ROLE_META.p1.defaultName ? curP1 : '') || ROLE_META.p1.defaultName;
      const p2FallbackLegacy = legacyNames.find((n) => n !== p1Name) || '';
      const p2Name = rawP2 || p2FallbackLegacy || (curP2 && curP2 !== ROLE_META.p2.defaultName ? curP2 : '') || ROLE_META.p2.defaultName;

      return {
        p1: { name: p1Name, color: 'coral' },
        p2: { name: p2Name, color: 'mist-blue' }
      };
    }

    function getActiveRoleId() {
      return state.activeRoleId === 'p2' ? 'p2' : 'p1';
    }

    function getRoleObj(roleId) {
      const id = roleId === 'p2' ? 'p2' : 'p1';
      const role = state.roles && state.roles[id];
      return {
        id,
        name: (role && role.name && role.name.trim()) || ROLE_META[id].defaultName,
        color: ROLE_META[id].color,
        hex: ROLE_META[id].hex
      };
    }

    function getActiveRoleName() {
      return getRoleObj(getActiveRoleId()).name;
    }

    function syncActiveRoleHeaderUI() {
      const active = getRoleObj(getActiveRoleId());
      state.nickname = active.name;
      const nickEl = document.getElementById('nicknameDisplay');
      if (nickEl) nickEl.textContent = active.name;
      const dotEl = document.getElementById('activeRoleDot');
      if (dotEl) dotEl.setAttribute('data-role-color', active.color);
    }

    function getSpotVoteInfo(spot) {
      if (!spot) return { count: 0, hasVoted: false, voterNames: [], voterChips: [] };
      const myRoleId = getActiveRoleId();
      const p1 = getRoleObj('p1');
      const p2 = getRoleObj('p2');

      if (spot.voters && typeof spot.voters === 'object' && !Array.isArray(spot.voters)) {
        const seenRoleIds = new Set();
        const chips = [];

        // 優先讀取新格式角色 ID（p1 / p2），確保改名即時同步全站
        ['p1', 'p2'].forEach((rid) => {
          if (spot.voters[rid]) {
            seenRoleIds.add(rid);
            const r = getRoleObj(rid);
            chips.push({ roleId: rid, name: r.name, colorHex: r.hex });
          }
        });

        // 向下相容舊資料字串鍵：自動對應至相符角色並去重，絕不掉票或重複計算
        Object.entries(spot.voters).forEach(([key, val]) => {
          if (!val || key === 'p1' || key === 'p2') return;
          const label = String(val === true ? '' : val).trim();
          if (!label) return;
          if (label === p1.name) {
            if (!seenRoleIds.has('p1')) {
              seenRoleIds.add('p1');
              chips.push({ roleId: 'p1', name: p1.name, colorHex: p1.hex });
            }
          } else if (label === p2.name) {
            if (!seenRoleIds.has('p2')) {
              seenRoleIds.add('p2');
              chips.push({ roleId: 'p2', name: p2.name, colorHex: p2.hex });
            }
          } else {
            chips.push({ roleId: null, name: label, colorHex: '#94A3B8' });
          }
        });

        return {
          count: chips.length,
          hasVoted: seenRoleIds.has(myRoleId),
          voterNames: chips.map((c) => c.name),
          voterChips: chips
        };
      }

      const legacyCount = typeof spot.votes === 'number' ? spot.votes : 0;
      return {
        count: legacyCount,
        hasVoted: Boolean(spot.votedByMe),
        voterNames: [],
        voterChips: []
      };
    }

    function renderCardVoteLabelHtml(voteInfo) {
      const chips = (voteInfo && Array.isArray(voteInfo.voterChips)) ? voteInfo.voterChips : [];
      if (chips.length === 0) {
        return `<span class="whitespace-nowrap">想去</span>`;
      }
      if (chips.length === 1) {
        const c = chips[0];
        return `<span class="rb-voter-chip whitespace-nowrap"><span class="rb-voter-chip-dot" style="background:${c.colorHex}" aria-hidden="true"></span><span class="rb-card-voter-name">${escapeHtml(c.name)}</span></span>`;
      }
      return `<span class="rb-voter-chip whitespace-nowrap"><span>雙方</span></span>`;
    }

    async function handlePwaInstallClick() {
      triggerHaptic('tick');
      const res = await triggerPwaInstall();
      closeAllCustomDropdowns();
      if (res && res.outcome === 'accepted') {
        showStatusPill('已加入主畫面', 1800, 'success');
      } else if (res && res.outcome === 'ios-hint') {
        showStatusPill('點分享選擇「加入主畫面」', 3600, 'neutral', { tag: 'pwa-ios-hint' });
      }
    }

    function handleHeaderLogoClick() {
      triggerHaptic('tick');
      const badge = document.getElementById('headerLogoBadge');
      const svg = badge ? badge.querySelector('svg') : null;
      if (svg && typeof svg.animate === 'function' && !prefersReducedMotion()) {
        svg.getAnimations().forEach((a) => a.cancel());
        svg.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.24)', offset: 0.42 },
            { transform: 'scale(0.95)', offset: 0.72 },
            { transform: 'scale(1)' }
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
      if (typeof setMobileSheetDetent === 'function') setMobileSheetDetent('peek');
      if (typeof fitAllMapMarkers === 'function') fitAllMapMarkers();
    }

    function setMobileTab(tab) {
      const nextTab = tab === 'map' ? 'map' : 'list';
      const isMobile = window.innerWidth < 1024;
      const prevTab = activeMobileTab;
      const prevScrollY = window.scrollY || window.pageYOffset || 0;

      if (prevTab === nextTab) {
        updateMobileTabUI();
        return;
      }

      if (isMobile) {
        mobileTabScrollY[prevTab] = prevScrollY;
      }

      activeMobileTab = nextTab;
      updateMobileTabUI();

      let targetY = prevScrollY;
      if (isMobile) {
        const navTop = getMobileTabNavTop();
        if (mobileTabScrollY[nextTab] !== null) {
          targetY = mobileTabScrollY[nextTab];
        } else {
          targetY = prevScrollY > navTop ? navTop : prevScrollY;
        }
        window.scrollTo({ top: targetY, behavior: 'auto' });
        requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      }

      if (activeMobileTab === 'map') {
        setTimeout(() => {
          ensureInteractiveMap();
          invalidateInteractiveMapSize();
          renderInteractiveMap();
          if (isMobile) {
            window.scrollTo({ top: targetY, behavior: 'auto' });
          }
        }, 70);
      }
    }

    function updateMobileTabUI() {
      const listSection = document.getElementById('spotListSection');
      const previewSection = document.getElementById('previewSection');
      const listBtn = document.getElementById('mobileTabListBtn');
      const mapBtn = document.getElementById('mobileTabMapBtn');

      if (listSection) {
        if (activeMobileTab === 'list') {
          listSection.classList.remove('hidden');
          listSection.classList.add('flex');
        } else {
          listSection.classList.add('hidden', 'lg:flex');
          listSection.classList.remove('flex');
        }
      }

      if (previewSection) {
        if (activeMobileTab === 'map') {
          previewSection.classList.remove('hidden');
          previewSection.classList.add('flex');
        } else {
          previewSection.classList.add('hidden', 'lg:flex');
          previewSection.classList.remove('flex');
        }
      }

      if (listBtn && mapBtn) {
        if (activeMobileTab === 'list') {
          listBtn.className = 'rb-btn h-9 rounded-[8px] text-xs font-bold text-cocoa flex items-center justify-center gap-2 cursor-pointer';
          mapBtn.className = 'rb-btn h-9 rounded-[8px] text-xs font-bold text-latte flex items-center justify-center gap-2 cursor-pointer';
          syncSegmentedIndicator('mobileTabSegmented', 'mobileTabIndicator', listBtn);
        } else {
          listBtn.className = 'rb-btn h-9 rounded-[8px] text-xs font-bold text-latte flex items-center justify-center gap-2 cursor-pointer';
          mapBtn.className = 'rb-btn h-9 rounded-[8px] text-xs font-bold text-cocoa flex items-center justify-center gap-2 cursor-pointer';
          syncSegmentedIndicator('mobileTabSegmented', 'mobileTabIndicator', mapBtn);
        }
      }
    }

    function normalizeBackendUrl(raw) {
      const trimmed = String(raw || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return '';
      return trimmed;
    }

    function resolveAutoBackendUrl() {
      try {
        const params = new URLSearchParams(window.location.search);
        const fromParam = normalizeBackendUrl(params.get('api_url') || params.get('backend') || '');
        if (fromParam) return fromParam;
      } catch (e) {}
      const fromStorage = normalizeBackendUrl(safeGetStorage('dp_backend_url') || '');
      if (fromStorage) return fromStorage;
      return normalizeBackendUrl(DEFAULT_BACKEND_URL);
    }

    function getActiveBackendUrl() {
      return normalizeBackendUrl(state.backendUrl) || resolveAutoBackendUrl();
    }

    // ==========================================
    // 2. 應用程式初始化與雙人雲端即時同步
    // ==========================================
    function applyLoadedRoomData(data) {
      state.spots = Array.isArray(data.spots) ? data.spots : [];
      state.roomName = typeof data.roomName === 'string' ? data.roomName.trim() : '';
      state.travelMode = data.travelMode || 'transit';
      if (data.plannedDate) state.plannedDate = data.plannedDate;
      if (data.backendUrl && !state.backendUrl) state.backendUrl = normalizeBackendUrl(data.backendUrl);
      return data.roles || null;
    }

    function initApp() {
      // 0ms 優先攔截原生 PWA share_target（?share_url / ?share_text / ?share_title / ?share）並立即清洗網址列
      const shareIntent = captureInitialShareIntent();
      const autoBackendUrl = resolveAutoBackendUrl();
      if (autoBackendUrl) {
        state.backendUrl = autoBackendUrl;
        safeSetStorage('dp_backend_url', autoBackendUrl);
      }
      // 不等 Google Maps JS API 初始化，攔截瞬間立刻搶跑 Worker /resolve
      const earlyShareResolvePromise = shareIntent
        ? resolveViaWorker(shareIntent.rawQuery, { nocache: false })
        : null;

      // 必須於初始化 Google Maps 與 Firebase 之前同步補回上次房號（僅 history.replaceState，絕不觸發重整）
      const hadUrlRoomBeforeRestore = Boolean(new URLSearchParams(window.location.search).get('room'));
      const restoredRoom = restoreLastRoomWithoutReload();
      const params = new URLSearchParams(window.location.search);
      const initialPushSpotId = String(params.get('spot') || '').trim();
      const initialQuickImportId = String(params.get('qi') || '').trim();
      if (initialQuickImportId && /^qi-[a-z0-9_-]{4,64}$/i.test(initialQuickImportId)) {
        preferredPendingQuickImportId = initialQuickImportId;
      }
      if (initialPushSpotId || initialQuickImportId) {
        if (initialPushSpotId) params.delete('spot');
        if (initialQuickImportId) params.delete('qi');
        try {
          const qs = params.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`);
        } catch (e) {}
      }

      let room = params.get('room') || restoredRoom;
      let createdBrandNewRoom = false;
      if (!room) {
        room = Math.random().toString(36).substring(2, 8).toUpperCase();
        createdBrandNewRoom = true;
        params.set('room', room);
        try {
          window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
        } catch (e) {}
      }
      rememberRoomCode(room);
      state.roomId = room;
      const roomCodeEl = document.getElementById('roomCodeDisplay');
      if (roomCodeEl) roomCodeEl.textContent = room;
      const syncRoomEl = document.getElementById('syncStatusRoomCode');
      if (syncRoomEl) syncRoomEl.textContent = room;

      const hashData = decodeStateFromHash();
      const localSaved = safeGetStorage(`dp_room_${room}`);
      let loadedRawRoles = null;

      if (hashData && Array.isArray(hashData.spots)) {
        loadedRawRoles = applyLoadedRoomData(hashData);
      } else if (localSaved) {
        try {
          loadedRawRoles = applyLoadedRoomData(JSON.parse(localSaved));
        } catch (e) {
          state.spots = [];
          state.roomName = '';
        }
      } else {
        state.spots = [];
        state.roomName = '';
      }

      // 安全補齊固定雙角色（p1 / p2）並還原此裝置在該房間的角色選擇
      state.roles = normalizeRoomRoles(loadedRawRoles, state.spots);
      const savedRoleForRoom = readSavedRoleForRoom(room);
      state.activeRoleId = savedRoleForRoom || 'p1';
      if (!savedRoleForRoom && createdBrandNewRoom) saveRoleForRoom(room, 'p1');
      syncActiveRoleHeaderUI();

      if (state.spots.length > 0) {
        state.selectedId = state.spots[0].id;
      }

      probeDisplayRefreshRate();
      initLiquidGlassEngine();
      initScrollEdgeFades();
      if (shareIntent) {
        // share_target 冷啟動先讓極速匯入琉璃卡 0ms 順滑進場，340ms 後再啟動 Leaflet 下載與解析，避免首幀主執行緒擠塞
        deferLeafletBootForShare = true;
      }
      renderAll();
      syncAppThemeUI({ animate: false });
      requestAnimationFrame(() => refreshShellGlass());
      // 外部叫起無本機房號時，先向 Firebase /appMeta/activeRoom 補齊預設房間，再連線或切換房間
      connectFirebaseBackground(room, {
        shouldPromptRoleOnFirstLoad: !shareIntent && hadUrlRoomBeforeRestore && !savedRoleForRoom,
        skipInitialActiveRoomWrite: Boolean(shareIntent && createdBrandNewRoom)
      });
      if (shareIntent) {
        if (createdBrandNewRoom) {
          resolveActiveRoomFallbackForShare(room);
        }
        startShareQuickImport(shareIntent, earlyShareResolvePromise);
        setTimeout(() => {
          if (deferLeafletBootForShare) {
            deferLeafletBootForShare = false;
            loadLeafletAssetsOnDemand();
          }
        }, 340);
      }
      checkBackendHealth(false);
      registerAppServiceWorker({
        onUpdateReady() {
          showStatusPill('已有新版本', 6500, 'success', {
            tag: 'pwa-update',
            actionLabel: '更新',
            onAction: () => window.location.reload()
          });
        }
      });
      initPwaInstallSupport({
        onAvailabilityChange(installState) {
          const wrap = document.getElementById('pwaInstallWrap');
          if (wrap) wrap.classList.toggle('hidden', !(installState && installState.canInstall));
        }
      });
      initNetworkStatusMonitor({
        onOffline({ initial }) {
          setSyncStatus(false, '離線檢視', '目前離線，行程已安全保留於本機快取');
          if (!initial) {
            showStatusPill('目前離線 · 僅檢視本機', 2600, 'neutral', { tag: 'network-status' });
          }
        },
        onOnline() {
          showStatusPill('已重新連線 · 同步中', 1800, 'success', { tag: 'network-status' });
          checkBackendHealth(false);
        }
      });
      const shortcutAction = !shareIntent ? consumePwaShortcutAction() : '';
      if (shortcutAction) {
        setTimeout(() => { handlePwaShortcutAction(shortcutAction); }, 280);
      }
      initPwaLaunchQueue(handleWarmPwaLaunch);
      initServiceWorkerPushNavigationListener(handlePushNotificationNavigate);
      clearAppBadgeAndUnread({
        backendUrl: getActiveBackendUrl(),
        roomId: room,
        role: state.activeRoleId
      });
      syncRoomPushSubscriptionIfEnabled({
        backendUrl: getActiveBackendUrl(),
        roomId: room,
        role: state.activeRoleId
      });
      if (initialPushSpotId && !shareIntent) {
        if (state.spots.some((s) => s && s.id === initialPushSpotId)) {
          setTimeout(() => focusSpotFromPushTarget(initialPushSpotId), 260);
        } else {
          pendingPushTargetSpotId = initialPushSpotId;
        }
      }
      scheduleGpuLayerPrewarm();

      // 若是帶 ?room= 進房且本機未選過角色（例如旅伴收到連結），若未即時連上雲端也於 700ms 後展開角色引導氣泡
      if (!shareIntent && hadUrlRoomBeforeRestore && !savedRoleForRoom) {
        setTimeout(() => {
          maybeTriggerFirstVisitRolePrompt(room);
        }, 700);
      }
    }

    let pendingRemoteSync = null;
    let pendingPushTargetSpotId = '';
    let pushToggleBusy = false;
    let pushToggleStage = '';
    let pushLastFailureHint = '';
    let hasShownOfflineSyncNotice = false;
    let lastAppliedSnapshotFingerprint = '';
    let lastSyncedActiveRoomKey = '';
    let pendingActiveRoomSync = false;
    let hydratedRoomId = '';
    let hiddenBaselineSpotIds = null;
    let backgroundAddedSpotIds = new Set();
    let foregroundResumeWatch = null;
    let pendingBounceSpotIds = new Set();
    let bgWakeupFeedbackTimer = null;

    function getCurrentRoomName() {
      const custom = state.roomName && String(state.roomName).trim();
      if (custom) return custom;
      const holiday = resolveHolidayForDate(state.plannedDate);
      if (holiday) {
        const topCity = detectTripCityName(state.spots);
        return topCity ? `${holiday.title} · ${topCity}` : holiday.title;
      }
      return deriveCurrentTripTitle() || '約會行程';
    }

    function ensureFirebaseDb() {
      if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
      db = firebase.database();
    }

    function syncActiveRoomMeta(force) {
      if (!state.roomId) return;
      const roomName = getCurrentRoomName();
      const syncKey = `${state.roomId}|${roomName}`;
      if (!force && lastSyncedActiveRoomKey === syncKey) return;

      if (!db && typeof firebase !== 'undefined' && firebaseConfig.databaseURL) {
        try {
          ensureFirebaseDb();
        } catch (_) {}
      }
      if (!db) {
        pendingActiveRoomSync = true;
        return;
      }

      pendingActiveRoomSync = false;
      lastSyncedActiveRoomKey = syncKey;
      const payload = {
        roomId: state.roomId,
        roomName,
        updatedAt: Date.now()
      };
      try {
        db.ref('appMeta/activeRoom').set(payload).catch(() => {});
      } catch (_) {}
    }

    function resetBackgroundSyncTracker() {
      if (typeof window.exitSortWorkbench === 'function') window.exitSortWorkbench({ discard: true });
      clearUndoOptimizeState();
      clearDeletedSpotUndo();
      closeSpotActionMenu();
      hydratedRoomId = '';
      hiddenBaselineSpotIds = null;
      backgroundAddedSpotIds.clear();
      foregroundResumeWatch = null;
      pendingBounceSpotIds.clear();
      if (bgWakeupFeedbackTimer) {
        clearTimeout(bgWakeupFeedbackTimer);
        bgWakeupFeedbackTimer = null;
      }
    }

    function animateNewMapPinsEntrance(spotIds, options) {
      const opts = options || {};
      const ids = Array.from(spotIds || []).filter(Boolean);
      if (ids.length === 0) return 0;
      const reduced = prefersReducedMotion();
      const findPinEl = (id) => {
        if (Array.isArray(gmapMarkers) && gmapMarkers.length > 0) {
          const matchedMarker = gmapMarkers.find((m) => m && m.__spotId === id && m.content);
          if (matchedMarker && matchedMarker.content && typeof matchedMarker.content.querySelector === 'function') {
            const directPin = matchedMarker.content.querySelector('.pin-badge');
            if (directPin) return directPin;
          }
        }
        const safeId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
          ? CSS.escape(id)
          : String(id).replace(/"/g, '\\"');
        return document.querySelector(`#interactiveMap [data-marker-spot-id="${safeId}"] .pin-badge`)
          || document.querySelector(`#interactiveMap .pin-badge[data-pin-spot-id="${safeId}"]`);
      };
      let animatedCount = 0;
      ids.forEach((id, idx) => {
        const pinEl = findPinEl(id);
        if (!pinEl || typeof pinEl.animate !== 'function') return;
        animatedCount++;
        pinEl.getAnimations().forEach((a) => a.cancel());
        const restScale = pinEl.classList.contains('is-selected') ? 1.18 : 1;
        if (reduced) {
          pinEl.animate(
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: 220, easing: 'ease-out', fill: 'backwards' }
          );
          return;
        }
        const keyframes = opts.quickImport
          ? [
              { transform: 'scale(0.62)', opacity: 0, offset: 0 },
              { transform: `scale(${(restScale * 1.08).toFixed(3)})`, opacity: 1, offset: 0.55 },
              { transform: `scale(${restScale})`, opacity: 1, offset: 1 }
            ]
          : [
              { transform: 'translate3d(0, -10px, 0) scale(0.65)', opacity: 0, offset: 0 },
              { transform: `translate3d(0, 0, 0) scale(${(restScale * 1.08).toFixed(3)})`, opacity: 1, offset: 0.56 },
              { transform: `translate3d(0, 0, 0) scale(${restScale})`, opacity: 1, offset: 1 }
            ];
        pinEl.animate(
          keyframes,
          {
            duration: opts.quickImport ? 240 : 280,
            delay: Math.min(idx * 45, 220),
            easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
            fill: 'backwards'
          }
        );
      });
      return animatedCount;
    }

    function triggerBackgroundWakeupFeedback() {
      if (document.hidden) return;
      const ids = Array.from(backgroundAddedSpotIds);
      if (ids.length === 0) return;
      backgroundAddedSpotIds.clear();
      foregroundResumeWatch = null;

      const firstSpot = state.spots.find((s) => s && s.id === ids[0]) || null;
      const firstShort = firstSpot ? smartShortSpotName(firstSpot.name) : '新收藏地點';
      const msg = ids.length === 1
        ? `已加入「${firstShort}」`
        : `已加入「${firstShort}」等 ${ids.length} 站`;

      showStatusPill(msg, 4200, 'ok', {
        tag: 'wakeup-added',
        showProgress: true,
        actionLabel: '查看',
        onAction() {
          if (firstSpot && state.spots.some((s) => s && s.id === firstSpot.id)) {
            openSpotDetailFromList(firstSpot.id);
            focusSpotPairOnActiveMap(firstSpot, isMobileSheetViewport() ? 'half' : undefined);
          }
        }
      });

      const bounceIds = [...ids];
      requestAnimationFrame(() => {
        // 清單內新收進的卡片以微幅高光掃描淡入
        bounceIds.forEach((spotId) => {
          const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(spotId) : spotId;
          const cardEl = document.querySelector(`#spotList [data-spot-id="${escId}"] .rb-spot-card`);
          if (cardEl) {
            cardEl.classList.remove('is-wakeup-highlight');
            void cardEl.offsetWidth;
            cardEl.classList.add('is-wakeup-highlight');
            setTimeout(() => cardEl.classList.remove('is-wakeup-highlight'), 720);
          }
        });
        fitAllMapMarkers();
        requestAnimationFrame(() => {
          animateNewMapPinsEntrance(bounceIds);
        });
      });
    }

    function scheduleBackgroundWakeupFeedback() {
      if (document.hidden || backgroundAddedSpotIds.size === 0) return;
      if (bgWakeupFeedbackTimer) clearTimeout(bgWakeupFeedbackTimer);
      bgWakeupFeedbackTimer = setTimeout(() => {
        bgWakeupFeedbackTimer = null;
        triggerBackgroundWakeupFeedback();
      }, 120);
    }

    function computeRoomFingerprint(plannedDate, travelMode, roles, spots, roomName) {
      try {
        return JSON.stringify({
          n: roomName || '',
          d: plannedDate || '',
          m: travelMode || 'transit',
          r: roles || {},
          s: (spots || []).map((s) => s ? {
            id: s.id, name: s.name, address: s.address, category: s.category,
            checked: Boolean(s.checked), coords: s.coords, phone: s.phone,
            rating: s.rating, reviewCount: s.reviewCount, priceLevel: s.priceLevel,
            openingHours: s.openingHours, weeklyHours: s.weeklyHours,
            note: s.note, votes: s.votes, voters: s.voters, lastVotedAt: s.lastVotedAt,
            comments: s.comments
          } : null)
        });
      } catch (_) {
        return '';
      }
    }

    function maybeTriggerFirstVisitRolePrompt(room) {
      if (quickImportState && quickImportState.active) return;
      const r = room || state.roomId;
      if (!r || rolePromptShownForRoom === r) return;
      if (readSavedRoleForRoom(r)) return;
      if (isMotionBusy()) {
        const unsub = onMotionIdle(() => {
          unsub();
          maybeTriggerFirstVisitRolePrompt(r);
        });
        return;
      }
      rolePromptShownForRoom = r;
      openRoleSwitcherPopover(true);
    }

    const LOCAL_CLIENT_ID = 'c_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    let pendingLocalActorMeta = null;
    let lastSyncedActorMeta = null;
    let lastSeenRemoteActorTs = 0;

    function recordLocalActor(action, spot, previewText) {
      if (!action || !spot || !spot.id) return;
      const roleId = getActiveRoleId();
      const actorName = String((getRoleObj(roleId) && getRoleObj(roleId).name) || state.nickname || '').trim();
      pendingLocalActorMeta = {
        roleId,
        actorName,
        clientId: LOCAL_CLIENT_ID,
        action: String(action),
        spotId: String(spot.id),
        spotName: smartShortSpotName(spot.name || '').slice(0, 14),
        ts: Date.now()
      };

      // 非同步通知雲端 Worker 推播給另一半（僅高訊號動作：新增地點／新增留言，絕不阻塞主執行緒或手勢）
      if (!isMemoryReadOnly() && (action === 'add-spot' || action === 'comment-spot')) {
        notifyPartnerPushUpdate({
          backendUrl: getActiveBackendUrl(),
          roomId: state.roomId,
          actorRole: roleId,
          actorName,
          actionType: action === 'comment-spot' ? 'spot_note' : 'spot_add',
          spotId: String(spot.id),
          spotName: String(spot.name || ''),
          preview: previewText ? String(previewText) : '',
          roomTitle: getCurrentRoomName()
        });
      }
    }

    function focusSpotFromPushTarget(spotId) {
      if (!spotId) return false;
      const target = state.spots.find((s) => s && s.id === spotId);
      if (!target) return false;
      if (isMobileSheetViewport()) {
        openSpotDetailFromList(target.id);
      } else {
        selectSpot(target.id);
      }
      return true;
    }

    function handlePushNotificationNavigate({ roomId, spotId } = {}) {
      clearAppBadgeAndUnread({
        backendUrl: getActiveBackendUrl(),
        roomId: roomId || state.roomId,
        role: state.activeRoleId
      });
      if (roomId && roomId !== state.roomId) {
        pendingPushTargetSpotId = spotId || '';
        switchToRoom(roomId);
        if (spotId && state.spots.some((s) => s && s.id === spotId)) {
          pendingPushTargetSpotId = '';
          setTimeout(() => focusSpotFromPushTarget(spotId), 120);
        }
        return;
      }
      if (spotId) {
        if (!focusSpotFromPushTarget(spotId)) {
          pendingPushTargetSpotId = spotId;
        }
      }
    }

    function isProtectedStatusPillActive() {
      return islandStack.some((it) => it && !it.exiting && it.protected);
    }

    function focusSpotFromPartnerToast(spotId, action) {
      const target = state.spots.find((s) => s && s.id === spotId);
      if (!target) return;
      if (isMobileSheetViewport()) {
        openSpotDetailFromList(target.id);
        if (action === 'comment-spot') {
          setTimeout(() => {
            const commentSection = document.getElementById('commentList');
            if (commentSection && typeof commentSection.scrollIntoView === 'function') {
              commentSection.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
            }
          }, 260);
        }
      } else {
        selectSpot(target.id);
        focusSpotPairOnActiveMap(target);
      }
    }

    function maybeShowMutualIncludePill(spot) {
      if (!spot || spot.checked || isMemoryReadOnly()) return false;
      if (getSpotVoteInfo(spot).count < 2) return false;
      if (quickImportState && quickImportState.active) return false;
      const shortName = smartShortSpotName(spot.name || '').slice(0, 14);
      const targetSpotId = spot.id;
      showStatusPill(`兩人都想去「${shortName}」`, 3800, 'ok', {
        tag: 'mutual-include',
        actionLabel: '排入路線',
        showProgress: true,
        onAction: () => {
          const liveSpot = state.spots.find((s) => s && s.id === targetSpotId);
          if (liveSpot && !liveSpot.checked) {
            toggleSpotCheck(liveSpot.id);
          }
        }
      });
      return true;
    }

    function maybeNotifyRemotePartnerActivity(remoteActor) {
      if (!remoteActor || typeof remoteActor !== 'object') return;
      const ts = Number(remoteActor.ts || 0);
      if (!ts || ts <= lastSeenRemoteActorTs) return;
      lastSeenRemoteActorTs = ts;
      if (!remoteActor.clientId || remoteActor.clientId === LOCAL_CLIENT_ID) return;
      if (document.hidden || (Date.now() - ts) > 15000) return;
      if (isMotionBusy() || isReorderLocked() || (quickImportState && quickImportState.active)) return;
      const modalBackdrop = document.getElementById('spotModal');
      if (modalBackdrop && modalBackdrop.classList.contains('is-open')) return;

      const targetSpot = remoteActor.spotId
        ? state.spots.find((s) => s && s.id === remoteActor.spotId)
        : null;
      if (!targetSpot) return;

      const roleObj = remoteActor.roleId ? getRoleObj(remoteActor.roleId) : null;
      const rawActor = String((roleObj && roleObj.name) || remoteActor.actorName || '').trim();
      const actorLabel = (rawActor && !/^(我|另一半|旅伴|成員[12]|P[12])$/i.test(rawActor)) ? rawActor : '對方';
      const spotName = smartShortSpotName(targetSpot.name || remoteActor.spotName || '').slice(0, 14);
      const action = String(remoteActor.action || '');

      if (action === 'vote-spot' && !targetSpot.checked && getSpotVoteInfo(targetSpot).count >= 2) {
        maybeShowMutualIncludePill(targetSpot);
        return;
      }

      let message = '';
      if (action === 'add-spot') {
        message = `${actorLabel} 新增「${spotName}」`;
      } else if (action === 'include-spot') {
        message = `${actorLabel} 排入「${spotName}」`;
      } else if (action === 'comment-spot') {
        message = `${actorLabel} 留言「${spotName}」`;
      } else if (action === 'vote-spot') {
        message = `${actorLabel} 想去「${spotName}」`;
      }
      if (!message) return;

      const targetSpotId = targetSpot.id;
      showStatusPill(message, 3600, 'neutral', {
        tag: `partner-activity:${targetSpotId}:${action}`,
        actionLabel: '查看',
        showProgress: true,
        onAction: () => focusSpotFromPartnerToast(targetSpotId, action)
      });
    }

    function applyRemoteRoomSnapshot(data, opts) {
      const options = opts || {};
      if (!data) {
        hydratedRoomId = state.roomId || hydratedRoomId;
        saveState();
        syncActiveRoomMeta(false);
        return;
      }
      const nextSpots = data.spots
        ? (Array.isArray(data.spots)
            ? data.spots
            : Object.entries(data.spots).map(([k, v]) => (v && typeof v === 'object' ? (v.id ? v : { ...v, id: k }) : null))
          ).filter((s) => s && typeof s === 'object')
        : [];
      const nextRoomName = typeof data.roomName === 'string' ? data.roomName.trim() : (state.roomName || '');
      const nextTravelMode = data.travelMode || 'transit';
      const nextPlannedDate = data.plannedDate || state.plannedDate;
      const nextRoles = normalizeRoomRoles(data.roles, nextSpots);

      // 離線唯讀快取：同步成功即持久化最新行程至 localStorage；比對資料指紋一致時跳過 DOM 重繪避免閃爍
      // 注意：不可單憑 updatedAt === lastLocalSavedAt 提早返回，以免 Worker 直接寫入 /rooms/{id}/spots/{spotId} 時漏收新站點
      const incomingFingerprint = computeRoomFingerprint(nextPlannedDate, nextTravelMode, nextRoles, nextSpots, nextRoomName);
      const currentFingerprint = computeRoomFingerprint(state.plannedDate, state.travelMode, state.roles, state.spots, state.roomName);
      if (state.roomId) {
        safeSetStorage(`dp_room_${state.roomId}`, JSON.stringify({
          roomName: nextRoomName,
          plannedDate: nextPlannedDate,
          backendUrl: data.backendUrl || getActiveBackendUrl(),
          spots: nextSpots,
          travelMode: nextTravelMode,
          roles: nextRoles,
          updatedAt: data.updatedAt || Date.now()
        }));
      }
      if (incomingFingerprint && (incomingFingerprint === lastAppliedSnapshotFingerprint || incomingFingerprint === currentFingerprint)) {
        if (data.lastActor && typeof data.lastActor === 'object') {
          lastSyncedActorMeta = data.lastActor;
          lastSeenRemoteActorTs = Math.max(lastSeenRemoteActorTs, Number(data.lastActor.ts || 0));
        }
        lastAppliedSnapshotFingerprint = incomingFingerprint;
        hydratedRoomId = state.roomId || hydratedRoomId;
        if (options.shouldPromptRoleOnFirstLoad) {
          maybeTriggerFirstVisitRolePrompt(state.roomId);
        }
        syncActiveRoomMeta(false);
        syncPendingQuickImportsFromRemote(data.pendingQuickImports);
        return;
      }

      // 偵測背景期間（或剛切回前景 WebSocket 重連瞬間）由外部／Worker 新增的收藏站點
      const isRoomHydrated = hydratedRoomId === state.roomId;
      const incomingActor = (data.lastActor && typeof data.lastActor === 'object') ? data.lastActor : null;
      if (incomingActor) {
        lastSyncedActorMeta = incomingActor;
        if (!isRoomHydrated) {
          lastSeenRemoteActorTs = Math.max(lastSeenRemoteActorTs, Number(incomingActor.ts || 0));
        }
      }
      let resumeNewlyAdded = false;
      if (isRoomHydrated) {
        if (document.hidden) {
          const baseline = hiddenBaselineSpotIds || new Set((state.spots || []).map((s) => s && s.id).filter(Boolean));
          nextSpots.forEach((s) => {
            if (s && s.id && !baseline.has(s.id)) {
              backgroundAddedSpotIds.add(s.id);
            }
          });
        } else if (
          foregroundResumeWatch
          && foregroundResumeWatch.roomId === state.roomId
          && Date.now() <= foregroundResumeWatch.expiresAt
        ) {
          nextSpots.forEach((s) => {
            if (s && s.id && !foregroundResumeWatch.baselineIds.has(s.id)) {
              backgroundAddedSpotIds.add(s.id);
              resumeNewlyAdded = true;
            }
          });
        }
      }
      hydratedRoomId = state.roomId || hydratedRoomId;
      lastAppliedSnapshotFingerprint = incomingFingerprint;

      const prevOrderSig = state.spots.map(s => s.id).join('|');
      const nextOrderSig = nextSpots.map(s => s.id).join('|');
      const sameMembersReordered = prevOrderSig !== nextOrderSig
        && state.spots.length === nextSpots.length
        && state.spots.length > 1
        && state.spots.every(s => nextSpots.some(ns => ns && ns.id === s.id));
      if (sameMembersReordered) {
        captureReorderFlip(state.selectedId, 0);
      }
      state.spots = nextSpots;
      state.roomName = nextRoomName;
      state.travelMode = nextTravelMode;
      if (data.plannedDate) state.plannedDate = data.plannedDate;

      // 同步雙角色名稱（若雲端尚無 roles 節點則安全補齊，不覆寫已存暱稱）
      const hadRemoteRoles = Boolean(data.roles && data.roles.p1 && data.roles.p2);
      state.roles = nextRoles;
      syncActiveRoleHeaderUI();
      if (!hadRemoteRoles && db && state.roomId) {
        db.ref(`rooms/${state.roomId}/roles`).set(state.roles).catch(() => {});
      }

      if (data.backendUrl) {
        const remoteBackend = normalizeBackendUrl(data.backendUrl);
        if (remoteBackend && remoteBackend !== getActiveBackendUrl()) {
          state.backendUrl = remoteBackend;
          safeSetStorage('dp_backend_url', remoteBackend);
          checkBackendHealth(false);
        }
      }
      if (state.spots.length === 0) {
        state.selectedId = null;
      } else if (!state.selectedId || !state.spots.some(s => s.id === state.selectedId)) {
        state.selectedId = state.spots[0].id;
      }
      renderAll();
      syncActiveRoomMeta(false);
      syncPendingQuickImportsFromRemote(data.pendingQuickImports);
      if (pendingPushTargetSpotId && state.spots.some((s) => s && s.id === pendingPushTargetSpotId)) {
        const targetId = pendingPushTargetSpotId;
        pendingPushTargetSpotId = '';
        setTimeout(() => focusSpotFromPushTarget(targetId), 120);
      }
      refreshQuickImportDuplicateAndTitle();

      const roleMenu = document.getElementById('roleSwitcherPopover');
      if (roleMenu && roleMenu.classList.contains('is-open') && !editingRoleId) {
        renderRoleSwitcherPopover(false);
      }
      if (options.shouldPromptRoleOnFirstLoad) {
        maybeTriggerFirstVisitRolePrompt(state.roomId);
      }
      if (resumeNewlyAdded && !document.hidden) {
        scheduleBackgroundWakeupFeedback();
      } else if (isRoomHydrated && incomingActor) {
        maybeNotifyRemotePartnerActivity(incomingActor);
      }
    }

    onMotionIdle(() => {
      if (pendingRemoteSync !== null) {
        const queued = pendingRemoteSync;
        pendingRemoteSync = null;
        applyRemoteRoomSnapshot(queued);
      }
    });

    function connectFirebaseBackground(room, opts) {
      const options = opts || {};
      try {
        if (typeof firebase !== 'undefined' && firebaseConfig.databaseURL) {
          ensureFirebaseDb();
          if (!options.skipInitialActiveRoomWrite) {
            syncActiveRoomMeta(true);
          }
          const roomRef = db.ref(`rooms/${room}`);
          let isFirstValue = true;

          roomRef.on('value', (snapshot) => {
            // 首次上線靜默更新綠點與氣泡內容，不彈出多餘提示
            setSyncStatus(true, '已同步', '雲端即時連線中（雙人同步）');
            hasShownOfflineSyncNotice = false;
            const data = snapshot.val();
            const firstLoadOpts = isFirstValue ? options : {};
            isFirstValue = false;
            if (isMotionBusy()) {
              pendingRemoteSync = data || false;
              return;
            }
            applyRemoteRoomSnapshot(data, firstLoadOpts);
          }, () => {
            setSyncStatus(false, '本機', '目前離線，變更暫存於本機');
            if (!hasShownOfflineSyncNotice) {
              hasShownOfflineSyncNotice = true;
              showStatusPill('同步暫時離線 · 改存本機', 2400, 'warning');
            }
          });
        } else {
          setSyncStatus(false, '本機', '本機/網址共編模式');
        }
      } catch {
        setSyncStatus(false, '本機', '本機/網址共編模式');
      }
    }

    function setSyncStatus(isOnline, text, detailTitle) {
      const pill = document.getElementById('syncStatusPillBtn');
      const dot = document.getElementById('syncStatusDot');
      const label = document.getElementById('syncStatusText');
      const popDot = document.getElementById('syncStatusPopDot');
      const popTitle = document.getElementById('syncStatusPopTitle');
      const popDesc = document.getElementById('syncStatusPopDesc');
      const popRoom = document.getElementById('syncStatusRoomCode');

      const shortText = isOnline ? '已同步' : (text || '本機');
      const titleMsg = detailTitle || (isOnline ? '雲端即時連線中（雙人同步）' : '本機/網址共編模式');
      if (pill) {
        pill.title = titleMsg;
      }
      const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const offlineDotBg = isBrowserOffline ? 'bg-[#94A3B8]' : 'bg-[var(--status-warn-dot)]';
      if (dot) {
        // 正常連線時安靜隱藏；離線時以低飽和霧灰靜默標記，零干擾不跳紅條
        dot.className = isOnline
          ? 'hidden'
          : `w-2 h-2 rounded-full ${offlineDotBg} transition-colors duration-200 shrink-0`;
      }
      if (label) label.textContent = shortText;
      if (popDot) {
        popDot.className = isOnline
          ? 'w-2.5 h-2.5 rounded-full bg-[var(--status-ok-dot)] transition-colors duration-200 shrink-0'
          : `w-2.5 h-2.5 rounded-full ${offlineDotBg} transition-colors duration-200 shrink-0`;
      }
      if (popTitle) {
        popTitle.textContent = isOnline
          ? '雲端即時連線中'
          : (isBrowserOffline ? '離線檢視中（本機快取）' : '目前為本機離線模式');
      }
      if (popDesc) {
        popDesc.textContent = isOnline
          ? '雙人行程變更會自動即時同步，無需手動重新整理。'
          : '無法連上雲端資料庫，您的修改仍會安全保存在本機瀏覽器中。';
      }
      if (popRoom && state.roomId) popRoom.textContent = state.roomId;
    }

    function toggleSyncStatusPopover() {
      const menu = document.getElementById('syncStatusPopover');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        const joinBox = document.getElementById('joinRoomInlineBox');
        if (joinBox) joinBox.classList.add('hidden');
        renderTripCabinetPopover();
      }
      toggleCustomDropdown('syncStatus');
    }

    let lastLocalSavedAt = 0;

    function saveState() {
      const nowTs = Date.now();
      lastLocalSavedAt = nowTs <= lastLocalSavedAt ? lastLocalSavedAt + 1 : nowTs;
      if (pendingLocalActorMeta) {
        lastSyncedActorMeta = { ...pendingLocalActorMeta, ts: lastLocalSavedAt };
        lastSeenRemoteActorTs = Math.max(lastSeenRemoteActorTs, lastLocalSavedAt);
        pendingLocalActorMeta = null;
      }
      const rawPayload = {
        roomName: state.roomName || '',
        plannedDate: state.plannedDate,
        backendUrl: getActiveBackendUrl(),
        spots: state.spots,
        travelMode: state.travelMode,
        roles: state.roles,
        updatedAt: lastLocalSavedAt
      };
      if (lastSyncedActorMeta) {
        rawPayload.lastActor = lastSyncedActorMeta;
      }
      const payloadJson = JSON.stringify(rawPayload);
      const payload = JSON.parse(payloadJson);
      safeSetStorage(`dp_room_${state.roomId}`, payloadJson);
      lastAppliedSnapshotFingerprint = computeRoomFingerprint(
        state.plannedDate,
        state.travelMode,
        state.roles,
        state.spots,
        state.roomName
      );
      foregroundResumeWatch = null;

      if (db) {
        db.ref(`rooms/${state.roomId}`).update(payload).catch(() => {});
      } else {
        encodeStateToHash(payload);
      }
      syncActiveRoomMeta(false);
    }

    function encodeStateToHash(obj) {
      try {
        const encoded = btoa(encodeURIComponent(JSON.stringify(obj)));
        window.history.replaceState({}, '', `${window.location.search}#data=${encoded}`);
      } catch (e) {}
    }

    function decodeStateFromHash() {
      try {
        const hash = window.location.hash;
        if (!hash.startsWith('#data=')) return null;
        return JSON.parse(decodeURIComponent(atob(hash.replace('#data=', ''))));
      } catch (e) {
        return null;
      }
    }

    // ==========================================
    // 3. 座標可信度分級、地址保留與店家微資訊萃取引擎
    // ==========================================
    const COORD_TRUST_RANK = {
      google_places_api: 7,
      manual: 6,
      google_pin: 5,
      worker_hours: 4,
      worker_expand: 4,
      og_image: 3,
      google_view: 3,
      osm_address: 2,
      osm_guess: 1
    };

    function getCoordTrustRank(source) {
      return COORD_TRUST_RANK[source || ''] || 0;
    }

    // 判斷新座標是否應覆蓋舊座標（高可信度來源如 Worker/Google 圖釘可覆蓋 OSM 猜測）
    function shouldUpgradeCoords(currentCoords, currentSource, newCoords, newSource) {
      if (!parseCoordPair(newCoords)) return false;
      if (!parseCoordPair(currentCoords)) return true;
      const currRank = getCoordTrustRank(currentSource || 'osm_guess');
      const nextRank = getCoordTrustRank(newSource || 'osm_guess');
      return nextRank >= currRank;
    }

    // 全站統一 Inline SVG 符號庫入口（委派至 js/icons.js，Apple SF Symbols 圓潤幾何語彙）
    function lucideIcon(name, cls) {
      return renderIcon(name, { className: cls || 'w-3.5 h-3.5' });
    }

    function stripUiEmoji(text) {
      return String(text || '')
        .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]+\s*/gu, '')
        .trim();
    }

    function getTravelModeIconName(mode) {
      if (mode === 'walking') return 'walk';
      if (mode === 'driving') return 'car';
      return 'train';
    }

    function getCoordPrecisionBadgeInfo(spot) {
      if (!spot || !parseCoordPair(spot.coords)) {
        return {
          icon: 'clock',
          text: '定位中',
          cls: 'rb-precision-neutral'
        };
      }
      const rank = getCoordTrustRank(spot.coordSource || 'worker_expand');
      if (rank >= 4) {
        return {
          icon: 'locate-arrow',
          text: '精準定位',
          cls: 'rb-precision-mint'
        };
      }
      if (rank >= 2) {
        return {
          icon: 'map-pin',
          text: '地址定位',
          cls: 'rb-precision-sky'
        };
      }
      return {
        icon: 'alert-triangle',
        text: '推測位置',
        cls: 'rb-precision-amber'
      };
    }

    function updateModalCoordBadge(coords, coordSource) {
      const badge = document.getElementById('modalCoordBadge');
      if (!badge) return;
      if (!parseCoordPair(coords)) {
        badge.classList.add('hidden');
        return;
      }
      const info = getCoordPrecisionBadgeInfo({ coords, coordSource });
      badge.textContent = info.text;
      badge.className = `text-[10px] font-bold px-2 py-0.5 rounded-full border ${info.cls}`;
      badge.classList.remove('hidden');
    }

    function setModalCoordsIfBetter(newCoords, newSource) {
      const coordsEl = document.getElementById('inputCoords');
      const sourceEl = document.getElementById('inputCoordSource');
      if (!coordsEl || !sourceEl) return false;
      if (shouldUpgradeCoords(coordsEl.value, sourceEl.value, newCoords, newSource)) {
        coordsEl.value = newCoords;
        sourceEl.value = newSource;
        updateModalCoordBadge(newCoords, newSource);
        return true;
      }
      return false;
    }

    function normalizeCityToken(text) {
      return String(text || '').replace(/臺/g, '台');
    }

    function extractTaiwanCity(text) {
      const norm = normalizeCityToken(text);
      const m = norm.match(/(台北|新北|桃園|台中|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東)[市縣]/);
      return m ? m[1] : '';
    }

    function extractTaiwanDistrict(address) {
      const norm = normalizeCityToken(address);
      // 嚴格排除區/鄉/鎮/市/路/街作為區名內部字元，杜絕「台中市西屯區市政北七路」誤配成「台中市西屯區市」
      const m = norm.match(/((?:台北|新北|桃園|台中|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東)[市縣][^\s,，、區鄉鎮市路街道巷弄號\d]{1,3}[區鄉鎮市])/);
      if (m) return m[1];
      return extractTaiwanCity(norm);
    }

    // 價位格式化函式（detail = 詳情頁完整參考區間 ｜ compact = 清單精簡顯示）
    // 優先使用 spot.priceRange 真實區間；相容 $~$$$$、0~4、PRICE_LEVEL_* 字串
    function formatPriceDisplay(spotOrRaw, mode = 'detail') {
      const isDetail = mode !== 'compact';
      const hasObj = spotOrRaw && typeof spotOrRaw === 'object';
      const explicitRange = hasObj && spotOrRaw.priceRange ? String(spotOrRaw.priceRange).trim() : '';
      if (explicitRange) {
        return explicitRange
          .replace(/(?:NT|TWD|NTD)\s*\$\s*/gi, '$')
          .replace(/\s*[–—\-~～]\s*/g, '–')
          .replace(/\$\$+/g, '$');
      }
      const raw = hasObj ? spotOrRaw.priceLevel : spotOrRaw;
      if (raw === null || raw === undefined) return isDetail ? '未提供' : '';
      const str = String(raw).trim();
      if (!str) return isDetail ? '未提供' : '';
      const upper = str.toUpperCase();
      if (upper === '0' || upper === 'FREE' || upper === 'PRICE_LEVEL_FREE' || str === '免費') {
        return '免費';
      }
      if (upper === '1' || upper === '$' || upper === 'INEXPENSIVE' || upper === 'PRICE_LEVEL_INEXPENSIVE') {
        return isDetail ? '約 $200 內' : '$200 內';
      }
      if (upper === '2' || upper === '$$' || upper === 'MODERATE' || upper === 'PRICE_LEVEL_MODERATE') {
        return isDetail ? '約 $200–600' : '$200–600';
      }
      if (upper === '3' || upper === '$$$' || upper === 'EXPENSIVE' || upper === 'PRICE_LEVEL_EXPENSIVE') {
        return isDetail ? '約 $600–1,200' : '$600–1,200';
      }
      if (upper === '4' || upper === '$$$$' || upper === 'VERY_EXPENSIVE' || upper === 'PRICE_LEVEL_VERY_EXPENSIVE') {
        return isDetail ? '$1,200 以上' : '$1,200+';
      }
      let normalized = str
        .replace(/\s*[–—\-~～]\s*/g, '–')
        .replace(/(?:NT|TWD|NTD)\s*\$\s*/gi, '$')
        .replace(/\$\$+/g, '$');
      if (/^\d[\d,]*(?:–\d[\d,]*)?\+?$/.test(normalized)) {
        normalized = `$${normalized}`;
      }
      return normalized;
    }

    // 向下相容封裝（預設採精簡台幣區間）
    function normalizePriceLevel(raw) {
      return formatPriceDisplay(raw, 'compact');
    }

    // 去除詳情與清單營業時間前綴多餘星期字樣（頂部已選定約會日期）
    function stripLeadingWeekdayPrefix(rawText) {
      const text = String(rawText || '').trim();
      if (!text) return '';
      return text
        .replace(/^(?:星期[一二三四五六日天]|週[一二三四五六日天]|周[一二三四五六日天]|禮拜[一二三四五六日天])\s*[:：\-–—]?\s*/, '')
        .trim();
    }

    // 統一全站左右抽屜營業時間格式化（去星期、多段中點分隔、當日公休、24 小時、未提供時段）
    function formatSpotHoursDisplay(dayHours) {
      if (!dayHours) {
        return { text: '未提供時段', isClosed: false, isEmpty: true };
      }
      if (dayHours.isClosed) {
        return { text: '當日公休', isClosed: true, isEmpty: false };
      }
      const stripped = stripLeadingWeekdayPrefix(dayHours.text) || String(dayHours.text || '').trim();
      if (!stripped) {
        return { text: '未提供時段', isClosed: false, isEmpty: true };
      }
      if (/24\s*小時|全天營業|24\s*hours/i.test(stripped)) {
        return { text: '24 小時', isClosed: false, isEmpty: false };
      }
      const formatted = stripped
        .replace(/(\d{1,2}:\d{2})\s*[-–—~～]\s*(\d{1,2}:\d{2})/g, '$1–$2')
        .replace(/\s*[、,，;；]\s*/g, ' · ')
        .replace(/\s+\/\s+/g, ' · ')
        .replace(/\s*·\s*/g, ' · ');
      return { text: formatted, isClosed: false, isEmpty: false };
    }

    // 從文字中萃取台灣市話、手機或免付費電話（避開日期、座標與營業時間）
    function extractTaiwanPhoneFromText(rawText) {
      if (!rawText || typeof rawText !== 'string') return '';
      const text = normalizeHoursPunctuation(repairMojibakeAndEncoding(rawText) || rawText);
      const patterns = [
        /(?:^|[^\d])(\+886[\s\-]?0?(?:9\d{2}[\s\-]?\d{3}[\s\-]?\d{3}|[2-8][\s\-]?\d{3,4}[\s\-]?\d{4}))(?=$|[^\d])/,
        /(?:^|[^\d])(0800[\s\-]?\d{3}[\s\-]?\d{3})(?=$|[^\d])/,
        /(?:^|[^\d])(09\d{2}[\s\-]?\d{3}[\s\-]?\d{3})(?=$|[^\d])/,
        /(?:^|[^\d])(\(?0[2-8]\d?\)?[\s\-]?\d{3,4}[\s\-]?\d{4})(?=$|[^\d])/
      ];
      for (const re of patterns) {
        const m = text.match(re);
        if (m && m[1]) {
          const candidate = m[1].trim().replace(/\s+/g, ' ');
          const digits = candidate.replace(/\D/g, '');
          if (digits.length >= 9 && digits.length <= 12) {
            return candidate;
          }
        }
      }
      return '';
    }

    // 從網頁 JSON-LD（LocalBusiness / Restaurant 等）萃取完整店家資訊
    function extractJsonLdStoreMeta(rawHtml) {
      const result = { rating: '', reviewCount: '', priceLevel: '', phone: '', address: '' };
      if (!rawHtml || typeof rawHtml !== 'string') return result;

      const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
      let match;
      while ((match = scriptRegex.exec(rawHtml)) !== null) {
        try {
          const parsed = JSON.parse(match[1].trim());
          const nodes = [];
          const collect = (obj) => {
            if (!obj || typeof obj !== 'object') return;
            if (Array.isArray(obj)) obj.forEach(collect);
            else {
              nodes.push(obj);
              if (Array.isArray(obj['@graph'])) obj['@graph'].forEach(collect);
            }
          };
          collect(parsed);

          for (const node of nodes) {
            if (!result.phone && node.telephone) {
              result.phone = extractTaiwanPhoneFromText(String(node.telephone)) || String(node.telephone).trim();
            }
            if (!result.priceLevel && node.priceRange) {
              result.priceLevel = normalizePriceLevel(node.priceRange);
            }
            if (node.aggregateRating && typeof node.aggregateRating === 'object') {
              const rv = parseFloat(node.aggregateRating.ratingValue);
              if (!result.rating && !isNaN(rv) && rv >= 1 && rv <= 5) {
                result.rating = rv.toFixed(1);
              }
              const rc = node.aggregateRating.reviewCount || node.aggregateRating.ratingCount;
              if (!result.reviewCount && rc) {
                result.reviewCount = String(rc).replace(/[^\d,]/g, '');
              }
            }
            if (!result.address && node.address) {
              if (typeof node.address === 'string') {
                result.address = extractTaiwanAddressFromText(node.address) || node.address.trim();
              } else if (typeof node.address === 'object') {
                const combined = [
                  node.address.addressRegion || '',
                  node.address.addressLocality || '',
                  node.address.streetAddress || ''
                ].filter(Boolean).join('');
                if (combined) result.address = combined;
              }
            }
          }
        } catch (e) {}
      }
      return result;
    }

    // 從標題、描述或分享文字中萃取台灣完整地址（保留供精準定位、微卡片與多點導航使用）
    function extractTaiwanAddressFromText(rawText) {
      if (!rawText || typeof rawText !== 'string') return '';
      const repaired = repairMojibakeAndEncoding(rawText) || rawText;
      if (!repaired) return '';

      const segments = repaired.split(/[·•|\n]/).map(s => s.trim()).filter(Boolean);
      for (const seg of segments) {
        const m = seg.match(/(?:\d{3,6}\s*)?(?:台灣|臺灣)?\s*(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)(?:市|縣)\s*[^\n,，;；"']{3,44}/);
        if (m && m[0]) {
          return m[0]
            .replace(/^\d{3,6}\s*/, '')
            .replace(/^(?:台灣|臺灣)\s*/, '')
            .replace(/\s+/g, '')
            .replace(/(?:營業中|已打烊|電話|評分).*$/, '')
            .trim();
        }
      }
      const inlineMatch = repaired.match(/(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)(?:市|縣)[\u4e00-\u9fff0-9\-之巷弄號樓段街路區鄉鎮]{4,40}/);
      return inlineMatch ? inlineMatch[0].trim() : '';
    }

    // 從 Google 地圖文字／HTML／Worker 回傳中萃取評分、評論數、價位、電話與地址
    function extractStoreMetaFromText(rawText) {
      const rawStr = String(rawText || '');
      if (!rawStr) return { rating: '', reviewCount: '', priceLevel: '', phone: '', address: '' };

      const looksLikeHtml = /<[a-z][\s\S]*>/i.test(rawStr);
      const jsonLd = looksLikeHtml ? extractJsonLdStoreMeta(rawStr) : { rating: '', reviewCount: '', priceLevel: '', phone: '', address: '' };
      const plain = looksLikeHtml ? stripHtmlToPlainText(decodeUnicodeEscapes(rawStr)) : (repairMojibakeAndEncoding(rawStr) || rawStr);

      let rating = jsonLd.rating || '';
      let reviewCount = jsonLd.reviewCount || '';
      let priceLevel = jsonLd.priceLevel || '';
      const phone = jsonLd.phone || extractTaiwanPhoneFromText(plain);
      const address = jsonLd.address || extractTaiwanAddressFromText(plain);

      if (!rating) {
        const ratingMatch = plain.match(/([1-5]\.\d)\s*(?:★|⭐|顆星|星|分|\/5)(?:\s*\(([\d,]+)\))?/)
          || plain.match(/([1-5]\.\d)\s*\(([\d,]+)\)/)
          || plain.match(/(?:評分|星等)\s*[:：]?\s*([1-5]\.\d)/)
          || plain.match(/[★⭐]\s*([1-5]\.\d)/);
        if (ratingMatch) {
          const val = parseFloat(ratingMatch[1]);
          if (val >= 1.0 && val <= 5.0) {
            rating = val.toFixed(1);
            if (!reviewCount && ratingMatch[2]) reviewCount = ratingMatch[2];
          }
        }
      }

      if (!reviewCount) {
        const revMatch = plain.match(/([\d,]+)\s*(?:則評論|則評價|篇評論|reviews?)/i);
        if (revMatch) reviewCount = revMatch[1];
      }

      if (!priceLevel) {
        const priceRangeMatch = plain.match(/((?:NT)?\$[\d,]+\s*[–—\-~]\s*(?:NT)?\$?[\d,]+)/i);
        if (priceRangeMatch) {
          priceLevel = normalizePriceLevel(priceRangeMatch[1]);
        } else {
          const dollarMatch = plain.match(/(?:^|[\s·•|｜,，])(\${1,4})(?=$|[\s·•|｜,，])/);
          if (dollarMatch) priceLevel = dollarMatch[1];
        }
      }

      return { rating, reviewCount, priceLevel, phone, address };
    }

    function applyStoreMetaToModal(meta, forceOverwrite) {
      if (!meta) return;
      const addrEl = document.getElementById('inputAddress');
      const phoneEl = document.getElementById('inputPhone');
      const ratingEl = document.getElementById('inputRating');
      const reviewEl = document.getElementById('inputReviewCount');
      const priceEl = document.getElementById('inputPriceLevel');

      if (meta.address && addrEl && (forceOverwrite || !addrEl.value.trim())) {
        addrEl.value = meta.address;
      }
      if (meta.phone && phoneEl && (forceOverwrite || !phoneEl.value.trim())) {
        phoneEl.value = meta.phone;
      }
      if (meta.rating && ratingEl && (forceOverwrite || !ratingEl.value.trim())) {
        ratingEl.value = meta.rating;
      }
      if (meta.reviewCount && reviewEl && (forceOverwrite || !reviewEl.value.trim())) {
        reviewEl.value = meta.reviewCount;
      }
      if (meta.priceLevel && priceEl && (forceOverwrite || !priceEl.value.trim())) {
        priceEl.value = normalizePriceLevel(meta.priceLevel);
      }
    }

    // ==========================================
    // 4. Google 地圖智慧解析（統一 Worker /resolve ＋ 候選分店確認 ＋ 防競態）
    // ==========================================
    let shortUrlResolveTimer = null;
    let activeShortUrlRequestId = 0;
    let activeModalResolveController = null;
    let activeModalResolvePromise = null;
    let modalMetaFetchedAt = 0;
    let modalAppleUrl = '';
    let currentResolveCandidates = [];
    let pasteTriggeredFlag = false;
    let lastFailedResolveInput = '';
    const WORKER_RESOLVE_TIMEOUT_MS = 11500;
    const META_FETCH_THROTTLE_MS = 7 * 86400 * 1000;
    const INVISIBLE_CONTROL_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
    const APPLE_MEANINGLESS_NAMES_RE = /^(?:標記的位置|已標記的位置|已放置的圖釘|放置的圖釘|目前位置|我的位置|Dropped\s+Pin|Marked\s+Location|Current\s+Location|My\s+Location|Apple\s*(?:地圖|Maps))$/i;
    const MAP_URL_EXTRACT_RE = /(?:(?:https?:\/\/|intent:\/\/|comgooglemaps:\/\/|maps:\/\/|maps:\?)[^\s<>"'「」『』【】，。！？；：]+|(?:maps\.apple\/p\/|(?:beta\.)?maps\.apple\.com(?:\/|\?))[^\s<>"'「」『』【】，。！？；：]*)/i;
    const HAS_ANY_URL_SCHEME_RE = /(?:https?:\/\/|intent:\/\/|comgooglemaps:\/\/|maps:\/\/|maps:\?|(?:^|\s)(?:maps\.apple\/p\/|(?:beta\.)?maps\.apple\.com))/i;

    function preprocessLocationInput(raw) {
      return String(raw || '')
        .replace(INVISIBLE_CONTROL_CHARS_RE, '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\b(https?|intent|comgooglemaps|maps):\/\//gi, (_, proto) => `${proto.toLowerCase()}://`)
        .replace(/\bmaps:\?/gi, 'maps:?')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    function isAppleMeaninglessTitle(str) {
      return APPLE_MEANINGLESS_NAMES_RE.test(String(str || '').trim());
    }

    function isAppleMapsUrl(urlStr) {
      const u = preprocessLocationInput(urlStr);
      if (!u) return false;
      return /(?:(?:https?:\/\/)?(?:(?:beta\.)?maps\.apple(?:\.com)?\/(?:p|t|g)\/[^\s/?#]+|(?:beta\.)?maps\.apple\.com(?:\/|\?|$))|(?:^|\s)maps:(?:\/\/|\?))/i.test(u);
    }

    function isGoogleMapsUrl(urlStr) {
      const u = preprocessLocationInput(urlStr);
      if (!u) return false;
      return isShortGoogleMapsUrl(u)
        || /(?:google\.com(?:\.tw)?\/maps|maps\.google\.com|g\.page|g\.co\/kgs|comgooglemaps:\/\/)/i.test(u);
    }

    function isSupportedMapUrl(urlStr) {
      return isGoogleMapsUrl(urlStr) || isAppleMapsUrl(urlStr);
    }

    function extractMapUrlFromText(rawText) {
      const cleaned = preprocessLocationInput(rawText);
      // 先偵測單行未編碼空白的 Apple 地圖長連結（例如 Safari 位址列複製出的 address=..., 台灣&coordinate=...&name=...）
      const lines = cleaned.split(/[\r\n]+/);
      for (const line of lines) {
        const lm = line.match(/((?:https?:\/\/|maps:\/\/|maps:\?)?(?:beta\.)?maps\.apple\.com(?:\/[^\s?#]*)?\?[^\r\n]+)/i);
        if (lm && lm[1] && /[?&](?:coordinate|ll|sll|center|name|q|query|address|place-id|auid|source|destination|daddr|saddr)=/i.test(lm[1])) {
          let fullApple = lm[1].trim().replace(/[.,;!?]+$/, '').replace(/ /g, '%20');
          if (/^(?:beta\.)?maps\.apple\.com/i.test(fullApple)) fullApple = `https://${fullApple}`;
          return fullApple;
        }
      }
      const m = cleaned.match(MAP_URL_EXTRACT_RE);
      if (!m || !m[0]) return '';
      let matched = m[0].trim().replace(/[.,;!?]+$/, '');
      if (/^(?:(?:beta\.)?maps\.apple(?:\.com)?\/(?:p|t|g)\/|(?:beta\.)?maps\.apple\.com)/i.test(matched)) {
        matched = `https://${matched}`;
      }
      // Apple 短網址若帶 .com 會 404，正規化回 maps.apple/p/<token>
      matched = matched.replace(/^https?:\/\/(?:beta\.)?maps\.apple\.com\/p\/([^\s/?#]+)/i, 'https://maps.apple/p/$1');
      return matched;
    }

    // 從 Apple 地圖連結（含 /search、/place、舊版 ?q=）抽出可供雲端文字備援查詢的店名／地址
    function extractAppleFallbackQueryFromUrl(rawUrl, extraLeadingText) {
      const candidates = [];
      const pushClean = (val) => {
        const s = String(val || '').replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
        if (!s || isAppleMeaninglessTitle(s) || parseCoordPair(s)) return;
        if (!candidates.includes(s)) candidates.push(s);
      };
      if (rawUrl && isAppleMapsUrl(rawUrl)) {
        try {
          const normalized = rawUrl
            .replace(/^maps:\/\//i, 'https://maps.apple.com/')
            .replace(/^maps:\?/i, 'https://maps.apple.com/?')
            .replace(/ /g, '%20');
          const u = new URL(normalized);
          const p = u.searchParams;
          const rawName = (p.get('name') || p.get('q') || p.get('query') || '').replace(/[\r\n]+/g, ' ').trim();
          const rawAddr = cleanTaiwanAddressForApple((p.get('address') || '').replace(/[\r\n]+/g, ' ').trim());
          const cleanName = cleanNameForAppleSearch(rawName);
          if (cleanName && rawAddr) pushClean(buildAppleTextQuery(cleanName, rawAddr));
          if (cleanName) pushClean(cleanName);
          if (rawAddr) pushClean(rawAddr);
        } catch (_) {}
      }
      if (extraLeadingText) {
        pushClean(cleanNameForAppleSearch(extraLeadingText));
      }
      return candidates[0] || '';
    }

    // 裝置環境與 Apple Unified Maps URLs（iOS 18.4+ / iPadOS 18.4+ / macOS 15.4+ 或非 Apple 瀏覽器）偵測
    function isAppleDevice() {
      const ua = navigator.userAgent || '';
      const touchPts = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
      if (/iPhone|iPad|iPod/i.test(ua)) return true;
      if (/Macintosh|Mac OS X/i.test(ua)) return true;
      if (touchPts > 1 && /MacIntel/i.test(navigator.platform || '')) return true;
      return false;
    }

    function isVerAtLeast(maj, min, reqMaj, reqMin) {
      return maj > reqMaj || (maj === reqMaj && min >= reqMin);
    }

    function supportsAppleUnifiedUrls() {
      const ua = navigator.userAgent || '';
      const touchPts = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

      // 1. iPhone / iPad / iPod：需 iOS / iPadOS 18.4+（iOS 26 起 UA 中的 OS 版本可能凍結，同步檢查 Safari Version）
      if (/iPhone|iPad|iPod/i.test(ua)) {
        const safariVerMatch = ua.match(/Version\/(\d+)\.(\d+)/i);
        if (safariVerMatch) {
          const vMaj = parseInt(safariVerMatch[1], 10);
          const vMin = parseInt(safariVerMatch[2], 10);
          if (isVerAtLeast(vMaj, vMin, 18, 4)) return true;
        }
        const iosMatch = ua.match(/(?:CPU\s+(?:iPhone\s+)?)?OS\s+(\d+)[_.](\d+)/i);
        if (!iosMatch) return true;
        const maj = parseInt(iosMatch[1], 10);
        const min = parseInt(iosMatch[2], 10);
        return isVerAtLeast(maj, min, 18, 4);
      }

      // 2. iPadOS 桌面模式（Macintosh + maxTouchPoints > 1）或 macOS：需 macOS 15.4+（Safari 18.4+）
      if (/Macintosh|Mac OS X/i.test(ua)) {
        const macMatch = ua.match(/Mac\s+OS\s+X\s+(\d+)[_.](\d+)/i);
        const safariVerMatch = ua.match(/Version\/(\d+)\.(\d+)/i);
        if (touchPts > 1) {
          if (safariVerMatch) {
            const vMaj = parseInt(safariVerMatch[1], 10);
            const vMin = parseInt(safariVerMatch[2], 10);
            return isVerAtLeast(vMaj, vMin, 18, 4);
          }
          return true;
        }
        if (macMatch) {
          const mMaj = parseInt(macMatch[1], 10);
          const mMin = parseInt(macMatch[2], 10);
          if (mMaj >= 15) {
            return mMaj > 15 || mMin >= 4;
          }
          // macOS Catalina 以上 Safari/Chrome UA 常凍結為 10_15_7：若為 Safari 以 Version/18.4+ 判定
          if (mMaj === 10 && mMin === 15) {
            if (safariVerMatch) {
              const vMaj = parseInt(safariVerMatch[1], 10);
              const vMin = parseInt(safariVerMatch[2], 10);
              return isVerAtLeast(vMaj, vMin, 18, 4);
            }
            return true;
          }
          return false;
        }
        return true;
      }

      // 3. 非 Apple 裝置（Android / Windows / Linux）開啟 maps.apple.com 會進入 Apple Maps 網頁版
      return true;
    }

    // 單點 Google 地圖連結產生器
    function buildGoogleMapsSpotUrl(spot) {
      if (!spot) return '#';
      if (spot.url && /^https?:\/\/.*(?:google\.com|goo\.gl|g\.page)/i.test(spot.url)) {
        return spot.url;
      }
      if (spot.placeId) {
        return buildPlaceIdLookupUrl(spot.name || '約會地點', spot.placeId);
      }
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatSpotForDirectionsParam(spot))}`;
    }

    // 判定是否已具備 Apple 原生 POI 識別碼（place-id / auid / maps.apple/p 短網址）
    function isDirectApplePlaceUrl(urlStr) {
      const u = String(urlStr || '').trim();
      if (!u || !/^https?:\/\//i.test(u) || !isAppleMapsUrl(u)) return false;
      return /maps\.apple\/p\/[^\s/?#]+|[?&](?:place-id|auid)=[^&#]+/i.test(u);
    }

    // 清洗店名供 Apple 地圖 POI 搜尋：底線轉空白、剝除 SEO 後綴（保留合法分店名）與營業狀態括號，排除無意義標題與純座標
    function cleanNameForAppleSearch(rawName) {
      let s = String(rawName || '').trim();
      if (!s || s === '約會地點' || isAppleMeaninglessTitle(s) || parseCoordPair(s)) return '';
      s = s
        .replace(/_/g, ' ')
        .replace(/^【[^】]{1,18}】\s*/, '')
        .replace(/\s*[（(](?:預約制|公休|暫停營業|已歇業|需預約|寵物友善|訂位)[^)）]{0,16}[)）]\s*$/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (!s || s === '約會地點' || isAppleMeaninglessTitle(s) || parseCoordPair(s)) return '';
      const parts = s.split(/\s*[｜]\s*|\s+\|\s+/).map(p => p.trim()).filter(Boolean);
      if (parts.length > 1 && parts[0].length >= 2) {
        const branchTail = parts[1];
        const isShortBranch = branchTail.length <= 8 && /(?:[店館站廠區廳樓]|門市|分店|旗艦|本館|總店)$/.test(branchTail);
        return isShortBranch ? `${parts[0]} ${branchTail}` : parts[0];
      }
      return s;
    }

    // 清洗台灣地址前綴（郵遞區號與「台灣」），提升 Apple 地圖地理編碼與 POI 配對率
    function cleanTaiwanAddressForApple(rawAddr) {
      const s = String(rawAddr || '').trim();
      if (!s) return '';
      return s
        .replace(/^\s*(?:\d{3,6}\s*)?(?:台|臺)灣\s*/, '')
        .replace(/^\s*\d{3,6}\s*(?=(?:台|臺|新北|桃園|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|澎湖|金門|連江))/, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    // 組合 Apple 文字查詢字串（避免店名與地址重複拼接）
    function buildAppleTextQuery(searchName, cleanAddr) {
      if (searchName && cleanAddr) {
        const normName = normalizeCityToken(searchName);
        const normAddr = normalizeCityToken(cleanAddr);
        if (normName.includes(normAddr)) return searchName;
        if (normAddr.includes(normName)) return cleanAddr;
        return `${searchName} ${cleanAddr}`;
      }
      return searchName || cleanAddr || '';
    }

    // 單點 Apple 地圖連結產生器（優先還原原生 Apple POI，其餘以座標錨定搜尋開啟商家資訊卡）
    function buildAppleMapsSpotUrl(spot, unifiedOverride) {
      if (!spot) return '#';
      if (isDirectApplePlaceUrl(spot.appleUrl)) {
        return String(spot.appleUrl).trim();
      }
      if (isDirectApplePlaceUrl(spot.url)) {
        return String(spot.url).trim();
      }
      const unified = typeof unifiedOverride === 'boolean' ? unifiedOverride : supportsAppleUnifiedUrls();
      const pair = parseCoordPair(spot.coords);
      const coordStr = pair ? formatCoordPair(pair[0], pair[1]) : '';
      const rawName = String(spot.name || '').trim();
      const searchName = cleanNameForAppleSearch(rawName);
      const address = cleanTaiwanAddressForApple(spot.address);

      // 有有效店名：走 /search?query=...&center=...&span=...（或舊版 ?q=...&sll=...&spn=...）
      // 避免 /place?coordinate=... 或 ?q=...&ll=... 強制落成「定位到座標但無商家資訊的純圖釘」
      if (searchName) {
        if (pair) {
          return unified
            ? `https://maps.apple.com/search?query=${encodeURIComponent(searchName)}&center=${coordStr}&span=0.003,0.003`
            : `https://maps.apple.com/?q=${encodeURIComponent(searchName)}&sll=${coordStr}&spn=0.003,0.003`;
        }
        const queryWithLoc = buildAppleTextQuery(searchName, address);
        return unified
          ? `https://maps.apple.com/search?query=${encodeURIComponent(queryWithLoc)}`
          : `https://maps.apple.com/?q=${encodeURIComponent(queryWithLoc)}`;
      }

      if (address) {
        if (pair) {
          return unified
            ? `https://maps.apple.com/search?query=${encodeURIComponent(address)}&center=${coordStr}&span=0.003,0.003`
            : `https://maps.apple.com/?q=${encodeURIComponent(address)}&sll=${coordStr}&spn=0.003,0.003`;
        }
        return unified
          ? `https://maps.apple.com/search?query=${encodeURIComponent(address)}`
          : `https://maps.apple.com/?q=${encodeURIComponent(address)}`;
      }

      if (pair) {
        return unified
          ? `https://maps.apple.com/place?coordinate=${coordStr}&name=${encodeURIComponent(rawName || '約會地點')}`
          : `https://maps.apple.com/?q=${encodeURIComponent(rawName || '約會地點')}&ll=${coordStr}`;
      }

      const fallback = rawName || '約會地點';
      return unified
        ? `https://maps.apple.com/search?query=${encodeURIComponent(fallback)}`
        : `https://maps.apple.com/?q=${encodeURIComponent(fallback)}`;
    }

    // 抽出 Apple Unified Maps Place ID（僅接收官方 I... 格式，避免把舊版純數字 auid 誤傳入 *-place-id）
    function extractApplePlaceId(spot) {
      if (!spot) return '';
      const rawCandidates = [spot.applePlaceId, spot.appleUrl, spot.url];
      for (const raw of rawCandidates) {
        const str = String(raw || '').trim();
        if (!str) continue;
        if (/^I[A-Za-z0-9]{10,}$/.test(str)) return str;
        const match = str.match(/[?&]place-id=(I[A-Za-z0-9]{10,})(?:&|#|$)/i);
        if (match && match[1]) return match[1];
      }
      return '';
    }

    // Apple 地圖路線停靠點格式化（方案 B+：清洗後店名 ＋ 縣市行政區，不帶門牌號以顯示 POI 店名與店家資訊卡；無店名時退回精準經緯度／地址）
    function formatAppleStopParam(spot) {
      if (!spot) return '';
      const cleanName = cleanNameForAppleSearch(spot.name);
      if (cleanName) {
        const district = extractTaiwanDistrict(spot.address || '');
        if (district && !normalizeCityToken(cleanName).includes(district)) {
          return `${cleanName} ${district}`;
        }
        return cleanName;
      }
      const pair = parseCoordPair(spot.coords);
      if (pair) return formatCoordPair(pair[0], pair[1]);
      const cleanAddr = cleanTaiwanAddressForApple(spot.address);
      if (cleanAddr) return cleanAddr;
      return String(spot.name || '').trim();
    }

    // Apple 地圖多點／單點路線 URL 產生器（3 站以上在 Unified 模式下固定使用 Apple 地圖唯一支援多停靠點的 driving 模式）
    function buildAppleMapsRouteUrl(spots, travelMode, unifiedOverride) {
      const list = Array.isArray(spots) ? spots : [];
      const stopEntries = list
        .map(s => ({ param: formatAppleStopParam(s), placeId: extractApplePlaceId(s) }))
        .filter(item => Boolean(item.param));
      if (stopEntries.length === 0) return '';

      const unified = typeof unifiedOverride === 'boolean' ? unifiedOverride : supportsAppleUnifiedUrls();
      const modeKey = String(travelMode || 'transit').toLowerCase();
      const unifiedModeMap = { driving: 'driving', walking: 'walking', transit: 'transit', cycling: 'cycling' };
      const legacyDirflgMap = { driving: 'd', walking: 'w', transit: 'r', cycling: 'w' };
      const requestedMode = unifiedModeMap[modeKey] || 'transit';
      const appleMode = (unified && stopEntries.length >= 3) ? 'driving' : requestedMode;
      const dirflg = legacyDirflgMap[modeKey] || 'r';

      if (stopEntries.length === 1) {
        const only = stopEntries[0];
        if (!unified) {
          return `https://maps.apple.com/?daddr=${encodeURIComponent(only.param)}&dirflg=${dirflg}`;
        }
        const parts = [`destination=${encodeURIComponent(only.param)}`];
        if (only.placeId) parts.push(`destination-place-id=${encodeURIComponent(only.placeId)}`);
        parts.push(`mode=${appleMode}`);
        return `https://maps.apple.com/directions?${parts.join('&')}`;
      }

      const first = stopEntries[0];
      const last = stopEntries[stopEntries.length - 1];

      if (unified) {
        const parts = [`source=${encodeURIComponent(first.param)}`];
        if (first.placeId) parts.push(`source-place-id=${encodeURIComponent(first.placeId)}`);

        const mids = stopEntries.slice(1, -1);
        for (const mid of mids) {
          parts.push(`waypoint=${encodeURIComponent(mid.param)}`);
        }
        if (mids.length > 0 && mids.every(mid => Boolean(mid.placeId))) {
          for (const mid of mids) {
            parts.push(`waypoint-place-id=${encodeURIComponent(mid.placeId)}`);
          }
        }

        parts.push(`destination=${encodeURIComponent(last.param)}`);
        if (last.placeId) parts.push(`destination-place-id=${encodeURIComponent(last.placeId)}`);
        parts.push(`mode=${appleMode}`);
        return `https://maps.apple.com/directions?${parts.join('&')}`;
      }

      const saddr = encodeURIComponent(first.param);
      const daddr = encodeURIComponent(last.param);
      return `https://maps.apple.com/?saddr=${saddr}&daddr=${daddr}&dirflg=${dirflg}`;
    }

    // 本機個人偏好導航圖資（方案 A：首次點導航問一次並存 localStorage，之後於右上角角色氣泡修改，絕不寫入 Firebase）
    const NAV_PROVIDER_STORAGE_KEY = 'dp_nav_provider';
    let pendingNavProviderCallback = null;

    function hasChosenNavProvider() {
      const stored = safeGetStorage(NAV_PROVIDER_STORAGE_KEY);
      return stored === 'apple' || stored === 'google';
    }

    function resolveDefaultNavProvider() {
      const stored = safeGetStorage(NAV_PROVIDER_STORAGE_KEY);
      if (stored === 'apple' || stored === 'google') return stored;
      return isAppleDevice() ? 'apple' : 'google';
    }
    let localNavProvider = resolveDefaultNavProvider();

    function getNavProvider() {
      return localNavProvider === 'apple' ? 'apple' : 'google';
    }

    // 全站地圖與 Liquid Glass 外觀主題（預設深色模式，記住使用者偏好，絕不寫入 Firebase）
    const APP_THEME_STORAGE_KEY = 'date_map_theme_v1';
    let localAppTheme = safeGetStorage(APP_THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';

    function getAppTheme() {
      return localAppTheme === 'light' ? 'light' : 'dark';
    }

    function isDarkTheme() {
      return getAppTheme() === 'dark';
    }

    let roleThemeInitialized = false;
    let roleThemeDeferredTimer = 0;

    function syncRoleThemeSlider(animate) {
      const track = document.getElementById('roleThemeTrack');
      const thumb = document.getElementById('roleThemeSliderThumb');
      if (!track || !thumb) return;
      thumb.classList.add('is-visible');
      const isLight = !isDarkTheme();
      const pop = document.getElementById('roleSwitcherPopover');
      const popOpen = Boolean(pop && (pop.classList.contains('is-open') || pop.dataset.lgSelectState === 'open' || pop.dataset.lgSelectState === 'opening'));
      if (!popOpen) {
        thumb.style.transform = isLight ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
        return;
      }
      const activeBtn = track.querySelector(`[data-app-theme="${isLight ? 'light' : 'dark'}"]`);
      if (!activeBtn || !(activeBtn.offsetWidth > 0)) {
        thumb.style.transform = isLight ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
        return;
      }
      const immediate = !animate || !roleThemeInitialized;
      animateSegmentedTabTo('roleThemeTrack', activeBtn, { immediate });
      roleThemeInitialized = true;
    }

    function syncAppThemeUI(options) {
      const opts = options || {};
      const theme = getAppTheme();
      const dark = theme === 'dark';
      document.documentElement.dataset.theme = theme;
      const hint = document.getElementById('roleThemeStatusHint');
      if (hint) hint.textContent = dark ? '深色' : '淺色';
      document.querySelectorAll('#roleThemeTrack [data-app-theme]').forEach((btn) => {
        const active = btn.getAttribute('data-app-theme') === theme;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      syncRoleThemeSlider(Boolean(opts.animate));
    }

    function setAppTheme(theme, options) {
      if (theme !== 'dark' && theme !== 'light') return;
      const opts = options || {};
      const changed = localAppTheme !== theme;
      localAppTheme = theme;
      safeSetStorage(APP_THEME_STORAGE_KEY, theme);
      if (roleThemeDeferredTimer) {
        clearTimeout(roleThemeDeferredTimer);
        roleThemeDeferredTimer = 0;
      }
      syncAppThemeUI({ animate: true });
      syncAppThemeColor({ immediate: true });
      if (prefersReducedMotion() || !changed) {
        syncGlassTheme();
        recreateInteractiveMapForTheme();
      } else {
        roleThemeDeferredTimer = setTimeout(() => {
          roleThemeDeferredTimer = 0;
          syncGlassTheme();
          recreateInteractiveMapForTheme();
        }, 260);
      }
      if (changed) {
        triggerHaptic('selection', { syncGesture: true });
      }
    }

    function openNavProviderPrompt(onChosenCallback) {
      pendingNavProviderCallback = typeof onChosenCallback === 'function' ? onChosenCallback : null;
      closeAllCustomDropdowns();
      closeSpotActionMenu();
      const modal = document.getElementById('navProviderPromptModal');
      if (modal) {
        openUnifiedModal(modal);
      } else if (pendingNavProviderCallback) {
        const fn = pendingNavProviderCallback;
        pendingNavProviderCallback = null;
        fn();
      }
    }

    function closeNavProviderPrompt() {
      pendingNavProviderCallback = null;
      const modal = document.getElementById('navProviderPromptModal');
      if (modal) closeUnifiedModal(modal);
    }

    function chooseNavProviderFromPrompt(provider) {
      if (provider !== 'google' && provider !== 'apple') return;
      const nextFn = pendingNavProviderCallback;
      pendingNavProviderCallback = null;
      setNavProvider(provider);
      const modal = document.getElementById('navProviderPromptModal');
      if (modal) closeUnifiedModal(modal);
      // 必須於同一同步點擊事件內呼叫，防止 iOS Safari / 行動瀏覽器攔截 window.open
      if (typeof nextFn === 'function') nextFn();
    }

    // 詳情頁單一主導航鍵：依本機預設導航同步文案、圖示與連結；尚未選偏好時維持「在地圖中開啟」＋ href="#"
    function syncDetailPrimaryMapLink(spot, provider) {
      const link = document.getElementById('previewExternalLink');
      const label = document.getElementById('previewExternalLinkLabel');
      const icon = document.getElementById('previewExternalLinkIcon');
      if (!link || !label || !icon) return;
      if (!hasChosenNavProvider()) {
        if (label.textContent !== '在地圖中開啟') label.textContent = '在地圖中開啟';
        if (icon.dataset.iconKey !== 'map-pin') {
          icon.dataset.iconKey = 'map-pin';
          icon.innerHTML = lucideIcon('map-pin', 'lg-icon w-3.5 h-3.5 shrink-0');
        }
        if (link.getAttribute('href') !== '#') link.href = '#';
        return;
      }
      const preferApple = (provider || getNavProvider()) === 'apple';
      const nextLabel = preferApple ? '在 Apple 地圖開啟' : '在 Google 地圖開啟';
      const nextIconKey = preferApple ? 'navigation' : 'map-pin';
      const nextHref = spot ? (preferApple ? buildAppleMapsSpotUrl(spot) : buildGoogleMapsSpotUrl(spot)) : '#';
      if (label.textContent !== nextLabel) label.textContent = nextLabel;
      if (icon.dataset.iconKey !== nextIconKey) {
        icon.dataset.iconKey = nextIconKey;
        icon.innerHTML = lucideIcon(nextIconKey, 'lg-icon w-3.5 h-3.5 shrink-0');
      }
      if (link.getAttribute('href') !== nextHref) link.href = nextHref;
    }

    // 未選偏好時攔截首次點擊：先詢問一次，選完於同一個使用者手勢內開啟外部地圖（防行動瀏覽器攔截彈窗）
    function handleDetailPrimaryMapClick(e) {
      triggerHaptic('tap');
      if (hasChosenNavProvider()) return;
      if (e) e.preventDefault();
      openNavProviderPrompt(() => {
        const s = state.spots.find(x => x.id === state.selectedId);
        if (!s) return;
        const url = getNavProvider() === 'apple' ? buildAppleMapsSpotUrl(s) : buildGoogleMapsSpotUrl(s);
        if (url && url !== '#') window.open(url, '_blank', 'noopener,noreferrer');
      });
    }

    let roleNavInitialized = false;

    function syncRoleNavSlider(animate, _velocityHint, options) {
      const track = document.getElementById('roleNavTrack');
      const thumb = document.getElementById('roleNavSliderThumb');
      if (!track || !thumb) return;
      const opts = options || {};
      const chosen = hasChosenNavProvider();
      if (!chosen) {
        thumb.classList.remove('is-visible', 'is-liquid-moving', 'is-liquefying');
        delete thumb.dataset.moveDir;
        roleNavInitialized = false;
        return;
      }
      thumb.classList.add('is-visible');
      const isApple = getNavProvider() === 'apple';
      const activeBtn = track.querySelector(`[data-role-nav-provider="${isApple ? 'apple' : 'google'}"]`);
      if (!activeBtn || !(activeBtn.offsetWidth > 0)) {
        thumb.style.transform = isApple ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
        return;
      }
      const isFirst = Boolean(!roleNavInitialized || opts.firstSelection);
      animateSegmentedTabTo('roleNavTrack', activeBtn, { immediate: !animate || isFirst });
      if (animate && isFirst && !prefersReducedMotion() && typeof thumb.animate === 'function') {
        thumb.animate(
          [{ opacity: 0 }, { opacity: 1 }],
          { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
        );
      }
      roleNavInitialized = true;
    }

    function setNavProvider(provider, options) {
      if (provider !== 'google' && provider !== 'apple') return;
      const opts = options || {};
      const wasChosen = hasChosenNavProvider();
      const changed = !wasChosen || localNavProvider !== provider;
      localNavProvider = provider;
      safeSetStorage(NAV_PROVIDER_STORAGE_KEY, provider);
      syncNavProviderUI({ skipSlider: true });
      const velocityHint = wasChosen ? (provider === 'apple' ? 240 : -240) : 0;
      syncRoleNavSlider(true, velocityHint, { firstSelection: !wasChosen });
      const activeSpot = state.spots.find(s => s.id === state.selectedId) || state.spots[0] || null;
      syncDetailPrimaryMapLink(activeSpot, provider);
      if (changed) {
        triggerHaptic('tick');
      }
    }

    let lastPrimaryNavUiKey = '';
    function syncPrimaryNavActionUI() {
      const spots = Array.isArray(state.spots) ? state.spots.filter(Boolean) : [];
      const totalCount = spots.length;
      const includedCount = spots.filter(s => s.checked).length;
      const isBrowseAll = includedCount === 0 && totalCount > 0;
      const activeProvider = getNavProvider();
      const isApple = activeProvider === 'apple';
      const chosen = hasChosenNavProvider();
      const uiKey = `${totalCount}|${includedCount}|${activeProvider}|${chosen ? 1 : 0}`;
      if (uiKey === lastPrimaryNavUiKey) return;
      lastPrimaryNavUiKey = uiKey;

      const navBtn = document.getElementById('mobilePrimaryNavBtn');
      const dockLbl = document.getElementById('mobileDockNavLabel');
      const desktopLbl = document.getElementById('desktopChainedRouteLabel');
      const desktopShortLbl = document.getElementById('desktopChainedRouteShortLabel');

      if (navBtn) {
        const nextDisabled = totalCount === 0;
        if (navBtn.disabled !== nextDisabled) navBtn.disabled = nextDisabled;
        const nextMode = isBrowseAll ? (totalCount === 1 ? 'browse-one' : 'browse-all') : 'navigate';
        if (navBtn.dataset.navMode !== nextMode) navBtn.dataset.navMode = nextMode;
        const nextAria = (isBrowseAll && totalCount === 1)
          ? '查看地點'
          : (isBrowseAll ? `查看全部 (${totalCount})` : '開始導航');
        const nextTitle = (isBrowseAll && totalCount === 1)
          ? '在預設地圖查看此地點'
          : (isBrowseAll ? '依順路順序在預設地圖查看全部地點' : '開啟多點導航路線');
        if (navBtn.getAttribute('aria-label') !== nextAria) navBtn.setAttribute('aria-label', nextAria);
        if (navBtn.title !== nextTitle) navBtn.title = nextTitle;
      }

      if (dockLbl) {
        const nextDock = isBrowseAll
          ? (totalCount === 1 ? '查看地點' : `查看全部 (${totalCount})`)
          : (chosen ? (isApple ? 'Apple 導航' : 'Google 導航') : '開始導航');
        if (dockLbl.textContent !== nextDock) dockLbl.textContent = nextDock;
      }

      if (desktopLbl) {
        const nextDesk = (isBrowseAll && totalCount === 1)
          ? (isApple ? '在 Apple 地圖查看地點' : '在 Google 地圖查看地點')
          : (isBrowseAll
            ? (isApple ? `依順路在 Apple 地圖查看全部 (${totalCount})` : `依順路在 Google 地圖查看全部 (${totalCount})`)
            : (isApple ? '一鍵開啟 Apple 地圖多點串聯路線' : '一鍵開啟 Google 地圖多點串聯路線'));
        if (desktopLbl.textContent !== nextDesk) desktopLbl.textContent = nextDesk;
      }

      if (desktopShortLbl) {
        const nextShort = isBrowseAll
          ? (totalCount === 1 ? '查看地點' : `查看全部 (${totalCount})`)
          : (isApple ? 'Apple 路線導航' : 'Google 路線導航');
        if (desktopShortLbl.textContent !== nextShort) desktopShortLbl.textContent = nextShort;
      }
    }

    function syncNavProviderUI(options) {
      const opts = options || {};
      const activeProvider = getNavProvider();
      const isApple = activeProvider === 'apple';

      let activeDesktopBtn = null;
      document.querySelectorAll('.nav-provider-btn').forEach((btn) => {
        const active = btn.getAttribute('data-nav-provider') === activeProvider;
        if (active) activeDesktopBtn = btn;
        btn.className = active
          ? 'nav-provider-btn is-active rb-btn h-8 px-3 rounded-full text-xs font-semibold text-[var(--ink-primary)] cursor-pointer text-center whitespace-nowrap'
          : 'nav-provider-btn rb-btn h-8 px-3 rounded-full text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer text-center whitespace-nowrap';
      });
      syncSegmentedIndicator('navProviderSegmented', 'navProviderIndicator', activeDesktopBtn);

      const chosen = hasChosenNavProvider();
      const roleNavHint = document.getElementById('roleNavStatusHint');
      if (roleNavHint) {
        roleNavHint.textContent = chosen ? '僅套用於此裝置' : '尚未選擇';
      }
      document.querySelectorAll('[data-role-nav-provider]').forEach((btn) => {
        const match = chosen && btn.getAttribute('data-role-nav-provider') === activeProvider;
        btn.classList.toggle('is-active', match);
        btn.setAttribute('aria-pressed', match ? 'true' : 'false');
      });
      syncPrimaryNavActionUI();
      if (!opts.skipSlider) {
        syncRoleNavSlider(false);
      }
    }

    function buildPlaceIdLookupUrl(title, placeId) {
      const cleanId = String(placeId || '').trim();
      if (!cleanId) return '';
      const qTitle = encodeURIComponent(preprocessLocationInput(title) || 'place');
      return `https://www.google.com/maps/search/?api=1&query=${qTitle}&query_place_id=${encodeURIComponent(cleanId)}`;
    }

    function isSpotMetaFresh(spot) {
      if (!spot || !spot.metaFetchedAt) return false;
      const ts = Number(spot.metaFetchedAt);
      return !isNaN(ts) && ts > 0 && (Date.now() - ts) < META_FETCH_THROTTLE_MS;
    }

    function isShortGoogleMapsUrl(urlStr) {
      return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|goo\.gl\/[A-Za-z0-9_-]+|g\.page\/[^\s/?#]+|g\.co\/kgs\/[^\s/?#]+)/i.test(preprocessLocationInput(urlStr));
    }

    function sanitizeShortGoogleMapsUrl(rawUrl) {
      let clean = unwrapGoogleRedirectUrl(preprocessLocationInput(rawUrl)).replace(/^http:\/\//i, 'https://');
      try {
        const parsed = new URL(clean);
        if (isShortGoogleMapsUrl(clean)) {
          ['g_st', 'utm_source', 'utm_medium', 'utm_campaign', 'entry', 'ttu', 'sh'].forEach(p => {
            parsed.searchParams.delete(p);
          });
          clean = parsed.toString().replace(/\?$/, '');
        }
      } catch (e) {
        clean = clean.replace(/([?&])g_st=[^&#]*/gi, '$1').replace(/[?&]$/, '');
      }
      return clean;
    }

    function extractLeadingTextFromShareInput(rawInput, extractedUrl) {
      const withoutUrl = preprocessLocationInput(rawInput).replace(extractedUrl, ' ');
      const lines = withoutUrl
        .split(/[\r\n]+/)
        .map(line => line.trim())
        .filter(Boolean)
        .filter(line => !/^[★☆⭐\d.\s(),，]+$/.test(line))
        .filter(line => !/^\d+\s*(?:則評論|則評價|reviews?)$/i.test(line))
        .filter(line => !/^分享自\s*(?:Google|Apple)\s*(地圖|Maps)/i.test(line))
        .filter(line => !/^Shared\s+from\s+(?:Google|Apple)\s+Maps/i.test(line))
        .filter(line => !isAppleMeaninglessTitle(line));
      const candidate = cleanExtractedPlaceTitle(lines.join(' '));
      return isAppleMeaninglessTitle(candidate) ? '' : candidate;
    }

    function decodePercentUtf8Safely(str) {
      if (!str || typeof str !== 'string') return '';
      return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match) => {
        try {
          return decodeURIComponent(match);
        } catch (e) {
          const hexPairs = match.match(/%[0-9A-Fa-f]{2}/g) || [];
          const bytes = new Uint8Array(hexPairs.map(h => parseInt(h.slice(1), 16)));
          try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch (err) {
            return match;
          }
        }
      });
    }

    function repairMojibakeAndEncoding(rawStr, options) {
      if (!rawStr || typeof rawStr !== 'string') return '';
      let text = rawStr
        .replace(INVISIBLE_CONTROL_CHARS_RE, '')
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/(?:\\x[0-9a-fA-F]{2})+/g, (seq) => {
          const pairs = seq.match(/[0-9a-fA-F]{2}/g) || [];
          try {
            return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(pairs.map(h => parseInt(h, 16))));
          } catch (e) {
            return '';
          }
        })
        .trim();

      const fromUrl = Boolean(options && options.fromUrl);
      if (fromUrl || (!/\s/.test(text) && /%[0-9A-Fa-f]{2}/.test(text))) {
        text = text.replace(/\+/g, ' ');
      }

      for (let i = 0; i < 4; i++) {
        if (/%[0-9A-Fa-f]{2}/.test(text)) {
          const decoded = decodePercentUtf8Safely(text);
          if (decoded === text) break;
          text = decoded;
        } else {
          break;
        }
      }

      const textarea = document.createElement('textarea');
      for (let i = 0; i < 2; i++) {
        textarea.innerHTML = text;
        const decodedHtml = textarea.value.trim();
        if (decodedHtml === text) break;
        text = decodedHtml;
      }

      const hasCjk = /[\u4e00-\u9fff]/.test(text);
      const hasLatin1Mojibake = /[\u0080-\u00ff]{2,}/.test(text);
      if (!hasCjk && hasLatin1Mojibake) {
        try {
          const bytes = new Uint8Array(text.length);
          let allByteRange = true;
          for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            if (code > 0xff) {
              allByteRange = false;
              break;
            }
            bytes[i] = code;
          }
          if (allByteRange) {
            const recovered = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            if (recovered && !recovered.includes('\uFFFD')) {
              text = recovered.trim();
            }
          }
        } catch (e) {}
      }

      text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

      // 不可誤殺含單一 %（如 50%、%Arabica）或 +（如 A+ 咖啡）的正常店名
      if (
        !text ||
        /(?:%[89A-Fa-f][0-9A-Fa-f]){2,}/.test(text) ||
        text.includes('\uFFFD') ||
        /^https?:\/\//i.test(text) ||
        /^(ChIJ|0x[0-9a-f]+:|data=)/i.test(text)
      ) {
        return '';
      }

      return text;
    }

    function looksLikeTaiwanAddress(str) {
      if (!str) return false;
      const s = str.trim();
      return /^(?:\d{3,6}\s*)?(?:台灣|臺灣)?\s*(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)(?:市|縣)/.test(s)
        || /^No\.\s*\d+/i.test(s)
        || /^\d{3,6}\s*(?:Taiwan|Taipei|New Taipei|Taichung|Tainan|Kaohsiung)/i.test(s);
    }

    function looksLikeCoordinateText(str) {
      if (!str) return false;
      const s = str.trim();
      return /^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(s)
        || /^\d{1,3}°\d{1,2}'[\d.]+"[NS]\s+\d{1,3}°\d{1,2}'[\d.]+"[EW]$/i.test(s);
    }

    function extractMetaTagContent(html, attrName, attrVal) {
      if (!html) return '';
      const escaped = attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re1 = new RegExp(`<meta[^>]+${attrName}=["']?${escaped}["']?[^>]+content=["']([^"']+)["']`, 'i');
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']?${escaped}["']?`, 'i');
      const match = html.match(re1) || html.match(re2);
      return match && match[1] ? match[1] : '';
    }

    function isTaiwanMainIslandCoord(lat, lng) {
      return !isNaN(lat) && !isNaN(lng) && lat >= 21.85 && lat <= 25.35 && lng >= 119.95 && lng <= 122.05;
    }

    function unwrapGoogleRedirectUrl(rawUrl) {
      let curr = preprocessLocationInput(rawUrl);
      if (/^comgooglemaps:\/\//i.test(curr)) {
        try {
          const parsed = new URL(curr.replace(/^comgooglemaps:\/\//i, 'https://maps.google.com/'));
          const q = parsed.searchParams.get('q') || parsed.searchParams.get('center') || parsed.searchParams.get('daddr');
          if (q) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
        } catch (e) {}
      }
      if (/^intent:\/\//i.test(curr)) {
        const fallbackMatch = curr.match(/S\.browser_fallback_url=([^;]+)/i);
        if (fallbackMatch && fallbackMatch[1]) {
          try {
            curr = decodeURIComponent(fallbackMatch[1]);
          } catch (e) {}
        } else {
          curr = curr.replace(/^intent:\/\//i, 'https://').split('#Intent;')[0];
        }
      }
      for (let i = 0; i < 4; i++) {
        try {
          const parsed = new URL(curr);
          const next = parsed.searchParams.get('continue')
            || parsed.searchParams.get('url')
            || parsed.searchParams.get('link')
            || parsed.searchParams.get('target');
          if (next && /^https?:\/\//i.test(next)) {
            curr = next;
            continue;
          }
        } catch (e) {}
        break;
      }
      return curr;
    }

    // 精確抓取 Google Maps 真實地點圖釘座標（!3d緯度!4d經度）
    function extractGooglePlacePinCoords(text) {
      if (!text || typeof text !== 'string') return '';
      const normalized = text
        .replace(/\\u003d/gi, '=')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/');
      const regex = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g;
      let match;
      while ((match = regex.exec(normalized)) !== null) {
        const lat = parseFloat(match[1]);
        const lng = parseFloat(match[2]);
        if (isTaiwanMainIslandCoord(lat, lng)) {
          return formatCoordPair(lat, lng);
        }
      }
      return '';
    }

    // 抓取地圖靜態預覽圖（og:image）上的中心座標（Google 地圖專為該地點產生的圖釘預覽中心）
    function extractOgImageCenterCoords(html) {
      if (!html) return '';
      const ogImage = extractMetaTagContent(html, 'property', 'og:image')
        || extractMetaTagContent(html, 'itemprop', 'image');
      if (!ogImage) return '';
      const decoded = ogImage
        .replace(/&amp;/gi, '&')
        .replace(/%252C/gi, ',')
        .replace(/%2C/gi, ',');
      const m = decoded.match(/(?:center|markers)=[^&]*?(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/i);
      if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        if (isTaiwanMainIslandCoord(lat, lng)) {
          return formatCoordPair(lat, lng);
        }
      }
      return '';
    }

    function extractTaiwanCoordsFromUrl(urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return { coords: '', coordSource: '' };
      const normalized = urlStr
        .replace(/\\u003d/gi, '=')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/')
        .replace(/%252C/gi, ',')
        .replace(/%2C/gi, ',');

      const pin = extractGooglePlacePinCoords(normalized);
      if (pin) return { coords: pin, coordSource: 'google_pin' };

      const qCoordMatch = normalized.match(/[?&](?:q|query|ll|sll|center|coordinate)=(?:loc:)?(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/i);
      if (qCoordMatch) {
        const lat = parseFloat(qCoordMatch[1]);
        const lng = parseFloat(qCoordMatch[2]);
        if (isTaiwanMainIslandCoord(lat, lng)) {
          return { coords: formatCoordPair(lat, lng), coordSource: 'google_pin' };
        }
      }

      const viewMatch = normalized.match(/@(2[1-5]\.\d+),(12[0-2]\.\d+|119\.9\d+)/);
      if (viewMatch) {
        const lat = parseFloat(viewMatch[1]);
        const lng = parseFloat(viewMatch[2]);
        if (isTaiwanMainIslandCoord(lat, lng)) {
          return { coords: formatCoordPair(lat, lng), coordSource: 'google_view' };
        }
      }
      return { coords: '', coordSource: '' };
    }

    function cleanExtractedPlaceTitle(rawTitle, options) {
      const repaired = repairMojibakeAndEncoding(rawTitle, options);
      if (!repaired) return '';

      let cleaned = repaired
        .replace(/^\[([^\]]+)\]\(https?:\/\/[^)]+\)$/, '$1')
        .replace(/\s*[-–—|｜]\s*Google\s*(地圖|Maps).*$/i, '')
        .replace(/^\s*Google\s*(地圖|Maps)\s*[-–—|｜:：]\s*/i, '')
        .trim();

      // 修正：英文地址前置且以「號」銜接中文店名（例：401, Taichung City, East District... 186號大魯閣新時代8F烘焙DIY...）
      const enAddrPrefixMatch = cleaned.match(
        /^(?:(?:\d{3,6}\s*[,，\s]+)|(?:No\.\s*\d+[,.\s]*))[^\u4e00-\u9fff]{6,}?\d+\s*號\s*([\u4e00-\u9fff].{1,})$/i
      ) || cleaned.match(
        /^(?:\d{3,6}\s*[,，\s]+)?(?:(?:Taiwan|Taipei|New\s+Taipei|Taoyuan|Taichung|Tainan|Kaohsiung|Keelung|Hsinchu|Miaoli|Changhua|Nantou|Yunlin|Chiayi|Pingtung|Yilan|Hualien|Taitung|No\.|Sec\.|Section|District|City|County|Rd\.?|Road|St\.?|Street|Ln\.?|Lane|Aly\.?|Alley|Blvd\.?)[A-Za-z0-9\s,，.\-\/#']*)+\d+\s*號\s*([\u4e00-\u9fff].{1,})$/i
      );
      if (enAddrPrefixMatch && enAddrPrefixMatch[1]) {
        cleaned = enAddrPrefixMatch[1].trim();
      }

      if (/[·•]/.test(cleaned)) {
        const parts = cleaned.split(/\s*[·•]\s*/).map(p => p.trim()).filter(Boolean);
        const meaningful = parts.filter(p =>
          !/^[★☆⭐\d.\s(),，]+$/.test(p) &&
          !/^\$+$/.test(p) &&
          !/^Google\s*(地圖|Maps)$/i.test(p) &&
          !/^(營業中|已打烊|即將打烊|Open|Closed)$/i.test(p)
        );
        const nonAddress = meaningful.find(p => !looksLikeTaiwanAddress(p) && !looksLikeCoordinateText(p));
        cleaned = nonAddress || meaningful[0] || '';
      }

      if (/\s*[|｜]\s*/.test(cleaned)) {
        const pipeParts = cleaned.split(/\s*[|｜]\s*/).map(p => p.trim()).filter(Boolean);
        if (pipeParts[0] && pipeParts[0].length >= 2) {
          cleaned = pipeParts[0];
        }
      }

      const strippedCommaAddr = cleaned.replace(
        /\s*[,，]\s*(?:\d{3,6}\s*)?(?:台灣|臺灣|台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東|No\.\s*\d|Sec\.\s*\d|Rd\.|St\.|Taiwan|Taipei|New Taipei|Taoyuan|Taichung|Tainan|Kaohsiung).*$/i,
        ''
      );
      if (strippedCommaAddr && !/^\d{3,6}$/.test(strippedCommaAddr.trim())) {
        cleaned = strippedCommaAddr;
      }

      cleaned = cleaned
        .replace(/^(.{2,}?)\s+\d{3,6}\s*(?:台灣|臺灣|台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東).*$/i, '$1')
        .replace(/^(.{2,}?)\s+(?:台灣|臺灣)?(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)(?:市|縣).{2,}(?:路|街|巷|弄|號|段|區).*$/i, '$1');

      cleaned = cleaned
        .replace(/\s*\d\.\d\s*[★☆⭐].*$/, '')
        .replace(/\s*[★☆⭐]+.*$/, '')
        .replace(/^[\s\-–—,:：;；]+|[\s\-–—,:：;；]+$/g, '')
        .trim();

      if (
        !cleaned ||
        cleaned.length > 95 ||
        /^\d{3,6}$/.test(cleaned) ||
        /[<>\{\}]/.test(cleaned) ||
        /maps\.app\.goo\.gl|goo\.gl|g\.page|google\.com|maps\.apple/i.test(cleaned) ||
        looksLikeCoordinateText(cleaned) ||
        isAppleMeaninglessTitle(cleaned) ||
        /^(Google(\s*(地圖|Maps))?|Apple(\s*(地圖|Maps))?|Maps|Before you continue.*|同意|登入|Sign in|Warning:.*|Error.*|40[034].*|429.*|50[023].*|Too Many Requests.*|Just a moment.*|Access Denied.*|Forbidden.*|Cloudflare.*|Redirecting.*|Moved Permanently.*|Consent.*|Sorry.*|Unusual traffic.*)$/i.test(cleaned)
      ) {
        return '';
      }

      return cleaned;
    }

    function pickBestPlaceName(urlName, pageTitle) {
      const a = cleanExtractedPlaceTitle(urlName);
      const b = cleanExtractedPlaceTitle(pageTitle);
      if (!a) return b;
      if (!b) return a;

      const aIsAddr = looksLikeTaiwanAddress(a);
      const bIsAddr = looksLikeTaiwanAddress(b);
      if (aIsAddr && !bIsAddr) return b;
      if (bIsAddr && !aIsAddr) return a;

      const aHasCjk = /[\u4e00-\u9fff]/.test(a);
      const bHasCjk = /[\u4e00-\u9fff]/.test(b);
      if (!aHasCjk && bHasCjk) return b;
      if (aHasCjk && !bHasCjk) return a;

      return a.length <= b.length + 8 ? a : b;
    }

    function extractDetailsFromExpandedUrl(rawTargetUrl) {
      const targetUrl = unwrapGoogleRedirectUrl(rawTargetUrl).replace(/&amp;/g, '&');
      let extractedName = '';
      let extractedAddress = '';
      const coordInfo = extractTaiwanCoordsFromUrl(targetUrl);

      const placeMatch = targetUrl.match(/\/maps\/(?:place|search)\/([^\/@?#]+)/);
      if (placeMatch && placeMatch[1]) {
        const rawSegment = placeMatch[1].replace(/[\])'",;]+$/, '');
        extractedAddress = extractTaiwanAddressFromText(repairMojibakeAndEncoding(rawSegment, { fromUrl: true }) || rawSegment);
        extractedName = cleanExtractedPlaceTitle(rawSegment, { fromUrl: true });
      } else {
        try {
          const parsed = new URL(targetUrl);
          const qParam = parsed.searchParams.get('name') || parsed.searchParams.get('q') || parsed.searchParams.get('query') || parsed.searchParams.get('daddr');
          const addrParam = parsed.searchParams.get('address') || '';
          if (addrParam) {
            extractedAddress = extractTaiwanAddressFromText(addrParam.replace(/[\r\n]+/g, ' ')) || cleanTaiwanAddressForApple(addrParam.replace(/[\r\n]+/g, ' '));
          }
          if (qParam) {
            if (!extractedAddress) extractedAddress = extractTaiwanAddressFromText(qParam);
            if (!looksLikeCoordinateText(qParam)) {
              const parenName = qParam.match(/\(([^()]{2,50})\)\s*$/);
              extractedName = cleanExtractedPlaceTitle(parenName ? parenName[1] : qParam, { fromUrl: true });
            }
          }
        } catch (e) {}
      }

      return {
        name: extractedName,
        address: extractedAddress,
        coords: coordInfo.coords,
        coordSource: coordInfo.coordSource
      };
    }

    function isMultiStopRouteUrl(urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return false;
      const u = unwrapGoogleRedirectUrl(urlStr);
      if (/google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)/i.test(u)) return true;
      try {
        const parsed = new URL(u);
        if (
          parsed.searchParams.has('origin') ||
          parsed.searchParams.has('destination') ||
          parsed.searchParams.has('waypoints')
        ) {
          return true;
        }
        if (parsed.searchParams.has('saddr') && parsed.searchParams.has('daddr')) {
          return true;
        }
      } catch (e) {}
      return false;
    }

    function extractOrderedDirStopMeta(urlStr) {
      const coordsList = [];
      const ftidsList = [];
      if (!urlStr || typeof urlStr !== 'string') return { coordsList, ftidsList };
      const normalized = urlStr.replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&');

      const coordRegex = /!1d(119\.9\d+|12[0-2]\.\d+)!2d(2[1-5]\.\d+)/g;
      let match;
      while ((match = coordRegex.exec(normalized)) !== null) {
        const lng = parseFloat(match[1]);
        const lat = parseFloat(match[2]);
        if (isTaiwanMainIslandCoord(lat, lng)) {
          coordsList.push(formatCoordPair(lat, lng));
        }
      }

      const ftidRegex = /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/gi;
      while ((match = ftidRegex.exec(normalized)) !== null) {
        if (!ftidsList.includes(match[1])) {
          ftidsList.push(match[1]);
        }
      }

      return { coordsList, ftidsList };
    }

    function extractMultiStopRouteFromUrl(rawUrl) {
      const targetUrl = unwrapGoogleRedirectUrl(rawUrl).replace(/&amp;/g, '&');
      if (!isMultiStopRouteUrl(targetUrl)) return null;

      const skipNamesRegex = /^(目前位置|我的位置|你的位置|現在位置|當前位置|current location|your location|my location)$/i;
      const rawTokens = [];
      let detectedMode = '';

      try {
        const parsed = new URL(targetUrl);
        const origin = parsed.searchParams.get('origin');
        const destination = parsed.searchParams.get('destination');
        const waypoints = parsed.searchParams.get('waypoints');
        const saddr = parsed.searchParams.get('saddr');
        const daddr = parsed.searchParams.get('daddr');
        const travelModeParam = (parsed.searchParams.get('travelmode') || '').toLowerCase();

        if (['transit', 'walking', 'driving'].includes(travelModeParam)) {
          detectedMode = travelModeParam;
        }

        if (origin || destination) {
          if (origin) rawTokens.push(origin);
          if (waypoints) {
            waypoints.split('|').forEach(wp => {
              if (wp.trim()) rawTokens.push(wp.trim());
            });
          }
          if (destination) rawTokens.push(destination);
        } else if (saddr || daddr) {
          if (saddr) rawTokens.push(saddr);
          if (daddr) {
            daddr.split(/\s+to:/i).forEach(part => {
              if (part.trim()) rawTokens.push(part.trim());
            });
          }
        }
      } catch (e) {}

      if (rawTokens.length === 0) {
        const dirMatch = targetUrl.match(/\/maps\/dir\/([^?#]+)/i);
        if (dirMatch && dirMatch[1]) {
          const segments = dirMatch[1].split('/');
          for (const seg of segments) {
            if (!seg) continue;
            if (seg.startsWith('@') || /^data=/i.test(seg) || /^am=/i.test(seg)) break;
            rawTokens.push(seg);
          }
        }
      }

      if (rawTokens.length === 0) return null;

      const meta = extractOrderedDirStopMeta(targetUrl);
      const orderedDataCoords = meta.coordsList || [];
      const orderedDataFtids = meta.ftidsList || [];

      const stops = [];
      rawTokens.forEach((rawToken, idx) => {
        const repaired = repairMojibakeAndEncoding(rawToken);
        if (!repaired || skipNamesRegex.test(repaired)) return;

        let coords = orderedDataCoords[idx] || '';
        const coordSource = coords ? 'google_pin' : '';
        const ftid = orderedDataFtids[idx] || '';
        let name = '';
        let address = extractTaiwanAddressFromText(repaired);
        let needsReverseName = false;

        const coordOnlyMatch = repaired.match(/^(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
        if (coordOnlyMatch) {
          const lat = parseFloat(coordOnlyMatch[1]);
          const lng = parseFloat(coordOnlyMatch[2]);
          if (isTaiwanMainIslandCoord(lat, lng)) {
            coords = formatCoordPair(lat, lng);
          }
          name = `路線站點 ${stops.length + 1}`;
          needsReverseName = true;
        } else {
          name = cleanExtractedPlaceTitle(repaired) || repaired;
        }

        stops.push({
          name,
          address,
          coords,
          coordSource,
          ftid,
          category: inferSmartCategory(name),
          url: ftid
            ? `https://www.google.com/maps/place/?ftid=${encodeURIComponent(ftid)}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(needsReverseName && coords ? coords : name)}`,
          selected: true,
          needsReverseName
        });
      });

      if (stops.length === 0) return null;
      return { stops, travelMode: detectedMode };
    }

    async function reverseGeocodeTaiwanMeta(lat, lng) {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=zh-TW&zoom=17&lat=${lat}&lon=${lng}`,
          { signal: AbortSignal.timeout(3000) }
        );
        if (!res.ok) return { name: '', address: '', osmHint: '' };
        const data = await res.json();
        const addr = (data && data.address) || {};
        const rawName = (data && data.name)
          || addr.amenity || addr.tourism || addr.leisure || addr.shop || addr.building || addr.road || '';
        const osmHint = [data && data.class, data && data.type, data && data.category, addr.amenity, addr.shop, addr.tourism, addr.leisure]
          .filter(Boolean).join(' ');
        const composedAddress = [
          addr.city || addr.county || '',
          addr.suburb || addr.district || addr.town || '',
          addr.road || '',
          addr.house_number ? `${addr.house_number}號` : ''
        ].filter(Boolean).join('');
        return {
          name: cleanExtractedPlaceTitle(rawName),
          address: composedAddress,
          osmHint
        };
      } catch (e) {}
      return { name: '', address: '', osmHint: '' };
    }

    function extractInfoFromGoogleHtml(html, resolvedUrl) {
      let urlCandidateName = '';
      let pageCandidateName = '';
      let bestCoords = '';
      let bestCoordSource = '';
      let bestAddress = '';
      let bestPhone = '';
      let bestRating = '';
      let bestReviewCount = '';
      let bestPriceLevel = '';
      let bestHours = '';
      let bestWeeklyHours = null;
      let bestRoute = null;
      const categoryHintParts = [];

      const considerCoords = (coords, source) => {
        if (shouldUpgradeCoords(bestCoords, bestCoordSource, coords, source)) {
          bestCoords = coords;
          bestCoordSource = source;
        }
      };

      const absorbMeta = (text) => {
        if (!text) return;
        const m = extractStoreMetaFromText(text);
        if (!bestAddress && m.address) bestAddress = m.address;
        if (!bestPhone && m.phone) bestPhone = m.phone;
        if (!bestRating && m.rating) bestRating = m.rating;
        if (!bestReviewCount && m.reviewCount) bestReviewCount = m.reviewCount;
        if (!bestPriceLevel && m.priceLevel) bestPriceLevel = m.priceLevel;
      };

      const tryUpgradeRoute = (candidateUrl) => {
        if (!candidateUrl) return;
        const parsed = extractMultiStopRouteFromUrl(candidateUrl);
        if (parsed && parsed.stops && parsed.stops.length > (bestRoute ? bestRoute.stops.length : 0)) {
          bestRoute = parsed;
        }
      };

      const absorbUrlCandidate = (candidateUrl) => {
        if (!candidateUrl) return;
        const cleanUrl = unwrapGoogleRedirectUrl(
          candidateUrl.replace(/&amp;/g, '&').replace(/&quot;.*$/i, '').replace(/[\])'",;]+$/, '')
        );
        tryUpgradeRoute(cleanUrl);
        const info = extractDetailsFromExpandedUrl(cleanUrl);
        if (info.name) urlCandidateName = pickBestPlaceName(urlCandidateName, info.name);
        if (!bestAddress && info.address) bestAddress = info.address;
        if (info.coords) considerCoords(info.coords, info.coordSource);
      };

      if (resolvedUrl) {
        absorbUrlCandidate(resolvedUrl);
      }

      if (html) {
        const jinaUrlMatch = html.match(/URL Source:\s*(https?:\/\/[^\s\r\n]+)/i);
        if (jinaUrlMatch && jinaUrlMatch[1]) absorbUrlCandidate(jinaUrlMatch[1]);
        const jinaTitleMatch = html.match(/^Title:\s*([^\r\n]+)/m);
        if (jinaTitleMatch && jinaTitleMatch[1]) {
          categoryHintParts.push(jinaTitleMatch[1]);
          absorbMeta(jinaTitleMatch[1]);
          pageCandidateName = pickBestPlaceName(pageCandidateName, jinaTitleMatch[1]);
        }

        const unescapedHtml = html
          .replace(/\\\//g, '/')
          .replace(/\\u003d|\\x3d/gi, '=')
          .replace(/\\u0026|\\x26/gi, '&');

        const ogUrl = extractMetaTagContent(unescapedHtml, 'property', 'og:url');
        if (ogUrl) absorbUrlCandidate(ogUrl);
        const canonicalMatch = unescapedHtml.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)
          || unescapedHtml.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
        if (canonicalMatch && canonicalMatch[1]) absorbUrlCandidate(canonicalMatch[1]);

        const ogImgCoord = extractOgImageCenterCoords(html);
        if (ogImgCoord) considerCoords(ogImgCoord, 'og_image');

        const appSchemeRegex = /(?:intent|comgooglemaps):\/\/[^\s"'<>)\]]+/gi;
        let schemeMatch;
        while ((schemeMatch = appSchemeRegex.exec(unescapedHtml)) !== null) {
          absorbUrlCandidate(schemeMatch[0]);
        }

        const dirUrlRegex = /https?:\/\/(?:www\.|maps\.|m\.)?google\.com(?:\.tw)?\/maps\/dir(?:\/|\?)[^"'\s<>\\)\]]+/gi;
        let dirMatch;
        while ((dirMatch = dirUrlRegex.exec(unescapedHtml)) !== null) {
          tryUpgradeRoute(dirMatch[0]);
        }

        const embeddedPlaceRegex = /https?:\/\/(?:www\.|maps\.|m\.)?google\.com(?:\.tw)?\/maps\/(?:place|search)\/[^"'\s<>\\)\]]+/gi;
        let embMatch;
        let checkedEmb = 0;
        while ((embMatch = embeddedPlaceRegex.exec(unescapedHtml)) !== null && checkedEmb < 4) {
          checkedEmb++;
          absorbUrlCandidate(embMatch[0]);
          if (urlCandidateName && bestCoordSource === 'google_pin') break;
        }

        const rawOgTitle = extractMetaTagContent(html, 'property', 'og:title');
        const rawItemName = extractMetaTagContent(html, 'itemprop', 'name');
        const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        const rawTitleTag = (titleTagMatch && titleTagMatch[1]) || '';

        [rawOgTitle, rawItemName, rawTitleTag].forEach((raw) => {
          if (!raw) return;
          const repaired = repairMojibakeAndEncoding(raw);
          categoryHintParts.push(repaired);
          absorbMeta(repaired);
          pageCandidateName = pickBestPlaceName(pageCandidateName, raw);
        });

        const rawOgDesc = extractMetaTagContent(html, 'property', 'og:description')
          || extractMetaTagContent(html, 'itemprop', 'description')
          || extractMetaTagContent(html, 'name', 'description');
        if (rawOgDesc) {
          const repairedDesc = repairMojibakeAndEncoding(rawOgDesc);
          categoryHintParts.push(repairedDesc);
          absorbMeta(repairedDesc);
        }

        const parsedSchedule = parseWeeklyHoursFromText(html);
        if (parsedSchedule.weeklyHours) bestWeeklyHours = parsedSchedule.weeklyHours;
        bestHours = parsedSchedule.generalHours || extractOpeningHoursFromGoogleHtml(html);

        // 掃描整份 HTML（含 JSON-LD）以補齊電話、地址、評分與價位
        absorbMeta(html);
      }

      const bestName = pickBestPlaceName(urlCandidateName, pageCandidateName);
      return {
        name: bestName,
        address: bestAddress,
        phone: bestPhone,
        rating: bestRating,
        reviewCount: bestReviewCount,
        priceLevel: bestPriceLevel,
        coords: bestCoords,
        coordSource: bestCoordSource,
        categoryHint: categoryHintParts.filter(Boolean).join(' '),
        openingHours: bestHours,
        weeklyHours: bestWeeklyHours,
        routeStops: bestRoute ? bestRoute.stops : null,
        routeTravelMode: bestRoute ? bestRoute.travelMode : ''
      };
    }

    function fetchAllOriginsJsonp(targetUrl, timeoutMs) {
      return new Promise((resolve, reject) => {
        const cbName = '__dp_ao_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const script = document.createElement('script');
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error('jsonp timeout'));
        }, timeoutMs || 6000);

        function cleanup() {
          clearTimeout(timer);
          try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
          if (script.parentNode) script.parentNode.removeChild(script);
        }

        window[cbName] = (data) => {
          cleanup();
          resolve(data);
        };
        script.onerror = () => {
          cleanup();
          reject(new Error('jsonp script error'));
        };

        script.src = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}&callback=${cbName}`;
        document.head.appendChild(script);
      });
    }

    function makeAbortError() {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      return err;
    }

    function waitWithSignal(ms, signal) {
      return new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
          reject(makeAbortError());
          return;
        }
        const timer = setTimeout(() => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        function onAbort() {
          clearTimeout(timer);
          reject(makeAbortError());
        }
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
      });
    }

    function getResolveErrorMessage(errorCode, rawError) {
      if (rawError && String(rawError).trim()) return String(rawError).trim();
      const map = {
        EMPTY_INPUT: '請輸入地點名稱或貼上 Google 地圖連結',
        NO_MATCH: '找不到相符的地點，請嘗試加上縣市名稱或改貼 Google 地圖連結',
        INVALID_URL: '無法辨識此網址格式，請確認是否為有效的 Google 地圖連結',
        WORKER_UNAVAILABLE: '雲端解析服務暫時無法連線',
        NETWORK_ERROR: '網路連線不穩定，請稍後再試'
      };
      return map[String(errorCode || '').toUpperCase()] || '地點解析失敗，請確認輸入內容或稍後重試';
    }

    function makeFailedResolve(errorCode, error, networkOrServerError) {
      return {
        ok: false,
        status: 'FAILED',
        warning: '',
        source: '',
        cached: false,
        timingMs: 0,
        finalUrl: '',
        placeId: '',
        title: '',
        address: '',
        phone: '',
        rating: '',
        reviewCount: '',
        priceLevel: '',
        categoryHint: '',
        coords: '',
        coordSource: '',
        weeklyHours: null,
        generalHours: '',
        candidates: [],
        errorCode,
        error,
        networkOrServerError
      };
    }

    // 台灣繁體中文防呆轉換（防止 Cloudflare Worker 海外節點或 OSM/Nominatim 機率性回傳簡體地名／地址／營業字詞）
    const TW_S2T_MAP = {
      '区': '區', '号': '號', '楼': '樓', '层': '層', '栋': '棟', '馆': '館', '厅': '廳', '场': '場',
      '园': '園', '运': '運', '湾': '灣', '东': '東', '门': '門', '桥': '橋', '庙': '廟', '艺': '藝',
      '术': '術', '乐': '樂', '华': '華', '国': '國', '县': '縣', '镇': '鎮', '乡': '鄉', '邻': '鄰',
      '广': '廣', '兴': '興', '龙': '龍', '凤': '鳳', '万': '萬', '丰': '豐', '兰': '蘭', '义': '義',
      '阳': '陽', '阴': '陰', '庆': '慶', '莲': '蓮', '芦': '蘆', '莺': '鶯', '树': '樹', '龟': '龜',
      '观': '觀', '营': '營', '业': '業', '时': '時', '间': '間', '闭': '閉', '关': '關', '开': '開',
      '铁': '鐵', '车': '車', '线': '線', '边': '邊', '买': '買', '卖': '賣', '饮': '飲', '饺': '餃',
      '锅': '鍋', '烧': '燒', '鱼': '魚', '鸡': '雞', '鸭': '鴨', '猪': '豬', '鹅': '鵝', '虾': '蝦',
      '汤': '湯', '饭': '飯', '饼': '餅', '冻': '凍', '鲜': '鮮', '汉': '漢', '寿': '壽', '酱': '醬',
      '盐': '鹽', '药': '藥', '书': '書', '画': '畫', '剧': '劇', '戏': '戲', '游': '遊', '温': '溫',
      '渔': '漁', '码': '碼', '头': '頭', '岛': '島', '岭': '嶺', '滩': '灘', '机': '機', '医': '醫',
      '学': '學', '纪': '紀', '阁': '閣', '筑': '築', '设': '設', '计': '計', '创': '創', '选': '選',
      '购': '購', '货': '貨', '杂': '雜', '铺': '鋪', '斋': '齋', '轩': '軒', '庄': '莊', '炉': '爐',
      '酿': '釀', '总': '總', '舰': '艦', '专': '專', '诚': '誠', '远': '遠', '丽': '麗', '宝': '寶',
      '贵': '貴', '荣': '榮', '进': '進', '达': '達', '顺': '順', '胜': '勝', '发': '發', '财': '財',
      '来': '來', '记': '記', '传': '傳', '统': '統', '经': '經', '现': '現', '极': '極', '简': '簡',
      '约': '約', '会': '會', '爱': '愛', '恋': '戀', '梦': '夢', '闪': '閃', '蓝': '藍', '绿': '綠',
      '红': '紅', '黄': '黃', '银': '銀', '钻': '鑽', '铜': '銅', '轻': '輕', '调': '調', '卤': '滷',
      '咸': '鹹', '浆': '漿', '葱': '蔥', '萨': '薩', '炖': '燉', '厨': '廚', '师': '師', '复': '復',
      '双': '雙', '无': '無', '点': '點', '边': '邊', '里': '里', '后': '後', '台': '台', '面': '麵',
      '周': '週', '钟': '鐘', '节': '節', '礼': '禮', '宾': '賓', '客': '客', '栈': '棧', '驿': '驛',
      '驿': '驛', '实': '實', '验': '驗', '室': '室', '工': '工', '厂': '廠', '库': '庫', '仓': '倉',
      '旧': '舊', '新': '新', '长': '長', '高': '高', '热': '熱', '冷': '冷', '净': '淨', '静': '靜',
      '产': '產', '风': '風', '电': '電', '话': '話', '网': '網', '与': '與', '为': '為', '个': '個',
      '这': '這', '从': '從', '对': '對', '仅': '僅', '门': '門', '内': '內', '体': '體', '验': '驗',
      '户': '戶', '外': '外', '卖': '賣', '场': '場', '汇': '匯', '联': '聯', '合': '合', '国': '國'
    };
    const TW_S2T_RE = new RegExp(`[${Object.keys(TW_S2T_MAP).join('')}]`, 'g');
    function toTraditionalTW(raw) {
      if (typeof raw !== 'string' || !raw) return raw || '';
      return raw
        .replace(/台湾省?/g, '台灣')
        .replace(/星期天/g, '星期日')
        .replace(/营业中/g, '營業中')
        .replace(/已打烊/g, '已打烊')
        .replace(/休息中/g, '休息')
        .replace(TW_S2T_RE, (ch) => TW_S2T_MAP[ch] || ch);
    }

    // 統一解析入口：單次呼叫 Cloudflare Worker /resolve（逾時 11500ms，5xx / 網路異常指數退避重試 1 次）
    async function resolveViaWorker(rawInput, options) {
      const opts = options || {};
      const nocache = Boolean(opts.nocache);
      const signal = opts.signal || null;
      const cleanedQuery = preprocessLocationInput(rawInput);

      if (!cleanedQuery) {
        return makeFailedResolve('EMPTY_INPUT', '請輸入地點名稱或貼上 Google 地圖連結', false);
      }

      const backendUrl = getActiveBackendUrl();
      if (!backendUrl) {
        return makeFailedResolve('NO_BACKEND', '尚未設定雲端解析服務網址', true);
      }

      const qs = new URLSearchParams();
      qs.set('q', cleanedQuery);
      qs.set('lang', 'zh-TW');
      if (nocache) qs.set('nocache', '1');
      const endpoint = `${backendUrl}/resolve?${qs.toString()}`;

      let lastErrMessage = '雲端解析服務暫時無法連線';
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal && signal.aborted) {
          throw makeAbortError();
        }

        const wCtrl = new AbortController();
        const wTimer = setTimeout(() => wCtrl.abort(), WORKER_RESOLVE_TIMEOUT_MS);
        const onExternalAbort = () => wCtrl.abort();
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

        try {
          const res = await fetch(endpoint, { signal: wCtrl.signal });
          clearTimeout(wTimer);
          if (signal) signal.removeEventListener('abort', onExternalAbort);

          if (res.status >= 500) {
            lastErrMessage = `雲端解析服務暫時忙碌（HTTP ${res.status}）`;
            if (attempt === 0) {
              await waitWithSignal(500, signal);
              continue;
            }
            backendHealthState = 'offline';
            updateBackendStatusUI();
            return makeFailedResolve(`HTTP_${res.status}`, lastErrMessage, true);
          }

          let data = null;
          try {
            data = await res.json();
          } catch (parseErr) {
            lastErrMessage = '解析服務回應格式異常';
            if (attempt === 0) {
              await waitWithSignal(500, signal);
              continue;
            }
            return makeFailedResolve('INVALID_JSON', lastErrMessage, true);
          }

          if (backendHealthState !== 'online') {
            backendHealthState = 'online';
            updateBackendStatusUI();
          }

          const candidates = Array.isArray(data && data.candidates)
            ? data.candidates.filter(c => c && (c.title || c.placeId))
            : [];
          const finalUrl = String((data && data.finalUrl) || '').trim();
          let status = String((data && data.status) || '').toUpperCase();
          if (!['RESOLVED', 'AMBIGUOUS', 'ROUTE', 'FAILED'].includes(status)) {
            if (data && data.ok === false) status = 'FAILED';
            else if (finalUrl && isMultiStopRouteUrl(finalUrl)) status = 'ROUTE';
            else if (candidates.length > 1 && !(data && data.placeId)) status = 'AMBIGUOUS';
            else if (data && (data.title || data.coords || data.placeId)) status = 'RESOLVED';
            else status = 'FAILED';
          }

          const rawCoords = String((data && data.coords) || '').trim();
          const validCoords = parseCoordPair(rawCoords) ? rawCoords : '';
          const source = String((data && data.source) || '').trim();
          const provider = String((data && data.provider) || '').trim().toLowerCase();
          const routeStops = Array.isArray(data && data.routeStops) ? data.routeStops : [];
          const travelMode = String((data && data.travelMode) || '').trim().toLowerCase();
          const weeklyHours = (data && data.weeklyHours && typeof data.weeklyHours === 'object' && Object.keys(data.weeklyHours).length > 0)
            ? Object.fromEntries(Object.entries(data.weeklyHours).map(([k, v]) => [k, typeof v === 'string' ? toTraditionalTW(v) : v]))
            : null;
          const cleanCandidates = candidates.map((c) => Object.assign({}, c, {
            title: toTraditionalTW(String(c.title || '').trim()),
            address: toTraditionalTW(String(c.address || '').trim())
          }));

          return {
            ok: Boolean(data && data.ok !== false && status !== 'FAILED'),
            status,
            provider,
            routeStops,
            travelMode,
            warning: String((data && data.warning) || '').trim(),
            source,
            cached: Boolean(data && data.cached),
            timingMs: Number((data && data.timingMs) || 0),
            finalUrl,
            placeId: String((data && data.placeId) || '').trim(),
            title: toTraditionalTW(String((data && data.title) || '').trim()),
            address: toTraditionalTW(String((data && data.address) || '').trim()),
            phone: String((data && data.phone) || '').trim(),
            rating: (data && data.rating !== undefined && data.rating !== null && data.rating !== '') ? String(data.rating) : '',
            reviewCount: (data && data.reviewCount !== undefined && data.reviewCount !== null && data.reviewCount !== '') ? String(data.reviewCount) : '',
            priceLevel: normalizePriceLevel(data ? data.priceLevel : ''),
            categoryHint: toTraditionalTW(String((data && (data.categoryHint || data.category)) || '').trim()),
            coords: validCoords,
            coordSource: validCoords ? (source === 'google-places-api' ? 'google_places_api' : 'worker_expand') : '',
            weeklyHours,
            generalHours: toTraditionalTW(String((data && data.generalHours) || '').trim()),
            candidates: cleanCandidates,
            errorCode: String((data && data.errorCode) || '').trim(),
            error: String((data && data.error) || '').trim(),
            networkOrServerError: false
          };
        } catch (err) {
          clearTimeout(wTimer);
          if (signal) signal.removeEventListener('abort', onExternalAbort);

          if (signal && signal.aborted) {
            throw makeAbortError();
          }

          lastErrMessage = (err && err.name === 'AbortError')
            ? '雲端解析逾時（超過 11.5 秒）'
            : '無法連線至雲端解析服務';

          if (attempt === 0) {
            await waitWithSignal(500, signal);
            continue;
          }

          backendHealthState = 'offline';
          updateBackendStatusUI();
          return makeFailedResolve('NETWORK_ERROR', lastErrMessage, true);
        }
      }

      return makeFailedResolve('WORKER_UNAVAILABLE', lastErrMessage, true);
    }

    // 降級最後備援：僅在 Worker 完全無法連線或回傳 5xx 時才啟用免費公共代理
    async function fallbackExpandShortUrlViaPublicProxies(shortUrl, externalSignal) {
      const rawUnwrapped = unwrapGoogleRedirectUrl(shortUrl);
      const sanitizedShortUrl = sanitizeShortGoogleMapsUrl(rawUnwrapped);
      const candidateUrls = sanitizedShortUrl !== rawUnwrapped
        ? [sanitizedShortUrl, rawUnwrapped]
        : [sanitizedShortUrl];

      const hasValidInfo = (info) => Boolean(
        info && ((info.routeStops && info.routeStops.length > 0) || info.name || info.coords)
      );

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7500);
      const onExtAbort = () => controller.abort();
      if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });

      const endpoints = [];
      candidateUrls.forEach((targetUrl) => {
        endpoints.push(
          async () => {
            const res = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`, { signal: controller.signal });
            if (!res.ok) throw new Error('allorigins failed');
            const json = await res.json();
            const finalUrl = unwrapGoogleRedirectUrl((json.status && json.status.url) || targetUrl);
            const info = extractInfoFromGoogleHtml(json.contents || '', finalUrl);
            if (!hasValidInfo(info)) throw new Error('allorigins empty');
            return info;
          },
          async () => {
            const json = await fetchAllOriginsJsonp(targetUrl, 6000);
            const finalUrl = unwrapGoogleRedirectUrl((json && json.status && json.status.url) || targetUrl);
            const info = extractInfoFromGoogleHtml((json && json.contents) || '', finalUrl);
            if (!hasValidInfo(info)) throw new Error('allorigins jsonp empty');
            return info;
          },
          async () => {
            const res = await fetch(`https://r.jina.ai/${targetUrl}`, { signal: controller.signal });
            if (!res.ok) throw new Error('jina failed');
            const text = await res.text();
            const info = extractInfoFromGoogleHtml(text, targetUrl);
            if (!hasValidInfo(info)) throw new Error('jina empty');
            return info;
          },
          async () => {
            const res = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`, { signal: controller.signal });
            if (!res.ok) throw new Error('codetabs failed');
            const html = await res.text();
            const info = extractInfoFromGoogleHtml(html, unwrapGoogleRedirectUrl(res.url || targetUrl));
            if (!hasValidInfo(info)) throw new Error('codetabs empty');
            return info;
          }
        );
      });

      try {
        return await Promise.any(endpoints.map(fn => fn()));
      } finally {
        clearTimeout(timeoutId);
        if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
        controller.abort();
      }
    }

    // 候選分店點選確認清單 UI 控制
    function clearCandidatePicker() {
      currentResolveCandidates = [];
      const box = document.getElementById('candidatePickerBox');
      const list = document.getElementById('candidatePickerList');
      if (box) box.classList.add('hidden');
      if (list) list.replaceChildren();
    }

    function renderCandidatePicker(candidates) {
      const box = document.getElementById('candidatePickerBox');
      const list = document.getElementById('candidatePickerList');
      const title = document.getElementById('candidatePickerTitle');
      if (!box || !list) return;

      const valid = Array.isArray(candidates) ? candidates.filter(c => c && (c.title || c.placeId)) : [];
      if (valid.length === 0) {
        clearCandidatePicker();
        return;
      }

      currentResolveCandidates = valid;
      if (title) {
        title.innerHTML = `<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg><span>找到 ${valid.length} 個相符分店，請點選確認</span>`;
      }

      list.innerHTML = valid.map((c, idx) => {
        const ratingBadge = c.rating
          ? `<span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--bg-canvas)] text-[var(--status-warn)] text-[10px] font-bold shrink-0 tabular-nums">${renderIcon('star-filled', 'w-2.5 h-2.5')}<span>${escapeHtml(String(c.rating))}</span></span>`
          : '';
        const addrLine = c.address
          ? `<div class="text-[11px] text-[var(--ink-secondary)] truncate mt-0.5 inline-flex items-center gap-1 max-w-full">${lucideIcon('map-pin', 'w-3 h-3 shrink-0 text-[var(--ink-muted)]')}<span class="truncate">${escapeHtml(c.address)}</span></div>`
          : '';
        return `
          <button type="button" data-candidate-idx="${idx}" onclick="selectResolveCandidate(${idx})"
            style="--stagger-index:${Math.min(idx, 6)}"
            class="rb-btn rb-spotlight rb-card-enter w-full text-left px-3 py-2.5 rounded-xl bg-white hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] cursor-pointer flex items-center justify-between gap-2 group">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="font-bold text-xs text-[var(--ink-primary)] group-hover:text-[var(--accent-primary)] truncate">${escapeHtml(c.title || '未命名地點')}</span>
                ${ratingBadge}
              </div>
              ${addrLine}
            </div>
            <span class="text-[11px] font-semibold text-[var(--accent-primary)] opacity-80 group-hover:opacity-100 shrink-0 inline-flex items-center gap-0.5"><span>選擇</span>${lucideIcon('chevron-right', 'w-3 h-3 shrink-0')}</span>
          </button>
        `;
      }).join('');

      box.classList.remove('hidden');
    }

    const PARSE_HINT_CLASS = {
      warn: 'text-[11px] text-[var(--status-warn)] mt-1 font-medium',
      ok: 'text-[11px] text-[var(--status-ok)] mt-1 font-medium',
      accent: 'text-[11px] text-[var(--accent-primary)] mt-1 font-medium',
      soft: 'text-[11px] text-[#4F7A65] mt-1 font-medium',
      amber: 'text-[11px] text-amber-600 mt-1 font-medium'
    };

    function setParseHint(hint, text, tone) {
      hint.textContent = text;
      hint.className = PARSE_HINT_CLASS[tone];
    }

    async function selectResolveCandidate(idx) {
      const candidate = currentResolveCandidates[idx];
      if (!candidate) return;

      const hint = document.getElementById('parseHint');
      const clickedBtn = document.querySelector(`#candidatePickerList button[data-candidate-idx="${idx}"]`);
      if (clickedBtn) setButtonLoading(clickedBtn, true, '讀取分店詳情...');

      abortActiveModalResolve();
      const requestId = activeShortUrlRequestId;
      const ctrl = new AbortController();
      activeModalResolveController = ctrl;

      if (hint) setParseHint(hint, `正在載入「${candidate.title || '所選分店'}」完整資訊與 7 日營業時間...`, 'warn');

      const lookupUrl = candidate.placeId
        ? buildPlaceIdLookupUrl(candidate.title, candidate.placeId)
        : preprocessLocationInput(`${candidate.title || ''} ${candidate.address || ''}`);

      const runPromise = (async () => {
        try {
          const data = await resolveViaWorker(lookupUrl, { signal: ctrl.signal });
          if (requestId !== activeShortUrlRequestId) return;

          if (data && data.status === 'RESOLVED') {
            applyWorkerResolvedDataToModal(data, {
              requestId,
              isUrlInput: false,
              isCandidateSelection: true,
              fallbackUrl: lookupUrl
            });
            clearCandidatePicker();
            return;
          }

          // 若詳情查詢未回傳完整資料，仍回填候選基本資訊並收合清單
          const fallbackName = preprocessLocationInput(candidate.title || '');
          if (fallbackName) {
            document.getElementById('inputSmartLocation').value = fallbackName;
            document.getElementById('resolvedName').value = fallbackName;
          }
          if (candidate.placeId) document.getElementById('inputPlaceId').value = candidate.placeId;
          if (lookupUrl) document.getElementById('resolvedUrl').value = lookupUrl;
          if (candidate.coords && parseCoordPair(candidate.coords)) {
            setModalCoordsIfBetter(candidate.coords, 'google_places_api');
          }
          applyStoreMetaToModal({
            address: candidate.address || '',
            rating: candidate.rating ? String(candidate.rating) : ''
          }, true);
          applyAutoCategoryToModal(fallbackName, '', candidate.coords || '', requestId, candidate.address || '');
          modalMetaFetchedAt = Date.now();
          clearCandidatePicker();
          if (hint) setParseHint(hint, `已套用分店：${fallbackName}`, 'ok');
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          if (requestId !== activeShortUrlRequestId) return;
          if (clickedBtn) setButtonLoading(clickedBtn, false);
          if (hint) setParseHint(hint, '分店詳情讀取逾時，請再點選一次或手動補充。', 'warn');
        } finally {
          if (activeModalResolveController === ctrl) {
            activeModalResolveController = null;
          }
          if (activeModalResolvePromise === runPromise) {
            activeModalResolvePromise = null;
          }
        }
      })();

      activeModalResolvePromise = runPromise;
      return runPromise;
    }

    function applyResolvedOfficialTitle() {
      const resolvedName = (document.getElementById('resolvedName')?.value || '').trim();
      const inputEl = document.getElementById('inputSmartLocation');
      const hint = document.getElementById('parseHint');
      if (resolvedName && inputEl) {
        inputEl.value = resolvedName;
        if (hint) setParseHint(hint, `已套用官方店名：${resolvedName}`, 'ok');
      }
    }

    function applyWorkerResolvedDataToModal(data, options) {
      const opts = options || {};
      const requestId = opts.requestId || activeShortUrlRequestId;
      const isUrlInput = Boolean(opts.isUrlInput);
      const isCandidateSelection = Boolean(opts.isCandidateSelection);
      const hint = document.getElementById('parseHint');
      const hoursHint = document.getElementById('hoursHint');

      clearCandidatePicker();

      // 信任 Google Places API 官方店名，並防禦 Apple 預設無意義圖釘名稱（標記的位置 / Dropped Pin / Marked Location）
      const isOfficial = data.source === 'google-places-api';
      let finalName = '';
      if (isOfficial && data.title && !isAppleMeaninglessTitle(data.title)) {
        finalName = preprocessLocationInput(data.title);
      } else {
        const urlInfo = data.finalUrl ? extractDetailsFromExpandedUrl(data.finalUrl) : { name: '' };
        finalName = pickBestPlaceName(urlInfo.name, isAppleMeaninglessTitle(data.title) ? '' : data.title);
      }

      if (!finalName) {
        const prefilled = cleanExtractedPlaceTitle(document.getElementById('resolvedName')?.value || '');
        if (prefilled && !isAppleMeaninglessTitle(prefilled)) finalName = prefilled;
      }

      const detectedProvider = data.provider === 'apple'
        ? 'apple'
        : (data.provider === 'google'
          ? 'google'
          : (isAppleMapsUrl(opts.fallbackUrl || data.finalUrl || '') ? 'apple' : ''));

      const placeIdEl = document.getElementById('inputPlaceId');
      if (placeIdEl) placeIdEl.value = data.placeId || '';
      const providerEl = document.getElementById('inputSourceProvider');
      if (providerEl) providerEl.value = detectedProvider;
      modalMetaFetchedAt = Date.now();
      const candidateAppleUrl = [data.finalUrl, opts.fallbackUrl].find(u => isDirectApplePlaceUrl(u)) || '';
      if (candidateAppleUrl) modalAppleUrl = candidateAppleUrl;

      const resolvedUrlEl = document.getElementById('resolvedUrl');
      if (resolvedUrlEl) {
        if (data.placeId) {
          resolvedUrlEl.value = buildPlaceIdLookupUrl(finalName, data.placeId);
        } else if (data.finalUrl && /^https?:\/\//i.test(data.finalUrl)) {
          resolvedUrlEl.value = data.finalUrl;
        } else if (opts.fallbackUrl) {
          resolvedUrlEl.value = opts.fallbackUrl;
        }
      }

      const coordSource = data.coordSource || (isOfficial ? 'google_places_api' : 'worker_expand');
      if (data.coords && parseCoordPair(data.coords)) {
        setModalCoordsIfBetter(data.coords, coordSource);
      }

      applyStoreMetaToModal({
        address: data.address,
        phone: data.phone,
        rating: data.rating,
        reviewCount: data.reviewCount,
        priceLevel: data.priceLevel
      }, true);

      const hasSchedule = Boolean(data.weeklyHours || data.generalHours);
      if (hasSchedule) {
        applyScheduleResultToModal({
          weeklyHours: data.weeklyHours,
          generalHours: data.generalHours,
          coords: data.coords,
          coordSource,
          address: data.address,
          phone: data.phone,
          rating: data.rating,
          reviewCount: data.reviewCount,
          priceLevel: data.priceLevel,
          categoryHint: data.categoryHint
        }, true);
      } else if (hoursHint) {
        const dateInfo = getPlannedDateInfo(state.plannedDate);
        hoursHint.textContent = `此地點暫無 ${dateInfo.weekdayLabel} 公開營業時間，如有需要可直接手動輸入。`;
        hoursHint.className = 'text-[11px] text-latte mt-1';
      }

      const currentAddress = (document.getElementById('inputAddress')?.value || '').trim() || data.address || '';
      if (finalName) {
        document.getElementById('resolvedName').value = finalName;
        if (isUrlInput || isCandidateSelection) {
          document.getElementById('inputSmartLocation').value = finalName;
        }
        applyAutoCategoryToModal(finalName, data.categoryHint || '', data.coords || '', requestId, currentAddress);
      }

      const hasDistanceMismatch = String(data.warning || '').includes('DISTANCE_MISMATCH');
      if (hint) {
        if (hasDistanceMismatch) {
          hint.innerHTML = `解析完成（<strong>${escapeHtml(finalName || '此地點')}</strong>），但偵測到座標與地點可能有落差（DISTANCE_MISMATCH），請於地圖上確認位置。`;
          hint.className = 'text-[11px] text-amber-800 bg-amber-50 border border-amber-300 rounded-xl px-2.5 py-1.5 mt-1.5 font-medium';
          showStatusPill('座標可能偏移 · 請確認', 2800, 'warning');
        } else if (finalName) {
          const currentInputVal = (document.getElementById('inputSmartLocation')?.value || '').trim();
          if (!isUrlInput && !isCandidateSelection && currentInputVal && currentInputVal !== finalName) {
            hint.innerHTML = `已鎖定地點：<strong>${escapeHtml(finalName)}</strong> <button type="button" onclick="applyResolvedOfficialTitle()" class="ml-1 underline font-bold text-roseDeep cursor-pointer">套用官方店名</button>`;
            hint.className = 'text-[11px] text-[#4F7A65] mt-1.5 font-medium';
          } else if (detectedProvider === 'apple') {
            hint.textContent = `已從 Apple 地圖對齊繁中資訊：${finalName}`;
            hint.className = 'text-[11px] text-[#4F7A65] mt-1.5 font-medium';
          } else {
            hint.textContent = `已辨識官方資訊：${finalName}`;
            hint.className = 'text-[11px] text-[#4F7A65] mt-1.5 font-medium';
          }
        } else if (data.coords) {
          hint.textContent = detectedProvider === 'apple'
            ? '已從 Apple 地圖定位座標，請輸入地點名稱'
            : '已定位座標，請輸入地點名稱';
          hint.className = 'text-[11px] text-[#4F7A65] mt-1.5 font-medium';
        }
      }
      renderModalResolvedPreview();
    }

    // 靜默背景預解析（Paste-to-Prefetch /resolve）：100% 無介面干擾、絕不快取失敗／逾時／中止回應
    const PREFETCH_CACHE_TTL_MS = 60 * 1000;
    const prefetchCache = new Map();
    let activeModalResolveKey = '';
    let lastPastedNormalizedKey = '';

    function isPrefetchableMapUrl(rawText) {
      const s = preprocessLocationInput(rawText);
      if (!s) return false;
      return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.apple)/i.test(s) || Boolean(extractMapUrlFromText(s));
    }

    function prunePrefetchCache() {
      const now = Date.now();
      for (const [k, entry] of prefetchCache.entries()) {
        if (!entry || (now - entry.ts) > PREFETCH_CACHE_TTL_MS) {
          if (entry && entry.abortController && !entry.result) {
            try { entry.abortController.abort(); } catch (_) {}
          }
          prefetchCache.delete(k);
        }
      }
    }

    function abortOtherPrefetches(keepKey) {
      for (const [k, entry] of prefetchCache.entries()) {
        if (k === keepKey) continue;
        if (entry && !entry.result && entry.abortController) {
          try { entry.abortController.abort(); } catch (_) {}
          prefetchCache.delete(k);
        }
      }
    }

    function getFreshPrefetchEntry(rawQuery) {
      prunePrefetchCache();
      const key = preprocessLocationInput(rawQuery);
      if (!key) return null;
      const entry = prefetchCache.get(key);
      if (!entry) return null;
      if ((Date.now() - entry.ts) > PREFETCH_CACHE_TTL_MS) {
        prefetchCache.delete(key);
        return null;
      }
      return entry;
    }

    function startOrReusePrefetchResolve(cleanedQuery, opts) {
      const options = opts || {};
      const nocache = Boolean(options.nocache);
      prunePrefetchCache();

      if (!nocache) {
        const existing = getFreshPrefetchEntry(cleanedQuery);
        if (existing) {
          if (existing.result) {
            return { entry: existing, promise: Promise.resolve(existing.result), fromCache: true };
          }
          if (existing.promise) {
            return { entry: existing, promise: existing.promise, fromCache: false };
          }
        }
      }

      // 迅速貼上新網址時，立刻 abort() 前一個尚未完成的預解析請求
      abortOtherPrefetches(cleanedQuery);
      if (prefetchCache.has(cleanedQuery)) {
        const prev = prefetchCache.get(cleanedQuery);
        if (prev && !prev.result && prev.abortController) {
          try { prev.abortController.abort(); } catch (_) {}
        }
        prefetchCache.delete(cleanedQuery);
      }

      const abortController = new AbortController();
      const entry = {
        promise: null,
        abortController,
        result: null,
        ts: Date.now()
      };

      entry.promise = resolveViaWorker(cleanedQuery, { nocache, signal: abortController.signal })
        .then((data) => {
          const isCacheableSuccess = Boolean(
            data &&
            !data.networkOrServerError &&
            (data.status === 'RESOLVED' || data.status === 'ROUTE' || data.status === 'AMBIGUOUS')
          );
          if (isCacheableSuccess) {
            entry.result = data;
            entry.ts = Date.now();
          } else if (prefetchCache.get(cleanedQuery) === entry) {
            // 任何失敗、逾時或未命中的回應絕不寫入快取，確保送出時可無縫重試
            prefetchCache.delete(cleanedQuery);
          }
          return data;
        })
        .catch((err) => {
          if (prefetchCache.get(cleanedQuery) === entry) {
            prefetchCache.delete(cleanedQuery);
          }
          throw err;
        });

      prefetchCache.set(cleanedQuery, entry);
      return { entry, promise: entry.promise, fromCache: false };
    }

    function abortActiveModalResolve(options) {
      const keepKey = options && options.keepKey ? preprocessLocationInput(options.keepKey) : '';
      if (shortUrlResolveTimer) {
        clearTimeout(shortUrlResolveTimer);
        shortUrlResolveTimer = null;
      }
      if (hoursLookupTimer) {
        clearTimeout(hoursLookupTimer);
        hoursLookupTimer = null;
      }
      if (keepKey && activeModalResolveKey === keepKey && activeModalResolvePromise) {
        return;
      }
      if (activeModalResolveController) {
        try { activeModalResolveController.abort(); } catch (e) {}
        activeModalResolveController = null;
      }
      abortOtherPrefetches(keepKey);
      activeModalResolvePromise = null;
      activeModalResolveKey = '';
      activeShortUrlRequestId++;
      activeHoursModalReqId++;
    }

    function retryLastResolve() {
      const target = lastFailedResolveInput || preprocessLocationInput(document.getElementById('inputSmartLocation')?.value || '');
      if (!target) return;
      const isUrl = HAS_ANY_URL_SCHEME_RE.test(target);
      resolveLocationInModal(target, { isUrl, nocache: true });
    }

    function buildPendingStopsFromAppleRoute(routeStops) {
      if (!Array.isArray(routeStops)) return [];
      const result = [];
      routeStops.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const rawQuery = preprocessLocationInput(item.query || item.name || '');
        const rawCoords = String(item.coords || '').trim();
        const pair = parseCoordPair(rawCoords);
        const formattedCoords = pair ? formatCoordPair(pair[0], pair[1]) : '';

        let cleanName = '';
        if (rawQuery && !looksLikeCoordinateText(rawQuery) && !isAppleMeaninglessTitle(rawQuery)) {
          cleanName = cleanExtractedPlaceTitle(rawQuery) || rawQuery;
        }
        const needsReverseName = !cleanName && Boolean(formattedCoords);
        const displayName = cleanName || (formattedCoords ? `座標站點 #${idx + 1} (${formattedCoords})` : '');
        if (!displayName) return;

        result.push({
          name: displayName,
          rawQuery: rawQuery || formattedCoords,
          address: looksLikeTaiwanAddress(rawQuery) ? rawQuery : '',
          coords: formattedCoords,
          coordSource: formattedCoords ? 'apple_route' : '',
          category: cleanName ? inferSmartCategory(cleanName) : '景點玩樂',
          url: '',
          sourceProvider: 'apple',
          needsReverseName,
          needsWorkerEnrich: true,
          selected: true
        });
      });
      return result;
    }

    async function resolveLocationInModal(rawQuery, options) {
      const opts = options || {};
      const cleanedQuery = preprocessLocationInput(rawQuery);
      if (!cleanedQuery) return;

      lastFailedResolveInput = cleanedQuery;
      const isUrlInput = Boolean(opts.isUrl);
      const nocache = Boolean(opts.nocache);
      const rawMatchedUrl = opts.rawMatchedUrl || '';

      // 若同一正規化查詢已在飛行中且非強制重抓，直接複用現有 Promise（絕不重複打 Worker）
      if (!nocache && activeModalResolveKey === cleanedQuery && activeModalResolvePromise) {
        return activeModalResolvePromise;
      }

      if (activeModalResolveController && activeModalResolveKey !== cleanedQuery) {
        try { activeModalResolveController.abort(); } catch (e) {}
      }
      const requestId = ++activeShortUrlRequestId;
      activeModalResolveKey = cleanedQuery;

      const { entry: prefetchEntry, promise: workerPromise, fromCache } = startOrReusePrefetchResolve(cleanedQuery, { nocache });
      const ctrl = prefetchEntry.abortController;
      activeModalResolveController = ctrl;

      const hint = document.getElementById('parseHint');
      const smartInput = document.getElementById('inputSmartLocation');
      const pasteBtn = document.getElementById('modalPasteInlineBtn');
      const isModalOpen = Boolean(document.getElementById('spotModal')?.classList.contains('is-open'));
      let islandSettled = false;

      if (!fromCache) {
        if (hint) {
          const isAppleInput = isAppleMapsUrl(rawMatchedUrl || cleanedQuery);
          hint.textContent = isUrlInput
            ? (isAppleInput
              ? '正在透過雲端解析 Apple 地圖連結並對齊繁中資訊...'
              : '正在透過雲端解析 Google 地圖連結與店家資訊...')
            : '正在搜尋符合的地點與分店資訊...';
          hint.className = 'text-[11px] text-[var(--status-warn)] mt-1 font-medium';
        }
      }

      const morphResolveIsland = (msg, tone, durationMs) => {
        islandSettled = true;
        if (isModalOpen && (tone === 'error' || tone === 'warning')) {
          showStatusPill(msg, durationMs, tone, { tag: 'resolve' });
        }
      };

      const runPromise = (async () => {
        try {
          const data = await workerPromise;
          if (requestId !== activeShortUrlRequestId) return;

          // Worker 正常回應：完整處理 4 種狀態（ROUTE / RESOLVED / AMBIGUOUS / FAILED）
          if (!data.networkOrServerError) {
            if (data.status === 'ROUTE') {
              clearCandidatePicker();
              const editIdVal = (document.getElementById('editSpotId')?.value || '').trim();
              let parsedStops = [];
              let parsedTravelMode = data.travelMode || '';
              let routeProvider = data.provider === 'apple' ? 'apple' : 'google';

              if (data.provider === 'apple' && Array.isArray(data.routeStops) && data.routeStops.length > 0) {
                parsedStops = buildPendingStopsFromAppleRoute(data.routeStops);
              } else {
                const routeUrl = data.finalUrl || rawMatchedUrl || cleanedQuery;
                const parsedRoute = extractMultiStopRouteFromUrl(routeUrl);
                if (parsedRoute && parsedRoute.stops && parsedRoute.stops.length > 0) {
                  parsedStops = parsedRoute.stops;
                  parsedTravelMode = parsedRoute.travelMode || parsedTravelMode;
                }
              }

              if (parsedStops.length > 0) {
                if (!editIdVal) {
                  applyMultiStopRouteToModal(parsedStops, parsedTravelMode, { provider: routeProvider });
                  morphResolveIsland(`已解析 ${parsedStops.length} 站路線`, 'success', 1800);
                  return;
                }
                if (hint) setParseHint(hint, '目前為單點編輯模式，若要匯入多點路線請改用「+ 新增地點」。', 'warn');
                morphResolveIsland('編輯模式不支援多站路線', 'warning', 2000);
                triggerShake(smartInput);
                return;
              }
            }

            if (data.status === 'AMBIGUOUS' || (!isUrlInput && data.candidates && data.candidates.length > 1)) {
              renderCandidatePicker(data.candidates);
              if (hint) setParseHint(hint, `找到 ${data.candidates.length} 筆相符地點，請從下方清單點選正確分店（不會自動覆寫輸入框）。`, 'accent');
              morphResolveIsland(`找到 ${data.candidates.length} 間分店 · 請選擇`, 'warning', 2200);
              return;
            }

            if (data.status === 'RESOLVED') {
              applyWorkerResolvedDataToModal(data, {
                requestId,
                isUrlInput,
                isCandidateSelection: false,
                fallbackUrl: rawMatchedUrl
              });
              const resolvedTitle = (document.getElementById('resolvedName')?.value || data.title || '').trim();
              const shortTitle = resolvedTitle ? smartShortSpotName(resolvedTitle) : '地點資訊';
              morphResolveIsland(`已帶入「${shortTitle}」`, 'success', 1800);
              return;
            }

            // Apple 地圖連結若 Worker 回傳 NO_MATCH，自動從連結參數或前置店名抽出文字再查一次雲端
            if (isUrlInput && isAppleMapsUrl(rawMatchedUrl || cleanedQuery)) {
              const rawMatchToken = (cleanedQuery.match(MAP_URL_EXTRACT_RE) || [])[0] || rawMatchedUrl;
              const leadTxt = extractLeadingTextFromShareInput(cleanedQuery, rawMatchToken);
              const appleFallbackText = extractAppleFallbackQueryFromUrl(rawMatchedUrl || cleanedQuery, leadTxt);
              if (appleFallbackText) {
                const retryData = await resolveViaWorker(appleFallbackText, { nocache: false, signal: ctrl.signal });
                if (requestId !== activeShortUrlRequestId) return;
                if (retryData && !retryData.networkOrServerError && retryData.status === 'RESOLVED') {
                  applyWorkerResolvedDataToModal(Object.assign({}, retryData, { provider: 'apple' }), {
                    requestId,
                    isUrlInput: true,
                    isCandidateSelection: false,
                    fallbackUrl: rawMatchedUrl
                  });
                  const resolvedTitle = (document.getElementById('resolvedName')?.value || retryData.title || '').trim();
                  morphResolveIsland(`已帶入「${smartShortSpotName(resolvedTitle || '地點資訊')}」`, 'success', 1800);
                  return;
                }
                if (retryData && !retryData.networkOrServerError && retryData.status === 'AMBIGUOUS' && retryData.candidates && retryData.candidates.length > 0) {
                  // 若 Apple 連結自帶精準座標且有 150m 內吻合分店，直接自動選中該分店
                  const urlCoordInfo = extractTaiwanCoordsFromUrl(rawMatchedUrl || cleanedQuery);
                  const urlCoordPair = parseCoordPair(urlCoordInfo && urlCoordInfo.coords);
                  if (urlCoordPair) {
                    const ranked = retryData.candidates
                      .map((c) => {
                        const cp = parseCoordPair(c && c.coords);
                        return { c, dist: cp ? computeCoordsDistanceMeters(urlCoordPair, cp) : Infinity };
                      })
                      .sort((a, b) => a.dist - b.dist);
                    if (ranked[0] && ranked[0].dist <= 150 && ranked[0].c && ranked[0].c.placeId) {
                      const detailUrl = buildPlaceIdLookupUrl(ranked[0].c.title || appleFallbackText, ranked[0].c.placeId);
                      const detailData = await resolveViaWorker(detailUrl, { nocache: false, signal: ctrl.signal });
                      if (requestId !== activeShortUrlRequestId) return;
                      if (detailData && !detailData.networkOrServerError && detailData.status === 'RESOLVED') {
                        applyWorkerResolvedDataToModal(Object.assign({}, detailData, { provider: 'apple' }), {
                          requestId,
                          isUrlInput: true,
                          isCandidateSelection: false,
                          fallbackUrl: rawMatchedUrl
                        });
                        const resolvedTitle = (document.getElementById('resolvedName')?.value || detailData.title || '').trim();
                        morphResolveIsland(`已帶入「${smartShortSpotName(resolvedTitle || '地點資訊')}」`, 'success', 1800);
                        return;
                      }
                    }
                  }
                  renderCandidatePicker(retryData.candidates);
                  if (hint) setParseHint(hint, `找到 ${retryData.candidates.length} 筆相符地點，請從下方清單點選正確分店。`, 'accent');
                  morphResolveIsland(`找到 ${retryData.candidates.length} 間分店 · 請選擇`, 'warning', 2200);
                  return;
                }
              }
            }

            // 純店名查詢若 Worker 回傳 NO_MATCH，先嘗試台灣開放地圖基本定位，避免無反應
            if (!isUrlInput) {
              try {
                const osmMeta = await resolveSingleSpotMeta(cleanedQuery, document.getElementById('inputAddress')?.value || '');
                if (requestId !== activeShortUrlRequestId) return;
                if (osmMeta && osmMeta.coords) {
                  setModalCoordsIfBetter(osmMeta.coords, osmMeta.coordSource || 'osm_guess');
                  if (osmMeta.address) applyStoreMetaToModal({ address: osmMeta.address });
                  applyAutoCategoryToModal(cleanedQuery, osmMeta.osmHint || '', osmMeta.coords, requestId, osmMeta.address || '');
                  renderModalResolvedPreview();
                  if (hint) setParseHint(hint, `已完成基本定位：${cleanedQuery}`, 'soft');
                  morphResolveIsland(`已帶入「${smartShortSpotName(cleanedQuery)}」`, 'success', 1800);
                  return;
                }
              } catch (_) {}
            }

            // FAILED（明確業務失敗，如 NO_MATCH）：顯示明確錯誤與重試按鈕＋黑曜石錯誤態
            clearCandidatePicker();
            const errMsg = getResolveErrorMessage(data.errorCode, data.error);
            if (hint) {
              hint.innerHTML = `${escapeHtml(errMsg)} <button type="button" onclick="retryLastResolve()" class="ml-1 underline font-bold text-[var(--accent-primary)] cursor-pointer">點此重試</button>`;
              hint.className = 'text-[11px] text-red-600 mt-1 font-medium';
            }
            morphResolveIsland(errMsg, 'error', 2400);
            triggerShake(smartInput);
            return;
          }

          // Worker 完全無法連線或回傳 5xx：才降級啟用免費代理／OSM 最後備援
          if (isUrlInput && rawMatchedUrl) {
            try {
              const fallbackRes = await fallbackExpandShortUrlViaPublicProxies(rawMatchedUrl, ctrl.signal);
              if (requestId !== activeShortUrlRequestId) return;

              if (fallbackRes && fallbackRes.routeStops && fallbackRes.routeStops.length >= 2 && !(document.getElementById('editSpotId')?.value || '').trim()) {
                applyMultiStopRouteToModal(fallbackRes.routeStops, fallbackRes.routeTravelMode);
                morphResolveIsland(`已解析 ${fallbackRes.routeStops.length} 站路線`, 'success', 1800);
                return;
              }
              if (fallbackRes && (fallbackRes.name || fallbackRes.coords)) {
                applyWorkerResolvedDataToModal({
                  status: 'RESOLVED',
                  source: 'public-proxy-fallback',
                  warning: '',
                  finalUrl: rawMatchedUrl,
                  placeId: '',
                  title: fallbackRes.name || '',
                  address: fallbackRes.address || '',
                  phone: fallbackRes.phone || '',
                  rating: fallbackRes.rating || '',
                  reviewCount: fallbackRes.reviewCount || '',
                  priceLevel: fallbackRes.priceLevel || '',
                  categoryHint: fallbackRes.categoryHint || '',
                  coords: fallbackRes.coords || '',
                  coordSource: fallbackRes.coordSource || 'worker_expand',
                  weeklyHours: fallbackRes.weeklyHours || null,
                  generalHours: fallbackRes.openingHours || ''
                }, {
                  requestId,
                  isUrlInput: true,
                  isCandidateSelection: false,
                  fallbackUrl: rawMatchedUrl
                });
                const resolvedTitle = (document.getElementById('resolvedName')?.value || fallbackRes.name || '').trim();
                morphResolveIsland(`已帶入「${smartShortSpotName(resolvedTitle || '地點')}」`, 'success', 1800);
                return;
              }
            } catch {
              if (ctrl.signal.aborted) return;
            }
          } else if (!isUrlInput) {
            const osmMeta = await resolveSingleSpotMeta(cleanedQuery, document.getElementById('inputAddress')?.value || '');
            if (requestId !== activeShortUrlRequestId) return;
            if (osmMeta && osmMeta.coords) {
              setModalCoordsIfBetter(osmMeta.coords, osmMeta.coordSource || 'osm_guess');
              if (osmMeta.address) applyStoreMetaToModal({ address: osmMeta.address });
              renderModalResolvedPreview();
              if (hint) setParseHint(hint, '雲端後端暫時離線，已改用開放地圖完成基本定位。', 'amber');
              morphResolveIsland(`已帶入「${smartShortSpotName(cleanedQuery)}」`, 'success', 1800);
              return;
            }
          }

          clearCandidatePicker();
          const fallbackName = cleanExtractedPlaceTitle(document.getElementById('resolvedName')?.value || '');
          if (fallbackName && isUrlInput) {
            document.getElementById('resolvedName').value = fallbackName;
            document.getElementById('inputSmartLocation').value = fallbackName;
            applyAutoCategoryToModal(fallbackName, '', '', requestId, '');
            if (hint) setParseHint(hint, `雲端暫時無法連線，已先保留分享名稱：${fallbackName}`, 'amber');
            morphResolveIsland(`已保留「${smartShortSpotName(fallbackName)}」`, 'warning', 2000);
          } else {
            const errMsg = getResolveErrorMessage(data.errorCode, data.error);
            if (hint) {
              hint.innerHTML = `${escapeHtml(errMsg)} <button type="button" onclick="retryLastResolve()" class="ml-1 underline font-bold text-roseDeep cursor-pointer">點此重試</button>`;
              hint.className = 'text-[11px] text-red-600 mt-1 font-medium';
            }
            morphResolveIsland(errMsg, 'error', 2400);
            triggerShake(smartInput);
          }
        } catch (err) {
          if (err && err.name === 'AbortError') {
            if (requestId === activeShortUrlRequestId && !islandSettled && isModalOpen) {
              dismissStatusMicroPill();
            }
            return;
          }
          console.error('[resolveLocationInModal] 解析地點發生例外:', err);
          if (requestId !== activeShortUrlRequestId) return;
          clearCandidatePicker();
          if (hint) {
            hint.innerHTML = '解析過程發生異常，請確認網路或 <button type="button" onclick="retryLastResolve()" class="underline font-bold text-roseDeep cursor-pointer">點此重試</button>';
            hint.className = 'text-[11px] text-red-600 mt-1 font-medium';
          }
          morphResolveIsland('地點解析失敗 · 請重試', 'error', 2400);
          triggerShake(smartInput);
        } finally {
          if (pasteBtn) pasteBtn.disabled = false;
          if (activeModalResolveController === ctrl) {
            activeModalResolveController = null;
          }
          if (activeModalResolvePromise === runPromise) {
            activeModalResolvePromise = null;
          }
          if (!islandSettled && requestId === activeShortUrlRequestId && isModalOpen) {
            const pillEl = document.getElementById('statusMicroPill');
            if (pillEl && pillEl.getAttribute('data-tone') === 'loading') {
              dismissStatusMicroPill();
            }
          }
        }
      })();

      activeModalResolvePromise = runPromise;
      return runPromise;
    }

    let userManuallySelectedCategory = false;

    function inferSmartCategoryWithConfidence(nameText, categoryHint) {
      const name = String(nameText || '').toLowerCase();
      const hint = String(categoryHint || '').toLowerCase();

      const cleanName = name
        .replace(/大飯店|飯店|旅店|商旅|民宿|酒店/g, '')
        .replace(/溜冰|滑冰|冰場|冰宮|製冰/g, '')
        .replace(/茶園|茶山|茶博|茶葉改良|茶業/g, '');

      // 全站唯一 5 大標準分類（對齊 Cloudflare Worker，嚴禁脫節分類）
      const scores = {
        '咖啡甜點': 0,
        '美食餐廳': 0,
        '逛街散步': 0,
        '景點玩樂': 0,
        '其他地點': 0
      };

      if (hint) {
        if (/(?:雞尾酒|調酒|酒吧|餐酒館|餐酒|精釀|清酒吧|夜店|cocktail|wine[_\s-]?bar|night[_\s-]?club|speakeasy|lounge|\bbar\b|\bpub\b|brewery|taproom)/i.test(hint)) {
          scores['美食餐廳'] += 8;
        }
        if (/(?:咖啡廳|咖啡館|咖啡店|甜點店|甜品店|蛋糕店|烘焙|麵包店|冰品店|冰淇淋|霜淇淋|豆花|茶館|茶藝館|飲料店|手搖|早午餐咖啡|coffee[_\s-]?shop|\bcafe\b|\bcafé\b|bakery|patisserie|dessert|ice[_\s-]?cream|bubble[_\s-]?tea|tea[_\s-]?house|pastry)/i.test(hint)) {
          scores['咖啡甜點'] += 9;
        }
        if (/(?:餐廳|餐館|料理|小吃店|麵店|火鍋|燒肉|燒烤|壽司|拉麵|早午餐|牛排|居酒屋|吃到飽|自助餐|鐵板燒|熱炒|披薩|漢堡|炸雞|餐飲|食堂|快餐|外賣餐廳|restaurant|fast[_\s-]?food|food[_\s-]?court|diner|steak|sushi|ramen|noodle|hot[_\s-]?pot|bbq|buffet|brunch|izakaya|eatery|bistro)/i.test(hint)) {
          scores['美食餐廳'] += 8;
        }
        if (/(?:購物中心|百貨公司|商場|賣場|書店|書局|市集|老街|商圈|公園|河濱|步道|選物店|服飾店|文創園區|超級市場|shopping[_\s-]?mall|department[_\s-]?store|\bmall\b|bookstore|clothing|boutique|market|supermarket|\bpark\b|plaza|outlet|shopping)/i.test(hint)) {
          scores['逛街散步'] += 8;
        }
        if (/(?:旅遊景點|觀光景點|博物館|美術館|展覽|藝廊|水族館|動物園|植物園|遊樂園|電影院|影城|海灘|碼頭|燈塔|瀑布|溫泉|古蹟|廟宇|教堂|森林|風景區|觀景台|夜景|tourist[_\s-]?attraction|museum|art[_\s-]?gallery|viewpoint|monument|aquarium|zoo|amusement|cinema|theater|beach|hot[_\s-]?spring|temple|rooftop)/i.test(hint)) {
          scores['景點玩樂'] += 8;
        }
      }

      if (/餐酒館|餐酒|酒吧|調酒|微醺|精釀|啤酒屋|清酒吧|紅酒吧|威士忌|draft land|abv|\bbar\b|\bpub\b|lounge|cocktail|speakeasy|taproom|brewery/.test(cleanName)) {
        scores['美食餐廳'] += 6;
      }

      if (/咖啡|珈琲|cafe|café|coffee|espresso|roaster|roastery|路易莎|louisa|星巴克|starbucks|客美多|komeda|cama|85度c|多那之|興波|kaffa|甜點|甜品|蛋糕|鬆餅|舒芙蕾|可麗餅|千層|布丁|提拉米蘇|馬卡龍|可頌|貝果|司康|麵包|烘焙|烘培|吐司|甜甜圈|泡芙|肉桂捲|冰店|刨冰|雪花冰|剉冰|冰淇淋|霜淇淋|gelato|豆花|仙草|愛玉|湯圓|麻糬|抹茶|下午茶|手搖|珍奶|紅茶|奶茶|綠茶|烏龍茶|春水堂|茶湯會|五十嵐|50嵐|清心|迷客夏|麻古|龜記|得正|一沐日|五桐號|鶴茶樓|lady m|haritts|patisserie|bakery|dessert|pastry|waffle|pancake|donut|bagel|boba/.test(cleanName)) {
        scores['咖啡甜點'] += 6;
      }

      if (/餐廳|餐館|餐坊|茶餐廳|早午餐|brunch|食堂|廚房|小館|私廚|料理|美食|小吃|夜市|火鍋|鍋物|麻辣鍋|涮涮鍋|壽喜燒|薑母鴨|羊肉爐|燒肉|燒烤|烤肉|串燒|炭烤|居酒屋|鐵板燒|牛排|排餐|拉麵|烏龍麵|牛肉麵|乾麵|涼麵|麵館|麵店|麵屋|義大利麵|義式|燉飯|丼飯|蓋飯|炒飯|魯肉飯|滷肉飯|雞肉飯|燒臘|便當|壽司|刺身|生魚片|天婦羅|炸豬排|豬排|咖哩|漢堡|披薩|比薩|炸雞|韓式|泰式|越式|港式|飲茶|小籠包|水餃|鍋貼|餃子|包子|饅頭|蛋餅|豆漿|早餐|鹹粥|廣東粥|鹹酥雞|鹽酥雞|滷味|熱炒|海產|海鮮|合菜|吃到飽|自助餐|buffet|鼎泰豐|屋馬|築間|輕井澤|王品|陶板屋|西堤|夏慕尼|瓦城|海底撈|壽司郎|藏壽司|爭鮮|一蘭|刁民|阜杭|好初|麥當勞|肯德基|摩斯|漢堡王|restaurant|steak|ramen|sushi|pizza|burger|bbq|hotpot|noodle|kitchen|diner|eatery|grill|izakaya|bistro/.test(cleanName)) {
        scores['美食餐廳'] += 6;
      }

      if (/百貨|商場|購物中心|購物廣場|商圈|老街|市集|文創|書店|書局|誠品|蔦屋|選物|古著|outlet|mall|plaza|market|shopping|boutique|微風|新光三越|sogo|遠百|遠東|大遠百|京站|統一時代|att 4 fun|bellavita|mitsui|三井|lalaport|漢神|夢時代|巨城|中友|勤美|廣三|美麗華|citylink|環球購物|ikea|無印良品|muji|唐吉訶德|donki|公園|河濱|步道|綠園道|草悟道|赤峰街|迪化街|永康街|西門町|一中街|逢甲|新堀江|大稻埕|華山|松菸|松山文創|駁二|審計新村|四四南村/.test(cleanName)) {
        scores['逛街散步'] += 6;
      }

      if (/景點|風景區|秘境|夜景|觀景台|看夜景|百萬夜景|夕陽|落日|星空|天台|高空景觀|博物館|美術館|故宮|奇美|天文館|科博館|科教館|展覽|藝廊|水族館|xpark|海生館|動物園|植物園|花園|花海|農場|牧場|遊樂園|樂園|摩天輪|纜車|貓空|溫泉|泡湯|海灘|沙灘|海邊|海岸|漁港|碼頭|漁人碼頭|燈塔|瀑布|吊橋|天空步道|國家公園|森林|日月潭|阿里山|陽明山|象山|九份|平溪|十分|淡水|高美濕地|太魯閣|七星潭|墾丁|旗津|西子灣|安平|赤崁樓|台北101|101觀景|電影院|影城|威秀|秀泰|國賓|美麗新|in89|密室逃脫|手作|diy|museum|gallery|beach|tower|temple|aquarium|zoo|cinema|theater|rooftop/.test(cleanName)) {
        scores['景點玩樂'] += 6;
      }

      if (/茶餐廳/.test(`${cleanName} ${hint}`)) {
        scores['美食餐廳'] += 5;
      }

      let bestCategory = '其他地點';
      let bestScore = 0;
      Object.entries(scores).forEach(([cat, score]) => {
        if (score > bestScore) {
          bestScore = score;
          bestCategory = cat;
        }
      });

      const confidence = bestScore >= 8 ? 'high' : (bestScore >= 5 ? 'medium' : 'low');
      return { category: bestCategory, confidence };
    }

    function inferSmartCategory(nameText, categoryHint) {
      return inferSmartCategoryWithConfidence(nameText, categoryHint).category;
    }

    function applyAutoCategoryToModal(nameText, categoryHint, coords, requestToken, address) {
      if (userManuallySelectedCategory) return;
      const catSelect = document.getElementById('inputCategory');
      if (!catSelect) return;

      const result = inferSmartCategoryWithConfidence(nameText, categoryHint);
      catSelect.value = normalizeSpotCategoryLabel(result.category);
      syncCategoryPickerUI();

      if (result.confidence === 'low' && nameText) {
        const cleanQuery = cleanSpotNameForSearch(nameText);
        if (!cleanQuery) return;
        resolveSingleSpotMeta(cleanQuery, address).then((meta) => {
          if (userManuallySelectedCategory) return;
          if (requestToken && requestToken !== activeShortUrlRequestId) return;
          if (!meta || !meta.osmHint) return;
          const upgraded = inferSmartCategoryWithConfidence(nameText, `${categoryHint || ''} ${meta.osmHint}`);
          if (upgraded.confidence !== 'low') {
            catSelect.value = normalizeSpotCategoryLabel(upgraded.category);
            syncCategoryPickerUI();
          }
        });
      }
    }

    function formatCoordPair(lat, lng) {
      return `${lat.toFixed(6)},${lng.toFixed(6)}`;
    }

    function parseCoordPair(coordStr) {
      if (!coordStr || typeof coordStr !== 'string') return null;
      const parts = coordStr.split(',').map(v => parseFloat(v.trim()));
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        return [parts[0], parts[1]];
      }
      return null;
    }

    // 計算名稱與 OSM 結果的相似度分數（防止 OSM 盲配到無關地點）
    function scoreOsmCandidateMatch(targetName, targetCity, candName, candDisplay) {
      const tName = normalizeCityToken(targetName).toLowerCase().replace(/[\s\-_・·（）()「」]/g, '');
      const cName = normalizeCityToken(candName || '').toLowerCase().replace(/[\s\-_・·（）()「」]/g, '');
      const cDisp = normalizeCityToken(candDisplay || '').toLowerCase();

      if (targetCity) {
        const candCity = extractTaiwanCity(candDisplay || '');
        if (candCity && candCity !== targetCity) {
          return -100;
        }
      }

      let score = 0;
      if (targetCity && cDisp.includes(targetCity)) score += 35;
      if (tName && cName) {
        if (cName === tName) score += 100;
        else if (cName.includes(tName) || tName.includes(cName)) score += 65;
        else {
          let overlap = 0;
          for (const ch of tName) {
            if (cName.includes(ch)) overlap++;
          }
          const ratio = overlap / Math.max(1, Math.min(tName.length, cName.length));
          if (overlap >= 2 && ratio >= 0.5) score += Math.round(ratio * 45);
        }
      }
      return score;
    }

    // OSM 定位引擎（結合保留地址＋縣市與名稱驗證，並回傳可信度等級）
    async function resolveSingleSpotMeta(queryText, addressHint) {
      const clean = cleanSpotNameForSearch(queryText);
      const cleanAddr = String(addressHint || '').trim();
      const targetCity = extractTaiwanCity(cleanAddr || queryText);
      if (!clean && !cleanAddr) return { coords: '', coordSource: '', address: '', osmHint: '' };
      if (/^https?:\/\//i.test(clean) && !cleanAddr) return { coords: '', coordSource: '', address: '', osmHint: '' };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);

      const searchQueries = [];
      if (cleanAddr) {
        searchQueries.push({ q: cleanAddr, isAddrQuery: true });
      }
      if (clean) {
        const withCity = (targetCity && !normalizeCityToken(clean).includes(targetCity))
          ? `${clean} ${targetCity}`
          : clean;
        searchQueries.push({ q: withCity, isAddrQuery: Boolean(cleanAddr) });
      }

      const fetchCandidatesForQuery = async ({ q, isAddrQuery }) => {
        const tasks = [
          (async () => {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=tw&limit=5&accept-language=zh-TW&q=${encodeURIComponent(q)}`,
              { signal: controller.signal }
            );
            if (!res.ok) throw new Error('nominatim fail');
            const items = await res.json();
            if (!Array.isArray(items) || items.length === 0) throw new Error('nominatim empty');

            let best = null;
            for (const item of items) {
              const lat = parseFloat(item.lat);
              const lng = parseFloat(item.lon);
              if (!isTaiwanMainIslandCoord(lat, lng)) continue;
              const candName = item.name || (item.display_name ? item.display_name.split(',')[0] : '');
              const score = isAddrQuery
                ? (targetCity && extractTaiwanCity(item.display_name) && extractTaiwanCity(item.display_name) !== targetCity ? -100 : 75)
                : scoreOsmCandidateMatch(clean, targetCity, candName, item.display_name || '');
              if (score < 35) continue;
              if (!best || score > best.score) {
                const a = item.address || {};
                const addrStr = [a.city || a.county || '', a.suburb || a.district || a.town || '', a.road || '', a.house_number ? `${a.house_number}號` : ''].filter(Boolean).join('');
                best = {
                  score,
                  coords: formatCoordPair(lat, lng),
                  coordSource: isAddrQuery ? 'osm_address' : 'osm_guess',
                  address: addrStr,
                  osmHint: [item.class, item.type].filter(Boolean).join(' ')
                };
              }
            }
            if (!best) throw new Error('nominatim no verified match');
            return best;
          })(),
          (async () => {
            const res = await fetch(
              `https://photon.komoot.io/api/?q=${encodeURIComponent(q + ' 台灣')}&limit=5`,
              { signal: controller.signal }
            );
            if (!res.ok) throw new Error('photon fail');
            const data = await res.json();
            const features = Array.isArray(data && data.features) ? data.features : [];
            let best = null;
            for (const f of features) {
              const c = f && f.geometry && f.geometry.coordinates;
              if (!Array.isArray(c) || c.length < 2) continue;
              const lat = parseFloat(c[1]);
              const lng = parseFloat(c[0]);
              if (!isTaiwanMainIslandCoord(lat, lng)) continue;
              const props = (f && f.properties) || {};
              const disp = [props.state, props.county, props.city, props.district, props.street, props.name].filter(Boolean).join(' ');
              const score = isAddrQuery
                ? (targetCity && extractTaiwanCity(disp) && extractTaiwanCity(disp) !== targetCity ? -100 : 70)
                : scoreOsmCandidateMatch(clean, targetCity, props.name || '', disp);
              if (score < 35) continue;
              if (!best || score > best.score) {
                best = {
                  score,
                  coords: formatCoordPair(lat, lng),
                  coordSource: isAddrQuery ? 'osm_address' : 'osm_guess',
                  address: [props.city || props.county || '', props.district || '', props.street || '', props.housenumber ? `${props.housenumber}號` : ''].filter(Boolean).join(''),
                  osmHint: [props.osm_key, props.osm_value, props.type].filter(Boolean).join(' ')
                };
              }
            }
            if (!best) throw new Error('photon no verified match');
            return best;
          })()
        ];
        return Promise.any(tasks);
      };

      try {
        for (const item of searchQueries) {
          try {
            return await fetchCandidatesForQuery(item);
          } catch (e) {}
        }
        return { coords: '', coordSource: '', address: '', osmHint: '' };
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    }

    async function resolveSingleSpotCoordinates(queryText, addressHint) {
      const meta = await resolveSingleSpotMeta(queryText, addressHint);
      return meta ? meta.coords : '';
    }

    // ==========================================
    // 5. 當日營業時間自動讀取與 Worker 店家資訊回填引擎
    // ==========================================
    let hoursLookupTimer = null;
    let activeHoursModalReqId = 0;
    const hoursAttemptedIds = new Set();
    const hoursRetriedWithCoordsIds = new Set();
    const hoursFetchingInFlight = new Set();
    const hoursBgRetryCount = new Map();
    const hoursTaskQueue = [];
    let activeHoursWorkers = 0;
    const MAX_HOURS_WORKERS = 2;

    const CN_DAY_CHAR_TO_NUM = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
    const EN_DAY_TO_NUM = {
      sunday: 0, sun: 0, su: 0,
      monday: 1, mon: 1, mo: 1,
      tuesday: 2, tue: 2, tu: 2,
      wednesday: 3, wed: 3, we: 3,
      thursday: 4, thu: 4, th: 4,
      friday: 5, fri: 5, fr: 5,
      saturday: 6, sat: 6, sa: 6
    };

    function cleanSpotNameForSearch(rawName) {
      if (!rawName || typeof rawName !== 'string') return '';
      let clean = rawName.trim();
      if (clean.includes(',') || clean.includes('，')) {
        const firstPart = clean.split(/[,，]/)[0].trim();
        if (firstPart.length >= 2) clean = firstPart;
      }
      clean = clean
        .replace(/^\d{3,6}\s*(?:台灣|臺灣)?\s*/, '')
        .replace(/\s+\d{3,6}\s*(?:台灣|臺灣)?(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東).*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      return clean;
    }

    function decodeUnicodeEscapes(str) {
      if (!str || typeof str !== 'string') return '';
      return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    }

    function normalizeHoursPunctuation(str) {
      if (!str || typeof str !== 'string') return '';
      return str
        .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/：/g, ':')
        .replace(/[～〜~－—–]/g, '–')
        .replace(/\u202f|\u00a0/g, ' ');
    }

    function stripHtmlToPlainText(rawHtml) {
      if (!rawHtml || typeof rawHtml !== 'string') return '';
      let text = rawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<\/?(?:br|p|div|li|tr|td|th|h[1-6]|dt|dd)[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ');

      text = text
        .replace(/&ndash;|&#8211;|&#x2013;/gi, '–')
        .replace(/&mdash;|&#8212;|&#x2014;/gi, '–')
        .replace(/&nbsp;|&#160;|&#x00a0;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/[ \t]+/g, ' ');

      return normalizeHoursPunctuation(text);
    }

    function convert12hTo24h(hourNum, minStr, period) {
      let h = parseInt(hourNum, 10);
      const m = String(minStr || '00').padStart(2, '0');
      const p = (period || '').toLowerCase();
      if (/下午|晚上|晚間|pm/.test(p)) {
        if (h < 12) h += 12;
      } else if (/上午|凌晨|清晨|am/.test(p)) {
        if (h === 12) h = 0;
      }
      return `${String(h).padStart(2, '0')}:${m}`;
    }

    function extractTimeRangesFromSegment(segment) {
      if (!segment) return [];
      const norm = normalizeHoursPunctuation(segment);
      const ranges = [];
      const seen = new Set();
      const add = (formatted) => {
        if (seen.has(formatted)) return;
        seen.add(formatted);
        ranges.push(formatted);
      };

      const cnAmPmRegex = /(上午|下午|晚上|晚間|凌晨)\s*([0-1]?\d)(?::([0-5]\d))?\s*(?:–|-|至|到)\s*(上午|下午|晚上|晚間|凌晨)?\s*([0-1]?\d)(?::([0-5]\d))?/g;
      let m;
      while ((m = cnAmPmRegex.exec(norm)) !== null) {
        const start = convert12hTo24h(m[2], m[3] || '00', m[1]);
        const end = convert12hTo24h(m[5], m[6] || '00', m[4] || m[1]);
        add(`${start}–${end}`);
      }

      const enAmPmRegex = /([0-1]?\d)(?::([0-5]\d))?\s*(AM|PM)\s*(?:–|-|to)+\s*([0-1]?\d)(?::([0-5]\d))?\s*(AM|PM)/gi;
      while ((m = enAmPmRegex.exec(norm)) !== null) {
        const start = convert12hTo24h(m[1], m[2] || '00', m[3]);
        const end = convert12hTo24h(m[4], m[5] || '00', m[6]);
        add(`${start}–${end}`);
      }

      if (ranges.length === 0) {
        const std24Regex = /([0-2]?\d:[0-5]\d)\s*(?:–|-|至|到)\s*([0-2]?\d:[0-5]\d)/g;
        while ((m = std24Regex.exec(norm)) !== null) {
          const sh = parseInt(m[1].split(':')[0], 10);
          const eh = parseInt(m[2].split(':')[0], 10);
          if (sh <= 24 && eh <= 24) {
            const sNorm = m[1].length === 4 ? '0' + m[1] : m[1];
            const eNorm = m[2].length === 4 ? '0' + m[2] : m[2];
            add(`${sNorm}–${eNorm}`);
          }
        }
      }

      return ranges.slice(0, 3);
    }

    function expandDayRange(startDay, endDay) {
      const days = [];
      let curr = startDay;
      for (let i = 0; i < 7; i++) {
        days.push(curr);
        if (curr === endDay) break;
        curr = (curr + 1) % 7;
      }
      return days;
    }

    function parseGoogleEmbeddedSchedule(rawHtml) {
      if (!rawHtml || typeof rawHtml !== 'string') return null;
      const decoded = normalizeHoursPunctuation(
        decodeUnicodeEscapes(rawHtml).replace(/\\"/g, '"').replace(/&quot;/g, '"')
      );
      const weekly = {};
      const entryRegex = /\["(?:星期|週)([一二三四五六日天])"\s*,\s*\d\s*,\s*\[\d{4},\d{1,2},\d{1,2}\]\s*,\s*\[\[([^\]]{1,120})\]/g;
      let match;
      while ((match = entryRegex.exec(decoded)) !== null) {
        const dayNum = CN_DAY_CHAR_TO_NUM[match[1]];
        const payload = match[2];
        if (dayNum === undefined || weekly[dayNum]) continue;
        if (/24\s*小時營業|24小時開放|Open 24 hours/i.test(payload)) {
          weekly[dayNum] = '24 小時營業';
        } else if (/休息|公休|店休|未營業|Closed/i.test(payload)) {
          weekly[dayNum] = '公休';
        } else {
          const ranges = extractTimeRangesFromSegment(payload);
          if (ranges.length > 0) weekly[dayNum] = ranges.join('、');
        }
      }
      return Object.keys(weekly).length >= 3 ? weekly : null;
    }

    function parseWeeklyHoursFromText(rawText) {
      if (!rawText || typeof rawText !== 'string') {
        return { weeklyHours: null, generalHours: '' };
      }

      const embeddedWeekly = parseGoogleEmbeddedSchedule(rawText);
      if (embeddedWeekly) {
        const dayKey = getPlannedDateInfo(state.plannedDate).dayOfWeek;
        return {
          weeklyHours: embeddedWeekly,
          generalHours: embeddedWeekly[dayKey] || Object.values(embeddedWeekly)[0] || ''
        };
      }

      const looksLikeHtml = /<[a-z][\s\S]*>/i.test(rawText);
      const text = looksLikeHtml
        ? stripHtmlToPlainText(decodeUnicodeEscapes(rawText))
        : normalizeHoursPunctuation(
            decodeUnicodeEscapes(rawText).replace(/\\"/g, '"').replace(/&quot;/g, '"')
          );

      const weekly = {};
      const dayTokenRegex = /(?:星期|週|周)([一二三四五六日天])|\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi;
      const matches = [];
      let tokenMatch;
      while ((tokenMatch = dayTokenRegex.exec(text)) !== null) {
        const dayNum = tokenMatch[1]
          ? CN_DAY_CHAR_TO_NUM[tokenMatch[1]]
          : EN_DAY_TO_NUM[tokenMatch[2].toLowerCase()];
        if (dayNum !== undefined) {
          matches.push({ day: dayNum, index: tokenMatch.index, end: tokenMatch.index + tokenMatch[0].length });
        }
      }

      for (let i = 0; i < matches.length; i++) {
        const curr = matches[i];
        if (weekly[curr.day]) continue;
        const nextIdx = (i + 1 < matches.length) ? matches[i + 1].index : text.length;
        const sliceEnd = Math.min(nextIdx, curr.end + 140);
        const seg = text.slice(curr.end, sliceEnd);

        if (/^\s*(?:至|到|–|-)\s*(?:星期|週|周)?[一二三四五六日天]/.test(seg)) continue;

        if (/24\s*小時營業|24小時開放|全天開放|Open 24 hours/i.test(seg.slice(0, 60))) {
          weekly[curr.day] = '24 小時營業';
          continue;
        }

        const ranges = extractTimeRangesFromSegment(seg);
        if (ranges.length > 0) {
          weekly[curr.day] = ranges.join('、');
          continue;
        }

        if (/^\s*["'\]\d,\[\s:|–-]{0,20}(?:休息|公休|店休|休館|未營業|Closed\b)/i.test(seg.slice(0, 50))) {
          weekly[curr.day] = '公休';
        }
      }

      const cnRangeRegex = /(?:星期|週|周)([一二三四五六日天])\s*(?:至|到|–|-)\s*(?:星期|週|周)?([一二三四五六日天])\s*[:]?\s*([^\n。；;]{5,55})/g;
      let rMatch;
      while ((rMatch = cnRangeRegex.exec(text)) !== null) {
        const d1 = CN_DAY_CHAR_TO_NUM[rMatch[1]];
        const d2 = CN_DAY_CHAR_TO_NUM[rMatch[2]];
        const ranges = extractTimeRangesFromSegment(rMatch[3]);
        if (d1 !== undefined && d2 !== undefined && ranges.length > 0) {
          const val = ranges.join('、');
          expandDayRange(d1, d2).forEach(d => { if (!weekly[d]) weekly[d] = val; });
        }
      }

      const weekdayRuleMatch = text.match(/平日\s*[:]?\s*([^\n。；;]{5,50})/);
      if (weekdayRuleMatch) {
        const r = extractTimeRangesFromSegment(weekdayRuleMatch[1]);
        if (r.length > 0) {
          const val = r.join('、');
          [1, 2, 3, 4, 5].forEach(d => { if (!weekly[d]) weekly[d] = val; });
        }
      }
      const weekendRuleMatch = text.match(/(?:假日|週末|周末|週六日|周六日|六日|例假日)\s*[:]?\s*([^\n。；;]{5,50})/);
      if (weekendRuleMatch) {
        const r = extractTimeRangesFromSegment(weekendRuleMatch[1]);
        if (r.length > 0) {
          const val = r.join('、');
          [0, 6].forEach(d => { if (!weekly[d]) weekly[d] = val; });
        }
      }

      let generalHours = '';
      if (/24\s*小時營業|24小時開放|全天候開放|全天開放|Open 24 hours/i.test(text)) {
        generalHours = '24 小時營業';
      } else {
        const labelRegex = /(?:營業時間|開放時間|營業時段|每日營業|每天營業|每日|每天|時間)\s*[:]?\s*([^\n。；;]{5,70})/g;
        let lMatch;
        while ((lMatch = labelRegex.exec(text)) !== null) {
          const r = extractTimeRangesFromSegment(lMatch[1]);
          if (r.length > 0) {
            generalHours = r.join('、');
            break;
          }
        }
      }

      const closedDays = new Set();
      const closedRegex1 = /(?:每)?(?:星期|週|周)([一二三四五六日天](?:[、,與及\/]?(?:星期|週|周)?[一二三四五六日天])*)\s*(?:公休|店休|休館|休息)/g;
      let cMatch;
      while ((cMatch = closedRegex1.exec(text)) !== null) {
        (cMatch[1].match(/[一二三四五六日天]/g) || []).forEach(ch => {
          if (CN_DAY_CHAR_TO_NUM[ch] !== undefined) closedDays.add(CN_DAY_CHAR_TO_NUM[ch]);
        });
      }
      const closedRegex2 = /(?:公休日|店休日|公休|店休)\s*[:]?\s*(?:每)?(?:星期|週|周)([一二三四五六日天](?:[、,與及\/]?(?:星期|週|周)?[一二三四五六日天])*)/g;
      while ((cMatch = closedRegex2.exec(text)) !== null) {
        (cMatch[1].match(/[一二三四五六日天]/g) || []).forEach(ch => {
          if (CN_DAY_CHAR_TO_NUM[ch] !== undefined) closedDays.add(CN_DAY_CHAR_TO_NUM[ch]);
        });
      }

      closedDays.forEach(d => { weekly[d] = '公休'; });

      const filledCount = Object.keys(weekly).length;
      if (generalHours && filledCount < 7) {
        for (let d = 0; d < 7; d++) {
          if (!weekly[d]) weekly[d] = generalHours;
        }
      }

      const finalCount = Object.keys(weekly).length;
      const plannedDay = getPlannedDateInfo(state.plannedDate).dayOfWeek;
      return {
        weeklyHours: finalCount > 0 ? weekly : null,
        generalHours: generalHours || (finalCount > 0 ? (weekly[plannedDay] || Object.values(weekly)[0] || '') : '')
      };
    }

    function parseOsmOpeningHoursToWeekly(rawHours) {
      if (!rawHours || typeof rawHours !== 'string') return null;
      const trimmed = rawHours.trim();
      const weekly = {};

      if (/^24\/7$/i.test(trimmed)) {
        for (let d = 0; d < 7; d++) weekly[d] = '24 小時營業';
        return weekly;
      }

      const rules = trimmed.split(';').map(s => s.trim()).filter(Boolean);
      rules.forEach(rule => {
        const isOff = /\boff\b|\bclosed\b/i.test(rule);
        const timeRanges = extractTimeRangesFromSegment(rule);
        const value = isOff ? '公休' : (timeRanges.length > 0 ? timeRanges.join('、') : '');
        if (!value) return;

        const targetDays = new Set();
        const rangeRegex = /\b(Mo|Tu|We|Th|Fr|Sa|Su)\s*-\s*(Mo|Tu|We|Th|Fr|Sa|Su)\b/gi;
        let m;
        let hasDayToken = false;
        while ((m = rangeRegex.exec(rule)) !== null) {
          hasDayToken = true;
          expandDayRange(EN_DAY_TO_NUM[m[1].toLowerCase()], EN_DAY_TO_NUM[m[2].toLowerCase()]).forEach(d => targetDays.add(d));
        }

        const singleRegex = /\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/gi;
        while ((m = singleRegex.exec(rule)) !== null) {
          hasDayToken = true;
          targetDays.add(EN_DAY_TO_NUM[m[1].toLowerCase()]);
        }

        if (!hasDayToken) {
          for (let d = 0; d < 7; d++) targetDays.add(d);
        }

        targetDays.forEach(d => { weekly[d] = value; });
      });

      return Object.keys(weekly).length > 0 ? weekly : null;
    }

    function readWeeklyDayValue(weeklyHours, dayIdx) {
      if (!weeklyHours || typeof weeklyHours !== 'object') return '';
      const val = weeklyHours[dayIdx] || weeklyHours[String(dayIdx)] || weeklyHours[`d${dayIdx}`];
      return (typeof val === 'string' && val.trim()) ? val.trim() : '';
    }

    function hasWeeklyHoursData(weeklyHours) {
      return [0, 1, 2, 3, 4, 5, 6].some(d => Boolean(readWeeklyDayValue(weeklyHours, d)));
    }

    function getSpotHoursForPlannedDate(spot) {
      if (!spot) return null;
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const dayIdx = dateInfo.dayOfWeek;

      const exactText = readWeeklyDayValue(spot.weeklyHours, dayIdx);
      if (exactText) {
        return {
          text: exactText,
          isClosed: /^(公休|休息|店休|休館|未營業)$|當日公休/.test(exactText),
          isExactDay: true,
          shortDay: dateInfo.shortDay,
          weekdayLabel: dateInfo.weekdayLabel
        };
      }

      if (spot.openingHours) {
        const raw = String(spot.openingHours).trim();
        const parsed = parseWeeklyHoursFromText(raw);
        const inferredText = parsed.weeklyHours ? readWeeklyDayValue(parsed.weeklyHours, dayIdx) : '';
        if (inferredText) {
          return {
            text: inferredText,
            isClosed: /^(公休|休息|店休|休館|未營業)$/.test(inferredText),
            isExactDay: true,
            shortDay: dateInfo.shortDay,
            weekdayLabel: dateInfo.weekdayLabel
          };
        }
        return {
          text: raw,
          isClosed: /公休|休息|店休|休館/.test(raw) && !/\d{1,2}:\d{2}/.test(raw),
          isExactDay: false,
          shortDay: dateInfo.shortDay,
          weekdayLabel: dateInfo.weekdayLabel
        };
      }

      return null;
    }

    function buildWeeklyHoursRowsHtml(weeklyHours, opts = {}) {
      const activeDay = getPlannedDateInfo(state.plannedDate).dayOfWeek;
      const displayOrder = [1, 2, 3, 4, 5, 6, 0];
      const isDetail = opts.variant === 'detail';
      return displayOrder.map(d => {
        const val = readWeeklyDayValue(weeklyHours, d) || '—';
        const isCurrent = d === activeDay;
        const isClosed = /^(公休|休息|店休|休館)$/.test(val);
        if (isDetail) {
          return `
            <div class="rb-weekly-row ${isCurrent ? 'is-active-day' : ''}">
              <span class="rb-weekly-day">${WEEKDAY_SHORT[d]}${isCurrent ? '<span class="rb-weekly-day-tag">約會日</span>' : ''}</span>
              <span class="rb-weekly-time ${isClosed ? 'is-closed-day' : ''}">${escapeHtml(val)}</span>
            </div>
          `;
        }
        return `
          <div class="flex items-center justify-between gap-2 px-2 py-0.5 rounded-lg ${isCurrent ? 'bg-roseTea/20 font-bold text-roseDeep' : ''}">
            <span>${WEEKDAY_SHORT[d]}${isCurrent ? '（約會日）' : ''}</span>
            <span class="${isClosed ? 'text-red-600 font-bold' : ''}">${escapeHtml(val)}</span>
          </div>
        `;
      }).join('');
    }

    function renderModalWeeklyPreview(weeklyHours) {
      const box = document.getElementById('modalWeeklyHoursPreview');
      if (!box) return;
      const hasAny = weeklyHours && hasWeeklyHoursData(weeklyHours);
      if (!hasAny) {
        box.classList.add('hidden');
        box.replaceChildren();
        return;
      }
      box.innerHTML = `<div class="text-[10.5px] font-bold text-latte mb-1">已抓取一週營業時間（已自動套用約會當日）</div><div class="grid grid-cols-1 gap-0.5">${buildWeeklyHoursRowsHtml(weeklyHours)}</div>`;
      box.classList.remove('hidden');
    }

    function togglePreviewWeeklyHours() {
      const spot = state.spots.find(s => s.id === state.selectedId);
      const hasWeekly = spot && spot.weeklyHours && hasWeeklyHoursData(spot.weeklyHours);
      if (!hasWeekly) {
        showStatusPill('僅有單日時間 · 可於選單更新', 2800, 'neutral');
        return;
      }
      const nextOpen = !previewWeeklyDrawerOpen;
      if (nextOpen && spotActionMenuSourceKind === 'detail') {
        closeSpotActionMenu();
      }
      previewWeeklyDrawerOpen = nextOpen;
      triggerHaptic('selection');
      renderPreviewWeeklyDrawer(spot, { animate: true });
    }

    function collectGlassSelectItems(key, rootEl) {
      if (!rootEl) return [];
      const items = [];
      if (key === 'roleSwitcher') {
        const heading = document.getElementById('roleSwitcherHeading');
        if (heading) items.push({ el: heading, index: 0 });
        const roleCards = Array.from(rootEl.querySelectorAll('#roleCardsGrid .rb-role-card'));
        if (roleCards.length > 0) {
          roleCards.forEach((card, i) => items.push({ el: card, index: 1 + i }));
        } else {
          const grid = document.getElementById('roleCardsGrid');
          if (grid) items.push({ el: grid, index: 1 });
        }
        const navHeader = rootEl.querySelector('.rb-role-nav-tray > div:first-child');
        const navTrack = document.getElementById('roleNavTrack');
        if (navHeader) items.push({ el: navHeader, index: 3 });
        if (navTrack) items.push({ el: navTrack, index: 3 });
        const themeTray = rootEl.querySelector('.rb-role-theme-tray');
        if (themeTray) items.push({ el: themeTray, index: 4 });
        const pushTray = document.getElementById('rolePushTray');
        if (pushTray && !pushTray.classList.contains('hidden')) {
          items.push({ el: pushTray, index: 5 });
        }
      } else if (key === 'datePicker') {
        const monthBar = rootEl.children[0];
        const quickRow = rootEl.querySelector('.rb-date-quick-group');
        const weekdayRow = rootEl.children[2];
        const grid = document.getElementById('calendarDaysGrid');
        if (monthBar) items.push({ el: monthBar, index: 0 });
        if (quickRow) items.push({ el: quickRow, index: 1 });
        if (weekdayRow) items.push({ el: weekdayRow, index: 2 });
        let nextIdx = 3;
        if (grid) {
          Array.from(grid.children).forEach((cell, i) => {
            const rowIdx = 3 + Math.floor(i / 7);
            items.push({ el: cell, index: rowIdx });
            if (rowIdx + 1 > nextIdx) nextIdx = rowIdx + 1;
          });
        }
        const legendRow = document.getElementById('calendarLegendRow');
        if (legendRow && !legendRow.classList.contains('hidden')) {
          items.push({ el: legendRow, index: nextIdx });
        }
      } else if (key === 'weeklyHours') {
        const headerRow = rootEl.children[0];
        if (headerRow) items.push({ el: headerRow, index: 0 });
        const rowsGrid = rootEl.children[1];
        if (rowsGrid) {
          Array.from(rowsGrid.children).forEach((row, i) => {
            items.push({ el: row, index: 1 + i });
          });
        }
      } else if (key === 'dateHoursStatus') {
        const headRow = rootEl.children[0];
        if (headRow) items.push({ el: headRow, index: 0 });
        const summary = document.getElementById('dateHoursPopoverSummary');
        const hasSummary = Boolean(summary && !summary.classList.contains('hidden'));
        if (hasSummary) items.push({ el: summary, index: 1 });
        const listEl = document.getElementById('dateHoursPopoverList');
        const baseIdx = hasSummary ? 2 : 1;
        if (listEl) {
          Array.from(listEl.children).forEach((row, i) => {
            items.push({ el: row, index: baseIdx + i });
          });
        }
      } else {
        Array.from(rootEl.children).forEach((child, i) => {
          if (child) items.push({ el: child, index: i });
        });
      }
      return items;
    }

    function renderPreviewWeeklyDrawer(spot, opts = {}) {
      const animate = Boolean(opts.animate);
      const drawer = document.getElementById('previewWeeklyHoursDrawer');
      const stage = document.getElementById('previewWeeklyHoursStage');
      const glass = document.getElementById('previewWeeklyHoursGlass');
      const inner = document.getElementById('previewWeeklyHoursInner') || drawer;
      const hoursBtn = document.getElementById('previewOpeningHours');
      if (!drawer || !inner) return;
      const hasWeekly = spot && spot.weeklyHours && hasWeeklyHoursData(spot.weeklyHours);
      const isOpen = Boolean(previewWeeklyDrawerOpen && hasWeekly);
      if (hoursBtn) {
        hoursBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        hoursBtn.setAttribute('aria-controls', 'previewWeeklyHoursDrawer');
      }
      const curState = drawer.dataset.lgMenuState || 'closed';
      if (!isOpen) {
        if (curState === 'closed' && !drawer.classList.contains('is-open')) {
          drawer.setAttribute('aria-hidden', 'true');
          return;
        }
        drawer.setAttribute('aria-hidden', 'true');
        const instant = !animate || lastInputWasKey;
        if (instant) {
          drawer.classList.remove('is-open');
        }
        closeGlassMenu(drawer, {
          instant,
          onClosed: () => {
            drawer.classList.remove('is-open');
            drawer.setAttribute('aria-hidden', 'true');
          }
        });
        return;
      }
      inner.innerHTML = `
        <div class="rb-weekly-hours-head">
          <span class="rb-weekly-hours-title">一週完整營業時間</span>
          <button type="button" onclick="togglePreviewWeeklyHours()" class="rb-btn rb-weekly-hours-collapse">
            <span>收合</span>${lucideIcon('chevron-up', 'w-3 h-3 shrink-0')}
          </button>
        </div>
        <div class="rb-weekly-hours-grid">${buildWeeklyHoursRowsHtml(spot.weeklyHours, { variant: 'detail' })}</div>
      `;
      drawer.setAttribute('aria-hidden', 'false');
      drawer.classList.add('is-open');
      if (!animate && (curState === 'open' || curState === 'opening')) {
        return;
      }
      openGlassMenu(drawer, {
        mode: 'inline',
        opening: 'stretch',
        stageEl: stage,
        glassEl: glass,
        listEl: inner,
        originEl: hoursBtn || drawer,
        items: collectGlassSelectItems('weeklyHours', inner),
        baseRadius: 20,
        openMarginTop: 12,
        isFramelessTrigger: false,
        instant: !animate || lastInputWasKey
      });
    }

    function applyScheduleResultToModal(scheduleResult, forceOverwrite) {
      const hoursInput = document.getElementById('inputOpeningHours');
      const weeklyJsonInput = document.getElementById('inputWeeklyHoursJson');
      const hoursHint = document.getElementById('hoursHint');
      const dateInfo = getPlannedDateInfo(state.plannedDate);

      if (!scheduleResult) return false;

      if (scheduleResult.coords) {
        setModalCoordsIfBetter(scheduleResult.coords, scheduleResult.coordSource || 'worker_hours');
      }
      applyStoreMetaToModal({
        address: scheduleResult.address,
        phone: scheduleResult.phone,
        rating: scheduleResult.rating,
        reviewCount: scheduleResult.reviewCount,
        priceLevel: scheduleResult.priceLevel
      }, Boolean(forceOverwrite));

      if (scheduleResult.categoryHint && !userManuallySelectedCategory) {
        const curName = document.getElementById('resolvedName').value.trim() || document.getElementById('inputSmartLocation').value.trim();
        const refined = inferSmartCategoryWithConfidence(curName, scheduleResult.categoryHint);
        if (refined.confidence !== 'low') {
          document.getElementById('inputCategory').value = normalizeSpotCategoryLabel(refined.category);
          syncCategoryPickerUI();
        }
      }

      const weekly = scheduleResult.weeklyHours || null;
      const dayText = readWeeklyDayValue(weekly, dateInfo.dayOfWeek) || scheduleResult.generalHours || '';

      if (weekly && weeklyJsonInput) {
        weeklyJsonInput.value = JSON.stringify(weekly);
        renderModalWeeklyPreview(weekly);
      }

      if (dayText && hoursInput && (forceOverwrite || !hoursInput.value.trim())) {
        hoursInput.value = dayText;
      }

      if (hoursHint && dayText) {
        const isClosed = /^(公休|休息|店休|休館)$/.test(dayText);
        hoursHint.textContent = isClosed
          ? `注意：此地點於 ${dateInfo.dateStr}（${dateInfo.weekdayLabel}）為「${dayText}」`
          : `已帶入 ${dateInfo.weekdayLabel} 營業時間：${dayText}`;
        hoursHint.className = isClosed
          ? 'text-[11px] text-red-600 mt-1 font-bold'
          : 'text-[11px] text-[#4F7A65] mt-1 font-medium';
        renderModalResolvedPreview();
        return true;
      }
      renderModalResolvedPreview();
      return Boolean(scheduleResult.address || scheduleResult.phone || scheduleResult.rating || scheduleResult.priceLevel);
    }

    function appendZhTwParam(urlStr) {
      try {
        const u = new URL(urlStr);
        if (/google\.com/i.test(u.hostname) && !isShortGoogleMapsUrl(u.toString())) {
          u.searchParams.set('hl', 'zh-TW');
          u.searchParams.set('gl', 'TW');
        }
        return u.toString();
      } catch (e) {
        return urlStr;
      }
    }

    async function fetchHtmlViaProxy(targetUrl, proxyType, signal) {
      if (proxyType === 'allorigins') {
        const res = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`, { signal });
        if (!res.ok) throw new Error('allorigins failed');
        const json = await res.json();
        return json && json.contents ? json.contents : '';
      }
      if (proxyType === 'codetabs') {
        const res = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`, { signal });
        if (!res.ok) throw new Error('codetabs failed');
        return await res.text();
      }
      const res = await fetch(`https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`, { signal });
      if (!res.ok) throw new Error('corsproxy failed');
      return await res.text();
    }

    // 統一改走 Worker /resolve（優先使用 placeId 精準查詢；僅在 Worker 無法連線或 5xx 時降級公共代理備援）
    async function queryOpeningHoursMultiSource(name, coords, spotUrl, addressHint, options) {
      const opts = options || {};
      const placeId = String(opts.placeId || '').trim();
      const nocache = Boolean(opts.nocache);
      const signal = opts.signal || null;

      const cleanName = cleanSpotNameForSearch(name);
      const cleanAddr = String(addressHint || '').trim();
      const cityHint = extractTaiwanCity(cleanAddr);
      const queryName = (cityHint && cleanName && !normalizeCityToken(cleanName).includes(cityHint))
        ? `${cleanName} ${cityHint}`
        : cleanName;

      // 決定最精準的 /resolve 查詢目標：placeId > Google 地圖連結 > 店名+地址
      let workerQuery = '';
      if (placeId) {
        workerQuery = buildPlaceIdLookupUrl(name || cleanName, placeId);
      } else if (spotUrl && (isShortGoogleMapsUrl(spotUrl) || /google\.com(?:\.tw)?\/maps\/(?:place|search)/i.test(spotUrl))) {
        workerQuery = spotUrl;
      } else if (cleanName && cleanAddr) {
        workerQuery = `${cleanName} ${cleanAddr}`;
      } else {
        workerQuery = queryName || cleanAddr || spotUrl || '';
      }

      const workerRes = await resolveViaWorker(workerQuery, { nocache, signal });
      if (!workerRes.networkOrServerError) {
        if (workerRes.status === 'RESOLVED') {
          return {
            weeklyHours: workerRes.weeklyHours || null,
            generalHours: workerRes.generalHours || '',
            coords: workerRes.coords || '',
            coordSource: workerRes.coordSource || (workerRes.source === 'google-places-api' ? 'google_places_api' : 'worker_expand'),
            placeId: workerRes.placeId || placeId || '',
            title: workerRes.title || '',
            address: workerRes.address || '',
            phone: workerRes.phone || '',
            rating: workerRes.rating || '',
            reviewCount: workerRes.reviewCount || '',
            priceLevel: workerRes.priceLevel || '',
            categoryHint: workerRes.categoryHint || '',
            finalUrl: workerRes.finalUrl || '',
            source: workerRes.source || 'worker',
            resolvedByWorker: true,
            networkOrServerError: false
          };
        }
        // Worker 正常回應但為 FAILED / AMBIGUOUS：不再呼叫公共代理消耗額度，回傳標記即可
        return {
          weeklyHours: null,
          generalHours: '',
          resolvedByWorker: true,
          noMatch: true,
          networkOrServerError: false
        };
      }

      // 僅在 Worker 無法連線或 5xx 時啟用 OSM / 公共代理最後備援
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7500);
      const onExtAbort = () => controller.abort();
      if (signal) signal.addEventListener('abort', onExtAbort, { once: true });
      const tasks = [];

      tasks.push((async () => {
        const osmResult = await queryOpeningHoursFromOsm(cleanName, coords, controller.signal, addressHint);
        if (!osmResult || (!osmResult.weeklyHours && !osmResult.generalHours && !osmResult.phone && !osmResult.address)) {
          throw new Error('osm empty');
        }
        return { ...osmResult, networkOrServerError: false };
      })());

      const parseHtmlAllInfo = (html) => {
        const schedule = parseWeeklyHoursFromText(html);
        const meta = extractStoreMetaFromText(html);
        const hasAny = Boolean(schedule.weeklyHours || schedule.generalHours || meta.rating || meta.phone || meta.priceLevel || meta.address);
        if (!hasAny) throw new Error('html empty');
        return {
          weeklyHours: schedule.weeklyHours,
          generalHours: schedule.generalHours,
          address: meta.address,
          phone: meta.phone,
          rating: meta.rating,
          reviewCount: meta.reviewCount,
          priceLevel: meta.priceLevel,
          networkOrServerError: false
        };
      };

      if (spotUrl && (/google\.com(?:\.tw)?\/maps\/place\//i.test(spotUrl) || isShortGoogleMapsUrl(spotUrl))) {
        const targetMapUrl = appendZhTwParam(spotUrl);
        tasks.push((async () => parseHtmlAllInfo(await fetchHtmlViaProxy(targetMapUrl, 'allorigins', controller.signal)))());
        tasks.push((async () => parseHtmlAllInfo(await fetchHtmlViaProxy(targetMapUrl, 'codetabs', controller.signal)))());
      }

      if (queryName && !/^https?:\/\//i.test(queryName)) {
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(queryName + ' 營業時間 電話 地址')}&mkt=zh-TW&setlang=zh-Hant`;
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryName + ' 台灣 營業時間 電話')}`;
        [
          { url: bingUrl, proxy: 'corsproxy' },
          { url: bingUrl, proxy: 'allorigins' },
          { url: ddgUrl, proxy: 'codetabs' }
        ].forEach(({ url, proxy }) => {
          tasks.push((async () => {
            const html = await fetchHtmlViaProxy(url, proxy, controller.signal);
            if (!html || html.length < 200) throw new Error(`${proxy} empty html`);
            return parseHtmlAllInfo(html);
          })());
        });
      }

      try {
        return await Promise.any(tasks);
      } catch (e) {
        return { networkOrServerError: true };
      } finally {
        clearTimeout(timeoutId);
        if (signal) signal.removeEventListener('abort', onExtAbort);
        controller.abort();
      }
    }

    function autoLookupHoursForModal(name, coords, spotUrl, addressHint) {
      if (hoursLookupTimer) clearTimeout(hoursLookupTimer);
      const hoursInput = document.getElementById('inputOpeningHours');
      const hoursHint = document.getElementById('hoursHint');
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const placeId = (document.getElementById('inputPlaceId')?.value || '').trim();
      if (!name && !coords && !spotUrl && !placeId) return;

      const reqId = ++activeHoursModalReqId;
      hoursLookupTimer = setTimeout(async () => {
        const hasHoursAlready = Boolean(hoursInput && hoursInput.value.trim());
        const hasFullMeta = Boolean(
          document.getElementById('inputAddress')?.value.trim() &&
          document.getElementById('inputPhone')?.value.trim() &&
          document.getElementById('inputRating')?.value.trim()
        );
        if (hasHoursAlready && hasFullMeta) return;

        if (!hasHoursAlready && hoursHint) {
          hoursHint.textContent = `⏳ 正在讀取「${dateInfo.weekdayLabel}」當日營業時間與店家資訊...`;
          hoursHint.className = 'text-[11px] text-amber-600 mt-1';
        }
        const resolvedUrl = spotUrl || document.getElementById('resolvedUrl').value.trim();
        const addr = addressHint || (document.getElementById('inputAddress') && document.getElementById('inputAddress').value.trim()) || '';
        const found = await queryOpeningHoursMultiSource(name, coords, resolvedUrl, addr, { placeId });
        if (reqId !== activeHoursModalReqId) return;

        if (found && found.placeId && document.getElementById('inputPlaceId') && !document.getElementById('inputPlaceId').value) {
          document.getElementById('inputPlaceId').value = found.placeId;
        }
        if (found && found.resolvedByWorker && !found.noMatch) {
          modalMetaFetchedAt = Date.now();
        }
        const applied = applyScheduleResultToModal(found, false);
        if (!applied && !hasHoursAlready && hoursHint) {
          hoursHint.textContent = `暫未查到 ${dateInfo.weekdayLabel} 公開營業時間，可直接手動輸入。`;
          hoursHint.className = 'text-[11px] text-latte mt-1';
        }
      }, 280);
    }

    async function manualFetchOpeningHours() {
      const name = document.getElementById('resolvedName').value.trim() || document.getElementById('inputSmartLocation').value.trim();
      const coords = document.getElementById('inputCoords').value.trim();
      const spotUrl = document.getElementById('resolvedUrl').value.trim();
      const addr = document.getElementById('inputAddress').value.trim();
      const placeId = (document.getElementById('inputPlaceId')?.value || '').trim();
      const hoursHint = document.getElementById('hoursHint');
      const dateInfo = getPlannedDateInfo(state.plannedDate);

      if (!name && !coords && !spotUrl && !placeId) {
        showStatusPill('請輸入店名或地圖連結', 2200, 'warning');
        return;
      }

      const reqId = ++activeHoursModalReqId;
      hoursHint.textContent = `⏳ 正在強制重新查詢店家資訊與 ${dateInfo.weekdayLabel} 營業時間...`;
      hoursHint.className = 'text-[11px] text-amber-600 mt-1 font-medium';

      const found = await queryOpeningHoursMultiSource(name, coords, spotUrl, addr, {
        placeId,
        nocache: true
      });
      if (reqId !== activeHoursModalReqId) return;

      if (found && found.placeId && document.getElementById('inputPlaceId')) {
        document.getElementById('inputPlaceId').value = found.placeId;
      }
      if (found && !found.networkOrServerError) {
        modalMetaFetchedAt = Date.now();
      }
      const applied = applyScheduleResultToModal(found, true);
      if (applied) {
        showStatusPill('已更新營業時間', 1800, 'success', { tag: 'hours-refresh' });
      } else {
        hoursHint.textContent = `未查到 ${dateInfo.weekdayLabel} 公開營業時間，歡迎直接手動填寫。`;
        hoursHint.className = 'text-[11px] text-latte mt-1';
        showStatusPill('查無公開店家資訊', 2400, 'warning');
      }
    }

    // 合併 Worker／備援查詢結果到現有站點（高可信度座標無條件覆蓋 OSM 猜測座標）
    function mergeWorkerInfoIntoSpot(liveSpot, found, forceOverwrite) {
      if (!liveSpot || !found) return false;
      let changed = false;
      if (found.placeId && (forceOverwrite || !liveSpot.placeId) && liveSpot.placeId !== found.placeId) {
        liveSpot.placeId = found.placeId;
        changed = true;
      }
      if (found.weeklyHours) {
        liveSpot.weeklyHours = found.weeklyHours;
        changed = true;
      }
      if (found.coords && shouldUpgradeCoords(liveSpot.coords, liveSpot.coordSource, found.coords, found.coordSource || 'worker_hours')) {
        liveSpot.coords = found.coords;
        liveSpot.coordSource = found.coordSource || 'worker_hours';
        changed = true;
      }
      if (found.address && (forceOverwrite || !liveSpot.address)) {
        liveSpot.address = found.address;
        changed = true;
      }
      if (found.phone && (forceOverwrite || !liveSpot.phone)) {
        liveSpot.phone = found.phone;
        changed = true;
      }
      if (found.rating && (forceOverwrite || !liveSpot.rating)) {
        liveSpot.rating = String(found.rating);
        changed = true;
      }
      if (found.reviewCount && (forceOverwrite || !liveSpot.reviewCount)) {
        liveSpot.reviewCount = String(found.reviewCount);
        changed = true;
      }
      if (found.priceLevel && (forceOverwrite || !liveSpot.priceLevel)) {
        liveSpot.priceLevel = normalizePriceLevel(found.priceLevel);
        changed = true;
      }
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const dayVal = readWeeklyDayValue(found.weeklyHours, dateInfo.dayOfWeek) || found.generalHours;
      if (dayVal) {
        liveSpot.openingHours = dayVal;
        changed = true;
      }
      if (found.resolvedByWorker && !found.noMatch) {
        liveSpot.metaFetchedAt = Date.now();
        changed = true;
      }
      return changed;
    }

    // 手動刷新強制更新：忽略 7 天節流，帶 nocache=1，有 placeId 優先用 query_place_id 精準查詢
    async function retryCurrentSpotOpeningHours() {
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!spot) return;
      if (hoursFetchingInFlight.has(spot.id)) {
        showStatusPill('查詢店家資訊中', 8000, 'loading', { tag: 'hours-refresh' });
        return;
      }

      hoursAttemptedIds.delete(spot.id);
      hoursBgRetryCount.delete(spot.id);
      reverseAddrAttemptedIds.delete(spot.id);
      hoursFetchingInFlight.add(spot.id);
      scheduleIdleRenderAll();

      try {
        const found = await queryOpeningHoursMultiSource(spot.name, spot.coords, spot.url, spot.address, {
          placeId: spot.placeId || '',
          nocache: true
        });
        const liveSpot = state.spots.find(s => s.id === spot.id);
        let updated = Boolean(found && !found.noMatch && !found.networkOrServerError && liveSpot && mergeWorkerInfoIntoSpot(liveSpot, found, true));

        if (liveSpot && !liveSpot.address && parseCoordPair(liveSpot.coords)) {
          const pair = parseCoordPair(liveSpot.coords);
          const rev = await reverseGeocodeTaiwanMeta(pair[0], pair[1]);
          if (rev && rev.address) {
            liveSpot.address = rev.address;
            updated = true;
          }
        }

        if (liveSpot && found && !found.networkOrServerError) {
          liveSpot.metaFetchedAt = Date.now();
          saveState();
        }

        if (updated && liveSpot) {
          showStatusPill(`已更新「${smartShortSpotName(liveSpot.name)}」`, 2000, 'success', { tag: 'hours-refresh' });
        } else if (found && found.networkOrServerError) {
          showStatusPill('同步服務暫時離線', 3200, 'error', { tag: 'hours-refresh' });
        } else {
          showStatusPill('查無更多資訊 · 可手動補充', 2800, 'warning', { tag: 'hours-refresh' });
        }
      } catch (e) {
        showStatusPill('查詢逾時 · 請稍後重試', 2800, 'warning', { tag: 'hours-refresh' });
      } finally {
        hoursFetchingInFlight.delete(spot.id);
        hoursAttemptedIds.add(spot.id);
        scheduleIdleRenderAll();
      }
    }

    // 背景補抓遇暫時性失敗：每站最多於 3.5 秒後自動重試 1 次，避免單次失敗永久鎖死；回傳是否已排程
    function scheduleBgRetry(spotId, retryCountMap, canRetry, requeue) {
      const retries = retryCountMap.get(spotId) || 0;
      if (retries >= 1) return false;
      retryCountMap.set(spotId, retries + 1);
      setTimeout(() => {
        const stillHere = state.spots.find(s => s.id === spotId);
        if (stillHere && canRetry(stillHere)) requeue();
      }, 3500);
      return true;
    }

    const APP_BOOT_PERF_TS = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
    const BG_ENRICH_BOOT_DELAY_MS = 1400;
    let hoursBootDelayTimer = null;

    function prioritizeBgTaskQueue(queue) {
      if (!Array.isArray(queue) || queue.length <= 1) return;
      const byId = new Map((Array.isArray(state.spots) ? state.spots : []).map(s => [s && s.id, s]));
      queue.sort((aId, bId) => {
        const aSel = aId === state.selectedId ? 1 : 0;
        const bSel = bId === state.selectedId ? 1 : 0;
        if (aSel !== bSel) return bSel - aSel;
        const aChk = byId.get(aId)?.checked ? 1 : 0;
        const bChk = byId.get(bId)?.checked ? 1 : 0;
        return bChk - aChk;
      });
    }

    function processHoursQueue() {
      const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : BG_ENRICH_BOOT_DELAY_MS) - APP_BOOT_PERF_TS;
      if (elapsed < BG_ENRICH_BOOT_DELAY_MS) {
        if (!hoursBootDelayTimer) {
          hoursBootDelayTimer = setTimeout(() => {
            hoursBootDelayTimer = null;
            prioritizeBgTaskQueue(hoursTaskQueue);
            processHoursQueue();
          }, Math.max(80, Math.ceil(BG_ENRICH_BOOT_DELAY_MS - elapsed)));
        }
        return;
      }
      while (activeHoursWorkers < MAX_HOURS_WORKERS && hoursTaskQueue.length > 0) {
        const spotId = hoursTaskQueue.shift();
        activeHoursWorkers++;
        (async () => {
          let scheduledRetry = false;
          let didMutateSpot = false;
          const retryLater = () => {
            if (scheduleBgRetry(
              spotId,
              hoursBgRetryCount,
              (s) => !isSpotMetaFresh(s) && !hoursFetchingInFlight.has(spotId),
              () => {
                hoursAttemptedIds.delete(spotId);
                hoursFetchingInFlight.add(spotId);
                hoursTaskQueue.push(spotId);
                processHoursQueue();
              }
            )) scheduledRetry = true;
          };
          try {
            const currentSpot = state.spots.find(s => s.id === spotId);
            if (!currentSpot || isSpotMetaFresh(currentSpot)) return;
            const needsHours = !Boolean(getSpotHoursForPlannedDate(currentSpot));
            const needsCoordUpgrade = getCoordTrustRank(currentSpot.coordSource) < 4;
            const needsStoreMeta = !currentSpot.address || (!currentSpot.rating && !currentSpot.phone && !currentSpot.priceLevel);
            if (!needsHours && !needsCoordUpgrade && !needsStoreMeta) return;

            const found = await queryOpeningHoursMultiSource(
              currentSpot.name,
              currentSpot.coords,
              currentSpot.url,
              currentSpot.address,
              { placeId: currentSpot.placeId || '', nocache: false }
            );
            const liveSpot = state.spots.find(s => s.id === spotId);
            if (!liveSpot) return;

            if (found && found.networkOrServerError) {
              retryLater();
            } else if (found) {
              const changed = !found.noMatch && mergeWorkerInfoIntoSpot(liveSpot, found, false);
              if (found.resolvedByWorker && !liveSpot.metaFetchedAt) {
                liveSpot.metaFetchedAt = Date.now();
              }
              if (changed) {
                didMutateSpot = true;
                saveState();
              } else if (found.resolvedByWorker) {
                saveState();
              }
            }
          } catch {
            retryLater();
          } finally {
            hoursFetchingInFlight.delete(spotId);
            if (!scheduledRetry) {
              hoursAttemptedIds.add(spotId);
            }
            activeHoursWorkers--;
            if (didMutateSpot) {
              scheduleIdleRenderAll({ batched: hoursTaskQueue.length > 0 || activeHoursWorkers > 0 });
            }
            processHoursQueue();
          }
        })();
      }
    }

    function fetchOpeningHoursInBackground(spot) {
      if (!spot || !spot.id) return;
      // 7 天背景補抓節流：未滿 7 天不再自動重打 /resolve，節省 API 額度
      if (isSpotMetaFresh(spot)) return;
      const hasHours = Boolean(getSpotHoursForPlannedDate(spot));
      const lowTrustCoord = getCoordTrustRank(spot.coordSource) < 4 && Boolean(getActiveBackendUrl());
      const needsStoreMeta = !spot.address || (!spot.rating && !spot.phone && !spot.priceLevel);
      if ((hasHours && !lowTrustCoord && !needsStoreMeta) || hoursAttemptedIds.has(spot.id) || hoursFetchingInFlight.has(spot.id)) return;
      hoursFetchingInFlight.add(spot.id);
      hoursTaskQueue.push(spot.id);
      processHoursQueue();
    }

    function extractOpeningHoursFromGoogleHtml(html) {
      if (!html || typeof html !== 'string') return '';
      const decoded = normalizeHoursPunctuation(decodeUnicodeEscapes(html));
      if (/24\s*小時營業|24小時開放/.test(decoded)) return '24 小時營業';
      const statusMatch = decoded.match(/(營業中|即將打烊|已打烊)\s*[⋅·•]\s*(開始|結束)營業時間[:]\s*([0-2]?\d:[0-5]\d)/);
      if (statusMatch) return `${statusMatch[1]}（${statusMatch[2]}時間 ${statusMatch[3]}）`;
      const dayScheduleMatch = decoded.match(/(星期[一二三四五六日天]|週[一二三四五六日])[、,\s]+([0-2]?\d:[0-5]\d\s*(?:–|-|至)\s*[0-2]?\d:[0-5]\d)/);
      if (dayScheduleMatch) return `${dayScheduleMatch[1]} ${dayScheduleMatch[2]}`;
      return '';
    }

    function formatOsmOpeningHours(rawHours) {
      if (!rawHours || typeof rawHours !== 'string') return '';
      let formatted = rawHours.trim();
      if (formatted === '24/7') return '24 小時營業';
      formatted = formatted
        .replace(/Mo-Su/gi, '每日')
        .replace(/Mo-Fr/gi, '週一至週五')
        .replace(/Sa-Su/gi, '週末')
        .replace(/\bMo\b/gi, '週一')
        .replace(/\bTu\b/gi, '週二')
        .replace(/\bWe\b/gi, '週三')
        .replace(/\bTh\b/gi, '週四')
        .replace(/\bFr\b/gi, '週五')
        .replace(/\bSa\b/gi, '週六')
        .replace(/\bSu\b/gi, '週日')
        .replace(/\boff\b/gi, '公休')
        .replace(/;\s*/g, '、');
      return formatted;
    }

    async function queryOpeningHoursFromOsm(name, coords, externalSignal, addressHint) {
      try {
        let pair = parseCoordPair(coords);
        const cleanQueryName = cleanSpotNameForSearch(name);
        if (!pair && (cleanQueryName || addressHint)) {
          const resolved = await resolveSingleSpotCoordinates(cleanQueryName, addressHint);
          pair = parseCoordPair(resolved);
        }
        if (!pair) return null;

        const [lat, lng] = pair;
        const query = `[out:json][timeout:6];nwr(around:180,${lat},${lng})["opening_hours"];out tags center 12;`;
        const servers = [
          'https://overpass-api.de/api/interpreter',
          'https://overpass.kumi.systems/api/interpreter',
          'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
        ];

        const fetchServer = async (endpoint) => {
          const res = await fetch(endpoint, {
            method: 'POST',
            body: `data=${encodeURIComponent(query)}`,
            signal: externalSignal
          });
          if (!res.ok) throw new Error('overpass error');
          const data = await res.json();
          const elements = Array.isArray(data && data.elements) ? data.elements : [];
          if (elements.length === 0) throw new Error('overpass empty');

          const cleanTarget = cleanQueryName.toLowerCase().replace(/[\s\-_・·（）()]/g, '');

          const scored = elements
            .filter(el => el.tags && el.tags.opening_hours)
            .map(el => {
              const elLat = el.lat !== undefined ? el.lat : (el.center && el.center.lat);
              const elLng = el.lon !== undefined ? el.lon : (el.center && el.center.lon);
              const distMeters = (elLat !== undefined && elLng !== undefined)
                ? Math.hypot((elLat - lat) * 111000, (elLng - lng) * 100000)
                : 999;

              const rawElName = toTraditionalTW(el.tags['name:zh-Hant-TW'] || el.tags['name:zh-Hant'] || el.tags.name || el.tags['name:zh'] || '');
              const elName = rawElName.toLowerCase().replace(/[\s\-_・·（）()]/g, '');

              let nameScore = 0;
              if (cleanTarget && elName) {
                if (elName === cleanTarget) nameScore = 100;
                else if (elName.includes(cleanTarget) || cleanTarget.includes(elName)) nameScore = 70;
                else {
                  let overlap = 0;
                  for (const ch of cleanTarget) {
                    if (elName.includes(ch)) overlap++;
                  }
                  if (overlap >= 2 && overlap / Math.min(cleanTarget.length, elName.length) >= 0.5) {
                    nameScore = 45;
                  }
                }
              }

              return { el, distMeters, nameScore };
            })
            .sort((a, b) => (b.nameScore - a.nameScore) || (a.distMeters - b.distMeters));

          const best = scored[0];
          if (!best || (best.nameScore === 0 && best.distMeters > 25)) {
            throw new Error('overpass no match');
          }

          const tags = best.el.tags || {};
          const rawOsm = tags.opening_hours;
          const osmPhone = extractTaiwanPhoneFromText(tags.phone || tags['contact:phone'] || '');
          const osmAddress = [
            tags['addr:city'] || '',
            tags['addr:district'] || tags['addr:suburb'] || '',
            tags['addr:street'] || '',
            tags['addr:housenumber']
              ? (String(tags['addr:housenumber']).endsWith('號') ? tags['addr:housenumber'] : `${tags['addr:housenumber']}號`)
              : ''
          ].filter(Boolean).join('');

          return {
            weeklyHours: parseOsmOpeningHoursToWeekly(rawOsm),
            generalHours: formatOsmOpeningHours(rawOsm),
            phone: osmPhone,
            address: osmAddress
          };
        };

        return await Promise.any(servers.map(fetchServer));
      } catch (e) {
        return null;
      }
    }

    // ==========================================
    // 6. 站點間距離與移動時間估算 + 一鍵順路排程
    // ==========================================
    function calcHaversineKm(pairA, pairB) {
      if (!pairA || !pairB) return null;
      const toRad = (deg) => (deg * Math.PI) / 180;
      const R = 6371;
      const dLat = toRad(pairB[0] - pairA[0]);
      const dLng = toRad(pairB[1] - pairA[1]);
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(pairA[0])) * Math.cos(toRad(pairB[0])) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function estimateLegTravel(spotA, spotB, mode) {
      const pairA = parseCoordPair(spotA && spotA.coords);
      const pairB = parseCoordPair(spotB && spotB.coords);
      if (!pairA || !pairB) return null;

      const straightKm = calcHaversineKm(pairA, pairB);

      const activeMode = mode || state.travelMode || 'transit';
      let roadFactor = 1.28;
      let speedKmh = 20;
      let overheadMin = 0;
      let icon = '🚇';

      if (activeMode === 'walking') {
        roadFactor = 1.24;
        speedKmh = 4.6;
        icon = '🚶';
      } else if (activeMode === 'driving') {
        roadFactor = 1.28;
        speedKmh = straightKm > 8 ? 42 : 24;
        overheadMin = 2;
        icon = '🚗';
      } else {
        roadFactor = 1.32;
        speedKmh = straightKm > 10 ? 30 : 18;
        overheadMin = straightKm < 0.8 ? 2 : 6;
        icon = '🚇';
      }

      const estKm = Math.max(0.05, straightKm * roadFactor);
      const minutes = Math.max(1, Math.round((estKm / speedKmh) * 60 + overheadMin));
      const distText = estKm < 1 ? `${Math.round(estKm * 1000)}m` : `${estKm.toFixed(1)} km`;
      const timeText = minutes >= 60
        ? `${Math.floor(minutes / 60)} 小時 ${minutes % 60 > 0 ? `${minutes % 60} 分` : ''}`.trim()
        : `${minutes} 分鐘`;

      return { estKm, minutes, distText, timeText, icon };
    }

    function openSingleLegDirections(fromSpotId, toSpotId) {
      const a = state.spots.find(s => s.id === fromSpotId);
      const b = state.spots.find(s => s.id === toSpotId);
      if (!a || !b) return;
      if (!hasChosenNavProvider()) {
        openNavProviderPrompt(() => openSingleLegDirections(fromSpotId, toSpotId));
        return;
      }
      if (getNavProvider() === 'apple') {
        const appleUrl = buildAppleMapsRouteUrl([a, b], state.travelMode);
        if (appleUrl) window.open(appleUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      const origin = encodeURIComponent(formatSpotForDirectionsParam(a));
      const dest = encodeURIComponent(formatSpotForDirectionsParam(b));
      const url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=${encodeURIComponent(state.travelMode)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }

    function computePathDistanceKm(spotsList) {
      let total = 0;
      for (let i = 0; i < spotsList.length - 1; i++) {
        const d = calcHaversineKm(parseCoordPair(spotsList[i].coords), parseCoordPair(spotsList[i + 1].coords));
        if (d !== null) total += d;
      }
      return total;
    }

    // 純函式順路排序：鎖定第 1 個有座標站點為起點，採最近鄰＋2-opt 優化最短動線（不改動原陣列）
    function computeOptimalSpotOrder(spots) {
      const list = Array.isArray(spots) ? spots.filter(Boolean) : [];
      const withCoords = list.filter(s => Boolean(parseCoordPair(s.coords)));
      const withoutCoords = list.filter(s => !parseCoordPair(s.coords));
      if (withCoords.length < 3) {
        const d = withCoords.length >= 2 ? computePathDistanceKm(withCoords) : 0;
        return {
          ordered: [...withCoords, ...withoutCoords],
          withCoordsCount: withCoords.length,
          beforeDist: d,
          afterDist: d
        };
      }

      const beforeDist = computePathDistanceKm(withCoords);

      // 1. 最近鄰貪婪建構（固定第一站為起點）
      const remaining = withCoords.slice(1);
      const route = [withCoords[0]];
      while (remaining.length > 0) {
        const currPair = parseCoordPair(route[route.length - 1].coords);
        let bestIdx = 0;
        let bestDist = Infinity;
        remaining.forEach((cand, idx) => {
          const d = calcHaversineKm(currPair, parseCoordPair(cand.coords));
          if (d !== null && d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        });
        route.push(remaining.splice(bestIdx, 1)[0]);
      }

      // 2. 2-opt 區域反轉優化（保持起點 index 0 不動）
      let improved = true;
      let guard = 0;
      while (improved && guard < 40) {
        improved = false;
        guard++;
        for (let i = 1; i < route.length - 1; i++) {
          for (let k = i + 1; k < route.length; k++) {
            const candidate = [
              ...route.slice(0, i),
              ...route.slice(i, k + 1).reverse(),
              ...route.slice(k + 1)
            ];
            if (computePathDistanceKm(candidate) + 0.01 < computePathDistanceKm(route)) {
              route.splice(0, route.length, ...candidate);
              improved = true;
            }
          }
        }
      }

      const afterDist = computePathDistanceKm(route);
      return {
        ordered: [...route, ...withoutCoords],
        withCoordsCount: withCoords.length,
        beforeDist,
        afterDist
      };
    }

    // 一鍵順路排程：鎖定第 1 個已勾選且有座標的站點為起點，使用最近鄰＋2-opt 優化最短路線
    function optimizeRouteOrder() {
      if (isMemoryReadOnly()) return;
      const checkedIndices = [];
      state.spots.forEach((s, idx) => {
        if (s.checked) checkedIndices.push(idx);
      });

      if (checkedIndices.length < 3) {
        showStatusPill('需排入 3 站以上才能排程', 2400, 'warning', { tag: 'route-optimize' });
        return;
      }

      const checkedSpots = checkedIndices.map(i => state.spots[i]);
      const opt = computeOptimalSpotOrder(checkedSpots);

      if (opt.withCoordsCount < 3) {
        showStatusPill('站點定位中 · 稍候再排程', 2400, 'warning', { tag: 'route-optimize' });
        return;
      }

      const finalCheckedOrder = opt.ordered;
      const isSameOrder = finalCheckedOrder.every((s, idx) => s.id === checkedSpots[idx].id);

      if (isSameOrder) {
        showStatusPill('目前已是最佳動線', 1800, 'neutral', { tag: 'route-optimize' });
        return;
      }

      captureReorderFlip(state.selectedId, 0);
      const prevOrderIds = state.spots.map(s => s.id);
      checkedIndices.forEach((slotIdx, i) => {
        state.spots[slotIdx] = finalCheckedOrder[i];
      });

      const savedKm = Math.max(0, (opt.beforeDist - opt.afterDist) * 1.28);
      const undoMsg = savedKm >= 0.1
        ? `已順路排程 · 省 ${savedKm.toFixed(1)} km`
        : '已依動線排程';
      renderAll();
      saveState();
      triggerHaptic('confirm');
      playLiquidPulse(document.getElementById('mobileOptimizeRouteBtn'));
      startUndoOptimizeWindow(prevOrderIds, { durationMs: UNDO_OPTIMIZE_DURATION_MS, message: undoMsg });
      setTimeout(() => fitAllMapMarkers(), 150);
    }

    function undoOptimizeRouteOrder() {
      if (!Array.isArray(lastOrderBeforeOptimize) || lastOrderBeforeOptimize.length === 0) return;
      captureReorderFlip(state.selectedId, 0);
      const byId = new Map(state.spots.map(s => [s.id, s]));
      const restored = [];
      lastOrderBeforeOptimize.forEach(id => {
        if (byId.has(id)) {
          restored.push(byId.get(id));
          byId.delete(id);
        }
      });
      byId.forEach(s => restored.push(s));
      state.spots = restored;
      clearUndoOptimizeState();
      triggerHaptic('damped');
      renderAll();
      saveState();
      showStatusPill('已復原原本順序', 1800, 'success', { tag: 'undo-optimize' });
    }

    // ==========================================
    // 7. 彈窗與定位佇列操作
    // ==========================================
    let pendingRouteStops = [];
    let pendingRouteTravelMode = '';

    function applyMultiStopRouteToModal(stops, travelMode, options) {
      const opts = options || {};
      clearCandidatePicker();
      pendingRouteStops = stops.map(s => ({ ...s, selected: s.selected !== false }));
      pendingRouteTravelMode = travelMode || '';

      const hint = document.getElementById('parseHint');
      ['singleSpotAddressWrap', 'singleSpotMicroInfoWrap', 'singleSpotCategoryWrap', 'singleSpotHoursWrap', 'singleSpotNoteWrap', 'modalAdvancedAccordionWrap', 'modalResolvedPreviewCard'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      });
      const orderLabel = document.getElementById('spotOrderLabel');
      const orderWrap = document.getElementById('spotOrderWrap');
      if (orderWrap) orderWrap.classList.add('col-span-2');
      if (orderLabel) orderLabel.textContent = '接續排入起始位置';

      if (hint) {
        hint.textContent = opts.provider === 'apple'
          ? `已從 Apple 地圖解析多點路線，共 ${pendingRouteStops.length} 個站點`
          : `已解析多點串聯路線，共 ${pendingRouteStops.length} 個站點`;
        hint.className = 'text-[11px] text-[#4F7A65] mt-1.5 font-medium';
      }

      renderMultiStopPreviewBox();

      pendingRouteStops.forEach((stop, idx) => {
        if (stop.needsReverseName && stop.coords) {
          const pair = parseCoordPair(stop.coords);
          if (pair) {
            reverseGeocodeTaiwanMeta(pair[0], pair[1]).then((rev) => {
              if (rev.name && pendingRouteStops[idx] && pendingRouteStops[idx].needsReverseName) {
                pendingRouteStops[idx].name = rev.name;
                if (rev.address && !pendingRouteStops[idx].address) pendingRouteStops[idx].address = rev.address;
                pendingRouteStops[idx].category = inferSmartCategory(rev.name, rev.osmHint);
                pendingRouteStops[idx].url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(rev.name)}`;
                pendingRouteStops[idx].needsReverseName = false;
                renderMultiStopPreviewBox();
              }
            });
          }
        }
      });
    }

    // 佇列補齊 Apple 多點路線匯入站點之繁中官方店名與店家微卡片，完成後即時同步至 Firebase
    async function enrichImportedRouteSpotsInBackground(spotEntries) {
      if (!Array.isArray(spotEntries) || spotEntries.length === 0) return;
      for (const entry of spotEntries) {
        const target = state.spots.find(s => s.id === entry.id);
        if (!target) continue;
        const lookupQuery = entry.rawQuery || (entry.needsReverseName && target.coords) || target.name;
        if (!lookupQuery) continue;
        try {
          const data = await resolveViaWorker(lookupQuery, { nocache: false });
          if (!data || data.networkOrServerError || data.status !== 'RESOLVED') continue;
          const live = state.spots.find(s => s.id === entry.id);
          if (!live) continue;

          if (data.title && !isAppleMeaninglessTitle(data.title)) {
            const officialTitle = preprocessLocationInput(data.title);
            if (entry.needsReverseName || /^座標站點\s*#/.test(live.name) || data.source === 'google-places-api') {
              live.name = officialTitle;
              live.category = inferSmartCategory(officialTitle, data.categoryHint || '', data.address || live.address || '');
            }
          }
          if (data.address && !live.address) live.address = data.address;
          if (data.phone && !live.phone) live.phone = data.phone;
          if (data.rating && !live.rating) live.rating = String(data.rating);
          if (data.reviewCount && !live.reviewCount) live.reviewCount = String(data.reviewCount);
          if (data.priceLevel && !live.priceLevel) live.priceLevel = normalizePriceLevel(data.priceLevel);
          if (data.placeId) {
            live.placeId = data.placeId;
            live.url = buildPlaceIdLookupUrl(live.name, data.placeId);
          }
          if (data.coords && parseCoordPair(data.coords)) {
            const nextSrc = data.coordSource || (data.source === 'google-places-api' ? 'google_places_api' : 'worker_expand');
            if (shouldUpgradeCoords(live.coords, live.coordSource, data.coords, nextSrc)) {
              live.coords = data.coords;
              live.coordSource = nextSrc;
            }
          }
          if (data.weeklyHours && typeof data.weeklyHours === 'object') {
            live.weeklyHours = data.weeklyHours;
          }
          if (data.generalHours && !live.openingHours) {
            live.openingHours = data.generalHours;
          }
          live.metaFetchedAt = Date.now();
          saveState();
          renderSpotList();
          if (state.selectedId === live.id) renderPreview();
        } catch {}
      }
    }

    function renderMultiStopPreviewBox() {
      const box = document.getElementById('multiStopPreviewBox');
      const listEl = document.getElementById('multiStopPreviewList');
      const titleEl = document.getElementById('multiStopPreviewTitle');
      const submitBtn = document.getElementById('saveSpotSubmitBtn');
      const orderSelect = document.getElementById('inputSpotOrder');

      if (!box || !listEl) return;
      if (pendingRouteStops.length === 0) {
        box.classList.add('hidden');
        return;
      }

      const startIdx = orderSelect ? (parseInt(orderSelect.value, 10) || 0) : state.spots.length;
      const selectedCount = pendingRouteStops.filter(s => s.selected).length;

      box.classList.remove('hidden');
      if (titleEl) titleEl.innerHTML = `${lucideIcon('route', 'w-3.5 h-3.5 shrink-0 text-[#B85D63]')}<span>多點路線預覽（從第 ${startIdx + 1} 站排入）</span>`;
      if (submitBtn) submitBtn.textContent = `匯入 ${selectedCount} 個路線站點`;

      let activeOffset = 0;
      listEl.innerHTML = pendingRouteStops.map((stop, idx) => {
        const displayNum = stop.selected ? `#${startIdx + 1 + activeOffset++}` : '—';
        const coordBadge = stop.coords
          ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#4F7A65] text-[10px] font-semibold shrink-0">已定位</span>'
          : '<span class="px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-semibold shrink-0">自動定位</span>';
        return `
          <div style="--stagger-index:${Math.min(idx, 8)}" class="rb-card-enter flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-roseTea/20">
            <input type="checkbox" ${stop.selected ? 'checked' : ''}
              onchange="togglePendingRouteStop(${idx}, this.checked)"
              class="w-3.5 h-3.5 accent-roseTea rounded cursor-pointer shrink-0" />
            <span class="text-[11px] font-bold text-roseDeep w-7 shrink-0">${displayNum}</span>
            <input type="text" value="${escapeHtml(stop.name)}"
              oninput="updatePendingRouteStopName(${idx}, this.value)"
              class="rb-input flex-1 min-w-0 text-xs text-cocoa bg-transparent px-1.5 py-0.5 rounded" />
            ${coordBadge}
          </div>
        `;
      }).join('');
    }

    function togglePendingRouteStop(idx, checked) {
      if (!pendingRouteStops[idx]) return;
      pendingRouteStops[idx].selected = Boolean(checked);
      renderMultiStopPreviewBox();
    }

    function updatePendingRouteStopName(idx, val) {
      if (!pendingRouteStops[idx]) return;
      pendingRouteStops[idx].name = val.trim();
      pendingRouteStops[idx].needsReverseName = false;
      pendingRouteStops[idx].category = inferSmartCategory(val);
    }

    function clearMultiStopMode(clearInput) {
      pendingRouteStops = [];
      pendingRouteTravelMode = '';

      const box = document.getElementById('multiStopPreviewBox');
      if (box) box.classList.add('hidden');
      ['singleSpotAddressWrap', 'singleSpotMicroInfoWrap', 'singleSpotCategoryWrap', 'singleSpotHoursWrap', 'singleSpotNoteWrap', 'modalAdvancedAccordionWrap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.remove('hidden');
      });
      const orderWrap = document.getElementById('spotOrderWrap');
      const orderLabel = document.getElementById('spotOrderLabel');
      const submitBtn = document.getElementById('saveSpotSubmitBtn');
      const editId = document.getElementById('editSpotId');

      if (orderWrap) orderWrap.classList.remove('col-span-2', 'sm:col-span-2');
      if (orderLabel) orderLabel.textContent = '插入順序';
      if (submitBtn) submitBtn.textContent = (editId && editId.value) ? '儲存變更' : '加入行程';
      if (clearInput) {
        const smartInput = document.getElementById('inputSmartLocation');
        const hint = document.getElementById('parseHint');
        if (smartInput) {
          smartInput.value = '';
          smartInput.focus();
        }
        if (hint) {
          hint.textContent = '';
          hint.className = 'hidden text-[11px] text-latte mt-1.5';
        }
      }
      renderModalResolvedPreview();
    }

    // ==========================================
    // 雙模式 Liquid Glass 光學選擇器引擎（輕點展開 ＋ 長按 >=220ms 拖曳滑選 Scrub）
    // ==========================================
    const CATEGORY_PICKER_OPTIONS = [
      { value: '咖啡甜點', label: '咖啡甜點', icon: 'coffee', color: '#B45309' },
      { value: '美食餐廳', label: '美食餐廳', icon: 'utensils', color: '#E04858' },
      { value: '逛街散步', label: '逛街散步', icon: 'shopping-bag', color: '#6366F1' },
      { value: '景點玩樂', label: '景點玩樂', icon: 'sparkles', color: '#059669' },
      { value: '其他地點', label: '其他地點', icon: 'map-pin', color: '#475569' }
    ];

    function normalizeSpotCategoryLabel(raw) {
      const s = String(raw || '').trim();
      if (!s) return '景點玩樂';
      if (CATEGORY_PICKER_OPTIONS.some(o => o.value === s)) return s;
      if (/咖啡|甜點|下午茶|茶屋|茶飲|烘焙|麵包|冰/.test(s)) return '咖啡甜點';
      if (/美食|餐廳|料理|火鍋|燒肉|拉麵|小吃|夜市|早午餐|餐酒|酒吧|居酒屋/.test(s)) return '美食餐廳';
      if (/逛街|散步|文創|市集|選物|百貨|商圈|老街|書店|購物/.test(s)) return '逛街散步';
      if (/景點|玩樂|公園|展覽|美術館|博物館|夜景|海邊|溫泉|步道|體驗|浪漫/.test(s)) return '景點玩樂';
      return '其他地點';
    }

    let spotOrderPickerCount = 1;
    // 雙重觸發狀態機：idle -> pressing -> tapOpen / scrubbing（scrubbing 於「原地鬆手」寬容轉為 tapOpen）
    const LG_SCRUB_HOLD_MS = 155;
    const LG_SCRUB_MOVE_PX = 6;
    const LG_SCRUB_CANCEL_PAD = 48;
    const LG_SCRUB_EDGE_PX = 28;
    let lgScrubState = {
      phase: 'idle',
      open: false,
      kind: '',
      triggerEl: null,
      items: [],
      activeIndex: -1,
      fingerIdx: -1,
      outOfRange: false,
      entered: false,
      isScrubbing: false,
      suppressNextClick: false,
      onSelect: null
    };
    let lgScrubEdgeRaf = 0;
    let lgScrubEdgeLastTs = 0;
    let lgScrubEdgeDir = 0;
    let lgScrubEdgeSpeed = 0;
    let lgScrubLastY = 0;

    function syncCategoryPickerUI() {
      const input = document.getElementById('inputCategory');
      const labelEl = document.getElementById('categoryPickerLabel');
      const iconEl = document.getElementById('categoryPickerIcon');
      if (!input) return;
      const val = normalizeSpotCategoryLabel(input.value);
      input.value = val;
      const opt = CATEGORY_PICKER_OPTIONS.find(o => o.value === val) || CATEGORY_PICKER_OPTIONS[3];
      if (labelEl) labelEl.textContent = opt.label;
      if (iconEl) {
        iconEl.innerHTML = lucideIcon(opt.icon, 'w-3.5 h-3.5 shrink-0');
        iconEl.style.color = opt.color;
      }
    }

    function syncSpotOrderPickerUI() {
      const input = document.getElementById('inputSpotOrder');
      const labelEl = document.getElementById('spotOrderPickerLabel');
      if (!input) return;
      const count = Math.max(1, spotOrderPickerCount);
      const rawIdx = parseInt(input.value, 10);
      const idx = isNaN(rawIdx) ? (count - 1) : Math.max(0, Math.min(count - 1, rawIdx));
      input.value = String(idx);
      if (labelEl) {
        labelEl.textContent = `第 ${idx + 1} 站${idx === count - 1 ? '（最後）' : ''}`;
      }
    }

    function buildSpotOrderOptions(totalCount) {
      const count = Math.max(1, totalCount);
      const opts = [];
      for (let i = 0; i < count; i++) {
        opts.push({
          value: String(i),
          label: `第 ${i + 1} 站${i === count - 1 ? '（最後）' : ''}`,
          icon: 'list-ordered',
          color: '#334155'
        });
      }
      return opts;
    }

    function populateSpotOrderDropdown(totalCount, selectedIdx) {
      const input = document.getElementById('inputSpotOrder');
      const count = Math.max(1, totalCount);
      spotOrderPickerCount = count;
      const clampedIdx = typeof selectedIdx === 'number' && !isNaN(selectedIdx)
        ? Math.max(0, Math.min(count - 1, selectedIdx))
        : (count - 1);
      if (input) {
        input.value = String(clampedIdx);
        input.setAttribute('data-total-count', String(count));
      }
      syncSpotOrderPickerUI();
    }

    function updateLgScrubHighlight(index, fireTickHaptic, syncGesture) {
      const pill = document.getElementById('lgScrubHighlightPill');
      const list = document.getElementById('lgScrubPickerList');
      if (!pill || !list) return;
      const btns = list.querySelectorAll('.rb-lg-scrub-item');
      const prevIdx = lgScrubState.activeIndex;

      if (index < 0 || index >= btns.length) {
        lgScrubState.activeIndex = -1;
        pill.style.opacity = '0';
        btns.forEach(b => b.classList.remove('is-scrub-hover'));
        return;
      }

      lgScrubState.activeIndex = index;
      const targetBtn = btns[index];
      btns.forEach((b, i) => b.classList.toggle('is-scrub-hover', i === index));
      const top = targetBtn.offsetTop;
      const h = targetBtn.offsetHeight || 38;
      const pillScale = lgScrubState.isScrubbing ? 1.04 : 1;
      pill.style.height = `${h}px`;
      pill.style.transform = `translate3d(0, ${top}px, 0) scale(${pillScale})`;
      pill.style.opacity = '1';

      if (fireTickHaptic && prevIdx !== index) {
        triggerHaptic('tick', { syncGesture: syncGesture !== false });
      }
    }

    function commitLgScrubSelection(index) {
      if (index < 0 || index >= lgScrubState.items.length) return;
      const chosen = lgScrubState.items[index];
      const onSelect = lgScrubState.onSelect;
      triggerHaptic('damped');
      closeLgScrubPicker();
      if (typeof onSelect === 'function' && chosen) {
        onSelect(chosen.value, chosen);
      }
    }

    // 收合：保留開啟時的 transform-origin（對準觸發鈕中心），縮回原位
    function closeLgScrubPicker() {
      const backdrop = document.getElementById('lgScrubPickerBackdrop');
      const popover = document.getElementById('lgScrubPickerPopover');
      const pill = document.getElementById('lgScrubHighlightPill');
      if (lgScrubState.triggerEl) {
        lgScrubState.triggerEl.setAttribute('aria-expanded', 'false');
      }
      if (popover) {
        popover.classList.remove('is-open', 'is-scrubbing', 'is-tap-open', 'is-scrub-cancel');
        popover.setAttribute('aria-hidden', 'true');
        refreshShellGlass(popover);
      }
      if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.setAttribute('aria-hidden', 'true');
      }
      if (pill) {
        pill.style.opacity = '0';
      }
      stopLgScrubEdgeScroll();
      document.documentElement.classList.remove('is-lg-scrubbing');
      lgScrubState.phase = 'idle';
      lgScrubState.open = false;
      lgScrubState.isScrubbing = false;
      lgScrubState.activeIndex = -1;
      lgScrubState.fingerIdx = -1;
    }

    // 內部切換為 tapOpen：鋪設無模糊透明攔截層、解除 scrub 鎖定（原地鬆手寬容與單擊共用）
    function setLgScrubTapOpen() {
      const backdrop = document.getElementById('lgScrubPickerBackdrop');
      const popover = document.getElementById('lgScrubPickerPopover');
      const hint = document.getElementById('lgScrubPickerHint');
      stopLgScrubEdgeScroll();
      document.documentElement.classList.remove('is-lg-scrubbing');
      lgScrubState.phase = 'tapOpen';
      lgScrubState.isScrubbing = false;
      lgScrubState.fingerIdx = -1;
      if (popover) {
        popover.classList.remove('is-scrubbing');
        popover.classList.add('is-tap-open');
      }
      if (backdrop) {
        backdrop.classList.add('is-open');
        backdrop.setAttribute('aria-hidden', 'false');
      }
      if (hint) hint.textContent = '點擊或按住滑動選取';
    }

    // 選單上下 28px 邊緣自動捲動（0Hz 休眠：離開邊緣區即 cancelAnimationFrame）
    function stopLgScrubEdgeScroll() {
      if (lgScrubEdgeRaf) {
        cancelAnimationFrame(lgScrubEdgeRaf);
        lgScrubEdgeRaf = 0;
      }
      lgScrubEdgeDir = 0;
    }

    // 以指標 Y 軸命中測試選項（單次讀取全部矩形，無讀寫交錯）
    function hitTestLgScrubItem(clientY) {
      const listEl = document.getElementById('lgScrubPickerList');
      if (!listEl) return -1;
      const btns = listEl.children;
      for (let i = 0; i < btns.length; i++) {
        const r = btns[i].getBoundingClientRect();
        if (clientY >= r.top && clientY <= r.bottom) return i;
      }
      return -1;
    }

    function lgScrubEdgeStep(ts) {
      lgScrubEdgeRaf = 0;
      const popover = document.getElementById('lgScrubPickerPopover');
      if (!popover || !lgScrubState.isScrubbing || !lgScrubEdgeDir) return;
      const dt = Math.min(48, lgScrubEdgeLastTs ? ts - lgScrubEdgeLastTs : 16);
      lgScrubEdgeLastTs = ts;
      const before = popover.scrollTop;
      popover.scrollTop = before + lgScrubEdgeDir * lgScrubEdgeSpeed * dt;
      if (popover.scrollTop !== before) {
        // 非同步 rAF 回呼：Android 照常震動，iOS 依規範不呼叫 label.click()
        const hit = hitTestLgScrubItem(lgScrubLastY);
        if (hit >= 0) {
          lgScrubState.fingerIdx = hit;
          updateLgScrubHighlight(hit, true, false);
        }
        lgScrubEdgeRaf = requestAnimationFrame(lgScrubEdgeStep);
      }
    }

    function updateLgScrubEdgeScroll(clientY, popRect) {
      const popover = document.getElementById('lgScrubPickerPopover');
      if (!popover || popover.scrollHeight <= popover.clientHeight + 1) {
        stopLgScrubEdgeScroll();
        return;
      }
      let dir = 0;
      let speed = 0;
      const topGap = clientY - popRect.top;
      const bottomGap = popRect.bottom - clientY;
      if (topGap < LG_SCRUB_EDGE_PX) {
        dir = -1;
        speed = 0.06 + 0.34 * Math.min(1, (LG_SCRUB_EDGE_PX - topGap) / LG_SCRUB_EDGE_PX);
      } else if (bottomGap < LG_SCRUB_EDGE_PX) {
        dir = 1;
        speed = 0.06 + 0.34 * Math.min(1, (LG_SCRUB_EDGE_PX - bottomGap) / LG_SCRUB_EDGE_PX);
      }
      if (dir === 0 || (dir < 0 && popover.scrollTop <= 0) || (dir > 0 && popover.scrollTop >= popover.scrollHeight - popover.clientHeight - 1)) {
        stopLgScrubEdgeScroll();
        return;
      }
      lgScrubEdgeDir = dir;
      lgScrubEdgeSpeed = speed;
      if (!lgScrubEdgeRaf) {
        lgScrubEdgeLastTs = 0;
        lgScrubEdgeRaf = requestAnimationFrame(lgScrubEdgeStep);
      }
    }

    function openLgScrubPicker(kind, triggerEl, opts) {
      const options = opts || {};
      const backdrop = document.getElementById('lgScrubPickerBackdrop');
      const popover = document.getElementById('lgScrubPickerPopover');
      const list = document.getElementById('lgScrubPickerList');
      const hint = document.getElementById('lgScrubPickerHint');
      if (!popover || !list || !triggerEl) return;

      const isCategory = kind === 'category';
      const items = isCategory ? CATEGORY_PICKER_OPTIONS : buildSpotOrderOptions(spotOrderPickerCount);
      const inputEl = document.getElementById(isCategory ? 'inputCategory' : 'inputSpotOrder');
      const currentVal = inputEl ? String(inputEl.value || '') : '';
      const selectedIndex = Math.max(0, items.findIndex(item => item.value === currentVal));

      lgScrubState.open = true;
      lgScrubState.phase = options.scrubMode ? 'scrubbing' : 'tapOpen';
      lgScrubState.kind = kind;
      lgScrubState.triggerEl = triggerEl;
      lgScrubState.items = items;
      lgScrubState.isScrubbing = Boolean(options.scrubMode);
      lgScrubState.fingerIdx = -1;
      lgScrubState.outOfRange = false;
      lgScrubState.entered = false;
      lgScrubState.onSelect = (val) => {
        if (isCategory) {
          const catInput = document.getElementById('inputCategory');
          if (catInput) catInput.value = normalizeSpotCategoryLabel(val);
          userManuallySelectedCategory = true;
          syncCategoryPickerUI();
        } else {
          const ordInput = document.getElementById('inputSpotOrder');
          if (ordInput) ordInput.value = String(val);
          syncSpotOrderPickerUI();
          renderMultiStopPreviewBox();
        }
      };

      list.innerHTML = items.map((item, idx) => {
        const isSel = idx === selectedIndex;
        return `
          <button type="button" role="option" data-scrub-index="${idx}" aria-selected="${isSel ? 'true' : 'false'}"
            class="rb-lg-scrub-item ${isSel ? 'is-selected' : ''}">
            <span class="inline-flex items-center gap-2 min-w-0 truncate">
              <span style="color:${item.color}" class="inline-flex items-center shrink-0">${lucideIcon(item.icon, 'w-3.5 h-3.5')}</span>
              <span class="truncate">${escapeHtml(item.label)}</span>
            </span>
            <span class="rb-lg-scrub-check" aria-hidden="true">${lucideIcon('check', 'w-3.5 h-3.5')}</span>
          </button>
        `;
      }).join('');

      if (hint) {
        hint.textContent = options.scrubMode
          ? '上下滑動吸附選擇，放開鎖定（滑離取消）'
          : '點擊或按住滑動選取';
      }

      // 智慧避讓與空間歸源：向上展開時保留 24px 間隙以完整避開觸發鈕上方的欄位標題文字（分類／插入順序）
      const GAP_ABOVE = 24;
      const GAP_BELOW = 8;
      const vw = window.innerWidth || 390;
      const vh = window.innerHeight || 844;
      const rect = triggerEl.getBoundingClientRect();
      const popWidth = Math.min(vw - 24, Math.max(196, Math.round(rect.width)));
      let left = rect.left;
      if (left + popWidth > vw - 12) left = vw - 12 - popWidth;
      if (left < 12) left = 12;

      popover.style.maxHeight = '';
      popover.style.width = `${popWidth}px`;
      let popH = popover.offsetHeight;

      const spaceAbove = rect.top;
      const spaceBelow = vh - rect.bottom;
      let openAbove = spaceAbove >= popH + GAP_ABOVE + 16;
      if (!openAbove && spaceBelow < popH + 24 && spaceAbove > spaceBelow) openAbove = true;
      const gap = openAbove ? GAP_ABOVE : GAP_BELOW;
      const avail = (openAbove ? spaceAbove : spaceBelow) - gap - 12;
      if (popH > avail) {
        popover.style.maxHeight = `${Math.max(120, Math.floor(avail))}px`;
        popH = popover.offsetHeight;
      }
      const top = openAbove ? rect.top - gap - popH : rect.bottom + gap;
      const originX = rect.left + rect.width / 2 - left;
      const originY = rect.top + rect.height / 2 - top;

      popover.style.left = `${Math.round(left)}px`;
      popover.style.top = `${Math.round(top)}px`;
      popover.style.transformOrigin = `${Math.round(originX)}px ${Math.round(originY)}px`;
      popover.classList.toggle('is-scrubbing', Boolean(options.scrubMode));
      popover.classList.toggle('is-tap-open', !options.scrubMode);

      const selBtn = list.children[selectedIndex];
      if (selBtn && popover.scrollHeight > popover.clientHeight) {
        popover.scrollTop = Math.max(0, selBtn.offsetTop - (popover.clientHeight - selBtn.offsetHeight) / 2);
      }

      if (backdrop && !options.scrubMode) {
        backdrop.classList.add('is-open');
        backdrop.setAttribute('aria-hidden', 'false');
      }
      if (options.scrubMode) document.documentElement.classList.add('is-lg-scrubbing');
      popover.classList.add('is-open');
      popover.setAttribute('aria-hidden', 'false');
      triggerEl.setAttribute('aria-expanded', 'true');

      requestAnimationFrame(() => {
        if (!lgScrubState.open) return;
        updateLgScrubHighlight(selectedIndex, false);
        refreshShellGlass(popover);
      });
    }

    // 雙重觸發手勢狀態機：idle -> pressing -> tapOpen / scrubbing
    //  - 單擊（< 155ms 且位移 < 6px）→ tapOpen（無模糊透明攔截層）
    //  - 長按 >= 155ms 或 垂直拖動 >= 6px → scrubbing（水晶游標磁吸跟隨、跨項 tick、邊緣自動捲動）
    //  - scrubbing 全程位移 < 6px 原地鬆手 → 無縫轉為 tapOpen；滑入選項放手 damped 鎖定；滑離選單 > 48px 放手安全取消
    //  - 曾進入 scrubbing 者於 pointerup 後吞噬合成 click，防止誤觸秒關
    // iOS 震動只在同步手勢事件（pointerdown / pointermove / pointerup / click）內觸發；155ms 計時器與 rAF 回呼不呼叫 label.click()
    function initLgScrubPickers() {
      const backdrop = document.getElementById('lgScrubPickerBackdrop');
      const list = document.getElementById('lgScrubPickerList');
      if (backdrop) {
        backdrop.addEventListener('click', () => closeLgScrubPicker());
      }
      if (list) {
        list.addEventListener('click', (e) => {
          const btn = e.target && typeof e.target.closest === 'function'
            ? e.target.closest('.rb-lg-scrub-item')
            : null;
          if (!btn || !lgScrubState.open) return;
          const idx = parseInt(btn.getAttribute('data-scrub-index'), 10);
          if (!isNaN(idx)) commitLgScrubSelection(idx);
        });
      }

      // Click 事件吞噬鎖：捕獲階段於 window 層攔截 pointerup 後的第一個合成 click
      let clickGuardTimer = null;
      const armClickGuard = () => {
        lgScrubState.suppressNextClick = true;
        if (clickGuardTimer) clearTimeout(clickGuardTimer);
        clickGuardTimer = setTimeout(() => {
          clickGuardTimer = null;
          lgScrubState.suppressNextClick = false;
        }, 400);
      };
      window.addEventListener('click', (e) => {
        if (!lgScrubState.suppressNextClick) return;
        lgScrubState.suppressNextClick = false;
        e.preventDefault();
        e.stopPropagation();
      }, true);

      let press = null;

      const clearHold = () => {
        if (press && press.holdTimer) {
          clearTimeout(press.holdTimer);
          press.holdTimer = null;
        }
      };

      const enterScrub = (syncGesture) => {
        if (!press) return;
        clearHold();
        lgScrubState.outOfRange = false;
        triggerHaptic('longPress', { syncGesture });
        openLgScrubPicker(press.kind, press.trigger, { scrubMode: true });
        press.scrubbed = true;
      };

      const bindTrigger = (triggerId, kind) => {
        const trigger = document.getElementById(triggerId);
        if (!trigger || trigger.dataset.scrubBound === '1') return;
        trigger.dataset.scrubBound = '1';

        trigger.addEventListener('pointerdown', (e) => {
          if (press || (e.button && e.button !== 0)) return;
          if (lgScrubState.open) return;
          press = {
            trigger,
            kind,
            pointerId: e.pointerId,
            downX: e.clientX,
            downY: e.clientY,
            maxDisp: 0,
            scrubbed: false,
            cancelled: false,
            holdTimer: null
          };
          lgScrubState.phase = 'pressing';
          lgScrubLastY = e.clientY;
          try { trigger.setPointerCapture(e.pointerId); } catch (_) {}
          press.holdTimer = setTimeout(() => {
            if (!press) return;
            press.holdTimer = null;
            if (lgScrubState.phase !== 'pressing') return;
            enterScrub(false);
          }, LG_SCRUB_HOLD_MS);
        });

        trigger.addEventListener('contextmenu', (e) => e.preventDefault());

        trigger.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (lgScrubState.suppressNextClick) {
            lgScrubState.suppressNextClick = false;
            return;
          }
          if (lgScrubState.open && lgScrubState.kind === kind) {
            closeLgScrubPicker();
            return;
          }
          triggerHaptic('tick');
          openLgScrubPicker(kind, trigger, { scrubMode: false });
        });
      };

      bindTrigger('categoryPickerTrigger', 'category');
      bindTrigger('spotOrderPickerTrigger', 'order');

      // 全域指標追蹤（觸控隱式捕獲 / 滑鼠 setPointerCapture 皆冒泡至 window）
      window.addEventListener('pointermove', (e) => {
        if (!press || e.pointerId !== press.pointerId) return;
        const dx = e.clientX - press.downX;
        const dy = e.clientY - press.downY;
        const disp = Math.hypot(dx, dy);
        if (disp > press.maxDisp) press.maxDisp = disp;
        lgScrubLastY = e.clientY;

        if (lgScrubState.phase === 'pressing') {
          if (Math.abs(dy) >= LG_SCRUB_MOVE_PX && Math.abs(dy) >= Math.abs(dx)) {
            // 雙重觸發 ②：垂直拖動 >= 6px 立即（同步手勢內）進入 scrubbing
            enterScrub(true);
          } else if (disp >= LG_SCRUB_MOVE_PX) {
            // 橫向位移 >= 6px：既非單擊亦非滑選，取消本次按壓並吞噬後續 click
            clearHold();
            press.cancelled = true;
            lgScrubState.phase = 'idle';
            return;
          } else {
            return;
          }
        }
        if (lgScrubState.phase !== 'scrubbing') return;

        const popover = document.getElementById('lgScrubPickerPopover');
        if (!popover) return;
        const rect = popover.getBoundingClientRect();
        const outOfRange =
          e.clientX < rect.left - LG_SCRUB_CANCEL_PAD ||
          e.clientX > rect.right + LG_SCRUB_CANCEL_PAD ||
          e.clientY < rect.top - LG_SCRUB_CANCEL_PAD ||
          e.clientY > rect.bottom + LG_SCRUB_CANCEL_PAD;
        lgScrubState.outOfRange = outOfRange;
        popover.classList.toggle('is-scrub-cancel', outOfRange);

        if (outOfRange) {
          stopLgScrubEdgeScroll();
          lgScrubState.fingerIdx = -1;
          updateLgScrubHighlight(-1, false);
          return;
        }

        let hit = hitTestLgScrubItem(e.clientY);
        if (hit === -1 && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          // 落在選單內緣留白：就近吸附首／末項
          const btns = list ? list.children : [];
          if (btns.length) {
            const firstRect = btns[0].getBoundingClientRect();
            hit = e.clientY < firstRect.top ? 0 : btns.length - 1;
          }
        }
        if (hit >= 0) {
          lgScrubState.fingerIdx = hit;
          lgScrubState.entered = true;
          updateLgScrubHighlight(hit, true);
        }
        if (lgScrubState.entered) updateLgScrubEdgeScroll(e.clientY, rect);
      }, { passive: true });

      const endPress = (e, isCancel) => {
        if (!press || e.pointerId !== press.pointerId) return;
        const p = press;
        press = null;
        if (p.holdTimer) {
          clearTimeout(p.holdTimer);
          p.holdTimer = null;
        }
        try { p.trigger.releasePointerCapture(p.pointerId); } catch (_) {}

        const phase = lgScrubState.phase;
        if (phase === 'pressing') {
          // 單擊（< 155ms 且位移 < 6px）：交由後續 click 展開 tapOpen；已取消的按壓吞噬 click
          lgScrubState.phase = 'idle';
          if (isCancel || p.cancelled) armClickGuard();
          return;
        }
        if (phase === 'idle' && p.cancelled) {
          armClickGuard();
          return;
        }
        if (phase !== 'scrubbing') return;

        armClickGuard();
        const popover = document.getElementById('lgScrubPickerPopover');
        if (popover) popover.classList.remove('is-scrub-cancel');
        if (isCancel || lgScrubState.outOfRange) {
          closeLgScrubPicker();
          return;
        }
        if (p.maxDisp < LG_SCRUB_MOVE_PX) {
          // 原地鬆手寬容：長按展開後全程位移 < 6px，無縫轉為 tapOpen 不關閉
          setLgScrubTapOpen();
          return;
        }
        if (lgScrubState.fingerIdx >= 0) {
          commitLgScrubSelection(lgScrubState.fingerIdx);
        } else {
          setLgScrubTapOpen();
        }
      };
      window.addEventListener('pointerup', (e) => endPress(e, false), { passive: true });
      window.addEventListener('pointercancel', (e) => endPress(e, true), { passive: true });

      syncCategoryPickerUI();
      syncSpotOrderPickerUI();
    }

    const geocodeAttemptedIds = new Set();
    const geocodeInFlightIds = new Set();
    const geocodeBgRetryCount = new Map();
    const geocodeQueue = [];
    let isGeocodingWorkerRunning = false;
    let geocodeBootDelayTimer = null;

    async function processGeocodeQueue() {
      if (isGeocodingWorkerRunning) return;
      const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : BG_ENRICH_BOOT_DELAY_MS) - APP_BOOT_PERF_TS;
      if (elapsed < BG_ENRICH_BOOT_DELAY_MS) {
        if (!geocodeBootDelayTimer) {
          geocodeBootDelayTimer = setTimeout(() => {
            geocodeBootDelayTimer = null;
            prioritizeBgTaskQueue(geocodeQueue);
            processGeocodeQueue();
          }, Math.max(80, Math.ceil(BG_ENRICH_BOOT_DELAY_MS - elapsed)));
        }
        return;
      }
      isGeocodingWorkerRunning = true;

      while (geocodeQueue.length > 0) {
        const spotId = geocodeQueue.shift();
        const currentSpot = state.spots.find(s => s.id === spotId);
        if (!currentSpot || parseCoordPair(currentSpot.coords)) {
          geocodeInFlightIds.delete(spotId);
          geocodeAttemptedIds.add(spotId);
          continue;
        }
        let scheduledRetry = false;
        let didMutateSpot = false;
        const retryLater = () => {
          if (scheduleBgRetry(
            spotId,
            geocodeBgRetryCount,
            (s) => !parseCoordPair(s.coords) && !geocodeInFlightIds.has(spotId),
            () => {
              geocodeAttemptedIds.delete(spotId);
              geocodeInFlightIds.add(spotId);
              geocodeQueue.push(spotId);
              processGeocodeQueue();
            }
          )) scheduledRetry = true;
        };
        try {
          let foundCoords = '';
          let foundSource = '';
          let foundAddress = '';
          let expandedName = '';
          let workerMerged = false;
          let workerTransientErr = false;

          // 優先統一走 Worker /resolve 一次取得精準座標＋完整店家微卡片＋7日營業時間
          let workerQuery = '';
          if (currentSpot.placeId) {
            workerQuery = buildPlaceIdLookupUrl(currentSpot.name, currentSpot.placeId);
          } else if (currentSpot.url && (isShortGoogleMapsUrl(currentSpot.url) || /google\.com(?:\.tw)?\/maps\/(?:place|search)/i.test(currentSpot.url))) {
            workerQuery = currentSpot.url;
          } else {
            workerQuery = [currentSpot.name, currentSpot.address].filter(Boolean).join(' ').trim();
          }

          if (workerQuery) {
            const wRes = await resolveViaWorker(workerQuery, { nocache: false });
            if (wRes.networkOrServerError) {
              workerTransientErr = true;
            } else if (wRes.status === 'RESOLVED') {
              const liveSpot = state.spots.find(s => s.id === spotId);
              if (liveSpot) {
                const isOfficial = wRes.source === 'google-places-api';
                const bestTitle = isOfficial && wRes.title
                  ? preprocessLocationInput(wRes.title)
                  : cleanExtractedPlaceTitle(wRes.title);
                if (bestTitle && /^https?:\/\//i.test(liveSpot.name)) {
                  liveSpot.name = bestTitle;
                }
                mergeWorkerInfoIntoSpot(liveSpot, {
                  placeId: wRes.placeId,
                  weeklyHours: wRes.weeklyHours,
                  generalHours: wRes.generalHours,
                  coords: wRes.coords,
                  coordSource: wRes.coordSource || (isOfficial ? 'google_places_api' : 'worker_expand'),
                  address: wRes.address,
                  phone: wRes.phone,
                  rating: wRes.rating,
                  reviewCount: wRes.reviewCount,
                  priceLevel: wRes.priceLevel,
                  resolvedByWorker: true
                }, false);
                liveSpot.metaFetchedAt = Date.now();
                saveState();
                workerMerged = true;
                if (liveSpot.coords) foundCoords = liveSpot.coords;
              }
            }
          }

          if (!workerMerged && workerTransientErr) {
            if (currentSpot.url && isShortGoogleMapsUrl(currentSpot.url)) {
              try {
                const expanded = await fallbackExpandShortUrlViaPublicProxies(currentSpot.url);
                if (expanded) {
                  if (expanded.name) expandedName = expanded.name;
                  if (expanded.coords) {
                    foundCoords = expanded.coords;
                    foundSource = expanded.coordSource || 'worker_expand';
                  }
                  if (expanded.address) foundAddress = expanded.address;
                }
              } catch {}
            }
          }

          if (!foundCoords) {
            const osmMeta = await resolveSingleSpotMeta(expandedName || currentSpot.name, foundAddress || currentSpot.address);
            if (osmMeta && osmMeta.coords) {
              foundCoords = osmMeta.coords;
              foundSource = osmMeta.coordSource || 'osm_guess';
              if (!foundAddress && osmMeta.address) foundAddress = osmMeta.address;
            }
          }

          if (!workerMerged) {
            const liveSpot = state.spots.find(s => s.id === spotId);
            if (liveSpot) {
              let changed = false;
              if (expandedName && /^https?:\/\//i.test(liveSpot.name)) {
                liveSpot.name = expandedName;
                changed = true;
              }
              if (foundAddress && !liveSpot.address) {
                liveSpot.address = foundAddress;
                changed = true;
              }
              if (foundCoords && shouldUpgradeCoords(liveSpot.coords, liveSpot.coordSource, foundCoords, foundSource)) {
                liveSpot.coords = foundCoords;
                liveSpot.coordSource = foundSource;
                changed = true;
                if (!getSpotHoursForPlannedDate(liveSpot) && !isSpotMetaFresh(liveSpot) && !hoursRetriedWithCoordsIds.has(spotId)) {
                  hoursRetriedWithCoordsIds.add(spotId);
                  hoursAttemptedIds.delete(spotId);
                }
              }
              if (changed) {
                didMutateSpot = true;
                saveState();
              }
            }
          } else {
            didMutateSpot = true;
          }

          // 若因暫時性網路異常仍未定位，3.5 秒後自動重試 1 次，避免單次失敗永久鎖死
          if (!foundCoords && workerTransientErr) {
            retryLater();
          }
        } catch {
          retryLater();
        } finally {
          geocodeInFlightIds.delete(spotId);
          if (!scheduledRetry) {
            geocodeAttemptedIds.add(spotId);
          }
          if (didMutateSpot) {
            scheduleIdleRenderAll({ batched: geocodeQueue.length > 0 });
          }
        }
      }

      isGeocodingWorkerRunning = false;
    }

    function geocodeSpotInBackground(spot) {
      if (!spot || !spot.id || parseCoordPair(spot.coords)) return;
      if (geocodeAttemptedIds.has(spot.id) || geocodeInFlightIds.has(spot.id)) return;
      geocodeInFlightIds.add(spot.id);
      geocodeQueue.push(spot.id);
      processGeocodeQueue();
    }

    // 已有座標但缺地址的站點，自動於背景反查補齊完整地址
    const reverseAddrAttemptedIds = new Set();

    function enrichSpotAddressFromCoordsInBackground(spot) {
      if (!spot || !spot.id || (spot.address && spot.address.trim())) return;
      if (isSpotMetaFresh(spot)) return;
      const pair = parseCoordPair(spot.coords);
      if (!pair || reverseAddrAttemptedIds.has(spot.id)) return;
      reverseAddrAttemptedIds.add(spot.id);

      reverseGeocodeTaiwanMeta(pair[0], pair[1]).then((rev) => {
        const liveSpot = state.spots.find(s => s.id === spot.id);
        if (liveSpot && rev && rev.address && !liveSpot.address) {
          liveSpot.address = rev.address;
          saveState();
          scheduleIdleRenderAll();
        }
      }).catch(() => {});
    }

    // 進階微調手風琴控制（預設完全收合，開啟／關閉彈窗一律重置）
    function setModalAdvancedAccordionOpen(open) {
      const btn = document.getElementById('modalAdvancedToggleBtn');
      const body = document.getElementById('modalAdvancedAccordionBody');
      const isOpen = Boolean(open);
      if (btn) btn.setAttribute('aria-expanded', String(isOpen));
      if (body) {
        body.classList.toggle('is-open', isOpen);
        body.setAttribute('aria-hidden', String(!isOpen));
      }
    }

    function toggleModalAdvancedAccordion() {
      const body = document.getElementById('modalAdvancedAccordionBody');
      const isOpen = body ? body.classList.contains('is-open') : false;
      setModalAdvancedAccordionOpen(!isOpen);
      triggerHaptic('damped');
    }

    // 精簡 2 行式「已辨識預覽條」＋手風琴右側「已自動帶入」微徽章同步
    function renderModalResolvedPreview() {
      const card = document.getElementById('modalResolvedPreviewCard');
      const nameEl = document.getElementById('modalPreviewName');
      const metaEl = document.getElementById('modalPreviewMeta');
      const subEl = document.getElementById('modalPreviewSub');
      const autoBadge = document.getElementById('modalAdvancedAutoBadge');

      const resolvedName = (document.getElementById('resolvedName')?.value || '').trim();
      const smartVal = (document.getElementById('inputSmartLocation')?.value || '').trim();
      const address = (document.getElementById('inputAddress')?.value || '').trim();
      const hours = (document.getElementById('inputOpeningHours')?.value || '').trim();
      const phone = (document.getElementById('inputPhone')?.value || '').trim();
      const rating = (document.getElementById('inputRating')?.value || '').trim();
      const reviewCount = (document.getElementById('inputReviewCount')?.value || '').trim();
      const priceLevel = (document.getElementById('inputPriceLevel')?.value || '').trim();
      const coords = (document.getElementById('inputCoords')?.value || '').trim();

      const hasAutoData = Boolean(address || hours || phone || rating || reviewCount || priceLevel);
      if (autoBadge) {
        autoBadge.classList.toggle('hidden', !hasAutoData);
      }

      if (!card) return;
      const displayName = resolvedName || (!HAS_ANY_URL_SCHEME_RE.test(smartVal) ? smartVal : '');
      const shouldShow = pendingRouteStops.length === 0 && Boolean(displayName) && (hasAutoData || Boolean(parseCoordPair(coords)));
      if (!shouldShow) {
        card.classList.add('hidden');
        return;
      }

      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const shortAddr = address.replace(/^\d{3,5}\s*/, '').replace(/^台灣/, '').trim();
      const metaParts = [];
      if (rating) metaParts.push(`${rating} 分`);
      if (priceLevel) metaParts.push(normalizePriceLevel(priceLevel));

      const subParts = [];
      if (shortAddr) subParts.push(shortAddr);
      if (hours) {
        const fmtHours = formatSpotHoursDisplay({ text: hours, isClosed: /^(公休|休息|店休|休館|當日公休)$/.test(hours) });
        if (fmtHours && fmtHours.text) subParts.push(fmtHours.text);
      }
      if (subParts.length === 0 && parseCoordPair(coords)) subParts.push('已完成精準座標定位');

      if (nameEl) nameEl.textContent = displayName;
      if (metaEl) metaEl.textContent = metaParts.join(' · ');
      if (subEl) subEl.textContent = subParts.join(' · ');
      card.classList.remove('hidden');
    }

    function openSpotModal(spotId) {
      triggerHaptic('tap');
      const modal = document.getElementById('spotModal');
      const titleEl = document.getElementById('spotModalTitle');
      const submitBtn = document.getElementById('saveSpotSubmitBtn');
      const editIdInput = document.getElementById('editSpotId');
      const smartInput = document.getElementById('inputSmartLocation');
      const resolvedNameInput = document.getElementById('resolvedName');
      const resolvedUrlInput = document.getElementById('resolvedUrl');
      const placeIdInput = document.getElementById('inputPlaceId');
      const sourceProviderInput = document.getElementById('inputSourceProvider');
      const coordsInput = document.getElementById('inputCoords');
      const coordSourceInput = document.getElementById('inputCoordSource');
      const addressInput = document.getElementById('inputAddress');
      const phoneInput = document.getElementById('inputPhone');
      const ratingInput = document.getElementById('inputRating');
      const reviewCountInput = document.getElementById('inputReviewCount');
      const priceLevelInput = document.getElementById('inputPriceLevel');
      const catInput = document.getElementById('inputCategory');
      const hoursInput = document.getElementById('inputOpeningHours');
      const weeklyJsonInput = document.getElementById('inputWeeklyHoursJson');
      const noteInput = document.getElementById('inputNote');
      const parseHint = document.getElementById('parseHint');
      const hoursHint = document.getElementById('hoursHint');
      const modalHoursLabel = document.getElementById('modalHoursLabel');
      const modalScrollBody = document.getElementById('spotModalScrollBody');
      const dateInfo = getPlannedDateInfo(state.plannedDate);

      if (modalHoursLabel) {
        modalHoursLabel.textContent = `${dateInfo.shortDay}（${dateInfo.dateStr}）營業時間`;
      }

      abortActiveModalResolve();
      clearCandidatePicker();
      setButtonLoading(submitBtn, false);
      setModalAdvancedAccordionOpen(false);
      if (modalScrollBody) modalScrollBody.scrollTop = 0;
      userManuallySelectedCategory = false;
      clearMultiStopMode(false);

      const spotIndex = spotId ? state.spots.findIndex(s => s.id === spotId) : -1;
      const existing = spotIndex >= 0 ? state.spots[spotIndex] : null;

      if (existing) {
        titleEl.textContent = '編輯地點';
        submitBtn.textContent = '儲存變更';
        editIdInput.value = existing.id;
        smartInput.value = existing.name || '';
        resolvedNameInput.value = existing.name || '';
        resolvedUrlInput.value = existing.url || '';
        if (placeIdInput) placeIdInput.value = existing.placeId || '';
        if (sourceProviderInput) sourceProviderInput.value = existing.sourceProvider || '';
        modalMetaFetchedAt = existing.metaFetchedAt || 0;
        modalAppleUrl = isDirectApplePlaceUrl(existing.appleUrl) ? existing.appleUrl : (isDirectApplePlaceUrl(existing.url) ? existing.url : '');
        coordsInput.value = existing.coords || '';
        coordSourceInput.value = existing.coordSource || '';
        addressInput.value = existing.address || '';
        if (phoneInput) phoneInput.value = existing.phone || '';
        ratingInput.value = existing.rating || '';
        reviewCountInput.value = existing.reviewCount || '';
        priceLevelInput.value = existing.priceLevel || '';
        catInput.value = normalizeSpotCategoryLabel(existing.category || '景點玩樂');
        syncCategoryPickerUI();
        noteInput.value = existing.note || '';
        updateModalCoordBadge(existing.coords, existing.coordSource);

        const dayHours = getSpotHoursForPlannedDate(existing);
        hoursInput.value = (dayHours && dayHours.text) ? dayHours.text : (existing.openingHours || '');
        if (existing.weeklyHours && Object.keys(existing.weeklyHours).length > 0) {
          weeklyJsonInput.value = JSON.stringify(existing.weeklyHours);
          renderModalWeeklyPreview(existing.weeklyHours);
        } else {
          weeklyJsonInput.value = '';
          renderModalWeeklyPreview(null);
        }

        populateSpotOrderDropdown(state.spots.length, spotIndex);
        parseHint.textContent = '';
        parseHint.className = 'hidden text-[11px] text-latte mt-1.5';
        hoursHint.textContent = `目前顯示 ${dateInfo.weekdayLabel} 營業時間，亦可點擊右側重新抓取。`;
        hoursHint.className = 'text-[11px] text-latte mt-1';
      } else {
        titleEl.textContent = '新增地點';
        submitBtn.textContent = '加入行程';
        editIdInput.value = '';
        smartInput.value = '';
        resolvedNameInput.value = '';
        resolvedUrlInput.value = '';
        if (placeIdInput) placeIdInput.value = '';
        if (sourceProviderInput) sourceProviderInput.value = '';
        modalMetaFetchedAt = 0;
        modalAppleUrl = '';
        coordsInput.value = '';
        coordSourceInput.value = '';
        addressInput.value = '';
        if (phoneInput) phoneInput.value = '';
        ratingInput.value = '';
        reviewCountInput.value = '';
        priceLevelInput.value = '';
        catInput.value = '景點玩樂';
        syncCategoryPickerUI();
        hoursInput.value = '';
        weeklyJsonInput.value = '';
        noteInput.value = '';
        updateModalCoordBadge('', '');
        renderModalWeeklyPreview(null);

        populateSpotOrderDropdown(state.spots.length + 1, state.spots.length);
        parseHint.textContent = '';
        parseHint.className = 'hidden text-[11px] text-latte mt-1.5';
        hoursHint.textContent = '';
        hoursHint.className = 'hidden text-[11px] text-latte mt-1';
      }

      renderModalResolvedPreview();
      closeAllCustomDropdowns();
      openUnifiedModal(modal);
      refreshScrollEdgeFades(modal);
      const isCoarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      if (!isCoarsePointer && !isMobileSheetViewport()) {
        setTimeout(() => smartInput.focus(), 220);
      }
    }

    function closeSpotModal() {
      const modal = document.getElementById('spotModal');
      if (!modal) return;
      closeLgScrubPicker();
      closeUnifiedModal(modal);
      abortActiveModalResolve();
      clearCandidatePicker();
      setModalAdvancedAccordionOpen(false);
      setButtonLoading(document.getElementById('saveSpotSubmitBtn'), false);
    }

    async function pasteFromClipboardToLocation(e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();

      const input = document.getElementById('inputSmartLocation');
      if (!input) return;

      try {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          throw new Error('Clipboard API unsupported');
        }
        // 必須於同步點擊手勢內直接呼叫 readText()，絕不提前 blur() 破壞 Safari 剪貼簿授權
        const text = await navigator.clipboard.readText();
        const cleaned = preprocessLocationInput(text);
        if (!cleaned) {
          showStatusPill('剪貼簿沒有文字', 1800, 'warning');
          return;
        }
        lastPastedNormalizedKey = cleaned;
        input.value = cleaned;
        triggerHaptic('tick');
        const inputWrap = input.closest('.rb-modal-input-flex');
        if (inputWrap) {
          inputWrap.classList.add('is-paste-flash');
          setTimeout(() => inputWrap.classList.remove('is-paste-flash'), 340);
        }
        if (document.activeElement === input) {
          input.blur();
        }
        // 不跳重複貼上通知，直接觸發解析由黑曜石動態島呈現即時進度
        handleSmartLocationInput(cleaned, { immediate: true });
      } catch {
        input.focus();
        showStatusPill('請於輸入框長按貼上', 2000, 'warning');
      }
    }

    function resetModalParsedFields() {
      ['resolvedName', 'inputPlaceId', 'inputSourceProvider', 'inputCoords', 'inputCoordSource', 'inputAddress', 'inputPhone', 'inputRating', 'inputReviewCount', 'inputPriceLevel', 'inputOpeningHours', 'inputWeeklyHoursJson'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      modalMetaFetchedAt = 0;
      modalAppleUrl = '';
      updateModalCoordBadge('', '');
      renderModalWeeklyPreview(null);
      clearCandidatePicker();
      renderModalResolvedPreview();
    }

    // 專屬 paste 事件：零延遲立即觸發解析，同時阻擋緊接而來的 input 事件重複觸發
    function handleSmartLocationPaste(e) {
      pasteTriggeredFlag = true;
      const input = (e && e.target) || document.getElementById('inputSmartLocation');
      const clipboardText = (e && (e.clipboardData || window.clipboardData))
        ? (e.clipboardData || window.clipboardData).getData('text')
        : '';

      const isReplacingAll = !input || !input.value || (
        typeof input.selectionStart === 'number' &&
        input.selectionStart === 0 &&
        input.selectionEnd === input.value.length
      );
      const isPastingFullMapUrl = Boolean(clipboardText && isPrefetchableMapUrl(clipboardText));

      if (clipboardText && (isReplacingAll || isPastingFullMapUrl)) {
        const cleaned = preprocessLocationInput(clipboardText);
        lastPastedNormalizedKey = cleaned;
        if (input) {
          e.preventDefault();
          input.value = cleaned;
        }
        handleSmartLocationInput(cleaned, { immediate: true });
        setTimeout(() => { pasteTriggeredFlag = false; }, 120);
        return;
      }

      setTimeout(() => {
        const currentVal = input ? preprocessLocationInput(input.value) : '';
        lastPastedNormalizedKey = currentVal;
        if (input && input.value !== currentVal) input.value = currentVal;
        handleSmartLocationInput(currentVal, { immediate: true });
        setTimeout(() => { pasteTriggeredFlag = false; }, 120);
      }, 0);
    }

    function handleSmartLocationInput(rawValue, options) {
      const opts = options || {};
      const immediate = Boolean(opts.immediate);
      const val = preprocessLocationInput(rawValue);

      // 徹底修復 paste 與 input 競態自殺：若緊接著的 input 攜帶相同正規化網址，嚴禁 abort() 飛行中的預解析
      if (!immediate && val && (val === lastPastedNormalizedKey || val === activeModalResolveKey)) {
        const inFlightOrDone = getFreshPrefetchEntry(val);
        if (activeModalResolvePromise || inFlightOrDone) return;
      }
      if (!immediate && pasteTriggeredFlag) return;

      const hint = document.getElementById('parseHint');
      const resolvedNameEl = document.getElementById('resolvedName');
      const resolvedUrlEl = document.getElementById('resolvedUrl');

      // 若同一組網址／關鍵字正在預解析或已完成快取，避免重複中斷與重打 Worker
      const existingPrefetch = val ? getFreshPrefetchEntry(val) : null;
      if (val && val === activeModalResolveKey && (activeModalResolvePromise || (existingPrefetch && existingPrefetch.result))) {
        return;
      }

      // 新輸入不同內容時，立刻中斷前一個進行中預解析並重置已解析隱藏欄位
      if (val !== lastPastedNormalizedKey) lastPastedNormalizedKey = '';
      abortActiveModalResolve({ keepKey: val });
      resetModalParsedFields();

      if (!val) {
        clearMultiStopMode(false);
        if (resolvedUrlEl) resolvedUrlEl.value = '';
        if (hint) {
          hint.textContent = '支援貼上 Google / Apple 地圖連結（含 maps.apple/p 短網址與多點路線），或直接輸入台灣本島店名。';
          hint.className = 'text-[11px] text-latte mt-1';
        }
        return;
      }

      // 修正網址匹配：支援 Google Maps 與 Apple 地圖（maps.apple/p/...、maps.apple.com、beta.maps.apple.com、maps://、maps:?）
      const extractedUrl = extractMapUrlFromText(val);
      if (extractedUrl) {
        const rawMatchedUrl = unwrapGoogleRedirectUrl(extractedUrl).replace(/[.,;!?]+$/, '');
        const cleanDisplayUrl = isShortGoogleMapsUrl(rawMatchedUrl)
          ? sanitizeShortGoogleMapsUrl(rawMatchedUrl)
          : rawMatchedUrl;

        const shareMeta = extractStoreMetaFromText(val);
        applyStoreMetaToModal(shareMeta);

        const rawMatchToken = (val.match(MAP_URL_EXTRACT_RE) || [])[0] || extractedUrl;
        const leadingText = extractLeadingTextFromShareInput(val, rawMatchToken);
        if (resolvedUrlEl) resolvedUrlEl.value = cleanDisplayUrl;
        if (leadingText) {
          if (resolvedNameEl) resolvedNameEl.value = leadingText;
          applyAutoCategoryToModal(leadingText, '', '', 0, shareMeta.address);
        }

        const isAppleLink = isAppleMapsUrl(rawMatchedUrl) || isAppleMapsUrl(cleanDisplayUrl);
        const editIdVal = (document.getElementById('editSpotId')?.value || '').trim();
        if (!editIdVal && !isAppleLink && isMultiStopRouteUrl(cleanDisplayUrl)) {
          const parsedRoute = extractMultiStopRouteFromUrl(cleanDisplayUrl);
          if (parsedRoute && parsedRoute.stops.length > 0) {
            applyMultiStopRouteToModal(parsedRoute.stops, parsedRoute.travelMode);
            return;
          }
        }

        clearMultiStopMode(false);

        if (isSupportedMapUrl(rawMatchedUrl) || isSupportedMapUrl(cleanDisplayUrl) || isPrefetchableMapUrl(val)) {
          const resolvePayload = isAppleLink
            ? (leadingText ? `${leadingText}\n${cleanDisplayUrl}` : cleanDisplayUrl)
            : val;
          const triggerUrlResolve = () => {
            resolveLocationInModal(resolvePayload, {
              isUrl: true,
              rawMatchedUrl: cleanDisplayUrl
            });
          };
          if (immediate || getFreshPrefetchEntry(val)) {
            triggerUrlResolve();
          } else {
            shortUrlResolveTimer = setTimeout(triggerUrlResolve, 300);
          }
          return;
        }

        const info = extractDetailsFromExpandedUrl(cleanDisplayUrl);
        if (info.coords) setModalCoordsIfBetter(info.coords, info.coordSource || 'google_pin');
        if (info.address) applyStoreMetaToModal({ address: info.address });
        const bestName = pickBestPlaceName(info.name, leadingText);
        const addrNow = (document.getElementById('inputAddress')?.value || '').trim();

        if (bestName) {
          if (resolvedNameEl) resolvedNameEl.value = bestName;
          document.getElementById('inputSmartLocation').value = bestName;
          applyAutoCategoryToModal(bestName, '', info.coords, 0, addrNow);
          if (hint) {
            hint.textContent = `✅ 解析成功：${bestName}`;
            hint.className = 'text-[11px] text-emerald-600 mt-1 font-medium';
          }
          autoLookupHoursForModal(bestName, info.coords, cleanDisplayUrl, addrNow);
        } else if (info.coords) {
          if (hint) {
            hint.textContent = '✅ 解析成功，請輸入地點名稱';
            hint.className = 'text-[11px] text-emerald-600 mt-1 font-medium';
          }
          autoLookupHoursForModal('', info.coords, cleanDisplayUrl, addrNow);
        } else {
          if (hint) {
            hint.textContent = 'ℹ️ 已保留地圖連結，請直接輸入地點名稱以利顯示。';
            hint.className = 'text-[11px] text-amber-600 mt-1';
          }
        }
        return;
      }

      // 一般文字（店名或關鍵字）：清空舊連結並維持 350ms 防抖（字數 >= 2 才觸發 /resolve）
      clearMultiStopMode(false);
      if (resolvedUrlEl) resolvedUrlEl.value = '';
      const shareMeta = extractStoreMetaFromText(val);
      applyStoreMetaToModal(shareMeta);
      if (resolvedNameEl) resolvedNameEl.value = val;
      const addrNow = (document.getElementById('inputAddress')?.value || '').trim();
      applyAutoCategoryToModal(val, '', '', 0, addrNow);

      if (val.length < 2) {
        if (hint) {
          hint.textContent = '請繼續輸入至少 2 個字以搜尋地點，或直接貼上 Google / Apple 地圖連結。';
          hint.className = 'text-[11px] text-latte mt-1';
        }
        return;
      }

      if (hint) {
        hint.textContent = '輸入停頓後將自動搜尋相符地點與分店...';
        hint.className = 'text-[11px] text-latte mt-1';
      }

      const triggerKeywordResolve = () => {
        resolveLocationInModal(val, { isUrl: false });
      };
      if (immediate) {
        triggerKeywordResolve();
      } else {
        shortUrlResolveTimer = setTimeout(triggerKeywordResolve, 300);
      }
    }

    function importPendingRouteStops(targetOrderIdx) {
      const chosenStops = pendingRouteStops.filter(s => s.selected && s.name && s.name.trim());
      if (chosenStops.length === 0) {
        showStatusPill('請至少勾選 1 個站點', 2200, 'warning');
        return;
      }

      const insertIdx = isNaN(targetOrderIdx)
        ? state.spots.length
        : Math.max(0, Math.min(state.spots.length, targetOrderIdx));

      const nowTs = Date.now();
      const myRoleId = getActiveRoleId();
      const myRoleName = getActiveRoleName();
      const enrichQueue = [];
      const createdSpots = chosenStops.map((item, idx) => {
        const spotId = `spot-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        const spotObj = {
          id: spotId,
          name: item.name.trim(),
          address: item.address || '',
          phone: '',
          rating: '',
          reviewCount: '',
          priceLevel: '',
          category: item.category || inferSmartCategory(item.name),
          openingHours: '',
          note: '由多點路線自動匯入',
          url: item.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.name.trim())}`,
          placeId: item.placeId || '',
          metaFetchedAt: 0,
          coords: item.coords || '',
          coordSource: item.coordSource || '',
          ftid: item.ftid || '',
          checked: true,
          votes: 1,
          voters: { [myRoleId]: myRoleName },
          lastVotedAt: nowTs,
          comments: []
        };
        if (item.sourceProvider === 'apple' || item.sourceProvider === 'google') {
          spotObj.sourceProvider = item.sourceProvider;
        }
        if (item.needsWorkerEnrich || item.needsReverseName) {
          enrichQueue.push({
            id: spotId,
            rawQuery: item.rawQuery || item.name.trim(),
            needsReverseName: Boolean(item.needsReverseName)
          });
        }
        return spotObj;
      });

      state.spots.splice(insertIdx, 0, ...createdSpots);
      state.selectedId = createdSpots[0].id;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;

      if (pendingRouteTravelMode && ['transit', 'walking', 'driving'].includes(pendingRouteTravelMode)) {
        state.travelMode = pendingRouteTravelMode;
      }

      saveState();
      closeSpotModal();
      schedulePostModalRender({
        toastMessage: `已匯入 ${createdSpots.length} 個站點`,
        afterClose: () => {
          fitAllMapMarkers();
          if (enrichQueue.length > 0) {
            enrichImportedRouteSpotsInBackground(enrichQueue);
          }
        }
      });
    }

    function applySpotEdit(editId, fields) {
      const { finalName, address, phone, rating, reviewCount, priceLevel, category, note, finalUrl, appleUrl, placeId, sourceProvider, effectiveMetaFetchedAt, coords, coordSource, openingHoursVal, weeklyHours, targetOrderIdx } = fields;
      const currentIdx = state.spots.findIndex(s => s.id === editId);
      if (currentIdx < 0) return;
      const existing = state.spots[currentIdx];
      const locationChanged = existing.name !== finalName || (existing.address || '') !== address || (coords && existing.coords !== coords) || (placeId && (existing.placeId || '') !== placeId);

      existing.name = finalName;
      existing.address = address;
      existing.phone = phone;
      existing.rating = rating;
      existing.reviewCount = reviewCount;
      existing.priceLevel = priceLevel;
      existing.category = category;
      existing.note = note || DEFAULT_SPOT_NOTE;
      existing.url = finalUrl;
      if (appleUrl && isDirectApplePlaceUrl(appleUrl)) {
        existing.appleUrl = appleUrl;
      } else if (locationChanged) {
        delete existing.appleUrl;
      }
      existing.placeId = placeId || (locationChanged ? '' : (existing.placeId || ''));
      if (sourceProvider === 'apple' || sourceProvider === 'google') {
        existing.sourceProvider = sourceProvider;
      }
      existing.metaFetchedAt = effectiveMetaFetchedAt || (locationChanged ? 0 : (existing.metaFetchedAt || 0));

      if (coords) {
        existing.coords = coords;
        existing.coordSource = coordSource || existing.coordSource || 'worker_expand';
      } else if (locationChanged) {
        existing.coords = '';
        existing.coordSource = '';
      }
      existing.openingHours = openingHoursVal;
      if (weeklyHours) {
        existing.weeklyHours = weeklyHours;
      } else if (locationChanged) {
        delete existing.weeklyHours;
      }

      if (!existing.coords) {
        geocodeAttemptedIds.delete(existing.id);
        geocodeBgRetryCount.delete(existing.id);
      }
      if (!existing.openingHours && !existing.weeklyHours && !isSpotMetaFresh(existing)) {
        hoursAttemptedIds.delete(existing.id);
        hoursBgRetryCount.delete(existing.id);
      }

      if (!isNaN(targetOrderIdx) && targetOrderIdx !== currentIdx) {
        const [moved] = state.spots.splice(currentIdx, 1);
        const clampedIdx = Math.max(0, Math.min(state.spots.length, targetOrderIdx));
        state.spots.splice(clampedIdx, 0, moved);
      }

      state.selectedId = existing.id;
      lastFocusedSpotId = null;
      saveState();
      triggerHaptic('confirm');
      closeSpotModal();
      schedulePostModalRender({
        toastMessage: `已更新「${finalName}」`,
        scrollToSpotId: existing.id
      });
    }

    let isSavingSpot = false;

    async function handleSaveSpot(e) {
      e.preventDefault();
      if (isSavingSpot) return;
      isSavingSpot = true;

      const submitBtn = document.getElementById('saveSpotSubmitBtn');
      try {
        const preInput = preprocessLocationInput(document.getElementById('inputSmartLocation')?.value || '');
        const extractedPreUrl = extractMapUrlFromText(preInput);
        const hasUrlInInput = Boolean(extractedPreUrl) || HAS_ANY_URL_SCHEME_RE.test(preInput);

        // Paste-to-Prefetch 去重：先查 prefetchCache（已完成直接秒取 0ms；飛行中直接 await 同一個 Promise，絕不重複打第二次 Worker）
        const prefetchedEntry = getFreshPrefetchEntry(preInput);
        if (prefetchedEntry && prefetchedEntry.result && !prefetchedEntry.result.networkOrServerError) {
          if (shortUrlResolveTimer) {
            clearTimeout(shortUrlResolveTimer);
            shortUrlResolveTimer = null;
          }
          if (!(document.getElementById('resolvedName')?.value || '').trim() && prefetchedEntry.result.status === 'RESOLVED') {
            applyWorkerResolvedDataToModal(prefetchedEntry.result, {
              requestId: activeShortUrlRequestId,
              isUrlInput: hasUrlInInput,
              isCandidateSelection: false,
              fallbackUrl: extractedPreUrl || preInput
            });
          }
        } else if (prefetchedEntry && prefetchedEntry.promise && !activeModalResolvePromise) {
          if (shortUrlResolveTimer) {
            clearTimeout(shortUrlResolveTimer);
            shortUrlResolveTimer = null;
          }
          resolveLocationInModal(preInput, { isUrl: hasUrlInInput, rawMatchedUrl: extractedPreUrl || preInput });
        } else if (shortUrlResolveTimer && hasUrlInInput) {
          clearTimeout(shortUrlResolveTimer);
          shortUrlResolveTimer = null;
          resolveLocationInModal(preInput, { isUrl: true, rawMatchedUrl: extractedPreUrl || preInput });
        } else if (!activeModalResolvePromise && hasUrlInInput && !(document.getElementById('resolvedName')?.value || '').trim() && pendingRouteStops.length === 0) {
          if (extractedPreUrl && (isAppleMapsUrl(extractedPreUrl) || !isMultiStopRouteUrl(extractedPreUrl))) {
            resolveLocationInModal(preInput, { isUrl: true, rawMatchedUrl: extractedPreUrl });
          }
        }

        // 儲存前等待鎖定：若預解析仍在飛行則 await 同一 Promise；若預解析失敗致仍未取得站名，自動無縫重打一次 /resolve
        if (activeModalResolvePromise) {
          setButtonLoading(submitBtn, true, '解析地點中...');
          await Promise.race([
            activeModalResolvePromise.catch(() => {}),
            new Promise(resolve => setTimeout(resolve, 8000))
          ]);
          setButtonLoading(submitBtn, false);
        }

        // 無縫降級重試：若先前背景預解析失敗／逾時／被中斷導致仍只有網址無解析站名，自動補打一次 /resolve
        const nameAfterFirstPass = (document.getElementById('resolvedName')?.value || '').trim();
        const coordsAfterFirstPass = (document.getElementById('inputCoords')?.value || '').trim();
        if (hasUrlInInput && !nameAfterFirstPass && !coordsAfterFirstPass && pendingRouteStops.length === 0) {
          setButtonLoading(submitBtn, true, '重新解析中...');
          try {
            const retryP = resolveLocationInModal(preInput, { isUrl: true, rawMatchedUrl: extractedPreUrl || preInput, nocache: true });
            await Promise.race([
              retryP.catch(() => {}),
              new Promise(resolve => setTimeout(resolve, 6500))
            ]);
          } finally {
            setButtonLoading(submitBtn, false);
          }
        }

        const editId = document.getElementById('editSpotId').value.trim();
        const rawInput = preprocessLocationInput(document.getElementById('inputSmartLocation').value);
        const resolvedName = preprocessLocationInput(document.getElementById('resolvedName').value);
        const resolvedUrl = preprocessLocationInput(document.getElementById('resolvedUrl').value);
        const placeId = (document.getElementById('inputPlaceId')?.value || '').trim();
        const sourceProvider = (document.getElementById('inputSourceProvider')?.value || '').trim();
        const coords = document.getElementById('inputCoords').value.trim();
        const coordSource = document.getElementById('inputCoordSource').value.trim();
        const address = document.getElementById('inputAddress').value.trim();
        const phone = (document.getElementById('inputPhone')?.value || '').trim();
        const rating = document.getElementById('inputRating').value.trim();
        const reviewCount = document.getElementById('inputReviewCount').value.trim();
        const priceLevel = normalizePriceLevel(document.getElementById('inputPriceLevel').value.trim());
        const category = normalizeSpotCategoryLabel(document.getElementById('inputCategory').value || '景點玩樂');
        const targetOrderIdx = parseInt(document.getElementById('inputSpotOrder').value, 10);
        const openingHoursVal = document.getElementById('inputOpeningHours').value.trim();
        const weeklyHoursJson = document.getElementById('inputWeeklyHoursJson').value.trim();
        const note = document.getElementById('inputNote').value.trim();

        // 若候選分店清單正在顯示且輸入框仍為未確認的網址，提醒先點選分店
        const pickerBox = document.getElementById('candidatePickerBox');
        if (pickerBox && !pickerBox.classList.contains('hidden') && HAS_ANY_URL_SCHEME_RE.test(rawInput)) {
          showStatusPill('請先選擇下方分店', 2400, 'warning');
          triggerShake(pickerBox);
          return;
        }

        if (!editId && pendingRouteStops.length === 0) {
          const directUrl = extractMapUrlFromText(rawInput);
          if (directUrl && !isAppleMapsUrl(directUrl) && isMultiStopRouteUrl(directUrl)) {
            const parsedRoute = extractMultiStopRouteFromUrl(directUrl);
            if (parsedRoute && parsedRoute.stops.length > 0) {
              pendingRouteStops = parsedRoute.stops;
              pendingRouteTravelMode = parsedRoute.travelMode || '';
            }
          }
        }

        if (!editId && pendingRouteStops.length > 0) {
          importPendingRouteStops(targetOrderIdx);
          return;
        }

        const isRawUrl = HAS_ANY_URL_SCHEME_RE.test(rawInput);
        const finalName = (!isRawUrl && rawInput && !isAppleMeaninglessTitle(rawInput))
          ? rawInput
          : ((!isAppleMeaninglessTitle(resolvedName) && resolvedName) || rawInput);

        if (!finalName) {
          showStatusPill('請輸入店名或貼上地圖連結', 2400, 'warning');
          triggerShake(document.getElementById('inputSmartLocation'));
          return;
        }

        let weeklyHours = null;
        if (weeklyHoursJson) {
          try {
            const parsed = JSON.parse(weeklyHoursJson);
            if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
              weeklyHours = parsed;
            }
          } catch {}
        }

        const dateInfo = getPlannedDateInfo(state.plannedDate);
        if (openingHoursVal && weeklyHours) {
          weeklyHours[dateInfo.dayOfWeek] = openingHoursVal;
        }

        const finalUrl = resolvedUrl
          || (placeId ? buildPlaceIdLookupUrl(finalName, placeId) : '')
          || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address ? `${finalName} ${address}` : finalName)}`;

        const effectiveMetaFetchedAt = modalMetaFetchedAt
          || (placeId || coordSource === 'google_places_api' ? Date.now() : 0);

        const effectiveAppleUrl = isDirectApplePlaceUrl(modalAppleUrl)
          ? modalAppleUrl
          : (isDirectApplePlaceUrl(resolvedUrl) ? resolvedUrl : '');

        if (editId) {
          applySpotEdit(editId, {
            finalName,
            address,
            phone,
            rating,
            reviewCount,
            priceLevel,
            category,
            note,
            finalUrl,
            appleUrl: effectiveAppleUrl,
            placeId,
            sourceProvider,
            effectiveMetaFetchedAt,
            coords,
            coordSource,
            openingHoursVal,
            weeklyHours,
            targetOrderIdx
          });
        } else {
          const myRoleId = getActiveRoleId();
          const myRoleName = getActiveRoleName();
          const newSpot = {
            id: 'spot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
            name: finalName,
            address,
            phone,
            rating,
            reviewCount,
            priceLevel,
            category,
            openingHours: openingHoursVal,
            note: note || DEFAULT_SPOT_NOTE,
            url: finalUrl,
            placeId,
            metaFetchedAt: effectiveMetaFetchedAt,
            coords,
            coordSource,
            checked: true,
            votes: 1,
            voters: { [myRoleId]: myRoleName },
            lastVotedAt: Date.now(),
            comments: []
          };
          if (effectiveAppleUrl) newSpot.appleUrl = effectiveAppleUrl;
          if (sourceProvider === 'apple' || sourceProvider === 'google') {
            newSpot.sourceProvider = sourceProvider;
          }
          if (weeklyHours) newSpot.weeklyHours = weeklyHours;

          const insertIdx = isNaN(targetOrderIdx)
            ? state.spots.length
            : Math.max(0, Math.min(state.spots.length, targetOrderIdx));
          state.spots.splice(insertIdx, 0, newSpot);
          state.selectedId = newSpot.id;
          lastFocusedSpotId = null;
          lastOrderBeforeOptimize = null;

          recordLocalActor('add-spot', newSpot);
          saveState();
          triggerHaptic('confirm');
          closeSpotModal();
          playLiquidPulse(document.getElementById('mobilePrimaryAddSpotBtn'));
          schedulePostModalRender({
            toastMessage: `已新增「${finalName}」至第 ${insertIdx + 1} 站`,
            scrollToSpotId: newSpot.id
          });
        }
      } finally {
        setButtonLoading(submitBtn, false);
        isSavingSpot = false;
      }
    }

    // ==========================================
    // 8. 介面渲染（站點清單＋站間距離膠囊＋店家資訊微卡片）
    // ==========================================
    let pendingIdleRenderAll = false;
    let idleRenderFlushRegistered = false;
    let idleRenderTimer = null;
    let idleRenderIdleHandle = 0;
    let lastUserScrollActivityTs = 0;
    let scrollGuardBound = false;

    function bindIdleRenderScrollGuard() {
      if (scrollGuardBound) return;
      scrollGuardBound = true;
      const markScroll = () => { lastUserScrollActivityTs = performance.now(); };
      window.addEventListener('scroll', markScroll, { passive: true, capture: true });
    }

    function isRecentUserScrolling() {
      return lastUserScrollActivityTs > 0 && (performance.now() - lastUserScrollActivityTs) < 260;
    }

    // 背景資料更新專用合併渲染器：嚴守 isMotionBusy() 與捲動停穩鎖，批次合併背景補抓重繪
    function scheduleIdleRenderAll(options) {
      bindIdleRenderScrollGuard();
      const opts = options || {};
      const delayMs = opts.batched ? 520 : 120;

      if (isMotionBusy() || isReorderLocked()) {
        pendingIdleRenderAll = true;
        if (!idleRenderFlushRegistered) {
          idleRenderFlushRegistered = true;
          onMotionIdle(() => {
            if (!pendingIdleRenderAll || isReorderLocked()) return;
            pendingIdleRenderAll = false;
            scheduleIdleRenderAll({ batched: false });
          });
        }
        return;
      }

      if (idleRenderTimer) {
        if (!opts.batched) {
          clearTimeout(idleRenderTimer);
          idleRenderTimer = null;
        } else {
          return;
        }
      }

      const runWhenSafe = () => {
        if (isMotionBusy() || isReorderLocked() || isRecentUserScrolling()) {
          idleRenderTimer = setTimeout(runWhenSafe, 180);
          return;
        }
        if (typeof window.requestIdleCallback === 'function') {
          if (idleRenderIdleHandle) {
            try { window.cancelIdleCallback(idleRenderIdleHandle); } catch {}
          }
          idleRenderIdleHandle = window.requestIdleCallback(() => {
            idleRenderIdleHandle = 0;
            if (isMotionBusy() || isReorderLocked() || isRecentUserScrolling()) {
              idleRenderTimer = setTimeout(runWhenSafe, 180);
              return;
            }
            renderAll();
          }, { timeout: 320 });
        } else {
          renderAll();
        }
      };

      idleRenderTimer = setTimeout(() => {
        idleRenderTimer = null;
        runWhenSafe();
      }, delayMs);
    }

    function renderAll() {
      // 每個渲染階段獨立保護：任一階段丟錯只記錄、不中斷後續階段與抽屜／動畫回呼鏈
      const steps = [
        syncActiveRoleHeaderUI,
        syncMemoryModeUI,
        upsertCabinetRecord,
        updateBackendStatusUI,
        updateMobileTabUI,
        renderPlannedDateBar,
        renderSpotList,
        updateMobileSheetSummary,
        renderPreview,
        renderTimeline,
        updateModeButtons
      ];
      steps.forEach((step) => {
        try {
          step();
        } catch (err) {
          console.error(`[renderAll] ${step.name} 失敗`, err);
        }
      });
      pendingFlipReorder = null;
      if (!hasPrewarmedWithSpots && Array.isArray(state.spots) && state.spots.length > 0 && !isMotionBusy()) {
        hasPrewarmedWithSpots = true;
        scheduleGpuLayerPrewarm();
      }
    }

    let lastRenderedBackendHealthState = '';
    let unsubBackendHealthIdle = null;
    function updateBackendStatusUI() {
      if (backendHealthState === lastRenderedBackendHealthState) return;
      if (isMotionBusy()) {
        if (unsubBackendHealthIdle) {
          unsubBackendHealthIdle();
          unsubBackendHealthIdle = null;
        }
        unsubBackendHealthIdle = onMotionIdle(() => {
          if (unsubBackendHealthIdle) {
            unsubBackendHealthIdle();
            unsubBackendHealthIdle = null;
          }
          updateBackendStatusUI();
        });
        return;
      }
      lastRenderedBackendHealthState = backendHealthState;
      const btn = document.getElementById('backendHealthBtn');
      const dot = document.getElementById('backendDot');
      const label = document.getElementById('backendBtnLabel');
      if (!dot || !label) return;

      if (backendHealthState === 'offline') {
        setClassIfChanged(btn, 'is-backend-healthy', false);
        const offCls = 'w-1.5 h-1.5 rounded-full bg-red-400 shrink-0';
        if (dot.className !== offCls) dot.className = offCls;
        if (label.textContent !== '連線異常・重試') label.textContent = '連線異常・重試';
      } else {
        setClassIfChanged(btn, 'is-backend-healthy', true);
        const okCls = 'w-1.5 h-1.5 rounded-full bg-[var(--status-ok-dot)] shrink-0';
        if (dot.className !== okCls) dot.className = okCls;
        if (label.textContent !== '重新連線') label.textContent = '重新連線';
      }
    }

    async function checkBackendHealth(showNotice) {
      const targetUrl = getActiveBackendUrl();
      if (!targetUrl) {
        backendHealthState = 'offline';
        updateBackendStatusUI();
        return;
      }

      backendHealthState = 'checking';
      updateBackendStatusUI();

      try {
        const res = await fetch(`${targetUrl}/ping`, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || !data.ok) throw new Error('Invalid response');

        backendHealthState = 'online';
        updateBackendStatusUI();
        if (showNotice) showStatusPill('同步服務正常', 1600, 'success');
      } catch (err) {
        backendHealthState = 'offline';
        updateBackendStatusUI();
        if (showNotice) showStatusPill('同步暫時離線 · 改用備援', 2400, 'warning');
      }
    }

    function handleDateHoursStatusClick() {
      toggleCustomDropdown('dateHoursStatus');
    }

    function renderPlannedDateBar() {
      const dateInput = document.getElementById('plannedDateInput');
      const displayLabel = document.getElementById('datePickerDisplayLabel');
      const weekdayBadge = document.getElementById('plannedWeekdayBadge');
      const summaryEl = document.getElementById('plannedDateHoursSummary');
      const info = getPlannedDateInfo(state.plannedDate);

      if (dateInput && dateInput.value !== info.dateStr) dateInput.value = info.dateStr;
      if (displayLabel) {
        const daysPast = getDaysDiffFromToday(info.dateStr);
        const mmdd = info.dateStr.slice(5).replace(/-/g, '/');
        if (daysPast === 0) {
          displayLabel.innerHTML = `${escapeHtml(mmdd)} · <span class="rb-date-countdown-tag">今天</span>`;
        } else if (daysPast === -1) {
          displayLabel.innerHTML = `${escapeHtml(mmdd)} · <span class="rb-date-countdown-tag">明天</span>`;
        } else if (daysPast < -1 && daysPast >= -7) {
          displayLabel.innerHTML = `${escapeHtml(mmdd)} · <span class="rb-date-countdown-tag">倒數 ${Math.abs(daysPast)} 天</span>`;
        } else {
          displayLabel.textContent = isMobileSheetViewport()
            ? info.dateStr.replace(/-/g, '/')
            : info.dateStr.replace(/-/g, ' / ');
        }
      }
      if (weekdayBadge) weekdayBadge.textContent = `${info.weekdayLabel}・${info.relativeLabel}`;

      // 智慧去重快捷按鈕（例如週五時「明天」與「週六」為同一天，自動隱藏重複鍵）並採輕量柔底膠囊不與主月曆搶焦點
      const seenQuickDates = new Set();
      document.querySelectorAll('.quick-date-btn').forEach((btn) => {
        const type = btn.getAttribute('data-quick-date');
        const targetStr = type ? getQuickPlannedDateString(type) : '';
        if (!targetStr || seenQuickDates.has(targetStr)) {
          btn.classList.add('hidden');
          return;
        }
        seenQuickDates.add(targetStr);
        btn.classList.remove('hidden');
        const isMatch = targetStr === info.dateStr;
        if (isMatch) {
          btn.className = 'quick-date-btn rb-btn flex-1 h-7 px-2 rounded-full text-[11.5px] font-bold bg-[var(--accent-soft-bg)] text-[var(--accent-primary)] cursor-pointer text-center';
        } else {
          btn.className = 'quick-date-btn rb-btn flex-1 h-7 px-2 rounded-full text-[11.5px] font-semibold bg-[var(--lg-trough-bg)] text-[var(--ink-secondary)] cursor-pointer text-center';
        }
      });

      const calMenu = document.getElementById('datePickerDropdownMenu');
      if (calMenu && calMenu.classList.contains('is-open')) {
        renderCalendarPopover(0);
      }
      if (summaryEl) {
        const checkedSpots = state.spots.filter(s => s.checked);
        const hasMiddayBreak = (h) => {
          if (!h || h.isClosed || !h.text) return false;
          const segs = String(h.text).match(/\d{1,2}:\d{2}\s*[-–—~～]\s*\d{1,2}:\d{2}/g);
          return Array.isArray(segs) && segs.length >= 2;
        };
        const closedSpots = checkedSpots.filter(s => {
          const h = getSpotHoursForPlannedDate(s);
          return h && h.isClosed;
        });
        const middayBreakSpots = checkedSpots.filter(s => hasMiddayBreak(getSpotHoursForPlannedDate(s)));
        const withHoursCount = checkedSpots.filter(s => Boolean(getSpotHoursForPlannedDate(s))).length;

        const statusBtn = document.getElementById('dateHoursStatusBtn');
        const statusDot = document.getElementById('dateHoursStatusDot');
        const shortLabel = document.getElementById('dateHoursStatusShortLabel');
        const popDot = document.getElementById('dateHoursPopoverDot');
        const popTitle = document.getElementById('dateHoursPopoverTitle');
        const popSummary = document.getElementById('dateHoursPopoverSummary');
        const popList = document.getElementById('dateHoursPopoverList');

        let dotCls = 'w-2 h-2 rounded-full bg-[var(--ink-muted)] shrink-0';
        let popDotCls = 'w-2 h-2 rounded-full bg-[var(--ink-muted)] shrink-0';
        let labelText = `${info.shortDay}狀態`;
        let labelColor = 'text-[var(--ink-secondary)]';
        let summaryText = `已切換至 ${info.dateStr}（${info.weekdayLabel}），新增並勾選站點後即可即時檢查當日營業與公休狀態。`;
        let titleText = `${info.dateStr} ${info.shortDay}・尚無勾選站點`;

        if (closedSpots.length > 0) {
          dotCls = 'w-2 h-2 rounded-full bg-red-500 ring-4 ring-red-100 animate-pulse shrink-0';
          popDotCls = 'w-2 h-2 rounded-full bg-red-500 shrink-0';
          labelText = `公休 ${closedSpots.length}`;
          labelColor = 'text-red-600';
          titleText = `${info.shortDay}有 ${closedSpots.length} 站公休`;
          summaryText = `以下站點於 ${info.dateStr}（${info.weekdayLabel}）公休：${closedSpots.map(s => s.name).join('、')}。點擊下方站點可快速查看或調整日期。`;
        } else if (checkedSpots.length > 0 && withHoursCount === checkedSpots.length) {
          const hasBreak = middayBreakSpots.length > 0;
          dotCls = hasBreak
            ? 'w-2 h-2 rounded-full bg-[var(--status-warn-dot)] ring-4 ring-amber-100 shrink-0'
            : 'w-2 h-2 rounded-full bg-[var(--status-ok)] ring-4 ring-[var(--status-ok-bg)] shrink-0';
          popDotCls = hasBreak
            ? 'w-2 h-2 rounded-full bg-[var(--status-warn)] shrink-0'
            : 'w-2 h-2 rounded-full bg-[var(--status-ok)] shrink-0';
          labelText = hasBreak ? `${withHoursCount}/${checkedSpots.length}·午休` : `${withHoursCount}/${checkedSpots.length}`;
          labelColor = 'text-[var(--status-ok)]';
          titleText = hasBreak ? `${info.shortDay}全數營業（${middayBreakSpots.length} 站含午休）` : `${info.shortDay}全數營業中`;
          summaryText = hasBreak
            ? `${info.dateStr}（${info.weekdayLabel}）無公休，但有 ${middayBreakSpots.length} 站含中場休息，排程下午時段請留意。`:
              `${info.dateStr}（${info.weekdayLabel}）${checkedSpots.length} 個勾選站點皆正常營業且無公休。`;
        } else if (checkedSpots.length > 0) {
          dotCls = 'w-2 h-2 rounded-full bg-[var(--status-warn)] ring-4 ring-amber-100 shrink-0';
          popDotCls = 'w-2 h-2 rounded-full bg-[var(--status-warn)] shrink-0';
          labelText = `${withHoursCount}/${checkedSpots.length}`;
          labelColor = 'text-[var(--status-warn)]';
          titleText = `${info.shortDay}部分資訊待補`;
          summaryText = `已切換顯示 ${info.dateStr}（${info.weekdayLabel}）營業時間（${withHoursCount}/${checkedSpots.length} 站已取得），目前無已知公休站點。`;
        }

        if (statusDot) statusDot.className = dotCls;
        if (popDot) popDot.className = popDotCls;
        if (shortLabel) {
          shortLabel.textContent = labelText;
          shortLabel.className = `whitespace-nowrap tabular-nums ${labelColor}`;
        }
        if (statusBtn) {
          statusBtn.title = closedSpots.length > 0
            ? `${titleText}（點擊展開公休站點清單）`
            : `${titleText}（點擊查看當日營業提示）`;
        }
        if (popTitle) popTitle.textContent = titleText;
        if (popSummary) {
          popSummary.textContent = summaryText;
          popSummary.classList.toggle('hidden', checkedSpots.length > 0);
        }

        if (popList) {
          if (checkedSpots.length === 0) {
            popList.replaceChildren();
          } else {
            popList.innerHTML = `<div class="rb-inset-group">${checkedSpots.map((spot, idx) => {
              const h = getSpotHoursForPlannedDate(spot);
              const isBreak = hasMiddayBreak(h);
              let badge = '<span class="text-[10.5px] text-[var(--ink-muted)] shrink-0">未提供</span>';
              if (h && h.isClosed) {
                badge = '<span class="px-1.5 py-0.5 rounded-md bg-red-50 text-red-600 text-[10px] font-bold shrink-0">公休</span>';
              } else if (h) {
                const breakPill = isBreak
                  ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[9.5px] font-bold shrink-0">含午休</span>'
                  : '';
                badge = `<span class="inline-flex items-center gap-1.5 shrink-0">${breakPill}<span class="text-[10.5px] ${isBreak ? 'text-amber-700' : 'text-[var(--status-ok)]'} font-semibold tabular-nums">${escapeHtml(h.text)}</span></span>`;
              }
              if (h && !h.isClosed && (isBreak || String(h.text || '').length > 13)) {
                const breakPill = isBreak
                  ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[9.5px] font-bold shrink-0">含午休</span>'
                  : '';
                return `
                  <button type="button" onclick="selectSpot('${spot.id}', true); closeAllCustomDropdowns();"
                    class="rb-inset-group-row w-full text-left px-3 py-2 flex flex-col gap-0.5 cursor-pointer">
                    <div class="w-full flex items-center justify-between gap-2 min-w-0">
                      <span class="text-[11.5px] font-semibold text-[var(--ink-primary)] truncate">${idx + 1}. ${escapeHtml(spot.name)}</span>
                      ${breakPill}
                    </div>
                    <span class="text-[10.5px] ${isBreak ? 'text-amber-700' : 'text-[var(--status-ok)]'} font-semibold tabular-nums pl-3.5">${escapeHtml(h.text)}</span>
                  </button>
                `;
              }
              return `
                <button type="button" onclick="selectSpot('${spot.id}', true); closeAllCustomDropdowns();"
                  class="rb-inset-group-row w-full text-left px-3 py-2 flex items-center justify-between gap-2 cursor-pointer">
                  <span class="text-[11.5px] font-semibold text-[var(--ink-primary)] truncate">${idx + 1}. ${escapeHtml(spot.name)}</span>
                  ${badge}
                </button>
              `;
            }).join('')}</div>`;
          }
        }
      }
    }

    function handleConnectorPillClick(btn) {
      if (!btn) return;
      const fromId = btn.getAttribute('data-leg-from');
      const toId = btn.getAttribute('data-leg-to');
      if (fromId && toId) openSingleLegDirections(fromId, toId);
    }

    let lastSpotContentSignature = '';

    function candidateDividerText(count) {
      return `候選地點（${count}）· 依想去熱度排序`;
    }

    function emptyLegPayload() {
      return { active: false, fromId: '', toId: '', sig: '', html: '' };
    }

    function buildConnectorLegPayload(spot, nextCheckedSpotById, activeModeShort) {
      if (!spot.checked || !nextCheckedSpotById.has(spot.id)) {
        return emptyLegPayload();
      }
      const nextSpot = nextCheckedSpotById.get(spot.id);
      const leg = estimateLegTravel(spot, nextSpot, state.travelMode);
      if (leg) {
        const html = `${lucideIcon(getTravelModeIconName(state.travelMode), 'w-3 h-3 shrink-0 text-[var(--ink-secondary)]')}<span>${escapeHtml(activeModeShort)} ${escapeHtml(leg.timeText)}</span><span class="opacity-40" aria-hidden="true">·</span><span>${escapeHtml(leg.distText)}</span>`;
        return { active: true, fromId: spot.id, toId: nextSpot.id, sig: `${state.travelMode}|${leg.timeText}|${leg.distText}`, html };
      }
      return {
        active: true,
        fromId: spot.id,
        toId: nextSpot.id,
        sig: 'calc',
        html: `<span class="text-[10px] text-[var(--ink-muted)]">計算下站距離中...</span>`
      };
    }

    // ==========================================
    // 站點分區與熱度排序單一資料來源（已納入路線維持動線順排 ＋ 候選清單依票數與最新投票時間降冪）
    // ==========================================
    function getSpotVotesCount(spot) {
      if (!spot) return 0;
      if (spot.voters && typeof spot.voters === 'object' && !Array.isArray(spot.voters)) {
        return Object.values(spot.voters).filter(Boolean).length;
      }
      return typeof spot.votes === 'number' ? spot.votes : 0;
    }

    function getOrderedSpots() {
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const included = [];
      const candidates = [];
      spots.forEach((spot, rawIdx) => {
        if (!spot) return;
        if (spot.checked) {
          included.push({ spot, rawIdx });
        } else {
          candidates.push({ spot, rawIdx });
        }
      });
      candidates.sort((a, b) => {
        const voteDiff = getSpotVotesCount(b.spot) - getSpotVotesCount(a.spot);
        if (voteDiff !== 0) return voteDiff;
        const timeA = Number(a.spot.lastVotedAt) || Number(a.spot.createdAt) || 0;
        const timeB = Number(b.spot.lastVotedAt) || Number(b.spot.createdAt) || 0;
        if (timeB !== timeA) return timeB - timeA;
        return a.rawIdx - b.rawIdx;
      });
      return [
        ...included.map(x => x.spot),
        ...candidates.map(x => x.spot)
      ];
    }

    function renderSpotList() {
      const listEl = document.getElementById('spotList');
      const countEl = document.getElementById('spotCount');
      const mobileBadgeEl = document.getElementById('mobileSpotCountBadge');
      const emptyHint = document.getElementById('emptySpotHint');
      const summaryBar = document.getElementById('routeDistanceSummaryBar');
      const optimizeBtn = document.getElementById('optimizeRouteBtn');
      const mobileOptimizeBtn = document.getElementById('mobileOptimizeRouteBtn');
      if (!listEl) return;
      if (isReorderLocked() || listEl.classList.contains('rb-sort-mode')) return;

      if (countEl) countEl.textContent = String(state.spots.length);
      if (mobileBadgeEl) mobileBadgeEl.textContent = String(state.spots.length);

      const orderedSpots = getOrderedSpots();
      const includedSpots = orderedSpots.filter(s => s.checked);
      const candidateSpots = orderedSpots.filter(s => !s.checked);
      const canOptimize = includedSpots.length >= 3;
      if (optimizeBtn) {
        optimizeBtn.disabled = !canOptimize;
        optimizeBtn.className = !canOptimize
          ? 'rb-btn h-9 px-3.5 rounded-full bg-[var(--bg-recessed)] text-[var(--ink-muted)] border border-transparent text-xs font-semibold cursor-not-allowed flex items-center gap-1.5 shrink-0'
          : 'rb-btn rb-btn-secondary h-9 px-3.5 rounded-full text-[var(--ink-primary)] text-xs font-semibold cursor-pointer flex items-center gap-1.5 shrink-0';
      }
      if (mobileOptimizeBtn) {
        mobileOptimizeBtn.disabled = !canOptimize;
      }

      // 計算已勾選站點的總移動距離與總移動時間（僅含已納入路線）
      let totalKm = 0;
      let totalMinutes = 0;
      let validLegs = 0;
      const nextCheckedSpotById = new Map();
      for (let i = 0; i < includedSpots.length - 1; i++) {
        nextCheckedSpotById.set(includedSpots[i].id, includedSpots[i + 1]);
        const leg = estimateLegTravel(includedSpots[i], includedSpots[i + 1], state.travelMode);
        if (leg) {
          totalKm += leg.estKm;
          totalMinutes += leg.minutes;
          validLegs++;
        }
      }

      if (summaryBar) {
        if (validLegs > 0) {
          const modeLabelMap = { transit: '大眾運輸', walking: '步行', driving: '開車/騎車' };
          const totalTimeText = totalMinutes >= 60
            ? `${Math.floor(totalMinutes / 60)} 小時 ${totalMinutes % 60} 分`
            : `${totalMinutes} 分鐘`;
          const modeOrder = ['walking', 'transit', 'driving'];
          const nextMode = modeOrder[(modeOrder.indexOf(state.travelMode) + 1) % modeOrder.length];
          const curModeText = modeLabelMap[state.travelMode] || '步行';
          const modePillHtml = isMemoryReadOnly()
            ? `<span class="text-[var(--ink-secondary)]">（${curModeText}）</span>`
            : `<button type="button" onclick="event.stopPropagation(); setTravelMode('${nextMode}');" aria-label="切換交通方式（目前${curModeText}）" title="點擊切換交通方式" class="rb-btn ml-1 px-2 py-0.5 rounded-full bg-white/80 border border-[var(--border-hairline)] text-[11px] font-bold text-[var(--ink-primary)] inline-flex items-center gap-0.5 cursor-pointer">${curModeText}<span class="opacity-45 text-[9px]" aria-hidden="true">⇄</span></button>`;
          const modeChangedForSummary = summaryBar.dataset.lastModeAnimToken !== String(travelModeAnimToken);
          summaryBar.innerHTML = `
            <span class="font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1 whitespace-nowrap">${lucideIcon('route', 'w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]')}<span>${isMemoryReadOnly() ? `回憶 ${includedSpots.length} 站` : `已勾選 ${includedSpots.length} 站`}</span>${modePillHtml}</span>
            <span class="font-semibold text-[var(--ink-secondary)] tabular-nums whitespace-nowrap">約 ${totalKm.toFixed(1)} km · ${totalTimeText}</span>
          `;
          summaryBar.classList.remove('hidden');
          if (modeChangedForSummary && !prefersReducedMotion() && !document.hidden) {
            const dir = lastTravelModeDirection || 1;
            Array.from(summaryBar.children).forEach((child, cIdx) => {
              if (typeof child.animate !== 'function') return;
              child.getAnimations().forEach((a) => a.cancel());
              child.animate([
                { opacity: 0, transform: `translate3d(0, ${dir * 8}px, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
              ], {
                duration: 230,
                delay: cIdx * 24,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'backwards'
              });
            });
          }
          summaryBar.dataset.lastModeAnimToken = String(travelModeAnimToken);
        } else {
          summaryBar.classList.add('hidden');
          summaryBar.dataset.lastModeAnimToken = String(travelModeAnimToken);
        }
      }

      if (orderedSpots.length === 0) {
        lastSpotListSignature = '';
        lastSpotContentSignature = '';
        lastRenderedSpotIdSet = new Set();
        listEl.replaceChildren();
        if (emptyHint) emptyHint.classList.remove('hidden');
        updateMobileSheetSummary();
        return;
      }
      if (emptyHint) emptyHint.classList.add('hidden');

      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const preferApple = getNavProvider() === 'apple';
      const sortedIds = orderedSpots.map(s => s.id).sort();
      const currentSpotIdSetSig = sortedIds.join('|');
      const currentContentSignature = sortedIds.map((id) => {
        const s = state.spots.find(x => x.id === id);
        if (!s) return id;
        return `${s.id}|${s.name || ''}|${s.category || ''}|${s.note || ''}|${s.rating || ''}|${s.priceLevel || ''}|${s.address || ''}|${s.coords || ''}|${(s.comments || []).length}|${s.weeklyHours ? Object.values(s.weeklyHours).join(',') : ''}`;
      }).join('||') + `::${state.plannedDate || ''}::${preferApple ? 'a' : 'g'}`;

      const modeShortMap = { transit: '大眾運輸', walking: '步行', driving: '開車' };
      const activeModeShort = modeShortMap[state.travelMode] || '大眾運輸';

      const existingRowMap = new Map();
      listEl.querySelectorAll(':scope > [data-spot-id]').forEach((rowEl) => {
        const id = rowEl.getAttribute('data-spot-id');
        if (id) existingRowMap.set(id, rowEl);
      });

      const canReuseDomInPlace =
        currentSpotIdSetSig === lastSpotListSignature &&
        currentContentSignature === lastSpotContentSignature &&
        existingRowMap.size === orderedSpots.length;

      // 輔助：維護候選區輕量分隔標頭
      const syncCandidateDivider = () => {
        let dividerEl = document.getElementById('candidateSectionDivider');
        if (candidateSpots.length === 0) {
          if (dividerEl && dividerEl.parentNode) dividerEl.remove();
          return null;
        }
        if (!dividerEl) {
          dividerEl = document.createElement('div');
          dividerEl.id = 'candidateSectionDivider';
          dividerEl.setAttribute('data-candidate-divider', 'true');
        }
        dividerEl.className = `rb-candidate-divider${includedSpots.length === 0 ? ' is-first-section' : ''}`;
        dividerEl.textContent = candidateDividerText(candidateSpots.length);
        return dividerEl;
      };

      // 原地修補＋原地重排模式（絕不銷毀既有卡片 DOM，100% 保留 WAAPI 開關與 GPU FLIP 滑動重排）
      if (canReuseDomInPlace) {
        const flipCapture = pendingFlipReorder && pendingFlipReorder.spotRects && pendingFlipReorder.spotRects.size > 0
          ? pendingFlipReorder
          : null;
        const prevOrderIds = [];
        listEl.querySelectorAll(':scope > [data-spot-id]').forEach((row) => {
          const rid = row.getAttribute('data-spot-id');
          if (rid) prevOrderIds.push(`${rid}:${row.getAttribute('data-spot-section') || ''}`);
        });
        const nextOrderIds = orderedSpots.map((s) => `${s.id}:${s.checked ? 'included' : 'candidate'}`);
        const orderChanged = Boolean(flipCapture)
          || prevOrderIds.length !== nextOrderIds.length
          || prevOrderIds.some((v, idx) => v !== nextOrderIds[idx]);

        const firstTopMap = new Map();
        if (orderChanged) {
          if (flipCapture) {
            flipCapture.spotRects.forEach((rect, id) => firstTopMap.set(id, rect.top));
          } else {
            existingRowMap.forEach((rowEl, id) => firstTopMap.set(id, rowEl.getBoundingClientRect().top));
          }
        }
        const flipMovedId = flipCapture ? flipCapture.movedSpotId : null;
        const flipDirection = flipCapture ? flipCapture.direction : 0;

        const includedCount = includedSpots.length;
        const candidateCount = candidateSpots.length;
        let incIdx = 0;
        let candIdx = 0;

        // 依 getOrderedSpots() 順序原地修補每張卡片屬性並重新掛載至對應分區
        const dividerEl = syncCandidateDivider();
        let dividerInserted = false;

        orderedSpots.forEach((spot) => {
          const rowEl = existingRowMap.get(spot.id);
          if (!rowEl) return;
          const isIncluded = Boolean(spot.checked);
          const isSelected = spot.id === state.selectedId;
          const voteInfo = getSpotVoteInfo(spot);

          let curIncIdx = -1;
          let curCandIdx = -1;
          if (isIncluded) {
            curIncIdx = incIdx++;
          } else {
            if (!dividerInserted && dividerEl) {
              if (orderChanged) {
                listEl.appendChild(dividerEl);
              } else if (dividerEl.nextElementSibling !== rowEl) {
                listEl.insertBefore(dividerEl, rowEl);
              }
              dividerInserted = true;
            }
            curCandIdx = candIdx++;
          }

          rowEl.classList.toggle('rb-spot-row-candidate', !isIncluded);
          rowEl.classList.toggle('is-last-candidate', !isIncluded && curCandIdx === candidateCount - 1);
          rowEl.setAttribute('data-spot-section', isIncluded ? 'included' : 'candidate');

          const cardEl = rowEl.querySelector('.rb-spot-card');
          if (cardEl) {
            cardEl.classList.toggle('is-selected', isSelected);
            cardEl.classList.toggle('is-candidate', !isIncluded);
          }

          const badgeEl = rowEl.querySelector('[data-spot-order-badge]');
          if (badgeEl) {
            badgeEl.textContent = isIncluded ? `#${curIncIdx + 1}` : '候選';
            badgeEl.className = `inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none ${
              isIncluded
                ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                : (isSelected ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]' : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]')
            }`;
          }

          const cbWrap = rowEl.querySelector('.rb-checkbox-wrap');
          const cbInput = rowEl.querySelector('input.rb-spot-checkbox');
          if (cbInput) cbInput.checked = isIncluded;
          if (cbWrap) cbWrap.classList.toggle('is-checked', isIncluded);

          const dragGrip = rowEl.querySelector('[data-drag-grip]');
          if (dragGrip) {
            dragGrip.classList.toggle('hidden', !(isIncluded && includedCount >= 2));
          }

          const voteBtn = rowEl.querySelector('[data-card-vote-btn]');
          if (voteBtn) {
            const hasAnyVote = voteInfo.count > 0;
            const isMutual = voteInfo.count >= 2;
            voteBtn.classList.toggle('rb-vote-pill-liked', voteInfo.hasVoted || isMutual);
            voteBtn.classList.toggle('rb-vote-pill-idle', !voteInfo.hasVoted && !isMutual);
            voteBtn.setAttribute('aria-pressed', voteInfo.hasVoted ? 'true' : 'false');
            voteBtn.title = voteInfo.voterNames.length > 0
              ? `已投票：${voteInfo.voterNames.join('、')}`
              : '點擊投下想去票';
            const heartSvg = voteBtn.querySelector('.rb-toggle-svg');
            const heartPath = voteBtn.querySelector('.rb-heart-path');
            if (heartSvg) {
              heartSvg.classList.toggle('text-[var(--accent-primary)]', hasAnyVote);
              heartSvg.classList.toggle('text-[var(--ink-secondary)]', !hasAnyVote);
            }
            if (heartPath) {
              heartPath.setAttribute('fill', hasAnyVote ? 'currentColor' : 'none');
            }
            const namesSpan = voteBtn.querySelector('[data-card-vote-names]');
            if (namesSpan) {
              const nextVoteHtml = renderCardVoteLabelHtml(voteInfo);
              if (namesSpan.dataset.voteHtml !== nextVoteHtml) {
                namesSpan.innerHTML = nextVoteHtml;
                namesSpan.dataset.voteHtml = nextVoteHtml;
              }
              namesSpan.classList.remove('hidden');
            }
          }

          // 固定 44px 站間銜接槽：僅於已納入路線之相鄰兩卡間顯示；候選區與最後一站隱藏
          const showSlot = isIncluded && curIncIdx < includedCount - 1;
          const slotEl = rowEl.querySelector('.route-connector-slot');
          if (slotEl) {
            slotEl.classList.toggle('hidden', !showSlot);
            const payload = showSlot
              ? buildConnectorLegPayload(spot, nextCheckedSpotById, activeModeShort)
              : emptyLegPayload();
            const pillBtn = slotEl.querySelector('.connector-pill');
            const pillInner = slotEl.querySelector('.connector-pill-inner');
            const wasActive = slotEl.classList.contains('is-active');
            if (payload.active) {
              if (pillBtn) {
                pillBtn.setAttribute('data-leg-from', payload.fromId);
                pillBtn.setAttribute('data-leg-to', payload.toId);
                pillBtn.tabIndex = 0;
                pillBtn.setAttribute('aria-hidden', 'false');
              }
              if (pillInner) {
                const prevSig = pillInner.dataset.legSig || '';
                if (prevSig !== payload.sig) {
                  const shouldAnimateLeg = wasActive && prevSig && !prefersReducedMotion() && !document.hidden && typeof pillInner.animate === 'function';
                  const dir = lastTravelModeDirection || 1;
                  const staggerMs = Math.min(Math.max(0, curIncIdx) * 28, 120);
                  const oldW = pillBtn ? pillBtn.offsetWidth : 0;
                  if (pillBtn) {
                    pillBtn.querySelectorAll('.rb-leg-ghost').forEach((g) => g.remove());
                    if (typeof pillBtn.getAnimations === 'function') {
                      pillBtn.getAnimations().forEach((a) => a.cancel());
                    }
                  }
                  if (typeof pillInner.getAnimations === 'function') {
                    pillInner.getAnimations().forEach((a) => a.cancel());
                  }

                  let ghost = null;
                  if (shouldAnimateLeg && pillBtn) {
                    ghost = document.createElement('span');
                    ghost.className = 'rb-leg-ghost';
                    ghost.setAttribute('aria-hidden', 'true');
                    ghost.innerHTML = pillInner.innerHTML;
                    pillBtn.appendChild(ghost);
                  }

                  pillInner.innerHTML = payload.html;
                  pillInner.dataset.legSig = payload.sig;

                  if (shouldAnimateLeg) {
                    const newW = pillBtn ? pillBtn.offsetWidth : 0;
                    if (ghost) {
                      const gAnim = ghost.animate([
                        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                        { opacity: 0, transform: `translate3d(0, ${-dir * 10}px, 0)` }
                      ], {
                        duration: 160,
                        delay: staggerMs,
                        easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
                        fill: 'forwards'
                      });
                      const dropGhost = () => { if (ghost.isConnected) ghost.remove(); };
                      gAnim.onfinish = dropGhost;
                      gAnim.oncancel = dropGhost;
                    }
                    pillInner.animate([
                      { opacity: 0, transform: `translate3d(0, ${dir * 11}px, 0) scale(0.95)` },
                      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
                    ], {
                      duration: 260,
                      delay: staggerMs,
                      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      fill: 'backwards'
                    });
                    if (pillBtn && oldW > 0 && newW > 0 && Math.abs(newW - oldW) > 1 && typeof pillBtn.animate === 'function') {
                      pillBtn.animate([
                        { width: `${oldW}px` },
                        { width: `${newW}px` }
                      ], {
                        duration: 260,
                        delay: staggerMs,
                        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                        fill: 'backwards'
                      });
                    }
                  }
                }
              }
              slotEl.classList.add('is-active');
            } else {
              slotEl.classList.remove('is-active');
              if (pillBtn) {
                pillBtn.tabIndex = -1;
                pillBtn.setAttribute('aria-hidden', 'true');
              }
            }
          }

          if (orderChanged) listEl.appendChild(rowEl);
        });

        // 僅在順序或分區實際變動時執行 GPU WAAPI FLIP（非排序更新 0 次 getBoundingClientRect、0 次 DOM 搬移）
        if (orderChanged) {
          runFlipTransition(existingRowMap, firstTopMap, {
            primaryId: flipMovedId,
            direction: flipDirection
          });
        }
        pendingFlipReorder = null;
        updateMobileSheetSummary();
        return;
      }

      const isInitialListRender = lastRenderedSpotIdSet.size === 0;
      const prevSpotIds = lastRenderedSpotIdSet;
      const isFlipReorder = Boolean(pendingFlipReorder && pendingFlipReorder.spotRects && pendingFlipReorder.spotRects.size > 0);
      lastSpotListSignature = currentSpotIdSetSig;
      lastSpotContentSignature = currentContentSignature;
      lastRenderedSpotIdSet = new Set(orderedSpots.map(s => s.id));

      const includedCount = includedSpots.length;
      const candidateCount = candidateSpots.length;
      let incCounter = 0;
      let candCounter = 0;
      let dividerEmitted = false;

      listEl.innerHTML = orderedSpots.map((spot, displayIdx) => {
        const metaFresh = isSpotMetaFresh(spot);
        if (!parseCoordPair(spot.coords)) {
          geocodeSpotInBackground(spot);
        } else if (!spot.address && !metaFresh) {
          enrichSpotAddressFromCoordsInBackground(spot);
        }
        const dayHours = getSpotHoursForPlannedDate(spot);
        const needsStoreMeta = !spot.address || (!spot.rating && !spot.phone && !spot.priceLevel);
        if (!metaFresh && (!dayHours || getCoordTrustRank(spot.coordSource) < 4 || needsStoreMeta)) {
          fetchOpeningHoursInBackground(spot);
        }

        const isIncluded = Boolean(spot.checked);
        const isSelected = spot.id === state.selectedId;
        const curIncIdx = isIncluded ? incCounter++ : -1;
        const curCandIdx = !isIncluded ? candCounter++ : -1;
        let dividerHtml = '';
        if (!isIncluded && !dividerEmitted) {
          dividerEmitted = true;
          dividerHtml = `<div id="candidateSectionDivider" data-candidate-divider="true" class="rb-candidate-divider${includedCount === 0 ? ' is-first-section' : ''}">${candidateDividerText(candidateCount)}</div>`;
        }

        const voteInfo = getSpotVoteInfo(spot);
        const voteTooltip = voteInfo.voterNames.length > 0
          ? `已投票：${voteInfo.voterNames.join('、')}`
          : '點擊投下想去票';
        const isLoadingHours = !dayHours && hoursFetchingInFlight.has(spot.id);

        const row1Parts = [];
        const formattedHours = formatSpotHoursDisplay(dayHours);
        if (dayHours) {
          if (formattedHours.isClosed) {
            row1Parts.push(`<span class="inline-flex items-center gap-1.5 text-red-600 font-semibold"><span class="rb-hours-dot is-closed" aria-hidden="true"></span><span>${escapeHtml(toTraditionalTW(formattedHours.text))}</span></span>`);
          } else {
            row1Parts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l3)] font-medium"><span class="rb-hours-dot is-open" aria-hidden="true"></span><span>${escapeHtml(toTraditionalTW(formattedHours.text))}</span></span>`);
          }
        } else if (isLoadingHours) {
          row1Parts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l4)]"><span class="rb-hours-dot is-unknown" aria-hidden="true"></span><span>讀取營業時間...</span></span>`);
        } else {
          row1Parts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l4)]"><span class="rb-hours-dot is-unknown" aria-hidden="true"></span><span>未提供時段</span></span>`);
        }

        if (spot.rating) {
          row1Parts.push(`<span class="inline-flex items-center gap-0.5 font-semibold text-[var(--status-warn)]">${renderIcon('star-filled', 'w-3 h-3')}<span>${escapeHtml(spot.rating)}</span></span>`);
        }
        const compactPrice = formatPriceDisplay(spot, 'compact');
        if (compactPrice) {
          row1Parts.push(`<span class="text-[var(--ink-secondary)] font-medium">${escapeHtml(compactPrice)}</span>`);
        }
        const row2Parts = [];
        const district = extractTaiwanDistrict(toTraditionalTW(spot.address || ''));
        if (district) {
          row2Parts.push(`<span class="text-[var(--ink-secondary)]">${escapeHtml(district)}</span>`);
        }
        const commentCount = Array.isArray(spot.comments) ? spot.comments.length : 0;
        if (commentCount > 0) {
          row2Parts.push(`<span class="inline-flex items-center gap-0.5 text-[var(--ink-secondary)]">${lucideIcon('message-circle', 'w-3 h-3 shrink-0')}<span>${commentCount}</span></span>`);
        }
        // 固定雙行結構：第 1 行「營業＋星等＋價位」、第 2 行「行政區＋留言數」，徹底消除午休長時段擠斷卡片高度節奏
        const row1Html = `<div class="rb-card-meta">${row1Parts.map((part) => `<span class="rb-meta-item">${part}</span>`).join('')}</div>`;
        const row2Html = row2Parts.length > 0
          ? `<div class="rb-card-meta mt-0.5">${row2Parts.map((part) => `<span class="rb-meta-item">${part}</span>`).join('')}</div>`
          : '';
        const inlineMetaHtml = `${row1Html}${row2Html}`;
        const cleanCategoryText = normalizeSpotCategoryLabel(stripUiEmoji(spot.category || '景點玩樂'));

        // 固定 44px 站間銜接槽（常駐於 DOM 方便原地切換，僅於已納入路線之非最後一站顯示）
        const showSlot = isIncluded && curIncIdx < includedCount - 1;
        const legPayload = showSlot
          ? buildConnectorLegPayload(spot, nextCheckedSpotById, activeModeShort)
          : emptyLegPayload();
        const connectorSlotHtml = `
          <div class="route-connector-slot ${legPayload.active ? 'is-active' : ''} ${showSlot ? '' : 'hidden'}" data-connector-after="${spot.id}">
            <span class="connector-line" aria-hidden="true"></span>
            <button type="button" onclick="handleConnectorPillClick(this)"
              data-leg-from="${legPayload.fromId}" data-leg-to="${legPayload.toId}"
              tabindex="${legPayload.active ? '0' : '-1'}"
              aria-hidden="${legPayload.active ? 'false' : 'true'}"
              title="點擊開啟地圖查看此段路線"
              class="connector-pill rb-btn rb-leg-pill lg-btn-light-subtle">
              <span class="connector-pill-inner" data-leg-sig="${escapeHtml(legPayload.sig)}">${legPayload.html}</span>
            </button>
          </div>
        `;

        const isNewlyAddedCard = !isFlipReorder && (isInitialListRender || !prevSpotIds.has(spot.id));
        const enterCls = isNewlyAddedCard ? 'rb-card-enter' : '';
        const staggerIdx = isInitialListRender ? Math.min(displayIdx, 6) : 0;
        const rowCandidateCls = !isIncluded
          ? `rb-spot-row-candidate${curCandIdx === candidateCount - 1 ? ' is-last-candidate' : ''}`
          : '';
        return `${dividerHtml}
          <div data-spot-id="${spot.id}" data-spot-section="${isIncluded ? 'included' : 'candidate'}" class="flex flex-col ${rowCandidateCls} ${enterCls}" style="--stagger-index:${staggerIdx}">
            <div onclick="handleSpotCardTap('${spot.id}')"
              class="rb-spot-card rb-spotlight group cursor-pointer ${isSelected ? 'is-selected' : ''} ${!isIncluded ? 'is-candidate' : ''}">
              <div class="rb-card-top-row flex items-start gap-2.5">
                <span class="rb-card-fold-hide rb-checkbox-wrap mt-[2px] ${isIncluded ? 'is-checked' : ''}" data-ripple-tone="ok"
                  onclick="event.stopPropagation(); if (!event.target.classList.contains('rb-spot-checkbox')) { const inp = this.querySelector('input.rb-spot-checkbox'); if (inp) inp.checked = !inp.checked; toggleSpotCheck('${spot.id}'); }">
                  <span class="rb-toggle-ripple" aria-hidden="true"></span>
                  <input type="checkbox" ${isIncluded ? 'checked' : ''}
                    onclick="event.stopPropagation(); toggleSpotCheck('${spot.id}')"
                    aria-label="勾選納入「${escapeHtml(spot.name)}」至行程路線"
                    title="勾選納入多點串聯路線"
                    class="rb-spot-checkbox" />
                  <svg class="rb-cb-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path class="rb-check-tick" d="m6.5 12.4 3.6 3.6 7.4-7.8" />
                  </svg>
                </span>

                <div class="flex-1 min-w-0">
                  <div class="rb-card-title-stack">
                    <div class="rb-card-eyebrow">
                      <span data-spot-order-badge class="inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none ${
                        isIncluded || isSelected
                          ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
                      }">${isIncluded ? `#${curIncIdx + 1}` : '候選'}</span>
                      <span class="rb-card-fold-hide rb-card-cat-chip px-2 py-0.5 text-[10.5px] font-semibold shrink-0 leading-tight">
                        ${escapeHtml(cleanCategoryText)}
                      </span>
                    </div>
                    <h3 class="rb-card-title mt-1.5 text-[15.5px]" title="${escapeHtml(spot.name)}">
                      ${escapeHtml(smartShortSpotName(spot.name))}
                    </h3>
                  </div>

                  <div class="rb-card-fold-hide rb-card-meta-wrap mt-1.5 text-[12px] leading-snug tabular-nums">
                    ${inlineMetaHtml}
                  </div>

                  ${spot.note && spot.note.trim() !== DEFAULT_SPOT_NOTE ? `<p class="rb-card-fold-hide text-[12px] text-[var(--ink-muted)] mt-1.5 leading-relaxed line-clamp-1">${escapeHtml(spot.note)}</p>` : ''}
                </div>

                <button type="button" data-drag-grip="${spot.id}"
                  onclick="event.stopPropagation()"
                  aria-label="按住拖曳調整「${escapeHtml(spot.name)}」順序"
                  title="按住拖曳排序"
                  class="rb-drag-handle self-center ${(!isIncluded || includedCount < 2) ? 'hidden' : ''}">
                  ${renderIcon('grip', 'w-4 h-4 shrink-0 pointer-events-none')}
                </button>
              </div>

              <div class="rb-card-fold-hide flex items-center justify-between gap-2 mt-2.5 pt-2 pl-[28px] border-t border-[var(--border-hairline)]">
                <div class="flex items-center gap-1.5 min-w-0 flex-nowrap">
                  <button type="button" data-card-vote-btn onclick="event.stopPropagation(); toggleVote('${spot.id}')"
                    aria-pressed="${voteInfo.hasVoted ? 'true' : 'false'}"
                    title="${escapeHtml(voteTooltip)}"
                    class="rb-btn rb-toggle-btn h-7 px-2.5 rounded-[10px] text-[11.5px] font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
                      (voteInfo.hasVoted || voteInfo.count >= 2) ? 'rb-vote-pill-liked' : 'rb-vote-pill-idle'
                    }">
                    <span class="rb-toggle-icon-wrap" data-ripple-tone="accent">
                      <span class="rb-toggle-ripple" aria-hidden="true"></span>
                      <svg class="rb-toggle-svg w-3.5 h-3.5 shrink-0 ${voteInfo.count > 0 ? 'text-[var(--accent-primary)]' : 'text-[var(--ink-secondary)]'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path class="rb-heart-path" fill="${voteInfo.count > 0 ? 'currentColor' : 'none'}" d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
                      </svg>
                    </span>
                    <span data-card-vote-names class="inline-flex items-center whitespace-nowrap font-semibold opacity-95">${renderCardVoteLabelHtml(voteInfo)}</span>
                  </button>
                </div>

                <div class="flex items-center gap-1 flex-nowrap shrink-0">
                  <button type="button" onclick="event.stopPropagation(); openSpotActionMenu(event, '${spot.id}', 'card')"
                    aria-haspopup="menu" aria-expanded="${(spotActionMenuTargetId === spot.id && spotActionMenuSourceKind === 'card') ? 'true' : 'false'}"
                    aria-label="「${escapeHtml(spot.name)}」更多操作"
                    title="編輯或刪除此地點"
                    class="rb-btn rb-ghost-icon-btn rb-edit-only-tool w-7 h-7 cursor-pointer">
                    <svg class="lg-icon w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="1.25" fill="currentColor" /><circle cx="19" cy="12" r="1.25" fill="currentColor" /><circle cx="5" cy="12" r="1.25" fill="currentColor" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
            ${connectorSlotHtml}
          </div>
        `;
      }).join('');

      if (isFlipReorder) {
        playFlipReorder(listEl, '[data-spot-id]', 'data-spot-id', pendingFlipReorder.spotRects, pendingFlipReorder.movedSpotId, '.rb-spot-card', pendingFlipReorder.direction);
        pendingFlipReorder = null;
      }
      updateMobileSheetSummary();
    }

    // 清洗街路地址：剝除「台灣／臺灣」、郵遞區號與行首重複的縣市行政區字樣。
    // 比對一律把「臺」視為「台」（僅用於定位，字元數不變），實際保留原文用字，避免 `臺中市西區…` 因台／臺不一致重複印出
    function cleanStreetAddress(rawAddress, districtText) {
      let s = String(rawAddress || '').trim();
      if (!s) return '';
      const norm = (x) => x.replace(/臺/g, '台');
      let m = norm(s).match(/^(?:台灣)?\s*\d{3,6}\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      m = norm(s).match(/^台灣\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      m = norm(s).match(/^\d{3,6}\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      const d = norm(String(districtText || '').trim());
      if (d) {
        const nm = norm(s);
        if (nm.startsWith(d)) {
          s = s.slice(d.length);
        } else {
          // 區名單獨出現（例：地址為「台中市西區…」但 district 僅取到「西區」）
          const idx = nm.indexOf(d);
          if (idx >= 0 && idx <= 4) s = s.slice(0, idx) + s.slice(idx + d.length);
        }
      }
      s = s.replace(/^[\s,，、-]+/, '').trim();
      s = s.replace(/^[\u4e00-\u9fff]{1,4}里(?![鎮鄉市區])(?=\s*[\u4e00-\u9fff0-9]+(?:路|街|大道|段|巷|弄))/, '').trim();
      return s;
    }

    function renderStoreInfoMicroCard(spot) {
      const card = document.getElementById('storeInfoMicroCard');
      const precisionBadge = document.getElementById('microCardPrecisionBadge');
      const metaRow = document.getElementById('microCardMetaRow');
      const phoneRow = document.getElementById('microCardPhoneRow');
      const phoneLink = document.getElementById('microCardPhoneLink');
      const dialBtn = document.getElementById('microCardDialBtn');
      const addrRow = document.getElementById('microCardAddressRow');
      const addrText = document.getElementById('microCardAddressText');
      const addrDistrict = document.getElementById('microCardAddressDistrict');
      const footerRow = document.getElementById('microCardFooterRow');
      const hintText = document.getElementById('microCardHintText');
      if (!card || !metaRow || !addrRow || !addrText) return;

      const precision = getCoordPrecisionBadgeInfo(spot);
      const headerRow = document.getElementById('microCardHeaderRow');
      if (headerRow) {
        // 設計即引導：座標精準時不顯示冗餘「店家資訊 + 精準定位」裝飾列，僅在異常／定位中才顯示提醒
        setClassIfChanged(headerRow, 'hidden', precision.cls === 'rb-precision-mint');
      }
      if (precisionBadge) {
        const precKey = `${precision.cls}|${precision.text}`;
        if (precisionBadge.dataset.precKey !== precKey) {
          precisionBadge.dataset.precKey = precKey;
          precisionBadge.innerHTML = `${lucideIcon(precision.icon || 'locate-arrow', 'w-3 h-3 shrink-0')}<span>${escapeHtml(precision.text)}</span>`;
          precisionBadge.className = `px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 leading-none inline-flex items-center gap-1 ${precision.cls}`;
        }
      }

      const isFetching = hoursFetchingInFlight.has(spot.id);
      const district = extractTaiwanDistrict(spot.address || '');
      const checkedSpots = state.spots.filter(s => s.checked);
      const checkedPos = checkedSpots.findIndex(s => s.id === spot.id);
      const prevLeg = checkedPos > 0
        ? estimateLegTravel(checkedSpots[checkedPos - 1], spot, state.travelMode)
        : null;

      const hasPriceData = Boolean((spot.priceRange && String(spot.priceRange).trim()) || (spot.priceLevel !== undefined && spot.priceLevel !== null && String(spot.priceLevel).trim() !== ''));
      const priceNormalized = hasPriceData ? formatPriceDisplay(spot, 'detail') : '';

      // Apple Maps 固定指標橫帶：永遠 3 欄（星等｜價位｜動線），無資料以「—」佔位，結構與高度恆定
      const bandSpecs = {
        rating: {
          val: spot.rating ? String(spot.rating) : (isFetching ? '…' : '—'),
          sub: spot.reviewCount ? `${spot.reviewCount} 則評論` : (spot.rating ? 'Google 評分' : (isFetching ? '讀取中' : '—')),
          muted: !spot.rating
        },
        price: {
          val: priceNormalized || '—',
          sub: priceNormalized ? '每人預估' : '依現場為主',
          muted: !priceNormalized
        },
        route: (() => {
          if (!spot.checked) return { val: '候選', sub: '尚未排入', muted: true };
          if (checkedPos === 0) return { val: '第 1 站', sub: '出發起點', muted: false };
          if (prevLeg) return { val: prevLeg.timeText, sub: `距上站 ${prevLeg.distText}`, muted: false };
          return { val: `第 ${checkedPos + 1} 站`, sub: '距離待定位', muted: true };
        })()
      };
      Object.keys(bandSpecs).forEach((key) => {
        const col = metaRow.querySelector(`[data-metric-col="${key}"]`);
        if (!col) return;
        const spec = bandSpecs[key];
        const valEl = col.querySelector('[data-metric-val]');
        const subEl = col.querySelector('[data-metric-sub]');
        if (valEl && valEl.textContent !== spec.val) valEl.textContent = spec.val;
        if (subEl && subEl.textContent !== spec.sub) subEl.textContent = spec.sub;
        setClassIfChanged(col, 'is-muted', Boolean(spec.muted));
      });
      // 電話列（第 5 塊光學玻璃磚，撥打鈕柔和降級不搶佔底部黑曜主 CTA）
      const phoneCopyBtn = document.getElementById('microCardCopyPhoneBtn');
      const phoneIconWrap = document.getElementById('microCardPhoneIconWrap');
      if (phoneRow && phoneLink && dialBtn) {
        const hasPhone = Boolean(spot.phone && spot.phone.trim());
        const nextPhoneState = hasPhone ? '1' : '0';
        const phoneStateChanged = phoneRow.dataset.phoneState !== nextPhoneState;
        if (phoneStateChanged) {
          phoneRow.dataset.phoneState = nextPhoneState;
          phoneRow.classList.remove('hidden');
          phoneRow.classList.add('flex');
        }
        if (hasPhone) {
          const cleanPhone = spot.phone.trim();
          const telHref = `tel:${cleanPhone.replace(/[^\d+]/g, '')}`;
          if (phoneLink.textContent !== cleanPhone) phoneLink.textContent = cleanPhone;
          if (phoneLink.getAttribute('href') !== telHref) phoneLink.href = telHref;
          if (dialBtn.getAttribute('href') !== telHref) dialBtn.href = telHref;
          if (phoneStateChanged) {
            phoneLink.removeAttribute('aria-disabled');
            phoneLink.tabIndex = 0;
            phoneLink.className = 'block font-bold text-xs sm:text-sm text-[var(--ink-primary)] hover:text-[var(--accent-primary)] hover:underline font-mono tracking-tight truncate mt-1 tabular-nums leading-tight';
            dialBtn.removeAttribute('aria-disabled');
            dialBtn.tabIndex = 0;
            dialBtn.className = 'rb-btn rb-dial-soft-btn lg-btn-light-subtle h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1';
            if (phoneCopyBtn) {
              phoneCopyBtn.disabled = false;
              phoneCopyBtn.className = 'rb-btn lg-btn-light-subtle h-8 px-3 rounded-full text-[var(--ink-primary)] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1';
            }
            if (phoneIconWrap) {
              phoneIconWrap.className = 'rb-micro-icon-badge w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-primary)] shrink-0';
            }
          }
        } else {
          const emptyPhoneText = isFetching ? '電話讀取中...' : '未提供電話';
          if (phoneLink.textContent !== emptyPhoneText) phoneLink.textContent = emptyPhoneText;
          if (phoneStateChanged) {
            phoneLink.removeAttribute('href');
            phoneLink.setAttribute('aria-disabled', 'true');
            phoneLink.tabIndex = -1;
            phoneLink.className = 'block font-medium text-xs sm:text-sm text-[var(--ink-muted)] tracking-tight truncate mt-1 pointer-events-none leading-tight';
            dialBtn.removeAttribute('href');
            dialBtn.setAttribute('aria-disabled', 'true');
            dialBtn.tabIndex = -1;
            dialBtn.className = 'rb-btn rb-dial-soft-btn lg-btn-light-subtle h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 opacity-40 pointer-events-none';
            if (phoneCopyBtn) {
              phoneCopyBtn.disabled = true;
              phoneCopyBtn.className = 'rb-btn lg-btn-light-subtle h-8 px-3 rounded-full text-[var(--ink-muted)] text-[11px] font-semibold opacity-40 pointer-events-none inline-flex items-center gap-1';
            }
            if (phoneIconWrap) {
              phoneIconWrap.className = 'rb-micro-icon-badge is-muted w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-muted)] shrink-0';
            }
          }
        }
      }

      // 完整地址列：行政區主標題 ＋ 清洗後完整門牌街道副標（取代原本狹窄的所在區域磚）
      const rawAddrFull = String(spot.address || '').trim();
      const streetAddr = cleanStreetAddress(rawAddrFull, district);
      if (addrDistrict) {
        const dText = district || (rawAddrFull ? '所在區域' : '地址待補');
        if (addrDistrict.textContent !== dText) addrDistrict.textContent = dText;
      }
      const addrLine = streetAddr || rawAddrFull || (spot.coords ? '已標記座標，可點擊下方地圖檢視' : '尚未取得地址');
      const twAddrLine = toTraditionalTW(addrLine);
      if (addrText.textContent !== twAddrLine) addrText.textContent = twAddrLine;
      setClassIfChanged(addrText, 'opacity-60', !rawAddrFull);
      setClassIfChanged(addrRow, 'hidden', false);
      setClassIfChanged(addrRow, 'flex', true);

      // 底部資訊同步／補抓列：店家資料完整且非讀取中時整列隱藏（不顯示正常態同步文案），僅讀取中或缺漏時顯示
      // 誠實對齊：星等、電話或地址任一缺漏即視為待補，手動重整入口收進詳情頁 ⋯ 選單
      const statusDot = document.getElementById('microCardStatusDot');
      const refreshBtnLabel = document.getElementById('microCardRefreshBtnLabel');
      if (footerRow && hintText) {
        const missingFields = [];
        if (!spot.rating) missingFields.push('星等');
        if (!rawAddrFull) missingFields.push('地址');
        if (!spot.phone) missingFields.push('電話');

        if (missingFields.length === 0 && !isFetching) {
          footerRow.classList.add('hidden');
          footerRow.classList.remove('flex');
        } else {
          footerRow.classList.remove('hidden');
          footerRow.classList.add('flex');
          hintText.textContent = isFetching ? '正在補齊店家資訊…' : `部分資訊待補：${missingFields.join('、')}`;
          if (statusDot) statusDot.className = 'w-2 h-2 rounded-full bg-slate-300 shrink-0';
          if (refreshBtnLabel) refreshBtnLabel.textContent = '自動補抓';
        }
      }
    }

    function copyCurrentSpotPhone() {
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!spot || !spot.phone) {
        showStatusPill('尚未登錄電話', 1800, 'neutral');
        return;
      }
      if (copyTextToClipboard(spot.phone)) {
        triggerHaptic('tick');
        showStatusPill('已複製電話', 1600, 'success', { tag: 'copy-phone' });
      } else {
        showStatusPill('無法複製 · 請手動複製電話', 2400, 'warning');
      }
    }

    let detailSwitchExitTimer = null;
    let detailSwitchToken = 0;
    let cachedDetailAnimBody = null;
    let detailDragCancelledAnims = false;

    function getDetailAnimBodyEl() {
      if (cachedDetailAnimBody && cachedDetailAnimBody.isConnected) return cachedDetailAnimBody;
      cachedDetailAnimBody = document.getElementById('previewDetailAnimBody');
      return cachedDetailAnimBody;
    }

    function resetDetailAnimBodyStyle(el) {
      el.style.transform = 'translate3d(0, 0, 0) scale(1)';
      el.style.opacity = '1';
    }

    // 詳情即時連動微跟手（柔和水平微位移與輕縮放，零生硬垂直震動）
    function applyDetailDragDepth(dxPx, progress01, isDragging) {
      const animBody = getDetailAnimBodyEl();
      if (!animBody) return;
      if (isDragging) {
        if (detailSwitchExitTimer) {
          clearTimeout(detailSwitchExitTimer);
          detailSwitchExitTimer = null;
        }
        if (!detailDragCancelledAnims) {
          detailDragCancelledAnims = true;
          if (typeof animBody.getAnimations === 'function') {
            animBody.getAnimations().forEach(a => a.cancel());
          }
        }
        const p = Math.max(0, Math.min(1, Number(progress01) || 0));
        const scale = 1 - 0.015 * p;
        const tx = Math.max(-14, Math.min(14, (Number(dxPx) || 0) * 0.14));
        const op = 1 - 0.18 * p;
        animBody.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0) scale(${scale.toFixed(4)})`;
        animBody.style.opacity = op.toFixed(3);
      } else {
        detailDragCancelledAnims = false;
        resetDetailAnimBodyStyle(animBody);
      }
    }

    // 方向性高阻尼滑動置換：舊內容微位移 ±10px 淡出（100ms）→ 新內容反方向 ∓14px + scale(0.985)->1 高阻尼滑入定格（240ms，無彈跳、可即時中斷）
    function playDetailDepthRise(dir, onMidSwap, speedFactor) {
      const animBody = document.getElementById('previewDetailAnimBody');
      const sf = Math.max(0, Math.min(1, Number(speedFactor) || 0));
      // 內容置換任何情況（含 commitPreviewDom 丟錯）都必須讓 #previewDetailAnimBody 回到 opacity 1，絕不卡死在退場 fill: 'forwards' 的 opacity 0
      const runSwap = () => {
        if (typeof onMidSwap === 'function') onMidSwap();
      };
      const wasInExit = Boolean(detailSwitchExitTimer);
      if (detailSwitchExitTimer) {
        clearTimeout(detailSwitchExitTimer);
        detailSwitchExitTimer = null;
      }
      const token = ++detailSwitchToken;

      if (!animBody || typeof animBody.animate !== 'function' || prefersReducedMotion()) {
        try {
          runSwap();
        } finally {
          if (animBody) {
            resetDetailAnimBodyStyle(animBody);
          }
        }
        return;
      }

      const sign = dir < 0 ? -1 : 1;
      cancelTrackedAnim(animBody);

      // Batch 7：同幀原地 DOM 補丁 ＋ 同向短距滑移淡入（移除 100ms 退場延遲，支援快速連點即時中斷）
      try {
        runSwap();
      } finally {
        if (token === detailSwitchToken) {
          resetDetailAnimBodyStyle(animBody);
          const dur = Math.round(240 - 95 * sf);
          const dist = Math.round(18 + 6 * sf);
          runTrackedAnim(
            animBody,
            [
              { transform: `translate3d(${sign * dist}px, 0, 0)`, opacity: 0.18 },
              { transform: 'translate3d(0, 0, 0)', opacity: 1 }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        } else {
          resetDetailAnimBodyStyle(animBody);
        }
      }
    }

    let pendingOffscreenDetailIdleUnsub = null;
    let pendingOffscreenDetailTimer = null;
    let pendingOffscreenDetailSpotId = null;
    function cancelPendingOffscreenDetail() {
      if (typeof pendingOffscreenDetailIdleUnsub === 'function') {
        pendingOffscreenDetailIdleUnsub();
        pendingOffscreenDetailIdleUnsub = null;
      }
      if (pendingOffscreenDetailTimer) {
        clearTimeout(pendingOffscreenDetailTimer);
        pendingOffscreenDetailTimer = null;
      }
      pendingOffscreenDetailSpotId = null;
    }

    function renderPreview(options) {
      const opts = options || {};
      cancelPendingOffscreenDetail();
      const emptyEl = document.getElementById('previewEmpty');
      const contentEl = document.getElementById('previewContent');
      const mobileDetailEmptyEl = document.getElementById('mobileDetailEmptyPlaceholder');
      const detailScrollEl = document.getElementById('spotDetailContent');
      const spot = state.spots.find(s => s.id === state.selectedId) || state.spots[0] || null;

      if (!spot) {
        lastRenderedDetailSpotId = null;
        if (detailCarousel) detailCarousel.sync([], null, false);
        if (emptyEl) {
          emptyEl.classList.remove('hidden');
          emptyEl.classList.add('flex');
        }
        if (contentEl) contentEl.classList.add('hidden');
        if (mobileDetailEmptyEl) mobileDetailEmptyEl.classList.remove('hidden');
        if (detailScrollEl && isMobileSheetViewport()) detailScrollEl.classList.add('hidden');
        if (isMobileSheetViewport()) {
          if (getMobileExpandedPane() === 'detail') setMobileExpandedPane('list', true);
          renderInteractiveMap();
        }
        return;
      }

      if (state.selectedId !== spot.id) {
        state.selectedId = spot.id;
        previewWeeklyDrawerOpen = false;
      }

      if (emptyEl) {
        setClassIfChanged(emptyEl, 'hidden', true);
        setClassIfChanged(emptyEl, 'flex', false);
      }
      if (contentEl) setClassIfChanged(contentEl, 'hidden', false);
      if (mobileDetailEmptyEl) setClassIfChanged(mobileDetailEmptyEl, 'hidden', true);
      if (detailScrollEl) setClassIfChanged(detailScrollEl, 'hidden', false);

      const spotIndex = state.spots.findIndex(s => s.id === spot.id);
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const spotChanged = lastRenderedDetailSpotId !== null && lastRenderedDetailSpotId !== spot.id;
      lastRenderedDetailSpotId = spot.id;
      if (spotChanged && spotActionMenuSourceKind === 'detail' && spotActionMenuTargetId !== spot.id) {
        closeSpotActionMenu({ instant: true });
      }

      const shouldSmoothRail = opts.smoothRail !== undefined ? Boolean(opts.smoothRail) : Boolean(spotChanged);
      if (!opts.skipCarouselSync && detailCarousel && !opts.deferOffscreenDetail) {
        detailCarousel.sync(getOrderedSpots(), spot.id, shouldSmoothRail);
      }

      const detailAnimBody = document.getElementById('previewDetailAnimBody');
      const shouldAnimateSwap = Boolean(
        detailAnimBody
        && opts.animateContent !== false
        && (opts.animateContent || spotChanged)
      );

      const commitPreviewDom = () => {
      // 原地修補「想去」與「已納入」雙開關按鈕狀態（絕不重寫 innerHTML，確保 WAAPI 動畫完整播放不被中斷）
      const voteBtn = document.getElementById('menuVoteBtn');
      const voteSvg = document.getElementById('menuVoteSvg');
      const voteHeartPath = document.getElementById('menuVoteHeartPath');
      const voteLabel = document.getElementById('menuVoteLabel');
      const voteVotersInline = document.getElementById('menuVoteVotersInline');
      const voteInfo = getSpotVoteInfo(spot);
      if (voteBtn) {
        const iVoted = Boolean(voteInfo.hasVoted);
        const hasAnyVote = voteInfo.count > 0;
        const isMutual = voteInfo.count >= 2;
        const partnerOnly = hasAnyVote && !iVoted;
        const chips = voteInfo.voterChips || [];
        setClassIfChanged(voteBtn, 'rb-vote-pill-liked', iVoted);
        setClassIfChanged(voteBtn, 'is-tinted-coral', iVoted);
        setClassIfChanged(voteBtn, 'lg-btn-tint-coral', iVoted);
        setClassIfChanged(voteBtn, 'is-partner-voted', partnerOnly);
        setClassIfChanged(voteBtn, 'rb-toggle-off', !hasAnyVote);
        const nextVotePressed = iVoted ? 'true' : 'false';
        if (voteBtn.getAttribute('aria-pressed') !== nextVotePressed) {
          voteBtn.setAttribute('aria-pressed', nextVotePressed);
        }
        const nextVoteTitle = voteInfo.voterNames.length > 0
          ? `已投票成員：${voteInfo.voterNames.join('、')}`
          : '點擊投下想去票';
        if (voteBtn.title !== nextVoteTitle) voteBtn.title = nextVoteTitle;
        if (voteSvg) {
          setClassIfChanged(voteSvg, 'text-[var(--accent-primary)]', hasAnyVote);
          setClassIfChanged(voteSvg, 'text-[var(--ink-secondary)]', !hasAnyVote);
        }
        if (voteHeartPath) {
          const nextHeartFill = iVoted ? 'currentColor' : 'none';
          if (voteHeartPath.getAttribute('fill') !== nextHeartFill) {
            voteHeartPath.setAttribute('fill', nextHeartFill);
          }
        }
        if (voteLabel) {
          const targetVoteText = iVoted ? '已想去' : '想去';
          if (voteLabel.textContent !== targetVoteText) voteLabel.textContent = targetVoteText;
        }
        if (voteVotersInline) {
          const nextVoterKey = chips.length === 0
            ? ''
            : (chips.length === 1 ? `1:${chips[0].name}:${chips[0].colorHex}` : `${chips.length}:both:${chips.slice(0, 2).map((c) => c.colorHex).join(',')}`);
          if (voteVotersInline.dataset.voterKey !== nextVoterKey) {
            const sameSpotAsLast = voteVotersInline.dataset.spotId === spot.id;
            const prevCount = Number(voteVotersInline.dataset.chipCount || 0);
            let chipEl = voteVotersInline.querySelector(':scope > .rb-voter-chip');
            if (!chipEl) {
              chipEl = document.createElement('span');
              chipEl.className = 'rb-voter-chip whitespace-nowrap';
              const d1 = document.createElement('span');
              d1.className = 'rb-voter-chip-dot';
              d1.setAttribute('aria-hidden', 'true');
              const d2 = document.createElement('span');
              d2.className = 'rb-voter-chip-dot';
              d2.setAttribute('aria-hidden', 'true');
              const txt = document.createElement('span');
              chipEl.appendChild(d1);
              chipEl.appendChild(d2);
              chipEl.appendChild(txt);
              voteVotersInline.replaceChildren(chipEl);
            }
            const [dot1, dot2, txtSpan] = chipEl.children;
            if (chips.length === 1) {
              const c = chips[0];
              chipEl.hidden = false;
              chipEl.className = 'rb-voter-chip whitespace-nowrap opacity-90';
              dot1.hidden = false;
              dot1.style.background = c.colorHex;
              dot2.hidden = true;
              txtSpan.className = 'rb-card-voter-name';
              if (txtSpan.textContent !== c.name) txtSpan.textContent = c.name;
            } else if (chips.length >= 2) {
              chipEl.hidden = false;
              chipEl.className = 'rb-voter-chip whitespace-nowrap opacity-95';
              dot1.hidden = false;
              dot1.style.background = chips[0].colorHex;
              dot2.hidden = false;
              dot2.style.background = chips[1].colorHex;
              txtSpan.className = '';
              if (txtSpan.textContent !== '雙方') txtSpan.textContent = '雙方';
            } else {
              chipEl.hidden = true;
            }
            voteVotersInline.dataset.voterKey = nextVoterKey;
            voteVotersInline.dataset.chipCount = String(chips.length);
            if (sameSpotAsLast && chips.length !== prevCount) {
              animateVoteCountOdometer(voteVotersInline, chips.length - prevCount);
            }
          }
          voteVotersInline.dataset.spotId = spot.id;
        }
      }

      const checkBtn = document.getElementById('menuCheckBtn');
      const checkSvg = document.getElementById('menuCheckSvg');
      const checkCircle = document.getElementById('menuCheckCircle');
      const checkTick = document.getElementById('menuCheckTick');
      const checkLabel = document.getElementById('menuCheckLabel');
      if (checkBtn) {
        setClassIfChanged(checkBtn, 'rb-check-pill-active', Boolean(spot.checked));
        setClassIfChanged(checkBtn, 'is-tinted-emerald', Boolean(spot.checked));
        setClassIfChanged(checkBtn, 'lg-btn-tint-emerald', Boolean(spot.checked));
        setClassIfChanged(checkBtn, 'rb-toggle-off', !spot.checked);
        if (spot.checked) setClassIfChanged(checkBtn, 'is-mutual-nudge', false);
        const nextCheckPressed = spot.checked ? 'true' : 'false';
        if (checkBtn.getAttribute('aria-pressed') !== nextCheckPressed) {
          checkBtn.setAttribute('aria-pressed', nextCheckPressed);
        }
        if (checkSvg) {
          setClassIfChanged(checkSvg, 'text-[var(--status-ok)]', Boolean(spot.checked));
          setClassIfChanged(checkSvg, 'text-[var(--ink-secondary)]', !spot.checked);
        }
        if (checkCircle) {
          const nextCircleFill = spot.checked ? 'currentColor' : 'none';
          const nextCircleStroke = spot.checked ? 'none' : 'currentColor';
          if (checkCircle.getAttribute('fill') !== nextCircleFill) checkCircle.setAttribute('fill', nextCircleFill);
          if (checkCircle.getAttribute('stroke') !== nextCircleStroke) checkCircle.setAttribute('stroke', nextCircleStroke);
        }
        if (checkTick) {
          const nextTickOpacity = spot.checked ? '1' : '0';
          if (checkTick.getAttribute('opacity') !== nextTickOpacity) checkTick.setAttribute('opacity', nextTickOpacity);
        }
        if (checkLabel) {
          const nextCheckText = spot.checked ? '已排入' : '排入路線';
          if (checkLabel.textContent !== nextCheckText) checkLabel.textContent = nextCheckText;
        }
      }

      syncDetailPrimaryMapLink(spot);
      const catEl = document.getElementById('previewCategory');
      const hoursEl = document.getElementById('previewOpeningHours');
      const noteEl = document.getElementById('previewNote');

      if (catEl) {
        const cleanCat = normalizeSpotCategoryLabel(stripUiEmoji(spot.category || '景點玩樂'));
        if (catEl.dataset.catKey !== cleanCat) {
          catEl.dataset.catKey = cleanCat;
          const labelSpan = catEl.querySelector(':scope > span');
          if (!labelSpan) {
            catEl.className = 'rb-tint-category px-2.5 py-1 text-[11px] sm:text-xs font-semibold leading-none inline-flex items-center gap-1';
            catEl.innerHTML = `${lucideIcon('tag', 'w-3 h-3 shrink-0 text-[var(--accent-primary)]')}<span>${escapeHtml(cleanCat)}</span>`;
          } else if (labelSpan.textContent !== cleanCat) {
            labelSpan.textContent = cleanCat;
          }
        }
      }
      if (noteEl) {
        const cleanNote = String(spot.note || '').trim();
        if (cleanNote && cleanNote !== DEFAULT_SPOT_NOTE) {
          if (noteEl.textContent !== cleanNote) noteEl.textContent = cleanNote;
          setClassIfChanged(noteEl, 'hidden', false);
        } else {
          if (noteEl.textContent !== '') noteEl.textContent = '';
          setClassIfChanged(noteEl, 'hidden', true);
        }
      }
      const metaNoteGroup = document.getElementById('previewMetaNoteGroup');
      if (metaNoteGroup) {
        const hasVisibleNote = noteEl && !noteEl.classList.contains('hidden');
        setClassIfChanged(metaNoteGroup, 'hidden', !hasVisibleNote);
      }

      const hasWeekly = spot.weeklyHours && hasWeeklyHoursData(spot.weeklyHours);
      if (hoursEl) {
        const dayHours = getSpotHoursForPlannedDate(spot);
        const formattedHours = formatSpotHoursDisplay(dayHours);
        const isFetchingHours = !dayHours && hoursFetchingInFlight.has(spot.id);
        const renderKey = `${dayHours ? `${formattedHours.text}|${formattedHours.isClosed ? 1 : 0}` : (isFetchingHours ? 'loading' : 'none')}|${hasWeekly ? 1 : 0}`;
        if (hoursEl.dataset.hoursRenderKey !== renderKey) {
          hoursEl.dataset.hoursRenderKey = renderKey;
          const caretSvg = hasWeekly
            ? lucideIcon('chevron-down', 'rb-caret w-3 h-3 shrink-0 opacity-75')
            : '';
          if (dayHours) {
            const isMiddayBreak = !formattedHours.isClosed && (String(formattedHours.text || '').match(/\d{1,2}:\d{2}\s*[-–—~～]\s*\d{1,2}:\d{2}/g) || []).length >= 2;
            if (formattedHours.isClosed) {
              hoursEl.innerHTML = `${lucideIcon('alert-triangle', 'w-3.5 h-3.5 shrink-0')}<span class="rb-hours-text-fade">${escapeHtml(formattedHours.text)}</span>${caretSvg}`;
              hoursEl.className = 'rb-btn rb-tint-coral px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap tabular-nums';
            } else if (isMiddayBreak) {
              hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0')}<span class="rb-hours-text-fade">${escapeHtml(formattedHours.text)}</span>${caretSvg}`;
              hoursEl.className = 'rb-btn rb-tint-amber px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap tabular-nums';
            } else {
              hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0 text-[var(--status-ok-dot)]')}<span class="rb-hours-text-fade">${escapeHtml(formattedHours.text)}</span>${caretSvg}`;
              hoursEl.className = 'rb-btn rb-tint-hours-open px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap tabular-nums';
            }
          } else if (isFetchingHours) {
            hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0 text-[var(--ink-l3)]')}<span class="rb-hours-text-fade">營業時間讀取中...</span>`;
            hoursEl.className = 'rb-btn rb-skeleton px-2.5 py-1 rounded-full text-latte border border-roseTea/20 text-xs font-medium cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap';
          } else {
            hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0 text-[var(--ink-l3)]')}<span class="rb-hours-text-fade">未提供時段</span>`;
            hoursEl.className = 'rb-btn rb-btn-secondary px-2.5 py-1 rounded-full text-[var(--ink-l3)] text-xs font-medium cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap';
          }
        }
        const nextExpanded = previewWeeklyDrawerOpen && hasWeekly ? 'true' : 'false';
        if (hoursEl.getAttribute('aria-expanded') !== nextExpanded) {
          hoursEl.setAttribute('aria-expanded', nextExpanded);
        }
        if (hoursEl.getAttribute('aria-controls') !== 'previewWeeklyHoursDrawer') {
          hoursEl.setAttribute('aria-controls', 'previewWeeklyHoursDrawer');
        }
      }

      renderPreviewWeeklyDrawer(spot);
      renderStoreInfoMicroCard(spot);

      const commitCommentsDom = () => {
        const comments = Array.isArray(spot.comments) ? spot.comments : [];
        const commentCountBadge = document.getElementById('commentCountBadge');
        const commentList = document.getElementById('commentList');
        const partnerRoleId = getActiveRoleId() === 'p1' ? 'p2' : 'p1';
        const rawPartnerName = String(getRoleObj(partnerRoleId).name || '').trim();
        const hasCustomPartnerName = Boolean(rawPartnerName) && !/^(我|另一半|旅伴|成員[12]|P[12])$/i.test(rawPartnerName);
        const commentInputEl = document.getElementById('commentInput');
        if (commentInputEl) {
          const nextPh = hasCustomPartnerName
            ? `留言給 ${rawPartnerName}（訂位、公休或必點...）`
            : '新增備註或留言（訂位、公休或必點...）';
          if (commentInputEl.placeholder !== nextPh) commentInputEl.placeholder = nextPh;
        }
        if (commentCountBadge) {
          const nextBadgeText = `${comments.length} 則留言`;
          if (commentCountBadge.textContent !== nextBadgeText) commentCountBadge.textContent = nextBadgeText;
        }
        if (commentList) {
          const sameSpotAsLast = lastRenderedCommentMeta.spotId === spot.id;
          const prevCommentCount = sameSpotAsLast ? lastRenderedCommentMeta.count : 0;
          lastRenderedCommentMeta = { spotId: spot.id, count: comments.length };

          if (comments.length === 0) {
            if (commentList.dataset.commentRenderKey !== 'empty') {
              commentList.dataset.commentRenderKey = 'empty';
              commentList.innerHTML = `<div class="rb-comment-empty-trough py-6 px-4 text-center">尚無留言，可記下訂位資訊、想點品項或提醒</div>`;
            }
          } else {
            const lastC = comments[comments.length - 1];
            const commentKey = `${spot.id}|${comments.length}|${(lastC && lastC.time) || ''}|${(lastC && lastC.text) || ''}`;
            if (commentList.dataset.commentRenderKey !== commentKey) {
              commentList.dataset.commentRenderKey = commentKey;
              commentList.innerHTML = comments.map((c, cIdx) => {
                const isMine = c.author === state.nickname;
                const isNewlyAppended = sameSpotAsLast && cIdx >= prevCommentCount;
                return `
                  <div ${isNewlyAppended ? 'data-comment-new="1"' : ''} class="flex flex-col ${isMine ? 'items-end' : 'items-start'}">
                    <div class="max-w-[85%] rounded-2xl px-3.5 py-2 ${
                      isMine
                        ? 'bg-[var(--accent-primary)] text-white rounded-br-sm'
                        : 'bg-white/85 text-cocoa rounded-bl-sm border border-[var(--border-hairline)]'
                    }">
                      <div class="flex items-center gap-1.5 text-[10px] ${isMine ? 'text-white/85' : 'text-latte'} mb-0.5">
                        <span class="font-bold">${escapeHtml(c.author || '旅伴')}</span>
                        <span>${escapeHtml(c.time || '')}</span>
                      </div>
                      <p class="leading-relaxed break-words">${escapeHtml(c.text || '')}</p>
                    </div>
                  </div>
                `;
              }).join('');
              if (sameSpotAsLast && comments.length > prevCommentCount) {
                const reduced = prefersReducedMotion();
                commentList.querySelectorAll('[data-comment-new="1"]').forEach((el) => {
                  if (typeof el.animate !== 'function') return;
                  el.animate(
                    reduced
                      ? [{ opacity: 0 }, { opacity: 1 }]
                      : [
                          { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.97)' },
                          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
                        ],
                    { duration: reduced ? 150 : 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' }
                  );
                });
              }
            }
            requestAnimationFrame(() => {
              if (commentList.isConnected) {
                commentList.scrollTop = commentList.scrollHeight;
              }
            });
          }
        }
      };

      if (opts.deferOffscreenDetail) {
        const deferredSpotId = spot.id;
        pendingOffscreenDetailSpotId = deferredSpotId;
        const flushOffscreenDetail = () => {
          cancelPendingOffscreenDetail();
          if (lastRenderedDetailSpotId !== deferredSpotId) return;
          if (!opts.skipCarouselSync && detailCarousel) {
            detailCarousel.sync(getOrderedSpots(), deferredSpotId, false);
          }
          commitCommentsDom();
        };
        pendingOffscreenDetailIdleUnsub = onMotionIdle(flushOffscreenDetail);
        pendingOffscreenDetailTimer = setTimeout(flushOffscreenDetail, 1200);
      } else {
        commitCommentsDom();
      }
      };

      if (shouldAnimateSwap) {
        playDetailDepthRise(opts.slideDirection || 1, commitPreviewDom, opts.speedFactor);
      } else {
        if (detailSwitchExitTimer) {
          clearTimeout(detailSwitchExitTimer);
          detailSwitchExitTimer = null;
          detailSwitchToken++;
        }
        commitPreviewDom();
        if (detailAnimBody) {
          cancelTrackedAnim(detailAnimBody);
          resetDetailAnimBodyStyle(detailAnimBody);
        }
      }

      if (!opts.skipMapRebuild) {
        renderInteractiveMap();
      }
    }

    // ==========================================
    // 9. Google Maps 120Hz 向量互動地圖（官方 Bootstrap Loader + importLibrary + AdvancedMarkerElement）
    // ==========================================
    const GOOGLE_MAPS_JS_API_KEY = 'AIzaSyBhMo4q3-measrt9lTdUECxrLPsb0ow4xQ';
    // Google Cloud Vector Map ID（AdvancedMarkerElement 必需）
    const MAP_ID = '8f10938ac126c5a3522486cd';

    let activeMapEngine = 'pending'; // 'pending' | 'google' | 'leaflet'
    let gmapApiLoadState = 'idle';   // 'idle' | 'loading' | 'ready' | 'failed'
    let gmapApiLoadTimer = null;
    let gmapMapCtor = null;
    let gmapInfoWindowCtor = null;
    let gmapPolylineCtor = null;
    let gmapRenderingType = null;
    let gmapColorScheme = null;
    let gmapAdvancedMarkerCtor = null;
    let gmapInstance = null;
    let gmapMarkers = [];
    let gmapRouteLine = null;
    let gmapInfoWindow = null;

    let mapInstance = null;
    let leafletTileLayer = null;
    let mapMarkerLayer = null;
    let mapRouteLine = null;
    let lastFocusedSpotId = null;

    // Web Mercator 像素位移換算經緯度（手機端精準將焦點上移至上方 65% 無遮擋地圖視野）
    function offsetLatLngByPixels(lat, lng, dxPx, dyPx, zoom) {
      const scale = 256 * Math.pow(2, zoom);
      const siny = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
      const worldX = (0.5 + lng / 360) * scale;
      const worldY = (0.5 - Math.log((1 + siny) / (1 - siny)) / (4 * Math.PI)) * scale;
      const nextLng = ((worldX + dxPx) / scale - 0.5) * 360;
      const nextY = (worldY + dyPx) / scale;
      const nextLat = (2 * Math.atan(Math.exp((0.5 - nextY) * 2 * Math.PI)) - Math.PI / 2) * (180 / Math.PI);
      return [nextLat, nextLng];
    }

    function buildSpotMapPopupHtml(spot, idx) {
      const dayHours = getSpotHoursForPlannedDate(spot);
      const formattedHours = formatSpotHoursDisplay(dayHours);
      const compactPrice = formatPriceDisplay(spot, 'compact');
      const cleanCat = stripUiEmoji(spot.category || '') || '約會地點';
      const hoursLine = dayHours
        ? `<div style="margin-top:4px;font-size:11px;color:${formattedHours.isClosed ? '#dc2626' : '#5C5651'};font-weight:${formattedHours.isClosed ? '700' : '500'};">營業：${escapeHtml(formattedHours.text)}</div>`
        : '';
      const phoneLine = spot.phone
        ? `<div style="margin-top:3px;font-size:11px;color:#1C1917;font-weight:600;">電話：${escapeHtml(spot.phone)}</div>`
        : '';
      const addrLine = spot.address
        ? `<div style="margin-top:3px;font-size:11px;color:#5C5651;">${escapeHtml(spot.address)}</div>`
        : '';
      return `
        <div style="min-width:160px;max-width:240px;line-height:1.45;font-family:'PingFang TC','Noto Sans TC',-apple-system,sans-serif;">
          <div style="font-weight:700;font-size:13px;color:#1C1917;">#${idx + 1} ${escapeHtml(spot.name)}</div>
          <div style="font-size:11px;color:#5C5651;margin-top:2px;display:flex;align-items:center;gap:4px;"><span>${escapeHtml(cleanCat)}</span>${spot.rating ? `<span>·</span><span style="color:#C57E1E;font-weight:600;display:inline-flex;align-items:center;gap:2px;">${renderIcon('star-filled', 'w-3 h-3')}<span>${escapeHtml(spot.rating)}</span></span>` : ''}${compactPrice ? `<span>· ${escapeHtml(compactPrice)}</span>` : ''}</div>
          ${hoursLine}
          ${phoneLine}
          ${addrLine}
        </div>
      `;
    }

    function activateLeafletFallback(silent) {
      if (gmapApiLoadTimer) {
        clearTimeout(gmapApiLoadTimer);
        gmapApiLoadTimer = null;
      }
      if (gmapInstance) {
        clearGoogleMapOverlays();
        gmapInstance = null;
      }
      const container = document.getElementById('interactiveMap');
      if (container && activeMapEngine !== 'leaflet') {
        container.replaceChildren();
      }
      gmapApiLoadState = 'failed';
      activeMapEngine = 'leaflet';
      lastFocusedSpotId = null;
      if (!silent) {
        showStatusPill('已切換備援地圖', 2000, 'warning');
      }
      renderInteractiveMap();
    }

    window.gm_authFailure = function () {
      activateLeafletFallback(false);
    };

    // Google Maps 官方輕量動態載入器（Bootstrap Loader：非阻塞掛載 google.maps.importLibrary）
    function installGoogleMapsBootstrap(bootstrapParams) {
      if (window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function') {
        return;
      }
      ((g) => {
        var h, a, k, p = 'The Google Maps JavaScript API', c = 'google', l = 'importLibrary', q = '__ib__', m = document, b = window;
        b = b[c] || (b[c] = {});
        var d = b.maps || (b.maps = {}), r = new Set(), e = new URLSearchParams();
        var u = () => h || (h = new Promise(async (f, n) => {
          await (a = m.createElement('script'));
          a.id = 'googleMapsJsApiScript';
          e.set('libraries', [...r] + '');
          for (k in g) e.set(k.replace(/[A-Z]/g, (t) => '_' + t[0].toLowerCase()), g[k]);
          e.set('callback', c + '.maps.' + q);
          a.src = `https://maps.${c}apis.com/maps/api/js?` + e;
          d[q] = f;
          a.onerror = () => (h = n(Error(p + ' could not load.')));
          a.nonce = m.querySelector('script[nonce]')?.nonce || '';
          m.head.append(a);
        }));
        d[l] ? console.warn(p + ' only loads once. Ignoring:', g) : (d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n)));
      })(bootstrapParams);
    }

    async function loadGoogleMapsApi() {
      if (!GOOGLE_MAPS_JS_API_KEY) {
        activateLeafletFallback(true);
        return;
      }
      if (gmapMapCtor && gmapAdvancedMarkerCtor) {
        gmapApiLoadState = 'ready';
        activeMapEngine = 'google';
        return;
      }
      if (gmapApiLoadState === 'loading' || gmapApiLoadState === 'failed') return;

      gmapApiLoadState = 'loading';
      gmapApiLoadTimer = setTimeout(() => {
        if (gmapApiLoadState === 'loading') {
          activateLeafletFallback(true);
        }
      }, 7500);

      try {
        installGoogleMapsBootstrap({
          key: GOOGLE_MAPS_JS_API_KEY,
          v: 'weekly',
          language: 'zh-TW',
          region: 'TW'
        });

        const [mapsLib, markerLib, coreLib] = await Promise.all([
          window.google.maps.importLibrary('maps'),
          window.google.maps.importLibrary('marker'),
          window.google.maps.importLibrary('core').catch(() => null)
        ]);

        if (gmapApiLoadTimer) {
          clearTimeout(gmapApiLoadTimer);
          gmapApiLoadTimer = null;
        }
        if (gmapApiLoadState === 'failed') return;

        gmapMapCtor = (mapsLib && mapsLib.Map) || (window.google.maps && window.google.maps.Map) || null;
        gmapInfoWindowCtor = (mapsLib && mapsLib.InfoWindow) || (window.google.maps && window.google.maps.InfoWindow) || null;
        gmapPolylineCtor = (mapsLib && mapsLib.Polyline) || (window.google.maps && window.google.maps.Polyline) || null;
        gmapRenderingType = (mapsLib && mapsLib.RenderingType) || (window.google.maps && window.google.maps.RenderingType) || null;
        gmapColorScheme = (coreLib && coreLib.ColorScheme) || (window.google.maps && window.google.maps.ColorScheme) || null;
        gmapAdvancedMarkerCtor = (markerLib && markerLib.AdvancedMarkerElement)
          || (window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement)
          || null;

        if (gmapMapCtor && gmapAdvancedMarkerCtor) {
          gmapApiLoadState = 'ready';
          activeMapEngine = 'google';
          lastFocusedSpotId = null;
          renderInteractiveMap();
        } else {
          activateLeafletFallback(true);
        }
      } catch (err) {
        activateLeafletFallback(true);
      }
    }

    function ensureGoogleMap() {
      const container = document.getElementById('interactiveMap');
      const MapCtor = gmapMapCtor || (window.google && window.google.maps && window.google.maps.Map);
      if (!container || typeof MapCtor !== 'function') {
        return null;
      }
      if (!gmapInstance) {
        if (mapInstance) {
          try { mapInstance.remove(); } catch {}
          mapInstance = null;
          mapMarkerLayer = null;
          mapRouteLine = null;
        }
        container.replaceChildren();
        const dark = isDarkTheme();
        const mapOptions = {
          center: { lat: 25.0330, lng: 121.5654 },
          zoom: 12,
          mapId: MAP_ID,
          colorScheme: dark ? (gmapColorScheme?.DARK || 'DARK') : (gmapColorScheme?.LIGHT || 'LIGHT'),
          backgroundColor: dark ? '#0B1120' : '#E9EDF2',
          gestureHandling: 'greedy',
          clickableIcons: false,
          disableDefaultUI: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          rotateControl: false,
          zoomControl: false
        };
        const rt = gmapRenderingType || (window.google && window.google.maps && window.google.maps.RenderingType);
        if (rt && rt.VECTOR) {
          mapOptions.renderingType = rt.VECTOR;
        }
        gmapInstance = new MapCtor(container, mapOptions);
        const InfoWindowCtor = gmapInfoWindowCtor || (window.google && window.google.maps && window.google.maps.InfoWindow);
        if (typeof InfoWindowCtor === 'function') {
          gmapInfoWindow = new InfoWindowCtor({ maxWidth: 260 });
        }
        if (typeof gmapInstance.addListener === 'function') {
          gmapInstance.addListener('click', () => {
            closeAllCustomDropdowns();
          });
          gmapInstance.addListener('dragstart', () => {
            cancelActiveMapCamera();
          });
        }
        bindMapTouchInterrupt(container);
        activeMapEngine = 'google';
      }
      return gmapInstance;
    }

    let leafletLoadPromise = null;
    let deferLeafletBootForShare = false;

    // 僅於 Google Maps 異常降級時按需動態載入 Leaflet 1.9.4（避免首屏同步阻塞）
    function loadLeafletAssetsOnDemand() {
      if (typeof L !== 'undefined') return Promise.resolve(true);
      if (deferLeafletBootForShare) return Promise.resolve(false);
      if (leafletLoadPromise) return leafletLoadPromise;
      leafletLoadPromise = new Promise((resolve) => {
        if (!document.querySelector('link[data-leaflet-css]')) {
          const css = document.createElement('link');
          css.rel = 'stylesheet';
          css.dataset.leafletCss = '1';
          css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
          css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
          css.crossOrigin = 'anonymous';
          css.referrerPolicy = 'no-referrer';
          document.head.appendChild(css);
        }
        const existing = document.querySelector('script[data-leaflet-js]');
        if (existing) {
          existing.addEventListener('load', () => resolve(typeof L !== 'undefined'), { once: true });
          existing.addEventListener('error', () => resolve(false), { once: true });
          return;
        }
        const script = document.createElement('script');
        script.dataset.leafletJs = '1';
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
        script.crossOrigin = 'anonymous';
        script.referrerPolicy = 'no-referrer';
        script.async = true;
        script.onload = () => {
          resolve(typeof L !== 'undefined');
          const runDeferredMapRender = () => {
            if (typeof L === 'undefined' || typeof renderInteractiveMap !== 'function') return;
            if (isMotionBusy()) {
              setTimeout(runDeferredMapRender, 120);
              return;
            }
            renderInteractiveMap();
          };
          runDeferredMapRender();
        };
        script.onerror = () => {
          leafletLoadPromise = null;
          resolve(false);
        };
        document.head.appendChild(script);
      });
      return leafletLoadPromise;
    }

    function createLeafletTileLayer(dark) {
      if (dark) {
        return L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          subdomains: 'abcd',
          maxZoom: 20,
          keepBuffer: 4,
          updateWhenIdle: true,
          attribution: '&copy; CARTO &copy; OpenStreetMap'
        });
      }
      return L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=zh-TW&gl=TW&scale=2&x={x}&y={y}&z={z}', {
        subdomains: ['0', '1', '2', '3'],
        maxZoom: 19,
        keepBuffer: 4,
        updateWhenIdle: true,
        attribution: '&copy; Google Maps'
      });
    }

    function recreateInteractiveMapForTheme() {
      const dark = isDarkTheme();
      if (activeMapEngine === 'google' && gmapInstance) {
        let prevCenter = null;
        let prevZoom = null;
        try {
          prevCenter = typeof gmapInstance.getCenter === 'function' ? gmapInstance.getCenter() : null;
          prevZoom = typeof gmapInstance.getZoom === 'function' ? gmapInstance.getZoom() : null;
        } catch {}
        clearGoogleMapOverlays();
        gmapInstance = null;
        lastGmapPathSig = '';
        lastFocusedSpotId = null;
        const map = ensureGoogleMap();
        if (map) {
          if (prevCenter && typeof map.setCenter === 'function') map.setCenter(prevCenter);
          if (typeof prevZoom === 'number' && typeof map.setZoom === 'function') map.setZoom(prevZoom);
          renderGoogleInteractiveMap();
        }
        return;
      }
      if (mapInstance && typeof L !== 'undefined') {
        if (leafletTileLayer && typeof mapInstance.removeLayer === 'function') {
          try { mapInstance.removeLayer(leafletTileLayer); } catch {}
        }
        leafletTileLayer = createLeafletTileLayer(dark).addTo(mapInstance);
      }
    }

    function ensureLeafletMap() {
      const container = document.getElementById('interactiveMap');
      if (!container) return null;
      if (typeof L === 'undefined') {
        loadLeafletAssetsOnDemand();
        return null;
      }
      if (!mapInstance) {
        mapInstance = L.map(container, {
          zoomControl: false,
          scrollWheelZoom: true,
          preferCanvas: true,
          zoomAnimation: true,
          fadeAnimation: true,
          markerZoomAnimation: true,
          zoomSnap: 0.25,
          zoomDelta: 0.75,
          wheelPxPerZoomLevel: 90
        }).setView([25.0330, 121.5654], 12);

        leafletTileLayer = createLeafletTileLayer(isDarkTheme()).addTo(mapInstance);

        mapMarkerLayer = L.layerGroup().addTo(mapInstance);
        mapInstance.on('click', () => {
          closeAllCustomDropdowns();
        });
        mapInstance.on('dragstart', () => {
          cancelActiveMapCamera();
        });
        bindMapTouchInterrupt(container);
      } else {
        setTimeout(() => {
          if (mapInstance) mapInstance.invalidateSize();
        }, 60);
      }
      return mapInstance;
    }

    function canUseGoogleMapsEngine() {
      const MapCtor = gmapMapCtor || (window.google && window.google.maps && window.google.maps.Map);
      const AdvCtor = gmapAdvancedMarkerCtor || (window.google && window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement);
      return gmapApiLoadState !== 'failed'
        && activeMapEngine !== 'leaflet'
        && typeof MapCtor === 'function'
        && typeof AdvCtor === 'function';
    }

    function ensureInteractiveMap() {
      if (canUseGoogleMapsEngine()) {
        return ensureGoogleMap();
      }
      if (activeMapEngine === 'leaflet' || gmapApiLoadState === 'failed' || !GOOGLE_MAPS_JS_API_KEY) {
        return ensureLeafletMap();
      }
      loadGoogleMapsApi();
      return null;
    }

    function invalidateInteractiveMapSize() {
      if (activeMapEngine === 'google' && gmapInstance && window.google && window.google.maps && google.maps.event) {
        google.maps.event.trigger(gmapInstance, 'resize');
      } else if (mapInstance) {
        mapInstance.invalidateSize();
      }
    }

    let pendingGmapZoomTarget = null;
    let pendingGmapZoomResetTimer = null;

    // 自訂暖粉地圖縮放控制器（同步支援 Google Maps WebGL 向量縮放與 Leaflet 備援，支援連點累加）
    function zoomInteractiveMap(delta) {
      const step = Number(delta) || 0;
      if (!step) return;
      if (canUseGoogleMapsEngine() && gmapInstance) {
        const curZoom = typeof gmapInstance.getZoom === 'function' ? Number(gmapInstance.getZoom()) : 13;
        const baseZoom = pendingGmapZoomTarget !== null
          ? pendingGmapZoomTarget
          : (Number.isFinite(curZoom) ? Math.round(curZoom) : 13);
        const targetZoom = Math.max(3, Math.min(20, baseZoom + step));
        pendingGmapZoomTarget = targetZoom;
        if (pendingGmapZoomResetTimer) clearTimeout(pendingGmapZoomResetTimer);
        pendingGmapZoomResetTimer = setTimeout(() => { pendingGmapZoomTarget = null; }, 260);

        const curCenter = typeof gmapInstance.getCenter === 'function' ? gmapInstance.getCenter() : null;
        if (curCenter && typeof curCenter.lat === 'function' && typeof curCenter.lng === 'function' && typeof gmapInstance.moveCamera === 'function') {
          animateGoogleMapCamera(gmapInstance, curCenter.lat(), curCenter.lng(), targetZoom, 180);
        } else if (typeof gmapInstance.setZoom === 'function') {
          gmapInstance.setZoom(targetZoom);
        }
        return;
      }
      if (mapInstance && typeof mapInstance.getZoom === 'function' && typeof mapInstance.setZoom === 'function') {
        const curZoom = Number(mapInstance.getZoom());
        const targetZoom = Math.max(3, Math.min(19, (Number.isFinite(curZoom) ? curZoom : 13) + step));
        mapInstance.setZoom(targetZoom, { animate: true });
      }
    }

    const gmapMarkerById = new Map();
    let lastGmapPathSig = '';

    function clearGoogleMapOverlays() {
      gmapMarkers.forEach((m) => {
        try {
          if ('map' in m && typeof m.setMap !== 'function') {
            m.map = null;
          } else if (typeof m.setMap === 'function') {
            m.setMap(null);
          }
        } catch (e) {}
      });
      gmapMarkers = [];
      gmapMarkerById.clear();
      lastGmapPathSig = '';
      if (gmapRouteLine) {
        try { gmapRouteLine.setMap(null); } catch (e) {}
        gmapRouteLine = null;
      }
    }

    function buildPinFocusLabelHtml(spot, incNum) {
      const rawName = typeof toTraditionalTW === 'function'
        ? toTraditionalTW(String((spot && spot.name) || '').trim())
        : String((spot && spot.name) || '').trim();
      const shortName = rawName.split(/\s+[-–—]\s*|\s*[-–—]\s+|[｜|（(]/)[0].trim() || rawName || '未命名地點';
      const numText = incNum > 0 ? `#${incNum}` : '候選';
      return `<span class="rb-pin-focus-label" aria-hidden="true"><span class="rb-pin-focus-label-num">${escapeHtml(numText)}</span><span class="rb-pin-focus-label-name">${escapeHtml(shortName)}</span></span>`;
    }

    function buildMapPinHtml(spot, incNum, isSelected) {
      const spotIdAttr = escapeHtml(spot && spot.id ? spot.id : '');
      const isIncluded = Boolean(spot && spot.checked && incNum > 0);
      const voteCount = getSpotVoteInfo(spot).count;
      const focusLabelHtml = buildPinFocusLabelHtml(spot, isIncluded ? incNum : 0);
      if (isIncluded) {
        const cls = `pin-badge pin-checked${isSelected ? ' is-selected pin-selected' : ''}`;
        return `<div class="${cls}" data-pin-kind="included" data-pin-spot-id="${spotIdAttr}">${incNum}${focusLabelHtml}</div>`;
      }
      const hasVotes = voteCount > 0;
      const cls = `pin-badge pin-candidate pin-unchecked${hasVotes ? ' has-votes' : ''}${isSelected ? ' is-selected pin-selected' : ''}`;
      const fillAttr = hasVotes || isSelected ? 'currentColor' : 'none';
      const heartSvg = `<svg viewBox="0 0 24 24" fill="${fillAttr}" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>`;
      return `<div class="${cls}" data-pin-kind="candidate" data-pin-spot-id="${spotIdAttr}">${heartSvg}${focusLabelHtml}</div>`;
    }

    let lastSyncedMapPinFocusId = null;
    // 零重建原地同步地圖圖釘焦點狀態（右抽屜輪播滑動、點卡片、切入詳情時即時高亮對應圖釘與浮動店名標籤）
    function syncMapPinFocusState(targetSpotId) {
      const selId = targetSpotId || state.selectedId || null;
      if (selId && selId === lastSyncedMapPinFocusId) return;
      lastSyncedMapPinFocusId = selId;
      document.querySelectorAll('#interactiveMap .pin-badge[data-pin-spot-id]').forEach((pinEl) => {
        const isSel = pinEl.getAttribute('data-pin-spot-id') === selId;
        if (pinEl.classList.contains('is-selected') !== isSel) {
          pinEl.classList.toggle('is-selected', isSel);
          pinEl.classList.toggle('pin-selected', isSel);
          if (pinEl.getAttribute('data-pin-kind') === 'candidate') {
            const svg = pinEl.querySelector('svg');
            if (svg) {
              const hasVotes = pinEl.classList.contains('has-votes');
              svg.setAttribute('fill', (hasVotes || isSel) ? 'currentColor' : 'none');
            }
          }
        }
      });
      document.querySelectorAll('#interactiveMap .gmap-pin-anchor[data-marker-spot-id]').forEach((anchor) => {
        const isSel = anchor.getAttribute('data-marker-spot-id') === selId;
        if (anchor.classList.contains('is-selected') !== isSel) {
          anchor.classList.toggle('is-selected', isSel);
        }
      });
      if (Array.isArray(gmapMarkers) && gmapMarkers.length > 0) {
        gmapMarkers.forEach((m) => {
          if (!m) return;
          const isSel = m.__spotId === selId;
          const nextZ = isSel ? 3000 : (m.__baseZ || 500);
          if (m.zIndex !== nextZ) m.zIndex = nextZ;
        });
      }
      if (mapMarkerLayer && typeof mapMarkerLayer.eachLayer === 'function') {
        mapMarkerLayer.eachLayer((layer) => {
          if (!layer || typeof layer.setZIndexOffset !== 'function' || !layer.__spotId) return;
          const isSel = layer.__spotId === selId;
          const nextZ = isSel ? 3000 : (layer.__baseZ || 500);
          if (layer.__lastZ !== nextZ) {
            layer.__lastZ = nextZ;
            layer.setZIndexOffset(nextZ);
          }
        });
      }
    }

    function renderGoogleInteractiveMap() {
      const map = ensureGoogleMap();
      if (!map) return;
      lastSyncedMapPinFocusId = null;

      const orderedSpots = getOrderedSpots();
      const incOrderMap = new Map();
      let incCounter = 0;
      orderedSpots.forEach((s) => {
        if (s && s.checked) incOrderMap.set(s.id, ++incCounter);
      });

      const checkedPath = [];
      const checkedPathSigParts = [];
      let selectedLatLng = null;
      const AdvMarker = gmapAdvancedMarkerCtor || (window.google && window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement);
      if (typeof AdvMarker !== 'function') return;

      const activeIds = new Set();
      const nextMarkers = [];

      // 增量標記複用：僅為新增站點建立 AdvancedMarkerElement，未變動圖釘零銷毀、零重排
      orderedSpots.forEach((spot, idx) => {
        const pair = parseCoordPair(spot.coords);
        if (!pair) return;

        activeIds.add(spot.id);
        const pos = { lat: pair[0], lng: pair[1] };
        const isSelected = spot.id === state.selectedId;
        const incNum = incOrderMap.get(spot.id) || 0;
        if (spot.checked) {
          checkedPath.push(pos);
          checkedPathSigParts.push(`${pair[0].toFixed(5)},${pair[1].toFixed(5)}`);
        }
        if (isSelected) selectedLatLng = pair;

        const zIdx = isSelected ? 3000 : (spot.checked ? 500 + incNum : 100);
        const baseZ = spot.checked ? (500 + incNum) : 100;
        const titleLabel = incNum > 0 ? `#${incNum} ${spot.name}` : `候選 ${spot.name}`;
        const voteCount = getSpotVoteInfo(spot).count;
        const pinVisualSig = `${incNum}|${spot.checked ? 1 : 0}|${spot.name}|${voteCount >= 2 ? 2 : (voteCount > 0 ? 1 : 0)}`;
        const coordSig = `${pair[0].toFixed(6)},${pair[1].toFixed(6)}`;

        let marker = gmapMarkerById.get(spot.id);
        if (marker && marker.map === map) {
          marker.__baseZ = baseZ;
          marker.__popupIdx = incNum > 0 ? incNum - 1 : idx;
          if (marker.__coordSig !== coordSig) {
            marker.position = pos;
            marker.__coordSig = coordSig;
          }
          if (marker.__pinVisualSig !== pinVisualSig) {
            marker.title = titleLabel;
            const pinWrap = marker.content;
            if (pinWrap) {
              pinWrap.className = `gmap-pin-anchor${isSelected ? ' is-selected' : ''}`;
              pinWrap.innerHTML = buildMapPinHtml(spot, incNum, isSelected);
            }
            marker.__pinVisualSig = pinVisualSig;
          } else if (marker.content) {
            marker.content.classList.toggle('is-selected', isSelected);
            const pinEl = marker.content.querySelector('.pin-badge');
            if (pinEl) {
              pinEl.classList.toggle('is-selected', isSelected);
              pinEl.classList.toggle('pin-selected', isSelected);
            }
          }
          if (marker.zIndex !== zIdx) marker.zIndex = zIdx;
          nextMarkers.push(marker);
          return;
        }

        const pinWrap = document.createElement('div');
        pinWrap.className = `gmap-pin-anchor${isSelected ? ' is-selected' : ''}`;
        pinWrap.setAttribute('data-marker-spot-id', spot.id);
        pinWrap.innerHTML = buildMapPinHtml(spot, incNum, isSelected);
        marker = new AdvMarker({
          map,
          position: pos,
          content: pinWrap,
          title: titleLabel,
          zIndex: zIdx,
          gmpClickable: true
        });
        marker.__spotId = spot.id;
        marker.__baseZ = baseZ;
        marker.__pinVisualSig = pinVisualSig;
        marker.__coordSig = coordSig;
        marker.__popupIdx = incNum > 0 ? incNum - 1 : idx;

        if (typeof marker.addListener === 'function') {
          marker.addListener('gmp-click', () => {
            closeAllCustomDropdowns();
            gmapMarkers.forEach((m) => {
              if (!m) return;
              try { m.zIndex = m === marker ? 3000 : (m.__baseZ || 500); } catch (_) {}
            });
            if (gmapInfoWindow && !isMobileSheetViewport()) {
              const liveSpot = state.spots.find((s) => s && s.id === spot.id);
              if (liveSpot) {
                gmapInfoWindow.setContent(buildSpotMapPopupHtml(liveSpot, marker.__popupIdx || 0));
                gmapInfoWindow.open({ anchor: marker, map });
              }
            }
            handleMapPinClick(spot.id);
          });
        }

        gmapMarkerById.set(spot.id, marker);
        nextMarkers.push(marker);
      });

      // 移除已刪除或失去座標的舊標記
      Array.from(gmapMarkerById.keys()).forEach((oldId) => {
        if (!activeIds.has(oldId)) {
          const oldM = gmapMarkerById.get(oldId);
          try { if (oldM) oldM.map = null; } catch (_) {}
          gmapMarkerById.delete(oldId);
        }
      });
      gmapMarkers = nextMarkers;

      const nextPathSig = checkedPathSigParts.join(';');
      if (nextPathSig !== lastGmapPathSig) {
        lastGmapPathSig = nextPathSig;
        if (gmapRouteLine) {
          try { gmapRouteLine.setMap(null); } catch (_) {}
          gmapRouteLine = null;
        }
        const PolylineCtor = gmapPolylineCtor || (window.google && window.google.maps && window.google.maps.Polyline);
        if (checkedPath.length >= 2 && typeof PolylineCtor === 'function') {
          gmapRouteLine = new PolylineCtor({
            path: checkedPath,
            geodesic: true,
            strokeOpacity: 0,
            icons: [{
              icon: {
                path: 'M 0,-1 0,1',
                strokeColor: isDarkTheme() ? '#FF5C77' : '#E04858',
                strokeOpacity: isDarkTheme() ? 0.94 : 0.88,
                strokeWeight: 3.5,
                scale: 3.2
              },
              offset: '0',
              repeat: '13px'
            }],
            map
          });
        }
      }

      if (selectedLatLng && lastFocusedSpotId !== state.selectedId) {
        if (!deferMapPanForModalClose) {
          lastFocusedSpotId = state.selectedId;
          const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
          const initDetent = isMobileSheetViewport()
            ? (getMobileSheetDetent() === 'peek' ? 'peek' : 'half')
            : undefined;
          panMapToLatLngSmart(map, selectedLatLng, Math.max(currentZoom, 14), initDetent);
        }
      }
    }

    function renderInteractiveMap() {
      if (canUseGoogleMapsEngine()) {
        activeMapEngine = 'google';
        renderGoogleInteractiveMap();
        return;
      }
      if (activeMapEngine === 'pending' && gmapApiLoadState !== 'failed' && GOOGLE_MAPS_JS_API_KEY) {
        loadGoogleMapsApi();
        return;
      }

      const map = ensureLeafletMap();
      if (!map || !mapMarkerLayer) return;
      lastSyncedMapPinFocusId = null;

      mapMarkerLayer.clearLayers();
      if (mapRouteLine) {
        map.removeLayer(mapRouteLine);
        mapRouteLine = null;
      }

      const orderedSpots = getOrderedSpots();
      const incOrderMap = new Map();
      let incCounter = 0;
      orderedSpots.forEach((s) => {
        if (s && s.checked) incOrderMap.set(s.id, ++incCounter);
      });

      const checkedLatLngs = [];
      let selectedLatLng = null;

      orderedSpots.forEach((spot, idx) => {
        const pair = parseCoordPair(spot.coords);
        if (!pair) return;

        const isSelected = spot.id === state.selectedId;
        const incNum = incOrderMap.get(spot.id) || 0;
        if (spot.checked) checkedLatLngs.push(pair);
        if (isSelected) selectedLatLng = pair;

        const size = spot.checked ? 30 : 24;

        const icon = L.divIcon({
          className: 'custom-pin-wrapper',
          html: buildMapPinHtml(spot, incNum, isSelected),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });

        const marker = L.marker(pair, {
          icon,
          zIndexOffset: isSelected ? 3000 : (spot.checked ? 500 + incNum : 100)
        });
        marker.__spotId = spot.id;
        marker.__baseZ = spot.checked ? (500 + incNum) : 100;

        marker.bindPopup(buildSpotMapPopupHtml(spot, incNum > 0 ? incNum - 1 : idx));

        marker.on('click', () => {
          if (isMobileSheetViewport() && typeof marker.closePopup === 'function') {
            marker.closePopup();
          }
          closeAllCustomDropdowns();
          handleMapPinClick(spot.id);
        });

        marker.addTo(mapMarkerLayer);
      });

      if (checkedLatLngs.length >= 2) {
        mapRouteLine = L.polyline(checkedLatLngs, {
          color: '#D47B7E',
          weight: 3.5,
          opacity: 0.88,
          dashArray: '7, 7'
        }).addTo(map);
      }

      if (selectedLatLng && lastFocusedSpotId !== state.selectedId) {
        if (!deferMapPanForModalClose) {
          lastFocusedSpotId = state.selectedId;
          const initDetent = isMobileSheetViewport()
            ? (getMobileSheetDetent() === 'peek' ? 'peek' : 'half')
            : undefined;
          panMapToLatLngSmart(map, selectedLatLng, Math.max(map.getZoom(), 14), initDetent);
        }
      }
    }

    let activeMapViewMode = 'focus';
    let gmapCameraAnimRaf = 0;

    function syncMapViewModeButtons(mode) {
      activeMapViewMode = mode === 'overview' ? 'overview' : 'focus';
      document.querySelectorAll('[data-map-view]').forEach((btn) => {
        const isMatch = btn.getAttribute('data-map-view') === activeMapViewMode;
        btn.classList.toggle('is-active', isMatch);
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      });
    }

    // 精準計算多點邊界之目標中心與安全縮放比（避免 fitBounds 誇張飛躍與二次跳動縮放）
    function computeBoundsCamera(coords, containerEl, pad, maxZoom) {
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      coords.forEach(([lat, lng]) => {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      });

      const w = Math.max(180, (containerEl && containerEl.clientWidth ? containerEl.clientWidth : window.innerWidth) - pad.left - pad.right);
      const h = Math.max(160, (containerEl && containerEl.clientHeight ? containerEl.clientHeight : window.innerHeight) - pad.top - pad.bottom);

      const latRad = (lat) => {
        const sin = Math.sin((lat * Math.PI) / 180);
        const radX2 = Math.log((1 + sin) / (1 - sin)) / 2;
        return Math.max(Math.min(radX2, Math.PI), -Math.PI) / 2;
      };
      const latFraction = Math.abs(latRad(maxLat) - latRad(minLat)) / Math.PI;
      const lngDiff = maxLng - minLng;
      const lngFraction = (lngDiff < 0 ? lngDiff + 360 : lngDiff) / 360;

      const zoomLat = latFraction > 0 ? Math.log2(h / 256 / latFraction) : maxZoom;
      const zoomLng = lngFraction > 0 ? Math.log2(w / 256 / lngFraction) : maxZoom;
      const rawZoom = Math.min(zoomLat, zoomLng, maxZoom);
      const targetZoom = Math.max(6, Math.min(maxZoom, Number(rawZoom.toFixed(2))));

      const midLat = (minLat + maxLat) / 2;
      const midLng = (minLng + maxLng) / 2;
      const dyPx = (pad.bottom - pad.top) / 2;
      const dxPx = (pad.right - pad.left) / 2;
      const shifted = offsetLatLngByPixels(midLat, midLng, dxPx, dyPx, targetZoom);

      return { lat: shifted[0], lng: shifted[1], zoom: targetZoom };
    }

    let leafletCameraAnimRaf = 0;

    // 隨時觸控中斷：使用者碰觸地圖或開始拖曳時，瞬間終止進行中的運鏡 rAF，絕不搶奪手勢
    function cancelActiveMapCamera() {
      if (gmapCameraAnimRaf) {
        cancelAnimationFrame(gmapCameraAnimRaf);
        gmapCameraAnimRaf = 0;
      }
      if (leafletCameraAnimRaf) {
        cancelAnimationFrame(leafletCameraAnimRaf);
        leafletCameraAnimRaf = 0;
      }
      if (mapInstance && typeof mapInstance.stop === 'function') {
        try { mapInstance.stop(); } catch (_) {}
      }
    }

    function bindMapTouchInterrupt(container) {
      if (!container || container.dataset.camInterruptBound === '1') return;
      container.dataset.camInterruptBound = '1';
      container.addEventListener('pointerdown', cancelActiveMapCamera, { passive: true, capture: true });
      container.addEventListener('touchstart', cancelActiveMapCamera, { passive: true, capture: true });
      container.addEventListener('wheel', cancelActiveMapCamera, { passive: true, capture: true });
    }

    // 選中目標圖釘微彈呼應（scale 1.18 -> 1.32 -> 1.18，尊重 prefersReducedMotion）
    function bounceSelectedMapPin() {
      if (prefersReducedMotion()) return;
      const pin = document.querySelector('#interactiveMap .pin-badge.is-selected');
      if (!pin || typeof pin.animate !== 'function') return;
      pin.getAnimations().forEach(a => a.cancel());
      pin.animate(
        [
          { transform: 'scale(1.18)' },
          { transform: 'scale(1.32)', offset: 0.42 },
          { transform: 'scale(1.18)' }
        ],
        { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
      );
    }

    function isGoogleVectorMap(map) {
      if (!map || typeof map.getRenderingType !== 'function') return false;
      const vectorType = window.google && window.google.maps && window.google.maps.RenderingType
        ? window.google.maps.RenderingType.VECTOR
        : 'VECTOR';
      return map.getRenderingType() === vectorType;
    }

    // Apple Maps 風格長尾 Quint 緩動運鏡（600ms，ease-out quint: 1 - (1 - t)^5）
    // Raster / Vector 雙相容：Vector 連續插值 center + zoom；Raster 僅高頻平滑插值 center，避免整數 zoom 跳磚閃爍
    function animateGoogleMapCamera(map, targetLat, targetLng, targetZoom, durationMs) {
      if (!map) return;
      cancelActiveMapCamera();

      const canMoveCamera = typeof map.moveCamera === 'function';
      const currentCenter = typeof map.getCenter === 'function' ? map.getCenter() : null;
      const startZoom = typeof map.getZoom === 'function' ? (map.getZoom() || targetZoom) : targetZoom;
      const startLat = currentCenter && typeof currentCenter.lat === 'function' ? currentCenter.lat() : targetLat;
      const startLng = currentCenter && typeof currentCenter.lng === 'function' ? currentCenter.lng() : targetLng;
      const dur = typeof durationMs === 'number' ? durationMs : 600;
      const vectorReady = isGoogleVectorMap(map);

      const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced || dur <= 0 || (Math.abs(startLat - targetLat) < 1e-6 && Math.abs(startLng - targetLng) < 1e-6 && Math.abs(startZoom - targetZoom) < 0.02)) {
        if (canMoveCamera && vectorReady) {
          map.moveCamera({ center: { lat: targetLat, lng: targetLng }, zoom: targetZoom, tilt: 0, heading: 0 });
        } else {
          if (typeof map.setZoom === 'function') map.setZoom(Math.round(targetZoom));
          if (typeof map.setCenter === 'function') map.setCenter({ lat: targetLat, lng: targetLng });
          else if (typeof map.panTo === 'function') map.panTo({ lat: targetLat, lng: targetLng });
        }
        return;
      }

      const startTime = performance.now();
      const roundedTargetZoom = Math.round(targetZoom);
      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTime) / dur));
        const eased = 1 - Math.pow(1 - rawT, 5);
        const curLat = startLat + (targetLat - startLat) * eased;
        const curLng = startLng + (targetLng - startLng) * eased;

        if (canMoveCamera && vectorReady) {
          map.moveCamera({
            center: { lat: curLat, lng: curLng },
            zoom: startZoom + (targetZoom - startZoom) * eased,
            tilt: 0,
            heading: 0
          });
        } else if (typeof map.setCenter === 'function') {
          map.setCenter({ lat: curLat, lng: curLng });
        } else if (canMoveCamera) {
          map.moveCamera({ center: { lat: curLat, lng: curLng }, zoom: startZoom, tilt: 0, heading: 0 });
        }

        if (rawT < 1) {
          gmapCameraAnimRaf = requestAnimationFrame(step);
        } else {
          gmapCameraAnimRaf = 0;
          if (!vectorReady && typeof map.setZoom === 'function' && Math.round(startZoom) !== roundedTargetZoom) {
            map.setZoom(roundedTargetZoom);
            if (typeof map.setCenter === 'function') map.setCenter({ lat: targetLat, lng: targetLng });
          }
        }
      };
      gmapCameraAnimRaf = requestAnimationFrame(step);
    }

    // Leaflet 備援同步採用 600ms 長尾 Quint 運鏡
    function animateLeafletMapCamera(map, targetLat, targetLng, targetZoom, durationMs) {
      if (!map) return;
      cancelActiveMapCamera();
      const center = typeof map.getCenter === 'function' ? map.getCenter() : null;
      const startLat = center ? center.lat : targetLat;
      const startLng = center ? center.lng : targetLng;
      const startZoom = typeof map.getZoom === 'function' ? (map.getZoom() || targetZoom) : targetZoom;
      const dur = typeof durationMs === 'number' ? durationMs : 600;
      const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced || dur <= 0) {
        map.setView([targetLat, targetLng], targetZoom, { animate: false });
        return;
      }
      const startTime = performance.now();
      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTime) / dur));
        const eased = 1 - Math.pow(1 - rawT, 5);
        const curLat = startLat + (targetLat - startLat) * eased;
        const curLng = startLng + (targetLng - startLng) * eased;
        const curZoom = startZoom + (targetZoom - startZoom) * eased;
        map.setView([curLat, curLng], curZoom, { animate: false });
        if (rawT < 1) {
          leafletCameraAnimRaf = requestAnimationFrame(step);
        } else {
          leafletCameraAnimRaf = 0;
        }
      };
      leafletCameraAnimRaf = requestAnimationFrame(step);
    }

    // 計算手機端上方無遮擋地圖可視區域的上下內距（依實測地圖高度、頂欄高度與抽屜停靠位置精準補償視覺中心）
    function getMobileMapVisualInsets(detentOverride) {
      const m = getMobileSheetDetentMetrics();
      const curDetent = getMobileSheetDetent();
      const target = detentOverride || (curDetent === 'full' ? 'half' : curDetent);
      const mapEl = document.getElementById('interactiveMap');
      const mapH = (mapEl && mapEl.clientHeight > 200) ? mapEl.clientHeight : m.vh;
      const header = document.getElementById('appHeader');
      let topPad = 104;
      if (header && typeof header.getBoundingClientRect === 'function') {
        const rect = header.getBoundingClientRect();
        // 避開全開後縮時暫態 scale(0.94) 誤差，優先取未縮放實體高度 ＋ 頂部間距
        const naturalBottom = (header.offsetHeight > 40) ? (header.offsetHeight + 12) : rect.bottom;
        const measuredBottom = Math.max(rect.bottom, naturalBottom);
        if (measuredBottom > 40 && measuredBottom < mapH * 0.35) {
          topPad = Math.round(measuredBottom + 10);
        }
      }
      let bottomPad = target === 'peek' ? m.peekVisible : m.halfVisible;
      // 若抽屜已靜止於目標檔位（非拖曳／非切換中），直接採用實測抽屜上緣位置以相容 iOS 動態網址列與安全區
      const sheetEl = document.getElementById('spotListSection');
      const surfaceEl = document.getElementById('mobileSheetSurface');
      if (curDetent === target && !detentOverride && sheetEl && !sheetEl.classList.contains('is-dragging') && surfaceEl) {
        const surfRect = surfaceEl.getBoundingClientRect();
        if (surfRect && surfRect.top > topPad + 60 && surfRect.top < mapH - 60) {
          bottomPad = Math.round(mapH - surfRect.top);
        }
      }
      return { top: topPad, bottom: bottomPad, mapH };
    }

    function panMapToLatLngSmart(map, pair, zoom, detentOverride) {
      if (!map || !pair) return;
      syncMapViewModeButtons('focus');
      const isGoogle = activeMapEngine === 'google' && map === gmapInstance;
      const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
      const rawTargetZoom = typeof zoom === 'number' ? zoom : Math.max(currentZoom, 14);
      // 先對齊地圖引擎實際縮放步進（Google Raster 整數級 / Leaflet 0.25 級），再換算像素中心偏移，杜絕縮放取整造成半展開定位跑偏
      const effectiveZoom = isGoogle
        ? (isGoogleVectorMap(map) ? rawTargetZoom : Math.round(rawTargetZoom))
        : (Math.round(rawTargetZoom * 4) / 4);
      let targetPair = pair;
      if (isMobileSheetViewport()) {
        const insets = getMobileMapVisualInsets(detentOverride);
        // 預留上方焦點店名標籤視覺平衡（-10px 讓「圖釘＋上方店名標籤」整體落於頂欄與半開抽屜正中央）
        const dyPx = Math.round((insets.bottom - insets.top) / 2) - 10;
        targetPair = offsetLatLngByPixels(pair[0], pair[1], 0, dyPx, effectiveZoom);
      }

      bounceSelectedMapPin();
      if (isGoogle) {
        animateGoogleMapCamera(map, targetPair[0], targetPair[1], effectiveZoom, 540);
        return;
      }
      animateLeafletMapCamera(map, targetPair[0], targetPair[1], effectiveZoom, 540);
    }

    function hasNearbyMapSpot(targetSpot, thresholdMeters = 220) {
      const targetPair = targetSpot ? parseCoordPair(targetSpot.coords) : null;
      if (!targetPair) return false;
      return (state.spots || []).some((other) => {
        if (!other || other.id === targetSpot.id) return false;
        const p2 = parseCoordPair(other.coords);
        if (!p2) return false;
        return computeCoordsDistanceMeters(targetPair, p2) < thresholdMeters;
      });
    }

    function focusSpotPairOnActiveMap(spot, detentOverride) {
      if (!spot) return;
      if (isMapFrozenByFullSheet) {
        pendingMapRenderAfterUnfreeze = true;
        return;
      }
      const pair = parseCoordPair(spot.coords);
      if (!pair) return;
      const map = activeMapEngine === 'google' ? gmapInstance : mapInstance;
      if (!map) return;
      lastFocusedSpotId = spot.id;
      const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
      const minZoom = hasNearbyMapSpot(spot, 220) ? 16.5 : 14.5;
      panMapToLatLngSmart(map, pair, Math.max(currentZoom, minZoom), detentOverride);
    }

    function fitAllMapMarkers(detentOverride) {
      const map = ensureInteractiveMap();
      if (!map) return;
      syncMapViewModeButtons('overview');
      const coords = state.spots.map(s => parseCoordPair(s.coords)).filter(Boolean);
      const mobileInsets = isMobileSheetViewport() ? getMobileMapVisualInsets(detentOverride) : null;
      // 調高近距離行程最大縮放上限（17.5），確保相距 < 200m 的 #1 與 #2 清楚拉開、輕鬆點選
      const fitMaxZoom = 17.5;

      const isGoogle = activeMapEngine === 'google' && map === gmapInstance;
      const animate = isGoogle ? animateGoogleMapCamera : animateLeafletMapCamera;

      if (coords.length === 0) {
        animate(map, 23.6978, 120.9605, 7, 600);
        showStatusPill('尚無已定位站點', 2000, 'neutral');
        return;
      }
      if (coords.length === 1) {
        panMapToLatLngSmart(map, coords[0], 15.5, detentOverride);
        return;
      }
      const pad = mobileInsets
        ? { top: mobileInsets.top + 14, right: 64, bottom: mobileInsets.bottom + 20, left: 24 }
        : { top: 45, right: 45, bottom: 45, left: 45 };
      const cam = computeBoundsCamera(coords, document.getElementById('interactiveMap'), pad, fitMaxZoom);
      animate(map, cam.lat, cam.lng, cam.zoom, 600);
    }

    // 按需單次 GPS 定位（停用耗電 watchPosition，採 getCurrentPosition + 15s 快取；等待時於 ⌖ 顯示呼吸脈衝，失敗則無縫聚焦目前站點）
    let userLocationMarker = null;
    function locateUserOnceOnMap(btnEl) {
      const btn = btnEl || document.getElementById('mobileLocateUserBtn');
      const map = ensureInteractiveMap();
      if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        focusSelectedMapMarker();
        return;
      }
      if (btn) btn.classList.add('is-locating');
      showStatusPill('定位中', 8000, 'loading', { tag: 'locate-me' });
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (btn) btn.classList.remove('is-locating');
          const lat = pos && pos.coords ? pos.coords.latitude : null;
          const lng = pos && pos.coords ? pos.coords.longitude : null;
          if (typeof lat !== 'number' || typeof lng !== 'number') {
            focusSelectedMapMarker();
            return;
          }
          if (map) {
            if (activeMapEngine === 'google' && map === gmapInstance && typeof gmapAdvancedMarkerCtor === 'function') {
              try {
                if (userLocationMarker) userLocationMarker.map = null;
                const dot = document.createElement('div');
                dot.style.cssText = 'width:16px;height:16px;border-radius:999px;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 0 0 5px rgba(37,99,235,0.24),0 2px 8px rgba(15,23,42,0.25);';
                userLocationMarker = new gmapAdvancedMarkerCtor({ map, position: { lat, lng }, content: dot, title: '我的位置', zIndex: 2800 });
              } catch (_) {}
            }
            panMapToLatLngSmart(map, [lat, lng], 15.5);
          }
          showStatusPill('已定位目前位置', 1500, 'ok', { tag: 'locate-me' });
        },
        () => {
          if (btn) btn.classList.remove('is-locating');
          focusSelectedMapMarker();
        },
        { enableHighAccuracy: true, timeout: 6500, maximumAge: 15000 }
      );
    }

    function focusSelectedMapMarker(detentOverride) {
      const map = ensureInteractiveMap();
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!map || !spot) return;
      const pair = parseCoordPair(spot.coords);
      if (!pair) {
        showStatusPill('此站點定位中 · 請稍候', 2400, 'warning');
        return;
      }
      lastFocusedSpotId = spot.id;
      const targetZoom = hasNearbyMapSpot(spot, 220) ? 16.8 : 15;
      panMapToLatLngSmart(map, pair, targetZoom, detentOverride);
    }

    // ==========================================
    // 10. 站點操作、留言、路線時間軸與精準匯出
    // ==========================================
    function formatSpotForDirectionsParam(spot) {
      if (!spot) return '';
      const name = String(spot.name || '').trim();
      const addr = String(spot.address || '').trim();
      if (name && addr) {
        // 附帶地址鎖定正確分店，避免同名店家被 Google 地圖導去其他縣市
        const normName = normalizeCityToken(name);
        const district = extractTaiwanDistrict(addr);
        if (district && !normName.includes(district)) {
          return `${name} ${addr}`;
        }
      }
      if (name) return name;
      if (spot.coords) return spot.coords;
      return '';
    }

    function scrollMobileListToSpot(spotId, highlight) {
      const listEl = document.getElementById('spotList');
      const scrollBody = document.getElementById('mobileSheetScrollBody');
      if (!listEl || !spotId) return;
      const row = listEl.querySelector(`[data-spot-id="${spotId}"]`);
      if (!row) return;
      if (scrollBody && isMobileSheetViewport()) {
        const bodyRect = scrollBody.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const relativeTop = scrollBody.scrollTop + (rowRect.top - bodyRect.top);
        const targetTop = Math.max(0, relativeTop - 14);
        if (typeof scrollBody.scrollTo === 'function') {
          scrollBody.scrollTo({ top: targetTop, behavior: 'smooth' });
        } else {
          scrollBody.scrollTop = targetTop;
        }
      } else if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (highlight) {
        const card = row.querySelector('.rb-spot-card');
        if (card) {
          if (typeof card.animate === 'function' && !prefersReducedMotion()) {
            card.getAnimations().forEach((a) => a.cancel());
            card.animate(
              [
                { transform: 'translate3d(0, 6px, 0) scale(0.985)', opacity: 0.72 },
                { transform: 'translate3d(0, 0, 0) scale(1.012)', opacity: 1, offset: 0.55 },
                { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
              ],
              { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          } else {
            card.classList.add('rb-reorder-highlight');
            setTimeout(() => card.classList.remove('rb-reorder-highlight'), 520);
          }
        }
      }
    }

    // 情境聚焦：行動端點擊地圖圖釘一律半展開並滑入「地點詳情」，消除模式誤差並自然引導使用者發現右側詳情頁
    function handleMapPinClick(spotId) {
      if (!state.spots.some(s => s.id === spotId)) return;
      const changed = state.selectedId !== spotId;
      if (changed) previewWeeklyDrawerOpen = false;
      state.selectedId = spotId;

      const isMobile = isMobileSheetViewport();

      renderSpotList();
      renderPreview({
        smoothRail: true,
        animateContent: changed
      });
      syncMapPinFocusState(spotId);

      if (!isMobile) {
        if (changed) scrollMobileListToSpot(spotId, true);
        return;
      }

      const alreadyOnDetail = getMobileExpandedPane() === 'detail';
      if (getMobileSheetDetent() !== 'half') {
        snapToDetent('half', 0, {
          pane: 'detail',
          recenterMap: false,
          resetDetailScroll: !alreadyOnDetail,
          guideToInfoCard: true,
          fromUserGesture: true
        });
      } else {
        setMobileExpandedPane('detail', false, {
          resetDetailScroll: !alreadyOnDetail,
          guideToInfoCard: true,
          fromUserGesture: true
        });
      }
      updateMobileSheetSummary();
      if (detailCarousel) detailCarousel.sync(getOrderedSpots(), spotId, true);
      const spot = state.spots.find(s => s.id === spotId);
      if (spot) focusSpotPairOnActiveMap(spot, 'half');
    }

    // 設計即引導：行動端點擊清單卡片 → 半展開露出地圖對焦 ＋ 橫向滑進詳情頁，讓使用者一次建立左右雙頁空間心智
    function handleSpotCardTap(id) {
      if (!state.spots.some(s => s.id === id)) return;
      if (isMobileSheetViewport()) {
        openSpotDetailFromList(id);
        return;
      }
      playCardTapFeedback(id);
      selectSpot(id, true);
    }

    function selectSpot(id, autoSwitchOnMobile) {
      if (!state.spots.some(s => s.id === id)) return;
      if (state.selectedId !== id) previewWeeklyDrawerOpen = false;
      state.selectedId = id;
      renderSpotList();
      renderPreview();
      syncMapPinFocusState(id);
      updateMobileSheetSummary();
      if (isMobileSheetViewport()) {
        if (autoSwitchOnMobile) {
          if (getMobileSheetDetent() === 'peek') {
            setMobileSheetDetent('half', { pane: 'detail', immediate: false, recenterMap: false });
          } else {
            setMobileExpandedPane('detail', false);
          }
        }
      } else if (autoSwitchOnMobile && window.innerWidth < 1024) {
        setMobileTab('map');
      }
    }

    function cssEscapeId(id) {
      return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
    }

    // 輕壓改動畫獨立 scale 屬性：CSS :active 的 transform: none !important 會連 WAAPI transform 一併蓋掉；click 時 playMicroMotion('toggle') 自 0.965 單段釋放
    function initToggleTactilePress() {
      if (document.body && document.body.dataset.togglePressBound === '1') return;
      if (document.body) document.body.dataset.togglePressBound = '1';
      let pressedBtn = null;
      let pressAnim = null;
      let releaseTimer = null;

      const releasePress = () => {
        if (releaseTimer) { clearTimeout(releaseTimer); releaseTimer = null; }
        const btn = pressedBtn;
        const anim = pressAnim;
        pressedBtn = null;
        pressAnim = null;
        if (!btn || !anim) return;
        // 已被 playMicroMotion 接手（animation 已 cancel）則不重複釋放
        if (anim.playState === 'idle') return;
        try { anim.cancel(); } catch (_) {}
        if (typeof btn.animate === 'function') {
          btn.animate(
            [{ scale: '0.965' }, { scale: '1' }],
            { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
        }
      };

      document.addEventListener('pointerdown', (e) => {
        if (prefersReducedMotion()) return;
        const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.rb-toggle-btn') : null;
        if (!btn || btn.disabled || typeof btn.animate !== 'function') return;
        if (btn.id === 'menuVoteBtn' || btn.id === 'menuCheckBtn') return;
        releasePress();
        btn.getAnimations().forEach((a) => a.cancel());
        pressedBtn = btn;
        pressAnim = btn.animate(
          [{ scale: '1' }, { scale: '0.965' }],
          { duration: 80, easing: 'ease-out', fill: 'forwards' }
        );
      }, { passive: true });

      // 抬指後若沒有後續 click 接手（例如拖出按鈕），220ms 內自動歸位
      document.addEventListener('pointerup', () => {
        if (!pressedBtn) return;
        if (releaseTimer) clearTimeout(releaseTimer);
        releaseTimer = setTimeout(releasePress, 220);
      }, { passive: true });
      document.addEventListener('pointercancel', releasePress, { passive: true });
      document.addEventListener('pointerleave', (e) => {
        if (pressedBtn && e.target === pressedBtn) releasePress();
      }, { passive: true, capture: true });
    }

    function toggleSpotCheck(id) {
      if (isMemoryReadOnly()) {
        triggerHaptic('error');
        return;
      }
      const spot = state.spots.find(s => s.id === id);
      if (!spot) return;
      captureReorderFlip(id, 0);
      spot.checked = !spot.checked;
      const isIncluded = spot.checked;
      triggerHaptic('damped');
      if (isIncluded) recordLocalActor('include-spot', spot);
      triggerHaptic(isIncluded ? 'medium' : 'selection');
      renderAll();
      saveState();
      const escId = cssEscapeId(id);
      const cardCheckboxWrap = document.querySelector(`#spotList [data-spot-id="${escId}"] .rb-checkbox-wrap`);
      const cardCbInput = cardCheckboxWrap ? cardCheckboxWrap.querySelector('input.rb-spot-checkbox') : null;
      const cardTickPath = cardCheckboxWrap ? cardCheckboxWrap.querySelector('.rb-check-tick') : null;
      playMicroMotion('toggle', cardCheckboxWrap, { iconEl: cardCbInput, isOn: isIncluded, colorVar: 'var(--status-ok)', checkPathEl: cardTickPath });
      const detailCheckBtn = state.selectedId === id ? document.getElementById('menuCheckBtn') : null;
      if (detailCheckBtn && isIncluded) {
        detailCheckBtn.classList.remove('is-mutual-nudge');
      }
      if (isIncluded) {
        dismissStatusMicroPillByTag('mutual-include');
      }
    }

    function toggleMenuSpotCheck() {
      if (!state.selectedId) return;
      toggleSpotCheck(state.selectedId);
    }

    function animateVoteCountOdometer(valEl, delta) {
      if (!valEl || !delta || prefersReducedMotion() || typeof valEl.animate !== 'function') return;
      valEl.getAnimations().forEach(a => a.cancel());
      const startY = delta > 0 ? 11 : -11;
      valEl.animate(
        [
          { transform: `translate3d(0, ${startY}px, 0)`, opacity: 0.25 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 }
        ],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
      );
    }

    // 冪等設定目前角色對指定地點的「想去」投票狀態（供重複分享自動投票與收回投票共用，絕不誤取消）
    function setSpotVoteForCurrentRole(id, shouldVote, options) {
      const opts = options || {};
      if (isMemoryReadOnly()) {
        return { ok: false, reason: 'readonly', changed: false, alreadyVoted: false, spot: null };
      }
      const spot = state.spots.find(s => s && s.id === id);
      if (!spot) {
        return { ok: false, reason: 'not-found', changed: false, alreadyVoted: false, spot: null };
      }

      const myRoleId = getActiveRoleId();
      const myName = getActiveRoleName();

      if (!spot.voters || typeof spot.voters !== 'object' || Array.isArray(spot.voters)) {
        spot.voters = {};
        if (typeof spot.votes === 'number' && spot.votes > 0) {
          for (let i = 0; i < spot.votes; i++) {
            spot.voters[`legacy_${i}`] = '早期旅伴';
          }
        }
      }

      const matchingLegacyKeys = Object.entries(spot.voters)
        .filter(([k, v]) => k !== 'p1' && k !== 'p2' && String(v || '').trim() === myName)
        .map(([k]) => k);
      const alreadyVoted = Boolean(spot.voters[myRoleId]) || matchingLegacyKeys.length > 0;
      matchingLegacyKeys.forEach((k) => { delete spot.voters[k]; });

      const wantVote = Boolean(shouldVote);
      if (wantVote && alreadyVoted) {
        spot.voters[myRoleId] = myName;
        return { ok: true, reason: 'already-voted', changed: false, alreadyVoted: true, spot };
      }
      if (!wantVote && !alreadyVoted) {
        return { ok: true, reason: 'not-voted', changed: false, alreadyVoted: false, spot };
      }

      if (wantVote) {
        spot.voters[myRoleId] = myName;
      } else {
        delete spot.voters[myRoleId];
      }

      const updatedInfo = getSpotVoteInfo(spot);
      spot.votes = updatedInfo.count;
      if (wantVote) {
        spot.lastVotedAt = Date.now();
      } else if (spot.votes === 0) {
        spot.lastVotedAt = 0;
      }
      delete spot.votedByMe;
      if (wantVote) recordLocalActor('vote-spot', spot);

      if (opts.fromQuickImport) {
        deferMapPanForModalClose = true;
        renderAll();
        deferMapPanForModalClose = false;
      } else {
        renderAll();
      }
      saveState();
      return { ok: true, reason: wantVote ? 'voted' : 'retracted', changed: true, alreadyVoted: false, spot };
    }

    function toggleVote(id) {
      if (isMemoryReadOnly()) {
        triggerHaptic('warning');
        return;
      }
      const spot = state.spots.find(s => s.id === id);
      if (!spot) return;

      const myRoleId = getActiveRoleId();
      const myName = getActiveRoleName();

      if (!spot.voters || typeof spot.voters !== 'object' || Array.isArray(spot.voters)) {
        spot.voters = {};
        if (typeof spot.votes === 'number' && spot.votes > 0) {
          for (let i = 0; i < spot.votes; i++) {
            spot.voters[`legacy_${i}`] = '早期旅伴';
          }
        }
      }

      captureReorderFlip(id, 0);

      // 檢查是否已投票（含舊字串鍵相容）並自動正規化至角色 ID（p1 / p2）
      const matchingLegacyKeys = Object.entries(spot.voters)
        .filter(([k, v]) => k !== 'p1' && k !== 'p2' && String(v || '').trim() === myName)
        .map(([k]) => k);
      const alreadyVoted = Boolean(spot.voters[myRoleId]) || matchingLegacyKeys.length > 0;
      matchingLegacyKeys.forEach((k) => { delete spot.voters[k]; });

      let added = false;
      if (alreadyVoted) {
        delete spot.voters[myRoleId];
        added = false;
      } else {
        spot.voters[myRoleId] = myName;
        added = true;
      }

      const updatedInfo = getSpotVoteInfo(spot);
      spot.votes = updatedInfo.count;
      if (added) {
        spot.lastVotedAt = Date.now();
      } else if (spot.votes === 0) {
        spot.lastVotedAt = 0;
      }
      delete spot.votedByMe;
      triggerHaptic('damped');
      if (added) recordLocalActor('vote-spot', spot);
      renderAll();
      saveState();
      const escId = cssEscapeId(id);
      const cardVoteBtn = document.querySelector(`#spotList [data-spot-id="${escId}"] [data-card-vote-btn]`);
      const cardHeartSvg = cardVoteBtn ? cardVoteBtn.querySelector('.rb-toggle-svg') : null;
      const detailVoteBtn = state.selectedId === id ? document.getElementById('menuVoteBtn') : null;
      const detailHeartSvg = detailVoteBtn ? document.getElementById('menuVoteSvg') : null;
      if (cardVoteBtn) {
        playMicroMotion('heart-toggle', cardVoteBtn, { iconEl: cardHeartSvg, isOn: added });
      }
      if (detailVoteBtn) {
        playMicroMotion('heart-toggle', detailVoteBtn, { iconEl: detailHeartSvg, isOn: added });
      }
      const detailVoteSlot = detailVoteBtn ? document.getElementById('menuVoteVotersInline') : null;
      if (detailVoteSlot) animateVoteCountOdometer(detailVoteSlot, added ? 1 : -1);
      if (added && spot.votes >= 2 && !spot.checked) {
        const viewingThisSpotDetail = state.selectedId === id
          && (isMobileSheetViewport() ? (getMobileExpandedPane() === 'detail' && getMobileSheetDetent() !== 'peek') : true);
        if (viewingThisSpotDetail) {
          const checkBtn = document.getElementById('menuCheckBtn');
          if (checkBtn) {
            if (mutualIncludeNudgeTimer) {
              clearTimeout(mutualIncludeNudgeTimer);
              mutualIncludeNudgeTimer = null;
            }
            checkBtn.classList.remove('is-mutual-nudge');
            void checkBtn.offsetWidth;
            checkBtn.classList.add('is-mutual-nudge');
            mutualIncludeNudgeTimer = setTimeout(() => {
              mutualIncludeNudgeTimer = null;
              checkBtn.classList.remove('is-mutual-nudge');
            }, 1800);
          }
        } else {
          maybeShowMutualIncludePill(spot);
        }
      }
    }

    function toggleMenuSpotVote() {
      if (!state.selectedId) return;
      toggleVote(state.selectedId);
    }

    let spotActionMenuTargetId = null;
    let spotActionMenuSourceKind = null;
    let spotActionMenuTriggerEl = null;
    let spotActionMenuLastOriginEl = null;
    let spotActionMenuSuppressGhostClick = false;
    let spotActionMenuGhostClickTimer = null;
    let lastDeletedSpotSnapshot = null;
    let deletedSpotUndoTimer = null;

    function armSpotActionMenuGhostClickShield() {
      spotActionMenuSuppressGhostClick = true;
      if (spotActionMenuGhostClickTimer) {
        clearTimeout(spotActionMenuGhostClickTimer);
      }
      spotActionMenuGhostClickTimer = setTimeout(() => {
        spotActionMenuSuppressGhostClick = false;
        spotActionMenuGhostClickTimer = null;
      }, 420);
    }

    function clearSpotActionMenuGhostClickShield() {
      spotActionMenuSuppressGhostClick = false;
      if (spotActionMenuGhostClickTimer) {
        clearTimeout(spotActionMenuGhostClickTimer);
        spotActionMenuGhostClickTimer = null;
      }
    }

    function clearDeletedSpotUndo() {
      if (deletedSpotUndoTimer) {
        clearTimeout(deletedSpotUndoTimer);
        deletedSpotUndoTimer = null;
      }
      lastDeletedSpotSnapshot = null;
      dismissStatusMicroPillByTag('undo-delete');
    }

    function closeSpotActionMenu(options) {
      const opts = options || {};
      const instant = Boolean(opts.instant);
      const backdrop = document.getElementById('spotActionMenuBackdrop');
      const popover = document.getElementById('spotActionMenuPopover');
      const detailDrawer = document.getElementById('detailActionMenuDrawer');
      const popState = popover ? (popover.dataset.lgMenuState || 'closed') : 'closed';
      const detailState = detailDrawer ? (detailDrawer.dataset.lgMenuState || 'closed') : 'closed';
      const isPopActive = Boolean(popover && (popState === 'open' || popState === 'opening' || popover.classList.contains('is-open')));
      const isDetailActive = Boolean(detailDrawer && (detailState === 'open' || detailState === 'opening' || detailDrawer.classList.contains('is-open')));
      const wasActiveMenu = Boolean(spotActionMenuTriggerEl || isPopActive || isDetailActive);
      if (opts.userDismiss && wasActiveMenu) {
        triggerHaptic('selection', { syncGesture: true });
      }
      if (spotActionMenuTriggerEl && spotActionMenuTriggerEl.isConnected) {
        spotActionMenuTriggerEl.setAttribute('aria-expanded', 'false');
      } else if (spotActionMenuTargetId) {
        const fallbackSel = spotActionMenuSourceKind === 'detail'
          ? '.rb-detail-edit-btn'
          : `#spotList [data-spot-id="${cssEscapeId(spotActionMenuTargetId)}"] button[onclick*="openSpotActionMenu"]`;
        const fallbackBtn = document.querySelector(fallbackSel);
        if (fallbackBtn) fallbackBtn.setAttribute('aria-expanded', 'false');
      }
      spotActionMenuTriggerEl = null;
      spotActionMenuTargetId = null;
      spotActionMenuSourceKind = null;
      if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.setAttribute('aria-hidden', 'true');
      }
      if (popover) {
        if (document.activeElement && popover.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        popover.setAttribute('aria-hidden', 'true');
        if (instant) {
          spotActionMenuLastOriginEl = null;
          popover.classList.remove('is-open');
        }
        if (isPopActive || popState === 'closing' || instant) {
          closeGlassMenu(popover, {
            instant,
            onClosed() {
              spotActionMenuLastOriginEl = null;
              popover.classList.remove('is-open');
              popover.setAttribute('aria-hidden', 'true');
            }
          });
        }
      }
      if (detailDrawer) {
        if (document.activeElement && detailDrawer.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        detailDrawer.setAttribute('aria-hidden', 'true');
        if (instant) {
          spotActionMenuLastOriginEl = null;
          detailDrawer.classList.remove('is-open');
        }
        if (isDetailActive || detailState === 'closing' || instant) {
          closeGlassMenu(detailDrawer, {
            instant,
            onClosed() {
              spotActionMenuLastOriginEl = null;
              detailDrawer.classList.remove('is-open');
              detailDrawer.setAttribute('aria-hidden', 'true');
            }
          });
        }
      }
      if (!popover && !detailDrawer) {
        spotActionMenuLastOriginEl = null;
      }
    }

    function openSpotActionMenu(e, spotId, sourceKind) {
      if (isMemoryReadOnly()) return;
      if (e && e.type === 'click' && spotActionMenuSuppressGhostClick) {
        clearSpotActionMenuGhostClickShield();
        return;
      }
      const resolvedId = spotId || state.selectedId;
      if (!resolvedId || !state.spots.some((s) => s && s.id === resolvedId)) return;
      const triggerEl = (e && e.currentTarget) || (e && e.target && typeof e.target.closest === 'function' ? e.target.closest('button') : null);
      const popover = document.getElementById('spotActionMenuPopover');
      const detailDrawer = document.getElementById('detailActionMenuDrawer');
      const backdrop = document.getElementById('spotActionMenuBackdrop');
      const isDetailSource = sourceKind === 'detail';
      const resolvedSourceKind = isDetailSource ? 'detail' : 'card';
      const activeContainer = isDetailSource ? detailDrawer : popover;
      if (!activeContainer || !triggerEl) return;

      const menuState = activeContainer.dataset.lgMenuState || 'closed';
      // 再次點擊同一顆「⋯」直接收合（詳情頁與清單卡片皆保證再次點擊即平滑反轉收回；收合中途再次點擊則即時反轉展開）
      const isAlreadyOpenDetail = isDetailSource && (
        menuState === 'open'
        || menuState === 'opening'
        || (menuState !== 'closing' && menuState !== 'closed' && activeContainer.classList.contains('is-open'))
      );
      const isAlreadyOpenCard = !isDetailSource
        && spotActionMenuTargetId === resolvedId
        && spotActionMenuSourceKind === resolvedSourceKind
        && (
          menuState === 'open'
          || menuState === 'opening'
          || (menuState !== 'closing' && menuState !== 'closed' && activeContainer.classList.contains('is-open'))
        );
      if (isAlreadyOpenDetail || isAlreadyOpenCard) {
        closeSpotActionMenu({ userDismiss: true });
        return;
      }

      closeAllCustomDropdowns();
      closeLgScrubPicker();
      if (!(menuState === 'closing' && spotActionMenuLastOriginEl === triggerEl)) {
        closeSpotActionMenu({ instant: true });
      }

      spotActionMenuTargetId = resolvedId;
      spotActionMenuSourceKind = resolvedSourceKind;
      spotActionMenuTriggerEl = triggerEl;
      spotActionMenuLastOriginEl = triggerEl;
      triggerEl.setAttribute('aria-expanded', 'true');
      triggerHaptic('light');

      if (isDetailSource) {
        if (previewWeeklyDrawerOpen) {
          previewWeeklyDrawerOpen = false;
          const curSpot = state.spots.find((s) => s && s.id === resolvedId) || null;
          renderPreviewWeeklyDrawer(curSpot, { animate: true });
        }
        const altMapBtn = document.getElementById('detailActionMenuAltMapBtn');
        const altMapLabel = document.getElementById('detailActionMenuAltMapLabel');
        if (altMapBtn) altMapBtn.classList.toggle('hidden', !hasChosenNavProvider());
        if (altMapLabel) altMapLabel.textContent = getNavProvider() === 'apple' ? '改用 Google 地圖開啟' : '改用 Apple 地圖開啟';
        detailDrawer.setAttribute('aria-hidden', 'false');
        detailDrawer.classList.add('is-open');
        const detailListEl = document.getElementById('detailActionMenuList');
        const visibleMenuItems = detailListEl
          ? Array.from(detailListEl.querySelectorAll('[role="menuitem"], .rb-spot-action-sep')).filter((item) => !item.classList.contains('hidden'))
          : [];
        visibleMenuItems.forEach((item, idx) => {
          item.setAttribute('data-glass-item', '');
          item.style.setProperty('--glass-i', String(idx));
        });
        openGlassMenu(detailDrawer, {
          mode: 'inline',
          opening: 'stretch',
          stageEl: document.getElementById('detailActionMenuStage'),
          glassEl: document.getElementById('detailActionMenuGlass'),
          listEl: detailListEl,
          originEl: triggerEl,
          items: visibleMenuItems,
          baseRadius: 20,
          openMarginTop: 12,
          isFramelessTrigger: false
        });
        return;
      }

      const vw = window.innerWidth || 390;
      const vh = window.innerHeight || 844;
      const altMapBtn = document.getElementById('spotActionMenuAltMapBtn');
      const altMapLabel = document.getElementById('spotActionMenuAltMapLabel');
      if (altMapBtn) altMapBtn.classList.add('hidden');
      if (altMapLabel) altMapLabel.textContent = getNavProvider() === 'apple' ? '改用 Google 地圖開啟' : '改用 Apple 地圖開啟';

      popover.setAttribute('data-menu-source', 'card');
      const rect = triggerEl.getBoundingClientRect();
      const menuW = popover.offsetWidth || 148;
      const menuH = popover.offsetHeight || 92;
      const gap = 6;
      const left = Math.max(12, Math.min(vw - menuW - 12, Math.round(rect.right - menuW)));
      const openAbove = (vh - rect.bottom) < (menuH + 24) && rect.top > (menuH + 24);
      const top = openAbove
        ? Math.max(12, Math.round(rect.top - menuH - gap))
        : Math.min(vh - menuH - 12, Math.round(rect.bottom + gap));

      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.transformOrigin = openAbove ? 'right bottom' : 'right top';
      popover.setAttribute('aria-hidden', 'false');
      if (backdrop) {
        backdrop.classList.add('is-open');
        backdrop.setAttribute('aria-hidden', 'false');
      }
      popover.classList.add('is-open');

      openGlassMenu(popover, {
        glassEl: document.getElementById('spotActionMenuGlass'),
        listEl: document.getElementById('spotActionMenuList'),
        originEl: triggerEl,
        baseRadius: 16,
        isFramelessTrigger: true
      });
    }

    function handleSpotActionMenuEdit() {
      const targetId = spotActionMenuTargetId;
      closeSpotActionMenu();
      if (targetId) openSpotModal(targetId);
    }

    function handleSpotActionMenuDelete() {
      const targetId = spotActionMenuTargetId;
      closeSpotActionMenu();
      if (targetId) deleteSpot(targetId);
    }

    function handleSpotActionMenuRefresh() {
      closeSpotActionMenu();
      retryCurrentSpotOpeningHours();
    }

    // 另一圖資跨平台檢視：目前為 Google 則改開 Apple，反之亦然（不改動本機預設導航）
    function handleSpotActionMenuAltMap() {
      const targetId = spotActionMenuTargetId;
      closeSpotActionMenu();
      const spot = state.spots.find(s => s.id === targetId);
      if (!spot) return;
      const url = getNavProvider() === 'apple' ? buildGoogleMapsSpotUrl(spot) : buildAppleMapsSpotUrl(spot);
      window.open(url, '_blank', 'noopener,noreferrer');
    }

    function deleteSpot(id) {
      const idx = state.spots.findIndex(s => s.id === id);
      if (idx < 0) return;
      const removed = state.spots[idx];
      const wasSelected = state.selectedId === id;
      const snapshotSpot = JSON.parse(JSON.stringify(removed));

      if (deletedSpotUndoTimer) clearTimeout(deletedSpotUndoTimer);
      lastDeletedSpotSnapshot = { spot: snapshotSpot, index: idx, wasSelected };
      deletedSpotUndoTimer = setTimeout(() => {
        deletedSpotUndoTimer = null;
        if (lastDeletedSpotSnapshot && lastDeletedSpotSnapshot.spot && lastDeletedSpotSnapshot.spot.id === snapshotSpot.id) {
          lastDeletedSpotSnapshot = null;
        }
      }, 30000);

      captureReorderFlip(id, 0);
      state.spots.splice(idx, 1);
      if (wasSelected) {
        state.selectedId = state.spots[Math.min(idx, state.spots.length - 1)]?.id || null;
        lastFocusedSpotId = null;
        previewWeeklyDrawerOpen = false;
      }
      if (lastOrderBeforeOptimize) clearUndoOptimizeState();
      saveState();
      triggerHaptic('damped');
      renderAll();

      const shortRemoved = smartShortSpotName(removed.name);
      showStatusPill(`已刪除「${shortRemoved}」`, 7000, 'neutral', {
        tag: 'undo-delete',
        showProgress: true,
        actionLabel: '復原',
        onAction() {
          undoDeleteSpot();
        },
        onDismiss() {
          if (lastDeletedSpotSnapshot && lastDeletedSpotSnapshot.spot && lastDeletedSpotSnapshot.spot.id === snapshotSpot.id) {
            lastDeletedSpotSnapshot = null;
            if (deletedSpotUndoTimer) {
              clearTimeout(deletedSpotUndoTimer);
              deletedSpotUndoTimer = null;
            }
          }
        }
      });
    }

    function undoDeleteSpot() {
      const snap = lastDeletedSpotSnapshot;
      if (!snap || !snap.spot) return;
      clearDeletedSpotUndo();
      if (state.spots.some((s) => s && s.id === snap.spot.id)) return;

      captureReorderFlip(snap.spot.id, 0);
      const insertAt = Math.max(0, Math.min(state.spots.length, snap.index));
      state.spots.splice(insertAt, 0, snap.spot);
      if (snap.wasSelected || !state.selectedId) {
        state.selectedId = snap.spot.id;
        lastFocusedSpotId = null;
      }
      if (lastOrderBeforeOptimize) clearUndoOptimizeState();
      saveState();
      triggerHaptic('confirm');
      renderAll();

      const shortName = smartShortSpotName(snap.spot.name);
      showStatusPill(`已復原「${shortName}」`, 1600, 'success', { tag: 'undo-delete' });
    }

    function addComment(e) {
      e.preventDefault();
      const input = document.getElementById('commentInput');
      const text = input ? input.value.trim() : '';
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!text || !spot) return;

      if (!Array.isArray(spot.comments)) spot.comments = [];
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      spot.comments.push({
        id: 'cmt-' + Date.now(),
        author: state.nickname,
        text,
        time: timeStr
      });
      input.value = '';
      triggerHaptic('tap');
      recordLocalActor('comment-spot', spot, text);
      saveState();
      renderSpotList();
      renderPreview();
      const commentListEl = document.getElementById('commentList');
      if (commentListEl) commentListEl.scrollTop = commentListEl.scrollHeight;
      if (sheetController && typeof sheetController.ensureFocusedInputVisible === 'function') {
        requestAnimationFrame(() => sheetController.ensureFocusedInputVisible());
      }
    }

    function renderTimeline() {
      if (isMobileSheetViewport()) return;
      const el = document.getElementById('routeTimeline');
      if (!el) return;
      const checked = state.spots.filter(s => s.checked);
      if (checked.length === 0) {
        el.innerHTML = '<span class="text-latte">請勾選左側地點以建立串聯路線</span>';
        return;
      }
      el.innerHTML = checked.map((spot, idx) => {
        let arrow = '';
        if (idx < checked.length - 1) {
          const leg = estimateLegTravel(spot, checked[idx + 1], state.travelMode);
          arrow = leg
            ? `<span class="text-[10px] text-roseDeep font-bold shrink-0 px-1">→ ${escapeHtml(leg.timeText)} →</span>`
            : '<span class="text-roseTea font-bold shrink-0">→</span>';
        }
        return `
          <button type="button" data-timeline-id="${spot.id}" onclick="selectSpot('${spot.id}', true)"
            class="rb-btn rb-btn-secondary px-2.5 py-1 rounded-full text-cocoa font-medium shrink-0 cursor-pointer">
            ${idx + 1}. ${escapeHtml(spot.name)}
          </button>
          ${arrow}
        `;
      }).join('');

      if (pendingFlipReorder && pendingFlipReorder.timelineRects && pendingFlipReorder.timelineRects.size > 0) {
        playFlipReorder(el, '[data-timeline-id]', 'data-timeline-id', pendingFlipReorder.timelineRects, pendingFlipReorder.movedSpotId, null);
      }
    }

    function setTravelMode(mode) {
      if (!['transit', 'walking', 'driving'].includes(mode)) return;
      const prevMode = state.travelMode;
      if (prevMode !== mode) {
        const modeIdxOrder = ['transit', 'walking', 'driving'];
        const prevIdx = modeIdxOrder.indexOf(prevMode);
        const nextIdx = modeIdxOrder.indexOf(mode);
        if (prevIdx >= 0 && nextIdx >= 0) {
          lastTravelModeDirection = nextIdx > prevIdx ? 1 : -1;
        }
        travelModeAnimToken++;
        triggerHaptic('tick');
        // 若抽屜展開後尚未量測過交通方式滑塊起點，先同步對齊舊按鈕位置再切入滑動動畫
        [
          { indId: 'mobileTravelModeIndicator', sel: `.mobile-mode-btn[data-mobile-mode="${prevMode}"]` },
          { indId: 'travelModeIndicator', sel: `.mode-btn[data-mode="${prevMode}"]` }
        ].forEach(({ indId, sel }) => {
          const ind = document.getElementById(indId);
          const prevBtn = document.querySelector(sel);
          if (ind && prevBtn && ind.dataset.lastLeft === undefined && prevBtn.offsetWidth > 0) {
            ind.dataset.lastLeft = String(prevBtn.offsetLeft);
            ind.style.width = `${prevBtn.offsetWidth}px`;
            ind.style.transform = `translate3d(${prevBtn.offsetLeft}px, 0, 0)`;
            ind.style.opacity = '1';
          }
        });
      }
      state.travelMode = mode;
      saveState();
      renderAll();
    }

    function updateModeButtons() {
      let activeBtn = null;
      document.querySelectorAll('.mode-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-mode') === state.travelMode;
        if (isActive) activeBtn = btn;
        btn.className = isActive
          ? 'mode-btn is-active rb-btn h-8 px-3.5 rounded-full text-xs font-semibold text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1.5'
          : 'mode-btn rb-btn h-8 px-3.5 rounded-full text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1.5';
      });
      let activeMobileModeBtn = null;
      document.querySelectorAll('.mobile-mode-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-mobile-mode') === state.travelMode;
        if (isActive) activeMobileModeBtn = btn;
        btn.className = isActive
          ? 'mobile-mode-btn is-active rb-btn h-8 rounded-full text-xs font-semibold text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1'
          : 'mobile-mode-btn rb-btn h-8 rounded-full text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1';
      });
      syncSegmentedIndicator('travelModeSegmented', 'travelModeIndicator', activeBtn);
      syncSegmentedIndicator('mobileTravelModeSegmented', 'mobileTravelModeIndicator', activeMobileModeBtn);
      syncNavProviderUI();
    }

    function openChainedRoute() {
      const allSpots = (Array.isArray(state.spots) ? state.spots : []).filter(Boolean);
      const checked = allSpots.filter(s => s.checked);
      if (allSpots.length === 0) {
        triggerHaptic('warning');
        showStatusPill('尚無站點 · 請先新增', 2200, 'warning');
        return;
      }
      triggerHaptic('tap');
      if (!hasChosenNavProvider()) {
        openNavProviderPrompt(() => openChainedRoute());
        return;
      }
      const provider = getNavProvider();
      const openUrl = (url) => window.open(url, '_blank', 'noopener,noreferrer');
      const isBrowseAll = checked.length === 0;

      // 無納入地點且僅 1 個候選地點：直接開啟外部地圖單點詳情頁，方便查看照片與評論
      if (isBrowseAll && allSpots.length === 1) {
        const singleUrl = provider === 'apple'
          ? buildAppleMapsSpotUrl(allSpots[0])
          : buildGoogleMapsSpotUrl(allSpots[0]);
        if (singleUrl && singleUrl !== '#') openUrl(singleUrl);
        return;
      }

      // 無納入地點且有 2 站以上：依「順路排程」純計算排序（不寫回原清單）並套用外部地圖站點上限保護
      let routeStops = checked;
      if (isBrowseAll) {
        const appleUnified = provider === 'apple' ? supportsAppleUnifiedUrls() : false;
        const maxStops = provider === 'apple' ? (appleUnified ? 14 : 2) : 10;
        let pool = allSpots;
        if (allSpots.length > maxStops) {
          pool = allSpots
            .map((spot, idx) => ({
              spot,
              idx,
              votes: getSpotVoteInfo(spot).count,
              hasCoords: Boolean(parseCoordPair(spot.coords)) ? 1 : 0
            }))
            .sort((a, b) => (b.votes - a.votes) || (b.hasCoords - a.hasCoords) || (a.idx - b.idx))
            .slice(0, maxStops)
            .map((item) => item.spot);
          if (provider !== 'apple' || appleUnified) {
            showStatusPill(`已帶入前 ${maxStops} 站`, 2600, 'neutral');
          }
        }
        routeStops = computeOptimalSpotOrder(pool).ordered;
      }

      if (provider === 'apple') {
        const unified = supportsAppleUnifiedUrls();
        const url = buildAppleMapsRouteUrl(routeStops, state.travelMode, unified);
        if (!url) return;
        if (routeStops.length > 2 && !unified) {
          showStatusPill('僅開啟起終點 · 多站需 iOS 18.4+', 3800, 'neutral');
        } else if (routeStops.length >= 3 && unified && String(state.travelMode || 'transit').toLowerCase() !== 'driving') {
          showStatusPill(`Apple 地圖改以開車顯示 ${routeStops.length} 站`, 3400, 'neutral');
        }
        openUrl(url);
        return;
      }

      if (routeStops.length === 1) {
        const destination = encodeURIComponent(formatSpotForDirectionsParam(routeStops[0]));
        openUrl(`https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=${encodeURIComponent(state.travelMode)}`);
        return;
      }
      const origin = encodeURIComponent(formatSpotForDirectionsParam(routeStops[0]));
      const destination = encodeURIComponent(formatSpotForDirectionsParam(routeStops[routeStops.length - 1]));
      const waypoints = routeStops.slice(1, -1).map(s => encodeURIComponent(formatSpotForDirectionsParam(s))).join('|');

      let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=${encodeURIComponent(state.travelMode)}`;
      if (waypoints) url += `&waypoints=${waypoints}`;
      openUrl(url);
    }

    function buildCurrentRoomShareUrl() {
      const room = state.roomId || '';
      const base = `${window.location.origin}${window.location.pathname}`;
      return room ? `${base}?room=${encodeURIComponent(room)}` : window.location.href;
    }

    async function shareCurrentRoomLink() {
      const shareUrl = buildCurrentRoomShareUrl();
      const titleText = getCurrentRoomName();
      const res = await shareContentOrCopy({
        title: titleText,
        text: `${titleText}（房號 #${state.roomId || ''}）`,
        url: shareUrl,
        copyText: shareUrl
      }, copyTextToClipboard);

      if (res.outcome === 'shared') {
        triggerHaptic('tick');
        playLiquidPulse(document.getElementById('shareRoomLinkBtn'), { holdSec: 0.14, maxGrowPx: 4 });
      } else if (res.outcome === 'copied') {
        triggerHaptic('tick');
        playLiquidPulse(document.getElementById('shareRoomLinkBtn'), { holdSec: 0.14, maxGrowPx: 4 });
        showStatusPill('已複製連結', 1500, 'ok', { tag: 'copy-link' });
      } else if (res.outcome === 'failed') {
        showStatusPill('無法複製 · 請手動複製網址', 2400, 'warning');
      }
    }

    function handlePwaShortcutAction(action) {
      if (action === 'add') {
        if (!isMemoryReadOnly()) openSpotModal();
        return;
      }
      if (action === 'new') {
        createNewRoom();
        return;
      }
      if (action === 'nav') {
        const ordered = getOrderedSpots();
        const firstRouted = ordered.find((s) => s && s.checked);
        if (!firstRouted) {
          if (isMobileSheetViewport()) {
            setMobileSheetDetent('half');
            setMobileExpandedPane('list');
          }
          showStatusPill(
            ordered.length === 0 ? '尚無站點 · 請先新增' : '請先排入至少 1 站',
            2000,
            'warning'
          );
          return;
        }
        state.selectedId = firstRouted.id;
        if (!hasChosenNavProvider()) {
          renderPreview({ animateContent: false });
          if (isMobileSheetViewport()) {
            setMobileSheetDetent('half');
            setMobileExpandedPane('detail');
          }
          openNavProviderPrompt(() => {
            const url = getNavProvider() === 'apple'
              ? buildAppleMapsSpotUrl(firstRouted)
              : buildGoogleMapsSpotUrl(firstRouted);
            if (url && url !== '#') window.open(url, '_blank', 'noopener,noreferrer');
          });
          return;
        }
        const navUrl = getNavProvider() === 'apple'
          ? buildAppleMapsSpotUrl(firstRouted)
          : buildGoogleMapsSpotUrl(firstRouted);
        if (navUrl && navUrl !== '#') {
          window.location.assign(navUrl);
        }
      }
    }

    function handleWarmPwaLaunch(launch) {
      if (!launch || !launch.search) return;
      // 1. 優先處理 Android focus-existing 喚醒帶入的 share_target
      const warmShareIntent = parseShareIntentFromSearch(launch.search);
      if (warmShareIntent) {
        const prelaunched = resolveViaWorker(warmShareIntent.rawQuery, { nocache: false });
        closeAllCustomDropdowns();
        closeSpotActionMenu();
        startShareQuickImport(warmShareIntent, prelaunched);
        return;
      }
      // 2. 處理桌面長按捷徑（?action=add / new / nav）
      const warmShortcut = consumePwaShortcutAction(launch.search);
      if (warmShortcut) {
        handlePwaShortcutAction(warmShortcut);
        return;
      }
      // 3. 處理從外部點擊共編邀請連結或通知喚醒既有視窗（?room=XXXXXX&spot=YYYY）
      try {
        const lp = new URLSearchParams(launch.search);
        const nextRoom = extractRoomCodeFromInput(lp.get('room') || '');
        const nextSpot = String(lp.get('spot') || '').trim();
        if (nextRoom && nextRoom !== state.roomId) {
          handlePushNotificationNavigate({ roomId: nextRoom, spotId: nextSpot });
        } else if (nextSpot) {
          handlePushNotificationNavigate({ roomId: state.roomId, spotId: nextSpot });
        }
      } catch (_) {}
    }

    async function copyItineraryText() {
      const checked = state.spots.filter(s => s.checked);
      if (checked.length === 0) {
        showStatusPill('請先排入至少 1 站', 2200, 'warning');
        return;
      }
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const modeMap = { transit: '🚇 大眾運輸', walking: '🚶 步行', driving: '🚗 開車 / 騎車' };
      const titleText = String(state.roomName || '').trim() || '行程規劃';
      const lines = [
        `${titleText}（${dateInfo.dateStr} ${dateInfo.weekdayLabel}）`,
        `交通方式：${modeMap[state.travelMode] || '🚇 大眾運輸'}`,
        '━━━━━━━━━━━━━━'
      ];

      checked.forEach((spot, idx) => {
        const dayHours = getSpotHoursForPlannedDate(spot);
        const hoursStr = dayHours
          ? (dayHours.isClosed ? `⚠️ ${dateInfo.shortDay}公休` : `${dateInfo.shortDay} ${dayHours.text}`)
          : '未提供';
        const ratingStr = spot.rating ? ` ⭐${spot.rating}` : '';
        const priceStr = spot.priceLevel ? ` 💰${normalizePriceLevel(spot.priceLevel)}` : '';
        lines.push(`${idx + 1}. ${spot.name}【${spot.category || '約會站點'}】${ratingStr}${priceStr}`);
        if (spot.phone) lines.push(`   📞 電話：${spot.phone}`);
        if (spot.address) lines.push(`   📍 地址：${spot.address}`);
        lines.push(`   🕒 營業時間：${hoursStr}`);
        if (spot.note) lines.push(`   📝 筆記：${spot.note}`);
        if (spot.url) lines.push(`   🗺️ 地圖：${spot.url}`);
        if (idx < checked.length - 1) {
          const leg = estimateLegTravel(spot, checked[idx + 1], state.travelMode);
          if (leg) lines.push(`   ↓ ${leg.icon} 預估移動 ${leg.timeText}（約 ${leg.distText}）`);
        }
      });

      lines.push('━━━━━━━━━━━━━━');
      lines.push(`🔗 共編連結：${buildCurrentRoomShareUrl()}`);

      const fullText = lines.join('\n');
      const res = await shareContentOrCopy({
        title: titleText,
        text: fullText,
        copyText: fullText
      }, copyTextToClipboard);

      if (res.outcome === 'shared') {
        triggerHaptic('tick');
      } else if (res.outcome === 'copied') {
        triggerHaptic('tick');
        showStatusPill('已複製行程', 1500, 'success', { tag: 'copy-itinerary' });
      } else if (res.outcome === 'failed') {
        showStatusPill('無法複製 · 請手動複製行程', 2400, 'warning');
      }
    }

    // 離開目前房間：關閉舊房間監聽並重置背景同步追蹤
    function detachCurrentRoom() {
      if (db && state.roomId) {
        try { db.ref(`rooms/${state.roomId}`).off(); } catch (e) {}
      }
      pendingLocalActorMeta = null;
      lastSyncedActorMeta = null;
      lastSeenRemoteActorTs = 0;
      resetBackgroundSyncTracker();
    }

    function updateRoomCodeDisplays(room) {
      const rcEl = document.getElementById('roomCodeDisplay');
      if (rcEl) rcEl.textContent = room;
      const syncRoomEl = document.getElementById('syncStatusRoomCode');
      if (syncRoomEl) syncRoomEl.textContent = room;
    }

    function writeRoomToUrl(room) {
      try {
        const params = new URLSearchParams(window.location.search);
        params.set('room', room);
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
      } catch (e) {}
    }

    function createNewRoom() {
      const newRoom = Math.random().toString(36).substring(2, 8).toUpperCase();
      detachCurrentRoom();
      state.roomId = newRoom;
      state.roomName = '';
      state.spots = [];
      state.selectedId = null;
      state.roles = {
        p1: { name: getRoleObj('p1').name, color: 'coral' },
        p2: { name: ROLE_META.p2.defaultName, color: 'mist-blue' }
      };
      state.activeRoleId = 'p1';
      saveRoleForRoom(newRoom, 'p1');
      rolePromptShownForRoom = newRoom;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      activeMobileTab = 'list';
      mobileTabScrollY.list = null;
      mobileTabScrollY.map = null;
      rememberRoomCode(newRoom);
      updateRoomCodeDisplays(newRoom);
      writeRoomToUrl(newRoom);

      saveState();
      renderAll();
      connectFirebaseBackground(newRoom);
      syncRoomPushSubscriptionIfEnabled({
        backendUrl: getActiveBackendUrl(),
        roomId: newRoom,
        role: 'p1'
      });
      clearAppBadgeAndUnread({
        backendUrl: getActiveBackendUrl(),
        roomId: newRoom,
        role: 'p1'
      });
      showStatusPill(`已建立新行程 #${newRoom}`, 1600, 'ok');
    }

    // 固定雙角色氣泡渲染：「點卡片＝選身分，點名稱膠囊 [ 鋐 ✎ ]＝直接原地改名」
    function renderRoleSwitcherPopover(isOnboarding) {
      const grid = document.getElementById('roleCardsGrid');
      const heading = document.getElementById('roleSwitcherHeading');
      if (!grid) return;

      if (heading) {
        heading.textContent = isOnboarding ? '選擇你的角色開始共編' : '切換共編角色';
      }

      const activeId = getActiveRoleId();
      grid.innerHTML = ['p1', 'p2'].map((rid) => {
        const role = getRoleObj(rid);
        const meta = ROLE_META[rid];
        const isSelected = rid === activeId;
        const isEditing = editingRoleId === rid;

        if (isEditing) {
          return `
            <div class="rb-role-card is-selected" data-role-id="${rid}" onclick="event.stopPropagation()">
              <div class="flex items-center justify-between gap-1.5">
                <span class="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[var(--ink-secondary)]">
                  <span class="rb-role-dot" data-role-color="${role.color}" aria-hidden="true"></span>
                  <span>${meta.slotLabel}</span>
                </span>
              </div>
              <form class="rb-role-inline-form" onsubmit="confirmInlineRoleRename(event, '${rid}')">
                <input id="roleInlineInput_${rid}" type="text" maxlength="16" required
                  value="${escapeHtml(role.name)}"
                  aria-label="修改${meta.slotLabel}名稱"
                  onkeydown="if(event.key==='Escape'){event.stopPropagation();cancelInlineRoleRename();}"
                  class="rb-role-inline-input" />
                <button type="submit" aria-label="儲存名稱" title="儲存名稱" class="rb-role-inline-save-btn">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                </button>
              </form>
            </div>
          `;
        }

        return `
          <div role="button" tabindex="0"
            class="rb-role-card ${isSelected ? 'is-selected' : ''}"
            data-role-id="${rid}"
            aria-pressed="${isSelected ? 'true' : 'false'}"
            onclick="selectRole('${rid}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectRole('${rid}');}">
            <div class="flex items-center justify-between gap-1.5 min-h-[20px]">
              <span class="inline-flex items-center gap-1.5 text-[10.5px] font-semibold ${isSelected ? 'text-[var(--ink-secondary)]' : 'text-[var(--ink-muted)]'}">
                <span class="rb-role-dot" data-role-color="${role.color}" aria-hidden="true"></span>
                <span>${meta.slotLabel}</span>
              </span>
              ${isSelected ? '<span class="text-[10px] font-bold text-[var(--accent-primary)]">目前</span>' : ''}
            </div>
            <button type="button" data-role-name-btn="${rid}" data-role-edit-btn="${rid}"
              onclick="event.stopPropagation(); startInlineRoleRename('${rid}')"
              aria-label="點擊直接修改「${escapeHtml(role.name)}」名稱" title="點擊直接改名"
              class="rb-role-name-trigger w-full">
              <span class="truncate">${escapeHtml(role.name)}</span>
              <svg class="w-3 h-3 shrink-0 opacity-65" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
              </svg>
            </button>
          </div>
        `;
      }).join('');

      syncNavProviderUI();
      syncRolePushToggleUI();
      if (editingRoleId) {
        requestAnimationFrame(() => {
          const inp = document.getElementById(`roleInlineInput_${editingRoleId}`);
          if (inp) {
            inp.focus();
            inp.select();
          }
        });
      }
    }

    function openRoleSwitcherPopover(isOnboarding) {
      editingRoleId = null;
      renderRoleSwitcherPopover(Boolean(isOnboarding));
      openCustomDropdown('roleSwitcher');
      syncRoleNavSlider(false);
      syncRoleThemeSlider(false);
      requestAnimationFrame(() => {
        syncRoleNavSlider(false);
        syncRoleThemeSlider(false);
      });
    }

    function toggleRoleSwitcherPopover() {
      const menu = document.getElementById('roleSwitcherPopover');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        editingRoleId = null;
        renderRoleSwitcherPopover(false);
      } else {
        editingRoleId = null;
      }
      toggleCustomDropdown('roleSwitcher');
      if (willOpen) {
        syncRoleNavSlider(false);
        syncRoleThemeSlider(false);
        requestAnimationFrame(() => {
          syncRoleNavSlider(false);
          syncRoleThemeSlider(false);
        });
      }
    }

    function syncRolePushToggleUI() {
      const tray = document.getElementById('rolePushTray');
      const btn = document.getElementById('rolePushToggleBtn');
      const hint = document.getElementById('rolePushStatusHint');
      if (!tray || !btn) return;
      const st = getPushStatus();
      tray.classList.toggle('hidden', !st.showToggle);
      if (!st.showToggle) return;

      if (st.enabled) {
        pushLastFailureHint = '';
      }
      btn.setAttribute('aria-checked', st.enabled ? 'true' : 'false');
      btn.disabled = pushToggleBusy;
      if (hint) {
        if (pushToggleBusy) {
          if (pushToggleStage === 'permission') {
            hint.textContent = '等待允許通知…';
          } else if (pushToggleStage === 'sw') {
            hint.textContent = '連線背景服務中…';
          } else if (pushToggleStage === 'subscribe') {
            hint.textContent = '註冊推播通道中…';
          } else if (pushToggleStage === 'sync') {
            hint.textContent = '同步裝置訂閱中…';
          } else if (pushToggleStage === 'disable') {
            hint.textContent = '關閉通知中…';
          } else {
            hint.textContent = '啟用通知中…';
          }
        } else if (st.permission === 'denied') {
          hint.textContent = st.isSamsung
            ? '已封鎖通知 · 請至三星瀏覽器或手機應用程式設定允許'
            : '已封鎖通知 · 請至瀏覽器或手機設定允許';
        } else if (st.enabled) {
          hint.textContent = '已開啟 · 對方新增或留言時提醒';
        } else if (pushLastFailureHint) {
          hint.textContent = pushLastFailureHint;
        } else {
          hint.textContent = '未開啟';
        }
      }
    }

    async function togglePartnerPushNotification() {
      if (pushToggleBusy) return;
      const st = getPushStatus();
      if (!st.showToggle) return;

      pushToggleBusy = true;
      pushLastFailureHint = '';
      pushToggleStage = st.enabled ? 'disable' : (st.permission === 'default' ? 'permission' : 'sw');

      // 最外層防卡死保險絲：任何平台原生 API 異常掛起都不會讓按鈕永久鎖死變暗
      let safetyTimer = null;
      try {
        const backendUrl = getActiveBackendUrl();
        const role = getActiveRoleId();
        // 先同步啟動授權／推播流程（確保 Notification.requestPermission 在按鈕被 disabled 前於同一手勢呼叫棧執行），再刷新忙碌態
        const opPromise = st.enabled
          ? (triggerHaptic('tap'), disableRoomPushNotifications({ backendUrl, roomId: state.roomId, role }))
          : enableRoomPushNotifications({
              backendUrl,
              roomId: state.roomId,
              role,
              onStage: (stage) => {
                if (!pushToggleBusy) return;
                pushToggleStage = stage;
                syncRolePushToggleUI();
              }
            });
        syncRolePushToggleUI();

        const safetyTimeout = new Promise((_, reject) => {
          safetyTimer = setTimeout(() => {
            const err = new Error('Push toggle safety timeout');
            err.name = 'OP_TIMEOUT';
            reject(err);
          }, 26000);
        });

        const res = await Promise.race([opPromise, safetyTimeout]);
        if (st.enabled) {
          pushLastFailureHint = '';
          showStatusPill('已關閉更新通知', 1600, 'neutral', { tag: 'push-toggle' });
        } else if (res && res.ok) {
          pushLastFailureHint = '';
          triggerHaptic('tick');
          showStatusPill('已開啟更新通知', 1800, 'success', { tag: 'push-toggle' });
        } else if (res && res.reason === 'denied') {
          pushLastFailureHint = res.browser === 'samsung'
            ? '已封鎖通知 · 請至三星瀏覽器或手機應用程式設定允許'
            : '已封鎖通知 · 請至網站或手機設定允許後重試';
          showStatusPill('通知已封鎖 · 見下方設定說明', 3400, 'warning', { tag: 'push-perm' });
        } else if (res && (res.reason === 'perm_timeout' || res.reason === 'prompt_suppressed')) {
          if (res.browser === 'samsung' && res.standalone) {
            pushLastFailureHint = '三星主畫面版未彈出授權 · 請改於三星分頁或 Chrome 開啟';
            showStatusPill('請改用一般分頁開啟通知', 3400, 'warning', { tag: 'push-perm' });
          } else if (res.browser === 'samsung') {
            pushLastFailureHint = '三星瀏覽器未彈出授權 · 請檢查網站與手機通知設定';
            showStatusPill('未彈出授權 · 請見下方說明', 3400, 'warning', { tag: 'push-perm' });
          } else {
            const code = res.errorCode || 'PERM_TIMEOUT';
            console.warn('[Push] permission prompt suppressed/timeout:', code);
            pushLastFailureHint = '瀏覽器未彈出授權 · 請確認手機與網站通知設定';
            showStatusPill('未彈出授權 · 請見下方說明', 3400, 'warning', { tag: 'push-perm' });
          }
        } else if (res && res.reason === 'dismissed') {
          pushLastFailureHint = '尚未允許通知 · 點擊可再試一次';
          showStatusPill('尚未允許通知 · 可再試一次', 2400, 'neutral', { tag: 'push-perm' });
        } else if (res && res.reason === 'sw_unavailable') {
          pushLastFailureHint = '背景服務尚未就緒 · 請重開頁面後再試';
          showStatusPill('通知服務未就緒 · 請重開畫面', 3200, 'warning', { tag: 'push-perm' });
        } else if (res && res.errorCode === 'SUB_TIMEOUT') {
          pushLastFailureHint = res.browser === 'samsung'
            ? '推播註冊逾時 · 請確認網路或改用 Chrome'
            : '推播註冊逾時 · 請確認網路後重試';
          showStatusPill('通知連線逾時 · 請稍後重試', 3200, 'warning', { tag: 'push-perm' });
        } else {
          const code = (res && (res.errorCode || res.reason)) || 'ERR';
          console.warn('[Push] subscribe failed:', code);
          pushLastFailureHint = '無法開啟通知 · 請確認權限與網路後重試';
          showStatusPill('無法開啟通知 · 請稍後重試', 3200, 'warning', { tag: 'push-perm' });
        }
      } catch (err) {
        const code = (err && err.name) || 'ERR';
        console.warn('[Push] subscribe error:', code, err);
        pushLastFailureHint = '開啟通知逾時或失敗 · 請稍後重試';
        showStatusPill('無法開啟通知 · 請稍後重試', 3200, 'warning', { tag: 'push-perm' });
      } finally {
        if (safetyTimer) clearTimeout(safetyTimer);
        pushToggleBusy = false;
        pushToggleStage = '';
        syncRolePushToggleUI();
      }
    }

    function selectRole(roleId) {
      if (roleId !== 'p1' && roleId !== 'p2') return;
      const prevRole = state.activeRoleId;
      const changed = prevRole !== roleId;
      editingRoleId = null;
      state.activeRoleId = roleId;
      saveRoleForRoom(state.roomId, roleId);
      syncActiveRoleHeaderUI();
      renderRoleSwitcherPopover(false);

      const cardEl = document.querySelector(`#roleCardsGrid .rb-role-card[data-role-id="${roleId}"]`);
      if (cardEl) playMicroMotion('optical-release', cardEl);

      if (changed) {
        renderSpotList();
        renderPreview({ skipCarouselSync: true });
        syncRoomPushSubscriptionIfEnabled({
          backendUrl: getActiveBackendUrl(),
          roomId: state.roomId,
          role: roleId,
          previousRoomId: state.roomId,
          previousRole: prevRole
        });
        clearAppBadgeAndUnread({
          backendUrl: getActiveBackendUrl(),
          roomId: state.roomId,
          role: roleId
        });
        setTimeout(() => { maybeOpenNextPendingQuickImport(); }, 180);
      }
    }

    function startInlineRoleRename(roleId) {
      if (roleId !== 'p1' && roleId !== 'p2') return;
      // 點擊名字直接改名：若該角色尚未選中，先一併切換為該身分再立即進入原地輸入態
      if (state.activeRoleId !== roleId) {
        state.activeRoleId = roleId;
        saveRoleForRoom(state.roomId, roleId);
        syncActiveRoleHeaderUI();
        renderSpotList();
        renderPreview({ skipCarouselSync: true });
      }
      editingRoleId = roleId;
      renderRoleSwitcherPopover(false);
    }

    function cancelInlineRoleRename() {
      editingRoleId = null;
      renderRoleSwitcherPopover(false);
    }

    function confirmInlineRoleRename(e, roleId) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (roleId !== 'p1' && roleId !== 'p2') return;
      const inp = document.getElementById(`roleInlineInput_${roleId}`);
      const nextName = inp ? inp.value.trim() : '';
      if (!nextName) {
        if (inp) triggerShake(inp);
        return;
      }

      const prevName = getRoleObj(roleId).name;
      if (!state.roles) state.roles = normalizeRoomRoles(null, state.spots);
      state.roles[roleId] = { name: nextName, color: ROLE_META[roleId].color };

      // 同步將舊版字串鍵平滑升級為角色 ID 鍵，確保全站票數即時換名不遺失
      (state.spots || []).forEach((spot) => {
        if (!spot || !spot.voters || typeof spot.voters !== 'object') return;
        let matchedLegacy = false;
        Object.entries(spot.voters).forEach(([k, v]) => {
          if (k !== 'p1' && k !== 'p2' && String(v || '').trim() === prevName) {
            delete spot.voters[k];
            matchedLegacy = true;
          }
        });
        if (spot.voters[roleId] || matchedLegacy) {
          spot.voters[roleId] = nextName;
        }
      });

      editingRoleId = null;
      saveRoleForRoom(state.roomId, roleId);
      syncActiveRoleHeaderUI();
      if (db && state.roomId) {
        db.ref(`rooms/${state.roomId}/roles/${roleId}/name`).set(nextName).catch(() => {});
      }
      saveState();
      renderAll();
      renderRoleSwitcherPopover(false);
      showStatusPill(`已更名為「${nextName}」`, 1450, 'ok');
    }

    let lastResizeWindowWidth = window.innerWidth;
    let lastResizeWindowHeight = window.innerHeight;
    let mapInvalidateTimer = null;

    function isAnyModalCurrentlyOpen() {
      return ['spotModal', 'shareQuickImportModal', 'navProviderPromptModal'].some((id) => {
        const el = document.getElementById(id);
        return el && el.classList.contains('is-open');
      });
    }

    function handleViewportLayoutRefresh(forceRecalc) {
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      const widthChanged = Math.abs(curW - lastResizeWindowWidth) > 2;
      const largeHeightChanged = Math.abs(curH - lastResizeWindowHeight) > 120;

      // Safari 底部網址列縮放防跳動：僅於寬度改變或高度變動超過 120px（如螢幕旋轉）時才重算抽屜錨點
      if (!forceRecalc && !widthChanged && !largeHeightChanged) {
        return;
      }

      // 過濾手機軟鍵盤彈出/收合造成的純高度 resize，避免背景重繪地圖與元件導致輸入框彈窗閃爍
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isEditingInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if (!forceRecalc && !widthChanged && (isAnyModalCurrentlyOpen() || isEditingInput)) {
        return;
      }

      lastResizeWindowWidth = curW;
      lastResizeWindowHeight = curH;

      syncAllSegmentedIndicators();
      if (detailCarousel) detailCarousel.refreshMetrics();
      if ((forceRecalc || widthChanged) && (gmapInstance || mapInstance)) {
        if (mapInvalidateTimer) clearTimeout(mapInvalidateTimer);
        mapInvalidateTimer = setTimeout(() => {
          invalidateInteractiveMapSize();
        }, 120);
      }
    }

    window.addEventListener('resize', () => handleViewportLayoutRefresh(false));
    window.addEventListener('orientationchange', () => {
      setTimeout(() => handleViewportLayoutRefresh(true), 120);
    });


    // ==========================================
    // 11. 統一動態引擎、點開式氣泡、無冷啟動彈窗與頂部淺色液態玻璃微狀態膠囊
    // ==========================================
    let lastSpotListSignature = '';
    let lastRenderedSpotIdSet = new Set();
    let lastRenderedCommentMeta = { spotId: '', count: 0 };
    let pendingFlipReorder = null;
    let lastTravelModeDirection = 1;
    let travelModeAnimToken = 0;
    let deferMapPanForModalClose = false;
    let postModalRenderTimer = null;
    let postModalAfterCloseTimer = null;

    let postModalBeat3Timer = null;

    // 三拍引導式過場動畫（Guided Handoff）：徹底拆開彈窗關閉、DOM 更新、抽屜滑升與地圖運鏡，避免 0ms/240ms 五車連環撞
    //   第 1 拍（0–230ms）：主執行緒 100% 留給彈窗純 GPU 滑落退場，同步掛起 modal-close 鎖擋掉背景抓取搶幀
    //   第 2 拍（230ms）：彈窗收妥後執行增量渲染（複用地圖舊圖釘）→ 展開抽屜並滑捲高亮新卡片
    //   第 3 拍（410ms）：畫面穩住後由地圖單段運鏡聚焦新站點 ＋ 動態島輕報結果
    function schedulePostModalRender(options) {
      const opts = options || {};
      if (postModalRenderTimer) clearTimeout(postModalRenderTimer);
      if (postModalAfterCloseTimer) clearTimeout(postModalAfterCloseTimer);
      if (postModalBeat3Timer) clearTimeout(postModalBeat3Timer);

      const modalExitMs = prefersReducedMotion() ? 60 : 230;
      setMotionBusy('modal-close', true);

      postModalRenderTimer = setTimeout(() => {
        postModalRenderTimer = null;
        setMotionBusy('modal-close', false);

        deferMapPanForModalClose = true;
        renderAll();
        deferMapPanForModalClose = false;

        requestAnimationFrame(() => {
          if (typeof opts.afterClose === 'function') {
            opts.afterClose();
            if (opts.toastMessage) showStatusPill(opts.toastMessage);
            return;
          }
          const targetId = opts.scrollToSpotId || state.selectedId;
          const targetSpot = state.spots.find(s => s.id === targetId);
          if (targetSpot) {
            if (isMobileSheetViewport() && getMobileSheetDetent() === 'peek') {
              setMobileSheetDetent('half', { pane: 'list', recenterMap: false });
            }
            if (isMobileSheetViewport()) {
              scrollMobileListToSpot(targetSpot.id, true);
            }
          }

          postModalBeat3Timer = setTimeout(() => {
            postModalBeat3Timer = null;
            const liveSpot = state.spots.find(s => s.id === targetId);
            if (liveSpot) {
              focusSpotPairOnActiveMap(liveSpot, isMobileSheetViewport() ? 'half' : undefined);
              if (typeof animateNewMapPinsEntrance === 'function') {
                requestAnimationFrame(() => animateNewMapPinsEntrance([liveSpot.id]));
              }
            }
            if (opts.toastMessage) {
              showStatusPill(opts.toastMessage);
            }
          }, prefersReducedMotion() ? 40 : 180);
        });
      }, modalExitMs);
    }

    function captureReorderFlip(movedSpotId, direction) {
      const spotRects = new Map();
      const listEl = document.getElementById('spotList');
      if (listEl) {
        listEl.querySelectorAll('[data-spot-id]').forEach((node) => {
          const id = node.getAttribute('data-spot-id');
          if (id) spotRects.set(id, node.getBoundingClientRect());
        });
      }
      const timelineRects = new Map();
      const timelineEl = document.getElementById('routeTimeline');
      if (timelineEl) {
        timelineEl.querySelectorAll('[data-timeline-id]').forEach((node) => {
          const id = node.getAttribute('data-timeline-id');
          if (id) timelineRects.set(id, node.getBoundingClientRect());
        });
      }
      pendingFlipReorder = {
        spotRects,
        timelineRects,
        movedSpotId: movedSpotId || null,
        direction: direction || 0
      };
    }

    function playFlipReorder(container, selector, attrName, oldRects, movedSpotId, highlightChildSelector, moveDirection) {
      if (!container || !oldRects || oldRects.size === 0) return;
      const rowMap = new Map();
      const firstTopMap = new Map();
      container.querySelectorAll(selector).forEach((el) => {
        const id = el.getAttribute(attrName);
        if (!id) return;
        const prev = oldRects.get(id);
        if (prev && typeof prev.top === 'number') {
          rowMap.set(id, el);
          firstTopMap.set(id, prev.top);
        }
      });
      runFlipTransition(rowMap, firstTopMap, {
        primaryId: movedSpotId,
        direction: moveDirection || 0
      });
    }

    function playDirectionalOrderAnim(el, direction) {
      if (!el || !direction) return;
      playMicroMotion('badge-roll', el, { direction });
    }

    // ==========================================
    // 11.2 本機行程櫃（Trip Cabinet）＋ 編輯區 / 歷史回憶（>30天）唯讀懷舊模式
    // ==========================================
    const CABINET_STORAGE_KEY = 'date_map_cabinet_v1';
    const MEMORY_ARCHIVE_DAYS = 30;

    function parseLocalDateMidnight(dateStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d, 0, 0, 0, 0);
    }

    function getDaysDiffFromToday(dateStr) {
      const target = parseLocalDateMidnight(dateStr);
      if (!target) return 0;
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return Math.round((today.getTime() - target.getTime()) / 86400000); // >0 表示過去幾天；<0 表示倒數幾天
    }

    function isTripMemoryArchived(dateStr) {
      return getDaysDiffFromToday(dateStr) > MEMORY_ARCHIVE_DAYS;
    }

    function isMemoryReadOnly() {
      return isTripMemoryArchived(state.plannedDate) && !state.memoryEditUnlocked;
    }

    function syncAppThemeColor(options) {
      const dark = isDarkTheme();
      if (document.body.classList.contains('is-sorting-spots')) {
        setAppThemeColor(dark ? 'dark-sort-dim' : 'sort-dim', options);
        return;
      }
      const mem = isMemoryReadOnly();
      setAppThemeColor(dark ? (mem ? 'dark-memory' : 'dark') : (mem ? 'memory' : 'default'), options);
    }

    function syncMemoryModeUI() {
      const archived = isTripMemoryArchived(state.plannedDate);
      const readOnly = archived && !state.memoryEditUnlocked;
      document.body.classList.toggle('is-memory-mode', readOnly);
      syncAppThemeColor({ immediate: true });
      syncGlassTheme();

      const unlockWrap = document.getElementById('memoryUnlockWrap');
      const unlockBtn = document.getElementById('memoryUnlockBtn');
      if (unlockWrap) unlockWrap.classList.toggle('hidden', !archived);
      if (unlockBtn) {
        unlockBtn.textContent = state.memoryEditUnlocked ? '恢復唯讀回憶檢視' : '暫時解鎖編輯';
      }
    }

    function toggleMemoryEditUnlock() {
      if (!isTripMemoryArchived(state.plannedDate)) return;
      state.memoryEditUnlocked = !state.memoryEditUnlocked;
      syncMemoryModeUI();
      renderSpotList();
      showStatusPill(
        state.memoryEditUnlocked ? '已解鎖回憶編輯' : '已恢復回憶唯讀',
        1500,
        'ok',
        { tag: 'memory-edit' }
      );
    }

    function deriveCurrentTripTitle() {
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const cityRe = /(臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)/;
      const freq = new Map();
      spots.forEach((s) => {
        const m = String((s && s.address) || '').match(cityRe);
        if (m) {
          const city = m[1].replace(/^臺/, '台');
          freq.set(city, (freq.get(city) || 0) + 1);
        }
      });
      let topCity = '';
      let topCnt = 0;
      freq.forEach((cnt, name) => {
        if (cnt > topCnt) { topCnt = cnt; topCity = name; }
      });
      if (topCity) return `${topCity}約會`;
      if (spots.length > 0 && spots[0].name) return String(spots[0].name).slice(0, 12);
      return '約會行程';
    }

    function loadTripCabinet() {
      try {
        const raw = safeGetStorage(CABINET_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((x) => x && x.roomId) : [];
      } catch {
        return [];
      }
    }

    function saveTripCabinet(list) {
      try {
        safeSetStorage(CABINET_STORAGE_KEY, JSON.stringify((list || []).slice(0, 40)));
      } catch {}
    }

    function upsertCabinetRecord() {
      if (!state.roomId) return;
      const list = loadTripCabinet();
      const idx = list.findIndex((item) => item.roomId === state.roomId);
      const nextRec = {
        roomId: state.roomId,
        title: getCurrentRoomName(),
        date: state.plannedDate || getLocalDateString(),
        spotCount: Array.isArray(state.spots) ? state.spots.length : 0,
        lastVisited: Date.now()
      };
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...nextRec };
      } else {
        list.unshift(nextRec);
      }
      list.sort((a, b) => (b.lastVisited || 0) - (a.lastVisited || 0));
      saveTripCabinet(list);
    }

    function removeCabinetRecord(roomId) {
      if (!roomId) return;
      const list = loadTripCabinet().filter((item) => item.roomId !== roomId);
      saveTripCabinet(list);
      renderTripCabinetPopover();
      showStatusPill(`已移除本機行程 #${roomId}`, 1800, 'neutral');
    }

    function formatCabinetDateTag(dateStr) {
      const daysPast = getDaysDiffFromToday(dateStr);
      if (daysPast < 0) return `倒數 ${Math.abs(daysPast)} 天`;
      if (daysPast === 0) return '就是今天';
      return `${daysPast} 天前`;
    }

    function renderTripCabinetPopover() {
      const container = document.getElementById('tripCabinetList');
      if (!container) return;
      upsertCabinetRecord();
      const list = loadTripCabinet();
      const editable = list.filter((rec) => !isTripMemoryArchived(rec.date));
      const memories = list.filter((rec) => isTripMemoryArchived(rec.date));

      const renderRow = (rec, isMem) => {
        const isCurrent = rec.roomId === state.roomId;
        const dateTag = formatCabinetDateTag(rec.date);
        return `
          <div class="rb-cabinet-row ${isCurrent ? 'is-active' : ''} ${isMem ? 'is-memory' : ''}"
            data-cabinet-room="${escapeHtml(rec.roomId)}"
            onclick="switchToRoom('${escapeHtml(rec.roomId)}')">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-xs font-bold text-[var(--ink-primary)] truncate">${escapeHtml(rec.title || '約會行程')}</span>
                ${isCurrent ? '' : `<span class="text-[10px] font-mono font-semibold text-[var(--ink-muted)] shrink-0">#${escapeHtml(rec.roomId)}</span>`}
              </div>
              <div class="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-[var(--ink-secondary)] tabular-nums">
                <span>${escapeHtml(rec.date || '')}</span>
                <span class="opacity-40">·</span>
                <span class="${isMem ? 'text-[#9A5F21] font-semibold' : ''}">${escapeHtml(dateTag)}</span>
                <span class="opacity-40">·</span>
                <span>${Number(rec.spotCount) || 0} 站</span>
              </div>
            </div>
            ${!isCurrent ? `
              <button type="button" onclick="event.stopPropagation(); removeCabinetRecord('${escapeHtml(rec.roomId)}')"
                aria-label="從本機清單移除 ${escapeHtml(rec.roomId)}" title="僅從本機清單移除（不影響雲端原房間）"
                class="rb-btn rb-ghost-icon-btn w-6 h-6 shrink-0">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
              </button>
            ` : '<span class="text-[10px] font-bold text-[var(--accent-primary)] shrink-0 px-1">目前</span>'}
          </div>
        `;
      };

      let html = '';
      if (editable.length > 0) {
        html += `
          <div data-cabinet-section="editable">
            <div class="rb-cabinet-section-label">
              <span>規劃中</span>
              <span>${editable.length} 筆</span>
            </div>
            <div class="rb-cabinet-list">${editable.map((r) => renderRow(r, false)).join('')}</div>
          </div>
        `;
      }
      if (memories.length > 0) {
        html += `
          <div data-cabinet-section="memory">
            <div class="rb-cabinet-section-label">
              <span class="text-[#9A5F21]">歷史回憶（超過 30 天）</span>
              <span class="text-[#9A5F21]">${memories.length} 筆</span>
            </div>
            <div class="rb-cabinet-list">${memories.map((r) => renderRow(r, true)).join('')}</div>
          </div>
        `;
      }
      if (!html) {
        html = '<p class="text-xs text-[var(--ink-muted)] text-center py-2">尚無行程紀錄</p>';
      }
      container.innerHTML = html;
      syncMemoryModeUI();
    }

    function extractRoomCodeFromInput(raw) {
      const str = String(raw || '').trim();
      if (!str) return '';
      const urlMatch = str.match(/[?&]room=([a-zA-Z0-9]{4,12})/i);
      if (urlMatch) return urlMatch[1].toUpperCase();
      const cleaned = str.replace(/^#/, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return cleaned.length >= 4 && cleaned.length <= 12 ? cleaned : '';
    }

    function toggleJoinRoomInlineBox() {
      const box = document.getElementById('joinRoomInlineBox');
      const inp = document.getElementById('joinRoomInput');
      if (!box) return;
      const willShow = box.classList.contains('hidden');
      box.classList.toggle('hidden', !willShow);
      if (willShow && inp) {
        inp.value = '';
        requestAnimationFrame(() => inp.focus());
      }
    }

    function handleJoinRoomSubmit(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const inp = document.getElementById('joinRoomInput');
      const code = extractRoomCodeFromInput(inp ? inp.value : '');
      if (!code) {
        if (inp) triggerShake(inp);
        showStatusPill('請輸入 6 碼房號或連結', 2200, 'warning');
        return;
      }
      switchToRoom(code);
    }

    function switchToRoom(targetRoomId, options) {
      const cleanRoom = extractRoomCodeFromInput(targetRoomId);
      if (!cleanRoom) return;
      if (cleanRoom === state.roomId) {
        closeAllCustomDropdowns();
        return;
      }
      detachCurrentRoom();
      state.roomId = cleanRoom;
      state.roomName = '';
      state.memoryEditUnlocked = false;
      state.selectedId = null;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      rememberRoomCode(cleanRoom);
      updateRoomCodeDisplays(cleanRoom);
      writeRoomToUrl(cleanRoom);

      const localSaved = safeGetStorage(`dp_room_${cleanRoom}`);
      let loadedRoles = null;
      if (localSaved) {
        try {
          const parsed = JSON.parse(localSaved);
          state.spots = Array.isArray(parsed.spots) ? parsed.spots : [];
          state.roomName = typeof parsed.roomName === 'string' ? parsed.roomName.trim() : '';
          state.travelMode = parsed.travelMode || 'transit';
          state.plannedDate = parsed.plannedDate || getLocalDateString();
          if (parsed.roles) loadedRoles = parsed.roles;
        } catch {
          state.spots = [];
          state.roomName = '';
          state.plannedDate = getLocalDateString();
        }
      } else {
        state.spots = [];
        state.roomName = '';
        state.plannedDate = getLocalDateString();
      }
      state.roles = normalizeRoomRoles(loadedRoles, state.spots);
      const savedRole = readSavedRoleForRoom(cleanRoom);
      state.activeRoleId = savedRole || 'p1';
      if (state.spots.length > 0) state.selectedId = state.spots[0].id;

      closeAllCustomDropdowns();
      renderAll();
      connectFirebaseBackground(cleanRoom, { shouldPromptRoleOnFirstLoad: !savedRole });
      syncRoomPushSubscriptionIfEnabled({
        backendUrl: getActiveBackendUrl(),
        roomId: cleanRoom,
        role: state.activeRoleId
      });
      clearAppBadgeAndUnread({
        backendUrl: getActiveBackendUrl(),
        roomId: cleanRoom,
        role: state.activeRoleId
      });
      pendingQuickImportQueue = [];
      dismissedPendingImportIds.clear();
      preferredPendingQuickImportId = '';
      quickImportBatchAddedIds = [];
      if (pendingQuickImportNextTimer) {
        clearTimeout(pendingQuickImportNextTimer);
        pendingQuickImportNextTimer = 0;
      }
      if (!options || !options.silent) {
        showStatusPill(`已切換至行程 #${cleanRoom}`, 1450, 'ok');
      }
    }

    function cloneTripAsNewRoom() {
      const sourceSpots = structuredClone(state.spots || []);
      const newRoom = Math.random().toString(36).substring(2, 8).toUpperCase();
      detachCurrentRoom();
      state.roomId = newRoom;
      state.roomName = '';
      state.plannedDate = getLocalDateString();
      state.memoryEditUnlocked = false;
      state.spots = sourceSpots.map((s, idx) => ({
        ...s,
        id: `spot-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
      }));
      state.selectedId = state.spots.length > 0 ? state.spots[0].id : null;
      state.roles = {
        p1: { name: getRoleObj('p1').name, color: 'coral' },
        p2: { name: getRoleObj('p2').name, color: 'mist-blue' }
      };
      state.activeRoleId = 'p1';
      saveRoleForRoom(newRoom, 'p1');
      rolePromptShownForRoom = newRoom;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      rememberRoomCode(newRoom);
      updateRoomCodeDisplays(newRoom);
      writeRoomToUrl(newRoom);

      saveState();
      renderAll();
      connectFirebaseBackground(newRoom);
      showStatusPill(`已複製至新行程 #${newRoom}`, 1800, 'success');
    }

    // ==========================================
    // 11.3 站點清單 grip 把手排序引擎（全域手勢互斥鎖 ＋ 固定覆蓋層浮空卡 ＋ 磁吸落槽）
    // ==========================================
    function applyReorderedIncludedOrderOnly(orderedIncludedIds) {
      if (!Array.isArray(orderedIncludedIds) || orderedIncludedIds.length < 2) return false;
      const byId = new Map();
      (state.spots || []).forEach((s) => { if (s && s.checked) byId.set(s.id, s); });
      const newIncluded = orderedIncludedIds.map((id) => byId.get(id)).filter(Boolean);
      if (newIncluded.length !== byId.size) return false;

      const prevOrder = state.spots.filter((s) => s && s.checked).map((s) => s.id).join('|');
      const nextOrder = newIncluded.map((s) => s.id).join('|');
      if (prevOrder === nextOrder) return false;

      const candidates = state.spots.filter((s) => s && !s.checked);
      state.spots = [...newIncluded, ...candidates];
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      updateMobileSheetSummary();
      return true;
    }

    function reorderIncludedByIds(orderedIncludedIds) {
      if (!applyReorderedIncludedOrderOnly(orderedIncludedIds)) return false;
      renderAll();
      saveState();
      return true;
    }

    function initAccordionDragReorder() {
      const listEl = document.getElementById('spotList');
      if (!listEl || listEl.dataset.accordionBound === '1') return;
      listEl.dataset.accordionBound = '1';

      const TRACK_PAD_PX = 10;
      const TRAY_HEADER_H = 46;
      const TRAY_PAD_BOTTOM = 12;
      const TRAY_OVER_MAX_PX = 12;
      const EDGE_ZONE_PX = 55;
      const EDGE_MAX_STEP_PX = 11;
      const SWAP_UNLOCK_PX = 6;
      const FLOAT_SCALE = 1.035;
      const LAND_SNAP_PX = 2;
      const SNAP_NEAR_PX = 22;
      const TILT_MAX_DEG = 1.2;
      const LAND_COMPRESS_MS = 220;
      const LAND_SWEEP_MS = 280;
      const LAND_HOLD_MS = 220;
      const SHOCK_TOTAL_MS = 180;
      const SHOCK_PUSH_MS = 45;
      const SHOCK_PX = 2.5;
      const ARM_HOLD_MS = 175;
      const ARM_CANCEL_PX = 6;
      const isIOSDevice = /iPhone|iPad|iPod/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

      // 高剛性阻尼彈簧：放手後承接垂直初速吸入凹槽
      const settleSpring = createSpringDriver({
        stiffness: 520,
        damping: 40,
        mass: 1,
        maxVelocityPxPerSec: 2600,
        settlePosEps: 0.3,
        settleVelEps: 0.02,
        tailDownshiftVelPxPerSec: 40,
        motionToken: 'sort-settle'
      });
      const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });

      let session = null;
      let phase = 'idle'; // idle | dragging | settling | workbench
      let workbenchOrigIds = null;
      let workbenchScroller = null;
      let workbenchMarkerEl = null;
      let workbenchFitsViewport = true;
      let floatLayer = null;
      let floatCard = null;
      let floatBody = null;
      let floatBadge = null;
      let edgeRaf = 0;
      let dragMoveRafId = 0;
      let pendingTilt = 0;
      let tiltDirty = false;
      let settleTimer = null;
      let landFallbackTimer = null;
      let bloomTimer = null;
      let shockAnims = [];
      let lastScroller = null;
      let tiltTimer = null;
      let outsideTap = null;
      let suppressOutsideClickTimer = null;
      let suppressOutsideClick = false;
      let activeSortExitAnims = [];
      let deferredSortCommitTimer = null;
      let pendingSortCommit = false;
      let unsubscribeSortCommitIdle = null;
      let sortExitClassTimer = null;
      let trayRemoveTimer = null;

      const clearSortExitTransitionState = (immediateCleanup) => {
        if (sortExitClassTimer) {
          clearTimeout(sortExitClassTimer);
          sortExitClassTimer = null;
        }
        document.body.classList.remove('is-exiting-sort');
        if (trayRemoveTimer) {
          clearTimeout(trayRemoveTimer);
          trayRemoveTimer = null;
        }
        if (immediateCleanup) {
          const strayTray = document.getElementById('sortTrayBackdrop');
          if (strayTray && !listEl.classList.contains('rb-sort-mode')) strayTray.remove();
          const strayVeil = document.getElementById('sortStageAmbientVeil');
          if (strayVeil && !document.body.classList.contains('is-sorting-spots')) strayVeil.remove();
        }
      };

      const getAllSpotRows = () => Array.from(listEl.querySelectorAll(':scope > [data-spot-id]'));
      const getIncludedRows = () => Array.from(listEl.querySelectorAll(':scope > [data-spot-section="included"]'));
      const getCurrentIncludedIds = () => getIncludedRows().map((r) => r.getAttribute('data-spot-id')).filter(Boolean);
      const isOrderDirtyFromWorkbench = () => {
        if (!Array.isArray(workbenchOrigIds)) return false;
        const cur = getCurrentIncludedIds();
        if (cur.length !== workbenchOrigIds.length) return true;
        return cur.some((id, idx) => id !== workbenchOrigIds[idx]);
      };

      // ---------- 幾何：解析式槽位座標（避免讀取 FLIP 動畫中失真的 rect） ----------
      const findScroller = () => {
        if (isMobileSheetViewport()) {
          const sb = document.getElementById('mobileSheetScrollBody');
          if (sb && sb.clientHeight > 0) return { el: sb, isDoc: false };
        }
        let el = listEl;
        while (el && el !== document.body && el !== document.documentElement) {
          const oy = window.getComputedStyle(el).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && el.clientHeight > 0) return { el, isDoc: false };
          el = el.parentElement;
        }
        return { el: document.scrollingElement || document.documentElement, isDoc: true };
      };
      const scrollerTopOf = (sc) => (sc.isDoc ? 0 : sc.el.getBoundingClientRect().top);

      // Y 軌道安全邊界：排序模式中 #mobileSheetHandle 與 #mobileSheetFloatHeader 已退場隱藏，須排除其舊佔位框以免上滑裁切浮空卡
      const computeTrack = (sc) => {
        const isSorting = document.body.classList.contains('is-sorting-spots');
        const r = sc.isDoc ? { top: 0, bottom: window.innerHeight } : sc.el.getBoundingClientRect();
        let top = r.top;
        let bottom = Math.min(r.bottom, window.innerHeight);
        if (isMobileSheetViewport()) {
          if (!isSorting) {
            const hdl = document.getElementById('mobileSheetHandle');
            if (hdl) top = Math.max(top, hdl.getBoundingClientRect().bottom);
            const floatHdr = document.getElementById('mobileSheetFloatHeader');
            if (floatHdr && !floatHdr.classList.contains('is-tucked')) {
              const fhRect = floatHdr.getBoundingClientRect();
              if (fhRect.height > 4 && fhRect.bottom > top && fhRect.bottom < window.innerHeight * 0.65) {
                top = Math.max(top, fhRect.bottom);
              }
            }
          }
          const surface = document.getElementById('mobileSheetSurface');
          if (surface) {
            const sRect = surface.getBoundingClientRect();
            if (sRect.top > 0) top = Math.max(top, sRect.top + 8);
            if (sRect.bottom > 0) bottom = Math.min(bottom, sRect.bottom);
          }
          const safeBottom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 12;
          bottom = Math.min(bottom, window.innerHeight - Math.max(12, safeBottom));
        }
        const trayEl = document.getElementById('sortTrayBackdrop');
        if (trayEl && trayEl.isConnected) {
          const tRect = trayEl.getBoundingClientRect();
          if (tRect.height > TRAY_HEADER_H) {
            top = Math.max(top, tRect.top + TRAY_HEADER_H - 6);
          }
        }
        const safeTop = top + TRACK_PAD_PX;
        const safeBot = Math.max(safeTop + 72, bottom - TRACK_PAD_PX);
        return {
          top: safeTop,
          bottom: safeBot
        };
      };

      const measureGeometry = (s) => {
        const rows = getIncludedRows();
        const r0 = rows[0].getBoundingClientRect();
        const r1 = rows[1].getBoundingClientRect();
        s.count = rows.length;
        s.rowH = r0.height;
        s.pitch = Math.max(1, r1.top - r0.top);
        s.scTop = scrollerTopOf(s.sc);
        s.contentTop0 = r0.top - s.scTop + s.sc.el.scrollTop;
        s.curIdx = rows.indexOf(s.rowEl);
      };
      const slotCenterOf = (s, idx) => s.scTop - s.sc.el.scrollTop + s.contentTop0 + idx * s.pitch + s.rowH / 2;

      // 托盤真實上緣／下緣（視口座標）
      const trayTopViewportOf = (s) => (slotCenterOf(s, 0) - s.rowH / 2 - TRAY_HEADER_H);
      const trayBottomViewportOf = (s) => (slotCenterOf(s, s.count - 1) + s.rowH / 2 + TRAY_PAD_BOTTOM);

      // ---------- 純 GPU FLIP 群組動畫（批次讀寫分離 ＋ 視口裁剪，零強制同步重排） ----------
      const playFlip = (rows, firstTopMap, durationMs, opts) => {
        if (!rows || !firstTopMap || firstTopMap.size === 0 || prefersReducedMotion()) return;
        const o = opts || {};
        const dur = durationMs || 280;
        const viewportOnly = Boolean(o.viewportOnly);
        const trackExit = Boolean(o.trackExit);
        let visTop = 0;
        let visBottom = window.innerHeight || 844;
        if (viewportOnly && o.scrollerEl && typeof o.scrollerEl.getBoundingClientRect === 'function') {
          const sr = o.scrollerEl.getBoundingClientRect();
          visTop = Math.max(0, sr.top);
          visBottom = Math.min(visBottom, sr.bottom);
        }
        const pad = 48;
        const reads = [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const sid = row.getAttribute('data-spot-id');
          if (!sid || !firstTopMap.has(sid) || typeof row.animate !== 'function') continue;
          const oldTop = firstTopMap.get(sid);
          const rect = row.getBoundingClientRect();
          const deltaY = oldTop - rect.top;
          if (Math.abs(deltaY) < 0.8) continue;
          if (viewportOnly) {
            const oldBottom = oldTop + rect.height;
            const inOld = oldBottom >= (visTop - pad) && oldTop <= (visBottom + pad);
            const inNew = rect.bottom >= (visTop - pad) && rect.top <= (visBottom + pad);
            if (!inOld && !inNew) continue;
          }
          reads.push({ row, deltaY });
        }
        for (let i = 0; i < reads.length; i++) {
          const { row, deltaY } = reads[i];
          row.getAnimations().forEach((a) => a.cancel());
          const anim = row.animate(
            [
              { transform: `translate3d(0, ${deltaY.toFixed(1)}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
          if (trackExit) {
            activeSortExitAnims.push(anim);
            const drop = () => {
              const idx = activeSortExitAnims.indexOf(anim);
              if (idx >= 0) activeSortExitAnims.splice(idx, 1);
            };
            anim.onfinish = drop;
            anim.oncancel = drop;
          }
        }
      };

      const currentTranslateY = (el) => {
        const t = window.getComputedStyle(el).transform;
        if (!t || t === 'none') return 0;
        try { return new DOMMatrixReadOnly(t).m42 || 0; } catch (_) { return 0; }
      };

      // ---------- 固定覆蓋層浮空卡 ----------
      const buildFloatLayer = (s, rowRect) => {
        const titleEl = s.rowEl.querySelector('h3');
        const titleText = titleEl ? titleEl.textContent.trim() : '';
        const layer = document.createElement('div');
        layer.className = 'rb-sort-float-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `<div class="rb-sort-float-card"><div class="rb-sort-float-body"><span class="rb-sort-float-badge">#${s.curIdx + 1}</span><span class="rb-sort-float-title">${escapeHtml(titleText)}</span><span class="rb-sort-float-grip">${renderIcon('grip', 'w-4 h-4 shrink-0')}</span><span class="rb-sort-float-sweep"></span></div></div>`;
        // 以抽屜可視軌道上下緣裁切浮空層，避免拖到頂底邊緣時陰影或卡面蓋到抽屜把手／底緣破圖
        const clipTop = Math.max(0, Math.floor(s.trackTop - 12));
        const clipBot = Math.max(0, Math.floor(window.innerHeight - s.trackBottom - 12));
        layer.style.clipPath = `inset(${clipTop}px 0px ${clipBot}px 0px)`;
        document.body.appendChild(layer);
        floatLayer = layer;
        floatCard = layer.firstElementChild;
        floatBody = floatCard.firstElementChild;
        floatBadge = floatBody.firstElementChild;
        floatCard.style.left = `${rowRect.left}px`;
        floatCard.style.width = `${rowRect.width}px`;
        floatCard.style.height = `${s.rowH}px`;
      };
      const removeFloatLayer = (animate) => {
        const layer = floatLayer;
        floatLayer = floatCard = floatBody = floatBadge = null;
        if (!layer) return;
        if (animate && typeof layer.animate === 'function' && !prefersReducedMotion()) {
          layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out', fill: 'forwards' });
          setTimeout(() => layer.remove(), 140);
        } else {
          layer.remove();
        }
      };
      const setFloatCenter = (s, center) => {
        if (!floatCard) return;
        floatCard.style.transform = `translate3d(0, ${(center - s.rowH / 2).toFixed(1)}px, 0)`;
      };

      // 雙重物理界線：
      // 1. 軟界線鎖在托盤首末站 [minSlotCenter, maxSlotCenter]（並夾於可視軌道 [hardLo, hardHi]）
      // 2. 手指拖出托盤外時套用對數橡皮筋阻力（最多溢界 ±12px），徹底杜絕飛出托盤破圖
      const updateFloat = (s) => {
        const half = (s.rowH * FLOAT_SCALE) / 2;
        const hardLo = s.trackTop + half;
        const hardHi = Math.max(hardLo, s.trackBottom - half);
        const minSlotC = slotCenterOf(s, 0);
        const maxSlotC = slotCenterOf(s, s.count - 1);
        const softLo = clamp(minSlotC, hardLo, hardHi);
        const softHi = clamp(maxSlotC, softLo, hardHi);
        const rawCenter = s.fingerY + s.residual;

        let nextCenter = rawCenter;
        if (rawCenter < softLo) {
          const damped = Math.max(-TRAY_OVER_MAX_PX, applyRubberBand(rawCenter - softLo, 0.04));
          nextCenter = Math.max(hardLo, softLo + damped);
        } else if (rawCenter > softHi) {
          const damped = Math.min(TRAY_OVER_MAX_PX, applyRubberBand(rawCenter - softHi, 0.04));
          nextCenter = Math.min(hardHi, softHi + damped);
        }

        s.floatCenter = nextCenter;
        setFloatCenter(s, s.floatCenter);

        const near = s.swapUnlocked && Math.abs(s.floatCenter - slotCenterOf(s, s.curIdx)) < SNAP_NEAR_PX;
        if (near !== s.isSnap) {
          s.isSnap = near;
          s.rowEl.classList.toggle('is-snap', near);
        }
      };

      // ---------- 會說話的動態落點槽 ----------
      const capSortName = (raw) => {
        const head = String(raw || '').split(/\s+[-–—]\s*|\s*[-–—]\s+|[｜|（(]/)[0].trim() || String(raw || '').trim();
        const chars = Array.from(head || '未命名地點');
        return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : chars.join('');
      };
      const ensureTroughLabel = (s) => {
        let label = s.rowEl.querySelector(':scope > .rb-sort-trough-label');
        if (!label) {
          label = document.createElement('span');
          label.className = 'rb-sort-trough-label';
          label.setAttribute('aria-hidden', 'true');
          s.rowEl.appendChild(label);
        }
        return label;
      };
      const updateTroughLabel = (s) => {
        const label = ensureTroughLabel(s);
        const moved = s.curIdx !== s.origIdx;
        let text;
        if (!moved) {
          text = `原位置 · #${s.curIdx + 1}`;
        } else {
          const rows = getIncludedRows();
          const prev = s.curIdx > 0 ? rows[s.curIdx - 1] : null;
          const h3 = prev ? prev.querySelector('h3') : null;
          const prevName = h3 ? capSortName(h3.getAttribute('title') || h3.textContent) : '';
          text = prev && prevName
            ? `移至第 ${s.curIdx + 1} 站 · 接在 ${prevName} 後`
            : `移至第 ${s.curIdx + 1} 站`;
        }
        if (label.textContent !== text) label.textContent = text;
        s.rowEl.classList.toggle('is-moved', moved);
      };

      const updateBadges = () => {
        getIncludedRows().forEach((r, i) => {
          const b = r.querySelector('[data-spot-order-badge]');
          if (b) b.textContent = `#${i + 1}`;
        });
        if (floatBadge && session) floatBadge.textContent = `#${session.curIdx + 1}`;
      };

      const updateTrayHeaderStatus = () => {
        const titleEl = document.querySelector('#sortTrayBackdrop .rb-sort-tray-title');
        if (!titleEl) return;
        const dirty = isOrderDirtyFromWorkbench();
        titleEl.textContent = dirty ? '調整順序 · 已變更' : '調整順序';
        titleEl.classList.toggle('is-dirty', dirty);
      };

      // ---------- 跨格讓位：解析式 FLIP ----------
      const moveSlot = (s, target) => {
        const rows = getIncludedRows();
        const cur = rows.indexOf(s.rowEl);
        if (cur < 0 || cur === target) return;
        const lo = Math.min(cur, target);
        const hi = Math.max(cur, target);
        const shifted = rows.slice(lo, hi + 1).filter((r) => r !== s.rowEl);
        const prevOffsets = shifted.map(currentTranslateY);
        const slotPrevOffset = currentTranslateY(s.rowEl);

        if (target < cur) listEl.insertBefore(s.rowEl, rows[target]);
        else listEl.insertBefore(s.rowEl, rows[target].nextSibling);
        s.curIdx = target;

        if (!prefersReducedMotion()) {
          const shift = target < cur ? -s.pitch : s.pitch;
          shifted.forEach((r, i) => {
            r.getAnimations().forEach((a) => a.cancel());
            r.animate(
              [
                { transform: `translate3d(0, ${(prevOffsets[i] + shift).toFixed(1)}px, 0)` },
                { transform: 'translate3d(0, 0, 0)' }
              ],
              { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          });
          s.rowEl.getAnimations().forEach((a) => a.cancel());
          s.rowEl.animate(
            [
              { transform: `translate3d(0, ${(slotPrevOffset - (target - cur) * s.pitch).toFixed(1)}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
        updateBadges();
        updateTroughLabel(s);
        updateTrayHeaderStatus();
      };

      const syncSwap = (s, syncGesture) => {
        if (!s.swapUnlocked) return;
        const slot0Center = slotCenterOf(s, 0);
        const target = clamp(Math.round((s.floatCenter - slot0Center) / s.pitch), 0, s.count - 1);
        if (target === s.curIdx) return;
        moveSlot(s, target);
        triggerHaptic('tick', { syncGesture });
      };

      // ---------- 55px 邊緣智慧捲動（加裝托盤邊界鎖：僅長清單溢界時才捲動） ----------
      const stopEdge = () => {
        if (edgeRaf) {
          cancelAnimationFrame(edgeRaf);
          edgeRaf = 0;
        }
        if (session) {
          session.edgeLastTs = 0;
          session.virtualScroll = null;
        }
      };
      const edgeStep = (ts) => {
        edgeRaf = 0;
        const s = session;
        if (!s || phase !== 'dragging') return;
        const dt = Math.min(40, s.edgeLastTs ? ts - s.edgeLastTs : 16.7);
        s.edgeLastTs = ts;
        const y = s.fingerY;
        const topEdge = s.trackTop + EDGE_ZONE_PX;
        const botEdge = s.trackBottom - EDGE_ZONE_PX;
        let dir = 0;
        let ratio = 0;
        if (y < topEdge && trayTopViewportOf(s) < s.trackTop - 2) {
          dir = -1;
          ratio = clamp((topEdge - y) / EDGE_ZONE_PX, 0, 1);
        } else if (y > botEdge && trayBottomViewportOf(s) > s.trackBottom + 2) {
          dir = 1;
          ratio = clamp((y - botEdge) / EDGE_ZONE_PX, 0, 1);
        }
        if (!dir) {
          s.edgeLastTs = 0;
          s.virtualScroll = null;
          return;
        }
        const el = s.sc.el;
        if (s.virtualScroll == null) s.virtualScroll = el.scrollTop;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const stepPx = ratio * ratio * EDGE_MAX_STEP_PX * (dt / 16.67);
        const nextV = clamp(s.virtualScroll + dir * stepPx, 0, maxScroll);
        const moved = nextV !== s.virtualScroll;
        s.virtualScroll = nextV;
        if (!moved) {
          s.edgeLastTs = 0;
          s.virtualScroll = null;
          return;
        }
        el.scrollTop = nextV;
        updateFloat(s);
        syncSwap(s, false);
        edgeRaf = requestAnimationFrame(edgeStep);
      };
      const ensureEdge = (s) => {
        if (edgeRaf) return;
        if (
          (s.fingerY < s.trackTop + EDGE_ZONE_PX && trayTopViewportOf(s) < s.trackTop - 2) ||
          (s.fingerY > s.trackBottom - EDGE_ZONE_PX && trayBottomViewportOf(s) > s.trackBottom + 2)
        ) {
          edgeRaf = requestAnimationFrame(edgeStep);
        }
      };

      // ---------- 0ms 可打斷：清空單次拖曳／落座殘留（保留托盤殼層） ----------
      const clearTransients = (keepFloat) => {
        settleSpring.stop();
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
        if (landFallbackTimer) { clearTimeout(landFallbackTimer); landFallbackTimer = null; }
        if (bloomTimer) { clearTimeout(bloomTimer); bloomTimer = null; }
        if (dragMoveRafId) { cancelAnimationFrame(dragMoveRafId); dragMoveRafId = 0; }
        tiltDirty = false;
        if (edgeRaf) { cancelAnimationFrame(edgeRaf); edgeRaf = 0; }
        listEl.classList.remove('is-connectors-blooming');
        shockAnims.forEach((a) => { try { a.cancel(); } catch (_) {} });
        shockAnims = [];
        getAllSpotRows().forEach((r) => {
          if (typeof r.getAnimations === 'function') r.getAnimations().forEach((a) => a.cancel());
          r.style.transform = '';
        });
        if (tiltTimer) { clearTimeout(tiltTimer); tiltTimer = null; }
        listEl.querySelectorAll(':scope > .rb-sort-trough').forEach((r) => {
          r.classList.remove('lg-trough', 'rb-sort-trough', 'is-moved', 'is-snap');
          const lb = r.querySelector(':scope > .rb-sort-trough-label');
          if (lb) lb.remove();
        });
        if (!keepFloat) removeFloatLayer(false);
      };

      // 拖曳或落座期間鎖住原生捲動；進入 workbench 停留期若長清單需捲動，則放行原生垂直捲動
      const touchGuard = (e) => {
        if ((phase === 'dragging' || phase === 'settling') && e.cancelable) {
          e.preventDefault();
        }
      };
      listEl.addEventListener('touchmove', touchGuard, { passive: false });

      // 把手長按蓄力防誤觸（僅於一般清單模式使用；進入連續托盤後 0ms 即拖）
      let arm = null;
      const dropArm = () => {
        const a = arm;
        if (!a) return;
        arm = null;
        if (a.timer) clearTimeout(a.timer);
        a.rowEl.classList.remove('is-drag-arming');
      };

      // 最後防線：任何例外皆強制解鎖
      const hardUnlock = () => {
        const sc = (session && session.sc) || workbenchScroller || lastScroller;
        dropArm();
        clearTransients(false);
        clearSortExitTransitionState(true);
        removeTray(true);
        listEl.classList.remove('rb-sort-mode', 'is-workbench-idle', 'is-workbench-scrollable');
        document.body.classList.remove('is-sorting-spots');
        setWakeLockContext('sort-mode', false);
        syncAppThemeColor();
        if (sc && sc.el) sc.el.style.overflowAnchor = '';
        session = null;
        workbenchOrigIds = null;
        workbenchScroller = null;
        workbenchMarkerEl = null;
        outsideTap = null;
        phase = 'idle';
        setReorderLock(false);
        setMotionBusy('accordion-drag', false);
      };

      // ---------- Z 軸環境聚光壓光幕：行動端掛載於 #mobileSheetSurface 內層（純 GPU opacity，雙 rAF 保證進場動畫不跳幀） ----------
      const ensureStageVeil = () => {
        const isMobile = isMobileSheetViewport();
        const host = isMobile
          ? document.getElementById('mobileSheetSurface')
          : document.getElementById('spotListSection');
        if (!host) return;
        let veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) {
          veil = document.createElement('div');
          veil.id = 'sortStageAmbientVeil';
          veil.setAttribute('aria-hidden', 'true');
          host.insertBefore(veil, host.firstChild);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (veil.isConnected && document.body.classList.contains('is-sorting-spots')) {
                veil.classList.add('is-visible');
              }
            });
          });
        } else {
          if (veil.parentElement !== host) {
            host.insertBefore(veil, host.firstChild);
          }
          veil.classList.add('is-visible');
        }
      };
      const removeStageVeil = () => {
        const veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) return;
        veil.classList.remove('is-visible');
        setTimeout(() => {
          if (veil.isConnected && !document.body.classList.contains('is-sorting-spots')) {
            veil.remove();
          }
        }, 420);
      };

      // ---------- 獨立浮起托盤（含左側標題 ＋ 右側輕量「完成」膠囊；進出雙向錯相動畫） ----------
      const ensureTray = () => {
        const rows = getIncludedRows();
        if (rows.length === 0) return;
        clearSortExitTransitionState(false);
        ensureStageVeil();
        let tray = document.getElementById('sortTrayBackdrop');
        if (!tray) {
          tray = document.createElement('div');
          tray.id = 'sortTrayBackdrop';
          tray.innerHTML = `<div class="rb-sort-tray-header"><span class="rb-sort-tray-title">調整順序</span><button type="button" id="sortTrayDoneBtn" class="rb-btn rb-sort-done-btn" aria-label="完成路線排序">完成</button></div>`;
          const doneBtn = tray.querySelector('#sortTrayDoneBtn');
          if (doneBtn) {
            doneBtn.addEventListener('pointerdown', (ev) => {
              ev.stopPropagation();
            });
            doneBtn.addEventListener('click', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              triggerHaptic('snap', { syncGesture: true });
              exitWorkbench({ discard: false });
            });
          }
          listEl.insertBefore(tray, listEl.firstChild);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (tray.isConnected && listEl.classList.contains('rb-sort-mode')) {
                tray.classList.add('is-visible');
              }
            });
          });
        } else {
          tray.classList.remove('is-exiting');
          tray.classList.add('is-visible');
        }
        const listRect = listEl.getBoundingClientRect();
        const lastRect = rows[rows.length - 1].getBoundingClientRect();
        const height = Math.max(0, lastRect.bottom - listRect.top + listEl.scrollTop + TRAY_PAD_BOTTOM);
        tray.style.height = `${Math.round(height)}px`;
        updateTrayHeaderStatus();
      };
      const removeTray = (immediate) => {
        removeStageVeil();
        const tray = document.getElementById('sortTrayBackdrop');
        if (!tray) return;
        if (trayRemoveTimer) {
          clearTimeout(trayRemoveTimer);
          trayRemoveTimer = null;
        }
        if (immediate) {
          tray.remove();
          return;
        }
        tray.classList.remove('is-visible');
        tray.classList.add('is-exiting');
        trayRemoveTimer = setTimeout(() => {
          trayRemoveTimer = null;
          if (tray.isConnected && !listEl.classList.contains('rb-sort-mode')) {
            tray.remove();
          }
        }, 390);
      };

      // ---------- 智慧進場框景：短清單完整入框零裁切，長清單貼合手指不溢空 ----------
      const frameTrayOnEnter = (sc, rowEl, fingerY) => {
        const track = computeTrack(sc);
        const rows = getIncludedRows();
        if (rows.length < 2) return;
        const r0 = rows[0].getBoundingClientRect();
        const rLast = rows[rows.length - 1].getBoundingClientRect();
        const rowRect = rowEl.getBoundingClientRect();
        const trayTopNow = r0.top - TRAY_HEADER_H;
        const trayBottomNow = rLast.bottom + TRAY_PAD_BOTTOM;
        const trayTotalH = trayBottomNow - trayTopNow;
        const availH = Math.max(120, track.bottom - track.top);
        const fits = trayTotalH <= (availH - 16);
        workbenchFitsViewport = fits;
        listEl.classList.toggle('is-workbench-scrollable', !fits);

        let deltaScroll = 0;
        if (fits) {
          // 短清單：優先靠近手指位置，但嚴格夾限讓整個托盤（含完成鈕與 #1～#N）100% 落在可視區內
          const rowCenterOffsetInTray = (rowRect.top + rowRect.height / 2) - trayTopNow;
          const minTrayTop = track.top + 8;
          const maxTrayTop = Math.max(minTrayTop, track.bottom - 8 - trayTotalH);
          const desiredTrayTop = clamp(fingerY - rowCenterOffsetInTray, minTrayTop, maxTrayTop);
          deltaScroll = trayTopNow - desiredTrayTop;
        } else {
          // 長清單：將被抓站點貼合手指 Y，但上下不留空洞
          const rawDelta = (rowRect.top + rowRect.height / 2) - fingerY;
          const nextTrayTop = trayTopNow - rawDelta;
          const nextTrayBottom = trayBottomNow - rawDelta;
          deltaScroll = rawDelta;
          if (nextTrayTop > track.top + 8) {
            deltaScroll = trayTopNow - (track.top + 8);
          } else if (nextTrayBottom < track.bottom - 8) {
            deltaScroll = trayBottomNow - (track.bottom - 8);
          }
        }

        if (Math.abs(deltaScroll) > 0.5) {
          const maxScroll = Math.max(0, sc.el.scrollHeight - sc.el.clientHeight);
          sc.el.scrollTop = clamp(sc.el.scrollTop + deltaScroll, 0, maxScroll);
          if (sheetController && typeof sheetController.resetScrollTracking === 'function') {
            sheetController.resetScrollTracking();
          }
        }
      };

      // ---------- 抓取：進入托盤（首次）或 0ms 連續接拖（托盤內） ----------
      const beginSession = (e, rowEl, opts) => {
        const options = opts || {};
        const incRowsProbe = getIncludedRows();
        if (incRowsProbe.length < 2) return;

        const wasCollapsed = listEl.classList.contains('rb-sort-mode');
        const prevScroller = (session && session.sc) || workbenchScroller || lastScroller;
        clearTransients(false);
        listEl.classList.remove('is-workbench-idle');

        const sc = wasCollapsed && prevScroller ? prevScroller : findScroller();
        lastScroller = sc;
        workbenchScroller = sc;

        setReorderLock(true);
        setMotionBusy('accordion-drag', true);

        let allRowsBefore = null;
        let firstTopMap = null;
        if (!wasCollapsed) {
          workbenchOrigIds = incRowsProbe.map((r) => r.getAttribute('data-spot-id')).filter(Boolean);
          const lastIncluded = incRowsProbe[incRowsProbe.length - 1];
          workbenchMarkerEl = lastIncluded ? lastIncluded.nextElementSibling : null;

          allRowsBefore = getAllSpotRows();
          firstTopMap = new Map();
          allRowsBefore.forEach((r) => {
            const sid = r.getAttribute('data-spot-id');
            if (sid) firstTopMap.set(sid, r.getBoundingClientRect().top);
          });
          sc.el.style.overflowAnchor = 'none';
          document.body.classList.add('is-sorting-spots');
          listEl.classList.add('rb-sort-mode');
          setWakeLockContext('sort-mode', true);
          syncAppThemeColor();
        }
        rowEl.classList.add('lg-trough', 'rb-sort-trough');

        const lastIncludedNow = incRowsProbe[incRowsProbe.length - 1];
        const s = {
          pointerId: e.pointerId,
          rowEl,
          sc,
          origIds: incRowsProbe.map((r) => r.getAttribute('data-spot-id')),
          markerEl: lastIncludedNow ? lastIncludedNow.nextElementSibling : null,
          downY: e.clientY,
          fingerY: e.clientY,
          residual: 0,
          swapUnlocked: false,
          curIdx: 0,
          count: incRowsProbe.length,
          rowH: 48,
          pitch: 56,
          scTop: 0,
          contentTop0: 0,
          trackTop: 0,
          trackBottom: 0,
          floatCenter: e.clientY,
          edgeLastTs: 0,
          virtualScroll: null,
          origIdx: 0,
          isSnap: false
        };

        if (!wasCollapsed) {
          frameTrayOnEnter(sc, rowEl, e.clientY);
        }
        measureGeometry(s);
        ensureTray();
        const track = computeTrack(sc);
        s.trackTop = track.top;
        s.trackBottom = track.bottom;
        s.residual = slotCenterOf(s, s.curIdx) - e.clientY;
        if (Math.abs(s.residual) < 0.5) s.residual = 0;

        s.origIdx = s.curIdx;
        session = s;
        phase = 'dragging';
        ensureTroughLabel(s);
        updateTroughLabel(s);
        buildFloatLayer(s, rowEl.getBoundingClientRect());
        updateFloat(s);
        velTracker.reset(e.clientY, performance.now());

        if (allRowsBefore) playFlip(allRowsBefore, firstTopMap, 260);

        try { listEl.setPointerCapture(e.pointerId); } catch (_) {}
        triggerHaptic('snap', { syncGesture: Boolean(options.fromSyncGesture) });
      };

      // ---------- 單次放手落槽完畢 → 停留於連續排序工作台（phase = 'workbench'） ----------
      const settleIntoWorkbench = (s) => {
        if (!s || session !== s) return;
        clearTransients(false);
        try { listEl.releasePointerCapture(s.pointerId); } catch (_) {}
        session = null;
        phase = 'workbench';
        listEl.classList.add('is-workbench-idle');
        ensureTray();
      };

      // ---------- 雙軌退出工作台（完成鈕／點暗幕／Esc）→ 一次性展開並提交 Firebase ----------
      const exitWorkbench = (opts) => {
        const options = opts || {};
        const sc = (session && session.sc) || workbenchScroller || lastScroller;
        const activeRow = (session && session.rowEl) || getIncludedRows()[0] || null;
        dropArm();
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return;

        try {
          if (session) {
            try { listEl.releasePointerCapture(session.pointerId); } catch (_) {}
          }
          clearTransients(true);

          // 若要求放棄（如異常切房），還原進工作台前的原始順序
          if (options.discard && Array.isArray(workbenchOrigIds)) {
            const rowMap = new Map();
            getAllSpotRows().forEach((r) => rowMap.set(r.getAttribute('data-spot-id'), r));
            workbenchOrigIds.forEach((id) => {
              const r = rowMap.get(id);
              if (r) listEl.insertBefore(r, workbenchMarkerEl);
            });
            updateBadges();
          }

          const anchorCenterBefore = activeRow
            ? (activeRow.getBoundingClientRect().top + activeRow.getBoundingClientRect().height / 2)
            : null;
          const orderedIds = getCurrentIncludedIds();
          const firstTopMap = new Map();
          getAllSpotRows().forEach((r) => {
            const sid = r.getAttribute('data-spot-id');
            if (sid) firstTopMap.set(sid, r.getBoundingClientRect().top);
          });

          clearSortExitTransitionState(false);
          document.body.classList.add('is-exiting-sort');
          listEl.classList.add('is-connectors-blooming');
          listEl.classList.remove('rb-sort-mode', 'is-workbench-idle', 'is-workbench-scrollable');
          document.body.classList.remove('is-sorting-spots');
          setWakeLockContext('sort-mode', false);
          syncAppThemeColor();
          removeTray(false);
          removeFloatLayer(true);
          setReorderLock(false);
          sortExitClassTimer = setTimeout(() => {
            sortExitClassTimer = null;
            document.body.classList.remove('is-exiting-sort');
          }, 520);

          if (activeRow && anchorCenterBefore !== null && sc && sc.el) {
            const newRect = activeRow.getBoundingClientRect();
            const dCenter = (newRect.top + newRect.height / 2) - anchorCenterBefore;
            if (Math.abs(dCenter) > 0.5) {
              sc.el.scrollTop = Math.max(0, sc.el.scrollTop + dCenter);
              if (sheetController && typeof sheetController.resetScrollTracking === 'function') {
                sheetController.resetScrollTracking();
              }
            }
          }
          if (sc && sc.el) sc.el.style.overflowAnchor = '';

          session = null;
          workbenchOrigIds = null;
          workbenchScroller = null;
          workbenchMarkerEl = null;
          outsideTap = null;
          phase = 'idle';
          setMotionBusy('accordion-drag', false);

          const changed = !options.discard && applyReorderedIncludedOrderOnly(orderedIds);
          if (changed) updateBadges();
          playFlip(getAllSpotRows(), firstTopMap, 440, {
            viewportOnly: true,
            trackExit: true,
            scrollerEl: sc && sc.el
          });

          bloomTimer = setTimeout(() => {
            bloomTimer = null;
            listEl.classList.remove('is-connectors-blooming');
          }, 210);

          if (changed) {
            pendingSortCommit = true;
            if (deferredSortCommitTimer) {
              clearTimeout(deferredSortCommitTimer);
              deferredSortCommitTimer = null;
            }
            const flushSortCommit = () => {
              if (!pendingSortCommit) return;
              if (isMotionBusy()) {
                if (!unsubscribeSortCommitIdle) {
                  unsubscribeSortCommitIdle = onMotionIdle(() => {
                    if (unsubscribeSortCommitIdle) {
                      unsubscribeSortCommitIdle();
                      unsubscribeSortCommitIdle = null;
                    }
                    flushSortCommit();
                  });
                }
                return;
              }
              pendingSortCommit = false;
              renderSpotList();
              renderTimeline();
              renderPreview({ skipCarouselSync: true, animateContent: false });
              if (!isMapFrozenByFullSheet) {
                renderMapMarkers();
              } else {
                pendingMapRenderAfterUnfreeze = true;
              }
              saveState();
            };
            deferredSortCommitTimer = setTimeout(() => {
              deferredSortCommitTimer = null;
              flushSortCommit();
            }, 540);
            showStatusPill('已更新順序', 1500, 'ok', { tag: 'reorder' });
          }
        } catch {
          hardUnlock();
        }
      };

      const beginArm = (e, rowEl) => {
        if (getIncludedRows().length < 2) return;
        clearTransients(false);
        arm = {
          pointerId: e.pointerId,
          rowEl,
          startX: e.clientX,
          startY: e.clientY,
          lastY: e.clientY,
          timer: null
        };
        rowEl.classList.add('is-drag-arming');
        arm.timer = setTimeout(() => {
          const a = arm;
          if (!a) return;
          arm = null;
          a.timer = null;
          a.rowEl.classList.remove('is-drag-arming');
          if (!a.rowEl.isConnected || a.rowEl.getAttribute('data-spot-section') !== 'included') {
            return;
          }
          try {
            beginSession({ pointerId: a.pointerId, clientY: a.lastY }, a.rowEl, { fromSyncGesture: false });
          } catch {
            hardUnlock();
          }
        }, ARM_HOLD_MS);
      };

      // 異常中斷（blur／頁面隱藏）：拖曳中退回本手起點再安全退出提交已排好的結果
      const interruptSession = () => {
        dropArm();
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return;
        const s = session;
        if (s && phase === 'dragging') {
          const rowMap = new Map();
          getAllSpotRows().forEach((r) => rowMap.set(r.getAttribute('data-spot-id'), r));
          s.origIds.forEach((id) => {
            const r = rowMap.get(id);
            if (r) listEl.insertBefore(r, s.markerEl);
          });
          s.curIdx = s.origIds.indexOf(s.rowEl.getAttribute('data-spot-id'));
          updateBadges();
        }
        exitWorkbench({ discard: false });
      };

      // ---------- 著陸：極輕微落座壓縮 → 停留於連續排序托盤（去除過度掃光與鄰居震波） ----------
      const onLand = (s) => {
        if (!isIOSDevice) triggerHaptic('damped', { syncGesture: false });
        s.rowEl.classList.remove('is-snap');
        if (!prefersReducedMotion()) {
          if (floatBody && typeof floatBody.animate === 'function') {
            floatBody.animate(
              [{ transform: `scale(${FLOAT_SCALE})` }, { transform: 'scale(0.99)' }, { transform: 'scale(1)' }],
              { duration: LAND_COMPRESS_MS, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' }
            );
          }
        }
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          settleTimer = null;
          if (session === s) settleIntoWorkbench(s);
        }, LAND_HOLD_MS);
      };

      const onPointerDown = (e) => {
        if (e.button && e.button !== 0) return;
        if (isMemoryReadOnly()) return;

        const target = e.target;
        const grip = target && typeof target.closest === 'function' ? target.closest('[data-drag-grip]') : null;

        // 已在連續排序托盤內（workbench 或 settling）：0ms 立即接拖（短清單整條可拖；長清單把手 0ms 直拖、左側可捲動）
        if (phase === 'workbench' || phase === 'settling') {
          if (target && typeof target.closest === 'function' && target.closest('#sortTrayDoneBtn')) return;
          const rowEl = target && typeof target.closest === 'function' ? target.closest('[data-spot-id]') : null;
          if (!rowEl || rowEl.getAttribute('data-spot-section') !== 'included') return;
          if (!grip && !workbenchFitsViewport) {
            // 長清單中碰觸卡片左側本體：放行原生捲動，若蓄力 175ms 不動仍可拖起
            if (arm) return;
            e.stopPropagation();
            beginArm(e, rowEl);
            return;
          }
          e.stopPropagation();
          if (e.cancelable) e.preventDefault();
          try {
            beginSession(e, rowEl, { fromSyncGesture: true });
          } catch {
            hardUnlock();
          }
          return;
        }

        // 一般清單模式：嚴格限定長按「≡」把手（175ms 蓄力防邊緣誤觸）
        if (!grip) return;
        e.stopPropagation();
        if (phase === 'dragging' || arm) return;
        if (e.cancelable) e.preventDefault();
        const rowEl = grip.closest('[data-spot-id]');
        if (!rowEl || rowEl.getAttribute('data-spot-section') !== 'included') return;
        try {
          beginArm(e, rowEl);
        } catch {
          hardUnlock();
        }
      };

      const applyDragMoveFrame = (s, syncGesture) => {
        if (!s || phase !== 'dragging') return;
        if (tiltDirty && floatBody && !prefersReducedMotion()) {
          tiltDirty = false;
          floatBody.style.rotate = `${pendingTilt.toFixed(2)}deg`;
          if (tiltTimer) clearTimeout(tiltTimer);
          tiltTimer = setTimeout(() => {
            tiltTimer = null;
            if (floatBody) floatBody.style.rotate = '0deg';
          }, 90);
        }
        updateFloat(s);
        syncSwap(s, syncGesture);
        ensureEdge(s);
      };

      const onPointerMove = (e) => {
        if (outsideTap && e.pointerId === outsideTap.pointerId) {
          if (Math.hypot(e.clientX - outsideTap.x, e.clientY - outsideTap.y) > 10) {
            outsideTap = null;
          }
        }
        if (arm && e.pointerId === arm.pointerId) {
          if (Math.hypot(e.clientX - arm.startX, e.clientY - arm.startY) > ARM_CANCEL_PX) dropArm();
          else arm.lastY = e.clientY;
          return;
        }
        const s = session;
        if (!s || phase !== 'dragging' || e.pointerId !== s.pointerId) return;
        const y = e.clientY;
        const step = y - s.fingerY;
        s.fingerY = y;
        const now = performance.now();
        velTracker.push(y, now);
        if (floatBody && !prefersReducedMotion()) {
          pendingTilt = clamp(velTracker.getVelocity(now) * 1.4, -TILT_MAX_DEG, TILT_MAX_DEG);
          tiltDirty = true;
        }
        if (s.residual !== 0 && step !== 0) {
          const take = Math.min(Math.abs(s.residual), Math.abs(step) * 0.6);
          s.residual -= Math.sign(s.residual) * take;
          if (Math.abs(s.residual) < 0.1) s.residual = 0;
        }
        if (!s.swapUnlocked && Math.abs(y - s.downY) >= SWAP_UNLOCK_PX) s.swapUnlocked = true;
        if (!dragMoveRafId) {
          dragMoveRafId = requestAnimationFrame(() => {
            dragMoveRafId = 0;
            applyDragMoveFrame(session, true);
          });
        }
      };

      const onPointerUp = (e) => {
        if (arm && e.pointerId === arm.pointerId) {
          dropArm();
          return;
        }
        const s = session;
        if (!s || phase !== 'dragging' || e.pointerId !== s.pointerId) return;
        if (dragMoveRafId) {
          cancelAnimationFrame(dragMoveRafId);
          dragMoveRafId = 0;
          applyDragMoveFrame(s, false);
        }
        tiltDirty = false;
        try { listEl.releasePointerCapture(s.pointerId); } catch (_) {}
        stopEdge();
        if (tiltTimer) { clearTimeout(tiltTimer); tiltTimer = null; }
        if (floatBody) floatBody.style.rotate = '0deg';
        phase = 'settling';
        if (isIOSDevice) triggerHaptic('damped');

        const vy = velTracker.getVelocity(performance.now()) * 1000;
        const target = slotCenterOf(s, s.curIdx);
        let landed = false;
        const land = () => {
          if (landed || session !== s) return;
          landed = true;
          onLand(s);
        };
        settleSpring.start({
          from: s.floatCenter,
          to: target,
          velocity: vy,
          onHighFreq: (v, vel) => {
            if (session !== s) return;
            setFloatCenter(s, v);
            if (!landed && Math.abs(v - target) < LAND_SNAP_PX && Math.abs(vel) < 120) land();
          },
          onSettle: land
        });
        landFallbackTimer = setTimeout(() => {
          landFallbackTimer = null;
          if (!settleSpring.isActive()) land();
        }, 750);
      };

      // 托盤外暗幕單擊退出（捕獲階段僅攔截同一觸點的合成 click，避免 iOS 未合成 click 時誤吞隨後點擊頂部熱區／回地圖鈕）
      let suppressOutsideOrigin = null;
      const armOutsideClickSuppress = (x, y) => {
        suppressOutsideClick = true;
        suppressOutsideOrigin = { x: Number(x) || 0, y: Number(y) || 0 };
        if (suppressOutsideClickTimer) clearTimeout(suppressOutsideClickTimer);
        suppressOutsideClickTimer = setTimeout(() => {
          suppressOutsideClickTimer = null;
          suppressOutsideClick = false;
          suppressOutsideOrigin = null;
        }, 180);
      };
      document.addEventListener('pointerdown', (e) => {
        if (phase !== 'workbench' && phase !== 'settling') return;
        const t = e.target;
        const inIncluded = t && typeof t.closest === 'function' && Boolean(t.closest('#spotList > [data-spot-section="included"]'));
        const inTrayHeader = t && typeof t.closest === 'function' && Boolean(t.closest('#sortTrayBackdrop .rb-sort-tray-header'));
        if (inIncluded || inTrayHeader) {
          outsideTap = null;
          return;
        }
        outsideTap = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        e.stopPropagation();
      }, true);

      document.addEventListener('pointerup', (e) => {
        if (!outsideTap || e.pointerId !== outsideTap.pointerId) return;
        const tap = outsideTap;
        outsideTap = null;
        if (phase !== 'workbench' && phase !== 'settling') return;
        if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
          e.stopPropagation();
          armOutsideClickSuppress(e.clientX, e.clientY);
          triggerHaptic('snap', { syncGesture: true });
          exitWorkbench({ discard: false });
        }
      }, true);

      document.addEventListener('click', (e) => {
        if (suppressOutsideClick) {
          const origin = suppressOutsideOrigin;
          suppressOutsideClick = false;
          suppressOutsideOrigin = null;
          if (suppressOutsideClickTimer) {
            clearTimeout(suppressOutsideClickTimer);
            suppressOutsideClickTimer = null;
          }
          const nearSameTap = !origin || Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= 24;
          if (nearSameTap) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
        // 在連續排序工作台停留期，點擊已納入條狀卡片絕不觸發進入詳情頁
        if (phase === 'workbench' || phase === 'settling') {
          const t = e.target;
          if (t && typeof t.closest === 'function' && t.closest('#spotList > [data-spot-section="included"]')) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }, true);

      // 對外掛載退出控制供 Esc 與切房呼叫
      window.exitSortWorkbench = (opts) => {
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return false;
        exitWorkbench(opts || { discard: false });
        return true;
      };
      window.isSortWorkbenchActive = () => (phase !== 'idle' || listEl.classList.contains('rb-sort-mode'));
      window.finishSortExitAnimations = () => {
        clearSortExitTransitionState(true);
        if (activeSortExitAnims.length > 0) {
          const anims = activeSortExitAnims.slice();
          activeSortExitAnims = [];
          anims.forEach((a) => {
            try { a.finish(); } catch (_) { try { a.cancel(); } catch (__) {} }
          });
        }
        if (bloomTimer) {
          clearTimeout(bloomTimer);
          bloomTimer = null;
          listEl.classList.remove('is-connectors-blooming');
        }
        if (deferredSortCommitTimer) {
          clearTimeout(deferredSortCommitTimer);
          deferredSortCommitTimer = null;
        }
        if (pendingSortCommit && !unsubscribeSortCommitIdle) {
          unsubscribeSortCommitIdle = onMotionIdle(() => {
            if (unsubscribeSortCommitIdle) {
              unsubscribeSortCommitIdle();
              unsubscribeSortCommitIdle = null;
            }
            if (!pendingSortCommit) return;
            pendingSortCommit = false;
            renderSpotList();
            renderTimeline();
            renderPreview({ skipCarouselSync: true, animateContent: false });
            if (!isMapFrozenByFullSheet) renderMapMarkers();
            else pendingMapRenderAfterUnfreeze = true;
            saveState();
          });
        }
      };

      listEl.addEventListener('pointerdown', onPointerDown);
      listEl.addEventListener('contextmenu', (e) => {
        if (phase !== 'idle') e.preventDefault();
      });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp, { passive: true });
      window.addEventListener('pointercancel', (e) => {
        if (outsideTap && e.pointerId === outsideTap.pointerId) outsideTap = null;
        if (arm && e.pointerId === arm.pointerId) {
          dropArm();
          return;
        }
        if (session && e.pointerId === session.pointerId) interruptSession();
      }, { passive: true });
      window.addEventListener('blur', interruptSession);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) interruptSession();
      });
    }

    // 統一頂部「防切邊置中 ＋ 互斥展開 ＋ 四重空間收合引導」氣泡設定（一律不自動倒數消失）
    const CUSTOM_DROPDOWNS = {
      syncStatus: { btn: 'syncStatusPillBtn', menu: 'syncStatusPopover' },
      datePicker: { btn: 'datePickerDropdownBtn', menu: 'datePickerDropdownMenu' },
      dateHoursStatus: { btn: 'dateHoursStatusBtn', menu: 'dateHoursStatusMenu' },
      roleSwitcher: { btn: 'roleSwitcherPillBtn', menu: 'roleSwitcherPopover' }
    };

    let calendarViewYear = new Date().getFullYear();
    let calendarViewMonth = new Date().getMonth();

    function syncCalendarViewToDate(dateStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return;
      const [y, m] = dateStr.split('-').map(Number);
      calendarViewYear = y;
      calendarViewMonth = m - 1;
    }

    function getClosedWeekdaysSet() {
      const closedDays = new Set();
      const checkedSpots = (state.spots || []).filter(s => s && s.checked);
      checkedSpots.forEach((spot) => {
        if (!spot.weeklyHours) return;
        for (let d = 0; d < 7; d++) {
          const val = readWeeklyDayValue(spot.weeklyHours, d);
          if (val && /^(公休|休息|店休|休館|未營業)$|當日公休/.test(val)) {
            closedDays.add(d);
          }
        }
      });
      return closedDays;
    }

    function renderCalendarPopover(slideDirection) {
      const monthSlot = document.getElementById('calendarMonthSlot');
      const monthLabel = document.getElementById('calendarMonthLabel');
      const gridStage = document.getElementById('calendarGridStage');
      const grid = document.getElementById('calendarDaysGrid');
      if (!grid) return;

      const reduced = prefersReducedMotion() || document.hidden;
      const dir = slideDirection > 0 ? 1 : (slideDirection < 0 ? -1 : 0);

      if (monthSlot) monthSlot.querySelectorAll('.rb-cal-month-ghost').forEach((g) => g.remove());
      if (monthLabel) {
        const prevLabelText = monthLabel.textContent || '';
        const nextLabel = `${calendarViewYear} 年 ${calendarViewMonth + 1} 月`;
        const changed = prevLabelText !== nextLabel;
        if (changed && dir && monthSlot && !reduced && typeof monthLabel.animate === 'function') {
          monthLabel.getAnimations().forEach((a) => a.cancel());
          const mGhost = document.createElement('span');
          mGhost.className = 'rb-cal-month-ghost font-bold text-[15px] text-[var(--ink-primary)] tracking-[-0.02em] whitespace-nowrap pl-1';
          mGhost.setAttribute('aria-hidden', 'true');
          mGhost.textContent = prevLabelText;
          monthSlot.appendChild(mGhost);
          const mgAnim = mGhost.animate([
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0, transform: `translate3d(${-dir * 16}px, 0, 0)` }
          ], { duration: 170, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' });
          const dropMGhost = () => { if (mGhost.isConnected) mGhost.remove(); };
          mgAnim.onfinish = dropMGhost;
          mgAnim.oncancel = dropMGhost;

          monthLabel.textContent = nextLabel;
          monthLabel.animate([
            { opacity: 0, transform: `translate3d(${dir * 18}px, 0, 0)` },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' }
          ], { duration: 250, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
        } else {
          monthLabel.textContent = nextLabel;
        }
      }

      if (gridStage) gridStage.querySelectorAll('.rb-cal-grid-ghost').forEach((g) => g.remove());
      const shouldSlideGrid = Boolean(dir && gridStage && grid.children.length > 0 && !reduced && typeof grid.animate === 'function');
      let oldGridH = 0;
      let gridGhost = null;
      if (shouldSlideGrid) {
        oldGridH = gridStage.offsetHeight;
        gridStage.getAnimations().forEach((a) => a.cancel());
        grid.getAnimations().forEach((a) => a.cancel());
        gridGhost = grid.cloneNode(true);
        gridGhost.removeAttribute('id');
        gridGhost.setAttribute('aria-hidden', 'true');
        gridGhost.classList.add('rb-cal-grid-ghost');
        gridStage.appendChild(gridGhost);
      }

      const todayStr = getLocalDateString();
      const selectedStr = state.plannedDate || todayStr;
      const closedWeekdays = getClosedWeekdaysSet();

      const firstDayOfMonth = new Date(calendarViewYear, calendarViewMonth, 1);
      const startWeekday = firstDayOfMonth.getDay();
      const daysInMonth = new Date(calendarViewYear, calendarViewMonth + 1, 0).getDate();
      const prevMonthDays = new Date(calendarViewYear, calendarViewMonth, 0).getDate();

      const cells = [];
      for (let i = 0; i < startWeekday; i++) {
        cells.push({ empty: true });
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(calendarViewYear, calendarViewMonth, day);
        cells.push({ dateObj: d, inMonth: true });
      }

      let monthHasAnyClosed = false;
      grid.innerHTML = cells.map((cell) => {
        if (cell.empty) {
          return '<span class="h-10" aria-hidden="true"></span>';
        }
        const { dateObj } = cell;
        const dateStr = getLocalDateString(dateObj);
        const dayNum = dateObj.getDate();
        const dow = dateObj.getDay();
        const isSelected = dateStr === selectedStr;
        const isToday = dateStr === todayStr;
        const isWeekend = dow === 0 || dow === 6;
        const hasClosedSpot = closedWeekdays.has(dow);
        if (hasClosedSpot) monthHasAnyClosed = true;

        let pillCls = 'w-9 h-9 rounded-full flex flex-col items-center justify-center relative transition-colors ';
        if (isSelected) {
          pillCls += 'bg-[var(--ink-l1)] text-white font-bold';
        } else if (isToday) {
          pillCls += 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)] font-bold';
        } else if (isWeekend) {
          pillCls += 'text-[var(--ink-secondary)] font-semibold hover:bg-[var(--lg-trough-bg)]';
        } else {
          pillCls += 'text-[var(--ink-primary)] font-semibold hover:bg-[var(--lg-trough-bg)]';
        }

        const dotRow = hasClosedSpot
          ? `<span class="absolute bottom-[3px] w-1 h-1 rounded-full pointer-events-none ${isSelected ? 'bg-amber-300' : 'bg-amber-500'}"></span>`
          : '';
        const numShiftCls = hasClosedSpot ? '-translate-y-[2px] leading-none' : 'leading-none';

        return `
          <button type="button" onclick="pickCalendarDate('${dateStr}')"
            aria-label="${dateStr}${isToday ? '（今天）' : ''}${hasClosedSpot ? '（當日有已勾選站點公休）' : ''}"
            class="rb-btn h-10 flex items-center justify-center cursor-pointer tabular-nums text-[13.5px]">
            <span class="${pillCls}">
              <span class="${numShiftCls}">${dayNum}</span>
              ${dotRow}
            </span>
          </button>
        `;
      }).join('');

      if (shouldSlideGrid) {
        const newGridH = grid.offsetHeight;
        if (gridGhost) {
          const ggAnim = gridGhost.animate([
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0, transform: `translate3d(${-dir * 34}px, 0, 0)` }
          ], { duration: 180, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' });
          const dropGGhost = () => { if (gridGhost.isConnected) gridGhost.remove(); };
          ggAnim.onfinish = dropGGhost;
          ggAnim.oncancel = dropGGhost;
        }
        grid.animate([
          { opacity: 0, transform: `translate3d(${dir * 38}px, 0, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ], { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
        if (oldGridH > 0 && newGridH > 0 && Math.abs(newGridH - oldGridH) > 1 && typeof gridStage.animate === 'function') {
          gridStage.animate([
            { height: `${oldGridH}px` },
            { height: `${newGridH}px` }
          ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
        }
      }

      const legendRow = document.getElementById('calendarLegendRow');
      if (legendRow) {
        legendRow.classList.toggle('hidden', !monthHasAnyClosed);
      }
    }

    function toggleDatePickerPopover() {
      const menu = document.getElementById('datePickerDropdownMenu');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        syncCalendarViewToDate(state.plannedDate || getLocalDateString());
        renderCalendarPopover(0);
      }
      toggleCustomDropdown('datePicker');
    }

    function shiftCalendarMonth(delta) {
      calendarViewMonth += delta;
      if (calendarViewMonth < 0) {
        calendarViewMonth = 11;
        calendarViewYear--;
      } else if (calendarViewMonth > 11) {
        calendarViewMonth = 0;
        calendarViewYear++;
      }
      renderCalendarPopover(delta > 0 ? 1 : -1);
    }

    function pickCalendarDate(dateStr) {
      closeAllCustomDropdowns();
      setPlannedDate(dateStr);
    }

    let lastInputWasKey = false;
    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Escape' || ev.key.startsWith('Arrow')) {
          lastInputWasKey = true;
        }
      }, true);
      document.addEventListener('pointerdown', () => {
        lastInputWasKey = false;
      }, true);
    }

    function syncHeaderDropdownElevation() {
      const header = document.getElementById('appHeader');
      const backdrop = document.getElementById('headerPopoverBackdrop');
      const hasOpen = Object.values(CUSTOM_DROPDOWNS).some((ids) => {
        const m = document.getElementById(ids.menu);
        return m && m.classList.contains('is-open');
      });
      if (header) header.classList.toggle('has-open-dropdown', hasOpen);
      if (backdrop) backdrop.classList.toggle('is-visible', hasOpen);
    }

    let sheetDetentBeforePopover = null;
    const GLASS_SELECT_DROPDOWNS = new Set(['roleSwitcher', 'datePicker', 'dateHoursStatus']);
    const dropdownCloseGlassTimers = new WeakMap();

    function closeAllCustomDropdowns(exceptKey) {
      let anyChanged = false;
      Object.entries(CUSTOM_DROPDOWNS).forEach(([key, ids]) => {
        if (key === exceptKey) return;
        const btn = document.getElementById(ids.btn);
        const menu = document.getElementById(ids.menu);
        const wasOpen = Boolean(menu && menu.classList.contains('is-open'));
        const pendingCloseTimer = menu ? dropdownCloseGlassTimers.get(menu) : null;
        const isExpanded = Boolean(btn && btn.getAttribute('aria-expanded') === 'true');
        const glassState = menu ? (menu.dataset.lgSelectState || 'closed') : 'closed';
        if (!wasOpen && !pendingCloseTimer && !isExpanded && glassState === 'closed') {
          return;
        }
        anyChanged = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
        if (GLASS_SELECT_DROPDOWNS.has(key)) {
          if (menu) {
            delete menu.dataset.lgInstant;
            menu.classList.remove('is-open');
            if (wasOpen || glassState === 'open' || glassState === 'opening') {
              closeGlassSelect(menu, {
                instant: lastInputWasKey,
                onClosed: () => refreshShellGlass(menu)
              });
            }
          }
        } else {
          if (menu) {
            if (pendingCloseTimer) {
              clearTimeout(pendingCloseTimer);
              dropdownCloseGlassTimers.delete(menu);
            }
            if (lastInputWasKey) menu.dataset.lgInstant = '1';
            else delete menu.dataset.lgInstant;
            menu.classList.remove('is-open');
            menu.style.transform = '';
            if (wasOpen && !lastInputWasKey) {
              const t = setTimeout(() => {
                dropdownCloseGlassTimers.delete(menu);
                if (!menu.classList.contains('is-open')) refreshShellGlass(menu);
              }, 175);
              dropdownCloseGlassTimers.set(menu, t);
            } else if (wasOpen) {
              refreshShellGlass(menu);
            }
            if (lastInputWasKey) {
              requestAnimationFrame(() => delete menu.dataset.lgInstant);
            }
          }
          if (wasOpen && !exceptKey && btn && !lastInputWasKey) {
            setTimeout(() => playLiquidPulse(btn, { holdSec: 0.14, maxGrowPx: 4 }), 110);
          }
        }
      });
      if (exceptKey !== 'roleSwitcher') {
        editingRoleId = null;
      }
      if (!exceptKey && sheetDetentBeforePopover) {
        const restoreDetent = sheetDetentBeforePopover;
        sheetDetentBeforePopover = null;
        if (isMobileSheetViewport()) {
          setTimeout(() => {
            if (!document.querySelector('#headerPopoverPortal .rb-header-popover.is-open')) {
              setMobileSheetDetent(restoreDetent, { recenterMap: false });
            }
          }, 120);
        }
      }
      if (anyChanged) syncHeaderDropdownElevation();
    }

    function openCustomDropdown(key) {
      const cfg = CUSTOM_DROPDOWNS[key];
      if (!cfg) return;
      const btn = document.getElementById(cfg.btn);
      const menu = document.getElementById(cfg.menu);
      if (!btn || !menu) return;
      if (isMobileSheetViewport() && sheetDetentBeforePopover === null) {
        const curDetent = getMobileSheetDetent();
        if (curDetent === 'half' || curDetent === 'full') {
          sheetDetentBeforePopover = curDetent;
          setMobileSheetDetent('peek', { recenterMap: false });
        }
      }
      closeAllCustomDropdowns(key);
      const headerEl = document.getElementById('appHeader');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
      const btnRect = btn.getBoundingClientRect();
      const menuW = Math.min(Math.max(240, window.innerWidth - 24), 388);
      const menuLeft = (window.innerWidth - menuW) / 2;
      const originX = Math.round(Math.max(18, Math.min(menuW - 18, (btnRect.left + btnRect.width / 2) - menuLeft)));
      menu.style.top = `${Math.round((headerRect && headerRect.bottom > 0 ? headerRect.bottom : 72) + (GLASS_SELECT_DROPDOWNS.has(key) ? 12 : 8))}px`;
      btn.setAttribute('aria-expanded', 'true');
      const pendingCloseTimer = dropdownCloseGlassTimers.get(menu);
      if (pendingCloseTimer) {
        clearTimeout(pendingCloseTimer);
        dropdownCloseGlassTimers.delete(menu);
      }

      if (GLASS_SELECT_DROPDOWNS.has(key)) {
        menu.style.transformOrigin = '50% 50%';
        delete menu.dataset.lgInstant;
        menu.classList.add('is-open');
        openGlassSelect(menu, {
          originEl: btn,
          swayEl: btn,
          mode: 'popover',
          baseRadius: 28,
          items: collectGlassSelectItems(key, menu),
          instant: lastInputWasKey,
          onOpened: () => {
            refreshShellGlass(menu);
            refreshScrollEdgeFades(menu);
            if (key === 'roleSwitcher') {
              syncRoleNavSlider(false);
              syncRoleThemeSlider(false);
            }
          }
        });
      } else {
        menu.style.transformOrigin = `${originX}px top`;
        menu.style.transform = '';
        if (lastInputWasKey) {
          menu.dataset.lgInstant = '1';
          menu.classList.add('is-open');
          requestAnimationFrame(() => delete menu.dataset.lgInstant);
        } else {
          delete menu.dataset.lgInstant;
          menu.classList.add('is-open');
        }
        refreshShellGlass(menu);
        requestAnimationFrame(() => refreshShellGlass(menu));
      }
      refreshScrollEdgeFades(menu);
      triggerHaptic('light');
      syncHeaderDropdownElevation();
    }

    function toggleCustomDropdown(key) {
      const cfg = CUSTOM_DROPDOWNS[key];
      if (!cfg) return;
      const btn = document.getElementById(cfg.btn);
      const menu = document.getElementById(cfg.menu);
      if (!btn || !menu) return;
      const selState = menu.dataset.lgSelectState || '';
      const currentlyOpen = menu.classList.contains('is-open') || selState === 'open' || selState === 'opening';
      if (!currentlyOpen) {
        openCustomDropdown(key);
      } else {
        closeAllCustomDropdowns();
      }
    }

    // 彈窗系統：嚴格禁止切換 display: none（改以 visibility/opacity/pointer-events 常駐）＋ 鍵盤 Tab Focus Trap
    const MODAL_FOCUSABLE_SELECTOR = 'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    let activeFocusTrapModal = null;
    let lastFocusedBeforeModal = null;

    function handleModalFocusTrapKeydown(e) {
      if (e.key !== 'Tab' || !activeFocusTrapModal || !activeFocusTrapModal.classList.contains('is-open')) return;
      const focusables = Array.from(activeFocusTrapModal.querySelectorAll(MODAL_FOCUSABLE_SELECTOR))
        .filter((el) => el.offsetParent !== null && !el.closest('.hidden'));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !activeFocusTrapModal.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !activeFocusTrapModal.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }

    function syncModalDepthState() {
      const anyOpen = Boolean(document.querySelector('.rb-modal-backdrop.is-open'));
      document.body.classList.toggle('is-modal-depth-active', anyOpen);
    }

    function openUnifiedModal(modal) {
      if (!modal) return;
      if (!activeFocusTrapModal && document.activeElement && document.activeElement !== document.body) {
        lastFocusedBeforeModal = document.activeElement;
      }
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('is-open');
      activeFocusTrapModal = modal;
      document.removeEventListener('keydown', handleModalFocusTrapKeydown);
      document.addEventListener('keydown', handleModalFocusTrapKeydown);
      syncModalDepthState();
      const panelEl = modal.querySelector('.rb-modal-panel');
      if (panelEl) {
        refreshShellGlass(panelEl);
        requestAnimationFrame(() => refreshShellGlass(panelEl));
      }
    }

    function closeUnifiedModal(modal) {
      if (!modal) return;
      if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      const panelEl = modal.querySelector('.rb-modal-panel');
      if (panelEl) refreshShellGlass(panelEl);
      if (activeFocusTrapModal === modal) {
        activeFocusTrapModal = document.querySelector('.rb-modal-backdrop.is-open');
        if (!activeFocusTrapModal) {
          document.removeEventListener('keydown', handleModalFocusTrapKeydown);
          if (lastFocusedBeforeModal && lastFocusedBeforeModal.isConnected && typeof lastFocusedBeforeModal.focus === 'function') {
            try { lastFocusedBeforeModal.focus({ preventScroll: true }); } catch (_) {}
          }
          lastFocusedBeforeModal = null;
        }
      }
      syncModalDepthState();
    }

    const segmentedLiquidTimers = new WeakMap();
    const segmentedIndicatorRafs = new WeakMap();

    function syncSegmentedIndicator(containerId, indicatorId, activeBtn) {
      const container = document.getElementById(containerId);
      const indicator = document.getElementById(indicatorId);
      if (!container || !indicator || !activeBtn) return;
      const prevRaf = segmentedIndicatorRafs.get(container);
      if (prevRaf) cancelAnimationFrame(prevRaf);
      const rafId = requestAnimationFrame(() => {
        segmentedIndicatorRafs.delete(container);
        if (animateSegmentedTabTo(containerId, activeBtn)) {
          return;
        }
        const w = activeBtn.offsetWidth;
        const left = activeBtn.offsetLeft;
        if (w > 0) {
          const prevLeft = indicator.dataset.lastLeft;
          const prevNum = prevLeft !== undefined ? Number(prevLeft) : NaN;
          const deltaX = Number.isFinite(prevNum) ? (left - prevNum) : 0;
          const moved = Number.isFinite(prevNum) && Math.abs(deltaX) > 1;
          indicator.dataset.lastLeft = String(left);
          indicator.style.width = `${w}px`;
          indicator.style.transform = `translate3d(${left}px, 0, 0)`;
          indicator.style.opacity = '1';
          if (moved) {
            const oldTimer = segmentedLiquidTimers.get(indicator);
            if (oldTimer) clearTimeout(oldTimer);
            indicator.dataset.moveDir = deltaX > 0 ? 'right' : 'left';
            indicator.classList.add('is-liquid-moving');
            playMicroMotion('lens', indicator);
            const t = setTimeout(() => {
              indicator.classList.remove('is-liquid-moving');
              delete indicator.dataset.moveDir;
              segmentedLiquidTimers.delete(indicator);
            }, 380);
            segmentedLiquidTimers.set(indicator, t);
          }
        }
      });
      segmentedIndicatorRafs.set(container, rafId);
    }

    function syncAllSegmentedIndicators() {
      const activeModeBtn = document.querySelector(`.mode-btn[data-mode="${state.travelMode}"]`);
      syncSegmentedIndicator('travelModeSegmented', 'travelModeIndicator', activeModeBtn);
      const activeMobileModeBtn = document.querySelector(`.mobile-mode-btn[data-mobile-mode="${state.travelMode}"]`);
      syncSegmentedIndicator('mobileTravelModeSegmented', 'mobileTravelModeIndicator', activeMobileModeBtn);
      const activeMobileBtn = activeMobileTab === 'map'
        ? document.getElementById('mobileTabMapBtn')
        : document.getElementById('mobileTabListBtn');
      syncSegmentedIndicator('mobileTabSegmented', 'mobileTabIndicator', activeMobileBtn);
      syncNavProviderUI();
    }

    // ==========================================
    // 黑曜石動態島多通知卡匣引擎 v2（Obsidian Dynamic Island Deck）
    // 支援：3 拍翡翠綠勾勾繪製、載入就地變形、保護釘選 Undo、智慧併入與垂直扇展
    // ==========================================
    const ISLAND_MAX_VISIBLE = 3;
    const islandStack = [];
    let islandExpanded = false;
    let islandNextId = 1;
    let islandDocOutsideBound = false;
    let mutualIncludeNudgeTimer = null;

    function resolveIslandTone(msg, explicitTone) {
      if (explicitTone === 'ok' || explicitTone === 'success') return 'success';
      if (explicitTone === 'loading' || explicitTone === 'sync') return 'loading';
      if (explicitTone === 'error') return 'error';
      if (explicitTone === 'warn' || explicitTone === 'warning') return 'warning';
      if (explicitTone === 'neutral') return 'neutral';
      if (/^(讀取|同步|載入|定位|查詢店家資訊|解析地點|解析).{0,6}中$/.test(msg)) return 'loading';
      if (/失敗|錯誤|無法連線|離線|異常/.test(msg)) return 'error';
      if (/注意|逾時|尚未|公休|待補|無法|請先|剪貼簿|分店|補充|至少|排程|未查到|查無|無地點|無站點|未設定|已封鎖|未允許|未彈出|未就緒|偏移|僅開啟/.test(msg)) return 'warning';
      if (/已刪除|已復原|已還原|已收回|已取消|已移至候選|暫時移出|已從本機|已關閉/.test(msg)) return 'neutral';
      return 'success';
    }

    function resolveIslandIconKind(tone, msg, tag) {
      if (tone === 'loading') return 'spinner';
      if (tone === 'error') return 'error-island';
      if (tone === 'warning') return 'warning-island';
      if (tone === 'neutral') {
        if (tag === 'undo-delete') return 'trash';
        if (/復原|還原|收回|取消|移出|移除|關閉/.test(msg)) {
          return 'rotate-ccw';
        }
        return 'info-dot';
      }
      return 'check-island';
    }

    function resolveIslandDuration(tone, hasAction, msg, explicitMs, tag) {
      if (typeof explicitMs === 'number' && explicitMs >= 800) {
        return explicitMs;
      }
      if (tone === 'loading') return 8000;
      if (tag === 'undo-delete' || tag === 'undo-optimize') return 7000;
      if (tag === 'pwa-update') return 6500;
      if (hasAction) return 4500;
      const base = tone === 'error' ? 3400 : (tone === 'warning' ? 2800 : 1800);
      const extra = Math.max(0, String(msg || '').length - 10) * 110;
      return Math.min(4800, Math.max(1600, base + extra));
    }

    function resolveIslandActionKind(actionLabel) {
      if (actionLabel === '排入路線' || actionLabel === '套用' || actionLabel === '更新') return 'primary';
      if (actionLabel === '復原') return 'undo';
      return 'subtle';
    }

    function applyIslandCardAria(card, tone, tag) {
      if (!card) return;
      if (tone === 'error' || tag === 'undo-delete') {
        card.setAttribute('role', 'alert');
        card.setAttribute('aria-live', 'assertive');
      } else {
        card.setAttribute('role', 'status');
        card.removeAttribute('aria-live');
      }
    }

    function buildIslandIconSvg(iconKind) {
      if (iconKind === 'spinner') {
        return renderIcon('spinner', { strokeWidth: 2.1 });
      }
      if (iconKind === 'error-island') {
        return renderIcon('error-island', { strokeWidth: 2.2 });
      }
      if (iconKind === 'warning-island') {
        return renderIcon('warning-island', { strokeWidth: 2.3 });
      }
      if (iconKind === 'trash') {
        return renderIcon('trash', { strokeWidth: 2.0 });
      }
      if (iconKind === 'rotate-ccw') {
        return renderIcon('rotate-ccw', { strokeWidth: 2.0 });
      }
      if (iconKind === 'info-dot') {
        return renderIcon('info-dot', { strokeWidth: 2.0 });
      }
      return renderIcon('check-island', { strokeWidth: 2.4 });
    }

    function startCardProgressAnim(item) {
      const bar = item && item.el ? item.el.querySelector('.lg-island-progress') : null;
      if (!bar) return;
      if (item.progressAnim) {
        try { item.progressAnim.cancel(); } catch (_) {}
        item.progressAnim = null;
      }
      if (typeof bar.getAnimations === 'function') {
        bar.getAnimations().forEach((a) => a.cancel());
      }
      if (!item.showProgress || !(item.durationMs > 0)) {
        bar.style.opacity = '0';
        bar.style.transform = 'scaleX(0)';
        return;
      }
      const frac = Math.max(0.02, Math.min(1, item.remainingMs / item.durationMs));
      bar.style.opacity = '1';
      bar.style.transform = `scaleX(${frac.toFixed(4)})`;
      if (prefersReducedMotion() || typeof bar.animate !== 'function') return;
      item.progressAnim = bar.animate(
        [
          { transform: `scaleX(${frac.toFixed(4)})` },
          { transform: 'scaleX(0)' }
        ],
        { duration: Math.max(120, item.remainingMs), easing: 'linear', fill: 'forwards' }
      );
      if (item.paused) {
        try { item.progressAnim.pause(); } catch (_) {}
      }
    }

    function pauseIslandCard(item) {
      if (!item || item.exiting || item.paused) return;
      item.paused = true;
      if (item.timerId) {
        clearTimeout(item.timerId);
        item.timerId = null;
      }
      if (item.startedAt > 0 && item.remainingMs > 0) {
        const elapsed = Date.now() - item.startedAt;
        item.remainingMs = Math.max(250, item.remainingMs - elapsed);
      }
      if (item.progressAnim) {
        try { if (item.progressAnim.playState === 'running') item.progressAnim.pause(); } catch (_) {}
      }
    }

    function resumeIslandCard(item) {
      if (!item || item.exiting) return;
      const idx = islandStack.indexOf(item);
      if (idx !== 0 || islandExpanded) return;
      item.paused = false;
      if (item.progressAnim) {
        try {
          if (item.progressAnim.playState === 'paused') item.progressAnim.play();
        } catch (_) {}
      } else if (item.showProgress) {
        startCardProgressAnim(item);
      }
      if (item.timerId) clearTimeout(item.timerId);
      if (item.remainingMs > 0) {
        item.startedAt = Date.now();
        item.timerId = setTimeout(() => {
          item.timerId = null;
          dismissIslandCard(item, false);
        }, item.remainingMs);
      }
    }

    function setIslandStackExpanded(expanded) {
      const next = Boolean(expanded) && islandStack.length > 1;
      if (islandExpanded === next) return;
      islandExpanded = next;
      const deck = document.getElementById('statusMicroPill');
      if (deck) deck.classList.toggle('is-expanded', islandExpanded);
      if (islandExpanded) {
        islandStack.forEach((it) => pauseIslandCard(it));
      } else if (islandStack[0]) {
        resumeIslandCard(islandStack[0]);
      }
      syncIslandDeckLayout();
    }

    function ensureIslandOutsideListener() {
      if (islandDocOutsideBound) return;
      islandDocOutsideBound = true;
      document.addEventListener('pointerdown', (e) => {
        if (!islandExpanded) return;
        const deck = document.getElementById('statusMicroPill');
        if (deck && e.target && typeof deck.contains === 'function' && deck.contains(e.target)) return;
        setIslandStackExpanded(false);
      }, { passive: true });
    }

    function syncIslandDeckLayout() {
      const deck = document.getElementById('statusMicroPill');
      if (!deck) return;
      if (islandStack.length <= 1 && islandExpanded) {
        islandExpanded = false;
      }
      deck.classList.toggle('is-expanded', islandExpanded);
      const front = islandStack[0] || null;
      if (front) {
        deck.setAttribute('data-tone', front.tone);
        deck.setAttribute('data-stack-count', String(islandStack.length));
      } else {
        deck.removeAttribute('data-tone');
        deck.setAttribute('data-stack-count', '0');
      }

      islandStack.forEach((item, idx) => {
        if (!item.el) return;
        item.el.setAttribute('data-rank', String(idx));
        const badge = item.el.querySelector('.lg-island-stack-badge');
        if (badge) {
          if (idx === 0 && islandStack.length > 1 && !islandExpanded) {
            badge.textContent = `+${islandStack.length - 1}`;
            badge.hidden = false;
            badge.disabled = false;
            badge.classList.remove('hidden');
            badge.setAttribute('aria-label', `展開其餘 ${islandStack.length - 1} 則通知`);
          } else {
            badge.textContent = '';
            badge.hidden = true;
            badge.disabled = true;
            badge.classList.add('hidden');
            badge.removeAttribute('aria-label');
          }
        }
        if (idx === 0 && !islandExpanded) {
          if (item.paused && !item.dragState) resumeIslandCard(item);
        } else {
          pauseIslandCard(item);
        }
      });
    }

    function dismissIslandCard(item, immediate, exitOpts) {
      if (!item || item.exiting) return;
      item.exiting = true;
      if (item.timerId) {
        clearTimeout(item.timerId);
        item.timerId = null;
      }
      if (item.progressAnim) {
        try { item.progressAnim.cancel(); } catch (_) {}
        item.progressAnim = null;
      }
      const idx = islandStack.indexOf(item);
      if (idx !== -1) islandStack.splice(idx, 1);
      if (!item.actionTriggered && typeof item.onDismiss === 'function') {
        const dismissFn = item.onDismiss;
        item.onDismiss = null;
        try { dismissFn(); } catch (_) {}
      } else {
        item.onDismiss = null;
      }
      syncIslandDeckLayout();

      const el = item.el;
      if (!el || !el.isConnected) return;
      el.classList.remove('is-swiping');

      if (immediate || prefersReducedMotion()) {
        if (typeof el.getAnimations === 'function') el.getAnimations().forEach((a) => a.cancel());
        el.remove();
        return;
      }

      const swipedExit = Boolean(exitOpts && exitOpts.swiped);
      const isDI = document.documentElement.classList.contains('is-dynamic-island');
      if (swipedExit && !isDI && typeof el.animate === 'function') {
        const dx = Number(exitOpts.dx || 0);
        const dy = Number(exitOpts.dy || 0);
        const horizontalDominant = Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12;
        const endX = horizontalDominant ? dx + (dx >= 0 ? 56 : -56) : dx;
        const endY = horizontalDominant ? dy : Math.min(-42, dy - 28);
        const curT = el.style.transform || 'translate3d(-50%, 0px, 0)';
        const curOp = Number(el.style.opacity === '' ? 1 : el.style.opacity);
        el.getAnimations().forEach((a) => a.cancel());
        const anim = el.animate(
          [
            { transform: curT, opacity: curOp },
            { transform: `translate3d(calc(-50% + ${endX.toFixed(1)}px), ${endY.toFixed(1)}px, 0) scale(0.92)`, opacity: 0 }
          ],
          { duration: 180, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }
        );
        anim.onfinish = () => el.remove();
        return;
      }

      el.classList.add('is-exiting');
      setTimeout(() => {
        if (el.isConnected) el.remove();
      }, 190);
    }

    function attachIslandCardGestures(item) {
      const card = item.el;
      if (!card) return;
      const resetSwipeDrag = (animateSnapBack) => {
        const st = item.dragState;
        item.dragState = null;
        card.classList.remove('is-swiping');
        if (!st || item.exiting) return;
        if (animateSnapBack && !prefersReducedMotion() && typeof card.animate === 'function' && st.moved) {
          const curTransform = card.style.transform || 'translate3d(-50%, 0px, 0)';
          const curOpacity = Number(card.style.opacity === '' ? 1 : card.style.opacity);
          card.style.transform = '';
          card.style.opacity = '';
          card.animate(
            [
              { transform: curTransform, opacity: curOpacity },
              { transform: st.baseTransform || 'translate3d(-50%, 0px, 0)', opacity: 1 }
            ],
            { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
        } else {
          card.style.transform = '';
          card.style.opacity = '';
        }
        if (islandStack[0] === item && !islandExpanded) {
          resumeIslandCard(item);
        }
      };

      card.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse' && islandStack[0] === item && !item.dragState && !islandExpanded) {
          pauseIslandCard(item);
        }
      });
      card.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && islandStack[0] === item && !item.dragState && !islandExpanded) {
          resumeIslandCard(item);
        }
      });

      card.addEventListener('pointerdown', (e) => {
        if (item.exiting) return;
        if (e.button !== undefined && e.button !== 0) return;
        if (e.target && typeof e.target.closest === 'function') {
          if (e.target.closest('.lg-island-action-btn') || e.target.closest('.lg-island-stack-badge')) return;
        }
        const rankIdx = islandStack.indexOf(item);
        if (rankIdx > 0 && !islandExpanded) return;
        pauseIslandCard(item);
        const now = performance.now();
        const isDI = document.documentElement.classList.contains('is-dynamic-island');
        const expandedOffset = islandExpanded ? (rankIdx * (isDI ? 92 : 48)) : 0;
        item.dragState = {
          pointerId: e.pointerId,
          captured: false,
          moved: false,
          baseY: expandedOffset,
          baseTransform: `translate3d(-50%, ${expandedOffset}px, 0)`,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          lastT: now,
          dx: 0,
          dy: 0,
          vx: 0,
          vy: 0
        };
      });

      card.addEventListener('pointermove', (e) => {
        const st = item.dragState;
        if (!st || e.pointerId !== st.pointerId) return;
        const now = performance.now();
        const dt = Math.max(8, now - st.lastT);
        st.dx = e.clientX - st.startX;
        st.dy = e.clientY - st.startY;
        st.vx = (e.clientX - st.lastX) / dt;
        st.vy = (e.clientY - st.lastY) / dt;
        st.lastX = e.clientX;
        st.lastY = e.clientY;
        st.lastT = now;

        const dist = Math.hypot(st.dx, st.dy);
        if (!st.moved && dist > 4) {
          st.moved = true;
          card.classList.add('is-swiping');
          if (!st.captured && typeof card.setPointerCapture === 'function') {
            try {
              card.setPointerCapture(e.pointerId);
              st.captured = true;
            } catch (_) {}
          }
        }
        if (st.moved) {
          const visualDy = st.dy > 0 ? Math.min(18, st.dy * 0.25) : st.dy;
          const fade = Math.max(0.32, 1 - Math.max(-st.dy / 72, Math.abs(st.dx) / 140));
          card.style.transform = `translate3d(calc(-50% + ${st.dx.toFixed(1)}px), ${(st.baseY + visualDy).toFixed(1)}px, 0)`;
          card.style.opacity = fade.toFixed(3);
        }
      });

      card.addEventListener('pointerup', (e) => {
        if (!item.dragState) {
          const rankIdx = islandStack.indexOf(item);
          if (rankIdx > 0 && !islandExpanded && !(e.target && e.target.closest && e.target.closest('.lg-island-action-btn'))) {
            triggerHaptic('selection');
            setIslandStackExpanded(true);
          }
          return;
        }
        const st = item.dragState;
        if (e.pointerId !== st.pointerId) return;
        const dist = Math.hypot(st.dx, st.dy);
        const shouldDismiss = st.dy < -18 || Math.abs(st.dx) > 44 || st.vy < -0.35 || Math.abs(st.vx) > 0.42;
        if (st.captured && typeof card.releasePointerCapture === 'function') {
          try { card.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (shouldDismiss) {
          item.dragState = null;
          triggerHaptic('selection');
          const visualDy = st.dy > 0 ? Math.min(18, st.dy * 0.25) : st.dy;
          dismissIslandCard(item, false, { swiped: true, dx: st.dx, dy: visualDy });
          return;
        }
        if (dist < 6 && !item.actionLabel) {
          item.dragState = null;
          card.classList.remove('is-swiping');
          triggerHaptic('selection');
          dismissIslandCard(item, false);
          return;
        }
        resetSwipeDrag(true);
      });

      card.addEventListener('pointercancel', (e) => {
        const st = item.dragState;
        if (!st || e.pointerId !== st.pointerId) return;
        if (st.captured && typeof card.releasePointerCapture === 'function') {
          try { card.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        resetSwipeDrag(true);
      });
    }

    function updateIslandCard(item, nextOpts) {
      if (!item || !item.el || item.exiting) return;
      const { message, tone, iconKind, actionLabel, onAction, onDismiss, showProgress, durationMs, tag, triggerMorphPulse } = nextOpts;
      const prevIcon = item.iconKind;
      const prevTone = item.tone;

      if (item.timerId) {
        clearTimeout(item.timerId);
        item.timerId = null;
      }
      if (item.progressAnim) {
        try { item.progressAnim.cancel(); } catch (_) {}
        item.progressAnim = null;
      }

      item.tag = tag;
      item.message = message;
      item.tone = tone;
      item.iconKind = iconKind;
      item.actionLabel = actionLabel;
      item.onAction = onAction;
      item.onDismiss = typeof onDismiss === 'function' ? onDismiss : null;
      item.actionTriggered = false;
      item.showProgress = showProgress;
      item.durationMs = durationMs;
      item.remainingMs = durationMs;
      item.startedAt = Date.now();
      item.paused = false;
      item.protected = tag === 'undo-delete' || tag === 'undo-optimize' || tag === 'pwa-update';

      item.el.setAttribute('data-tone', tone);
      applyIslandCardAria(item.el, tone, tag);
      const shouldReignite = prevIcon !== iconKind || prevTone !== tone || tone === 'success';
      const causticEl = item.el.querySelector('.lg-island-caustic');
      if (causticEl && shouldReignite) {
        const freshCaustic = causticEl.cloneNode(false);
        causticEl.replaceWith(freshCaustic);
      }
      const iconEl = item.el.querySelector('.lg-island-icon');
      if (iconEl && shouldReignite) {
        const freshIcon = iconEl.cloneNode(false);
        freshIcon.innerHTML = buildIslandIconSvg(iconKind);
        iconEl.replaceWith(freshIcon);
      }
      const textEl = item.el.querySelector('.lg-island-text');
      if (textEl) textEl.textContent = message;

      const actionBtn = item.el.querySelector('.lg-island-action-btn');
      if (actionBtn) {
        if (actionLabel && typeof onAction === 'function') {
          actionBtn.textContent = actionLabel;
          actionBtn.hidden = false;
          actionBtn.disabled = false;
          actionBtn.setAttribute('data-action-kind', resolveIslandActionKind(actionLabel));
          actionBtn.classList.remove('hidden');
          item.el.classList.add('has-action');
        } else {
          actionBtn.textContent = '';
          actionBtn.hidden = true;
          actionBtn.disabled = true;
          actionBtn.removeAttribute('data-action-kind');
          actionBtn.classList.add('hidden');
          item.el.classList.remove('has-action');
        }
      }

      syncIslandDeckLayout();
      if (islandStack[0] === item && !islandExpanded) {
        startCardProgressAnim(item);
        item.timerId = setTimeout(() => {
          item.timerId = null;
          dismissIslandCard(item, false);
        }, item.remainingMs);
        if (triggerMorphPulse && !prefersReducedMotion() && typeof item.el.animate === 'function') {
          item.el.getAnimations().forEach((a) => a.cancel());
          item.el.animate(
            [
              { transform: 'translate3d(-50%, 0px, 0) scale(1)' },
              { transform: 'translate3d(-50%, 0px, 0) scale(1.035, 1.015)', offset: 0.42 },
              { transform: 'translate3d(-50%, 0px, 0) scale(1)' }
            ],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
        }
      } else {
        pauseIslandCard(item);
      }
    }

    function createIslandCardItem(opts) {
      const card = document.createElement('div');
      card.className = 'lg-island-card is-entering';
      card.setAttribute('data-tone', opts.tone);
      applyIslandCardAria(card, opts.tone, opts.tag);

      const causticEl = document.createElement('span');
      causticEl.className = 'lg-island-caustic';
      causticEl.setAttribute('aria-hidden', 'true');

      const iconEl = document.createElement('span');
      iconEl.className = 'lg-island-icon';
      iconEl.setAttribute('aria-hidden', 'true');
      iconEl.innerHTML = buildIslandIconSvg(opts.iconKind);

      const textEl = document.createElement('span');
      textEl.className = 'lg-island-text';
      textEl.textContent = opts.message;

      const stackBadge = document.createElement('button');
      stackBadge.type = 'button';
      stackBadge.className = 'lg-island-stack-badge hidden';
      stackBadge.hidden = true;
      stackBadge.disabled = true;

      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'lg-island-action-btn hidden';
      actionBtn.hidden = true;
      actionBtn.disabled = true;

      const progressEl = document.createElement('span');
      progressEl.className = 'lg-island-progress';
      progressEl.setAttribute('aria-hidden', 'true');

      card.appendChild(causticEl);
      card.appendChild(iconEl);
      card.appendChild(textEl);
      card.appendChild(stackBadge);
      card.appendChild(actionBtn);
      card.appendChild(progressEl);

      const item = {
        id: islandNextId++,
        tag: opts.tag,
        message: opts.message,
        tone: opts.tone,
        iconKind: opts.iconKind,
        actionLabel: opts.actionLabel,
        onAction: opts.onAction,
        onDismiss: typeof opts.onDismiss === 'function' ? opts.onDismiss : null,
        actionTriggered: false,
        showProgress: opts.showProgress,
        durationMs: opts.durationMs,
        remainingMs: opts.durationMs,
        startedAt: Date.now(),
        paused: false,
        timerId: null,
        protected: opts.protected,
        el: card,
        progressAnim: null,
        dragState: null,
        exiting: false,
        createdAt: Date.now()
      };

      stackBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerHaptic('selection');
        setIslandStackExpanded(!islandExpanded);
      });

      actionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fn = item.onAction;
        item.actionTriggered = true;
        dismissIslandCard(item, false);
        if (typeof fn === 'function') {
          try { fn(); } catch (_) {}
        }
      });

      if (opts.actionLabel && typeof opts.onAction === 'function') {
        actionBtn.textContent = opts.actionLabel;
        actionBtn.hidden = false;
        actionBtn.disabled = false;
        actionBtn.setAttribute('data-action-kind', resolveIslandActionKind(opts.actionLabel));
        actionBtn.classList.remove('hidden');
        card.classList.add('has-action');
      }

      attachIslandCardGestures(item);
      return item;
    }

    function pauseStatusMicroPillTimer() {
      if (islandStack[0]) pauseIslandCard(islandStack[0]);
    }

    function resumeStatusMicroPillTimer() {
      if (islandStack[0] && !islandExpanded) resumeIslandCard(islandStack[0]);
    }

    function dismissStatusMicroPill(immediate, exitOpts) {
      if (islandStack.length === 0) return;
      dismissIslandCard(islandStack[0], immediate, exitOpts);
    }

    function dismissStatusMicroPillByTag(tag) {
      if (!tag) return;
      const target = islandStack.find((it) => it && it.tag === tag);
      if (target) dismissIslandCard(target, false);
    }

    function handleStatusPillAction() {
      const front = islandStack[0];
      if (!front) return;
      const fn = front.onAction;
      front.actionTriggered = true;
      dismissIslandCard(front, false);
      if (typeof fn === 'function') {
        try { fn(); } catch (_) {}
      }
    }

    // 跨平台環境偵測：
    // 1. 僅 Chromium（非 iOS WebKit/Safari）標記 html.has-svg-backdrop 以在小水滴啟用 SVG 邊緣折射
    // 2. 偵測 iPhone 15 Pro Standalone PWA（navigator.standalone === true 且安全區頂距 >= 50px）標記 html.is-dynamic-island
    function detectPlatformCapabilities() {
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
      const isIOS = /iPhone|iPad|iPod/i.test(ua);
      const isChromiumBlink = (/Chrome|Chromium|Edg/i.test(ua)) && !isIOS;
      document.documentElement.classList.toggle('has-svg-backdrop', isChromiumBlink);

      let safeTopPx = 0;
      let probe = document.getElementById('iosSafeAreaTopProbe');
      if (!probe && document.body) {
        probe = document.createElement('div');
        probe.id = 'iosSafeAreaTopProbe';
        probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);pointer-events:none;visibility:hidden;z-index:-1;';
        document.body.appendChild(probe);
      }
      if (probe) {
        safeTopPx = Math.round(probe.getBoundingClientRect().height || 0);
      }
      const isStandalone = Boolean(window.navigator && window.navigator.standalone === true);
      const hasDynamicIsland = isStandalone && safeTopPx >= 50;
      document.documentElement.classList.toggle('is-dynamic-island', hasDynamicIsland);
      return { isChromiumBlink, isStandalone, safeTopPx, hasDynamicIsland };
    }

    function showStatusPill(message, durationMs, tone, options) {
      const deck = document.getElementById('statusMicroPill');
      if (!deck) return;
      ensureIslandOutsideListener();

      const msg = String(message || '').trim();
      if (!msg) return;
      const opts = options || {};
      const tag = opts.tag ? String(opts.tag) : '';
      const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === 'function');
      const actionLabel = hasAction ? String(opts.actionLabel) : '';
      const onAction = hasAction ? opts.onAction : null;
      const onDismiss = typeof opts.onDismiss === 'function' ? opts.onDismiss : null;
      const resolvedTone = resolveIslandTone(msg, tone);
      const iconKind = resolveIslandIconKind(resolvedTone, msg, tag);
      const duration = resolveIslandDuration(resolvedTone, hasAction, msg, durationMs, tag);
      const showProgress = Boolean(opts.showProgress || (hasAction && duration >= 3200));
      const protectedFlag = tag === 'undo-delete' || tag === 'undo-optimize' || tag === 'pwa-update';

      // 1. 同 tag 通知原地更新（保護性釘選在 rank 0 時，非保護通知仍守原位）
      if (tag) {
        const sameTagItem = islandStack.find((it) => it && !it.exiting && it.tag === tag);
        if (sameTagItem) {
          const curIdx = islandStack.indexOf(sameTagItem);
          const frontLocked = islandStack[0] && islandStack[0] !== sameTagItem && islandStack[0].protected && !protectedFlag;
          if (!frontLocked && curIdx > 0) {
            islandStack.splice(curIdx, 1);
            islandStack.unshift(sameTagItem);
          }
          updateIslandCard(sameTagItem, {
            message: msg,
            tone: resolvedTone,
            iconKind,
            actionLabel,
            onAction,
            onDismiss,
            showProgress,
            durationMs: duration,
            tag,
            triggerMorphPulse: true
          });
          return sameTagItem.el;
        }
      }

      // 2. 前景若為 loading 且 tag 相容，收到非 loading 結果立即就地蛻變（旋轉球 → 綠勾勾／紅叉）
      const frontItem = islandStack[0];
      if (frontItem && !frontItem.exiting && frontItem.tone === 'loading' && resolvedTone !== 'loading' && (!frontItem.tag || !tag || frontItem.tag === tag)) {
        updateIslandCard(frontItem, {
          message: msg,
          tone: resolvedTone,
          iconKind,
          actionLabel,
          onAction,
          onDismiss,
          showProgress,
          durationMs: duration,
          tag,
          triggerMorphPulse: true
        });
        return frontItem.el;
      }

      // 3. 750ms 內重複內容合併防洗版
      const now = Date.now();
      const dupItem = islandStack.find((it) => (
        it && !it.exiting && it.message === msg && it.tone === resolvedTone && (now - it.createdAt) < 750
      ));
      if (dupItem) {
        dupItem.createdAt = now;
        updateIslandCard(dupItem, {
          message: msg,
          tone: resolvedTone,
          iconKind,
          actionLabel,
          onAction,
          onDismiss: onDismiss || dupItem.onDismiss,
          showProgress,
          durationMs: duration,
          tag: dupItem.tag || tag,
          triggerMorphPulse: islandStack[0] === dupItem
        });
        return dupItem.el;
      }

      // 4. 插入新卡（前景為保護性 Undo/更新 且本則非保護時，貼心退居 rank 1 不覆蓋復原鈕）
      const newItem = createIslandCardItem({
        tag,
        message: msg,
        tone: resolvedTone,
        iconKind,
        actionLabel,
        onAction,
        onDismiss,
        showProgress,
        durationMs: duration,
        protected: protectedFlag
      });

      const keepFrontProtected = Boolean(frontItem && !frontItem.exiting && frontItem.protected && !protectedFlag);
      if (keepFrontProtected) {
        islandStack.splice(1, 0, newItem);
      } else {
        islandStack.unshift(newItem);
      }

      // 超出 3 層上限時優先淘汰最舊的非保護尾卡
      while (islandStack.length > ISLAND_MAX_VISIBLE) {
        let evictIdx = -1;
        for (let i = islandStack.length - 1; i >= 0; i--) {
          if (!islandStack[i].protected) {
            evictIdx = i;
            break;
          }
        }
        if (evictIdx === -1) evictIdx = islandStack.length - 1;
        const evicted = islandStack[evictIdx];
        dismissIslandCard(evicted, false);
      }

      deck.appendChild(newItem.el);
      syncIslandDeckLayout();

      if (prefersReducedMotion()) {
        newItem.el.classList.remove('is-entering');
      } else {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!newItem.exiting && newItem.el.isConnected) {
              newItem.el.classList.remove('is-entering');
            }
          });
        });
      }

      if (islandStack[0] === newItem && !islandExpanded) {
        startCardProgressAnim(newItem);
        newItem.timerId = setTimeout(() => {
          newItem.timerId = null;
          dismissIslandCard(newItem, false);
        }, newItem.remainingMs);
      } else {
        pauseIslandCard(newItem);
      }

      return newItem.el;
    }

    window.showStatusPill = showStatusPill;
    window.dismissStatusMicroPill = dismissStatusMicroPill;

    // ==========================================
    // 11.6 原生 PWA share_target 攔截 ＋ 120Hz 極速匯入琉璃卡（含重複防呆與 3 拍落地動畫）
    // ==========================================
    const QUICK_IMPORT_CATEGORIES = ['咖啡甜點', '美食餐廳', '逛街散步', '景點玩樂', '其他地點'];
    const DEFAULT_QUICK_IMPORT_CATEGORY = '景點玩樂';
    const quickImportSpring = createSpringDriver({
      stiffness: SNAPPY_SPRING.stiffness,
      damping: SNAPPY_SPRING.damping,
      mass: 1,
      settlePosEps: 0.002,
      settleVelEps: 0.002,
      motionToken: 'quick-import'
    });
    let quickImportState = {
      active: false,
      requestId: 0,
      resolving: false,
      pendingImportId: '',
      candidate: null,
      selectedCategory: DEFAULT_QUICK_IMPORT_CATEGORY,
      duplicateSpot: null,
      autoVotedSpotId: null,
      autoVoteStatus: 'none'
    };
    const PENDING_QUICK_IMPORT_TTL_MS = 24 * 60 * 60 * 1000;
    let pendingQuickImportQueue = [];
    const dismissedPendingImportIds = new Set();
    let preferredPendingQuickImportId = '';
    let pendingQuickImportNextTimer = 0;
    let quickImportBatchAddedIds = [];
    const quickImportSwipe = {
      pointerId: null,
      tracking: false,
      dragging: false,
      lockedAxis: null,
      startX: 0,
      startY: 0,
      baseTx: 0,
      curTx: 0,
      curRot: 0,
      cardWidth: 360,
      threshold: 104,
      armedDir: 0,
      snappingBack: false,
      wasMidFlight: false,
      exiting: false,
      suppressBackdropClickUntil: 0
    };
    const activeFlyingQuickImportCards = new Set();
    let flyingQuickImportCardSeq = 0;

    function clearFlyingQuickImportCards() {
      Array.from(activeFlyingQuickImportCards).forEach((entry) => {
        if (entry && entry.spring) entry.spring.stop();
        if (entry && entry.el && entry.el.parentNode) entry.el.parentNode.removeChild(entry.el);
      });
      activeFlyingQuickImportCards.clear();
    }

    function launchFlyingQuickImportCard(panel, opts) {
      if (!panel) return;
      const deck = document.getElementById('qiCardDeck');
      if (!deck) return;

      const cardW = panel.offsetWidth || 360;
      const cardH = panel.offsetHeight || 240;
      const clone = panel.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      clone.setAttribute('aria-hidden', 'true');
      clone.setAttribute('inert', '');
      clone.classList.remove('rb-modal-panel', 'rb-quick-import-panel', 'is-refracting', 'is-swiping');
      clone.classList.add('rb-qi-flying-card');
      clone.style.removeProperty('backdrop-filter');
      clone.style.removeProperty('-webkit-backdrop-filter');
      clone.style.width = `${cardW}px`;
      clone.style.height = `${cardH}px`;

      const isSwipeExit = opts && (opts.exitDirection === 'left' || opts.exitDirection === 'right');
      const dir = opts && opts.exitDirection === 'right' ? 1 : -1;
      const startTx = isSwipeExit ? (Number(opts.startTx) || 0) : 0;
      const startRot = Math.max(-14, Math.min(14, startTx / 28));
      const startTy = Math.min(26, Math.abs(startTx) * 0.05);
      clone.style.transform = `translate3d(${startTx.toFixed(2)}px, ${startTy.toFixed(2)}px, 0) rotate(${startRot.toFixed(2)}deg)`;
      clone.style.opacity = '1';
      deck.appendChild(clone);

      const targetTx = dir * Math.max(380, (window.innerWidth || 412) * 1.15);
      const travel = Math.max(120, Math.abs(targetTx - startTx));
      const rawVel = Number(opts && opts.velocityPxPerSec) || 0;
      const launchVel = dir * Math.max(isSwipeExit ? 1250 : 1450, Math.abs(rawVel));
      const { cueLeft, cueRight } = getQuickImportSwipeEls();
      const cueEl = dir > 0 ? cueRight : cueLeft;
      const cueStartOp = cueEl && cueEl.style.opacity !== '' ? (Number(cueEl.style.opacity) || 0) : 0;

      const flySpring = createSpringDriver({
        stiffness: 290,
        damping: 26,
        mass: 1,
        settlePosEps: 8,
        settleVelEps: 48,
        motionToken: `quick-import-fly-${++flyingQuickImportCardSeq}`
      });
      const entry = { el: clone, spring: flySpring };
      activeFlyingQuickImportCards.add(entry);

      flySpring.start({
        from: startTx,
        to: targetTx,
        velocity: launchVel,
        onHighFreq(x) {
          const p = Math.min(1, Math.abs(x - startTx) / travel);
          const rot = Math.max(-14, Math.min(14, x / 28));
          const ty = Math.min(26, Math.abs(x) * 0.05);
          const op = Math.max(0, 1 - Math.max(0, p - 0.18) * 1.25);
          clone.style.transform = `translate3d(${x.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
          clone.style.opacity = op.toFixed(3);
          if (cueEl && !quickImportSwipe.dragging) {
            cueEl.style.opacity = Math.max(0, cueStartOp * (1 - p * 1.45)).toFixed(3);
          }
        },
        onSettle() {
          activeFlyingQuickImportCards.delete(entry);
          if (clone.parentNode) clone.parentNode.removeChild(clone);
          if (cueEl && !quickImportSwipe.dragging && quickImportSwipe.curTx === 0) {
            cueEl.style.opacity = '0';
            cueEl.style.transform = '';
            cueEl.classList.remove('is-armed');
          }
        }
      });
    }

    function getQuickImportSwipeEls() {
      return {
        modal: document.getElementById('shareQuickImportModal'),
        backdrop: document.getElementById('qiFocusBackdrop'),
        panel: document.getElementById('shareQuickImportPanel'),
        back1: document.getElementById('qiDeckCardBack1'),
        back2: document.getElementById('qiDeckCardBack2'),
        glowConfirm: document.getElementById('qiSwipeEdgeGlowConfirm'),
        glowCancel: document.getElementById('qiSwipeEdgeGlowCancel'),
        cueLeft: document.getElementById('qiSwipeCueLeft'),
        cueRight: document.getElementById('qiSwipeCueRight')
      };
    }

    function getRemainingQuickImportItems() {
      const curId = quickImportState.pendingImportId || '';
      return pendingQuickImportQueue.filter((item) => item && item.id && item.id !== curId);
    }

    function hasNextDeckCard() {
      return Boolean(quickImportState.pendingImportId && getRemainingQuickImportItems().length > 0);
    }

    function renderQuickImportDeckPreview() {
      const { back1, back2 } = getQuickImportSwipeEls();
      const rest = quickImportState.pendingImportId ? getRemainingQuickImportItems() : [];
      if (back1) {
        if (rest.length >= 1) {
          const nextItem = rest[0];
          const nextTitleEl = document.getElementById('qiDeckNextTitle');
          const nextCatEl = document.getElementById('qiDeckNextCat');
          const nextPreviewTitleEl = document.getElementById('qiDeckNextPreviewTitle');
          const nextPreviewCatEl = document.getElementById('qiDeckNextPreviewCat');
          const shortNextName = smartShortSpotName(nextItem.name) || '新分享地點';
          if (nextTitleEl) nextTitleEl.textContent = shortNextName;
          if (nextPreviewTitleEl) nextPreviewTitleEl.textContent = shortNextName;
          const catHint = nextItem.categoryHint || nextItem.category || '';
          const cat = QUICK_IMPORT_CATEGORIES.includes(nextItem.category)
            ? nextItem.category
            : mapInferredCategoryToQuickChip(nextItem.name, catHint);
          if (nextCatEl) nextCatEl.textContent = cat;
          if (nextPreviewCatEl) nextPreviewCatEl.textContent = cat;
          back1.style.transform = '';
          back1.style.opacity = '';
          back1.classList.remove('hidden');
        } else {
          back1.classList.add('hidden');
          back1.style.transform = '';
          back1.style.opacity = '';
        }
      }
      if (back2) {
        if (rest.length >= 2) {
          back2.style.transform = '';
          back2.style.opacity = '';
          back2.classList.remove('hidden');
        } else {
          back2.classList.add('hidden');
          back2.style.transform = '';
          back2.style.opacity = '';
        }
      }
    }

    function resetQuickImportSwipeVisuals(options) {
      const opts = options || {};
      const { modal, backdrop, panel, back1, back2, glowConfirm, glowCancel, cueLeft, cueRight } = getQuickImportSwipeEls();
      if (glowConfirm) glowConfirm.style.opacity = '0';
      if (glowCancel) glowCancel.style.opacity = '0';
      if (!opts.preserveCues) {
        [cueLeft, cueRight].forEach((cue) => {
          if (!cue) return;
          cue.style.opacity = '0';
          cue.style.transform = '';
          cue.classList.remove('is-armed');
        });
      }
      if (back1) {
        back1.style.transform = '';
        back1.style.opacity = '';
      }
      if (back2) {
        back2.style.transform = '';
        back2.style.opacity = '';
      }
      if (panel) panel.classList.remove('is-swiping');
      if (modal) modal.classList.remove('is-swiping-qi');
      if (backdrop && !opts.preserveBackdrop) backdrop.style.opacity = '';
      quickImportSwipe.curTx = 0;
      quickImportSwipe.curRot = 0;
      quickImportSwipe.armedDir = 0;
      quickImportSwipe.snappingBack = false;
    }

    function applyQuickImportSwipeVisuals(tx) {
      const { backdrop, panel, glowConfirm, glowCancel, cueLeft, cueRight } = getQuickImportSwipeEls();
      if (!panel) return;
      const reduced = prefersReducedMotion();
      const rot = reduced ? 0 : Math.max(-8.5, Math.min(8.5, tx / 32));
      const ty = reduced ? 0 : Math.min(12, Math.abs(tx) * 0.04);
      quickImportSwipe.curTx = tx;
      quickImportSwipe.curRot = rot;
      panel.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;

      const threshold = quickImportSwipe.threshold || 104;
      const progress = Math.min(1, Math.abs(tx) / threshold);
      const canConfirm = !quickImportState.resolving && Boolean(quickImportState.candidate);

      if (glowConfirm) {
        glowConfirm.style.opacity = (tx > 0 && canConfirm) ? Math.min(1, progress * 1.1).toFixed(3) : '0';
      }
      if (glowCancel) {
        glowCancel.style.opacity = tx < 0 ? Math.min(1, progress * 1.1).toFixed(3) : '0';
      }

      if (cueRight) {
        if (tx > 0 && canConfirm) {
          const armed = tx >= threshold;
          const cueOp = Math.min(1, Math.max(0, (progress - 0.1) / 0.62));
          const cueScale = reduced ? 1 : (armed ? 1.06 : 0.92 + 0.08 * progress);
          const cueY = reduced ? 0 : (1 - progress) * 8;
          const cueX = reduced ? 0 : Math.min(16, tx * 0.08);
          cueRight.style.opacity = cueOp.toFixed(3);
          cueRight.style.transform = `translate3d(${cueX.toFixed(2)}px, ${cueY.toFixed(2)}px, 0) scale(${cueScale.toFixed(3)})`;
          cueRight.classList.toggle('is-armed', armed);
        } else {
          cueRight.style.opacity = '0';
          cueRight.style.transform = '';
          cueRight.classList.remove('is-armed');
        }
      }

      if (cueLeft) {
        if (tx < 0) {
          const armed = tx <= -threshold;
          const cueOp = Math.min(1, Math.max(0, (progress - 0.1) / 0.62));
          const cueScale = reduced ? 1 : (armed ? 1.06 : 0.92 + 0.08 * progress);
          const cueY = reduced ? 0 : (1 - progress) * 8;
          const cueX = reduced ? 0 : Math.max(-16, tx * 0.08);
          cueLeft.style.opacity = cueOp.toFixed(3);
          cueLeft.style.transform = `translate3d(${cueX.toFixed(2)}px, ${cueY.toFixed(2)}px, 0) scale(${cueScale.toFixed(3)})`;
          cueLeft.classList.toggle('is-armed', armed);
        } else {
          cueLeft.style.opacity = '0';
          cueLeft.style.transform = '';
          cueLeft.classList.remove('is-armed');
        }
      }

      const hasNext = hasNextDeckCard();
      if (hasNext) {
        if (backdrop) backdrop.style.opacity = '1';
      } else if (backdrop) {
        backdrop.style.opacity = tx === 0 ? '' : Math.max(0.68, 1 - progress * 0.28).toFixed(3);
      }
    }

    function normalizeDuplicateQuerySearch(searchStr) {
      const raw = String(searchStr || '').trim();
      if (!raw) return '';
      const body = raw.startsWith('?') ? raw.slice(1) : raw;
      return body.replace(/\?(?=(?:room|share_url|share_text|share_title|share|api_url|backend)=)/gi, '&');
    }

    function parseShareIntentFromSearch(searchStr) {
      const params = new URLSearchParams(normalizeDuplicateQuerySearch(searchStr));
      const shareUrl = preprocessLocationInput(params.get('share_url') || '');
      const shareText = preprocessLocationInput(params.get('share_text') || '');
      const shareTitle = preprocessLocationInput(params.get('share_title') || '');
      const shareShort = preprocessLocationInput(params.get('share') || '');
      if (!shareUrl && !shareText && !shareTitle && !shareShort) return null;

      const combined = [shareUrl, shareText, shareTitle, shareShort].filter(Boolean).join(' ');
      let extractedUrl = extractMapUrlFromText(combined);
      if (extractedUrl && !isSupportedMapUrl(extractedUrl)) {
        // 檢查組合字串中是否藏有支援的 Google / Apple 地圖連結
        const allUrls = combined.match(/https?:\/\/[^\s<>"'「」『』【】，。！？；：]+/gi) || [];
        const preferred = allUrls.find((u) => isSupportedMapUrl(u));
        if (preferred) extractedUrl = preferred.replace(/[.,;!?]+$/, '');
      }

      const stripUrl = (str) => String(str || '')
        .replace(/https?:\/\/[^\s<>"'「」『』【】，。！？；：]+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const fallbackTitle = stripUrl(shareTitle) || stripUrl(shareText) || stripUrl(shareShort) || '';
      const hasUsefulTitle = Boolean(
        fallbackTitle
        && !isAppleMeaninglessTitle(fallbackTitle)
        && !/^(?:Google\s*(?:地圖|Maps)|Maps)$/i.test(fallbackTitle)
      );
      const rawQuery = (extractedUrl && hasUsefulTitle)
        ? `${fallbackTitle}\n${extractedUrl}`
        : (extractedUrl || fallbackTitle || combined);
      if (!rawQuery) return null;

      return {
        rawQuery,
        extractedUrl,
        fallbackTitle,
        rawCombined: combined
      };
    }

    function captureInitialShareIntent() {
      const intent = parseShareIntentFromSearch(window.location.search);
      if (!intent) return null;

      // 立即清除網址列上的分享參數（同步修復雙 ? 並保留乾淨 ?room= 與 hash），防止重新整理重複觸發匯入
      try {
        const cleanParams = new URLSearchParams(normalizeDuplicateQuerySearch(window.location.search));
        ['share_url', 'share_text', 'share_title', 'share'].forEach((k) => cleanParams.delete(k));
        const qs = cleanParams.toString();
        const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
        window.history.replaceState({}, '', nextUrl);
      } catch (_) {}

      return intent;
    }

    function resolveActiveRoomFallbackForShare(provisionalRoomId) {
      if (!db && typeof firebase !== 'undefined' && firebaseConfig.databaseURL) {
        try {
          ensureFirebaseDb();
        } catch (_) {}
      }
      if (!db) return Promise.resolve(null);
      return db.ref('appMeta/activeRoom').once('value')
        .then((snap) => {
          const meta = snap && typeof snap.val === 'function' ? snap.val() : null;
          const targetRoom = meta && meta.roomId ? extractRoomCodeFromInput(meta.roomId) : '';
          if (
            targetRoom
            && targetRoom !== provisionalRoomId
            && state.roomId === provisionalRoomId
            && state.spots.length === 0
          ) {
            if (meta.roomName) state.roomName = String(meta.roomName).trim();
            switchToRoom(targetRoom, { silent: true });
            if (meta.roomName && !state.roomName) state.roomName = String(meta.roomName).trim();
            refreshQuickImportDuplicateAndTitle();
            return targetRoom;
          }
          syncActiveRoomMeta(true);
          return state.roomId;
        })
        .catch(() => {
          syncActiveRoomMeta(true);
          return state.roomId;
        });
    }

    function mapInferredCategoryToQuickChip(nameText, categoryHint) {
      const res = inferSmartCategoryWithConfidence(nameText, categoryHint);
      if (res.confidence === 'low') return '其他地點';
      return normalizeSpotCategoryLabel(res.category);
    }

    // 智慧短名化（清單、橫向軌道與極速匯入卡共用：僅於前半段 >= 4 字且非純台灣縣市行政區名時截斷 | / ｜，詳情頁保留完整原名）
    function smartShortSpotName(rawName) {
      const full = toTraditionalTW(String(rawName || '').trim());
      if (!full) return '未命名地點';
      const parts = full.split(/[|｜]/);
      if (parts.length > 1) {
        const head = parts[0].trim();
        const isPureTwArea = /^(?:台灣|臺灣)?(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)[市縣]?(?:[\u4e00-\u9fff]{1,3}[區鄉鎮市])?$/.test(head);
        if (head.length >= 4 && !isPureTwArea) return head;
      }
      return full;
    }

    function normalizeSpotNameForDup(name) {
      return String(name || '')
        .toLowerCase()
        .replace(/[\s\-_·・|｜()（）【】\[\]「」『』.,!?'’"“”]+/g, '')
        .trim();
    }

    function computeCoordsDistanceMeters(pairA, pairB) {
      if (!pairA || !pairB) return Infinity;
      const toRad = (deg) => (deg * Math.PI) / 180;
      const dLat = toRad(pairB[0] - pairA[0]);
      const dLng = toRad(pairB[1] - pairA[1]);
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(pairA[0])) * Math.cos(toRad(pairB[0])) * Math.sin(dLng / 2) ** 2;
      return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function findDuplicateSpotInCurrentRoom(candidate) {
      if (!candidate) return null;
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const candPlaceId = String(candidate.placeId || '').trim();
      const candNormName = normalizeSpotNameForDup(candidate.name);
      const candShortNormName = normalizeSpotNameForDup(smartShortSpotName(candidate.name));
      const candPair = parseCoordPair(candidate.coords);

      for (const spot of spots) {
        if (!spot) continue;
        if (candPlaceId && spot.placeId && String(spot.placeId).trim() === candPlaceId) {
          return spot;
        }
        const spotNorm = normalizeSpotNameForDup(spot.name);
        const spotShortNorm = normalizeSpotNameForDup(smartShortSpotName(spot.name));
        if (candNormName && spotNorm && (candNormName === spotNorm || (candShortNormName && candShortNormName === spotShortNorm))) {
          return spot;
        }
        if (candPair) {
          const spotPair = parseCoordPair(spot.coords);
          if (spotPair && computeCoordsDistanceMeters(candPair, spotPair) <= 30) {
            return spot;
          }
        }
      }
      return null;
    }

    function updateQuickImportCategoryUI() {
      const strip = document.getElementById('qiCategoryStrip');
      if (!strip) return;
      strip.querySelectorAll('[data-qi-cat]').forEach((btn) => {
        const isSel = btn.getAttribute('data-qi-cat') === quickImportState.selectedCategory;
        btn.classList.toggle('is-selected', isSel);
        btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
      });
    }

    function selectQuickImportCategory(cat) {
      if (!QUICK_IMPORT_CATEGORIES.includes(cat)) return;
      if (quickImportState.selectedCategory !== cat) triggerHaptic('tick');
      quickImportState.selectedCategory = cat;
      updateQuickImportCategoryUI();
    }

    function applyDuplicateShareAutoVote(dupSpot) {
      if (!dupSpot || quickImportState.autoVoteStatus !== 'none') return;
      if (isMemoryReadOnly()) {
        quickImportState.autoVoteStatus = 'readonly';
        quickImportState.autoVotedSpotId = null;
        return;
      }
      // 先鎖狀態再寫入與重繪，避免 renderAll 觸發 refreshQuickImportDuplicateAndTitle 時重複執行
      quickImportState.autoVoteStatus = 'pending';
      const res = setSpotVoteForCurrentRole(dupSpot.id, true, { fromQuickImport: true });
      if (res.ok && res.changed) {
        quickImportState.autoVoteStatus = 'voted';
        quickImportState.autoVotedSpotId = dupSpot.id;
        triggerHaptic('damped');
      } else if (res.ok && res.alreadyVoted) {
        quickImportState.autoVoteStatus = 'already-voted';
        quickImportState.autoVotedSpotId = null;
        triggerHaptic('tick');
      } else {
        quickImportState.autoVoteStatus = 'readonly';
        quickImportState.autoVotedSpotId = null;
      }
    }

    function handleQuickImportSecondaryAction() {
      if (quickImportState.active && quickImportState.autoVoteStatus === 'voted' && quickImportState.autoVotedSpotId) {
        const res = setSpotVoteForCurrentRole(quickImportState.autoVotedSpotId, false, { fromQuickImport: true });
        if (res.ok) {
          quickImportState.autoVoteStatus = 'retracted';
          quickImportState.autoVotedSpotId = null;
          triggerHaptic('tick');
          updateQuickImportConfirmButton();
          return;
        }
      }
      closeShareQuickImport();
    }

    function updateQuickImportConfirmButton() {
      const btn = document.getElementById('qiConfirmBtn');
      const cancelBtn = document.getElementById('qiCancelBtn');
      const dupBadge = document.getElementById('qiDuplicateBadge');
      const dupBadgeIcon = document.getElementById('qiDuplicateBadgeIcon');
      const dupBadgeText = document.getElementById('qiDuplicateBadgeText');
      const catStrip = document.getElementById('qiCategoryStrip');
      const voteRow = document.getElementById('qiVoteStatusRow');
      const voteIcon = document.getElementById('qiVoteStatusIcon');
      const voteText = document.getElementById('qiVoteStatusText');
      const voteCountEl = document.getElementById('qiVoteStatusCount');
      const cueLeftLabel = document.getElementById('qiSwipeCueLeftLabel');
      const cueRightLabel = document.getElementById('qiSwipeCueRightLabel');
      const hintLeftText = document.getElementById('qiSwipeHintLeftText');
      const hintRightWrap = document.getElementById('qiSwipeHintRightWrap');
      const hintRightText = document.getElementById('qiSwipeHintRightText');
      if (!btn) return;

      if (quickImportState.resolving) {
        btn.disabled = true;
        btn.textContent = '解析中…';
        if (cancelBtn) cancelBtn.textContent = '取消';
        if (cueLeftLabel) cueLeftLabel.textContent = '取消';
        if (cueRightLabel) cueRightLabel.textContent = '解析中…';
        if (hintLeftText) hintLeftText.textContent = '左滑取消';
        if (hintRightText) hintRightText.textContent = '解析中…';
        if (hintRightWrap) hintRightWrap.classList.add('is-disabled');
        if (dupBadge) dupBadge.classList.add('hidden');
        if (catStrip) catStrip.classList.remove('hidden');
        if (voteRow) voteRow.classList.add('hidden');
        return;
      }

      const hasCandidate = Boolean(quickImportState.candidate);
      btn.disabled = !hasCandidate;
      const dupSpot = quickImportState.duplicateSpot
        ? (state.spots.find((s) => s && s.id === quickImportState.duplicateSpot.id) || quickImportState.duplicateSpot)
        : null;

      if (dupSpot) {
        quickImportState.duplicateSpot = dupSpot;
        const voteStatus = quickImportState.autoVoteStatus;
        const voteInfo = getSpotVoteInfo(dupSpot);
        const isMintTone = voteStatus === 'voted' || voteStatus === 'already-voted';

        if (dupBadge) {
          dupBadge.classList.remove('hidden', 'rb-tint-amber', 'rb-tint-mint');
          dupBadge.classList.add(isMintTone ? 'rb-tint-mint' : 'rb-tint-amber');
        }
        if (dupBadgeIcon) {
          dupBadgeIcon.innerHTML = renderIcon(isMintTone ? 'check' : 'info-circle', 'w-3 h-3 shrink-0');
        }
        if (dupBadgeText) {
          if (voteStatus === 'voted') dupBadgeText.textContent = '已投「想去」';
          else if (voteStatus === 'already-voted') dupBadgeText.textContent = '已投過「想去」';
          else if (voteStatus === 'retracted') dupBadgeText.textContent = '已收回投票';
          else dupBadgeText.textContent = '行程中已有此站';
        }

        if (catStrip) catStrip.classList.add('hidden');
        if (voteRow) {
          voteRow.classList.remove('hidden', 'is-voted');
          if (voteInfo.hasVoted) voteRow.classList.add('is-voted');
        }
        if (voteIcon) {
          voteIcon.innerHTML = renderIcon(voteInfo.hasVoted ? 'heart-filled' : 'heart', 'w-3.5 h-3.5 shrink-0');
        }
        if (voteText) {
          const names = Array.isArray(voteInfo.voterNames) ? voteInfo.voterNames.filter(Boolean) : [];
          if (names.length > 0) {
            voteText.textContent = `${names.join('、')} 想去`;
          } else {
            voteText.textContent = '目前尚無人投「想去」';
          }
        }
        if (voteCountEl) {
          voteCountEl.textContent = `${voteInfo.count} 票`;
        }

        if (cancelBtn) {
          cancelBtn.textContent = voteStatus === 'voted' ? '收回投票' : '關閉';
        }
        btn.textContent = '查看地點';
        if (cueLeftLabel) cueLeftLabel.textContent = '關閉';
        if (cueRightLabel) cueRightLabel.textContent = '查看地點';
        if (hintLeftText) hintLeftText.textContent = '左滑關閉';
        if (hintRightText) hintRightText.textContent = '右滑查看';
        if (hintRightWrap) hintRightWrap.classList.toggle('is-disabled', !hasCandidate);
      } else {
        if (dupBadge) {
          dupBadge.classList.add('hidden');
          dupBadge.classList.remove('rb-tint-mint');
          dupBadge.classList.add('rb-tint-amber');
        }
        if (catStrip) catStrip.classList.remove('hidden');
        if (voteRow) voteRow.classList.add('hidden');
        if (cancelBtn) cancelBtn.textContent = '取消';
        btn.textContent = `加入《${getCurrentRoomName()}》`;
        if (cueLeftLabel) cueLeftLabel.textContent = '取消';
        if (cueRightLabel) cueRightLabel.textContent = '加入行程';
        if (hintLeftText) hintLeftText.textContent = '左滑取消';
        if (hintRightText) hintRightText.textContent = '右滑加入';
        if (hintRightWrap) hintRightWrap.classList.toggle('is-disabled', !hasCandidate);
      }
    }

    function refreshQuickImportDuplicateAndTitle() {
      if (!quickImportState.active) return;
      if (quickImportState.candidate && !quickImportState.resolving) {
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(quickImportState.candidate);
        if (quickImportState.duplicateSpot && quickImportState.autoVoteStatus === 'none') {
          applyDuplicateShareAutoVote(quickImportState.duplicateSpot);
        }
      }
      updateQuickImportConfirmButton();
    }

    function animateQuickImportPanelEnter() {
      const panel = document.getElementById('shareQuickImportPanel');
      const modal = document.getElementById('shareQuickImportModal');
      if (!panel) return;
      quickImportSpring.stop();
      quickImportSwipe.exiting = false;
      resetQuickImportSwipeVisuals();
      if (modal) modal.style.visibility = '';
      if (prefersReducedMotion()) {
        panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
        panel.style.opacity = '1';
        return;
      }
      panel.style.transform = 'translate3d(0, 14px, 0) scale(0.92)';
      panel.style.opacity = '0';
      quickImportSpring.start({
        from: 0,
        to: 1,
        velocity: 1.6,
        onHighFreq(p) {
          const ty = (1 - p) * 14;
          const sc = 0.92 + 0.08 * p;
          const op = Math.max(0, Math.min(1, p * 1.5));
          panel.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
          panel.style.opacity = op.toFixed(3);
        },
        onSettle() {
          panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          panel.style.opacity = '1';
        }
      });
    }

    function updateQuickImportQueueBadge() {
      const badge = document.getElementById('qiQueueBadge');
      if (!badge) return;
      const restCount = quickImportState.pendingImportId ? getRemainingQuickImportItems().length : 0;
      if (quickImportState.pendingImportId && restCount > 0) {
        badge.textContent = `還有 ${restCount} 張`;
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '';
        badge.classList.add('hidden');
      }
    }

    function consumePendingQuickImport(importId) {
      const cleanId = String(importId || '').trim();
      if (!cleanId) return;
      dismissedPendingImportIds.add(cleanId);
      pendingQuickImportQueue = pendingQuickImportQueue.filter((item) => item && item.id !== cleanId);
      if (preferredPendingQuickImportId === cleanId) {
        preferredPendingQuickImportId = '';
      }
      if (db && state.roomId) {
        db.ref(`rooms/${state.roomId}/pendingQuickImports/${cleanId}`).remove().catch(() => {});
      }
      updateQuickImportQueueBadge();
    }

    function syncPendingQuickImportsFromRemote(rawMap) {
      if (!rawMap || typeof rawMap !== 'object') {
        pendingQuickImportQueue = [];
        updateQuickImportQueueBadge();
        if (!quickImportSwipe.dragging && !quickImportSwipe.exiting) {
          renderQuickImportDeckPreview();
        }
        return;
      }
      const now = Date.now();
      const myRoleId = getActiveRoleId();
      const nextList = [];
      Object.entries(rawMap).forEach(([key, val]) => {
        if (!val || typeof val !== 'object') return;
        const id = String(val.id || key || '').trim();
        const name = String(val.name || '').trim();
        if (!id || !name) return;
        const createdAt = Number(val.createdAt || 0);
        if (createdAt > 0 && now - createdAt > PENDING_QUICK_IMPORT_TTL_MS) {
          if (db && state.roomId) {
            db.ref(`rooms/${state.roomId}/pendingQuickImports/${id}`).remove().catch(() => {});
          }
          return;
        }
        if (dismissedPendingImportIds.has(id)) return;
        const itemRole = val.actorRole ? String(val.actorRole).trim() : '';
        if (itemRole && itemRole !== myRoleId && id !== preferredPendingQuickImportId) return;
        nextList.push(Object.assign({}, val, { id, name, createdAt }));
      });

      nextList.sort((a, b) => {
        if (preferredPendingQuickImportId) {
          if (a.id === preferredPendingQuickImportId) return -1;
          if (b.id === preferredPendingQuickImportId) return 1;
        }
        return (a.createdAt || 0) - (b.createdAt || 0);
      });

      pendingQuickImportQueue = nextList;
      updateQuickImportQueueBadge();
      if (!quickImportSwipe.dragging && !quickImportSwipe.exiting) {
        renderQuickImportDeckPreview();
      }
      maybeOpenNextPendingQuickImport();
    }

    function maybeOpenNextPendingQuickImport() {
      if (quickImportState.active || quickImportSwipe.exiting) return;
      if (isMemoryReadOnly() || (typeof document !== 'undefined' && document.hidden)) return;
      if (pendingQuickImportQueue.length === 0) return;
      openPendingQuickImportCard(pendingQuickImportQueue[0]);
    }

    function openPendingQuickImportCard(item, options) {
      if (!item || !item.id || !item.name) return;
      const opts = options || {};
      const fromDeckAdvance = Boolean(opts.fromDeckAdvance);
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      const skel = document.getElementById('qiSkeletonView');
      const content = document.getElementById('qiContentView');
      if (!modal || !panel) return;

      if (pendingQuickImportNextTimer) {
        clearTimeout(pendingQuickImportNextTimer);
        pendingQuickImportNextTimer = 0;
      }
      if (!fromDeckAdvance) {
        closeAllCustomDropdowns();
      }
      quickImportState.requestId++;
      quickImportState.active = true;
      quickImportState.resolving = false;
      quickImportState.pendingImportId = item.id;
      if (preferredPendingQuickImportId === item.id) {
        preferredPendingQuickImportId = '';
      }

      const cleanName = String(item.name || '').trim().slice(0, 80) || '新分享地點';
      const fallbackUrl = item.placeId
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName)}&query_place_id=${encodeURIComponent(item.placeId)}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName)}`;
      const itemUrl = (item.url && /^https?:\/\//i.test(item.url)) ? item.url : fallbackUrl;
      const sourceProvider = item.sourceProvider === 'apple' || isAppleMapsUrl(itemUrl) ? 'apple' : 'google';
      const candidate = {
        name: cleanName,
        address: item.address || '',
        phone: item.phone || '',
        rating: item.rating || '',
        reviewCount: item.reviewCount || '',
        priceLevel: item.priceLevel || '',
        openingHours: item.openingHours || '',
        weeklyHours: (item.weeklyHours && typeof item.weeklyHours === 'object') ? item.weeklyHours : null,
        url: itemUrl,
        appleUrl: isDirectApplePlaceUrl(itemUrl) ? itemUrl : '',
        placeId: item.placeId || '',
        coords: item.coords || '',
        coordSource: item.coordSource || (item.coords ? 'google_places_api' : ''),
        sourceProvider,
        metaFetchedAt: Number(item.metaFetchedAt || item.createdAt || Date.now())
      };

      quickImportState.candidate = candidate;
      quickImportState.autoVotedSpotId = null;
      quickImportState.autoVoteStatus = 'none';
      const catHint = item.categoryHint || item.category || '';
      quickImportState.selectedCategory = QUICK_IMPORT_CATEGORIES.includes(item.category)
        ? item.category
        : mapInferredCategoryToQuickChip(cleanName, catHint);
      quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(candidate);
      if (quickImportState.duplicateSpot) {
        applyDuplicateShareAutoVote(quickImportState.duplicateSpot);
      }

      if (skel) skel.classList.add('hidden');
      if (content) content.classList.remove('hidden');
      updateQuickImportQueueBadge();
      renderQuickImportDeckPreview();

      document.body.classList.add('is-quick-import-open');
      if (!modal.classList.contains('is-open')) {
        openUnifiedModal(modal);
      }
      renderQuickImportResolvedView(candidate, '', { immediateReveal: fromDeckAdvance });
      if (fromDeckAdvance) {
        const { backdrop, back1, back2 } = getQuickImportSwipeEls();
        quickImportSpring.stop();
        quickImportSwipe.exiting = false;
        resetQuickImportSwipeVisuals({
          preserveCues: activeFlyingQuickImportCards.size > 0,
          preserveBackdrop: true
        });
        if (backdrop) backdrop.style.opacity = '1';
        modal.style.visibility = '';
        panel.classList.add('is-content-revealed');
        if (prefersReducedMotion()) {
          panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          panel.style.opacity = '1';
        } else {
          panel.style.transform = 'translate3d(0, 28px, 0) scale(0.945)';
          panel.style.opacity = '0.94';
          if (back1 && !back1.classList.contains('hidden')) {
            back1.style.transform = 'translate3d(0, 40px, 0) scale(0.89)';
            back1.style.opacity = '0.76';
          }
          if (back2 && !back2.classList.contains('hidden')) {
            back2.style.transform = 'translate3d(0, 48px, 0) scale(0.84)';
            back2.style.opacity = '0';
          }
          quickImportSpring.start({
            stiffness: 340,
            damping: 28,
            from: 0,
            to: 1,
            velocity: 0.8,
            onHighFreq(p) {
              const ty = 28 * (1 - p);
              const sc = 0.945 + 0.055 * p;
              const op = Math.min(1, 0.94 + 0.06 * p);
              panel.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
              panel.style.opacity = op.toFixed(3);
              if (back1 && !back1.classList.contains('hidden')) {
                const b1Ty = 40 - 12 * p;
                const b1Sc = 0.89 + 0.055 * p;
                const b1Op = 0.76 + 0.18 * p;
                back1.style.transform = `translate3d(0, ${b1Ty.toFixed(2)}px, 0) scale(${b1Sc.toFixed(4)})`;
                back1.style.opacity = b1Op.toFixed(3);
              }
              if (back2 && !back2.classList.contains('hidden')) {
                const b2Ty = 48 - 8 * p;
                const b2Sc = 0.84 + 0.05 * p;
                const b2Op = Math.min(0.76, 0.76 * p);
                back2.style.transform = `translate3d(0, ${b2Ty.toFixed(2)}px, 0) scale(${b2Sc.toFixed(4)})`;
                back2.style.opacity = b2Op.toFixed(3);
              }
            },
            onSettle() {
              panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
              panel.style.opacity = '1';
              if (back1) {
                back1.style.transform = '';
                back1.style.opacity = '';
              }
              if (back2) {
                back2.style.transform = '';
                back2.style.opacity = '';
              }
            }
          });
        }
      } else {
        animateQuickImportPanelEnter();
      }
      triggerHaptic('soft');
    }

    function flushQuickImportBatchEffects() {
      if (!Array.isArray(quickImportBatchAddedIds) || quickImportBatchAddedIds.length === 0) return;
      const batchIds = quickImportBatchAddedIds
        .filter((id) => state.spots.some((s) => s && s.id === id));
      quickImportBatchAddedIds = [];
      if (batchIds.length === 0) return;

      const runPostImportPolish = () => {
        if (isMotionBusy()) {
          setTimeout(runPostImportPolish, 120);
          return;
        }
        deferMapPanForModalClose = true;
        try { renderPreview(); } catch (_) {}
        deferMapPanForModalClose = false;

        const lastSpot = state.spots.find((s) => s && s.id === batchIds[batchIds.length - 1]);
        if (lastSpot && getMobileSheetDetent() !== 'full') {
          focusSpotPairOnActiveMap(lastSpot, isMobileSheetViewport() ? 'half' : undefined);
          requestAnimationFrame(() => {
            animateNewMapPinsEntrance(batchIds, { quickImport: true });
          });
        }

        const runSecondaryIdle = () => {
          if (isMotionBusy()) {
            setTimeout(runSecondaryIdle, 160);
            return;
          }
          try { renderTimeline(); } catch (_) {}
          try { upsertCabinetRecord(); } catch (_) {}
          try { updateModeButtons(); } catch (_) {}
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(runSecondaryIdle, { timeout: 360 });
        } else {
          setTimeout(runSecondaryIdle, 120);
        }
      };
      requestAnimationFrame(runPostImportPolish);
    }

    function closeShareQuickImport(options) {
      const opts = options || {};
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      const backdrop = document.getElementById('qiFocusBackdrop');
      const { back1, back2 } = getQuickImportSwipeEls();
      const closedPendingId = quickImportState.pendingImportId;
      if (pendingQuickImportNextTimer) {
        clearTimeout(pendingQuickImportNextTimer);
        pendingQuickImportNextTimer = 0;
      }
      const closeWholeDeckPreserve = Boolean(opts.closeDeck && pendingQuickImportQueue.length > 1);
      const shouldPreservePending = Boolean(opts.preservePendingQueue || closeWholeDeckPreserve);

      // 必須在 consumePendingQuickImport 之前設 exiting = true，避免 RTDB .remove() 同步觸發 maybeOpenNextPendingQuickImport 重入誤開後被外層關掉
      quickImportSwipe.exiting = true;
      quickImportSwipe.snappingBack = false;
      quickImportSwipe.tracking = false;
      quickImportSwipe.dragging = false;
      setMotionBusy('quick-import-drag', false);
      quickImportState.active = false;
      quickImportState.requestId++;
      quickImportState.pendingImportId = '';
      quickImportState.autoVotedSpotId = null;
      quickImportState.autoVoteStatus = 'none';
      if (closedPendingId && !shouldPreservePending) {
        consumePendingQuickImport(closedPendingId);
      } else {
        updateQuickImportQueueBadge();
      }

      const nextDeckItem = (!shouldPreservePending && !opts.skipNextPendingQueue && !opts.closeDeck && pendingQuickImportQueue.length > 0)
        ? pendingQuickImportQueue[0]
        : null;

      if (nextDeckItem && modal && modal.classList.contains('is-open') && panel) {
        if (opts.immediate || prefersReducedMotion()) {
          clearFlyingQuickImportCards();
          quickImportSpring.stop();
          resetQuickImportSwipeVisuals();
          openPendingQuickImportCard(nextDeckItem, { fromDeckAdvance: true });
          return;
        }
        launchFlyingQuickImportCard(panel, opts);
        openPendingQuickImportCard(nextDeckItem, { fromDeckAdvance: true });
        return;
      }

      const scheduleNextPending = () => {
        if (shouldPreservePending || opts.skipNextPendingQueue || opts.closeDeck) return;
        if (!closedPendingId && pendingQuickImportQueue.length === 0) return;
        if (pendingQuickImportNextTimer) clearTimeout(pendingQuickImportNextTimer);
        pendingQuickImportNextTimer = setTimeout(() => {
          pendingQuickImportNextTimer = 0;
          maybeOpenNextPendingQuickImport();
        }, 120);
      };
      if (modal && document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      // 解除 opacity:0 當下立刻給 #mobileSheetSurface 兩幀合成層提示（不強制同步 reflow）
      const revealSurfaceEl = document.getElementById('mobileSheetSurface');
      if (revealSurfaceEl) {
        revealSurfaceEl.style.willChange = 'transform, opacity';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!document.body.classList.contains('is-quick-import-open')) {
              revealSurfaceEl.style.willChange = '';
            }
          });
        });
      }
      document.body.classList.remove('is-quick-import-open');
      if (deferLeafletBootForShare) {
        deferLeafletBootForShare = false;
        loadLeafletAssetsOnDemand();
      }
      const postCloseWarm = () => {
        // 僅於閒置且非動畫中補齊抽屜幾何快取，絕不在退場當幀強制觸發 offsetHeight 重排
        const runIdleWarm = () => {
          if (isMotionBusy()) {
            setTimeout(runIdleWarm, 140);
            return;
          }
          if (sheetController && typeof sheetController.warmColdGeometry === 'function') {
            sheetController.warmColdGeometry();
          }
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(runIdleWarm, { timeout: 260 });
        } else {
          setTimeout(runIdleWarm, 80);
        }
      };
      if (!modal || !modal.classList.contains('is-open')) {
        quickImportSwipe.exiting = false;
        resetQuickImportSwipeVisuals();
        renderQuickImportDeckPreview();
        postCloseWarm();
        flushQuickImportBatchEffects();
        scheduleNextPending();
        if (typeof opts.onClosed === 'function') opts.onClosed();
        return;
      }

      const finishClose = () => {
        clearFlyingQuickImportCards();
        quickImportSwipe.exiting = false;
        resetQuickImportSwipeVisuals();
        renderQuickImportDeckPreview();
        if (modal) modal.style.visibility = '';
        closeUnifiedModal(modal);
        if (panel) panel.classList.remove('is-content-revealed');
        postCloseWarm();
        flushQuickImportBatchEffects();
        scheduleNextPending();
        if (typeof opts.onClosed === 'function') opts.onClosed();
      };

      if (opts.immediate || !panel || prefersReducedMotion()) {
        quickImportSpring.stop();
        if (panel) {
          panel.style.transform = 'translate3d(0, 14px, 0) scale(0.92)';
          panel.style.opacity = '0';
        }
        finishClose();
        return;
      }

      const isSwipeExit = opts.exitDirection === 'left' || opts.exitDirection === 'right';
      const backdropStartOp = backdrop && backdrop.style.opacity !== '' ? (Number(backdrop.style.opacity) || 1) : 1;

      // 立即移除 is-open 防止重複點擊並同步還原底層景深；退場期間保留 visibility 待彈簧落定後統一收尾
      modal.style.visibility = 'visible';
      closeUnifiedModal(modal);

      quickImportSpring.stop();
      if (isSwipeExit) {
        const dir = opts.exitDirection === 'right' ? 1 : -1;
        const startTx = Number(opts.startTx) || 0;
        const targetTx = dir * Math.max(360, (window.innerWidth || 412) * 1.08);
        const travel = Math.max(120, Math.abs(targetTx - startTx));
        const rawVel = Number(opts.velocityPxPerSec) || 0;
        const launchVel = dir * Math.max(1150, Math.abs(rawVel));
        const { cueLeft, cueRight, glowConfirm, glowCancel } = getQuickImportSwipeEls();
        const cueStartOp = dir > 0
          ? (cueRight && cueRight.style.opacity !== '' ? Number(cueRight.style.opacity) || 0 : 0)
          : (cueLeft && cueLeft.style.opacity !== '' ? Number(cueLeft.style.opacity) || 0 : 0);

        quickImportSpring.start({
          stiffness: 260,
          damping: 28,
          from: startTx,
          to: targetTx,
          velocity: launchVel,
          settlePosEps: 6,
          settleVelEps: 40,
          onHighFreq(x) {
            const p = Math.min(1, Math.abs(x - startTx) / travel);
            const rot = Math.max(-14, Math.min(14, x / 28));
            const ty = Math.min(26, Math.abs(x) * 0.05);
            const op = Math.max(0, 1 - p * 1.15);
            panel.style.transform = `translate3d(${x.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
            panel.style.opacity = op.toFixed(3);
            const cueEl = dir > 0 ? cueRight : cueLeft;
            if (cueEl) cueEl.style.opacity = Math.max(0, cueStartOp * (1 - p * 1.4)).toFixed(3);
            const glowEl = dir > 0 ? glowConfirm : glowCancel;
            if (glowEl) glowEl.style.opacity = Math.max(0, 1 - p * 1.35).toFixed(3);
            if (backdrop) backdrop.style.opacity = Math.max(0, backdropStartOp * (1 - p * 1.25)).toFixed(3);
            if (back1 && !back1.classList.contains('hidden')) back1.style.opacity = Math.max(0, 0.94 * (1 - p * 1.4)).toFixed(3);
            if (back2 && !back2.classList.contains('hidden')) back2.style.opacity = Math.max(0, 0.76 * (1 - p * 1.4)).toFixed(3);
          },
          onSettle() {
            clearFlyingQuickImportCards();
            quickImportSwipe.exiting = false;
            resetQuickImportSwipeVisuals();
            renderQuickImportDeckPreview();
            panel.style.transform = 'translate3d(0, 14px, 0) scale(0.92)';
            panel.style.opacity = '0';
            panel.classList.remove('is-content-revealed');
            modal.style.visibility = '';
            refreshShellGlass(panel);
            postCloseWarm();
            flushQuickImportBatchEffects();
            scheduleNextPending();
            if (typeof opts.onClosed === 'function') opts.onClosed();
          }
        });
      } else {
        if (backdrop) backdrop.style.opacity = '';
        quickImportSpring.start({
          stiffness: 460,
          damping: 42,
          from: 0,
          to: 1,
          velocity: 1.0,
          onHighFreq(p) {
            const ty = 10 * p;
            const sc = 1 - 0.08 * p;
            const op = Math.max(0, 1 - p * 1.25);
            panel.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
            panel.style.opacity = op.toFixed(3);
            if (back1 && !back1.classList.contains('hidden')) back1.style.opacity = Math.max(0, 0.94 * (1 - p * 1.4)).toFixed(3);
            if (back2 && !back2.classList.contains('hidden')) back2.style.opacity = Math.max(0, 0.76 * (1 - p * 1.4)).toFixed(3);
          },
          onSettle() {
            clearFlyingQuickImportCards();
            quickImportSwipe.exiting = false;
            resetQuickImportSwipeVisuals();
            renderQuickImportDeckPreview();
            panel.style.transform = 'translate3d(0, 14px, 0) scale(0.92)';
            panel.style.opacity = '0';
            panel.classList.remove('is-content-revealed');
            modal.style.visibility = '';
            refreshShellGlass(panel);
            postCloseWarm();
            flushQuickImportBatchEffects();
            scheduleNextPending();
            if (typeof opts.onClosed === 'function') opts.onClosed();
          }
        });
      }
    }

    function renderQuickImportResolvedView(candidate, errorMsg, options) {
      const opts = options || {};
      const panel = document.getElementById('shareQuickImportPanel');
      const skel = document.getElementById('qiSkeletonView');
      const content = document.getElementById('qiContentView');
      const titleEl = document.getElementById('qiSpotTitle');
      const ratingRow = document.getElementById('qiRatingRow');
      const hoursRow = document.querySelector('#qiContentView .rb-qi-hours-row');
      const hoursDot = document.getElementById('qiHoursDot');
      const hoursText = document.getElementById('qiHoursText');
      const errEl = document.getElementById('qiErrorNotice');
      if (!panel || !content) return;

      if (titleEl) {
        titleEl.textContent = smartShortSpotName(candidate.name) || '未命名地點';
      }

      if (ratingRow) {
        const parts = [];
        if (candidate.rating) {
          const revPart = candidate.reviewCount
            ? ` <span class="text-[var(--ink-l4)] font-medium">(${escapeHtml(candidate.reviewCount)})</span>`
            : '';
          parts.push(`<span class="rb-qi-star-pill"><span class="rb-qi-star-icon" aria-hidden="true">${renderIcon('star-filled', 'w-3 h-3')}</span><span>${escapeHtml(candidate.rating)}</span>${revPart}</span>`);
        }
        const district = extractTaiwanDistrict(candidate.address || '');
        if (district) {
          parts.push(`<span class="rb-qi-district-text">${escapeHtml(district)}</span>`);
        } else if (candidate.address) {
          parts.push(`<span class="rb-qi-district-text">${escapeHtml(candidate.address)}</span>`);
        }
        ratingRow.innerHTML = parts.length > 0
          ? parts.join('<span class="opacity-35" aria-hidden="true">·</span>')
          : '<span class="text-[var(--ink-l4)]">來自外部地圖分享</span>';
      }

      // 當日營業避雷燈號（綠＝營業中或當日有開／紅＝公休／灰＝未提供）
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const dayHours = getSpotHoursForPlannedDate(candidate);
      if (hoursRow && hoursDot && hoursText) {
        hoursRow.classList.remove('is-closed');
        hoursDot.className = 'rb-hours-dot';
        if (dayHours && dayHours.text) {
          if (dayHours.isClosed) {
            hoursDot.classList.add('is-closed');
            hoursRow.classList.add('is-closed');
            hoursText.textContent = `${dateInfo.shortDay}公休`;
          } else {
            hoursDot.classList.add('is-open');
            hoursText.textContent = `${dateInfo.shortDay} ${dayHours.text}`;
          }
        } else {
          hoursDot.classList.add('is-unknown');
          hoursText.textContent = '未提供營業時間';
        }
      }

      if (errEl) {
        if (errorMsg) {
          errEl.textContent = errorMsg;
          errEl.classList.remove('hidden');
        } else {
          errEl.textContent = '';
          errEl.classList.add('hidden');
        }
      }

      updateQuickImportCategoryUI();
      updateQuickImportConfirmButton();

      if (skel) skel.classList.add('hidden');
      content.classList.remove('hidden');
      refreshScrollEdgeFades(panel);
      if (opts.immediateReveal) {
        panel.classList.add('is-content-revealed');
      } else {
        panel.classList.remove('is-content-revealed');
        void content.offsetHeight;
        requestAnimationFrame(() => {
          panel.classList.add('is-content-revealed');
        });
      }
    }

    function startShareQuickImport(intent, prelaunchedPromise) {
      if (!intent || !intent.rawQuery) return;
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      const skel = document.getElementById('qiSkeletonView');
      const content = document.getElementById('qiContentView');
      if (!modal || !panel) return;

      if (pendingQuickImportNextTimer) {
        clearTimeout(pendingQuickImportNextTimer);
        pendingQuickImportNextTimer = 0;
      }
      closeAllCustomDropdowns();
      const reqId = ++quickImportState.requestId;
      quickImportState.active = true;
      quickImportState.resolving = true;
      quickImportState.pendingImportId = '';
      quickImportState.candidate = null;
      quickImportState.duplicateSpot = null;
      quickImportState.autoVotedSpotId = null;
      quickImportState.autoVoteStatus = 'none';
      quickImportState.selectedCategory = DEFAULT_QUICK_IMPORT_CATEGORY;
      updateQuickImportQueueBadge();
      renderQuickImportDeckPreview();

      if (skel) skel.classList.remove('hidden');
      if (content) content.classList.add('hidden');
      panel.classList.remove('is-content-revealed');
      updateQuickImportConfirmButton();

      document.body.classList.add('is-quick-import-open');
      openUnifiedModal(modal);
      animateQuickImportPanelEnter();

      const workerPromise = prelaunchedPromise || resolveViaWorker(intent.rawQuery, { nocache: false });
      Promise.resolve(workerPromise).then(async (initialData) => {
        if (!quickImportState.active || reqId !== quickImportState.requestId) return;
        let data = initialData;
        if (
          (!data || data.networkOrServerError || data.status === 'FAILED')
          && isAppleMapsUrl(intent.extractedUrl || intent.rawQuery)
        ) {
          const appleFallbackText = extractAppleFallbackQueryFromUrl(intent.extractedUrl || intent.rawQuery, intent.fallbackTitle);
          if (appleFallbackText) {
            try {
              const retryData = await resolveViaWorker(appleFallbackText, { nocache: false });
              if (!quickImportState.active || reqId !== quickImportState.requestId) return;
              if (retryData && !retryData.networkOrServerError && (retryData.status === 'RESOLVED' || retryData.status === 'AMBIGUOUS')) {
                data = Object.assign({}, retryData, { provider: 'apple' });
              }
            } catch (_) {}
          }
        }

        // 若 Worker 辨識為多點路線（ROUTE），無縫轉交既有共編多站路線匯入彈窗
        if (data && !data.networkOrServerError && data.status === 'ROUTE') {
          let parsedStops = [];
          let parsedTravelMode = data.travelMode || '';
          const routeProvider = data.provider === 'apple' ? 'apple' : 'google';
          if (data.provider === 'apple' && Array.isArray(data.routeStops) && data.routeStops.length > 0) {
            parsedStops = buildPendingStopsFromAppleRoute(data.routeStops);
          } else {
            const routeUrl = data.finalUrl || intent.extractedUrl || intent.rawQuery;
            const parsedRoute = extractMultiStopRouteFromUrl(routeUrl);
            if (parsedRoute && parsedRoute.stops && parsedRoute.stops.length > 0) {
              parsedStops = parsedRoute.stops;
              parsedTravelMode = parsedRoute.travelMode || parsedTravelMode;
            }
          }
          if (parsedStops.length > 0) {
            closeShareQuickImport({ immediate: true, skipNextPendingQueue: true });
            openSpotModal();
            const smartInp = document.getElementById('inputSmartLocation');
            if (smartInp) smartInp.value = intent.extractedUrl || intent.rawQuery;
            applyMultiStopRouteToModal(parsedStops, parsedTravelMode, { provider: routeProvider });
            return;
          }
        }

        // 若為 AMBIGUOUS，取第一筆最相符候選；若解析失敗仍保留分享文字／連結供快速加入
        let resolvedObj = null;
        let fallbackErrorMsg = '';
        if (data && !data.networkOrServerError && data.status === 'RESOLVED') {
          resolvedObj = data;
        } else if (data && !data.networkOrServerError && data.status === 'AMBIGUOUS' && Array.isArray(data.candidates) && data.candidates.length > 0) {
          resolvedObj = data.candidates[0];
        } else {
          fallbackErrorMsg = '雲端細節解析略過，可直接快速加入或稍後補抓店家資訊';
        }

        const rawName = (resolvedObj && (resolvedObj.title || resolvedObj.name)) || intent.fallbackTitle || intent.rawQuery;
        const cleanName = String(rawName || '').trim().slice(0, 80) || '新分享地點';
        const address = (resolvedObj && resolvedObj.address) || '';
        const coords = (resolvedObj && resolvedObj.coords) || '';
        const coordSource = (resolvedObj && resolvedObj.coordSource) || (coords ? 'google_places_api' : '');
        const placeId = (resolvedObj && resolvedObj.placeId) || '';
        const finalUrl = (resolvedObj && resolvedObj.finalUrl)
          || intent.extractedUrl
          || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName)}`;
        const appleUrl = [resolvedObj && resolvedObj.finalUrl, intent.extractedUrl].find(u => isDirectApplePlaceUrl(u)) || '';
        const sourceProvider = isAppleMapsUrl(finalUrl || intent.extractedUrl) ? 'apple' : 'google';
        const weeklyHours = (resolvedObj && resolvedObj.weeklyHours && typeof resolvedObj.weeklyHours === 'object')
          ? resolvedObj.weeklyHours
          : null;
        const openingHours = (resolvedObj && (resolvedObj.generalHours || resolvedObj.openingHours)) || '';
        const categoryHint = (resolvedObj && resolvedObj.categoryHint) || '';

        const candidate = {
          name: cleanName,
          address,
          phone: (resolvedObj && resolvedObj.phone) || '',
          rating: (resolvedObj && resolvedObj.rating) || '',
          reviewCount: (resolvedObj && resolvedObj.reviewCount) || '',
          priceLevel: (resolvedObj && resolvedObj.priceLevel) || '',
          openingHours,
          weeklyHours,
          url: finalUrl,
          appleUrl,
          placeId,
          coords,
          coordSource,
          sourceProvider,
          metaFetchedAt: resolvedObj ? Date.now() : 0
        };

        quickImportState.resolving = false;
        quickImportState.candidate = candidate;
        quickImportState.selectedCategory = mapInferredCategoryToQuickChip(cleanName, categoryHint);
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(candidate);
        if (quickImportState.duplicateSpot) {
          applyDuplicateShareAutoVote(quickImportState.duplicateSpot);
        }

        renderQuickImportResolvedView(candidate, fallbackErrorMsg);
      }).catch(() => {
        if (!quickImportState.active || reqId !== quickImportState.requestId) return;
        const fallbackName = intent.fallbackTitle || intent.rawQuery || '新分享地點';
        const candidate = {
          name: fallbackName,
          address: '',
          phone: '',
          rating: '',
          reviewCount: '',
          priceLevel: '',
          openingHours: '',
          weeklyHours: null,
          url: intent.extractedUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackName)}`,
          placeId: '',
          coords: '',
          coordSource: '',
          sourceProvider: isAppleMapsUrl(intent.extractedUrl) ? 'apple' : 'google',
          metaFetchedAt: 0
        };
        quickImportState.resolving = false;
        quickImportState.candidate = candidate;
        quickImportState.selectedCategory = mapInferredCategoryToQuickChip(fallbackName, '');
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(candidate);
        if (quickImportState.duplicateSpot) {
          applyDuplicateShareAutoVote(quickImportState.duplicateSpot);
        }
        renderQuickImportResolvedView(candidate, '目前無法連線雲端解析，仍可直接加入行程');
      });
    }

    function confirmShareQuickImport(options) {
      const opts = options || {};
      if (!quickImportState.active || quickImportState.resolving || !quickImportState.candidate) return;

      const exitOpts = opts.exitDirection
        ? {
            exitDirection: opts.exitDirection,
            startTx: opts.startTx,
            startRot: opts.startRot,
            velocityPxPerSec: opts.velocityPxPerSec
          }
        : {};

      // 重複站點防呆：「查看地點」待琉璃卡完成退場與抽屜現形後再平滑展開詳情頁，避免四軌動畫碰撞卡頓
      if (quickImportState.duplicateSpot) {
        const targetId = quickImportState.duplicateSpot.id;
        if (opts.exitDirection) {
          triggerHaptic('medium', { syncGesture: Boolean(opts.syncGesture) });
        }
        closeShareQuickImport(Object.assign({}, exitOpts, {
          skipNextPendingQueue: true,
          onClosed() {
            requestAnimationFrame(() => {
              if (targetId && state.spots.some((s) => s && s.id === targetId)) {
                openSpotDetailFromList(targetId);
              }
            });
          }
        }));
        return;
      }

      // 第 1 拍（0ms 樂觀寫入 + 觸覺震動）
      const confirmBtn = document.getElementById('qiConfirmBtn');
      if (!opts.exitDirection && confirmBtn && typeof confirmBtn.animate === 'function' && !prefersReducedMotion()) {
        confirmBtn.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(0.96)', offset: 0.45 }, { transform: 'scale(1)' }],
          { duration: 150, easing: 'ease-out' }
        );
      }
      triggerHaptic('confirm', { syncGesture: Boolean(opts.syncGesture) });

      const cand = quickImportState.candidate;
      const myRoleId = getActiveRoleId();
      const myRoleName = getActiveRoleName();
      const nowTs = Date.now();
      const newSpot = {
        id: `spot-${nowTs}-${Math.random().toString(36).slice(2, 5)}`,
        name: cand.name,
        address: cand.address || '',
        phone: cand.phone || '',
        rating: cand.rating || '',
        reviewCount: cand.reviewCount || '',
        priceLevel: cand.priceLevel || '',
        category: quickImportState.selectedCategory || DEFAULT_QUICK_IMPORT_CATEGORY,
        openingHours: cand.openingHours || '',
        note: DEFAULT_SPOT_NOTE,
        url: cand.url || '',
        placeId: cand.placeId || '',
        metaFetchedAt: cand.metaFetchedAt || 0,
        coords: cand.coords || '',
        coordSource: cand.coordSource || '',
        sourceProvider: cand.sourceProvider || 'google',
        checked: true,
        votes: 1,
        voters: { [myRoleId]: myRoleName },
        lastVotedAt: nowTs,
        createdAt: nowTs,
        comments: []
      };
      if (cand.appleUrl && isDirectApplePlaceUrl(cand.appleUrl)) newSpot.appleUrl = cand.appleUrl;
      if (cand.weeklyHours) newSpot.weeklyHours = cand.weeklyHours;

      state.spots.push(newSpot);
      state.selectedId = newSpot.id;
      quickImportBatchAddedIds.push(newSpot.id);
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      recordLocalActor('add-spot', newSpot);

      // 第 2 拍（若卡組仍有下一張則原地接棒不離場，否則退場並於收尾統一執行地圖對焦與圖釘進場）
      closeShareQuickImport(Object.assign({}, exitOpts));

      // 下一幀先完成輕量清單與寫檔，與退場動畫錯峰零阻塞
      requestAnimationFrame(() => {
        saveState();
        try { renderSpotList(); } catch (_) {}
        try { updateMobileSheetSummary(); } catch (_) {}
        try { syncActiveRoleHeaderUI(); } catch (_) {}
      });
    }

    function initQuickImportSwipeGesture() {
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      if (!modal || !panel || panel.dataset.swipeReady === '1') return;
      panel.dataset.swipeReady = '1';

      const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });

      const snapBackQuickImportCard = (velocityPxPerSec) => {
        const startTx = quickImportSwipe.curTx;
        quickImportSpring.stop();
        if (prefersReducedMotion() || Math.abs(startTx) < 0.5) {
          resetQuickImportSwipeVisuals();
          panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          return;
        }
        quickImportSwipe.snappingBack = true;
        quickImportSpring.start({
          stiffness: 380,
          damping: 28,
          from: startTx,
          to: 0,
          velocity: Number(velocityPxPerSec) || 0,
          settlePosEps: 0.4,
          settleVelEps: 0.4,
          onHighFreq(x) {
            applyQuickImportSwipeVisuals(x);
          },
          onSettle() {
            resetQuickImportSwipeVisuals();
            panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          }
        });
      };

      panel.addEventListener('pointerdown', (e) => {
        if (!quickImportState.active || quickImportSwipe.exiting) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target && e.target.closest('#qiCategoryStrip, button, a, input, textarea, [data-qi-no-swipe]')) return;

        const wasSpringActive = quickImportSpring.isActive();
        const wasSnappingBack = quickImportSwipe.snappingBack && wasSpringActive;
        if (wasSpringActive) {
          quickImportSpring.stop();
          quickImportSwipe.snappingBack = false;
          const { back1, back2 } = getQuickImportSwipeEls();
          if (back1) {
            back1.style.transform = '';
            back1.style.opacity = '';
          }
          if (back2) {
            back2.style.transform = '';
            back2.style.opacity = '';
          }
        }

        quickImportSwipe.pointerId = e.pointerId;
        quickImportSwipe.tracking = true;
        quickImportSwipe.dragging = false;
        quickImportSwipe.lockedAxis = null;
        quickImportSwipe.wasMidFlight = wasSpringActive;
        quickImportSwipe.startX = e.clientX;
        quickImportSwipe.startY = e.clientY;
        quickImportSwipe.baseTx = wasSnappingBack ? quickImportSwipe.curTx : 0;
        const cardW = panel.offsetWidth || 360;
        quickImportSwipe.cardWidth = cardW;
        quickImportSwipe.threshold = Math.max(88, Math.min(124, cardW * 0.30));
        velTracker.reset(quickImportSwipe.baseTx, performance.now());
      });

      panel.addEventListener('pointermove', (e) => {
        if (!quickImportSwipe.tracking || e.pointerId !== quickImportSwipe.pointerId) return;
        const dx = e.clientX - quickImportSwipe.startX;
        const dy = e.clientY - quickImportSwipe.startY;

        if (!quickImportSwipe.lockedAxis) {
          if (Math.hypot(dx, dy) < 8) return;
          if (Math.abs(dx) > Math.abs(dy) * 1.15) {
            quickImportSwipe.lockedAxis = 'x';
            quickImportSwipe.dragging = true;
            panel.classList.add('is-swiping');
            modal.classList.add('is-swiping-qi');
            setMotionBusy('quick-import-drag', true);
            try { panel.setPointerCapture(e.pointerId); } catch (_) {}
          } else {
            quickImportSwipe.lockedAxis = 'y';
            quickImportSwipe.tracking = false;
            quickImportSwipe.pointerId = null;
            if (quickImportSwipe.wasMidFlight) {
              quickImportSwipe.wasMidFlight = false;
              snapBackQuickImportCard(0);
            }
            return;
          }
        }

        if (quickImportSwipe.lockedAxis === 'x') {
          const rawTx = quickImportSwipe.baseTx + dx;
          const tx = (rawTx > 0 && quickImportState.resolving)
            ? applyCappedRubberBand(rawTx, 52, 160)
            : rawTx;
          velTracker.push(tx, performance.now());
          applyQuickImportSwipeVisuals(tx);

          const canConfirm = !quickImportState.resolving && Boolean(quickImportState.candidate);
          const nextArmed = (canConfirm && tx >= quickImportSwipe.threshold)
            ? 1
            : (tx <= -quickImportSwipe.threshold ? -1 : 0);
          if (nextArmed !== quickImportSwipe.armedDir) {
            if (nextArmed !== 0) {
              triggerHaptic('selection', { syncGesture: true });
            }
            quickImportSwipe.armedDir = nextArmed;
          }
        }
      });

      const finishSwipe = (e) => {
        if (!quickImportSwipe.tracking || e.pointerId !== quickImportSwipe.pointerId) return;
        try {
          if (typeof panel.hasPointerCapture === 'function' && panel.hasPointerCapture(e.pointerId)) {
            panel.releasePointerCapture(e.pointerId);
          }
        } catch (_) {}

        const wasDragging = quickImportSwipe.dragging;
        const wasMid = quickImportSwipe.wasMidFlight;
        quickImportSwipe.tracking = false;
        quickImportSwipe.dragging = false;
        quickImportSwipe.pointerId = null;
        quickImportSwipe.lockedAxis = null;
        quickImportSwipe.wasMidFlight = false;

        panel.classList.remove('is-swiping');
        modal.classList.remove('is-swiping-qi');
        setMotionBusy('quick-import-drag', false);

        if (!wasDragging) {
          if (wasMid) snapBackQuickImportCard(0);
          return;
        }

        quickImportSwipe.suppressBackdropClickUntil = performance.now() + 180;
        const curTx = quickImportSwipe.curTx;
        const curRot = quickImportSwipe.curRot;
        const threshold = quickImportSwipe.threshold || 104;
        const vxPxPerMs = velTracker.getVelocity(performance.now());
        const vxPxPerSec = vxPxPerMs * 1000;
        const isCancelEvent = e.type === 'pointercancel';
        const canConfirm = !quickImportState.resolving && Boolean(quickImportState.candidate);

        const shouldConfirm = !isCancelEvent && canConfirm && (curTx >= threshold || (curTx >= 36 && vxPxPerMs >= 0.52));
        const shouldCancel = !isCancelEvent && (curTx <= -threshold || (curTx <= -36 && vxPxPerMs <= -0.52));

        if (shouldConfirm) {
          confirmShareQuickImport({
            exitDirection: 'right',
            startTx: curTx,
            startRot: curRot,
            velocityPxPerSec: vxPxPerSec,
            syncGesture: true
          });
        } else if (shouldCancel) {
          triggerHaptic('light', { syncGesture: true });
          closeShareQuickImport({
            exitDirection: 'left',
            startTx: curTx,
            startRot: curRot,
            velocityPxPerSec: vxPxPerSec
          });
        } else {
          snapBackQuickImportCard(vxPxPerSec);
        }
      };

      panel.addEventListener('pointerup', finishSwipe);
      panel.addEventListener('pointercancel', finishSwipe);
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function copyTextToClipboard(text) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(() => {});
        return true;
      }
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok;
      } catch (e) {
        return false;
      }
    }

    function triggerShake(el) {
      if (!el) return;
      el.classList.remove('dp-shake');
      void el.offsetWidth;
      el.classList.add('dp-shake');
      const cleanup = () => el.classList.remove('dp-shake');
      el.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 480);
    }

    function setButtonLoading(btn, isLoading, loadingText) {
      if (!btn) return;
      if (isLoading) {
        if (!btn.dataset.dpOrigHtml) btn.dataset.dpOrigHtml = btn.innerHTML;
        btn.disabled = true;
        btn.classList.add('opacity-80', 'cursor-wait');
        const label = escapeHtml(loadingText || '處理中...');
        btn.innerHTML = `<span class="inline-flex items-center justify-center gap-1.5"><svg class="w-3.5 h-3.5 animate-spin shrink-0" viewBox="0 0 24 24" fill="none"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle><path class="opacity-85" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"></path></svg><span>${label}</span></span>`;
      } else {
        if (btn.dataset.dpOrigHtml !== undefined) {
          btn.innerHTML = btn.dataset.dpOrigHtml;
          delete btn.dataset.dpOrigHtml;
        }
        btn.disabled = false;
        btn.classList.remove('opacity-80', 'cursor-wait');
      }
    }

    let hasPrewarmedWithSpots = false;
    let prewarmTimerId = 0;
    let prewarmIdleUnsub = null;
    let prewarmRunToken = 0;

    // 首屏載入後分片微任務預熱（每片各自檢查 isMotionBusy，遇手勢立即讓位至 onMotionIdle，杜絕單次 55ms+ 阻塞冷啟幀）
    function scheduleGpuLayerPrewarm(options) {
      const opts = options || {};
      const myToken = ++prewarmRunToken;
      if (prewarmTimerId) {
        clearTimeout(prewarmTimerId);
        prewarmTimerId = 0;
      }
      if (prewarmIdleUnsub) {
        prewarmIdleUnsub();
        prewarmIdleUnsub = null;
      }
      const steps = [
        () => {
          const hasSpotData = Array.isArray(state.spots) && state.spots.length > 0;
          if (hasSpotData && lastRenderedDetailSpotId !== state.selectedId) {
            try {
              renderPreview({ skipCarouselSync: true, animateContent: false, skipMapRebuild: true });
            } catch (_) {}
          }
          if (detailCarousel && hasSpotData) {
            detailCarousel.sync(getOrderedSpots(), state.selectedId, false);
          }
        },
        () => {
          const hasSpotData = Array.isArray(state.spots) && state.spots.length > 0;
          if (sheetController) {
            sheetController.refreshMetrics();
            if (typeof sheetController.warmColdGeometry === 'function') {
              sheetController.warmColdGeometry({ forceLayerWarm: hasSpotData });
            }
          }
        },
        () => {
          try { warmGlassTabsEngine({ phase: 'gpu' }); } catch (_) {}
        },
        () => {
          try { warmGlassTabsEngine({ phase: 'tabs' }); } catch (_) {}
        }
      ];
      let stepIdx = 0;
      const scheduleNextSlice = (timeoutMs) => {
        if (myToken !== prewarmRunToken || stepIdx >= steps.length) return;
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(runNextSlice, { timeout: timeoutMs });
        } else {
          setTimeout(runNextSlice, 16);
        }
      };
      const runNextSlice = () => {
        if (myToken !== prewarmRunToken || stepIdx >= steps.length) return;
        if (isMotionBusy() && !opts.forceDuringMotion) {
          prewarmIdleUnsub = onMotionIdle(() => {
            if (prewarmIdleUnsub) {
              prewarmIdleUnsub();
              prewarmIdleUnsub = null;
            }
            if (myToken === prewarmRunToken) scheduleNextSlice(36);
          });
          return;
        }
        const fn = steps[stepIdx++];
        try { fn(); } catch (_) {}
        if (stepIdx < steps.length) {
          scheduleNextSlice(36);
        }
      };
      if (opts.immediate) {
        requestAnimationFrame(runNextSlice);
        return;
      }
      prewarmTimerId = setTimeout(() => {
        prewarmTimerId = 0;
        scheduleNextSlice(36);
      }, 8);
    }

    function initModularControllers() {
      // 1. 純 GPU 虛擬環形軌道（翻牌直切 ＋ 長滑懸停）
      detailCarousel = createVirtualRingCarousel({
        wrapId: 'detailSpotRailWrap',
        stageId: 'detailSpotRail',
        onSelectSpot(spotId, slideDirection, speedFactor) {
          if (!spotId || !state.spots.some(s => s.id === spotId)) return;
          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            document.querySelectorAll('#spotList > [data-spot-id]').forEach((row) => {
              const isSel = row.getAttribute('data-spot-id') === spotId;
              const card = row.querySelector('.rb-spot-card');
              if (card) card.classList.toggle('is-selected', isSel);
            });
            renderPreview({
              skipCarouselSync: true,
              animateContent: true,
              slideDirection: slideDirection || 1,
              speedFactor: Number(speedFactor) || 0
            });
          }
          syncMapPinFocusState(spotId);
          updateMobileSheetSummary();
          const curSpot = state.spots.find(s => s.id === spotId);
          if (curSpot) scheduleMapFocus(curSpot, false);
        },
        onCruiseChange(cruising) {
          const animBody = document.getElementById('previewDetailAnimBody');
          if (animBody) animBody.classList.toggle('is-cruising', Boolean(cruising));
        },
        onDragProgress(dxPx, progress01, isDragging) {
          applyDetailDragDepth(dxPx, progress01, isDragging);
        },
        onTapActive(spotId) {
          const curSpot = state.spots.find(s => s.id === spotId);
          if (curSpot) scheduleMapFocus(curSpot, true);
        }
      });

      const closeOpenPopoversIfAny = (meta) => {
        const isTouchStart = Boolean(meta && meta.phase === 'touchstart');
        const touchTarget = isTouchStart && meta.targetEl && typeof meta.targetEl.closest === 'function'
          ? meta.targetEl
          : null;
        const touchingDetailMenu = Boolean(touchTarget && touchTarget.closest('.rb-detail-edit-btn, #detailActionMenuDrawer'));
        const hasOpenHeaderPopover = Boolean(document.querySelector('#headerPopoverPortal .rb-header-popover.is-open, #headerPopoverPortal .rb-header-popover[data-lg-select-state="opening"], #headerPopoverPortal .rb-header-popover[data-lg-select-state="open"]'));
        if (hasOpenHeaderPopover) closeAllCustomDropdowns();
        const spotPop = document.getElementById('spotActionMenuPopover');
        const detailMenu = document.getElementById('detailActionMenuDrawer');
        const isSpotPopActive = Boolean(spotPop && (spotPop.classList.contains('is-open') || spotPop.dataset.lgMenuState === 'open' || spotPop.dataset.lgMenuState === 'opening'));
        const isDetailMenuActive = Boolean(detailMenu && (detailMenu.classList.contains('is-open') || detailMenu.dataset.lgMenuState === 'open' || detailMenu.dataset.lgMenuState === 'opening'));
        if (isSpotPopActive || (isDetailMenuActive && !touchingDetailMenu)) {
          closeSpotActionMenu();
        }
      };

      const flushPendingMapUnfreezeRender = () => {
        if (isMapFrozenByFullSheet || !pendingMapRenderAfterUnfreeze) return;
        pendingMapRenderAfterUnfreeze = false;
        renderMapMarkers();
        syncMapPinFocusState(state.selectedId);
        const focusAfterUnfreeze = state.spots.find(s => s.id === state.selectedId);
        if (focusAfterUnfreeze) {
          const targetDet = getMobileSheetDetent() === 'peek' ? 'peek' : 'half';
          focusSpotPairOnActiveMap(focusAfterUnfreeze, targetDet);
        }
      };

      // 2. 底部三段式空間抽屜（120Hz 背景景深同步 ＋ 右抽屜橫滑前預同步 ＋ Full 態 0Hz WebGL 凍結）
      sheetController = createBottomSheetController({
        onBeforeSwipeToDetail() {
          if (state.spots.length > 0) {
            if (lastRenderedDetailSpotId !== state.selectedId) {
              renderPreview({ skipCarouselSync: true, animateContent: false, skipMapRebuild: true });
            }
            if (detailCarousel && !pendingOffscreenDetailSpotId) {
              detailCarousel.sync(getOrderedSpots(), state.selectedId, false);
            }
          }
        },
        onBeforeSheetDragStart(meta) {
          cancelPendingCardChoreography();
          sheetDetentBeforePopover = null;
          closeOpenPopoversIfAny(meta);
          if (typeof window.finishSortExitAnimations === 'function') {
            window.finishSortExitAnimations();
          }
        },
        onMapFreezeChange(frozen) {
          isMapFrozenByFullSheet = Boolean(frozen);
          if (unsubscribeUnfreezeMapIdle) {
            unsubscribeUnfreezeMapIdle();
            unsubscribeUnfreezeMapIdle = null;
          }
          if (isMapFrozenByFullSheet) {
            cancelActiveMapCamera();
            if (mapInstance && activeMapEngine === 'leaflet') {
              try { mapInstance.dragging?.disable(); mapInstance.scrollWheelZoom?.disable(); } catch (_) {}
            }
          } else {
            if (mapInstance && activeMapEngine === 'leaflet') {
              try { mapInstance.dragging?.enable(); mapInstance.scrollWheelZoom?.enable(); } catch (_) {}
            }
            if (pendingMapRenderAfterUnfreeze) {
              if (isMotionBusy()) {
                unsubscribeUnfreezeMapIdle = onMotionIdle(() => {
                  if (unsubscribeUnfreezeMapIdle) {
                    unsubscribeUnfreezeMapIdle();
                    unsubscribeUnfreezeMapIdle = null;
                  }
                  flushPendingMapUnfreezeRender();
                });
              } else {
                flushPendingMapUnfreezeRender();
              }
            }
          }
        },
        onPaneChanged(pane, meta) {
          sheetDetentBeforePopover = null;
          closeOpenPopoversIfAny();
          updateMobileSheetSummary({ suppressAnim: Boolean(meta && meta.suppressSummaryAnim) });
          if (pane === 'detail' && detailCarousel) {
            const syncCarouselMetricsIdle = () => {
              if (!isMotionBusy()) detailCarousel.refreshMetrics(true);
            };
            if (typeof requestIdleCallback === 'function') {
              requestIdleCallback(syncCarouselMetricsIdle, { timeout: 250 });
            } else {
              setTimeout(syncCarouselMetricsIdle, 120);
            }
          }
          if (pane === 'detail' && state.selectedId) {
            syncMapPinFocusState(state.selectedId);
            const curSpot = state.spots.find(s => s.id === state.selectedId);
            if (curSpot && !isMapFrozenByFullSheet && getMobileSheetDetent() !== 'full') {
              scheduleMapFocus(curSpot, Boolean(meta && meta.immediate));
            }
          }
        },
        onDetentSettled(nextDetent, opts) {
          if (!isMotionBusy() || getMobileExpandedPane() !== 'detail') {
            updateMobileSheetSummary();
          }
          if (nextDetent === 'half' && (!opts || opts.recenterMap !== false)) {
            const spot = state.spots.find(s => s.id === state.selectedId);
            if (spot && !opts?.recenterMap) {
              syncMapPinFocusState(spot.id);
              focusSpotPairOnActiveMap(spot, 'half');
            }
          }
        },
        onRecenterMap(targetDetent) {
          const spot = state.spots.find(s => s.id === state.selectedId);
          if (spot) {
            syncMapPinFocusState(spot.id);
            focusSpotPairOnActiveMap(spot, targetDetent === 'peek' ? 'peek' : 'half');
          }
        }
      });
      sheetController.init();
      detectPlatformCapabilities();

      // 背景分頁 0Hz 休眠護欄 ＋ 切回前景背景收店喚醒回饋（狀態膠囊提示 ＋ 自動 fitBounds ＋ 新標點 Q 彈進場）
      onVisibilityChange((hidden) => {
        if (hidden) {
          cancelActiveMapCamera();
          hiddenBaselineSpotIds = new Set((state.spots || []).map((s) => s && s.id).filter(Boolean));
          if (state.roomId) hydratedRoomId = state.roomId;
          backgroundAddedSpotIds.clear();
          foregroundResumeWatch = null;
          return;
        }
        // 切回前景：先清除桌面紅點與伺服器未讀數、同步通知開關權限態，若有暫存快照則套用
        clearAppBadgeAndUnread({
          backendUrl: getActiveBackendUrl(),
          roomId: state.roomId,
          role: state.activeRoleId
        });
        syncRolePushToggleUI();
        if (pendingRemoteSync !== null && !isMotionBusy()) {
          const queued = pendingRemoteSync;
          pendingRemoteSync = null;
          applyRemoteRoomSnapshot(queued);
        } else {
          setTimeout(() => { maybeOpenNextPendingQuickImport(); }, 160);
        }
        if (backgroundAddedSpotIds.size > 0) {
          scheduleBackgroundWakeupFeedback();
        } else if (hiddenBaselineSpotIds && state.roomId) {
          // 涵蓋 iOS PWA 背景暫停 WebSocket、切回前景瞬間才補推新站的場景（4.5s 喚醒視窗）
          foregroundResumeWatch = {
            roomId: state.roomId,
            baselineIds: new Set(hiddenBaselineSpotIds),
            expiresAt: Date.now() + 4500
          };
        }
      });

      // 3. 頂部黑曜石動態島多通知卡匣手勢已由每張 .lg-island-card 的 attachIslandCardGestures 獨立掛載
    }

    let pinchZoomGuardBound = false;
    function initPinchZoomGuard() {
      if (pinchZoomGuardBound) return;
      pinchZoomGuardBound = true;
      const isInsideMap = (target) => Boolean(
        target && typeof target.closest === 'function' && target.closest('#interactiveMap')
      );
      const preventSafariGesture = (e) => {
        if (isInsideMap(e.target)) return;
        if (e.cancelable !== false) e.preventDefault();
      };
      document.addEventListener('gesturestart', preventSafariGesture, { passive: false, capture: true });
      document.addEventListener('gesturechange', preventSafariGesture, { passive: false, capture: true });
      document.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length <= 1) return;
        for (let i = 0; i < e.touches.length; i++) {
          if (isInsideMap(e.touches[i].target)) return;
        }
        if (e.cancelable !== false) e.preventDefault();
      }, { passive: false, capture: true });
    }

    function initUnifiedMotionEngine() {
      initPinchZoomGuard();

      // 3. 頂部氣泡四重收合引導之一：支援輕輕往上撥即彈性收回（拖曳期停用 CSS transition 確保 1:1 跟手＋支援速度門檻）
      Object.values(CUSTOM_DROPDOWNS).forEach((cfg) => {
        const menuEl = document.getElementById(cfg.menu);
        if (!menuEl) return;
        let popStartY = 0;
        let popStartTs = 0;
        let popTracking = false;
        let popDy = 0;
        let popCrossedDismiss = false;
        menuEl.addEventListener('touchstart', (e) => {
          if (!menuEl.classList.contains('is-open') || !e.touches || e.touches.length !== 1) return;
          if (e.target && typeof e.target.closest === 'function' && e.target.closest('input, textarea, select, button[role="switch"]')) return;
          popStartY = e.touches[0].clientY;
          popStartTs = performance.now();
          popDy = 0;
          popCrossedDismiss = false;
          popTracking = true;
        }, { passive: true });
        menuEl.addEventListener('touchmove', (e) => {
          if (!popTracking || !e.touches || e.touches.length !== 1) return;
          const dy = e.touches[0].clientY - popStartY;
          if (dy < -8) {
            // 若在內部可捲動清單且尚未捲到底，交給內部捲動不誤關
            const scroller = e.target && typeof e.target.closest === 'function' ? e.target.closest('.rb-cabinet-list, #dateHoursPopoverList') : null;
            if (scroller && scroller.scrollHeight > scroller.clientHeight + 2 && scroller.scrollTop + scroller.scrollHeight > scroller.clientHeight && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2) {
              popTracking = false;
              menuEl.classList.remove('is-swiping');
              return;
            }
            popDy = dy;
            if (!popCrossedDismiss && popDy < -24) {
              popCrossedDismiss = true;
              triggerHaptic('tick', { syncGesture: true });
            }
            menuEl.classList.add('is-swiping');
            menuEl.style.transform = `translate3d(-50%, ${Math.max(-28, dy * 0.45).toFixed(1)}px, 0) scale(0.99)`;
          }
        }, { passive: true });
        const finishPopSwipe = () => {
          if (!popTracking) return;
          popTracking = false;
          const elapsed = Math.max(16, performance.now() - popStartTs);
          const velocityUp = Math.abs(popDy) / elapsed;
          menuEl.classList.remove('is-swiping');
          menuEl.style.transform = '';
          if (popDy < -24 || (popDy < -10 && velocityUp > 0.11)) {
            closeAllCustomDropdowns();
          }
          popDy = 0;
          popCrossedDismiss = false;
        };
        menuEl.addEventListener('touchend', finishPopSwipe, { passive: true });
        menuEl.addEventListener('touchcancel', finishPopSwipe, { passive: true });
      });

      // 3.5 新增／編輯地點底部彈窗 1:1 跟指下滑關閉（搭配 Apple 動量投射與越界 tick 預告）
      (() => {
        const modal = document.getElementById('spotModal');
        const panel = modal ? modal.querySelector('.rb-modal-panel') : null;
        const scroller = document.getElementById('spotModalScrollBody');
        if (!modal || !panel) return;
        const vel = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
        let startY = 0;
        let startX = 0;
        let tracking = false;
        let dragging = false;
        let curDy = 0;
        let crossedTick = false;

        panel.addEventListener('touchstart', (e) => {
          if (!modal.classList.contains('is-open') || !e.touches || e.touches.length !== 1) return;
          if (e.target && typeof e.target.closest === 'function' && e.target.closest('input, textarea, select, button')) return;
          const inHeader = Boolean(e.target && typeof e.target.closest === 'function' && e.target.closest('.rb-spot-modal-header, .rb-modal-grabber'));
          if (!inHeader && scroller && scroller.scrollTop > 2) return;
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          curDy = 0;
          crossedTick = false;
          dragging = false;
          tracking = true;
          vel.reset(startY, performance.now());
        }, { passive: true });

        panel.addEventListener('touchmove', (e) => {
          if (!tracking || !e.touches || e.touches.length !== 1) return;
          const dx = e.touches[0].clientX - startX;
          const dy = e.touches[0].clientY - startY;
          if (!dragging) {
            if (Math.hypot(dx, dy) < 7) return;
            if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
              tracking = false;
              return;
            }
            dragging = true;
            panel.classList.add('is-dragging');
          }
          if (e.cancelable) e.preventDefault();
          const now = performance.now();
          vel.push(e.touches[0].clientY, now);
          curDy = Math.max(0, dy);
          if (!crossedTick && curDy >= 76) {
            crossedTick = true;
            triggerHaptic('tick', { syncGesture: true });
          } else if (crossedTick && curDy < 56) {
            crossedTick = false;
          }
          panel.style.transform = `translate3d(0, ${curDy.toFixed(1)}px, 0)`;
        }, { passive: false });

        const finishModalSwipe = () => {
          if (!tracking) return;
          tracking = false;
          if (!dragging) return;
          dragging = false;
          const vyPxPerMs = Math.max(0, vel.getVelocity(performance.now()));
          const projectedDy = curDy + projectMomentum(vyPxPerMs * 1000, 0.994);
          panel.classList.remove('is-dragging');
          panel.style.transform = '';
          if (curDy > 88 || projectedDy > 118) {
            triggerHaptic('snap', { syncGesture: true });
            closeSpotModal();
          }
          curDy = 0;
          crossedTick = false;
        };
        panel.addEventListener('touchend', finishModalSwipe, { passive: true });
        panel.addEventListener('touchcancel', finishModalSwipe, { passive: true });
      })();

      // 4. 初始化站點清單「一抓 ≡ 手風琴收摺靠向手指」排序引擎、極速匯入滑動手勢與雙模式 Liquid Glass 選擇器
      initQuickImportSwipeGesture();
      initAccordionDragReorder();
      initToggleTactilePress();
      initLgScrubPickers();
      const scrollBodyEl = document.getElementById('mobileSheetScrollBody');
      if (scrollBodyEl) {
        scrollBodyEl.addEventListener('scroll', () => {
          if (spotActionMenuSourceKind === 'card') {
            closeSpotActionMenu({ instant: true });
          }
        }, { passive: true });
      }
      const spotActionBackdropEl = document.getElementById('spotActionMenuBackdrop');
      if (spotActionBackdropEl) {
        spotActionBackdropEl.addEventListener('touchstart', (e) => {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          armSpotActionMenuGhostClickShield();
          closeSpotActionMenu({ userDismiss: true });
        }, { passive: false });
      }
      document.addEventListener('touchstart', () => {
        if (spotActionBackdropEl && !spotActionBackdropEl.classList.contains('is-open')) {
          clearSpotActionMenuGhostClickShield();
        }
      }, { passive: true, capture: true });
      let lastMenuResizeW = window.innerWidth || 0;
      window.addEventListener('resize', () => {
        const nextW = window.innerWidth || 0;
        if (Math.abs(nextW - lastMenuResizeW) > 12) {
          lastMenuResizeW = nextW;
          closeSpotActionMenu({ instant: true });
        }
      }, { passive: true });

      // 5. 點擊外部（包含霧幕與地圖空白處）立即收合所有頂部氣泡與詳情行內選單／營業時間抽屜（無開啟項時 0ms 早退）
      document.addEventListener('click', (e) => {
        const hasOpenDropdown = Object.values(CUSTOM_DROPDOWNS).some((ids) => {
          const m = document.getElementById(ids.menu);
          return Boolean(m && (m.classList.contains('is-open') || m.dataset.lgSelectState === 'open' || m.dataset.lgSelectState === 'opening'));
        });
        const needDetailCloseCheck = spotActionMenuSourceKind === 'detail';
        if (!hasOpenDropdown && !needDetailCloseCheck && !previewWeeklyDrawerOpen) return;

        const target = e.target;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
        if (hasOpenDropdown) {
          const insideAny = Object.values(CUSTOM_DROPDOWNS).some((ids) => {
            const btn = document.getElementById(ids.btn);
            const menu = document.getElementById(ids.menu);
            if (path) {
              return (btn && path.includes(btn)) || (menu && path.includes(menu));
            }
            return (btn && target && btn.contains(target)) || (menu && target && menu.contains(target));
          });
          if (!insideAny) closeAllCustomDropdowns();
        }

        if (needDetailCloseCheck) {
          const detailDrawerEl = document.getElementById('detailActionMenuDrawer');
          const detailEditBtn = document.querySelector('.rb-detail-edit-btn');
          const insideDetailMenu = path
            ? ((detailDrawerEl && path.includes(detailDrawerEl)) || (detailEditBtn && path.includes(detailEditBtn)))
            : ((detailDrawerEl && target && detailDrawerEl.contains(target)) || (detailEditBtn && target && detailEditBtn.contains(target)));
          if (!insideDetailMenu) {
            closeSpotActionMenu({ userDismiss: true });
          }
        }

        if (previewWeeklyDrawerOpen) {
          const weeklyDrawerEl = document.getElementById('previewWeeklyHoursDrawer');
          const hoursBtn = document.getElementById('previewOpeningHours');
          const insideWeekly = path
            ? ((weeklyDrawerEl && path.includes(weeklyDrawerEl)) || (hoursBtn && path.includes(hoursBtn)))
            : ((weeklyDrawerEl && target && weeklyDrawerEl.contains(target)) || (hoursBtn && target && hoursBtn.contains(target)));
          if (!insideWeekly) {
            previewWeeklyDrawerOpen = false;
            const curSpot = state.spots.find((s) => s && s.id === state.selectedId) || null;
            renderPreviewWeeklyDrawer(curSpot, { animate: true });
          }
        }
      });

      // 4. Esc 快捷鍵關閉氣泡／彈窗／抽屜
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (typeof window.isSortWorkbenchActive === 'function' && window.isSortWorkbenchActive()) {
            window.exitSortWorkbench({ discard: false });
            return;
          }
          if (lgScrubState.open) {
            closeLgScrubPicker();
            return;
          }
          closeAllCustomDropdowns();
          closeSpotActionMenu();
          closeNavProviderPrompt();
          closeShareQuickImport({ closeDeck: true });
          closeSpotModal();
          const curDetent = getMobileSheetDetent();
          if (curDetent === 'full') setMobileSheetDetent('half');
          else if (curDetent === 'half') setMobileSheetDetent('peek');
        }
      });

      ['spotModal', 'shareQuickImportModal', 'navProviderPromptModal'].forEach((modalId) => {
        const el = document.getElementById(modalId);
        if (el) {
          el.addEventListener('click', (e) => {
            if (e.target === el) {
              if (modalId === 'spotModal') closeSpotModal();
              if (modalId === 'shareQuickImportModal') {
                if (performance.now() < quickImportSwipe.suppressBackdropClickUntil) return;
                closeShareQuickImport({ closeDeck: true });
              }
              if (modalId === 'navProviderPromptModal') closeNavProviderPrompt();
            }
          });
        }
      });
    }

    // ==========================================
    // 12. 掛載內聯 HTML 事件介面至 window（原生 ES Module 必須顯式對外暴露）
    // ==========================================
    Object.assign(window, {
      addComment,
      applyResolvedOfficialTitle,
      cancelInlineRoleRename,
      checkBackendHealth,
      clearCandidatePicker,
      clearMultiStopMode,
      cloneTripAsNewRoom,
      closeAllCustomDropdowns,
      closeLgScrubPicker,
      chooseNavProviderFromPrompt,
      closeNavProviderPrompt,
      closeShareQuickImport,
      closeSpotActionMenu,
      closeSpotModal,
      confirmInlineRoleRename,
      confirmShareQuickImport,
      copyCurrentSpotPhone,
      copyItineraryText,
      createNewRoom,
      escapeHtml,
      fitAllMapMarkers,
      focusSelectedMapMarker,
      handleConnectorPillClick,
      handleDateHoursStatusClick,
      handleHeaderLogoClick,
      handlePwaInstallClick,
      handleJoinRoomSubmit,
      handleMobileSheetDetentBtnClick,
      handleMobileSheetHeaderClick,
      handleMobileSheetScrimClick,
      handleMobileTabButtonClick,
      handleQuickImportSecondaryAction,
      handleSaveSpot,
      handleSmartLocationInput,
      handleSmartLocationPaste,
      handleDetailPrimaryMapClick,
      handleSpotActionMenuAltMap,
      handleSpotActionMenuDelete,
      handleSpotActionMenuEdit,
      handleSpotActionMenuRefresh,
      handleSpotCardTap,
      openSpotActionMenu,
      handleStatusPillAction,
      locateUserOnceOnMap,
      manualFetchOpeningHours,
      openChainedRoute,
      openSpotModal,
      optimizeRouteOrder,
      pasteFromClipboardToLocation,
      pickCalendarDate,
      removeCabinetRecord,
      renderModalResolvedPreview,
      retryCurrentSpotOpeningHours,
      retryLastResolve,
      selectQuickImportCategory,
      selectResolveCandidate,
      selectRole,
      selectSpot,
      setAppTheme,
      setMobileExpandedPane,
      setMobileSheetDetent,
      setMobileTab,
      setNavProvider,
      setPlannedDate,
      setQuickPlannedDate,
      setTravelMode,
      shareCurrentRoomLink,
      shiftCalendarMonth,
      startInlineRoleRename,
      switchToRoom,
      syncPendingQuickImportsFromRemote,
      toggleDatePickerPopover,
      toggleJoinRoomInlineBox,
      toggleMemoryEditUnlock,
      toggleMenuSpotCheck,
      toggleMenuSpotVote,
      toggleModalAdvancedAccordion,
      togglePartnerPushNotification,
      togglePendingRouteStop,
      togglePreviewWeeklyHours,
      toggleRoleSwitcherPopover,
      toggleSpotCheck,
      toggleSyncStatusPopover,
      toggleVote,
      updatePendingRouteStopName,
      zoomInteractiveMap
    });

    initModularControllers();
    initUnifiedMotionEngine();
    initApp();