# Batch 5.1 施工規格書（效能瓶頸修復 ＋ 靜謐頂欄與懸浮排序視窗精修）

## 0. Phase 0 基線效能診斷摘要（`390×844` DPR `3`、Touch、12 站點）

### 場景 A：冷啟動抽屜全展開（Peek → Full 單指上甩）
- **實測數據**：`avgFps: 96.8`、`maxFrameMs: 69.5ms`、`framesOver16: 8`、`framesOver33: 7`
- **Long Tasks（`ThreadControllerImpl::RunTask >= 16ms`）**：**6 筆**（`64.69ms`、`56.59ms`、`50.77ms`、`49.99ms`、`42.98ms`、`34.80ms`）
- **關鍵瓶頸**：
  1. `UpdateLayoutTree` 達 **176 次 / 260.44ms**（單次最高 **36.39ms**，影響 `2,199–2,512` 個節點）。主因為 `js/sheet.js` 在 `touchmove`、`rAF`、`scroll` 中高頻呼叫 `isMobileViewport()`（讀取 `window.innerWidth`）與 `getDetentMetrics()`（讀取 `window.innerHeight`），在樣式或 class 變更後立刻觸發全頁強制重算樣式。
  2. `setMapFrozen()` 切換 `document.body.classList.toggle('is-map-frozen')`，於 Full 落地瞬間觸發 `36.39ms` 全頁 `UpdateLayoutTree` 並喚醒 Tailwind Play CDN `MutationObserver`。
  3. `renderHighFreqFrame()` 拖曳期間無狀態守衛重複寫入 `is-full-zone`、`is-full-lifted`、`is-hidden-tools`。
  4. `#mobilePaneDetail.is-inactive-pane` 僅設 `height: 0; visibility: hidden`，未使用 `content-visibility: hidden`，且 `viewport` `pointerdown` 在垂直拖曳清單時也預先呼叫 `onBeforeSwipeToDetail()`。
  5. `scheduleGpuLayerPrewarm()` 未預熱 `#mobileSheetSurface` 與前 5 張卡片合成層，且 `#spotList > [data-spot-id]` 僅於 `@supports not` 才設定 `contain: layout style`。

### 場景 B：退出排序工作台 → `80ms` 內立即拉動抽屜
- **實測數據**：`avgFps: 116.8`、**`maxFrameMs: 118.1ms`**、`framesOver16: 2`、`framesOver33: 1`
- **Long Tasks（`>= 16ms`）**：**2 筆**（**`88.77ms`** 撞進抽屜拖曳、`31.55ms` 於點擊「完成」當下）
- **併發動畫與重排**：`animsImmediatelyAfterExit: 31`、`animsAtDragStart: 42`、`Layout: 36 次 (16.28ms)`、`UpdateLayoutTree: 195 次 (179.04ms)`、`Forced Style/Layout: 140`
- **關鍵瓶頸**：
  1. `exitWorkbench()` 同步呼叫 `reorderIncludedByIds()` → `renderAll()` + `saveState()`（整包重建 DOM、重繪地圖與寫入儲存），直接卡死點擊幀。
  2. `playFlip()` 對全部 12+ 張卡片（含視口外）交錯讀寫 `getBoundingClientRect()` 與 `animate()`，產生 31→42 個併發動畫。
  3. `js/sheet.js` `bindVerticalDrag` 在 `pointerdown` / `touchstart` 缺乏 0ms 優先讓道鉤子，無法即時 `.finish()` 殘留退場動畫與取消 `bloomTimer`。
  4. `sheet.js:1323` scroll 同步讀取 `isMobileViewport()` 觸發 `19.54ms` `UpdateLayoutTree`，`bloomTimer`（`55ms`）再觸發 `22.59ms` `UpdateLayoutTree`。

---

## 1. 真實 DOM 與層級對齊
- **Z-index 層級**：`.rb-map-canvas-stage (1)` < `#appHeader (20)` < `#mobileSheetScrim (25)` < `#sortStageAmbientVeil (28, 行動端掛於 document.body)` < `#spotListSection (30)` < `#headerPopoverBackdrop (58)` < `#appHeader.has-open-dropdown (60)` < `#headerPopoverPortal (65)` < `.rb-sort-float-layer (88)`。
- **抽屜連續形變變數**：`--drawer-p`（`0..1`）、`--drawer-p-low`（`0` 於 peek → `1` 於 half/full）、`--drawer-p-high` 寫入 `#mobileSheetActionRow`；`peekMinPx: 168`、`peekMaxPx: 188`。
- **頂部控制項**：`#syncStatusPillBtn`、`#datePickerDropdownBtn`、`#dateHoursStatusBtn`、`#roleSwitcherPillBtn` 透過 `openCustomDropdown()` 切換 `aria-expanded="true"`；`#headerShareBtn` 為獨立按鈕。

---

## 2. Batch 5.1 五大施工項目

### 項目一：排序工作台升級「獨立懸浮視窗 ＋ 周圍徑向羽化」＋「溫和退場與抽屜 0ms 優先讓道」
- **托盤祖先免疫**：所有排序縮退選擇器維持 `:not(#spotList):not(:has(#spotList))`，嚴禁無祖先保護的 `:not(#spotList)`。
- **獨立懸浮視窗**：
  - 行動端進入排序時，`#sortStageAmbientVeil` 掛載於 `document.body`（`position: fixed; inset: 0; z-index: 28`），呈現中心通透、四周柔和羽化壓暗地圖的徑向暗角遮罩。
  - 行動端 `body.is-sorting-spots #mobileSheetSurface` 設為全透明無邊框無陰影無模糊，`body.is-sorting-spots #mobileSheetScrim` 保持 `opacity: 0`，徹底消除頂部空灰橫條與雙層霧斑。
  - `#sortTrayBackdrop` 強化為獨立懸浮白瓷視窗（`scale(0.965) -> 1`、`1.5px` 瓷白高光邊框、雙層冷深藍立體陰影）。
- **溫和退場 ＋ 0ms 抽屜讓道**：
  - `playFlip()` 先批次讀取所有 `getBoundingClientRect()` 再寫入動畫，並於退場時啟用 `viewportOnly: true`（僅動畫視口上下 `±48px` 內可見卡片，其餘靜態到位），退場時間 `350ms`、`cubic-bezier(0.22, 1, 0.36, 1)`。
  - `exitWorkbench()` 僅做輕量記憶體順序更新與 badge/summary 原地更新，將完整 `renderSpotList / renderTimeline / renderPreview / renderMapMarkers / saveState` 延後至退場動畫結束後（`380ms`）；若使用者中途抓住抽屜，`sheet.js` `bindVerticalDrag` `pointerdown`/`touchstart` 立即透過 `onBeforeSheetDragStart` 呼叫 `window.finishSortExitAnimations()`，瞬間 `.finish()` 殘留 FLIP 動畫、取消 `bloomTimer`，並將延後存檔交由 `onMotionIdle()` 於抽屜靜止後執行。

### 項目二：冷啟動抽屜全展開流暢化
- **視口快取**：`js/sheet.js` 快取 `cachedViewportW / cachedViewportH / cachedIsMobile`，僅於 `init()` 與 `handleViewportResize()` 更新，消除 `touchmove` / `rAF` / `scroll` 中的 `window.innerWidth` 強制重排。
- **局部凍結地圖**：`setMapFrozen()` 改為操作 `#interactiveMap[data-map-frozen="1"]`，不再切換 `document.body.classList` 引發全頁 `UpdateLayoutTree`。
- **狀態變更守衛**：`renderHighFreqFrame()` 與 `snapToDetent()` 僅在狀態實際跨越門檻時才寫入 class / attribute。
- **凍結非作用中分頁**：`#mobilePaneList.is-inactive-pane, #mobilePaneDetail.is-inactive-pane` 加上 `content-visibility: hidden !important`；移除 `viewport` `pointerdown` 對 `onBeforeSwipeToDetail()` 的急切呼叫，僅於水平軸鎖定、點擊詳情分頁或觸碰 `清單｜詳情` 滑塊時才解除 `is-inactive-pane` 並同步詳情。
- **GPU 預熱 ＋ 單卡隔離**：`#spotList > [data-spot-id]` 直接套用 `contain: layout style`；`scheduleGpuLayerPrewarm()` 於 `requestIdleCallback` 預熱 `#mobileSheetSurface` 與前 5 張卡片合成層（2 rAF 後清除卡片 `will-change`）。
- **全開態暫停地圖重繪**：`onMapFreezeChange(true)` 停用 Leaflet 互動並暫緩非必要 `focusSpotPairOnActiveMap` / `scheduleMapFocus` / `updateInteractiveMap`，離開 `full` 後補刷。

### 項目三：頂部 `#appHeader` 與展開主鈕降噪（Quiet Jewelry）
- `#appHeader` 4 顆控制項常態去框（透明背景與邊框、降低箭頭對比 `0.45`、弱化分隔線），僅在 `aria-expanded="true"` 時原地亮起白瓷選中底框；`#headerShareBtn` 收斂為輕量低對比樣式。
- 展開態（`data-bar-mode="half"` / `"full"`）`#mobilePrimaryAddSpotBtn` 改為清透白瓷玻璃按鈕（珊瑚紅 `+` 圖示與文字），實心珊瑚紅專留給 `peek` 態 `+` 圓珠。

### 項目四：底部 `54px → 44px` 厚重操作列連續形變
- 維持 `#mobileSheetActionRow` 以 `--b5-peek-t: calc(1 - var(--drawer-p-low, 1))` 與 `--b5-dock-h: calc(44px + 10px * var(--b5-peek-t, 0))` 驅動連續形變，嚴禁任何靜態 `[data-detent="peek"]` 鎖死，`peekMinPx/MaxPx = 168/188`。

### 項目五：全開防幽靈空白 ＋ 回憶暖金與彈窗淨化
- 維持 Batch 5 已實作之 `--sheet-scroll-pad` 雙重歸零鎖、`10px` 收折羽化、`body.is-memory-mode` 暖香檳金覆寫與唯讀鎖、行程櫃/角色彈窗淨化與 `text-wrap: pretty`。

---

## 3. 雙視角與紅線自審
- **減法紅線**：不新增 `< 清單` 返回鈕、不動態置換抽屜頂欄標題、不加教學小字。
- **效能紅線**：單層 `backdrop-filter` 預算；排序無 `filter: blur()`；無 `rgba(0,0,0,...)`；無 `box-shadow` 動畫；所有 `:hover` 包於 `@media (hover: hover) and (pointer: fine)`。
