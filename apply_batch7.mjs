import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isDryRun = process.argv.includes('--dry-run');
const ROOT = process.cwd();

function replaceExact(content, target, replacement, label) {
  const parts = content.split(target);
  const count = parts.length - 1;
  if (count !== 1) {
    throw new Error(`[ANCHOR_ERROR] ${label}: expected count === 1, got ${count}`);
  }
  return parts.join(replacement);
}

function loadFile(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return { fullPath, eol, text: raw.replace(/\r\n/g, '\n') };
}

function saveFile(fileObj, newText) {
  const out = fileObj.eol === '\r\n' ? newText.replace(/\n/g, '\r\n') : newText;
  if (!isDryRun) {
    fs.writeFileSync(fileObj.fullPath, out, 'utf8');
  }
}

function checkJsSyntax(relPath, text) {
  const tmpFile = path.join(os.tmpdir(), `b7_check_${path.basename(relPath)}`);
  fs.writeFileSync(tmpFile, text, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

const summary = {};

// 1. css/components.css
{
  const f = loadFile('css/components.css');
  let t = f.text;
  let edits = 0;

  // 1a. .rb-spot-card.is-selected::before -> centered 3.5px x 36px rounded pill
  t = replaceExact(
    t,
`.rb-spot-card.is-selected::before {
  content: '';
  position: absolute;
  left: 5px;
  top: 14px;
  bottom: 14px;
  width: 3px;
  border-radius: 999px;
  background: var(--accent-primary);
  pointer-events: none;
}`,
`.rb-spot-card.is-selected::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 50%;
  bottom: auto;
  width: 3.5px;
  height: 36px;
  transform: translate3d(0, -50%, 0);
  border-radius: 999px;
  background: var(--accent-primary);
  pointer-events: none;
}`,
    'css/components.css#selected-bar'
  );
  edits++;

  // 1b. #headerDepthFrost -> zero-blur Z-axis dim layer
  t = replaceExact(
    t,
`  /* 頂部膠囊欄小面積預模糊退遠層（固定 blur(8px)，動畫期間僅改 opacity 0 -> 1） */
  #headerDepthFrost {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: rgba(235, 239, 245, 0.34);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    opacity: 0;
    pointer-events: none;
    z-index: 12;
    will-change: opacity;
  }`,
`  /* 頂部膠囊欄無模糊 Z 軸壓暗層（嚴守單層 Blur 預算，僅隨全開進度淡入） */
  #headerDepthFrost {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: rgba(226, 232, 240, 0.28);
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    opacity: 0;
    pointer-events: none;
    z-index: 12;
    will-change: opacity;
  }`,
    'css/components.css#headerDepthFrost'
  );
  edits++;

  // 1c. .rb-lens-glass::before -> remove inset:-2px and nested backdrop-filter
  t = replaceExact(
    t,
`  #mobileExpandedTabIndicator > .rb-lens-glass::before {
    content: '';
    position: absolute;
    inset: -2px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.45);
    backdrop-filter: blur(4px) saturate(190%) brightness(1.08);
    -webkit-backdrop-filter: blur(4px) saturate(190%) brightness(1.08);`,
`  #mobileExpandedTabIndicator > .rb-lens-glass::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.45);
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;`,
    'css/components.css#lens-glass-before'
  );
  edits++;

  // 1d. #mobileExpandedTabIndicator.lg-dual-pill-thumb -> symmetrical 2px top/bottom & calc(50% - 3px)
  t = replaceExact(
    t,
`  #mobileExpandedTabIndicator.lg-dual-pill-thumb {
    position: absolute !important;
    top: 3px !important;
    left: 3px !important;
    width: 63px !important;
    height: 22px !important;
    border-radius: 999px !important;`,
`  #mobileExpandedTabIndicator.lg-dual-pill-thumb {
    position: absolute !important;
    top: 2px !important;
    bottom: 2px !important;
    left: 3px !important;
    width: calc(50% - 3px) !important;
    height: auto !important;
    border-radius: 999px !important;`,
    'css/components.css#dual-pill-thumb'
  );
  edits++;

  // 1e. Replace Batch 5 per-frame morph block with discrete two-state dock rules
  t = replaceExact(
    t,
`/* 2. 底部（Peek）操作列厚重變胖（54px）並隨抽屜即時連續形變回 44px
      — 變數直接宣告於 #mobileSheetActionRow，完整繼承父層或自身形變變數，絕不於拖曳期鎖死 */
@media (max-width: 767px) {
  #mobileSheetFloatHeader {
    contain: layout style;
  }
  #mobileSheetActionRow {
    --b5-peek-t: calc(1 - var(--drawer-p-low, 1));
    --b5-dock-h: calc(44px + 10px * var(--b5-peek-t, 0));
  }
  #mobileSheetActionRow > button.rb-action-pill {
    flex-basis: var(--b5-dock-h) !important;
    height: var(--b5-dock-h) !important;
    min-height: var(--b5-dock-h) !important;
    min-width: var(--b5-dock-h) !important;
  }
  /* 隨抽屜收至底部，圖示、導航字級、頂部玻璃反光邊與落地深影同步連續增厚 */
  #mobileSheetActionRow > button svg {
    transform: scale(calc(1 + 0.11 * var(--b5-peek-t, 0)));
  }
  #mobileSheetActionRow > button:last-child {
    font-size: calc(13.5px + 1.5px * var(--b5-peek-t, 0)) !important;
    box-shadow:
      inset 0 1.5px 0 rgba(255, 255, 255, calc(0.22 + 0.14 * var(--b5-peek-t, 0))),
      0 calc(6px + 6px * var(--b5-peek-t, 0)) calc(16px + 12px * var(--b5-peek-t, 0)) -4px rgba(15, 23, 42, calc(0.24 + 0.16 * var(--b5-peek-t, 0))) !important;
  }
}`,
`/* 2. Batch 7 離散雙態操作列（錨定 #spotListSection[data-detent]，移除拖曳期逐幀形變） */
@media (max-width: 767px) {
  #mobileSheetFloatHeader {
    contain: layout style;
  }
  #mobileSheetActionRow > button.rb-action-pill {
    transition: transform 200ms var(--ease-snappy);
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow > button.rb-action-pill {
    height: 54px !important;
    min-height: 54px !important;
    border-radius: 18px !important;
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn,
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobileOptimizeRouteBtn {
    flex: 0 0 54px !important;
    width: 54px !important;
    min-width: 54px !important;
    padding: 0 !important;
    gap: 0 !important;
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn .morph-label,
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobileOptimizeRouteBtn .morph-label {
    display: none !important;
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow > button svg {
    transform: scale(1.1);
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobilePrimaryNavBtn {
    flex: 1 1 auto !important;
    min-width: 0 !important;
    padding: 0 16px !important;
    gap: 7px !important;
    font-size: 15px !important;
    box-shadow:
      inset 0 1.5px 0 rgba(255, 255, 255, 0.36),
      0 12px 28px -4px rgba(15, 23, 42, 0.40) !important;
  }
  #spotListSection[data-detent="peek"] #mobileSheetActionRow #mobilePrimaryNavBtn .morph-label {
    display: inline-block !important;
    max-width: none !important;
    opacity: 1 !important;
  }

  #spotListSection[data-detent="half"] #mobileSheetActionRow > button.rb-action-pill,
  #spotListSection[data-detent="full"] #mobileSheetActionRow > button.rb-action-pill {
    height: 44px !important;
    min-height: 44px !important;
    border-radius: 999px !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn {
    flex: 1.2 1 0% !important;
    min-width: 0 !important;
    padding: 0 14px !important;
    gap: 6px !important;
    background: var(--lg-gem-bg) !important;
    color: #FFFFFF !important;
    border: 1px solid var(--lg-gem-border) !important;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.34),
      0 4px 12px -4px rgba(224, 72, 88, 0.32) !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn::before,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn::before {
    background: var(--lg-gem-sheen) !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobileOptimizeRouteBtn,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobileOptimizeRouteBtn {
    flex: 1 1 0% !important;
    min-width: 0 !important;
    padding: 0 12px !important;
    gap: 5px !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn .morph-label,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobilePrimaryAddSpotBtn .morph-label,
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobileOptimizeRouteBtn .morph-label,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobileOptimizeRouteBtn .morph-label {
    display: inline-block !important;
    max-width: none !important;
    opacity: 1 !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobilePrimaryNavBtn,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobilePrimaryNavBtn {
    flex: 0 0 44px !important;
    width: 44px !important;
    min-width: 44px !important;
    padding: 0 !important;
    gap: 0 !important;
  }
  #spotListSection[data-detent="half"] #mobileSheetActionRow #mobilePrimaryNavBtn .morph-label,
  #spotListSection[data-detent="full"] #mobileSheetActionRow #mobilePrimaryNavBtn .morph-label {
    display: none !important;
  }
}`,
    'css/components.css#discrete-dock'
  );
  edits++;

  // 1f. Replace Batch 5.1 Quiet Jewelry header & white expanded add-btn with Batch 7 rules
  t = replaceExact(
    t,
`/* 2. Quiet Jewelry 頂部 #appHeader 去框降噪（僅開啟氣泡時原地亮起輕量白瓷選中框） */
#appHeader .rb-header-glass-chip,
#headerDateModule,
#headerDateModule #datePickerDropdownBtn,
#headerDateModule #dateHoursStatusBtn {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
#appHeader .rb-header-glass-chip::before {
  opacity: 0;
}
#appHeader .rb-caret {
  opacity: 0.45;
  transition: transform var(--dur-fast) var(--ease-ios-spring), opacity 160ms ease;
}
#headerDateModule .rb-date-pill-sep {
  background: rgba(15, 23, 42, 0.14);
  height: 10px;
}
#appHeader .rb-dropdown-trigger[aria-expanded="true"] {
  background: rgba(255, 255, 255, 0.92) !important;
  border: 1px solid rgba(255, 255, 255, 0.98) !important;
  box-shadow:
    inset 0 1px 0 #FFFFFF,
    0 2px 8px -2px rgba(15, 23, 42, 0.12),
    0 0 0 0.5px rgba(15, 23, 42, 0.08) !important;
  opacity: 1 !important;
}
#appHeader .rb-dropdown-trigger[aria-expanded="true"] .rb-caret {
  opacity: 0.88;
}
body.is-memory-mode #appHeader .rb-dropdown-trigger[aria-expanded="true"] {
  background: rgba(255, 253, 249, 0.94) !important;
}
@media (hover: hover) and (pointer: fine) {
  #appHeader .rb-dropdown-trigger:hover:not([aria-expanded="true"]) {
    background: rgba(255, 255, 255, 0.42) !important;
  }
}
#headerShareBtn {
  background: rgba(15, 23, 42, 0.05) !important;
  border: 1px solid rgba(15, 23, 42, 0.06) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55) !important;
  color: var(--ink-secondary) !important;
}
#headerShareBtn svg {
  color: var(--ink-secondary) !important;
  opacity: 0.82;
}
@media (hover: hover) and (pointer: fine) {
  #headerShareBtn:hover {
    background: rgba(255, 255, 255, 0.68) !important;
    color: var(--ink-primary) !important;
  }
}

/* 3. 展開態 + 新增地點 收斂為清透白瓷玻璃按鈕（實心珊瑚紅專留給 Peek 態 + 圓珠） */
@media (max-width: 767px) {
  #mobileSheetActionRow[data-bar-mode="half"] #mobilePrimaryAddSpotBtn,
  #mobileSheetActionRow[data-bar-mode="full"] #mobilePrimaryAddSpotBtn {
    background: var(--lg-light-primary-bg) !important;
    border: 1px solid var(--lg-light-primary-border) !important;
    box-shadow: var(--lg-light-primary-shadow) !important;
    color: var(--accent-primary) !important;
  }
  #mobileSheetActionRow[data-bar-mode="half"] #mobilePrimaryAddSpotBtn::before,
  #mobileSheetActionRow[data-bar-mode="full"] #mobilePrimaryAddSpotBtn::before {
    background: var(--lg-light-primary-sheen) !important;
  }
}`,
`/* === BATCH-7-HEADER-DOCK-SYNC-POLISH === */

/* 1. 頂部控制列微凹冷霧膠囊化 ＋ 四彈窗激活態統一 */
#headerDateModule {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  padding: 0 !important;
  gap: 4px !important;
}
#headerDateModule .rb-date-pill-sep {
  display: none !important;
}
#appHeader #syncStatusPillBtn,
#appHeader #datePickerDropdownBtn,
#appHeader #dateHoursStatusBtn,
#appHeader #roleSwitcherPillBtn,
#appHeader #headerShareBtn {
  background: rgba(15, 23, 42, 0.055) !important;
  border: 1px solid rgba(15, 23, 42, 0.075) !important;
  box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.06), inset 0 -0.5px 0 rgba(255, 255, 255, 0.65) !important;
  border-radius: 999px !important;
}
@media (max-width: 767px) {
  #headerDateModule #datePickerDropdownBtn,
  #headerDateModule #dateHoursStatusBtn {
    padding: 0 7px !important;
  }
}
#appHeader .rb-header-glass-chip::before {
  opacity: 0 !important;
}
#appHeader .rb-caret {
  opacity: 0.68;
  transition: transform var(--dur-fast) var(--ease-ios-spring), opacity 160ms ease;
}
#appHeader #headerShareBtn {
  color: var(--ink-primary) !important;
}
#appHeader #headerShareBtn svg {
  color: var(--ink-secondary) !important;
  opacity: 0.88;
}
#appHeader #syncStatusPillBtn[aria-expanded="true"],
#appHeader #datePickerDropdownBtn[aria-expanded="true"],
#appHeader #dateHoursStatusBtn[aria-expanded="true"],
#appHeader #roleSwitcherPillBtn[aria-expanded="true"] {
  background: rgba(255, 255, 255, 0.94) !important;
  border-color: rgba(255, 255, 255, 0.98) !important;
  box-shadow:
    inset 0 1px 0 #FFFFFF,
    0 2px 8px -2px rgba(15, 23, 42, 0.14),
    0 0 0 0.5px rgba(15, 23, 42, 0.08) !important;
  opacity: 1 !important;
}
#appHeader .rb-dropdown-trigger[aria-expanded="true"] .rb-caret {
  opacity: 0.92;
}
body.is-memory-mode #appHeader #syncStatusPillBtn,
body.is-memory-mode #appHeader #datePickerDropdownBtn,
body.is-memory-mode #appHeader #dateHoursStatusBtn,
body.is-memory-mode #appHeader #roleSwitcherPillBtn,
body.is-memory-mode #appHeader #headerShareBtn {
  background: rgba(120, 82, 40, 0.075) !important;
  border-color: rgba(120, 82, 40, 0.10) !important;
}
body.is-memory-mode #appHeader #syncStatusPillBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #datePickerDropdownBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #dateHoursStatusBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #roleSwitcherPillBtn[aria-expanded="true"] {
  background: rgba(255, 253, 249, 0.95) !important;
}
@media (hover: hover) and (pointer: fine) {
  #appHeader #syncStatusPillBtn:hover:not([aria-expanded="true"]),
  #appHeader #datePickerDropdownBtn:hover:not([aria-expanded="true"]),
  #appHeader #dateHoursStatusBtn:hover:not([aria-expanded="true"]),
  #appHeader #roleSwitcherPillBtn:hover:not([aria-expanded="true"]),
  #appHeader #headerShareBtn:hover {
    background: rgba(255, 255, 255, 0.52) !important;
  }
}

/* 2. 清單卡片標題與分類標籤彈性排布（防長店名孤字斷行） */
.rb-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 4px 6px;
  min-width: 0;
}
.rb-card-title-group {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
}
.rb-card-title-group .rb-card-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: break-word;
  word-break: normal;
  text-wrap: pretty;
}
.rb-card-head > .rb-card-cat-chip {
  flex: 0 0 auto;
  align-self: center;
}`,
    'css/components.css#batch7-tail'
  );
  edits++;

  saveFile(f, t);
  summary['css/components.css'] = edits;
}

// 2. js/sheet.js
{
  const f = loadFile('js/sheet.js');
  let t = f.text;
  let edits = 0;

  // 2a. Cache segTravelPx & swipeStepPx in refreshMetrics
  t = replaceExact(
    t,
`  let cachedViewportW = Math.max(320, window.innerWidth || 390);
  let cachedViewportH = Math.max(480, window.innerHeight || 844);
  let cachedIsMobile = cachedViewportW < 768;`,
`  let cachedViewportW = Math.max(320, window.innerWidth || 390);
  let cachedViewportH = Math.max(480, window.innerHeight || 844);
  let cachedIsMobile = cachedViewportW < 768;
  let cachedSegTravelPx = 62;
  let cachedSwipeStepPx = 0;
  let lastActiveTabSide = -1;`,
    'js/sheet.js#cached-vars'
  );
  edits++;

  t = replaceExact(
    t,
`  function refreshMetrics() {
    measureSafeAreaBottomPx();
    const n = getNodes();`,
`  function measureSegmentedTravelPx() {
    const indicator = document.getElementById('mobileExpandedTabIndicator');
    const trough = indicator ? indicator.parentElement : null;
    if (trough && indicator && trough.clientWidth > 0 && indicator.offsetWidth > 0) {
      const insetPx = Math.max(0, indicator.offsetLeft || 3);
      cachedSegTravelPx = Math.max(16, trough.clientWidth - indicator.offsetWidth - insetPx * 2);
    }
    const vp = document.getElementById('mobileSwipeViewport');
    if (vp && vp.clientWidth > 0) {
      cachedSwipeStepPx = vp.clientWidth + SHEET_PHYSICS.paneGutterPx;
    }
    return cachedSegTravelPx;
  }

  function refreshMetrics() {
    measureSafeAreaBottomPx();
    measureSegmentedTravelPx();
    const n = getNodes();`,
    'js/sheet.js#refreshMetrics'
  );
  edits++;

  // 2b. Replace lowFreqDepthAndBar with discrete action-row transition helper
  t = replaceExact(
    t,
`  // 60Hz 分頻軌：僅負責具 contain: layout style 隔離的 --drawer-p 三顆行動鈕變形
  const lowFreqDepthAndBar = createLowFreqThrottle((pClamped) => {
    if (!isMobileViewport()) return;
    const n = getNodes();
    if (n.actionRow) {
      const pLow = clamp01(pClamped / 0.5);
      const pHigh = clamp01((pClamped - 0.5) / 0.5);
      n.actionRow.style.setProperty('--drawer-p', pClamped.toFixed(4));
      n.actionRow.style.setProperty('--drawer-p-low', pLow.toFixed(4));
      n.actionRow.style.setProperty('--drawer-p-high', pHigh.toFixed(4));
      const nextMode = pClamped < 0.25 ? 'peek' : (pClamped < 0.76 ? 'half' : 'full');
      if (nextMode !== lastBarMode) {
        lastBarMode = nextMode;
        n.actionRow.setAttribute('data-bar-mode', nextMode);
      }
    }
  }, { minIntervalMs: 16.6, minDelta: 0.002 });`,
`  // Batch 7：離散雙態純 GPU 微轉場（僅於 peek ⇄ half/full 切換點觸發，零拖曳期逐幀重排）
  function playActionRowDiscreteTransition(actionRow, toPeek) {
    if (!actionRow || prefersReducedMotion()) return;
    const pills = actionRow.querySelectorAll(':scope > button.rb-action-pill');
    const dy = toPeek ? 3 : -3;
    pills.forEach((btn) => {
      if (typeof btn.animate !== 'function') return;
      btn.getAnimations().forEach((a) => a.cancel());
      btn.animate(
        [
          { transform: \`translate3d(0, \${dy}px, 0) scale(0.96)\`, opacity: 0.8 },
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    });
    const labels = actionRow.querySelectorAll('.morph-label');
    const lx = toPeek ? -5 : 5;
    labels.forEach((lbl) => {
      if (typeof lbl.animate !== 'function') return;
      lbl.getAnimations().forEach((a) => a.cancel());
      lbl.animate(
        [
          { transform: \`translate3d(\${lx}px, 0, 0)\`, opacity: 0 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 }
        ],
        { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    });
  }`,
    'js/sheet.js#discrete-dock-helper'
  );
  edits++;

  // 2c. Header Z-axis recession without double blur in renderHighFreqFrame
  t = replaceExact(
    t,
`      if (n.header && !document.body.classList.contains('is-modal-depth-active')) {
        const headerScale = 1 - 0.04 * mP;
        n.header.style.transform = mP > 0.002
          ? \`scale(\${headerScale.toFixed(4)})\`
          : 'scale(1)';
      }`,
`      if (n.header && !document.body.classList.contains('is-modal-depth-active')) {
        const headerScale = 1 - 0.045 * mP;
        const headerY = -3 * mP;
        n.header.style.transform = mP > 0.002
          ? \`translate3d(0, \${headerY.toFixed(2)}px, 0) scale(\${headerScale.toFixed(4)})\`
          : 'scale(1)';
        n.header.style.opacity = mP > 0.002 ? (1 - 0.28 * mP).toFixed(3) : '1';
      }`,
    'js/sheet.js#header-recession'
  );
  edits++;

  // 2d. applySwipeProgress -> cached step, clamped thumb travel, single-source tab active sync
  t = replaceExact(
    t,
`    const vw = Math.max(240, (viewport && viewport.clientWidth) || window.innerWidth || 360);
    const stepPx = vw + SHEET_PHYSICS.paneGutterPx;`,
`    const stepPx = cachedSwipeStepPx || (Math.max(240, (viewport && viewport.clientWidth) || cachedViewportW || 360) + SHEET_PHYSICS.paneGutterPx);`,
    'js/sheet.js#swipe-step-px'
  );
  edits++;

  t = replaceExact(
    t,
`    if (indicator) {
      indicator.classList.toggle('is-liquid-moving', Boolean(isMoving));
      const trough = indicator.parentElement;
      const travelPx = (trough && trough.clientWidth > 0 && indicator.offsetWidth > 0)
        ? Math.max(16, trough.clientWidth - indicator.offsetWidth - 6)
        : 63;
      indicator.style.transform = \`translate3d(\${(clamped * travelPx).toFixed(2)}px, 0, 0)\`;`,
`    const activeSide = clamped >= 0.5 ? 1 : 0;
    if (activeSide !== lastActiveTabSide) {
      lastActiveTabSide = activeSide;
      const listBtn = document.getElementById('mobileExpandedTabListBtn');
      const detailBtn = document.getElementById('mobileExpandedTabDetailBtn');
      if (listBtn) {
        listBtn.classList.toggle('is-active', activeSide === 0);
        listBtn.setAttribute('aria-selected', String(activeSide === 0));
      }
      if (detailBtn) {
        detailBtn.classList.toggle('is-active', activeSide === 1);
        detailBtn.setAttribute('aria-selected', String(activeSide === 1));
      }
    }
    if (indicator) {
      indicator.classList.toggle('is-liquid-moving', Boolean(isMoving));
      const travelPx = cachedSegTravelPx > 16 ? cachedSegTravelPx : measureSegmentedTravelPx();
      const tx = Math.max(0, Math.min(travelPx, clamped * travelPx));
      indicator.style.transform = \`translate3d(\${tx.toFixed(2)}px, 0, 0)\`;`,
    'js/sheet.js#indicator-travel-and-tab-sync'
  );
  edits++;

  // 2e. Soften magnetic capture peak scale to 1.025
  t = replaceExact(
    t,
`        { transform: 'scale3d(1.04, 1.04, 1)', offset: 0.52 },`,
`        { transform: 'scale3d(1.025, 1.025, 1)', offset: 0.52 },`,
    'js/sheet.js#magnetic-capture-scale'
  );
  edits++;

  // 2f. snapToDetent -> immediate discrete data-detent & data-bar-mode + WAAPI settle, remove --drawer-p writes
  t = replaceExact(
    t,
`  function snapToDetent(targetDetent, vyPxPerMs, options) {
    const opts = options || {};
    const nextDetent = ['peek', 'half', 'full'].includes(targetDetent) ? targetDetent : 'peek';
    const detentChanged = detent !== nextDetent;
    detent = nextDetent;`,
`  function snapToDetent(targetDetent, vyPxPerMs, options) {
    const opts = options || {};
    const nextDetent = ['peek', 'half', 'full'].includes(targetDetent) ? targetDetent : 'peek';
    const prevDetent = detent;
    const detentChanged = prevDetent !== nextDetent;
    detent = nextDetent;`,
    'js/sheet.js#snap-prev-detent'
  );
  edits++;

  t = replaceExact(
    t,
`    if (n.sheet) {
      n.sheet.classList.remove('is-dragging');
      if (nextDetent !== 'full') n.sheet.classList.remove('is-full-zone');
      if (opts.immediate || nextDetent !== 'peek') {
        n.sheet.setAttribute('data-detent', nextDetent);
      }
    }`,
`    if (n.sheet) {
      n.sheet.classList.remove('is-dragging');
      if (nextDetent !== 'full') n.sheet.classList.remove('is-full-zone');
      n.sheet.setAttribute('data-detent', nextDetent);
    }
    if (n.actionRow && lastBarMode !== nextDetent) {
      lastBarMode = nextDetent;
      n.actionRow.setAttribute('data-bar-mode', nextDetent);
      if (!opts.immediate && (prevDetent === 'peek') !== (nextDetent === 'peek')) {
        playActionRowDiscreteTransition(n.actionRow, nextDetent === 'peek');
      }
    }`,
    'js/sheet.js#snap-discrete-bar-mode'
  );
  edits++;

  t = replaceExact(
    t,
`      if (n.actionRow) {
        lastBarMode = nextDetent;
        n.actionRow.setAttribute('data-bar-mode', nextDetent);
        const settledP = nextDetent === 'full' ? 1 : (nextDetent === 'half' ? 0.5 : 0);
        n.actionRow.style.setProperty('--drawer-p', settledP.toFixed(4));
        n.actionRow.style.setProperty('--drawer-p-low', clamp01(settledP / 0.5).toFixed(4));
        n.actionRow.style.setProperty('--drawer-p-high', clamp01((settledP - 0.5) / 0.5).toFixed(4));
      }`,
`      if (n.actionRow) {
        lastBarMode = nextDetent;
        n.actionRow.setAttribute('data-bar-mode', nextDetent);
      }`,
    'js/sheet.js#snap-onsettle-cleanup'
  );
  edits++;

  // 2g. clearDesktopInlineStyles -> reset header opacity
  t = replaceExact(
    t,
`    if (n.header) { n.header.style.transform = ''; }`,
`    if (n.header) { n.header.style.transform = ''; n.header.style.opacity = ''; }`,
    'js/sheet.js#clear-header-opacity'
  );
  edits++;

  // 2h. computeSpanW -> use cachedSegTravelPx for slider drag 1:1 lock
  t = replaceExact(
    t,
`    const computeSpanW = () => (fromSlider
      ? Math.max(56, (segBar ? segBar.clientWidth : 120) * 0.5)
      : Math.max(240, (viewport && viewport.clientWidth) || window.innerWidth || 360));`,
`    const computeSpanW = () => (fromSlider
      ? Math.max(44, cachedSegTravelPx > 16 ? cachedSegTravelPx : measureSegmentedTravelPx())
      : Math.max(240, (viewport && viewport.clientWidth) || cachedViewportW || 360));`,
    'js/sheet.js#compute-span-w'
  );
  edits++;

  checkJsSyntax('js/sheet.js', t);
  saveFile(f, t);
  summary['js/sheet.js'] = edits;
}

// 3. js/carousel.js
{
  const f = loadFile('js/carousel.js');
  let t = f.text;
  let edits = 0;

  // 3a. Same-frame commitSpotNow in animateToVirtualIndex
  t = replaceExact(
    t,
`    if (willSwitchSpot) {
      pendingCommitSpotId = targetItem.id;
      pendingCommitDir = dir;
      // 同步使用者手勢內即刻觸發 tick 震動（確保 iPhone 15 Pro Safari Taptic 絕不遭非同步攔截）
      if (fromSyncGesture) {
        triggerHaptic('tick', { syncGesture: true });
      }
    }`,
`    if (willSwitchSpot) {
      pendingCommitSpotId = targetItem.id;
      pendingCommitDir = dir;
      // 同步使用者手勢內即刻觸發 tick 震動（確保 iPhone 15 Pro Safari Taptic 絕不遭非同步攔截）
      if (fromSyncGesture) {
        triggerHaptic('tick', { syncGesture: true });
      }
      // Batch 7：目標站點確立當下即與輪播同幀連動詳情資訊卡（支援快速連點平順中斷）
      onDragProgress(0, 0, false);
      commitSpotOnSettle(targetItem.id, dir, !fromSyncGesture);
    }`,
    'js/carousel.js#same-frame-commit'
  );
  edits++;

  // 3b. Cross-threshold commit during horizontal drag in onMove rAF
  t = replaceExact(
    t,
`          renderFrame();
          // 效能隔離：拖曳期間不重繪下方詳情 DOM，僅套用純 GPU 輕微景深回饋
          const dragProg = Math.min(1, Math.abs(lastDx) / Math.max(80, cachedSlotWidth * 0.5));
          onDragProgress(lastDx, dragProg, true);`,
`          renderFrame();
          // Batch 7：橫滑過切換閾值當下即刻同幀連動詳情資訊卡
          if (items.length > 1) {
            const crossedIdx = mod(Math.round(virtualIndex), items.length);
            const crossedItem = items[crossedIdx];
            if (crossedItem && crossedItem.id !== lastCommittedSpotId) {
              const dragDir = lastDx < 0 ? 1 : -1;
              onDragProgress(0, 0, false);
              commitSpotOnSettle(crossedItem.id, dragDir, false);
              triggerHaptic('tick', { syncGesture: true });
              return;
            }
          }
          const dragProg = Math.min(1, Math.abs(lastDx) / Math.max(80, cachedSlotWidth * 0.5));
          onDragProgress(lastDx, dragProg, true);`,
    'js/carousel.js#drag-threshold-commit'
  );
  edits++;

  checkJsSyntax('js/carousel.js', t);
  saveFile(f, t);
  summary['js/carousel.js'] = edits;
}

// 4. js/app.js
{
  const f = loadFile('js/app.js');
  let t = f.text;
  let edits = 0;

  // 4a. Card header flexible layout (.rb-card-head + .rb-card-title-group)
  t = replaceExact(
    t,
`                  <div class="flex items-start gap-1.5">
                    <span data-spot-order-badge class="mt-[2px] inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none \${
                      isIncluded || isSelected
                        ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
                    }">\${isIncluded ? \`#\${curIncIdx + 1}\` : '候選'}</span>
                    <h3 class="rb-card-title text-[15.5px] break-words flex-1 min-w-[90px]" title="\${escapeHtml(spot.name)}">
                      \${escapeHtml(smartShortSpotName(spot.name))}
                    </h3>
                    <span class="rb-card-fold-hide rb-card-cat-chip mt-[1px] px-2.5 py-0.5 text-[11px] font-semibold shrink-0 leading-snug">
                      \${escapeHtml(cleanCategoryText)}
                    </span>
                  </div>`,
`                  <div class="rb-card-head">
                    <div class="rb-card-title-group">
                      <span data-spot-order-badge class="mt-[2px] inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none \${
                        isIncluded || isSelected
                          ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
                      }">\${isIncluded ? \`#\${curIncIdx + 1}\` : '候選'}</span>
                      <h3 class="rb-card-title text-[15.5px]" title="\${escapeHtml(spot.name)}">
                        \${escapeHtml(smartShortSpotName(spot.name))}
                      </h3>
                    </div>
                    <span class="rb-card-fold-hide rb-card-cat-chip px-2.5 py-0.5 text-[11px] font-semibold shrink-0 leading-snug">
                      \${escapeHtml(cleanCategoryText)}
                    </span>
                  </div>`,
    'js/app.js#card-head-markup'
  );
  edits++;

  // 4b. Zero-delay same-direction short slide-fade in playDetailDepthRise
  t = replaceExact(
    t,
`      const playEnter = () => {
        if (token !== detailSwitchToken) return;
        resetDetailAnimBodyStyle(animBody);
        animBody.animate(
          [
            { transform: \`translate3d(\${sign * 14}px, 0, 0) scale(0.985)\`, opacity: 0 },
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      };

      // 連續快速切換時立即中斷前段退場並銜接最新目標的高阻尼進場，絕不堆疊延遲
      if (wasInExit || typeof onMidSwap !== 'function') {
        try {
          runSwap();
        } finally {
          playEnter();
        }
        return;
      }

      animBody.animate(
        [
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
          { transform: \`translate3d(\${-sign * 10}px, 0, 0) scale(0.992)\`, opacity: 0 }
        ],
        { duration: 100, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' }
      );
      detailSwitchExitTimer = setTimeout(() => {
        detailSwitchExitTimer = null;
        if (token !== detailSwitchToken) return;
        try {
          runSwap();
        } finally {
          animBody.getAnimations().forEach(a => a.cancel());
          playEnter();
          // 保險：進場動畫未接手（token 已被新一輪取代）時，仍強制清除退場殘留的 opacity 0
          if (token !== detailSwitchToken) {
            resetDetailAnimBodyStyle(animBody);
          }
        }
      }, 100);`,
`      // Batch 7：同幀原地 DOM 補丁 ＋ 同向短距滑移淡入（移除 100ms 退場延遲，支援快速連點即時中斷）
      try {
        runSwap();
      } finally {
        if (token === detailSwitchToken) {
          resetDetailAnimBodyStyle(animBody);
          animBody.animate(
            [
              { transform: \`translate3d(\${sign * 18}px, 0, 0)\`, opacity: 0.18 },
              { transform: 'translate3d(0, 0, 0)', opacity: 1 }
            ],
            { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        } else {
          resetDetailAnimBodyStyle(animBody);
        }
      }`,
    'js/app.js#playDetailDepthRise-same-frame'
  );
  edits++;

  // 4c. In-place O(1) list selection sync in detailCarousel.onSelectSpot (avoid full renderSpotList rebuild)
  t = replaceExact(
    t,
`          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            renderSpotList();
            renderPreview({`,
`          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            document.querySelectorAll('#spotList > [data-spot-id]').forEach((row) => {
              const isSel = row.getAttribute('data-spot-id') === spotId;
              const card = row.querySelector('.rb-spot-card');
              if (card) card.classList.toggle('is-selected', isSel);
            });
            renderPreview({`,
    'js/app.js#onSelectSpot-inplace-list-sync'
  );
  edits++;

  checkJsSyntax('js/app.js', t);
  saveFile(f, t);
  summary['js/app.js'] = edits;
}

// 5. sw.js -> bump CACHE_NAME v41 -> v42
{
  const f = loadFile('sw.js');
  const t = replaceExact(
    f.text,
    `const CACHE_NAME = 'date-map-shell-v41';`,
    `const CACHE_NAME = 'date-map-shell-v42';`,
    'sw.js#CACHE_NAME'
  );
  checkJsSyntax('sw.js', t);
  saveFile(f, t);
  summary['sw.js'] = 1;
}

// 6. AGENTS.md -> append Batch 7 override clause
{
  const f = loadFile('AGENTS.md');
  const target = `- **iPhone 15 Pro（i15 Pro）**：\`393 × 852\`（DPR \`3\`，iOS Safari Mobile UA，觸控；支援裝置預設時可使用 \`"iPhone 15 Pro"\`）。`;
  const replacement = `${target}

<!-- BATCH-7-HEADER-DOCK-SYNC-POLISH -->
- **Batch 7 修正條款（頂欄階層 ＋ 離散雙態操作列 ＋ 翻頁同幀同步）**：
  - **頂欄微凹冷霧與四鈕激活統一（覆寫 Batch 5.1 頂欄去框條款）**：\`#appHeader\` 四顆觸發鈕（\`#syncStatusPillBtn\`、\`#datePickerDropdownBtn\`、\`#dateHoursStatusBtn\`、\`#roleSwitcherPillBtn\`）與 \`#headerShareBtn\` 常態採低對比微凹冷霧膠囊底（\`rgba(15, 23, 42, 0.055)\` ＋ 細內陰影），\`#headerDateModule\` 外殼透明去分隔線；四顆觸發鈕於 \`aria-expanded="true"\` 時以相同選擇器權重亮起一致白瓷選中框。
  - **恆定珊瑚紅主鈕與離散雙態操作列（覆寫 Batch 5.1 展開白瓷 & Batch 5 連續形變條款）**：\`#mobilePrimaryAddSpotBtn\` 於 \`peek\` / \`half\` / \`full\` 全態維持品牌珊瑚紅實心底＋白字；\`#mobileSheetActionRow\` 移除拖曳期逐幀縮放，改錨定 \`#spotListSection[data-detent]\` 離散雙態（\`peek\` 為 \`54px\` 圓角長方體 \`border-radius: 18px\`，\`half\`/\`full\` 為 \`44px\` 圓扁膠囊 \`999px\`），切換點僅以純 GPU WAAPI 微沉降過渡。
  - **指示器零越界與同幀翻頁**：\`#mobileExpandedTabIndicator\` 採 \`top/bottom: 2px\`、\`width: calc(50% - 3px)\` 與實測 \`travelPx\` 夾限；\`applySwipeProgress()\` 同步驅動分頁軌、滑塊與頁籤 \`is-active\`；\`js/carousel.js\` 於點擊或拖曳過閾值當下即刻同幀觸發 \`onSelectSpot\`，配合 \`playDetailDepthRise\` 零延遲同向短距滑移淡入與原地選中態修補。
  - **巡檢收斂**：清單卡片採 \`.rb-card-head\` + \`.rb-card-title-group\` 防長店名孤字斷行；\`.rb-spot-card.is-selected::before\` 改為左側居中 \`3.5px × 36px\` 圓頭豎條；\`#headerDepthFrost\` 移除 \`backdrop-filter\` 改為無模糊 Z 軸壓暗。`;

  const t = replaceExact(f.text, target, replacement, 'AGENTS.md#batch7');
  saveFile(f, t);
  summary['AGENTS.md'] = 1;
}

console.log(JSON.stringify({ mode: isDryRun ? 'dry-run' : 'applied', summary }));
