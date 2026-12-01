# 約會地圖（Date Map）PWA — Agent 開發守則

## 1. 專案定位與檔案分工
Zero-Build 原生 HTML / CSS / ES Modules 行動端 PWA（雙人即時共編約會行程，支援 60Hz/120Hz）。**禁止引入打包工具（Vite/Webpack）或安裝 npm 依賴。**

- `index.html`：主版面、抽屜、詳情頁、新增地點彈窗與極速匯入卡結構
- `css/tokens.css`：四層空間光學材質唯一變數來源（必須最先載入）
- `css/theme.css`：基礎色票、四階油墨字階與回憶模式（`body.is-memory-mode`）
- `css/components.css`：元件排版與響應式規則
- `js/app.js`：Firebase 同步、Worker `/resolve` 解析、地圖與詳情頁渲染
- `js/sheet.js`：底部三段抽屜（Peek / Half / Full）與左右切頁
- `js/carousel.js`：純 GPU 虛擬無限環形站點軌道
- `js/vrr-physics.js`：Web VRR 解析解彈簧、WAAPI 微互動、FLIP 與震動引擎
- `js/icons.js`：全站唯一 Inline SVG 圖示庫（禁止用 Emoji 或文字假圖示）
- `js/pwa.js` / `sw.js`：房號無重整還原、PWA `share_target` 與靜態殼層快取

> **條件讀取**：僅在修改 UI 材質、光影、手勢、震動或動畫物理時，先查閱 [`LIQUID_GLASS.md`](LIQUID_GLASS.md) 並優先複用 `css/tokens.css` 與 `js/icons.js`。若本檔「最新覆寫條款」與 `LIQUID_GLASS.md` 有異，以本檔與當前任務規格書為準。

---

## 2. 絕對效能與架構紅線（不可違反）
1. **Blur 預算**：僅直接懸浮於地圖上方的最外層外殼（頂欄、底部抽屜外殼、浮動控制島、Modal/Popover 外殼、黑曜石動態島）允許 `backdrop-filter`。**抽屜與彈窗內部的任何按鈕、卡片、資訊磚嚴禁疊加第二層 `backdrop-filter`**。
2. **純 GPU 零重排**：拖曳、收合、切頁與排序動畫只准操作 `transform` / `opacity` / `clip-path`，嚴禁動畫 `height` / `max-height` / `margin` / `padding` / `top`；JS 彈簧運行期間禁止混掛 CSS `transition: transform`。
3. **禁用清單**：
   - 嚴禁 SVG `feDisplacementMap` 濾鏡、View Transitions API、CSS `animation-timeline: scroll()`。
   - 嚴禁純黑陰影 `rgba(0, 0, 0, ...)`（一律使用冷石板 `rgba(15, 23, 42, ...)` 或語意色暈）。
   - 嚴禁原生 `<select>`（一律用雙模光學滑選器 `#lgScrubPickerPopover`）。
   - 嚴禁清單卡片 `Swipe-to-Action`（水平滑動專屬於 `sheet.js` 切換清單 ↔ 詳情），亦不可將 `carousel.js` 改回原生 `scroll-snap`。
4. **原地 DOM 補丁與同步鎖**：
   - 投票、納入、切站等狀態更新須原地修補 DOM，禁止重寫按鈕 `innerHTML` 斬斷動畫。
   - 嚴守 `isMotionBusy` 鎖：動畫或拖曳期間 Firebase 遠端快照先入佇列，靜止後才套用。
5. **最新覆寫條款（Post-R3 / R4）**：
   - 投票與納入開關（`.rb-toggle-btn`）不套用 CSS `:active` 縮放，改由 `pointerdown` 輕壓接單段 WAAPI 釋放，且 `:hover` 限縮於 `@media (hover: hover) and (pointer: fine)`，避免行動端兩段回彈與黏滯態。
   - 詳情頁輪播僅保留單層 `.detail-carousel-card.is-active`，停用重疊的 `.detail-carousel-hero-frame`。
   - 詳情頁店家資訊磚採動態隱藏：無價位或無上一站距離時隱藏該磚，所在區域副標顯示真實街路地址。
   - **全開態操作列（覆寫 `LIQUID_GLASS.md` 第三章第 4 節的 1:1 `effectivePush`）**：`#mobileSheetSurface.is-actions-tucked` 單一狀態 class 驅動 `#mobileSheetFloatHeader` 的 CSS `transform` 過渡，捲動期不得逐幀寫入 inline transform。僅 `detent === 'full'` 且向下累計捲動 `>= 18px`（`scrollTop > 28`）收起；離開 FULL、`scrollTop <= 12`、有效區間內向上累計 `>= 20px`、輕點 `#mobileSheetHandle` 展開。FULL 態嚴禁由內容區上滑拉動抽屜，僅 `scrollTop <= 0` 且明確下拉 `dy > 6` 才可接管回 HALF。收起時以 `#mobileSheetTuckedRim`（夾層微光縫，零 `backdrop-filter`）提示。
   - **排序模式（`.rb-sort-mode`）**：允許對「靜止遠景」進入時一次性套用**固定半徑** `filter`，嚴禁逐幀改寫半徑、嚴禁僅以低 `opacity` 洗白遠景；分區為遠景 `#mobileSheetHandle > *`、`#mobileSheetFooterTools` → `blur(6px) brightness(0.90)`，鄰近 `#mobileSheetFloatHeader`、`#routeDistanceSummaryBar`、候選區 → `blur(2.5px) brightness(0.95)`，並搭配 `#sortDepthScrim` 漸變冷暗幕（近處 `0.14` → 頂底 `0.30`）。已納入站點浮於絕對定位、冷石板微暗底的 `#sortTrayBackdrop` 托盤上（不搬移 DOM、不破壞 FLIP），落點槽 `.lg-trough` 顯示即時情境文案，拖曳具 `±1.2deg` 速度微傾、`< 22px` 近距磁吸、鬆手卡榫沉降與上下鄰居 `±2.5px` 微震。把手 `≡` 採 180ms 蓄力（位移 `> 6px` 或提早放開即取消），平時 `touch-action: pan-y`，進入排序後 `none`。
   - **詳情頁 R5 幾何與資訊架構**：`想去／已納入` 為 `44px × 14px` 圓角、`Google／Apple 地圖` 為 `44px × 15px` 圓角（同心圓角方塊，頂部全域三顆主鈕維持 `999px` 膠囊）；`#menuCheckBtn` 不加裝飾性小圓點。店家資訊為 Apple Maps 固定 3 欄指標橫帶（星等｜價位｜動線，無資料以 `—` 佔位、結構恆定）＋ 完整地址列（`台／臺` 正規化比對清洗）＋ 電話列；同步狀態燈在星等／地址／電話任一缺漏時不得顯示「已完整同步」。右抽屜輪播 `.detail-carousel-card` 鎖死等寬 `min(64vw, 236px)`，僅輪播膠囊內套用短名清洗（剝除 `-`、`｜`、`|`、`（`、`(` 之後副標）。
   - **清單選中態與資訊列**：`.rb-spot-card.is-selected` 禁用紅框與紅暈，改純白＋柔影＋左側 `3px` 珊瑚標條；卡片資訊列以每項前置分隔點（`.rb-meta-item::before`）搭配容器 `overflow` 裁切，禁止行尾懸空 `·`。

---

## 3. 資料契約與防退化清單
- **唯一 5 大標準分類（對齊 Cloudflare Worker）**：`咖啡甜點`、`美食餐廳`、`逛街散步`、`景點玩樂`、`其他地點`。
- **不可退化功能**：
  - Worker `/resolve`、`/expand`、`/hours` 解析與 5 分類回填。
  - `sw.js` 外部網域直通放行與 `navigate` 請求 `{ ignoreSearch: true }`（保護 `share_target`）。
  - 雙平台震動（iOS Safari `label.click()` 僅限同步手勢事件內呼叫）、固定雙角色（`p1`/`p2`）、雙頁獨立捲動記憶。
- **收尾必做**：凡修改 HTML / CSS / JS，必須將 `sw.js` 的 `CACHE_NAME` 版本號遞增 `+1`，確保手機 PWA 立即更新快取。

<!-- R1-R7-UX-AUDIT-OVERRIDES -->
- **UX 審視修復條款（R1–R7）**：
  - **極速匯入琉璃卡（`#shareQuickImportModal`）**：`quickImportSpring.start()` 必須使用 `onHighFreq` / `onSettle`，嚴禁誤寫 `onUpdate` / `onComplete`；琉璃卡顯示與確認加入期間靜音動態島，手動新增彈窗解析僅於 `error` / `warning` 觸發動態島。
  - **清單 ⇄ 詳情 ⇄ 大頭針導覽閉環**：行動端點擊清單卡片或地圖大頭針一律優雅停靠 `half` 並滑進 `detail` 頁（行動端停用原生 `InfoWindow` / Popup）；頁碼切換器採輕量雙字膠囊（`清單｜詳情`），全開收合鈕文案為「回地圖」。
  - **清單卡片減法與誤觸防護**：清單卡片不放 `Google ↗ / Apple ↗` 雙鈕與直接刪除鍵，底列採 `pl-[28px]` 對齊標題垂直掃描線；刪除操作收進編輯彈窗底部並須兩段確認；`≡` 把手蓄力為 `110ms`。
  - **詳情頁與彈窗一致化**：移除營業時間旁重複 `#retryHoursBtn`；`#menuCheckBtn` 附帶路線開關軌道以區隔投票鍵；營業彈窗採 Inset Grouped 並提供多時段「含午休」琥珀預警；四個頂部氣泡一律置於 `#headerPopoverPortal`（脫離 `#appHeader` 防雙層 Blur 與透字），抽屜內滑塊嚴禁任何 `backdrop-filter`。

<!-- BATCH-1-HOTFIX-OVERRIDES -->
- **Batch 1 修正條款**：
  - **頂部氣泡層級**：`.rb-header-popover` 不得宣告 `top: calc(100% + 8px) !important`，以免覆寫 `#headerPopoverPortal` 動態計算的 `menu.style.top`；層級鎖定為 `#headerPopoverBackdrop (58) < #appHeader.has-open-dropdown (60) < #headerPopoverPortal (65)`。
  - **極速匯入琉璃卡（`#shareQuickImportModal`）**：底部保留「取消」與「加入」雙鍵；確認加入預設 `checked: true` 直接排入路線；開啟期間掛載 `body.is-quick-import-open` 使底層抽屜純 GPU 退隱防漏字；`parseShareIntentFromSearch` 與 `captureInitialShareIntent` 須經 `normalizeDuplicateQuerySearch` 處理雙 `?` 容錯；`.rb-qi-cat-strip` 維持左右羽化遮罩。
  - **清單卡片**：底列移除多餘向右箭頭 `>`。

<!-- BATCH-2-HALF-SCROLL-AND-GUIDE-OVERRIDES -->
- **Batch 2 修正條款（半開完整捲動 ＋ 操作列摺疊指引）**：
  - **半開底部補償距**：`#mobileSheetScrollBody` 於 `detent === 'half'` 必須動態套用 `--sheet-scroll-pad: yHalf`（`padding-bottom: calc(var(--sheet-scroll-pad, 0px) + 28px + env(safe-area-inset-bottom, 0px))`），確保半開態清單與詳情頁皆可完整捲到底部（含地圖按鈕與雙人留言），進入 `full` 或 `peek` 時歸零並即時同步收折態。
  - **全／半開雙態操作列摺疊**：`#mobileSheetSurface.is-actions-tucked` 同步支援 `half` 與 `full`（僅 `peek` 態強制展開）；點卡片或地圖大頭針切入詳情頁時，一律保留操作列不硬藏，於切頁落地後以 120Hz `guideDetailToInfoCard()` 平順捲動對準 `#storeInfoMicroCard`（保留 `22px` 避開頂部 `24px` 羽化遮罩）並自然觸發摺疊動畫與微光縫；橫滑中途或捲動期間遇觸控 0ms 打斷；自留言區回對齊資訊卡不誤彈操作列；手動左右滑動切頁保留原捲動位置。
  - **資訊卡脈絡**：`#microCardTitle` 動態顯示當前站點短名，避免捲過輪播或連續點圖釘時遺失店名脈絡。

<!-- BATCH-3-UNDO-ISLAND-MORE-MENU-NAV-A -->
- **Batch 3 修正條款（動態島復原中樞 ＋ `⋯` 原地選單 ＋ 導航偏好方案 A）**：
  - **動態島統一復原中樞**：`#statusMicroPill` 支援 `tag` 識別（`dismissStatusMicroPillByTag` 防誤殺其他提示）與底緣 `2px` 純 GPU WAAPI 倒數細線（`scaleX(1 -> 0)`）。順路排程 10 秒復原與刪除站點 5 秒復原一律走動態島，禁止恢復 DOM 復原橫幅或 `setInterval` 跳秒。
  - **`⋯` 原地選單與刪除復原**：清單卡片右下角與詳情頁右上角統一使用 `⋯` 開啟頂層 `#spotActionMenuPopover`（編輯地點 / 刪除地點，嚴禁置於抽屜內疊加 Blur）；刪除採單擊即刪＋動態島 5 秒 FLIP 一鍵復原（`undoDeleteSpot`），不跳編輯彈窗二次確認。
  - **導航偏好方案 A**：清單頁尾移除 `#mobileNavProviderSegmented`，僅留交通方式滑塊；未曾自選前主導航鈕顯示「開始導航」，首次點導航於 `#navProviderPromptModal` 選一次並同步觸發導航（防行動瀏覽器攔截彈窗），之後統一於右上角 `#roleSwitcherPopover` 內「本機預設導航」修改。

<!-- BATCH-4-SORT-WORKBENCH-BOUNDS -->
- **Batch 4 修正條款（排序托盤物理界線 ＋ 方案 A 連續排序工作台）**：
  - **雙重物理界線防破圖**：排序浮空卡活動範圍鎖定於托盤首末站 `[minSlotCenter, maxSlotCenter]`（並夾限於可視軌道），越界採 `applyRubberBand` 限幅 `±12px`；邊緣自動捲動僅在首／末站確實超出可視軌道時觸發；短清單進場自動框景使整塊托盤完整落於安全區，`#mobileSheetFloatHeader` 以純 GPU `transform/opacity` 暫隱避免遮擋托盤頂部。
  - **方案 A 連續排序工作台**：維持「長按 `≡` 把手（175ms 蓄力）」為唯一入口杜絕邊緣誤觸；放手落槽後停留於托盤（`phase = 'workbench'`），短清單整條 `0ms` 即觸即拖、長清單把手 `0ms` 即拖且左側保留垂直捲動；托盤頂部採「左側狀態（調整順序／已變更）＋ 右側『完成』膠囊」，支援點「完成」、點托盤外暗幕（捕獲攔截防誤觸底層）或按 `Esc` 退出並一次性寫入 Firebase。

<!-- BATCH-5-DEPTH-DOCK-MEMORY-POLISH -->
- **Batch 5 修正條款（全開防空白 ＋ 54px 厚重連續形變 ＋ Z 軸排序景深 ＋ 回憶暖金統一）**：
  - **減法紅線**：詳情頁捲動維持原頂欄結構，嚴禁為了引導而新增「< 清單」或動態置換抽屜頂欄標題；尊重使用者透過探索習得的左右切頁與輕點標題展開手勢。
  - **全開防幽靈空白**：`snapToDetent()` 離開 `half` 瞬間即刻清除 `--sheet-scroll-pad`（配合 `[data-detent="full"|"peek"]` CSS 歸零鎖）；摺疊態捲動頂部羽化收斂為 `10px`。
  - **底部厚重操作列**：`peek` 態操作列按鈕高度為 `54px`（圓潤厚實底緣投影），`#mobileSheetActionRowWrap` 固定 `54px` 高度並於 `#mobileSheetActionRow` 隨抽屜形變進度連續過渡至 `44px`（搭配 `flex-basis: var(--b5-dock-h)` 維持圓珠比例、絕不於拖曳期以 `data-detent` 鎖死，`peekMinPx/MaxPx = 168/188`）；`#mobileSheetFloatHeader` 採 `contain: layout style` 鎖定隔離不影響清單排版。
  - **排序 Z 軸空間景深**：排序期間禁止對 `#mobileSheetHandle` 與背景疊加第二層模糊（已移除舊版 `filter: blur` 與 `scale: 0.97`）；採四層 Z 軸透視（Z-1 環境無模糊縮退 `scale(0.955)` ＋ `:not(#spotList):not(:has(#spotList))` 祖先免疫 ＋ 純 GPU 壓光幕 `#sortStageAmbientVeil` → Z0 白瓷托盤前浮 `scale(0.97) -> 1` 長距立體投影 → Z-0.2 內凹卡槽 → Z+1 指尖浮空卡）。
  - **回憶模式與彈窗淨化**：`body.is-memory-mode` 全套覆寫暖香檳金頂欄／漸層／凹槽／暖琥珀主鈕與唯讀鎖定，`toggleMemoryEditUnlock()` 同步呼叫 `renderSpotList()` 更新摘要文案；行程櫃健康時隱藏「後端正常」並以垃圾桶圖示區隔移出紀錄與關閉彈窗；店名套用 `text-wrap: pretty`。

<!-- BATCH-5-1-PERF-FLOATING-SORT-QUIET-HEADER -->
- **Batch 5.1 效能與靜謐精修條款**：
  - **視口快取與局部凍結**：`js/sheet.js` 快取 `cachedViewportW / cachedViewportH / cachedIsMobile`，嚴禁於 `touchmove` / `rAF` / `scroll` 讀取 `window.innerWidth`；`setMapFrozen()` 改為操作 `#interactiveMap[data-map-frozen="1"]`，禁止切換 `document.body` class 觸發全頁 `UpdateLayoutTree`。
  - **非作用中分頁凍結**：`#mobilePaneDetail.is-inactive-pane` 套用 `content-visibility: hidden !important`，僅於水平滑動鎖軸、點擊詳情分頁或觸碰 `清單｜詳情` 滑塊時提前喚醒並同步詳情。
  - **獨立懸浮排序與 0ms 抽屜讓道**：行動端進入排序時 `#sortStageAmbientVeil` 掛載於 `document.body` 呈現周圍徑向羽化暗角、`#mobileSheetSurface` 全透明退隱；退出僅對視口內可見卡片執行 `350ms` FLIP，並延後完整重繪與 `saveState()`；若使用者於退場期間抓住抽屜，`onBeforeSheetDragStart` 立即呼叫 `window.finishSortExitAnimations()` 讓道。
  - **Quiet Jewelry 頂欄與展開主鈕**：`#appHeader` 四顆控制項常態去框（僅 `aria-expanded="true"` 亮起白瓷底框），`#headerShareBtn` 收斂為輕量低對比樣式；展開態（`half`/`full`）`#mobilePrimaryAddSpotBtn` 採清透白瓷玻璃按鈕＋珊瑚紅字，實心珊瑚紅專留 `peek` 態 `+` 圓珠。

<!-- BATCH-6-POLISH-HOVER-FENCE -->
- **Batch 6 修正條款（排序景深穿幫修復 ＋ 房間彈窗淨化 ＋ 詳情頁減法 ＋ 全站 hover 防護）**：
  - **排序單層壓光幕**：排序期間僅 `#sortStageAmbientVeil` 作為唯一環境壓光幕（鋪滿 `#mobileSheetSurface` 含頂部圓角）；`#sortDepthScrim` 與抽屜 `::before/::after` 暗帶已停用。退後選擇器錨定 `#mobileSheetExpandedBody > :not(#spotList)`，嚴禁再以 `#mobilePaneList` 為錨點（會連同托盤一併壓暗）；桌機端壓光幕掛載於 `#spotListSection`。
  - **後端按鈕僅離線顯示**：`#backendHealthBtn` 預設 `is-backend-healthy` 隱藏，僅 `offline` 態顯示「連線異常・重試」；房間彈窗列表移除鈕採垃圾桶圖示，不與關閉 `×` 撞符號。
  - **詳情頁收斂**：`#microCardTitle` 固定為「店家資訊」（覆寫 Batch 2 的動態店名標題，店名由輪播承擔）；`#microCardFooterRow` 僅於讀取中或資料缺漏時顯示，正常態不出現同步文案；導航收斂為單一主鍵（未選偏好顯示「在地圖中開啟」並於點擊時詢問，選完同一手勢開啟），次選圖資與「更新店家資訊」收進 `#spotActionMenuPopover` 的 `⋯` 選單（`.rb-spot-action-detail-only`，清單卡片隱藏）；留言列為內嵌 34px 圓箭頭的一體化膠囊。
  - **回憶模式唯讀雙重鎖**：CSS 覆寫之外，`toggleSpotCheck`／`toggleVote`／`optimizeRouteOrder` 入口皆以 `isMemoryReadOnly()` 攔截；選擇器必須對應實際 DOM（清單 `[data-card-vote-btn]`、詳情 `#menuVoteBtn`／`#menuCheckBtn`），勿再使用不存在的 `toggleSpotVote`／`.rb-vote-pill` 作為鎖定目標。
  - **選擇器錨點紅線**：`data-detent` 掛載於 `#spotListSection`，CSS 歸零鎖一律以 `#spotListSection[data-detent="…"]` 書寫，勿寫 `#mobileSheetSurface[data-detent]`。
  - **Hover 媒體防護**：所有 `:hover` 規則必須包於 `@media (hover: hover) and (pointer: fine)` 內（`tokens.css` 與 `components.css` 不得有裸露 `:hover`），避免觸控裝置黏滯態；新增 hover 樣式時一併包裹，勿改動規則內色值。

<!-- DEFAULT-SIMULATION-DEVICES -->
- **預設模擬機型規範（`agent-browser` 與行動端實測）**：
  - 凡執行介面佈置檢查、截圖驗證、互動手勢或捲動效能錄製，一律固定同時涵蓋以下兩款目標機型（均啟用觸控模擬）：
  - **Samsung Galaxy S25 Ultra（S25U）**：`412 × 892`（DPR `3.5`，Android 15 Chrome Mobile UA，觸控；必要時可另檢 One UI 預設縮放 `384 × 832`）。
  - **iPhone 15 Pro（i15 Pro）**：`393 × 852`（DPR `3`，iOS Safari Mobile UA，觸控；支援裝置預設時可使用 `"iPhone 15 Pro"`）。

<!-- BATCH-7-HEADER-DOCK-SYNC-POLISH -->
- **Batch 7 修正條款（頂欄階層 ＋ 離散雙態操作列 ＋ 翻頁同幀同步）**：
  - **頂欄微凹冷霧與四鈕激活統一（覆寫 Batch 5.1 頂欄去框條款）**：`#appHeader` 四顆觸發鈕（`#syncStatusPillBtn`、`#datePickerDropdownBtn`、`#dateHoursStatusBtn`、`#roleSwitcherPillBtn`）與 `#headerShareBtn` 常態採低對比微凹冷霧膠囊底（`rgba(15, 23, 42, 0.055)` ＋ 細內陰影），`#headerDateModule` 外殼透明去分隔線；四顆觸發鈕於 `aria-expanded="true"` 時以相同選擇器權重亮起一致白瓷選中框。
  - **恆定珊瑚紅主鈕與離散雙態操作列（覆寫 Batch 5.1 展開白瓷 & Batch 5 連續形變條款）**：`#mobilePrimaryAddSpotBtn` 於 `peek` / `half` / `full` 全態維持品牌珊瑚紅實心底＋白字；`#mobileSheetActionRow` 移除拖曳期逐幀縮放，改錨定 `#spotListSection[data-detent]` 離散雙態（`peek` 為 `54px` 圓角長方體 `border-radius: 18px`，`half`/`full` 為 `44px` 圓扁膠囊 `999px`），切換點僅以純 GPU WAAPI 微沉降過渡。
  - **指示器零越界與同幀翻頁**：`#mobileExpandedTabIndicator` 採 `top/bottom: 2px`、`width: calc(50% - 3px)` 與實測 `travelPx` 夾限；`applySwipeProgress()` 同步驅動分頁軌、滑塊與頁籤 `is-active`；`js/carousel.js` 於點擊或拖曳過閾值當下即刻同幀觸發 `onSelectSpot`，配合 `playDetailDepthRise` 零延遲同向短距滑移淡入與原地選中態修補。
  - **巡檢收斂**：清單卡片採 `.rb-card-head` + `.rb-card-title-group` 防長店名孤字斷行；`.rb-spot-card.is-selected::before` 改為左側居中 `3.5px × 36px` 圓頭豎條；`#headerDepthFrost` 移除 `backdrop-filter` 改為無模糊 Z 軸壓暗。

<!-- BATCH-8-HEADER-BATON-MOMENTUM-EYEBROW -->
- **Batch 8 修正條款（頂欄兩層重構 ＋ 操作列空間交棒 ＋ 手速動量 ＋ 眉標重排）**：
  - **頂欄兩層與四階節日動態標題（覆寫 Batch 7 頂欄常駐房號條款）**：移除 `#appHeader` 常駐房號膠囊（房號收於行程櫃彈窗內），第一行 `#syncStatusPillBtn` 直接包裹 `#headerDynamicTitle`（四階權重：浪漫核心節日 ＞ 傳統／國定節慶 ＞ 行程城市／自訂房名 ＞ `約會地圖`，以原生 `Intl` `en-u-ca-chinese` ＋ 跨瀏覽器容錯表零依賴判別），常態無框純字，僅 `aria-expanded="true"` 亮白瓷底框；`#headerLogoBadge` 依節日微調低飽和色韻（`body.is-memory-mode` 禮讓暖金）。第二行 `#headerDateModule` 為「日期｜營業」微凹冷霧雙段連體膠囊（午休預警轉琥珀點）。抽屜頂部 `#mobileSheetSummaryText` 收斂為純粹「`N 個地點`」。
  - **操作列單軌三鍵空間交棒（覆寫 Batch 7 無過渡硬切條款）**：抽屜吸附切換點觸發 `dockSpring` 單軌純 GPU `clip-path`＋`transform`＋`opacity` 交棒（`.is-dock-morphing`，標籤與背景解耦先淡出後浮現，禁動畫 `width`/`height`/`padding`），中途反悔即時倒流；`#mobilePrimaryAddSpotBtn` 全態維持珊瑚紅實心底＋白字。
  - **角色彈窗階層重構（`#roleSwitcherPopover`）**：頂部純白浮起角色卡襯以柔和冷霧瓷底並移除教學文案；刪除中間分割線，底部「本機預設導航」收進切齊底緣的內凹工具托盤並內置 `roleNavSpring` 驅動之白瓷滑塊（零第二層 `backdrop-filter`），切換時靜音動態島並即時連動詳情頁主導航鍵文案與連結。
  - **手速動量感應與方向 A 眉標**：`js/sheet.js`、`js/carousel.js` 採近臨界阻尼並繼承離手初速度；僅高速橫甩賦予頁籤滑塊 `sin(p*π)` 順勢延展動勢（慢滑與單擊維持工整）；詳情內容同向滑移時長隨手速加速（`240ms -> 145ms`）。清單卡片改用 `.rb-card-title-stack`（頂部 `#n ＋ 分類` 眉標列、店名獨佔整行；`.rb-sort-mode` 下自動回單行收摺條）。

<!-- BATCH-9-TABS-CAROUSEL-SORTSTAGE-HEADER -->
- **Batch 9 修正條款（頁籤速度感 ＋ 輪播立體層次 ＋ 原位乾淨排序舞台 ＋ 頂欄階層重構）**：
  - **頁籤分級光學滑水與高速水銀**：行動端切換器擴大為 `148px × 32px`（`3px` 凹槽、`rgba(15, 23, 42, 0.055)`、`13px` 雙態字階），慢拖與點擊採純 `translate3d` 光學滑水不變形，僅高速橫甩（`|vx| > 0.72`）以 `transformOrigin: left center` 與數學鎖邊（`[0, travelPx + pillW]`）疊加克制「水銀頭快尾追」，停靠 `z-index: 1` 永不遮字且零回彈。
  - **右抽屜輪播 Z 軸立體感**：軌道高度拉至 `72px` 防浮影裁切；`|d|=0` 主角由純 `::before`（`--hero-p` 連續淡入，零 `box-shadow` 動畫）承載 `#FFFFFF` 白瓷表面與冷石板浮影，左右鄰居（`|d|=1`）明顯縮退至 `scale(0.92)`、`opacity: 0.62`、`rgba(241, 245, 249, 0.72)`。
  - **方向 A 原位乾淨排序舞台（覆寫 Batch 5.1 行動端排序露地圖與 `body` 掛載條款）**：進入排序時保持 `#mobileSheetSurface` 潔淨冷霧瓷底（`rgba(244, 247, 251, 0.98)`）不透出底層地圖，`#sortStageAmbientVeil` 改掛載於 `#mobileSheetSurface` 內層（`rgba(15, 23, 42, 0.14)`）；強制淡隱 `#routeDistanceSummaryBar`、`.rb-route-leg` 與 `.route-connector-slot` 根除幽靈殘字；`#sortTrayBackdrop` 採 `#EEF2F7` 冷霧內凹瓷底、`24px` 圓角與 `#172133` `34px`「完成」鈕，卡片維持 `#FFFFFF` `16px` 浮起感；選中卡左側紅條內縮為 `left: 6px`、`3px × 52%`（`#F43F5E`）。
  - **頂欄視覺重心重構**：左側愛心方塊微調為 `38px × 38px`（圓角 `12px`），第一行主標題放大至 `clamp(17px, 4.5vw, 19px)`（`700`、`#0F172A`）並以 `min-width: 0; text-overflow: ellipsis` 防 7 字節日撞右側控制項；下方「日期｜營業」雙段膠囊瘦身退讓至視覺高度 `25px`（`rgba(15, 23, 42, 0.045)`、`11.5px`、`6.5px` 狀態點，配合不重疊下擴熱區），右側身分／分享鈕統一為 `31px` 輕量冷霧膠囊。

<!-- BATCH-10-DEPTH-PINCH-VELOCITY-POLISH -->
- **Batch 10 修正條款（排序毛玻璃景深還原 ＋ 雙指縮放鎖死 ＋ 文字高光修復 ＋ 全站速度感物理統一 ＋ 巡檢細節）**：
  - **排序景深與選中標條**：`body.is-sorting-spots #mobileSheetScrim` 還原為 `opacity: 0.24 !important`、`#mobileSheetSurface` 還原單層冷珍珠毛玻璃（`rgba(229, 235, 243, 0.84)` ＋ `blur(22px) saturate(180%)`），`#sortStageAmbientVeil` 採中心清透徑向羽化暗角（無 `backdrop-filter`）；一般清單 `.rb-spot-card.is-selected::before` 改對齊上半部 `top: 16px; height: 28px; transform: none;`，`#spotList.rb-sort-mode` 內隱藏。
  - **全介面雙指縮放防護**：行動端 `html, body, #appHeader, #mobileSheetSurface, .rb-modal-backdrop` 設定 `touch-action: pan-x pan-y`（保留 `#interactiveMap` 與拖曳把手 `touch-action: none`），並於 `initUnifiedMotionEngine()` 呼叫 `initPinchZoomGuard()` 捕獲攔截非地圖區 `gesturestart` / `gesturechange` 與多指 `touchmove`。
  - **導航鈕文字框與高光柔化**：`#mobileSheetActionRow .morph-label` 改用 `inline-flex` ＋ `line-height: 1.32 !important; padding: 2px 0 !important;` 解放下伸部裁切；`.lg-btn-dark::before`（含 `.is-dock-morphing`）收斂至 `inset: 1px 1px 42% 1px` 三段柔光漸層。
  - **導航動態島復原與三處速度感統一**：`setNavProvider` 移除 `index.html` 與 `chooseNavProviderFromPrompt` 的 `silent: true` 并改由 `syncNavProviderUI({ skipSlider: true })` 避免 `roleNavSpring` 搶跑；`syncRoleNavSlider` 支援首次淡入展開與速度導向微延展；`syncSegmentedIndicator` 針對交通方式滑塊加入跨項方向性水銀形變；`sheet.js` `setExpandedPane` 強化 `SNAPPY_SPRING` 初速繼承與 `playIndicatorMagneticCapture()` 磁吸咬合。
  - **巡檢細節**：`getCurrentRoomName()` 同步節日＋城市標題；`fitAllMapMarkers()` 行動端 `right: 64` 避讓右側工具膠囊；`#headerDateModule` 左緣光學切齊上方標題；`cleanStreetAddress()` 剝除路名前 `XX里`；行動端視口補齊 `100dvh` 漸進增強。

<!-- BATCH-11-SORT-Z-AXIS-DEPTH -->
- **Batch 11 修正條款（排序四層 Z 軸空間景深 ＋ 進出雙向過渡 ＋ 渲染互斥鎖）**：
  - **四層 Z 軸透視階層**：Z-2 遠景 `body.is-sorting-spots #mobileSheetScrim` 設 `opacity: 0.34 !important`、`#appHeader` 設 `opacity: 0.34 !important; transform: translate3d(0, -6px, 0) scale(0.945)`；Z-1 `#mobileSheetSurface` 採冷石板霧藍單層毛玻璃（`rgba(206, 217, 231, 0.80)` ＋ `blur(22px) saturate(180%)`）、`#sortStageAmbientVeil` 採中心清透 `0.02` 至邊緣 `0.34` 聚光燈漸層，候選區與頁尾工具列縮退 `translate3d(0, 6px, 0) scale(0.93)`、`opacity: 0.20`；Z0 `#sortTrayBackdrop` 行動端收斂 `left/right: -5px` 留出暗角邊框、白瓷漸層 ＋ 30ms 錯相升起，`#spotList.rb-sort-mode > .rb-sort-trough` 深化為 `rgba(15, 23, 42, 0.068)` ＋雙向內陰影；Z+1 `.rb-sort-float-body` 採純白與 `0 26px 52px -8px` 雙層深影。
  - **雙向過渡與渲染互斥鎖**：`renderSpotList()` 於 `isReorderLocked() || rb-sort-mode` 期間跳過重繪避免背景資料回填銷毀托盤與凹槽；進出工作台以雙 `requestAnimationFrame` 與 `body.is-exiting-sort`／`#sortTrayBackdrop.is-exiting` 確保雙向純 GPU 過渡，並在 `finishSortExitAnimations()` 保留 0ms 抽屜接管讓道。
