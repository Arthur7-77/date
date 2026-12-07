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
  - `js/liquid-glass.js`：原生 Zero-Build 雙軌液態玻璃光學引擎（4 象限對稱 SDF 位移／高光貼圖、Chromium 外殼 `blur→url` 與全平台／iOS Safari 自包含控制項原地 `filter: url()` 透鏡）
  - `js/physics.js`：穩幀 60Hz 解析解彈簧、雙驅動 `createLensWobble`、`applyCappedRubberBand`、WAAPI 微互動、FLIP 與雙平台 20ms PWM 觸覺震動引擎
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

### 2.1 Liquid Glass 動態光學鐵律（深度提煉自 `liquidglassdesign.com/video` 75+ 動態實證）
1. **七大動態互動原型分層**：涵蓋「① 即時光學折射與 Live DOM / Shader（`WebGL2 Optical Study`、`Dynamo Caffeina`、`html-in-canvas`）」「② 微控制項觸碰液化與狀態翻轉（`Liquid Glass Switch`、`Buttons Hover Effect`、`Dark ⇆ Light Toggle`、`Voice AI`）」「③ 工具列／側邊欄／彈窗空間展開與形變合併（`Camera Toolbar`、`Sidebar UI`、`Modal Window`）」「④ 環境響應式播放器／鬧鐘／小工具（`RISE Bloom Alarm`、`Music Player`、`Flight Widgets`）」「⑤ 高對比金融卡與 Bento 敘事浮動」「⑥ 3D 空間視差與 AR HUD」「⑦ 純光學母題（`Caustics` 焦散、`Iridescent bubble` 薄膜虹彩、內液晃動）」。商用 UI 一律取前四類之克制光學物理，焦散與虹彩僅作首屏或專屬狀態的極克制點綴。
2. **中央安定、邊緣折射（Bezel-Only Refraction & Live DOM）**：
   - 如 `Dynamo Caffeina` 原則與 4 象限對稱 SDF 模型：以 `erf(innerSdf * falloff)` 確保**平坦中央區恆定 1:1 清晰與低模糊**（文字絕不游動失焦），僅在弧形倒角邊緣（Bezel）搭配彎月面液唇曲線（`6.75 * s² * (1 - s)`）折彎背景直線與照片。
   - **真 DOM 不可妥協**：任何折射與光學動態皆須保留原生可選取文字、可點擊連結與鍵盤焦點（`text stays selectable, links stay clickable, motion is real`），**嚴禁將 UI 文字烤成靜態截圖或假紋理**。
3. **方向性鏡面高光流動與淺底暗緣（Directional Specular, `sheenDark` & Pointer Light）**：
   - 以單一主環境光方向（頂部／左上柔光）建立非對稱 Rim Light，禁止四邊均勻死白描邊；在本專案淺珍珠白／明亮地圖底面上，須同步搭配**乘算暗緣（`sheenDark`）與 iOS 27 外圍較深髮絲線**，防止白邊沒入亮背景。
   - 高光流動由三類訊號驅動：① **指標／觸控跟隨與由內亮起**（精準指標 Hover 時邊緣光帶隨游標柔和滑移；按壓瞬間自接觸點向內亮起擴散）、② **底層內容明暗耦合**（清單／照片滑過浮動列底下時柔和過渡反光與底色）、③ **主動手勢微視差超前**（拖曳或高速甩動時高光帶微超前位移放大厚度感；不採用 iOS 27 已退場的陀螺儀常態晃動）。
4. **觸碰四階段連續物理狀態機**：
   - **靜止態（Quiet Rest）**：低干擾、邊界克制，標準開關與滑塊維持清晰實白底（`tintOpacity: 1` ＋ `restShadowOpacity`）不搶戲。
   - **接觸液化態（Touch-Down & Liquefy）**：指尖落下 0ms 響應，控制項呈現輕量張力回饋或局部浮起液化（如 Switch／Segmented 圓鈕按住瞬間膨脹放大超軌高，以連續 `tintOpacity (1 → 0)` 與陰影交叉淡接化為清澈放大折射透鏡並由內微亮）。
   - **表面張力與速度分級態（Surface Tension & Velocity Stretch）**：慢速拖曳保持剛性圓角與精準 1:1 跟手；按壓張力加上高速橫甩速度（`hold + speed^0.75` 雙驅動）觸發面積守恆微幅拉伸，越界時採封頂三次橡皮筋阻力（`limit * t * (3 + t * (t - 3))`），相鄰玻璃靠近時呈現磁吸融合預兆。
   - **黏滯彈簧收斂態（Viscous Spring Settle）**：放手繼承初速並以臨界阻尼或極微欠阻尼彈簧迅速收斂回飽滿圓角與靜止實底，**絕無塑膠感多段果凍餘震**。
5. **空間連貫形變（Spatial Continuity & Morphing）**：
   - 元件從哪裡來就從哪裡長出來：按鈕原地展開為選單／氣泡（動態 `transform-origin`、SwiftUI `GlassEffectContainer` ＋ `glassEffectID` `.matchedGeometry`、Web 單軌 `clip-path`／`liquid-gooey` 思路）；遠距離元素現身則改以柔和顯影（`.materialize`／`@starting-style`），且所有條件進場必成對定義退場（Exit）。
   - 面積放大時模擬「較厚材質」（外陰影加深、散射更柔），大面積選單／側邊欄僅微調明暗、**絕不隨底圖整面翻轉深淺色**。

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
3. **頁籤與滑塊分級水銀速度感**：慢拖與點擊採純 `translate3d` 光學滑水零變形；按壓與高速橫甩採雙驅動面積守恆微拉伸（`createLensWobble`，`stiffness: 176, damping: 13.6, cap: 0.34`）搭配高光帶超前微移與 `tintOpacity (1→0)` 液化透鏡，保持圓角飽滿不變形且零過衝。
4. **排序模式四層 Z 軸舞台 ＋ 低頻微呼吸**：長按 `≡` 把手（`175ms linear` 誠實蓄力）進入連續排序工作台，保留四層 Z 軸透視（遠景壓暗退後、獨立聚光遮罩、舞台托盤前浮、內凹落點槽與浮空深影），遮罩改採純 `opacity` 層不直接動畫毛玻璃底色亦不對 `backdrop-filter` 外殼直接套用 `opacity < 1`；待排卡片採極輕微低頻微呼吸（`±0.35deg / 420ms`），拖曳任一張卡時自動暫停其餘卡片呼吸並將浮空卡嚴格夾限於抽屜頂底可視安全區內防止遮擋破圖。

---

## 3. 效能、60Hz 雙軌光學與零 CLS 紅線
- **60Hz 穩幀節拍與雙軌真折射架構（詳見 `LIQUID_GLASS.md` 第三章）**：
  - **幀率預算**：主迴圈與物理彈簧鎖定穩定 **60Hz（`16.6ms`/幀）**，在 120Hz 裝置採 `1:2` 整數跳幀維持等距節拍，消除 60↔120 降頻抖動並預留光學運算餘裕。
  - **軌 A — 地圖上方清透外殼（Chromium `blur → url` / Safari Tier 1 低模糊）**：頂欄、地圖浮動膠囊、桌機縮放鈕、動態島與同時僅開啟 1 個的氣泡／彈窗／極速匯入卡，採低模糊（`6–11px`）與低透明清透底色（`alpha 0.34–0.62`，去實白瓷面）；Chromium 掛載 4 象限 SDF ＋ `feFlood(128,128,128)` 邊緣保護 ＋ 遞增 `filter.id` 快取破除的 `backdrop-filter: blur(...) saturate(...) url(#svg)`（**blur 必先於 url**；尺寸變動 90ms debounce 重算，隱藏或無障礙實色模式立刻卸載）；Safari / Firefox 外殼採 Tier 1 低半徑模糊（`8–11px`）＋ `saturate(155%–158%)` ＋ 方向高光與淺底暗緣（嚴禁複製地圖 DOM/Canvas）。
  - **軌 B — 自包含控制項原地透鏡（全平台含 iOS Safari `filter: url()`）**：背景即自身軌道 DOM 的控制項（分段切換滑塊 `#mobileExpandedSegmented`/`#mobileTravelModeSegmented`/`#roleNavTrack`/`#mobileTabSegmented`、開關 `#menuCheckBtn`/`#rolePushToggleBtn`、滑選游標 `#lgScrubPickerPopover`）於按壓／拖曳液化時啟用全平台原地 `filter: url(#svg)` 真折射，嚴守 **WebKit 六大鐵律**（① 絕不對 `filter: url()` 來源元素逐幀套 `transform`，改移動 `feImage` 座標與 `clip-path`；② WebKit 鏡面高光改讀 `rawMap`；③ WebKit 鎖定 `filterResolution = 1`；④ 來源容器明確 `px` 高度 ＋ `overflow: hidden; contain: paint`；⑤ 補償 `zoom = outerWidth / innerWidth` 且每次更新遞增 `filter.id`；⑥ WebKit 偵測納入 `/iPhone|iPad|iPod/i`）。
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
