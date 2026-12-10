import { TAIWAN_RSS_CONFIG } from './data/taiwanCases.js';
import { parseTaiwanNewsLocation } from './streetParser.js';

export const CACHE_KEY = 'tw_unluckyhouse_app_cache_v1';
export const SAVED_KEY = 'tw_unluckyhouse_app_saved_v1';
export const USER_STREET_KEY = 'tw_unluckyhouse_app_user_streets_v1';
export const CSV_URL_KEY = 'tw_unluckyhouse_app_csv_url_v1';
export const REALTY_API_KEY = 'tw_unluckyhouse_app_realty_api_v1';
export const CACHE_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getCategoryMeta(cat) {
  switch (cat) {
    case '重大火災':
    case '火災':
      return { cls: 'cat-fire', color: '#ef4444', stroke: '#ffffff', short: '火災' };
    case '命案／陳屍':
    case '命案':
    case '陳屍':
      return { cls: 'cat-homicide', color: '#ffffff', stroke: '#ef4444', short: '命案' };
    case '民事凶宅求償':
      return { cls: 'cat-civil', color: '#f59e0b', stroke: '#ffffff', short: '判決' };
    case '新聞路段警戒':
      return { cls: 'cat-street', color: '#f59e0b', stroke: '#fde68a', short: '路段' };
    default:
      return { cls: 'cat-fall', color: '#94a3b8', stroke: '#e2e8f0', short: '事故' };
  }
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

export function loadCachedNews() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return { items: [], lastSync: null };
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const valid = (parsed.items || []).filter(
      (it) => !it.cachedAt || now - it.cachedAt < CACHE_TTL_MS
    );
    return { items: valid, lastSync: parsed.lastSync || null };
  } catch {
    return { items: [], lastSync: null };
  }
}

export function saveCachedNews(items) {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ items, lastSync: new Date().toISOString() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedIds() {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function persistSavedIds(idSet) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...idSet]));
  } catch {
    // Ignore
  }
}

export function loadUserStreetAlerts() {
  try {
    const raw = localStorage.getItem(USER_STREET_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveUserStreetAlerts(items) {
  try {
    localStorage.setItem(USER_STREET_KEY, JSON.stringify((items || []).slice(0, 80)));
  } catch {
    // Ignore
  }
}

export function expandRealtyShard(payload) {
  if (!payload || !Array.isArray(payload.rows)) return [];
  const out = [];
  for (const row of payload.rows) {
    if (!Array.isArray(row) || row.length < 16) continue;
    const [
      code, date, county, district, street, cat, itype,
      btype, status, verified, foreclosure, deaths, sev,
      lat, lng, summary, url
    ] = row;
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) continue;
    const dateStr = formatIsoDate(date || '');
    const yearNum = Number(dateStr.slice(0, 4)) || 2024;
    const cleanSummary = String(summary || '').trim();
    const metaTags = [
      code ? `編號 ${code}` : '',
      itype ? `事件細類：${itype}` : '',
      btype ? `建物類別：${btype}` : '',
      status ? `處理現況：${status}` : '',
      deaths > 0 ? `死亡人數：${deaths}` : '',
      verified ? '藍字地址已查核' : '',
      foreclosure ? '法拍屋標記' : ''
    ].filter(Boolean);

    out.push({
      id: `realty-${code}`,
      eventCode: code,
      date: dateStr,
      year: yearNum,
      county: county || '臺灣地區',
      district: district || '區域定位',
      street: street || '',
      category: cat || '墜樓／其他',
      incidentType: itype || '',
      buildingType: btype || '',
      caseStatus: status || '',
      isAddressVerified: Boolean(verified),
      isForeclosure: Boolean(foreclosure),
      deathCount: Number(deaths) || 0,
      title: cleanSummary || `${county}${district}${street} ${itype}`,
      summary: `${cleanSummary}${metaTags.length ? '｜' + metaTags.join(' · ') : ''}`,
      source: `不動產履歷事件資料庫（${code}）`,
      url: url || '#',
      lat: latNum,
      lng: lngNum,
      severity: Number(sev) || 2,
      zoneType: street ? 'street' : 'point',
      alertRadius: street ? 360 : 500,
      isRealtyDb: true
    });
  }
  return out;
}

export function normalizeFastApiIncident(item) {
  if (!item) return null;
  const county = (item.county?.name || item.county_name || '臺灣地區')
    .replace(/^台北市$/, '臺北市')
    .replace(/^台中市$/, '臺中市')
    .replace(/^台南市$/, '臺南市')
    .replace(/^台東縣$/, '臺東縣');
  const district = item.district?.name || item.district_name || '';
  const road = item.road || '';
  const section = item.section || '';
  const street = road ? `${road}${section}` : (item.village || '');
  const itype = item.incident_type?.name || item.incident_type_name || '';
  const icat = item.incident_type?.category || '';
  const btype = item.building_type?.name || item.building_type_name || '';
  const status = item.case_status?.name || item.case_status_name || '';
  const summary = (item.summary || '').trim();
  const loc = parseTaiwanNewsLocation(`${county}${district}${street} ${summary}`) || { lat: 25.0478, lng: 121.5319 };
  const cat = icat === 'fire' || /火/.test(itype)
    ? '重大火災'
    : icat === 'homicide' || icat === 'unidentified_remains' || /殺人|陳屍|傷害致死|無名屍/.test(itype)
    ? '命案／陳屍'
    : '墜樓／其他';
  const dateStr = formatIsoDate(item.occurred_date || new Date().toISOString().slice(0, 10));
  const code = item.event_code || `API-${item.id || Date.now()}`;
  return {
    id: `realty-${code}`,
    eventCode: code,
    date: dateStr,
    year: Number(dateStr.slice(0, 4)) || 2025,
    county,
    district: district || '區域定位',
    street,
    category: cat,
    incidentType: itype,
    buildingType: btype,
    caseStatus: status,
    isAddressVerified: Boolean(item.is_address_verified),
    isForeclosure: Boolean(item.is_foreclosure),
    deathCount: Number(item.death_count) || 0,
    title: summary || `${county}${district}${street} ${itype}`,
    summary: `${summary}｜編號 ${code} · ${btype || '建物'} · ${itype || cat} · ${status || '入檔'}`,
    source: `不動產履歷 API 即時同步（${code}）`,
    url: item.source_url || '#',
    lat: Number.isFinite(Number(item.lat)) ? Number(item.lat) : loc.lat,
    lng: Number.isFinite(Number(item.lng)) ? Number(item.lng) : loc.lng,
    severity: cat === '重大火災' || cat === '命案／陳屍' ? 3 : 2,
    zoneType: street ? 'street' : 'point',
    alertRadius: street ? 360 : 500,
    isRealtyDb: true
  };
}

export function normalizeExternalCase(raw, fallbackSource = '每週一公開新聞底庫') {
  const dateStr = formatIsoDate(raw.date || new Date().toISOString().slice(0, 10));
  const yearNum = Number(raw.year) || Number(dateStr.slice(0, 4)) || new Date().getFullYear();
  const street = (raw.street || '').trim();
  const district = (raw.district || '').trim();
  const county = (raw.county || '臺灣地區').trim();

  return {
    id: raw.id || `ext-${Math.abs(hashString(raw.title || dateStr)).toString(36)}`,
    date: dateStr,
    year: yearNum,
    county,
    district: district || (street ? '' : '路段定位'),
    street,
    category: raw.category || '新聞路段警戒',
    title: (raw.title || '').trim(),
    summary: (raw.summary || '來自公開新聞彙整與每週一自動更新底庫。').trim(),
    source: raw.source || fallbackSource,
    url: raw.url || '#',
    judgmentUrl: raw.judgmentUrl || '',
    judgmentLabel: raw.judgmentLabel || '',
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    severity: Number(raw.severity) || 3,
    zoneType: raw.zoneType || (street ? 'street' : 'point'),
    alertRadius: Number(raw.alertRadius) || (street ? 380 : 300),
    isWeeklySync: Boolean(raw.isWeeklySync),
    isLiveSync: Boolean(raw.isLiveSync),
    isCsvSync: Boolean(raw.isCsvSync)
  };
}

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

export function parseCsvCases(csvText) {
  const rows = parseCsvRows(csvText);
  const imported = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 8) continue;
    const [title, date, county, district, street, category, summary, urlCol, latStr, lngStr] = r;
    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    if (!title || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    imported.push(
      normalizeExternalCase(
        {
          id: `csv-${i}-${(date || 'x').trim()}`,
          title: title.trim(),
          date: (date || '').trim(),
          county: (county || '').trim() || '臺灣地區',
          district: (district || '').trim(),
          street: (street || '').trim(),
          category: (category || '新聞路段警戒').trim(),
          summary: (summary || '來自每週一自動更新 Google 試算表。').trim(),
          source: 'Google 試算表自動同步',
          url: (urlCol || '#').trim(),
          lat,
          lng,
          severity: 3,
          zoneType: (street || '').trim() ? 'street' : 'point',
          alertRadius: (street || '').trim() ? 380 : 300,
          isCsvSync: true
        },
        'Google 試算表自動同步'
      )
    );
  }
  return imported;
}

export async function fetchViaCorsProxy(targetUrl) {
  const proxies = TAIWAN_RSS_CONFIG.proxies;
  let lastErr;
  for (const proxy of proxies) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(proxy + encodeURIComponent(targetUrl), {
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const text = await res.text();
        if (text && text.includes('<item')) return text;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('無法連線至新聞來源');
}

export function parseTaiwanRssXml(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const nodes = [...doc.querySelectorAll('item')];
  const now = Date.now();
  const parsed = [];

  for (const item of nodes.slice(0, 25)) {
    const rawTitle = item.querySelector('title')?.textContent?.trim() || '';
    const link = item.querySelector('link')?.textContent?.trim() || '';
    const pubDateStr = item.querySelector('pubDate')?.textContent?.trim() || '';
    const sourceNode = item.querySelector('source')?.textContent?.trim() || 'Google 新聞';

    if (!rawTitle || !link) continue;

    // Clean trailing " - Source"
    const title = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim();
    const dt = pubDateStr ? new Date(pubDateStr) : new Date();
    const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
    const date = validDt.toISOString().slice(0, 10);
    const year = validDt.getFullYear();

    // Unified District + Street Parser
    const loc = parseTaiwanNewsLocation(title) || {
      county: '臺灣地區',
      district: '即時新聞',
      street: '',
      category: '墜樓／其他',
      severity: 2,
      lat: 25.0478,
      lng: 121.5319,
      alertRadius: 650
    };

    const jitter = loc.street ? 0.004 : 0.014;
    const lat = loc.lat + (Math.random() - 0.5) * jitter;
    const lng = loc.lng + (Math.random() - 0.5) * jitter;

    parsed.push({
      id: `rss-${Math.abs(hashString(title)).toString(36)}`,
      date,
      year,
      county: loc.county || '臺灣地區',
      district: loc.district || '新聞定位',
      street: loc.street || '',
      category: loc.category || '新聞路段警戒',
      title,
      summary: loc.street
        ? `即時同步自 Google 新聞（${sourceNode}），自動解析為【${loc.county}${loc.district}${loc.street}】新聞路段警戒區（僅標示路段，非特定門牌）。`
        : `即時同步自 Google 新聞（${sourceNode}）。點擊「閱讀原報導」可查看完整新聞內容。`,
      source: `${sourceNode} (即時同步)`,
      url: link,
      lat,
      lng,
      severity: loc.severity || 2,
      zoneType: loc.street ? 'street' : 'point',
      alertRadius: loc.alertRadius || 380,
      cachedAt: now,
      isLiveSync: true
    });
  }
  return parsed;
}

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return h;
}

export function formatIsoDate(iso) {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}
