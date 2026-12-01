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
  const tmpFile = path.join(os.tmpdir(), `b8_check_${path.basename(relPath)}`);
  fs.writeFileSync(tmpFile, text, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

const summary = {};

// 1. index.html
{
  const f = loadFile('index.html');
  let t = f.text;
  let edits = 0;

  // 1a. Header Row 1: dynamic title IS room trigger, remove #roomCodeDisplay pill, add id="headerLogoBadge"
  t = replaceExact(
    t,
`        <div class="rb-header-logo-badge w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[11px] bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-[var(--shadow-accent)] shrink-0">
          <svg class="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </svg>
        </div>
        <div class="min-w-0 flex-1">
          <!-- 第一行：純文字標題（無底無框不可點）＋ 合併房間與連線玻璃膠囊 #XHFRXD ● ▾ -->
          <div class="rb-header-title-row flex items-center gap-1.5 sm:gap-2 flex-nowrap min-w-0">
            <h1 class="font-bold text-[14.5px] sm:text-lg text-[var(--ink-primary)] tracking-tight leading-tight whitespace-nowrap select-none">約會地圖</h1>
            <button type="button" id="syncStatusPillBtn" onclick="toggleSyncStatusPopover()"
              aria-haspopup="dialog" aria-expanded="false" title="行程櫃與即時連線狀態（點擊展開）"
              class="rb-btn rb-header-glass-chip rb-dropdown-trigger shrink-0">
              <span class="font-mono font-semibold text-[var(--ink-primary)]">#<span id="roomCodeDisplay">------</span></span>
              <span id="syncStatusDot" class="w-2 h-2 rounded-full bg-[var(--status-ok-dot)] animate-pulse shrink-0" aria-hidden="true"></span>
              <span id="syncStatusText" class="sr-only">已同步</span>
              <svg class="rb-caret w-3 h-3 shrink-0 text-[var(--ink-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <span id="headerMemoryBadge" class="rb-memory-badge" aria-label="目前為歷史回憶唯讀檢視模式">回憶檢視</span>
          </div>`,
`        <div id="headerLogoBadge" class="rb-header-logo-badge w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[11px] bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-[var(--shadow-accent)] shrink-0">
          <svg class="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </svg>
        </div>
        <div class="min-w-0 flex-1">
          <!-- 第一行：動態節日／行程標題即房間與連線入口（常態無框純字，點開才亮白瓷底框；房號收於行程櫃彈窗內） -->
          <div class="rb-header-title-row flex items-center gap-1.5 sm:gap-2 flex-nowrap min-w-0">
            <button type="button" id="syncStatusPillBtn" onclick="toggleSyncStatusPopover()"
              aria-haspopup="dialog" aria-expanded="false" title="行程櫃與即時連線狀態（點擊展開）"
              class="rb-btn rb-header-title-trigger rb-dropdown-trigger min-w-0">
              <span id="headerDynamicTitle" class="rb-header-title-text font-bold text-[15px] sm:text-lg text-[var(--ink-primary)] tracking-tight leading-tight truncate">約會地圖</span>
              <span id="syncStatusDot" class="w-2 h-2 rounded-full bg-[var(--status-ok-dot)] animate-pulse shrink-0" aria-hidden="true"></span>
              <span id="syncStatusText" class="sr-only">已同步</span>
              <svg class="rb-caret w-3.5 h-3.5 shrink-0 text-[var(--ink-secondary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <span id="headerMemoryBadge" class="rb-memory-badge" aria-label="目前為歷史回憶唯讀檢視模式">回憶檢視</span>
          </div>`,
    'index.html#header-title-trigger'
  );
  edits++;

  // 1b. #roleSwitcherPopover borderless material depth + flush nav tray + porcelain slider thumb + remove hint
  t = replaceExact(
    t,
`    <!-- 氣泡 ④：固定雙角色切換與原地改名（操作型：不自動消失；先選中才亮編輯筆） -->
    <div id="roleSwitcherPopover" role="dialog" aria-label="選擇共編角色"
      class="rb-dropdown-panel rb-header-popover p-3.5 space-y-2.5 text-[var(--ink-primary)]">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p id="roleSwitcherHeading" class="text-xs font-bold text-[var(--ink-primary)] tracking-tight">切換共編角色</p>
          <p id="roleOnboardingHint" class="text-[11px] text-[var(--ink-secondary)] mt-0.5 leading-snug">點卡片切換身分，點名字即可直接改名</p>
        </div>
        <button type="button" onclick="closeAllCustomDropdowns()" aria-label="關閉角色切換"
          class="rb-btn rb-ghost-icon-btn w-7 h-7 shrink-0">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
        </button>
      </div>
      <div id="roleCardsGrid" class="rb-role-cards-grid"></div>
      <div class="rb-role-nav-section pt-2.5 mt-1 border-t border-[var(--border-hairline)]">
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <span class="text-[11px] font-bold text-[var(--ink-secondary)]">本機預設導航</span>
          <span id="roleNavStatusHint" class="text-[10px] text-[var(--ink-muted)]">尚未選擇</span>
        </div>
        <div class="rb-role-nav-track lg-trough grid grid-cols-2 gap-1 p-[3px] rounded-[12px]" role="group" aria-label="本機預設導航地圖">
          <button type="button" data-role-nav-provider="google" onclick="setNavProvider('google')" aria-pressed="false"
            class="rb-role-nav-btn rb-btn">
            <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>
            <span>Google 地圖</span>
          </button>
          <button type="button" data-role-nav-provider="apple" onclick="setNavProvider('apple')" aria-pressed="false"
            class="rb-role-nav-btn rb-btn">
            <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
            <span>Apple 地圖</span>
          </button>
        </div>
      </div>
    </div>`,
`    <!-- 氣泡 ④：固定雙角色切換與原地改名（冷霧瓷底襯出浮起純白卡片 ＋ 內凹無分割線導航托盤） -->
    <div id="roleSwitcherPopover" role="dialog" aria-label="選擇共編角色"
      class="rb-dropdown-panel rb-header-popover rb-role-popover-shell text-[var(--ink-primary)]">
      <div class="rb-role-popover-main">
        <div class="flex items-center justify-between gap-2 mb-2.5">
          <p id="roleSwitcherHeading" class="text-xs font-bold text-[var(--ink-primary)] tracking-tight">切換共編角色</p>
          <button type="button" onclick="closeAllCustomDropdowns()" aria-label="關閉角色切換"
            class="rb-btn rb-ghost-icon-btn w-7 h-7 shrink-0">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
          </button>
        </div>
        <div id="roleCardsGrid" class="rb-role-cards-grid"></div>
      </div>
      <div class="rb-role-nav-tray">
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <span class="text-[11px] font-bold text-[var(--ink-secondary)]">本機預設導航</span>
          <span id="roleNavStatusHint" class="text-[10px] text-[var(--ink-muted)]">尚未選擇</span>
        </div>
        <div id="roleNavTrack" class="rb-role-nav-track lg-trough grid grid-cols-2 gap-1 p-[3px] rounded-[12px]" role="group" aria-label="本機預設導航地圖">
          <div id="roleNavSliderThumb" class="rb-role-nav-thumb" aria-hidden="true"></div>
          <button type="button" data-role-nav-provider="google" onclick="setNavProvider('google', { silent: true })" aria-pressed="false"
            class="rb-role-nav-btn rb-btn">
            <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>
            <span>Google 地圖</span>
          </button>
          <button type="button" data-role-nav-provider="apple" onclick="setNavProvider('apple', { silent: true })" aria-pressed="false"
            class="rb-role-nav-btn rb-btn">
            <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
            <span>Apple 地圖</span>
          </button>
        </div>
      </div>
    </div>`,
    'index.html#roleSwitcherPopover'
  );
  edits++;

  // 1c. Mobile sheet default title subtraction
  t = replaceExact(
    t,
`                  <span id="mobileSheetSummaryText" class="font-bold text-[14px] leading-tight text-[var(--ink-l1)] tracking-[-0.02em] truncate">約會行程・0 個地點</span>`,
`                  <span id="mobileSheetSummaryText" class="font-bold text-[14px] leading-tight text-[var(--ink-l1)] tracking-[-0.02em] truncate">0 個地點</span>`,
    'index.html#mobileSheetSummaryText'
  );
  edits++;

  saveFile(f, t);
  summary['index.html'] = edits;
}

// 2. css/components.css
{
  const f = loadFile('css/components.css');
  let t = f.text;
  let edits = 0;

  // Append Batch 8 CSS section (cleanly overriding Batch 7 where specified, all :hover inside @media (hover: hover) and (pointer: fine))
  const batch8Css = `

/* === BATCH-8-HEADER-BATON-MOMENTUM-EYEBROW === */

/* A. 頂欄兩層重構：動態標題兼房間入口（常態無框純字）＋ 雙段連體膠囊 ＋ 節日愛心微韻 */
#appHeader #syncStatusPillBtn {
  background: transparent !important;
  border: 1px solid transparent !important;
  box-shadow: none !important;
  border-radius: 10px !important;
  height: auto !important;
  min-height: 24px !important;
  padding: 2px 6px 2px 2px !important;
  margin-left: -2px;
  opacity: 1 !important;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  font-size: inherit !important;
}
#appHeader #syncStatusPillBtn[aria-expanded="true"] {
  background: rgba(255, 255, 255, 0.94) !important;
  border-color: rgba(255, 255, 255, 0.98) !important;
  box-shadow:
    inset 0 1px 0 #FFFFFF,
    0 2px 8px -2px rgba(15, 23, 42, 0.14),
    0 0 0 0.5px rgba(15, 23, 42, 0.08) !important;
  padding: 2px 8px 2px 7px !important;
}
body.is-memory-mode #appHeader #syncStatusPillBtn {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
body.is-memory-mode #appHeader #syncStatusPillBtn[aria-expanded="true"] {
  background: rgba(255, 253, 249, 0.95) !important;
  border-color: rgba(255, 253, 249, 0.98) !important;
}
@media (hover: hover) and (pointer: fine) {
  #appHeader #syncStatusPillBtn:hover:not([aria-expanded="true"]) {
    background: rgba(255, 255, 255, 0.42) !important;
  }
}
#headerDynamicTitle {
  display: inline-block;
  will-change: transform, opacity;
}
#headerLogoBadge {
  transition: background 320ms ease, box-shadow 320ms ease;
}
#headerLogoBadge[data-holiday-theme="valentine"] {
  background: linear-gradient(145deg, #D95B72, #B83D56) !important;
  box-shadow: 0 4px 12px -2px rgba(184, 61, 86, 0.34) !important;
}
#headerLogoBadge[data-holiday-theme="white-day"] {
  background: linear-gradient(145deg, #C98A9C, #A96B7E) !important;
  box-shadow: 0 4px 12px -2px rgba(169, 107, 126, 0.30) !important;
}
#headerLogoBadge[data-holiday-theme="qixi"] {
  background: linear-gradient(145deg, #6E6AA8, #524E8C) !important;
  box-shadow: 0 4px 12px -2px rgba(82, 78, 140, 0.32) !important;
}
#headerLogoBadge[data-holiday-theme="christmas"] {
  background: linear-gradient(145deg, #4B7A67, #355D4D) !important;
  box-shadow: 0 4px 12px -2px rgba(53, 93, 77, 0.32) !important;
}
#headerLogoBadge[data-holiday-theme="nye"] {
  background: linear-gradient(145deg, #525E7C, #3A445E) !important;
  box-shadow: 0 4px 12px -2px rgba(58, 68, 94, 0.32) !important;
}
#headerLogoBadge[data-holiday-theme="newyear"] {
  background: linear-gradient(145deg, #D06354, #B2493C) !important;
  box-shadow: 0 4px 12px -2px rgba(178, 73, 60, 0.32) !important;
}
#headerLogoBadge[data-holiday-theme="lunar-ny"] {
  background: linear-gradient(145deg, #C95454, #A63B3B) !important;
  box-shadow: 0 4px 12px -2px rgba(166, 59, 59, 0.34) !important;
}
#headerLogoBadge[data-holiday-theme="dragonboat"] {
  background: linear-gradient(145deg, #4B8576, #36685C) !important;
  box-shadow: 0 4px 12px -2px rgba(54, 104, 92, 0.30) !important;
}
#headerLogoBadge[data-holiday-theme="midautumn"] {
  background: linear-gradient(145deg, #C48948, #A46D32) !important;
  box-shadow: 0 4px 12px -2px rgba(164, 109, 50, 0.32) !important;
}
body.is-memory-mode #headerLogoBadge {
  background: linear-gradient(145deg, #C98A42, #A86D2A) !important;
  box-shadow: 0 4px 12px -2px rgba(168, 109, 42, 0.32) !important;
}

/* 第二行「日期 ＋ 營業狀態」微凹冷霧雙段連體膠囊 */
#headerDateModule {
  display: inline-flex !important;
  align-items: center !important;
  padding: 2px !important;
  gap: 0 !important;
  border-radius: 999px !important;
  background: rgba(15, 23, 42, 0.055) !important;
  border: 1px solid rgba(15, 23, 42, 0.075) !important;
  box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.06), inset 0 -0.5px 0 rgba(255, 255, 255, 0.65) !important;
}
#headerDateModule .rb-date-pill-sep {
  display: inline-block !important;
  width: 1px !important;
  height: 11px !important;
  margin: 0 2px !important;
  background: rgba(15, 23, 42, 0.13) !important;
  flex-shrink: 0;
}
#appHeader #datePickerDropdownBtn,
#appHeader #dateHoursStatusBtn {
  background: transparent !important;
  border: 1px solid transparent !important;
  box-shadow: none !important;
  border-radius: 999px !important;
  padding: 0 7px !important;
}
#appHeader #datePickerDropdownBtn[aria-expanded="true"],
#appHeader #dateHoursStatusBtn[aria-expanded="true"] {
  background: rgba(255, 255, 255, 0.94) !important;
  border-color: rgba(255, 255, 255, 0.98) !important;
  box-shadow:
    inset 0 1px 0 #FFFFFF,
    0 2px 8px -2px rgba(15, 23, 42, 0.14),
    0 0 0 0.5px rgba(15, 23, 42, 0.08) !important;
}
body.is-memory-mode #headerDateModule {
  background: rgba(120, 82, 40, 0.075) !important;
  border-color: rgba(120, 82, 40, 0.10) !important;
}
body.is-memory-mode #appHeader #datePickerDropdownBtn,
body.is-memory-mode #appHeader #dateHoursStatusBtn {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
body.is-memory-mode #appHeader #datePickerDropdownBtn[aria-expanded="true"],
body.is-memory-mode #appHeader #dateHoursStatusBtn[aria-expanded="true"] {
  background: rgba(255, 253, 249, 0.95) !important;
  border-color: rgba(255, 253, 249, 0.98) !important;
}
@media (hover: hover) and (pointer: fine) {
  #appHeader #datePickerDropdownBtn:hover:not([aria-expanded="true"]),
  #appHeader #dateHoursStatusBtn:hover:not([aria-expanded="true"]) {
    background: rgba(255, 255, 255, 0.45) !important;
  }
}

/* B. 抽屜操作列單軌三鍵空間交棒（純 GPU clip-path ＋ transform，可中斷無縫倒流） */
@media (max-width: 767px) {
  #mobileSheetActionRow.is-dock-morphing {
    position: relative !important;
    display: block !important;
    height: 54px !important;
    min-height: 54px !important;
    width: 100% !important;
    filter: drop-shadow(0 6px 12px rgba(15, 23, 42, 0.14));
  }
  #mobileSheetActionRow.is-dock-morphing > button.rb-action-pill {
    position: absolute !important;
    top: 0 !important;
    height: 54px !important;
    min-height: 54px !important;
    padding: 0 !important;
    gap: 0 !important;
    justify-content: flex-start !important;
    align-items: center !important;
    border-radius: 0 !important;
    border-color: transparent !important;
    box-shadow: none !important;
    transition: none !important;
    overflow: hidden !important;
    will-change: transform, clip-path;
  }
  #mobileSheetActionRow.is-dock-morphing #mobilePrimaryAddSpotBtn {
    left: 0 !important;
    width: var(--dock-w0, 164px) !important;
    min-width: var(--dock-w0, 164px) !important;
    background: var(--lg-gem-bg) !important;
    color: #FFFFFF !important;
  }
  #mobileSheetActionRow.is-dock-morphing #mobileOptimizeRouteBtn {
    left: 0 !important;
    width: var(--dock-w1, 136px) !important;
    min-width: var(--dock-w1, 136px) !important;
    background: var(--lg-light-primary-bg) !important;
    color: #0F172A !important;
  }
  #mobileSheetActionRow.is-dock-morphing #mobilePrimaryNavBtn {
    right: 0 !important;
    left: auto !important;
    width: var(--dock-w2, 236px) !important;
    min-width: var(--dock-w2, 236px) !important;
    background: var(--lg-dark-bg) !important;
    color: #F8FAFC !important;
  }
  #mobileSheetActionRow.is-dock-morphing .morph-label {
    display: inline-block !important;
    max-width: none !important;
    white-space: nowrap !important;
    transition: none !important;
    will-change: transform, opacity;
  }
  #mobileSheetActionRow.is-dock-morphing > button svg {
    flex-shrink: 0;
    transition: none !important;
    will-change: transform;
  }
}

/* C. 切換共編角色彈窗：冷霧瓷底 ＋ 浮起純白卡片 ＋ 無分割線內凹導航托盤 ＋ 白瓷滑塊 */
#headerPopoverPortal #roleSwitcherPopover.rb-role-popover-shell {
  background: rgba(240, 245, 251, 0.96) !important;
  padding: 0 !important;
  overflow: hidden !important;
}
body.is-memory-mode #headerPopoverPortal #roleSwitcherPopover.rb-role-popover-shell {
  background: rgba(248, 243, 235, 0.96) !important;
}
.rb-role-popover-main {
  padding: 14px 14px 12px;
}
#roleCardsGrid .rb-role-card {
  background: #FFFFFF !important;
  border: 1px solid rgba(15, 23, 42, 0.065) !important;
  box-shadow: 0 4px 14px -4px rgba(15, 23, 42, 0.10), 0 1px 2px rgba(15, 23, 42, 0.05) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
#roleCardsGrid .rb-role-card.is-selected[data-role-id="p1"] {
  border-color: rgba(224, 72, 88, 0.42) !important;
  box-shadow: 0 0 0 3px rgba(224, 72, 88, 0.12), 0 8px 20px -6px rgba(224, 72, 88, 0.18) !important;
}
#roleCardsGrid .rb-role-card.is-selected[data-role-id="p2"] {
  border-color: rgba(79, 108, 224, 0.42) !important;
  box-shadow: 0 0 0 3px rgba(79, 108, 224, 0.12), 0 8px 20px -6px rgba(79, 108, 224, 0.18) !important;
}
.rb-role-nav-tray {
  padding: 11px 14px 14px;
  background: rgba(15, 23, 42, 0.045);
  box-shadow: inset 0 1.5px 3px rgba(15, 23, 42, 0.05);
  border: none !important;
}
.rb-role-nav-track {
  position: relative;
  isolation: isolate;
  overflow: hidden;
}
.rb-role-nav-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc(50% - 3px);
  border-radius: 9px;
  background: #FFFFFF;
  border: 1px solid rgba(255, 255, 255, 0.96);
  box-shadow: inset 0 1px 0 #FFFFFF, 0 2px 6px rgba(15, 23, 42, 0.10);
  pointer-events: none;
  z-index: 1;
  opacity: 0;
  transform: translate3d(0, 0, 0);
  will-change: transform, opacity;
  transition: opacity 160ms ease;
}
.rb-role-nav-thumb.is-visible {
  opacity: 1;
}
.rb-role-nav-btn {
  position: relative;
  z-index: 2;
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  transition: color 180ms ease;
}
.rb-role-nav-btn.is-active {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  color: var(--ink-l1) !important;
  font-weight: 700;
}

/* E. 清單卡片方向 A 眉標重排（頂部 #n ＋ 類型固定眉標，店名獨享整行） */
.rb-card-title-stack {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.rb-card-eyebrow {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: nowrap;
}
.rb-card-title-stack .rb-card-title {
  display: block;
  width: 100%;
  min-width: 0;
  overflow-wrap: break-word;
  word-break: normal;
  text-wrap: pretty;
}
#spotList.rb-sort-mode [data-spot-section="included"] .rb-card-title-stack {
  flex-direction: row !important;
  align-items: center !important;
  gap: 6px !important;
}
#spotList.rb-sort-mode [data-spot-section="included"] .rb-card-eyebrow {
  flex-shrink: 0;
}
#spotList.rb-sort-mode [data-spot-section="included"] .rb-card-title-stack .rb-card-title {
  margin-top: 0 !important;
  flex: 1 1 0%;
  min-width: 0;
}`;

  t = replaceExact(
    t,
`.rb-card-head > .rb-card-cat-chip {
  flex: 0 0 auto;
  align-self: center;
}`,
`.rb-card-head > .rb-card-cat-chip {
  flex: 0 0 auto;
  align-self: center;
}${batch8Css}`,
    'css/components.css#append-batch8'
  );
  edits++;

  saveFile(f, t);
  summary['css/components.css'] = edits;
}

// 3. js/app.js
{
  const f = loadFile('js/app.js');
  let t = f.text;
  let edits = 0;

  // 3a. Extract detectTripCityName, lunar/holiday header title resolver, and subtract prefix in updateMobileSheetSummary
  t = replaceExact(
    t,
`function updateMobileSheetSummary() {
  const spots = Array.isArray(state.spots) ? state.spots : [];
  const ordered = getOrderedSpots();
  const includedSpots = ordered.filter(s => s && s.checked);
  const includedCount = includedSpots.length;
  const totalCount = spots.length;

  const badgeEl = document.getElementById('mobileSpotCountBadge');
  if (badgeEl) badgeEl.textContent = String(totalCount);

  const tabCountEl = document.getElementById('mobileTabSpotCount');
  if (tabCountEl) tabCountEl.textContent = String(totalCount);

  const navBtn = document.getElementById('mobilePrimaryNavBtn');
  if (navBtn) navBtn.disabled = includedCount === 0;

  const countEl = document.getElementById('mobileSheetSpotCount');
  const summaryEl = document.getElementById('mobileSheetSummaryText');
  const subtextEl = document.getElementById('mobileSheetSubtext');
  if (countEl) countEl.textContent = String(totalCount);

  if (totalCount === 0) {
    if (summaryEl) summaryEl.textContent = '約會行程・0 個地點';
    if (subtextEl) subtextEl.textContent = '貼上 Google 或 Apple 地圖連結，開始規劃第一站';
    return;
  }

  const cityRe = /(臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)/;
  const cityFreq = new Map();
  spots.forEach((s) => {
    const m = String((s && s.address) || '').match(cityRe);
    if (m) {
      const city = m[1].replace(/^臺/, '台');
      cityFreq.set(city, (cityFreq.get(city) || 0) + 1);
    }
  });
  let topCity = '';
  let topCount = 0;
  cityFreq.forEach((c, name) => {
    if (c > topCount) {
      topCount = c;
      topCity = name;
    }
  });

  if (summaryEl) {
    summaryEl.textContent = topCity
      ? \`\${topCity}約會・\${totalCount} 個地點\`
      : \`約會行程・\${totalCount} 個地點\`;
  }
  if (subtextEl) {
    // 起終點各自短名清洗並限制字數（各 max 9 字），確保任何長店名下都能同時看清起點與終點
    const capName = (raw) => {
      const short = String(raw || '').split(/\\s+[-–—]\\s*|\\s*[-–—]\\s+|[｜|（(]/)[0].trim() || String(raw || '').trim();
      const chars = Array.from(short || '未命名地點');
      return chars.length > 9 ? \`\${chars.slice(0, 9).join('')}…\` : chars.join('');
    };
    const listForSub = includedCount > 0 ? includedSpots : ordered;
    const firstName = capName(listForSub[0] && listForSub[0].name);
    if (listForSub.length === 1) {
      subtextEl.textContent = includedCount > 0
        ? \`#1 \${firstName} · 往上一拉查看路線\`
        : \`候選 1 個地點 · \${firstName}\`;
    } else {
      const lastName = capName(listForSub[listForSub.length - 1] && listForSub[listForSub.length - 1].name);
      subtextEl.textContent = includedCount > 0
        ? \`#1 \${firstName} → #\${includedCount} \${lastName}\`
        : \`候選 \${listForSub.length} 個地點 · \${firstName}\`;
    }
  }
}`,
`function detectTripCityName(spots) {
  const cityRe = /(臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)/;
  const cityFreq = new Map();
  (Array.isArray(spots) ? spots : []).forEach((s) => {
    const m = String((s && s.address) || '').match(cityRe);
    if (m) {
      const city = m[1].replace(/^臺/, '台');
      cityFreq.set(city, (cityFreq.get(city) || 0) + 1);
    }
  });
  let topCity = '';
  let topCount = 0;
  cityFreq.forEach((c, name) => {
    if (c > topCount) {
      topCount = c;
      topCity = name;
    }
  });
  return topCity;
}

// 零依賴原生 Intl 農曆判別 ＋ 跨瀏覽器常見年份容錯表
const LUNAR_FALLBACK_TABLE = {
  '2025-01-28': [12, 29], '2025-01-29': [1, 1], '2025-01-30': [1, 2], '2025-01-31': [1, 3],
  '2025-05-31': [5, 5], '2025-08-29': [7, 7], '2025-10-06': [8, 15],
  '2026-02-16': [12, 29], '2026-02-17': [1, 1], '2026-02-18': [1, 2], '2026-02-19': [1, 3],
  '2026-06-19': [5, 5], '2026-08-19': [7, 7], '2026-09-25': [8, 15],
  '2027-02-05': [12, 29], '2027-02-06': [1, 1], '2027-02-07': [1, 2], '2027-02-08': [1, 3],
  '2027-06-09': [5, 5], '2027-08-08': [7, 7], '2027-09-15': [8, 15],
  '2028-01-25': [12, 29], '2028-01-26': [1, 1], '2028-01-27': [1, 2], '2028-01-28': [1, 3],
  '2028-05-28': [5, 5], '2028-08-26': [7, 7], '2028-10-03': [8, 15],
  '2029-02-12': [12, 29], '2029-02-13': [1, 1], '2029-02-14': [1, 2], '2029-02-15': [1, 3],
  '2029-06-16': [5, 5], '2029-08-16': [7, 7], '2029-09-22': [8, 15]
};

function getLunarMonthDay(dateStr) {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dateStr || '')) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });
    const parts = fmt.formatToParts(new Date(y, m - 1, d, 12, 0, 0));
    const mPart = parts.find(p => p.type === 'month')?.value || '';
    const dPart = parts.find(p => p.type === 'day')?.value || '';
    if (/^\\d+$/.test(mPart) && /^\\d+$/.test(dPart)) {
      return { month: Number(mPart), day: Number(dPart), isLeap: false };
    }
    if (/^\\d+bis$/i.test(mPart)) {
      return { month: parseInt(mPart, 10), day: Number(dPart), isLeap: true };
    }
  } catch (_) {}
  const fb = LUNAR_FALLBACK_TABLE[dateStr];
  return fb ? { month: fb[0], day: fb[1], isLeap: false } : null;
}

function isLunarNewYearEve(dateStr, lunar) {
  if (!lunar || lunar.isLeap || lunar.month !== 12 || (lunar.day !== 29 && lunar.day !== 30)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1, 12, 0, 0);
  const nextStr = \`\${next.getFullYear()}-\${String(next.getMonth() + 1).padStart(2, '0')}-\${String(next.getDate()).padStart(2, '0')}\`;
  const nextLunar = getLunarMonthDay(nextStr);
  return Boolean(nextLunar && !nextLunar.isLeap && nextLunar.month === 1 && nextLunar.day === 1);
}

function resolveHolidayForDate(dateStr) {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dateStr || '')) return null;
  const mmdd = dateStr.slice(5);
  const lunar = getLunarMonthDay(dateStr);

  // 第一階：浪漫核心節日
  if (mmdd === '02-14') return { title: '情人節約會', theme: 'valentine', tier: 1 };
  if (mmdd === '03-14') return { title: '白色情人節約會', theme: 'white-day', tier: 1 };
  if (lunar && !lunar.isLeap && lunar.month === 7 && lunar.day === 7) return { title: '七夕約會', theme: 'qixi', tier: 1 };
  if (mmdd === '12-24' || mmdd === '12-25') return { title: '聖誕約會', theme: 'christmas', tier: 1 };
  if (mmdd === '12-31') return { title: '跨年約會', theme: 'nye', tier: 1 };

  // 第二階：一般國定與傳統節慶
  if (mmdd === '01-01') return { title: '新年約會', theme: 'newyear', tier: 2 };
  if (isLunarNewYearEve(dateStr, lunar) || (lunar && !lunar.isLeap && lunar.month === 1 && lunar.day >= 1 && lunar.day <= 3)) {
    return { title: '春節約會', theme: 'lunar-ny', tier: 2 };
  }
  if (lunar && !lunar.isLeap && lunar.month === 5 && lunar.day === 5) return { title: '端午約會', theme: 'dragonboat', tier: 2 };
  if (lunar && !lunar.isLeap && lunar.month === 8 && lunar.day === 15) return { title: '中秋約會', theme: 'midautumn', tier: 2 };

  return null;
}

function updateDynamicHeaderTitle(animateChange) {
  const titleEl = document.getElementById('headerDynamicTitle');
  const badgeEl = document.getElementById('headerLogoBadge');
  const spots = Array.isArray(state.spots) ? state.spots : [];
  const holiday = resolveHolidayForDate(state.plannedDate);

  let nextTitle = '約會地圖';
  let nextTheme = '';
  if (holiday) {
    nextTitle = holiday.title;
    nextTheme = holiday.theme;
  } else {
    const customName = String(state.roomName || '').trim();
    const topCity = detectTripCityName(spots);
    if (customName) {
      nextTitle = customName;
    } else if (topCity) {
      nextTitle = \`\${topCity}約會\`;
    } else if (spots.length > 0) {
      nextTitle = '約會行程';
    }
  }

  if (badgeEl) {
    if (nextTheme) badgeEl.setAttribute('data-holiday-theme', nextTheme);
    else badgeEl.removeAttribute('data-holiday-theme');
  }

  if (titleEl) {
    const prevTitle = titleEl.textContent;
    if (prevTitle !== nextTitle) {
      titleEl.textContent = nextTitle;
      if (animateChange && typeof titleEl.animate === 'function' && !prefersReducedMotion()) {
        titleEl.getAnimations().forEach(a => a.cancel());
        titleEl.animate(
          [
            { transform: 'translate3d(0, 7px, 0)', opacity: 0 },
            { transform: 'translate3d(0, 0, 0)', opacity: 1 }
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
    }
  }
}

function updateMobileSheetSummary() {
  const spots = Array.isArray(state.spots) ? state.spots : [];
  const ordered = getOrderedSpots();
  const includedSpots = ordered.filter(s => s && s.checked);
  const includedCount = includedSpots.length;
  const totalCount = spots.length;

  const badgeEl = document.getElementById('mobileSpotCountBadge');
  if (badgeEl) badgeEl.textContent = String(totalCount);

  const tabCountEl = document.getElementById('mobileTabSpotCount');
  if (tabCountEl) tabCountEl.textContent = String(totalCount);

  const navBtn = document.getElementById('mobilePrimaryNavBtn');
  if (navBtn) navBtn.disabled = includedCount === 0;

  const countEl = document.getElementById('mobileSheetSpotCount');
  const summaryEl = document.getElementById('mobileSheetSummaryText');
  const subtextEl = document.getElementById('mobileSheetSubtext');
  if (countEl) countEl.textContent = String(totalCount);

  if (summaryEl) {
    summaryEl.textContent = \`\${totalCount} 個地點\`;
  }
  updateDynamicHeaderTitle(false);

  if (totalCount === 0) {
    if (subtextEl) subtextEl.textContent = '貼上 Google 或 Apple 地圖連結，開始規劃第一站';
    return;
  }

  if (subtextEl) {
    // 起終點各自短名清洗並限制字數（各 max 9 字），確保任何長店名下都能同時看清起點與終點
    const capName = (raw) => {
      const short = String(raw || '').split(/\\s+[-–—]\\s*|\\s*[-–—]\\s+|[｜|（(]/)[0].trim() || String(raw || '').trim();
      const chars = Array.from(short || '未命名地點');
      return chars.length > 9 ? \`\${chars.slice(0, 9).join('')}…\` : chars.join('');
    };
    const listForSub = includedCount > 0 ? includedSpots : ordered;
    const firstName = capName(listForSub[0] && listForSub[0].name);
    if (listForSub.length === 1) {
      subtextEl.textContent = includedCount > 0
        ? \`#1 \${firstName} · 往上一拉查看路線\`
        : \`候選 1 個地點 · \${firstName}\`;
    } else {
      const lastName = capName(listForSub[listForSub.length - 1] && listForSub[listForSub.length - 1].name);
      subtextEl.textContent = includedCount > 0
        ? \`#1 \${firstName} → #\${includedCount} \${lastName}\`
        : \`候選 \${listForSub.length} 個地點 · \${firstName}\`;
    }
  }
}`,
    'js/app.js#dynamic-title-and-sheet-summary'
  );
  edits++;

  // 3b. Trigger header title transition & hours label directional update inside setPlannedDate
  t = replaceExact(
    t,
`      renderAll();
      if (dir !== 0) {
        playDirectionalOrderAnim(document.getElementById('datePickerDisplayLabel'), dir);
        playDirectionalOrderAnim(document.getElementById('plannedWeekdayBadge'), dir);
      }`,
`      renderAll();
      updateDynamicHeaderTitle(true);
      if (dir !== 0) {
        playDirectionalOrderAnim(document.getElementById('datePickerDisplayLabel'), dir);
        playDirectionalOrderAnim(document.getElementById('plannedWeekdayBadge'), dir);
        playDirectionalOrderAnim(document.getElementById('dateHoursStatusShortLabel'), dir);
      }`,
    'js/app.js#setPlannedDate-header-anim'
  );
  edits++;

  // 3c. Ensure midday-break warning turns dateHoursStatusDot amber in header right segment
  t = replaceExact(
    t,
`        } else if (checkedSpots.length > 0 && withHoursCount === checkedSpots.length) {
          const hasBreak = middayBreakSpots.length > 0;
          dotCls = 'w-2 h-2 rounded-full bg-[var(--status-ok)] ring-4 ring-[var(--status-ok-bg)] shrink-0';`,
`        } else if (checkedSpots.length > 0 && withHoursCount === checkedSpots.length) {
          const hasBreak = middayBreakSpots.length > 0;
          dotCls = hasBreak
            ? 'w-2 h-2 rounded-full bg-[var(--status-warn-dot)] ring-4 ring-amber-100 shrink-0'
            : 'w-2 h-2 rounded-full bg-[var(--status-ok)] ring-4 ring-[var(--status-ok-bg)] shrink-0';`,
    'js/app.js#midday-break-amber-dot'
  );
  edits++;

  // 3d. roleSwitcherPopover porcelain slider spring + instant detail primary nav sync + silence nav toast
  t = replaceExact(
    t,
`    function setNavProvider(provider, options) {
      if (provider !== 'google' && provider !== 'apple') return;
      const opts = options || {};
      const wasChosen = hasChosenNavProvider();
      const changed = !wasChosen || localNavProvider !== provider;
      localNavProvider = provider;
      safeSetStorage(NAV_PROVIDER_STORAGE_KEY, provider);
      syncNavProviderUI();
      syncDetailPrimaryMapLink(state.spots.find(s => s.id === state.selectedId), provider);
      if (changed) {
        triggerHaptic('tick');
        if (!opts.silent) {
          showStatusPill(
            provider === 'apple' ? '預設導航：Apple 地圖' : '預設導航：Google 地圖',
            1500,
            'neutral'
          );
        }
      }
    }

    function syncNavProviderUI() {`,
`    const roleNavSpring = createSpringDriver({
      stiffness: SNAPPY_SPRING.stiffness,
      damping: 40,
      mass: 1,
      maxVelocityPxPerSec: 2600,
      settlePosEps: 0.25,
      settleVelEps: 0.5,
      motionToken: 'role-nav-slider'
    });
    let roleNavThumbX = 0;
    let roleNavInitialized = false;

    function syncRoleNavSlider(animate) {
      const track = document.getElementById('roleNavTrack');
      const thumb = document.getElementById('roleNavSliderThumb');
      if (!track || !thumb) return;
      const chosen = hasChosenNavProvider();
      if (!chosen) {
        roleNavSpring.stop();
        thumb.classList.remove('is-visible');
        roleNavInitialized = false;
        return;
      }
      thumb.classList.add('is-visible');
      const isApple = getNavProvider() === 'apple';
      const travel = (track.clientWidth > 0 && thumb.offsetWidth > 0)
        ? Math.max(0, track.clientWidth - thumb.offsetWidth - 6)
        : 0;
      if (travel <= 0) {
        thumb.style.transform = isApple ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
        return;
      }
      const targetX = isApple ? travel : 0;
      if (animate && roleNavInitialized && Math.abs(roleNavThumbX - targetX) > 0.5 && !prefersReducedMotion()) {
        roleNavSpring.start({
          from: roleNavThumbX,
          to: targetX,
          onHighFreq: (x) => {
            roleNavThumbX = x;
            thumb.style.transform = \`translate3d(\${x.toFixed(2)}px, 0, 0)\`;
          },
          onSettle: () => {
            roleNavThumbX = targetX;
            thumb.style.transform = \`translate3d(\${targetX.toFixed(2)}px, 0, 0)\`;
          }
        });
      } else {
        roleNavSpring.stop();
        roleNavThumbX = targetX;
        thumb.style.transform = \`translate3d(\${targetX.toFixed(2)}px, 0, 0)\`;
      }
      roleNavInitialized = true;
    }

    function setNavProvider(provider, options) {
      if (provider !== 'google' && provider !== 'apple') return;
      const opts = options || {};
      const wasChosen = hasChosenNavProvider();
      const changed = !wasChosen || localNavProvider !== provider;
      localNavProvider = provider;
      safeSetStorage(NAV_PROVIDER_STORAGE_KEY, provider);
      syncNavProviderUI();
      syncRoleNavSlider(true);
      const activeSpot = state.spots.find(s => s.id === state.selectedId) || state.spots[0] || null;
      syncDetailPrimaryMapLink(activeSpot, provider);
      if (changed) {
        triggerHaptic('tick');
        if (!opts.silent) {
          showStatusPill(
            provider === 'apple' ? '預設導航：Apple 地圖' : '預設導航：Google 地圖',
            1500,
            'neutral'
          );
        }
      }
    }

    function syncNavProviderUI() {`,
    'js/app.js#role-nav-slider-and-sync'
  );
  edits++;

  t = replaceExact(
    t,
`      if (dockLbl) {
        dockLbl.textContent = chosen
          ? (isApple ? 'Apple 導航' : 'Google 導航')
          : '開始導航';
      }
    }`,
`      if (dockLbl) {
        dockLbl.textContent = chosen
          ? (isApple ? 'Apple 導航' : 'Google 導航')
          : '開始導航';
      }
      syncRoleNavSlider(false);
    }`,
    'js/app.js#syncNavProviderUI-call-slider'
  );
  edits++;

  // Remove #roleOnboardingHint copy updates + syncRoleNavSlider on popover open
  t = replaceExact(
    t,
`    function renderRoleSwitcherPopover(isOnboarding) {
      const grid = document.getElementById('roleCardsGrid');
      const heading = document.getElementById('roleSwitcherHeading');
      const hint = document.getElementById('roleOnboardingHint');
      if (!grid) return;

      if (heading) {
        heading.textContent = isOnboarding ? '選擇你的角色開始共編' : '切換共編角色';
      }
      if (hint) {
        hint.textContent = isOnboarding
          ? '點選角色卡片切換身分，點擊名字即可直接改名'
          : '點卡片切換身分，點名字即可直接改名';
      }`,
`    function renderRoleSwitcherPopover(isOnboarding) {
      const grid = document.getElementById('roleCardsGrid');
      const heading = document.getElementById('roleSwitcherHeading');
      if (!grid) return;

      if (heading) {
        heading.textContent = isOnboarding ? '選擇你的角色開始共編' : '切換共編角色';
      }`,
    'js/app.js#remove-role-onboarding-hint'
  );
  edits++;

  t = replaceExact(
    t,
`    function openRoleSwitcherPopover(isOnboarding) {
      editingRoleId = null;
      renderRoleSwitcherPopover(Boolean(isOnboarding));
      openCustomDropdown('roleSwitcher');
    }

    function toggleRoleSwitcherPopover() {
      const menu = document.getElementById('roleSwitcherPopover');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        editingRoleId = null;
        renderRoleSwitcherPopover(false);
      } else {
        editingRoleId = null;
      }
      toggleCustomDropdown('roleSwitcher');
    }`,
`    function openRoleSwitcherPopover(isOnboarding) {
      editingRoleId = null;
      renderRoleSwitcherPopover(Boolean(isOnboarding));
      openCustomDropdown('roleSwitcher');
      requestAnimationFrame(() => syncRoleNavSlider(false));
    }

    function toggleRoleSwitcherPopover() {
      const menu = document.getElementById('roleSwitcherPopover');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        editingRoleId = null;
        renderRoleSwitcherPopover(false);
      } else {
        editingRoleId = null;
      }
      toggleCustomDropdown('roleSwitcher');
      if (willOpen) requestAnimationFrame(() => syncRoleNavSlider(false));
    }`,
    'js/app.js#sync-slider-on-popover-open'
  );
  edits++;

  // 3e. Direction A Eyebrow Card Layout in renderSpotList
  t = replaceExact(
    t,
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
`                  <div class="rb-card-title-stack">
                    <div class="rb-card-eyebrow">
                      <span data-spot-order-badge class="inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none \${
                        isIncluded || isSelected
                          ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
                      }">\${isIncluded ? \`#\${curIncIdx + 1}\` : '候選'}</span>
                      <span class="rb-card-fold-hide rb-card-cat-chip px-2 py-0.5 text-[10.5px] font-semibold shrink-0 leading-tight">
                        \${escapeHtml(cleanCategoryText)}
                      </span>
                    </div>
                    <h3 class="rb-card-title mt-1.5 text-[15.5px]" title="\${escapeHtml(spot.name)}">
                      \${escapeHtml(smartShortSpotName(spot.name))}
                    </h3>
                  </div>`,
    'js/app.js#direction-a-eyebrow-card'
  );
  edits++;

  // 3f. Speed-coupled playDetailDepthRise & onSelectSpot forwarding
  t = replaceExact(
    t,
`    function playDetailDepthRise(dir, onMidSwap) {
      const animBody = document.getElementById('previewDetailAnimBody');`,
`    function playDetailDepthRise(dir, onMidSwap, speedFactor) {
      const animBody = document.getElementById('previewDetailAnimBody');
      const sf = Math.max(0, Math.min(1, Number(speedFactor) || 0));`,
    'js/app.js#playDetailDepthRise-sig'
  );
  edits++;

  t = replaceExact(
    t,
`          animBody.animate(
            [
              { transform: \`translate3d(\${sign * 18}px, 0, 0)\`, opacity: 0.18 },
              { transform: 'translate3d(0, 0, 0)', opacity: 1 }
            ],
            { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );`,
`          const dur = Math.round(240 - 95 * sf);
          const dist = Math.round(18 + 6 * sf);
          animBody.animate(
            [
              { transform: \`translate3d(\${sign * dist}px, 0, 0)\`, opacity: 0.18 },
              { transform: 'translate3d(0, 0, 0)', opacity: 1 }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );`,
    'js/app.js#playDetailDepthRise-speed'
  );
  edits++;

  t = replaceExact(
    t,
`      if (shouldAnimateSwap) {
        playDetailDepthRise(opts.slideDirection || 1, commitPreviewDom);
      }`,
`      if (shouldAnimateSwap) {
        playDetailDepthRise(opts.slideDirection || 1, commitPreviewDom, opts.speedFactor);
      }`,
    'js/app.js#renderPreview-speedFactor'
  );
  edits++;

  t = replaceExact(
    t,
`        onSelectSpot(spotId, slideDirection) {
          if (!spotId || !state.spots.some(s => s.id === spotId)) return;
          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            document.querySelectorAll('#spotList > [data-spot-id]').forEach((row) => {
              const isSel = row.getAttribute('data-spot-id') === spotId;
              const card = row.querySelector('.rb-spot-card');
              if (card) card.classList.toggle('is-selected', isSel);
            });
            renderPreview({
              skipCarouselSync: true,
              animateContent: true,
              slideDirection: slideDirection || 1
            });
          }`,
`        onSelectSpot(spotId, slideDirection, speedFactor) {
          if (!spotId || !state.spots.some(s => s.id === spotId)) return;
          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            document.querySelectorAll('#spotList > [data-spot-id]').forEach((row) => {
              const isSel = row.getAttribute('data-spot-id') === spotId;
              const card = row.querySelector('.rb-spot-card');
              if (card) card.classList.toggle('is-selected', isSel);
            });
            renderPreview({
              skipCarouselSync: true,
              animateContent: true,
              slideDirection: slideDirection || 1,
              speedFactor: Number(speedFactor) || 0
            });
          }`,
    'js/app.js#onSelectSpot-speedFactor'
  );
  edits++;

  checkJsSyntax('js/app.js', t);
  saveFile(f, t);
  summary['js/app.js'] = edits;
}

// 4. js/sheet.js
{
  const f = loadFile('js/sheet.js');
  let t = f.text;
  let edits = 0;

  // 4a. Near-critical damping on SHEET_PHYSICS for clean zero-bounce flick settling
  t = replaceExact(
    t,
`  stiffness: HEAVY_SPRING.stiffness,
  damping: HEAVY_SPRING.damping,
  paneStiffness: SNAPPY_SPRING.stiffness,
  paneDamping: SNAPPY_SPRING.damping,`,
`  stiffness: HEAVY_SPRING.stiffness,
  damping: 29,
  paneStiffness: SNAPPY_SPRING.stiffness,
  paneDamping: 40.5,`,
    'js/sheet.js#near-critical-damping'
  );
  edits++;

  // 4b. Tune paneSpring maxVelocity & add dockSpring + state
  t = replaceExact(
    t,
`  const paneSpring = createSpringDriver({
    stiffness: SHEET_PHYSICS.paneStiffness,
    damping: SHEET_PHYSICS.paneDamping,
    mass: 1,
    maxVelocityPxPerSec: 18,
    settlePosEps: 0.001,
    settleVelEps: 0.01,
    tailDownshiftVelPxPerSec: 0.35,
    motionToken: 'pane-spring'
  });`,
`  const paneSpring = createSpringDriver({
    stiffness: SHEET_PHYSICS.paneStiffness,
    damping: SHEET_PHYSICS.paneDamping,
    mass: 1,
    maxVelocityPxPerSec: 16,
    settlePosEps: 0.001,
    settleVelEps: 0.01,
    tailDownshiftVelPxPerSec: 0.35,
    motionToken: 'pane-spring'
  });

  const dockSpring = createSpringDriver({
    stiffness: 360,
    damping: 37,
    mass: 1,
    maxVelocityPxPerSec: 12,
    settlePosEps: 0.002,
    settleVelEps: 0.01,
    tailDownshiftVelPxPerSec: 0.4,
    motionToken: 'dock-morph'
  });
  let dockMorphT = 0;
  let dockMorphVel = 0;
  let dockMorphGeom = null;`,
    'js/sheet.js#dockSpring'
  );
  edits++;

  // 4c. Replace playActionRowDiscreteTransition with single-track GPU clip-path + transform baton pass
  t = replaceExact(
    t,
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
`  // Batch 8：單軌三鍵純 GPU 空間交棒（clip-path + transform + opacity，支援中途反悔無縫倒流）
  function cleanupDockBatonMorph(actionRow) {
    if (!actionRow) return;
    actionRow.classList.remove('is-dock-morphing');
    ['--dock-w0', '--dock-w1', '--dock-w2'].forEach((k) => actionRow.style.removeProperty(k));
    actionRow.querySelectorAll(':scope > button.rb-action-pill').forEach((btn) => {
      btn.style.transform = '';
      btn.style.clipPath = '';
      const icon = btn.querySelector('svg');
      const lbl = btn.querySelector('.morph-label');
      if (icon) icon.style.transform = '';
      if (lbl) {
        lbl.style.transform = '';
        lbl.style.opacity = '';
      }
    });
    dockMorphGeom = null;
  }

  function renderDockBatonFrame(actionRow, c, g) {
    if (!actionRow || !g) return;
    const sc = smoothstep(c);
    const h = 54 - 10 * c;
    const vClip = (54 - h) * 0.5;
    const rad = 18 + 4 * c;
    const gap = 8;

    const btn0 = g.btn0;
    const btn1 = g.btn1;
    const btn2 = g.btn2;

    if (btn0) {
      const w0 = 54 + (g.w0Exp - 54) * c;
      const rightClip0 = Math.max(0, g.w0Exp - w0);
      btn0.style.clipPath = \`inset(\${vClip.toFixed(2)}px \${rightClip0.toFixed(2)}px \${vClip.toFixed(2)}px 0px round \${rad.toFixed(2)}px)\`;
      const tx0End = Math.max(12, (g.w0Exp - (16 + 6 + g.lbl0W)) * 0.5);
      const tx0 = 19 + (tx0End - 19) * sc;
      if (g.icon0) g.icon0.style.transform = \`translate3d(\${tx0.toFixed(2)}px, 0, 0) scale(\${(1 + 0.1 * (1 - c)).toFixed(4)})\`;
      if (g.lbl0) {
        g.lbl0.style.transform = \`translate3d(\${(tx0 + 6).toFixed(2)}px, 0, 0)\`;
        g.lbl0.style.opacity = clamp01((c - 0.42) / 0.36).toFixed(3);
      }
    }

    if (btn1) {
      const x1Start = 54 + gap;
      const x1End = g.w0Exp + gap;
      const x1 = x1Start + (x1End - x1Start) * c;
      const w1 = 54 + (g.w1Exp - 54) * c;
      const rightClip1 = Math.max(0, g.w1Exp - w1);
      btn1.style.transform = \`translate3d(\${x1.toFixed(2)}px, 0, 0)\`;
      btn1.style.clipPath = \`inset(\${vClip.toFixed(2)}px \${rightClip1.toFixed(2)}px \${vClip.toFixed(2)}px 0px round \${rad.toFixed(2)}px)\`;
      const tx1End = Math.max(12, (g.w1Exp - (16 + 5 + g.lbl1W)) * 0.5);
      const tx1 = 19 + (tx1End - 19) * sc;
      if (g.icon1) g.icon1.style.transform = \`translate3d(\${tx1.toFixed(2)}px, 0, 0) scale(\${(1 + 0.1 * (1 - c)).toFixed(4)})\`;
      if (g.lbl1) {
        g.lbl1.style.transform = \`translate3d(\${(tx1 + 5).toFixed(2)}px, 0, 0)\`;
        g.lbl1.style.opacity = clamp01((c - 0.44) / 0.36).toFixed(3);
      }
    }

    if (btn2) {
      const w2 = g.w2Peek + (44 - g.w2Peek) * c;
      const leftClip2 = Math.max(0, g.w2Peek - w2);
      btn2.style.clipPath = \`inset(\${vClip.toFixed(2)}px 0px \${vClip.toFixed(2)}px \${leftClip2.toFixed(2)}px round \${rad.toFixed(2)}px)\`;
      const tx2Start = Math.max(12, (g.w2Peek - (16 + 7 + g.lbl2W)) * 0.5);
      const tx2End = g.w2Peek - 30;
      const tx2 = tx2Start + (tx2End - tx2Start) * sc;
      if (g.icon2) g.icon2.style.transform = \`translate3d(\${tx2.toFixed(2)}px, 0, 0) scale(\${(1 + 0.08 * (1 - c)).toFixed(4)})\`;
      if (g.lbl2) {
        g.lbl2.style.transform = \`translate3d(\${(tx2 + 7).toFixed(2)}px, 0, 0)\`;
        g.lbl2.style.opacity = clamp01((0.46 - c) / 0.34).toFixed(3);
      }
    }
  }

  function startDockBatonPass(targetPeek, immediate) {
    const n = getNodes();
    const actionRow = n.actionRow;
    if (!actionRow || !isMobileViewport()) return;
    const targetT = targetPeek ? 0 : 1;

    if (immediate || prefersReducedMotion()) {
      dockSpring.stop();
      dockMorphT = targetT;
      dockMorphVel = 0;
      cleanupDockBatonMorph(actionRow);
      return;
    }
    if (Math.abs(dockMorphT - targetT) < 0.002 && !actionRow.classList.contains('is-dock-morphing')) {
      dockMorphT = targetT;
      return;
    }

    if (!dockMorphGeom || !actionRow.classList.contains('is-dock-morphing')) {
      const btn0 = document.getElementById('mobilePrimaryAddSpotBtn');
      const btn1 = document.getElementById('mobileOptimizeRouteBtn');
      const btn2 = document.getElementById('mobilePrimaryNavBtn');
      if (!btn0 || !btn1 || !btn2) return;

      const W = actionRow.clientWidth || Math.max(280, cachedViewportW - 32);
      const gap = 8;
      const avail = Math.max(120, W - 44 - gap * 2);
      const w0Exp = Math.round(avail * (1.2 / 2.2));
      const w1Exp = avail - w0Exp;
      const w2Peek = Math.max(88, W - 54 * 2 - gap * 2);

      const icon0 = btn0.querySelector('svg');
      const icon1 = btn1.querySelector('svg');
      const icon2 = btn2.querySelector('svg');
      const lbl0 = btn0.querySelector('.morph-label');
      const lbl1 = btn1.querySelector('.morph-label');
      const lbl2 = btn2.querySelector('.morph-label');

      const lbl0W = (lbl0 && lbl0.scrollWidth) ? Math.max(48, lbl0.scrollWidth) : 56;
      const lbl1W = (lbl1 && lbl1.scrollWidth) ? Math.max(48, lbl1.scrollWidth) : 56;
      const lbl2W = (lbl2 && lbl2.scrollWidth) ? Math.max(52, lbl2.scrollWidth) : 72;

      dockMorphGeom = {
        btn0, btn1, btn2,
        icon0, icon1, icon2,
        lbl0, lbl1, lbl2,
        lbl0W, lbl1W, lbl2W,
        w0Exp, w1Exp, w2Peek
      };
      actionRow.style.setProperty('--dock-w0', \`\${w0Exp}px\`);
      actionRow.style.setProperty('--dock-w1', \`\${w1Exp}px\`);
      actionRow.style.setProperty('--dock-w2', \`\${w2Peek}px\`);
      actionRow.classList.add('is-dock-morphing');
    }

    renderDockBatonFrame(actionRow, clamp01(dockMorphT), dockMorphGeom);
    dockSpring.start({
      from: dockMorphT,
      to: targetT,
      velocity: dockMorphVel,
      onHighFreq: (tVal, vel) => {
        dockMorphT = tVal;
        dockMorphVel = vel;
        renderDockBatonFrame(actionRow, clamp01(tVal), dockMorphGeom);
      },
      onSettle: () => {
        dockMorphT = targetT;
        dockMorphVel = 0;
        cleanupDockBatonMorph(actionRow);
      }
    });
  }`,
    'js/sheet.js#baton-pass-engine'
  );
  edits++;

  // 4d. High-speed-only stretch in applySwipeProgress (slow drag & click stay strictly unstretched)
  t = replaceExact(
    t,
`    const speedNorm = isMoving ? Math.min(1, Math.abs(Number(velocityPxPerMs) || 0) / 1.25) : 0;`,
`    const absV = Math.abs(Number(velocityPxPerMs) || 0);
    const isSwipeSource = launchProgress === 'sync-touch' || launchProgress === 'fast-flick';
    const speedNorm = (isMoving && isSwipeSource) ? Math.min(1, absV / 1.4) : 0;`,
    'js/sheet.js#swipe-speedNorm'
  );
  edits++;

  t = replaceExact(
    t,
`    if (lens) {
      if (isMoving) {
        const shrinkX = Math.max(0.82, 1 - 0.18 * speedNorm);
        const shrinkY = Math.max(0.88, 1 - 0.12 * speedNorm);
        lens.style.transform = \`scale3d(\${shrinkX.toFixed(4)}, \${shrinkY.toFixed(4)}, 1)\`;
      } else {
        lens.style.transform = 'scale3d(1, 1, 1)';
      }
    }`,
`    if (lens) {
      // 高速橫甩專屬極克制順勢延展動勢（慢拖與單擊保持工整不變形，牆邊歸零不越界）
      if (isMoving && isSwipeSource && absV > 0.72) {
        const flickNorm = clamp01((absV - 0.72) / 1.4);
        const env = Math.sin(clamped * Math.PI);
        const sx = 1 + 0.14 * flickNorm * env;
        const sy = 1 - 0.06 * flickNorm * env;
        lens.style.transform = \`scale3d(\${sx.toFixed(4)}, \${sy.toFixed(4)}, 1)\`;
      } else {
        lens.style.transform = 'scale3d(1, 1, 1)';
      }
    }`,
    'js/sheet.js#high-speed-only-thumb-stretch'
  );
  edits++;

  // 4e. Pass real velocity in setExpandedPane (clicks start at 0, swipes inherit real speed & flick flag)
  t = replaceExact(
    t,
`      applySwipeProgress(targetP, 0, false);
      if (paneChanged && !immediate) {
        playIndicatorMagneticCapture();
      }`,
`      applySwipeProgress(targetP, 0, false);`,
    'js/sheet.js#clean-pane-settle'
  );
  edits++;

  t = replaceExact(
    t,
`      let lastVal = paneProgress;
      let lastNow = performance.now();
      const flightStartTs = lastNow;
      const initialVelPPerSec = typeof opts.velocityPPerSec === 'number'
        ? opts.velocityPPerSec
        : (paneChanged ? (targetP > paneProgress ? 2.8 : -2.8) : 0);

      paneSpring.start({
        from: paneProgress,
        to: targetP,
        velocity: initialVelPPerSec,
        onHighFreq: (pVal) => {
          const now = performance.now();
          const dt = Math.max(4, now - lastNow);
          const instV = ((pVal - lastVal) / dt) * 320;
          const launchP = opts.fromSwipe ? 1 : Math.min(1, (now - flightStartTs) / 140);
          lastVal = pVal;
          lastNow = now;
          applySwipeProgress(pVal, instV, true, launchP);
        },
        onSettle: finalizePaneSettle
      });`,
`      let lastVal = paneProgress;
      let lastNow = performance.now();
      const vwSpan = Math.max(240, cachedViewportW || 360);
      const initialVelPPerSec = (opts.fromSwipe && typeof opts.velocityPPerSec === 'number')
        ? opts.velocityPPerSec
        : 0;
      const allowFlickStretch = Boolean(opts.fromSwipe && (Number(opts.releaseSpeedPxPerMs) || 0) > 0.72);

      paneSpring.start({
        from: paneProgress,
        to: targetP,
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
      });`,
    'js/sheet.js#paneSpring-real-velocity'
  );
  edits++;

  // 4f. Call startDockBatonPass in snapToDetent + clean up dockSpring in clearDesktopInlineStyles + remove leftover lowFreqDepthAndBar
  t = replaceExact(
    t,
`    if (n.actionRow && lastBarMode !== nextDetent) {
      lastBarMode = nextDetent;
      n.actionRow.setAttribute('data-bar-mode', nextDetent);
      if (!opts.immediate && (prevDetent === 'peek') !== (nextDetent === 'peek')) {
        playActionRowDiscreteTransition(n.actionRow, nextDetent === 'peek');
      }
    }`,
`    if (n.actionRow) {
      if (lastBarMode !== nextDetent) {
        lastBarMode = nextDetent;
        n.actionRow.setAttribute('data-bar-mode', nextDetent);
      }
      startDockBatonPass(nextDetent === 'peek', Boolean(opts.immediate));
    }`,
    'js/sheet.js#snap-calls-baton-pass'
  );
  edits++;

  t = replaceExact(
    t,
`  function clearDesktopInlineStyles() {
    cancelScrollToTop();
    spring.stop();
    paneSpring.stop();`,
`  function clearDesktopInlineStyles() {
    cancelScrollToTop();
    spring.stop();
    paneSpring.stop();
    dockSpring.stop();
    dockMorphT = 0;
    dockMorphVel = 0;
    const rowEl = document.getElementById('mobileSheetActionRow');
    if (rowEl) cleanupDockBatonMorph(rowEl);`,
    'js/sheet.js#clear-dockSpring'
  );
  edits++;

  t = replaceExact(
    t,
`      const velPPerSec = ((fromSlider ? velocity : -velocity) * 1000) / Math.max(120, spanW);
      setExpandedPane(nextPane, false, { fromSwipe: true, fromUserGesture: true, velocityPPerSec: velPPerSec });`,
`      const velPPerSec = ((fromSlider ? velocity : -velocity) * 1000) / Math.max(120, spanW);
      setExpandedPane(nextPane, false, {
        fromSwipe: true,
        fromUserGesture: true,
        velocityPPerSec: velPPerSec,
        releaseSpeedPxPerMs: Math.abs(velocity)
      });`,
    'js/sheet.js#handleTouchEnd-releaseSpeed'
  );
  edits++;

  t = replaceExact(
    t,
`        dragRafId = requestAnimationFrame(() => {
          dragRafId = 0;
          const p = renderHighFreqFrame(pendingY, m, false);
          lowFreqDepthAndBar.emit(p, false);
        });`,
`        dragRafId = requestAnimationFrame(() => {
          dragRafId = 0;
          renderHighFreqFrame(pendingY, m, false);
        });`,
    'js/sheet.js#remove-leftover-lowFreqDepthAndBar'
  );
  edits++;

  checkJsSyntax('js/sheet.js', t);
  saveFile(f, t);
  summary['js/sheet.js'] = edits;
}

// 5. js/carousel.js
{
  const f = loadFile('js/carousel.js');
  let t = f.text;
  let edits = 0;

  // 5a. Near-critical damping + rapid tap cadence trackers
  t = replaceExact(
    t,
`  let pendingCommitSpotId = null;
  let pendingCommitDir = 0;

  const velocityTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
  const spring = createSpringDriver({
    stiffness: SNAPPY_SPRING.stiffness,
    damping: SNAPPY_SPRING.damping,`,
`  let pendingCommitSpotId = null;
  let pendingCommitDir = 0;
  let lastTapStepTs = 0;
  let rapidTapStreak = 0;

  const velocityTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
  const spring = createSpringDriver({
    stiffness: SNAPPY_SPRING.stiffness,
    damping: 40,`,
    'js/carousel.js#near-critical-damping'
  );
  edits++;

  // 5b. Speed-coupled commitSpotOnSettle & animateToVirtualIndex
  t = replaceExact(
    t,
`  function commitSpotOnSettle(spotId, dir, fireFallbackHaptic) {
    if (!spotId || spotId === lastCommittedSpotId) return;
    lastCommittedSpotId = spotId;
    activeId = spotId;
    if (fireFallbackHaptic) {
      triggerHaptic('tick', { syncGesture: false });
    }
    onSelectSpot(spotId, dir);
  }

  function animateToVirtualIndex(targetIdx, velocitySlotsPerSec, emitDirection, fromSyncGesture) {
    const count = items.length;
    if (count === 0) return;

    const snappedTarget = Math.round(targetIdx);
    const targetItem = items[mod(snappedTarget, count)];
    const dir = emitDirection || (snappedTarget > virtualIndex ? 1 : (snappedTarget < virtualIndex ? -1 : 0));
    const willSwitchSpot = Boolean(targetItem && targetItem.id !== lastCommittedSpotId);

    if (willSwitchSpot) {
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
`  function commitSpotOnSettle(spotId, dir, fireFallbackHaptic, speedFactor) {
    if (!spotId || spotId === lastCommittedSpotId) return;
    lastCommittedSpotId = spotId;
    activeId = spotId;
    if (fireFallbackHaptic) {
      triggerHaptic('tick', { syncGesture: false });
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
        triggerHaptic('tick', { syncGesture: true });
      }
      // Batch 7/8：目標站點確立當下即與輪播同幀連動詳情資訊卡（隨手速加速，支援 0ms 中斷）
      onDragProgress(0, 0, false);
      commitSpotOnSettle(targetItem.id, dir, !fromSyncGesture, speedFactor);
    }`,
    'js/carousel.js#speed-coupled-commit'
  );
  edits++;

  // 5c. Rapid-tap velocity cadence in handleSlotClick + drag speedFactor
  t = replaceExact(
    t,
`    const step = slotOffset > 0 ? 1 : -1;
    animateToVirtualIndex(Math.round(virtualIndex) + step, 0, step, true);`,
`    const step = slotOffset > 0 ? 1 : -1;
    const now = performance.now();
    rapidTapStreak = (now - lastTapStepTs) < 280 ? Math.min(3, rapidTapStreak + 1) : 0;
    lastTapStepTs = now;
    const tapVel = step * (rapidTapStreak * 2.4);
    const tapSpeedFactor = Math.min(1, rapidTapStreak * 0.34);
    animateToVirtualIndex(Math.round(virtualIndex) + step, tapVel, step, true, tapSpeedFactor);`,
    'js/carousel.js#rapid-tap-velocity'
  );
  edits++;

  t = replaceExact(
    t,
`              const dragDir = lastDx < 0 ? 1 : -1;
              onDragProgress(0, 0, false);
              commitSpotOnSettle(crossedItem.id, dragDir, false);`,
`              const dragDir = lastDx < 0 ? 1 : -1;
              const dragSf = Math.min(1, Math.abs(velocityTracker.getVelocity()) / 1.4);
              onDragProgress(0, 0, false);
              commitSpotOnSettle(crossedItem.id, dragDir, false, dragSf);`,
    'js/carousel.js#drag-speedFactor'
  );
  edits++;

  checkJsSyntax('js/carousel.js', t);
  saveFile(f, t);
  summary['js/carousel.js'] = edits;
}

// 6. sw.js -> bump CACHE_NAME v42 -> v43
{
  const f = loadFile('sw.js');
  const t = replaceExact(
    f.text,
    `const CACHE_NAME = 'date-map-shell-v42';`,
    `const CACHE_NAME = 'date-map-shell-v43';`,
    'sw.js#CACHE_NAME'
  );
  checkJsSyntax('sw.js', t);
  saveFile(f, t);
  summary['sw.js'] = 1;
}

// 7. AGENTS.md -> append Batch 8 override clause
{
  const f = loadFile('AGENTS.md');
  const target = `  - **巡檢收斂**：清單卡片採 \`.rb-card-head\` + \`.rb-card-title-group\` 防長店名孤字斷行；\`.rb-spot-card.is-selected::before\` 改為左側居中 \`3.5px × 36px\` 圓頭豎條；\`#headerDepthFrost\` 移除 \`backdrop-filter\` 改為無模糊 Z 軸壓暗。`;
  const replacement = `${target}

<!-- BATCH-8-HEADER-BATON-MOMENTUM-EYEBROW -->
- **Batch 8 修正條款（頂欄兩層重構 ＋ 操作列空間交棒 ＋ 手速動量 ＋ 眉標重排）**：
  - **頂欄兩層與四階節日動態標題（覆寫 Batch 7 頂欄常駐房號條款）**：移除 \`#appHeader\` 常駐房號膠囊（房號收於行程櫃彈窗內），第一行 \`#syncStatusPillBtn\` 直接包裹 \`#headerDynamicTitle\`（四階權重：浪漫核心節日 ＞ 傳統／國定節慶 ＞ 行程城市／自訂房名 ＞ \`約會地圖\`，以原生 \`Intl\` \`en-u-ca-chinese\` ＋ 跨瀏覽器容錯表零依賴判別），常態無框純字，僅 \`aria-expanded="true"\` 亮白瓷底框；\`#headerLogoBadge\` 依節日微調低飽和色韻（\`body.is-memory-mode\` 禮讓暖金）。第二行 \`#headerDateModule\` 為「日期｜營業」微凹冷霧雙段連體膠囊（午休預警轉琥珀點）。抽屜頂部 \`#mobileSheetSummaryText\` 收斂為純粹「\`N 個地點\`」。
  - **操作列單軌三鍵空間交棒（覆寫 Batch 7 無過渡硬切條款）**：抽屜吸附切換點觸發 \`dockSpring\` 單軌純 GPU \`clip-path\`＋\`transform\`＋\`opacity\` 交棒（\`.is-dock-morphing\`，標籤與背景解耦先淡出後浮現，禁動畫 \`width\`/\`height\`/\`padding\`），中途反悔即時倒流；\`#mobilePrimaryAddSpotBtn\` 全態維持珊瑚紅實心底＋白字。
  - **角色彈窗階層重構（\`#roleSwitcherPopover\`）**：頂部純白浮起角色卡襯以柔和冷霧瓷底並移除教學文案；刪除中間分割線，底部「本機預設導航」收進切齊底緣的內凹工具托盤並內置 \`roleNavSpring\` 驅動之白瓷滑塊（零第二層 \`backdrop-filter\`），切換時靜音動態島並即時連動詳情頁主導航鍵文案與連結。
  - **手速動量感應與方向 A 眉標**：\`js/sheet.js\`、\`js/carousel.js\` 採近臨界阻尼並繼承離手初速度；僅高速橫甩賦予頁籤滑塊 \`sin(p*π)\` 順勢延展動勢（慢滑與單擊維持工整）；詳情內容同向滑移時長隨手速加速（\`240ms -> 145ms\`）。清單卡片改用 \`.rb-card-title-stack\`（頂部 \`#n ＋ 分類\` 眉標列、店名獨佔整行；\`.rb-sort-mode\` 下自動回單行收摺條）。`;

  const t = replaceExact(f.text, target, replacement, 'AGENTS.md#batch8');
  saveFile(f, t);
  summary['AGENTS.md'] = 1;
}

console.log(JSON.stringify({ mode: isDryRun ? 'dry-run' : 'applied', summary }));
