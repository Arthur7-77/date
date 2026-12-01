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
  cooldownTimer: null,
  lastActivityTs: 0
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

/**
 * 速度連動果凍流體形變（起步微縮蓄力 0.95/0.90 → 中段高速拉伸最高 1.12/0.86 → 減速回彈 1/1）
 */
export function computeJellyScale(velocityAbs, launchProgress) {
  const lp = typeof launchProgress === 'number' ? Math.max(0, Math.min(1, launchProgress)) : 1;
  if (lp < 0.16) {
    const k = lp / 0.16;
    const sx = 0.95 + 0.05 * k;
    const sy = 0.90 + 0.10 * k;
    return { sx, sy };
  }
  const speedNorm = Math.min(1, Math.abs(Number(velocityAbs) || 0) / 1.35);
  const sx = 1 + 0.12 * speedNorm;
  const sy = 1 - 0.14 * speedNorm;
  return { sx, sy };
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
const reorderLockListeners = new Set();

export function setReorderLock(locked) {
  const next = Boolean(locked);
  if (reorderLocked === next) return;
  reorderLocked = next;
  Array.from(reorderLockListeners).forEach((fn) => {
    try { fn(next); } catch {}
  });
}

export function isReorderLocked() {
  return reorderLocked;
}

export function onReorderLockChange(callback) {
  if (typeof callback !== 'function') return () => {};
  reorderLockListeners.add(callback);
  return () => reorderLockListeners.delete(callback);
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    if (dts.length >= 3) {
      dts.sort((a, b) => a - b);
      const medianDt = dts[Math.floor(dts.length / 2)];
      vrrState.isHighRefresh = medianDt < 11;
      vrrState.detectedHz = vrrState.isHighRefresh ? 120 : 60;
    }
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
  vrrState.lastActivityTs = performance.now();
  if (!vrrState.probeComplete && dtMs > 3 && dtMs < 40) {
    vrrState.probeSamples.push(dtMs);
    if (vrrState.probeSamples.length >= 6) {
      const sorted = vrrState.probeSamples.toSorted((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      vrrState.isHighRefresh = median < 11;
      vrrState.detectedHz = vrrState.isHighRefresh ? 120 : 60;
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

export function getVrrDiagnostics() {
  return {
    detectedHz: vrrState.detectedHz,
    isHighRefresh: vrrState.isHighRefresh,
    thermalLock60: vrrState.thermalLock60,
    activeMotions: Array.from(activeMotionTokens)
  };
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
    emit(rawP, force, extraArg) {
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
      callback(p, extraArg);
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
 * Web VRR 解析解彈簧驅動器（On-Demand 0fps 休眠＋120Hz 尾韻/過載整數分頻 stride=2＋雙軌分頻）
 * 預設抽屜從容節奏：stiffness = 215, damping = 23.5（~520ms–600ms，無中途氣墊煞車牆）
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
    }
  }

  function start(runCfg) {
    stop();
    const cfg = Object.assign({}, baseCfg, runCfg || {});
    const from = Number(cfg.from) || 0;
    const to = Number(cfg.to) || 0;
    const onHighFreq = typeof cfg.onHighFreq === 'function' ? cfg.onHighFreq : null;
    const onLowFreq = typeof cfg.onLowFreq === 'function' ? cfg.onLowFreq : null;
    const mapProgress = typeof cfg.mapProgress === 'function' ? cfg.mapProgress : null;
    const onSettle = typeof cfg.onSettle === 'function' ? cfg.onSettle : null;

    if (prefersReducedMotion()) {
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
    const rawV = Number(cfg.velocity) || 0;
    // 雙曲正切柔和限速，移除飛行中途煞車牆，維持連續動量
    const v0 = vCap * Math.tanh(rawV / vCap);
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
      { transform: 'scale3d(0.95, 0.90, 1)', offset: 0 },
      { transform: 'scale3d(1.12, 0.86, 1)', offset: 0.38 },
      { transform: 'scale3d(0.985, 1.02, 1)', offset: 0.74 },
      { transform: 'scale3d(1, 1, 1)', offset: 1 }
    ], { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.0)', fill: 'none' });
    return;
  }

  if (kind === 'directional-enter') {
    if (!target || typeof target.animate !== 'function') return;
    const dir = Number(o.direction) || 1; // +1 從右滑入, -1 從左滑入
    const offsetPx = (dir >= 0 ? 22 : -22);
    cancelAnims(target);
    target.animate([
      { transform: `translate3d(${offsetPx}px, 0, 0)`, opacity: 0.2 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 }
    ], { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
    return;
  }

  if (kind === 'badge-roll') {
    if (!target || typeof target.animate !== 'function') return;
    const dir = Number(o.direction) || -1;
    const startY = dir < 0 ? 7 : -7;
    cancelAnims(target);
    target.animate([
      { opacity: 0, transform: `translate3d(0, ${startY}px, 0) scale(0.92)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
    ], { duration: 360, easing: 'cubic-bezier(0.26, 1.16, 0.42, 1)', fill: 'none' });
    return;
  }

  if (kind === 'optical-release') {
    if (!target || typeof target.animate !== 'function') return;
    cancelAnims(target);
    target.animate([
      { transform: 'scale(0.96)' },
      { transform: 'scale(1.02)' },
      { transform: 'scale(1)' }
    ], { duration: 280, easing: 'cubic-bezier(0.26, 1.16, 0.42, 1)', fill: 'none' });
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
        // 內核圖示保留清脆 12ms 微延遲彈性回饋
        if (checkPathEl) {
          // 已納入圓形打勾彈性變形（scale: 0.6 -> 1.2 -> 1）
          iconEl.animate([
            { transform: 'scale(0.6)', offset: 0, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            { transform: 'scale(1.2)', offset: 0.45, easing: 'cubic-bezier(0.33, 0, 0.2, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 280, delay: 12, fill: 'backwards' });
        } else {
          // 想去愛心 Spring 彈跳（scale: 1 -> 0.72 -> 1.28 -> 0.96 -> 1）
          iconEl.animate([
            { transform: 'scale(1)', offset: 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
            { transform: 'scale(0.72)', offset: 0.2, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            { transform: 'scale(1.28)', offset: 0.52, easing: 'cubic-bezier(0.33, 0, 0.2, 1)' },
            { transform: 'scale(0.96)', offset: 0.78, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' },
            { transform: 'scale(1)', offset: 1 }
          ], { duration: 380, delay: 12, fill: 'backwards' });
        }
      }
      if (btnEl && typeof btnEl.animate === 'function') {
        // 單段釋放：自 pointerdown 輕壓的 0.965 無縫銜接 -> 1.022 -> 1（不再出現回正後二次下壓）
        btnEl.animate([
          { transform: 'scale(0.965)', offset: 0, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1.022)', offset: 0.46, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'scale(1)', offset: 1 }
        ], { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
      }
      if (rippleEl && typeof rippleEl.animate === 'function') {
        if (colorVar) rippleEl.style.borderColor = colorVar;
        rippleEl.animate([
          { transform: 'scale(0.65)', opacity: 0.48 },
          { transform: 'scale(1.85)', opacity: 0 }
        ], { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'none' });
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
  let animatedCount = 0;

  rowMap.forEach((rowEl, id) => {
    const oldTop = firstTopMap.get(id);
    if (!rowEl || typeof oldTop !== 'number' || typeof rowEl.animate !== 'function') return;
    const newTop = rowEl.getBoundingClientRect().top;
    const dy = oldTop - newTop;
    if (Math.abs(dy) <= 0.5) return;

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
    ], { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });

    const cleanup = () => {
      rowEl.style.position = '';
      rowEl.style.zIndex = '';
      if (isPrimary && cardEl) cardEl.classList.remove('rb-flip-moving');
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
    animatedCount++;
  });

  return animatedCount;
}

// ============================================================
// 統一雙平台克制分級震動引擎（LIQUID_GLASS.md 鐵律四）
// Android 克制衰減微脈衝 ＋ iOS 17.4+ 原生 <input switch> 同步手勢 Taptic
// ============================================================
const HAPTIC_PATTERNS = Object.freeze({
  tick: [6],
  snap: [10],
  damped: [9, 24, 5],
  confirm: [12, 28, 15],
  longPress: [10]
});

let iosHapticLabelEl = null;
let lastHapticTs = 0;
let lastHapticMeta = { pattern: '', ts: 0, count: 0 };

function ensureIosHapticBridge() {
  if (iosHapticLabelEl && iosHapticLabelEl.isConnected) return iosHapticLabelEl;
  if (typeof document === 'undefined' || !document.body) return null;
  let wrap = document.getElementById('__iosTapticBridge');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = '__iosTapticBridge';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;z-index:-1;';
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

export function triggerHaptic(pattern = 'tick', options = null) {
  const key = Object.prototype.hasOwnProperty.call(HAPTIC_PATTERNS, pattern) ? pattern : 'tick';
  const syncGesture = !options || options.syncGesture !== false;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minGap = key === 'tick' ? 16 : 24;
  if (now - lastHapticTs < minGap) return false;
  lastHapticTs = now;
  lastHapticMeta = { pattern: key, ts: Date.now(), count: lastHapticMeta.count + 1 };

  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  if (!isIOS && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(HAPTIC_PATTERNS[key]);
      return true;
    } catch (_) {}
  }

  // iOS Safari / iPhone 15 Pro 原生 Taptic Engine 輕震橋接：
  // 嚴格限定於同步手勢事件內（pointerdown / pointermove / pointerup / click）呼叫，禁止於 setTimeout 內觸發
  if (isIOS && syncGesture) {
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

export function getHapticDiagnostics() {
  return { ...lastHapticMeta, hasIosBridge: Boolean(document.getElementById('__iosTapticBridge')) };
}
