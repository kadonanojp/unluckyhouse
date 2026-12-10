# 臺灣凶宅搜查檔案｜GitHub 官方備份站（雙站整合＋Google 協作平台內嵌版）

本儲存庫為 **臺灣凶宅搜查檔案** 的完整靜態備份站，同時收錄兩大應用程式與臺北市行人專用清潔箱雷達（751 處官方資料・《兩隻老虎》近距蜂鳴），並可透過 GitHub Pages 直接提供線上備援與嵌入至 Google 協作平台（`https://sites.google.com/view/unluckyhouse`）。

## 線上備份網址（GitHub Pages）

- **50 年主站檔案 App（首頁）**：`https://kadonanojp.github.io/unluckyhouse/`
- **步行近距定位雷達（給愛麗絲／兩隻老虎）**：`https://kadonanojp.github.io/unluckyhouse/radar/`
- **Google 協作平台專用雙站整合內嵌頁**：`https://kadonanojp.github.io/unluckyhouse/embed.html`

## 專案結構

- `/`：臺灣凶宅搜查檔案 50 年主站 App（含 4 級訂閱權限控制、免費新聞區＋街 OSM 定位、臺北市 751 處行人專用清潔箱獨立雷達與《兩隻老虎》蜂鳴音）
- `/radar/`：步行近距定位雷達 App（即時 GPS 掃描、《給愛麗絲》事故警示蜂鳴、《兩隻老虎》臺北市清潔箱導引蜂鳴）
- `/embed.html`：專為 Google 協作平台設計的雙站切換殼層（附一鍵全螢幕開啟按鈕）
- `/automation/` 與 `/.github/workflows/monday-radar-sync.yml`：每週一台灣時間 09:00 自動更新公開新聞路段警戒底庫並同步至雙站
- `/.github/workflows/deploy-pages.yml`：每次推送至 `main` 分支自動部署至 GitHub Pages

## 分級保護與資料安全

依據資料庫 4 級分級管理規範：
- 公開靜態備份站**僅包含免費／初級閱覽與公開開放資料**（`realty_summary.json` 統計摘要、`weekly_cases.json`、`taipei_trash_bins.json`）。
- 屬於中高級／高級訂閱制之不動產履歷明細與判決書檔案（`realty_db_*.json`）已列入 `.gitignore`，絕不上傳至公開儲存庫。

## 如何嵌入至 Google 協作平台（https://sites.google.com/view/unluckyhouse）

1. 開啟 Google 協作平台編輯器，點選右側 **「插入」→「內嵌（Embed）」**。
2. 切換至 **「內嵌程式碼（Embed code）」** 分頁，貼上下列程式碼後按「下一步 → 插入」，並將區塊拉寬至滿版：

```html
<iframe
  src="https://kadonanojp.github.io/unluckyhouse/embed.html"
  width="100%"
  height="860"
  style="border:0; border-radius:12px; background:#050c19;"
  allow="geolocation *; autoplay *; fullscreen *"
  allowfullscreen
></iframe>
```

> 亦可直接使用 **「透過網址（By URL）」** 貼上 `https://kadonanojp.github.io/unluckyhouse/embed.html`（或單獨嵌入 `/radar/`）。
