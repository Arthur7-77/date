# 約會地圖（Date Map）PWA — Agent 開發守則

> 本檔為現行唯一有效之架構與設計工程憲法。凡涉及 Liquid Glass 材質光學、靜態元件參數、CSS／SVG 折射、30 格無障礙矩陣與完整觸覺波型表，另行詳閱 [`LIQUID_GLASS.md`](LIQUID_GLASS.md) 並優先複用 `css/tokens.css` 與 `js/icons.js`；動態物理與專案實作規範一律整合於本檔，若兩者有異以本檔為準。

---

## 1. 專案定位、檔案分工與資料契約
- **執行期 Zero-Build 與 60Hz 穩幀基準**：原生 HTML / CSS / ES Modules 行動端 PWA（雙人即時共編）。**鎖定穩定 60Hz（`16.6ms`/幀預算）**；在 120Hz ProMotion / LTPO 螢幕上以整數 `1:2` 分頻穩跑 60Hz，將 GPU 餘裕留給跨平台液態玻璃光學折射並避免 VRR 幀率抖動。**禁止引入前端打包工具（Vite/Webpack）或於執行期程式碼匯入任何 npm 套件**（`package.json` 中的 `@samasante/liquid-glass` 僅供開發期光學靈感與參數對照，嚴禁在 `index.html` / `js/` 執行期載入）。
- **檔案職責**：
  - `index.html`：主版面、三段抽屜、詳情頁、新增／編輯彈窗與極速匯入琉璃卡
  - `css/tokens.css`：四層空間光學材質、三級玻璃備援變數、陰影與動效曲線唯一來源（必須最先載入）
  - `css/theme.css`：基礎色票、四階油墨字階、無障礙高對比／強制配色與回憶模式（`body.is-memory-mode`）
  - `css/components.css`：元件排版、手勢狀態、光學觸碰液化與響應式規則
  - `js/liquid-glass.js`：原生 Zero-Build 雙軌液態玻璃光學引擎（4 象限對稱 SDF 位移／高光貼圖、Chromium 外殼 `blur→url`、開關軌 B 原地 `filter: url()` 透鏡，並將分段器委派予 `glass-lens.js`）
  - `js/vendor-glass-engine.js` / `js/vendor-dom-snapshot.js` / `js/glass-lens.js`：由 `bilalgursen/liquid-glass`（MIT）無打包直轉原生 ES Module 之 `GlassTabs` / `GlassLens` WebGL2 光學折射與阻尼彈簧控制器
  - `js/physics.js`：穩幀 60Hz 解析解彈簧、`applyCappedRubberBand`、WAAPI 微互動、FLIP 與雙平台 20ms PWM 觸覺震動引擎
  - `js/app.js`：Firebase 同步、Worker 解析、地圖、排序工作台與詳情頁渲染
  - `js/sheet.js`：底部三段抽屜（Peek / Half / Full）、操作列交棒與左右切頁
  - `js/carousel.js`：純 GPU 虛擬無限環形站點軌道
  - `js/icons.js`：全站唯一 Inline SVG 圖示庫（禁止用 Emoji 或文字假圖示如 `‹`/`›`/`←`）
  - `js/pwa.js` / `sw.js`：房號無重整還原、PWA `share_target` 與靜態殼層快取
  - `docs/LIQUID_GLASS_EXAMPLES.md`：跨生態設計百科與參考範例封存（SwiftUI / 深色範例等，非本專案執行規範）
- **資料與防退化紅線**：
  - 唯一 5 大標準分類（對齊 Cloudflare Worker）：`咖啡甜點`、`美食餐廳`、`逛街散步`、`景點玩樂`、`其他地點`。
  - 不可退化：Worker `/resolve`、`/expand`、`/hours`；`sw.js` 外部網域直通放行與 `navigate` `{ ignoreSearch: true }`（保護 `share_target`）；雙平台震動（iOS 視口內透明 `1×1` switch 橋接限同步手勢內）；固定雙角色（`p1`/`p2`）；雙頁獨立捲動記憶。
  - **收尾必做**：凡修改 HTML / CSS / JS，必須將 `sw.js` 的 `CACHE_NAME` 遞增 `+1`（新增檔案須同步納入 `SHELL_ASSETS`）。

---

## 2. Liquid Glass 動態光學、設計北極星與招牌動效規範
- **品味與克制**：高頻控制項零無意義裝飾（禁無限循環抖動、無觸發自我表演掃光、強制重排、重複雙段回彈）；一般 UI 轉場 `<= 300ms`（進場柔順 `200–260ms`、退場乾脆 `140–180ms`，退出永遠快於進入）；彈窗／氣泡一律以觸發鈕位置動態計算 `transform-origin`；巢狀圓角嚴守同心幾何（`R_inner ≈ R_outer - padding`）；單一畫面僅 **1 個焦點主角** 演繹最豐富的液態光影，其餘元素保持安靜。
- **文案語域與雙人體驗紅線**：全站鎖定俐落 iOS 原生工具語域，禁用交友軟體／言情直白詞彙（如「默契達成」「小紙條」「浪漫步行」「甜蜜」等），亦禁以動態島 `#statusMicroPill` 播送無操作價值的祝賀 Toast；任何新增雙人細節須通過「拿掉愛心與裝飾後是否依然提升兩人協作效率」測試，否則不予加入。
- **雙主題與視覺預設（`date_map_theme_v1`）**：全站以**深色夜幕清透 Liquid Glass（`html[data-theme="dark"]`）**為預設，於 `#roleSwitcherPopover` 內建「深色｜淺色」即時切換並同步重建 Google Vector Map（`colorScheme: 'DARK' | 'LIGHT'`）與 Carto 圖磚；兩主題皆完整支援回憶模式（`body.is-memory-mode`）與無障礙實色降級。

### 2.1 Liquid Glass 動態光學五大核心鐵律（提煉自 `liquidglass.onemorethink.dev`、`kube.io`、`liquidglassdesign.com` 與 Apple WWDC25）
1. **邊緣折射為王（Edge Refraction > Frosted Blur）**：外殼維持超低霧化（Chromium 軌 A `0.9–2.2px` 配高飽和 `1.90–1.92` 與強彎月 SDF 位移；Safari / Firefox Tier 1 `5–7px`），透過 135° 主迎光＋315° 遠側回聲之雙對角亮邊環展現真實光學折射，**嚴禁為追求可讀性而退化成 `12–20px` 高不透明毛玻璃**；可讀性改採純淨高對比字階（深色 `#FFFFFF`～`#CBD5E1`、淺色 `#070E1B`～`#334155`）＋ 緊密微光暈（Glyph Halo `text-shadow` / `drop-shadow`）＋ 半階字重（`600`）。
2. **透明疊透明 3D 雙層實體立體鐵律（Two-Layer Physical Elevation）**：透明玻璃外殼上的透明控制項（如 `#mobileOptimizeRouteBtn`、`#headerDateModule`、`#roleSwitcherPillBtn`、`#roleCardsGrid .rb-role-card`）嚴禁僅以扁平白膜或極微影處理；必須同時具備「**接觸影＋雙層浮空擴散影**」、「**凸面頂圓頂反光**（`radial-gradient`）」、「**1.25px 135°/315° 遮罩鏡面亮邊環**」與「**內厚度暗溝**」，讓上層按鈕與下層外殼拉開清楚的 Z 軸實體落差，且有色寶石按鈕（紅寶石／藍寶石）與透明水晶按鈕遵守同一套物理光影幾何。
3. **鄰近有色按鈕光學染色／焦散溢色（Neighbor Chromatic Bleed & Rim Mirroring，取法 `liquidglass.onemorethink.dev` ＋ WWDC25 `Caustic Bleed`）**：相鄰於有色寶石控制項的透明玻璃按鈕，面向有色鄰居的弧形邊緣與內壁須承接對應色系的柔和焦散溢色與亮邊反光（中央保持清澈不濁字）——例如 `#mobileOptimizeRouteBtn` 左側承接紅寶石 `+` 溢色、右側承接藍寶石導航溢色（`syncNeighborColorBleed()` 標註 `data-lg-bleed-left/right`）；`#headerDateModule` 左緣承接心形徽章紅光；`#roleSwitcherPillBtn` 左弧承接角色圓點色光。
4. **凝膠按壓膨脹與指尖拉扯物理（Press Swell & Gel Pull，取法 `liquidglass.onemorethink.dev` / `Glass-HQ`）**：玻璃按鈕按下不再生硬內縮，而是於 `pointerdown` 物理膨脹（`scale ~1.045`）＋ 接觸點由內亮起（`--lg-glow-x/y`），按住拖拉時依橡皮筋阻尼（`resistance: 0.55`、`smallUntil: 72`）跟隨指尖並面積守恆微幅拉伸（順帶放大 `--lg-bleed-boost` 鄰邊溢色），放手以單段阻尼彈簧（`omega: 16, zeta: 0.6`）乾脆回彈；實作上僅寫入獨立 CSS `translate` / `scale`，不碰 `transform`／`clip-path` 交棒，並於 `is-dock-morphing`、抽屜拖曳或 `prefersReducedMotion()` 時立即自動讓位歸零。
5. **中央安定 × 觸碰四階段連續狀態 × 空間連貫形變**：以 `erf(innerSdf * falloff)` 鎖定平坦中央 1:1 清晰（真 DOM 文字可選取、連結可點擊）；Switch／滑塊維持「靜止實感→按住 `1.38×` 液化折射（`tintOpacity 1→0`）→ 速度拉伸（`hold + speed^0.75`）→ 單段黏滯收斂」；氣泡自觸發位置動態 `transform-origin` 長出並成對定義退場（Exit）。

### 2.2 高頻控制項 Liquid Glass 動態文法
- **按鈕與雙態切換鈕**：靜止靠頂部亮線＋柔和底影定位；Hover（嚴限 `@media (hover: hover)`）柔順抬升亮度與邊緣光；按壓由內微亮；模式切換鈕（如深淺／狀態翻轉）採同軌符號交叉溶解與流體位移，不重寫 DOM 閃爍；語音／聆聽類狀態僅允許極低頻柔和呼吸。
- **開關（Switch）與滑桿（Slider）**：軌道保持低噪對比；靜止時圓鈕為清晰實感，按住或拖移當下浮起放大（如 `scale ~1.4` 略大於軌高）轉為清澈折射透鏡，邊緣微彎軌道色帶，放手回落鎖定正圓實底（兼顧布林辨識與流體觸感）。
- **工具列與分頁列（Camera Toolbar / Tab Bar）**：單一共享浮動膠囊 ＋ 同心圓角作用中滑塊（Active Pill）；主模式與副功能鈕可隨狀態流體合併／分裂，捲動時順滑收斂讓出視域。
- **彈窗、側邊欄與抽屜（Modal / Sidebar / Sheet）**：自觸發源點或螢幕邊緣流體展開；遠景以獨立純 `opacity` 暗化層＋微幅退後建立 Z 軸景深，內部清單列僅用柔和反白色帶，**嚴禁疊加第二層玻璃**。
- **小工具、播放器與資訊卡片**：採「**前景不動、背後光影呼吸**」——超大等寬數字（`tabular-nums`）與主操作點穩如錨點，動態留給底層緩慢流體色光（如封面色彩平滑交叉過渡、Bloom 漸層）與單一主控回饋。

### 2.3 六大 Liquid Glass 動態反模式（禁止清單）
1. **❌ 過度果凍亂晃與無目的循環表演**：禁止無觸發自嗨掃光、無止境浮動晃動或廉價多段彈跳。
2. **❌ 動態拉高模糊或全區折射導致文字游動**：禁止動畫中變動 `blur()` 半徑或 `feDisplacementMap` 的 `scale`，禁止中央文字區扭曲。
3. **❌ 硬邊銳光與過度彩虹色散（`Negative: harsh`）**：禁止生硬厚白框、霓虹硬邊與高頻按鈕濫用高耗能（3 倍運算量）RGB 色散（僅單一焦點主角如液化中透鏡、極速匯入琉璃卡或地圖浮動膠囊允許極輕微色散點綴）。
4. **❌ 低飽和發灰與雜亂紋理高速捲動（`Negative: muddy / cluttered`）**：模糊必須搭配 `saturate(140%–160%)` 防發灰；禁止在密集高頻紋理上同時動畫多層半透明面板。
5. **❌ 假截圖折射破壞原生互動**：禁止為視覺濾鏡犧牲文字選取、按鈕焦點框或 60Hz 穩幀手勢跟手度，亦禁對地圖底圖做離屏 DOM／Canvas 複製。
6. **❌ 忽略跨引擎與無障礙盲區**：禁止僅用 `@supports (backdrop-filter: url(#...))` 偵測折射（Safari/Firefox 會靜默失效），Blink 偵測須明確排除 iOS `CriOS`/`EdgiOS`/`iPhone|iPad|iPod`；亦禁僅靠 `prefers-reduced-transparency`（Safari 忽略）而未同步覆寫 `prefers-contrast: more` 與 `forced-colors: active`。

### 2.4 本專案四大保留招牌動效（進化護欄版）
1. **詳情頁自動對焦與操作列摺疊**：點卡片或圖釘切入詳情頁時，以同幀預對齊或單段順滑過渡聚焦 `#storeInfoMicroCard` 並收折操作列（配微光縫 `#mobileSheetTuckedRim`），消除「切完再跳捲」兩段感；遇任何觸控 0ms 打斷；手動橫滑切頁保留原捲動位置。
2. **操作列三鍵單軌 `clip-path` 空間交棒**：`peek`（54px 圓角方塊）⇄ `half`/`full`（44px 膠囊）維持 `dockSpring` 單軌純 GPU 交棒且中途反悔即時倒流、`#mobilePrimaryAddSpotBtn` 全態維持珊瑚紅實心底（呼應 Liquid Glass「單一實色高對比主 CTA」法則）；**嚴禁在動態 `clip-path` 父層掛 `filter: drop-shadow`，且動態 `clip-path` 內部子鍵禁止掛 `backdrop-filter`（防 Backdrop Root 截斷）**，改以靜態底層投影 `opacity` 淡接與標籤短時交叉溶解，確保雙平台 60Hz 穩幀不斷字。
3. **頁籤與分段滑塊忠實 `GlassTabs` WebGL2 透鏡折射**：全站分段控制項（`#mobileExpandedSegmented` 清單｜詳情、`#mobileTravelModeSegmented`、`#travelModeSegmented`、`#mobileTabSegmented`、`#roleNavTrack`、`#roleThemeTrack`）統一採用 `bilalgursen/liquid-glass` 原生 `GlassLens` WebGL2 引擎（`SPRINGS.slide {14, 0.75}`、`SPRINGS.drag {40, 0.999}`、`SPRINGS.press {16, 0.6}`、寬 `+12%` / 高 `+35%` 清澈水滴膨脹、真實標籤即時局部放大與 RGB 色散、周圍環境邊緣反射與著陸柔和亮光），取代舊版 CSS `scale3d` / SVG `filter: url()` 限制。
4. **排序模式四層 Z 軸舞台 ＋ 低頻微呼吸**：長按 `≡` 把手（`175ms linear` 誠實蓄力）進入連續排序工作台，保留四層 Z 軸透視（遠景壓暗退後、獨立聚光遮罩、舞台托盤前浮、內凹落點槽與浮空深影），遮罩改採純 `opacity` 層不直接動畫毛玻璃底色亦不對 `backdrop-filter` 外殼直接套用 `opacity < 1`；待排卡片採極輕微低頻微呼吸（`±0.35deg / 420ms`），拖曳任一張卡時自動暫停其餘卡片呼吸並將浮空卡嚴格夾限於抽屜頂底可視安全區內防止遮擋破圖。

---

## 3. 效能、60Hz 雙軌光學與零 CLS 紅線
- **60Hz 穩幀節拍與雙軌真折射架構（詳見 `LIQUID_GLASS.md` 第三章）**：
  - **幀率預算**：主迴圈與物理彈簧鎖定穩定 **60Hz（`16.6ms`/幀）**，在 120Hz 裝置採 `1:2` 整數跳幀維持等距節拍，消除 60↔120 降頻抖動並預留光學運算餘裕。
  - **軌 A — 地圖上方清透外殼（Chromium `blur → url` / Safari Tier 1 超低模糊）**：頂欄、地圖浮動膠囊、抽屜外殼（`is-full-lifted` 即卸載）、桌機縮放鈕、動態島與開啟中之氣泡／彈窗／極速匯入卡，採**極低霧化（Chromium `0.9–2.2px`、Safari Tier 1 `5–7px`）**與高飽和（`1.90–1.92`），保留彎月邊緣折射；Chromium 掛載 4 象限 SDF ＋ `feFlood(128,128,128)` 邊緣保護 ＋ 遞增 `filter.id` 快取破除的 `backdrop-filter: blur(...) saturate(...) url(#svg)`（**blur 必先於 url**；尺寸變動 90ms debounce 重算，隱藏或無障礙實色模式立刻卸載）。
  - **軌 B — 自包含開關原地透鏡（全平台含 iOS Safari `filter: url()`）＋ `GlassTabs` WebGL2 分段透鏡**：分段切換滑塊（`#mobileExpandedSegmented`/`#mobileTravelModeSegmented`/`#travelModeSegmented`/`#mobileTabSegmented`/`#roleNavTrack`/`#roleThemeTrack`）改由零相依原生 ESM `js/glass-lens.js` 共享單一 WebGL2 `GlassLens` 繪製（靜止 0fps 回交平滑實心／半透 CSS 膠囊）；開關（`#menuCheckBtn`/`#rolePushToggleBtn`）於按壓／拖曳液化時維持全平台原地 `filter: url(#svg)` 真折射並嚴守 **WebKit 六大鐵律**（① 絕不對 `filter: url()` 來源元素逐幀套 `transform`，改移動 `feImage` 座標與 `clip-path`；② WebKit 鏡面高光改讀 `rawMap`；③ WebKit 鎖定 `filterResolution = 1`；④ 來源容器明確 `px` 高度 ＋ `overflow: hidden; contain: paint`；⑤ 補償 `zoom = outerWidth / innerWidth` 且每次更新遞增 `filter.id`；⑥ WebKit 偵測納入 `/iPhone|iPad|iPod/i`）。
- **分級 Blur 預算與 Backdrop Root 防護**：
  - 懸浮於地圖上方的最外層外殼（頂欄、底部抽屜、浮動控制島、Modal／Popover 外殼、動態島）常態允許 `backdrop-filter`（低半徑 `6–14px` 配 `saturate(140%–160%)`＋`-webkit-backdrop-filter` 前綴），共享膠囊優先於逐項獨立模糊以合併背景讀取次數。
  - **嚴禁玻璃疊玻璃**：清單重複卡片、捲動內容區、拖曳浮空卡與**已套用 `backdrop-filter` 的抽屜／頂欄／彈窗內部任何子元件**，一律禁止疊加第二層 `backdrop-filter`；抽屜內的焦點控制項（分段滑塊、開關）一律改走上方**軌 B 自包含原地 `filter: url(#svg)` 透鏡**，不取樣外背景、不觸發 Backdrop Root。
  - **防「空白模糊」陷阱**：嚴禁將 `backdrop-filter` 玻璃置於 `opacity < 1`、`filter`、`mask`、`clip-path`、`mix-blend-mode` 或另一層 `backdrop-filter` 祖先內（亦禁於 Modal／排序景深退後時對 `#appHeader`、`#mobileSheetSurface` 直接設 `opacity < 1`，應改疊獨立純 `opacity` 暗化遮罩）。
- **合成層與轉場分流**：
  - 拖曳、收合、切頁、排序與鏡面高光流動（Specular Sweep 獨立偽元素）嚴格限用 `transform` / `opacity` / `clip-path`（WebKit `filter: url()` 透鏡移動改更新 SVG `feImage` 屬性），JS 彈簧運行期間禁混掛 CSS `transition: transform`；禁止動畫 `width`、`background-position`、`box-shadow`、`blur()` 半徑與 SVG `feDisplacementMap` 的 `scale`（亦禁拖曳移動時每幀重繪位移貼圖或濫用 3 倍成本的 RGB 色散）。
  - 低頻折疊展開（如每週營業時間、候選清單）允許使用 `.lg-accordion-body`（`grid-template-rows: 0fr -> 1fr` ＋ 內部 `opacity`/`transform`）；玻璃元素初次進場可漸進增強 `@starting-style`。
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

## 4. 手勢物理、Liquid Glass 觸覺震動與行動端原生契約
- **0ms 可中斷性契約**：凡在 `pointerdown` / `touchstart` 呼叫 `spring.stop()` 的元件（抽屜、分頁軌、輪播），若放手時未跨拖曳門檻，**必須**檢查 `wasMidFlight` 並自動補吸附至最近錨點，嚴禁空中凍結；取消 `dragRafId` 前必須先 flush 最後一幀座標；捲動轉拖曳交接保留初速。
- **手勢軸線分工**：嚴禁清單卡片 `Swipe-to-Action`（水平軸專屬於 `sheet.js` 清單 ⇄ 詳情），亦禁將 `carousel.js` 改回原生 `scroll-snap`；`touch-action` 宣告交給瀏覽器處理的方向——縱捲容器內的 JS 橫滑輪播必設 `touch-action: pan-y`（嚴禁 `pan-x`），非地圖區套用雙指縮放防護。
- **Liquid Glass 雙平台觸覺震動契約（對齊 Apple HIG ＋ `web-haptics` 規範，詳見 `LIQUID_GLASS.md` 第五章）**：
  - **選型與架構**：標準跨框架參考套件為 **`web-haptics`**（`lochie/web-haptics`，MIT、0 依賴、20ms PWM 力度調變 ＋ iOS Safari switch 橋接）；本專案 Zero-Build 執行期直接於 `js/physics.js` 內建其 20ms PWM 調變模型與 9 級語意波型。
  - **材質對齊與 90% 克制原則**：觸覺僅輔助視覺並與狀態切換**同幀 0ms 觸發**；高頻操作 90% 採單脈衝（刻度／分段切換 `selection` `8ms@0.3`、硬邊玻璃小鈕 `rigid` `10ms@1.0`、次級／開關 `light` `15ms@0.4`、圓鈕液化／抽屜阻尼停靠 `soft` `40ms@0.5`、主鈕確認／磁吸落位 `medium` `25ms@0.7`、長按排序蓄力完成 `heavy` `35ms@1.0`），關鍵結果才用多脈衝（`success` / `warning` / `error`）；**全面禁用 `buzz`（1000ms 長震）、頁面載入／被動捲動震動與無視覺配對之盲震**。
  - **跨引擎防呆紅線**：Android 採 20ms PWM 模擬 `intensity (0–1)` 並夾限單段 `<= 1000ms`；iOS Safari 17.4+（含 iOS 26.5+/27 收緊規則）首拍嚴格限定於**同步使用者手勢內**觸發 `<input type="checkbox" switch>` **視口內透明可渲染橋接**（`position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; z-index: -1`，禁用 `display: none` 與 `-9999px` 畫面外隱藏；外層 `stopPropagation()` 且不 `preventDefault()`），嚴禁置於 `setTimeout`/非同步回呼；連續刻度強制節流（iOS `>= 30ms`、Android `>= 16ms`、一般 `>= 24ms`），`document.hidden` 靜音且尊重 `prefers-reduced-motion: reduce`（停用 `selection`/`rigid`/`light`/`soft` 連續與裝飾性微震，僅保留 `medium`/`heavy`/`success`/`warning`/`error` 關鍵結果回饋）。
- **手機原生細節**：
  - 互動鈕全面 `touch-action: manipulation`、`user-select: none`、`-webkit-touch-callout: none`；所有 `:hover` 須鎖在 `@media (hover: hover) and (pointer: fine)` 且 Tailwind 啟用 `hoverOnlyWhenSupported: true`。
  - `.rb-toggle-btn` 不套用 CSS `:active` 縮放，改由 `pointerdown` 輕壓接單段 WAAPI 釋放。
  - 防 iOS 輸入框自動縮放之 `font-size: 16px` 綁定 `@media (pointer: coarse)`（涵蓋橫向與平板）；視口採 `100dvh` ＋ `interactive-widget=resizes-content`；回憶模式同步切換 `<meta name="theme-color">`。

---

## 5. 無障礙與工藝細節
- **優雅動態降級**：嚴禁在 `@media (prefers-reduced-motion: reduce)` 使用全站 `0.01ms !important` 或 `transition: none` 一刀切；正確做法為剝除位移、彈性縮放、面積拉伸、鏡面掃光、折射動態與裝飾性 keyframes（含無限脈衝／shimmer），保留 `150–160ms` 溫和 `opacity` 淡入淡出，且所有 JS WAAPI、彈簧與觸覺均須經過 `prefersReducedMotion()` 守衛。
- **進階系統偏好與互動性**：因 iOS Safari 不支援 `prefers-reduced-transparency`，預設清透玻璃態（Tier 1/2）須確保深石板文字與高對比符號滿足 WCAG AA 對比（文字 >= 4.5:1、大字與輪廓 >= 3:1），並於系統層級完整支援 `@media (prefers-reduced-transparency: reduce)`、`@media (prefers-contrast: more)` 與 `@media (forced-colors: active)`（同步關閉 `backdrop-filter` 與所有 SVG 位移濾鏡退回高對比實色面板）；常態 UI 不設強制實白瓷面按鈕；全站 `:focus-visible` 外框須在淺珍珠底、珊瑚紅主鍵與黑曜石動態島上皆維持 `>= 3:1` 清晰辨識；所有可點擊元件觸控熱區達 `>= 44×44px`（小按鈕以不衝突之 `::before` 透明熱區補足）。

---

## 6. 現行 UI 結構不變量與測試基準
- **頂欄**：兩層結構——第一行動態四階節日標題（常態無框，展開亮白瓷框）＋ 右側身分／分享膠囊；第二行「日期｜營業」雙段微凹膠囊；四個頂部氣泡一律掛載於 `#headerPopoverPortal` 脫離 `#appHeader`。
- **抽屜與詳情頁**：`data-detent` 掛載於 `#spotListSection`；半開態動態補償 `--sheet-scroll-pad` 確保完整捲底、離開半開即刻歸零；清單卡片採眉標＋獨行店名＋左側選中豎條＋右下 `⋯` 頂層選單；詳情頁採等寬單層輪播卡、固定 3 欄指標橫帶（星等｜價位｜動線，缺值以 `—` 佔位）、完整清洗地址＋電話列與單一主導航鍵（首次詢問偏好，之後於角色彈窗內修改）。
- **系統中樞與模式**：順路排程與單擊刪除之復原一律走黑曜石動態島 `#statusMicroPill`（`tag` 識別＋底部 `2px` WAAPI 倒數細線）；極速匯入琉璃卡開啟期間靜音動態島並純 GPU 退隱底層抽屜；`body.is-memory-mode` 全套暖香檳金覆寫並於 UI 與邏輯入口（`isMemoryReadOnly()`）實施雙重唯讀鎖；嚴禁原生 `<select>`（一律用 `#lgScrubPickerPopover`）。
- **預設模擬機型規範（`agent-browser` 與行動端實測）**：凡佈局檢查、截圖驗證、互動手勢或效能錄製，一律同時涵蓋（均啟用觸控模擬，並驗證 60Hz 穩幀、Chromium 軌 A 外殼折射、iOS 軌 B 控制項折射、回憶模式與減少透明度／高對比／減少動態）：
  - **Samsung Galaxy S25 Ultra（S25U）**：`412 × 892`（DPR `3.5`，Android 15 Chrome Mobile UA）
  - **iPhone 15 Pro（i15 Pro）**：`393 × 852`（DPR `3`，iOS Safari Mobile UA）
