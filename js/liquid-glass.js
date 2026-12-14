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
  isMotionBusy,
  LIQUID_SPRINGS,
  onMotionIdle,
  prefersReducedMotion,
  rubberBandHyperbolic,
  shouldSkipFrame60Hz,
  stepSpring,
  triggerHaptic
} from './physics.js';
import { attachGlassTabsLens } from './glass-lens.js';
import { getGlassEngine } from './vendor-glass-engine.js';
import { attachGlassSwitch } from './glass-switch.js';
import {
  openDetailGlassPopup,
  closeDetailGlassPopup,
  openHeaderGlassPopup,
  closeHeaderGlassPopup,
  setDetailGlassPopupSolidMode
} from './glass-popup.js';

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
    frost: 1.4,
    saturate: 1.92,
    strength: 0.115,
    depth: 0.36,
    curvature: 0.24,
    bend: 0.90,
    bendWidth: 0.28,
    dispersion: 0,
    specular: 1.32,
    sheen: 0.62,
    sheenWidth: 3.5,
    sheenFalloff: 1.4,
    sheenAngle: 45,
    glow: 0.16,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 128
  }),
  capsule: Object.freeze({
    frost: 1.6,
    saturate: 2.02,
    strength: 0.19,
    depth: 0.54,
    curvature: 0.36,
    bend: 0.95,
    bendWidth: 0.38,
    dispersion: 0.16,
    specular: 1.38,
    sheen: 0.72,
    sheenWidth: 4.2,
    sheenFalloff: 1.35,
    sheenAngle: 45,
    glow: 0.18,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 112
  }),
  sheet: Object.freeze({
    frost: 3.2,
    saturate: 1.78,
    strength: 0.09,
    depth: 0.22,
    curvature: 0.18,
    bend: 0.94,
    bendWidth: 0.15,
    dispersion: 0,
    specular: 1.46,
    sheen: 0.78,
    sheenWidth: 3.8,
    sheenFalloff: 1.35,
    sheenAngle: 45,
    glow: 0.16,
    glowSpread: 1,
    glowFalloff: 0.48,
    sheenDark: false,
    mapSize: 96
  }),
  popover: Object.freeze({
    frost: 2.8,
    saturate: 2.08,
    strength: 0.23,
    depth: 0.54,
    curvature: 0.40,
    bend: 0.96,
    bendWidth: 0.40,
    dispersion: 0.14,
    specular: 1.32,
    sheen: 0.76,
    sheenWidth: 5.2,
    sheenFalloff: 1.35,
    sheenAngle: 45,
    glow: 0.14,
    glowSpread: 0.34,
    glowFalloff: 1.2,
    sheenDark: false,
    mapSize: 160,
    maxDispScale: 92,
    maxBBoxDisp: 0.20
  }),
  hero: Object.freeze({
    frost: 1.6,
    saturate: 1.92,
    strength: 0.110,
    depth: 0.38,
    curvature: 0.28,
    bend: 0.88,
    bendWidth: 0.26,
    dispersion: 0.16,
    specular: 1.32,
    sheen: 0.60,
    sheenWidth: 3.5,
    sheenFalloff: 1.4,
    sheenAngle: 45,
    glow: 0.18,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 128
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
    mapSize: 128
  }),
  lens: Object.freeze({
    frost: 0.3,
    saturate: 1.25,
    strength: 0.095,
    depth: 0.64,
    curvature: 0.56,
    bend: 0.58,
    bendWidth: 0.22,
    dispersion: 0.22,
    specular: 0.72,
    sheen: 0.44,
    sheenWidth: 3,
    sheenFalloff: 1.5,
    sheenAngle: 45,
    glow: 0.16,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 128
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
      const bezelPx = Math.min(44, Math.max(12, bendWidth * minHalf));
      const erInv = 1 / bezelPx;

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
              // 精準朝內指向中心的法向量（左上象限 inX >= 0, inY >= 0，確保 4 象限皆對稱向內取樣折彎）
              let inX = 0;
              let inY = 0;
              if (qx > 0 && qy > 0) {
                const cornerLen = Math.hypot(qx, qy) || 1;
                inX = qx / cornerLen;
                inY = qy / cornerLen;
              } else if (qx >= qy) {
                inX = 1;
                inY = 0;
              } else {
                inX = 0;
                inY = 1;
              }

              // 凸透鏡液唇邊緣折射曲線：僅沿 Bezel 弧緣平滑折彎，中央區歸零保文字銳利
              let lip = 0;
              if (hasEdgeRefract && inset < bezelPx) {
                const s = Math.max(0, Math.min(1, 1 - inset * erInv));
                lip = bend * (0.58 * s * s + 0.42 * 6.75 * s * s * (1 - s));
              }

              const domex = domeLutX ? domeLutX[px] : 0;
              const domey = domeLutY ? domeLutY[py] : 0;

              dx = inX * lip * 0.48 + domex * 0.24 * gate;
              dy = inY * lip * 0.48 + domey * 0.24 * gate;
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
    useObjectBBox = false,
    maxBBoxDisp = 0.14,
    mapUrl
  } = cfg;

  const isMemory = typeof document !== 'undefined' && document.body?.classList.contains('is-memory-mode');
  filterEl.setAttribute('id', id);
  if (useObjectBBox) {
    filterEl.setAttribute('filterUnits', 'objectBoundingBox');
    filterEl.setAttribute('primitiveUnits', 'objectBoundingBox');
    if (maxBBoxDisp > 0.14) {
      filterEl.setAttribute('x', '-0.12');
      filterEl.setAttribute('y', '-0.12');
      filterEl.setAttribute('width', '1.24');
      filterEl.setAttribute('height', '1.24');
    } else {
      filterEl.setAttribute('x', '-0.06');
      filterEl.setAttribute('y', '-0.06');
      filterEl.setAttribute('width', '1.12');
      filterEl.setAttribute('height', '1.12');
    }
  } else {
    const margin = Math.ceil(Math.abs(dispScale) * (dispersion > 0 ? 1.25 : 1) * 0.5 + 24);
    filterEl.setAttribute('filterUnits', 'userSpaceOnUse');
    filterEl.setAttribute('primitiveUnits', 'userSpaceOnUse');
    filterEl.setAttribute('x', String(-margin));
    filterEl.setAttribute('y', String(-margin));
    filterEl.setAttribute('width', String(Math.ceil(boxW + margin * 2)));
    filterEl.setAttribute('height', String(Math.ceil(boxH + margin * 2)));
  }
  filterEl.setAttribute('color-interpolation-filters', 'sRGB');

  while (filterEl.firstChild) filterEl.removeChild(filterEl.firstChild);

  filterEl.appendChild(createSvgEl('feFlood', {
    'flood-color': 'rgb(128,128,128)',
    'flood-opacity': '1',
    result: 'mapBg'
  }));

  const feImg = createSvgEl('feImage', {
    href: mapUrl,
    x: useObjectBBox ? '0' : feX,
    y: useObjectBBox ? '0' : feY,
    width: useObjectBBox ? '1' : feW,
    height: useObjectBBox ? '1' : feH,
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

  const effDispScale = useObjectBBox
    ? Math.min(maxBBoxDisp, dispScale / Math.max(boxW, boxH, 1))
    : dispScale;
  const fmtScale = (s) => (useObjectBBox ? s.toFixed(4) : s.toFixed(2));

  if (dispersion > 0) {
    // 透過 A_out=1 ＋ 最終以 dispG 做 operator="in" 遮罩還原單倍 Alpha，避免半透明軌道三倍 Alpha 變暗發黑
    filterEl.appendChild(createSvgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: fmtScale(effDispScale * (1 + DISPERSION_SPREAD * dispersion)),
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
      scale: fmtScale(effDispScale * (1 + DISPERSION_SPREAD * 0.5 * dispersion)),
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
      scale: fmtScale(effDispScale * (1 - DISPERSION_SPREAD * 0.5 * dispersion)),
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
      scale: fmtScale(effDispScale),
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: 'lensOut'
    }));
  }

  const spec = Math.max(0, Math.min(1.85, specular));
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
  if (
    el.classList.contains('rb-header-popover')
    && (!el.classList.contains('is-open') || ((el.dataset.lgWebglPopup === '1' || el.dataset.lgLiveGlassPopup === '1') && el.dataset.lgSelectState !== 'open'))
  ) return false;
  if (el.id === 'spotActionMenuGlass') {
    const pop = document.getElementById('spotActionMenuPopover');
    if (!pop || pop.dataset.lgMenuState !== 'open') return false;
  }
  if (el.id === 'lgScrubPickerPopover' && !el.classList.contains('is-open')) return false;
  if (el.id === 'shareQuickImportPanel') {
    const modal = document.getElementById('shareQuickImportModal');
    if (!modal || !modal.classList.contains('is-open')) return false;
  }
  const modalParent = el.closest('.rb-modal-backdrop');
  if (modalParent && !modalParent.classList.contains('is-open')) return false;
  if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return false;
  return true;
}

function readShellMeasure(entry) {
  const { el } = entry;
  const solidDisabled = Boolean(solidMediaQuery?.matches);
  if (!supportsBackdropUrl || solidDisabled || !isElementVisibleForGlass(el)) {
    return { visible: false };
  }
  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
  if (w < 16 || h < 16) return { visible: null };
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return { visible: null };
  const r = parseFloat(cs.borderTopLeftRadius) || 18;
  return { visible: true, w, h, r };
}

function applyShellMeasure(entry, m) {
  const { el, presetName, filterEl, uid } = entry;
  if (m.visible === false) {
    if (el.classList.contains('is-refracting')) {
      el.classList.remove('is-refracting');
      el.style.removeProperty('backdrop-filter');
      el.style.removeProperty('-webkit-backdrop-filter');
    }
    return;
  }
  if (m.visible !== true) return;

  const { w, h, r } = m;
  const qr = Math.round(r);
  // 若尺寸未變且已掛載則跳過重建（避免拖曳／重繪震盪）；若由預熱層交棒且尚未掛 is-refracting，直接重用同一 filterId
  if (entry.lastW === w && entry.lastH === h && entry.lastR === qr) {
    if (el.classList.contains('is-refracting')) return;
    if (entry.lastFilterValue) {
      el.style.backdropFilter = entry.lastFilterValue;
      el.style.setProperty('-webkit-backdrop-filter', entry.lastFilterValue);
      el.classList.add('is-refracting');
      return;
    }
  }
  entry.lastW = w;
  entry.lastH = h;
  entry.lastR = qr;

  const preset = SHELL_PRESETS[presetName] || SHELL_PRESETS.header;
  const mapUrl = getCachedOpticalMap(presetName, w, h, r);
  if (!mapUrl) return;

  const norm = Math.sqrt((w * w + h * h) / 2);
  const rawDispScale = preset.strength * norm;
  const dispCap = preset.maxDispScale || (presetName === 'sheet' ? 40 : 68);
  const dispScale = Math.min(dispCap, rawDispScale);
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
    useObjectBBox: true,
    maxBBoxDisp: preset.maxBBoxDisp || 0.14,
    mapUrl
  });

  // 嚴守濾鏡順序：blur() saturate() 在前，url(#...) 在後，確保高光與液唇銳利清晰
  const filterValue = `blur(${preset.frost}px) saturate(${preset.saturate}) url(#${filterId})`;
  entry.lastFilterValue = filterValue;
  el.style.backdropFilter = filterValue;
  el.style.setProperty('-webkit-backdrop-filter', filterValue);
  el.classList.add('is-refracting');
}

function updateSingleShell(entry) {
  applyShellMeasure(entry, readShellMeasure(entry));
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
    lastFilterValue: '',
    debounceTimer: null,
    idleUnsub: null,
    ro: null
  };

  if (typeof ResizeObserver === 'function') {
    entry.ro = new ResizeObserver(() => {
      if (entry.debounceTimer) clearTimeout(entry.debounceTimer);
      entry.debounceTimer = setTimeout(() => {
        entry.debounceTimer = null;
        if (isMotionBusy()) {
          if (!entry.idleUnsub) {
            entry.idleUnsub = onMotionIdle(() => {
              if (entry.idleUnsub) {
                entry.idleUnsub();
                entry.idleUnsub = null;
              }
              updateSingleShell(entry);
            });
          }
          return;
        }
        updateSingleShell(entry);
      }, 90);
    });
    entry.ro.observe(el);
  }

  registeredShells.set(el, entry);
}

export function refreshShellGlass(target) {
  if (!target) {
    // 批次讀取全部外殼幾何，再統一套用 SVG／backdrop-filter 寫入（零讀寫交錯）
    const snapshot = [];
    registeredShells.forEach((entry) => {
      snapshot.push([entry, readShellMeasure(entry)]);
    });
    for (let i = 0; i < snapshot.length; i++) {
      applyShellMeasure(snapshot[i][0], snapshot[i][1]);
    }
    return;
  }
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) return;
  const entry = registeredShells.get(el);
  if (entry) {
    if (el.classList.contains('is-refracting') || !entry.lastFilterValue) {
      entry.lastW = 0; // 允許重新評估開關狀態
      entry.lastFilterValue = '';
    }
    updateSingleShell(entry);
  }
}

export function prepareShellOpticalFilter(target) {
  if (!supportsBackdropUrl || Boolean(solidMediaQuery?.matches)) return '';
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) return '';
  const entry = registeredShells.get(el);
  if (!entry) return '';

  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
  if (w < 16 || h < 16) return '';

  const cs = getComputedStyle(el);
  const rawRadius = parseFloat(cs.borderTopLeftRadius);
  const r = Number.isFinite(rawRadius) && rawRadius > 0 ? Math.round(rawRadius) : 28;
  if (entry.lastW === w && entry.lastH === h && entry.lastR === r && entry.lastFilterValue) {
    return entry.lastFilterValue;
  }

  const preset = SHELL_PRESETS[entry.presetName] || SHELL_PRESETS.header;
  const mapUrl = getCachedOpticalMap(entry.presetName, w, h, r);
  if (!mapUrl) return '';

  const norm = Math.sqrt((w * w + h * h) / 2);
  const rawDispScale = preset.strength * norm;
  const dispCap = preset.maxDispScale || (entry.presetName === 'sheet' ? 40 : 68);
  const dispScale = Math.min(dispCap, rawDispScale);
  const filterId = `lg-shell-${entry.uid}-v${++filterVersionCounter}`;

  populateFilterElement(entry.filterEl, {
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
    useObjectBBox: true,
    maxBBoxDisp: preset.maxBBoxDisp || 0.14,
    mapUrl
  });

  const filterValue = `blur(${preset.frost}px) saturate(${preset.saturate}) url(#${filterId})`;
  entry.lastW = w;
  entry.lastH = h;
  entry.lastR = r;
  entry.lastFilterValue = filterValue;
  return filterValue;
}

export function syncGlassTheme() {
  opticalMapCache.clear();
  registeredShells.forEach((entry) => {
    entry.lastW = 0;
    entry.lastFilterValue = '';
    updateSingleShell(entry);
  });
  glassTabControllers.forEach((ctrl) => ctrl.refreshTheme());
  glassSwitchControllers.forEach((ctrl) => ctrl.refreshTheme());
}

// ------------------------------------------------------------
// 軌 B：全平台含 iOS Safari 自包含開關原地透鏡 ＋ GlassTabs / GlassSwitch 真 WebGL2 引擎
// ------------------------------------------------------------
const trackBLenses = new Map();
const glassTabControllers = new Map();
const glassSwitchControllers = new Map();
const PILL_TAB_IDS = new Set([
  'mobileExpandedSegmented',
  'mobileTravelModeSegmented',
  'travelModeSegmented',
  'mobileTabSegmented'
]);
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
  const stretch = Math.max(0, Math.min(0.34, geom.stretch || 0));
  const scaleX = Number.isFinite(geom.scaleX) ? Math.max(0.1, geom.scaleX) : (1 + 0.16 * stretch);
  const scaleY = Number.isFinite(geom.scaleY) ? Math.max(0.1, geom.scaleY) : (1 - 0.08 * stretch);
  const lensR = Math.max(2, geom.lensR * Math.min(scaleX, scaleY));

  // WebKit 鐵律 3 & 5：WebKit 鎖定 filterResolution=1 與視口 zoom 補償
  const zoomComp = getWebKitZoomCompensation();
  const stretchedW = Math.max(8, lensW * scaleX);
  const stretchedH = Math.max(8, lensH * scaleY);
  const offsetX = lensX - (stretchedW - lensW) * 0.5;
  const offsetY = lensY - (stretchedH - lensH) * 0.5;

  const mapUrl = getCachedOpticalMap('lens', stretchedW, stretchedH, lensR);
  if (!mapUrl) return;

  const clearFactor = Number.isFinite(geom.clear) ? Math.max(0.06, Math.min(1, geom.clear)) : 1;
  const norm = Math.sqrt((stretchedW * stretchedW + stretchedH * stretchedH) / 2);
  const baseStrength = (mode === 'switch' ? 0.095 : 0.072) * clearFactor;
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
    specular: SHELL_PRESETS.lens.specular * clearFactor,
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
}

function ensureControlLensState(containerEl, thumbEl, mode) {
  if (!containerEl) return null;
  if (trackBLenses.has(containerEl)) return trackBLenses.get(containerEl);
  const host = ensureSvgDefsHost();
  if (!host) return null;

  const uid = ++ctrlUidCounter;
  const filterEl = createSvgEl('filter', { id: `lg-ctrl-${uid}-v0` });
  host.appendChild(filterEl);

  const state = {
    containerEl,
    thumbEl,
    mode,
    uid,
    filterEl,
    active: false
  };

  trackBLenses.set(containerEl, state);
  return state;
}

/**
 * 供 sheet.js 同步更新抽屜分頁膠囊（#mobileExpandedSegmented）於內容橫滑時的真 WebGL2 GlassLens 位置
 */
export function updateSegmentedLensMotion(containerId, opts) {
  if (!containerId) return;
  const containerEl = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  const ctrl = glassTabControllers.get(containerEl);
  if (!ctrl || typeof ctrl.setExternalProgress !== 'function') return;
  const cfg = opts || {};
  ctrl.setExternalProgress(cfg.progress, {
    active: Boolean(cfg.active),
    pressed: Boolean(cfg.pressed),
    traveling: Boolean(cfg.traveling),
    immediate: Boolean(cfg.immediate)
  });
}

export function refreshSegmentedLensBounds(containerId) {
  if (!containerId) return;
  const containerEl = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  const ctrl = glassTabControllers.get(containerEl);
  if (ctrl && typeof ctrl.refreshBounds === 'function') {
    ctrl.refreshBounds();
  }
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

  const FLICK = { speed: 0.11, window: 80 };
  let drag = null;
  let clearClickSuppressTimer = 0;

  const suppressOneNativeClick = () => {
    const blocker = (ev) => {
      ev.stopImmediatePropagation();
      ev.preventDefault();
    };
    btnEl.addEventListener('click', blocker, { capture: true, once: true });
    if (clearClickSuppressTimer) clearTimeout(clearClickSuppressTimer);
    clearClickSuppressTimer = setTimeout(() => {
      btnEl.removeEventListener('click', blocker, true);
      clearClickSuppressTimer = 0;
    }, 55);
  };

  const renderSwitchLens = (frac, isDragging) => {
    const boxW = trackEl.offsetWidth || 32;
    const boxH = trackEl.offsetHeight || 18;
    const knobSize = knobEl.offsetWidth || 14;
    const expandedSize = knobSize * 1.38;
    const travel = Math.max(0, boxW - knobSize - 4);
    const clampedFrac = Math.max(0, Math.min(1, frac));
    const baseX = 2 + clampedFrac * travel;

    state.active = true;
    updateInPlaceLensFilter(state, {
      boxW,
      boxH,
      lensX: baseX - (expandedSize - knobSize) * 0.5,
      lensY: (boxH - expandedSize) * 0.5,
      lensW: expandedSize,
      lensH: expandedSize,
      lensR: expandedSize / 2,
      stretch: isDragging ? 0.18 : 0.14
    });
  };

  const startLiquefy = (e) => {
    if (btnEl.disabled || Boolean(solidMediaQuery?.matches)) return;
    knobEl.classList.add('is-liquefying');
    triggerHaptic('soft', { syncGesture: true });

    const isOn = Boolean(isPressedFn(btnEl));
    const boxW = trackEl.offsetWidth || 32;
    const knobSize = knobEl.offsetWidth || 14;
    const travel = Math.max(0, boxW - knobSize - 4);
    const cx = e.clientX || 0;
    const cy = e.clientY || 0;
    drag = {
      id: e.pointerId,
      startX: cx,
      startY: cy,
      startOn: isOn,
      travel,
      frac: isOn ? 1 : 0,
      moved: false,
      trail: [{ x: cx, t: performance.now() }]
    };

    renderSwitchLens(isOn ? 1 : 0, false);
  };

  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const cx = e.clientX || 0;
    const cy = e.clientY || 0;
    const dx = cx - drag.startX;
    const dy = cy - drag.startY;
    const now = performance.now();

    drag.trail.push({ x: cx, t: now });
    while (drag.trail.length > 2 && now - drag.trail[0].t > FLICK.window) {
      drag.trail.shift();
    }

    if (!drag.moved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.25) {
        drag = null;
        knobEl.style.translate = '';
        knobEl.classList.remove('is-liquefying');
        clearInPlaceLensFilter(state);
        return;
      }
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      drag.moved = true;
    }

    const startOffset = drag.startOn ? drag.travel : 0;
    const nextPx = Math.max(0, Math.min(drag.travel, startOffset + dx));
    drag.frac = drag.travel > 0 ? nextPx / drag.travel : (drag.startOn ? 1 : 0);
    knobEl.style.translate = `${(nextPx - startOffset).toFixed(2)}px 0px`;
    renderSwitchLens(drag.frac, true);
  };

  const endLiquefy = (e) => {
    const activeDrag = drag && (!e || e.pointerId === drag.id) ? drag : null;
    if (activeDrag) drag = null;

    knobEl.style.translate = '';
    knobEl.classList.remove('is-liquefying');
    clearInPlaceLensFilter(state);

    if (activeDrag && activeDrag.moved && e && e.type === 'pointerup') {
      const now = performance.now();
      const first = activeDrag.trail[0] || { x: activeDrag.startX, t: now };
      const span = now - first.t;
      const speed = span > 0 && span <= FLICK.window * 2 ? ((e.clientX || 0) - first.x) / span : 0;
      const nextOn = Math.abs(speed) >= FLICK.speed ? speed > 0 : activeDrag.frac > 0.5;
      if (nextOn !== activeDrag.startOn) {
        btnEl.click();
        suppressOneNativeClick();
      } else {
        suppressOneNativeClick();
      }
      if (!prefersReducedMotion() && typeof knobEl.animate === 'function') {
        knobEl.animate(
          [
            { scale: '1.14 0.92' },
            { scale: '1 1' }
          ],
          { duration: 220, easing: 'cubic-bezier(0.22, 1.08, 0.36, 1)', fill: 'none' }
        );
      }
    }
  };

  btnEl.addEventListener('pointerdown', startLiquefy, { passive: true });
  btnEl.addEventListener('pointermove', onMove, { passive: true });
  btnEl.addEventListener('pointerup', endLiquefy, { passive: true });
  btnEl.addEventListener('pointercancel', endLiquefy, { passive: true });
}

function attachSegmentedPointerLiquefy(containerEl, thumbEl) {
  if (!containerEl || !thumbEl) return null;
  const ctrl = attachGlassTabsLens(containerEl, thumbEl, {
    pill: PILL_TAB_IDS.has(containerEl.id)
  });
  if (ctrl) glassTabControllers.set(containerEl, ctrl);
  return ctrl;
}

/**
 * 供 app.js / sheet.js 驅動全站 4 組分段控制項（清單｜詳情、交通方式、導航偏好、深淺外觀）真 WebGL2 GlassLens
 */
export function animateSegmentedTabTo(containerId, activeBtn, opts) {
  if (!containerId || !activeBtn) return false;
  const containerEl = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  const ctrl = glassTabControllers.get(containerEl);
  if (!ctrl || typeof ctrl.syncToButton !== 'function') return false;
  ctrl.syncToButton(activeBtn, { immediate: Boolean(opts?.immediate) });
  return true;
}

export function warmGlassTabsEngine(options) {
  const phase = options && options.phase ? options.phase : 'all';
  if (phase === 'all' || phase === 'gpu') {
    try {
      getGlassEngine()?.warmUpGpu?.();
    } catch (_) {}
  }
  if (phase === 'all' || phase === 'tabs') {
    glassTabControllers.forEach((ctrl) => {
      if (ctrl && typeof ctrl.warmUp === 'function') {
        ctrl.warmUp();
      }
    });
  }
}

// ------------------------------------------------------------
// 指尖由內點亮 ＋ 桌機指標邊緣高光跟隨（純 GPU opacity）
// ------------------------------------------------------------
function attachPointerSpecular() {
  if (typeof document === 'undefined') return;
  const targetSelector = '.rb-map-circle-tool, .rb-header-chip, .rb-spot-modal-close, .lg-btn-light-primary, .lg-btn-light-subtle:not(.rb-detail-edit-btn), .lg-btn-gem, .lg-btn-dark, #roleSwitcherPillBtn';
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
    let cachedHoverRect = null;
    let cachedHoverEl = null;
    let lastRectTs = 0;
    document.addEventListener('pointermove', (e) => {
      const el = e.target?.closest?.(targetSelector);
      if (!el) return;
      hoverTargetEl = el;
      lastHoverEvent = e;
      if (hoverRafId) return;
      hoverRafId = requestAnimationFrame((now) => {
        hoverRafId = 0;
        if (!hoverTargetEl || !lastHoverEvent) return;
        if (cachedHoverEl !== hoverTargetEl || now - lastRectTs > 80) {
          cachedHoverEl = hoverTargetEl;
          cachedHoverRect = hoverTargetEl.getBoundingClientRect();
          lastRectTs = now;
        }
        const rect = cachedHoverRect;
        if (rect && rect.width > 0 && rect.height > 0) {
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
// 凝膠按壓膨脹、寬鈕夾限、桌機液滴 Hover 與指尖拉扯物理
//   - 解析解 stepSpring ＋ 60Hz 休眠（靜止即停 0fps）＋ 速度驅動面積守恆伸縮
//   - 小鈕（<=72px）按壓即拉，大鈕（>72px）拖出邊界才起拉；僅寫入獨立 translate / scale
// ------------------------------------------------------------
const GEL_PULL_CONFIG = Object.freeze({
  smallUntil: 72,
  smallReach: 4,
  smallReachPerPx: 0.15,
  reach: 3,
  reachPerPx: 0.04,
  reachMax: 10,
  resistance: 0.55,
  follow: 0.18,
  followPerPx: 5e-4,
  stretch: 0.5,
  stretchPerSpeed: 7e-5,
  smallStretchMax: 0.20,
  stretchMax: 0.12,
  pressScale: 1.08,
  hoverScale: 1.04,
  maxGrowPx: 6
});

function syncNeighborColorBleed() {
  if (typeof document === 'undefined') return;
  const optBtn = document.getElementById('mobileOptimizeRouteBtn');
  if (optBtn) {
    optBtn.setAttribute('data-lg-bleed-left', 'ruby');
    optBtn.setAttribute('data-lg-bleed-right', 'sapphire');
  }
  const dateMod = document.getElementById('headerDateModule');
  if (dateMod) {
    dateMod.setAttribute('data-lg-bleed-left', 'ruby');
  }
  const roleBtn = document.getElementById('roleSwitcherPillBtn');
  const roleDot = document.getElementById('activeRoleDot');
  if (roleBtn && roleDot) {
    const syncRoleColor = () => {
      const c = roleDot.getAttribute('data-role-color') === 'blue' ? 'blue' : 'coral';
      roleBtn.setAttribute('data-lg-bleed-self', c);
    };
    syncRoleColor();
    if (typeof MutationObserver === 'function' && !roleDot._lgBleedObs) {
      roleDot._lgBleedObs = new MutationObserver(syncRoleColor);
      roleDot._lgBleedObs.observe(roleDot, { attributes: true, attributeFilter: ['data-role-color'] });
    }
  }
}

function attachGelButtonPhysics() {
  if (typeof document === 'undefined') return;
  const selector = '.lg-btn-gem, .lg-btn-dark, .lg-btn-light-primary:not(#menuVoteBtn):not(#menuCheckBtn), .lg-btn-light-subtle:not(.rb-detail-edit-btn), #headerLogoBadge, .rb-map-circle-tool';
  const gelStates = new WeakMap();
  const activeAnimSet = new Set();
  const supportsHover = Boolean(hoverMediaQuery?.matches);
  let rafId = 0;
  let lastTickTs = 0;
  let currentPress = null;
  let hoveredEl = null;

  const getOrCreateState = (el) => {
    let st = gelStates.get(el);
    if (!st) {
      st = {
        el,
        tx: { x: 0, v: 0 },
        ty: { x: 0, v: 0 },
        grow: { x: 1, v: 0 },
        hx: { x: 0, v: 0 },
        hy: { x: 0, v: 0 },
        targetTx: 0,
        targetTy: 0,
        targetGrow: 1,
        holding: false,
        hovered: false,
        w: 44,
        h: 44,
        maxSide: 44,
        isSmall: true,
        maxReach: 10,
        hasBleed: el.hasAttribute('data-lg-bleed-left') || el.hasAttribute('data-lg-bleed-right') || el.hasAttribute('data-lg-bleed-self'),
        lastTranslate: '',
        lastScale: ''
      };
      gelStates.set(el, st);
    }
    return st;
  };

  const computeGrowTarget = (st) => {
    const capScale = 1 + (2 * GEL_PULL_CONFIG.maxGrowPx) / Math.max(st.w, 1);
    if (st.holding) return Math.min(GEL_PULL_CONFIG.pressScale, capScale);
    if (st.hovered && supportsHover) return Math.min(GEL_PULL_CONFIG.hoverScale, capScale);
    return 1;
  };

  const clearInlineGel = (st) => {
    if (st.lastTranslate !== '') {
      st.el.style.translate = '';
      st.lastTranslate = '';
    }
    if (st.lastScale !== '') {
      st.el.style.scale = '';
      st.lastScale = '';
    }
    st.el.style.removeProperty('--lg-bleed-boost');
    delete st.el.dataset.lgGelActive;
    st.tx.x = st.tx.v = 0;
    st.ty.x = st.ty.v = 0;
    st.grow.x = 1;
    st.grow.v = 0;
    st.hx.x = st.hx.v = 0;
    st.hy.x = st.hy.v = 0;
    activeAnimSet.delete(st);
  };

  const startLoop = () => {
    if (rafId || activeAnimSet.size === 0) return;
    lastTickTs = 0;
    const tick = (now) => {
      rafId = 0;
      if (document.hidden) {
        Array.from(activeAnimSet).forEach((st) => clearInlineGel(st));
        return;
      }
      if (shouldSkipFrame60Hz(now, lastTickTs)) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const elapsed = lastTickTs > 0 ? Math.max(1, now - lastTickTs) : 16.67;
      lastTickTs = now;
      const dt = Math.min(0.034, Math.max(0.001, elapsed / 1000));

      Array.from(activeAnimSet).forEach((st) => {
        if (!st.el.isConnected || st.el.dataset.lgSelectActive === '1' || st.el.dataset.lgMenuTrigger === '1' || st.el.closest?.('#mobileSheetActionRow.is-dock-morphing')) {
          clearInlineGel(st);
          return;
        }
        const sp = st.holding
          ? { omega: (2 * Math.PI) / (GEL_PULL_CONFIG.follow + GEL_PULL_CONFIG.followPerPx * st.maxSide), zeta: 1 }
          : LIQUID_SPRINGS.pullRelease;
        const mx = stepSpring(st.tx, st.targetTx, sp, dt);
        const my = stepSpring(st.ty, st.targetTy, sp, dt);
        const mg = stepSpring(st.grow, st.targetGrow, LIQUID_SPRINGS.press, dt);
        let mhx = false;
        let mhy = false;
        if (supportsHover) {
          const hTarget = st.hovered && !st.holding ? 1 : 0;
          mhx = stepSpring(st.hx, hTarget, LIQUID_SPRINGS.hoverX, dt);
          mhy = stepSpring(st.hy, hTarget, LIQUID_SPRINGS.hoverY, dt);
        }

        const w = Math.max(st.w, 1);
        const h = Math.max(st.h, 1);
        const most = st.isSmall ? GEL_PULL_CONFIG.smallStretchMax : GEL_PULL_CONFIG.stretchMax;
        const kx = Math.min(most, (GEL_PULL_CONFIG.stretch * Math.abs(st.tx.x)) / w + GEL_PULL_CONFIG.stretchPerSpeed * Math.abs(st.tx.v));
        const ky = Math.min(most, (GEL_PULL_CONFIG.stretch * Math.abs(st.ty.x)) / h + GEL_PULL_CONFIG.stretchPerSpeed * Math.abs(st.ty.v));
        const stretchSx = (1 + kx) / Math.sqrt(1 + ky);
        const stretchSy = (1 + ky) / Math.sqrt(1 + kx);
        const wobbleX = supportsHover ? Math.min(0.016, (h * 0.035) / w) * st.hx.x : 0;
        const wobbleY = supportsHover ? 0.016 * st.hy.x : 0;
        const sx = st.grow.x * stretchSx * (1 + wobbleX);
        const sy = st.grow.x * stretchSy * (1 + wobbleY);

        const nextTranslate = (Math.abs(st.tx.x) > 0.01 || Math.abs(st.ty.x) > 0.01)
          ? `${st.tx.x.toFixed(2)}px ${st.ty.x.toFixed(2)}px`
          : '';
        if (nextTranslate !== st.lastTranslate) {
          st.lastTranslate = nextTranslate;
          st.el.style.translate = nextTranslate;
        }
        const nextScale = (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4)
          ? `${sx.toFixed(4)} ${sy.toFixed(4)}`
          : '';
        if (nextScale !== st.lastScale) {
          st.lastScale = nextScale;
          st.el.style.scale = nextScale;
        }

        const moving = mx || my || mg || mhx || mhy;
        if (!moving) {
          if (!st.holding && !st.hovered) {
            clearInlineGel(st);
          } else {
            activeAnimSet.delete(st);
          }
        }
      });

      if (activeAnimSet.size > 0) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  const releaseCurrent = () => {
    if (!currentPress) return;
    const { st } = currentPress;
    currentPress = null;
    st.holding = false;
    st.targetTx = 0;
    st.targetTy = 0;
    st.targetGrow = computeGrowTarget(st);
    st.el.style.removeProperty('--lg-bleed-boost');
    activeAnimSet.add(st);
    startLoop();
  };

  if (supportsHover) {
    document.addEventListener('pointerover', (e) => {
      if (prefersReducedMotion() || e.pointerType !== 'mouse') return;
      const el = e.target?.closest?.(selector);
      if (el === hoveredEl) return;
      if (hoveredEl) {
        const prevSt = gelStates.get(hoveredEl);
        if (prevSt) {
          prevSt.hovered = false;
          prevSt.targetGrow = computeGrowTarget(prevSt);
          activeAnimSet.add(prevSt);
          startLoop();
        }
      }
      hoveredEl = el || null;
      if (!el || el.disabled || el.dataset.lgSelectActive === '1' || el.dataset.lgMenuTrigger === '1' || el.closest('#mobileSheetActionRow.is-dock-morphing')) return;
      const w = el.offsetWidth || 44;
      const h = el.offsetHeight || 44;
      const st = getOrCreateState(el);
      st.w = w;
      st.h = h;
      st.maxSide = Math.max(w, h);
      st.isSmall = st.maxSide <= GEL_PULL_CONFIG.smallUntil;
      st.hovered = true;
      st.el.dataset.lgGelActive = '1';
      st.targetGrow = computeGrowTarget(st);
      activeAnimSet.add(st);
      startLoop();
    }, { passive: true });
  }

  document.addEventListener('pointerdown', (e) => {
    if (prefersReducedMotion()) return;
    if (e.button && e.button !== 0) return;
    const el = e.target?.closest?.(selector);
    if (!el || el.disabled || el.dataset.lgSelectActive === '1' || el.closest('#mobileSheetActionRow.is-dock-morphing')) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const st = getOrCreateState(el);
    const w = el.offsetWidth || rect.width;
    const h = el.offsetHeight || rect.height;
    const maxSide = Math.max(w, h);
    const isSmall = maxSide <= GEL_PULL_CONFIG.smallUntil;
    const maxReach = isSmall
      ? GEL_PULL_CONFIG.smallReach + GEL_PULL_CONFIG.smallReachPerPx * maxSide
      : Math.min(GEL_PULL_CONFIG.reachMax, GEL_PULL_CONFIG.reach + GEL_PULL_CONFIG.reachPerPx * maxSide);

    st.w = w;
    st.h = h;
    st.maxSide = maxSide;
    st.isSmall = isSmall;
    st.maxReach = maxReach;
    st.holding = true;
    st.targetTx = 0;
    st.targetTy = 0;
    st.targetGrow = computeGrowTarget(st);
    st.el.dataset.lgGelActive = '1';
    activeAnimSet.add(st);

    const restLeft = rect.left - st.tx.x;
    const restTop = rect.top - st.ty.x;
    currentPress = {
      st,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      restLeft,
      restTop,
      restRight: restLeft + w,
      restBottom: restTop + h,
      isSmall,
      maxReach,
      inSheet: Boolean(el.closest('#mobileSheetSurface'))
    };
    startLoop();
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (!currentPress || e.pointerId !== currentPress.pointerId) return;
    const { st, startX, startY, restLeft, restTop, restRight, restBottom, isSmall, maxReach, inSheet } = currentPress;
    if (inSheet && document.getElementById('spotListSection')?.classList.contains('is-dragging')) {
      releaseCurrent();
      return;
    }
    const rawDx = e.clientX - startX;
    const rawDy = e.clientY - startY;
    if (inSheet && Math.abs(rawDy) > 16 && Math.abs(rawDy) > Math.abs(rawDx) * 1.2) {
      releaseCurrent();
      return;
    }

    const dx = isSmall ? rawDx : e.clientX - Math.max(restLeft, Math.min(restRight, e.clientX));
    const dy = isSmall ? rawDy : e.clientY - Math.max(restTop, Math.min(restBottom, e.clientY));
    const dist = Math.hypot(dx, dy);
    if (dist <= (isSmall ? 2 : 0.5)) {
      st.targetTx = 0;
      st.targetTy = 0;
      st.el.style.removeProperty('--lg-bleed-boost');
      activeAnimSet.add(st);
      startLoop();
      return;
    }

    const tx = rubberBandHyperbolic(dx, maxReach, GEL_PULL_CONFIG.resistance);
    const ty = rubberBandHyperbolic(dy, maxReach, GEL_PULL_CONFIG.resistance);
    st.targetTx = tx;
    st.targetTy = ty;

    const pullFrac = Math.min(1, Math.hypot(tx, ty) / Math.max(1, maxReach));
    if (st.hasBleed) {
      st.el.style.setProperty('--lg-bleed-boost', (1 + pullFrac * 0.38).toFixed(3));
    }
    activeAnimSet.add(st);
    startLoop();
  }, { passive: true });

  document.addEventListener('pointerup', releaseCurrent, { passive: true });
  document.addEventListener('pointercancel', releaseCurrent, { passive: true });
}

// ------------------------------------------------------------
// GlassSelect 原生 Zero-Build 彈出／抽屜黏滯拉伸物理（復刻 liquidglass.onemorethink.dev/docs/select）
//   - GOOEY 雙階段頸部張力彈簧 ＋ 觸發鈕物理下墜／回彈（SETTLE 接住膨脹與高光）
//   - 開啟錄影幀表（rec）於關閉時以 2.36x 原路倒轉回縮，清單項以 LIST_OUT(70ms) 搶先淡出
//   - 0ms 中途打斷雙向續接；#previewWeeklyHoursDrawer 嚴格零 backdrop-filter
// ------------------------------------------------------------
const GLASS_SELECT_GOOEY = Object.freeze({
  weight: 6,
  openSpeed: 11,
  openDamping: 1,
  closeSpeed: 26,
  detachAt: 0.1,
  snapSpeed: 5.6,
  neckSoftness: 50,
  neckPull: 11,
  kick: 6,
  recoilSpeed: 4,
  recoilDamping: 1,
  triggerSag: 6,
  itemsAt: 0.85,
  itemsGap: 0.06,
  itemsFade: 0.22,
  smallNeckSoftness: 14
});
const GLASS_SELECT_ATTACH = Object.freeze({ omega: 28, zeta: 1 });
const GLASS_SELECT_LET_GO = Object.freeze({ omega: 16, zeta: 1 });
const GLASS_SELECT_QUICK = Object.freeze({ open: 2.12, close: 1.12 });
const GLASS_SELECT_NEAR_EDGE = 0.3;
const GLASS_SELECT_LIST_OUT = 0.07;
const GLASS_SELECT_SETTLE_SEC = 0.16;
const GLASS_SELECT_HOVER_SCALE = 1.04;
const GLASS_SELECT_MAX_GROW_PX = 6;

const gsClamp = (v, min = 0, max = 1) => (v < min ? min : v > max ? max : v);
const gsLerp = (a, b, t) => a + (b - a) * t;
const gsSmooth = (edge0, edge1, x) => {
  const t = gsClamp((x - edge0) / Math.max(edge1 - edge0, 1e-5), 0, 1);
  return t * t * (3 - 2 * t);
};

const glassSelectStates = new WeakMap();
const activeGlassSelectPanels = new Set();
let glassSelectRafId = 0;
let glassSelectLastTs = 0;

function buildSyntheticGooeyTape(maxIndex) {
  const maxReveal = (maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade;
  const frames = [];
  const totalT = 0.42;
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const t = u * totalT;
    const e = Math.exp(-GLASS_SELECT_GOOEY.openSpeed * t);
    const open = 1 - (1 + GLASS_SELECT_GOOEY.openSpeed * t) * e;
    const bridge = u < 0.15 ? u * 4 : Math.max(0, 1 - (u - 0.15) * 3.5);
    const rc = u > 0.15 && u < 0.75 ? Math.sin((u - 0.15) * Math.PI * 1.4) * 0.45 * (1 - u) : 0;
    const reveal = u > 0.55 ? ((u - 0.55) / 0.45) * maxReveal : 0;
    frames.push({ t, open, bridge, rc, reveal, snapped: u >= 0.18 });
  }
  return frames;
}

function resetGlassSelectItemStyles(st) {
  if (!st || !Array.isArray(st.items)) return;
  st.items.forEach((entry) => {
    if (entry?.el?.isConnected) {
      delete entry.el.dataset.lgSelectItem;
      entry.el.style.removeProperty('--glass-i');
    }
  });
  st.items = [];
}

function applyGlassSelectItems(panelEl, items) {
  let maxIndex = 0;
  const normalized = [];
  if (Array.isArray(items)) {
    items.forEach((raw) => {
      const el = raw && raw.el ? raw.el : raw;
      if (!el || !el.style) return;
      const idx = raw && typeof raw.index === 'number' ? raw.index : normalized.length;
      el.dataset.lgSelectItem = '1';
      el.style.setProperty('--glass-i', String(idx));
      if (idx > maxIndex) maxIndex = idx;
      normalized.push({ el, index: idx });
    });
  }
  return { normalized, maxIndex };
}

function measureGlassSelectLayout(st) {
  const { panelEl, originEl, swayEl, surfaceEl, mode } = st;
  const rawA = originEl && originEl.isConnected
    ? originEl.getBoundingClientRect()
    : panelEl.getBoundingClientRect();
  const oW = (originEl && originEl.offsetWidth) || rawA.width || 64;
  const oH = (originEl && originEl.offsetHeight) || rawA.height || 30;
  const oCx = rawA.left + rawA.width / 2;
  const oCy = rawA.top + rawA.height / 2;
  st.a = {
    left: oCx - oW / 2,
    top: oCy - oH / 2,
    right: oCx + oW / 2,
    bottom: oCy + oH / 2,
    width: oW,
    height: oH
  };

  const rawS = swayEl && swayEl.isConnected ? swayEl.getBoundingClientRect() : st.a;
  st.swayW = Math.max((swayEl && swayEl.offsetWidth) || rawS.width || oW, 1);
  st.swayH = Math.max((swayEl && swayEl.offsetHeight) || rawS.height || oH, 1);

  if (mode === 'drawer' && surfaceEl) {
    const drawerRect = panelEl.getBoundingClientRect();
    const fullW = Math.max(surfaceEl.offsetWidth || drawerRect.width || oW, 1);
    const fullH = Math.max(surfaceEl.scrollHeight || 120, 40);
    st.c = {
      left: drawerRect.left,
      top: drawerRect.top,
      width: fullW,
      height: fullH,
      right: drawerRect.left + fullW,
      bottom: drawerRect.top + fullH
    };
  } else {
    const vpW = typeof window !== 'undefined' ? window.innerWidth : 393;
    const cW = Math.max(panelEl.offsetWidth || Math.min(Math.max(240, vpW - 24), 388), 1);
    const cH = Math.max(panelEl.offsetHeight || 220, 1);
    const cLeft = (vpW - cW) / 2;
    const cTop = parseFloat(panelEl.style.top) || (st.a.bottom + 8);
    st.c = {
      left: cLeft,
      top: cTop,
      width: cW,
      height: cH,
      right: cLeft + cW,
      bottom: cTop + cH
    };
  }
}

function clearGlassSelectSurfaceStyles(st) {
  const { panelEl, surfaceEl, mode } = st;
  const itemHost = mode === 'drawer' && surfaceEl ? surfaceEl : panelEl;
  if (mode === 'drawer') {
    panelEl.style.height = '';
    panelEl.style.marginTop = '';
    if (surfaceEl) {
      surfaceEl.style.transform = '';
      surfaceEl.style.opacity = '';
      surfaceEl.style.borderRadius = '';
    }
  } else {
    panelEl.style.transform = '';
    panelEl.style.opacity = '';
    panelEl.style.borderRadius = '';
  }
  itemHost.style.removeProperty('--glass-items');
  itemHost.style.removeProperty('--glass-out');
  itemHost.style.removeProperty('--glass-gap');
  itemHost.style.removeProperty('--glass-fade');
}

function clearGlassSelectTriggerStyles(st) {
  const { swayEl } = st;
  if (swayEl && swayEl.isConnected) {
    swayEl.style.translate = '';
    swayEl.style.scale = '';
    delete swayEl.dataset.lgSelectActive;
    delete swayEl.dataset.lgSelectSettle;
  }
}

function applyGlassSelectFrame(st) {
  const { panelEl, surfaceEl, swayEl, mode, a, c, swayW, swayH, baseRadius } = st;
  const itemHost = mode === 'drawer' && surfaceEl ? surfaceEl : panelEl;
  const t = gsClamp(st.open.x, 0, 1);
  const y = gsClamp(st.open.x, -0.04, 1.08);
  const b = gsClamp(st.bridge.x, 0, 1.1);
  const hold = b * gsSmooth(0, 0.6, t);
  const rc = Math.round(st.recoil.x * 128) / 128;

  if (swayEl && swayEl.isConnected) {
    const swayY = GLASS_SELECT_GOOEY.triggerSag * hold;
    const swaySx = (1 + (3.2 * rc - 1.5 * hold) / Math.max(swayW / 2, 1)) * st.swScale.x;
    const swaySy = (1 + (hold - 2 * rc) / Math.max(swayH / 2, 1)) * st.swScale.x;
    swayEl.style.translate = Math.abs(swayY) > 0.01 ? `0px ${swayY.toFixed(2)}px` : '';
    swayEl.style.scale =
      Math.abs(swaySx - 1) > 1e-4 || Math.abs(swaySy - 1) > 1e-4
        ? `${swaySx.toFixed(4)} ${swaySy.toFixed(4)}`
        : '';
  }

  const panelAnimating = (st.goal === 1 && panelEl.dataset.lgSelectState === 'opening') || st.rewind !== null;
  if (panelAnimating) {
    if (mode === 'drawer' && surfaceEl) {
      const drawerH = Math.max(0, c.height * gsClamp(y, 0, 1.04));
      panelEl.style.height = `${drawerH.toFixed(2)}px`;
      panelEl.style.marginTop = `${(8 * t).toFixed(2)}px`;
      const tx = gsLerp((a.left + a.width / 2) - (c.left + c.width / 2), 0, t);
      const ty = -GLASS_SELECT_GOOEY.neckPull * b * gsSmooth(0, GLASS_SELECT_NEAR_EDGE, t);
      const startSx = gsClamp((a.width * 0.82) / Math.max(c.width, 1), 0.36, 0.92);
      const startSy = gsClamp((a.height * 0.9) / Math.max(c.height, 1), 0.24, 0.72);
      const sx = gsLerp(startSx, 1, y) * (1 - 0.012 * rc);
      const sy = gsLerp(startSy, 1, y);
      const curR = gsLerp(baseRadius, baseRadius * 1.75, b);
      const alpha = gsSmooth(0, 0.14, t);
      surfaceEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      surfaceEl.style.opacity = alpha.toFixed(3);
      surfaceEl.style.borderRadius = `${curR.toFixed(1)}px`;
    } else {
      const edge = a.bottom;
      const near = gsLerp(edge - 6, c.top - GLASS_SELECT_GOOEY.neckPull * b, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, t));
      const far = gsLerp(edge - 1, c.bottom, y);
      const curW = gsLerp(a.width * 0.6, c.width, y) * (1 - 0.012 * rc);
      const curH = Math.max(far - near, 1);
      const curCx = gsLerp(a.left + a.width / 2, c.left + c.width / 2, t);
      const curCy = (near + far) / 2;
      const tx = curCx - (c.left + c.width / 2);
      const ty = curCy - (c.top + c.height / 2);
      const sx = gsClamp(curW / Math.max(c.width, 1), 0.16, 1.06);
      const sy = gsClamp(curH / Math.max(c.height, 1), 0.12, 1.06);
      const curR = Math.min(gsLerp(baseRadius, baseRadius * 1.8, b), curW / 2, curH / 2);
      const alpha = gsSmooth(0, 0.14, t);
      panelEl.style.transform = `translate3d(calc(-50% + ${tx.toFixed(2)}px), ${ty.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      panelEl.style.opacity = alpha.toFixed(3);
      panelEl.style.borderRadius = `${curR.toFixed(1)}px`;
    }
  }

  if (panelAnimating) {
    const fade = GLASS_SELECT_GOOEY.itemsFade;
    itemHost.style.setProperty('--glass-items', st.reveal.toFixed(3));
    itemHost.style.setProperty('--glass-out', st.out.toFixed(3));
    itemHost.style.setProperty('--glass-gap', String(GLASS_SELECT_GOOEY.itemsGap));
    itemHost.style.setProperty('--glass-fade', String(fade));
  }
}

function finalizeGlassSelectPanel(st) {
  const { panelEl, surfaceEl, mode, onOpened } = st;
  const itemHost = mode === 'drawer' && surfaceEl ? surfaceEl : panelEl;
  clearGlassSelectSurfaceStyles(st);
  if (mode === 'drawer') {
    panelEl.style.height = 'auto';
  }
  panelEl.dataset.lgSelectState = 'open';
  itemHost.style.setProperty('--glass-items', '99');
  itemHost.style.setProperty('--glass-out', '1');
  st.open.x = 1;
  st.open.v = 0;
  st.bridge.x = 0;
  st.bridge.v = 0;
  st.out = 1;
  st.reveal = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade + 0.05;
  if (typeof onOpened === 'function') {
    st.onOpened = null;
    onOpened();
  }
}

function finalizeGlassSelectOpen(st) {
  finalizeGlassSelectPanel(st);
  clearGlassSelectTriggerStyles(st);
  st.recoil.x = 0;
  st.recoil.v = 0;
  st.active = false;
}

function finalizeGlassSelectClose(st) {
  const { panelEl, mode, onClosed } = st;
  clearGlassSelectSurfaceStyles(st);
  if (mode === 'drawer') {
    panelEl.style.height = '0px';
  }
  panelEl.dataset.lgSelectState = 'closed';
  if (mode === 'popover') {
    refreshShellGlass(panelEl);
  }
  resetGlassSelectItemStyles(st);
  st.rec = [];
  st.recT = 0;
  st.rewind = null;
  st.pushed = false;
  st.snapped = false;
  st.wasJoined = false;
  if (typeof onClosed === 'function') {
    st.onClosed = null;
    onClosed();
  }
}

function startGlassSelectLoop() {
  if (glassSelectRafId || activeGlassSelectPanels.size === 0) return;
  glassSelectLastTs = 0;

  const tick = (now) => {
    glassSelectRafId = 0;
    if (document.hidden) {
      activeGlassSelectPanels.forEach((panelEl) => {
        const st = glassSelectStates.get(panelEl);
        if (!st) return;
        if (st.goal === 1) {
          finalizeGlassSelectOpen(st);
        } else {
          finalizeGlassSelectClose(st);
          st.settleTimer = 0;
          st.swScale.x = 1;
          st.swScale.v = 0;
          clearGlassSelectTriggerStyles(st);
          st.active = false;
        }
      });
      activeGlassSelectPanels.clear();
      return;
    }

    if (shouldSkipFrame60Hz(now, glassSelectLastTs)) {
      glassSelectRafId = requestAnimationFrame(tick);
      return;
    }
    const elapsed = glassSelectLastTs > 0 ? Math.max(1, now - glassSelectLastTs) : 16.67;
    glassSelectLastTs = now;
    const dt = Math.min(0.034, Math.max(0.001, elapsed / 1000));
    const reduced = prefersReducedMotion();

    Array.from(activeGlassSelectPanels).forEach((panelEl) => {
      const st = glassSelectStates.get(panelEl);
      if (!st || !st.active || !st.panelEl.isConnected) {
        activeGlassSelectPanels.delete(panelEl);
        return;
      }

      if (reduced) {
        if (st.goal === 1) finalizeGlassSelectOpen(st);
        else {
          finalizeGlassSelectClose(st);
          clearGlassSelectTriggerStyles(st);
          st.active = false;
        }
        activeGlassSelectPanels.delete(panelEl);
        return;
      }

      const maxReveal = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade + 0.05;
      const weight = Math.max(GLASS_SELECT_GOOEY.weight, 0.1);
      const kick = GLASS_SELECT_GOOEY.kick / weight;
      const { a, c } = st;
      const small = 1 - gsSmooth(2, 2.4, a.width / Math.max(a.height, 1));
      const bClamp = gsClamp(st.bridge.x, 0, 1.1);
      const yClamp = gsClamp(st.open.x, -0.04, 1.08);
      const tClamp = gsClamp(yClamp, 0, 1);
      const edge = a.bottom;
      const near = gsLerp(edge - 6, c.top - GLASS_SELECT_GOOEY.neckPull * bClamp, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, tClamp));
      const far = gsLerp(edge - 1, c.bottom, yClamp);
      const holdNow = bClamp * gsSmooth(0, 0.6, tClamp);
      const bodyCy = a.top + a.height / 2 + GLASS_SELECT_GOOEY.triggerSag * holdNow;
      const bodyHy = a.height / 2 + holdNow - 2 * st.recoil.x;
      const k = Math.max(
        gsLerp(GLASS_SELECT_GOOEY.neckSoftness, GLASS_SELECT_GOOEY.smallNeckSoftness, small) * bClamp * gsSmooth(0, 90, far - edge),
        0.05
      );
      const joinedNow = k > 2 * Math.max(near - (bodyCy + bodyHy), 0);

      let surfaceMoving = false;
      const dtEff = dt * (st.goal === 1 ? GLASS_SELECT_QUICK.open : GLASS_SELECT_QUICK.close);
      if (st.goal === 1 && st.rewind === null) {
        const subSteps = Math.max(1, Math.min(8, Math.ceil(dtEff / 0.012)));
        const subDt = dtEff / subSteps;
        let m1 = false;
        let m2 = false;
        let m3 = false;
        let m4 = false;
        for (let si = 0; si < subSteps; si++) {
          const bSub = gsClamp(st.bridge.x, 0, 1.1);
          const ySub = gsClamp(st.open.x, -0.04, 1.08);
          const tSub = gsClamp(ySub, 0, 1);
          const nearSub = gsLerp(edge - 6, c.top - GLASS_SELECT_GOOEY.neckPull * bSub, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, tSub));
          const farSub = gsLerp(edge - 1, c.bottom, ySub);
          const holdSub = bSub * gsSmooth(0, 0.6, tSub);
          const bodyCySub = a.top + a.height / 2 + GLASS_SELECT_GOOEY.triggerSag * holdSub;
          const bodyHySub = a.height / 2 + holdSub - 2 * st.recoil.x;
          const kSub = Math.max(
            gsLerp(GLASS_SELECT_GOOEY.neckSoftness, GLASS_SELECT_GOOEY.smallNeckSoftness, small) * bSub * gsSmooth(0, 90, farSub - edge),
            0.05
          );
          const joinedSub = kSub > 2 * Math.max(nearSub - (bodyCySub + bodyHySub), 0);

          m1 = stepSpring(
            st.open,
            1,
            { omega: GLASS_SELECT_GOOEY.openSpeed, zeta: GLASS_SELECT_GOOEY.openDamping },
            subDt
          );
          if (m1 && Math.abs(st.open.x - 1) < 0.003 && Math.abs(st.open.v) < 0.02) {
            st.open.x = 1;
            st.open.v = 0;
            m1 = false;
          }
          const attached = st.open.x < GLASS_SELECT_GOOEY.detachAt;
          m2 = stepSpring(
            st.bridge,
            attached ? 1 : 0,
            attached ? GLASS_SELECT_ATTACH : st.snapped ? GLASS_SELECT_LET_GO : { omega: GLASS_SELECT_GOOEY.snapSpeed, zeta: 1 },
            subDt
          );
          if (!attached && m2 && Math.abs(st.bridge.x) < 0.012 && Math.abs(st.bridge.v) < 0.05) {
            st.bridge.x = 0;
            st.bridge.v = 0;
            m2 = false;
          }

          if (!st.pushed && st.open.x > 0.02) {
            st.pushed = true;
            st.recoil.v += kick * 0.5;
          }
          if (st.wasJoined && !joinedSub && !st.snapped) {
            st.snapped = true;
            st.recoil.v += kick;
          }
          st.wasJoined = joinedSub;

          m3 = stepSpring(
            st.recoil,
            0,
            { omega: GLASS_SELECT_GOOEY.recoilSpeed / Math.sqrt(weight), zeta: Math.min(GLASS_SELECT_GOOEY.recoilDamping, 0.999) },
            subDt
          );
          if (m3 && Math.abs(st.recoil.x) < 0.02 && Math.abs(st.recoil.v) < 0.05) {
            st.recoil.x = st.recoil.v = 0;
            m3 = false;
          }

          st.out = 1;
          m4 = false;
          if (st.open.x > GLASS_SELECT_GOOEY.itemsAt && st.reveal < maxReveal) {
            st.reveal = Math.min(st.reveal + subDt, maxReveal);
            m4 = st.reveal < maxReveal;
          }
        }

        const panelMoving = m1 || m2 || m4;
        surfaceMoving = panelMoving || m3;
        if (panelMoving && st.rec.length < 1500) {
          st.recT += dtEff;
          st.rec.push({
            t: st.recT,
            open: st.open.x,
            bridge: st.bridge.x,
            rc: st.recoil.x,
            reveal: st.reveal,
            snapped: st.snapped
          });
        }

        applyGlassSelectFrame(st);
        if (!panelMoving && panelEl.dataset.lgSelectState === 'opening') {
          finalizeGlassSelectPanel(st);
        }
        if (!surfaceMoving) {
          finalizeGlassSelectOpen(st);
          activeGlassSelectPanels.delete(panelEl);
        }
      } else if (st.goal === 0 && st.rewind !== null) {
        st.rewind -= dtEff * (GLASS_SELECT_GOOEY.closeSpeed / GLASS_SELECT_GOOEY.openSpeed);
        st.out = Math.max(0, st.out - dtEff / GLASS_SELECT_LIST_OUT);

        if (st.rewind <= 0) {
          st.open.x = st.open.v = 0;
          st.bridge.x = st.bridge.v = 0;
          st.recoil.x = st.recoil.v = 0;
          st.reveal = 0;
          st.out = 0;
          finalizeGlassSelectClose(st);
          st.settleTimer = GLASS_SELECT_SETTLE_SEC;
          if (st.swayEl && st.swayEl.isConnected) {
            st.swayEl.dataset.lgSelectSettle = '1';
          }
          surfaceMoving = false;
        } else {
          let j = st.rec.length - 2;
          while (j > 0 && st.rec[j].t > st.rewind) j--;
          const f0 = st.rec[j];
          const f1 = st.rec[j + 1] || f0;
          const u = gsClamp((st.rewind - f0.t) / Math.max(f1.t - f0.t, 1e-4), 0, 1);
          st.open.x = gsLerp(f0.open, f1.open, u);
          st.bridge.x = gsLerp(f0.bridge, f1.bridge, u);
          st.recoil.x = gsLerp(f0.rc, f1.rc, u);
          st.reveal = gsLerp(f0.reveal, f1.reveal, u);
          st.snapped = f0.snapped;
          st.wasJoined = joinedNow;
          surfaceMoving = true;
          applyGlassSelectFrame(st);
        }
      }

      let triggerMoving = false;
      if (st.goal === 0 && st.rewind === null && st.settleTimer >= 0) {
        const greeting = st.settleTimer > 0;
        st.settleTimer = Math.max(0, st.settleTimer - dt);
        const capScale = 1 + (2 * GLASS_SELECT_MAX_GROW_PX) / Math.max(st.swayW, 1);
        const targetGrow = greeting ? Math.min(GLASS_SELECT_HOVER_SCALE, capScale) : 1;
        let mGrow = stepSpring(st.swScale, targetGrow, LIQUID_SPRINGS.press, dt);
        if (!greeting && mGrow && Math.abs(st.swScale.x - 1) < 0.004 && Math.abs(st.swScale.v) < 0.03) {
          st.swScale.x = 1;
          st.swScale.v = 0;
          mGrow = false;
        }
        triggerMoving = greeting || mGrow;

        if (st.swayEl && st.swayEl.isConnected) {
          st.swayEl.style.translate = '';
          st.swayEl.style.scale = Math.abs(st.swScale.x - 1) > 1e-4
            ? `${st.swScale.x.toFixed(4)} ${st.swScale.x.toFixed(4)}`
            : '';
          if (!greeting) {
            delete st.swayEl.dataset.lgSelectSettle;
          }
        }
        if (!triggerMoving) {
          clearGlassSelectTriggerStyles(st);
          st.active = false;
          activeGlassSelectPanels.delete(panelEl);
        }
      } else if (!surfaceMoving && st.goal === 0 && st.rewind === null && st.settleTimer <= 0) {
        clearGlassSelectTriggerStyles(st);
        st.active = false;
        activeGlassSelectPanels.delete(panelEl);
      }
    });

    if (activeGlassSelectPanels.size > 0) {
      glassSelectRafId = requestAnimationFrame(tick);
    }
  };

  glassSelectRafId = requestAnimationFrame(tick);
}

export function openGlassSelect(panelEl, opts = {}) {
  if (!panelEl) return;
  if (panelEl.classList.contains('rb-header-popover') || opts.mode === 'popover') {
    openHeaderGlassPopup(panelEl, { ...opts, prepareFilter: prepareShellOpticalFilter });
    return;
  }
  const {
    originEl = null,
    swayEl = originEl,
    surfaceEl = null,
    mode = 'popover',
    items = [],
    instant = false,
    baseRadius = 22,
    onOpened = null,
    onClosed = null
  } = opts;

  let st = glassSelectStates.get(panelEl);
  if (!st) {
    st = {
      panelEl,
      originEl,
      swayEl,
      surfaceEl,
      mode,
      baseRadius,
      open: { x: 0, v: 0 },
      bridge: { x: 0, v: 0 },
      recoil: { x: 0, v: 0 },
      swScale: { x: 1, v: 0 },
      reveal: 0,
      out: 1,
      rec: [],
      recT: 0,
      rewind: null,
      pushed: false,
      snapped: false,
      wasJoined: false,
      settleTimer: 0,
      goal: 1,
      active: false,
      items: [],
      maxIndex: 0,
      a: { left: 0, top: 0, right: 0, bottom: 0, width: 64, height: 30 },
      c: { left: 0, top: 0, right: 0, bottom: 0, width: 300, height: 200 },
      swayW: 64,
      swayH: 30,
      onOpened,
      onClosed
    };
    glassSelectStates.set(panelEl, st);
  } else {
    st.originEl = originEl;
    st.swayEl = swayEl;
    st.surfaceEl = surfaceEl;
    st.mode = mode;
    st.baseRadius = baseRadius;
    st.onOpened = onOpened;
    if (onClosed) st.onClosed = onClosed;
  }

  panelEl.dataset.lgSelectPanel = '1';
  const itemHost = mode === 'drawer' && surfaceEl ? surfaceEl : panelEl;
  resetGlassSelectItemStyles(st);
  const { normalized, maxIndex } = applyGlassSelectItems(panelEl, items);
  st.items = normalized;
  st.maxIndex = maxIndex;

  if (instant || prefersReducedMotion()) {
    st.goal = 1;
    st.rewind = null;
    st.rec = [];
    st.recT = 0;
    measureGlassSelectLayout(st);
    finalizeGlassSelectOpen(st);
    activeGlassSelectPanels.delete(panelEl);
    return;
  }

  const resumingFromRewind = st.goal === 0 && st.rewind !== null && st.open.x > 0.004;
  st.goal = 1;
  st.active = true;
  st.settleTimer = 0;
  st.swScale.x = 1;
  st.swScale.v = 0;
  panelEl.dataset.lgSelectState = 'opening';
  if (swayEl && swayEl.isConnected) {
    swayEl.dataset.lgSelectActive = '1';
    delete swayEl.dataset.lgSelectSettle;
  }
  if (mode === 'drawer' && surfaceEl) {
    surfaceEl.style.transformOrigin = '50% 0%';
  }

  measureGlassSelectLayout(st);

  if (resumingFromRewind) {
    const at = st.rewind;
    st.rec = st.rec.filter((f) => f.t <= at);
    st.recT = at;
    st.rewind = null;
    st.open.v = st.bridge.v = st.recoil.v = 0;
    st.pushed = st.open.x > 0.02;
    st.out = 1;
  } else {
    st.open.x = st.open.v = 0;
    st.bridge.x = st.bridge.v = 0;
    st.recoil.x = st.recoil.v = 0;
    st.reveal = 0;
    st.out = 1;
    st.rec = [{ t: 0, open: 0, bridge: 0, rc: 0, reveal: 0, snapped: false }];
    st.recT = 0;
    st.rewind = null;
    st.pushed = false;
    st.snapped = false;
    st.wasJoined = false;
  }

  itemHost.style.setProperty('--glass-gap', String(GLASS_SELECT_GOOEY.itemsGap));
  itemHost.style.setProperty('--glass-fade', String(GLASS_SELECT_GOOEY.itemsFade));
  applyGlassSelectFrame(st);

  activeGlassSelectPanels.add(panelEl);
  startGlassSelectLoop();
}

export function closeGlassSelect(panelEl, opts = {}) {
  if (!panelEl) return;
  if (panelEl.classList.contains('rb-header-popover') || panelEl.dataset.lgWebglPopup !== undefined) {
    closeHeaderGlassPopup(panelEl, opts);
    return;
  }
  const { instant = false, onClosed = null } = opts;
  const st = glassSelectStates.get(panelEl);

  if (!st) {
    panelEl.dataset.lgSelectPanel = '1';
    panelEl.dataset.lgSelectState = 'closed';
    if (panelEl.id === 'previewWeeklyHoursDrawer') {
      panelEl.style.height = '0px';
      panelEl.style.marginTop = '';
    } else if (panelEl.classList.contains('rb-header-popover')) {
      panelEl.style.transform = '';
      panelEl.style.opacity = '';
      panelEl.style.borderRadius = '';
      refreshShellGlass(panelEl);
    }
    if (typeof onClosed === 'function') onClosed();
    return;
  }

  if (onClosed) st.onClosed = onClosed;

  if (instant || prefersReducedMotion() || st.open.x <= 0.004) {
    st.goal = 0;
    st.open.x = st.open.v = 0;
    st.bridge.x = st.bridge.v = 0;
    st.recoil.x = st.recoil.v = 0;
    st.swScale.x = 1;
    st.swScale.v = 0;
    st.settleTimer = 0;
    finalizeGlassSelectClose(st);
    clearGlassSelectTriggerStyles(st);
    st.active = false;
    activeGlassSelectPanels.delete(panelEl);
    return;
  }

  // 若已處於靜止展開態，關閉瞬間重測一次觸發鈕與面板位置（應對捲動或換月尺寸微變）
  if (!st.active) {
    measureGlassSelectLayout(st);
    if (st.rec.length <= 1) {
      st.rec = buildSyntheticGooeyTape(st.maxIndex);
      st.recT = st.rec[st.rec.length - 1].t;
    }
  } else if (st.goal === 1 && st.rec.length <= 1) {
    st.rec.push({
      t: 0.016,
      open: Math.max(st.open.x, 0.05),
      bridge: st.bridge.x,
      rc: st.recoil.x,
      reveal: st.reveal,
      snapped: st.snapped
    });
  }

  st.goal = 0;
  st.active = true;
  panelEl.dataset.lgSelectState = 'closing';
  if (st.swayEl && st.swayEl.isConnected) {
    st.swayEl.dataset.lgSelectActive = '1';
  }

  if (st.rewind === null && st.rec.length > 1) {
    const shown = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade;
    let i = st.rec.length - 1;
    const isRested = (f) => f.open >= 0.995 && f.bridge <= 0.02 && f.reveal >= shown;
    while (i > 0 && isRested(st.rec[i])) i--;
    st.rewind = st.rec[Math.min(i + 1, st.rec.length - 1)].t;
  }

  activeGlassSelectPanels.add(panelEl);
  startGlassSelectLoop();
}

// ------------------------------------------------------------
// GlassMenu 原生 Zero-Build 液態生長物理（復刻 liquidglass.onemorethink.dev/docs/menu）
//   - 單一彈簧雙向可逆（opening: 'grow'）：玻璃外殼由「⋯」觸發鈕幾何輪廓液態注入選單輪廓
//   - 主軸領先（1 - (1 - p)^1.6）／副軸跟隨（p^1.4）＋ 縮放反補償真圓角（rx / ry）
//   - 選單文字維持 1:1 零拉伸，以 clip-path inset ＋ 柔焦（devicePx >= 2 防 WebKit 紫邊）現形
// ------------------------------------------------------------
const GLASS_MENU_GROW = Object.freeze({
  openPeriod: 0.40,
  openBounce: 0.18,
  closePeriod: 0.27,
  closeBounce: 0.10,
  lead: 1.6,
  follow: 1.4,
  round: 0.34,
  roundFrom: 0.35,
  roundUntil: 0.80,
  labelFrom: 0.02,
  labelTo: 0.30,
  labelBlur: 3,
  contentFrom: 0.40,
  contentTo: 0.90,
  closeFade: 0.12,
  contentBlur: 6,
  softMinDevicePx: 2,
  settleSec: 0.14
});

const glassMenuStates = new WeakMap();
const activeGlassMenuPopovers = new Set();
let glassMenuRafId = 0;
let glassMenuLastTs = 0;

function restoreGlassMenuTriggerStyles(st) {
  if (st.originSvg && st.originSvg.isConnected) {
    st.originSvg.style.opacity = '';
    st.originSvg.style.filter = '';
  }
  if (st.originEl && st.originEl.isConnected) {
    st.originEl.style.opacity = '';
    st.originEl.style.translate = '';
    st.originEl.style.scale = '';
    delete st.originEl.dataset.lgMenuTrigger;
  }
}

function clearGlassMenuSurfaceStyles(st) {
  if (st.glassEl) {
    st.glassEl.style.left = '';
    st.glassEl.style.top = '';
    st.glassEl.style.right = '';
    st.glassEl.style.bottom = '';
    st.glassEl.style.width = '';
    st.glassEl.style.height = '';
    st.glassEl.style.transform = '';
    st.glassEl.style.borderRadius = '';
    st.glassEl.style.opacity = '';
  }
  if (st.listEl) {
    st.listEl.style.transform = '';
    st.listEl.style.opacity = '';
    st.listEl.style.clipPath = '';
    st.listEl.style.filter = '';
  }
  if (st.popoverEl) {
    st.popoverEl.style.removeProperty('--glass-items');
    st.popoverEl.style.removeProperty('--glass-out');
    st.popoverEl.style.removeProperty('--glass-gap');
    st.popoverEl.style.removeProperty('--glass-fade');
  }
}

function measureGlassMenuLayout(st) {
  const { popoverEl, originEl, mode, stageEl, openMarginTop } = st;
  if (mode === 'inline' && stageEl) {
    const pRect = popoverEl.getBoundingClientRect();
    const sRect = stageEl.getBoundingClientRect();
    const curMt = parseFloat(getComputedStyle(popoverEl).marginTop) || 0;
    const targetTop = pRect.top - curMt + openMarginTop;
    const cW = Math.max(stageEl.offsetWidth || sRect.width || 180, 1);
    const cH = Math.max(stageEl.offsetHeight || sRect.height || 92, 1);
    st.c = { left: sRect.left, top: targetTop, width: cW, height: cH };
  } else {
    const cLeft = parseFloat(popoverEl.style.left);
    const cTop = parseFloat(popoverEl.style.top);
    const cW = Math.max(popoverEl.offsetWidth || 148, 1);
    const cH = Math.max(popoverEl.offsetHeight || 92, 1);
    const resolvedLeft = Number.isFinite(cLeft) ? cLeft : 12;
    const resolvedTop = Number.isFinite(cTop) ? cTop : 12;
    st.c = { left: resolvedLeft, top: resolvedTop, width: cW, height: cH };
  }

  if (originEl && originEl.isConnected) {
    const r = originEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const oW = originEl.offsetWidth || r.width;
      const oH = originEl.offsetHeight || r.height;
      const oCx = r.left + r.width / 2;
      const oCy = r.top + r.height / 2;
      st.a = {
        left: oCx - oW / 2,
        top: oCy - oH / 2,
        width: oW,
        height: oH
      };
      return;
    }
  }
  st.a = {
    left: st.c.left + st.c.width - 32,
    top: Math.max(8, st.c.top - 34),
    width: 28,
    height: 28
  };
}

function computeStretchJoinMetrics(st, stageTopNow) {
  const { a, c } = st;
  const small = 1 - gsSmooth(2, 2.4, a.width / Math.max(a.height, 1));
  const bClamp = gsClamp(st.bridge.x, 0, 1.1);
  const yClamp = gsClamp(st.open.x, -0.04, 1.08);
  const tClamp = gsClamp(yClamp, 0, 1);
  const aBottom = a.top + a.height;
  const near = gsLerp(aBottom - 6, stageTopNow - GLASS_SELECT_GOOEY.neckPull * bClamp, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, tClamp));
  const far = gsLerp(aBottom - 1, stageTopNow + c.height, yClamp);
  const hold = bClamp * gsSmooth(0, 0.6, tClamp);
  const bodyCy = a.top + a.height / 2 + GLASS_SELECT_GOOEY.triggerSag * hold;
  const bodyHy = a.height / 2 + hold - 2 * st.recoil.x;
  const k = Math.max(
    gsLerp(GLASS_SELECT_GOOEY.neckSoftness, GLASS_SELECT_GOOEY.smallNeckSoftness, small) * bClamp * gsSmooth(0, 90, far - aBottom),
    0.05
  );
  return k > 2 * Math.max(near - (bodyCy + bodyHy), 0);
}

function applyGlassMenuFrame(st) {
  const { popoverEl, glassEl, listEl, originEl, isFramelessTrigger, a, c, baseRadius, mode, opening, openMarginTop } = st;
  if (!glassEl || !listEl) return;

  const isInline = mode === 'inline';
  const aCx = a.left + a.width / 2;
  const aCy = a.top + a.height / 2;
  const aHx = Math.max(a.width / 2, 1);
  const aHy = Math.max(a.height / 2, 1);

  if (isInline && opening === 'stretch') {
    const t = gsClamp(st.open.x, 0, 1);
    const y = gsClamp(st.open.x, -0.04, 1.08);
    const b = gsClamp(st.bridge.x, 0, 1.1);
    const curMt = openMarginTop * t;
    const stageTopNow = c.top - (openMarginTop - curMt);
    const cBottomNow = stageTopNow + c.height;
    const rc = Math.round(st.recoil.x * 128) / 128;
    const hold = b * gsSmooth(0, 0.6, t);

    if (originEl && originEl.isConnected) {
      const swayY = GLASS_SELECT_GOOEY.triggerSag * hold - 6 * rc;
      const swaySx = (1 + (3.2 * rc - 1.5 * hold) / Math.max(aHx, 1)) * st.swScale.x;
      const swaySy = (1 + (hold - 2 * rc) / Math.max(aHy, 1)) * st.swScale.x;
      originEl.style.translate = Math.abs(swayY) > 0.01 ? `0px ${swayY.toFixed(2)}px` : '';
      originEl.style.scale =
        Math.abs(swaySx - 1) > 1e-4 || Math.abs(swaySy - 1) > 1e-4
          ? `${swaySx.toFixed(4)} ${swaySy.toFixed(4)}`
          : '';
    }

    const jolt = 6 * rc * gsSmooth(0, 0.35, t);
    const edge = a.top + a.height;
    const near = gsLerp(edge - 6, stageTopNow - GLASS_SELECT_GOOEY.neckPull * b, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, t)) + jolt;
    const far = gsLerp(edge - 1, cBottomNow, y) + jolt * 0.5;
    const curW = Math.max(2, gsLerp(a.width * 0.6, c.width, y) * (1 - 0.012 * rc));
    const curH = Math.max(far - near, 1);
    const curCx = gsLerp(aCx, c.left + c.width / 2, t);
    const curR = Math.min(gsLerp(baseRadius, baseRadius * 1.8, b), curW / 2, curH / 2);

    const targetDrawerH = Math.max(0, far - stageTopNow);
    const drawerH = targetDrawerH * gsSmooth(0, 0.06, t);
    popoverEl.style.height = `${drawerH.toFixed(2)}px`;
    popoverEl.style.marginTop = `${curMt.toFixed(2)}px`;

    // 採用真實無縮放盒尺寸定位：徹底消滅 135°/315° 鏡面亮邊與圓角在高寬比變化時的畸變擠壓
    glassEl.style.transform = 'none';
    glassEl.style.right = 'auto';
    glassEl.style.bottom = 'auto';
    glassEl.style.left = `${(curCx - curW / 2 - c.left).toFixed(2)}px`;
    glassEl.style.top = `${(near - stageTopNow).toFixed(2)}px`;
    glassEl.style.width = `${curW.toFixed(2)}px`;
    glassEl.style.height = `${curH.toFixed(2)}px`;
    glassEl.style.borderRadius = `${curR.toFixed(2)}px`;
    glassEl.style.opacity = gsSmooth(0, 0.05, t).toFixed(3);

    const rideY = 0.75 * 6 * rc * gsSmooth(0, 0.35, t);
    const inTop = Math.max(0, near - stageTopNow);
    const inRight = Math.max(0, (c.left + c.width) - (curCx + curW / 2));
    const inBottom = Math.max(0, cBottomNow - far);
    const inLeft = Math.max(0, (curCx - curW / 2) - c.left);
    const needClip = st.out > 0.001 && (inTop > 0.5 || inRight > 0.5 || inBottom > 0.5 || inLeft > 0.5);

    listEl.style.transform = Math.abs(rideY) > 0.02 ? `translate3d(0, ${rideY.toFixed(2)}px, 0)` : '';
    listEl.style.opacity = st.out.toFixed(3);
    listEl.style.clipPath = needClip
      ? `inset(${inTop.toFixed(1)}px ${inRight.toFixed(1)}px ${inBottom.toFixed(1)}px ${inLeft.toFixed(1)}px round ${curR.toFixed(1)}px)`
      : '';
    listEl.style.filter = '';

    popoverEl.style.setProperty('--glass-items', st.reveal.toFixed(3));
    popoverEl.style.setProperty('--glass-out', st.out.toFixed(3));
    popoverEl.style.setProperty('--glass-gap', String(GLASS_SELECT_GOOEY.itemsGap));
    popoverEl.style.setProperty('--glass-fade', String(GLASS_SELECT_GOOEY.itemsFade));
    return;
  }

  const cCx = c.left + c.width / 2;
  const cHx = Math.max(c.width / 2, 1);
  const cHy = Math.max(c.height / 2, 1);

  const p = st.open.x;
  const pClamped = gsClamp(p, 0, 1);
  const curMt = isInline ? openMarginTop * pClamped : 0;
  const stageTopNow = isInline ? (c.top - (openMarginTop - curMt)) : c.top;
  const cCy = stageTopNow + c.height / 2;

  const apartY = c.top >= a.top + a.height - 0.5 || c.top + c.height <= a.top + 0.5;
  const apartX = c.left >= a.left + a.width - 0.5 || c.left + c.width <= a.left + 0.5;
  const offX = Math.abs(cCx - aCx) / Math.max(c.width, 1);
  const offY = Math.abs((c.top + c.height / 2) - aCy) / Math.max(c.height, 1);
  const alongY = apartY === apartX ? offY >= offX : apartY;

  const easeAxis = (leads) => {
    if (p >= 1) return p;
    const clamped = Math.max(p, 0);
    return leads
      ? 1 - Math.pow(1 - clamped, GLASS_MENU_GROW.lead)
      : Math.pow(clamped, GLASS_MENU_GROW.follow);
  };

  const px = easeAxis(!alongY);
  const py = easeAxis(alongY);
  const hx = Math.max(gsLerp(aHx, cHx, px), 0.5);
  const hy = Math.max(gsLerp(aHy, cHy, py), 0.5);
  const cx = gsLerp(aCx, cCx, px);
  const cy = gsLerp(aCy, cCy, py);

  const half = Math.min(hx, hy);
  const far = pClamped;
  const own = gsLerp(Math.min(aHx, aHy), Math.min(baseRadius, half), far);
  const roundR = Math.min(half, Math.max(own, 2 * GLASS_MENU_GROW.round * half));
  const r = Math.min(half, gsLerp(own, roundR, 1 - gsSmooth(GLASS_MENU_GROW.roundFrom, GLASS_MENU_GROW.roundUntil, far)));

  if (isInline) {
    const targetDrawerH = Math.max(0, (cy + hy) - stageTopNow);
    const drawerH = targetDrawerH * gsSmooth(0, 0.06, pClamped);
    popoverEl.style.height = `${drawerH.toFixed(2)}px`;
    popoverEl.style.marginTop = `${curMt.toFixed(2)}px`;

    // GlassMenu Grow 行內抽屜同步改採無縮放真實盒尺寸：邊框亮環與圓角於任意高度全程 1:1 銳利不變形
    const boxW = Math.max(2, hx * 2);
    const boxH = Math.max(2, hy * 2);
    glassEl.style.transform = 'none';
    glassEl.style.right = 'auto';
    glassEl.style.bottom = 'auto';
    glassEl.style.left = `${(cx - hx - c.left).toFixed(2)}px`;
    glassEl.style.top = `${(cy - hy - stageTopNow).toFixed(2)}px`;
    glassEl.style.width = `${boxW.toFixed(2)}px`;
    glassEl.style.height = `${boxH.toFixed(2)}px`;
    glassEl.style.borderRadius = `${r.toFixed(2)}px`;
    glassEl.style.opacity = gsSmooth(0, 0.04, far).toFixed(3);
  } else {
    const sx = Math.max(hx / cHx, 0.04);
    const sy = Math.max(hy / cHy, 0.04);
    const tx = cx - cCx;
    const ty = cy - cCy;
    const rx = r / sx;
    const ry = r / sy;
    glassEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    glassEl.style.borderRadius = `${rx.toFixed(2)}px / ${ry.toFixed(2)}px`;
    glassEl.style.opacity = (isFramelessTrigger ? gsSmooth(0, 0.08, far) : gsSmooth(0, 0.04, far)).toFixed(3);
  }

  const inTop = Math.max(0, (cy - hy) - stageTopNow);
  const inRight = Math.max(0, (c.left + c.width) - (cx + hx));
  const inBottom = Math.max(0, (stageTopNow + c.height) - (cy + hy));
  const inLeft = Math.max(0, (cx - hx) - c.left);
  const needClip = st.out > 0.001 && (inTop > 0.5 || inRight > 0.5 || inBottom > 0.5 || inLeft > 0.5);

  listEl.style.opacity = st.out.toFixed(3);
  listEl.style.clipPath = needClip
    ? `inset(${inTop.toFixed(1)}px ${inRight.toFixed(1)}px ${inBottom.toFixed(1)}px ${inLeft.toFixed(1)}px round ${r.toFixed(1)}px)`
    : '';
  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1;
  const soft = st.out > 0.005 && st.out < 0.995 ? GLASS_MENU_GROW.contentBlur * (1 - st.out) : 0;
  listEl.style.filter = soft * dpr >= GLASS_MENU_GROW.softMinDevicePx ? `blur(${soft.toFixed(1)}px)` : '';
}

function finalizeGlassMenuOpen(st) {
  clearGlassMenuSurfaceStyles(st);
  st.open.x = 1;
  st.open.v = 0;
  st.bridge.x = 0;
  st.bridge.v = 0;
  st.recoil.x = 0;
  st.recoil.v = 0;
  st.out = 1;
  st.reveal = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade + 0.05;
  st.settleTimer = 0;
  if (st.mode === 'inline') {
    st.popoverEl.style.height = 'auto';
    st.popoverEl.style.marginTop = `${st.openMarginTop}px`;
  } else {
    refreshShellGlass(st.glassEl);
  }
  if (st.originEl && st.originEl.isConnected && st.opening === 'stretch') {
    st.originEl.style.translate = '';
    st.originEl.style.scale = '';
  }
  st.popoverEl.dataset.lgMenuState = 'open';
  st.active = false;
  if (typeof st.onOpened === 'function') {
    const fn = st.onOpened;
    st.onOpened = null;
    fn();
  }
}

function finalizeGlassMenuClose(st, opts = {}) {
  clearGlassMenuSurfaceStyles(st);
  st.open.x = 0;
  st.open.v = 0;
  st.bridge.x = 0;
  st.bridge.v = 0;
  st.recoil.x = 0;
  st.recoil.v = 0;
  st.out = 0;
  st.reveal = 0;
  st.rec = [];
  st.recT = 0;
  st.rewind = null;
  st.pushed = false;
  st.snapped = false;
  st.wasJoined = false;
  if (st.mode === 'inline') {
    st.popoverEl.style.height = '0px';
    st.popoverEl.style.marginTop = '0px';
  } else {
    refreshShellGlass(st.glassEl);
  }
  st.popoverEl.dataset.lgMenuState = 'closed';
  if (st.originSvg && st.originSvg.isConnected) {
    st.originSvg.style.opacity = '';
    st.originSvg.style.filter = '';
  }
  if (st.originEl && st.originEl.isConnected) {
    st.originEl.style.opacity = '';
    st.originEl.style.translate = '';
  }
  if (!opts.keepGreeting) {
    restoreGlassMenuTriggerStyles(st);
    st.settleTimer = 0;
    st.swScale.x = 1;
    st.swScale.v = 0;
    st.active = false;
  }
  if (typeof st.onClosed === 'function') {
    const fn = st.onClosed;
    st.onClosed = null;
    fn();
  }
}

function stepStretchMenuFrame(st, dt) {
  const { c, openMarginTop } = st;
  const maxReveal = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade + 0.05;
  const weight = Math.max(GLASS_SELECT_GOOEY.weight, 0.1);
  const kick = GLASS_SELECT_GOOEY.kick / weight;
  const small = 1 - gsSmooth(2, 2.4, st.a.width / Math.max(st.a.height, 1));
  const dtEff = dt * (st.goal === 1 ? GLASS_SELECT_QUICK.open : GLASS_SELECT_QUICK.close);

  if (st.goal === 1 && st.rewind === null) {
    const subSteps = Math.max(1, Math.min(8, Math.ceil(dtEff / 0.012)));
    const subDt = dtEff / subSteps;
    let m1 = false;
    let m2 = false;
    let m3 = false;
    let m4 = false;
    for (let si = 0; si < subSteps; si++) {
      const stageTopSub = c.top - openMarginTop * (1 - gsClamp(st.open.x, 0, 1));
      const aBottom = st.a.top + st.a.height;
      const bSub = gsClamp(st.bridge.x, 0, 1.1);
      const ySub = gsClamp(st.open.x, -0.04, 1.08);
      const tSub = gsClamp(ySub, 0, 1);
      const nearSub = gsLerp(aBottom - 6, stageTopSub - GLASS_SELECT_GOOEY.neckPull * bSub, gsSmooth(0, GLASS_SELECT_NEAR_EDGE, tSub));
      const farSub = gsLerp(aBottom - 1, stageTopSub + c.height, ySub);
      const holdSub = bSub * gsSmooth(0, 0.6, tSub);
      const bodyCySub = st.a.top + st.a.height / 2 + GLASS_SELECT_GOOEY.triggerSag * holdSub;
      const bodyHySub = st.a.height / 2 + holdSub - 2 * st.recoil.x;
      const kSub = Math.max(
        gsLerp(GLASS_SELECT_GOOEY.neckSoftness, GLASS_SELECT_GOOEY.smallNeckSoftness, small) * bSub * gsSmooth(0, 90, farSub - aBottom),
        0.05
      );
      const joinedSub = kSub > 2 * Math.max(nearSub - (bodyCySub + bodyHySub), 0);

      m1 = stepSpring(st.open, 1, { omega: GLASS_SELECT_GOOEY.openSpeed, zeta: GLASS_SELECT_GOOEY.openDamping }, subDt);
      if (m1 && Math.abs(st.open.x - 1) < 0.003 && Math.abs(st.open.v) < 0.02) {
        st.open.x = 1;
        st.open.v = 0;
        m1 = false;
      }
      const attached = st.open.x < GLASS_SELECT_GOOEY.detachAt;
      m2 = stepSpring(
        st.bridge,
        attached ? 1 : 0,
        attached ? GLASS_SELECT_ATTACH : st.snapped ? GLASS_SELECT_LET_GO : { omega: GLASS_SELECT_GOOEY.snapSpeed, zeta: 1 },
        subDt
      );
      if (!attached && m2 && Math.abs(st.bridge.x) < 0.012 && Math.abs(st.bridge.v) < 0.05) {
        st.bridge.x = 0;
        st.bridge.v = 0;
        m2 = false;
      }

      if (!st.pushed && st.open.x > 0.02) {
        st.pushed = true;
        st.recoil.v += kick * 0.5;
      }
      if (st.wasJoined && !joinedSub && !st.snapped) {
        st.snapped = true;
        st.recoil.v += kick;
      }
      st.wasJoined = joinedSub;

      m3 = stepSpring(
        st.recoil,
        0,
        { omega: GLASS_SELECT_GOOEY.recoilSpeed / Math.sqrt(weight), zeta: Math.min(GLASS_SELECT_GOOEY.recoilDamping, 0.999) },
        subDt
      );
      if (m3 && Math.abs(st.recoil.x) < 0.02 && Math.abs(st.recoil.v) < 0.05) {
        st.recoil.x = st.recoil.v = 0;
        m3 = false;
      }

      st.out = 1;
      m4 = false;
      if (st.open.x > GLASS_SELECT_GOOEY.itemsAt && st.reveal < maxReveal) {
        st.reveal = Math.min(st.reveal + subDt, maxReveal);
        m4 = st.reveal < maxReveal;
      }
    }

    const panelMoving = m1 || m2 || m4;
    if (panelMoving && st.rec.length < 1500) {
      st.recT += dtEff;
      st.rec.push({
        t: st.recT,
        open: st.open.x,
        bridge: st.bridge.x,
        rc: st.recoil.x,
        reveal: st.reveal,
        snapped: st.snapped
      });
    }
    applyGlassMenuFrame(st);
    if (!panelMoving && !m3) {
      finalizeGlassMenuOpen(st);
      activeGlassMenuPopovers.delete(st.popoverEl);
    } else if (!panelMoving && st.popoverEl.dataset.lgMenuState === 'opening') {
      st.popoverEl.dataset.lgMenuState = 'open';
    }
    return;
  }

  if (st.goal === 0 && st.rewind !== null) {
    st.rewind -= dtEff * (GLASS_SELECT_GOOEY.closeSpeed / GLASS_SELECT_GOOEY.openSpeed);
    st.out = Math.max(0, st.out - dtEff / GLASS_SELECT_LIST_OUT);

    if (st.rewind <= 0) {
      finalizeGlassMenuClose(st, { keepGreeting: true });
      if (st.originEl && st.originEl.isConnected) {
        st.settleTimer = GLASS_MENU_GROW.settleSec;
        st.swScale.x = 1;
        st.swScale.v = 0.6;
      } else {
        restoreGlassMenuTriggerStyles(st);
        st.active = false;
        activeGlassMenuPopovers.delete(st.popoverEl);
      }
      return;
    }

    let j = st.rec.length - 2;
    while (j > 0 && st.rec[j].t > st.rewind) j--;
    const f0 = st.rec[j];
    const f1 = st.rec[j + 1] || f0;
    const u = gsClamp((st.rewind - f0.t) / Math.max(f1.t - f0.t, 1e-4), 0, 1);
    st.open.x = gsLerp(f0.open, f1.open, u);
    st.bridge.x = gsLerp(f0.bridge, f1.bridge, u);
    st.recoil.x = gsLerp(f0.rc, f1.rc, u);
    st.reveal = gsLerp(f0.reveal, f1.reveal, u);
    st.snapped = f0.snapped;
    const stageTopNow = c.top - openMarginTop * (1 - gsClamp(st.open.x, 0, 1));
    st.wasJoined = computeStretchJoinMetrics(st, stageTopNow);
    applyGlassMenuFrame(st);
  }
}

function startGlassMenuLoop() {
  if (glassMenuRafId || activeGlassMenuPopovers.size === 0) return;
  glassMenuLastTs = 0;

  const tick = (now) => {
    glassMenuRafId = 0;
    if (document.hidden) {
      activeGlassMenuPopovers.forEach((popoverEl) => {
        const st = glassMenuStates.get(popoverEl);
        if (!st) return;
        if (st.goal === 1) finalizeGlassMenuOpen(st);
        else finalizeGlassMenuClose(st);
      });
      activeGlassMenuPopovers.clear();
      return;
    }

    if (shouldSkipFrame60Hz(now, glassMenuLastTs)) {
      glassMenuRafId = requestAnimationFrame(tick);
      return;
    }
    const elapsed = glassMenuLastTs > 0 ? Math.max(1, now - glassMenuLastTs) : 16.67;
    glassMenuLastTs = now;
    const dt = Math.min(0.034, Math.max(0.001, elapsed / 1000));
    const reduced = prefersReducedMotion();

    Array.from(activeGlassMenuPopovers).forEach((popoverEl) => {
      const st = glassMenuStates.get(popoverEl);
      if (!st || !st.active || !popoverEl.isConnected) {
        activeGlassMenuPopovers.delete(popoverEl);
        return;
      }

      if (reduced) {
        if (st.goal === 1) finalizeGlassMenuOpen(st);
        else finalizeGlassMenuClose(st);
        activeGlassMenuPopovers.delete(popoverEl);
        return;
      }

      if (st.goal === 0 && st.settleTimer > 0) {
        const greeting = st.settleTimer > 0.04;
        st.settleTimer = Math.max(0, st.settleTimer - dt);
        const targetScale = greeting ? 1.04 : 1;
        const mGrow = stepSpring(st.swScale, targetScale, LIQUID_SPRINGS.press, dt);
        if (st.originEl && st.originEl.isConnected) {
          st.originEl.style.scale = Math.abs(st.swScale.x - 1) > 1e-4
            ? `${st.swScale.x.toFixed(4)} ${st.swScale.x.toFixed(4)}`
            : '';
        }
        if (st.settleTimer <= 0 && (!mGrow || (Math.abs(st.swScale.x - 1) < 0.004 && Math.abs(st.swScale.v) < 0.03))) {
          restoreGlassMenuTriggerStyles(st);
          st.swScale.x = 1;
          st.swScale.v = 0;
          st.active = false;
          activeGlassMenuPopovers.delete(popoverEl);
        }
        return;
      }

      if (st.opening === 'stretch') {
        stepStretchMenuFrame(st, dt);
        return;
      }

      const spring = st.goal === 1
        ? { omega: (2 * Math.PI) / GLASS_MENU_GROW.openPeriod, zeta: 1 - GLASS_MENU_GROW.openBounce }
        : { omega: (2 * Math.PI) / GLASS_MENU_GROW.closePeriod, zeta: 1 - GLASS_MENU_GROW.closeBounce };
      const subSteps = Math.max(1, Math.min(6, Math.ceil(dt / 0.012)));
      const subDt = dt / subSteps;
      let moving = false;
      for (let i = 0; i < subSteps; i++) {
        moving = stepSpring(st.open, st.goal, spring, subDt);
      }

      const follows = gsSmooth(GLASS_MENU_GROW.contentFrom, GLASS_MENU_GROW.contentTo, gsClamp(st.open.x, 0, 1));
      st.out = st.goal === 0
        ? Math.min(follows, Math.max(0, st.out - dt / GLASS_MENU_GROW.closeFade))
        : follows;

      applyGlassMenuFrame(st);

      if (st.goal === 1) {
        if (!moving || (Math.abs(st.open.x - 1) < 0.004 && Math.abs(st.open.v) < 0.02)) {
          finalizeGlassMenuOpen(st);
          activeGlassMenuPopovers.delete(popoverEl);
        }
      } else if (st.open.x <= 0.012 && Math.abs(st.open.v) <= 0.15) {
        finalizeGlassMenuClose(st, { keepGreeting: true });
        if (st.originEl && st.originEl.isConnected) {
          st.settleTimer = GLASS_MENU_GROW.settleSec;
          st.swScale.x = 1;
          st.swScale.v = 0.6;
        } else {
          restoreGlassMenuTriggerStyles(st);
          st.active = false;
          activeGlassMenuPopovers.delete(popoverEl);
        }
      }
    });

    if (activeGlassMenuPopovers.size > 0) {
      glassMenuRafId = requestAnimationFrame(tick);
    }
  };

  glassMenuRafId = requestAnimationFrame(tick);
}

export function openGlassMenu(popoverEl, opts = {}) {
  if (!popoverEl) return;
  if (opts.mode === 'inline' || popoverEl.classList.contains('rb-detail-inline-drawer')) {
    openDetailGlassPopup(popoverEl, opts);
    return;
  }
  const {
    mode = 'popover',
    opening = 'grow',
    stageEl = null,
    glassEl = document.getElementById('spotActionMenuGlass'),
    listEl = document.getElementById('spotActionMenuList'),
    originEl = null,
    items = [],
    baseRadius = 16,
    openMarginTop = 8,
    isFramelessTrigger = false,
    instant = false,
    onOpened = null,
    onClosed = null
  } = opts;
  if (!glassEl || !listEl) return;

  let st = glassMenuStates.get(popoverEl);
  if (!st) {
    st = {
      popoverEl,
      mode,
      opening,
      stageEl,
      glassEl,
      listEl,
      originEl,
      originSvg: originEl ? originEl.querySelector('svg') : null,
      isFramelessTrigger: Boolean(isFramelessTrigger),
      baseRadius,
      openMarginTop,
      open: { x: 0, v: 0 },
      bridge: { x: 0, v: 0 },
      recoil: { x: 0, v: 0 },
      reveal: 0,
      maxIndex: 0,
      rec: [],
      recT: 0,
      rewind: null,
      pushed: false,
      snapped: false,
      wasJoined: false,
      out: 0,
      goal: 0,
      active: false,
      a: { left: 0, top: 0, width: 28, height: 28 },
      c: { left: 0, top: 0, width: 148, height: 92 },
      swScale: { x: 1, v: 0 },
      settleTimer: 0,
      onOpened,
      onClosed
    };
    glassMenuStates.set(popoverEl, st);
  } else {
    if (st.originEl && st.originEl !== originEl) {
      restoreGlassMenuTriggerStyles(st);
    }
    st.mode = mode;
    st.opening = opening;
    st.stageEl = stageEl;
    st.glassEl = glassEl;
    st.listEl = listEl;
    st.originEl = originEl;
    st.originSvg = originEl ? originEl.querySelector('svg') : null;
    st.isFramelessTrigger = Boolean(isFramelessTrigger);
    st.baseRadius = baseRadius;
    st.openMarginTop = openMarginTop;
    st.onOpened = onOpened;
    if (onClosed) st.onClosed = onClosed;
  }

  let stretchMaxIndex = 0;
  if (opening === 'stretch') {
    popoverEl.dataset.lgDropdownStretch = '1';
    const rawItems = Array.isArray(items) && items.length > 0
      ? items
      : Array.from(listEl.children).filter((el) => !el.classList.contains('hidden'));
    rawItems.forEach((raw, idx) => {
      const el = raw && raw.el ? raw.el : raw;
      if (!el || !el.style) return;
      const itemIdx = raw && typeof raw.index === 'number' ? raw.index : idx;
      el.dataset.glassItem = '1';
      el.style.setProperty('--glass-i', String(itemIdx));
      if (itemIdx > stretchMaxIndex) stretchMaxIndex = itemIdx;
    });
  } else {
    delete popoverEl.dataset.lgDropdownStretch;
  }
  st.maxIndex = stretchMaxIndex;

  const sameTriggerReversing = opening === 'stretch'
    ? (st.goal === 0 && st.rewind !== null && st.open.x > 0.004 && st.originEl === originEl)
    : (st.goal === 0 && st.open.x > 0.004 && st.originEl === originEl);
  st.settleTimer = 0;
  st.swScale.x = 1;
  st.swScale.v = 0;
  if (originEl && originEl.isConnected) {
    originEl.dataset.lgMenuTrigger = '1';
    originEl.style.translate = '';
    originEl.style.scale = '';
  }

  measureGlassMenuLayout(st);

  if (instant || prefersReducedMotion()) {
    st.goal = 1;
    finalizeGlassMenuOpen(st);
    activeGlassMenuPopovers.delete(popoverEl);
    return;
  }

  if (sameTriggerReversing) {
    if (opening === 'stretch') {
      const at = st.rewind;
      st.rec = st.rec.filter((f) => f.t <= at);
      st.recT = at;
      st.rewind = null;
      st.open.v = st.bridge.v = st.recoil.v = 0;
      st.pushed = st.open.x > 0.02;
      st.out = 1;
    }
  } else {
    st.open.x = 0;
    st.open.v = 0;
    st.bridge.x = 0;
    st.bridge.v = 0;
    st.recoil.x = 0;
    st.recoil.v = 0;
    st.reveal = 0;
    st.out = opening === 'stretch' ? 1 : 0;
    st.rec = [{ t: 0, open: 0, bridge: 0, rc: 0, reveal: 0, snapped: false }];
    st.recT = 0;
    st.rewind = null;
    st.pushed = false;
    st.snapped = false;
    st.wasJoined = false;
  }
  st.goal = 1;
  st.active = true;
  popoverEl.dataset.lgMenuState = 'opening';
  if (mode !== 'inline' && glassEl.classList.contains('is-refracting')) {
    refreshShellGlass(glassEl);
  }
  applyGlassMenuFrame(st);
  activeGlassMenuPopovers.add(popoverEl);
  startGlassMenuLoop();
}

export function closeGlassMenu(popoverEl, opts = {}) {
  if (!popoverEl) return;
  if (popoverEl.classList.contains('rb-detail-inline-drawer')) {
    closeDetailGlassPopup(popoverEl, opts);
    return;
  }
  const { instant = false, onClosed = null } = opts;
  const st = glassMenuStates.get(popoverEl);
  if (!st) {
    popoverEl.dataset.lgMenuState = 'closed';
    if (popoverEl.classList.contains('rb-detail-inline-drawer')) {
      popoverEl.style.height = '0px';
      popoverEl.style.marginTop = '0px';
    } else {
      const glassEl = document.getElementById('spotActionMenuGlass');
      if (glassEl) refreshShellGlass(glassEl);
    }
    if (typeof onClosed === 'function') onClosed();
    return;
  }

  if (onClosed) st.onClosed = onClosed;
  st.settleTimer = 0;

  if (instant || prefersReducedMotion() || st.open.x <= 0.008) {
    finalizeGlassMenuClose(st);
    activeGlassMenuPopovers.delete(popoverEl);
    return;
  }

  measureGlassMenuLayout(st);
  if (st.opening === 'stretch') {
    if (!st.active && st.rec.length <= 1) {
      st.rec = buildSyntheticGooeyTape(st.maxIndex);
      st.recT = st.rec[st.rec.length - 1].t;
    } else if (st.goal === 1 && st.rec.length <= 1) {
      st.rec.push({
        t: 0.016,
        open: Math.max(st.open.x, 0.05),
        bridge: st.bridge.x,
        rc: st.recoil.x,
        reveal: st.reveal,
        snapped: st.snapped
      });
    }
    if (st.rewind === null && st.rec.length > 1) {
      const shown = (st.maxIndex + 1) * GLASS_SELECT_GOOEY.itemsGap + GLASS_SELECT_GOOEY.itemsFade;
      let i = st.rec.length - 1;
      const isRested = (f) => f.open >= 0.995 && f.bridge <= 0.02 && f.reveal >= shown;
      while (i > 0 && isRested(st.rec[i])) i--;
      st.rewind = st.rec[Math.min(i + 1, st.rec.length - 1)].t;
    }
  }
  st.goal = 0;
  st.active = true;
  popoverEl.dataset.lgMenuState = 'closing';
  if (st.mode !== 'inline' && st.glassEl.classList.contains('is-refracting')) {
    refreshShellGlass(st.glassEl);
  }
  activeGlassMenuPopovers.add(popoverEl);
  startGlassMenuLoop();
}

// ------------------------------------------------------------
// 全域初始化入口
// ------------------------------------------------------------
let initialized = false;

export function initLiquidGlassEngine() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  ensureSvgDefsHost();

  // 1. 註冊軌 A 外殼（僅 Chromium 會實際啟用 objectBoundingBox backdrop-filter: blur saturate url；拖曳中與全開態自動卸載保滿幀）
  const shellBindings = [
    ['#appHeader', 'header'],
    ['#mobileMapFloatingTools .rb-map-float-capsule', 'capsule'],
    ['.rb-map-zoom-btn', 'capsule'],
    ['#headerPopoverPortal .rb-header-popover', 'popover'],
    ['#spotActionMenuGlass', 'popover'],
    ['#lgScrubPickerPopover', 'popover'],
    ['#spotModal .rb-modal-panel', 'popover'],
    ['#navProviderPromptPanel', 'popover'],
    ['#shareQuickImportPanel', 'hero']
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
    document.getElementById('roleThemeTrack'),
    document.getElementById('roleThemeSliderThumb')
  );
  attachSegmentedPointerLiquefy(
    document.getElementById('mobileTabSegmented'),
    document.getElementById('mobileTabIndicator')
  );

  const routeCheckBtn = document.getElementById('menuCheckBtn');
  if (routeCheckBtn) {
    const routeSwitchCtrl = attachGlassSwitch(routeCheckBtn, {
      trackSelector: '.rb-route-switch-track',
      size: 'sm',
      color: () => (document.body.classList.contains('is-memory-mode') ? '#C47F35' : '#10B981'),
      readChecked: (el) => el.getAttribute('aria-pressed') === 'true',
      isReadOnly: () => document.body.classList.contains('is-memory-mode'),
      onToggle: () => {
        if (typeof window.toggleMenuSpotCheck === 'function') {
          window.toggleMenuSpotCheck();
        }
      }
    });
    if (routeSwitchCtrl) glassSwitchControllers.set(routeCheckBtn, routeSwitchCtrl);
  }
  const rolePushBtn = document.getElementById('rolePushToggleBtn');
  if (rolePushBtn) {
    const switchCtrl = attachGlassSwitch(rolePushBtn, {
      trackSelector: '.rb-push-switch-track',
      size: 'md',
      onToggle: () => {
        if (typeof window.togglePartnerPushNotification === 'function') {
          window.togglePartnerPushNotification();
        }
      }
    });
    if (switchCtrl) glassSwitchControllers.set(rolePushBtn, switchCtrl);
  }

  // 3. 註冊指尖由內點亮、指標高光跟隨、鄰近有色按鈕光學染色與凝膠拉扯物理
  attachPointerSpecular();
  syncNeighborColorBleed();
  attachGelButtonPhysics();

  // 4. 監聽系統無障礙透明度／對比變化，立即降級回 Tier 0
  setDetailGlassPopupSolidMode(Boolean(solidMediaQuery?.matches));
  if (solidMediaQuery) {
    const handleA11yChange = () => {
      registeredShells.forEach((entry) => updateSingleShell(entry));
      if (solidMediaQuery.matches) {
        trackBLenses.forEach((state) => clearInPlaceLensFilter(state));
        glassTabControllers.forEach((ctrl) => ctrl.forceStop());
      }
      setDetailGlassPopupSolidMode(Boolean(solidMediaQuery.matches));
      glassSwitchControllers.forEach((ctrl) => ctrl.setSolidMode(solidMediaQuery.matches));
    };
    if (typeof solidMediaQuery.addEventListener === 'function') {
      solidMediaQuery.addEventListener('change', handleA11yChange);
    }
  }
}

// ------------------------------------------------------------
// 全站智慧動態捲動邊界羽化控制器（Zero-Reflow rAF 合併＋僅變動寫入）
// ------------------------------------------------------------
const scrollFadeStates = new Map();
let scrollFadeInitialized = false;
let scrollFadeResizeObserver = null;
let scrollFadeResizeRaf = 0;

function writeScrollEdgeDataset(el, st, scrollable, hasStart, hasEnd) {
  const nextScrollable = scrollable ? '1' : '0';
  const nextStart = hasStart ? '1' : '0';
  const nextEnd = hasEnd ? '1' : '0';
  if (st.scrollable !== nextScrollable) {
    st.scrollable = nextScrollable;
    el.dataset.edgeScrollable = nextScrollable;
  }
  if (st.start !== nextStart) {
    st.start = nextStart;
    el.dataset.edgeStart = nextStart;
  }
  if (st.end !== nextEnd) {
    st.end = nextEnd;
    el.dataset.edgeEnd = nextEnd;
  }
}

function measureScrollEdgeElement(el) {
  const st = scrollFadeStates.get(el);
  if (!st || !el.isConnected) return;
  const mode = el.getAttribute('data-scroll-fade') || '';
  if (!mode) return;

  if (mode === 'y-desktop' && (typeof window === 'undefined' || window.innerWidth < 1024)) {
    writeScrollEdgeDataset(el, st, false, false, false);
    return;
  }

  const isHorizontal = mode.startsWith('x');
  if (isHorizontal) {
    const clientW = el.clientWidth;
    const scrollW = el.scrollWidth;
    const scrollL = el.scrollLeft;
    if (clientW <= 0) {
      writeScrollEdgeDataset(el, st, false, false, false);
      return;
    }
    const maxScroll = Math.max(0, scrollW - clientW);
    const scrollable = maxScroll > 4;
    const hasStart = scrollable && scrollL > 3;
    const hasEnd = scrollable && (maxScroll - scrollL) > 4;
    writeScrollEdgeDataset(el, st, scrollable, hasStart, hasEnd);
  } else {
    const clientH = el.clientHeight;
    const scrollH = el.scrollHeight;
    const scrollT = el.scrollTop;
    if (clientH <= 0) {
      writeScrollEdgeDataset(el, st, false, false, false);
      return;
    }
    const maxScroll = Math.max(0, scrollH - clientH);
    const scrollable = maxScroll > 4;
    const hasStart = scrollable && scrollT > 3;
    const hasEnd = scrollable && (maxScroll - scrollT) > 4;
    writeScrollEdgeDataset(el, st, scrollable, hasStart, hasEnd);
  }
}

function scheduleScrollEdgeMeasure(el) {
  const st = scrollFadeStates.get(el);
  if (!st || st.rafId) return;
  st.rafId = requestAnimationFrame(() => {
    st.rafId = 0;
    measureScrollEdgeElement(el);
  });
}

function registerScrollFadeElement(el) {
  if (!el || scrollFadeStates.has(el)) return;
  const st = { rafId: 0, scrollable: '', start: '', end: '' };
  scrollFadeStates.set(el, st);

  el.addEventListener('scroll', () => {
    scheduleScrollEdgeMeasure(el);
  }, { passive: true });

  if (scrollFadeResizeObserver) {
    scrollFadeResizeObserver.observe(el);
  }

  const dynamicIds = new Set([
    'spotList',
    'commentList',
    'dateHoursPopoverList',
    'tripCabinetList',
    'candidatePickerList',
    'multiStopPreviewList',
    'spotModalScrollBody',
    'qiCategoryStrip'
  ]);
  if (typeof MutationObserver === 'function' && (dynamicIds.has(el.id) || el.getAttribute('data-scroll-fade') === 'x-sm')) {
    const mo = new MutationObserver(() => {
      scheduleScrollEdgeMeasure(el);
    });
    mo.observe(el, { childList: true, subtree: false });
  }

  scheduleScrollEdgeMeasure(el);
}

export function refreshScrollEdgeFades(rootOrEl) {
  if (typeof document === 'undefined') return;
  if (rootOrEl && rootOrEl.nodeType === 1) {
    if (rootOrEl.hasAttribute('data-scroll-fade')) {
      registerScrollFadeElement(rootOrEl);
      scheduleScrollEdgeMeasure(rootOrEl);
    }
    rootOrEl.querySelectorAll('[data-scroll-fade]').forEach((el) => {
      registerScrollFadeElement(el);
      scheduleScrollEdgeMeasure(el);
    });
    return;
  }
  scrollFadeStates.forEach((_, el) => {
    scheduleScrollEdgeMeasure(el);
  });
}

export function initScrollEdgeFades() {
  if (scrollFadeInitialized || typeof document === 'undefined') return;
  scrollFadeInitialized = true;

  if (typeof ResizeObserver === 'function') {
    scrollFadeResizeObserver = new ResizeObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        const target = entries[i].target;
        if (scrollFadeStates.has(target)) {
          scheduleScrollEdgeMeasure(target);
        }
      }
    });
  }

  document.querySelectorAll('[data-scroll-fade]').forEach((el) => {
    registerScrollFadeElement(el);
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (scrollFadeResizeRaf) return;
      scrollFadeResizeRaf = requestAnimationFrame(() => {
        scrollFadeResizeRaf = 0;
        scrollFadeStates.forEach((_, el) => {
          scheduleScrollEdgeMeasure(el);
        });
      });
    }, { passive: true });
  }
}

export { applyCappedRubberBand };
