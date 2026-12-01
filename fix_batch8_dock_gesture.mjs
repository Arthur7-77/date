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
  const tmpFile = path.join(os.tmpdir(), `b8fix_check_${path.basename(relPath)}`);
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

  // 1a. Lock touch-action: none on #mobileSheetFloatHeader so browser never hijacks vertical/horizontal touch gestures on action row
  t = replaceExact(
    t,
`  #mobileSheetFloatHeader {
    --float-back-op: 0;
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 20;
    isolation: isolate;`,
`  #mobileSheetFloatHeader {
    --float-back-op: 0;
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 20;
    isolation: isolate;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;`,
    'css/components.css#floatHeader-touch-action'
  );
  edits++;

  // 1b. Remove base transition: transform on .rb-action-pill & guard :active so it never fights JS morph or sheet drag
  t = replaceExact(
    t,
`    cursor: pointer;
    box-sizing: border-box;
    transition: transform 240ms var(--ease-snappy);
  }
  #mobileSheetActionRow .rb-action-pill:active:not(:disabled) {
    transform: translateY(1px) scale(0.97) !important;
    transition: transform 88ms ease-out !important;
  }`,
`    cursor: pointer;
    box-sizing: border-box;
    touch-action: none;
    transition: none;
  }
  #spotListSection:not(.is-dragging) #mobileSheetActionRow:not(.is-dock-morphing) .rb-action-pill:active:not(:disabled) {
    transform: translate3d(0, 1px, 0) scale(0.97);
    transition: transform 88ms ease-out;
  }`,
    'css/components.css#action-pill-active-guard'
  );
  edits++;

  // 1c. Remove transition: transform 200ms in Batch 7 block (caused b1 to jump +52.5px onto b2 on settle!)
  t = replaceExact(
    t,
`  #mobileSheetActionRow > button.rb-action-pill {
    transition: transform 200ms var(--ease-snappy);
  }`,
`  #mobileSheetActionRow > button.rb-action-pill {
    transition: none !important;
  }`,
    'css/components.css#remove-b7-pill-transition'
  );
  edits++;

  // 1d. Upgrade .is-dock-morphing specificity to #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing
  // so it strictly beats #spotListSection[data-detent="peek"|"half"|"full"] #mobileSheetActionRow #<btn> (3,2,0 > 3,1,0)
  t = replaceExact(
    t,
`/* B. 抽屜操作列單軌三鍵空間交棒（純 GPU clip-path ＋ transform，可中斷無縫倒流） */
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
}`,
`/* B. 抽屜操作列單軌三鍵空間交棒（高權重覆寫離散雙態，純 GPU clip-path ＋ transform，可中斷無縫倒流） */
@media (max-width: 767px) {
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing {
    position: relative !important;
    display: block !important;
    height: 54px !important;
    min-height: 54px !important;
    width: 100% !important;
    filter: drop-shadow(0 6px 12px rgba(15, 23, 42, 0.14));
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing > button.rb-action-pill {
    position: absolute !important;
    top: 0 !important;
    height: 54px !important;
    min-height: 54px !important;
    padding: 0 !important;
    gap: 0 !important;
    flex: none !important;
    justify-content: flex-start !important;
    align-items: center !important;
    border-radius: 0 !important;
    border-color: transparent !important;
    box-shadow: none !important;
    transition: none !important;
    overflow: hidden !important;
    will-change: transform, clip-path;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing > button.rb-action-pill::before {
    border-radius: 22px !important;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobilePrimaryAddSpotBtn {
    left: 0 !important;
    right: auto !important;
    width: var(--dock-w0, 164px) !important;
    min-width: var(--dock-w0, 164px) !important;
    background: var(--lg-gem-bg) !important;
    color: #FFFFFF !important;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobileOptimizeRouteBtn {
    left: 0 !important;
    right: auto !important;
    width: var(--dock-w1, 136px) !important;
    min-width: var(--dock-w1, 136px) !important;
    background: var(--lg-light-primary-bg) !important;
    color: #0F172A !important;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobilePrimaryNavBtn {
    right: 0 !important;
    left: auto !important;
    width: var(--dock-w2, 236px) !important;
    min-width: var(--dock-w2, 236px) !important;
    font-size: 15px !important;
    background: var(--lg-dark-bg) !important;
    color: #F8FAFC !important;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobilePrimaryAddSpotBtn .morph-label,
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobileOptimizeRouteBtn .morph-label,
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing #mobilePrimaryNavBtn .morph-label {
    display: inline-block !important;
    max-width: none !important;
    white-space: nowrap !important;
    transition: none !important;
    will-change: transform, opacity;
  }
  #spotListSection[data-detent] #mobileSheetActionRow.is-dock-morphing > button svg {
    flex-shrink: 0;
    transition: none !important;
    will-change: transform;
  }
}`,
    'css/components.css#dock-morphing-specificity'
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

  // 2a. Tune dockSpring for crisp ~250ms settle + add dockTargetPeek & cachedDockLbls
  t = replaceExact(
    t,
`  const dockSpring = createSpringDriver({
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
`  const dockSpring = createSpringDriver({
    stiffness: 430,
    damping: 40,
    mass: 1,
    maxVelocityPxPerSec: 12,
    settlePosEps: 0.004,
    settleVelEps: 0.02,
    tailDownshiftVelPxPerSec: 0.5,
    motionToken: 'dock-morph'
  });
  let dockMorphT = 0;
  let dockMorphVel = 0;
  let dockMorphGeom = null;
  let dockTargetPeek = true;
  let cachedDockLbls = null;`,
    'js/sheet.js#dockSpring-tuning'
  );
  edits++;

  // 2b. Measure real label widths AFTER adding .is-dock-morphing (cached once) & refine label fade windows
  t = replaceExact(
    t,
`      if (g.icon0) g.icon0.style.transform = \`translate3d(\${tx0.toFixed(2)}px, 0, 0) scale(\${(1 + 0.1 * (1 - c)).toFixed(4)})\`;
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
    }`,
`      if (g.icon0) g.icon0.style.transform = \`translate3d(\${tx0.toFixed(2)}px, 0, 0) scale(\${(1 + 0.1 * (1 - c)).toFixed(4)})\`;
      if (g.lbl0) {
        g.lbl0.style.transform = \`translate3d(\${(tx0 + 6).toFixed(2)}px, 0, 0)\`;
        g.lbl0.style.opacity = clamp01((c - 0.50) / 0.38).toFixed(3);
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
        g.lbl1.style.opacity = clamp01((c - 0.52) / 0.38).toFixed(3);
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
        g.lbl2.style.opacity = clamp01((0.30 - c) / 0.28).toFixed(3);
      }
    }`,
    'js/sheet.js#baton-label-windows'
  );
  edits++;

  t = replaceExact(
    t,
`    if (immediate || prefersReducedMotion()) {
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
    }`,
`    dockTargetPeek = Boolean(targetPeek);
    if (immediate || prefersReducedMotion()) {
      dockSpring.stop();
      dockMorphT = targetT;
      dockMorphVel = 0;
      cleanupDockBatonMorph(actionRow);
      return;
    }
    if (Math.abs(dockMorphT - targetT) < 0.004 && !actionRow.classList.contains('is-dock-morphing')) {
      dockMorphT = targetT;
      return;
    }

    if (!dockMorphGeom || !actionRow.classList.contains('is-dock-morphing')) {
      const btn0 = document.getElementById('mobilePrimaryAddSpotBtn');
      const btn1 = document.getElementById('mobileOptimizeRouteBtn');
      const btn2 = document.getElementById('mobilePrimaryNavBtn');
      if (!btn0 || !btn1 || !btn2) return;

      const W = Math.max(280, cachedViewportW - 32);
      const gap = 8;
      const avail = Math.max(120, W - 44 - gap * 2);
      const w0Exp = Math.round(avail * (1.2 / 2.2));
      const w1Exp = avail - w0Exp;
      const w2Peek = Math.max(88, W - 54 * 2 - gap * 2);

      actionRow.style.setProperty('--dock-w0', \`\${w0Exp}px\`);
      actionRow.style.setProperty('--dock-w1', \`\${w1Exp}px\`);
      actionRow.style.setProperty('--dock-w2', \`\${w2Peek}px\`);
      actionRow.classList.add('is-dock-morphing');

      const icon0 = btn0.querySelector('svg');
      const icon1 = btn1.querySelector('svg');
      const icon2 = btn2.querySelector('svg');
      const lbl0 = btn0.querySelector('.morph-label');
      const lbl1 = btn1.querySelector('.morph-label');
      const lbl2 = btn2.querySelector('.morph-label');

      const navText = lbl2 ? lbl2.textContent : '';
      if (!cachedDockLbls || cachedDockLbls.navText !== navText) {
        cachedDockLbls = {
          navText,
          w0: (lbl0 && lbl0.offsetWidth) ? lbl0.offsetWidth : 54,
          w1: (lbl1 && lbl1.offsetWidth) ? lbl1.offsetWidth : 54,
          w2: (lbl2 && lbl2.offsetWidth) ? lbl2.offsetWidth : 78
        };
      }

      dockMorphGeom = {
        btn0, btn1, btn2,
        icon0, icon1, icon2,
        lbl0, lbl1, lbl2,
        lbl0W: cachedDockLbls.w0,
        lbl1W: cachedDockLbls.w1,
        lbl2W: cachedDockLbls.w2,
        w0Exp, w1Exp, w2Peek
      };
    }`,
    'js/sheet.js#baton-measure-after-class'
  );
  edits++;

  // 2c. Trigger hysteresis-guarded reversible baton-pass live during drawer drag (p >= 0.24 expand, p <= 0.16 collapse)
  t = replaceExact(
    t,
`    if (n.sheet) {
      n.sheet.style.transform = \`translate3d(0, \${clampedY.toFixed(2)}px, 0)\`;
      const nextFullZone = clampedY <= m.midUpper;
      if (nextFullZone !== lastFullZone) {
        lastFullZone = nextFullZone;
        n.sheet.classList.toggle('is-full-zone', nextFullZone);
      }
    }`,
`    if (n.sheet) {
      n.sheet.style.transform = \`translate3d(0, \${clampedY.toFixed(2)}px, 0)\`;
      const nextFullZone = clampedY <= m.midUpper;
      if (nextFullZone !== lastFullZone) {
        lastFullZone = nextFullZone;
        n.sheet.classList.toggle('is-full-zone', nextFullZone);
      }
      if (isMobileViewport() && n.sheet.classList.contains('is-dragging')) {
        if (dockTargetPeek && p >= 0.24) {
          n.sheet.setAttribute('data-detent', 'half');
          if (n.actionRow) {
            lastBarMode = 'half';
            n.actionRow.setAttribute('data-bar-mode', 'half');
          }
          startDockBatonPass(false, false);
        } else if (!dockTargetPeek && p <= 0.16) {
          n.sheet.setAttribute('data-detent', 'peek');
          if (n.actionRow) {
            lastBarMode = 'peek';
            n.actionRow.setAttribute('data-bar-mode', 'peek');
          }
          startDockBatonPass(true, false);
        }
      }
    }`,
    'js/sheet.js#live-drag-hysteresis-baton'
  );
  edits++;

  // 2d. Reset dockTargetPeek in clearDesktopInlineStyles
  t = replaceExact(
    t,
`    dockSpring.stop();
    dockMorphT = 0;
    dockMorphVel = 0;`,
`    dockSpring.stop();
    dockMorphT = 0;
    dockMorphVel = 0;
    dockTargetPeek = true;`,
    'js/sheet.js#reset-dockTargetPeek'
  );
  edits++;

  // 2e. Fix gesture handling on n.floatHeader / #mobileSheetActionRow inside bindVerticalDrag:
  // - Capture-phase click shield whenever finger moved >= 6px (vertical OR horizontal), preventing accidental modal/nav firing!
  // - Forward horizontal drag on n.floatHeader to horizontal pane swipe when expanded!
  // - Forward upward drag on n.floatHeader in FULL detent to n.scrollBody scroll!
  t = replaceExact(
    t,
`    let cachedMetrics = null;
    let pendingY = 0;
    let dragRafId = 0;
    let movedSheet = false;
    const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });`,
`    let cachedMetrics = null;
    let pendingY = 0;
    let dragRafId = 0;
    let movedSheet = false;
    let movedBeyondTap = false;
    let suppressLocalClick = false;
    let suppressLocalTimer = null;
    let floatHorizSwiping = false;
    let floatStartPaneP = 0;
    let floatSwipeStartTs = 0;
    const floatHorizVel = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });
    const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });

    const armLocalClickShield = () => {
      suppressLocalClick = true;
      if (suppressLocalTimer) clearTimeout(suppressLocalTimer);
      suppressLocalTimer = setTimeout(() => {
        suppressLocalClick = false;
        suppressLocalTimer = null;
      }, 260);
    };

    el.addEventListener('click', (e) => {
      if (suppressLocalClick || suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressLocalClick = false;
      }
    }, true);`,
    'js/sheet.js#bindVerticalDrag-click-shield'
  );
  edits++;

  t = replaceExact(
    t,
`      tracking = true;
      mode = 'undecided';
      movedSheet = false;`,
`      tracking = true;
      mode = 'undecided';
      movedSheet = false;
      movedBeyondTap = false;
      floatHorizSwiping = false;`,
    'js/sheet.js#bindVerticalDrag-reset-flags'
  );
  edits++;

  t = replaceExact(
    t,
`      if (mode === 'undecided') {
        if (Math.hypot(dx, dy) < 6) return;
        if ((startedInHorizontalZone && Math.abs(dx) >= Math.abs(dy)) || Math.abs(dx) > Math.abs(dy)) {
          mode = 'horizontal';
          return;
        }
        if (detent === 'full') {
          // FULL 態嚴格鎖死向上拉抽屜：任何上滑一律放行原生捲動；僅「scrollTop <= 0 且明確向下拉 dy > 6」才接管回 HALF
          const atTop = !scrollPaneEl || scrollPaneEl.scrollTop <= 0;
          if (atTop && dy > 6) enterSheetDrag(curY, now);
          else mode = 'native-scroll';
        } else if (!scrollPaneEl || detent === 'peek') {
          enterSheetDrag(curY, now);
        } else {
          if (dy < 0) {
            if (!isAtBottom(scrollPaneEl)) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          } else {
            if (scrollPaneEl.scrollTop > 0) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          }
        }
      }

      if (mode === 'horizontal') { lastY = curY; return; }
      if (mode === 'native-scroll') {
        if (detent === 'full') {
          // 撞底後的殘餘上滑與抖動 stepDy 不得搶成抽屜拖曳；需自觸點起累計明確向下 > 6px 才可在頂端接手
          if (scrollPaneEl && scrollPaneEl.scrollTop <= 0 && curY - startY > 6 && stepDy > 0) {
            enterSheetDrag(curY, now);
          } else {
            lastY = curY;
            return;
          }
        }`,
`      if (mode === 'undecided') {
        if (Math.hypot(dx, dy) < 6) return;
        movedBeyondTap = true;
        if ((startedInHorizontalZone && Math.abs(dx) >= Math.abs(dy)) || Math.abs(dx) > Math.abs(dy)) {
          mode = 'horizontal';
          // 在浮動操作列（非 #mobileExpandedSegmented 內部滑軌）橫滑時，若抽屜已展開則無縫驅動 清單 ⇄ 詳情 切頁
          if (!scrollPaneEl && el === n.floatHeader && !startedInHorizontalZone && detent !== 'peek') {
            floatHorizSwiping = true;
            paneSpring.stop();
            setMotionBusy('pane-swipe', true);
            floatStartPaneP = clamp01(paneProgress);
            floatSwipeStartTs = Date.now();
            floatHorizVel.reset(curX, now);
            const pList = document.getElementById('mobilePaneList');
            const pDetail = document.getElementById('mobilePaneDetail');
            if (pList) pList.classList.remove('is-inactive-pane');
            if (pDetail) pDetail.classList.remove('is-inactive-pane');
            if (expandedPane === 'list') {
              savedScrollTop.detail = 0;
              detailSwipeScrollPinY = n.scrollBody && n.scrollBody.scrollTop > 0 ? n.scrollBody.scrollTop : 0;
              callHook('onBeforeSwipeToDetail');
            } else {
              detailSwipeScrollPinY = 0;
            }
          }
          return;
        }
        if (detent === 'full') {
          // FULL 態嚴格鎖死向上拉抽屜：任何上滑一律放行捲動；僅「scrollTop <= 0 且明確向下拉 dy > 6」才接管回 HALF
          const bodyTop = n.scrollBody ? n.scrollBody.scrollTop : 0;
          const atTop = scrollPaneEl ? scrollPaneEl.scrollTop <= 0 : bodyTop <= 0;
          if (atTop && dy > 6) enterSheetDrag(curY, now);
          else mode = 'native-scroll';
        } else if (!scrollPaneEl || detent === 'peek') {
          enterSheetDrag(curY, now);
        } else {
          if (dy < 0) {
            if (!isAtBottom(scrollPaneEl)) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          } else {
            if (scrollPaneEl.scrollTop > 0) mode = 'native-scroll';
            else enterSheetDrag(curY, now);
          }
        }
      }

      if (mode === 'horizontal') {
        if (floatHorizSwiping) {
          if (e.cancelable) e.preventDefault();
          floatHorizVel.push(curX, now);
          const vx = floatHorizVel.getVelocity(now);
          const spanW = Math.max(240, cachedViewportW || 360);
          const rawP = floatStartPaneP - dx / spanW;
          let dampedP = rawP;
          if (rawP < 0) dampedP = applyRubberBand(rawP * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
          else if (rawP > 1) dampedP = 1 + applyRubberBand((rawP - 1) * spanW * 0.42, SHEET_PHYSICS.rubberBandK) / spanW;
          applySwipeProgress(dampedP, vx, true, 'sync-touch');
        }
        lastY = curY;
        return;
      }
      if (mode === 'native-scroll') {
        // 手指壓在懸浮操作列（#mobileSheetFloatHeader）上於 FULL 態上滑時，代轉捲動下方內容區並自然收折操作列
        if (!scrollPaneEl && el === n.floatHeader && detent === 'full' && n.scrollBody) {
          if (e.cancelable) e.preventDefault();
          if (n.scrollBody.scrollTop <= 0 && curY - startY > 6 && stepDy > 0) {
            enterSheetDrag(curY, now);
          } else {
            n.scrollBody.scrollTop = Math.max(0, n.scrollBody.scrollTop - stepDy);
            syncScrollHairline();
            lastY = curY;
            return;
          }
        } else if (detent === 'full') {
          // 撞底後的殘餘上滑與抖動 stepDy 不得搶成抽屜拖曳；需自觸點起累計明確向下 > 6px 才可在頂端接手
          if (scrollPaneEl && scrollPaneEl.scrollTop <= 0 && curY - startY > 6 && stepDy > 0) {
            enterSheetDrag(curY, now);
          } else {
            lastY = curY;
            return;
          }
        }`,
    'js/sheet.js#bindVerticalDrag-floatHeader-arbitration'
  );
  edits++;

  t = replaceExact(
    t,
`    const finishDrag = () => {
      if (!tracking) return;
      tracking = false;
      if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = 0; }
      if (mode !== 'sheet-drag') { mode = 'undecided'; return; }`,
`    const finishDrag = (e) => {
      if (!tracking) return;
      tracking = false;
      if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = 0; }
      if (movedBeyondTap || movedSheet) {
        armLocalClickShield();
      }
      if (floatHorizSwiping) {
        floatHorizSwiping = false;
        setMotionBusy('pane-swipe', false);
        const endX = (e && e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX : startX;
        const dx = endX - startX;
        const spanW = Math.max(240, cachedViewportW || 360);
        const sampledVx = floatHorizVel.getVelocity(performance.now());
        const fallbackVx = dx / Math.max(1, Date.now() - floatSwipeStartTs);
        const velocity = Math.abs(sampledVx) > 0.01 ? sampledVx : fallbackVx;
        let nextPane = expandedPane;
        if (expandedPane === 'list' && (dx < -spanW * 0.22 || velocity < -0.30)) nextPane = 'detail';
        else if (expandedPane === 'detail' && (dx > spanW * 0.22 || velocity > 0.30)) nextPane = 'list';
        const velPPerSec = (-velocity * 1000) / Math.max(120, spanW);
        setExpandedPane(nextPane, false, {
          fromSwipe: true,
          fromUserGesture: true,
          velocityPPerSec: velPPerSec,
          releaseSpeedPxPerMs: Math.abs(velocity)
        });
        mode = 'undecided';
        return;
      }
      if (mode !== 'sheet-drag') { mode = 'undecided'; return; }`,
    'js/sheet.js#finishDrag-shield-and-horiz'
  );
  edits++;

  checkJsSyntax('js/sheet.js', t);
  saveFile(f, t);
  summary['js/sheet.js'] = edits;
}

// 3. sw.js -> bump CACHE_NAME v43 -> v44
{
  const f = loadFile('sw.js');
  const t = replaceExact(
    f.text,
    `const CACHE_NAME = 'date-map-shell-v43';`,
    `const CACHE_NAME = 'date-map-shell-v44';`,
    'sw.js#CACHE_NAME'
  );
  checkJsSyntax('sw.js', t);
  saveFile(f, t);
  summary['sw.js'] = 1;
}

console.log(JSON.stringify({ mode: isDryRun ? 'dry-run' : 'applied', summary }));
