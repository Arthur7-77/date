// ============================================================
// Web VRR（自適應可變更新率）物理核心、解析解彈簧、WAAPI 與 FLIP 模組
// 哲學：硬體整數分頻（120Hz -> 60Hz -> 0fps），絕不使用非整數分頻抖動
// ============================================================

const vrrState = {
  detectedHz: 60,
  isHighRefresh: false,
  probeComplete: false,
  probeSamples: [],
  thermalLock60: false,
  consecutiveHeavyFrames: 0,
  cooldownTimer: null
};

// 全域動畫忙碌仲裁器（供 Firebase 遠端回呼延後套用，杜絕動畫中途搶幀）
const activeMotionTokens = new Set();
const idleListeners = new Set();
const activeSpringStops = new Set();
const visibilityListeners = new Set();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const hidden = Boolean(document.hidden);
    if (hidden) {
      Array.from(activeSpringStops).forEach((stopFn) => {
        try { stopFn(); } catch (_) {}
      });
    }
    visibilityListeners.forEach((fn) => {
      try { fn(hidden); } catch (_) {}
    });
  });
}

export function onVisibilityChange(callback) {
  if (typeof callback !== 'function') return () => {};
  visibilityListeners.add(callback);
  return () => visibilityListeners.delete(callback);
}

export function setMotionBusy(token, busy) {
  if (!token) return;
  if (busy) {
    activeMotionTokens.add(token);
  } else {
    activeMotionTokens.delete(token);
    if (activeMotionTokens.size === 0 && idleListeners.size > 0) {
      const callbacks = Array.from(idleListeners);
      callbacks.forEach((fn) => {
        try { fn(); } catch {}
      });
    }
  }
}

export function isMotionBusy() {
  return activeMotionTokens.size > 0;
}

export function onMotionIdle(callback) {
  if (typeof callback !== 'function') return () => {};
  idleListeners.add(callback);
  return () => idleListeners.delete(callback);
}

// 全域排序手勢互斥鎖（isReordering）：站點把手抓起期間，凍結抽屜三段垂直拖拉、左右切頁，並鎖隱 Round 3A 頂部浮動操作群組
let reorderLocked = false;

export function setReorderLock(locked) {
  const next = Boolean(locked);
  if (reorderLocked === next) return;
  reorderLocked = next;
}

export function isReorderLocked() {
  return reorderLocked;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// 以 dt 樣本中位數判定高刷（< 11ms 視為 120Hz）
function applyMedianDt(dts) {
  const sorted = [...dts].sort((a, b) => a - b);
  const medianDt = sorted[Math.floor(sorted.length / 2)];
  vrrState.isHighRefresh = medianDt < 11;
  vrrState.detectedHz = vrrState.isHighRefresh ? 120 : 60;
}

// 啟動期一次性螢幕更新率偵測（僅跑 8 幀立即休眠回 0fps）
export function probeDisplayRefreshRate() {
  if (vrrState.probeComplete || typeof requestAnimationFrame !== 'function') return;
  let lastTs = 0;
  let count = 0;
  const dts = [];

  function sample(now) {
    if (lastTs > 0) {
      const dt = now - lastTs;
      if (dt > 3 && dt < 40) dts.push(dt);
    }
    lastTs = now;
    count++;
    if (count < 9) {
      requestAnimationFrame(sample);
      return;
    }
    vrrState.probeComplete = true;
    if (dts.length >= 3) applyMedianDt(dts);
  }
  requestAnimationFrame(sample);
}

function scheduleThermalRecovery() {
  if (vrrState.cooldownTimer) clearTimeout(vrrState.cooldownTimer);
  vrrState.cooldownTimer = setTimeout(() => {
    vrrState.cooldownTimer = null;
    if (!isMotionBusy()) {
      vrrState.thermalLock60 = false;
      vrrState.consecutiveHeavyFrames = 0;
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.classList.remove('vrr-eco-60');
      }
    }
  }, 8000);
}

function recordVrrFrameMetrics(dtMs, workMs) {
  if (!vrrState.probeComplete && dtMs > 3 && dtMs < 40) {
    vrrState.probeSamples.push(dtMs);
    if (vrrState.probeSamples.length >= 6) {
      applyMedianDt(vrrState.probeSamples);
      vrrState.probeComplete = true;
    }
  }

  if (!vrrState.isHighRefresh) return;

  // 120Hz 過載／發熱保護：連續 4 幀出現掉幀風險（dt > 11.5ms 或主執行緒運算 > 6ms），鎖定等距 60fps（stride = 2）
  const isHeavy = dtMs > 11.5 || workMs > 6.0;
  if (isHeavy) {
    vrrState.consecutiveHeavyFrames++;
    if (vrrState.consecutiveHeavyFrames >= 4 && !vrrState.thermalLock60) {
      vrrState.thermalLock60 = true;
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.classList.add('vrr-eco-60');
      }
    }
    scheduleThermalRecovery();
  } else {
    vrrState.consecutiveHeavyFrames = Math.max(0, vrrState.consecutiveHeavyFrames - 1);
  }
}

export const HEAVY_SPRING = Object.freeze({
  stiffness: 220,
  damping: 24,
  mass: 1
});

export const SNAPPY_SPRING = Object.freeze({
  stiffness: 420,
  damping: 34,
  mass: 1
});

/**
 * 雙軌低頻節流器（60Hz 穩定軌）：高刷螢幕採 1/2 整數分頻（stride = 2）＋最小間隔 >= 16.6ms，
 * 專責背景景深、頂欄預模糊透明度與 --drawer-p 按鈕變形
 */
export function createLowFreqThrottle(callback, options) {
  const opts = options || {};
  const minIntervalMs = Number(opts.minIntervalMs) || 16.6;
  const minDelta = Number(opts.minDelta) || 0.002;
  let lastInvokeTs = 0;
  let lastP = -1;
  let tick = 0;

  return {
    emit(rawP, force) {
      const p = rawP < 0 ? 0 : rawP > 1 ? 1 : rawP;
      const now = performance.now();
      tick++;
      if (!force) {
        if (lastP >= 1 && p >= 1) return false;
        if (lastP <= 0 && p <= 0) return false;
        if (Math.abs(p - lastP) < minDelta) return false;
        // 高刷螢幕（120Hz）強制 1/2 整數分頻，避免非整數節奏微抖
        if (vrrState.isHighRefresh && (tick % 2 === 1) && (now - lastInvokeTs < 24)) return false;
        if (now - lastInvokeTs < minIntervalMs) return false;
      }
      lastP = p;
      lastInvokeTs = now;
      callback(p);
      return true;
    },
    reset() {
      lastP = -1;
      lastInvokeTs = 0;
      tick = 0;
    }
  };
}

/**
 * 對數橡皮筋邊界阻尼公式：d' = d / (1 + k * |d|)
 * 僅供 JS 自主控制邊界（抽屜頂底限、左右切頁邊界、輪播單站邊界）使用；
 * 嚴禁攔截原生垂直捲動（保留 iOS Safari WebKit 原生橡皮筋回彈，嚴禁卡片 scaleY 壓扁）。
 */
export function applyRubberBand(overshoot, k = 0.0045) {
  const d = Number(overshoot) || 0;
  if (d === 0) return 0;
  const coeff = typeof k === 'number' && k > 0 ? k : 0.0045;
  return d / (1 + coeff * Math.abs(d));
}

/**
 * 多幀加權速度追蹤器（保留最近 4 個觸控樣本，過濾超過 50ms 之過期點，加權平均去噪）
 * 支援 1D（reset / push / getVelocity）與 2D（resetXY / pushXY / getVelocityXY），回傳單位 px/ms。
 */
export function createVelocityTracker(options) {
  const opts = options || {};
  const maxSamples = Math.max(2, Number(opts.maxSamples) || 4);
  const maxAgeMs = Math.max(20, Number(opts.maxAgeMs) || 50);
  const tailIgnoreMs = Number(opts.tailIgnoreMs) || 12;
  let samples = [];
  let lastMoveTime = 0;

  function prune(now) {
    const cutoff = now - maxAgeMs;
    while (samples.length > maxSamples) {
      samples.shift();
    }
    while (samples.length > 1 && samples[0].t < cutoff) {
      samples.shift();
    }
  }

  function computeWeightedVelocity(axisKey, now) {
    const ts = typeof now === 'number' ? now : performance.now();
    if (lastMoveTime > 0 && ts - lastMoveTime > maxAgeMs) return 0;
    const valid = samples.filter((s) => (ts - s.t) <= maxAgeMs);
    if (valid.length < 2) return 0;

    // 過濾離手瞬間極微小靜止尾點，防止手指抬起接觸面縮小導致速度歸零
    let endIdx = valid.length - 1;
    while (
      endIdx >= 2 &&
      (ts - valid[endIdx].t) < tailIgnoreMs &&
      Math.abs(valid[endIdx][axisKey] - valid[endIdx - 1][axisKey]) < 1.2
    ) {
      endIdx--;
    }

    let weightedSum = 0;
    let totalWeight = 0;
    for (let i = 1; i <= endIdx; i++) {
      const dt = valid[i].t - valid[i - 1].t;
      if (dt <= 0.5) continue;
      const segV = (valid[i][axisKey] - valid[i - 1][axisKey]) / dt;
      // 越接近離手的幀權重越高（1, 2, 3...），平滑高頻觸控抖動
      const weight = i;
      weightedSum += segV * weight;
      totalWeight += weight;
    }
    return totalWeight > 0 ? weightedSum / totalWeight : 0;
  }

  return {
    reset(pos, now) {
      const ts = typeof now === 'number' ? now : performance.now();
      const v = Number(pos) || 0;
      samples = [{ x: v, y: 0, t: ts }];
      lastMoveTime = ts;
    },
    push(pos, now) {
      const ts = typeof now === 'number' ? now : performance.now();
      const v = Number(pos) || 0;
      samples.push({ x: v, y: 0, t: ts });
      lastMoveTime = ts;
      prune(ts);
    },
    getVelocity(now) {
      return computeWeightedVelocity('x', now);
    },
    resetXY(x, y, now) {
      const ts = typeof now === 'number' ? now : performance.now();
      samples = [{ x: Number(x) || 0, y: Number(y) || 0, t: ts }];
      lastMoveTime = ts;
    },
    pushXY(x, y, now) {
      const ts = typeof now === 'number' ? now : performance.now();
      samples.push({ x: Number(x) || 0, y: Number(y) || 0, t: ts });
      lastMoveTime = ts;
      prune(ts);
    },
    getVelocityXY(now) {
      return {
        vx: computeWeightedVelocity('x', now),
        vy: computeWeightedVelocity('y', now)
      };
    },
    getSpeed(now) {
      const { vx, vy } = this.getVelocityXY(now);
      return Math.hypot(vx, vy);
    }
  };
}

/**
 * Apple Designing Fluid Interfaces 原生指數衰減動量投射公式
 * projectedDelta = (v / 1000) * d / (1 - d)
 */
export function projectMomentum(velocityPxPerSec, decelerationRate = 0.995) {
  const v = Number(velocityPxPerSec) || 0;
  const d = Math.min(0.999, Math.max(0.95, Number(decelerationRate) || 0.995));
  return (v / 1000) * (d / (1 - d));
}

/**
 * Web VRR 解析解彈簧驅動器（On-Demand 0fps 休眠＋連續速度融合＋120Hz 尾韻分頻）
 * 預設抽屜從容節奏：stiffness = 220, damping = 24（~520ms–600ms，無中途氣墊煞車牆）
 */
export function createSpringDriver(defaults) {
  const baseCfg = Object.assign({
    stiffness: HEAVY_SPRING.stiffness,
    damping: HEAVY_SPRING.damping,
    mass: 1,
    maxVelocityPxPerSec: 2300,
    settlePosEps: 0.2,
    settleVelEps: 0.01,
    tailDownshiftVelPxPerSec: 90,
    motionToken: 'spring'
  }, defaults || {});

  let rafId = null;
  let active = false;
  let cancelToken = 0;
  let lastVelocity = 0;

  function stop() {
    cancelToken++;
    activeSpringStops.delete(stop);
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (active) {
      active = false;
      setMotionBusy(baseCfg.motionToken, false);
    } else {
      lastVelocity = 0;
    }
  }

  function start(runCfg) {
    const wasActive = active;
    const carriedVelocity = wasActive ? lastVelocity : 0;
    stop();
    const cfg = Object.assign({}, baseCfg, runCfg || {});
    const from = Number(cfg.from) || 0;
    const to = Number(cfg.to) || 0;
    const onHighFreq = typeof cfg.onHighFreq === 'function' ? cfg.onHighFreq : null;
    const onLowFreq = typeof cfg.onLowFreq === 'function' ? cfg.onLowFreq : null;
    const mapProgress = typeof cfg.mapProgress === 'function' ? cfg.mapProgress : null;
    const onSettle = typeof cfg.onSettle === 'function' ? cfg.onSettle : null;

    if (prefersReducedMotion()) {
      lastVelocity = 0;
      if (onHighFreq) onHighFreq(to, 0);
      if (onLowFreq && mapProgress) onLowFreq(mapProgress(to), true);
      if (onSettle) onSettle();
      return stop;
    }

    const stiffness = Number(cfg.stiffness) || HEAVY_SPRING.stiffness;
    const damping = Number(cfg.damping) || HEAVY_SPRING.damping;
    const mass = Math.max(0.1, Number(cfg.mass) || 1);
    const gamma = damping / (2 * mass);
    const omega0Sq = stiffness / mass;
    const omegaD = Math.sqrt(Math.max(1, omega0Sq - gamma * gamma));
    const vCap = Number(cfg.maxVelocityPxPerSec) || 2300;
    // 連續速度融合（Velocity Blending）：飛行中反向重導且呼叫端未指定外部手勢初速時，無縫繼承飛行中真實速度
    const hasExplicitVel = runCfg && typeof runCfg.velocity === 'number' && !Number.isNaN(runCfg.velocity);
    const rawV = hasExplicitVel
      ? (runCfg.velocity !== 0 ? runCfg.velocity : (wasActive ? carriedVelocity : 0))
      : carriedVelocity;
    const v0 = vCap * Math.tanh(rawV / vCap);
    lastVelocity = v0;
    const x0 = from - to;
    const A = x0;
    const B = (v0 + gamma * x0) / omegaD;

    const lowFreqThrottle = onLowFreq
      ? createLowFreqThrottle((p) => onLowFreq(p, false), { minIntervalMs: 16.6, minDelta: 0.002 })
      : null;

    const myToken = ++cancelToken;
    const startTs = performance.now();
    let prevRafTs = startTs;
    let tickCount = 0;
    active = true;
    activeSpringStops.add(stop);
    setMotionBusy(cfg.motionToken, true);

    function step(now) {
      if (myToken !== cancelToken) return;
      if (typeof document !== 'undefined' && document.hidden) {
        stop();
        if (onHighFreq) onHighFreq(to, 0);
        if (onLowFreq && mapProgress) onLowFreq(mapProgress(to), true);
        if (onSettle) onSettle();
        return;
      }
      const dtMs = now - prevRafTs;
      prevRafTs = now;
      tickCount++;

      const t = Math.max(0, (now - startTs) / 1000);
      const decay = Math.exp(-gamma * t);
      const cos = Math.cos(omegaD * t);
      const sin = Math.sin(omegaD * t);

      const displacement = decay * (A * cos + B * sin);
      const velocity = decay * ((-gamma * A + omegaD * B) * cos + (-gamma * B - omegaD * A) * sin);
      const value = to + displacement;
      lastVelocity = velocity;

      // 整數分頻降檔（120Hz -> 60Hz）：過載鎖定或進入慢速尾韻時採 stride = 2
      const useStride2 = vrrState.isHighRefresh && (
        vrrState.thermalLock60 ||
        (t > 0.08 && Math.abs(velocity) < cfg.tailDownshiftVelPxPerSec)
      );
      const settled = Math.abs(displacement) < cfg.settlePosEps && Math.abs(velocity) < cfg.settleVelEps;

      if (!settled && useStride2 && (tickCount % 2 === 1)) {
        rafId = requestAnimationFrame(step);
        return;
      }

      const workStart = performance.now();
      if (settled) {
        lastVelocity = 0;
        if (onHighFreq) onHighFreq(to, 0);
        if (onLowFreq && mapProgress) onLowFreq(mapProgress(to), true);
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        active = false;
        activeSpringStops.delete(stop);
        setMotionBusy(cfg.motionToken, false);
        if (onSettle) {
          requestAnimationFrame(() => {
            if (myToken === cancelToken) onSettle();
          });
        }
        return;
      }

      if (onHighFreq) onHighFreq(value, velocity);
      if (lowFreqThrottle && mapProgress) {
        lowFreqThrottle.emit(mapProgress(value), false);
      }

      const workMs = performance.now() - workStart;
      recordVrrFrameMetrics(dtMs, workMs);
      rafId = requestAnimationFrame(step);
    }

    rafId = requestAnimationFrame(step);
    return stop;
  }

  return {
    start,
    stop,
    isActive: () => active
  };
}

/**
 * Compositor-First WAAPI 微互動引擎（全站統一入口，啟動前先 .cancel() 支援連點零頓挫）
 */
export function playMicroMotion(kind, target, opts) {
  if (prefersReducedMotion()) return;
  const o = opts || {};

  const cancelAnims = (el) => {
    if (el && typeof el.getAnimations === 'function') {
      el.getAnimations().forEach((a) => a.cancel());
    }
  };

  if (kind === 'lens') {
    if (!target) return;
    const lensEl = target.querySelector('.rb-lens-glass') || target;
    if (typeof lensEl.animate !== 'function') return;
    cancelAnims(lensEl);
    lensEl.animate([
      { transform: 'scale3d(0.97, 0.96, 1)', offset: 0 },
      { transform: 'scale3d(1.05, 0.97, 1)', offset: 0.48 },
      { transform: 'scale3d(1, 1, 1)', offset: 1 }
    ], { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' });
    return;
  }

  if (kind === 'badge-roll') {
    if (!target || typeof target.animate !== 'function') return;
    const dir = Number(o.direction) || -1;
    const startY = dir < 0 ? 7 : -7;
    cancelAnims(target);
    target.animate([
      { opacity: 0, transform: `translate3d(0, ${startY}px, 0) scale(0.94)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
    ], { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' });
    return;
  }

  if (kind === 'optical-release') {
    if (!target || typeof target.animate !== 'function') return;
    cancelAnims(target);
    target.animate([
      { transform: 'scale(0.96)' },
      { transform: 'scale(1)' }
    ], { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' });
    return;
  }

  if (kind === 'toggle') {
    const btnEl = target;
    const iconEl = o.iconEl || null;
    const isOn = Boolean(o.isOn);
    const colorVar = o.colorVar || null;
    const checkPathEl = o.checkPathEl || null;
    const rippleEl = btnEl ? btnEl.querySelector('.rb-toggle-ripple') : null;

    cancelAnims(btnEl);
    cancelAnims(iconEl);
    cancelAnims(rippleEl);
    cancelAnims(checkPathEl);

    if (isOn) {
      if (iconEl && typeof iconEl.animate === 'function') {
        // 內核圖示與震動同幀啟動（delay: 0），消除觸覺與視覺時間差
        if (checkPathEl) {
          // 已納入圓形打勾彈性變形（scale: 0.72 -> 1.12 -> 1）
          iconEl.animate([
            { transform: 'scale(0.72)', offset: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1.12)', offset: 0.48, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 220, delay: 0, fill: 'backwards' });
        } else {
          // 想去愛心克制 3 段彈跳（scale: 0.78 -> 1.18 -> 1）
          iconEl.animate([
            { transform: 'scale(0.78)', offset: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1.18)', offset: 0.48, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 240, delay: 0, fill: 'backwards' });
        }
      }
      if (btnEl && typeof btnEl.animate === 'function') {
        // 單段釋放：自 pointerdown 輕壓的 0.965 無縫回正（移除 380ms Material 擴散圈）
        btnEl.animate([
          { transform: 'scale(0.965)', offset: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          { transform: 'scale(1.015)', offset: 0.45, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' });
      }
      if (checkPathEl && typeof checkPathEl.animate === 'function') {
        let pathLen = 18;
        try {
          if (typeof checkPathEl.getTotalLength === 'function') {
            const measured = checkPathEl.getTotalLength();
            if (measured > 0) pathLen = measured;
          }
        } catch {}
        checkPathEl.style.strokeDasharray = `${pathLen}`;
        checkPathEl.style.strokeDashoffset = '0';
        checkPathEl.animate([
          { strokeDashoffset: pathLen },
          { strokeDashoffset: 0 }
        ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
    } else {
      if (iconEl && typeof iconEl.animate === 'function') {
        iconEl.animate([
          { transform: 'scale(1)', offset: 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
          { transform: 'scale(0.80)', offset: 0.42, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 200, fill: 'none' });
      }
      if (btnEl && typeof btnEl.animate === 'function') {
        // 取消態：單段臨界阻尼俐落歸零（不再 1 -> 0.965 -> 1 二次回縮）
        btnEl.animate([
          { transform: 'scale(0.975)', offset: 0 },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 160, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
    }
  }
}

/**
 * 純 GPU WAAPI FLIP 列表重排工具（支援已納入調序、勾選升降與候選投票超車，不重建 DOM）
 */
export function runFlipTransition(rowMap, firstTopMap, options) {
  if (prefersReducedMotion() || !rowMap || !firstTopMap || firstTopMap.size === 0) return 0;
  const opts = options || {};
  const primaryId = opts.primaryId || null;
  const direction = Number(opts.direction) || 0;

  // 第一階段：批次讀取所有最終位置，避免讀寫交錯造成 N 次強制重排
  const pendingMoves = [];
  rowMap.forEach((rowEl, id) => {
    const oldTop = firstTopMap.get(id);
    if (!rowEl || typeof oldTop !== 'number' || typeof rowEl.animate !== 'function') return;
    const newTop = rowEl.getBoundingClientRect().top;
    const dy = oldTop - newTop;
    if (Math.abs(dy) <= 0.5) return;
    pendingMoves.push({ rowEl, id, dy });
  });

  if (pendingMoves.length === 0) return 0;

  // 第二階段：批次寫入樣式並啟動純 GPU WAAPI 位移
  pendingMoves.forEach(({ rowEl, id, dy }) => {
    if (typeof rowEl.getAnimations === 'function') {
      rowEl.getAnimations().forEach((a) => a.cancel());
    }
    const isPrimary = id === primaryId;
    const cardEl = rowEl.querySelector('.rb-spot-card');
    const badgeEl = rowEl.querySelector('[data-spot-order-badge]');

    rowEl.style.position = 'relative';
    rowEl.style.zIndex = isPrimary ? '10' : '1';
    if (isPrimary && cardEl) cardEl.classList.add('rb-flip-moving');
    if (badgeEl) {
      playMicroMotion('badge-roll', badgeEl, { direction: isPrimary ? (direction || (dy > 0 ? -1 : 1)) : -(direction || (dy > 0 ? -1 : 1)) });
    }

    const anim = rowEl.animate([
      { transform: `translate3d(0, ${dy.toFixed(1)}px, 0)` },
      { transform: 'translate3d(0, 0, 0)' }
    ], { duration: 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' });

    const cleanup = () => {
      rowEl.style.position = '';
      rowEl.style.zIndex = '';
      if (isPrimary && cardEl) cardEl.classList.remove('rb-flip-moving');
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  });

  return pendingMoves.length;
}

// ============================================================
// 統一雙平台語意震動引擎（Liquid Glass v2 Phase 3 — S25U X 軸線性馬達校準 ＋ iOS Taptic）
// Android 線性馬達 9 階語意脈衝 ＋ iOS 17.4+ 原生 <input switch> 嚴格同步手勢 Taptic
// ============================================================
const HAPTIC_STORAGE_KEY = 'date_map_haptics_enabled';

const HAPTIC_PATTERNS = Object.freeze({
  selection: [4],
  detent: [9],
  boundary: [5],
  pickup: [6, 18, 11],
  toggleOn: [8],
  toggleOff: [5],
  success: [7, 34, 14],
  warning: [14, 32, 7],
  error: [11, 24, 11, 24, 17]
});

// 向後相容別名映射，確保舊呼叫端亦自動對齊至新語意層級
const HAPTIC_ALIASES = Object.freeze({
  tick: 'selection',
  tap: 'toggleOn',
  damped: 'toggleOff',
  snap: 'detent',
  longPress: 'pickup',
  confirm: 'success'
});

const IS_IOS_DEVICE = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '');

let iosHapticLabelEl = null;
let lastHapticTs = 0;
let lastBoundaryTs = 0;
let lastHapticEvent = null;
let cachedHapticsEnabled = null;

function readHapticsPreference() {
  if (cachedHapticsEnabled !== null) return cachedHapticsEnabled;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(HAPTIC_STORAGE_KEY);
      if (raw === '0' || raw === 'false') {
        cachedHapticsEnabled = false;
        return false;
      }
    }
  } catch (_) {}
  cachedHapticsEnabled = true;
  return true;
}

export function isHapticsEnabled() {
  return readHapticsPreference();
}

export function setHapticsEnabled(enabled) {
  const next = Boolean(enabled);
  cachedHapticsEnabled = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HAPTIC_STORAGE_KEY, next ? '1' : '0');
    }
  } catch (_) {}
  return next;
}

export function getLastHapticEvent() {
  return lastHapticEvent;
}

function resolveHapticKey(pattern) {
  if (Object.prototype.hasOwnProperty.call(HAPTIC_PATTERNS, pattern)) return pattern;
  if (Object.prototype.hasOwnProperty.call(HAPTIC_ALIASES, pattern)) return HAPTIC_ALIASES[pattern];
  return 'selection';
}

function ensureIosHapticBridge() {
  if (iosHapticLabelEl && iosHapticLabelEl.isConnected) return iosHapticLabelEl;
  if (typeof document === 'undefined' || !document.body) return null;
  let wrap = document.getElementById('__iosTapticBridge');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = '__iosTapticBridge';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;z-index:-1;';
    // 阻斷合成 click 冒泡至 document（不 preventDefault，確保 iOS Taptic 正常觸發且不誤關氣泡／彈窗）
    wrap.addEventListener('click', (e) => {
      e.stopPropagation();
    });
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.id = 'haptic-switch';
    inp.setAttribute('switch', '');
    inp.tabIndex = -1;
    const lbl = document.createElement('label');
    lbl.id = 'haptic-switch-label';
    lbl.htmlFor = 'haptic-switch';
    wrap.appendChild(inp);
    wrap.appendChild(lbl);
    document.body.appendChild(wrap);
    iosHapticLabelEl = lbl;
  } else {
    iosHapticLabelEl = document.getElementById('haptic-switch-label');
  }
  return iosHapticLabelEl;
}

export function triggerHaptic(pattern = 'selection', options = null) {
  if (!readHapticsPreference()) return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  const key = resolveHapticKey(pattern);
  const syncGesture = !options || options.syncGesture !== false;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (key === 'boundary' && now - lastBoundaryTs < 180) return false;

  // 依語意分級設定防抖間距：刻度維持錶冠顆粒感不糊成一團，重要回饋保留呼吸空間
  const minGap = key === 'selection'
    ? (IS_IOS_DEVICE ? 28 : 16)
    : (key === 'detent' ? 32 : (key === 'toggleOn' || key === 'toggleOff' ? 24 : 38));
  if (now - lastHapticTs < minGap) return false;

  lastHapticTs = now;
  if (key === 'boundary') lastBoundaryTs = now;

  if (!IS_IOS_DEVICE && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      const pulse = HAPTIC_PATTERNS[key];
      navigator.vibrate(pulse);
      lastHapticEvent = { key, pulse, platform: 'android', syncGesture, ts: now };
      return true;
    } catch (_) {}
  }

  // iOS Safari / iPhone 15 Pro 原生 Taptic Engine 輕震橋接：
  // 嚴格限定於同步手勢事件內（pointerdown / pointermove / pointerup / click）呼叫，禁止於非同步回呼觸發
  if (IS_IOS_DEVICE && syncGesture) {
    const lbl = ensureIosHapticBridge();
    if (lbl && typeof lbl.click === 'function') {
      try {
        lbl.click();
        lastHapticEvent = { key, pulse: HAPTIC_PATTERNS[key], platform: 'ios', syncGesture: true, ts: now };
        return true;
      } catch (_) {}
    }
  }
  return false;
}

// ============================================================
// iOS 26 Liquid Glass v2 — Phase 2 物理互動與光學形變引擎
// 1. .interactive() 觸控局部內發光 ＋ 獨立 scale 微膨脹彈性回饋
// 2. 頂部氣泡原地琉璃形變（In-Place Glass Morphing，0ms 可中斷）
// 3. 陀螺儀環境高光角追蹤（<= 16Hz 節流、isMotionBusy / 休眠 / 降動態守衛）
// ============================================================

const SUPPORTS_LINEAR_EASING = typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('animation-timing-function', 'linear(0, 1)');

const LG_SPRING_MORPH_EASING = SUPPORTS_LINEAR_EASING
  ? 'linear(0, 0.078 5.6%, 0.250 11.1%, 0.445 16.7%, 0.625 22.2%, 0.772 27.8%, 0.881 33.3%, 0.954 38.9%, 0.999 44.4%, 1.022 50.0%, 1.031 55.6%, 1.032 61.1%, 1.027 66.7%, 1.021 72.2%, 1.015 77.8%, 1.010 83.3%, 1.005 88.9%, 1.003 94.4%, 1)'
  : 'cubic-bezier(0.22, 1, 0.36, 1)';

const LG_INTERACTIVE_SELECTOR = [
  '#appHeader .rb-header-main-island',
  '#headerLogoBadge',
  '#mobileMapFloatingTools .rb-map-float-capsule',
  '#mobileMapFloatingTools .rb-map-circle-tool',
  '#mobileSheetActionRow > button.rb-action-pill',
  '#mobileSheetHandleHint',
  '#roleSwitcherPillBtn'
].join(', ');

let lgInteractiveInitialized = false;

export function initLiquidGlassInteractive() {
  if (lgInteractiveInitialized || typeof document === 'undefined') return;
  lgInteractiveInitialized = true;

  const activePressed = new Set();
  let safetyTimer = null;

  const clearAllPressed = () => {
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (activePressed.size === 0) return;
    activePressed.forEach((el) => {
      if (el && el.classList) el.classList.remove('is-lg-pressed');
    });
    activePressed.clear();
  };

  document.addEventListener('pointerdown', (e) => {
    if (typeof e.button === 'number' && e.button > 0) return;
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    const matched = [];
    const primary = target.closest(LG_INTERACTIVE_SELECTOR);
    if (!primary) return;

    // 抽屜拖曳或操作列單軌變形期間，不觸發按鈕微膨脹避免搶手勢
    if (primary.matches('#mobileSheetActionRow > button.rb-action-pill')) {
      const sheet = document.getElementById('spotListSection');
      const row = document.getElementById('mobileSheetActionRow');
      if ((sheet && sheet.classList.contains('is-dragging')) || (row && row.classList.contains('is-dock-morphing'))) {
        return;
      }
    }
    if (primary.disabled || primary.getAttribute('aria-disabled') === 'true') return;

    matched.push(primary);
    // 若點在浮動島／地圖膠囊內的子按鈕，同步於外層浮空玻璃落指處綻放微光
    const parentGlass = primary.parentElement && typeof primary.parentElement.closest === 'function'
      ? primary.parentElement.closest('#appHeader .rb-header-main-island, #mobileMapFloatingTools .rb-map-float-capsule')
      : null;
    if (parentGlass && parentGlass !== primary) {
      matched.push(parentGlass);
    }

    clearAllPressed();

    // 先批次讀取所有幾何，再批次寫入 CSS 變數，嚴守零讀寫交錯重排
    const cx = e.clientX;
    const cy = e.clientY;
    const coords = matched.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el,
        tx: Math.max(0, Math.min(r.width, cx - r.left)),
        ty: Math.max(0, Math.min(r.height, cy - r.top))
      };
    });

    coords.forEach(({ el, tx, ty }) => {
      el.style.setProperty('--lg-tx', `${tx.toFixed(1)}px`);
      el.style.setProperty('--lg-ty', `${ty.toFixed(1)}px`);
      el.classList.add('is-lg-pressed');
      activePressed.add(el);
    });

    safetyTimer = setTimeout(clearAllPressed, 650);
  }, { passive: true });

  document.addEventListener('pointerup', clearAllPressed, { passive: true });
  document.addEventListener('pointercancel', clearAllPressed, { passive: true });
  window.addEventListener('blur', clearAllPressed, { passive: true });
  document.addEventListener('scroll', clearAllPressed, { passive: true, capture: true });
  onVisibilityChange((hidden) => {
    if (hidden) clearAllPressed();
  });
}

// 頂部氣泡原地琉璃形變（In-Place Glass Morphing）
const popoverMorphState = new WeakMap();

export function cancelPopoverGlassMorph(menuEl) {
  if (!menuEl) return;
  const st = popoverMorphState.get(menuEl);
  if (st) {
    st.gen++;
    st.anims.forEach((a) => {
      try { a.cancel(); } catch (_) {}
    });
    st.anims = [];
  }
  menuEl.classList.remove('is-morphing', 'is-closing-morph');
}

export function playPopoverGlassMorph(menuEl, triggerEl, direction, opts) {
  if (!menuEl) {
    if (opts && typeof opts.onDone === 'function') opts.onDone();
    return;
  }
  const o = opts || {};
  let st = popoverMorphState.get(menuEl);
  if (!st) {
    st = { gen: 0, anims: [] };
    popoverMorphState.set(menuEl, st);
  }
  st.gen++;
  const myGen = st.gen;
  st.anims.forEach((a) => {
    try { a.cancel(); } catch (_) {}
  });
  st.anims = [];

  const canAnimate = typeof menuEl.animate === 'function';
  const reduced = prefersReducedMotion();

  const finish = () => {
    if (st.gen !== myGen) return;
    st.anims = [];
    menuEl.classList.remove('is-morphing', 'is-closing-morph');
    if (typeof o.onDone === 'function') o.onDone();
  };

  if (!canAnimate) {
    finish();
    return;
  }

  // 減少動態模式：剝除位移／縮放／裁切，僅保留 140–150ms 溫和透明度淡入淡出
  if (reduced) {
    menuEl.classList.add('is-morphing');
    if (direction === 'close') menuEl.classList.add('is-closing-morph');
    const a = menuEl.animate(
      direction === 'open' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
      { duration: direction === 'open' ? 150 : 130, easing: 'ease-out', fill: 'none' }
    );
    st.anims = [a];
    a.onfinish = finish;
    a.oncancel = () => {
      if (st.gen === myGen) {
        menuEl.classList.remove('is-morphing', 'is-closing-morph');
      }
    };
    return;
  }

  // 先批次讀取最終氣泡與觸發鈕幾何（避免讀寫交錯重排）
  const menuRect = menuEl.getBoundingClientRect();
  const trigRect = triggerEl && typeof triggerEl.getBoundingClientRect === 'function'
    ? triggerEl.getBoundingClientRect()
    : null;
  const hasValidTrigger = Boolean(
    trigRect && trigRect.width > 4 && trigRect.height > 4 &&
    trigRect.bottom > -20 && trigRect.top < (window.innerHeight || 852) + 20
  );

  const mw = Math.max(120, menuRect.width || 320);
  const mh = Math.max(80, menuRect.height || 220);

  let dx = 0;
  let dy = -12;
  let insetLeft = mw * 0.22;
  let insetRight = mw * 0.22;
  let insetBottom = Math.max(0, mh - Math.min(mh * 0.62, 68));

  if (hasValidTrigger) {
    const trigCx = trigRect.left + trigRect.width / 2;
    const trigCy = trigRect.top + trigRect.height / 2;
    const menuCx = menuRect.left + mw / 2;
    const menuCy = menuRect.top + mh / 2;
    dx = Math.max(-mw * 0.42, Math.min(mw * 0.42, trigCx - menuCx));
    dy = Math.max(-mh * 0.48, Math.min(mh * 0.32, trigCy - menuCy));

    const localCx = Math.max(26, Math.min(mw - 26, trigCx - menuRect.left));
    const budW = Math.max(96, Math.min(mw * 0.70, trigRect.width * 1.18));
    const budH = Math.max(46, Math.min(mh * 0.58, trigRect.height * 1.65));
    insetLeft = Math.max(0, localCx - budW / 2);
    insetRight = Math.max(0, mw - (localCx + budW / 2));
    insetBottom = Math.max(0, mh - budH);
  }

  const startClip = `inset(0px ${insetRight.toFixed(1)}px ${insetBottom.toFixed(1)}px ${insetLeft.toFixed(1)}px round 22px)`;
  const endClip = 'inset(0px 0px 0px 0px round 24px)';
  const startTransform = `translate3d(calc(-50% + ${(dx * 0.26).toFixed(1)}px), ${(dy * 0.20 - 6).toFixed(1)}px, 0) scale(0.88)`;
  const endTransform = 'translate3d(-50%, 0px, 0) scale(1)';

  menuEl.classList.add('is-morphing');

  if (direction === 'open') {
    // 雙軌分流：transform 採物理彈簧 linear()；clip-path 與 opacity 採單調緩出杜絕閃爍與邊框破圖
    const transformAnim = menuEl.animate(
      [{ transform: startTransform }, { transform: endTransform }],
      { duration: 340, easing: LG_SPRING_MORPH_EASING, fill: 'none' }
    );
    const clipAnim = menuEl.animate(
      [{ clipPath: startClip }, { clipPath: endClip }],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
    );
    const opacityAnim = menuEl.animate(
      [{ opacity: 0.08 }, { opacity: 1 }],
      { duration: 155, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'none' }
    );
    st.anims = [transformAnim, clipAnim, opacityAnim];
    transformAnim.onfinish = finish;
    transformAnim.oncancel = () => {
      if (st.gen === myGen) menuEl.classList.remove('is-morphing');
    };
    return;
  }

  // direction === 'close'（退出快於進入，維持對稱流暢收合）
  menuEl.classList.add('is-closing-morph');
  const fromSwipe = Boolean(o.fromSwipe);
  const swipeStartY = fromSwipe ? Math.max(-32, Number(o.swipeDy || -16) * 0.45) : 0;
  const closeTransform = fromSwipe
    ? [
        { transform: `translate3d(-50%, ${swipeStartY.toFixed(1)}px, 0) scale(0.99)` },
        { transform: `translate3d(-50%, ${(swipeStartY - 22).toFixed(1)}px, 0) scale(0.94)` }
      ]
    : [
        { transform: endTransform },
        { transform: startTransform }
      ];

  const closeDur = fromSwipe ? 160 : 185;
  const closeEasing = 'cubic-bezier(0.32, 0.72, 0, 1)';
  const tAnim = menuEl.animate(closeTransform, { duration: closeDur, easing: closeEasing, fill: 'forwards' });
  const oAnim = menuEl.animate(
    [{ opacity: 1 }, { opacity: 0 }],
    { duration: closeDur - 15, easing: 'ease-in', fill: 'forwards' }
  );
  const anims = [tAnim, oAnim];
  if (!fromSwipe) {
    const cAnim = menuEl.animate(
      [{ clipPath: endClip }, { clipPath: startClip }],
      { duration: closeDur, easing: closeEasing, fill: 'forwards' }
    );
    anims.push(cAnim);
  }
  st.anims = anims;
  tAnim.onfinish = () => {
    if (st.gen !== myGen) return;
    anims.forEach((a) => { try { a.cancel(); } catch (_) {} });
    finish();
  };
  tAnim.oncancel = () => {
    if (st.gen === myGen) menuEl.classList.remove('is-morphing', 'is-closing-morph');
  };
}

// 陀螺儀環境高光角追蹤（--lg-light-angle 135deg ± 32deg，低功耗節流＋靜止休眠＋降動態守衛）
let ambientSpecularStarted = false;
let ambientSpecularBound = false;

export function initAmbientSpecularLight() {
  if (ambientSpecularStarted || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof window.DeviceOrientationEvent === 'undefined') return;
  // iOS Safari 需顯式手勢請求授權，絕不於載入時彈出突兀系統視窗；Android（如 S25 Ultra）可直接零干擾啟用
  if (IS_IOS_DEVICE && typeof window.DeviceOrientationEvent.requestPermission === 'function') return;

  ambientSpecularStarted = true;
  const BASE_ANGLE = 135;
  const MAX_OFFSET = 32;
  const MIN_INTERVAL_MS = 62; // <= 16Hz 低功耗預算
  const DEADBAND_DEG = 1.0;
  let smoothedAngle = BASE_ANGLE;
  let writtenAngle = BASE_ANGLE;
  let lastWriteTs = 0;

  const resetAngle = () => {
    smoothedAngle = BASE_ANGLE;
    if (Math.abs(writtenAngle - BASE_ANGLE) > 0.1) {
      writtenAngle = BASE_ANGLE;
      document.documentElement.style.setProperty('--lg-light-angle', `${BASE_ANGLE}deg`);
    }
  };

  const onOrientation = (ev) => {
    if (document.hidden || isMotionBusy() || prefersReducedMotion()) return;
    const gamma = typeof ev.gamma === 'number' && Number.isFinite(ev.gamma) ? ev.gamma : null;
    const beta = typeof ev.beta === 'number' && Number.isFinite(ev.beta) ? ev.beta : null;
    if (gamma === null && beta === null) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastWriteTs < MIN_INTERVAL_MS) return;

    // 結合左右傾角 gamma 與俯仰角 beta（相對自然手持 45°）平滑映射至 ±32°
    const gNorm = gamma !== null ? Math.max(-45, Math.min(45, gamma)) / 45 : 0;
    const bNorm = beta !== null ? Math.max(-40, Math.min(40, beta - 45)) / 40 : 0;
    const targetAngle = BASE_ANGLE + Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, gNorm * 24 + bNorm * 10));

    smoothedAngle += (targetAngle - smoothedAngle) * 0.16;
    if (Math.abs(smoothedAngle - writtenAngle) < DEADBAND_DEG) return;

    writtenAngle = smoothedAngle;
    lastWriteTs = now;
    document.documentElement.style.setProperty('--lg-light-angle', `${writtenAngle.toFixed(1)}deg`);
  };

  const syncBinding = () => {
    const shouldBind = !document.hidden && !prefersReducedMotion();
    if (shouldBind && !ambientSpecularBound) {
      window.addEventListener('deviceorientation', onOrientation, { passive: true });
      ambientSpecularBound = true;
    } else if (!shouldBind && ambientSpecularBound) {
      window.removeEventListener('deviceorientation', onOrientation);
      ambientSpecularBound = false;
      if (prefersReducedMotion()) resetAngle();
    }
  };

  syncBinding();
  onVisibilityChange(() => syncBinding());
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncBinding);
    }
  }
}
