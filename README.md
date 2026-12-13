# 約會地圖 Date Planner

雙人行程規劃 Web App：兩個人一起收集想去的地點、共同編輯、排序行程，不用再把連結散在聊天室和地圖 App 裡。

**上線體驗：https://dp-c7a.pages.dev/**（桌機與手機皆可開啟，手機體驗最佳）

## 為什麼做這個

和伴侶規劃約會時，Google 地圖和 Apple 地圖在共同編輯地點、排序行程上都不直覺、也不同步。這個專案只處理「收集、共編、排序」這一段，導航交還原生地圖 App——設計即引導，功能刻意簡化，不跟地圖端搶工作。

## 功能

- 貼上 Google／Apple 地圖連結即可加入地點，自動解析名稱與營業時間
- 雙人即時同步共編（Firebase），兩支手機看到同一份行程
- 五大分類：咖啡甜點、美食餐廳、逛街散步、景點玩樂、其他地點
- 順路排序、底部三段式抽屜瀏覽、桌機與行動端響應式版面
- PWA：可加入主畫面、離線開啟、分享連結直接匯入

## 使用方式

1. 開啟 https://dp-c7a.pages.dev/，手機上可加入主畫面當 App 用
2. 在 Google／Apple 地圖複製想去的店家連結，貼回約會地圖即可加入地點
3. 依分類整理地點（咖啡甜點、美食餐廳、逛街散步、景點玩樂、其他地點）
4. 把同一天的地點排進順序，兩個人即時同步看到同一份行程
5. 出發時點地點跳回原生地圖導航

## 我的角色與開發方式

產品設計、介面版面、互動流程與動畫手感由我主導；我把設計與互動細節寫成規格文件（[AGENTS.md](AGENTS.md)），引導 AI Agent 產出程式，再逐項驗證與微調手感。從想法到上線共 2 天。

實機測試：Galaxy S25 Ultra、iPhone 15 Pro，互動幀率實測約 59.6–59.9 fps。

## 技術組成

- 前端：原生 HTML / CSS / ES Modules，無打包工具，靜態部署於 Cloudflare Pages
- 後端串接：Cloudflare Workers（地圖連結解析等端點，見 `worker/`）
- 即時同步：Firebase Realtime Database

## 專案結構

```
index.html          主版面與彈窗
css/                設計權杖、主題、元件樣式
js/                 互動、抽屜、動畫與同步邏輯
worker/             Cloudflare Worker 後端
sw.js               Service Worker（離線與快取）
AGENTS.md           設計與開發規格文件
光學引擎規格.md      玻璃光學材質規格
```

## 本機開啟

靜態網站，任一靜態伺服器即可，例如：

```bash
npx serve .
```

Worker 後端在 `worker/` 目錄，需自行設定 Firebase 與地圖 API 相關環境變數後以 Wrangler 部署。

## 致謝

玻璃光學效果的部分實作參考了開源專案 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)（MIT）與 [@samasante/liquid-glass](https://www.npmjs.com/package/@samasante/liquid-glass) 的參數與曲線，執行期未載入這些套件。
