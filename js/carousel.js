// ============================================================
// 地點詳情：純 GPU 虛擬無限環形軌道（js/carousel.js — 邊緣放大進場重寫版）
// 1. 固定 5 槽絕對定位（offset ∈ [-2, +2]），每幀僅寫入 transform 與 opacity（零重排）
// 2. 連續邊緣縮放浮現插值（|d| = 0 / 1 / 2 的 scale、opacity、z-index 規格見 renderFrame）
// 3. 效能隔離：滑動與彈簧運行期間絕不重繪詳情 DOM 或平移地圖，鎖定目標才回調
// ============================================================

import {
  SNAPPY_SPRING,
  createSpringDriver,
  createVelocityTracker,
  applyRubberBand,
  projectMomentum,
  triggerHaptic,
  setMotionBusy,
  prefersReducedMotion
} from './physics.js';

function mod(n, m) {
  return ((n % m) + m) % m;
}

const PURE_TW_AREA_RE = /^(?:台灣|臺灣)?(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)[市縣]?(?:[\u4e00-\u9fff]{1,3}[區鄉鎮市])?$/;

function smartShortSpotName(rawName) {
  const full = String(rawName || '').trim();
  if (!full) return '未命名地點';
  const parts = full.split(/[|｜]/);
  if (parts.length > 1) {
    const head = parts[0].trim();
    if (head.length >= 4 && !PURE_TW_AREA_RE.test(head)) {
      return head;
    }
  }
  return full;
}

// 輪播膠囊專用短名：剝除 Google SEO 副標（- ｜ | （ ( 之後的冗長補充），例：
// `Là JIA BONG 来呷弁 LAB - 審計新村餐廳・咖啡` → `Là JIA BONG 来呷弁 LAB`；詳情內文與地址區仍保留完整名稱
function carouselShortName(rawName) {
  const base = smartShortSpotName(rawName);
  const head = base.split(/\s+[-–—]\s*|\s*[-–—]\s+|[｜|（(]/)[0].trim();
  return head.length >= 2 ? head : base;
}

function shortestCircularDelta(fromIdx, targetModIdx, total) {
  if (total <= 1) return 0;
  const curMod = mod(Math.round(fromIdx), total);
  let diff = targetModIdx - curMod;
  if (diff > total / 2) diff -= total;
  if (diff < -total / 2) diff += total;
  return Math.round(fromIdx) + diff - fromIdx;
}

export function createVirtualRingCarousel(options) {
  const opts = options || {};
  const wrapEl = document.getElementById(opts.wrapId || 'detailSpotRailWrap');
  const stageEl = document.getElementById(opts.stageId || 'detailSpotRail');
  const onSelectSpot = typeof opts.onSelectSpot === 'function' ? opts.onSelectSpot : () => {};
  const onCruiseChange = typeof opts.onCruiseChange === 'function' ? opts.onCruiseChange : () => {};
  const onTapActive = typeof opts.onTapActive === 'function' ? opts.onTapActive : () => {};
  const onDragProgress = typeof opts.onDragProgress === 'function' ? opts.onDragProgress : () => {};

  const SLOT_OFFSETS = [-2, -1, 0, 1, 2];
  const slotNodes = [];
  let items = [];
  let activeId = null;
  let virtualIndex = 0;
  let cachedSlotWidth = 196;
  let hasMeasuredRealWidth = false;
  let lastSyncKey = '';
  let isCruising = false;
  let dragRafId = 0;
  let pointerActive = false;
  let axisLock = null;
  let startX = 0;
  let startY = 0;
  let lastDx = 0;
  let startVirtualIdx = 0;
  let suppressClick = false;
  let pendingCommitSpotId = null;
  let pendingCommitDir = 0;
  let lastTapStepTs = 0;
  let rapidTapStreak = 0;

  const velocityTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
  const spring = createSpringDriver({
    stiffness: SNAPPY_SPRING.stiffness,
    damping: 40,
    mass: 1,
    maxVelocityPxPerSec: 22,
    settlePosEps: 0.002,
    settleVelEps: 0.02,
    tailDownshiftVelPxPerSec: 0.55,
    motionToken: 'carousel-spring'
  });

  function setCruising(next) {
    const flag = Boolean(next);
    if (isCruising === flag) return;
    isCruising = flag;
    onCruiseChange(flag);
  }

  function computeFormulaSlotWidth() {
    const cardW = Math.min(244, Math.max(204, Math.round((window.innerWidth || 390) * 0.60)));
    return Math.round(cardW * 0.80);
  }

  function refreshMetrics(force = false) {
    if (!stageEl) return false;
    const prevW = cachedSlotWidth;
    if (!force && hasMeasuredRealWidth && cachedSlotWidth > 60) return false;
    const measuredW = (force || cachedSlotWidth <= 60) ? (slotNodes[0]?.el?.offsetWidth || 0) : 0;
    if (measuredW > 60) {
      hasMeasuredRealWidth = true;
    }
    const cardW = measuredW > 60
      ? measuredW
      : Math.min(244, Math.max(204, Math.round((window.innerWidth || 390) * 0.60)));
    cachedSlotWidth = Math.round(cardW * 0.80);
    return cachedSlotWidth !== prevW;
  }

  function ensureSlotPool() {
    if (!stageEl || slotNodes.length === SLOT_OFFSETS.length) return;
    stageEl.replaceChildren();
    SLOT_OFFSETS.forEach((slotOffset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'detail-carousel-card';
      btn.dataset.slotOffset = String(slotOffset);

      const haloSpan = document.createElement('span');
      haloSpan.className = 'detail-carousel-halo';
      haloSpan.setAttribute('aria-hidden', 'true');
      const numSpan = document.createElement('span');
      numSpan.className = 'detail-carousel-num';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'detail-carousel-name';

      btn.appendChild(haloSpan);
      btn.appendChild(numSpan);
      btn.appendChild(nameSpan);
      btn.addEventListener('click', () => handleSlotClick(btn));

      stageEl.appendChild(btn);
      slotNodes.push({
        el: btn,
        haloSpan,
        numSpan,
        nameSpan,
        slotOffset,
        lastSlotOffset: slotOffset,
        lastSpotKey: '',
        lastBadgeKind: '',
        lastActive: null,
        lastZIndex: '',
        lastVis: '',
        lastPe: '',
        lastAriaHidden: '',
        lastHaloOp: ''
      });
    });
  }

  function renderFrame() {
    if (!wrapEl || !stageEl) return;
    const count = items.length;
    if (count === 0) {
      wrapEl.classList.add('is-empty');
      wrapEl.classList.remove('is-single');
      return;
    }

    wrapEl.classList.remove('is-empty');
    wrapEl.classList.toggle('is-single', count === 1);
    ensureSlotPool();

    const baseInt = Math.round(virtualIndex);
    const frac = virtualIndex - baseInt;

    const poolLen = slotNodes.length;
    for (let s = 0; s < SLOT_OFFSETS.length; s++) {
      const off = SLOT_OFFSETS[s];
      const virtualSlot = baseInt + off;
      const slot = slotNodes[mod(virtualSlot, poolLen)];
      slot.slotOffset = off;
      if (slot.lastSlotOffset !== off) {
        slot.lastSlotOffset = off;
        slot.el.dataset.slotOffset = String(off);
      }
      if (count === 1 && off !== 0) {
        if (slot.lastVis !== 'hidden') {
          slot.lastVis = 'hidden';
          slot.el.style.visibility = 'hidden';
        }
        if (slot.lastPe !== 'none') {
          slot.lastPe = 'none';
          slot.el.style.pointerEvents = 'none';
        }
        if (slot.lastAriaHidden !== 'true') {
          slot.lastAriaHidden = 'true';
          slot.el.setAttribute('aria-hidden', 'true');
        }
        continue;
      }

      const itemIdx = mod(virtualSlot, count);
      const item = items[itemIdx];
      const d = off - frac;
      const absD = Math.abs(d);

      if (absD >= 2.08 || !item) {
        if (slot.lastVis !== 'hidden') {
          slot.lastVis = 'hidden';
          slot.el.style.visibility = 'hidden';
        }
        slot.el.style.opacity = '0';
        if (slot.lastPe !== 'none') {
          slot.lastPe = 'none';
          slot.el.style.pointerEvents = 'none';
        }
        if (slot.lastAriaHidden !== 'true') {
          slot.lastAriaHidden = 'true';
          slot.el.setAttribute('aria-hidden', 'true');
        }
        continue;
      }

      const spotKey = `${item.id}|${item.badge}|${item.name}|${item.isIncluded ? 1 : 0}`;
      if (slot.lastSpotKey !== spotKey) {
        slot.lastSpotKey = spotKey;
        const nextBadgeKind = item.isIncluded ? 'included' : 'candidate';
        if (slot.numSpan.textContent !== item.badge) slot.numSpan.textContent = item.badge;
        if (slot.lastBadgeKind !== nextBadgeKind) {
          slot.lastBadgeKind = nextBadgeKind;
          slot.numSpan.setAttribute('data-badge-kind', nextBadgeKind);
          slot.el.setAttribute('data-badge-kind', nextBadgeKind);
        }
        if (slot.nameSpan.textContent !== item.name) slot.nameSpan.textContent = item.name;
        slot.el.title = `${item.badge} ${item.name}`;
        slot.el.setAttribute('data-spot-id', item.id);
        slot.el.setAttribute('data-spot-index', String(itemIdx));
      }

      // V127 Z 軸立體層次插值：中央 Liquid Glass 浮島絕對主角 (1.00 / 1.00) ↔ 左右鄰居微收退景但維持可辨輪廓 (0.88 / 0.56)
      let scale;
      let opacity;
      let zIndex;
      let heroP = 0;
      if (absD <= 1) {
        scale = 1 - 0.12 * absD;
        opacity = 1 - 0.44 * absD;
        zIndex = absD < 0.42 ? 4 : 2;
        const rawHero = Math.max(0, Math.min(1, 1 - absD / 0.85));
        heroP = rawHero * rawHero * (3 - 2 * rawHero);
      } else {
        const t = Math.min(1, absD - 1);
        scale = 0.88 - 0.08 * t;
        opacity = Math.max(0, 0.56 * (1 - t));
        zIndex = 1;
        heroP = 0;
      }

      const xPx = d * cachedSlotWidth;
      const isCenterHero = absD < 0.42;
      const nextZ = String(zIndex);
      const nextPe = opacity > 0.18 ? 'auto' : 'none';
      const nextAriaHidden = opacity < 0.03 ? 'true' : 'false';
      const nextHaloOp = heroP.toFixed(3);

      if (slot.lastActive !== isCenterHero) {
        slot.lastActive = isCenterHero;
        slot.el.classList.toggle('is-active', isCenterHero);
        slot.el.setAttribute('aria-selected', isCenterHero ? 'true' : 'false');
      }
      if (slot.lastAriaHidden !== nextAriaHidden) {
        slot.lastAriaHidden = nextAriaHidden;
        slot.el.setAttribute('aria-hidden', nextAriaHidden);
      }
      if (slot.lastVis !== 'visible') {
        slot.lastVis = 'visible';
        slot.el.style.visibility = 'visible';
      }
      if (slot.lastPe !== nextPe) {
        slot.lastPe = nextPe;
        slot.el.style.pointerEvents = nextPe;
      }
      if (slot.lastZIndex !== nextZ) {
        slot.lastZIndex = nextZ;
        slot.el.style.zIndex = nextZ;
      }
      if (slot.lastHaloOp !== nextHaloOp) {
        slot.lastHaloOp = nextHaloOp;
        slot.haloSpan.style.opacity = nextHaloOp;
      }
      slot.el.style.transform = `translate3d(calc(-50% + ${xPx.toFixed(2)}px), -50%, 0) scale(${scale.toFixed(4)})`;
      slot.el.style.opacity = opacity.toFixed(3);
    }
  }

  let lastCommittedSpotId = null;

  function commitSpotOnSettle(spotId, dir, fireFallbackHaptic, speedFactor) {
    if (!spotId || spotId === lastCommittedSpotId) return;
    lastCommittedSpotId = spotId;
    activeId = spotId;
    if (fireFallbackHaptic) {
      triggerHaptic('selection', { syncGesture: false });
    }
    onSelectSpot(spotId, dir, Number(speedFactor) || 0);
  }

  function animateToVirtualIndex(targetIdx, velocitySlotsPerSec, emitDirection, fromSyncGesture, explicitSpeedFactor) {
    const count = items.length;
    if (count === 0) return;

    const snappedTarget = Math.round(targetIdx);
    const targetItem = items[mod(snappedTarget, count)];
    const dir = emitDirection || (snappedTarget > virtualIndex ? 1 : (snappedTarget < virtualIndex ? -1 : 0));
    const willSwitchSpot = Boolean(targetItem && targetItem.id !== lastCommittedSpotId);
    const speedFactor = typeof explicitSpeedFactor === 'number'
      ? Math.max(0, Math.min(1, explicitSpeedFactor))
      : Math.min(1, Math.abs(Number(velocitySlotsPerSec) || 0) / 6.5);

    if (willSwitchSpot) {
      pendingCommitSpotId = targetItem.id;
      pendingCommitDir = dir;
      // 同步使用者手勢內即刻觸發 tick 震動（確保 iPhone 15 Pro Safari Taptic 絕不遭非同步攔截）
      if (fromSyncGesture) {
        triggerHaptic('selection', { syncGesture: true });
      }
      // Batch 7/8：目標站點確立當下即與輪播同幀連動詳情資訊卡（隨手速加速，支援 0ms 中斷）
      onDragProgress(0, 0, false);
      commitSpotOnSettle(targetItem.id, dir, !fromSyncGesture, speedFactor);
    }

    if (prefersReducedMotion()) {
      spring.stop();
      virtualIndex = mod(snappedTarget, count);
      pendingCommitSpotId = null;
      pendingCommitDir = 0;
      setCruising(false);
      renderFrame();
      onDragProgress(0, 0, false);
      if (willSwitchSpot) {
        commitSpotOnSettle(targetItem.id, dir, !fromSyncGesture);
      }
      return;
    }

    const fromVal = virtualIndex;
    const totalDelta = snappedTarget - fromVal;

    spring.start({
      from: fromVal,
      to: snappedTarget,
      velocity: velocitySlotsPerSec || 0,
      onHighFreq: (val) => {
        virtualIndex = val;
        renderFrame();
        if (!willSwitchSpot && Math.abs(totalDelta) > 0.001) {
          const dxBack = (val - snappedTarget) * cachedSlotWidth * -1;
          const progBack = Math.min(1, Math.abs(dxBack) / Math.max(80, cachedSlotWidth * 0.55));
          onDragProgress(dxBack, progBack, true);
        }
      },
      onSettle: () => {
        virtualIndex = mod(snappedTarget, count);
        const committedId = pendingCommitSpotId;
        const committedDir = pendingCommitDir;
        pendingCommitSpotId = null;
        pendingCommitDir = 0;
        setCruising(false);
        renderFrame();
        onDragProgress(0, 0, false);
        // 效能隔離：滑動與彈簧運行期間絕不重繪下方詳情 DOM 或移動地圖，定格後才原地修補更新
        if (willSwitchSpot && committedId) {
          commitSpotOnSettle(committedId, committedDir, !fromSyncGesture);
        }
      }
    });
  }

  function handleSlotClick(btn) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (items.length === 0) return;
    const slotOffset = Number(btn.dataset.slotOffset) || 0;
    if (items.length === 1 || slotOffset === 0) {
      if (activeId) onTapActive(activeId);
      animateToVirtualIndex(Math.round(virtualIndex), 0, 0, true);
      return;
    }
    const step = slotOffset > 0 ? 1 : -1;
    const now = performance.now();
    rapidTapStreak = (now - lastTapStepTs) < 280 ? Math.min(3, rapidTapStreak + 1) : 0;
    lastTapStepTs = now;
    const tapVel = step * (rapidTapStreak * 2.4);
    const tapSpeedFactor = Math.min(1, rapidTapStreak * 0.34);
    animateToVirtualIndex(Math.round(virtualIndex) + step, tapVel, step, true, tapSpeedFactor);
  }

  function bindGestures() {
    if (!stageEl || stageEl.dataset.carouselBound === '1') return;
    stageEl.dataset.carouselBound = '1';

    let wasMidFlight = false;

    const onStart = (clientX, clientY) => {
      if (items.length === 0) return;
      // 0ms 可打斷物理：手指觸碰瞬間立刻煞停飛行中彈簧並無縫鎖定當前座標
      if (spring.isActive()) wasMidFlight = true;
      spring.stop();
      if (dragRafId) {
        cancelAnimationFrame(dragRafId);
        dragRafId = 0;
        renderFrame();
      }
      pointerActive = true;
      axisLock = null;
      startX = clientX;
      startY = clientY;
      lastDx = 0;
      startVirtualIdx = virtualIndex;
      velocityTracker.reset(clientX);
    };

    const onMove = (clientX, clientY, e) => {
      if (!pointerActive || items.length === 0) return;
      const dx = clientX - startX;
      const dy = clientY - startY;

      if (!axisLock) {
        if (Math.hypot(dx, dy) < 6) return;
        if (Math.abs(dx) >= Math.abs(dy)) {
          axisLock = 'horizontal';
          setMotionBusy('carousel-drag', true);
          setCruising(true);
        } else {
          axisLock = 'vertical';
          pointerActive = false;
          return;
        }
      }
      if (axisLock !== 'horizontal') return;
      if (e && e.cancelable) e.preventDefault();

      lastDx = dx;
      velocityTracker.push(clientX);
      const slotW = Math.max(120, cachedSlotWidth);
      if (items.length === 1) {
        // 單站邊界：對數橡皮筋阻尼回彈（不改動原生垂直捲動）
        virtualIndex = startVirtualIdx - applyRubberBand(dx * 0.45, 0.0045) / slotW;
      } else {
        virtualIndex = startVirtualIdx - dx / slotW;
      }

      if (!dragRafId) {
        dragRafId = requestAnimationFrame(() => {
          dragRafId = 0;
          renderFrame();
          // Batch 7：橫滑過切換閾值當下即刻同幀連動詳情資訊卡
          if (items.length > 1) {
            const crossedIdx = mod(Math.round(virtualIndex), items.length);
            const crossedItem = items[crossedIdx];
            if (crossedItem && crossedItem.id !== lastCommittedSpotId) {
              const dragDir = lastDx < 0 ? 1 : -1;
              const dragSf = Math.min(1, Math.abs(velocityTracker.getVelocity()) / 1.4);
              onDragProgress(0, 0, false);
              commitSpotOnSettle(crossedItem.id, dragDir, false, dragSf);
              triggerHaptic('selection', { syncGesture: true });
              return;
            }
          }
          const dragProg = Math.min(1, Math.abs(lastDx) / Math.max(80, cachedSlotWidth * 0.5));
          onDragProgress(lastDx, dragProg, true);
        });
      }
    };

    const onEnd = () => {
      if (!pointerActive) return;
      pointerActive = false;
      if (dragRafId) {
        cancelAnimationFrame(dragRafId);
        dragRafId = 0;
        renderFrame();
      }
      setMotionBusy('carousel-drag', false);
      if (axisLock !== 'horizontal') {
        axisLock = null;
        // 0ms 可中斷契約：空中輕點或改縱捲時補吸附回最近站點，禁止停在半路小數座標
        const needsSettle = wasMidFlight || Math.abs(virtualIndex - Math.round(virtualIndex)) > 0.01;
        wasMidFlight = false;
        if (needsSettle && items.length > 0) {
          animateToVirtualIndex(Math.round(virtualIndex), 0, 0, false);
        }
        return;
      }
      wasMidFlight = false;
      axisLock = null;
      suppressClick = Math.abs(lastDx) > 8;
      setTimeout(() => { suppressClick = false; }, 120);

      if (items.length === 1) {
        animateToVirtualIndex(0, 0, 0, true);
        return;
      }

      const vxPxPerMs = velocityTracker.getVelocity();
      const slotW = Math.max(120, cachedSlotWidth);
      // Apple 指數衰減動量投射（d = 0.9935）：輕撥切 1 站、重甩自然滑過 2～3 站
      const projectedDeltaPx = projectMomentum(vxPxPerMs * 1000, 0.9935);
      const projectedIdx = virtualIndex - projectedDeltaPx / slotW;
      const baseStart = Math.round(startVirtualIdx);
      let targetIdx = Math.round(projectedIdx);

      // 輕輕短撥（位移 >= 26px 或初速 >= 0.28）保證至少切 1 站，避免短撥回彈
      if (targetIdx === baseStart && (Math.abs(lastDx) >= 26 || Math.abs(vxPxPerMs) >= 0.28)) {
        const nudgeDir = (lastDx < 0 || (Math.abs(lastDx) < 8 && vxPxPerMs < 0)) ? 1 : -1;
        targetIdx = baseStart + nudgeDir;
      }
      // 單次快甩最多跨 3 站，維持空間方向感
      const maxJump = Math.min(3, Math.max(1, items.length - 1));
      targetIdx = Math.max(baseStart - maxJump, Math.min(baseStart + maxJump, targetIdx));
      const dir = targetIdx > baseStart ? 1 : (targetIdx < baseStart ? -1 : 0);

      const velSlotsPerSec = -(vxPxPerMs * 1000) / slotW;
      animateToVirtualIndex(targetIdx, velSlotsPerSec, dir, true);
    };

    let pointerStoppedSpring = false;
    stageEl.addEventListener('pointerdown', () => {
      // 桌機與觸控皆保障 0ms 打斷飛行中的彈簧
      if (spring.isActive()) {
        wasMidFlight = true;
        pointerStoppedSpring = true;
      }
      spring.stop();
    }, { passive: true });

    const snapBackIfPointerOnly = () => {
      if (!pointerStoppedSpring) return;
      pointerStoppedSpring = false;
      if (pointerActive || items.length === 0) return;
      if (wasMidFlight || Math.abs(virtualIndex - Math.round(virtualIndex)) > 0.01) {
        wasMidFlight = false;
        animateToVirtualIndex(Math.round(virtualIndex), 0, 0, false);
      }
    };
    stageEl.addEventListener('pointerup', snapBackIfPointerOnly, { passive: true });
    stageEl.addEventListener('pointercancel', snapBackIfPointerOnly, { passive: true });

    stageEl.addEventListener('touchstart', (e) => {
      pointerStoppedSpring = false;
      if (!e.touches || e.touches.length !== 1) return;
      onStart(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });

    stageEl.addEventListener('touchmove', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      onMove(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });

    stageEl.addEventListener('touchend', onEnd, { passive: true });
    stageEl.addEventListener('touchcancel', onEnd, { passive: true });

    let wheelLockTimer = null;
    stageEl.addEventListener('wheel', (e) => {
      if (items.length <= 1) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 8) return;
      e.preventDefault();
      if (wheelLockTimer) return;
      const step = delta > 0 ? 1 : -1;
      animateToVirtualIndex(Math.round(virtualIndex) + step, 0, step, true);
      wheelLockTimer = setTimeout(() => { wheelLockTimer = null; }, 220);
    }, { passive: false });
  }

  function sync(orderedSpots, selectedId, animate) {
    bindGestures();
    const nextSyncKey = `${(orderedSpots || []).map((s) => `${s.id}:${s.checked ? 1 : 0}:${s.name || ''}`).join('|')}||${selectedId || ''}`;
    if (
      !animate &&
      !pendingCommitSpotId &&
      !spring.isActive() &&
      cachedSlotWidth > 60 &&
      slotNodes.length === SLOT_OFFSETS.length &&
      lastSyncKey === nextSyncKey
    ) {
      return;
    }
    lastSyncKey = nextSyncKey;
    if ((orderedSpots || []).length > 0) ensureSlotPool();
    if (cachedSlotWidth <= 60) {
      cachedSlotWidth = computeFormulaSlotWidth();
    }

    let incCounter = 0;
    const nextItems = (orderedSpots || []).map((s) => ({
      id: s.id,
      name: carouselShortName(s.name || '未命名地點'),
      isIncluded: Boolean(s.checked),
      badge: s.checked ? `#${++incCounter}` : '候選'
    }));

    const prevCount = items.length;
    items = nextItems;

    if (items.length === 0) {
      spring.stop();
      activeId = null;
      pendingCommitSpotId = null;
      virtualIndex = 0;
      setCruising(false);
      renderFrame();
      return;
    }

    // 若使用者剛觸發翻牌或滑動（彈簧飛行尚未落定），避免背景非同步 renderAll() 誤把目標重置回舊站點
    const effectiveSelectedId = pendingCommitSpotId && items.some((x) => x.id === pendingCommitSpotId)
      ? pendingCommitSpotId
      : selectedId;
    const targetModIdx = Math.max(0, items.findIndex((x) => x.id === effectiveSelectedId));
    const targetItem = items[targetModIdx];
    const spotChanged = activeId !== null && activeId !== targetItem.id;
    activeId = targetItem.id;
    if (!pendingCommitSpotId) {
      lastCommittedSpotId = targetItem.id;
    }

    if (pendingCommitSpotId && targetItem.id === pendingCommitSpotId) {
      renderFrame();
      return;
    }

    if (items.length === 1 || !animate || prevCount === 0 || !spotChanged) {
      spring.stop();
      virtualIndex = targetModIdx;
      renderFrame();
      return;
    }

    const delta = shortestCircularDelta(virtualIndex, targetModIdx, items.length);
    const targetIdx = virtualIndex + delta;
    if (Math.abs(delta) < 0.01) {
      virtualIndex = targetModIdx;
      renderFrame();
      return;
    }

    spring.start({
      from: virtualIndex,
      to: targetIdx,
      velocity: 0,
      onHighFreq: (val) => {
        virtualIndex = val;
        renderFrame();
      },
      onSettle: () => {
        virtualIndex = targetModIdx;
        renderFrame();
      }
    });
  }

  window.addEventListener('resize', () => {
    hasMeasuredRealWidth = false;
    lastSyncKey = '';
    refreshMetrics(true);
    renderFrame();
  }, { passive: true });

  return {
    sync,
    refreshMetrics
  };
}
