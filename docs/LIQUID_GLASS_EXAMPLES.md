# Liquid Glass 跨生態參考範例與設計百科（`docs/LIQUID_GLASS_EXAMPLES.md`）

> 本檔收錄原 [`LIQUID_GLASS.md`](../LIQUID_GLASS.md) 之跨平台設計百科與參考範例（SwiftUI 原生寫法、181+ 作品集分類、音樂／儀表板／小工具／Icon Composer 2 規範與深色背景通用 CSS 配方）。
> 若為本專案（約會地圖 Date Map 60Hz 淺色 Zero-Build PWA）開發或修改樣式，請以精簡後的 [`LIQUID_GLASS.md`](../LIQUID_GLASS.md) 與 [`AGENTS.md`](../AGENTS.md) 為唯一實作準則。

---

## 一、181+ UI Design 作品集場景與視覺文法

### 1.1 七大高頻產品場景模式（歸納自 `liquidglassdesign.com/ui`）

| 產品場景 | 代表設計模式 | 核心構圖與材質策略 |
| :--- | :--- | :--- |
| **1. 微元件與互動控制項**（佔比最高 ~28%） | 按鈕、浮動 Tab Bar、音量滑桿、開關、步進器、色輪、下拉選單、搜尋面板 | 以膠囊（Pill）與正圓形為主導；聚焦「靜止安靜 → 懸停亮起 → 按壓／拖曳透鏡膨脹 → 彈性回落」的物理微互動。 |
| **2. Fintech / SaaS 儀表板與 Crypto** | Payrix、QuickBooks、Metria AI、monobank、Energy Analytics | **「主視覺餘額卡／底部操作列用玻璃 ＋ 交易清單與圖表用實白底」**；採超大等寬 KPI 與單一任務焦點卡片。 |
| **3. 音樂與影音播放器** | Apple Music、Spotify 2026、macOS Now Playing、AR Video Player | **最天然的 Liquid Glass 載體**：以高彩度專輯封面或影片作為折射光源，疊加低干擾控制膠囊與直線進度條。 |
| **4. 小工具與日常系統工具** | 天氣、航班、Smart Stack、Notes、Camera 2025、鬧鐘、OTP 驗證 | 嚴格「**一卡一大數值＋一輔助標籤**」，高度仰賴 SF Pro / SF Mono 與 SF Symbols，確保透明單色模式仍可讀。 |
| **5. AI 助理、健康與生活** | ChatGPT、Notis+、Provit Nutrition、Running Tracker、Smart Home | AI 產品常用「發光流動虹彩球體 ＋ 單一浮動語音／輸入膠囊」；健康類以白底資料搭配微型玻璃透鏡把手兼得質感與可讀性。 |
| **6. 地圖、旅遊與交通導航** | Waze Redesign、Plane Maps、Travel Assistant、AR HUD | 地圖與實景滿版鋪底，搜尋列與底部路線卡以浮動玻璃膠囊懸浮，減少視覺壓迫感。 |
| **7. App 圖示、空間計算與 WebGL 實驗** | Safari / Maps / Mirror / Chess 圖示、VisionOS 3D、WebGL2 Optical Study | 探索邊緣折射、焦散（Caustics）、RGB 色散與 3D 景深；商用產品多將色散保留給首屏焦點，常規 UI 則收斂。 |

### 1.2 截圖 7 項快速辨識清單（Liquid Glass vs. Glassmorphism）

| 檢核維度 | 傳統玻璃擬態（Glassmorphism, 2020） | Apple Liquid Glass（2025–2027） |
| :--- | :--- | :--- |
| **1. 邊緣後方直線** | 街道、文字、地平線僅均勻淡入模糊 | 穿過中央保持平直，經過**邊緣處明顯折角或彎曲** |
| **2. 邊框高光** | 四周粗細一致的 `1px` 均勻半透明白框 | **方向性鏡面光澤**（一側粗亮、另一側細弱或無） |
| **3. 模糊分布** | 整塊面板均勻霧化，背景僅剩色塊 | 中央較清晰、越靠近圓弧邊緣扭曲越明顯 |
| **4. 邊緣色散** | 無 | 透鏡或著色器常帶細微 **RGB 色邊／虹彩（Dispersion）** |
| **5. 所在層級** | 整張卡片、整個儀表板、整頁背景皆霧面 | **僅限浮動功能層**（標籤頁列、工具列、控制項、浮於媒體之卡片） |
| **6. 動態行為** | 面板滑動或淡入淡出，形狀固定不變 | 控制項可**合併、分裂、原地變形**為選單或觸碰液化 |
| **7. 文字與符號色調** | 固定單一文字色，不隨底層內容變換 | 小元件符號在淺背景自動轉深、在深背景自動轉淺 |

### 1.3 iOS 26 → iOS 27 / macOS 27 關鍵演進
- **全系統透明度滑桿**：取代 iOS 26.1 的「透明／不同色調」二選一，使用者可從「超透明」一路連貫調至「完全著色（近實色）」，「減少透明度」與「增加對比」仍為獨立輔助覆寫開關。
- **材質重調校**：外圍新增一圈**較深邊緣**提升區隔與立體感、鏡面高光更亮。
- **統一捲動頂部工具列**：內容捲至頂部浮動列下方時，自動呈現更不透明的視覺分隔（Scroll Edge Effect）。
- **App 圖示更銳利（Icon Composer 2）**：改由多層獨立玻璃圖層與**逐圖層折射**構成，採上方「全新垂直光線角度」，移除 iOS 26 陀螺儀動態高光。
- **macOS 27（Golden Gate）**：全系統視窗統一圓角半徑、側邊欄貼齊視窗邊緣不再懸浮、側邊欄圖示恢復強調色。
- **相容模式退場**：`UIDesignRequiresCompatibility = YES` 在 iOS/macOS 27 SDK 建置時將直接被系統忽略。

---

## 二、SwiftUI 與跨生態元件規範（非本專案原生碼參考）

### 2.1 SwiftUI 原生對應寫法
- 按鈕：`.buttonStyle(.glass)`、`.buttonStyle(.glassProminent)`、自訂視圖 `.glassEffect(.regular.tint(.accentColor).interactive())`；多顆並排必包於 `GlassEffectContainer(spacing: ...)`。
- 照片浮卡：照片疊 `.overlay(.black.opacity(0.35))`，卡片採 `.padding(20)` + `.foregroundStyle(.white)` + `.glassEffect(.clear, in: .rect(cornerRadius: 28))`。卡片內部按鈕改用 `.buttonStyle(.plain)` 杜絕玻璃疊玻璃。
- 自訂拖曳液化圓鈕：靜止 `28 × 28` 實白圓 `.scaleEffect(1)` → 拖曳中 `.fill(.clear)` + `.glassEffect(.regular.interactive(), in: .circle)` + `.scaleEffect(1.4)`，配 `.animation(.spring(duration: 0.25), value: isDragging)`。

### 2.2 標籤頁列與導覽列 HIG 原則
- **工具列 4 條硬規則**：唯一醒目完成鍵放最右端；返回與關閉用符號；標題 <= 15 字元；內部元件同心圓角。
- **標籤頁列 7 條規則**：僅切換區塊不放動作、深層頁保持可見、數量精簡（iPad <= 5）、空區塊頁內顯示空狀態、標籤限 1 詞配實心符號、富彩背景採單色／高對比強調色、少覆寫系統背景。
- **底部附加元件（Bottom Accessory）**：`.expanded` 完整摘要 → 捲動收合 `.inline` 時移除文字標題，僅留縮圖與主操作鈕。

### 2.3 媒體播放器（Music & Video Player）
- **方案 A（整張玻璃播放卡）**：外框 `.glassEffect(.regular, in: .rect(cornerRadius: 28))`（內距 `20px`、區塊間距 `16px`、封面 `64×64` 圓角 `12px`），內部控制改 `.buttonStyle(.plain)`。
- **方案 B（無框封面 ＋ 獨立玻璃鈕群）**：封面維持無框大圓角實圖，獨立播放鈕套 `.buttonStyle(.glass)` 並包於 `GlassEffectContainer`。
- 音樂進度條一律用直線滑桿；影片覆蓋控制項集中於單一邊緣控制列；務必以衝突色封面測試。

### 2.4 儀表板、圖表、小工具與 App 圖示
- **玻璃儀表板三策略**：① 摘要卡／底列用玻璃，清單與圖表放實白卡；② 全頁白卡扁平圖表配進度條末端玻璃透鏡；③ 大幅模糊背景至只剩色塊 ＋ 超大 KPI 直標。
- **圖表 9 條硬規則**：以最差像素測 WCAG 2.2（>= 4.5:1 / >= 3:1）、直接標示數值、大數字可上玻璃小字不上玻璃、啟用 `tabular-nums`、底圖模糊至色塊、在玻璃上實測圖表色票、嚴禁動態影片背後載即時資料、嚴禁玻璃疊玻璃、必備實心降級模式。
- **Widgets 雙模式（Clear / Tinted）**：層級靠字級字重不透明度階差不單靠顏色；狀態雙重編碼（文字＋圖示）；圖片指定 `widgetAccentedRenderingMode`（`.fullColor` / `.desaturated` / `.accented`）。
- **App 圖示（Icon Composer 2）**：只繪製 `1024×1024` 扁平不透明向量圖層（至多 4 深度群組），只需標註 `Default`、`Dark`、`Mono`。

---

## 三、通用深色／攝影背景 Web CSS 參考範例（非 Date Map 淺色主題直接複製）

> [!NOTE]
> 以下範例用於深色／照片背景展示網站；**在約會地圖 Date Map 專案請勿直接使用深色字或純黑 `rgb(0 0 0 / ...)` 陰影**。

```css
/* 深色或攝影背景上的通用 Liquid Glass Token */
:root {
  --demo-glass-tint: rgb(255 255 255 / 0.14);
  --demo-glass-blur: 10px;
  --demo-glass-saturate: 160%;
  --demo-glass-edge: rgb(255 255 255 / 0.35);
  --demo-glass-specular: rgb(255 255 255 / 0.55);
  --demo-glass-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
  --demo-glass-radius: 22px;
}

@media (prefers-color-scheme: dark) {
  :root {
    --demo-glass-tint: rgb(20 20 24 / 0.32);
    --demo-glass-edge: rgb(255 255 255 / 0.18);
    --demo-glass-specular: rgb(255 255 255 / 0.30);
  }
}

.demo-glass-btn {
  --tint: 255 255 255;
  padding: 0.75rem 1.5rem;
  border-radius: 999px;
  background: rgb(var(--tint) / 0.18);
  border: 1px solid rgb(255 255 255 / 0.45);
  -webkit-backdrop-filter: blur(10px) saturate(160%);
  backdrop-filter: blur(10px) saturate(160%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 0.6),
    inset 0 -1px 0 rgb(0 0 0 / 0.1),
    0 6px 20px rgb(0 0 0 / 0.18);
  color: #fff;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.35);
  transition: transform 160ms ease, background-color 160ms ease, opacity 160ms ease;
}

.demo-glass-lens {
  position: relative;
  border-radius: 40px;
  color: #fff;
  background: rgb(255 255 255 / 0.10);
  -webkit-backdrop-filter: blur(6px) saturate(160%);
  backdrop-filter: blur(6px) saturate(160%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 0.60),
    inset 0 -1px 0 rgb(255 255 255 / 0.15),
    inset 0 0 0 1px rgb(255 255 255 / 0.20),
    0 10px 30px rgb(0 0 0 / 0.25);
}

.demo-glass-lens::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background: radial-gradient(120% 70% at 25% 0%, rgb(255 255 255 / 0.35), transparent 55%);
}
```

### 通用 5 × 6 ＝ 30 格無障礙測試矩陣

| 壓力背景（5 列）＼ 顯示狀態（6 欄） | 1. 淺色預設 | 2. 最透明端（滑桿左） | 3. 完全著色端（滑桿右） | 4. 減少透明度 | 5. 增加對比 | 6. 深色預設 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **A. 明亮、白色為主的照片** | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| **B. 深色照片** | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| **C. 捲至列下的整頁黑色內文** | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| **D. 高飽和、細節繁複的圖片** | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| **E. 未經淡化的自有品牌色** | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
