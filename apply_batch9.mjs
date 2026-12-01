import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const DRY_RUN = process.argv.includes('--dry-run');
const ROOT = process.cwd();

function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function normLf(text) {
  return text.replace(/\r\n/g, '\n');
}

function restoreEol(text, eol) {
  const lf = normLf(text);
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf;
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
}

function applyAnchors(relPath, ops) {
  const fullPath = path.join(ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const eol = detectEol(raw);
  let text = normLf(raw);
  let applied = 0;

  for (const op of ops) {
    if (op.appendIfMissing) {
      if (text.includes(op.marker)) {
        throw new Error(`${relPath}#${op.id}: marker "${op.marker}" already present`);
      }
      text = text.replace(/\n*$/, '\n\n') + normLf(op.appendIfMissing).trimEnd() + '\n';
      applied++;
      continue;
    }
    const target = normLf(op.target);
    const replacement = normLf(op.replacement);
    const hits = countOccurrences(text, target);
    if (hits !== 1) {
      throw new Error(`${relPath}#${op.id}: expected count === 1, got ${hits}`);
    }
    text = text.replace(target, replacement);
    applied++;
  }

  return { relPath, fullPath, eol, text: restoreEol(text, eol), applied };
}

function verifyJsSyntax(relPath, content) {
  const ext = relPath === 'sw.js' ? '.cjs' : '.mjs';
  const tmpFile = path.join(os.tmpdir(), `batch9_check_${path.basename(relPath, '.js')}_${process.pid}${ext}`);
  fs.writeFileSync(tmpFile, content, 'utf8');
  try {
    const res = spawnSync(process.execPath, ['--check', tmpFile], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error(`node --check failed for ${relPath}:\n${res.stderr || res.stdout}`);
    }
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

const planned = [
  applyAnchors('js/sheet.js', [
    {
      id: 'seg-cache-vars',
      target: `  let cachedSegTravelPx = 62;\n  let cachedSwipeStepPx = 0;\n  let lastActiveTabSide = -1;`,
      replacement: `  let cachedSegTravelPx = 62;\n  let cachedSegPillW = 71;\n  let cachedSwipeStepPx = 0;\n  let lastPaneProgress = 0;\n  let lastActiveTabSide = -1;`
    },
    {
      id: 'measure-seg-pill-width',
      target: `  function measureSegmentedTravelPx() {\n    const indicator = document.getElementById('mobileExpandedTabIndicator');\n    const trough = indicator ? indicator.parentElement : null;\n    if (trough && indicator && trough.clientWidth > 0 && indicator.offsetWidth > 0) {\n      const insetPx = Math.max(0, indicator.offsetLeft || 3);\n      cachedSegTravelPx = Math.max(16, trough.clientWidth - indicator.offsetWidth - insetPx * 2);\n    }`,
      replacement: `  function measureSegmentedTravelPx() {\n    const indicator = document.getElementById('mobileExpandedTabIndicator');\n    const trough = indicator ? indicator.parentElement : null;\n    if (trough && indicator && trough.clientWidth > 0 && indicator.offsetWidth > 0) {\n      const insetPx = Math.max(0, indicator.offsetLeft || 3);\n      cachedSegPillW = Math.max(40, indicator.offsetWidth);\n      cachedSegTravelPx = Math.max(16, trough.clientWidth - cachedSegPillW - insetPx * 2);\n    }`
    },
    {
      id: 'tabs-optical-hydroplaning-and-mercury',
      target: `    const rawP = Number(p) || 0;\n    const clamped = clamp01(rawP);\n    paneProgress = rawP;`,
      replacement: `    const rawP = Number(p) || 0;\n    const clamped = clamp01(rawP);\n    const deltaP = rawP - lastPaneProgress;\n    lastPaneProgress = rawP;\n    const moveDir = Math.abs(deltaP) > 0.0005 ? (deltaP > 0 ? 1 : -1) : 0;\n    paneProgress = rawP;`
    },
    {
      id: 'tabs-mercury-bounds',
      target: `    if (indicator) {\n      indicator.classList.toggle('is-liquid-moving', Boolean(isMoving));\n      const travelPx = cachedSegTravelPx > 16 ? cachedSegTravelPx : measureSegmentedTravelPx();\n      const tx = Math.max(0, Math.min(travelPx, clamped * travelPx));\n      indicator.style.transform = \`translate3d(\${tx.toFixed(2)}px, 0, 0)\`;\n      if (isMoving) {\n        const alpha = 0.96 - 0.51 * speedNorm;\n        indicator.style.setProperty('--droplet-alpha', alpha.toFixed(3));\n        indicator.style.setProperty('--droplet-halo', Math.min(1, Math.max(0.25, speedNorm * 1.4)).toFixed(3));\n      } else {\n        indicator.style.setProperty('--droplet-alpha', '0.96');\n        indicator.style.setProperty('--droplet-halo', '0');\n      }\n    }\n    if (lens) {\n      // 高速橫甩專屬極克制順勢延展動勢（慢拖與單擊保持工整不變形，牆邊歸零不越界）\n      if (isMoving && isSwipeSource && absV > 0.72) {\n        const flickNorm = clamp01((absV - 0.72) / 1.4);\n        const env = Math.sin(clamped * Math.PI);\n        const sx = 1 + 0.14 * flickNorm * env;\n        const sy = 1 - 0.06 * flickNorm * env;\n        lens.style.transform = \`scale3d(\${sx.toFixed(4)}, \${sy.toFixed(4)}, 1)\`;\n      } else {\n        lens.style.transform = 'scale3d(1, 1, 1)';\n      }\n    }`,
      replacement: `    const travelPx = cachedSegTravelPx > 16 ? cachedSegTravelPx : measureSegmentedTravelPx();\n    const pillW = cachedSegPillW > 30 ? cachedSegPillW : Math.max(44, travelPx);\n    const tx = Math.max(0, Math.min(travelPx, clamped * travelPx));\n    const useMercuryFlick = Boolean(isMoving && isSwipeSource && absV > 0.72 && moveDir !== 0);\n\n    if (indicator) {\n      indicator.classList.toggle('is-liquid-moving', Boolean(isMoving));\n      if (useMercuryFlick) {\n        const flickNorm = clamp01((absV - 0.72) / 1.35);\n        const env = Math.sin(clamped * Math.PI);\n        const maxLead = 11 * flickNorm * env;\n        const maxLag = 3.5 * flickNorm * env;\n        const leftEdge = Math.max(0, moveDir > 0 ? (tx - maxLag) : (tx - maxLead));\n        const rightEdge = Math.min(travelPx + pillW, moveDir > 0 ? (tx + pillW + maxLead) : (tx + pillW + maxLag));\n        const spanW = Math.max(pillW, rightEdge - leftEdge);\n        const sx = spanW / pillW;\n        const sy = 1 - 0.045 * flickNorm * env;\n        indicator.style.transform = \`translate3d(\${leftEdge.toFixed(2)}px, 0, 0)\`;\n        indicator.style.setProperty('--droplet-halo', Math.min(1, 0.82 + 0.18 * flickNorm).toFixed(3));\n        if (lens) {\n          lens.style.transformOrigin = 'left center';\n          lens.style.transform = \`scale3d(\${sx.toFixed(4)}, \${sy.toFixed(4)}, 1)\`;\n        }\n      } else {\n        indicator.style.transform = \`translate3d(\${tx.toFixed(2)}px, 0, 0)\`;\n        indicator.style.setProperty('--droplet-halo', isMoving ? '0.78' : '0');\n        if (lens) {\n          lens.style.transformOrigin = 'center center';\n          lens.style.transform = 'scale3d(1, 1, 1)';\n        }\n      }\n    } else if (lens) {\n      lens.style.transformOrigin = 'center center';\n      lens.style.transform = 'scale3d(1, 1, 1)';\n    }`
    }
  ]),

  applyAnchors('js/carousel.js', [
    {
      id: 'carousel-z-axis-stereo',
      target: `      // 連續邊緣縮放浮現插值（LIQUID_GLASS.md Round 2 規格）：\n      //   |d| = 0 -> scale(1.00), opacity: 1.00, zIndex: 4（正中央 Liquid Glass 主角折射框）\n      //   |d| = 1 -> scale(0.82), opacity: 0.85, zIndex: 2（左右預覽鄰站）\n      //   |d| = 2 -> scale(0.66), opacity: 0.00, zIndex: 1（左右邊緣淡入／淡出）\n      let scale;\n      let opacity;\n      let zIndex;\n      if (absD <= 1) {\n        scale = 1 - 0.18 * absD;\n        opacity = 1 - 0.15 * absD;\n        zIndex = absD < 0.42 ? 4 : 2;\n      } else {\n        const t = Math.min(1, absD - 1);\n        scale = 0.82 - 0.16 * t;\n        opacity = Math.max(0, 0.85 * (1 - t));\n        zIndex = 1;\n      }\n\n      // 邊緣槽位距離略微內收，增強從左右透視浮現滑入主角框的立體感\n      const xPx = d * cachedSlotWidth * (absD > 1 ? (1 - 0.06 * Math.min(1, absD - 1)) : 1);\n      const isCenterHero = absD < 0.42;\n\n      slot.el.classList.toggle('is-active', isCenterHero);\n      slot.el.setAttribute('aria-selected', isCenterHero ? 'true' : 'false');\n      slot.el.setAttribute('aria-hidden', opacity < 0.03 ? 'true' : 'false');\n      slot.el.style.visibility = 'visible';\n      slot.el.style.pointerEvents = opacity > 0.18 ? 'auto' : 'none';\n      slot.el.style.zIndex = String(zIndex);\n      slot.el.style.transform = \`translate3d(calc(-50% + \${xPx.toFixed(2)}px), -50%, 0) scale(\${scale.toFixed(4)})\`;\n      slot.el.style.opacity = opacity.toFixed(3);`,
      replacement: `      // Batch 9 Z 軸立體層次插值：中央主角白瓷前浮 (1.00 / 1.00) ↔ 左右霧面鄰居明顯退景 (0.92 / 0.62)\n      let scale;\n      let opacity;\n      let zIndex;\n      let heroP = 0;\n      if (absD <= 1) {\n        scale = 1 - 0.08 * absD;\n        opacity = 1 - 0.38 * absD;\n        zIndex = absD < 0.42 ? 4 : 2;\n        const rawHero = Math.max(0, Math.min(1, 1 - absD / 0.85));\n        heroP = rawHero * rawHero * (3 - 2 * rawHero);\n      } else {\n        const t = Math.min(1, absD - 1);\n        scale = 0.92 - 0.08 * t;\n        opacity = Math.max(0, 0.62 * (1 - t));\n        zIndex = 1;\n        heroP = 0;\n      }\n\n      // 邊緣槽位距離略微內收，增強從左右透視浮現滑入主角框的立體感\n      const xPx = d * cachedSlotWidth * (absD > 1 ? (1 - 0.06 * Math.min(1, absD - 1)) : 1);\n      const isCenterHero = absD < 0.42;\n\n      slot.el.classList.toggle('is-active', isCenterHero);\n      slot.el.setAttribute('aria-selected', isCenterHero ? 'true' : 'false');\n      slot.el.setAttribute('aria-hidden', opacity < 0.03 ? 'true' : 'false');\n      slot.el.style.visibility = 'visible';\n      slot.el.style.pointerEvents = opacity > 0.18 ? 'auto' : 'none';\n      slot.el.style.zIndex = String(zIndex);\n      slot.el.style.setProperty('--hero-p', heroP.toFixed(3));\n      slot.el.style.transform = \`translate3d(calc(-50% + \${xPx.toFixed(2)}px), -50%, 0) scale(\${scale.toFixed(4)})\`;\n      slot.el.style.opacity = opacity.toFixed(3);`
    }
  ]),

  applyAnchors('js/app.js', [
    {
      id: 'sort-veil-direction-a-mount',
      target: `      // ---------- Z 軸環境壓光幕（純 GPU opacity 淡入，零雙層模糊、零抽屜 transform 衝突） ----------\n      const ensureStageVeil = () => {\n        const isMobile = isMobileSheetViewport();\n        const host = isMobile\n          ? document.body\n          : document.getElementById('spotListSection');\n        if (!host) return;\n        let veil = document.getElementById('sortStageAmbientVeil');\n        if (!veil) {\n          veil = document.createElement('div');\n          veil.id = 'sortStageAmbientVeil';\n          veil.setAttribute('aria-hidden', 'true');\n          if (isMobile) host.appendChild(veil);\n          else host.insertBefore(veil, host.firstChild);\n          requestAnimationFrame(() => veil.classList.add('is-visible'));\n        } else {\n          if (veil.parentElement !== host) {\n            if (isMobile) host.appendChild(veil);\n            else host.insertBefore(veil, host.firstChild);\n          }\n          veil.classList.add('is-visible');\n        }\n      };`,
      replacement: `      // ---------- Batch 9 方向 A Z 軸環境壓光幕：行動端改掛載於 #mobileSheetSurface 內層（零露地圖、純 GPU opacity） ----------\n      const ensureStageVeil = () => {\n        const isMobile = isMobileSheetViewport();\n        const host = isMobile\n          ? document.getElementById('mobileSheetSurface')\n          : document.getElementById('spotListSection');\n        if (!host) return;\n        let veil = document.getElementById('sortStageAmbientVeil');\n        if (!veil) {\n          veil = document.createElement('div');\n          veil.id = 'sortStageAmbientVeil';\n          veil.setAttribute('aria-hidden', 'true');\n          host.insertBefore(veil, host.firstChild);\n          requestAnimationFrame(() => veil.classList.add('is-visible'));\n        } else {\n          if (veil.parentElement !== host) {\n            host.insertBefore(veil, host.firstChild);\n          }\n          veil.classList.add('is-visible');\n        }\n      };`
    }
  ]),

  applyAnchors('css/components.css', [
    {
      id: 'batch9-css-block',
      marker: '/* === BATCH-9-TABS-CAROUSEL-SORTSTAGE-HEADER === */',
      appendIfMissing: `/* === BATCH-9-TABS-CAROUSEL-SORTSTAGE-HEADER === */

/* A. 頁籤指示器速度感升級：光學滑水 ＋ 高速限定水銀頭快尾追（抽屜內零 backdrop-filter、零 box-shadow 動畫） */
@media (max-width: 767px) {
  #mobileExpandedSegmentedNav {
    height: 36px;
    margin: 6px 0 0;
  }
  #mobileExpandedSegmented.lg-dual-pill-hit {
    width: 148px;
    height: 32px;
    padding: 3px;
    border-radius: 999px;
  }
  #mobileExpandedSegmented .lg-dual-pill-trough {
    background: rgba(15, 23, 42, 0.055) !important;
    border: none !important;
    box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.05) !important;
    border-radius: 999px !important;
    overflow: hidden;
  }
  #mobileExpandedTabIndicator.lg-dual-pill-thumb {
    top: 3px !important;
    bottom: 3px !important;
    left: 3px !important;
    width: calc(50% - 3px) !important;
    border-radius: 999px !important;
    background: transparent !important;
    box-shadow: none !important;
    z-index: 1 !important;
  }
  #mobileExpandedTabIndicator.is-liquid-moving {
    z-index: 1 !important;
    transition: none !important;
  }
  #mobileExpandedTabIndicator > .rb-lens-glass {
    background: #FFFFFF !important;
    border: none !important;
    border-radius: 999px !important;
    box-shadow:
      0 2px 6px -1px rgba(15, 23, 42, 0.08),
      0 1px 2px rgba(15, 23, 42, 0.04) !important;
    transition: none !important;
    will-change: transform;
  }
  #mobileExpandedTabIndicator > .rb-lens-glass::before {
    content: '';
    position: absolute;
    inset: 0 !important;
    border-radius: 999px !important;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(248, 250, 252, 0.78) 100%) !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    border: 0.5px solid rgba(255, 255, 255, 0.96) !important;
    box-shadow:
      inset 0 1px 0 #FFFFFF,
      0 5px 14px -3px rgba(15, 23, 42, 0.14),
      0 2px 4px -1px rgba(15, 23, 42, 0.06) !important;
    opacity: 0;
    transform: scale(0.98);
    transition:
      opacity 150ms var(--ease-ios-fluid),
      transform 150ms var(--ease-ios-fluid) !important;
  }
  #mobileExpandedTabIndicator.is-liquid-moving > .rb-lens-glass {
    background: #FFFFFF !important;
    border: none !important;
    box-shadow:
      0 2px 6px -1px rgba(15, 23, 42, 0.08),
      0 1px 2px rgba(15, 23, 42, 0.04) !important;
  }
  #mobileExpandedTabIndicator.is-liquid-moving > .rb-lens-glass::before {
    opacity: var(--droplet-halo, 0.78) !important;
    transform: scale(1) !important;
  }
  .lg-dual-pill-btn {
    height: 26px !important;
    font-size: 13px !important;
    font-weight: 500 !important;
    color: #64748B !important;
    transition: color 180ms var(--ease-ios-fluid) !important;
  }
  .lg-dual-pill-btn.is-active {
    color: #0F172A !important;
    font-weight: 600 !important;
  }
}

/* B. 右抽屜地點指示器 Z 軸立體層次精修（中央白瓷前浮 ＋ 鄰居退景霧面 ＋ 72px 防浮影裁切安全距） */
.detail-carousel-stage,
.detail-spot-rail {
  height: 72px !important;
}
.detail-carousel-card {
  isolation: isolate;
  background: rgba(241, 245, 249, 0.72) !important;
  border: 1px solid rgba(15, 23, 42, 0.04) !important;
  box-shadow: none !important;
  color: #64748B !important;
  font-size: 14.5px !important;
  font-weight: 500 !important;
  transition: color 180ms var(--ease-ios-fluid) !important;
}
.detail-carousel-card::before {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  z-index: -1;
  pointer-events: none;
  background: #FFFFFF;
  border: 1px solid rgba(15, 23, 42, 0.06);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.96),
    0 8px 20px -6px rgba(15, 23, 42, 0.12),
    0 2px 6px -1px rgba(15, 23, 42, 0.06);
  opacity: var(--hero-p, 0);
  will-change: opacity;
}
.detail-carousel-card.is-active {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  color: #0F172A !important;
  font-size: 15px !important;
  font-weight: 700 !important;
}
.detail-carousel-card.is-active .detail-carousel-num {
  background: var(--accent-soft-bg) !important;
  color: var(--accent-primary) !important;
}

/* C. 排序工作台重構：方向 A 原位乾淨抽屜舞台（覆寫 Batch 5.1 透明抽屜露地圖條款 ＋ 零幽靈殘字） */
@media (max-width: 767px) {
  body.is-sorting-spots #mobileSheetSurface {
    background: rgba(244, 247, 251, 0.98) !important;
    border-top-color: rgba(255, 255, 255, 0.92) !important;
    box-shadow: 0 -8px 28px -6px rgba(15, 23, 42, 0.14) !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  body.is-sorting-spots #mobileSheetScrim {
    opacity: 1 !important;
    pointer-events: auto !important;
  }
}
#sortStageAmbientVeil {
  position: absolute !important;
  inset: 0 !important;
  z-index: 1 !important;
  border-radius: inherit !important;
  background: rgba(15, 23, 42, 0.14) !important;
  opacity: 0;
  pointer-events: none;
  will-change: opacity;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
#sortStageAmbientVeil.is-visible {
  opacity: 1 !important;
  pointer-events: auto !important;
}
body.is-sorting-spots #mobileSheetScrollBody #mobileSheetExpandedBody > #routeDistanceSummaryBar,
body.is-sorting-spots #routeDistanceSummaryBar,
body.is-sorting-spots .rb-route-leg,
body.is-sorting-spots .route-connector-slot,
#spotList.rb-sort-mode .route-connector-slot,
#spotList.rb-sort-mode .rb-route-leg {
  opacity: 0 !important;
  pointer-events: none !important;
  transition: opacity 180ms ease !important;
}
#spotList.rb-sort-mode {
  padding-top: 56px !important;
  gap: 8px !important;
}
#sortTrayBackdrop {
  left: -11px !important;
  right: -11px !important;
  border-radius: 24px !important;
  padding: 12px !important;
  box-sizing: border-box !important;
  background: #EEF2F7 !important;
  border: 1px solid rgba(255, 255, 255, 0.85) !important;
  box-shadow:
    inset 0 1px 2px rgba(15, 23, 42, 0.04),
    0 18px 40px -10px rgba(15, 23, 42, 0.16),
    0 4px 12px -2px rgba(15, 23, 42, 0.06) !important;
}
#sortTrayBackdrop .rb-sort-tray-header {
  height: 34px !important;
  padding: 0 0 0 2px !important;
}
#sortTrayBackdrop .rb-sort-tray-title {
  font-size: 14px !important;
  font-weight: 600 !important;
  color: #334155 !important;
  letter-spacing: 0 !important;
}
#sortTrayDoneBtn.rb-sort-done-btn {
  height: 34px !important;
  padding: 0 16px !important;
  border-radius: 999px !important;
  background: #172133 !important;
  color: #FFFFFF !important;
  font-size: 13px !important;
  font-weight: 600 !important;
  border: none !important;
  box-shadow: 0 2px 8px -2px rgba(15, 23, 42, 0.24) !important;
}
#spotList.rb-sort-mode [data-spot-section="included"] .rb-spot-card {
  background: #FFFFFF !important;
  border-radius: 16px !important;
  border: 1px solid rgba(15, 23, 42, 0.05) !important;
  box-shadow: 0 2px 8px -2px rgba(15, 23, 42, 0.07) !important;
}
.rb-sort-float-body {
  background: #FFFFFF !important;
  border-radius: 16px !important;
  border: 1px solid rgba(15, 23, 42, 0.06) !important;
  box-shadow:
    0 14px 28px -6px rgba(15, 23, 42, 0.18),
    0 4px 10px -2px rgba(15, 23, 42, 0.08) !important;
}
.rb-spot-card.is-selected::before {
  left: 6px !important;
  top: 50% !important;
  bottom: auto !important;
  width: 3px !important;
  height: 52% !important;
  transform: translate3d(0, -50%, 0) !important;
  border-radius: 999px !important;
  background: #F43F5E !important;
}

/* D. 頂部主標題放大 ＋ 下方日期｜營業雙段膠囊瘦身退讓 ＋ 右側輔助控制項降重 */
#appHeader #headerLogoBadge.rb-header-logo-badge {
  width: 38px !important;
  height: 38px !important;
  border-radius: 12px !important;
}
#appHeader #headerLogoBadge.rb-header-logo-badge svg {
  width: 18px !important;
  height: 18px !important;
}
#appHeader #syncStatusPillBtn {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  padding: 1px 6px 1px 2px !important;
  min-height: 24px !important;
}
#appHeader #syncStatusPillBtn[aria-expanded="true"] {
  background: #FFFFFF !important;
  border-color: rgba(255, 255, 255, 0.98) !important;
  padding: 1px 8px 1px 7px !important;
}
#headerDynamicTitle {
  font-size: clamp(17px, 4.5vw, 19px) !important;
  font-weight: 700 !important;
  line-height: 1.2 !important;
  letter-spacing: -0.02em !important;
  color: #0F172A !important;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#syncStatusDot {
  width: 6px !important;
  height: 6px !important;
}
#appHeader #syncStatusPillBtn .rb-caret {
  width: 12px !important;
  height: 12px !important;
  color: rgba(15, 23, 42, 0.42) !important;
  opacity: 1 !important;
}
.rb-header-meta-row {
  margin-top: 4px !important;
}
#headerDateModule {
  height: 25px !important;
  min-height: 25px !important;
  padding: 2px !important;
  border-radius: 999px !important;
  background: rgba(15, 23, 42, 0.045) !important;
  border: none !important;
  box-shadow: none !important;
}
#headerDateModule .rb-date-pill-sep {
  width: 1px !important;
  height: 11px !important;
  margin: 0 1px !important;
  background: rgba(15, 23, 42, 0.10) !important;
}
#appHeader #datePickerDropdownBtn,
#appHeader #dateHoursStatusBtn {
  position: relative !important;
  height: 21px !important;
  min-height: 21px !important;
  padding: 0 8px !important;
  font-size: 11.5px !important;
  font-weight: 500 !important;
  font-variant-numeric: tabular-nums !important;
  color: #475569 !important;
  gap: 4px !important;
  overflow: visible !important;
  border: none !important;
  box-shadow: none !important;
}
#appHeader #datePickerDropdownBtn::after,
#appHeader #dateHoursStatusBtn::after {
  content: '';
  position: absolute;
  inset: -2px -4px -12px -4px;
}
#appHeader #datePickerDropdownBtn .rb-caret,
#appHeader #dateHoursStatusBtn .rb-caret {
  width: 10px !important;
  height: 10px !important;
  color: rgba(15, 23, 42, 0.36) !important;
  opacity: 1 !important;
}
#dateHoursStatusDot {
  width: 6.5px !important;
  height: 6.5px !important;
  box-shadow: none !important;
}
#dateHoursStatusDot.bg-\[var\(--status-warn\)\],
#dateHoursStatusDot.bg-\[var\(--status-warn-dot\)\] {
  background-color: #D97706 !important;
}
#dateHoursStatusDot.bg-\[var\(--status-ok\)\],
#dateHoursStatusDot.bg-\[var\(--status-ok-dot\)\] {
  background-color: #10B981 !important;
}
#dateHoursStatusShortLabel {
  color: inherit !important;
  font-weight: 500 !important;
}
#appHeader #datePickerDropdownBtn[aria-expanded="true"],
#appHeader #dateHoursStatusBtn[aria-expanded="true"] {
  background: #FFFFFF !important;
  color: #0F172A !important;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.10) !important;
}
.rb-header-social {
  flex-shrink: 0 !important;
}
#appHeader #roleSwitcherPillBtn,
#appHeader #headerShareBtn {
  height: 31px !important;
  min-height: 31px !important;
  padding: 0 10px !important;
  font-size: 12.5px !important;
  font-weight: 500 !important;
  background: rgba(15, 23, 42, 0.045) !important;
  color: #334155 !important;
  border: 1px solid rgba(15, 23, 42, 0.05) !important;
  box-shadow: none !important;
}
#appHeader #roleSwitcherPillBtn #nicknameDisplay {
  color: #334155 !important;
  font-weight: 500 !important;
}
#appHeader #roleSwitcherPillBtn[aria-expanded="true"] {
  background: #FFFFFF !important;
  color: #0F172A !important;
  box-shadow: 0 2px 8px -2px rgba(15, 23, 42, 0.12) !important;
}
body.is-memory-mode #headerDateModule {
  background: rgba(120, 82, 40, 0.075) !important;
}
body.is-memory-mode #appHeader #roleSwitcherPillBtn,
body.is-memory-mode #appHeader #headerShareBtn {
  background: rgba(120, 82, 40, 0.075) !important;
  border-color: rgba(120, 82, 40, 0.10) !important;
  color: #78350F !important;
}
body.is-memory-mode #appHeader #datePickerDropdownBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #dateHoursStatusBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #roleSwitcherPillBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #syncStatusPillBtn[aria-expanded="true"] {
  background: rgba(255, 253, 249, 0.96) !important;
  color: #0F172A !important;
}
@media (hover: hover) and (pointer: fine) {
  #appHeader #datePickerDropdownBtn:hover:not([aria-expanded="true"]),
  #appHeader #dateHoursStatusBtn:hover:not([aria-expanded="true"]),
  #appHeader #roleSwitcherPillBtn:hover:not([aria-expanded="true"]),
  #appHeader #headerShareBtn:hover {
    background: rgba(255, 255, 255, 0.55) !important;
  }
}`
    }
  ]),

  applyAnchors('sw.js', [
    {
      id: 'bump-sw-v47',
      target: `const CACHE_NAME = 'date-map-shell-v46';`,
      replacement: `const CACHE_NAME = 'date-map-shell-v47';`
    }
  ]),

  applyAnchors('AGENTS.md', [
    {
      id: 'append-batch9-clause',
      marker: '<!-- BATCH-9-TABS-CAROUSEL-SORTSTAGE-HEADER -->',
      appendIfMissing: `<!-- BATCH-9-TABS-CAROUSEL-SORTSTAGE-HEADER -->
- **Batch 9 修正條款（頁籤速度感 ＋ 輪播立體層次 ＋ 原位乾淨排序舞台 ＋ 頂欄階層重構）**：
  - **頁籤分級光學滑水與高速水銀**：行動端切換器擴大為 \`148px × 32px\`（\`3px\` 凹槽、\`rgba(15, 23, 42, 0.055)\`、\`13px\` 雙態字階），慢拖與點擊採純 \`translate3d\` 光學滑水不變形，僅高速橫甩（\`|vx| > 0.72\`）以 \`transformOrigin: left center\` 與數學鎖邊（\`[0, travelPx + pillW]\`）疊加克制「水銀頭快尾追」，停靠 \`z-index: 1\` 永不遮字且零回彈。
  - **右抽屜輪播 Z 軸立體感**：軌道高度拉至 \`72px\` 防浮影裁切；\`|d|=0\` 主角由純 \`::before\`（\`--hero-p\` 連續淡入，零 \`box-shadow\` 動畫）承載 \`#FFFFFF\` 白瓷表面與冷石板浮影，左右鄰居（\`|d|=1\`）明顯縮退至 \`scale(0.92)\`、\`opacity: 0.62\`、\`rgba(241, 245, 249, 0.72)\`。
  - **方向 A 原位乾淨排序舞台（覆寫 Batch 5.1 行動端排序露地圖與 \`body\` 掛載條款）**：進入排序時保持 \`#mobileSheetSurface\` 潔淨冷霧瓷底（\`rgba(244, 247, 251, 0.98)\`）不透出底層地圖，\`#sortStageAmbientVeil\` 改掛載於 \`#mobileSheetSurface\` 內層（\`rgba(15, 23, 42, 0.14)\`）；強制淡隱 \`#routeDistanceSummaryBar\`、\`.rb-route-leg\` 與 \`.route-connector-slot\` 根除幽靈殘字；\`#sortTrayBackdrop\` 採 \`#EEF2F7\` 冷霧內凹瓷底、\`24px\` 圓角與 \`#172133\` \`34px\`「完成」鈕，卡片維持 \`#FFFFFF\` \`16px\` 浮起感；選中卡左側紅條內縮為 \`left: 6px\`、\`3px × 52%\`（\`#F43F5E\`）。
  - **頂欄視覺重心重構**：左側愛心方塊微調為 \`38px × 38px\`（圓角 \`12px\`），第一行主標題放大至 \`clamp(17px, 4.5vw, 19px)\`（\`700\`、\`#0F172A\`）並以 \`min-width: 0; text-overflow: ellipsis\` 防 7 字節日撞右側控制項；下方「日期｜營業」雙段膠囊瘦身退讓至視覺高度 \`25px\`（\`rgba(15, 23, 42, 0.045)\`、\`11.5px\`、\`6.5px\` 狀態點，配合不重疊下擴熱區），右側身分／分享鈕統一為 \`31px\` 輕量冷霧膠囊。`
    }
  ])
];

// Validate JS syntax in temp files before touching workspace files
for (const item of planned) {
  if (item.relPath.endsWith('.js')) {
    verifyJsSyntax(item.relPath, item.text);
  }
}

if (!DRY_RUN) {
  for (const item of planned) {
    fs.writeFileSync(item.fullPath, item.text, 'utf8');
  }
}

console.log(JSON.stringify({
  dryRun: DRY_RUN,
  files: planned.map((p) => ({ file: p.relPath, replacements: p.applied }))
}, null, 2));
