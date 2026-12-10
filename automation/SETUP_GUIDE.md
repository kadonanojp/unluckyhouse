# 每週一自動更新全國新聞路段資料庫 — 設定指南

本專案提供 **兩種完全免費、免自架伺服器** 的每週一自動更新方案，擇一即可：

---

## 方案 A：Google 試算表 ＋ Google Apps Script（最簡單，推薦）

適合希望直接用試算表查看、人工補錄 1988 年起舊案件，同時每週一自動抓新案件的使用者：

1. 建立一份新的 **Google 試算表**。
2. 點選上方選單 **「擴充功能 → Apps Script」**。
3. 將 [google_apps_script_monday_sync.gs](google_apps_script_monday_sync.gs) 的完整程式碼貼入編輯器並存檔。
4. 在工具列函式選單選 `installMondayTrigger` → 按 **執行**（完成一次授權後，即自動排程於**每週一上午 09:00** 執行）。
5. 再選擇 `syncMondayNewsToSheet` → 按 **執行**，試算表內會立刻自動建立 `新聞路段警戒資料庫` 分頁並寫入本週解析好的新聞路段與經緯度。
6. 回到 Google 試算表，點選 **「檔案 → 共用 → 發佈到網路」**：
   - 選擇工作表：`新聞路段警戒資料庫`
   - 格式選擇：**逗號分隔值 (.csv)**
   - 按「發佈」並複製該 CSV 網址。
7. 打開「步行近距定位雷達」網頁右上角 **設定** → 貼入 **「Google 試算表公開 CSV 網址」** → 按 **同步**。以後每週一更新都會自動出現在雷達上！

---

## 方案 B：GitHub Actions ＋ Python 腳本（全自動靜態託管）

適合將本專案放上 GitHub Pages / Cloudflare Pages 的使用者：

1. 將整個 `unluckyhouse-proximity-radar` 資料夾推送至 GitHub 儲存庫。
2. 專案內已附帶 [.github/workflows/monday-radar-sync.yml](../.github/workflows/monday-radar-sync.yml) 與 [weekly_news_crawler.py](weekly_news_crawler.py)（免裝任何 pip 套件）。
3. 每週一台灣時間 **09:00**，GitHub Actions 會自動執行爬蟲、解析全台新聞中的「縣市＋行政區＋路／街名」、透過 OpenStreetMap 轉換座標並寫入 `data/weekly_cases.json`，自動 commit 更新上線。
4. 您也可隨時在 GitHub 的 **Actions** 分頁手動按 **Run workflow** 立即同步。
