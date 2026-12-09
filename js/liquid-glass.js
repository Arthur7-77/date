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
  LIQUID_SPRINGS,
  prefersReducedMotion,
  rubberBandHyperbolic,
  stepSpring,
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
    frost: 0.9,
    saturate: 1.92,
    strength: 0.155,
    depth: 0.50,
    curvature: 0.32,
    bend: 0.94,
    bendWidth: 0.36,
    dispersion: 0.18,
    specular: 1.38,
    sheen: 0.66,
    sheenWidth: 3.5,
    sheenFalloff: 1.4,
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
    frost: 1.8,
    saturate: 1.92,
    strength: 0.115,
    depth: 0.34,
    curvature: 0.24,
    bend: 0.92,
    bendWidth: 0.28,
    dispersion: 0,
    specular: 1.34,
    sheen: 0.66,
    sheenWidth: 3.5,
    sheenFalloff: 1.4,
    sheenAngle: 45,
    glow: 0.14,
    glowSpread: 1,
    glowFalloff: 0.5,
    sheenDark: false,
    mapSize: 128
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
    mapUrl
  } = cfg;

  const isMemory = typeof document !== 'undefined' && document.body?.classList.contains('is-memory-mode');
  filterEl.setAttribute('id', id);
  if (useObjectBBox) {
    filterEl.setAttribute('filterUnits', 'objectBoundingBox');
    filterEl.setAttribute('primitiveUnits', 'objectBoundingBox');
    filterEl.setAttribute('x', '-0.06');
    filterEl.setAttribute('y', '-0.06');
    filterEl.setAttribute('width', '1.12');
    filterEl.setAttribute('height', '1.12');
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
    ? Math.min(0.14, dispScale / Math.max(boxW, boxH, 1))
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
  if (el.classList.contains('rb-header-popover') && !el.classList.contains('is-open') && el.dataset.lgSelectState !== 'closing') return false;
  if (el.id === 'spotActionMenuGlass') {
    const pop = document.getElementById('spotActionMenuPopover');
    if (!pop || pop.dataset.lgMenuState !== 'open') return false;
  }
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
  const fullLiftedSheet = el.id === 'mobileSheetSurface' && el.classList.contains('is-full-lifted');
  const draggingSheet = el.id === 'mobileSheetSurface' && Boolean(document.getElementById('spotListSection')?.classList.contains('is-dragging'));
  if (!supportsBackdropUrl || solidDisabled || fullLiftedSheet || draggingSheet || !isElementVisibleForGlass(el)) {
    if (el.classList.contains('is-refracting')) {
      el.classList.remove('is-refracting');
      el.style.removeProperty('backdrop-filter');
      el.style.removeProperty('-webkit-backdrop-filter');
    }
    return;
  }

  // 以未受 CSS scale 動畫影響之排版寬高量測（徹底避免展開中途被讀成 86% 裁切框）
  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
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
  const rawDispScale = preset.strength * norm;
  const dispScale = Math.min(presetName === 'sheet' ? 40 : 68, rawDispScale);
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

const GLASS_TABS_SPEC = Object.freeze({
  travelW: 0.14,
  travelH: 0.48,
  compactTravelW: 0.16,
  compactTravelH: 0.52,
  holdMs: 100,
  graceMs: 80,
  arriveEps: 0.08,
  glowHoldSec: 0.05,
  glowRiseSpeed: 90,
  glowFadeSpeed: 11,
  mirrorReachPx: 38
});

function parseFirstChromaticRgb(cssStr) {
  if (!cssStr || cssStr === 'none' || cssStr === 'transparent') return null;
  const re = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/gi;
  let best = null;
  let match;
  while ((match = re.exec(cssStr)) !== null) {
    const r = Math.round(Number(match[1]));
    const g = Math.round(Number(match[2]));
    const b = Math.round(Number(match[3]));
    let a = 1;
    if (match[4] !== undefined) {
      a = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
    }
    if (!(a >= 0.25)) continue;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < 42) continue;
    if (!best || chroma > best.chroma) {
      best = { r, g, b, chroma };
    }
  }
  return best;
}

const NEIGHBOR_MIRROR_CANDIDATES = [
  '#mobilePrimaryAddSpotBtn',
  '#mobilePrimaryNavBtn',
  '#mobileOptimizeRouteBtn',
  '#emptySpotHint .lg-btn-gem',
  '#emptySpotHint .w-11',
  '#spotList .rb-spot-card.is-selected',
  '#roleCardsGrid .rb-role-card.is-selected',
  '#headerBrandBadge'
].join(', ');

function measureRealNeighborChroma(state) {
  const containerEl = state?.containerEl;
  if (typeof document === 'undefined' || !containerEl) {
    if (state) {
      state.containerRect = null;
      state.realNeighbors = [];
    }
    return;
  }
  const cRect = containerEl.getBoundingClientRect();
  state.containerRect = cRect;
  const found = [];
  const els = document.querySelectorAll(NEIGHBOR_MIRROR_CANDIDATES);
  for (const el of els) {
    if (!el || containerEl.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.08) continue;
    // 只取垂直/水平距離軌道外框 <= mirrorReachPx + 18px 內的真實彩色元素
    const gapX = Math.max(0, r.left - cRect.right, cRect.left - r.right);
    const gapY = Math.max(0, r.top - cRect.bottom, cRect.top - r.bottom);
    if (Math.hypot(gapX, gapY) > GLASS_TABS_SPEC.mirrorReachPx + 18) continue;

    const rgb =
      parseFirstChromaticRgb(cs.backgroundImage) ||
      parseFirstChromaticRgb(cs.backgroundColor) ||
      parseFirstChromaticRgb(cs.borderTopColor);
    if (!rgb) continue;
    found.push({
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      cx: r.left + r.width * 0.5,
      cy: r.top + r.height * 0.5,
      r: rgb.r,
      g: rgb.g,
      b: rgb.b,
      chroma: rgb.chroma
    });
  }
  state.realNeighbors = found;
}

function getContainerSwellProfile(containerEl) {
  if (containerEl?.id === 'mobileExpandedSegmented') {
    return { w: GLASS_TABS_SPEC.compactTravelW, h: GLASS_TABS_SPEC.compactTravelH };
  }
  return { w: GLASS_TABS_SPEC.travelW, h: GLASS_TABS_SPEC.travelH };
}

function applyLensVisualVars(state, { pressVal = 0, budVal = 1, glowVal = 0, lensLocalX = null, lensW = null, velStretch = 0 } = {}) {
  const thumbEl = state?.thumbEl;
  const containerEl = state?.containerEl;
  if (!thumbEl || !containerEl) return;

  const profile = getContainerSwellProfile(containerEl);
  const p = Math.max(-0.12, Math.min(1.15, pressVal));
  const pc = Math.max(0, Math.min(1, pressVal));
  const s = Math.max(0, Math.min(1.15, budVal));
  const sx = (1 + profile.w * p + velStretch) * s;
  const sy = (1 + profile.h * p - velStretch * 0.4) * s;

  if (!state.realNeighbors || !state.containerRect) {
    measureRealNeighborChroma(state);
  }

  let wT = 0, wB = 0, wL = 0, wR = 0;
  let rT = 0, gT = 0, bT = 0;
  let rB = 0, gB = 0, bB = 0;
  let rL = 0, gL = 0, bL = 0;
  let rR = 0, gR = 0, bR = 0;

  if (pc > 0.01 && state.containerRect && state.realNeighbors && state.realNeighbors.length > 0) {
    const cRect = state.containerRect;
    const wBox = Number.isFinite(lensW) && lensW > 0 ? lensW : (state.lastThumbW || 60);
    const hBox = state.lastThumbH || Math.max(22, cRect.height - 6);
    const lx = Number.isFinite(lensLocalX)
      ? lensLocalX
      : ((state.lastInsetX || 3) + Math.max(0, cRect.width - wBox - (state.lastInsetX || 3) * 2) * (state.lastProgress || 0));
    const ly = Math.max(0, (cRect.height - hBox) * 0.5);

    const lLeft = cRect.left + lx;
    const lTop = cRect.top + ly;
    const lRight = lLeft + wBox;
    const lBottom = lTop + hBox;
    const lCx = lLeft + wBox * 0.5;
    const lCy = lTop + hBox * 0.5;
    const reach = GLASS_TABS_SPEC.mirrorReachPx;

    for (const nb of state.realNeighbors) {
      const gapX = Math.max(0, nb.left - lRight, lLeft - nb.right);
      const gapY = Math.max(0, nb.top - lBottom, lTop - nb.bottom);
      const dist = Math.hypot(gapX, gapY);
      if (dist >= reach) continue;

      const baseW = Math.pow(1 - dist / reach, 1.5) * Math.min(1, nb.chroma / 180) * pc;
      const dx = nb.cx - lCx;
      const dy = nb.cy - lCy;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const sumAbs = Math.max(1, absDx + absDy);

      if (gapY >= gapX && absDy > 0) {
        const contribY = baseW * (gapX === 0 ? 1 : Math.max(0.35, absDy / sumAbs));
        if (dy < 0) {
          rT += nb.r * contribY; gT += nb.g * contribY; bT += nb.b * contribY; wT += contribY;
        } else {
          rB += nb.r * contribY; gB += nb.g * contribY; bB += nb.b * contribY; wB += contribY;
        }
      }
      if (gapX > gapY && absDx > 0) {
        const contribX = baseW * (gapY === 0 ? 1 : Math.max(0.35, absDx / sumAbs));
        if (dx < 0) {
          rL += nb.r * contribX; gL += nb.g * contribX; bL += nb.b * contribX; wL += contribX;
        } else {
          rR += nb.r * contribX; gR += nb.g * contribX; bR += nb.b * contribX; wR += contribX;
        }
      }
    }
  }

  const fmtRgb = (w, r, g, b) => (w > 0.005 ? `${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)}` : '255, 255, 255');
  const capW = (w) => Math.min(0.85, Math.max(0, w)).toFixed(3);

  const st = thumbEl.style;
  st.setProperty('--lg-lens-sx', sx.toFixed(4));
  st.setProperty('--lg-lens-sy', sy.toFixed(4));
  st.setProperty('--lg-lens-clear', pc.toFixed(4));
  st.setProperty('--lg-lens-glow', Math.max(0, Math.min(1, glowVal)).toFixed(4));
  st.setProperty('--lg-mirror-t', capW(wT));
  st.setProperty('--lg-mirror-b', capW(wB));
  st.setProperty('--lg-mirror-l', capW(wL));
  st.setProperty('--lg-mirror-r', capW(wR));
  st.setProperty('--lg-mirror-rgb-t', fmtRgb(wT, rT, gT, bT));
  st.setProperty('--lg-mirror-rgb-b', fmtRgb(wB, rB, gB, bB));
  st.setProperty('--lg-mirror-rgb-l', fmtRgb(wL, rL, gL, bL));
  st.setProperty('--lg-mirror-rgb-r', fmtRgb(wR, rR, gR, bR));

  state.curSx = sx;
  state.curSy = sy;
  state.curClear = pc;
}

function clearLensVisualVars(state) {
  const thumbEl = state?.thumbEl;
  const containerEl = state?.containerEl;
  if (thumbEl) {
    thumbEl.classList.remove('is-liquefying', 'is-liquid-moving');
    delete thumbEl.dataset.moveDir;
    const st = thumbEl.style;
    st.removeProperty('--lg-lens-sx');
    st.removeProperty('--lg-lens-sy');
    st.removeProperty('--lg-lens-clear');
    st.removeProperty('--lg-lens-glow');
    st.removeProperty('--lg-mirror-t');
    st.removeProperty('--lg-mirror-b');
    st.removeProperty('--lg-mirror-l');
    st.removeProperty('--lg-mirror-r');
    st.removeProperty('--lg-mirror-rgb-t');
    st.removeProperty('--lg-mirror-rgb-b');
    st.removeProperty('--lg-mirror-rgb-l');
    st.removeProperty('--lg-mirror-rgb-r');
  }
  if (containerEl) {
    delete containerEl.dataset.glassMoving;
    delete containerEl.dataset.glassTraveling;
  }
  if (state) {
    state.containerRect = null;
    state.realNeighbors = null;
    state.curSx = 1;
    state.curSy = 1;
    state.curClear = 0;
  }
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
  clearLensVisualVars(state);
}

function ensureControlLensState(containerEl, thumbEl, mode) {
  if (!containerEl) return null;
  if (trackBLenses.has(containerEl)) return trackBLenses.get(containerEl);
  const host = ensureSvgDefsHost();
  if (!host) return null;

  const uid = ++ctrlUidCounter;
  const filterEl = createSvgEl('filter', { id: `lg-ctrl-${uid}-v0` });
  host.appendChild(filterEl);

  // WebKit 鐵律 4：鎖定明確 px 高度 ＋ overflow: visible; contain: layout style（允許膨脹水滴超出軌道外緣零裁切）
  if (mode === 'segmented') {
    const h = containerEl.offsetHeight;
    if (h > 0) containerEl.style.height = `${h}px`;
    containerEl.style.overflow = 'visible';
    containerEl.style.contain = 'layout style';
  }

  const state = {
    containerEl,
    thumbEl,
    mode,
    uid,
    filterEl,
    active: false,
    tabPressed: false,
    tabTraveling: false,
    lastProgress: 0,
    lastBoxW: 0,
    lastBoxH: 0,
    lastInsetX: 3,
    lastThumbW: 0,
    lastThumbH: 0,
    lastThumbR: 12,
    stretch: 0,
    curSx: 1,
    curSy: 1,
    curClear: 0,
    neighborPalette: null,
    pressSpring: { x: 0, v: 0 },
    budSpring: { x: 1, v: 0 },
    glowPhase: 'idle', // 'idle' | 'rise' | 'hold' | 'fade'
    glowTimer: 0,
    glowVal: 0,
    wasTraveling: false,
    morphRafId: 0,
    morphLastTs: 0,
    wobble: null
  };

  state.wobble = createLensWobble({
    onUpdate(stretch, settled) {
      state.stretch = stretch;
      if (state.tabSpringActive) return;
      if (containerEl.id === 'mobileExpandedSegmented') {
        if (!state.active && !state.tabPressed && settled && state.pressSpring.x < 0.004 && state.glowVal < 0.005) {
          clearInPlaceLensFilter(state);
        }
        return;
      }
      if (!state.active && settled) {
        clearInPlaceLensFilter(state);
      }
    }
  });

  trackBLenses.set(containerEl, state);
  return state;
}

function stepBriefGlow(state, dt) {
  if (state.glowPhase === 'idle') return false;
  if (state.glowPhase === 'rise') {
    state.glowVal = Math.min(1, state.glowVal + dt * GLASS_TABS_SPEC.glowRiseSpeed);
    if (state.glowVal >= 0.995) {
      state.glowVal = 1;
      state.glowPhase = 'hold';
      state.glowTimer = 0;
    }
    return true;
  }
  if (state.glowPhase === 'hold') {
    state.glowTimer += dt;
    if (state.glowTimer >= GLASS_TABS_SPEC.glowHoldSec) {
      state.glowPhase = 'fade';
    }
    return true;
  }
  if (state.glowPhase === 'fade') {
    state.glowVal = Math.max(0, state.glowVal - dt * GLASS_TABS_SPEC.glowFadeSpeed);
    if (state.glowVal <= 0.005) {
      state.glowVal = 0;
      state.glowPhase = 'idle';
      return false;
    }
    return true;
  }
  return false;
}

function triggerBriefGlow(state) {
  if (!state) return;
  state.glowPhase = 'rise';
  state.glowTimer = 0;
}

function refreshSegmentedGeometryCache(state) {
  const { containerEl, thumbEl } = state;
  state.lastBoxW = containerEl.offsetWidth || 132;
  state.lastBoxH = containerEl.offsetHeight || 32;
  if (state.mode === 'segmented' && containerEl.offsetHeight > 0 && (!containerEl.style.height || parseFloat(containerEl.style.height) <= 0)) {
    containerEl.style.height = `${containerEl.offsetHeight}px`;
  }
  state.lastThumbW = (thumbEl && thumbEl.offsetWidth) || Math.round(state.lastBoxW * 0.45);
  state.lastThumbH = (thumbEl && thumbEl.offsetHeight) || Math.max(20, state.lastBoxH - 6);
  state.lastThumbR = Math.min(9, state.lastThumbH / 2);
  if (containerEl.id === 'mobileExpandedSegmented') {
    state.lastInsetX = Math.max(3, (thumbEl && thumbEl.offsetLeft) || 3);
  } else {
    state.lastInsetX = 3;
  }
}

function stepDrawerSegmentedMorphLoop(state, now) {
  state.morphRafId = 0;
  if (!state.morphLastTs) state.morphLastTs = now;
  const dt = Math.min(0.05, Math.max(0.001, (now - state.morphLastTs) / 1000));
  state.morphLastTs = now;

  if (Boolean(solidMediaQuery?.matches) || prefersReducedMotion()) {
    clearInPlaceLensFilter(state);
    return;
  }

  const open = Boolean(state.tabPressed || state.tabTraveling);
  stepSpring(state.pressSpring, open ? 1 : 0, LIQUID_SPRINGS.press, dt);
  const movingGlow = stepBriefGlow(state, dt);

  const profile = getContainerSwellProfile(state.containerEl);
  const velStretch = Math.min(0.035, Math.max(0, state.stretch * 0.10));
  const sx = 1 + profile.w * Math.max(-0.12, Math.min(1.15, state.pressSpring.x)) + velStretch;
  const sy = 1 + profile.h * Math.max(-0.12, Math.min(1.15, state.pressSpring.x)) - velStretch * 0.4;
  const pc = Math.max(0, Math.min(1, state.pressSpring.x));

  if (!state.lastBoxW) refreshSegmentedGeometryCache(state);
  const travel = Math.max(0, state.lastBoxW - state.lastThumbW - state.lastInsetX * 2);
  const lensX = state.lastInsetX + travel * state.lastProgress;
  const lensY = Math.max(0, (state.lastBoxH - state.lastThumbH) * 0.5);

  if (state.thumbEl) {
    state.thumbEl.classList.add('is-liquefying');
    if (open) state.thumbEl.classList.add('is-liquid-moving');
  }
  state.containerEl.dataset.glassMoving = '';
  if (open) state.containerEl.dataset.glassTraveling = '';
  else delete state.containerEl.dataset.glassTraveling;

  applyLensVisualVars(state, {
    pressVal: state.pressSpring.x,
    budVal: 1,
    glowVal: state.glowVal,
    lensLocalX: lensX,
    lensW: state.lastThumbW,
    velStretch
  });

  if (pc > 0.015) {
    state.active = true;
    updateInPlaceLensFilter(state, {
      boxW: state.lastBoxW,
      boxH: state.lastBoxH,
      lensX,
      lensY,
      lensW: state.lastThumbW,
      lensH: state.lastThumbH,
      lensR: state.lastThumbR,
      scaleX: sx,
      scaleY: sy,
      clear: pc
    });
  } else {
    state.containerEl.style.removeProperty('filter');
    state.containerEl.style.removeProperty('-webkit-filter');
  }

  const pressSettled = !open && Math.abs(state.pressSpring.x) < 0.008 && Math.abs(state.pressSpring.v) < 0.08;
  const stillAlive = open || !pressSettled || movingGlow || state.glowVal > 0.008;
  if (stillAlive) {
    state.morphRafId = requestAnimationFrame((ts) => stepDrawerSegmentedMorphLoop(state, ts));
  } else {
    state.pressSpring.x = 0;
    state.pressSpring.v = 0;
    state.glowVal = 0;
    state.glowPhase = 'idle';
    state.morphLastTs = 0;
    clearInPlaceLensFilter(state);
  }
}

/**
 * 供 sheet.js 同步更新抽屜分頁膠囊（#mobileExpandedSegmented）的 GlassLens 形變、鄰居染色與軌 B 原地折射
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
  const traveling = cfg.traveling !== undefined ? Boolean(cfg.traveling) : active;
  if (cfg.pressed !== undefined) state.tabPressed = Boolean(cfg.pressed);
  state.hold = hold;
  state.lastProgress = progress;

  if (Boolean(solidMediaQuery?.matches) || prefersReducedMotion() || cfg.immediate) {
    if (state.morphRafId) {
      cancelAnimationFrame(state.morphRafId);
      state.morphRafId = 0;
    }
    state.tabPressed = false;
    state.tabTraveling = false;
    state.wasTraveling = false;
    state.hold = 0;
    state.wobble.stop();
    clearInPlaceLensFilter(state);
    return;
  }

  if (containerEl.id === 'mobileExpandedSegmented') {
    if (state.wasTraveling && !traveling && !state.tabPressed) {
      triggerBriefGlow(state);
    }
    state.wasTraveling = traveling;
    state.tabTraveling = traveling;

    const shouldRun = Boolean(active || traveling || state.tabPressed);
    if (!state.lastBoxW || shouldRun && !state.active) {
      refreshSegmentedGeometryCache(state);
    }
    state.wobble.setHold(hold);
    state.wobble.pushPosition(progress * (state.lastBoxW || 148));

    if (shouldRun || Math.abs(state.pressSpring.x) > 0.008 || state.glowVal > 0.008) {
      if (!state.realNeighbors) measureRealNeighborChroma(state);
      if (!state.morphRafId) {
        state.morphLastTs = performance.now();
        state.morphRafId = requestAnimationFrame((ts) => stepDrawerSegmentedMorphLoop(state, ts));
      }
    }
    return;
  }

  // 非抽屜通用 fallback（如 #roleNavTrack / #roleThemeTrack 的靜態拖曳補強）
  if (!active) {
    state.hold = 0;
    state.active = false;
    state.wobble.stop();
    clearInPlaceLensFilter(state);
    return;
  }

  const wasActive = state.active;
  state.active = true;
  if (!wasActive || !state.lastBoxW) {
    refreshSegmentedGeometryCache(state);
    measureRealNeighborChroma(state);
  }
  state.thumbEl?.classList.add('is-liquefying');
  state.wobble.setHold(hold);
  state.wobble.pushPosition(progress * state.lastBoxW);

  const travel = Math.max(0, state.lastBoxW - state.lastThumbW - 6);
  const lensX = 3 + travel * progress;
  const lensY = Math.max(0, (state.lastBoxH - state.lastThumbH) * 0.5);

  applyLensVisualVars(state, {
    pressVal: 0.92,
    budVal: 1,
    glowVal: 0,
    lensLocalX: lensX,
    lensW: state.lastThumbW,
    velStretch: Math.min(0.035, state.stretch * 0.10)
  });
  updateInPlaceLensFilter(state, {
    boxW: state.lastBoxW,
    boxH: state.lastBoxH,
    lensX,
    lensY,
    lensW: state.lastThumbW,
    lensH: state.lastThumbH,
    lensR: state.lastThumbR,
    scaleX: state.curSx,
    scaleY: state.curSy,
    clear: 0.92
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

const TAB_SPRING_MANAGED_IDS = new Set([
  'mobileTravelModeSegmented',
  'travelModeSegmented',
  'mobileTabSegmented',
  'navProviderSegmented',
  'roleNavTrack',
  'roleThemeTrack'
]);

function attachSegmentedPointerLiquefy(containerEl, thumbEl) {
  if (!containerEl || !thumbEl) return;
  const state = ensureControlLensState(containerEl, thumbEl, 'segmented');
  if (!state) return;

  // 1. #mobileExpandedSegmented 由 sheet.js paneSpring 水平驅動；此處補齊按下即時澎潤 + 放手收斂
  if (containerEl.id === 'mobileExpandedSegmented') {
    let activePtr = -1;
    let downX = 0;
    let downY = 0;
    let draggedFromSel = false;

    containerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || activePtr !== -1 || Boolean(solidMediaQuery?.matches)) return;
      activePtr = e.pointerId;
      downX = e.clientX || 0;
      downY = e.clientY || 0;
      draggedFromSel = false;
      triggerHaptic('soft', { syncGesture: true });
      if (!prefersReducedMotion()) {
        updateSegmentedLensMotion('mobileExpandedSegmented', {
          active: true,
          progress: state.lastProgress,
          pressed: true,
          traveling: state.tabTraveling,
          hold: 0.12
        });
      }
    }, { passive: true });

    const releaseDrawerPress = (e) => {
      if (activePtr === -1 || (e && e.pointerId !== undefined && e.pointerId !== activePtr)) return;
      activePtr = -1;
      state.tabPressed = false;
      if (!prefersReducedMotion() && !state.tabTraveling && state.morphRafId === 0) {
        updateSegmentedLensMotion('mobileExpandedSegmented', {
          active: false,
          progress: state.lastProgress,
          pressed: false,
          traveling: false,
          hold: 0
        });
      }
    };
    window.addEventListener('pointerup', releaseDrawerPress, { passive: true });
    window.addEventListener('pointercancel', releaseDrawerPress, { passive: true });
    return;
  }

  // 2. 忠實 GlassTabs / GlassLens 彈簧物理控制器（#mobileTravelModeSegmented 等）
  if (TAB_SPRING_MANAGED_IDS.has(containerEl.id)) {
    thumbEl.classList.add('is-lg-spring-driven');
    state.tabSpringActive = true;

    const getButtons = () => Array.from(containerEl.querySelectorAll('button'));
    const isBtnSelected = (btn) => Boolean(
      btn && (
        btn.classList.contains('is-active') ||
        btn.getAttribute('aria-pressed') === 'true' ||
        btn.getAttribute('aria-selected') === 'true'
      )
    );
    const measureBtnBoxes = () => {
      const boxRect = containerEl.getBoundingClientRect();
      return getButtons()
        .filter((b) => b.offsetWidth > 1)
        .map((b) => ({
          el: b,
          left: b.offsetLeft,
          w: b.offsetWidth,
          cx: b.offsetLeft + b.offsetWidth * 0.5,
          h: b.offsetHeight || 28,
          selected: isBtnSelected(b)
        }))
        .map((o) => ({ ...o, containerLeft: boxRect.left }));
    };

    const ctrl = {
      initialized: false,
      active: false,
      pressed: false,
      finger: -1,
      moved: false,
      apart: false,
      leaving: false,
      dragX: null,
      downX: 0,
      downY: 0,
      lastX: 0,
      holdTimer: 0,
      graceTimer: 0,
      clickSuppressTimer: 0,
      rafId: 0,
      lastTs: 0,
      wasTraveling: false,
      targetLeft: 11,
      targetW: 90,
      mx: { x: 11, v: 0 },
      mw: { x: 90, v: 0 },
      boxesCache: null
    };
    state.tabCtrl = ctrl;

    const stopLoop = () => {
      if (ctrl.rafId) {
        cancelAnimationFrame(ctrl.rafId);
        ctrl.rafId = 0;
      }
    };

    const suppressClickOnce = () => {
      const blocker = (ev) => {
        ev.stopImmediatePropagation();
        ev.preventDefault();
      };
      containerEl.addEventListener('click', blocker, { capture: true, once: true });
      if (ctrl.clickSuppressTimer) clearTimeout(ctrl.clickSuppressTimer);
      ctrl.clickSuppressTimer = setTimeout(() => {
        containerEl.removeEventListener('click', blocker, true);
        ctrl.clickSuppressTimer = 0;
      }, 65);
    };

    const stopToRest = () => {
      stopLoop();
      ctrl.active = false;
      ctrl.pressed = false;
      ctrl.apart = false;
      ctrl.leaving = false;
      ctrl.wasTraveling = false;
      ctrl.dragX = null;
      state.pressSpring.x = 0;
      state.pressSpring.v = 0;
      state.budSpring.x = 1;
      state.budSpring.v = 0;
      state.glowVal = 0;
      state.glowPhase = 'idle';
      ctrl.mx.x = ctrl.targetLeft;
      ctrl.mx.v = 0;
      ctrl.mw.x = ctrl.targetW;
      ctrl.mw.v = 0;
      thumbEl.style.width = `${ctrl.targetW}px`;
      thumbEl.style.transform = `translate3d(${ctrl.targetLeft.toFixed(2)}px, 0, 0)`;
      if (!thumbEl.classList.contains('rb-role-nav-thumb')) {
        thumbEl.style.opacity = '1';
      }
      clearInPlaceLensFilter(state);
    };

    const stepLoop = (now) => {
      ctrl.rafId = 0;
      if (!ctrl.active) return;
      if (Boolean(solidMediaQuery?.matches) || prefersReducedMotion()) {
        stopToRest();
        return;
      }
      if (!ctrl.lastTs) ctrl.lastTs = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - ctrl.lastTs) / 1000));
      ctrl.lastTs = now;

      let goalLeft = ctrl.targetLeft;
      let goalW = ctrl.targetW;
      const boxes = ctrl.boxesCache || measureBtnBoxes();

      if (ctrl.dragX !== null && boxes.length > 0) {
        const minL = boxes[0].left;
        const maxL = boxes[boxes.length - 1].left;
        let near = boxes[0];
        let bestD = Infinity;
        for (const o of boxes) {
          const dd = Math.abs(o.cx - ctrl.dragX);
          if (dd < bestD) { bestD = dd; near = o; }
        }
        goalW = near.w;
        goalLeft = Math.max(minL, Math.min(maxL, ctrl.dragX - goalW * 0.5));
      } else if (ctrl.apart) {
        goalLeft = ctrl.mx.x;
        goalW = ctrl.mw.x;
      }

      const posSpring = ctrl.dragX !== null ? LIQUID_SPRINGS.drag : LIQUID_SPRINGS.slide;
      const prevMx = ctrl.mx.x;
      stepSpring(ctrl.mx, goalLeft, posSpring, dt);
      stepSpring(ctrl.mw, goalW, posSpring, dt);

      const traveling = ctrl.dragX === null && Math.abs(ctrl.mx.x - goalLeft) > Math.max(24, goalW) * GLASS_TABS_SPEC.arriveEps;
      if (ctrl.wasTraveling && !traveling && !ctrl.pressed && !ctrl.apart && !ctrl.leaving) {
        triggerBriefGlow(state);
      }
      ctrl.wasTraveling = traveling;

      const open = ctrl.pressed || traveling || ctrl.apart;
      stepSpring(state.pressSpring, open ? 1 : 0, LIQUID_SPRINGS.press, dt);
      stepSpring(state.budSpring, ctrl.leaving ? 0 : 1, LIQUID_SPRINGS.press, dt);
      const moveG = stepBriefGlow(state, dt);

      if (ctrl.leaving && state.budSpring.x < 0.02) {
        stopToRest();
        return;
      }

      const dxFrame = ctrl.mx.x - prevMx;
      const velStretch = Math.min(0.032, Math.abs(ctrl.mx.v) / 2600);

      thumbEl.style.width = `${ctrl.mw.x.toFixed(2)}px`;
      thumbEl.style.transform = `translate3d(${ctrl.mx.x.toFixed(2)}px, 0, 0)`;
      if (!thumbEl.classList.contains('rb-role-nav-thumb')) {
        thumbEl.style.opacity = '1';
      }

      containerEl.dataset.glassMoving = '';
      if (!open || ctrl.leaving) delete containerEl.dataset.glassTraveling;
      else containerEl.dataset.glassTraveling = '';

      thumbEl.classList.add('is-liquid-moving', 'is-liquefying');
      if (Math.abs(dxFrame) > 0.25) {
        thumbEl.dataset.moveDir = dxFrame > 0 ? 'right' : 'left';
      }

      applyLensVisualVars(state, {
        pressVal: state.pressSpring.x,
        budVal: state.budSpring.x,
        glowVal: state.glowVal,
        lensLocalX: ctrl.mx.x,
        lensW: ctrl.mw.x,
        velStretch
      });

      const pc = Math.max(0, Math.min(1, state.pressSpring.x));
      if (pc > 0.015) {
        const boxW = containerEl.offsetWidth || state.lastBoxW || 240;
        const boxH = containerEl.offsetHeight || state.lastBoxH || 36;
        const thumbH = state.lastThumbH || Math.max(22, boxH - 6);
        const lensY = Math.max(0, (boxH - thumbH) * 0.5);
        updateInPlaceLensFilter(state, {
          boxW,
          boxH,
          lensX: ctrl.mx.x,
          lensY,
          lensW: ctrl.mw.x,
          lensH: thumbH,
          lensR: thumbH * 0.5,
          scaleX: state.curSx,
          scaleY: state.curSy,
          clear: pc
        });
      } else {
        containerEl.style.removeProperty('filter');
        containerEl.style.removeProperty('-webkit-filter');
      }

      const posSettled = ctrl.dragX === null &&
        Math.abs(ctrl.mx.x - goalLeft) < 0.35 && Math.abs(ctrl.mx.v) < 2.5 &&
        Math.abs(ctrl.mw.x - goalW) < 0.35 && Math.abs(ctrl.mw.v) < 2.5;
      const pressSettled = !open && Math.abs(state.pressSpring.x) < 0.008 && Math.abs(state.pressSpring.v) < 0.08 && Math.abs(state.budSpring.x - 1) < 0.008;
      const moving = !posSettled || !pressSettled || moveG || state.glowVal > 0.008;
      if (!moving && !ctrl.pressed && !ctrl.apart) {
        stopToRest();
        return;
      }
      ctrl.rafId = requestAnimationFrame(stepLoop);
    };

    const wakeLoop = () => {
      if (!ctrl.rafId && ctrl.active) {
        ctrl.lastTs = performance.now();
        ctrl.rafId = requestAnimationFrame(stepLoop);
      }
    };

    const appearAtPress = () => {
      ctrl.holdTimer = 0;
      if (!ctrl.pressed || ctrl.active) return;
      const boxes = measureBtnBoxes();
      if (!boxes.length) return;
      ctrl.boxesCache = boxes;
      const x = ctrl.dragX !== null ? ctrl.dragX : ctrl.downX;
      let near = boxes[0];
      let bestD = Infinity;
      for (const o of boxes) {
        const dd = Math.abs(o.cx - x);
        if (dd < bestD) { bestD = dd; near = o; }
      }
      const minL = boxes[0].left;
      const maxL = boxes[boxes.length - 1].left;
      ctrl.mw.x = near.w;
      ctrl.mw.v = 0;
      ctrl.mx.x = Math.max(minL, Math.min(maxL, x - near.w * 0.5));
      ctrl.mx.v = 0;
      state.budSpring.x = 0;
      state.budSpring.v = 0;
      state.pressSpring.x = 1;
      state.pressSpring.v = 0;
      ctrl.apart = true;
      ctrl.leaving = false;
      ctrl.active = true;
      ctrl.dragX = x;
      wakeLoop();
    };

    const leaveWithoutClick = () => {
      ctrl.graceTimer = 0;
      if (!ctrl.apart || ctrl.pressed) return;
      ctrl.leaving = true;
      wakeLoop();
    };

    ctrl.animateToButton = (activeBtn, immediate = false) => {
      if (!activeBtn) return;
      const w = activeBtn.offsetWidth;
      const left = activeBtn.offsetLeft;
      if (!(w > 0)) return;

      if (ctrl.graceTimer) {
        clearTimeout(ctrl.graceTimer);
        ctrl.graceTimer = 0;
      }
      ctrl.boxesCache = measureBtnBoxes();

      if (ctrl.apart) {
        ctrl.apart = false;
        ctrl.leaving = false;
      }

      const moved = ctrl.initialized && (Math.abs(left - ctrl.targetLeft) > 1 || Math.abs(w - ctrl.targetW) > 1);
      ctrl.targetLeft = left;
      ctrl.targetW = w;

      if (!ctrl.initialized || immediate || prefersReducedMotion() || Boolean(solidMediaQuery?.matches)) {
        ctrl.initialized = true;
        stopToRest();
        return;
      }

      if (!moved && !ctrl.active) {
        thumbEl.style.width = `${w}px`;
        thumbEl.style.transform = `translate3d(${left.toFixed(2)}px, 0, 0)`;
        if (!thumbEl.classList.contains('rb-role-nav-thumb')) {
          thumbEl.style.opacity = '1';
        }
        return;
      }

      if (!state.lastBoxW) refreshSegmentedGeometryCache(state);
      measureRealNeighborChroma(state);
      ctrl.active = true;
      wakeLoop();
    };

    containerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || ctrl.finger !== -1 || Boolean(solidMediaQuery?.matches)) return;
      if (containerEl.id === 'roleNavTrack' && !thumbEl.classList.contains('is-visible')) return;
      const opt = e.target?.closest?.('button');
      if (!opt || opt.disabled) return;
      clearTimeout(ctrl.holdTimer);
      clearTimeout(ctrl.graceTimer);
      if (ctrl.leaving) stopToRest();

      const boxes = measureBtnBoxes();
      ctrl.boxesCache = boxes;
      measureRealNeighborChroma(state);
      const boxRect = containerEl.getBoundingClientRect();
      ctrl.finger = e.pointerId;
      ctrl.pressed = true;
      ctrl.moved = false;
      ctrl.downX = (e.clientX || 0) - boxRect.left;
      ctrl.downY = e.clientY || 0;
      ctrl.lastX = ctrl.downX;

      triggerHaptic('soft', { syncGesture: true });
      if (prefersReducedMotion()) return;
      if (!state.lastBoxW) refreshSegmentedGeometryCache(state);

      const onUnselected = !ctrl.active && !isBtnSelected(opt);
      if (onUnselected) {
        ctrl.holdTimer = setTimeout(appearAtPress, GLASS_TABS_SPEC.holdMs);
      } else {
        ctrl.apart = false;
        ctrl.leaving = false;
        ctrl.active = true;
        wakeLoop();
      }
    }, { passive: true });

    const onMove = (e) => {
      if (e.pointerId !== ctrl.finger) return;
      const boxRect = containerEl.getBoundingClientRect();
      const lx = (e.clientX || 0) - boxRect.left;
      const dy = (e.clientY || 0) - ctrl.downY;
      ctrl.lastX = lx;

      if (!ctrl.moved) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(lx - ctrl.downX) * 1.2) {
          clearTimeout(ctrl.holdTimer);
          ctrl.holdTimer = 0;
          ctrl.finger = -1;
          ctrl.pressed = false;
          ctrl.dragX = null;
          return;
        }
        if (Math.abs(lx - ctrl.downX) < 4) return;
        ctrl.moved = true;
      }

      ctrl.dragX = lx;
      if (ctrl.holdTimer) {
        clearTimeout(ctrl.holdTimer);
        appearAtPress();
      }
      wakeLoop();
    };

    const onUp = (e) => {
      if (e.pointerId !== ctrl.finger) return;
      ctrl.finger = -1;
      clearTimeout(ctrl.holdTimer);
      ctrl.holdTimer = 0;
      ctrl.pressed = false;

      if (ctrl.moved && ctrl.dragX !== null && e.type === 'pointerup') {
        const boxes = ctrl.boxesCache || measureBtnBoxes();
        let near = null;
        let bestD = Infinity;
        for (const o of boxes) {
          const dd = Math.abs(o.cx - ctrl.dragX);
          if (dd < bestD) { bestD = dd; near = o; }
        }
        if (near && !near.selected) {
          near.el.click();
          suppressClickOnce();
        } else {
          ctrl.apart = false;
        }
      }

      if (ctrl.apart) {
        if (e.type === 'pointercancel') leaveWithoutClick();
        else ctrl.graceTimer = setTimeout(leaveWithoutClick, GLASS_TABS_SPEC.graceMs);
      }
      ctrl.dragX = null;
      wakeLoop();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });

    const activeInitBtn = getButtons().find(isBtnSelected);
    if (activeInitBtn && activeInitBtn.offsetWidth > 0) {
      ctrl.initialized = true;
      ctrl.targetLeft = activeInitBtn.offsetLeft;
      ctrl.targetW = activeInitBtn.offsetWidth;
      ctrl.mx.x = ctrl.targetLeft;
      ctrl.mw.x = ctrl.targetW;
      thumbEl.style.width = `${ctrl.targetW}px`;
      thumbEl.style.transform = `translate3d(${ctrl.targetLeft.toFixed(2)}px, 0, 0)`;
      if (!thumbEl.classList.contains('rb-role-nav-thumb')) {
        thumbEl.style.opacity = '1';
      }
    }
    return;
  }

  // 3. 其餘客製角色滑塊（#roleNavTrack / #roleThemeTrack）保留既有 100ms 拖曳與鄰居高光
  const HOLD_MS = 100;
  let pressCtx = null;
  let dragRafId = 0;
  let lastDragTs = 0;
  let clickSuppressTimer = 0;

  const getButtons = () => Array.from(containerEl.querySelectorAll('button'));

  const getProgressFromActive = () => {
    const btns = getButtons();
    if (btns.length <= 1) return 0;
    const activeIdx = btns.findIndex((b) =>
      b.classList.contains('is-active') ||
      b.getAttribute('aria-pressed') === 'true' ||
      b.getAttribute('aria-selected') === 'true'
    );
    return Math.max(0, activeIdx) / (btns.length - 1);
  };

  const suppressContainerClickOnce = () => {
    const blocker = (ev) => {
      ev.stopImmediatePropagation();
      ev.preventDefault();
    };
    containerEl.addEventListener('click', blocker, { capture: true, once: true });
    if (clickSuppressTimer) clearTimeout(clickSuppressTimer);
    clickSuppressTimer = setTimeout(() => {
      containerEl.removeEventListener('click', blocker, true);
      clickSuppressTimer = 0;
    }, 55);
  };

  const stopDragLoop = () => {
    if (dragRafId) {
      cancelAnimationFrame(dragRafId);
      dragRafId = 0;
    }
  };

  const stepDragSpring = (now) => {
    dragRafId = 0;
    if (!pressCtx || !pressCtx.dragging) return;
    const dt = Math.min(0.034, Math.max(0.001, (now - lastDragTs) / 1000));
    lastDragTs = now;
    const moving = stepSpring(pressCtx.springLeft, pressCtx.targetLeft, LIQUID_SPRINGS.drag, dt);
    thumbEl.style.transform = `translate3d(${pressCtx.springLeft.x.toFixed(2)}px, 0, 0)`;
    const p = pressCtx.travel > 0 ? Math.max(0, Math.min(1, (pressCtx.springLeft.x - 3) / pressCtx.travel)) : 0;
    updateSegmentedLensMotion(containerEl.id, {
      active: true,
      progress: p,
      hold: 0.16
    });
    if (moving || pressCtx.dragging) {
      dragRafId = requestAnimationFrame(stepDragSpring);
    }
  };

  const enterDragMode = () => {
    if (!pressCtx || pressCtx.dragging) return;
    const boxRect = containerEl.getBoundingClientRect();
    const tW = thumbEl.offsetWidth || Math.round(boxRect.width * 0.48);
    const travel = Math.max(0, (containerEl.offsetWidth || boxRect.width) - tW - 6);
    if (travel <= 1) return;

    pressCtx.dragging = true;
    pressCtx.boxLeft = boxRect.left;
    pressCtx.thumbW = tW;
    pressCtx.travel = travel;
    const curLeft = parseFloat(thumbEl.dataset.lastLeft || '');
    const initLeft = Number.isFinite(curLeft) ? curLeft : (3 + getProgressFromActive() * travel);
    pressCtx.springLeft = { x: initLeft, v: 0 };
    pressCtx.targetLeft = Math.max(3, Math.min(3 + travel, pressCtx.lastX - boxRect.left - tW * 0.5));
    lastDragTs = performance.now();
    stopDragLoop();
    dragRafId = requestAnimationFrame(stepDragSpring);
  };

  containerEl.addEventListener('pointerdown', (e) => {
    const cx = e.clientX || 0;
    const cy = e.clientY || 0;
    state.wobble.resetPosition(cx);
    triggerHaptic('soft', { syncGesture: true });

    if (prefersReducedMotion()) return;
    pressCtx = {
      pointerId: e.pointerId,
      startX: cx,
      startY: cy,
      lastX: cx,
      dragging: false,
      holdTimer: setTimeout(enterDragMode, HOLD_MS),
      boxLeft: 0,
      thumbW: 0,
      travel: 0,
      springLeft: { x: 0, v: 0 },
      targetLeft: 0
    };
  }, { passive: true });

  containerEl.addEventListener('pointermove', (e) => {
    if (!pressCtx || e.pointerId !== pressCtx.pointerId) return;
    const cx = e.clientX || 0;
    const cy = e.clientY || 0;
    pressCtx.lastX = cx;
    const dx = cx - pressCtx.startX;
    const dy = cy - pressCtx.startY;

    if (!pressCtx.dragging) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        clearTimeout(pressCtx.holdTimer);
        pressCtx = null;
        return;
      }
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        clearTimeout(pressCtx.holdTimer);
        enterDragMode();
      }
      return;
    }
    pressCtx.targetLeft = Math.max(3, Math.min(3 + pressCtx.travel, cx - pressCtx.boxLeft - pressCtx.thumbW * 0.5));
  }, { passive: true });

  const release = (e) => {
    const ctx = pressCtx && (!e || e.pointerId === pressCtx.pointerId) ? pressCtx : null;
    if (ctx) {
      clearTimeout(ctx.holdTimer);
      pressCtx = null;
    }
    stopDragLoop();

    if (ctx && ctx.dragging && e && e.type === 'pointerup') {
      const btns = getButtons();
      let nearest = null;
      let bestDist = Infinity;
      const cx = e.clientX || ctx.lastX;
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        const d = Math.abs((r.left + r.width * 0.5) - cx);
        if (d < bestDist) {
          bestDist = d;
          nearest = b;
        }
      }
      if (nearest) {
        nearest.click();
        suppressContainerClickOnce();
      }
    }

    if (!state.active && !ctx) return;
    updateSegmentedLensMotion(containerEl.id, {
      active: false,
      progress: getProgressFromActive(),
      hold: 0
    });
  };

  containerEl.addEventListener('pointerup', release, { passive: true });
  containerEl.addEventListener('pointercancel', release, { passive: true });
}

/**
 * 供 app.js 驅動分段器選中項彈簧飛行（SPRINGS.slide {14, 0.75} ＋ SPRINGS.press {16, 0.6} 液態水滴膨脹與鄰居染色）
 */
export function animateSegmentedTabTo(containerId, activeBtn, opts) {
  if (!containerId || !activeBtn) return false;
  const containerEl = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  const state = trackBLenses.get(containerEl);
  if (!state || !state.tabCtrl || typeof state.tabCtrl.animateToButton !== 'function') return false;
  state.tabCtrl.animateToButton(activeBtn, Boolean(opts?.immediate));
  return true;
}

// ------------------------------------------------------------
// 指尖由內點亮 ＋ 桌機指標邊緣高光跟隨（純 GPU opacity）
// ------------------------------------------------------------
function attachPointerSpecular() {
  if (typeof document === 'undefined') return;
  const targetSelector = '.rb-map-circle-tool, .rb-header-chip, .rb-spot-modal-close, .lg-btn-light-primary, .lg-btn-light-subtle, .lg-btn-gem, .lg-btn-dark, #roleSwitcherPillBtn';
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
  const selector = '.lg-btn-gem, .lg-btn-dark, .lg-btn-light-primary, .lg-btn-light-subtle, #roleSwitcherPillBtn, #headerDateModule, #previewOpeningHours, #headerLogoBadge, .rb-map-circle-tool';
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
        maxReach: 10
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
    st.el.style.translate = '';
    st.el.style.scale = '';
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
    lastTickTs = performance.now();
    const tick = (now) => {
      rafId = 0;
      if (document.hidden) {
        Array.from(activeAnimSet).forEach((st) => clearInlineGel(st));
        return;
      }
      const elapsed = now - lastTickTs;
      if (elapsed < 13.5) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastTickTs = now;
      const dt = Math.min(0.034, Math.max(0.001, elapsed / 1000));

      Array.from(activeAnimSet).forEach((st) => {
        if (!st.el.isConnected || st.el.dataset.lgSelectActive === '1' || st.el.closest?.('#mobileSheetActionRow.is-dock-morphing')) {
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

        st.el.style.translate = (Math.abs(st.tx.x) > 0.01 || Math.abs(st.ty.x) > 0.01)
          ? `${st.tx.x.toFixed(2)}px ${st.ty.x.toFixed(2)}px`
          : '';
        st.el.style.scale = (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4)
          ? `${sx.toFixed(4)} ${sy.toFixed(4)}`
          : '';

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
      if (!el || el.disabled || el.dataset.lgSelectActive === '1' || el.closest('#mobileSheetActionRow.is-dock-morphing')) return;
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
    if (st.el.hasAttribute('data-lg-bleed-left') || st.el.hasAttribute('data-lg-bleed-right') || st.el.hasAttribute('data-lg-bleed-self')) {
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
  glassSelectLastTs = performance.now() - 16.7;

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

    const elapsed = now - glassSelectLastTs;
    if (elapsed < 13.5) {
      glassSelectRafId = requestAnimationFrame(tick);
      return;
    }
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
    st.originEl.style.scale = '';
    delete st.originEl.dataset.lgMenuTrigger;
  }
}

function clearGlassMenuSurfaceStyles(st) {
  if (st.glassEl) {
    st.glassEl.style.transform = '';
    st.glassEl.style.borderRadius = '';
    st.glassEl.style.opacity = '';
  }
  if (st.listEl) {
    st.listEl.style.opacity = '';
    st.listEl.style.clipPath = '';
    st.listEl.style.filter = '';
  }
}

function measureGlassMenuLayout(st) {
  const { popoverEl, originEl } = st;
  const cLeft = parseFloat(popoverEl.style.left);
  const cTop = parseFloat(popoverEl.style.top);
  const cW = Math.max(popoverEl.offsetWidth || 148, 1);
  const cH = Math.max(popoverEl.offsetHeight || 92, 1);
  const resolvedLeft = Number.isFinite(cLeft) ? cLeft : 12;
  const resolvedTop = Number.isFinite(cTop) ? cTop : 12;
  st.c = { left: resolvedLeft, top: resolvedTop, width: cW, height: cH };

  if (originEl && originEl.isConnected) {
    const r = originEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      st.a = { left: r.left, top: r.top, width: r.width, height: r.height };
      return;
    }
  }
  st.a = {
    left: resolvedLeft + cW - 32,
    top: Math.max(8, resolvedTop - 34),
    width: 28,
    height: 28
  };
}

function applyGlassMenuFrame(st) {
  const { glassEl, listEl, originEl, originSvg, isFramelessTrigger, a, c, baseRadius } = st;
  if (!glassEl || !listEl) return;

  const aCx = a.left + a.width / 2;
  const aCy = a.top + a.height / 2;
  const aHx = Math.max(a.width / 2, 1);
  const aHy = Math.max(a.height / 2, 1);
  const cCx = c.left + c.width / 2;
  const cCy = c.top + c.height / 2;
  const cHx = Math.max(c.width / 2, 1);
  const cHy = Math.max(c.height / 2, 1);

  const p = st.open.x;
  const apartY = c.top >= a.top + a.height - 0.5 || c.top + c.height <= a.top + 0.5;
  const apartX = c.left >= a.left + a.width - 0.5 || c.left + c.width <= a.left + 0.5;
  const offX = Math.abs(cCx - aCx) / Math.max(c.width, 1);
  const offY = Math.abs(cCy - aCy) / Math.max(c.height, 1);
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

  const sx = Math.max(hx / cHx, 0.04);
  const sy = Math.max(hy / cHy, 0.04);
  const tx = cx - cCx;
  const ty = cy - cCy;

  const half = Math.min(hx, hy);
  const far = gsClamp(p, 0, 1);
  const own = gsLerp(Math.min(aHx, aHy), Math.min(baseRadius, half), far);
  const roundR = Math.min(half, Math.max(own, 2 * GLASS_MENU_GROW.round * half));
  const r = Math.min(half, gsLerp(own, roundR, 1 - gsSmooth(GLASS_MENU_GROW.roundFrom, GLASS_MENU_GROW.roundUntil, far)));
  const rx = r / sx;
  const ry = r / sy;

  glassEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  glassEl.style.borderRadius = `${rx.toFixed(2)}px / ${ry.toFixed(2)}px`;
  glassEl.style.opacity = (isFramelessTrigger ? gsSmooth(0, 0.08, far) : gsSmooth(0, 0.04, far)).toFixed(3);

  const away = gsSmooth(GLASS_MENU_GROW.labelFrom, GLASS_MENU_GROW.labelTo, far);
  if (originSvg && originSvg.isConnected) {
    originSvg.style.opacity = (1 - away).toFixed(3);
    originSvg.style.filter = away > 0.01 ? `blur(${(GLASS_MENU_GROW.labelBlur * away).toFixed(2)}px)` : '';
  }
  if (!isFramelessTrigger && originEl && originEl.isConnected) {
    const shellAway = gsSmooth(0.02, 0.22, far);
    originEl.style.opacity = (1 - shellAway).toFixed(3);
  }

  const inTop = Math.max(0, (cy - hy) - c.top);
  const inRight = Math.max(0, (c.left + c.width) - (cx + hx));
  const inBottom = Math.max(0, (c.top + c.height) - (cy + hy));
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
  st.out = 1;
  st.settleTimer = 0;
  st.popoverEl.dataset.lgMenuState = 'open';
  if (st.originSvg && st.originSvg.isConnected) {
    st.originSvg.style.opacity = '0';
    st.originSvg.style.filter = '';
  }
  if (!st.isFramelessTrigger && st.originEl && st.originEl.isConnected) {
    st.originEl.style.opacity = '0';
  }
  refreshShellGlass(st.glassEl);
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
  st.out = 0;
  st.popoverEl.dataset.lgMenuState = 'closed';
  refreshShellGlass(st.glassEl);
  if (st.originSvg && st.originSvg.isConnected) {
    st.originSvg.style.opacity = '';
    st.originSvg.style.filter = '';
  }
  if (st.originEl && st.originEl.isConnected) {
    st.originEl.style.opacity = '';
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

function startGlassMenuLoop() {
  if (glassMenuRafId || activeGlassMenuPopovers.size === 0) return;
  glassMenuLastTs = performance.now() - 16.7;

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

    const elapsed = now - glassMenuLastTs;
    if (elapsed < 13.5) {
      glassMenuRafId = requestAnimationFrame(tick);
      return;
    }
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
  const {
    glassEl = document.getElementById('spotActionMenuGlass'),
    listEl = document.getElementById('spotActionMenuList'),
    originEl = null,
    baseRadius = 16,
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
      glassEl,
      listEl,
      originEl,
      originSvg: originEl ? originEl.querySelector('svg') : null,
      isFramelessTrigger: Boolean(isFramelessTrigger),
      baseRadius,
      open: { x: 0, v: 0 },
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
    st.glassEl = glassEl;
    st.listEl = listEl;
    st.originEl = originEl;
    st.originSvg = originEl ? originEl.querySelector('svg') : null;
    st.isFramelessTrigger = Boolean(isFramelessTrigger);
    st.baseRadius = baseRadius;
    st.onOpened = onOpened;
    if (onClosed) st.onClosed = onClosed;
  }

  const sameTriggerReversing = st.goal === 0 && st.open.x > 0.004 && st.originEl === originEl;
  st.settleTimer = 0;
  st.swScale.x = 1;
  st.swScale.v = 0;
  if (originEl && originEl.isConnected) {
    originEl.dataset.lgMenuTrigger = '1';
    originEl.style.scale = '';
  }

  measureGlassMenuLayout(st);

  if (instant || prefersReducedMotion()) {
    st.goal = 1;
    finalizeGlassMenuOpen(st);
    activeGlassMenuPopovers.delete(popoverEl);
    return;
  }

  if (!sameTriggerReversing) {
    st.open.x = 0;
    st.open.v = 0;
    st.out = 0;
  }
  st.goal = 1;
  st.active = true;
  popoverEl.dataset.lgMenuState = 'opening';
  if (glassEl.classList.contains('is-refracting')) {
    refreshShellGlass(glassEl);
  }
  applyGlassMenuFrame(st);
  activeGlassMenuPopovers.add(popoverEl);
  startGlassMenuLoop();
}

export function closeGlassMenu(popoverEl, opts = {}) {
  if (!popoverEl) return;
  const { instant = false, onClosed = null } = opts;
  const st = glassMenuStates.get(popoverEl);
  if (!st) {
    popoverEl.dataset.lgMenuState = 'closed';
    const glassEl = document.getElementById('spotActionMenuGlass');
    if (glassEl) refreshShellGlass(glassEl);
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
  st.goal = 0;
  st.active = true;
  popoverEl.dataset.lgMenuState = 'closing';
  if (st.glassEl.classList.contains('is-refracting')) {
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
    ['#mobileSheetSurface', 'sheet'],
    ['#mobileMapFloatingTools .rb-map-float-capsule', 'capsule'],
    ['.rb-map-zoom-btn', 'capsule'],
    ['#headerPopoverPortal .rb-header-popover', 'popover'],
    ['#spotActionMenuGlass', 'popover'],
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
    document.getElementById('roleThemeTrack'),
    document.getElementById('roleThemeSliderThumb')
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

  // 3. 註冊指尖由內點亮、指標高光跟隨、鄰近有色按鈕光學染色與凝膠拉扯物理
  attachPointerSpecular();
  syncNeighborColorBleed();
  attachGelButtonPhysics();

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
