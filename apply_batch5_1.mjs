import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isDryRun = process.argv.includes('--dry-run');
const rootDir = process.cwd();

function normalizeLf(str) {
  return str.replace(/\r\n/g, '\n');
}

function detectEol(str) {
  return str.includes('\r\n') ? '\r\n' : '\n';
}

function applyHunks(relPath, hunks) {
  const fullPath = path.join(rootDir, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const eol = detectEol(raw);
  let text = normalizeLf(raw);

  for (let i = 0; i < hunks.length; i++) {
    const { name, target, replacement } = hunks[i];
    const t = normalizeLf(target);
    const r = normalizeLf(replacement);
    const parts = text.split(t);
    const count = parts.length - 1;
    if (count !== 1) {
      throw new Error(`[${relPath}] Hunk #${i + 1} (${name}) matched ${count} times (expected 1).`);
    }
    text = parts.join(r);
  }

  const out = eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
  return { relPath, fullPath, out };
}

function checkJsSyntaxInTemp(relPath, content) {
  const tmpFile = path.join(os.tmpdir(), `batch5_1_${path.basename(relPath)}_${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, content, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

const sheetHunks = [
  {
    name: 'viewport metrics cache & state-change guards',
    target: `  let lastResizeW = 0;
  let lastResizeH = 0;
  let nodes = null;`,
    replacement: `  let lastResizeW = 0;
  let lastResizeH = 0;
  let cachedViewportW = Math.max(320, window.innerWidth || 390);
  let cachedViewportH = Math.max(480, window.innerHeight || 844);
  let cachedIsMobile = cachedViewportW < 768;
  let lastFullZone = false;
  let lastFullLifted = false;
  let lastToolsHidden = false;
  let lastBodyExpanded = null;
  let lastBodyDetent = '';
  let nodes = null;

  function syncCachedViewport() {
    cachedViewportW = Math.max(320, window.innerWidth || 390);
    cachedViewportH = Math.max(480, window.innerHeight || 844);
    cachedIsMobile = cachedViewportW < 768;
  }`
  },
  {
    name: 'isMobileViewport uses cachedIsMobile',
    target: `  function isMobileViewport() {
    return window.innerWidth < 768;
  }`,
    replacement: `  function isMobileViewport() {
    return cachedIsMobile;
  }`
  },
  {
    name: 'setMapFrozen scoped to #interactiveMap[data-map-frozen]',
    target: `  let mapFrozenState = false;
  function setMapFrozen(frozen) {
    const next = Boolean(frozen);
    if (mapFrozenState === next) return;
    mapFrozenState = next;
    document.body.classList.toggle('is-map-frozen', next);
    callHook('onMapFreezeChange', next);
  }`,
    replacement: `  let mapFrozenState = false;
  function setMapFrozen(frozen) {
    const next = Boolean(frozen);
    if (mapFrozenState === next) return;
    mapFrozenState = next;
    const mapEl = document.getElementById('interactiveMap');
    if (mapEl) mapEl.setAttribute('data-map-frozen', next ? '1' : '0');
    callHook('onMapFreezeChange', next);
  }`
  },
  {
    name: 'refreshMetrics & getDetentMetrics use cachedViewportH',
    target: `      cachedBasePeekVisiblePx = Math.max(
        SHEET_PHYSICS.peekMinPx,
        Math.min(SHEET_PHYSICS.peekMaxPx, Math.round((window.innerHeight || 812) * SHEET_PHYSICS.peekRatio))
      );
    }
    lowFreqDepthAndBar.reset();
    syncFloatHeaderPosition();
  }

  function getDetentMetrics() {
    const vh = Math.max(480, window.innerHeight || 812);`,
    replacement: `      cachedBasePeekVisiblePx = Math.max(
        SHEET_PHYSICS.peekMinPx,
        Math.min(SHEET_PHYSICS.peekMaxPx, Math.round((cachedViewportH || 812) * SHEET_PHYSICS.peekRatio))
      );
    }
    lowFreqDepthAndBar.reset();
    syncFloatHeaderPosition();
  }

  function getDetentMetrics() {
    const vh = Math.max(480, cachedViewportH || 812);`
  },
  {
    name: 'renderHighFreqFrame class-toggle state guards',
    target: `    const n = getNodes();
    if (n.sheet) {
      n.sheet.style.transform = \`translate3d(0, \${clampedY.toFixed(2)}px, 0)\`;
      n.sheet.classList.toggle('is-full-zone', clampedY <= m.midUpper);
    }

    // 背景地圖景深（微淡霧幕 0 -> 0.14）與頂欄微幅後退（scale 1 -> 0.96）
    if (isMobileViewport()) {
      const mP = smoothstep(clamp01((p - 0.5) / 0.5));
      if (n.mapStage) {
        const mapScale = 1 - 0.08 * mP;
        const mapY = -8 * mP;
        n.mapStage.style.transform = \`translate3d(0, \${mapY.toFixed(2)}px, 0) scale(\${mapScale.toFixed(4)})\`;
      }
      if (n.scrim) {
        n.scrim.style.opacity = (0.14 * mP).toFixed(3);
        n.scrim.style.pointerEvents = p > 0.72 ? 'auto' : 'none';
      }
      if (n.header && !document.body.classList.contains('is-modal-depth-active')) {
        const headerScale = 1 - 0.04 * mP;
        n.header.style.transform = mP > 0.002
          ? \`scale(\${headerScale.toFixed(4)})\`
          : 'scale(1)';
      }
      if (n.headerFrost) {
        n.headerFrost.style.opacity = mP.toFixed(3);
      }
      if (n.surface) {
        n.surface.classList.toggle('is-full-lifted', mP > 0.65);
      }
    }

    if (n.tools) {
      if (p <= 0.52) {
        n.tools.style.opacity = '1';
        n.tools.style.transform = 'translate3d(0, 0, 0) scale(1)';
        n.tools.style.visibility = 'visible';
        n.tools.classList.remove('is-hidden-tools');
      } else {
        const rawU = Math.min(1, (p - 0.52) / 0.26);
        const easedU = 1 - (1 - rawU) * (1 - rawU);
        n.tools.style.opacity = Math.max(0, 1 - easedU).toFixed(3);
        n.tools.style.transform = \`translate3d(0, \${(easedU * 6).toFixed(2)}px, 0) scale(\${(1 - easedU * 0.08).toFixed(3)})\`;
        n.tools.style.visibility = rawU >= 0.98 ? 'hidden' : 'visible';
        n.tools.classList.toggle('is-hidden-tools', rawU > 0.35);
      }
    }`,
    replacement: `    const n = getNodes();
    if (n.sheet) {
      n.sheet.style.transform = \`translate3d(0, \${clampedY.toFixed(2)}px, 0)\`;
      const nextFullZone = clampedY <= m.midUpper;
      if (nextFullZone !== lastFullZone) {
        lastFullZone = nextFullZone;
        n.sheet.classList.toggle('is-full-zone', nextFullZone);
      }
    }

    // 背景地圖景深（微淡霧幕 0 -> 0.14）與頂欄微幅後退（scale 1 -> 0.96）
    if (isMobileViewport()) {
      const mP = smoothstep(clamp01((p - 0.5) / 0.5));
      if (n.mapStage) {
        const mapScale = 1 - 0.08 * mP;
        const mapY = -8 * mP;
        n.mapStage.style.transform = \`translate3d(0, \${mapY.toFixed(2)}px, 0) scale(\${mapScale.toFixed(4)})\`;
      }
      if (n.scrim) {
        n.scrim.style.opacity = (0.14 * mP).toFixed(3);
        n.scrim.style.pointerEvents = p > 0.72 ? 'auto' : 'none';
      }
      if (n.header && !document.body.classList.contains('is-modal-depth-active')) {
        const headerScale = 1 - 0.04 * mP;
        n.header.style.transform = mP > 0.002
          ? \`scale(\${headerScale.toFixed(4)})\`
          : 'scale(1)';
      }
      if (n.headerFrost) {
        n.headerFrost.style.opacity = mP.toFixed(3);
      }
      if (n.surface) {
        const nextFullLifted = mP > 0.65;
        if (nextFullLifted !== lastFullLifted) {
          lastFullLifted = nextFullLifted;
          n.surface.classList.toggle('is-full-lifted', nextFullLifted);
        }
      }
    }

    if (n.tools) {
      if (p <= 0.52) {
        n.tools.style.opacity = '1';
        n.tools.style.transform = 'translate3d(0, 0, 0) scale(1)';
        n.tools.style.visibility = 'visible';
        if (lastToolsHidden) {
          lastToolsHidden = false;
          n.tools.style.pointerEvents = '';
          n.tools.classList.remove('is-hidden-tools');
        }
      } else {
        const rawU = Math.min(1, (p - 0.52) / 0.26);
        const easedU = 1 - (1 - rawU) * (1 - rawU);
        n.tools.style.opacity = Math.max(0, 1 - easedU).toFixed(3);
        n.tools.style.transform = \`translate3d(0, \${(easedU * 6).toFixed(2)}px, 0) scale(\${(1 - easedU * 0.08).toFixed(3)})\`;
        n.tools.style.visibility = rawU >= 0.98 ? 'hidden' : 'visible';
        const nextToolsHidden = rawU > 0.35;
        if (nextToolsHidden !== lastToolsHidden) {
          lastToolsHidden = nextToolsHidden;
          n.tools.style.pointerEvents = nextToolsHidden ? 'none' : '';
          n.tools.classList.toggle('is-hidden-tools', nextToolsHidden);
        }
      }
    }`
  },
  {
    name: 'snapToDetent body attribute/class guards',
    target: `    document.body.setAttribute('data-sheet-detent', nextDetent);
    document.body.classList.toggle('mobile-sheet-expanded', nextDetent !== 'peek');`,
    replacement: `    if (nextDetent !== lastBodyDetent) {
      lastBodyDetent = nextDetent;
      document.body.setAttribute('data-sheet-detent', nextDetent);
    }
    const nextExpanded = nextDetent !== 'peek';
    if (nextExpanded !== lastBodyExpanded) {
      lastBodyExpanded = nextExpanded;
      document.body.classList.toggle('mobile-sheet-expanded', nextExpanded);
    }`
  },
  {
    name: 'clearDesktopInlineStyles reset state guards',
    target: `    lastScrolledState = false;
    detent = 'peek';
    lastBarMode = '';`,
    replacement: `    lastScrolledState = false;
    lastFullZone = false;
    lastFullLifted = false;
    lastToolsHidden = false;
    lastBodyExpanded = null;
    lastBodyDetent = '';
    detent = 'peek';
    lastBarMode = '';`
  },
  {
    name: 'horizontal swipe lazy wake detail pane (no eager pointerdown/touchstart)',
    target: `      paneSpring.stop();
      // 準備橫滑瞬間立即預同步右抽屜詳情 DOM，確保滑過去絕不閃現舊地點
      if (expandedPane === 'list') {
        callHook('onBeforeSwipeToDetail');
      }
      active = true;`,
    replacement: `      paneSpring.stop();
      if (isSegTrigger && expandedPane === 'list') {
        if (paneDetail) paneDetail.classList.remove('is-inactive-pane');
        callHook('onBeforeSwipeToDetail');
      }
      active = true;`
  },
  {
    name: 'remove eager viewport pointerdown onBeforeSwipeToDetail',
    target: `    viewport.addEventListener('pointerdown', () => {
      paneSpring.stop();
      if (isMobileViewport() && detent !== 'peek' && expandedPane === 'list') {
        callHook('onBeforeSwipeToDetail');
      }
    }, { passive: true });`,
    replacement: `    viewport.addEventListener('pointerdown', () => {
      paneSpring.stop();
    }, { passive: true });`
  },
  {
    name: 'bindVerticalDrag 0ms yield hook on pointerdown & touchstart',
    target: `    // 0ms 可打斷物理：手指觸碰瞬間立刻停止飛行中的抽屜彈簧與回頂動畫
    el.addEventListener('pointerdown', () => {
      spring.stop();
      cancelScrollToTop();
    }, { passive: true });

    el.addEventListener('touchstart', (e) => {
      if (isReorderLocked() || !isMobileViewport() || !e.touches || e.touches.length !== 1) { tracking = false; return; }`,
    replacement: `    // 0ms 可打斷物理：手指觸碰瞬間立刻停止飛行中的抽屜彈簧與回頂動畫，並讓排序退場動畫優先讓道
    el.addEventListener('pointerdown', () => {
      if (!isReorderLocked()) callHook('onBeforeSheetDragStart');
      spring.stop();
      cancelScrollToTop();
    }, { passive: true });

    el.addEventListener('touchstart', (e) => {
      if (isReorderLocked() || !isMobileViewport() || !e.touches || e.touches.length !== 1) { tracking = false; return; }
      callHook('onBeforeSheetDragStart');`
  },
  {
    name: 'syncCachedViewport in handleViewportResize & init',
    target: `  function handleViewportResize(force) {
    const curW = window.innerWidth || 0;
    const curH = window.innerHeight || 0;`,
    replacement: `  function handleViewportResize(force) {
    syncCachedViewport();
    const curW = cachedViewportW;
    const curH = cachedViewportH;`
  },
  {
    name: 'syncCachedViewport in init',
    target: `  function init() {
    lastResizeW = window.innerWidth || 0;
    lastResizeH = window.innerHeight || 0;`,
    replacement: `  function init() {
    syncCachedViewport();
    lastResizeW = cachedViewportW;
    lastResizeH = cachedViewportH;`
  },
  {
    name: 'handleTabClick wakes detail pane before hook',
    target: `      if (next === 'detail') {
        callHook('onBeforeSwipeToDetail');
      }`,
    replacement: `      if (next === 'detail') {
        const paneDetail = document.getElementById('mobilePaneDetail');
        if (paneDetail) paneDetail.classList.remove('is-inactive-pane');
        callHook('onBeforeSwipeToDetail');
      }`
  }
];

const appHunks = [
  {
    name: 'map freeze state flags',
    target: `let sheetController = null;
let lastRenderedDetailSpotId = null;
let mapFocusDebounceTimer = null;`,
    replacement: `let sheetController = null;
let lastRenderedDetailSpotId = null;
let mapFocusDebounceTimer = null;
let isMapFrozenByFullSheet = false;
let pendingMapRenderAfterUnfreeze = false;`
  },
  {
    name: 'scheduleMapFocus skips while map frozen',
    target: `  if (!spot) return;
  const run = () => {`,
    replacement: `  if (!spot) return;
  if (isMapFrozenByFullSheet) {
    pendingMapRenderAfterUnfreeze = true;
    return;
  }
  const run = () => {`
  },
  {
    name: 'focusSpotPairOnActiveMap skips while map frozen',
    target: `    function focusSpotPairOnActiveMap(spot, detentOverride) {
      if (!spot) return;`,
    replacement: `    function focusSpotPairOnActiveMap(spot, detentOverride) {
      if (!spot) return;
      if (isMapFrozenByFullSheet) {
        pendingMapRenderAfterUnfreeze = true;
        return;
      }`
  },
  {
    name: 'applyReorderedIncludedOrderOnly helper for zero-recreate exit',
    target: `    function reorderIncludedByIds(orderedIncludedIds) {
      if (!Array.isArray(orderedIncludedIds) || orderedIncludedIds.length < 2) return false;
      const byId = new Map();
      (state.spots || []).forEach((s) => { if (s && s.checked) byId.set(s.id, s); });
      const newIncluded = orderedIncludedIds.map((id) => byId.get(id)).filter(Boolean);
      if (newIncluded.length !== byId.size) return false;

      const prevOrder = state.spots.filter((s) => s && s.checked).map((s) => s.id).join('|');
      const nextOrder = newIncluded.map((s) => s.id).join('|');
      if (prevOrder === nextOrder) return false;

      const candidates = state.spots.filter((s) => s && !s.checked);
      state.spots = [...newIncluded, ...candidates];
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      renderAll();
      saveState();
      return true;
    }`,
    replacement: `    function applyReorderedIncludedOrderOnly(orderedIncludedIds) {
      if (!Array.isArray(orderedIncludedIds) || orderedIncludedIds.length < 2) return false;
      const byId = new Map();
      (state.spots || []).forEach((s) => { if (s && s.checked) byId.set(s.id, s); });
      const newIncluded = orderedIncludedIds.map((id) => byId.get(id)).filter(Boolean);
      if (newIncluded.length !== byId.size) return false;

      const prevOrder = state.spots.filter((s) => s && s.checked).map((s) => s.id).join('|');
      const nextOrder = newIncluded.map((s) => s.id).join('|');
      if (prevOrder === nextOrder) return false;

      const candidates = state.spots.filter((s) => s && !s.checked);
      state.spots = [...newIncluded, ...candidates];
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      updateMobileSheetSummary();
      return true;
    }

    function reorderIncludedByIds(orderedIncludedIds) {
      if (!applyReorderedIncludedOrderOnly(orderedIncludedIds)) return false;
      renderAll();
      saveState();
      return true;
    }`
  },
  {
    name: 'sort workbench exit anim tracking & deferred commit state',
    target: `      let outsideTap = null;
      let suppressOutsideClickTimer = null;
      let suppressOutsideClick = false;`,
    replacement: `      let outsideTap = null;
      let suppressOutsideClickTimer = null;
      let suppressOutsideClick = false;
      let activeSortExitAnims = [];
      let deferredSortCommitTimer = null;
      let pendingSortCommit = false;
      let unsubscribeSortCommitIdle = null;`
  },
  {
    name: 'playFlip batched reads + viewportOnly + trackExit',
    target: `      // ---------- 純 GPU FLIP 群組動畫（零重排） ----------
      const playFlip = (rows, firstTopMap, durationMs) => {
        if (!rows || !firstTopMap || firstTopMap.size === 0 || prefersReducedMotion()) return;
        const dur = durationMs || 280;
        rows.forEach((row) => {
          const sid = row.getAttribute('data-spot-id');
          if (!sid || !firstTopMap.has(sid) || typeof row.animate !== 'function') return;
          const deltaY = firstTopMap.get(sid) - row.getBoundingClientRect().top;
          if (Math.abs(deltaY) < 0.8) return;
          row.getAnimations().forEach((a) => a.cancel());
          row.animate(
            [
              { transform: \`translate3d(0, \${deltaY.toFixed(1)}px, 0)\` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        });
      };`,
    replacement: `      // ---------- 純 GPU FLIP 群組動畫（批次讀寫分離 ＋ 視口裁剪，零強制同步重排） ----------
      const playFlip = (rows, firstTopMap, durationMs, opts) => {
        if (!rows || !firstTopMap || firstTopMap.size === 0 || prefersReducedMotion()) return;
        const o = opts || {};
        const dur = durationMs || 280;
        const viewportOnly = Boolean(o.viewportOnly);
        const trackExit = Boolean(o.trackExit);
        let visTop = 0;
        let visBottom = window.innerHeight || 844;
        if (viewportOnly && o.scrollerEl && typeof o.scrollerEl.getBoundingClientRect === 'function') {
          const sr = o.scrollerEl.getBoundingClientRect();
          visTop = Math.max(0, sr.top);
          visBottom = Math.min(visBottom, sr.bottom);
        }
        const pad = 48;
        const reads = [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const sid = row.getAttribute('data-spot-id');
          if (!sid || !firstTopMap.has(sid) || typeof row.animate !== 'function') continue;
          const oldTop = firstTopMap.get(sid);
          const rect = row.getBoundingClientRect();
          const deltaY = oldTop - rect.top;
          if (Math.abs(deltaY) < 0.8) continue;
          if (viewportOnly) {
            const oldBottom = oldTop + rect.height;
            const inOld = oldBottom >= (visTop - pad) && oldTop <= (visBottom + pad);
            const inNew = rect.bottom >= (visTop - pad) && rect.top <= (visBottom + pad);
            if (!inOld && !inNew) continue;
          }
          reads.push({ row, deltaY });
        }
        for (let i = 0; i < reads.length; i++) {
          const { row, deltaY } = reads[i];
          row.getAnimations().forEach((a) => a.cancel());
          const anim = row.animate(
            [
              { transform: \`translate3d(0, \${deltaY.toFixed(1)}px, 0)\` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
          if (trackExit) {
            activeSortExitAnims.push(anim);
            const drop = () => {
              const idx = activeSortExitAnims.indexOf(anim);
              if (idx >= 0) activeSortExitAnims.splice(idx, 1);
            };
            anim.onfinish = drop;
            anim.oncancel = drop;
          }
        }
      };`
  },
  {
    name: 'ensureStageVeil mounts on document.body on mobile for radial vignette',
    target: `      const ensureStageVeil = () => {
        const host = isMobileSheetViewport()
          ? document.getElementById('mobileSheetSurface')
          : document.getElementById('spotListSection');
        if (!host) return;
        let veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) {
          veil = document.createElement('div');
          veil.id = 'sortStageAmbientVeil';
          veil.setAttribute('aria-hidden', 'true');
          host.insertBefore(veil, host.firstChild);
          requestAnimationFrame(() => veil.classList.add('is-visible'));
        } else {
          veil.classList.add('is-visible');
        }
      };`,
    replacement: `      const ensureStageVeil = () => {
        const isMobile = isMobileSheetViewport();
        const host = isMobile
          ? document.body
          : document.getElementById('spotListSection');
        if (!host) return;
        let veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) {
          veil = document.createElement('div');
          veil.id = 'sortStageAmbientVeil';
          veil.setAttribute('aria-hidden', 'true');
          if (isMobile) host.appendChild(veil);
          else host.insertBefore(veil, host.firstChild);
          requestAnimationFrame(() => veil.classList.add('is-visible'));
        } else {
          if (veil.parentElement !== host) {
            if (isMobile) host.appendChild(veil);
            else host.insertBefore(veil, host.firstChild);
          }
          veil.classList.add('is-visible');
        }
      };`
  },
  {
    name: 'exitWorkbench gentle viewport-only FLIP + deferred commit + 0ms finish hook',
    target: `          const changed = !options.discard && reorderIncludedByIds(orderedIds);
          playFlip(getAllSpotRows(), firstTopMap, 320);

          bloomTimer = setTimeout(() => {
            bloomTimer = null;
            listEl.classList.remove('is-connectors-blooming');
          }, 55);

          if (changed) {
            showStatusPill('已更新站點順序並重算路線', 1450, 'ok');
          }`,
    replacement: `          const changed = !options.discard && applyReorderedIncludedOrderOnly(orderedIds);
          if (changed) updateBadges();
          playFlip(getAllSpotRows(), firstTopMap, 350, {
            viewportOnly: true,
            trackExit: true,
            scrollerEl: sc && sc.el
          });

          bloomTimer = setTimeout(() => {
            bloomTimer = null;
            listEl.classList.remove('is-connectors-blooming');
          }, 110);

          if (changed) {
            pendingSortCommit = true;
            if (deferredSortCommitTimer) {
              clearTimeout(deferredSortCommitTimer);
              deferredSortCommitTimer = null;
            }
            const flushSortCommit = () => {
              if (!pendingSortCommit) return;
              if (isMotionBusy()) {
                if (!unsubscribeSortCommitIdle) {
                  unsubscribeSortCommitIdle = onMotionIdle(() => {
                    if (unsubscribeSortCommitIdle) {
                      unsubscribeSortCommitIdle();
                      unsubscribeSortCommitIdle = null;
                    }
                    flushSortCommit();
                  });
                }
                return;
              }
              pendingSortCommit = false;
              renderSpotList();
              renderTimeline();
              renderPreview({ skipCarouselSync: true, animateContent: false });
              if (!isMapFrozenByFullSheet) {
                renderMapMarkers();
              } else {
                pendingMapRenderAfterUnfreeze = true;
              }
              saveState();
            };
            deferredSortCommitTimer = setTimeout(() => {
              deferredSortCommitTimer = null;
              flushSortCommit();
            }, 380);
            showStatusPill('已更新站點順序並重算路線', 1450, 'ok');
          }`
  },
  {
    name: 'expose window.finishSortExitAnimations',
    target: `      window.isSortWorkbenchActive = () => (phase !== 'idle' || listEl.classList.contains('rb-sort-mode'));`,
    replacement: `      window.isSortWorkbenchActive = () => (phase !== 'idle' || listEl.classList.contains('rb-sort-mode'));
      window.finishSortExitAnimations = () => {
        if (activeSortExitAnims.length > 0) {
          const anims = activeSortExitAnims.slice();
          activeSortExitAnims = [];
          anims.forEach((a) => {
            try { a.finish(); } catch (_) { try { a.cancel(); } catch (__) {} }
          });
        }
        if (bloomTimer) {
          clearTimeout(bloomTimer);
          bloomTimer = null;
          listEl.classList.remove('is-connectors-blooming');
        }
        if (deferredSortCommitTimer) {
          clearTimeout(deferredSortCommitTimer);
          deferredSortCommitTimer = null;
        }
        if (pendingSortCommit && !unsubscribeSortCommitIdle) {
          unsubscribeSortCommitIdle = onMotionIdle(() => {
            if (unsubscribeSortCommitIdle) {
              unsubscribeSortCommitIdle();
              unsubscribeSortCommitIdle = null;
            }
            if (!pendingSortCommit) return;
            pendingSortCommit = false;
            renderSpotList();
            renderTimeline();
            renderPreview({ skipCarouselSync: true, animateContent: false });
            if (!isMapFrozenByFullSheet) renderMapMarkers();
            else pendingMapRenderAfterUnfreeze = true;
            saveState();
          });
        }
      };`
  },
  {
    name: 'scheduleGpuLayerPrewarm prewarms sheetSurface and first 5 cards',
    target: `        const prewarmEls = [
          document.getElementById('mobilePaneDetail'),
          document.getElementById('spotModal'),
          document.getElementById('shareQuickImportModal'),
          document.getElementById('statusMicroPill')
        ].filter(Boolean);
        prewarmEls.forEach((el) => {
          void el.offsetHeight;
        });`,
    replacement: `        const surfaceEl = document.getElementById('mobileSheetSurface');
        const firstCards = Array.from(document.querySelectorAll('#spotList > [data-spot-id]')).slice(0, 5);
        const warmTargets = [surfaceEl, ...firstCards].filter(Boolean);
        warmTargets.forEach((el) => { el.style.willChange = 'transform'; });
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            firstCards.forEach((el) => { el.style.willChange = ''; });
            if (surfaceEl) surfaceEl.style.willChange = '';
          });
        });
        const prewarmEls = [
          document.getElementById('spotModal'),
          document.getElementById('shareQuickImportModal'),
          document.getElementById('statusMicroPill')
        ].filter(Boolean);
        prewarmEls.forEach((el) => {
          void el.offsetHeight;
        });`
  },
  {
    name: 'createBottomSheetController onBeforeSheetDragStart + onMapFreezeChange',
    target: `        onMapFreezeChange(frozen) {
          if (frozen) cancelActiveMapCamera();
        },`,
    replacement: `        onBeforeSheetDragStart() {
          if (typeof window.finishSortExitAnimations === 'function') {
            window.finishSortExitAnimations();
          }
        },
        onMapFreezeChange(frozen) {
          isMapFrozenByFullSheet = Boolean(frozen);
          if (isMapFrozenByFullSheet) {
            cancelActiveMapCamera();
            if (mapInstance && activeMapEngine === 'leaflet') {
              try { mapInstance.dragging?.disable(); mapInstance.scrollWheelZoom?.disable(); } catch (_) {}
            }
          } else {
            if (mapInstance && activeMapEngine === 'leaflet') {
              try { mapInstance.dragging?.enable(); mapInstance.scrollWheelZoom?.enable(); } catch (_) {}
            }
            if (pendingMapRenderAfterUnfreeze) {
              pendingMapRenderAfterUnfreeze = false;
              renderMapMarkers();
            }
          }
        },`
  }
];

const cssHunks = [
  {
    name: 'spotList card direct contain: layout style',
    target: `#spotList > [data-spot-id] {
  content-visibility: auto;
  contain-intrinsic-size: auto none auto 156px;
}`,
    replacement: `#spotList > [data-spot-id] {
  content-visibility: auto;
  contain-intrinsic-size: auto none auto 156px;
  contain: layout style;
}`
  },
  {
    name: 'scoped #interactiveMap[data-map-frozen="1"]',
    target: `body.is-map-frozen #interactiveMap {
  pointer-events: none !important;
}
body.is-map-frozen .pin-badge {
  animation: none !important;
  transition: none !important;
}`,
    replacement: `#interactiveMap[data-map-frozen="1"] {
  pointer-events: none !important;
}
#interactiveMap[data-map-frozen="1"] .pin-badge {
  animation: none !important;
  transition: none !important;
}`
  },
  {
    name: 'remove box-shadow & border-top-color from #mobileSheetSurface transition',
    target: `    transition: transform 360ms var(--ease-ios-fluid), opacity 360ms var(--ease-ios-fluid), box-shadow 260ms var(--ease-ios-fluid), border-top-color 260ms var(--ease-ios-fluid);`,
    replacement: `    transition: transform 360ms var(--ease-ios-fluid), opacity 360ms var(--ease-ios-fluid);`
  },
  {
    name: 'content-visibility: hidden on inactive panes',
    target: `  #mobilePaneList.is-inactive-pane,
  #mobilePaneDetail.is-inactive-pane {
    height: 0 !important;
    overflow: hidden !important;
    pointer-events: none !important;
    visibility: hidden;
  }`,
    replacement: `  #mobilePaneList.is-inactive-pane,
  #mobilePaneDetail.is-inactive-pane {
    content-visibility: hidden !important;
    height: 0 !important;
    overflow: hidden !important;
    pointer-events: none !important;
    visibility: hidden;
  }`
  },
  {
    name: 'remove stale sort box-shadow transitions & candidate blur',
    target: `#spotList.rb-sort-mode [data-spot-section="included"] .rb-spot-card {
  scale: 0.98;
  opacity: 1;
  background: #FFFFFF;
  transition:
    scale 200ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 200ms cubic-bezier(0.22, 1, 0.36, 1);
}`,
    replacement: `#spotList.rb-sort-mode [data-spot-section="included"] .rb-spot-card {
  scale: 0.98;
  opacity: 1;
  background: #FFFFFF;
  transition:
    scale 200ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 200ms cubic-bezier(0.22, 1, 0.36, 1);
}`
  },
  {
    name: 'remove stale candidate blur rule',
    target: `/* 候選區與分隔標頭：靜態遠景真模糊（固定半徑 4px，一次性套用，不逐幀改寫）＋ 退入景深 */
#spotList.rb-sort-mode [data-spot-section="candidate"],
#spotList.rb-sort-mode #candidateSectionDivider {
  filter: blur(2.5px) brightness(0.95);
  scale: 0.97;
  transform-origin: center top;
  pointer-events: none !important;
  transition: scale 200ms cubic-bezier(0.22, 1, 0.36, 1);
}`,
    replacement: `/* 候選區與分隔標頭：純 GPU 退入景深（零 blur） */
#spotList.rb-sort-mode [data-spot-section="candidate"],
#spotList.rb-sort-mode #candidateSectionDivider {
  filter: none;
  transform-origin: center top;
  pointer-events: none !important;
}`
  },
  {
    name: 'remove box-shadow from .rb-sort-trough transition',
    target: `#spotList.rb-sort-mode .rb-sort-trough {
  transition: box-shadow 160ms cubic-bezier(0.22, 1, 0.36, 1), scale 160ms cubic-bezier(0.22, 1, 0.36, 1);
}`,
    replacement: `#spotList.rb-sort-mode .rb-sort-trough {
  transition: scale 160ms cubic-bezier(0.22, 1, 0.36, 1);
}`
  },
  {
    name: 'append Batch 5.1 CSS section',
    target: `#headerShareBtn::after,
#roleSwitcherPillBtn::after {
  content: '';
  position: absolute;
  inset: -7px 0;
}`,
    replacement: `#headerShareBtn::after,
#roleSwitcherPillBtn::after {
  content: '';
  position: absolute;
  inset: -7px 0;
}

/* === BATCH-5-1-QUIET-JEWELRY-AND-FLOATING-SORT === */

/* 1. 排序工作台：獨立懸浮視窗 ＋ 周圍徑向羽化暗角（行動端外殼透明退隱，消除頂部空灰橫條） */
@media (max-width: 767px) {
  body.is-sorting-spots #mobileSheetSurface {
    background: transparent !important;
    border-top-color: transparent !important;
    box-shadow: none !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  body.is-sorting-spots #mobileSheetScrim {
    opacity: 0 !important;
    pointer-events: none !important;
  }
  #sortStageAmbientVeil {
    position: fixed;
    inset: 0;
    z-index: 28;
    border-radius: 0;
    background: radial-gradient(
      ellipse 76% 58% at 50% 48%,
      rgba(15, 23, 42, 0.06) 0%,
      rgba(15, 23, 42, 0.24) 56%,
      rgba(15, 23, 42, 0.46) 100%
    );
    opacity: 0;
    pointer-events: none;
    will-change: opacity;
    transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  #sortStageAmbientVeil.is-visible {
    opacity: 1;
    pointer-events: auto;
  }
}
@media (min-width: 768px) {
  #sortStageAmbientVeil {
    background: radial-gradient(
      ellipse 80% 62% at 50% 48%,
      rgba(15, 23, 42, 0.06) 0%,
      rgba(15, 23, 42, 0.24) 56%,
      rgba(15, 23, 42, 0.44) 100%
    );
  }
}
body.is-sorting-spots #mobileSheetExpandedBody > :not(#spotList):not(:has(#spotList)),
body.is-sorting-spots #mobileSheetFooterTools,
#spotList.rb-sort-mode > :not(#sortTrayBackdrop):not([data-spot-section="included"]) {
  opacity: 0.18 !important;
}
#sortTrayBackdrop {
  border: 1.5px solid rgba(255, 255, 255, 0.98) !important;
  box-shadow:
    inset 0 1.5px 0 #FFFFFF,
    0 32px 68px -12px rgba(15, 23, 42, 0.38),
    0 12px 28px -6px rgba(15, 23, 42, 0.20) !important;
  transform: scale(0.965) translate3d(0, 10px, 0);
}
#sortTrayBackdrop.is-visible {
  transform: scale(1) translate3d(0, 0, 0);
  opacity: 1;
}

/* 2. Quiet Jewelry 頂部 #appHeader 去框降噪（僅開啟氣泡時原地亮起輕量白瓷選中框） */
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
}`
  }
];

const swHunks = [
  {
    name: 'bump CACHE_NAME to v41',
    target: `const CACHE_NAME = 'date-map-shell-v40';`,
    replacement: `const CACHE_NAME = 'date-map-shell-v41';`
  }
];

const agentsHunks = [
  {
    name: 'append BATCH-5-1-PERF-FLOATING-SORT-QUIET-HEADER clause',
    target: `  - **回憶模式與彈窗淨化**：\`body.is-memory-mode\` 全套覆寫暖香檳金頂欄／漸層／凹槽／暖琥珀主鈕與唯讀鎖定，\`toggleMemoryEditUnlock()\` 同步呼叫 \`renderSpotList()\` 更新摘要文案；行程櫃健康時隱藏「後端正常」並以垃圾桶圖示區隔移出紀錄與關閉彈窗；店名套用 \`text-wrap: pretty\`。`,
    replacement: `  - **回憶模式與彈窗淨化**：\`body.is-memory-mode\` 全套覆寫暖香檳金頂欄／漸層／凹槽／暖琥珀主鈕與唯讀鎖定，\`toggleMemoryEditUnlock()\` 同步呼叫 \`renderSpotList()\` 更新摘要文案；行程櫃健康時隱藏「後端正常」並以垃圾桶圖示區隔移出紀錄與關閉彈窗；店名套用 \`text-wrap: pretty\`。

<!-- BATCH-5-1-PERF-FLOATING-SORT-QUIET-HEADER -->
- **Batch 5.1 效能與靜謐精修條款**：
  - **視口快取與局部凍結**：\`js/sheet.js\` 快取 \`cachedViewportW / cachedViewportH / cachedIsMobile\`，嚴禁於 \`touchmove\` / \`rAF\` / \`scroll\` 讀取 \`window.innerWidth\`；\`setMapFrozen()\` 改為操作 \`#interactiveMap[data-map-frozen="1"]\`，禁止切換 \`document.body\` class 觸發全頁 \`UpdateLayoutTree\`。
  - **非作用中分頁凍結**：\`#mobilePaneDetail.is-inactive-pane\` 套用 \`content-visibility: hidden !important\`，僅於水平滑動鎖軸、點擊詳情分頁或觸碰 \`清單｜詳情\` 滑塊時提前喚醒並同步詳情。
  - **獨立懸浮排序與 0ms 抽屜讓道**：行動端進入排序時 \`#sortStageAmbientVeil\` 掛載於 \`document.body\` 呈現周圍徑向羽化暗角、\`#mobileSheetSurface\` 全透明退隱；退出僅對視口內可見卡片執行 \`350ms\` FLIP，並延後完整重繪與 \`saveState()\`；若使用者於退場期間抓住抽屜，\`onBeforeSheetDragStart\` 立即呼叫 \`window.finishSortExitAnimations()\` 讓道。
  - **Quiet Jewelry 頂欄與展開主鈕**：\`#appHeader\` 四顆控制項常態去框（僅 \`aria-expanded="true"\` 亮起白瓷底框），\`#headerShareBtn\` 收斂為輕量低對比樣式；展開態（\`half\`/\`full\`）\`#mobilePrimaryAddSpotBtn\` 採清透白瓷玻璃按鈕＋珊瑚紅字，實心珊瑚紅專留 \`peek\` 態 \`+\` 圓珠。`
  }
];

const results = [
  applyHunks('js/sheet.js', sheetHunks),
  applyHunks('js/app.js', appHunks),
  applyHunks('css/components.css', cssHunks),
  applyHunks('sw.js', swHunks),
  applyHunks('AGENTS.md', agentsHunks)
];

for (const res of results) {
  if (res.relPath.endsWith('.js')) {
    checkJsSyntaxInTemp(res.relPath, res.out);
    console.log(`[syntax ok] ${res.relPath}`);
  }
}

if (isDryRun) {
  console.log('DRY-RUN PASSED: All hunks matched uniquely and JS syntax checks passed.');
} else {
  for (const res of results) {
    fs.writeFileSync(res.fullPath, res.out, 'utf8');
    console.log(`[written] ${res.relPath}`);
  }
  for (const res of results) {
    if (res.relPath.endsWith('.js')) {
      execFileSync(process.execPath, ['--check', res.fullPath], { stdio: 'pipe' });
    }
  }
  console.log('APPLY PASSED: All files written and verified with node --check.');
}
