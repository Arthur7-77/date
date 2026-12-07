# 約會地圖（Date Map）— Apple iOS 26 Liquid Glass v2 設計與實作憲法（`LIQUID_GLASS.md`）

> 本文件記錄「約會地圖」PWA 現行 **Liquid Glass v2** 之光學材質、色彩模式、互動光感、動態物理、手勢與觸覺工程規格。設計與開發須優先複用 [`css/tokens.css`](css/tokens.css)、[`css/theme.css`](css/theme.css)、[`js/vrr-physics.js`](js/vrr-physics.js) 與 [`js/icons.js`](js/icons.js)；若本檔與 [`AGENTS.md`](AGENTS.md) 條文有異，一律以 `AGENTS.md` 為準。

---

## 第一章：雙變體光學引擎（Clear vs Regular）與空間分層

遵循 Apple iOS 26 Liquid Glass 精神，將「直接漂浮於地圖上的小型浮空控制」與「承載大量閱讀資訊的內容面板」明確拆分兩套光學配方，內容層徹底去陶瓷化，不靠厚硬白框或重陰影撐層次：

1. **Clear Variant（高通透浮空玻璃）**
   - **適用位置**：行動端左上懸浮主島（`#appHeader .rb-header-main-island`）、右下 44px 地圖控制膠囊（`#mobileMapFloatingTools .rb-map-float-capsule`）。
   - **光學參數**：`--lg-glass-clear-bg` ＋ `--lg-glass-clear-blur`（淺色 `blur(16px) saturate(210%) brightness(1.06)`；深色 `blur(18px) saturate(200%) brightness(1.08)`）＋ `--lg-glass-clear-shadow`，確保地圖滿版頂到狀態列背後，讓街道與色彩自然穿透玻璃。
2. **Regular Variant（可讀保護玻璃）**
   - **適用位置**：底部三段主抽屜（`#mobileSheetSurface`，Peek 較透 ⇄ Half/Full 提高保護不透明度）、四顆頂部氣泡（`#headerPopoverPortal .rb-header-popover`）、站點 `⋯` 選單（`#spotActionMenuPopover`）、雙模長按滑動選單（`#lgScrubPickerPopover`）、極速匯入琉璃卡（`#shareQuickImportPanel`）。
   - **光學參數**：`--lg-glass-regular-peek-bg` / `--lg-glass-regular-bg` / `--lg-glass-popover-bg` ＋ `--lg-glass-regular-blur`（淺色 `blur(22px) saturate(195%) brightness(1.03)`；深色 `blur(24px) saturate(190%) brightness(1.06)`）。
3. **四層 Z 軸內容階梯（抽屜與彈窗內部嚴禁疊加第二層 Blur）**
   - **Level -1｜內凹靜音底槽（`.lg-trough`）**：頁面指示器、輸入框底槽、導航／外觀切換軌、排序落點槽。
   - **Level 0｜安靜資訊面（`.lg-surface-quiet` / `.rb-metric-band`）**：星等／價位／動線 3 欄橫帶、聯絡資訊列、候選站點卡，平貼不與互動鈕搶焦點。
   - **Level +1｜三級互動按鈕**：
     - **Tier 1（`.lg-btn-gem` / `.lg-btn-dark`）**：每屏 1–2 個最終決策鍵（`+ 新增地點`、`加入行程`、`Google 導航`）。
     - **Tier 2（`.lg-btn-light-primary` / `.lg-btn-tint-coral` / `.lg-btn-tint-emerald`）**：核心操作鍵（`順路排程`、`想去`、`已納入`、`取消`），深色模式自動切換為煙燻霧面玻璃與高對比染色琉璃。
     - **Tier 3（`.lg-btn-light-subtle` / `--lg-btn-surface-bg`）**：卡片與資訊列內嵌次級小鈕（`回半開`、`撥打`、`複製`、`貼上`）。
   - **Level +2｜全站核心浮空焦點**：黑曜石動態島（`#statusMicroPill`）、極簡液態頁籤指示器、詳情主角站點折射框、四大頂部浮動氣泡與極速匯入卡。

---

## 第二章：四態色彩光學系統（Light / Dark / Warm Memory / Warm Dark Memory）

依據 **Modern Web Guidance**（`dark-mode`、`dark-mode-toggle`、`color`）建構零閃爍、無 JS 亦能跟隨系統的色彩架構：

1. **零閃爍（Zero-FOUC）與純 CSS 級聯**：
   - `index.html` `<head>` 宣告 `<meta name="color-scheme" content="light dark" />`，緊接輕量內聯腳本讀取 `localStorage('date_map_color_scheme')` 即刻回填 `<meta name="color-scheme">` 與 `<meta name="theme-color">`。
   - `css/tokens.css` 與 `css/theme.css` 以 `:root { color-scheme: light dark; }` 搭配 `:root:has(> head > meta[name="color-scheme"][content="dark"])` 與 `@media (prefers-color-scheme: dark) { :root:not(:has(> head > meta[name="color-scheme"][content="light"])) }` 驅動所有光學與語意變數，確保停用 JS 仍能自動跟隨系統深淺色。
2. **設定面三態切換（Progressive Disclosure）**：
   - 主頂欄不放常駐切換鈕；於 `#roleSwitcherPopover` 底部工具托盤提供「外觀模式：系統／淺色／深色」三段滑動選擇器（`role="radiogroup"`），監聽 `matchMedia('(prefers-color-scheme: dark)')` `change` 與跨分頁 `storage` 事件，並即時同步 `<meta name="theme-color">`（一般淺 `#E9EDF2`／深 `#0B0F17`；回憶淺 `#F3ECE1`／深 `#15110D`；排序暗幕淺 `#9FA4AE`／深 `#090D14`）。
3. **四態材質協調**：
   - **一般淺色**：冷珍珠通透玻璃 ＋ 冷石板藍陰影。
   - **一般深色（iOS 26 Dark Liquid Glass）**：深邃午夜底色 `#0B0F17`、煙燻暗透玻璃（`rgba(23, 30, 44, 0.84)`）、高飽和提亮濾鏡、`--lg-specular-rim-dark`、WCAG AA 達標四階深色油墨（`#F8FAFC` / `#E2E8F0` / `#94A3B8` / `#7C8EA6`）。
   - **回憶淺色 / 暖咖啡暗金回憶（`body.is-memory-mode`）**：約會日超過 30 天自動歸檔，淺色呈現溫潤暖香檳金、深色自動轉為 **Warm Espresso Amber Dark Glass**（`#15110D` ＋ `#E09F52` 暖金高光），維持 `isMemoryReadOnly()` 雙重唯讀鎖。
   - **地圖夜間協調**：深色模式下 Leaflet 僅對 `#interactiveMap .leaflet-tile-pane` 套用夜間濾鏡（絕不影響標記、路線與控制鈕色彩）；Google Maps 引擎建立時同步傳入 `google.maps.ColorScheme`。

---

## 第三章：360° 鏡面折光、環境微傾光線與 `.interactive()` 觸控生命力

1. **360° 對角鏡面折射邊框（Specular Gradient Rim）**：
   - 所有浮空玻璃外殼（`#appHeader .rb-header-main-island`、`.rb-map-float-capsule`、`#mobileSheetSurface`、四氣泡、`#spotActionMenuPopover`、`#lgScrubPickerPopover`、`#shareQuickImportPanel`、`#statusMicroPill`）皆於 `::after` 繪製 1px 純 GPU `mask-composite: exclude` 對角漸層邊框（`--lg-specular-rim-clear` / `--lg-specular-rim-regular` / `--lg-specular-rim-dark`），零額外 Blur 與重排。
2. **低功耗環境微傾光線（`initAmbientSpecularLight()`）**：
   - 依裝置傾斜角平滑調變 `--lg-light-angle`（`135deg ± 32deg`），限頻 `<= 16Hz`、`>= 1°` 死區，於 `document.hidden`、`isMotionBusy()` 或 `prefersReducedMotion()` 時自動暫停；Android 自動啟用，iOS 不強制彈出擾人授權視窗。
3. **`.interactive()` 觸控局部內發光與彈性微膨脹（`initLiquidGlassInteractive()`）**：
   - 落指瞬間將接觸點座標寫入 `--lg-tx` / `--lg-ty`，以 `::before` 徑向光暈（`--lg-touch-glow-light` / `--lg-touch-glow-tinted`）自指尖亮起（純 GPU `opacity` 切換）。
   - 同步搭配**獨立 CSS `scale` 屬性**微幅彈性膨脹（`1.014`–`1.055`，鬆手採 Baseline `linear()` 阻尼彈簧 `--ease-lg-press-release` 回彈，不支援時 `@supports not` 降級至 `cubic-bezier`），完全不干擾 `transform`、`clip-path` 與 `.is-dock-morphing` 既有偽元素。

---

## 第四章：動態文法、原地氣泡形變與黑曜石動態島 v2

1. **四種統一物理語彙**：
   - **Snappy**：資訊置換、手風琴折疊（`.lg-accordion-body`）、面板退場（退出永遠快於進入）。
   - **Liquid**：動態島誕生與流體寬度形變、頁籤指示器落定、極速匯入卡彈出、投票彈跳。
   - **Magnetic（`js/vrr-physics.js`）**：`VelocityTracker` 4 幀去噪初速注入、0ms 可打斷 VRR 解析解彈簧（放手未過拖曳門檻必檢 `wasMidFlight` 補吸附，嚴禁空中凍結）、對數橡皮筋邊界 `d / (1 + k * |d|)`。
   - **In-Place Glass Morphing（`playPopoverGlassMorph`）**：四顆頂部氣泡以觸發按鈕幾何原點出發，採 WAAPI `transform` 彈簧 ＋ `clip-path` ＋ `opacity` 原地展開與歸源收合，支援 0ms 打斷與上滑手勢帶初速退場。
2. **黑曜石動態島 v2（`#statusMicroPill`）**：
   - 固定鎖定頂部安全區中央（`z-index: 9999`，外殼永久 `pointer-events: none`，僅內部操作鈕可點擊）；`::before` 繪製左側語意徑向內發光（`success` / `loading` / `error` / `warning` / `neutral`），`::after` 補齊 360° `--lg-specular-rim-dark` 鏡面折射環；底部配 `2px` 純 GPU WAAPI 倒數細線。
   - **流體寬度形變（Fluid Width FLIP Morph）**：動態島已顯示期間若文案或操作鈕變更（如 `正在解析地點…` → `已帶入《短店名》`），自動量測前後寬度比並以純 GPU `scale3d` 彈簧 ＋ 內文淡入就地平滑過渡，零生硬跳寬；退場採更高剛性彈簧（`stiffness: 480, damping: 36`）俐落收回。
   - 嚴守克制原則：僅用於解析狀態、復原（Undo）、剪貼簿複製、錯誤異常與背景喚醒，絕不播送無操作價值之祝賀 Toast。

---

## 第五章：120Hz Zero-Reflow、單層 Blur 預算與無障礙不變量

1. **單層 Blur 預算與顯存紀律**：
   - 僅最外層直接懸浮於地圖上方的殼層允許 `backdrop-filter`；清單卡片、捲動內容區、彈窗內部按鈕、拖曳浮空卡一律 `backdrop-filter: none`。
   - 嚴禁 SVG `feDisplacementMap`、嚴禁動畫 `width`/`height`/`box-shadow`、嚴禁於未經 rAF 合併的 `pointermove`/`touchmove` 交錯讀寫 layout、嚴禁對 `> 50vh` 長捲動容器常駐 `will-change`。
2. **偽元素分工守則（防碰撞紅線）**：
   - 浮空玻璃外殼：`::after` 專責 360° Specular Rim，`::before` 專責觸控局部內發光（或動態島語意內發光）。
   - `#mobileSheetActionRow > button.rb-action-pill`：`.is-dock-morphing` 期間 `::before`/`::after` 專屬交棒光框，觸控發光嚴格限定 `:not(.is-dock-morphing)`。
   - `#mobileSheetHandleHint`：`::after` 為 44px 隱形觸控熱區，`::before` 為觸控發光，並使用獨立 CSS `scale` 避免覆蓋 `translate3d(0, -50%, 0)`。
3. **進階系統無障礙支持**：
   - `prefers-reduced-motion: reduce`：剝除位移、縮放、環境傾角光線與裝飾動畫，保留 `150–160ms` 溫和 `opacity` 過渡，且所有 JS WAAPI 必經 `prefersReducedMotion()` 守衛。
   - `prefers-reduced-transparency: reduce`：全站（含深色模式與動態島）移除 `backdrop-filter` 與 `::after` 折射環，改採高不透明底色 ＋ 清晰實線邊框。
   - `prefers-contrast: more` 與 `forced-colors: active`：淺／深色模式同步拉升次級油墨與框線對比，並維持全站 `:focus-visible` 外框與 `>= 44×44px` 觸控熱區。

---

## 第六章：語意分級觸覺引擎（Haptics v2）與即時手勢刻度

以 S25 Ultra X 軸線性馬達與 iPhone 15 Pro Taptic Engine 雙平台校準，由 [`js/vrr-physics.js`](js/vrr-physics.js) 統一管理：

| 語意波形 (`pattern`) | Android 脈衝 (`ms`) | 節流 (`ms`) | 適用場景 |
| :--- | :--- | :--- | :--- |
| `selection` | `[4]` | `16` | 詳情輪播跨卡、長按滑選跨項、交通／導航／外觀切換、快速分類 |
| `detent` | `[9]` | `28` | 抽屜垂直跨段（Peek⇄Half⇄Full）、左右切頁過半、開／關排序模式 |
| `boundary` | `[5]` | `180` | 抽屜頂底限、雙頁邊界、單站輪播橡皮筋撞牆（單次觸發、離開重置） |
| `pickup` | `[6, 18, 11]` | `40` | 長按 `≡` 把手抓起卡片、滑選長按展開 |
| `toggleOn` / `toggleOff` | `[8]` / `[5]` | `28` | 投票、勾選納入／移出、通知與觸覺開關 |
| `success` | `[7, 34, 14]` | `60` | 新增／更新地點、極速匯入完成、一鍵順路排程完成 |
| `warning` | `[14, 32, 7]` | `60` | 刪除站點、公休避雷、重試提示 |
| `error` | `[11, 24, 11, 24, 17]` | `80` | 網路／解析／儲存失敗 |

- **即時拖曳刻度回饋與防連震**：抽屜垂直拖曳跨越 Peek/Half 或 Half/Full 中點（含 `14px` 遲滯帶）與水平切頁過半皆於同步手勢事件內觸發單點 `detent`，放手停靠自動套用 `suppressHaptic` 防重複震動；撞擊邊界牆觸發一次性 `boundary` 刻度。
- **iOS 同步手勢鐵律與本機靜音**：iOS 僅於同步手勢（`pointerdown` / `pointermove` / `pointerup` / `click`）內透過視覺隱藏 `<input type="checkbox" switch>` 喚起原生 Taptic Engine，所有非同步結果一律標記 `{ syncGesture: false }`；並於角色選單內提供「觸覺回饋」本機靜音開關（`date_map_haptics_enabled`），低噪點事件（開啟氣泡／彈窗／手風琴／點 Logo 等）一律零震動。

---

## 第七章：資料契約、SVG 規範與防退化紅線

1. **全站唯一 5 大標準分類（對齊 Cloudflare Worker）**：`咖啡甜點`、`美食餐廳`、`逛街散步`、`景點玩樂`、`其他地點`；歷史資料載入自動正規化。
2. **全站唯一 Inline SVG（`js/icons.js`）**：統一由 `renderIcon(name, opts)` 渲染（`viewBox="0 0 24 24"`、`stroke-width="1.85"`、`stroke-linecap="round"`、`stroke-linejoin="round"`、`aria-hidden="true"`），嚴禁以文字假圖示或 Emoji 替代控制圖示。
3. **絕對禁止與防退化紅線**：
   - 嚴禁原生 `<select>`（一律用 `#lgScrubPickerPopover`）、嚴禁清單卡片 `Swipe-to-Action`、嚴禁 `carousel.js` 改回原生 `scroll-snap`、嚴禁純黑陰影 `rgba(0, 0, 0, ...)`、嚴禁雙層 `backdrop-filter`、嚴禁在動態 `clip-path` 父層掛 `filter: drop-shadow`。
   - 不可退化：Worker `/resolve` `/expand` `/hours` `/push/*`、Firebase RTDB 即時同步與 `isMotionBusy` 鎖、`sw.js` 外部直通放行與 `navigate` `{ ignoreSearch: true }`（保護 `share_target`）、固定雙角色（`p1`/`p2`）、雙頁獨立捲動記憶、四大招牌動效與 `sw.js` `CACHE_NAME` 遞增規則。
