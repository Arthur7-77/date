// ============================================================
// 底部三段式空間抽屜模組（js/sheet.js — 零重排重寫版）
// 1. 垂直展開零重排鐵律：拖曳與彈簧飛行每幀僅改 transform: translate3d(0, y, 0)
//    絕不每幀改寫按鈕 width/flex-basis；改由門檻狀態 data-bar-mode 觸發單次彈性變形
// 2. 低頻軌（<= 60Hz）驅動抽屜空間景深：霧幕 opacity 0 -> 0.14 ＋ 頂欄 scale(1 -> 0.96)
// 3. 嚴格 6px 軸向與區域仲裁（讓位地圖／詳情輪播／≡ 手風琴拖曳把手）
// 4. 1:1 跟手左右切頁 ＋ Liquid Glass 水滴滑塊液態拉長變形 ＋ 雙頁各自保留 scrollTop
// ============================================================

import {
  HEAVY_SPRING,
  SNAPPY_SPRING,
  applyRubberBand,
  projectMomentum,
  createSpringDriver,
  createLowFreqThrottle,
  createVelocityTracker,
  setMotionBusy,
  prefersReducedMotion,
  triggerHaptic,
  isReorderLocked
} from './physics.js';
import { animateSegmentedTabTo, refreshSegmentedLensBounds, updateSegmentedLensMotion } from './liquid-glass.js';

const SHEET_PHYSICS = {
  sheetHeightRatio: 0.92,
  skirtPx: 64,
  halfOffsetRatio: 0.46,
  peekRatio: 0.20,
  peekMinPx: 140,
  peekMaxPx: 164,
  peekBottomGapPx: 12,
  peekCapsuleMinPx: 128,
  peekCapsuleMaxPx: 152,
  paneGutterPx: 18,
  stiffness: HEAVY_SPRING.stiffness,
  damping: 29,
  paneStiffness: 196,
  paneDamping: 21,
  maxVelocityPxPerSec: 2300,
  settlePosEps: 0.45,
  settleVelEps: 4.5,
  rubberBandK: 0.0045,
  momentumMs: 220,
  tinyDragPx: 20,
  tinyVyThreshold: 0.22,
  strongUpVy: -1.05,
  strongDownVy: 1.15,
  halfDeadzoneRatio: 0.22
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (t) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

// 水平切頁／垂直拖曳共用的排除目標（輪播區 ＋ 互動控制項 ＋ 頂部回地圖膠囊按鈕）
const CAROUSEL_ZONE_SELECTOR = '.detail-carousel-stage, .detail-carousel-wrap, .detail-spot-rail';
const DETAIL_INLINE_CONTROL_SELECTOR = '.rb-detail-edit-btn, #detailActionMenuDrawer, #previewOpeningHours, #previewWeeklyHoursDrawer';
const INTERACTIVE_EXCLUDE_SELECTOR = '[data-drag-grip], .rb-drag-handle, #mobileSheetHandleHint, #menuCheckBtn, .rb-route-switch-track, input, textarea, select, .rb-dropdown-panel.is-open';
const SHEET_KEYBOARD_INPUT_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea';

function resolveTargetSheetDetent(currentY, vy, startDetent, metrics, startY) {
  const m = metrics;
  const v = Number(vy) || 0;
  const originY = typeof startY === 'number'
    ? startY
    : (startDetent === 'full' ? m.yFull : (startDetent === 'half' ? m.yHalf : m.yPeek));
  const dragDelta = currentY - originY;
  // Apple Designing Fluid Interfaces 原生指數衰減動量投射（d = 0.9945：輕撥穩停半開、用力猛甩直達頂/底）
  const projectedY = currentY + projectMomentum(v * 1000, 0.9945);

  if (startDetent === 'peek') {
    if (dragDelta > -SHEET_PHYSICS.tinyDragPx && v > -SHEET_PHYSICS.tinyVyThreshold) return 'peek';
    if (currentY <= m.midUpper || projectedY <= m.midUpper || v <= SHEET_PHYSICS.strongUpVy) return 'full';
    return 'half';
  }
  if (startDetent === 'full') {
    if (dragDelta < SHEET_PHYSICS.tinyDragPx && v < SHEET_PHYSICS.tinyVyThreshold) return 'full';
    if (currentY >= m.midLower || projectedY >= m.midLower || v >= SHEET_PHYSICS.strongDownVy) return 'peek';
    return 'half';
  }
  const upperThreshold = m.yHalf - (m.yHalf - m.yFull) * SHEET_PHYSICS.halfDeadzoneRatio;
  const lowerThreshold = m.yHalf + (m.yPeek - m.yHalf) * SHEET_PHYSICS.halfDeadzoneRatio;
  if (projectedY < upperThreshold) return 'full';
  if (projectedY > lowerThreshold) return 'peek';
  return 'half';
}

export function createBottomSheetController(deps) {
  const hooks = deps || {};

  // 外部回呼（渲染、地圖等）丟錯時只記錄，絕不打斷彈簧開合與切頁回呼鏈（避免抽屜卡在半途、按鈕停在變形一半）
  function callHook(name, ...args) {
    const fn = hooks[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (err) {
      console.error('[sheet] hook ' + name + ' 失敗', err);
      return undefined;
    }
  }
  let detent = 'peek';
  let currentY = 0;
  let expandedPane = 'list';
  let paneProgress = 0;
  const savedScrollTop = { list: 0, detail: 0 };
  let suppressNextClick = false;
  let suppressNextClickTimer = null;
  let hintSwapTimer = null;

  function armSuppressNextClick(durationMs) {
    suppressNextClick = true;
    if (suppressNextClickTimer) clearTimeout(suppressNextClickTimer);
    suppressNextClickTimer = setTimeout(() => {
      suppressNextClickTimer = null;
      suppressNextClick = false;
    }, Math.max(80, Number(durationMs) || 160));
  }

  function clearSuppressNextClick() {
    suppressNextClick = false;
    if (suppressNextClickTimer) {
      clearTimeout(suppressNextClickTimer);
      suppressNextClickTimer = null;
    }
  }
  let cachedSafeAreaBottomPx = 0;
  let safeAreaBottomMeasured = false;
  let cachedPeekCapsuleH = 138;
  let cachedBasePeekVisiblePx = 150;
  let cachedDetailFocusTop = 0;
  let programmaticScrollUntil = 0;
  let pendingScrollTopRafId = 0;
  let pendingScrollTopRaf2Id = 0;
  function cancelPendingScrollTop() {
    if (pendingScrollTopRafId) {
      cancelAnimationFrame(pendingScrollTopRafId);
      pendingScrollTopRafId = 0;
    }
    if (pendingScrollTopRaf2Id) {
      cancelAnimationFrame(pendingScrollTopRaf2Id);
      pendingScrollTopRaf2Id = 0;
    }
  }
  function setScrollTopProgrammatic(el, top) {
    if (!el) return;
    cancelPendingScrollTop();
    programmaticScrollUntil = performance.now() + 140;
    el.scrollTop = top;
  }
  function scheduleScrollTopProgrammatic(el, top, ensureHalfPad = false) {
    if (!el) return;
    cancelPendingScrollTop();
    programmaticScrollUntil = performance.now() + 200;
    pendingScrollTopRafId = requestAnimationFrame(() => {
      pendingScrollTopRafId = 0;
      pendingScrollTopRaf2Id = requestAnimationFrame(() => {
        pendingScrollTopRaf2Id = 0;
        if (ensureHalfPad && detent === 'half' && lastScrollPadPx <= 0) {
          applyScrollPad(el, true);
        }
        setScrollTopProgrammatic(el, top);
      });
    });
  }
  let lastScrollPadPx = 0;
  let lastAppliedBottomPadPx = -1;
  let lastVisBottomInsetPx = -1;
  let pendingDetentSettleCleanup = false;
  const paneHeights = { list: 0, detail: 0 };
  let paneHeightRo = null;
  let lastTrackHeightPx = 0;
  let lastIos27MorphSig = '';
  let lastResizeW = 0;
  let lastResizeH = 0;
  let cachedViewportW = Math.max(320, window.innerWidth || 390);
  let cachedViewportH = Math.max(480, window.innerHeight || 844);
  let cachedIsMobile = cachedViewportW < 768;
  let cachedSegTravelPx = 62;
  let cachedSegPillW = 71;
  let cachedSwipeStepPx = 0;
  let cachedActionRowW = 0;
  let lastPaneProgress = 0;
  let lastActiveTabSide = -1;
  let lastToolsHidden = false;
  let lastMapDepthActive = false;
  let lastHeaderPeNone = false;
  let lastScrimPeAuto = false;
  let nodes = null;

  function syncCachedViewport() {
    cachedViewportW = Math.max(320, window.innerWidth || 390);
    cachedViewportH = Math.max(480, window.innerHeight || 844);
    cachedIsMobile = cachedViewportW < 768;
  }

  const spring = createSpringDriver({
    stiffness: SHEET_PHYSICS.stiffness,
    damping: SHEET_PHYSICS.damping,
    maxVelocityPxPerSec: SHEET_PHYSICS.maxVelocityPxPerSec,
    settlePosEps: SHEET_PHYSICS.settlePosEps,
    settleVelEps: SHEET_PHYSICS.settleVelEps,
    motionToken: 'sheet-spring'
  });

  const paneSpring = createSpringDriver({
    stiffness: SHEET_PHYSICS.paneStiffness,
    damping: SHEET_PHYSICS.paneDamping,
    mass: 1,
    maxVelocityPxPerSec: 16,
    settlePosEps: 0.0008,
    settleVelEps: 0.006,
    tailDownshiftVelPxPerSec: 0.25,
    motionToken: 'pane-spring'
  });

  const dockSpring = createSpringDriver({
    stiffness: 420,
    damping: 28,
    mass: 1,
    maxVelocityPxPerSec: 16,
    settlePosEps: 0.002,
    settleVelEps: 0.02,
    tailDownshiftVelPxPerSec: 0.6,
    motionToken: 'dock-morph'
  });
  let dockMorphT = 0;
  let dockMorphVel = 0;
  let dockMorphGeom = null;
  let dockTargetPeek = true;
  let cachedDockLbls = null;
  let coldLayersWarmed = false;
  let coldDataLayersWarmed = false;
  let coldWarmHintActive = false;
  function clearWarmHintInline(n) {
    if (!coldWarmHintActive) return;
    coldWarmHintActive = false;
    const hintEl = (n && n.hint) || document.getElementById('mobileSheetHandleHint');
    if (hintEl) {
      hintEl.style.removeProperty('visibility');
      hintEl.style.removeProperty('opacity');
    }
  }
  let activeSheetInput = null;
  let kbResetTimer = null;
  let kbScrollTimer1 = null;
  let kbScrollTimer2 = null;
  let lastKbInsetPx = 0;

  function isMobileViewport() {
    return cachedIsMobile;
  }

  function getNodes() {
    if (nodes && nodes.sheet && nodes.sheet.isConnected) return nodes;
    const sheet = document.getElementById('spotListSection');
    const surface = document.getElementById('mobileSheetSurface');
    const shadowPad = document.getElementById('mobileSheetShadow');
    const capsuleBg = document.getElementById('mobileSheetCapsuleBg');
    const shellBg = document.getElementById('mobileSheetShellBg');
    const fullVeil = document.getElementById('mobileSheetFullVeil');
    const contentClip = document.getElementById('mobileSheetContentClip');
    const stickyTop = document.getElementById('mobileSheetStickyTop');
    const bodyStage = document.getElementById('mobileSheetBodyStage');
    const floatHeader = document.getElementById('mobileSheetFloatHeader');
    const scrim = document.getElementById('mobileSheetScrim');
    const header = document.getElementById('appHeader');
    const headerFrost = document.getElementById('headerDepthFrost');
    const mapStage = document.querySelector('#previewSection .rb-map-canvas-stage');
    const tools = document.getElementById('mobileMapFloatingTools');
    const handle = document.getElementById('mobileSheetHandle');
    const grabber = document.getElementById('mobileSheetGrabber');
    const hint = document.getElementById('mobileSheetHandleHint');
    const scrollBody = document.getElementById('mobileSheetScrollBody');
    const actionRow = document.getElementById('mobileSheetActionRow');
    const segNav = document.getElementById('mobileExpandedSegmentedNav');
    nodes = {
      sheet, surface, shadowPad, capsuleBg, shellBg, fullVeil, contentClip,
      stickyTop, bodyStage, floatHeader, scrim, header, headerFrost, mapStage,
      tools, handle, grabber, hint, scrollBody, actionRow, segNav
    };
    return nodes;
  }

  let lastAttrPeek = null;
  let lastAttrFull = null;
  function syncDetentAttrTargets(nextDetent, n) {
    const isPeek = nextDetent === 'peek';
    const isFull = nextDetent === 'full';
    if (isPeek !== lastAttrPeek) {
      lastAttrPeek = isPeek;
      if (n.stickyTop) n.stickyTop.dataset.sheetExpanded = isPeek ? '0' : '1';
      if (n.segNav) n.segNav.dataset.sheetPeek = isPeek ? '1' : '0';
      if (n.actionRow) n.actionRow.dataset.barMode = isPeek ? 'peek' : 'expanded';
      if (n.scrollBody) n.scrollBody.dataset.sheetPeek = isPeek ? '1' : '0';
    }
    if (isFull !== lastAttrFull) {
      lastAttrFull = isFull;
      if (n.hint) n.hint.dataset.sheetFull = isFull ? '1' : '0';
    }
  }

  let mapFrozenState = false;
  function setMapFrozen(frozen) {
    const next = Boolean(frozen);
    if (mapFrozenState === next) return;
    mapFrozenState = next;
    const mapEl = document.getElementById('interactiveMap');
    if (mapEl) mapEl.setAttribute('data-map-frozen', next ? '1' : '0');
    callHook('onMapFreezeChange', next);
  }

  function measureSafeAreaBottomPx(force = false) {
    if (safeAreaBottomMeasured && !force) return cachedSafeAreaBottomPx;
    let probe = document.getElementById('iosSafeAreaBottomProbe');
    if (!probe && document.body) {
      probe = document.createElement('div');
      probe.id = 'iosSafeAreaBottomProbe';
      probe.style.cssText = 'position:fixed;bottom:0;left:0;width:0;height:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden;z-index:-1;';
      document.body.appendChild(probe);
    }
    const h = probe ? Math.round(probe.getBoundingClientRect().height || 0) : 0;
    cachedSafeAreaBottomPx = h > 0 && h < 80 ? h : 0;
    safeAreaBottomMeasured = true;
    return cachedSafeAreaBottomPx;
  }

  function measureSegmentedTravelPx() {
    const indicator = document.getElementById('mobileExpandedTabIndicator');
    const trough = indicator ? indicator.parentElement : null;
    const vp = document.getElementById('mobileSwipeViewport');
    if (trough && indicator && trough.clientWidth > 0 && indicator.offsetWidth > 0) {
      const insetPx = Math.max(0, indicator.offsetLeft || 3);
      cachedSegPillW = Math.max(40, indicator.offsetWidth);
      cachedSegTravelPx = Math.max(16, trough.clientWidth - cachedSegPillW - insetPx * 2);
    }
    if (vp && vp.clientWidth > 0) {
      cachedSwipeStepPx = vp.clientWidth + SHEET_PHYSICS.paneGutterPx;
    }
    return cachedSegTravelPx;
  }

  function refreshMetrics(forceSafeArea = false) {
    if (cachedDockLbls && cachedDockLbls.viewportW !== cachedViewportW) {
      cachedDockLbls = null;
      cachedActionRowW = 0;
    }
    const n = getNodes();
    // 批次讀取全部幾何數據，再統一寫入 CSS 變數與高度，消除讀寫交錯重排
    measureSafeAreaBottomPx(forceSafeArea);
    measureSegmentedTravelPx();
    const measuredH = n.floatHeader && n.floatHeader.offsetHeight > 40
      ? Math.round(n.floatHeader.offsetHeight)
      : 96;
    const handleH = n.handle && n.handle.offsetHeight > 32 ? Math.round(n.handle.offsetHeight) : 58;

    cachedPeekCapsuleH = Math.max(
      SHEET_PHYSICS.peekCapsuleMinPx,
      Math.min(SHEET_PHYSICS.peekCapsuleMaxPx, Math.round(handleH + 76))
    );
    cachedBasePeekVisiblePx = Math.max(
      SHEET_PHYSICS.peekMinPx,
      Math.min(SHEET_PHYSICS.peekMaxPx, cachedPeekCapsuleH + SHEET_PHYSICS.peekBottomGapPx)
    );
    if (n.bodyStage) {
      n.bodyStage.style.setProperty('--action-bar-h', `${measuredH}px`);
    }
    if (n.shadowPad) {
      n.shadowPad.style.height = `${cachedPeekCapsuleH}px`;
    }
    if (n.capsuleBg) {
      n.capsuleBg.style.height = `${cachedPeekCapsuleH}px`;
    }
    if (n.surface) {
      n.surface.style.setProperty('--peek-capsule-h', `${cachedPeekCapsuleH}px`);
    }
    if (n.sheet && n.sheet.getAttribute('data-detent') === 'peek') {
      lastIos27MorphSig = '';
    }
    syncFloatHeaderPosition();
  }

  function getDetentMetrics() {
    const vh = Math.max(480, cachedViewportH || 812);
    const sheetHeight = Math.round(vh * SHEET_PHYSICS.sheetHeightRatio);
    const sheetTotalH = sheetHeight + SHEET_PHYSICS.skirtPx;
    const peekCapsuleH = cachedPeekCapsuleH;
    const peekVisibleHeight = cachedBasePeekVisiblePx + cachedSafeAreaBottomPx;
    const yFull = 0;
    const yHalf = Math.round(sheetHeight * SHEET_PHYSICS.halfOffsetRatio);
    const yPeek = Math.max(yHalf + 80, Math.round(sheetHeight - peekVisibleHeight));
    return {
      vh,
      sheetHeight,
      sheetTotalH,
      peekCapsuleH,
      peekVisible: peekVisibleHeight,
      yFull,
      yHalf,
      yPeek,
      midUpper: (yFull + yHalf) / 2,
      midLower: (yHalf + yPeek) / 2,
      halfVisible: Math.max(180, sheetHeight - yHalf)
    };
  }

  function getDetentY(targetDetent, metrics) {
    const m = metrics || getDetentMetrics();
    if (targetDetent === 'full') return m.yFull;
    if (targetDetent === 'half') return m.yHalf;
    return m.yPeek;
  }

  function computeProgressFromY(y, metrics) {
    const m = metrics || getDetentMetrics();
    if (y >= m.yHalf) {
      const span = Math.max(1, m.yPeek - m.yHalf);
      return Math.max(0, Math.min(0.5, 0.5 * (1 - (y - m.yHalf) / span)));
    }
    const span = Math.max(1, m.yHalf - m.yFull);
    return Math.max(0.5, Math.min(1, 0.5 + 0.5 * (1 - (y - m.yFull) / span)));
  }

  // 實盒即時寬高交棒：保持 Liquid Glass 真邊框、135°/315° 鏡面斜角環、立體陰影與鄰近溢色全程不中斷
  function updateCachedDockLabels(lbl0, lbl1, lbl2) {
    const navText = lbl2 ? lbl2.textContent : '';
    if (!cachedDockLbls || cachedDockLbls.navText !== navText || cachedDockLbls.viewportW !== cachedViewportW) {
      cachedDockLbls = {
        navText,
        viewportW: cachedViewportW,
        w0: 52,
        w1: 52,
        w2: 60,
        m0: false,
        m1: false,
        m2: false
      };
    }
    if (!cachedDockLbls.m0 && lbl0 && lbl0.offsetWidth > 8) {
      cachedDockLbls.w0 = lbl0.offsetWidth;
      cachedDockLbls.m0 = true;
    }
    if (!cachedDockLbls.m1 && lbl1 && lbl1.offsetWidth > 8) {
      cachedDockLbls.w1 = lbl1.offsetWidth;
      cachedDockLbls.m1 = true;
    }
    if (!cachedDockLbls.m2 && lbl2 && lbl2.offsetWidth > 8) {
      cachedDockLbls.w2 = lbl2.offsetWidth;
      cachedDockLbls.m2 = true;
    }
    return cachedDockLbls;
  }

  function cleanupDockBatonMorph(actionRow) {
    if (!actionRow) return;
    actionRow.classList.remove('is-dock-morphing');
    actionRow.querySelectorAll(':scope > button.rb-action-pill').forEach((btn) => {
      btn.style.width = '';
      btn.style.height = '';
      btn.style.left = '';
      btn.style.top = '';
      btn.style.borderRadius = '';
      btn.style.transform = '';
      btn.style.transformOrigin = '';
      btn.style.clipPath = '';
      const icon = btn.querySelector('svg');
      const lbl = btn.querySelector('.morph-label');
      if (icon) icon.style.transform = '';
      if (lbl) {
        lbl.style.transform = '';
        lbl.style.opacity = '';
      }
    });
    const segNav = document.getElementById('mobileExpandedSegmentedNav');
    if (segNav) {
      segNav.classList.remove('is-dock-synced');
      segNav.style.transform = '';
      segNav.style.opacity = '';
    }
    const g = dockMorphGeom;
    dockMorphGeom = null;
    // 回到靜止態後延後至下一 rAF 才記帳標籤寬度，絕不在 onSettle 同幀觸發強制同步重排
    if (g && (!cachedDockLbls || !cachedDockLbls.m0 || !cachedDockLbls.m1 || !cachedDockLbls.m2)) {
      requestAnimationFrame(() => {
        if (!actionRow.classList.contains('is-dock-morphing')) {
          updateCachedDockLabels(g.lbl0, g.lbl1, g.lbl2);
        }
      });
    }
  }

  function ensureDockMorphActive(actionRow) {
    if (!actionRow || !isMobileViewport()) return null;
    if (dockMorphGeom && actionRow.classList.contains('is-dock-morphing')) return dockMorphGeom;
    const btn0 = document.getElementById('mobilePrimaryAddSpotBtn');
    const btn1 = document.getElementById('mobileOptimizeRouteBtn');
    const btn2 = document.getElementById('mobilePrimaryNavBtn');
    const segNav = document.getElementById('mobileExpandedSegmentedNav');
    if (!btn0 || !btn1 || !btn2) return null;

    // 優先使用預熱快取寬度（零強制同步重排），冷啟未快取時才退回讀取；標籤寬度延後於 onSettle 記帳
    let W = cachedActionRowW > 200 ? cachedActionRowW : 0;
    if (!W) {
      const rowClientW = actionRow.clientWidth;
      if (rowClientW > 200) {
        cachedActionRowW = rowClientW;
        W = rowClientW;
      } else {
        W = Math.max(280, cachedViewportW - 32);
      }
    }
    const gap = 8;
    const avail = Math.max(120, W - 38 - gap * 2);
    const w0Exp = avail * (1.2 / 2.2);
    const w1Exp = avail - w0Exp;
    const w2Peek = Math.max(88, W - 54 * 2 - gap * 2);

    const icon0 = btn0.querySelector('svg');
    const icon1 = btn1.querySelector('svg');
    const icon2 = btn2.querySelector('svg');
    const lbl0 = btn0.querySelector('.morph-label');
    const lbl1 = btn1.querySelector('.morph-label');
    const lbl2 = btn2.querySelector('.morph-label');
    const navText = lbl2 ? lbl2.textContent : '';
    const lbls = (cachedDockLbls && cachedDockLbls.navText === navText && cachedDockLbls.viewportW === cachedViewportW)
      ? cachedDockLbls
      : {
          navText,
          viewportW: cachedViewportW,
          w0: 52,
          w1: 52,
          w2: 60,
          m0: false,
          m1: false,
          m2: false
        };
    cachedDockLbls = lbls;

    actionRow.classList.add('is-dock-morphing');
    if (segNav) segNav.classList.add('is-dock-synced');

    dockMorphGeom = {
      W,
      btn0, btn1, btn2, segNav,
      icon0, icon1, icon2,
      lbl0, lbl1, lbl2,
      lbl0W: lbls.w0,
      lbl1W: lbls.w1,
      lbl2W: lbls.w2,
      w0Exp, w1Exp, w2Peek,
      lastU: -1,
      lastVisH: -1,
      lastW0: -1,
      lastW1: -1,
      lastW2: -1
    };
    return dockMorphGeom;
  }

  function renderDockBatonFrame(actionRow, rawT, g) {
    if (!actionRow || !g) return;
    const u = Number(rawT) || 0;
    if (Math.abs(u - g.lastU) < 1e-4) return;
    g.lastU = u;
    const c = clamp01(u);
    const sc = smoothstep(c);
    const uEff = u > 1
      ? 1 + Math.min(0.055, (u - 1) * 0.52)
      : (u < 0 ? Math.max(-0.055, u * 0.52) : u);

    const qInt = (v) => Math.round(v);
    const visH = qInt(Math.max(34, 54 - 16 * uEff));
    const topY = qInt((54 - visH) * 0.5);
    const gap = 8;

    // 下方「清單｜詳情」分頁列直接掛載同一進度同步浮升（0.0px 誤差銜接靜態排版）
    if (g.segNav) {
      const segOp = smoothstep((c - 0.10) / 0.65);
      const segTy = 7 * (1 - uEff);
      const segS = 0.92 + 0.08 * uEff;
      g.segNav.style.opacity = segOp.toFixed(3);
      g.segNav.style.transform = `translate3d(0, ${segTy.toFixed(2)}px, 0) scale3d(${segS.toFixed(4)}, ${segS.toFixed(4)}, 1)`;
    }

    // 三顆按鈕寬度嚴格守恆 w0 + gap + w1 + gap + w2 === g.W（間距恆為 8.0px 絕不碰撞；以 translate3d 定位零重排）
    const w2 = qInt(Math.max(35, Math.min(g.w2Peek + 8, g.w2Peek + (38 - g.w2Peek) * uEff)));
    const remW = Math.max(100, g.W - w2 - gap * 2);
    const ratio0 = (54 + (g.w0Exp - 54) * uEff) / Math.max(1, 108 + (g.w0Exp + g.w1Exp - 108) * uEff);
    const w0 = qInt(Math.max(46, remW * ratio0));
    const w1 = qInt(Math.max(46, g.W - w0 - w2 - gap * 2));
    const x1 = w0 + gap;
    const x2 = g.W - w2;

    const geomChanged = visH !== g.lastVisH || w0 !== g.lastW0 || w1 !== g.lastW1 || w2 !== g.lastW2;
    const hPx = `${visH}px`;
    if (geomChanged) {
      g.lastVisH = visH;
      g.lastW0 = w0;
      g.lastW1 = w1;
      g.lastW2 = w2;
    }

    const btn0 = g.btn0;
    const btn1 = g.btn1;
    const btn2 = g.btn2;

    if (btn0) {
      btn0.style.transform = `translate3d(0px, ${topY}px, 0)`;
      if (geomChanged) {
        btn0.style.width = `${w0}px`;
        btn0.style.height = hPx;
      }
      const tx0Start = 18.25;
      const tx0End = Math.max(8, (g.w0Exp - 1.5 - (16 + 5 + g.lbl0W)) * 0.5);
      const tx0 = tx0Start + (tx0End - tx0Start) * sc + (w0 - (54 + (g.w0Exp - 54) * c)) * 0.5;
      const op0 = smoothstep((c - 0.38) / 0.46);
      if (g.icon0) g.icon0.style.transform = `translate3d(${tx0.toFixed(2)}px, 0, 0) scale(${(1 + 0.1 * (1 - c)).toFixed(4)})`;
      if (g.lbl0) {
        g.lbl0.style.transform = `translate3d(${(tx0 + 5 - 4 * (1 - op0)).toFixed(2)}px, 0, 0)`;
        g.lbl0.style.opacity = op0.toFixed(3);
      }
    }

    if (btn1) {
      btn1.style.transform = `translate3d(${x1}px, ${topY}px, 0)`;
      if (geomChanged) {
        btn1.style.width = `${w1}px`;
        btn1.style.height = hPx;
      }
      const tx1Start = 18.25;
      const tx1End = Math.max(8, (g.w1Exp - 1.5 - (16 + 5 + g.lbl1W)) * 0.5);
      const tx1 = tx1Start + (tx1End - tx1Start) * sc + (w1 - (54 + (g.w1Exp - 54) * c)) * 0.5;
      const op1 = smoothstep((c - 0.42) / 0.44);
      if (g.icon1) g.icon1.style.transform = `translate3d(${tx1.toFixed(2)}px, 0, 0) scale(${(1 + 0.1 * (1 - c)).toFixed(4)})`;
      if (g.lbl1) {
        g.lbl1.style.transform = `translate3d(${(tx1 + 5 - 4 * (1 - op1)).toFixed(2)}px, 0, 0)`;
        g.lbl1.style.opacity = op1.toFixed(3);
      }
    }

    if (btn2) {
      btn2.style.transform = `translate3d(${x2}px, ${topY}px, 0)`;
      if (geomChanged) {
        btn2.style.width = `${w2}px`;
        btn2.style.height = hPx;
      }
      const tx2Start = Math.max(8, (g.w2Peek - 1.5 - (16 + 7 + g.lbl2W)) * 0.5);
      const tx2End = 10.25;
      const tx2 = tx2Start + (tx2End - tx2Start) * sc + (w2 - (g.w2Peek + (38 - g.w2Peek) * c)) * 0.5;
      const op2 = smoothstep((0.36 - c) / 0.30);
      if (g.icon2) g.icon2.style.transform = `translate3d(${tx2.toFixed(2)}px, 0, 0) scale(${(1 + 0.1 * (1 - c)).toFixed(4)})`;
      if (g.lbl2) {
        g.lbl2.style.transform = `translate3d(${(tx2 + 7).toFixed(2)}px, 0, 0)`;
        g.lbl2.style.opacity = op2.toFixed(3);
      }
    }
  }

  function startDockBatonPass(targetPeek, immediate, impulseVel) {
    const n = getNodes();
    const actionRow = n.actionRow;
    if (!actionRow || !isMobileViewport()) return;
    if (document.body.classList.contains('is-memory-mode')) {
      dockSpring.stop();
      cleanupDockBatonMorph(actionRow);
      return;
    }
    const targetT = targetPeek ? 0 : 1;

    dockTargetPeek = Boolean(targetPeek);
    if (immediate || prefersReducedMotion()) {
      dockSpring.stop();
      dockMorphT = targetT;
      dockMorphVel = 0;
      cleanupDockBatonMorph(actionRow);
      return;
    }
    if (Math.abs(dockMorphT - targetT) < 0.006 && !actionRow.classList.contains('is-dock-morphing')) {
      dockMorphT = targetT;
      return;
    }

    const g = ensureDockMorphActive(actionRow);
    if (!g) return;

    const boostVel = (typeof impulseVel === 'number' && Math.abs(impulseVel) > 0.05)
      ? impulseVel
      : dockMorphVel;
    renderDockBatonFrame(actionRow, dockMorphT, g);
    dockSpring.start({
      from: dockMorphT,
      to: targetT,
      velocity: boostVel,
      onHighFreq: (tVal, vel) => {
        dockMorphT = tVal;
        dockMorphVel = vel;
        renderDockBatonFrame(actionRow, tVal, dockMorphGeom);
      },
      onSettle: () => {
        dockMorphT = targetT;
        dockMorphVel = 0;
        cleanupDockBatonMorph(actionRow);
      }
    });
  }

  // iOS 27 零 clip-path 純 GPU（transform + opacity）底部懸浮膠囊 ⇄ 半開 ⇄ 全開連續過渡
  function applyIos27SheetMorph(p, m, n) {
    const uLow = smoothstep(clamp01(p / 0.5));
    const uBot = smoothstep(clamp01(p / 0.36));
    const uHigh = smoothstep(clamp01((p - 0.5) / 0.46));
    // 於 p = 0.94 即到達 1.000，確保 is-full-settled 卸載 #mobileSheetShellBg 時前方已被 100% 不透明實底完全遮住（零拆建閃爍）
    const uVeil = Math.pow(smoothstep(clamp01(p / 0.94)), 1.35);
    const uDepth = Math.pow(smoothstep(clamp01((p - 0.35) / 0.65)), 1.2);
    const shellOp = smoothstep(clamp01(p / 0.24));
    const capsuleOp = 1 - smoothstep(clamp01((p - 0.08) / 0.20));
    const scrollOp = smoothstep(clamp01((p - 0.04) / 0.22));
    const sideInset = Math.max(0, 10 - 4 * uLow - 6 * uHigh);
    const vw = Math.max(320, cachedViewportW || 390);
    const sheetSx = Math.min(1, Math.max(0.85, (vw - sideInset * 2) / vw));
    const capsuleSx = Math.max(0.95, (vw - sideInset * 2) / Math.max(120, vw - 20));

    const morphSig = `${sideInset.toFixed(1)}|${uVeil.toFixed(3)}|${uDepth.toFixed(3)}|${shellOp.toFixed(3)}|${capsuleOp.toFixed(3)}|${scrollOp.toFixed(3)}|${uBot.toFixed(3)}`;
    if (morphSig !== lastIos27MorphSig) {
      lastIos27MorphSig = morphSig;

      if (n.capsuleBg) {
        n.capsuleBg.style.opacity = capsuleOp > 0.002 ? capsuleOp.toFixed(3) : '0';
      }
      if (n.shellBg) {
        const effectiveShellOp = (shellOp > 0.002 && uVeil < 0.999) ? shellOp : 0;
        n.shellBg.style.opacity = effectiveShellOp > 0 ? effectiveShellOp.toFixed(3) : '0';
      }
      if (n.fullVeil) {
        n.fullVeil.style.opacity = uVeil.toFixed(3);
        n.fullVeil.style.transform = `translate3d(0, 0, 0) scaleX(${sheetSx.toFixed(4)})`;
      }
      if (n.scrollBody) {
        const safeScrollOp = scrollOp >= 0.998 ? '1' : Math.max(0.001, scrollOp).toFixed(3);
        if (n.scrollBody.style.opacity !== safeScrollOp) {
          n.scrollBody.style.opacity = safeScrollOp;
        }
      }
      if (n.shadowPad) {
        const shadowOp = Math.max(0, 1 - uBot);
        n.shadowPad.style.opacity = shadowOp.toFixed(3);
        n.shadowPad.style.transform = `translate3d(0, 0, 0) scaleX(${capsuleSx.toFixed(4)})`;
      }
    }
    return { uDepth, uVeil };
  }

  // 60Hz 穩幀主軌：抽屜本體、iOS 27 連續幾何變形、全幅柔和景深、頂欄微退與地圖浮動工具退隱
  let lastRenderFrameY = 0;
  let lastRenderFrameTs = 0;
  let lastToolsAtRest = false;
  let lastGrabberStretched = false;

  function renderHighFreqFrame(yPx, metrics, forceLowFreq) {
    const m = metrics || getDetentMetrics();
    const clampedY = Number(yPx) || 0;
    const now = performance.now();
    const dt = Math.max(4, now - lastRenderFrameTs);
    lastRenderFrameY = clampedY;
    lastRenderFrameTs = now;

    const p = computeProgressFromY(clampedY, m);
    currentY = clampedY;

    // 操作群組不再逐幀位移：改由 #mobileSheetSurface.is-actions-tucked 單一狀態 class 驅動 CSS 過渡（見 setActionsTucked）
    const n = getNodes();
    if (n.sheet) {
      n.sheet.style.transform = `translate3d(0, ${clampedY.toFixed(2)}px, 0)`;
      if (isMobileViewport() && n.sheet.classList.contains('is-dragging') && n.actionRow) {
        if (!document.body.classList.contains('is-memory-mode') && !prefersReducedMotion()) {
          const dragDockT = clamp01(p / 0.5);
          const alreadyMorphing = n.actionRow.classList.contains('is-dock-morphing');
          if (alreadyMorphing || Math.abs(dragDockT - dockMorphT) > 0.006) {
            dockSpring.stop();
            const g = ensureDockMorphActive(n.actionRow);
            if (g && Math.abs(dragDockT - g.lastU) > 1e-4) {
              const stepVel = dt > 0 ? ((dragDockT - dockMorphT) * 1000) / dt : 0;
              dockMorphVel = dockMorphVel * 0.5 + Math.max(-7.5, Math.min(7.5, stepVel)) * 0.5;
              dockMorphT = dragDockT;
              renderDockBatonFrame(n.actionRow, dragDockT, g);
            }
          }
        }
      }
    }

    if (isMobileViewport()) {
      if (lastVisBottomInsetPx > 0 && p > 0.51 && n.scrollBody) {
        setVisBottomInset(n.scrollBody, 0);
      }
      const { uDepth } = applyIos27SheetMorph(p, m, n);
      const depthActive = uDepth > 0.002;
      if (depthActive || lastMapDepthActive) {
        lastMapDepthActive = depthActive;
        // 底圖永遠維持全幅 100% 靜止（徹底消除後縮導致頂端左右邊緣黑縫）
        if (n.scrim) {
          n.scrim.style.opacity = depthActive ? (0.28 * uDepth).toFixed(3) : '0';
          const nextScrimPeAuto = uDepth > 0.45;
          if (nextScrimPeAuto !== lastScrimPeAuto) {
            lastScrimPeAuto = nextScrimPeAuto;
            n.scrim.style.pointerEvents = nextScrimPeAuto ? 'auto' : 'none';
          }
        }
        if (n.header && !document.body.classList.contains('is-modal-depth-active')) {
          const headerScale = 1 - 0.035 * uDepth;
          const headerY = -4 * uDepth;
          n.header.style.transform = depthActive
            ? `translate3d(0, ${headerY.toFixed(2)}px, 0) scale(${headerScale.toFixed(4)})`
            : 'translate3d(0, 0, 0)';
        }
        // 嚴禁直接設定 #appHeader opacity < 1，亦不切換 #appHeader inherited pointer-events（防 116 個子節點重算樣式）；由葉節點 #headerDepthFrost 承接壓暗與互動攔截
        if (n.headerFrost) {
          n.headerFrost.style.opacity = depthActive ? uDepth.toFixed(3) : '0';
          const nextHeaderPeNone = uDepth > 0.65;
          if (nextHeaderPeNone !== lastHeaderPeNone) {
            lastHeaderPeNone = nextHeaderPeNone;
            n.headerFrost.style.pointerEvents = nextHeaderPeNone ? 'auto' : 'none';
          }
        }
      }
    }

    if (n.tools) {
      if (p <= 0.52) {
        if (!lastToolsAtRest) {
          lastToolsAtRest = true;
          n.tools.style.opacity = '1';
          n.tools.style.transform = 'translate3d(0, 0, 0) scale(1)';
        }
        if (lastToolsHidden) {
          lastToolsHidden = false;
          n.tools.style.pointerEvents = '';
          n.tools.removeAttribute('aria-hidden');
          n.tools.removeAttribute('data-hidden-tools');
        }
      } else {
        lastToolsAtRest = false;
        const rawU = Math.min(1, (p - 0.52) / 0.26);
        const easedU = 1 - (1 - rawU) * (1 - rawU);
        n.tools.style.opacity = Math.max(0, 1 - easedU).toFixed(3);
        n.tools.style.transform = `translate3d(0, ${(easedU * 6).toFixed(2)}px, 0) scale(${(1 - easedU * 0.08).toFixed(3)})`;
        const nextToolsHidden = rawU > 0.35;
        if (nextToolsHidden !== lastToolsHidden) {
          lastToolsHidden = nextToolsHidden;
          n.tools.style.pointerEvents = nextToolsHidden ? 'none' : '';
          if (nextToolsHidden) {
            n.tools.setAttribute('aria-hidden', 'true');
            n.tools.setAttribute('data-hidden-tools', '1');
          } else {
            n.tools.removeAttribute('aria-hidden');
            n.tools.removeAttribute('data-hidden-tools');
          }
        }
      }
    }

    if (n.grabber) {
      const overTop = clampedY < m.yFull ? Math.min(1, (m.yFull - clampedY) / 28) : 0;
      if (overTop > 0.005) {
        lastGrabberStretched = true;
        n.grabber.style.transform = `scaleX(${(1 + 0.12 * overTop).toFixed(4)})`;
      } else if (lastGrabberStretched) {
        lastGrabberStretched = false;
        n.grabber.style.transform = '';
      }
    }

    return p;
  }

  function syncTrackHeightForPane(pane, onlyGrow = false) {
    if (!isMobileViewport()) return;
    const track = document.getElementById('mobileSwipeTrack');
    if (!track) return;
    const key = pane === 'detail' ? 'detail' : 'list';
    if (!(paneHeights[key] > 0)) {
      const paneEl = document.getElementById(key === 'detail' ? 'mobilePaneDetail' : 'mobilePaneList');
      if (paneEl && paneEl.offsetHeight > 0) {
        paneHeights[key] = Math.ceil(paneEl.offsetHeight);
      }
    }
    const h = paneHeights[key] || 0;
    if (h > 0 && h !== lastTrackHeightPx && (!onlyGrow || h > lastTrackHeightPx)) {
      lastTrackHeightPx = h;
      track.style.height = `${h}px`;
      scheduleSheetScrollEdgeSync();
    }
  }

  function setVisBottomInset(scrollBody, px) {
    if (!scrollBody) return;
    const nextPx = Math.max(0, Math.round(Number(px) || 0));
    if (nextPx === lastVisBottomInsetPx) return;
    lastVisBottomInsetPx = nextPx;
    scrollBody.style.setProperty('--sheet-vis-bottom-inset', `${nextPx}px`);
  }

  function applyMobileScrollBottomPadding(scrollBody) {
    if (!scrollBody || !isMobileViewport()) return;
    const visBottomInset = Math.max(0, lastScrollPadPx);
    setVisBottomInset(scrollBody, detent === 'half' ? visBottomInset : 0);
    const totalPx = visBottomInset + Math.max(0, lastKbInsetPx) + 28 + cachedSafeAreaBottomPx;
    if (totalPx === lastAppliedBottomPadPx) return;
    lastAppliedBottomPadPx = totalPx;
    scrollBody.style.paddingBottom = `${totalPx}px`;
    scheduleSheetScrollEdgeSync();
  }

  // 半開態底部補償距：enabled 時套用 yHalf，否則移除（寫入非繼承 inline paddingBottom，零後代樣式重算）
  function applyScrollPad(scrollBody, enabled, metrics) {
    if (!scrollBody) return;
    const targetPx = enabled ? Math.round((metrics || getDetentMetrics()).yHalf) : 0;
    if (lastScrollPadPx === targetPx && lastAppliedBottomPadPx !== -1) return;
    lastScrollPadPx = targetPx;
    applyMobileScrollBottomPadding(scrollBody);
  }

  function updateScrollPadding(targetDetent, metrics) {
    const n = getNodes();
    if (!n.scrollBody) return;
    applyScrollPad(n.scrollBody, targetDetent === 'half' && isMobileViewport(), metrics);
    if (targetDetent === 'peek') {
      if (savedScrollTop[expandedPane] !== 0) {
        setScrollTopProgrammatic(n.scrollBody, 0);
      }
      syncScrollHairline(0);
    } else {
      const paneBusy = paneSpring.isActive();
      syncScrollHairline(savedScrollTop[expandedPane] || 0, {
        skipTuckTrack: paneBusy,
        skipEdgeSync: paneBusy
      });
    }
  }

  let detailSwipeScrollPinY = 0;
  let lastSwipeHalfSide = 0;
  let scrollToTopRafId = 0;
  let scrollGuideTimer = null;
  let scrollAnimToken = 0;

  function cancelScrollToTop() {
    scrollAnimToken++;
    if (scrollGuideTimer) {
      clearTimeout(scrollGuideTimer);
      scrollGuideTimer = null;
    }
    if (scrollToTopRafId) {
      cancelAnimationFrame(scrollToTopRafId);
      scrollToTopRafId = 0;
    }
    cancelPendingScrollTop();
  }

  // 純物理平滑捲動（120Hz 高阻尼四次方減速；向下指引即時觸發摺疊動畫；向上回對齊資訊卡不誤彈操作列；0ms 觸控打斷）
  function smoothScrollTo(targetTop, options) {
    const n = getNodes();
    if (!n.scrollBody) return;
    cancelScrollToTop();
    const opts = options || {};
    const maxScroll = Math.max(0, n.scrollBody.scrollHeight - n.scrollBody.clientHeight);
    const destTop = Math.max(0, Math.min(maxScroll, Math.round(Number(targetTop) || 0)));
    const startTop = n.scrollBody.scrollTop;
    const dist = destTop - startTop;
    const suppressUnfold = Boolean(opts.keepTucked && destTop > 28);

    const syncFrame = () => {
      if (suppressUnfold) resetTuckTracking();
      syncScrollHairline(undefined, { skipTuckTrack: suppressUnfold });
    };

    if (Math.abs(dist) <= 1.5) {
      n.scrollBody.scrollTop = destTop;
      savedScrollTop[expandedPane] = destTop;
      syncFrame();
      return;
    }
    if (prefersReducedMotion()) {
      n.scrollBody.scrollTop = destTop;
      savedScrollTop[expandedPane] = destTop;
      if (destTop > 28 && detent !== 'peek') setActionsTucked(true);
      else if (destTop <= 12) setActionsTucked(false);
      syncFrame();
      return;
    }

    const myToken = scrollAnimToken;
    const duration = typeof opts.duration === 'number'
      ? opts.duration
      : Math.min(420, Math.max(220, 180 + Math.abs(dist) * 0.45));
    const callTs = performance.now();
    let originTs = 0;
    const step = (now) => {
      if (myToken !== scrollAnimToken) return;
      if (originTs === 0) {
        const delayMs = now - callTs;
        originTs = delayMs > 32 ? (now - 16.67) : Math.min(callTs, now);
      }
      const t = clamp01((now - originTs) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      const nextTop = startTop + dist * eased;
      n.scrollBody.scrollTop = nextTop;
      savedScrollTop[expandedPane] = nextTop;
      syncFrame();
      if (t < 1 && Math.abs(nextTop - destTop) > 0.6) {
        scrollToTopRafId = requestAnimationFrame(step);
      } else {
        scrollToTopRafId = 0;
        n.scrollBody.scrollTop = destTop;
        savedScrollTop[expandedPane] = destTop;
        syncFrame();
      }
    };
    scrollToTopRafId = requestAnimationFrame(step);
  }

  function smoothScrollToTop() {
    smoothScrollTo(0);
  }

  // 取得詳情頁聚焦目標：優先納入「愛心想去 ＋ 納入路線」雙鍵列與下方「店家資訊摘要卡」同屏呈現
  function getDetailFocusAnchor() {
    const actionGrid = document.getElementById('previewActionGrid');
    if (actionGrid && actionGrid.offsetHeight > 0) return actionGrid;
    const infoCard = document.getElementById('storeInfoMicroCard');
    if (infoCard && infoCard.offsetHeight > 0) return infoCard;
    return null;
  }

  // 平順指引至詳情頁「愛心＋納入路線＋店家資訊摘要」同屏焦點（保留 36px 避開頂部寬幅羽化遮罩，自然觸發摺疊動畫，0ms 觸控可打斷）
  function guideDetailToInfoCard(delayMs) {
    if (!isMobileViewport() || expandedPane !== 'detail' || detent === 'peek') return;
    cancelScrollToTop();
    const myToken = scrollAnimToken;
    const run = () => {
      scrollGuideTimer = null;
      if (myToken !== scrollAnimToken) return;
      if (!isMobileViewport() || expandedPane !== 'detail' || detent === 'peek') return;
      const n = getNodes();
      const focusEl = getDetailFocusAnchor();
      if (!n.scrollBody || !focusEl) return;
      if (detent === 'half') applyScrollPad(n.scrollBody, true);
      const bodyRect = n.scrollBody.getBoundingClientRect();
      const focusRect = focusEl.getBoundingClientRect();
      const targetTop = Math.max(0, Math.round(n.scrollBody.scrollTop + (focusRect.top - bodyRect.top) - 36));
      if (targetTop > 0) cachedDetailFocusTop = targetTop;
      if (Math.abs(targetTop - n.scrollBody.scrollTop) < 6) {
        setActionsTucked(targetTop > 28);
        return;
      }
      if (targetTop <= 28 && actionsTucked) setActionsTucked(false);
      smoothScrollTo(targetTop, { duration: 240, keepTucked: true });
    };
    const wait = Math.max(0, Number(delayMs) || 0);
    if (wait > 0) {
      scrollGuideTimer = setTimeout(() => {
        requestAnimationFrame(run);
      }, wait);
    } else {
      requestAnimationFrame(() => requestAnimationFrame(run));
    }
  }

  // 操作群組方向觸發雙態純 GPU 滑移（取代舊版每幀 effectivePush 逐像素推收；覆寫 LIQUID_GLASS 第三章第 4 節）：
  //   收起：detent === 'full' 且 scrollTop > 28 且向下累計捲動 >= 18px
  //   展開：離開 FULL ／ scrollTop <= 12 ／ 有效區間內（scrollTop < maxScroll - 12）向上累計 >= 20px ／ 輕點標題欄
  //   動畫：#mobileSheetFloatHeader 僅由 CSS transition 滑移，捲動期零 inline transform 寫入；padding-top 恆定零重排
  let actionsTucked = false;
  let tuckLastScrollTop = 0;
  let tuckDownAccum = 0;
  let tuckUpAccum = 0;
  let floatBackOn = false;
  let lastScrolledState = false;
  let scrollSyncRafId = 0;
  let sheetEdgeSyncRafId = 0;
  let lastEdgeScrollable = '';
  let lastEdgeStart = '';
  let lastEdgeEnd = '';

  function syncScrollEdgeState(scrollBody, knownScrollTop) {
    if (!scrollBody) return;
    const n = getNodes();
    if ((n.sheet && n.sheet.classList.contains('is-dragging')) || paneSpring.isActive()) return;

    let scrollable = false;
    let hasStart = false;
    let hasEnd = false;

    if (isMobileViewport() && detent !== 'peek') {
      const clientH = scrollBody.clientHeight;
      if (clientH > 0) {
        const st = typeof knownScrollTop === 'number'
          ? Math.max(0, knownScrollTop)
          : Math.max(0, scrollBody.scrollTop);
        const maxScroll = Math.max(0, scrollBody.scrollHeight - clientH);
        scrollable = maxScroll > 6;
        hasStart = scrollable && st > 3;
        hasEnd = scrollable && (maxScroll - st) > 8;
      }
    }

    const nextScrollable = scrollable ? '1' : '0';
    const nextStart = hasStart ? '1' : '0';
    const nextEnd = hasEnd ? '1' : '0';
    if (lastEdgeScrollable !== nextScrollable) {
      lastEdgeScrollable = nextScrollable;
      scrollBody.dataset.edgeScrollable = nextScrollable;
    }
    if (lastEdgeStart !== nextStart) {
      lastEdgeStart = nextStart;
      scrollBody.dataset.edgeStart = nextStart;
    }
    if (lastEdgeEnd !== nextEnd) {
      lastEdgeEnd = nextEnd;
      scrollBody.dataset.edgeEnd = nextEnd;
    }
  }

  function scheduleSheetScrollEdgeSync() {
    if (sheetEdgeSyncRafId) return;
    sheetEdgeSyncRafId = requestAnimationFrame(() => {
      sheetEdgeSyncRafId = 0;
      const n = getNodes();
      if (n.scrollBody) {
        syncScrollEdgeState(n.scrollBody);
      }
    });
  }

  function setActionsTucked(next) {
    const v = Boolean(next);
    tuckDownAccum = 0;
    tuckUpAccum = 0;
    if (actionsTucked === v) return;
    actionsTucked = v;
    const n = getNodes();
    if (n.surface) n.surface.classList.toggle('is-actions-tucked', v);
  }

  function resetTuckTracking(knownScrollTop) {
    if (typeof knownScrollTop === 'number') {
      tuckLastScrollTop = Math.max(0, knownScrollTop);
    } else {
      const n = getNodes();
      tuckLastScrollTop = n.scrollBody ? Math.max(0, n.scrollBody.scrollTop) : 0;
    }
    tuckDownAccum = 0;
    tuckUpAccum = 0;
  }

  function trackActionsTuck(stInput) {
    const n = getNodes();
    if (!n.scrollBody || !isMobileViewport()) return;
    const st = typeof stInput === 'number' ? stInput : Math.max(0, n.scrollBody.scrollTop);
    const delta = st - tuckLastScrollTop;
    tuckLastScrollTop = st;

    const backOn = st > 4;
    let nextTucked = null;

    if (detent === 'peek' || st <= 14) {
      if (actionsTucked) nextTucked = false;
      tuckDownAccum = 0;
      tuckUpAccum = 0;
    } else if (delta > 0) {
      tuckDownAccum += delta;
      tuckUpAccum = 0;
      // iOS 27 克制收折：半開與全開皆於向下瀏覽內容時順暢收折操作列，立即釋放 +110px 閱讀空間
      if (detent !== 'peek' && !actionsTucked && st > 24 && tuckDownAccum >= 18) nextTucked = true;
    } else if (delta < 0) {
      tuckUpAccum += -delta;
      tuckDownAccum = 0;
      // 提高向上回呼門檻（半開需刻意上捲 >= 96px、全開 >= 56px），防止微調閱讀位置時誤召喚蓋住畫面
      const upThreshold = detent === 'half' ? 96 : 56;
      if (actionsTucked && tuckUpAccum >= upThreshold) {
        const maxScroll = n.scrollBody.scrollHeight - n.scrollBody.clientHeight;
        if (st < maxScroll - 12) nextTucked = false;
      }
    }

    // 頂部保護背板與收合狀態寫入集中於 DOM 讀取之後
    if (backOn !== floatBackOn && n.floatHeader) {
      floatBackOn = backOn;
      n.floatHeader.style.setProperty('--float-back-op', backOn ? '1' : '0');
    }
    if (nextTucked !== null) {
      setActionsTucked(nextTucked);
    }
  }

  // 相容入口：僅同步低頻狀態（不寫入 inline transform）；不再被逐幀呼叫
  function syncFloatHeaderPosition() {
    const n = getNodes();
    if (!n.floatHeader || !isMobileViewport()) return;
    if (n.floatHeader.style.transform) n.floatHeader.style.transform = '';
    if (n.floatHeader.style.pointerEvents) n.floatHeader.style.pointerEvents = '';
    if (detent === 'peek' && actionsTucked) setActionsTucked(false);
    if (detent !== 'half') applyScrollPad(n.scrollBody, false);
  }

  function syncScrollHairline(knownScrollTop, opts) {
    const n = getNodes();
    if (!n.scrollBody) return;
    const st = typeof knownScrollTop === 'number'
      ? Math.max(0, knownScrollTop)
      : Math.max(0, n.scrollBody.scrollTop);
    savedScrollTop[expandedPane] = st;
    const scrolled = st > 4;
    const skipTuck = Boolean(opts && opts.skipTuckTrack);
    const skipEdge = Boolean(opts && opts.skipEdgeSync);
    if (!skipTuck) trackActionsTuck(st);
    if (!skipEdge) syncScrollEdgeState(n.scrollBody, st);
    if (scrolled !== lastScrolledState) {
      lastScrolledState = scrolled;
      if (n.handle) n.handle.classList.toggle('has-scrolled', scrolled);
      if (n.stickyTop) n.stickyTop.classList.toggle('has-scrolled', scrolled);
    }
  }

  function updateHintLabel(targetDetent, immediate) {
    const n = getNodes();
    if (!n.hint) return;
    if (hintSwapTimer) { clearTimeout(hintSwapTimer); hintSwapTimer = null; }
    // 手機端僅在 full 顯示「回地圖」膠囊，固定文案並將顯隱與彈性浮現交由 CSS 處理，避免上滑瞬間閃現舊字「展開清單」
    if (isMobileViewport()) {
      if (n.hint.textContent !== '回地圖') n.hint.textContent = '回地圖';
      if (n.hint.style.opacity) n.hint.style.opacity = '';
      return;
    }
    const nextText = targetDetent === 'full' ? '回地圖' : (targetDetent === 'half' ? '全展開' : '展開清單');
    if (n.hint.textContent === nextText || immediate) {
      n.hint.textContent = nextText;
      n.hint.style.opacity = '';
      return;
    }
    n.hint.style.opacity = '0';
    hintSwapTimer = setTimeout(() => {
      hintSwapTimer = null;
      n.hint.textContent = nextText;
      n.hint.style.opacity = '';
    }, 85);
  }

  function syncDetailPortal() {
    const detailContent = document.getElementById('spotDetailContent');
    const mobilePaneDetail = document.getElementById('mobilePaneDetail');
    const desktopDetailHost = document.getElementById('desktopDetailHost');
    if (!detailContent || !mobilePaneDetail || !desktopDetailHost) return;
    if (isMobileViewport()) {
      if (detailContent.parentElement !== mobilePaneDetail) {
        mobilePaneDetail.appendChild(detailContent);
      }
      const emptyPh = document.getElementById('mobileDetailEmptyPlaceholder');
      if (emptyPh && !emptyPh.classList.contains('hidden')) emptyPh.classList.add('hidden');
      detailContent.style.visibility = 'visible';
    } else {
      if (detailContent.parentElement !== desktopDetailHost) {
        desktopDetailHost.appendChild(detailContent);
      }
      detailContent.style.visibility = 'visible';
    }
  }

  let swipeNodesCache = null;
  function getSwipeNodes() {
    if (swipeNodesCache && swipeNodesCache.track && swipeNodesCache.track.isConnected) {
      return swipeNodesCache;
    }
    swipeNodesCache = {
      viewport: document.getElementById('mobileSwipeViewport'),
      track: document.getElementById('mobileSwipeTrack'),
      indicator: document.getElementById('mobileExpandedTabIndicator'),
      paneList: document.getElementById('mobilePaneList'),
      paneDetail: document.getElementById('mobilePaneDetail'),
      listBtn: document.getElementById('mobileExpandedTabListBtn'),
      detailBtn: document.getElementById('mobileExpandedTabDetailBtn')
    };
    return swipeNodesCache;
  }

  // 整合式方案 A 左右切頁：純單一軌道 translate3d 平移（禁止縮放、雙速視差與動態 z-index 防糊字閃爍）
  // ＋ 退場微暗 opacity(1 -> 0.85) / 進場提亮 opacity(0.85 -> 1)
  // ＋ 速度連動膠囊微縮（|vx| 越快越小，最小 scale3d(0.82, 0.88)；停止後回靜止態 scale3d(1, 1, 1)）
  function applySwipeProgress(p, velocityPxPerMs, isMoving, launchProgress) {
    const sn = getSwipeNodes();
    const viewport = sn.viewport;
    const track = sn.track;
    const indicator = sn.indicator;
    const paneList = sn.paneList;
    const paneDetail = sn.paneDetail;
    const isSyncTouch = launchProgress === 'sync-touch';
    const isSwipeSource = isSyncTouch || launchProgress === 'fast-flick';

    const rawP = Number(p) || 0;
    const clamped = clamp01(rawP);
    lastPaneProgress = rawP;
    paneProgress = rawP;

    const stepPx = cachedSwipeStepPx || (Math.max(240, (viewport && viewport.clientWidth) || cachedViewportW || 360) + SHEET_PHYSICS.paneGutterPx);

    if (track) {
      // 永久維持 translate3d 合成層，停下後亦絕不改回 transform: none
      const trackP = isSwipeSource
        ? rawP
        : (rawP < 0 ? -Math.min(0.012, -rawP * 0.25) : (rawP > 1 ? 1 + Math.min(0.012, (rawP - 1) * 0.25) : rawP));
      track.style.transform = `translate3d(${(-trackP * stepPx).toFixed(2)}px, 0, 0)`;
    }

    // 保持雙分頁恆定 opacity: 1（純 track translate3d 位移），避免在 2942px 高未促進層上配置 16MB 中間渲染表面
    if (paneDetail) {
      const nextPinTransform = detailSwipeScrollPinY > 0
        ? `translate3d(0, ${detailSwipeScrollPinY}px, 0)`
        : '';
      if (paneDetail.style.transform !== nextPinTransform) {
        paneDetail.style.transform = nextPinTransform;
      }
    }

    // 極簡速度微縮液態膠囊指示器（雙靜點 ＋ 單一浮動水滴膠囊）：
    const activeSide = clamped >= 0.5 ? 1 : 0;
    if (activeSide !== lastActiveTabSide) {
      lastActiveTabSide = activeSide;
      if (sn.listBtn) {
        sn.listBtn.classList.toggle('is-active', activeSide === 0);
        sn.listBtn.setAttribute('aria-selected', String(activeSide === 0));
      }
      if (sn.detailBtn) {
        sn.detailBtn.classList.toggle('is-active', activeSide === 1);
        sn.detailBtn.setAttribute('aria-selected', String(activeSide === 1));
      }
    }

    if (indicator && isSyncTouch && isMoving) {
      const goalSide = expandedPane === 'detail' ? 1 : 0;
      const traveling = Math.abs(clamped - goalSide) > 0.06;
      updateSegmentedLensMotion('mobileExpandedSegmented', {
        active: true,
        traveling,
        pressed: true,
        progress: clamped
      });
    }

    // 跨越 50% 門檻：僅於同步手指拖曳（isSyncTouch）觸發 iOS Taptic，非同步彈簧幀改標記 syncGesture: false
    if (isMoving) {
      const halfSide = clamped >= 0.5 ? 1 : 0;
      if (halfSide !== lastSwipeHalfSide) {
        lastSwipeHalfSide = halfSide;
        triggerHaptic('selection', { syncGesture: Boolean(launchProgress === 'sync-touch') });
      }
    } else {
      lastSwipeHalfSide = clamped >= 0.5 ? 1 : 0;
    }
  }

  function playIndicatorMagneticCapture() {
    // 單層滑塊隨 VRR 彈簧自然落定，交還 CSS --lg-lens-sx / --lg-lens-sy 變數驅動（絕不以 inline scale3d(1,1,1) 鎖死後續澎潤）
    const lens = document.querySelector('#mobileExpandedTabIndicator > .rb-lens-glass');
    if (!lens) return;
    lens.style.removeProperty('transform-origin');
    lens.style.removeProperty('transform');
  }

  function setExpandedPane(pane, immediate, options) {
    const opts = options || {};
    const nextPane = pane === 'detail' ? 'detail' : 'list';
    const prevPane = expandedPane;
    const paneChanged = prevPane !== nextPane;
    expandedPane = nextPane;

    syncDetailPortal();

    const listBtn = document.getElementById('mobileExpandedTabListBtn');
    const detailBtn = document.getElementById('mobileExpandedTabDetailBtn');
    const paneList = document.getElementById('mobilePaneList');
    const paneDetail = document.getElementById('mobilePaneDetail');
    const track = document.getElementById('mobileSwipeTrack');
    const n = getNodes();

    // 在寫入 data-flow-pane 或任何 DOM 類別之前先讀取（或使用快取）舊分頁捲動位置，杜絕寫後讀強制重排
    if (n.scrollBody && isMobileViewport() && paneChanged) {
      savedScrollTop[prevPane] = opts.skipScrollRead
        ? (savedScrollTop[prevPane] || 0)
        : n.scrollBody.scrollTop;
    }

    const targetP = nextPane === 'detail' ? 1 : 0;
    const willAnimatePane = !(immediate || !isMobileViewport() || prefersReducedMotion() || Math.abs(paneProgress - targetP) < 0.002);

    if (track) track.setAttribute('data-flow-pane', nextPane);
    syncTrackHeightForPane(nextPane, !immediate);

    // 切換至右抽屜前即刻預渲染目標站點；僅點選新地點開詳情時歸零，左右切頁各自保留 scrollTop
    if (nextPane === 'detail') {
      if (opts.resetDetailScroll) savedScrollTop.detail = 0;
      if (paneDetail) {
        paneDetail.setAttribute('aria-hidden', 'false');
      }
      callHook('onBeforeSwipeToDetail');
    }

    if (listBtn) {
      listBtn.classList.toggle('is-active', nextPane === 'list');
      listBtn.setAttribute('aria-selected', String(nextPane === 'list'));
    }
    if (detailBtn) {
      detailBtn.classList.toggle('is-active', nextPane === 'detail');
      detailBtn.setAttribute('aria-selected', String(nextPane === 'detail'));
    }

    const skipTabLensAnim = Boolean(
      immediate ||
      (nextPane === 'detail' && opts.guideToInfoCard && detent !== 'peek')
    );
    if (!opts.fromSwipe) {
      animateSegmentedTabTo(
        'mobileExpandedSegmented',
        nextPane === 'detail' ? detailBtn : listBtn,
        { immediate: skipTabLensAnim }
      );
    } else {
      updateSegmentedLensMotion('mobileExpandedSegmented', {
        active: false,
        traveling: false,
        pressed: false,
        progress: targetP,
        immediate: Boolean(immediate)
      });
    }

    const paneGuideToken = scrollAnimToken;
    let shouldCaptureOnSettle = false;
    let didPreAlignDetail = false;
    const finalizePaneSettle = () => {
      if (paneList) {
        const listInactive = nextPane !== 'list';
        paneList.setAttribute('aria-hidden', String(listInactive));
      }
      if (paneDetail) {
        const detailInactive = nextPane !== 'detail';
        paneDetail.setAttribute('aria-hidden', String(detailInactive));
      }
      detailSwipeScrollPinY = 0;
      if (n.scrollBody && isMobileViewport() && nextPane === 'detail' && opts.resetDetailScroll && !opts.guideToInfoCard && (savedScrollTop.detail || 0) !== 0) {
        setScrollTopProgrammatic(n.scrollBody, 0);
        syncScrollHairline(0);
      }
      if (isMobileViewport()) syncTrackHeightForPane(nextPane);
      applySwipeProgress(targetP, 0, false);
      const vp = document.getElementById('mobileSwipeViewport');
      if (vp) vp.dataset.swiping = '0';
      if (pendingDetentSettleCleanup) {
        pendingDetentSettleCleanup = false;
        if (n.scrim && !spring.isActive()) n.scrim.style.willChange = '';
        updateScrollPadding(detent, getDetentMetrics());
        syncFloatHeaderPosition();
      }
      if (didPreAlignDetail && n.scrollBody && isMobileViewport() && nextPane === 'detail' && opts.guideToInfoCard && detent !== 'peek' && paneGuideToken === scrollAnimToken) {
        const wantTop = savedScrollTop.detail || 0;
        if (wantTop > 0 && Math.abs(n.scrollBody.scrollTop - wantTop) > 8) {
          if (detent === 'half') applyScrollPad(n.scrollBody, true);
          setScrollTopProgrammatic(n.scrollBody, wantTop);
        }
      }
      if (n.scrollBody && isMobileViewport()) syncScrollEdgeState(n.scrollBody);
      if (shouldCaptureOnSettle) {
        shouldCaptureOnSettle = false;
        playIndicatorMagneticCapture();
      }
      if (!didPreAlignDetail && isMobileViewport() && nextPane === 'detail' && opts.guideToInfoCard && detent !== 'peek' && paneGuideToken === scrollAnimToken) {
        guideDetailToInfoCard(paneChanged ? 0 : 80);
      } else if (isMobileViewport() && nextPane === 'detail' && !(cachedDetailFocusTop > 0) && !opts.guideToInfoCard) {
        requestAnimationFrame(() => {
          const sn = getNodes();
          const focusEl = getDetailFocusAnchor();
          if (sn.scrollBody && focusEl && isMobileViewport() && expandedPane === 'detail') {
            const bodyRect = sn.scrollBody.getBoundingClientRect();
            const focusRect = focusEl.getBoundingClientRect();
            if (bodyRect.height > 0 && focusRect.height > 0) {
              const measured = Math.max(0, Math.round(sn.scrollBody.scrollTop + (focusRect.top - bodyRect.top) - 36));
              if (measured > 0) cachedDetailFocusTop = measured;
            }
          }
        });
      }
    };

    if (n.scrollBody && isMobileViewport() && paneChanged) {
      detailSwipeScrollPinY = 0;
      if (nextPane === 'detail' && opts.guideToInfoCard && detent !== 'peek') {
        // 同幀預對齊：延後 applyScrollPad + scrollTop 至安全幀 rAF，避免 renderPreview() 後於同幀觸發強制重排
        if (immediate && detent === 'half') applyScrollPad(n.scrollBody, true);
        if (cachedDetailFocusTop > 0) {
          const targetTop = cachedDetailFocusTop;
          savedScrollTop.detail = targetTop;
          resetTuckTracking(targetTop);
          setActionsTucked(targetTop > 28);
          syncScrollHairline(targetTop, { skipEdgeSync: willAnimatePane, skipTuckTrack: true });
          scheduleScrollTopProgrammatic(n.scrollBody, targetTop, !immediate);
          didPreAlignDetail = true;
        }
      }
      if (!didPreAlignDetail) {
        const nextScrollTop = nextPane === 'detail' ? (savedScrollTop.detail || 0) : (savedScrollTop.list || 0);
        const shouldTuckForGuide = Boolean(nextPane === 'detail' && opts.guideToInfoCard && detent !== 'peek');
        if ((savedScrollTop[prevPane] || 0) !== nextScrollTop) {
          scheduleScrollTopProgrammatic(n.scrollBody, nextScrollTop);
        }
        // 切頁屬程式化捲動：重置方向累計並同步處理指引收折或恢復可見，捲動邊緣遮罩延後至 settle
        resetTuckTracking(nextScrollTop);
        setActionsTucked(shouldTuckForGuide);
        syncScrollHairline(nextScrollTop, { skipEdgeSync: willAnimatePane, skipTuckTrack: true });
      }
    }

    if (!willAnimatePane) {
      paneSpring.stop();
      finalizePaneSettle();
    } else {
      // 飛行期間雙頁皆保持無障礙可見以完整呈現橫向滑動過渡
      if (paneList) {
        paneList.setAttribute('aria-hidden', 'false');
      }
      if (paneDetail) {
        paneDetail.setAttribute('aria-hidden', 'false');
      }
      const vp = document.getElementById('mobileSwipeViewport');
      if (vp) vp.dataset.swiping = '1';
      shouldCaptureOnSettle = true;

      let lastVal = paneProgress;
      let lastNow = performance.now();
      const vwSpan = Math.max(240, cachedViewportW || 360);
      const initialVelPPerSec = (opts.fromSwipe && typeof opts.velocityPPerSec === 'number')
        ? opts.velocityPPerSec
        : 0;
      const allowFlickStretch = Boolean(opts.fromSwipe && (Number(opts.releaseSpeedPxPerMs) || 0) > 0.72);

      paneSpring.start({
        from: paneProgress,
        to: targetP,
        stiffness: SHEET_PHYSICS.paneStiffness,
        damping: SHEET_PHYSICS.paneDamping,
        velocity: initialVelPPerSec,
        onHighFreq: (pVal, velPPerSec) => {
          const now = performance.now();
          const dt = Math.max(4, now - lastNow);
          const instPxPerMs = (typeof velPPerSec === 'number')
            ? (Math.abs(velPPerSec) * vwSpan) / 1000
            : (Math.abs(pVal - lastVal) * vwSpan) / dt;
          lastVal = pVal;
          lastNow = now;
          applySwipeProgress(pVal, instPxPerMs, true, allowFlickStretch ? 'fast-flick' : 'click');
        },
        onSettle: finalizePaneSettle
      });
    }

    callHook('onPaneChanged', nextPane, {
      paneChanged,
      immediate: Boolean(immediate),
      fromSwipe: Boolean(opts.fromSwipe),
      suppressSummaryAnim: Boolean(opts.suppressSummaryAnim)
    });
    if (paneChanged && !immediate && !opts.fromSwipe && !opts.skipHaptic) {
      triggerHaptic('soft', { syncGesture: Boolean(opts.fromUserGesture) });
    }
  }

  function snapToDetent(targetDetent, vyPxPerMs, options) {
    const opts = options || {};
    const nextDetent = ['peek', 'half', 'full'].includes(targetDetent) ? targetDetent : 'peek';
    const prevDetent = detent;
    const detentChanged = prevDetent !== nextDetent;
    detent = nextDetent;
    const n = getNodes();
    // 僅於回到 PEEK 或內容位於頂端時展開操作列；FULL → HALF 若已在中段瀏覽則維持收折；輸入鍵盤開啟時維持收折讓位
    const curScrollTop = savedScrollTop[expandedPane] || 0;
    if (activeSheetInput && nextDetent === 'full') {
      setActionsTucked(true);
    } else if (nextDetent === 'peek' || curScrollTop <= 14) {
      setActionsTucked(false);
    }
    if (detentChanged && !opts.immediate && !opts.skipHaptic) {
      triggerHaptic(nextDetent === 'full' ? 'medium' : 'soft', { syncGesture: Boolean(opts.fromUserGesture) });
    }

    if (!isMobileViewport()) {
      clearDesktopInlineStyles();
      return;
    }

    const m = opts.metrics || getDetentMetrics();
    const targetY = getDetentY(nextDetent, m);
    clearWarmHintInline(n);
    syncDetailPortal();
    if (nextDetent !== 'half' && n.scrollBody) {
      setVisBottomInset(n.scrollBody, 0);
    }

    // 離開 FULL 時保留地圖凍結直到 uVeil < 0.92 才喚醒（避免第 0 幀與 renderPreview 疊加負擔）
    if (nextDetent !== 'full' && (opts.immediate || prevDetent !== 'full')) {
      setMapFrozen(false);
    }

    // 先啟動三鍵單軌交棒（掛上 .is-dock-morphing 鎖定定位），再切換 data-detent 避免第 0 幀靜態 flex 標籤先閃現重排
    if (n.actionRow) {
      const peekSpan = Math.max(120, m.yPeek - m.yHalf);
      const dockImpulse = (!opts.immediate && typeof vyPxPerMs === 'number' && Math.abs(vyPxPerMs) > 0.08)
        ? Math.max(-7.5, Math.min(7.5, (-vyPxPerMs * 1000) / peekSpan))
        : dockMorphVel;
      startDockBatonPass(nextDetent === 'peek', Boolean(opts.immediate), dockImpulse);
    }
    if (n.sheet) {
      if (n.sheet.classList.contains('is-dragging')) n.sheet.classList.remove('is-dragging');
      if (n.sheet.getAttribute('data-detent') !== nextDetent) {
        n.sheet.setAttribute('data-detent', nextDetent);
      }
    }
    syncDetentAttrTargets(nextDetent, n);
    updateHintLabel(nextDetent, Boolean(opts.immediate));

    if (opts.immediate) {
      applyScrollPad(n.scrollBody, nextDetent === 'half', m);
    }
    if (opts.pane) {
      setExpandedPane(opts.pane, Boolean(opts.immediate), {
        resetDetailScroll: Boolean(opts.resetDetailScroll),
        guideToInfoCard: Boolean(opts.guideToInfoCard),
        skipScrollRead: true,
        skipHaptic: Boolean(opts.skipHaptic)
      });
    } else if (nextDetent !== 'peek') {
      if (!lastTrackHeightPx) syncTrackHeightForPane(expandedPane);
      const targetP = expandedPane === 'detail' ? 1 : 0;
      if (!paneSpring.isActive() && !opts.preservePaneMotion && Math.abs(paneProgress - targetP) >= 0.002) {
        setExpandedPane(expandedPane, true, { skipScrollRead: true });
      }
    }

    let nearTargetFired = false;
    const fireNearTargetOnce = () => {
      if (nearTargetFired) return;
      nearTargetFired = true;
      if (typeof opts.onNearTarget === 'function') {
        opts.onNearTarget(nextDetent);
      }
    };

    const onSettle = () => {
      if (n.sheet && n.sheet.getAttribute('data-detent') !== nextDetent) {
        n.sheet.setAttribute('data-detent', nextDetent);
      }
      syncDetentAttrTargets(nextDetent, n);
      const paneBusy = paneSpring.isActive();
      if (paneBusy) {
        pendingDetentSettleCleanup = true;
        if (nextDetent !== 'half' && n.scrollBody) {
          setVisBottomInset(n.scrollBody, 0);
        }
      } else {
        pendingDetentSettleCleanup = false;
        if (n.scrim) n.scrim.style.willChange = '';
        if (nextDetent !== 'peek') {
          syncTrackHeightForPane(expandedPane);
          refreshSegmentedLensBounds('mobileExpandedSegmented');
        }
        updateScrollPadding(nextDetent, m);
        syncFloatHeaderPosition();
        if (n.scrollBody) syncScrollEdgeState(n.scrollBody);
      }
      // 抽屜進 FULL 停穩後凍結背景地圖 WebGL（0Hz 休眠、絕不使用 display:none）
      setMapFrozen(nextDetent === 'full');
      callHook('onDetentSettled', nextDetent, opts);
      if (opts.recenterMap) {
        callHook('onRecenterMap', nextDetent);
      }
      fireNearTargetOnce();
    };

    if (opts.immediate) {
      spring.stop();
      renderHighFreqFrame(targetY, m, true);
      onSettle();
      return;
    }

    if (n.scrim) n.scrim.style.willChange = 'opacity';
    spring.start({
      from: currentY,
      to: targetY,
      velocity: (Number(vyPxPerMs) || 0) * 1000,
      mapProgress: (yVal) => computeProgressFromY(yVal, m),
      onHighFreq: (yVal) => {
        renderHighFreqFrame(yVal, m, false);
        if (!nearTargetFired && Math.abs(yVal - targetY) <= 10) {
          fireNearTargetOnce();
        }
      },
      onSettle
    });
  }

  function clearDesktopInlineStyles() {
    cancelScrollToTop();
    spring.stop();
    paneSpring.stop();
    dockSpring.stop();
    dockMorphT = 0;
    dockMorphVel = 0;
    dockTargetPeek = true;
    const rowEl = document.getElementById('mobileSheetActionRow');
    if (rowEl) cleanupDockBatonMorph(rowEl);
    if (scrollSyncRafId) { cancelAnimationFrame(scrollSyncRafId); scrollSyncRafId = 0; }
    if (sheetEdgeSyncRafId) { cancelAnimationFrame(sheetEdgeSyncRafId); sheetEdgeSyncRafId = 0; }
    lastEdgeScrollable = '';
    lastEdgeStart = '';
    lastEdgeEnd = '';
    cancelPendingScrollTop();
    actionsTucked = false;
    floatBackOn = false;
    lastScrolledState = false;
    lastToolsHidden = false;
    detent = 'peek';
    const n = getNodes();
    if (n.floatHeader) {
      n.floatHeader.style.transform = '';
      n.floatHeader.style.opacity = '';
      n.floatHeader.style.pointerEvents = '';
      n.floatHeader.style.removeProperty('--float-back-op');
    }
    if (n.bodyStage) {
      n.bodyStage.style.removeProperty('--action-bar-h');
    }
    if (n.sheet) {
      n.sheet.classList.remove('is-dragging');
      n.sheet.style.transform = '';
      n.sheet.setAttribute('data-detent', 'peek');
    }
    syncDetentAttrTargets('peek', n);
    lastIos27MorphSig = '';
    if (n.surface) {
      n.surface.classList.remove('is-actions-tucked');
    }
    if (n.capsuleBg) { n.capsuleBg.style.transform = ''; n.capsuleBg.style.opacity = ''; n.capsuleBg.style.visibility = ''; n.capsuleBg.style.height = ''; }
    if (n.shellBg) { n.shellBg.style.transform = ''; n.shellBg.style.opacity = ''; n.shellBg.style.visibility = ''; }
    if (n.fullVeil) { n.fullVeil.style.transform = ''; n.fullVeil.style.opacity = ''; }
    if (n.scrollBody) {
      n.scrollBody.style.opacity = '';
      n.scrollBody.style.paddingBottom = '';
      n.scrollBody.style.removeProperty('--sheet-vis-bottom-inset');
      n.scrollBody.removeAttribute('data-edge-scrollable');
      n.scrollBody.removeAttribute('data-edge-start');
      n.scrollBody.removeAttribute('data-edge-end');
    }
    if (n.shadowPad) { n.shadowPad.style.transform = ''; n.shadowPad.style.opacity = ''; n.shadowPad.style.height = ''; }
    if (n.handle) n.handle.classList.remove('has-scrolled');
    if (n.stickyTop) n.stickyTop.classList.remove('has-scrolled');
    setMapFrozen(false);
    if (n.mapStage) n.mapStage.style.transform = '';
    if (n.scrim) { n.scrim.style.opacity = '0'; n.scrim.style.pointerEvents = 'none'; n.scrim.style.willChange = ''; }
    if (n.header) { n.header.style.transform = ''; n.header.style.opacity = ''; n.header.style.pointerEvents = ''; }
    if (n.headerFrost) { n.headerFrost.style.opacity = '0'; n.headerFrost.style.pointerEvents = 'none'; }
    if (n.tools) { n.tools.style.opacity = ''; n.tools.style.transform = ''; n.tools.removeAttribute('aria-hidden'); n.tools.removeAttribute('data-hidden-tools'); }
    clearWarmHintInline(n);
    lastScrollPadPx = 0;
    lastAppliedBottomPadPx = -1;
    lastVisBottomInsetPx = -1;
    pendingDetentSettleCleanup = false;
    lastTrackHeightPx = 0;
    lastHeaderPeNone = false;
    lastScrimPeAuto = false;
    const indicator = document.getElementById('mobileExpandedTabIndicator');
    if (indicator) {
      indicator.classList.remove('is-liquid-moving', 'is-liquefying');
      delete indicator.dataset.moveDir;
    }
    updateSegmentedLensMotion('mobileExpandedSegmented', { active: false, immediate: true, progress: expandedPane === 'detail' ? 1 : 0, hold: 0 });
    const vp = document.getElementById('mobileSwipeViewport');
    if (vp) vp.removeAttribute('data-swiping');
    const track = document.getElementById('mobileSwipeTrack');
    if (track) {
      track.removeAttribute('data-flow-pane');
      track.style.height = '';
    }
    const paneList = document.getElementById('mobilePaneList');
    const paneDetail = document.getElementById('mobilePaneDetail');
    if (paneList) { paneList.style.transform = ''; paneList.style.opacity = ''; paneList.removeAttribute('aria-hidden'); }
    if (paneDetail) { paneDetail.style.transform = ''; paneDetail.style.opacity = ''; paneDetail.removeAttribute('aria-hidden'); }
  }

  function isExcludedFromHorizontalPaneSwipe(targetEl) {
    if (!targetEl || typeof targetEl.closest !== 'function') return false;
    return Boolean(targetEl.closest(`${CAROUSEL_ZONE_SELECTOR}, ${INTERACTIVE_EXCLUDE_SELECTOR}`));
  }

  // 1:1 跟手左右滑動切頁（VelocityTracker 多幀去噪速度注入 ＋ 對數橡皮筋邊界 ＋ 水滴相變指示器）
  function bindHorizontalPaneSwipe() {
    const viewport = document.getElementById('mobileSwipeViewport');
    const segBar = document.getElementById('mobileExpandedSegmented');
    const track = document.getElementById('mobileSwipeTrack');
    const indicator = document.getElementById('mobileExpandedTabIndicator');
    const paneList = document.getElementById('mobilePaneList');
    const paneDetail = document.getElementById('mobilePaneDetail');
    if (!viewport || !track) return;

    const swipeVelTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
    let active = false;
    let fromSlider = false;
    let swiping = false;
    let axisLock = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let startPaneP = 0;
    let startTime = 0;
    let dragSlopPx = 6;
    let cachedDragSpanW = 360;
    let swipeRafId = 0;
    let pendingSwipeP = 0;
    let pendingSwipeVx = 0;
    let wasPaneMidFlight = false;
    const computeSpanW = () => (fromSlider
      ? Math.max(44, cachedSegTravelPx > 16 ? cachedSegTravelPx : measureSegmentedTravelPx())
      : Math.max(240, (viewport && viewport.clientWidth) || cachedViewportW || 360));

    const flushSwipeFrame = () => {
      if (swipeRafId) {
        cancelAnimationFrame(swipeRafId);
        swipeRafId = 0;
        applySwipeProgress(pendingSwipeP, pendingSwipeVx, true, 'sync-touch');
      }
    };

    const handleTouchStart = (e, isSegTrigger) => {
      if (isReorderLocked()) {
        active = false;
        return;
      }
      if (!isMobileViewport() || detent === 'peek' || !e.touches || e.touches.length !== 1) {
        active = false;
        return;
      }
      if (!isSegTrigger && isExcludedFromHorizontalPaneSwipe(e.target)) {
        active = false;
        return;
      }
      // 0ms 可打斷物理：先記錄是否正處於飛行中，再立刻煞停橫滑彈簧
      if (paneSpring.isActive()) wasPaneMidFlight = true;
      paneSpring.stop();
      if (swipeRafId) {
        cancelAnimationFrame(swipeRafId);
        swipeRafId = 0;
      }
      if (isSegTrigger && expandedPane === 'list') {
        if (paneDetail) {
          paneDetail.setAttribute('aria-hidden', 'false');
        }
        callHook('onBeforeSwipeToDetail');
      }
      active = true;
      fromSlider = Boolean(isSegTrigger);
      swiping = false;
      axisLock = null;
      dragSlopPx = (!isSegTrigger && e.target && typeof e.target.closest === 'function' && e.target.closest(DETAIL_INLINE_CONTROL_SELECTOR))
        ? 12
        : 6;
      cachedDragSpanW = computeSpanW();
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastX = startX;
      startPaneP = clamp01(paneProgress);
      const now = performance.now();
      swipeVelTracker.reset(startX, now);
      startTime = Date.now();
    };

    const handleTouchMove = (e) => {
      if (isReorderLocked()) return;
      if (!active || !isMobileViewport() || detent === 'peek' || !e.touches || e.touches.length !== 1) return;
      const curX = e.touches[0].clientX;
      const curY = e.touches[0].clientY;
      const dx = curX - startX;
      const dy = curY - startY;
      const now = performance.now();

      if (!axisLock) {
        if (Math.hypot(dx, dy) < dragSlopPx) return;
        axisLock = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
      }
      if (axisLock !== 'horizontal') return;
      if (e.cancelable) e.preventDefault();

      lastX = curX;
      swipeVelTracker.push(curX, now);
      const smoothVx = swipeVelTracker.getVelocity(now);

      if (!swiping) {
        swiping = true;
        callHook('onBeforeSheetDragStart', { phase: 'drag', targetEl: null });
        paneSpring.stop();
        setMotionBusy('pane-swipe', true);
        if (paneList) {
          paneList.setAttribute('aria-hidden', 'false');
        }
        if (paneDetail) {
          paneDetail.setAttribute('aria-hidden', 'false');
        }
        // 橫向軸鎖定第 1 幀即預渲染右抽屜目標地點，並將詳情視覺頂端對齊目前視口頂部（不閃現舊頁或底部捲動位置）
        if (expandedPane === 'list') {
          savedScrollTop.detail = 0;
          detailSwipeScrollPinY = savedScrollTop.list > 0 ? savedScrollTop.list : 0;
          callHook('onBeforeSwipeToDetail');
        } else {
          detailSwipeScrollPinY = 0;
        }
        track.classList.add('is-swiping');
        viewport.dataset.swiping = '1';
        if (indicator) indicator.classList.add('is-swiping');
      }

      const spanW = cachedDragSpanW;
      const rawP = fromSlider ? (startPaneP + dx / spanW) : (startPaneP - dx / spanW);
      let dampedP = rawP;
      if (rawP < 0) {
        dampedP = applyRubberBand(rawP * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
      } else if (rawP > 1) {
        dampedP = 1 + applyRubberBand((rawP - 1) * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
      }
      pendingSwipeP = dampedP;
      pendingSwipeVx = smoothVx;
      if (!swipeRafId) {
        swipeRafId = requestAnimationFrame(() => {
          swipeRafId = 0;
          applySwipeProgress(pendingSwipeP, pendingSwipeVx, true, 'sync-touch');
        });
      }
    };

    const handleTouchEnd = () => {
      if (!active) return;
      active = false;
      flushSwipeFrame();
      if (!swiping) {
        axisLock = null;
        const needsSnap = wasPaneMidFlight || (paneProgress > 0.005 && paneProgress < 0.995);
        wasPaneMidFlight = false;
        if (needsSnap) {
          const nearestPane = paneProgress >= 0.5 ? 'detail' : 'list';
          setExpandedPane(nearestPane, false, { fromSwipe: false, fromUserGesture: false });
        }
        return;
      }
      wasPaneMidFlight = false;
      setMotionBusy('pane-swipe', false);

      const dx = lastX - startX;
      const spanW = cachedDragSpanW;
      const sampledVx = swipeVelTracker.getVelocity(performance.now());
      const fallbackVx = dx / Math.max(1, Date.now() - startTime);
      const velocity = Math.abs(sampledVx) > 0.01 ? sampledVx : fallbackVx;

      track.classList.remove('is-swiping');
      if (indicator) indicator.classList.remove('is-swiping');

      let nextPane = expandedPane;
      if (fromSlider) {
        if (expandedPane === 'list' && (dx > spanW * 0.28 || velocity > 0.28)) nextPane = 'detail';
        else if (expandedPane === 'detail' && (dx < -spanW * 0.28 || velocity < -0.28)) nextPane = 'list';
      } else {
        if (expandedPane === 'list' && (dx < -spanW * 0.22 || velocity < -0.30)) nextPane = 'detail';
        else if (expandedPane === 'detail' && (dx > spanW * 0.22 || velocity > 0.30)) nextPane = 'list';
      }

      const velPPerSec = ((fromSlider ? velocity : -velocity) * 1000) / Math.max(120, spanW);
      setExpandedPane(nextPane, false, {
        fromSwipe: true,
        fromUserGesture: true,
        velocityPPerSec: velPPerSec,
        releaseSpeedPxPerMs: Math.abs(velocity)
      });
      swiping = false;
      axisLock = null;
    };

    viewport.addEventListener('pointerdown', () => {
      if (paneSpring.isActive()) wasPaneMidFlight = true;
      paneSpring.stop();
    }, { passive: true });
    const ensurePaneSettledIfIdle = () => {
      if (active || !wasPaneMidFlight) return;
      wasPaneMidFlight = false;
      const nearestPane = paneProgress >= 0.5 ? 'detail' : 'list';
      setExpandedPane(nearestPane, false, { fromSwipe: false, fromUserGesture: false });
    };
    viewport.addEventListener('pointerup', ensurePaneSettledIfIdle, { passive: true });
    viewport.addEventListener('pointercancel', ensurePaneSettledIfIdle, { passive: true });
    viewport.addEventListener('touchstart', (e) => handleTouchStart(e, false), { passive: true });
    viewport.addEventListener('touchmove', handleTouchMove, { passive: false });
    viewport.addEventListener('touchend', handleTouchEnd, { passive: true });
    viewport.addEventListener('touchcancel', handleTouchEnd, { passive: true });
  }

  function bindVerticalDrag(el, scrollPaneEl) {
    if (!el) return;
    const n = getNodes();
    const isFloatHeaderZone = !scrollPaneEl && el === n.floatHeader;
    const isHandleZone = !scrollPaneEl && !isFloatHeaderZone;
    let tracking = false;
    let activeTouchId = null;
    let mode = 'undecided';
    let startedInHorizontalZone = false;
    let dragSlopPx = 6;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let holdMinY = 0;
    let dragOriginY = 0;
    let dragStartSheetY = 0;
    let startDetent = 'peek';
    let cachedMetrics = null;
    let pendingY = 0;
    let dragRafId = 0;
    let movedSheet = false;
    let suppressLocalClick = false;
    let suppressLocalTimer = null;
    let floatHorizSwiping = false;
    let floatStartPaneP = 0;
    let floatSwipeStartTs = 0;
    let floatSwipeRafId = 0;
    let floatPendingP = 0;
    let floatPendingVx = 0;
    let floatCachedSpanW = 360;
    const floatHorizVel = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
    const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });

    const flushFloatSwipe = () => {
      if (floatSwipeRafId) {
        cancelAnimationFrame(floatSwipeRafId);
        floatSwipeRafId = 0;
        applySwipeProgress(floatPendingP, floatPendingVx, true, 'sync-touch');
      }
    };

    const findTrackedTouch = (touchList, touchId) => {
      if (!touchList || touchList.length === 0) return null;
      if (touchId === null) return touchList[0];
      for (let i = 0; i < touchList.length; i++) {
        if (touchList[i].identifier === touchId) return touchList[i];
      }
      return null;
    };

    const armLocalClickShield = () => {
      suppressLocalClick = true;
      if (suppressLocalTimer) clearTimeout(suppressLocalTimer);
      suppressLocalTimer = setTimeout(() => {
        suppressLocalClick = false;
        suppressLocalTimer = null;
      }, 260);
    };

    const clearLocalClickShield = () => {
      suppressLocalClick = false;
      if (suppressLocalTimer) {
        clearTimeout(suppressLocalTimer);
        suppressLocalTimer = null;
      }
    };

    el.addEventListener('click', (e) => {
      if (suppressLocalClick || suppressNextClick) {
        // 放行「回地圖」按鈕（除非本區確實剛完成抽屜拖曳），避免回頂點擊或微滑誤吞按鈕
        const isHintBtn = e.target && typeof e.target.closest === 'function' && e.target.closest('#mobileSheetHandleHint');
        if (isHintBtn && !suppressLocalClick) return;
        e.preventDefault();
        e.stopPropagation();
        clearLocalClickShield();
        clearSuppressNextClick();
      }
    }, true);

    let lastYTs = 0;
    let startTs = 0;
    let wasSheetMidFlight = false;
    let pointerStoppedMidFlight = false;

    const findNearestDetent = (y, m) => {
      const candidates = ['peek', 'half', 'full'];
      let best = detent;
      let bestDist = Infinity;
      for (const d of candidates) {
        const dist = Math.abs(y - getDetentY(d, m));
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
      return best;
    };

    const enterSheetDrag = (curY, now) => {
      callHook('onBeforeSheetDragStart', { phase: 'drag', targetEl: null });
      clearWarmHintInline(n);
      spring.stop();
      dockSpring.stop();
      cancelScrollToTop();
      setMapFrozen(false);
      if (n.scrollBody) setVisBottomInset(n.scrollBody, 0);
      if (actionsTucked) setActionsTucked(false);
      if (n.scrim) n.scrim.style.willChange = 'opacity';
      mode = 'sheet-drag';
      dragOriginY = curY;
      dragStartSheetY = currentY;
      pendingY = dragStartSheetY;
      // 保留捲動／起手→拖曳交接初速，避免臨界上／下拉時速度歸零或首幀延遲
      if (lastY !== curY && lastYTs > 0 && (now - lastYTs) < 80) {
        velTracker.reset(lastY, lastYTs);
        velTracker.push(curY, now);
      } else if (startY !== curY && startTs > 0 && (now - startTs) < 80) {
        velTracker.reset(startY, startTs);
        velTracker.push(curY, now);
      } else {
        velTracker.reset(curY, now);
      }
      movedSheet = true;
      setMotionBusy('sheet-drag', true);
      if (n.sheet) {
        n.sheet.classList.add('is-dragging');
      }
    };

    const isAtBottom = (pane) => !pane || pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;

    // 0ms 可打斷物理：手指觸碰瞬間立刻停止飛行中的抽屜彈簧與操作列交棒彈簧（排除互動控制項以免誤殺）
    el.addEventListener('pointerdown', (e) => {
      if (isReorderLocked() || !isMobileViewport()) return;
      const targetEl = e.target;
      if (targetEl && typeof targetEl.closest === 'function') {
        if (targetEl.closest(`#mobileSheetHandleHint, #mobileExpandedSegmented, ${INTERACTIVE_EXCLUDE_SELECTOR}`)) return;
      }
      if (spring.isActive() || dockSpring.isActive()) {
        wasSheetMidFlight = true;
        pointerStoppedMidFlight = true;
      }
      spring.stop();
      dockSpring.stop();
      cancelScrollToTop();
    }, { passive: true });

    const recoverInterruptedSheetIfNoDrag = () => {
      if (!pointerStoppedMidFlight) return;
      pointerStoppedMidFlight = false;
      if (tracking) return;
      wasSheetMidFlight = false;
      const m = cachedMetrics || getDetentMetrics();
      const nearest = findNearestDetent(currentY, m);
      snapToDetent(nearest, 0, { metrics: m, recenterMap: nearest !== 'full', fromUserGesture: false, preservePaneMotion: true });
    };
    el.addEventListener('pointerup', recoverInterruptedSheetIfNoDrag, { passive: true });
    el.addEventListener('pointercancel', recoverInterruptedSheetIfNoDrag, { passive: true });

    el.addEventListener('touchstart', (e) => {
      pointerStoppedMidFlight = false;
      if (isReorderLocked() || !isMobileViewport() || !e.touches) {
        if (tracking) finishDrag(e);
        else wasSheetMidFlight = false;
        return;
      }
      // 拖曳中若有第二指／掌緣誤觸，維持原主指追蹤絕不中途清掉 tracking（防懸空凍結與鎖洩漏）
      if (tracking && activeTouchId !== null) return;
      if (e.touches.length !== 1) {
        wasSheetMidFlight = false;
        return;
      }
      const targetEl = e.target;
      // 嚴格限定起點必須在抽屜本體內；地圖區域、≡ 排序把手與「回地圖」鈕 100% 交還各自引擎
      if (n.surface && targetEl && !n.surface.contains(targetEl)) {
        tracking = false;
        wasSheetMidFlight = false;
        return;
      }
      startedInHorizontalZone = false;
      let startedInSegControl = false;
      if (targetEl && typeof targetEl.closest === 'function') {
        if (targetEl.closest(INTERACTIVE_EXCLUDE_SELECTOR)) {
          tracking = false;
          wasSheetMidFlight = false;
          return;
        }
        startedInSegControl = Boolean(targetEl.closest('#mobileExpandedSegmented'));
        startedInHorizontalZone = Boolean(startedInSegControl || targetEl.closest(CAROUSEL_ZONE_SELECTOR));
        dragSlopPx = targetEl.closest(DETAIL_INLINE_CONTROL_SELECTOR) ? 12 : 6;
      } else {
        dragSlopPx = 6;
      }
      callHook('onBeforeSheetDragStart', { phase: 'touchstart', targetEl });
      if (!startedInSegControl) {
        if (spring.isActive() || dockSpring.isActive()) wasSheetMidFlight = true;
        spring.stop();
        dockSpring.stop();
        cancelScrollToTop();
      }
      if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = 0; }
      if (floatSwipeRafId) { cancelAnimationFrame(floatSwipeRafId); floatSwipeRafId = 0; }
      const primaryTouch = e.touches[0];
      tracking = true;
      activeTouchId = primaryTouch.identifier;
      mode = 'undecided';
      movedSheet = false;
      floatHorizSwiping = false;
      startX = primaryTouch.clientX;
      startY = primaryTouch.clientY;
      lastY = startY;
      holdMinY = startY;
      startTs = performance.now();
      lastYTs = startTs;
      cachedMetrics = getDetentMetrics();
      // 空中攔截飛行中抽屜時，以目前實際位置最近錨點為起點，避免誤用舊目標 detent
      startDetent = wasSheetMidFlight ? findNearestDetent(currentY, cachedMetrics) : detent;
      velTracker.reset(startY, lastYTs);
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
      if (isReorderLocked()) {
        if (tracking) finishDrag(e);
        return;
      }
      if (!tracking || !isMobileViewport() || !e.touches) return;
      const touch = findTrackedTouch(e.touches, activeTouchId);
      if (!touch) return;
      const curX = touch.clientX;
      const curY = touch.clientY;
      const dx = curX - startX;
      const dy = curY - startY;
      const stepDy = curY - lastY;
      const now = performance.now();

      if (mode === 'undecided') {
        if (Math.hypot(dx, dy) < dragSlopPx) return;
        // 頂部拉桿熱區（#mobileSheetStickyTop）無橫滑切頁功能，放寬斜角容忍度避免單手弧形下拉誤鎖水平
        const isHorizontalGesture = isHandleZone
          ? (Math.abs(dx) > Math.abs(dy) * 1.6 && Math.abs(dy) < 6)
          : ((startedInHorizontalZone && Math.abs(dx) >= Math.abs(dy)) || Math.abs(dx) > Math.abs(dy));
        if (isHorizontalGesture) {
          mode = 'horizontal';
          // 在浮動操作列（非 #mobileExpandedSegmented 內部滑軌）橫滑時，若抽屜已展開則無縫驅動 清單 ⇄ 詳情 切頁
          if (isFloatHeaderZone && !startedInHorizontalZone && detent !== 'peek') {
            floatHorizSwiping = true;
            const vp = document.getElementById('mobileSwipeViewport');
            if (vp) vp.dataset.swiping = '1';
            paneSpring.stop();
            setMotionBusy('pane-swipe', true);
            floatStartPaneP = clamp01(paneProgress);
            floatSwipeStartTs = Date.now();
            floatCachedSpanW = Math.max(240, cachedViewportW || 360);
            floatHorizVel.reset(curX, now);
            const pList = document.getElementById('mobilePaneList');
            const pDetail = document.getElementById('mobilePaneDetail');
            if (pList) pList.setAttribute('aria-hidden', 'false');
            if (pDetail) pDetail.setAttribute('aria-hidden', 'false');
            if (expandedPane === 'list') {
              savedScrollTop.detail = 0;
              detailSwipeScrollPinY = n.scrollBody && n.scrollBody.scrollTop > 0 ? n.scrollBody.scrollTop : 0;
              callHook('onBeforeSwipeToDetail');
            } else {
              detailSwipeScrollPinY = 0;
            }
          }
          return;
        }
        if (detent === 'full') {
          if (isHandleZone || isFloatHeaderZone) {
            // 抽屜頂部熱區（標題拉桿與操作列）在 FULL 態往下拉一律優先直接拉動抽屜，絕不受內容區 scrollTop > 0 鎖死
            // 同時改用 dy > 0 消除 hypot >= 6 與 dy > 6 幾何死角；若先往上微抖則進 full-top-hold / native-scroll 且反轉可即時接手
            if (dy > 0) {
              enterSheetDrag(curY, now);
            } else if (isHandleZone) {
              mode = 'full-top-hold';
              holdMinY = curY;
            } else {
              mode = 'native-scroll';
            }
          } else {
            // 內容捲動區 FULL 態：上滑放行捲動；頂端（含高 DPR 次像素誤差 <= 1px）明確下拉即接管抽屜
            const atTop = scrollPaneEl.scrollTop <= 1;
            if (atTop && dy > 0) enterSheetDrag(curY, now);
            else mode = 'native-scroll';
          }
        } else if (!scrollPaneEl || detent === 'peek') {
          enterSheetDrag(curY, now);
        } else {
          if (dy < 0) {
            if (!isAtBottom(scrollPaneEl)) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          } else {
            if (scrollPaneEl.scrollTop > 1) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          }
        }
      }

      if (mode === 'horizontal') {
        if (floatHorizSwiping) {
          if (e.cancelable) e.preventDefault();
          floatHorizVel.push(curX, now);
          const vx = floatHorizVel.getVelocity(now);
          const spanW = floatCachedSpanW;
          const rawP = floatStartPaneP - dx / spanW;
          let dampedP = rawP;
          if (rawP < 0) dampedP = applyRubberBand(rawP * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
          else if (rawP > 1) dampedP = 1 + applyRubberBand((rawP - 1) * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
          floatPendingP = dampedP;
          floatPendingVx = vx;
          if (!floatSwipeRafId) {
            floatSwipeRafId = requestAnimationFrame(() => {
              floatSwipeRafId = 0;
              applySwipeProgress(floatPendingP, floatPendingVx, true, 'sync-touch');
            });
          }
        }
        lastY = curY;
        return;
      }
      if (mode === 'full-top-hold') {
        if (e.cancelable) e.preventDefault();
        if (curY < holdMinY) holdMinY = curY;
        // 頂部熱區先微抖上推後再反轉下拉，跨過 4px 立即無縫轉入抽屜拖曳
        if (stepDy > 0 && (curY - holdMinY > 4 || curY - startY > 4)) {
          enterSheetDrag(curY, now);
        } else {
          lastY = curY;
          lastYTs = now;
          return;
        }
      }
      if (mode === 'native-scroll') {
        // 手指壓在懸浮操作列（#mobileSheetFloatHeader）上於 FULL 態上滑時，代轉捲動下方內容區並自然收折操作列
        if (isFloatHeaderZone && detent === 'full' && n.scrollBody) {
          if (e.cancelable) e.preventDefault();
          if (n.scrollBody.scrollTop <= 1 && curY - startY > 6 && stepDy > 0) {
            enterSheetDrag(curY, now);
          } else {
            n.scrollBody.scrollTop = Math.max(0, n.scrollBody.scrollTop - stepDy);
            syncScrollHairline();
            lastY = curY;
            lastYTs = now;
            return;
          }
        } else if (detent === 'full') {
          // 撞底後的殘餘上滑與抖動 stepDy 不得搶成抽屜拖曳；需自觸點起累計明確向下 > 6px 才可在頂端接手
          if (scrollPaneEl && scrollPaneEl.scrollTop <= 1 && curY - startY > 6 && stepDy > 0) {
            enterSheetDrag(curY, now);
          } else {
            lastY = curY;
            lastYTs = now;
            return;
          }
        } else if (scrollPaneEl && scrollPaneEl.scrollTop <= 1 && stepDy > 0) {
          enterSheetDrag(curY, now);
        } else if (detent === 'half' && scrollPaneEl && isAtBottom(scrollPaneEl) && stepDy < 0) {
          enterSheetDrag(curY, now);
        } else {
          lastY = curY;
          lastYTs = now;
          return;
        }
      }

      if (e.cancelable) e.preventDefault();
      velTracker.push(curY, now);
      lastY = curY;
      const rawY = dragStartSheetY + (curY - dragOriginY);
      const m = cachedMetrics || getDetentMetrics();
      // 自 FULL 起拖時上緣為硬邊界（不做向上橡皮筋），避免殘餘上滑逐幀重繪整片毛玻璃抽屜
      if (rawY < m.yFull) pendingY = startDetent === 'full' ? m.yFull : m.yFull + applyRubberBand(rawY - m.yFull, SHEET_PHYSICS.rubberBandK);
      else if (rawY > m.yPeek) pendingY = m.yPeek + applyRubberBand(rawY - m.yPeek, SHEET_PHYSICS.rubberBandK);
      else pendingY = rawY;

      if (!dragRafId) {
        dragRafId = requestAnimationFrame(() => {
          dragRafId = 0;
          renderHighFreqFrame(pendingY, m, false);
        });
      }
    }, { passive: false });

    const finishDrag = (e) => {
      if (!tracking) return;
      const endedTouchId = activeTouchId;
      tracking = false;
      activeTouchId = null;
      const m = cachedMetrics || getDetentMetrics();
      flushFloatSwipe();
      if (dragRafId) {
        cancelAnimationFrame(dragRafId);
        dragRafId = 0;
        // 放手前先 flush 最後一幀座標，防止高速甩動時從舊 currentY 回跳
        if (mode === 'sheet-drag') {
          renderHighFreqFrame(pendingY, m, false);
        }
      }
      // 僅在實際發生抽屜拖曳或水平切頁時才啟動局部 Click Shield，避免無效微滑吞掉緊接而來的「回地圖」或標題列點擊
      if (movedSheet || floatHorizSwiping) {
        armLocalClickShield();
      }
      if (floatHorizSwiping) {
        floatHorizSwiping = false;
        const shouldRecoverSheet = wasSheetMidFlight || Math.abs(currentY - getDetentY(detent, m)) > 2;
        wasSheetMidFlight = false;
        setMotionBusy('pane-swipe', false);
        const endTouch = findTrackedTouch(e && e.changedTouches, endedTouchId)
          || (e && e.changedTouches && e.changedTouches[0])
          || null;
        const endX = endTouch ? endTouch.clientX : startX;
        const dx = endX - startX;
        const spanW = Math.max(240, cachedViewportW || 360);
        const sampledVx = floatHorizVel.getVelocity(performance.now());
        const fallbackVx = dx / Math.max(1, Date.now() - floatSwipeStartTs);
        const velocity = Math.abs(sampledVx) > 0.01 ? sampledVx : fallbackVx;
        let nextPane = expandedPane;
        if (expandedPane === 'list' && (dx < -spanW * 0.22 || velocity < -0.30)) nextPane = 'detail';
        else if (expandedPane === 'detail' && (dx > spanW * 0.22 || velocity > 0.30)) nextPane = 'list';
        const velPPerSec = (-velocity * 1000) / Math.max(120, spanW);
        setExpandedPane(nextPane, false, {
          fromSwipe: true,
          fromUserGesture: true,
          velocityPPerSec: velPPerSec,
          releaseSpeedPxPerMs: Math.abs(velocity)
        });
        if (shouldRecoverSheet) {
          const nearest = findNearestDetent(currentY, m);
          snapToDetent(nearest, 0, { metrics: m, recenterMap: nearest !== 'full', fromUserGesture: false, preservePaneMotion: true });
        }
        mode = 'undecided';
        return;
      }
      if (mode !== 'sheet-drag') {
        mode = 'undecided';
        // 0ms 可中斷契約：空中輕點攔截抽屜彈簧後放手，自動補吸附至最近錨點禁止懸空凍結
        const needsSnap = wasSheetMidFlight || Math.abs(currentY - getDetentY(detent, m)) > 2;
        wasSheetMidFlight = false;
        if (needsSnap) {
          const nearest = findNearestDetent(currentY, m);
          snapToDetent(nearest, 0, { metrics: m, recenterMap: nearest !== 'full', fromUserGesture: false, preservePaneMotion: true });
        }
        return;
      }
      wasSheetMidFlight = false;
      mode = 'undecided';
      setMotionBusy('sheet-drag', false);
      if (n.sheet && n.sheet.classList.contains('is-dragging')) n.sheet.classList.remove('is-dragging');
      if (movedSheet) {
        armSuppressNextClick(160);
      }
      const vy = velTracker.getVelocity(performance.now());
      const target = resolveTargetSheetDetent(currentY, vy, startDetent, m, dragStartSheetY);
      snapToDetent(target, vy, { metrics: m, recenterMap: target !== 'full', fromUserGesture: true });
    };

    el.addEventListener('touchend', (e) => {
      if (!tracking) return;
      // 若主指仍在螢幕上（僅副指／掌緣抬起），繼續維持拖曳不提早結束
      if (activeTouchId !== null && e.touches && findTrackedTouch(e.touches, activeTouchId)) return;
      finishDrag(e);
    }, { passive: true });
    el.addEventListener('touchcancel', finishDrag, { passive: true });
  }

  // 純物理回頂手勢（比照 iOS 狀態列輕點）：全開且已捲動（scrollTop > 10）時輕點標題列空白處（dist < 5px, < 250ms）即 120Hz 平滑回頂
  function bindHandleTapToTop() {
    const n = getNodes();
    if (!n.handle || n.handle.dataset.tapToTopBound === '1') return;
    n.handle.dataset.tapToTopBound = '1';

    let tapX = 0;
    let tapY = 0;
    let tapTs = 0;
    let ignoreTap = false;

    n.handle.addEventListener('pointerdown', (e) => {
      if (!isMobileViewport()) { ignoreTap = true; return; }
      const target = e.target;
      ignoreTap = Boolean(target && typeof target.closest === 'function' && target.closest('#mobileSheetHandleHint'));
      tapX = e.clientX;
      tapY = e.clientY;
      tapTs = performance.now();
    }, { passive: true });

    n.handle.addEventListener('pointerup', (e) => {
      if (ignoreTap || !isMobileViewport()) return;
      const dist = Math.hypot(e.clientX - tapX, e.clientY - tapY);
      const elapsed = performance.now() - tapTs;
      if (dist < 5 && elapsed < 250 && detent !== 'peek' && n.scrollBody && (n.scrollBody.scrollTop > 10 || actionsTucked)) {
        armSuppressNextClick(220);
        // 輕點標題欄：立即吐出操作列並平滑回頂
        setActionsTucked(false);
        smoothScrollToTop();
      }
    }, { passive: true });
  }

  function applyKeyboardInset(insetPx) {
    const next = Math.max(0, Math.round(Number(insetPx) || 0));
    if (next === lastKbInsetPx) return;
    lastKbInsetPx = next;
    const n = getNodes();
    if (!n.scrollBody) return;
    applyMobileScrollBottomPadding(n.scrollBody);
  }

  function syncKeyboardAvoidance(targetInput) {
    const inputEl = targetInput || activeSheetInput;
    if (!inputEl || !inputEl.isConnected || !isMobileViewport()) {
      applyKeyboardInset(0);
      return;
    }
    const n = getNodes();
    if (!n.scrollBody) return;

    const vv = window.visualViewport;
    const layoutH = window.innerHeight || cachedViewportH || 812;
    const visTop = vv ? vv.offsetTop : 0;
    const visBottom = vv ? (vv.offsetTop + vv.height) : layoutH;
    const kbInset = vv ? Math.max(0, Math.round(layoutH - vv.height - vv.offsetTop)) : 0;
    applyKeyboardInset(kbInset);

    const anchorEl = (typeof inputEl.closest === 'function' && inputEl.closest('.rb-comment-form')) || inputEl;
    const bodyRect = n.scrollBody.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const safeBottom = Math.min(bodyRect.bottom, visBottom) - 18;
    const safeTop = Math.max(bodyRect.top, visTop) + 56;
    if (anchorRect.bottom > safeBottom) {
      n.scrollBody.scrollTop += Math.ceil(anchorRect.bottom - safeBottom);
      syncScrollHairline();
    } else if (anchorRect.top < safeTop) {
      n.scrollBody.scrollTop = Math.max(0, n.scrollBody.scrollTop - Math.ceil(safeTop - anchorRect.top));
      syncScrollHairline();
    }
  }

  function bindSheetKeyboardAvoidance() {
    const n = getNodes();
    if (!n.sheet || n.sheet.dataset.kbAvoidBound === '1') return;
    n.sheet.dataset.kbAvoidBound = '1';

    n.sheet.addEventListener('focusin', (e) => {
      const inputEl = e.target && typeof e.target.closest === 'function'
        ? e.target.closest(SHEET_KEYBOARD_INPUT_SELECTOR)
        : null;
      if (!inputEl) return;
      if (kbResetTimer) { clearTimeout(kbResetTimer); kbResetTimer = null; }
      if (kbScrollTimer1) { clearTimeout(kbScrollTimer1); kbScrollTimer1 = null; }
      if (kbScrollTimer2) { clearTimeout(kbScrollTimer2); kbScrollTimer2 = null; }
      activeSheetInput = inputEl;
      if (!isMobileViewport()) return;

      cancelScrollToTop();
      if (detent !== 'full') {
        snapToDetent('full', 0, { recenterMap: false });
      }
      setActionsTucked(true);
      requestAnimationFrame(() => syncKeyboardAvoidance(inputEl));
      kbScrollTimer1 = setTimeout(() => syncKeyboardAvoidance(inputEl), 140);
      kbScrollTimer2 = setTimeout(() => syncKeyboardAvoidance(inputEl), 340);
    });

    n.sheet.addEventListener('focusout', () => {
      if (kbScrollTimer1) { clearTimeout(kbScrollTimer1); kbScrollTimer1 = null; }
      if (kbScrollTimer2) { clearTimeout(kbScrollTimer2); kbScrollTimer2 = null; }
      if (kbResetTimer) clearTimeout(kbResetTimer);
      kbResetTimer = setTimeout(() => {
        kbResetTimer = null;
        const curNodes = getNodes();
        const ae = document.activeElement;
        const stillInside = Boolean(
          ae && curNodes.sheet && curNodes.sheet.contains(ae)
          && typeof ae.matches === 'function' && ae.matches(SHEET_KEYBOARD_INPUT_SELECTOR)
        );
        if (!stillInside) {
          activeSheetInput = null;
          applyKeyboardInset(0);
        }
      }, 140);
    });

    if (window.visualViewport) {
      const handleVvChange = () => {
        if (!activeSheetInput || !isMobileViewport()) return;
        setActionsTucked(true);
        requestAnimationFrame(() => syncKeyboardAvoidance(activeSheetInput));
      };
      window.visualViewport.addEventListener('resize', handleVvChange, { passive: true });
      window.visualViewport.addEventListener('scroll', handleVvChange, { passive: true });
    }
  }

  function handleViewportResize(force) {
    syncCachedViewport();
    const curW = cachedViewportW;
    const curH = cachedViewportH;
    const hasFocusedInput = Boolean(activeSheetInput && activeSheetInput.isConnected && isMobileViewport());
    if (!force && !hasFocusedInput && isMobileViewport() && lastResizeW === curW && Math.abs(curH - lastResizeH) <= 120) {
      return;
    }
    lastResizeW = curW;
    lastResizeH = curH;
    cachedDetailFocusTop = 0;
    syncDetailPortal();
    if (!isMobileViewport()) {
      clearDesktopInlineStyles();
      return;
    }
    refreshMetrics(true);
    snapToDetent(detent, 0, { immediate: true, recenterMap: false });
    if (hasFocusedInput) {
      setActionsTucked(true);
      requestAnimationFrame(() => syncKeyboardAvoidance(activeSheetInput));
    }
  }

  // 三段循環：peek -> half -> full -> half
  function stepDetent() {
    if (detent === 'peek') snapToDetent('half', 0, { fromUserGesture: true });
    else if (detent === 'half') snapToDetent('full', 0, { fromUserGesture: true });
    else snapToDetent('half', 0, { fromUserGesture: true });
  }

  // 冷啟動／彈窗收合後幾何與圖層預熱：快取操作列寬度、三鍵文字寬度與抽屜玻璃圖層，消滅首次展開抽屜時的卡頓
  function warmColdGeometry(options) {
    if (!isMobileViewport()) return;
    const opts = options || {};
    const forceLayerWarm = Boolean(opts.forceLayerWarm);
    const n = getNodes();
    if (n.actionRow) {
      if (n.actionRow.clientWidth > 200) {
        cachedActionRowW = n.actionRow.clientWidth;
      }
    }
    const btn0 = document.getElementById('mobilePrimaryAddSpotBtn');
    const btn1 = document.getElementById('mobileOptimizeRouteBtn');
    const btn2 = document.getElementById('mobilePrimaryNavBtn');
    const lbl0 = btn0 ? btn0.querySelector('.morph-label') : null;
    const lbl1 = btn1 ? btn1.querySelector('.morph-label') : null;
    const lbl2 = btn2 ? btn2.querySelector('.morph-label') : null;
    const w0 = (lbl0 && lbl0.offsetWidth > 8) ? lbl0.offsetWidth : 0;
    const w1 = (lbl1 && lbl1.offsetWidth > 8) ? lbl1.offsetWidth : 0;
    const w2 = (lbl2 && lbl2.offsetWidth > 8) ? lbl2.offsetWidth : 0;
    cachedDockLbls = {
      navText: lbl2 ? lbl2.textContent : '',
      viewportW: cachedViewportW,
      w0: w0 || 54,
      w1: w1 || 54,
      w2: w2 || 78,
      m0: Boolean(w0),
      m1: Boolean(w1),
      m2: Boolean(w2)
    };
    const viewport = document.getElementById('mobileSwipeViewport');
    if (viewport && viewport.clientWidth > 0) {
      cachedSwipeStepPx = Math.max(240, viewport.clientWidth) + SHEET_PHYSICS.paneGutterPx;
    }
    measureSegmentedTravelPx();

    const paneListEl = document.getElementById('mobilePaneList');
    const paneDetailEl = document.getElementById('mobilePaneDetail');
    if (paneListEl && paneListEl.offsetHeight > 0) {
      paneHeights.list = Math.ceil(paneListEl.offsetHeight);
    }
    if (paneDetailEl && paneDetailEl.offsetHeight > 0) {
      paneHeights.detail = Math.ceil(paneDetailEl.offsetHeight);
    }
    syncTrackHeightForPane(expandedPane);

    const focusEl = getDetailFocusAnchor();
    if (n.scrollBody && focusEl) {
      const bodyRect = n.scrollBody.getBoundingClientRect();
      const focusRect = focusEl.getBoundingClientRect();
      if (bodyRect.height > 0 && focusRect.height > 0) {
        const baseTop = detent === 'peek' ? 0 : (savedScrollTop[expandedPane] || 0);
        cachedDetailFocusTop = Math.max(0, Math.round(baseTop + (focusRect.top - bodyRect.top) - 36));
      }
    }

    const shouldWarmLayers = !coldLayersWarmed || (forceLayerWarm && !coldDataLayersWarmed);
    if (shouldWarmLayers && detent === 'peek' && !spring.isActive() && !n.sheet?.classList.contains('is-dragging')) {
      coldLayersWarmed = true;
      if (forceLayerWarm) coldDataLayersWarmed = true;
      if (n.shellBg) {
        n.shellBg.style.visibility = 'visible';
        n.shellBg.style.opacity = '0.001';
      }
      if (n.fullVeil) n.fullVeil.style.opacity = '0.001';
      if (n.scrollBody) n.scrollBody.style.opacity = '0.001';
      if (n.headerFrost) n.headerFrost.style.opacity = '0.001';
      if (n.scrim) n.scrim.style.opacity = '0.001';
      if (n.hint) {
        coldWarmHintActive = true;
        n.hint.style.visibility = 'visible';
        n.hint.style.opacity = '0.001';
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (detent === 'peek' && !spring.isActive() && !n.sheet?.classList.contains('is-dragging')) {
            if (n.shellBg) {
              n.shellBg.style.opacity = '0';
            }
            if (n.fullVeil) n.fullVeil.style.opacity = '0';
            if (n.scrollBody) n.scrollBody.style.opacity = '0.001';
            if (n.headerFrost) n.headerFrost.style.opacity = '0';
            if (n.scrim) n.scrim.style.opacity = '0';
            clearWarmHintInline(n);
          }
        });
      });
    }
  }

  function init() {
    syncCachedViewport();
    lastResizeW = cachedViewportW;
    lastResizeH = cachedViewportH;
    syncDetailPortal();
    bindHorizontalPaneSwipe();
    bindHandleTapToTop();
    bindSheetKeyboardAvoidance();
    const n = getNodes();
    bindVerticalDrag(n.stickyTop || n.handle, null);
    bindVerticalDrag(n.floatHeader, null);
    bindVerticalDrag(n.scrollBody, n.scrollBody);
    if (n.scrollBody) {
      n.scrollBody.addEventListener('scroll', () => {
        if (performance.now() < programmaticScrollUntil) return;
        if (scrollSyncRafId) return;
        scrollSyncRafId = requestAnimationFrame(() => {
          scrollSyncRafId = 0;
          syncScrollHairline();
        });
      }, { passive: true });
      n.scrollBody.addEventListener('wheel', cancelScrollToTop, { passive: true });
    }
    window.addEventListener('resize', () => handleViewportResize(false), { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(() => handleViewportResize(true), 120), { passive: true });

    if (isMobileViewport()) {
      const trackEl = document.getElementById('mobileSwipeTrack');
      if (trackEl) trackEl.setAttribute('data-flow-pane', expandedPane);
      const paneList = document.getElementById('mobilePaneList');
      const paneDetail = document.getElementById('mobilePaneDetail');
      if (paneList) {
        const listInactive = expandedPane !== 'list';
        paneList.setAttribute('aria-hidden', String(listInactive));
      }
      if (paneDetail) {
        const detailInactive = expandedPane !== 'detail';
        paneDetail.setAttribute('aria-hidden', String(detailInactive));
      }
      if (typeof ResizeObserver === 'function' && !paneHeightRo && paneList && paneDetail) {
        paneHeightRo = new ResizeObserver((entries) => {
          if (!isMobileViewport()) return;
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const h = Math.ceil(entry.contentRect.height);
            if (!(h > 0)) continue;
            if (entry.target === paneList) paneHeights.list = h;
            else if (entry.target === paneDetail) paneHeights.detail = h;
          }
          if (!paneSpring.isActive() && !spring.isActive()) {
            syncTrackHeightForPane(expandedPane);
          }
        });
        paneHeightRo.observe(paneList);
        paneHeightRo.observe(paneDetail);
      }
      refreshMetrics(false);
      syncDetentAttrTargets('peek', n);
      snapToDetent('peek', 0, { immediate: true, recenterMap: false });

      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(warmColdGeometry, { timeout: 140 });
      } else {
        setTimeout(warmColdGeometry, 48);
      }
    }
  }

  return {
    init,
    isMobileViewport,
    refreshMetrics,
    warmColdGeometry,
    ensureFocusedInputVisible() {
      syncKeyboardAvoidance(activeSheetInput);
    },
    getDetentMetrics,
    getDetent: () => detent,
    getExpandedPane: () => expandedPane,
    snapToDetent,
    setExpandedPane,
    syncDetailPortal,
    resetScrollTracking() {
      resetTuckTracking();
      syncScrollHairline();
    },
    cycleDetent() {
      if (!isMobileViewport()) return;
      stepDetent();
    },
    handleHeaderClick() {
      if (suppressNextClick) { clearSuppressNextClick(); return; }
      const n = getNodes();
      if (detent !== 'peek' && n.scrollBody && (n.scrollBody.scrollTop > 10 || actionsTucked)) {
        setActionsTucked(false);
        smoothScrollToTop();
        return;
      }
      stepDetent();
    },
    handleTabClick(pane) {
      const next = pane === 'detail' ? 'detail' : 'list';
      if (isMobileViewport() && detent === 'peek') {
        snapToDetent('half', 0, { pane: next, fromUserGesture: true });
        return;
      }
      setExpandedPane(next, false, { fromUserGesture: true });
    },
    handleScrimClick() {
      if (isMobileViewport() && detent === 'full') snapToDetent('half', 0, { fromUserGesture: true });
    }
  };
}
