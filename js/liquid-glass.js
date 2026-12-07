// ============================================================
// 原生 Zero-Build 雙軌液態玻璃光學引擎（js/liquid-glass.js）
// 靈感核心：@samasante/liquid-glass（4 象限對稱 SDF、1D Dome LUT、彎月液唇、
//           RGB 主角色散、淺底 sheenDark 暗緣、WebKit 六大鐵律與觸碰液化物理）
//
// 軌 A（Chromium 外殼即時折射）：backdrop-filter: blur(...) saturate(...) url(#lg-shell-...)
//   - Safari / Firefox 維持 Tier 1 低模糊清透高光 ＋ 外圍暗髮絲線（絕不離屏複製地圖 DOM）
// 軌 B（全平台含 iOS Safari 自包含控制項原地透鏡）：filter: url(#lg-ctrl-...)
//   - 分段滑塊、開關圓鈕、長按滑選游標於按壓／拖曳液化時即時啟用，靜止釋放回 0fps
// ============================================================

import {
  applyCappedRubberBand,
  createLensWobble,
  prefersReducedMotion,
  triggerHaptic
} from './physics.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DISPERSION_SPREAD = 0.22;
const ERF_K = Math.sqrt(Math.PI);

const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
const isIOS = /iPhone|iPad|iPod/i.test(ua);
const isWebKit = typeof navigator !== 'undefined' &&
  /AppleWebKit/i.test(ua) &&
  (!/Chrome|Chromium|Edg|OPR/i.test(ua) || /iPhone|iPad|iPod|CriOS|EdgiOS|FxiOS|OPiOS/i.test(ua));

const supportsBackdropUrl = (() => {
  if (typeof navigator === 'undefined' || isIOS) return false;
  const brands = navigator.userAgentData?.brands;
  if (Array.isArray(brands) && brands.length > 0) {
    return brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand));
  }
  return /\b(?:Chrome|Chromium|Edg|OPR)\//.test(ua) && !/\b(?:CriOS|EdgiOS|FxiOS|OPiOS|Firefox)\b/.test(ua);
})();

const solidMediaQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)')
  : null;

const hoverMediaQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(hover: hover) and (pointer: fine)')
  : null;

const SHELL_PRESETS = Object.freeze({
  header: Object.freeze({
    frost: 6,
    saturate: 1.48,
    strength: 0.042,
    depth: 0.42,
    curvature: 0.22,
    bend: 0.42,
    bendWidth: 0.16,
    dispersion: 0,
    specular: 0.92,
    sheen: 0.28,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.08,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: true,
    mapSize: 224
  }),
  capsule: Object.freeze({
    frost: 5,
    saturate: 1.50,
    strength: 0.055,
    depth: 0.55,
    curvature: 0.34,
    bend: 0.48,
    bendWidth: 0.18,
    dispersion: 0.16,
    specular: 1.0,
    sheen: 0.34,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.10,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: true,
    mapSize: 192
  }),
  popover: Object.freeze({
    frost: 7,
    saturate: 1.48,
    strength: 0.040,
    depth: 0.38,
    curvature: 0.20,
    bend: 0.38,
    bendWidth: 0.14,
    dispersion: 0,
    specular: 0.88,
    sheen: 0.26,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.08,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: true,
    mapSize: 224
  }),
  hero: Object.freeze({
    frost: 6,
    saturate: 1.52,
    strength: 0.048,
    depth: 0.46,
    curvature: 0.28,
    bend: 0.46,
    bendWidth: 0.16,
    dispersion: 0.24,
    specular: 1.0,
    sheen: 0.34,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.12,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: true,
    mapSize: 256
  }),
  obsidian: Object.freeze({
    frost: 6,
    saturate: 1.55,
    strength: 0.052,
    depth: 0.50,
    curvature: 0.30,
    bend: 0.44,
    bendWidth: 0.18,
    dispersion: 0,
    specular: 1.05,
    sheen: 0.38,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.12,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 192
  }),
  lens: Object.freeze({
    frost: 0.4,
    saturate: 1.15,
    strength: 0.075,
    depth: 0.62,
    curvature: 0.54,
    bend: 0.48,
    bendWidth: 0.18,
    dispersion: 0.26,
    specular: 0.55,
    sheen: 0.36,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.14,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 160
  })
});

// ------------------------------------------------------------
// 數學與 4 象限對稱 SDF 光學貼圖生成器（源自 @samasante/liquid-glass）
// ------------------------------------------------------------
const erf = (x) => Math.tanh(ERF_K * x);

const domeGradientMean = (radius, halfExtent) =>
  halfExtent > 0 ? (radius - Math.sqrt(Math.max(0, radius * radius - halfExtent * halfExtent))) / halfExtent : 0;

function computeDomeConstants(capDepth, halfW, halfH) {
  const cap = Math.max(0.01, Math.min(capDepth, Math.max(0.5, Math.min(halfW, halfH) - 1)));
  const Rx = (halfW * halfW + cap * cap) / (2 * cap);
  const Ry = (halfH * halfH + cap * cap) / (2 * cap);
  const meanX = domeGradientMean(Rx, halfW);
  const meanY = domeGradientMean(Ry, halfH);
  return {
    Rx,
    Ry,
    scaleX: meanX > 0 ? 0.5 / meanX : 1,
    scaleY: meanY > 0 ? 0.5 / meanY : 1
  };
}

function domeGradient(distance, radius, scale) {
  const inside = Math.min(distance, radius * (1 - 1e-3));
  return (inside / Math.sqrt(Math.max(1e-6, radius * radius - inside * inside))) * scale;
}

const encodeAxis = (signed) => Math.max(0, Math.min(255, ((0.5 + signed) * 255 + 0.5) | 0));
const encodeSpec = (spec) => Math.max(128, Math.min(255, (127 * spec + 128 + 0.5) | 0));

const opticalMapCache = new Map();
const MAX_MAP_CACHE = 36;
const generatorsBySize = new Map();

function getMapGenerator(size) {
  if (generatorsBySize.has(size)) return generatorsBySize.get(size);
  let canvas = null;
  let ctx = null;
  let image = null;
  const gen = {
    generate(shape) {
      if (typeof document === 'undefined') return '';
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        ctx = canvas.getContext('2d');
        if (!ctx) return '';
        image = ctx.createImageData(size, size);
      }

      const {
        halfW,
        halfH,
        borderRadius,
        depth,
        curvature,
        bend,
        bendWidth,
        sheen,
        sheenWidth,
        sheenFalloff,
        sheenAngle,
        glow,
        glowSpread,
        glowFalloff
      } = shape;

      const data = image.data;
      const half = size >> 1;
      const minHalf = Math.max(1, Math.min(halfW, halfH));
      const radius = Math.max(0, Math.min(borderRadius, minHalf));
      const depthPx = Math.min(depth * minHalf, Math.max(0.5, minHalf - 0.5));
      const innerHalfW = Math.max(0, halfW - depthPx);
      const innerHalfH = Math.max(0, halfH - depthPx);
      const innerRadius = Math.max(0, Math.min(borderRadius, Math.min(innerHalfW, innerHalfH)));
      const falloff = depthPx > 0 ? Math.SQRT1_2 / depthPx : 1e6;

      const angle = (sheenAngle * Math.PI) / 180;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const edgeInv = sheenWidth > 0 ? 1 / sheenWidth : 0;
      const glowReachInv = 1 / Math.max(2, glowSpread * minHalf);
      const stepX = (2 * halfW) / size;
      const stepY = (2 * halfH) / size;
      const invW = 1 / Math.max(1, halfW);
      const invH = 1 / Math.max(1, halfH);

      const hasDome = curvature > 0;
      const dome = hasDome ? computeDomeConstants(curvature * minHalf, halfW, halfH) : null;
      const hasEdgeRefract = bend > 0;
      const erInv = 1 / Math.max(2, bendWidth * minHalf);

      // 1D 拱頂查表
      let domeLutX = null;
      let domeLutY = null;
      if (hasDome && dome) {
        domeLutX = new Float32Array(half);
        domeLutY = new Float32Array(half);
        for (let i = 0; i < half; i++) {
          const px = Math.abs((i + 0.5) * stepX - halfW);
          const py = Math.abs((i + 0.5) * stepY - halfH);
          domeLutX[i] = domeGradient(px, dome.Rx, dome.scaleX);
          domeLutY[i] = domeGradient(py, dome.Ry, dome.scaleY);
        }
      }

      const writePixel = (px, py, dx, dy, oxNorm, oyNorm, specBase) => {
        // 依四象限位置計算方向性鏡面高光（R/G 鏡射位移，B 保留 45° 方向光感）
        let spec = specBase;
        if (spec > 0) {
          const dot = oxNorm * cosA + oyNorm * sinA;
          const dirWeight = Math.max(0.08, 0.5 + 0.5 * dot);
          spec = Math.min(1, specBase * dirWeight);
        }
        const idx = (py * size + px) * 4;
        data[idx] = encodeAxis(dx);
        data[idx + 1] = encodeAxis(dy);
        data[idx + 2] = encodeSpec(spec);
        data[idx + 3] = 255;
      };

      for (let py = 0; py < half; py++) {
        const ly = (py + 0.5) * stepY - halfH; // 負值（左上象限）
        const ay = -ly;
        const qy = ay - (halfH - radius);
        const iqy = ay - (innerHalfH - innerRadius);
        const oyNorm = ly * invH;

        for (let px = 0; px < half; px++) {
          const lx = (px + 0.5) * stepX - halfW; // 負值（左上象限）
          const ax = -lx;
          const qx = ax - (halfW - radius);
          const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;

          let dx = 0;
          let dy = 0;
          let specBase = 0;

          if (sdf <= 0) {
            const inset = -sdf;
            const iqx = ax - (innerHalfW - innerRadius);
            const innerSdf = Math.hypot(Math.max(iqx, 0), Math.max(iqy, 0)) + Math.min(Math.max(iqx, iqy), 0) - innerRadius;
            // erf 平坦中央門控（中央區 innerSdf <= 0 時平順衰減歸零，確保文字清晰）
            const gate = innerSdf > 0 ? erf(innerSdf * falloff) : 0;

            if (gate > 1e-4) {
              // 近似法向量（朝內指向中心）
              const nx = qx > 0 && qy > 0 ? -lx / Math.hypot(qx, qy) : (qx >= qy ? 1 : 0);
              const ny = qx > 0 && qy > 0 ? -ly / Math.hypot(qx, qy) : (qy > qx ? 1 : 0);
              const len = Math.hypot(nx, ny) || 1;
              const ux = -nx / len;
              const uy = -ny / len;

              // 彎月面液唇曲線：6.75 * s^2 * (1 - s)
              let lip = 0;
              if (hasEdgeRefract) {
                const s = Math.max(0, Math.min(1, 1 - inset * erInv));
                lip = bend * 6.75 * s * s * (1 - s);
              }

              const domex = domeLutX ? domeLutX[px] : 0;
              const domey = domeLutY ? domeLutY[py] : 0;

              dx = (ux * lip - domex * 0.45) * gate;
              dy = (uy * lip - domey * 0.45) * gate;
              dx = Math.max(-0.5, Math.min(0.5, dx));
              dy = Math.max(-0.5, Math.min(0.5, dy));
            }

            // 鏡面高光 ＋ 內發光
            const rimT = Math.max(0, 1 - inset * edgeInv);
            const rimVal = sheen * Math.pow(rimT, sheenFalloff);
            const glowT = Math.max(0, 1 - inset * glowReachInv);
            const glowVal = glow * Math.pow(glowT, glowFalloff);
            specBase = Math.min(1, rimVal + glowVal);
          }

          const oxNorm = lx * invW;
          const rx = size - 1 - px;
          const ry = size - 1 - py;

          // 四象限鏡射寫入：X 鏡射反轉 dx，Y 鏡射反轉 dy
          writePixel(px, py, dx, dy, oxNorm, oyNorm, specBase);
          writePixel(rx, py, -dx, dy, -oxNorm, oyNorm, specBase);
          writePixel(px, ry, dx, -dy, oxNorm, -oyNorm, specBase);
          writePixel(rx, ry, -dx, -dy, -oxNorm, -oyNorm, specBase);
        }
      }

      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL();
    }
  };
  generatorsBySize.set(size, gen);
  return gen;
}

function getCachedOpticalMap(presetName, w, h, radius) {
  const preset = SHELL_PRESETS[presetName] || SHELL_PRESETS.header;
  const qw = Math.max(8, Math.round(w / 2) * 2);
  const qh = Math.max(8, Math.round(h / 2) * 2);
  const qr = Math.max(0, Math.round(radius));
  const key = `${presetName}:${qw}x${qh}:r${qr}`;
  const existing = opticalMapCache.get(key);
  if (existing) return existing;

  const gen = getMapGenerator(preset.mapSize);
  const url = gen.generate({
    halfW: qw / 2,
    halfH: qh / 2,
    borderRadius: qr,
    depth: preset.depth,
    curvature: preset.curvature,
    bend: preset.bend,
    bendWidth: preset.bendWidth,
    sheen: preset.sheen,
    sheenWidth: preset.sheenWidth,
    sheenFalloff: preset.sheenFalloff,
    sheenAngle: preset.sheenAngle,
    glow: preset.glow,
    glowSpread: preset.glowSpread,
    glowFalloff: preset.glowFalloff
  });

  if (opticalMapCache.size >= MAX_MAP_CACHE) {
    const oldestKey = opticalMapCache.keys().next().value;
    if (oldestKey) opticalMapCache.delete(oldestKey);
  }
  opticalMapCache.set(key, url);
  return url;
}

// ------------------------------------------------------------
// 共用 SVG <defs> 容器與濾鏡管線建構
// ------------------------------------------------------------
let svgDefsHost = null;
let filterVersionCounter = 1;

function ensureSvgDefsHost() {
  if (svgDefsHost && svgDefsHost.isConnected) return svgDefsHost;
  if (typeof document === 'undefined' || !document.body) return null;
  let svg = document.getElementById('lgOpticalSvgDefs');
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'lgOpticalSvgDefs';
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;overflow:hidden;';
    document.body.appendChild(svg);
  }
  svgDefsHost = svg;
  return svgDefsHost;
}

function createSvgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
  }
  return el;
}

function populateFilterElement(filterEl, cfg) {
  const {
    id,
    boxW,
    boxH,
    feX = 0,
    feY = 0,
    feW,
    feH,
    dispScale,
    dispersion = 0,
    specular = 1,
    sheenDark = true,
    specularFromRawMap = false,
    mapUrl
  } = cfg;

  const isMemory = typeof document !== 'undefined' && document.body?.classList.contains('is-memory-mode');
  const margin = Math.ceil(Math.abs(dispScale) * (dispersion > 0 ? 1.25 : 1) * 0.5 + 24);
  filterEl.setAttribute('id', id);
  filterEl.setAttribute('filterUnits', 'userSpaceOnUse');
  filterEl.setAttribute('x', String(-margin));
  filterEl.setAttribute('y', String(-margin));
  filterEl.setAttribute('width', String(Math.ceil(boxW + margin * 2)));
  filterEl.setAttribute('height', String(Math.ceil(boxH + margin * 2)));
  filterEl.setAttribute('color-interpolation-filters', 'sRGB');

  while (filterEl.firstChild) filterEl.removeChild(filterEl.firstChild);

  filterEl.appendChild(createSvgEl('feFlood', {
    'flood-color': 'rgb(128,128,128)',
    'flood-opacity': '1',
    result: 'mapBg'
  }));

  const feImg = createSvgEl('feImage', {
    href: mapUrl,
    x: feX,
    y: feY,
    width: feW,
    height: feH,
    preserveAspectRatio: 'none',
    result: 'rawMap'
  });
  filterEl.appendChild(feImg);

  filterEl.appendChild(createSvgEl('feComposite', {
    in: 'rawMap',
    in2: 'mapBg',
    operator: 'over',
    result: 'map'
  }));

  if (dispersion > 0) {
    // 透過 A_out=1 ＋ 最終以 dispG 做 operator="in" 遮罩還原單倍 Alpha，避免半透明軌道三倍 Alpha 變暗發黑
    filterEl.appendChild(createSvgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: (dispScale * (1 + DISPERSION_SPREAD * dispersion)).toFixed(2),
      xChannelSelector: 'R',
      yChannelSelector: 'G'
    }));
    filterEl.appendChild(createSvgEl('feColorMatrix', {
      type: 'matrix',
      values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1',
      result: 'refractR'
    }));

    filterEl.appendChild(createSvgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: (dispScale * (1 + DISPERSION_SPREAD * 0.5 * dispersion)).toFixed(2),
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: 'dispG'
    }));
    filterEl.appendChild(createSvgEl('feColorMatrix', {
      in: 'dispG',
      type: 'matrix',
      values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1',
      result: 'refractG'
    }));

    filterEl.appendChild(createSvgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: (dispScale * (1 - DISPERSION_SPREAD * 0.5 * dispersion)).toFixed(2),
      xChannelSelector: 'R',
      yChannelSelector: 'G'
    }));
    filterEl.appendChild(createSvgEl('feColorMatrix', {
      type: 'matrix',
      values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0 1',
      result: 'refractB'
    }));

    filterEl.appendChild(createSvgEl('feComposite', {
      in: 'refractR',
      in2: 'refractG',
      operator: 'arithmetic',
      k1: 0, k2: 1, k3: 1, k4: 0,
      result: 'refractRG'
    }));
    filterEl.appendChild(createSvgEl('feComposite', {
      in: 'refractRG',
      in2: 'refractB',
      operator: 'arithmetic',
      k1: 0, k2: 1, k3: 1, k4: 0,
      result: 'refractRGB'
    }));
    filterEl.appendChild(createSvgEl('feComposite', {
      in: 'refractRGB',
      in2: 'dispG',
      operator: 'in',
      result: 'lensOut'
    }));
  } else {
    filterEl.appendChild(createSvgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: dispScale.toFixed(2),
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: 'lensOut'
    }));
  }

  const spec = Math.max(0, Math.min(1.5, specular));
  if (spec > 0) {
    const specInput = specularFromRawMap ? 'rawMap' : 'map';
    if (sheenDark) {
      // 淺底乘算暗緣（sheenDark）：柔和壓深外圍髮絲邊防止沒入亮白地圖底
      const darkGain = isMemory ? 0.24 * spec : 0.18 * spec;
      const offset = (1 + (128 * darkGain) / 255).toFixed(4);
      filterEl.appendChild(createSvgEl('feColorMatrix', {
        in: specInput,
        type: 'matrix',
        values: `0 0 ${(-darkGain).toFixed(4)} 0 ${offset}  0 0 ${(-darkGain).toFixed(4)} 0 ${offset}  0 0 ${(-darkGain).toFixed(4)} 0 ${offset}  0 0 0 0 1`,
        result: 'sheenMask'
      }));
      filterEl.appendChild(createSvgEl('feComposite', {
        in: 'sheenMask',
        in2: 'lensOut',
        operator: 'arithmetic',
        k1: 1, k2: 0, k3: 0, k4: 0,
        result: 'lensOut'
      }));
    } else {
      filterEl.appendChild(createSvgEl('feColorMatrix', {
        in: specInput,
        type: 'matrix',
        values: `0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 ${(-128 / 255).toFixed(4)}`,
        result: 'sheenMask'
      }));
      filterEl.appendChild(createSvgEl('feComposite', {
        in: 'sheenMask',
        in2: 'lensOut',
        operator: 'arithmetic',
        k1: 0, k2: spec.toFixed(3), k3: 1, k4: 0,
        result: 'lensOut'
      }));
    }
  }

  return feImg;
}

// ------------------------------------------------------------
// 軌 A：Chromium 外殼即時折射管理器（blur -> saturate -> url）
// ------------------------------------------------------------
const registeredShells = new Map();
let shellUidCounter = 0;

function isElementVisibleForGlass(el) {
  if (!el || !el.isConnected) return false;
  if (el.classList.contains('hidden')) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.classList.contains('rb-header-popover') && !el.classList.contains('is-open')) return false;
  if (el.id === 'spotActionMenuPopover' && !el.classList.contains('is-open')) return false;
  if (el.id === 'lgScrubPickerPopover' && !el.classList.contains('is-open')) return false;
  if (el.id === 'statusMicroPill' && !el.classList.contains('is-visible')) return false;
  if (el.id === 'shareQuickImportPanel') {
    const modal = document.getElementById('shareQuickImportModal');
    if (!modal || !modal.classList.contains('is-open')) return false;
  }
  const modalParent = el.closest('.rb-modal-backdrop');
  if (modalParent && !modalParent.classList.contains('is-open')) return false;
  if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return false;
  return true;
}

function updateSingleShell(entry) {
  const { el, presetName, filterEl, uid } = entry;
  const solidDisabled = Boolean(solidMediaQuery?.matches);
  if (!supportsBackdropUrl || solidDisabled || !isElementVisibleForGlass(el)) {
    if (el.classList.contains('is-refracting')) {
      el.classList.remove('is-refracting');
      el.style.removeProperty('backdrop-filter');
      el.style.removeProperty('-webkit-backdrop-filter');
    }
    return;
  }

  const rect = el.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w < 16 || h < 16) return;

  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return;
  const r = parseFloat(cs.borderTopLeftRadius) || 18;

  // 若尺寸未變且已掛載則跳過重建（避免拖曳／重繪震盪）
  if (entry.lastW === w && entry.lastH === h && entry.lastR === Math.round(r) && el.classList.contains('is-refracting')) {
    return;
  }
  entry.lastW = w;
  entry.lastH = h;
  entry.lastR = Math.round(r);

  const preset = SHELL_PRESETS[presetName] || SHELL_PRESETS.header;
  const mapUrl = getCachedOpticalMap(presetName, w, h, r);
  if (!mapUrl) return;

  const norm = Math.sqrt((w * w + h * h) / 2);
  const dispScale = preset.strength * norm;
  const filterId = `lg-shell-${uid}-v${++filterVersionCounter}`;

  populateFilterElement(filterEl, {
    id: filterId,
    boxW: w,
    boxH: h,
    feX: 0,
    feY: 0,
    feW: w,
    feH: h,
    dispScale,
    dispersion: preset.dispersion,
    specular: preset.specular,
    sheenDark: preset.sheenDark,
    specularFromRawMap: false,
    mapUrl
  });

  // 嚴守濾鏡順序：blur() saturate() 在前，url(#...) 在後，確保高光與液唇銳利清晰
  const filterValue = `blur(${preset.frost}px) saturate(${preset.saturate}) url(#${filterId})`;
  el.style.backdropFilter = filterValue;
  el.style.setProperty('-webkit-backdrop-filter', filterValue);
  el.classList.add('is-refracting');
}

export function registerOuterShell(el, presetName = 'header') {
  if (!el || registeredShells.has(el)) return;
  const host = ensureSvgDefsHost();
  if (!host) return;
  const uid = ++shellUidCounter;
  const filterEl = createSvgEl('filter', { id: `lg-shell-${uid}-v0` });
  host.appendChild(filterEl);

  const entry = {
    el,
    presetName,
    uid,
    filterEl,
    lastW: 0,
    lastH: 0,
    lastR: -1,
    debounceTimer: null,
    ro: null
  };

  if (typeof ResizeObserver === 'function') {
    entry.ro = new ResizeObserver(() => {
      if (entry.debounceTimer) clearTimeout(entry.debounceTimer);
      entry.debounceTimer = setTimeout(() => {
        entry.debounceTimer = null;
        updateSingleShell(entry);
      }, 90);
    });
    entry.ro.observe(el);
  }

  registeredShells.set(el, entry);
  updateSingleShell(entry);
}

export function refreshShellGlass(target) {
  if (!target) {
    registeredShells.forEach((entry) => updateSingleShell(entry));
    return;
  }
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) return;
  const entry = registeredShells.get(el);
  if (entry) {
    entry.lastW = 0; // 允許重新評估開關狀態
    updateSingleShell(entry);
  }
}

export function syncGlassTheme() {
  opticalMapCache.clear();
  registeredShells.forEach((entry) => {
    entry.lastW = 0;
    updateSingleShell(entry);
  });
}

// ------------------------------------------------------------
// 軌 B：全平台含 iOS Safari 自包含控制項原地透鏡（遵守 WebKit 六大鐵律）
// ------------------------------------------------------------
const trackBLenses = new Map();
let ctrlUidCounter = 0;

function getWebKitZoomCompensation() {
  if (!isWebKit || typeof window === 'undefined' || !(window.innerWidth > 0) || !(window.outerWidth > 0)) {
    return 1;
  }
  const ratio = window.outerWidth / window.innerWidth;
  return ratio > 0.25 && ratio < 4 ? ratio : 1;
}

function updateInPlaceLensFilter(state, geom) {
  const { containerEl, filterEl, uid, mode } = state;
  if (Boolean(solidMediaQuery?.matches) || prefersReducedMotion()) {
    containerEl.style.removeProperty('filter');
    containerEl.style.removeProperty('-webkit-filter');
    return;
  }

  const boxW = Math.max(1, geom.boxW);
  const boxH = Math.max(1, geom.boxH);
  const lensX = geom.lensX;
  const lensY = geom.lensY;
  const lensW = Math.max(8, geom.lensW);
  const lensH = Math.max(8, geom.lensH);
  const lensR = Math.max(2, geom.lensR);
  const stretch = Math.max(0, Math.min(0.34, geom.stretch || 0));

  // WebKit 鐵律 3 & 5：WebKit 鎖定 filterResolution=1 與視口 zoom 補償
  const zoomComp = getWebKitZoomCompensation();
  const stretchedW = lensW * (1 + 0.16 * stretch);
  const stretchedH = lensH * (1 - 0.08 * stretch);
  const offsetX = lensX - (stretchedW - lensW) * 0.5;
  const offsetY = lensY - (stretchedH - lensH) * 0.5;

  const mapUrl = getCachedOpticalMap('lens', stretchedW, stretchedH, lensR);
  if (!mapUrl) return;

  const norm = Math.sqrt((stretchedW * stretchedW + stretchedH * stretchedH) / 2);
  const baseStrength = mode === 'switch' ? 0.095 : 0.070;
  const dispScale = baseStrength * norm * zoomComp;
  const filterId = `lg-ctrl-${uid}-v${++filterVersionCounter}`;

  // WebKit 鐵律 1 & 2：不搬動套 filter 的來源元素，改寫 <feImage> x/y/w/h + specularFromRawMap=isWebKit
  populateFilterElement(filterEl, {
    id: filterId,
    boxW,
    boxH,
    feX: offsetX.toFixed(1),
    feY: offsetY.toFixed(1),
    feW: stretchedW.toFixed(1),
    feH: stretchedH.toFixed(1),
    dispScale,
    dispersion: SHELL_PRESETS.lens.dispersion,
    specular: SHELL_PRESETS.lens.specular,
    sheenDark: SHELL_PRESETS.lens.sheenDark,
    specularFromRawMap: isWebKit,
    mapUrl
  });

  const urlStr = `url(#${filterId})`;
  containerEl.style.filter = urlStr;
  containerEl.style.setProperty('-webkit-filter', urlStr);
}

function clearInPlaceLensFilter(state) {
  if (!state) return;
  state.active = false;
  if (state.containerEl) {
    state.containerEl.style.removeProperty('filter');
    state.containerEl.style.removeProperty('-webkit-filter');
  }
  if (state.thumbEl) {
    state.thumbEl.classList.remove('is-liquefying');
    state.thumbEl.style.removeProperty('--lg-lens-sx');
    state.thumbEl.style.removeProperty('--lg-lens-sy');
  }
}

function ensureControlLensState(containerEl, thumbEl, mode) {
  if (!containerEl) return null;
  if (trackBLenses.has(containerEl)) return trackBLenses.get(containerEl);
  const host = ensureSvgDefsHost();
  if (!host) return null;

  const uid = ++ctrlUidCounter;
  const filterEl = createSvgEl('filter', { id: `lg-ctrl-${uid}-v0` });
  host.appendChild(filterEl);

  // WebKit 鐵律 4：來源容器須鎖定明確 px 高度 ＋ overflow: hidden; contain: paint
  if (mode === 'segmented') {
    const h = containerEl.offsetHeight;
    if (h > 0) containerEl.style.height = `${h}px`;
    containerEl.style.contain = 'paint';
  }

  const state = {
    containerEl,
    thumbEl,
    mode,
    uid,
    filterEl,
    active: false,
    lastProgress: 0,
    lastBoxW: 0,
    lastBoxH: 0,
    lastThumbW: 0,
    lastThumbH: 0,
    lastThumbR: 12,
    stretch: 0,
    wobble: null
  };

  state.wobble = createLensWobble({
    onUpdate(stretch, settled) {
      state.stretch = stretch;
      if (thumbEl) {
        if (stretch > 0.002) {
          const sx = (1 + 0.18 * stretch).toFixed(4);
          const sy = (1 - 0.10 * stretch).toFixed(4);
          thumbEl.style.setProperty('--lg-lens-sx', sx);
          thumbEl.style.setProperty('--lg-lens-sy', sy);
        } else {
          thumbEl.style.removeProperty('--lg-lens-sx');
          thumbEl.style.removeProperty('--lg-lens-sy');
        }
      }
      if (state.active) {
        updateSegmentedLensMotion(containerEl.id, {
          active: !settled || state.hold > 0,
          progress: state.lastProgress,
          hold: state.hold
        });
      }
    }
  });

  trackBLenses.set(containerEl, state);
  return state;
}

/**
 * 供 sheet.js / app.js 同步更新分段滑塊的軌 B 原地透鏡與水銀彈性拉伸
 */
export function updateSegmentedLensMotion(containerId, opts) {
  if (!containerId) return;
  const containerEl = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  const state = trackBLenses.get(containerEl);
  if (!state) return;

  const cfg = opts || {};
  const active = Boolean(cfg.active);
  const rawProgress = Number(cfg.progress);
  const progress = Math.max(0, Math.min(1, Number.isFinite(rawProgress) ? rawProgress : state.lastProgress));
  const hold = Math.max(0, Number(cfg.hold) || 0);
  state.hold = hold;
  state.lastProgress = progress;

  if (!active || Boolean(solidMediaQuery?.matches)) {
    state.wobble.setHold(0);
    if (!state.wobble.isActive()) {
      clearInPlaceLensFilter(state);
    } else {
      state.active = false;
      state.thumbEl?.classList.remove('is-liquefying');
    }
    return;
  }

  const wasActive = state.active;
  state.active = true;
  if (!wasActive || !state.lastBoxW) {
    state.lastBoxW = containerEl.offsetWidth || 132;
    state.lastBoxH = containerEl.offsetHeight || 28;
    const tEl = state.thumbEl;
    state.lastThumbW = (tEl && tEl.offsetWidth) || Math.round(state.lastBoxW * 0.48);
    state.lastThumbH = (tEl && tEl.offsetHeight) || Math.max(20, state.lastBoxH - 6);
    state.lastThumbR = state.lastThumbH / 2;
  }

  state.thumbEl?.classList.add('is-liquefying');
  state.wobble.setHold(hold);
  state.wobble.pushPosition(progress * state.lastBoxW);

  const travel = Math.max(0, state.lastBoxW - state.lastThumbW - 6);
  const lensX = 3 + travel * progress;
  const lensY = Math.max(0, (state.lastBoxH - state.lastThumbH) * 0.5);

  updateInPlaceLensFilter(state, {
    boxW: state.lastBoxW,
    boxH: state.lastBoxH,
    lensX,
    lensY,
    lensW: state.lastThumbW,
    lensH: state.lastThumbH,
    lensR: state.lastThumbR,
    stretch: state.stretch
  });
}

function attachSwitchLiquefy(btnEl, trackSelector, knobSelector, isPressedFn) {
  if (!btnEl) return;
  const trackEl = btnEl.querySelector(trackSelector);
  const knobEl = btnEl.querySelector(knobSelector);
  if (!trackEl || !knobEl) return;

  const state = ensureControlLensState(trackEl, knobEl, 'switch');
  if (!state) return;

  // WebKit 鐵律 4：switch 軌道給明確 px 高度，允許 knob via scale 視覺突出但不鎖死外層圓鈕
  const rectH = trackEl.offsetHeight || 18;
  trackEl.style.height = `${rectH}px`;

  const startLiquefy = () => {
    if (btnEl.disabled || Boolean(solidMediaQuery?.matches)) return;
    knobEl.classList.add('is-liquefying');
    triggerHaptic('soft', { syncGesture: true });

    const isOn = Boolean(isPressedFn(btnEl));
    const boxW = trackEl.offsetWidth || 32;
    const boxH = trackEl.offsetHeight || 18;
    const knobSize = knobEl.offsetWidth || 14;
    const expandedSize = knobSize * 1.38;
    const travel = Math.max(0, boxW - knobSize - 4);
    const baseX = 2 + (isOn ? travel : 0);

    state.active = true;
    updateInPlaceLensFilter(state, {
      boxW,
      boxH,
      lensX: baseX - (expandedSize - knobSize) * 0.5,
      lensY: (boxH - expandedSize) * 0.5,
      lensW: expandedSize,
      lensH: expandedSize,
      lensR: expandedSize / 2,
      stretch: 0.14
    });
  };

  const endLiquefy = () => {
    knobEl.classList.remove('is-liquefying');
    clearInPlaceLensFilter(state);
  };

  btnEl.addEventListener('pointerdown', startLiquefy, { passive: true });
  btnEl.addEventListener('pointerup', endLiquefy, { passive: true });
  btnEl.addEventListener('pointercancel', endLiquefy, { passive: true });
  btnEl.addEventListener('pointerleave', endLiquefy, { passive: true });
}

function attachSegmentedPointerLiquefy(containerEl, thumbEl) {
  if (!containerEl || !thumbEl) return;
  const state = ensureControlLensState(containerEl, thumbEl, 'segmented');
  if (!state) return;

  // 監聽非 sheet.js 接管的輕量分段器點擊液化（如步行/開車、Google/Apple 導航、平板分頁）
  if (containerEl.id === 'mobileExpandedSegmented') return;

  const getProgressFromActive = () => {
    const btns = Array.from(containerEl.querySelectorAll('button'));
    if (btns.length <= 1) return 0;
    const activeIdx = btns.findIndex((b) =>
      b.classList.contains('is-active') ||
      b.getAttribute('aria-pressed') === 'true' ||
      b.getAttribute('aria-selected') === 'true'
    );
    return Math.max(0, activeIdx) / (btns.length - 1);
  };

  let isDown = false;
  containerEl.addEventListener('pointerdown', (e) => {
    isDown = true;
    state.wobble.resetPosition(e.clientX || 0);
    updateSegmentedLensMotion(containerEl.id, {
      active: true,
      progress: getProgressFromActive(),
      hold: 0.14
    });
    triggerHaptic('soft', { syncGesture: true });
  }, { passive: true });

  const release = () => {
    if (!isDown) return;
    isDown = false;
    setTimeout(() => {
      updateSegmentedLensMotion(containerEl.id, {
        active: false,
        progress: getProgressFromActive(),
        hold: 0
      });
    }, 180);
  };

  containerEl.addEventListener('pointerup', release, { passive: true });
  containerEl.addEventListener('pointercancel', release, { passive: true });
}

// ------------------------------------------------------------
// 指尖由內點亮 ＋ 桌機指標邊緣高光跟隨（純 GPU opacity）
// ------------------------------------------------------------
function attachPointerSpecular() {
  if (typeof document === 'undefined') return;
  const targetSelector = '.rb-map-circle-tool, .rb-header-chip, .rb-spot-modal-close, .lg-btn-light-primary, .lg-btn-light-subtle';
  let activePressedEl = null;
  let hoverTargetEl = null;
  let hoverRafId = 0;
  let lastHoverEvent = null;

  document.addEventListener('pointerdown', (e) => {
    const el = e.target?.closest?.(targetSelector);
    if (!el || el.disabled) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const gx = (((e.clientX - rect.left) / rect.width) * 100).toFixed(1);
      const gy = (((e.clientY - rect.top) / rect.height) * 100).toFixed(1);
      el.style.setProperty('--lg-glow-x', `${gx}%`);
      el.style.setProperty('--lg-glow-y', `${gy}%`);
    }
    el.classList.add('is-lg-pressed');
    activePressedEl = el;
  }, { passive: true });

  const clearPressed = () => {
    if (activePressedEl) {
      activePressedEl.classList.remove('is-lg-pressed');
      activePressedEl = null;
    }
  };
  document.addEventListener('pointerup', clearPressed, { passive: true });
  document.addEventListener('pointercancel', clearPressed, { passive: true });

  if (hoverMediaQuery?.matches) {
    document.addEventListener('pointermove', (e) => {
      const el = e.target?.closest?.(targetSelector);
      if (!el) return;
      hoverTargetEl = el;
      lastHoverEvent = e;
      if (hoverRafId) return;
      hoverRafId = requestAnimationFrame(() => {
        hoverRafId = 0;
        if (!hoverTargetEl || !lastHoverEvent) return;
        const rect = hoverTargetEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const rx = (((lastHoverEvent.clientX - rect.left) / rect.width) * 100).toFixed(1);
          const ry = (((lastHoverEvent.clientY - rect.top) / rect.height) * 100).toFixed(1);
          hoverTargetEl.style.setProperty('--lg-glow-x', `${rx}%`);
          hoverTargetEl.style.setProperty('--lg-glow-y', `${ry}%`);
        }
      });
    }, { passive: true });
  }
}

// ------------------------------------------------------------
// 全域初始化入口
// ------------------------------------------------------------
let initialized = false;

export function initLiquidGlassEngine() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  ensureSvgDefsHost();

  // 1. 註冊軌 A 外殼（僅 Chromium 會實際啟用 backdrop-filter: blur saturate url）
  const shellBindings = [
    ['#appHeader', 'header'],
    ['#mobileMapFloatingTools .rb-map-float-capsule', 'capsule'],
    ['.rb-map-zoom-btn', 'capsule'],
    ['#headerPopoverPortal .rb-header-popover', 'popover'],
    ['#spotActionMenuPopover', 'popover'],
    ['#lgScrubPickerPopover', 'popover'],
    ['#spotModal .rb-modal-panel', 'popover'],
    ['#navProviderPromptPanel', 'popover'],
    ['#shareQuickImportPanel', 'hero'],
    ['#statusMicroPill', 'obsidian']
  ];
  shellBindings.forEach(([sel, preset]) => {
    document.querySelectorAll(sel).forEach((el) => registerOuterShell(el, preset));
  });

  // 2. 註冊軌 B 自包含控制項原地透鏡（Android Chrome + iOS Safari 通用）
  attachSegmentedPointerLiquefy(
    document.getElementById('mobileExpandedSegmented'),
    document.getElementById('mobileExpandedTabIndicator')
  );
  attachSegmentedPointerLiquefy(
    document.getElementById('mobileTravelModeSegmented'),
    document.getElementById('mobileTravelModeIndicator')
  );
  attachSegmentedPointerLiquefy(
    document.getElementById('travelModeSegmented'),
    document.getElementById('travelModeIndicator')
  );
  attachSegmentedPointerLiquefy(
    document.getElementById('roleNavTrack'),
    document.getElementById('roleNavSliderThumb')
  );
  attachSegmentedPointerLiquefy(
    document.getElementById('mobileTabSegmented'),
    document.getElementById('mobileTabIndicator')
  );

  attachSwitchLiquefy(
    document.getElementById('menuCheckBtn'),
    '.rb-route-switch-track',
    '.rb-route-switch-knob',
    (btn) => btn.getAttribute('aria-pressed') === 'true'
  );
  attachSwitchLiquefy(
    document.getElementById('rolePushToggleBtn'),
    '.rb-push-switch-track',
    '.rb-push-switch-knob',
    (btn) => btn.getAttribute('aria-checked') === 'true'
  );

  // 3. 註冊指尖由內點亮與指標高光跟隨
  attachPointerSpecular();

  // 4. 監聽系統無障礙透明度／對比變化，立即降級回 Tier 0
  if (solidMediaQuery) {
    const handleA11yChange = () => {
      registeredShells.forEach((entry) => updateSingleShell(entry));
      if (solidMediaQuery.matches) {
        trackBLenses.forEach((state) => clearInPlaceLensFilter(state));
      }
    };
    if (typeof solidMediaQuery.addEventListener === 'function') {
      solidMediaQuery.addEventListener('change', handleA11yChange);
    }
  }
}

export { applyCappedRubberBand };
