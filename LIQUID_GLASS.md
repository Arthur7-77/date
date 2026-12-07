# 約會地圖 Date Map — 60Hz 淺色清透 Liquid Glass 工程規格（`LIQUID_GLASS.md`）

> 本檔為約會地圖 PWA 專屬 **60Hz 淺色雙主題（冷珍珠地圖底 ＋ 回憶暖香檳金）Zero-Build Liquid Glass** 唯一光學與觸覺實作規格，技術核心取法 `@samasante/liquid-glass` 的 4 象限 SDF 位移／彎月液唇／雙驅動水銀拉伸物理、`web-haptics` 20ms PWM 震動模型與 iOS 26/27 材質原則。
>
> 跨生態百科與通用深色／SwiftUI 範例已移至 [`docs/LIQUID_GLASS_EXAMPLES.md`](docs/LIQUID_GLASS_EXAMPLES.md)；所有開發細節與架構邊界亦須同時遵守 [`AGENTS.md`](AGENTS.md)。

---

## 第一章：Date Map 光學定調（去實白瓷面 × 清晰中央 × 邊緣折射）

1. **物理透鏡，而非厚白霧（告別實白瓷面）**：
   - 本專案外殼（頂欄、地圖浮動膠囊、彈窗氣泡、動態島、抽屜外殼）一律採**低模糊（`6–11px`）、低不透明度清透底色（`alpha 0.34–0.62`）＋ 高飽和（`145%–160%`）**，讓地圖道路、地名與環境色真正透過玻璃折射，**嚴禁高不透明（`0.78–0.96`）實白瓷面或 `18–26px` 重霧模糊**遮蔽底圖。
2. **光學三線 ＋ 淺底暗緣（`sheenDark`）**：
   - 明亮地圖底面上不能只畫白框（會與白雲／亮街道融為一體），必須同時具備：① **頂部迎光亮線**（`inset 0 1px 0`）、② **內部極細高光邊環**、③ **iOS 27 外圍較深髮絲線（冷石板 `rgba(15,23,42,0.11)` / 回憶暖褐棕 `rgba(120,82,36,0.18)` ＋ 貼圖 `sheenDark` 乘算暗緣）**。
   - 陰影全面使用 `css/tokens.css` 與 `css/theme.css` 的冷石板／暖褐棕語意變數，**嚴禁純黑 `rgba(0,0,0,...)`**。
3. **Apple HIG 第一鐵律：功能層用玻璃，內容層用實底**：
   - **軌 A 外殼層（可 `backdrop-filter`）**：`#appHeader`、`.rb-map-float-capsule`、`.rb-map-zoom-btn`、`#mobileSheetSurface`、`#headerPopoverPortal .rb-header-popover`、`#spotActionMenuPopover`、`#lgScrubPickerPopover`、`#spotModal .rb-modal-panel`、`#navProviderPromptPanel`、`#shareQuickImportPanel`、`#statusMicroPill`、`#mobileTabNav`、`footer`。
   - **內容層（嚴禁 `backdrop-filter`）**：捲動清單卡、站點詳情資訊塊、指標條、地址列、排序拖曳卡一律維持乾淨 Level 0 / Level -1 實透資訊面，**嚴禁玻璃疊玻璃**。
   - **單一高對比實色 CTA 法則**：操作群組內永遠只保留 1 顆珊瑚紅寶石實色主鍵（如 `#mobilePrimaryAddSpotBtn`），其餘按鈕維持清透／次級玻璃，鎖定視覺焦點且避免危險／主行動語意被底圖染色。

---

## 第二章：Native Liquid Glass 七大 UX 與物理行為

| # | 行為名稱 | 畫面與動畫效果 | 本專案對應與參數基準 |
| :--- | :--- | :--- | :--- |
| **1** | **清透彎月折射**（`blur → saturate → url`） | 平坦中央 1:1 清晰不游動；弧形邊緣把穿越其後的地圖道路與文字向內折彎，帶斜 45° 鏡面亮線與淺底暗緣 | `@samasante/liquid-glass` `MATERIAL_OPTICS`：`frost: 6`、`strength: 0.04–0.055`、`bend: 0.42–0.48`、`bendWidth: 0.16` |
| **2** | **按壓觸碰液化**（`tintOpacity 1 → 0`） | 分段滑塊與開關圓鈕**靜止時維持高對比清晰微透白底（保狀態辨識）**；指尖按住／拖曳 0ms 浮起膨脹（Switch `1.38×` 超軌高），白底淡出變為清澈放大折射水滴，放手彈回原狀 | `#menuCheckBtn`、`#rolePushToggleBtn`、4 組分段滑塊、滾輪滑選游標 |
| **3** | **雙驅動水銀伸縮**（`Lens Wobble`） | 按壓保持張力 `hold` 疊加拖曳橫甩速度 `min(0.34, speed^0.75 / 84)` 驅動面積守恆微拉伸（`stiffness: 176, damping: 13.6`），停止瞬間臨界／極微欠阻尼收斂 | `createLensWobble()` 於 `js/physics.js` ＋ `js/liquid-glass.js` |
| **4** | **封頂三次橡皮筋**（`rubberBand`） | 滑動越過左右軌道或邊界時，阻力依 `limit * t * (3 + t * (t - 3))` 平滑封頂收緊，放手絲滑歸位 | `applyCappedRubberBand()` |
| **5** | **局部焦點水晶色散**（RGB Dispersion） | 僅對**焦點主角**於液化透鏡、極速匯入琉璃卡、地圖浮動膠囊啟用輕微紅藍邊緣色散（`DISPERSION_SPREAD = 0.22`）；大面積頂欄與抽屜關閉色散穩鎖 60Hz | 軌 B 液化透鏡、`#shareQuickImportPanel`、`.rb-map-float-capsule` |
| **6** | **指尖由內點亮 ＋ 指標跟隨** | 觸控按下瞬間自接觸點向內散開柔和白光（純 GPU `opacity` 偽元素）；桌機滑鼠（`@media (hover: hover)`）移動時高光帶隨游標柔和滑移 | `.lg-press-glow`（零 `box-shadow` 動畫） |
| **7** | **空間原地展開 ＋ 零破圖景深** | 氣泡／選單從觸發鈕位置動態 `transform-origin` 膨脹長出；開彈窗或排序退後時只動 `transform: scale()` ＋ 獨立暗幕 `opacity`，**玻璃外殼永遠保持 `opacity: 1`** | `#headerPopoverPortal`、`body.is-modal-depth-active`、`body.is-sorting-spots` |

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
| **軌 A：地圖上方外殼** | `#appHeader`、`.rb-map-float-capsule`、`.rb-map-zoom-btn`、`#statusMicroPill`、開啟中之氣泡／彈窗／極速匯入卡 | `backdrop-filter: blur(6px) saturate(1.48) url(#lg-shell-...)` ＋ `sheenDark`；隱藏即卸載 `.is-refracting` | Tier 1 清透低模糊：`blur(8–11px) saturate(155%–158%)` ＋ 頂部高光 ＋ 外圍暗髮絲線（**絕不複製地圖 DOM/Canvas**） |
| **軌 B：自包含控制項透鏡** | 4 組分段滑塊、2 組開關（`#menuCheckBtn`、`#rolePushToggleBtn`）、`#lgScrubPickerPopover` | 按壓／拖曳液化時啟用原地 `filter: url(#lg-ctrl-...)` ＋ 輕微色散 | **全平台包含 iOS Safari 皆支援原地 `filter: url(#lg-ctrl-...)`**（嚴守下方 WebKit 六大鐵律） |

#### WebKit / iOS Safari 六大鐵律（軌 B 強制遵守）
1. **嚴禁對套用 `filter: url()` 的來源元素逐幀 `transform`** — 移動透鏡時改更新 `<feImage>` `x/y/width/height` ＋ CSS `clip-path`。
2. **高光改讀 `rawMap`**（`specularFromRawMap = isWebKit`）。
3. **鎖定 `filterResolution = 1`**（高 DPR 手機防糊防卡）。
4. **來源容器明確 `px` 高度 ＋ `overflow: hidden; contain: paint`**。
5. **補償 `zoom = outerWidth / innerWidth`** 且每次座標更新遞增 `filter.id`。
6. **`isWebKit` 偵測納入 `/iPhone|iPad|iPod/i`**（確保 iOS Chrome `CriOS` / Edge `EdgiOS` 一併走安全路徑），且 Blink 偵測明確排除 iOS UA。

---

## 第四章：Date Map 淺色 CSS 三級配方、Backdrop Root 與無障礙

### 4.1 淺色實戰三級配方（使用語意變數，禁純黑陰影）

```css
/* Tier 0：無 backdrop-filter 環境基準 */
.lg-shell-surface {
  color: var(--ink-l1);
  background: rgba(244, 248, 253, 0.90);
  border: 1px solid var(--lg-shell-outer-hairline);
}

/* Tier 1：Safari / Firefox 清透低模糊玻璃 */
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
/* 順序恆為：blur(6px) saturate(1.48) url(#lg-shell-...) */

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

## 第六章：上線檢核紅線（Date Map 6 大反模式）

1. ❌ **將外殼做回高不透明實白瓷面或 `18–26px` 重霧**：失去清透感與邊緣折射。
2. ❌ **把 `url(#...)` 寫在 `blur()` 前面**：鏡面高光與液唇會被後方模糊吃掉。
3. ❌ **在 `#mobileSheetSurface` 內部、動態 `clip-path` 子層或 `opacity < 1` 父層放 `backdrop-filter`**：觸發 Backdrop Root 空白模糊與閃爍。
4. ❌ **在 WebKit 對 `filter: url()` 來源元素逐幀 `transform`**：導致 iOS Safari 直接丟棄濾鏡 pass。
5. ❌ **僅依賴 `@supports (backdrop-filter: url(#...))` 或 `prefers-reduced-transparency`**：導致 Safari 靜默失效或高對比下未關濾鏡。
6. ❌ **在一般文字／清單區濫用全區色散或手寫 `rgba(0,0,0)` 陰影**：破壞可讀性、拖垮 60Hz 幀率與主題調性。
