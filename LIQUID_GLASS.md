# 約會地圖 Date Map — 60Hz 深／淺雙主題清透 Liquid Glass 工程規格（`LIQUID_GLASS.md`）

> 本檔為約會地圖 PWA 專屬 **60Hz 深色夜幕預設 ＋ 淺色切換（均含回憶暖香檳／深棕銅模式）Zero-Build Liquid Glass** 唯一光學與觸覺實作規格，技術核心整合 `liquidglass.onemorethink.dev`（`bilalgursen/liquid-glass`）、`kube.io` Snell Bezel 折射、`Glass-HQ` 凝膠拉扯物理、`@samasante/liquid-glass` 4 象限 SDF 位移、`web-haptics` 20ms PWM 震動模型與 Apple WWDC25 材質規範。
>
> 跨生態百科與 SwiftUI 參考範例見 [`docs/LIQUID_GLASS_EXAMPLES.md`](docs/LIQUID_GLASS_EXAMPLES.md)；所有開發細節與架構邊界須同時遵守 [`AGENTS.md`](AGENTS.md)。

---

## 第一章：Date Map 光學定調（邊緣折射為王 × 雙層 3D 立體 × 鄰近光學染色）

1. **邊緣折射為王，拒退回高模糊毛玻璃**：
   - 本專案外殼（頂欄、地圖浮動膠囊、抽屜外殼、彈窗氣泡、動態島）維持**超低內霧（Chromium 軌 A `0.9–2.2px`、Safari Tier 1 `5–7px`）、高飽和（`1.90–1.95`）與清晰雙對角亮邊環（135° 主迎光＋315° 遠側回聲）**，讓弧形邊緣明顯折彎地圖道路與地名，**嚴禁為求可讀性退化成 `12–20px` 高不透明毛玻璃或實白瓷面**。
   - **零糊化可讀性**：改以高純度字階（深色 `#FFFFFF`～`#CBD5E1`、淺色 `#070E1B`～`#334155`）、半階字重（`600`）與緊密字型微光暈（Glyph Halo `text-shadow` / 圖示 `drop-shadow`）解決穿透底圖時的視覺干擾。
2. **透明疊透明 3D 雙層實體立體鐵律（Two-Layer Physical Elevation）**：
   - 透明玻璃外殼內嵌的透明水晶按鈕（`#mobileOptimizeRouteBtn`、`#headerDateModule`、`#roleSwitcherPillBtn`、`#roleCardsGrid .rb-role-card`）必須與有色寶石按鈕遵守**統一實體高度與邊緣光學幾何**：同時具備**接觸影＋雙層浮空擴散影**、**凸面頂弧光**（`radial-gradient`）、**內厚度暗溝**與 **1.25px 135°/315° 遮罩鏡面亮邊環**，讓兩層透明物件在深／淺模式下皆有一眼可辨的高低落差。
3. **鄰近有色按鈕光學染色（Neighbor Chromatic Bleed，取法 `liquidglass.onemorethink.dev` ＋ WWDC25）**：
   - 相鄰於有色按鈕的透明玻璃控制項，其近側弧邊與內壁須承接對應色系的柔和焦散溢色與亮邊反光（中央維持晶瑩清澈）：`#mobileOptimizeRouteBtn` 左緣泛出紅寶石 `+` 溢色、右緣泛出藍寶石導航溢色；`#headerDateModule` 左緣承接心形徽章紅光；`#roleSwitcherPillBtn` 左弧隨角色點色彩泛光（`syncNeighborColorBleed()`）。
4. **陰影紀律與 Apple HIG 層級分割**：
   - **軌 A 外殼層（可 `backdrop-filter`）**：`#appHeader`、`.rb-map-float-capsule`、`.rb-map-zoom-btn`、`#mobileSheetSurface`（`is-full-lifted` 自動卸載）、`#headerPopoverPortal .rb-header-popover`、`#spotActionMenuPopover`、`#lgScrubPickerPopover`、`#spotModal .rb-modal-panel`、`#navProviderPromptPanel`、`#shareQuickImportPanel`、`#statusMicroPill`、`#mobileTabNav`、`footer`。
   - **內容層（嚴禁 `backdrop-filter`）**：捲動清單卡、站點詳情資訊塊、指標條、地址列、排序拖曳卡一律維持乾淨 Level 0 / Level -1 資訊面，**嚴禁玻璃疊玻璃**；全站陰影使用冷石板／深海靛／暖褐棕語意變數，**嚴禁純黑 `rgba(0,0,0,...)`**。

---

## 第二章：Native Liquid Glass 七大 UX 與物理行為

| # | 行為名稱 | 畫面與動畫效果 | 本專案對應與參數基準 |
| :--- | :--- | :--- | :--- |
| **1** | **清透彎月邊緣折射**（`blur → saturate → url`） | 平坦中央 1:1 清晰不游動；弧形邊緣把穿越其後的地圖道路與地名折彎（`strength: 0.062–0.155`, `bend: 0.84–0.94`, `frost: 0.9–2.2px`），搭配 135°/315° 雙對角鏡面亮線 | `SHELL_PRESETS`（`header`/`capsule`/`sheet`/`popover`/`hero`）於 `js/liquid-glass.js` |
| **2** | **按壓凝膠膨脹與指尖拉扯**（`Press Swell & Gel Pull`） | 按下控制項物理膨脹（`scale ~1.045`）＋ 接觸點由內亮起；拖拉依橡皮筋阻尼跟手與面積守恆伸縮，鄰邊溢色同步強化（`--lg-bleed-boost`），放手單段 `omega: 16, zeta: 0.6` 彈回 | `attachGelButtonPhysics()`（獨立 CSS `translate`/`scale` 零干擾 `transform`） |
| **3** | **按壓觸碰液化 ＋ 雙驅動水銀伸縮** | Switch 與分段滑塊靜止維持清晰辨識；按住液化膨脹（Switch `1.38×` 超軌高，`tintOpacity 1→0`）並以 `hold + speed^0.75` 面積守恆微拉伸（`stiffness: 176, damping: 13.6`） | `#menuCheckBtn`、`#rolePushToggleBtn`、5 組分段滑塊、滾輪滑選游標 |
| **4** | **鄰近有色按鈕光學染色**（`Chromatic Bleed`） | 透明按鈕鄰近紅寶石／藍寶石按鈕或色點時，面向鄰居的弧緣承接柔和焦散色暈與亮邊反射，中央保持清透對比 | `syncNeighborColorBleed()` ＋ `css/components.css` `V100` |
| **5** | **封頂三次橡皮筋 ＋ 局部焦點色散** | 越界採 `limit * t * (3 + t * (t - 3))` 平滑封頂；焦點外殼與透鏡維持輕微紅藍邊緣色散（`DISPERSION_SPREAD = 0.22`）鎖 60Hz | `applyCappedRubberBand()`、`populateFilterElement()` |
| **6** | **空間原地展開 ＋ 零破圖景深** | 氣泡自觸發鈕位置動態 `transform-origin` 膨脹長出；開彈窗或排序退後只動 `transform: scale()` ＋ 獨立暗幕 `opacity`，**外殼永遠 `opacity: 1`** | `#headerPopoverPortal`、`body.is-modal-depth-active`、`body.is-sorting-spots` |

---

## 第三章：60Hz 雙軌 SVG 真折射引擎與濾鏡順序

### 3.1 濾鏡管線順序鐵律：`blur() saturate() url(#...)`
> **模糊與飽和必須寫在 `url(#lg-...)` 之前**（例如 `blur(6px) saturate(1.48) url(#lg-shell-header-v1)`）。若倒過來把 `blur()` 寫在 `url()` 後方，SVG 折射產生的銳利鏡面高光、彎月唇邊與主角色散會被二次糊掉。

### 3.2 四象限對稱 SDF ＋ 三合一貼圖管線
- **4× 加速演算法**：僅計算左上 1/4 象限 SDF 與 1D `Float32Array` 拱頂查表，再鏡射至其餘三象限（反向 `dx/dy`）；中央以 `erf(innerSdf * falloff)` 平坦歸零（文字絕不失真），外緣疊加 `6.75 * s² * (1 - s)` 彎月液唇，B 通道預烘焙 45° 高光＋內發光（淺底搭配 `sheenDark`）。
- **四條不可刪 SVG 屬性**：
  1. `color-interpolation-filters="sRGB"`（禁止預設 `linearRGB`）
  2. `<feFlood flood-color="rgb(128,128,128)" />` ＋ `<feComposite operator="over" />` 鋪底防邊緣拉扯
  3. `filterUnits="userSpaceOnUse"` ＋ 負出血邊界（`-margin` ~ `w + 2*margin`）
  4. 尺寸變化 `90ms` debounce 重算與移動更新時，**遞增 `filter.id` 版本號（`v1 → v2`）**破除快取。

### 3.3 雙軌跨瀏覽器引擎架構

| 軌道 | 適用對象 | Chromium（Android / Desktop） | Safari（iOS / iPadOS / macOS）＋ Firefox |
| :--- | :--- | :--- | :--- |
| **軌 A：地圖上方外殼** | `#appHeader`、`.rb-map-float-capsule`、`.rb-map-zoom-btn`、`#mobileSheetSurface`、`#statusMicroPill`、開啟中之氣泡／彈窗／極速匯入卡 | `backdrop-filter: blur(0.9–2.2px) saturate(1.90–1.92) url(#lg-shell-...)`；隱藏或 `is-full-lifted` 即卸載 `.is-refracting` | Tier 1 超低霧清透：`blur(5–7px) saturate(195%)` ＋ 135°/315° 高光弧線 ＋ 字型微光暈（**絕不複製地圖 DOM/Canvas**） |
| **軌 B：自包含控制項原地透鏡** | 5 組分段滑塊、2 組開關（`#menuCheckBtn`、`#rolePushToggleBtn`）、`#lgScrubPickerPopover` | 按壓／拖曳液化時啟用原地 `filter: url(#lg-ctrl-...)` ＋ 輕微色散 | **全平台包含 iOS Safari 皆支援原地 `filter: url(#lg-ctrl-...)`**（嚴守下方 WebKit 六大鐵律） |

#### WebKit / iOS Safari 六大鐵律（軌 B 強制遵守）
1. **嚴禁對套用 `filter: url()` 的來源元素逐幀 `transform`** — 移動透鏡時改更新 `<feImage>` `x/y/width/height` ＋ CSS `clip-path`。
2. **高光改讀 `rawMap`**（`specularFromRawMap = isWebKit`）。
3. **鎖定 `filterResolution = 1`**（高 DPR 手機防糊防卡）。
4. **來源容器明確 `px` 高度 ＋ `overflow: hidden; contain: paint`**。
5. **補償 `zoom = outerWidth / innerWidth`** 且每次座標更新遞增 `filter.id`。
6. **`isWebKit` 偵測納入 `/iPhone|iPad|iPod/i`**（確保 iOS Chrome `CriOS` / Edge `EdgiOS` 一併走安全路徑），且 Blink 偵測明確排除 iOS UA。

---

## 第四章：Date Map 深／淺雙主題 CSS 配方、Backdrop Root 與無障礙

### 4.1 深／淺雙主題三級配方（使用語意變數，禁純黑陰影與厚重毛玻璃）

- **深色夜幕預設（`html[data-theme="dark"]`）**：外殼採低不透明深海煙燻透明底（`rgba(10–22, 16–32, 30–54, 0.32–0.62)`）＋ 高純度白字（`#FFFFFF`～`#CBD5E1`）＋ 字型暗光暈（`0 1px 4px rgba(2,6,23,0.86)`）；透明按鈕使用頂部亮圓頂＋雙層深海擴散影＋`1.25px` 135°/315° 鏡面環拉出 3D 實體浮空感。
- **淺色模式（`:root`）**：外殼採清透冷白（`0.26–0.56`）＋ 極深墨字（`#070E1B`～`#334155`）＋ 緊密白光暈（`0 1px 3px rgba(255,255,255,0.96)`）。

```css
/* Tier 0：無 backdrop-filter 環境基準（以淺色為例，深色覆寫為 #0F172A） */
.lg-shell-surface {
  color: var(--ink-l1);
  background: rgba(244, 248, 253, 0.90);
  border: 1px solid var(--lg-shell-outer-hairline);
}

/* Tier 1：Safari / Firefox 超低模糊清透玻璃（5–7px + 高飽和） */
@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {
  .lg-shell-surface {
    background: var(--lg-shell-tint-popover);
    -webkit-backdrop-filter: var(--lg-shell-blur-tier1);
    backdrop-filter: var(--lg-shell-blur-tier1);
    box-shadow:
      inset 0 1px 0 var(--lg-shell-specular-top),
      inset 0 0 0 1px var(--lg-shell-rim-inner),
      var(--shadow-floating);
  }
}

/* Tier 2：Chromium 外殼即時 SDF 折射（由 js/liquid-glass.js 動態寫入 inline filter URL） */
/* 順序恆為：blur(0.9–2.2px) saturate(1.90–1.92) url(#lg-shell-...) */

/* 無障礙覆寫：同步關閉模糊與所有 SVG filter（覆蓋 Safari 不支援 reduced-transparency 的盲區） */
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .lg-shell-surface,
  .lg-shell-surface.is-refracting {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    filter: none !important;
    background: rgba(248, 250, 252, 0.97) !important;
    border-color: rgba(15, 23, 42, 0.34) !important;
  }
}

@media (forced-colors: active) {
  .lg-shell-surface,
  .lg-shell-surface.is-refracting {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    filter: none !important;
    background: Canvas !important;
    color: CanvasText !important;
    border: 1px solid CanvasText !important;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lg-shell-surface {
    animation: none !important;
    transition: opacity 155ms ease !important;
  }
}
```

### 4.2 Backdrop Root 與 60Hz 效能紅線
- **嚴禁在 `opacity < 1`、`filter`、`clip-path`、`mask` 或另一層 `backdrop-filter` 內部放置 `backdrop-filter`**：
  - 彈窗景深退後（`body.is-modal-depth-active`）與排序舞台（`body.is-sorting-spots`）**禁止對 `#appHeader` 或 `#mobileSheetSurface` 設 `opacity < 1`**，僅保留 `transform: scale(...)` ＋ 獨立純 `opacity` 暗幕層。
  - `#mobileSheetSurface` 內部禁止任何子節點掛 `backdrop-filter`；操作列三鍵動態 `clip-path` 期間禁止子鍵掛 `backdrop-filter` 或父層掛 `filter: drop-shadow`。
- **焦點指示（Focus Ring）**：珊瑚紅主鍵（`.lg-btn-gem`）採深石板＋白雙環外框，黑曜石動態島按鈕採純白外框，其餘淺底採系統強調色外框（全站 `>= 3:1`）。
- **優雅動態降級**：`prefers-reduced-motion: reduce` 剝除位移、彈簧、掃光與無限循環動畫（含 shimmer / GPS 脈衝），**保留 `150–160ms opacity` 淡入淡出**。

---

## 第五章：60Hz 穩幀物理與 20ms PWM 觸覺引擎（`js/physics.js`）

- **60Hz 穩幀節拍**：在 120Hz ProMotion / LTPO 螢幕鎖定整數 `1:2` 分頻穩跑 60Hz（`16.6ms`），將 GPU 餘裕保留給光學折射並徹底消除 VRR 升降頻抖動。
- **9 級材質震動預設（移植 `web-haptics` 20ms PWM，禁 `buzz`）**：

| 語意等級（相容別名） | 波型規格（`duration @ intensity`） | 對應觸發時機 |
| :--- | :--- | :--- |
| `selection`（`tick`） | `8ms @ 0.3` | 分段切換、輪播刻度、滑選越線（iOS 節流 `>=30ms`／Android `>=16ms`） |
| `rigid` | `10ms @ 1.0` | 硬邊玻璃小圖示（總覽／定位／展開／複製） |
| `light`（`tap`） | `15ms @ 0.4` | 次級鈕、開關切換完成、輕量氣泡展開 |
| `soft`（`damped`） | `40ms @ 0.5` | **Switch／分段滑塊按壓液化**、抽屜阻尼停靠、想去／納入微彈 |
| `medium`（`snap`） | `25ms @ 0.7` | 主 CTA 確認、拖曳浮空卡磁吸落位、彈窗／琉璃卡彈出 |
| `heavy`（`longPress`） | `35ms @ 1.0` | 長按 `175ms` 蓄力進入四層 Z 軸排序舞台 |
| `success`（`confirm`） | `30ms@0.5` → `60ms` → `40ms@1.0` | 儲存成功、匯入完成、一鍵順路排程完成 |
| `warning` | `40ms@0.8` → `100ms` → `40ms@0.6` | 刪除前警示、逼近邊界／橡皮筋極限 |
| `error` | `40ms@0.7`→`40`→`40@0.7`→`40`→`40@0.9`→`40`→`50@0.6` | 驗證失敗、Worker 解析錯誤、唯讀鎖拒絕 |

- **減少動態震動策略（2A）**：`prefersReducedMotion()` 為真時，停用連續刻度與裝飾性微震（`selection` / `rigid` / `light` / `soft`），**保留 `medium` / `heavy` / `success` / `warning` / `error` 關鍵結果回饋**。
- **iOS 26.5+ / 27 防封殺橋接**：`#__iosTapticBridge` 必須位於**視口內（`position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1`）**，嚴禁 `display:none` 或 `top:-9999px`；僅限同步手勢內觸發（非同步結果在 iOS 交由動態島呈現），外層 `e.stopPropagation()` 且不 `preventDefault()`。

---

## 第六章：上線檢核紅線（Date Map 8 大反模式）

1. ❌ **將外殼做回高不透明實白瓷面或 `12–26px` 重霧毛玻璃**：徹底失去 Liquid Glass 邊緣折射與清透水潤感。
2. ❌ **透明介面上放置毫無雙層陰影／鏡面高光／內厚度的扁平透明按鈕**：兩層透明糊成一片，分不清前景控制項與底層外殼。
3. ❌ **無視鄰近有色按鈕之焦散溢色與按壓縮水**：相鄰紅／藍有色按鈕的透明按鈕若毫無側邊色暈呼應、或按下生硬縮水而非物理膨脹＋指尖拉扯，會顯得拼貼不協調。
4. ❌ **把 `url(#...)` 寫在 `blur()` 前面**：鏡面高光與液唇會被後方模糊吃掉。
5. ❌ **在 `#mobileSheetSurface` 內部、動態 `clip-path` 子層或 `opacity < 1` 父層放 `backdrop-filter`**：觸發 Backdrop Root 空白模糊與閃爍。
6. ❌ **在 WebKit 對 `filter: url()` 來源元素逐幀 `transform`**：導致 iOS Safari 直接丟棄濾鏡 pass。
7. ❌ **僅依賴 `@supports (backdrop-filter: url(#...))` 或 `prefers-reduced-transparency`**：導致 Safari 靜默失效或高對比下未關濾鏡。
8. ❌ **在一般文字／清單區濫用全區色散、手寫 `rgba(0,0,0)` 陰影或用低對比暗灰字（如 `#64748B`）**：破壞深／淺雙模式可讀性與主題調性。
