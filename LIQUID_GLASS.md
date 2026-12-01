# 約會地圖（Date Map）— Apple Liquid Glass 設計與實作憲法（`LIQUID_GLASS.md`）

本文件為「約會地圖」PWA 之唯一最高設計、動態、手勢、觸覺與資料契約。凡涉及任何 UI、按鈕、彈窗、抽屜、圖示或動畫修改，必須先完整讀取本憲法，優先複用 [`css/tokens.css`](css/tokens.css) 與 [`js/icons.js`](js/icons.js)，嚴禁違反下列七大章節之效能紅線、禁止清單與防退化契約。

---

## 第一章：有凹才有凸 — 四層 Z 軸空間階梯

遵循「設計即引導」、「最好的設計就是沒設計」、「有凹才有凸」哲學，不靠多餘紅框或厚重陰影硬撐，而是以 Z 軸明暗深淺與光學對比自然拉出層次：

1. **Level -1｜內凹暗槽（Recessed Troughs — `.lg-trough`）**
   - **適用位置**：頁面指示器軌道、搜尋／連結輸入框底槽、候選清單底板、微調折疊區底槽、拖曳排序時的「內凹落點槽」。
   - **材質語彙**：略帶冷灰藍暗度（`rgba(15, 23, 42, 0.055)`）＋ 極細內陰影（`inset 0 1.5px 3px rgba(15, 23, 42, 0.08), inset 0 -1px 0 rgba(255, 255, 255, 0.72)`），安靜下沉以襯托凸起元素。
2. **Level 0｜安靜的靜態介面（Quiet Plane — `.lg-surface-quiet`）**
   - **適用位置**：非互動資訊展示（Google 星等、消費價位、所在行政區、動線角色、聯絡電話區塊）。
   - **材質語彙**：低對比柔和磨砂底板（`rgba(255, 255, 255, 0.54)`）＋ 極細髮絲邊框（`rgba(15, 23, 42, 0.06)`），安靜貼合於抽屜平面上，**嚴禁使用浮起陰影與互動按鈕搶奪視覺層次**。
3. **Level +1｜主次分明的互動按鈕（Interactive Controls）**
   - **Tier 1 — 寶石濃色／黑曜石主鈕（`.lg-btn-gem` / `.lg-btn-dark`）**：每屏僅保留 1～2 個最終決策行動（`+ 新增地點`、`加入行程`、`Google 地圖`、`Google 導航`）。採用高飽和濃色漸層 ＋ 頂部 `::before` 鏡面弧光 ＋ 雙層焦散落地影。
   - **Tier 2 — 拋光瓷白／染色水晶主互動鍵（`.lg-btn-light-primary` / `.lg-btn-tint-coral` / `.lg-btn-tint-emerald`）**：用於大型淺色核心操作（`順路排程`、`Apple 地圖`、`想去`、`未納入`／`已納入`、`取消`、分類與順序觸發鍵）。採用三段冷白折射漸層 ＋ 頂部 `::before` 弧面高光膜 ＋ 內緣折射厚度 ＋ 雙層懸浮軟影；染色態（珊瑚粉／翡翠綠）維持高明度清透同色漸層，絕不灰濁。
   - **Tier 3 — 輕量水晶輔助小鈕（`.lg-btn-light-subtle`）**：用於微型次級按鍵（`回半開`、`撥打`、`複製`、`貼上`、`重新整理`、`重新抓取`、左抽屜卡片內 `Google ↗` / `Apple ↗`、編輯與刪除圖示）。僅保留高明度純淨白底 ＋ 頂部 `1px` 亮邊 ＋ 單層極輕接觸陰影，避免滿頁五層陰影造成視覺過載與繪製耗能。
4. **Level +2｜全站僅 4 處「真光學 Liquid Glass」浮空焦點**
   1. 頂部**黑曜石動態島**狀態引擎（Obsidian Quiet Jewelry）：採深黑曜石立體漸層外殼（`rgba(22,26,36,0.92) -> rgba(10,12,18,0.95)`）＋ 單層 `backdrop-filter: blur(22px) saturate(180%)` ＋ `overflow: hidden` 精實圓角（`padding: 8px 15px 8px 12px`）；外殼強制 `pointer-events: none` 防誤擋（僅內部操作鈕開放 `pointer-events: auto`）；左側嚴禁實心圓貼紙，一律採 `js/icons.js` 純線條 SVG 搭配 `::before` 徑向**玻璃內發光（Ambient Inner Glow）**（`success #34D399` / `loading #E2E8F0` / `error #FB7185` / `warning #FBBF24`）。觸發遵循「不發廢話提示」原則（刪除貼上、切導航偏好、投票、勾選、切角色等畫面已自明之重複通知），保留給解析就地變形（`正在解析地點…` → `已帶入《短店名》`）、順路排程、剪貼簿複製、錯誤異常與背景收店喚醒。
   2. 操作欄下方的**極簡液態膠囊指示器**（`━ •` ↔ `• ━`）。
   3. 地點詳情頁正中央**主角站點折射框**。
   4. **雙模長按滑動選單**（`#lgScrubPickerPopover`）、**頂部三顆互動氣泡**與**極速匯入琉璃浮島卡**（`#shareQuickImportModal`）。

---

## 第二章：固定 Y 軸階層與光學隔離

1. **抽屜頂部永久順序**：
   `① 抽屜標題列` → `② 全局三顆主操作鈕（無外框、overflow: visible、四邊足額留白 6px 16px 防切陰影）` → `③ 極簡液態膠囊指示器` → `④ 左右雙頁內容區`。
2. **光學圖層隔離鐵律**：
   - 全局三顆主操作鈕（`#mobileSheetActionRowWrap`）與下方左右雙頁捲動容器（`#mobileSheetScrollBody`）必須進行**獨立圖層隔離（`isolation: isolate` ＋ 專屬抽屜基底光學襯層）**。
   - 確保左右切換「站點清單 ↔ 地點詳情」或上下捲動時，`順路排程` 等淺色水晶主鈕的底色與亮度 100% 恆定，絕不因採樣到下方不同分頁背景而發生跳色或水平亮度接縫。

---

## 第三章：120Hz Zero-Reflow 與 Blur 預算紅線

1. **Blur 預算（僅最外層浮空容器允許）**：
   - 僅直接懸浮於向量地圖上方的最外層外殼（底部主抽屜外殼、頂部浮動資訊島、Modal / Sheet 外殼、黑曜石動態島、極速匯入卡、懸浮滑動選單外殼）允許開啟 `backdrop-filter: blur(22px) saturate(180%)`。
   - **絕對禁止雙層 Blur 疊加**：主抽屜與彈窗內部的任何按鈕、卡片、資訊磚嚴禁加上 `backdrop-filter`（強制 `backdrop-filter: none`）。
2. **禁止高耗能 SVG 位移濾鏡**：
   - **嚴禁使用 SVG `feDisplacementMap` 位移折射濾鏡**（避免拖垮 Android 120Hz 並於 iOS Safari 失效）；全平台統一採純 GPU CSS 折射光澤與邊緣高光模擬 Liquid Glass。
3. **零重排鐵律（Zero-Reflow）**：
   - 所有拖拉、功能欄推收、切頁與排序動畫僅限操作 GPU 合成屬性（`transform: translate3d(...)`、`opacity`、`clip-path`）；**嚴禁於動畫幀變動 `height`、`max-height`、`margin`、`padding`、`top`**。
4. **獨立裁切舞台 1:1 物理推收 ＋ `fullOpenFactor` 抽屜連動（Round 3A 確立標準）**：
   - **獨立裁切舞台（`.drawer-stage`）**：自 `#mobileSheetHandle` 下緣緊貼至抽屜底端並鎖定 `overflow: hidden`；`#mobileSheetFloatHeader`（`padding: 8px 16px 8px` 完整保護按鈕四邊陰影）絕對定位於舞台頂部，捲動推入負 Y 軸時於標題列下緣俐落裁切，絕不滲入毛玻璃拉桿。
   - **嚴禁半透明原地覆蓋淡出**：`#mobileSheetFloatHeader` 恆定維持 `opacity: 1`，僅在完全推出舞台（`effectivePush >= H - 1`）時掛上 `pointer-events: none`。
   - **1:1 剛性同步公式**：`fullOpenFactor = clamp01((progress - 0.5) / 0.5)`（Peek 與 Half 恆為 `0`），`tabScrollTop` 於左右切頁時對兩頁 `Math.min(scrollTop, H)` 線性插值，`effectivePush = tabScrollTop * fullOpenFactor`，每幀僅寫入 `translate3d(0, -effectivePush, 0)`；下抽屜回半開時背板 `::before` 依 `(1 - fullOpenFactor) * (tabScrollTop > 4 ? 1 : 0)` 淡入與抽屜同色之保護漸層防重疊。
   - **頂部永久羽化遮罩與純物理回頂**：`#mobileSheetScrollBody` 採靜態 `padding-top: var(--action-bar-h)` 並常駐 `14px` 頂部漸層 `mask-image`；全開且 `scrollTop > 10` 時輕點標題列空白處（位移 `< 5px`、時間 `< 250ms`）以 120Hz 平滑回頂並帶出操作群組。
   - **按鈕光學材質凍結原則**：`css/tokens.css` 既定 Tier 1／Tier 2／Tier 3 按鈕光學材質 Token 視為定案凍結，後續動態與互動疊代嚴禁擅自更動既定漸層、高光與陰影參數。

---

## 第四章：全站動態文法、速度驅動物理與「磁吸歸位（Magnetic Capture）」

全站動畫嚴格統一為三種物理性格，禁止混用生硬線性或彈跳過度的雜亂曲線：

1. **Snappy（高阻尼俐落）**：用於資訊置換、微調手風琴展開收合、一般面板退場（無多餘回彈、直達目標）。
2. **Liquid（微過衝 1–2% 液態彈性）**：用於動態島誕生、指示器落定、極速匯入卡彈出、投票愛心彈跳與票數滾輪（Odometer）、納入路線圓形打勾。
3. **Magnetic（1:1 跟指 ＋ 速度注入 ＋ 磁吸歸位）**：
   - **`VelocityTracker` 多幀加權去噪**：保留最近 `4` 個觸控樣本並過濾超過 `50ms` 之過期點，計算加權去噪速度 `vx` / `vy`（`px/ms`）；離手瞬間注入 VRR 彈簧初速（抽屜開合、左右切頁、詳情站點輪播）。
   - **0ms 可打斷物理**：任何飛行中彈簧於 `pointerdown` / `touchstart` 瞬間立即取消 `rAF` 並鎖定真實當前座標無縫接手跟指，絕不瞬間回彈跳回。
   - **對數橡皮筋邊界公式**：JS 自主控制之邊界（抽屜頂底限、左右切頁邊界、單站輪播邊界）統一採 `applyRubberBand(d, k = 0.0045) = d / (1 + k * |d|)` 並以臨界阻尼回彈。**嚴禁攔截原生垂直捲動、嚴禁對清單卡片做 `scaleY` 壓扁或覆寫 iOS Safari WebKit 原生垂直橡皮筋**。
   - 適用場景：拖曳卡片落入內凹落點槽、極簡液態膠囊指示器「雙靜點（`rgba(15,23,42,0.18)`）＋ 速度驅動微縮（最小 `scaleX(0.82) scaleY(0.88)`）與清澈水滴相變（`0.96 -> 0.45`）→ 果凍磁吸咬合（`0.88 -> 1.04 -> 1.0`）」、長按選單游標吸附與收縮歸源回觸發鈕、頂部互動氣泡收縮歸源。
4. **統一按壓微回饋與抽屜 Follow-Through**：所有互動按鈕 `:active` 統一為 `transform: translate3d(0, 1px, 0) scale(0.965)` 並收斂外陰影；抽屜僅於垂直彈簧飛行期間疊加限幅 `±3.5px` 慣性滯後，落定即嚴格歸零。

---

## 第五章：全局 6 層手勢仲裁與拖曳排序規格

1. **6 層手勢優先級（統一 `6px` 軸向鎖定）**：
   `① ≡ 排序把手（touch-action: none）` > `② 詳情橫向站點軌（.detail-spot-rail）` > `③ 雙模長按滑動選單（155ms 長按 OR 6px 垂直拖動雙重觸發，上方避讓手指）` > `④ 抽屜垂直展開 / 水平 1:1 切頁` > `⑤ 清單垂直捲動` > `⑥ 底層地圖平移縮放`。
2. **無紅框流體拖曳排序規格（Round 2–3 落地標準）**：
   - **嚴禁紅框**：改以空間立體浮起建立抓握感。
   - 抓起瞬間隱藏底部交通／導航工具區，騰出 `10–12` 站可視排序跑道，同時清除 `≡` 按壓灰底。
   - 被抓起卡片浮起（`scale(1.03)` ＋ 頂緣鏡面高光 ＋ 大面積軟影），其餘卡片退遠（`scale(0.98)` ＋ 微降對比），原始／目標空位呈現 Level -1 內凹暗槽（`.lg-trough`）。
   - 嚴格限制上下軌道邊界，並將上下邊界 `55px` 設為漸進式邊緣智慧捲動觸發區。

---

## 第六章：雙平台克制分級震動契約

秉持「90% 輕互動單點微敲、僅關鍵決策給阻尼微雙脈衝」原則，杜絕廉價持續嗡鳴：

| 震動等級 (`level`) | Android 脈衝 (`ms`) | 適用互動場景 |
| :--- | :--- | :--- |
| `tick` | `[6]` | 環狀站點滾動吸附、滑動選單跨越選項 |
| `snap` | `[10]` | 抽屜三段停靠、左右 Tab 切換、長按／拖曳展開滑動選單 |
| `damped` | `[9, 24, 5]` | 投票、納入／移出行程、刪除站點、微調手風琴開關、滑選鎖定 |
| `confirm` | `[12, 28, 15]` | 新增／更新地點成功、極速匯入完成、一鍵順路排程完成 |

- **iPhone 15 Pro（iOS Safari）同步手勢強制規範**：
  - 透過視覺隱藏 `<input type="checkbox" switch>` ＋ `<label>` 喚起原生 Taptic Engine（0 焦點跳動、0 捲動副作用）。
  - **嚴格限定於同步手勢事件（`pointerdown` / `pointermove` / `pointerup` / `click`）內呼叫 `label.click()`**，嚴禁置於 `setTimeout` 或非同步回呼中以免遭 Safari 靜默攔截。

---

## 第七章：資料契約、SVG 規範與禁止清單（Anti-Patterns）

1. **全站唯一 5 大標準分類（對齊 Cloudflare Worker）**：
   - `咖啡甜點`、`美食餐廳`、`逛街散步`、`景點玩樂`、`其他地點`。
   - **嚴禁**出現 `浪漫景點`、`夜景微醺` 等與後端脫節的分類字串（歷史資料載入時須自動正規化至上述 5 類）。
2. **全站 Inline SVG 規範（`js/icons.js`）**：
   - 全站 UI 圖示統一由 [`js/icons.js`](js/icons.js) 匯出的 `renderIcon(name, opts)` 渲染，嚴守 Apple SF Symbols 圓潤幾何規格：`viewBox="0 0 24 24"`、`stroke-width="1.85"`、`stroke-linecap="round"`、`stroke-linejoin="round"`、`aria-hidden="true"`、`flex-shrink: 0`。
   - **嚴禁**以純文字假圖示（`●`、`♡`、`❤️`、`○`、`v`、`^`、`↗`、`×`、`★`）或系統 Emoji（`✨`、`🌸`、`☕` 等）充當介面控制圖示。
3. **防退化與絕對禁止清單**：
   - 嚴禁使用原生 `<select>`（一律採雙模長按滑動選單）。
   - 嚴禁雙層 `backdrop-filter` 疊加與動態移除 `backdrop-filter` 造成模糊閃切。
   - 嚴禁使用 SVG `feDisplacementMap` 濾鏡。
   - 嚴禁詳情頁資訊膠囊列 `flex-wrap` 導致 0/1/2 人投票切換時下方按鈕跳位（鎖死單行 `36px`）。
   - 嚴禁 Toast 氣泡遮擋抽屜標題（固定鎖定螢幕頂部安全區中央）。
   - 嚴禁純黑陰影 `rgba(0, 0, 0, ...)`（一律採冷色石板藍或同色系焦散影）。
   - **防退化契約**：任何重構皆不得擅自移除既有的雙平台震動、雙頁獨立捲動記憶、固定雙角色切換（`p1`/`p2`）、`isMotionBusy` 同步鎖、PWA `share_target` 與 Cloudflare Worker 解析整合。
