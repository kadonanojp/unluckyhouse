/**
 * ============================================================
 * 臺灣凶宅搜查檔案｜每週一全國新聞路段自動更新腳本 (Google Apps Script)
 * ============================================================
 * 使用方式：
 * 1. 新建一份 Google 試算表，點選上方「擴充功能 → Apps Script」
 * 2. 貼上此完整程式碼並儲存
 * 3. 先手動執行一次 `installMondayTrigger`（授權後即自動設定每週一 09:00 執行）
 * 4. 再執行一次 `syncMondayNewsToSheet` 立即抓取本週新聞寫入試算表
 * 5. 回到試算表點選「檔案 → 共用 → 發佈到網路 → 選擇 CSV」，複製網址貼入雷達設定即可自動同步！
 */

const SHEET_NAME = '新聞路段警戒資料庫';
const RSS_QUERIES = [
  '台灣 (住宅 OR 公寓 OR 大樓 OR 民宅) (火警 OR 大火 OR 縱火 OR 惡火) when:14d',
  '台灣 (社區 OR 住宅 OR 套房) (命案 OR 陳屍 OR 墜樓 OR 凶宅判決) when:14d'
];

const COUNTY_MAP = [
  ['臺北市', '臺北市'], ['台北市', '臺北市'], ['北市', '臺北市'], ['台北', '臺北市'],
  ['新北市', '新北市'], ['新北', '新北市'],
  ['桃園市', '桃園市'], ['桃園', '桃園市'],
  ['臺中市', '臺中市'], ['台中市', '臺中市'], ['中市', '臺中市'], ['台中', '臺中市'],
  ['臺南市', '臺南市'], ['台南市', '臺南市'], ['南市', '臺南市'], ['台南', '臺南市'],
  ['高雄市', '高雄市'], ['高市', '高雄市'], ['高雄', '高雄市'],
  ['基隆市', '基隆市'], ['基隆', '基隆市'],
  ['新竹市', '新竹市'], ['新竹縣', '新竹縣'], ['新竹', '新竹市'],
  ['苗栗縣', '苗栗縣'], ['苗栗', '苗栗縣'],
  ['彰化縣', '彰化縣'], ['彰化', '彰化縣'],
  ['南投縣', '南投縣'], ['南投', '南投縣'],
  ['雲林縣', '雲林縣'], ['雲林', '雲林縣'],
  ['嘉義市', '嘉義市'], ['嘉義縣', '嘉義縣'], ['嘉義', '嘉義市'],
  ['屏東縣', '屏東縣'], ['屏東', '屏東縣'],
  ['宜蘭縣', '宜蘭縣'], ['宜蘭', '宜蘭縣'],
  ['花蓮縣', '花蓮縣'], ['花蓮', '花蓮縣'],
  ['臺東縣', '臺東縣'], ['台東', '臺東縣']
];

/**
 * 一鍵安裝「每週一上午 09:00（台灣時間）」自動執行排程
 */
function installMondayTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach((t) => {
    if (t.getHandlerFunction() === 'syncMondayNewsToSheet') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('syncMondayNewsToSheet')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(9)
    .create();

  Logger.log('✅ 已設定每週一 09:00 自動執行 syncMondayNewsToSheet');
}

/**
 * 主執行函式：抓取全國 Google 新聞 RSS → 解析縣市／行政區／路街名 → 轉經緯度 → 去重寫入試算表
 */
function syncMondayNewsToSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(['案名標題', '日期', '縣市', '行政區', '路街路段', '案件類型', '摘要', '原新聞連結', '緯度', '經度', '同步時間']);
    sheet.setFrozenRows(1);
  }

  // 讀取既有標題去重
  const lastRow = sheet.getLastRow();
  const existingTitles = new Set();
  if (lastRow > 1) {
    const colA = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    colA.forEach((r) => {
      if (r[0]) existingTitles.add(String(r[0]).trim());
    });
  }

  let addedCount = 0;
  const syncTimestamp = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');

  RSS_QUERIES.forEach((q) => {
    const rssUrl =
      'https://news.google.com/rss/search?q=' +
      encodeURIComponent(q) +
      '&hl=zh-TW&gl=TW&ceid=TW:zh-Hant';
    try {
      const resp = UrlFetchApp.fetch(rssUrl, { muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) return;

      const doc = XmlService.parse(resp.getContentText());
      const items = doc.getRootElement().getChild('channel').getChildren('item');

      items.slice(0, 35).forEach((item) => {
        const rawTitle = (item.getChildText('title') || '').trim();
        const title = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim();
        if (!title || existingTitles.has(title)) return;

        const parsed = parseTaiwanStreet_(title);
        // 僅收錄明確包含「縣市或行政區」與「路／街名」之區域新聞警示
        if (!parsed.county || (!parsed.district && !parsed.street)) return;

        const geo = geocodeStreet_(parsed.county, parsed.district, parsed.street);
        if (!geo) return;

        const link = (item.getChildText('link') || '').trim();
        const pubDate = item.getChildText('pubDate');
        const dateStr = pubDate
          ? Utilities.formatDate(new Date(pubDate), 'Asia/Taipei', 'yyyy-MM-dd')
          : Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
        const source = item.getChild('source') ? item.getChild('source').getText() : 'Google 新聞';

        sheet.appendRow([
          title,
          dateStr,
          parsed.county,
          parsed.district,
          parsed.street,
          parsed.category,
          `新聞報導路段警戒（${source}）。僅標示報導路段，非指特定門牌。`,
          link,
          geo.lat,
          geo.lng,
          syncTimestamp
        ]);
        existingTitles.add(title);
        addedCount++;
        Utilities.sleep(1100); // 遵守 OpenStreetMap Nominatim 禮貌查詢頻率 (1 req/sec)
      });
    } catch (err) {
      Logger.log('RSS 抓取異常: ' + err);
    }
  });

  Logger.log(`✅ 每週一同步完成，本次新增 ${addedCount} 筆新聞路段警戒。`);
}

function parseTaiwanStreet_(text) {
  let county = '';
  let rest = text;
  for (let i = 0; i < COUNTY_MAP.length; i++) {
    if (text.indexOf(COUNTY_MAP[i][0]) !== -1) {
      county = COUNTY_MAP[i][1];
      rest = text.replace(COUNTY_MAP[i][0], ' ');
      break;
    }
  }
  const distMatch = rest.match(/(?:彰化市|員林市|斗六市|竹北市|頭份市|苗栗市|南投市|屏東市|宜蘭市|花蓮市|臺東市|台東市|[\u4e00-\u9fa5]{1,2}[區鄉鎮])/);
  const district = distMatch ? distMatch[0] : '';
  if (district) rest = rest.replace(district, ' ');
  const streetMatch = rest.match(/([^\s區鄉鎮市縣，。、「」『』（）()／/:：]{2,6}(?:大道|路|街)(?:[一二三四五六七八九十\d]+段)?(?:[\d一二三四五六七八九十]+巷)?)/);
  const street = streetMatch ? streetMatch[1] : '';

  let category = '新聞路段警戒';
  if (/火警|大火|縱火|惡火|起火|爆炸/.test(text)) category = '重大火災';
  else if (/命案|陳屍|殺|雙亡|屍/.test(text)) category = '命案／陳屍';
  else if (/墜樓|墜落/.test(text)) category = '墜樓／其他';
  else if (/判決|判賠|求償/.test(text)) category = '民事凶宅求償';

  return { county, district, street, category };
}

function geocodeStreet_(county, district, street) {
  const q = [county, district, street].filter(Boolean).join(' ');
  const url =
    'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&q=' +
    encodeURIComponent(q);
  try {
    const resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'TaiwanUnluckyHouseRadar/1.0 (Weekly Monday Sync)' }
    });
    if (resp.getResponseCode() !== 200) return null;
    const arr = JSON.parse(resp.getContentText());
    if (!arr || !arr.length) return null;
    return { lat: parseFloat(arr[0].lat), lng: parseFloat(arr[0].lon) };
  } catch (e) {
    return null;
  }
}
