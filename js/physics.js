// ============================================================
// 穩幀 60Hz 物理核心、水銀液化彈性、WAAPI 微互動、FLIP 與雙平台 20ms PWM 觸覺引擎
// 哲學：全域鎖定 60Hz（120Hz 裝置採整數 1:2 分頻），將 GPU 餘裕保留給跨平台液態玻璃光學折射
// ============================================================

const refreshState = {
  detectedHz: 60,
  isHighRefresh: false,
  probeComplete: false,
  probeSamples: []
};

// 全域動畫忙碌仲裁器（供 Firebase 遠端回呼延後套用，杜絕動畫中途搶幀）
const activeMotionTokens = new Set();
const motionHoldTimers = new Map();
const idleListeners = new Set();
const activeSpringStops = new Set();
const visibilityListeners = new Set();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const hidden = Boolean(document.hidden);
    if (hidden) {
      motionHoldTimers.forEach((timerId, token) => {
        clearTimeout(timerId);
        activeMotionTokens.delete(token);
      });
      motionHoldTimers.clear();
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

/**
 * 在指定毫秒內保護短促 WAAPI 微動效不被遠端回呼／背景重繪打斷
 */
export function holdMotionBusy(token, durationMs = 360) {
  if (!token) return;
  const prevTimer = motionHoldTimers.get(token);
  if (prevTimer) {
    clearTimeout(prevTimer);
    motionHoldTimers.delete(token);
  }
  const ms = Math.max(16, Math.round(Number(durationMs) || 360));
  if (typeof document !== 'undefined' && document.hidden) {
    setMotionBusy(token, false);
    return;
  }
  setMotionBusy(token, true);
  const tid = setTimeout(() => {
    motionHoldTimers.delete(token);
    setMotionBusy(token, false);
  }, ms);
  motionHoldTimers.set(token, tid);
}

// 全域排序手勢互斥鎖（isReordering）：站點把手抓起期間，凍結抽屜三段垂直拖拉、左右切頁，並鎖隱頂部浮動操作群組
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

// 以 dt 樣本中位數判定高刷（< 11ms 視為 120Hz，固定採 1:2 整數分頻穩跑 60Hz）
function applyMedianDt(dts) {
  const sorted = [...dts].sort((a, b) => a - b);
  const medianDt = sorted[Math.floor(sorted.length / 2)];
  refreshState.isHighRefresh = medianDt < 11;
  refreshState.detectedHz = refreshState.isHighRefresh ? 120 : 60;
}

/**
 * 時間戳感知 60Hz 穩幀閘門：僅在已確認高刷（>= 120Hz）且距上次實際繪製 < 12.5ms 時才跳過半幀
 * （若前幀已耗時 >= 12.5ms 則立刻補繪，避免 VSync 輕微抖動連續掉成 30fps）
 */
export function shouldSkipFrame60Hz(now, lastPaintedTs) {
  if (!refreshState.isHighRefresh || !(lastPaintedTs > 0)) return false;
  return (now - lastPaintedTs) < 12.5;
}

// 啟動期一次性螢幕更新率偵測（僅採樣連續兩次 rAF VSync 間隔，至少收集 >= 8 幀，完成後立即休眠 0fps）
export function probeDisplayRefreshRate() {
  if (refreshState.probeComplete || typeof requestAnimationFrame !== 'function') return;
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
    if (count < 11 && dts.length < 8) {
      requestAnimationFrame(sample);
      return;
    }
    refreshState.probeComplete = true;
    if (dts.length >= 6) applyMedianDt(dts);
  }
  requestAnimationFrame(sample);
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
 * 經典 UnitBezier 緩動求解器（對齊 @samasante/liquid-glass cubicBezier / glassEase）
 */
export function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t) => (3 * ax * t + 2 * bx) * t + cx;

  return function solve(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-4) return sampleY(t);
      const dx = sampleDX(t);
      if (Math.abs(dx) < 1e-6) break;
      t -= err / dx;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 12 && lo < hi; i++) {
      const cur = sampleX(t);
      if (Math.abs(cur - x) < 1e-4) break;
      if (x > cur) lo = t;
      else hi = t;
      t = (lo + hi) * 0.5;
    }
    return sampleY(t);
  };
}

// 預設控制項溫潤收斂曲線（略微過衝、流暢回彈，源自 @samasante/liquid-glass glassEase）
export const glassEase = cubicBezier(0.22, 1.08, 0.36, 1);

/**
 * 雙軌低頻節流器（固定 60Hz 節拍：高刷螢幕採 1/2 整數分頻 ＋ 最小間隔 >= 16.6ms）
 */
export function createLowFreqThrottle(callback, options) {
  const opts = options || {};
  const minIntervalMs = Number(opts.minIntervalMs) || 16.6;
  const minDelta = Number(opts.minDelta) || 0.002;
  let lastInvokeTs = 0;
  let lastP = -1;

  return {
    emit(rawP, force) {
      const p = rawP < 0 ? 0 : rawP > 1 ? 1 : rawP;
      const now = performance.now();
      if (!force) {
        if (lastP >= 1 && p >= 1) return false;
        if (lastP <= 0 && p <= 0) return false;
        if (Math.abs(p - lastP) < minDelta) return false;
        if (shouldSkipFrame60Hz(now, lastInvokeTs)) return false;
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
    }
  };
}

/**
 * 對數橡皮筋邊界阻尼公式：d' = d / (1 + k * |d|)
 * 供 JS 自主控制大跨距邊界（抽屜頂底限、左右切頁、輪播單站邊界）使用
 */
export function applyRubberBand(overshoot, k = 0.0045) {
  const d = Number(overshoot) || 0;
  if (d === 0) return 0;
  const coeff = typeof k === 'number' && k > 0 ? k : 0.0045;
  return d / (1 + coeff * Math.abs(d));
}

/**
 * 封頂三次橡皮筋阻力（源自 @samasante/liquid-glass rubberBand）：
 * limit * t * (3 + t * (t - 3)), t = min(1, |excess| / range)
 * 供控制項滑塊／開關微越界使用，緊緻不失控
 */
export function applyCappedRubberBand(excess, limit, range) {
  const raw = Number(excess) || 0;
  if (raw === 0 || !(range > 0) || !(limit > 0)) return 0;
  const sign = raw < 0 ? -1 : 1;
  const abs = Math.abs(raw);
  const t = abs < range ? abs / range : 1;
  return sign * limit * t * (3 + t * (t - 3));
}

/**
 * Liquid Glass 標準阻尼彈簧組（源自 bilalgursen/liquid-glass engine.ts）
 */
export const LIQUID_SPRINGS = Object.freeze({
  press: Object.freeze({ omega: 16, zeta: 0.6 }),
  hoverX: Object.freeze({ omega: 17, zeta: 0.42 }),
  hoverY: Object.freeze({ omega: 12, zeta: 0.34 }),
  slide: Object.freeze({ omega: 14, zeta: 0.75 }),
  drag: Object.freeze({ omega: 40, zeta: 0.999 }),
  pullRelease: Object.freeze({ omega: (2 * Math.PI) / 0.5, zeta: 0.58 }),
  switchSettle: Object.freeze({ omega: 15, zeta: 0.70 }),
  islandArrive: Object.freeze({ stiffness: 256, damping: 19.2, mass: 1 })
});

/**
 * 解析解阻尼彈簧逐幀步進（omega = 角頻率 rad/s，zeta = 阻尼比；>= 1 為臨界阻尼）
 * 回傳 true 代表仍在運動，false 代表已精確收斂並歸零速度
 */
export function stepSpring(s, target, springCfg, dt) {
  const omega = Number(springCfg?.omega) || 16;
  const zeta = Number(springCfg?.zeta) || 0.6;
  const d = s.x - target;
  if (zeta > 0.9995) {
    const b = s.v + omega * d;
    const e = Math.exp(-omega * dt);
    s.x = target + (d + b * dt) * e;
    s.v = (s.v - omega * b * dt) * e;
  } else {
    const wd = omega * Math.sqrt(Math.max(0, 1 - zeta * zeta));
    const b = (s.v + zeta * omega * d) / Math.max(1e-6, wd);
    const e = Math.exp(-zeta * omega * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    const x = (d * cos + b * sin) * e;
    s.x = target + x;
    s.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
  }
  const scale = Math.max(1, Math.abs(target));
  const settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale;
  if (settled) {
    s.x = target;
    s.v = 0;
  }
  return !settled;
}

/**
 * 雙曲線橡皮筋阻尼公式（源自 bilalgursen/liquid-glass rubberBand）
 */
export function rubberBandHyperbolic(offset, limit, resistance = 0.55) {
  if (!(limit > 0) || !offset) return 0;
  const r = Number(resistance) > 0 ? Number(resistance) : 0.55;
  return Math.sign(offset) * limit * (1 - 1 / ((Math.abs(offset) * r) / limit + 1));
}

/**
 * 依彈簧物理參數計算 24 步 CSS linear() 緩動字串與收斂秒數
 */
export function springEasing({ mass = 1, stiffness = 256, damping = 19.2 } = {}) {
  const m = Math.max(0.05, Number(mass) || 1);
  const k = Math.max(1, Number(stiffness) || 256);
  const c = Math.max(0.1, Number(damping) || 19.2);
  const omega = Math.sqrt(k / m);
  const zeta = Math.max(0.05, c / (2 * Math.sqrt(k * m)));
  const time = Math.min(3, Math.max(0.15, Math.log(500) / (Math.min(zeta, 1) * omega)));
  const at = (t) => {
    if (zeta < 1) {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-omega * t) * (1 + omega * t);
  };
  const steps = 24;
  const points = Array.from({ length: steps + 1 }, (_, i) => (i === steps ? 1 : Number(at((time * i) / steps).toFixed(3))));
  return { time, easing: `linear(${points.join(',')})` };
}

const liquidPulseStates = new WeakMap();
const activeLiquidPulses = new Set();
let liquidPulseRafId = 0;
let liquidPulseLastTs = 0;
let liquidPulseTick = 0;

/**
 * 操作成功／氣泡關回時之非同步液滴微點頭回饋（hoverX / hoverY 雙軸異頻微振，純寫入獨立 scale）
 */
export function playLiquidPulse(el, opts = {}) {
  if (typeof document === 'undefined' || !el || !el.isConnected) return;
  if (prefersReducedMotion()) return;
  if (el.dataset.lgGelActive === '1' || el.closest?.('#mobileSheetActionRow.is-dock-morphing')) return;

  const holdSec = Math.max(0.04, Number(opts.holdSec) || 0.16);
  const maxGrowPx = Number(opts.maxGrowPx) > 0 ? Number(opts.maxGrowPx) : 6;
  const kick = opts.kick || { x: 2.2, y: 1.8 };
  const w = Math.max(el.offsetWidth || 44, 24);
  const amp = Math.min(0.055, (maxGrowPx * 1.4) / w);

  let st = liquidPulseStates.get(el);
  if (!st) {
    st = {
      el,
      sx: { x: 0, v: 0 },
      sy: { x: 0, v: 0 },
      hold: 0,
      amp
    };
    liquidPulseStates.set(el, st);
  }
  st.hold = holdSec;
  st.amp = amp;
  st.sx.v = Math.max(st.sx.v, Number(kick.x) || 2.2);
  st.sy.v = Math.max(st.sy.v, Number(kick.y) || 1.8);
  activeLiquidPulses.add(st);

  if (liquidPulseRafId) return;
  liquidPulseLastTs = 0;
  liquidPulseTick = 0;
  const stepPulseLoop = (now) => {
    liquidPulseRafId = 0;
    if (document.hidden || activeLiquidPulses.size === 0) {
      activeLiquidPulses.forEach((p) => {
        if (p.el.dataset.lgGelActive !== '1') p.el.style.scale = '';
      });
      activeLiquidPulses.clear();
      return;
    }
    liquidPulseTick++;
    if (shouldSkipFrame60Hz(now, liquidPulseLastTs)) {
      liquidPulseRafId = requestAnimationFrame(stepPulseLoop);
      return;
    }
    const dt = liquidPulseLastTs > 0
      ? Math.min(0.034, Math.max(0.001, (now - liquidPulseLastTs) / 1000))
      : (1 / 60);
    liquidPulseLastTs = now;

    Array.from(activeLiquidPulses).forEach((p) => {
      if (!p.el.isConnected || p.el.dataset.lgGelActive === '1' || p.el.closest?.('#mobileSheetActionRow.is-dock-morphing')) {
        if (p.el.dataset.lgGelActive !== '1') p.el.style.scale = '';
        activeLiquidPulses.delete(p);
        return;
      }
      if (p.hold > 0) p.hold = Math.max(0, p.hold - dt);
      const target = p.hold > 0 ? 1 : 0;
      const mx = stepSpring(p.sx, target, LIQUID_SPRINGS.hoverX, dt);
      const my = stepSpring(p.sy, target, LIQUID_SPRINGS.hoverY, dt);
      const scaleX = 1 + p.amp * p.sx.x;
      const scaleY = 1 + p.amp * p.sy.x;
      p.el.style.scale = `${scaleX.toFixed(4)} ${scaleY.toFixed(4)}`;

      if (p.hold <= 0 && !mx && !my) {
        p.sx.x = p.sx.v = p.sy.x = p.sy.v = 0;
        p.el.style.scale = '';
        activeLiquidPulses.delete(p);
      }
    });

    if (activeLiquidPulses.size > 0) {
      liquidPulseRafId = requestAnimationFrame(stepPulseLoop);
    }
  };
  liquidPulseRafId = requestAnimationFrame(stepPulseLoop);
}

/**
 * 雙驅動水銀壓縮拉伸彈簧（源自 @samasante/liquid-glass useLensWobble）：
 * 結合按壓保持力 hold 與拖曳速度 min(0.34, pow(speed, 0.75) / 84)，於 60Hz 運行並在靜止時自動休眠 0fps
 */
export function createLensWobble(options) {
  const opts = options || {};
  const onUpdate = typeof opts.onUpdate === 'function' ? opts.onUpdate : () => {};
  const stiffness = Number(opts.stiffness) || 176;
  const damping = Number(opts.damping) || 13.6;
  const stretchCeiling = Number(opts.stretchCeiling) || 0.34;
  const speedShape = 0.75;
  const speedDivisor = 84;
  const MAX_STEP = 0.033;
  const VEL_DT_MIN = 0.008;
  const VEL_DT_MAX = 0.03;

  let rafId = null;
  let active = false;
  let displacement = 0;
  let speedValue = 0;
  let holdValue = 0;
  let prevPosition = 0;
  let curPosition = 0;
  let prevStamp = 0;
  let tick = 0;

  function computeTarget(pointerSpeed) {
    const fromSpeed = Math.pow(Math.max(0, pointerSpeed), speedShape) / speedDivisor;
    const responsive = fromSpeed < stretchCeiling ? fromSpeed : stretchCeiling;
    const raised = responsive > holdValue ? responsive : holdValue;
    return raised < stretchCeiling ? raised : stretchCeiling;
  }

  function step(now) {
    if (!active) return;
    if (typeof document !== 'undefined' && document.hidden) {
      stop();
      return;
    }
    tick++;
    if (shouldSkipFrame60Hz(now, prevStamp)) {
      rafId = requestAnimationFrame(step);
      return;
    }

    const gap = prevStamp > 0 ? Math.max(0.001, (now - prevStamp) / 1000) : (1 / 60);
    const dt = gap < MAX_STEP ? gap : MAX_STEP;
    prevStamp = now;

    const velDt = gap < VEL_DT_MIN ? VEL_DT_MIN : gap > VEL_DT_MAX ? VEL_DT_MAX : gap;
    const pointerSpeed = Math.abs((curPosition - prevPosition) / velDt);
    prevPosition = curPosition;

    const target = computeTarget(pointerSpeed);
    const accel = stiffness * (target - displacement) - damping * speedValue;
    speedValue += accel * dt;
    displacement += speedValue * dt;

    const isSettled =
      Math.abs(displacement) < 6e-4 &&
      Math.abs(speedValue) < 6e-3 &&
      pointerSpeed < 6e-3 &&
      holdValue === 0;

    if (isSettled) {
      displacement = 0;
      speedValue = 0;
      active = false;
      rafId = null;
      onUpdate(0, true);
      return;
    }

    onUpdate(Math.max(0, Math.min(stretchCeiling, displacement)), false);
    rafId = requestAnimationFrame(step);
  }

  function ensureRunning() {
    if (prefersReducedMotion()) {
      displacement = 0;
      speedValue = 0;
      onUpdate(0, true);
      return;
    }
    if (active) return;
    active = true;
    tick = 0;
    prevStamp = 0;
    rafId = requestAnimationFrame(step);
  }

  function stop() {
    active = false;
    holdValue = 0;
    displacement = 0;
    speedValue = 0;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    onUpdate(0, true);
  }

  return {
    setHold(val) {
      holdValue = Math.max(0, Math.min(stretchCeiling, Number(val) || 0));
      if (holdValue > 0 || Math.abs(displacement) > 6e-4 || Math.abs(speedValue) > 6e-3) {
        ensureRunning();
      }
    },
    pushPosition(pos) {
      curPosition = Number(pos) || 0;
      ensureRunning();
    },
    resetPosition(pos) {
      const p = Number(pos) || 0;
      curPosition = p;
      prevPosition = p;
    },
    getStretch: () => displacement,
    isActive: () => active,
    stop
  };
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
 * 穩幀 60Hz 解析解彈簧驅動器（On-Demand 0fps 休眠 ＋ 連續速度融合 ＋ 120Hz 裝置固定 1:2 分頻穩跑 60fps）
 */
export function createSpringDriver(defaults) {
  const baseCfg = Object.assign({
    stiffness: HEAVY_SPRING.stiffness,
    damping: HEAVY_SPRING.damping,
    mass: 1,
    maxVelocityPxPerSec: 2300,
    settlePosEps: 0.2,
    settleVelEps: 0.01,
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
    const disc = omega0Sq - gamma * gamma;
    const vCap = Number(cfg.maxVelocityPxPerSec) || 2300;
    const hasExplicitVel = runCfg && typeof runCfg.velocity === 'number' && !Number.isNaN(runCfg.velocity);
    const rawV = hasExplicitVel
      ? (runCfg.velocity !== 0 ? runCfg.velocity : (wasActive ? carriedVelocity : 0))
      : carriedVelocity;
    const v0 = vCap * Math.tanh(rawV / vCap);
    lastVelocity = v0;
    const x0 = from - to;

    const lowFreqThrottle = onLowFreq
      ? createLowFreqThrottle((p) => onLowFreq(p, false), { minIntervalMs: 16.6, minDelta: 0.002 })
      : null;

    const myToken = ++cancelToken;
    const callTs = performance.now();
    let originTs = 0;
    let prevRafTs = 0;
    let lastPaintedTs = 0;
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
      if (originTs === 0) {
        const delayMs = now - callTs;
        originTs = delayMs > 32 ? (now - 16.67) : Math.min(callTs, now);
      }
      if (prevRafTs > 0) {
        const dtMs = now - prevRafTs;
        if (!refreshState.probeComplete && dtMs > 3 && dtMs < 40) {
          refreshState.probeSamples.push(dtMs);
          if (refreshState.probeSamples.length >= 8) {
            applyMedianDt(refreshState.probeSamples);
            refreshState.probeComplete = true;
          }
        }
      }
      prevRafTs = now;

      const t = Math.max(0, (now - originTs) / 1000);
      let displacement;
      let velocity;
      if (disc > 1e-4) {
        const omegaD = Math.sqrt(disc);
        const A = x0;
        const B = (v0 + gamma * x0) / omegaD;
        const decay = Math.exp(-gamma * t);
        const cos = Math.cos(omegaD * t);
        const sin = Math.sin(omegaD * t);
        displacement = decay * (A * cos + B * sin);
        velocity = decay * ((-gamma * A + omegaD * B) * cos + (-gamma * B - omegaD * A) * sin);
      } else if (disc >= -1e-4) {
        const A = x0;
        const B = v0 + gamma * x0;
        const decay = Math.exp(-gamma * t);
        displacement = decay * (A + B * t);
        velocity = decay * (B - gamma * (A + B * t));
      } else {
        const r = Math.sqrt(-disc);
        const r1 = -gamma + r;
        const r2 = -gamma - r;
        const c1 = (v0 - r2 * x0) / (r1 - r2);
        const c2 = x0 - c1;
        const e1 = Math.exp(r1 * t);
        const e2 = Math.exp(r2 * t);
        displacement = c1 * e1 + c2 * e2;
        velocity = c1 * r1 * e1 + c2 * r2 * e2;
      }
      const value = to + displacement;
      lastVelocity = velocity;

      const settled = Math.abs(displacement) < cfg.settlePosEps && Math.abs(velocity) < cfg.settleVelEps;

      // 穩鎖 60Hz：高刷（120Hz）螢幕僅於距上幀 < 12.5ms 時跳過半幀，避免 VSync 小抖動連續掉成 30fps
      if (!settled && shouldSkipFrame60Hz(now, lastPaintedTs)) {
        rafId = requestAnimationFrame(step);
        return;
      }
      lastPaintedTs = now;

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
        if (onSettle && myToken === cancelToken) {
          onSettle();
        }
        return;
      }

      if (onHighFreq) onHighFreq(value, velocity);
      if (lowFreqThrottle && mapProgress) {
        lowFreqThrottle.emit(mapProgress(value), false);
      }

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

  if (kind === 'heart-toggle') {
    const btnEl = target;
    const iconEl = o.iconEl || null;
    const isOn = Boolean(o.isOn);
    const iconWrap = (iconEl && typeof iconEl.closest === 'function' && iconEl.closest('.rb-toggle-icon-wrap'))
      || (btnEl ? btnEl.querySelector('.rb-toggle-icon-wrap') : null);
    const rippleEl = (iconWrap && iconWrap.querySelector('.rb-toggle-ripple'))
      || (btnEl ? btnEl.querySelector('.rb-toggle-ripple') : null);

    cancelAnims(btnEl);
    cancelAnims(iconEl);
    cancelAnims(rippleEl);
    if (iconWrap) {
      iconWrap.querySelectorAll('.rb-heart-spark').forEach((sp) => {
        cancelAnims(sp);
        sp.remove();
      });
    }

    if (isOn) {
      if (iconEl && typeof iconEl.animate === 'function') {
        iconEl.animate([
          { transform: 'scale(1) rotate(0deg)', offset: 0 },
          { transform: 'scale(0.72) rotate(-8deg)', offset: 0.16, easing: 'cubic-bezier(0.32, 0, 0.67, 0)' },
          { transform: 'scale(1.34) rotate(6deg)', offset: 0.48, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(0.94) rotate(-2deg)', offset: 0.76, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1) rotate(0deg)', offset: 1 }
        ], { duration: 360, fill: 'none' });
      }
      if (rippleEl && typeof rippleEl.animate === 'function') {
        rippleEl.animate([
          { transform: 'scale(0.45)', opacity: 0.90 },
          { transform: 'scale(1.95)', opacity: 0 }
        ], { duration: 340, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'none' });
      }
      if (iconWrap && !document.hidden && typeof iconWrap.animate === 'function') {
        const isMemory = document.body.classList.contains('is-memory-mode');
        const palette = isMemory
          ? ['#F59E0B', '#D97706', '#FCD34D']
          : ['#FF4D6D', '#FB7185', '#FBBF24'];
        for (let i = 0; i < 6; i++) {
          const sp = document.createElement('span');
          sp.className = 'rb-heart-spark';
          sp.setAttribute('aria-hidden', 'true');
          sp.style.background = palette[i % palette.length];
          iconWrap.appendChild(sp);
          const angle = ((i * 60) - 15) * (Math.PI / 180);
          const radius = (i % 2 === 0) ? 13 : 16;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          const spAnim = sp.animate([
            { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.35)', offset: 0 },
            { opacity: 1, transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(1)`, offset: 0.42 },
            { opacity: 0, transform: `translate3d(${(x * 1.18).toFixed(1)}px, ${(y * 1.18).toFixed(1)}px, 0) scale(0)`, offset: 1 }
          ], { duration: 350, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' });
          const cleanSp = () => { if (sp.isConnected) sp.remove(); };
          spAnim.onfinish = cleanSp;
          spAnim.oncancel = cleanSp;
        }
      }
      if (btnEl && typeof btnEl.animate === 'function') {
        btnEl.animate([
          { transform: 'scale(0.96)', offset: 0 },
          { transform: 'scale(1.025)', offset: 0.44, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
    } else {
      if (iconEl && typeof iconEl.animate === 'function') {
        iconEl.animate([
          { transform: 'scale(1) rotate(0deg)', offset: 0 },
          { transform: 'scale(0.76) rotate(7deg)', offset: 0.38, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1) rotate(0deg)', offset: 1 }
        ], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
      if (btnEl && typeof btnEl.animate === 'function') {
        btnEl.animate([
          { transform: 'scale(0.975)', offset: 0 },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 170, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
    }
    return;
  }

  if (kind === 'toggle') {
    const btnEl = target;
    const iconEl = o.iconEl || null;
    const isOn = Boolean(o.isOn);
    const checkPathEl = o.checkPathEl || null;
    const rippleEl = btnEl ? btnEl.querySelector('.rb-toggle-ripple') : null;

    cancelAnims(btnEl);
    cancelAnims(iconEl);
    cancelAnims(rippleEl);
    cancelAnims(checkPathEl);

    if (isOn) {
      if (iconEl && typeof iconEl.animate === 'function') {
        if (checkPathEl) {
          iconEl.animate([
            { transform: 'scale(0.72)', offset: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1.12)', offset: 0.48, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 220, delay: 0, fill: 'backwards' });
        } else {
          iconEl.animate([
            { transform: 'scale(0.78)', offset: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1.18)', offset: 0.48, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 240, delay: 0, fill: 'backwards' });
        }
      }
      if (btnEl && typeof btnEl.animate === 'function') {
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
        btnEl.animate([
          { transform: 'scale(0.975)', offset: 0 },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 160, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
    }
  }
}

/**
 * 純 GPU WAAPI FLIP 列表重排工具（先批次讀取、再批次寫入，不重建 DOM）
 */
let flipTokenCounter = 0;

export function runFlipTransition(rowMap, firstTopMap, options) {
  if (prefersReducedMotion() || !rowMap || !firstTopMap || firstTopMap.size === 0) return 0;
  const opts = options || {};
  const primaryId = opts.primaryId || null;
  const direction = Number(opts.direction) || 0;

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

  pendingMoves.forEach(({ rowEl, id, dy }) => {
    const myFlipToken = ++flipTokenCounter;
    rowEl._flipToken = myFlipToken;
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
      if (rowEl._flipToken !== myFlipToken) return;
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
// Liquid Glass 雙平台 20ms PWM 分級觸覺引擎（對齊 web-haptics ＋ Apple HIG）
// Android：20ms PWM 脈寬調變還原力度分級
// iOS Safari 17.4–27：視口內 1×1 透明 <input switch> 同步手勢觸發 Taptic Engine
// ============================================================
const PWM_CYCLE_MS = 20;
const MAX_HAPTIC_SEGMENT_MS = 1000;

const HAPTIC_PRESETS = Object.freeze({
  selection: Object.freeze([{ duration: 8, intensity: 0.3 }]),
  rigid: Object.freeze([{ duration: 10, intensity: 1.0 }]),
  light: Object.freeze([{ duration: 15, intensity: 0.4 }]),
  soft: Object.freeze([{ duration: 40, intensity: 0.5 }]),
  medium: Object.freeze([{ duration: 25, intensity: 0.7 }]),
  heavy: Object.freeze([{ duration: 35, intensity: 1.0 }]),
  success: Object.freeze([
    { duration: 30, intensity: 0.5 },
    { delay: 60, duration: 40, intensity: 1.0 }
  ]),
  warning: Object.freeze([
    { duration: 40, intensity: 0.8 },
    { delay: 100, duration: 40, intensity: 0.6 }
  ]),
  error: Object.freeze([
    { duration: 40, intensity: 0.7 },
    { delay: 40, duration: 40, intensity: 0.7 },
    { delay: 40, duration: 40, intensity: 0.9 },
    { delay: 40, duration: 50, intensity: 0.6 }
  ])
});

const HAPTIC_ALIASES = Object.freeze({
  tick: 'selection',
  tap: 'light',
  damped: 'soft',
  snap: 'medium',
  longPress: 'heavy',
  confirm: 'success'
});

// 2A 規範：prefers-reduced-motion 下僅保留關鍵結果震動，停用連續與裝飾性微震
const CRITICAL_HAPTICS_IN_REDUCED_MOTION = new Set(['medium', 'heavy', 'success', 'warning', 'error']);

const IS_IOS_DEVICE = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '');

let iosHapticLabelEl = null;
let lastHapticTs = 0;

function resolveHapticName(name) {
  const raw = String(name || 'selection');
  if (Object.prototype.hasOwnProperty.call(HAPTIC_PRESETS, raw)) return raw;
  if (Object.prototype.hasOwnProperty.call(HAPTIC_ALIASES, raw)) return HAPTIC_ALIASES[raw];
  return 'selection';
}

function compilePwmVibrateArray(segments) {
  const out = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const delay = Math.min(MAX_HAPTIC_SEGMENT_MS, Math.max(0, Math.round(Number(seg.delay) || 0)));
    const duration = Math.min(MAX_HAPTIC_SEGMENT_MS, Math.max(0, Math.round(Number(seg.duration) || 0)));
    const intensity = Math.max(0, Math.min(1, Number(seg.intensity ?? 1)));

    if (delay > 0) {
      if (out.length > 0 && out.length % 2 === 0) {
        out[out.length - 1] += delay;
      } else if (out.length > 0) {
        out.push(delay);
      } else {
        out.push(0, delay);
      }
    }

    if (duration <= 0) continue;

    if (intensity <= 0) {
      if (out.length > 0 && out.length % 2 === 0) {
        out[out.length - 1] += duration;
      } else if (out.length > 0) {
        out.push(duration);
      }
      continue;
    }

    if (intensity >= 0.99 || duration <= 12) {
      if (out.length % 2 === 1) {
        out[out.length - 1] += duration;
      } else {
        out.push(duration);
      }
      continue;
    }

    const onMs = Math.max(1, Math.round(PWM_CYCLE_MS * intensity));
    const offMs = PWM_CYCLE_MS - onMs;
    let remaining = duration;
    while (remaining > 0) {
      const cycleOn = Math.min(onMs, remaining);
      if (out.length % 2 === 1) {
        out[out.length - 1] += cycleOn;
      } else {
        out.push(cycleOn);
      }
      remaining -= cycleOn;
      if (remaining > 0 && offMs > 0) {
        const cycleOff = Math.min(offMs, remaining);
        out.push(cycleOff);
        remaining -= cycleOff;
      }
    }
  }
  return out;
}

function ensureIosHapticBridge() {
  if (iosHapticLabelEl && iosHapticLabelEl.isConnected) return iosHapticLabelEl;
  if (typeof document === 'undefined' || !document.body) return null;
  let wrap = document.getElementById('__iosTapticBridge');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = '__iosTapticBridge';
    wrap.setAttribute('aria-hidden', 'true');
    // iOS 26.5+/27 合規：保留於視口內渲染（禁用 display:none 與 -9999px 畫面外隱藏），阻斷冒泡但不 preventDefault
    wrap.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;z-index:-1;';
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
    wrap.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;z-index:-1;';
    iosHapticLabelEl = document.getElementById('haptic-switch-label');
  }
  return iosHapticLabelEl;
}

export function triggerHaptic(pattern = 'selection', options = null) {
  if (typeof document !== 'undefined' && document.hidden) return false;
  const key = resolveHapticName(pattern);
  if (prefersReducedMotion() && !CRITICAL_HAPTICS_IN_REDUCED_MOTION.has(key)) {
    return false;
  }

  const syncGesture = !options || options.syncGesture !== false;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minGap = key === 'selection' ? (IS_IOS_DEVICE ? 30 : 16) : 24;
  if (now - lastHapticTs < minGap) return false;
  lastHapticTs = now;

  if (!IS_IOS_DEVICE && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      const pwmPattern = compilePwmVibrateArray(HAPTIC_PRESETS[key]);
      if (pwmPattern.length > 0) {
        navigator.vibrate(pwmPattern);
        return true;
      }
    } catch (_) {}
  }

  // iOS Safari 17.4–27 原生 Taptic Engine 橋接：限同步手勢內觸發首拍
  if (IS_IOS_DEVICE && syncGesture) {
    const lbl = ensureIosHapticBridge();
    if (lbl && typeof lbl.click === 'function') {
      try {
        lbl.click();
        return true;
      } catch (_) {}
    }
  }
  return false;
}
