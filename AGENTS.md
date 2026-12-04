# 約會地圖（Date Map）PWA — Agent 開發守則

> 本檔為現行唯一有效之架構與設計工程憲法。僅在修改材質、光影、手勢、震動或動畫物理時，另行查閱 [`LIQUID_GLASS.md`](LIQUID_GLASS.md) 並優先複用 `css/tokens.css` 與 `js/icons.js`；若兩者有異，一律以本檔為準。

---

## 1. 專案定位、檔案分工與資料契約
- **執行期 Zero-Build**：原生 HTML / CSS / ES Modules 行動端 PWA（雙人即時共編、支援 60Hz/120Hz）。**禁止引入前端打包工具（Vite/Webpack）或安裝執行期 npm 依賴**（本機測試驗證工具除外）。
- **檔案職責**：
  - `index.html`：主版面、三段抽屜、詳情頁、新增／編輯彈窗與極速匯入琉璃卡
  - `css/tokens.css`：四層空間光學材質、陰影與動效曲線唯一變數來源（必須最先載入）
  - `css/theme.css`：基礎色票、四階油墨字階與回憶模式（`body.is-memory-mode`）
  - `css/components.css`：元件排版、手勢狀態與響應式規則
  - `js/app.js`：Firebase 同步、Worker 解析、地圖、排序工作台與詳情頁渲染
  - `js/sheet.js`：底部三段抽屜（Peek / Half / Full）、操作列交棒與左右切頁
  - `js/carousel.js`：純 GPU 虛擬無限環形站點軌道
  - `js/vrr-physics.js`：Web VRR 解析解彈簧、WAAPI 微互動、FLIP 與雙平台震動引擎
  - `js/icons.js`：全站唯一 Inline SVG 圖示庫（禁止用 Emoji 或文字假圖示如 `‹`/`›`/`←`）
  - `js/pwa.js` / `sw.js`：房號無重整還原、PWA `share_target` 與靜態殼層快取
- **資料與防退化紅線**：
  - 唯一 5 大標準分類（對齊 Cloudflare Worker）：`咖啡甜點`、`美食餐廳`、`逛街散步`、`景點玩樂`、`其他地點`。
  - 不可退化：Worker `/resolve`、`/expand`、`/hours`；`sw.js` 外部網域直通放行與 `navigate` `{ ignoreSearch: true }`（保護 `share_target`）；雙平台震動（iOS `label.click()` 限同步手勢內）；固定雙角色（`p1`/`p2`）；雙頁獨立捲動記憶。
  - **收尾必做**：凡修改 HTML / CSS / JS，必須將 `sw.js` 的 `CACHE_NAME` 遞增 `+1`。

---

## 2. 設計北極星與招牌動效規範
- **品味與克制**：高頻控制項零無意義裝飾（禁無限循環抖動、強制重排掃光、重複雙段回彈）；一般 UI 轉場 `<= 300ms`，退出快於進入；彈窗／氣泡一律以觸發鈕位置動態計算 `transform-origin`；巢狀圓角遵循同心幾何（`R_inner ≈ R_outer - padding`）。
- **文案語域與雙人體驗紅線**：全站鎖定俐落 iOS 原生工具語域，禁用交友軟體／言情直白詞彙（如「默契達成」「小紙條」「浪漫步行」「甜蜜」等），亦禁以動態島 `#statusMicroPill` 播送無操作價值的祝賀 Toast；任何新增雙人細節須通過「拿掉愛心與裝飾後是否依然提升兩人協作效率」測試，否則不予加入。
- **四大保留招牌動效（進化護欄版）**：
  1. **詳情頁自動對焦與操作列摺疊**：點卡片或圖釘切入詳情頁時，以同幀預對齊或單段順滑過渡聚焦 `#storeInfoMicroCard` 並收折操作列（配微光縫 `#mobileSheetTuckedRim`），消除「切完再跳捲」兩段感；遇任何觸控 0ms 打斷；手動橫滑切頁保留原捲動位置。
  2. **操作列三鍵單軌 `clip-path` 空間交棒**：`peek`（54px 圓角方塊）⇄ `half`/`full`（44px 膠囊）維持 `dockSpring` 單軌純 GPU 交棒且中途反悔即時倒流、`#mobilePrimaryAddSpotBtn` 全態維持珊瑚紅實心底；**嚴禁在動態 `clip-path` 父層掛 `filter: drop-shadow`**，改以靜態底層投影 `opacity` 淡接與標籤短時交叉溶解，確保 iOS 120Hz 零掉幀不斷字。
  3. **頁籤與滑塊分級水銀速度感**：慢拖與點擊採純 `translate3d` 光學滑水零變形；僅高速橫甩觸發面積守恆微拉伸（`scaleX <= 1.08`、`scaleY >= 0.96`）搭配高光帶超前微移，保持圓角飽滿不變形且零過衝。
  4. **排序模式四層 Z 軸舞台 ＋ 低頻微呼吸**：長按 `≡` 把手（`175ms linear` 誠實蓄力）進入連續排序工作台，保留四層 Z 軸透視（遠景壓暗退後、獨立聚光遮罩、白瓷托盤前浮、內凹落點槽與浮空深影），遮罩改採純 `opacity` 層不直接動畫毛玻璃底色；待排卡片採極輕微低頻微呼吸（`±0.35deg / 420ms`），拖曳任一張卡時自動暫停其餘卡片呼吸並將浮空卡嚴格夾限於抽屜頂底可視安全區內防止遮擋破圖。

---

## 3. 效能、光學與零 CLS 紅線
- **分級 Blur 預算**：
  - 懸浮於地圖上方的最外層外殼（頂欄、底部抽屜、浮動控制島、Modal／Popover 外殼、動態島）常態允許 `backdrop-filter`。
  - **嚴禁**清單重複卡片、捲動內容區與拖曳浮空卡疊加第二層 Blur；抽屜內部僅限最多 1–2 個靜態小面積光學焦點元件可視 Safari 實機無破圖與零掉幀前提謹慎使用。
- **合成層與轉場分流**：
  - 拖曳、收合、切頁、排序嚴格限用 `transform` / `opacity` / `clip-path`，JS 彈簧運行期間禁混掛 CSS `transition: transform`；禁止動畫 `width`、`box-shadow` 與 SVG `feDisplacementMap`。
  - 低頻折疊展開（如每週營業時間、候選清單）允許使用 `.lg-accordion-body`（`grid-template-rows: 0fr -> 1fr` ＋ 內部 `opacity`/`transform`）。
  - 低頻離散狀態切換可漸進增強 `document.startViewTransition`；不與 JS 手勢狀態機衝突的純視覺捲動效果可透過 `@supports (animation-timeline: scroll())` 漸進增強。
- **零重排與顯存紀律**：
  - 禁止在未經 rAF 合併的 `pointermove` / `touchmove` 內交錯讀寫 layout（如 `getBoundingClientRect`）；FLIP 遷移一律「先批次讀取、再批次寫入」。
  - 嚴禁對超過 `50vh` 的長捲動容器（如 `#mobilePaneList`、`#mobilePaneDetail`、`#mobileSheetScrim`）常駐 `will-change`。
  - 快取視口尺寸（禁止於捲動／拖曳期讀 `window.innerWidth`）；地圖凍結改操作 `#interactiveMap[data-map-frozen="1"]`，禁止切換 `body` class 觸發全頁樣式重算；非作用中分頁維持 `content-visibility: hidden`。
- **原地修補、同步鎖與色彩變數**：
  - 狀態切換原地修補 DOM，禁止重寫按鈕 `innerHTML` 斬斷動畫；嚴守 `isMotionBusy` 與排序渲染互斥鎖，動畫／拖曳期間遠端快照先入佇列。
  - 陰影禁止手寫純黑 `rgba(0, 0, 0, ...)`，一律引用語意變數（一般模式冷石板、回憶模式暖褐棕）。
- **零版面跳動（CLS）**：關鍵 `.hidden` 內聯防護、全域 `tabular-nums`、骨架屏與內容等高、動態徽章／計數預留寬度，不因資料回填擠壓可點擊按鈕。

---

## 4. 手勢物理與行動端原生契約
- **0ms 可中斷性契約**：凡在 `pointerdown` / `touchstart` 呼叫 `spring.stop()` 的元件（抽屜、分頁軌、輪播），若放手時未跨拖曳門檻，**必須**檢查 `wasMidFlight` 並自動補吸附至最近錨點，嚴禁空中凍結；取消 `dragRafId` 前必須先 flush 最後一幀座標；捲動轉拖曳交接保留初速。
- **手勢軸線分工**：嚴禁清單卡片 `Swipe-to-Action`（水平軸專屬於 `sheet.js` 清單 ⇄ 詳情），亦禁將 `carousel.js` 改回原生 `scroll-snap`；`touch-action` 宣告交給瀏覽器處理的方向——縱捲容器內的 JS 橫滑輪播必設 `touch-action: pan-y`（嚴禁 `pan-x`），非地圖區套用雙指縮放防護。
- **手機原生細節**：
  - 互動鈕全面 `touch-action: manipulation`、`user-select: none`、`-webkit-touch-callout: none`；所有 `:hover` 須鎖在 `@media (hover: hover) and (pointer: fine)` 且 Tailwind 啟用 `hoverOnlyWhenSupported: true`。
  - `.rb-toggle-btn` 不套用 CSS `:active` 縮放，改由 `pointerdown` 輕壓接單段 WAAPI 釋放。
  - 防 iOS 輸入框自動縮放之 `font-size: 16px` 綁定 `@media (pointer: coarse)`（涵蓋橫向與平板）；視口採 `100dvh` ＋ `interactive-widget=resizes-content`；回憶模式同步切換 `<meta name="theme-color">`。

---

## 5. 無障礙與工藝細節
- **優雅動態降級**：嚴禁在 `@media (prefers-reduced-motion: reduce)` 使用全站 `0.01ms !important` 核彈；正確做法為剝除位移／縮放與裝飾性 keyframes、保留 `150–160ms` 溫和 `opacity` 淡入淡出，且所有 JS WAAPI 均須經過 `prefersReducedMotion()` 守衛。
- **進階系統偏好與互動性**：同步支援 `@media (prefers-reduced-transparency: reduce)`、`@media (prefers-contrast: more)` 與全站 `:focus-visible` 外框；所有可點擊元件觸控熱區達 `>= 44×44px`（小按鈕以不衝突之 `::before` 透明熱區補足）。

---

## 6. 現行 UI 結構不變量與測試基準
- **頂欄**：兩層結構——第一行動態四階節日標題（常態無框，展開亮白瓷框）＋ 右側身分／分享膠囊；第二行「日期｜營業」雙段微凹膠囊；四個頂部氣泡一律掛載於 `#headerPopoverPortal` 脫離 `#appHeader`。
- **抽屜與詳情頁**：`data-detent` 掛載於 `#spotListSection`；半開態動態補償 `--sheet-scroll-pad` 確保完整捲底、離開半開即刻歸零；清單卡片採眉標＋獨行店名＋左側選中豎條＋右下 `⋯` 頂層選單；詳情頁採等寬單層輪播卡、固定 3 欄指標橫帶（星等｜價位｜動線，缺值以 `—` 佔位）、完整清洗地址＋電話列與單一主導航鍵（首次詢問偏好，之後於角色彈窗內修改）。
- **系統中樞與模式**：順路排程與單擊刪除之復原一律走黑曜石動態島 `#statusMicroPill`（`tag` 識別＋底部 `2px` WAAPI 倒數細線）；極速匯入琉璃卡開啟期間靜音動態島並純 GPU 退隱底層抽屜；`body.is-memory-mode` 全套暖香檳金覆寫並於 UI 與邏輯入口（`isMemoryReadOnly()`）實施雙重唯讀鎖；嚴禁原生 `<select>`（一律用 `#lgScrubPickerPopover`）。
- **預設模擬機型規範（`agent-browser` 與行動端實測）**：凡佈局檢查、截圖驗證、互動手勢或效能錄製，一律同時涵蓋（均啟用觸控模擬）：
  - **Samsung Galaxy S25 Ultra（S25U）**：`412 × 892`（DPR `3.5`，Android 15 Chrome Mobile UA）
  - **iPhone 15 Pro（i15 Pro）**：`393 × 852`（DPR `3`，iOS Safari Mobile UA）
