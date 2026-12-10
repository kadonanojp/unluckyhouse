/**
 * Four-Tier Access Control & Subscription Management Module
 * Tiers:
 *   - free       : 免費使用（僅開放新聞「區＋街」解析與 OpenStreetMap 定位）
 *   - basic      : 初級閱覽（目前唯一開放之訂閱層級：縣市＋行政區摘要，隱藏地址與法院判決書）
 *   - pro        : 中高級訂閱制（🔒 鎖定：解鎖精確路段／地址、法院判決書、759 筆不動產履歷明細）
 *   - enterprise : 高級訂閱制（🔒 鎖定：不動產業者及金融鑑價機構專用，開放 API、批次匯出與稽核報表）
 */

export const ACCESS_STORAGE_KEY = 'uh_subscription_tier_v1';
export const FIRSTORY_SUBSCRIBE_URL =
  'https://hakka1893.firstory.cc/checkout?planId=01a25600-9cde-b029-a694-3cd78982b95d';
export const FB_CONTACT_URL = 'https://www.facebook.com/unluckyhouse/';

export const TIER_DEFINITIONS = {
  free: {
    id: 'free',
    shortLabel: '免費使用',
    title: '免費使用（新聞解析＋OSM 定位）',
    audience: '所有訪客免登入直接體驗',
    unlocked: true,
    statusText: '開放中',
    features: [
      '貼上新聞標題／內文，自動解析「縣市＋行政區＋路／街」',
      '串接 OpenStreetMap（OSM）即時座標定位與路段警戒測試',
      '僅顯示使用者自行解析之暫存路段，不開放歷史與履歷資料庫'
    ]
  },
  basic: {
    id: 'basic',
    shortLabel: '初級閱覽',
    title: '初級閱覽（訂閱者開放層級）',
    audience: '一般訂閱者、租屋與購屋前期區域評估',
    unlocked: true,
    statusText: '目前唯一開放訂閱層級',
    features: [
      '包含免費使用全部功能（新聞區＋街解析與 OSM 定位）',
      '開放台灣 50 年核心事故雷達地圖與年代分佈趨勢圖表',
      '案件清單與摘要「僅顯示至縣市＋行政區」，自動遮罩詳細路段與門牌',
      '🔒 鎖定：精確地址／路段、司法院法院判決書、759 筆不動產履歷明細'
    ]
  },
  pro: {
    id: 'pro',
    shortLabel: '中高級訂閱制',
    title: '中高級訂閱制（進階個人版）',
    audience: '購屋剛需族、資深投資人、法拍與案件研究員',
    unlocked: false,
    statusText: '🔒 已鎖定・訂閱制審核開通',
    features: [
      '完整解鎖「精確路段與地址線索」（含 574 筆藍字查核地址狀態）',
      '完整解鎖「司法院法院判決書字號與直達查詢連結」（含民事凶宅求償判例）',
      '開放檢索 759 筆《全國不動產履歷事件資料庫》明細與 57 筆法拍標記',
      '解鎖亞洲五區旅宿事故完整檔案、即時新聞 RSS 同步與偵查圖卡下載'
    ]
  },
  enterprise: {
    id: 'enterprise',
    shortLabel: '高級訂閱制',
    title: '高級訂閱制（不動產業者／金融鑑價機構專用）',
    audience: '房仲加盟總部、地政士事務所、銀行授信與金融鑑價機構、包租代管業者',
    unlocked: false,
    statusText: '🔒 已鎖定・機構專案簽約訂閱',
    features: [
      '包含中高級訂閱制全部地址、判決書與不動產履歷完整閱覽權限',
      '開放不動產履歷資料庫 FastAPI（/api/v1/incidents）即時 API 串接',
      '開放 CSV／JSON 批次匯出、每週一自動化排程同步與異常稽核報表',
      '解鎖 114 份佐證附件索引、24 組同址併案關聯（incident_relations）與多席次企業授權'
    ]
  }
};

export function getCurrentTier() {
  try {
    const saved = localStorage.getItem(ACCESS_STORAGE_KEY);
    // Only 'free' and 'basic' can be active; 'pro' and 'enterprise' remain strictly locked.
    return saved === 'basic' ? 'basic' : 'free';
  } catch {
    return 'free';
  }
}

export function setCurrentTier(tier) {
  const safeTier = tier === 'basic' ? 'basic' : 'free';
  try {
    localStorage.setItem(ACCESS_STORAGE_KEY, safeTier);
  } catch {
    // Ignore storage errors
  }
  return safeTier;
}

export function canAccess(feature, tier = getCurrentTier()) {
  switch (feature) {
    case 'news_parser':
    case 'osm_geocode':
      return true;
    case 'basic_db':
    case 'radar_core':
    case 'yt_gallery':
      return tier === 'basic';
    case 'address':
    case 'judgment':
    case 'realty_db':
    case 'hotel_db':
    case 'live_news_rss':
    case 'share_card':
      return false; // Locked: requires 中高級訂閱制 (pro)
    case 'api_sync':
    case 'batch_export':
    case 'csv_sync':
      return false; // Locked: requires 高級訂閱制 (enterprise)
    default:
      return false;
  }
}

export function getRequiredTierForFeature(feature) {
  if (['api_sync', 'batch_export', 'csv_sync'].includes(feature)) return 'enterprise';
  if (['address', 'judgment', 'realty_db', 'hotel_db', 'live_news_rss', 'share_card'].includes(feature)) {
    return 'pro';
  }
  return 'basic';
}

/**
 * Mask detailed road/street/lane/floor tokens for Basic (初級閱覽) tier
 * so only County + District level context is shown.
 */
export function maskAddressText(text = '') {
  if (!text) return '';
  return String(text)
    .replace(/[\u4e00-\u9fa5]{1,6}(?:大道|路|街)(?:[一二三四五六七八九十\d]+段)?(?:[\d一二三四五六七八九十]+巷)?(?:[\d一二三四五六七八九十]+弄)?(?:[\d一二三四五六七八九十]+號)?/g, '〔路段地址｜中高級解鎖〕')
    .replace(/\d+\s*樓/g, '〔樓層已遮罩〕');
}

/**
 * Return a tier-safe view of a case object.
 * User-parsed OSM street entries remain fully visible (free feature).
 */
export function sanitizeCaseForTier(rawCase, tier = getCurrentTier()) {
  if (!rawCase) return rawCase;
  if (rawCase.isUserParsed || rawCase.isCustom) {
    return { ...rawCase, addressLocked: false, judgmentLocked: false };
  }
  // Basic tier: allow county + district summary only; lock street/address and court judgments
  const hasJudgment = Boolean(rawCase.judgmentUrl || rawCase.judgmentLabel);
  return {
    ...rawCase,
    street: '',
    location: [rawCase.county, rawCase.district].filter(Boolean).join('') || '臺灣地區',
    title: maskAddressText(rawCase.title),
    summary: maskAddressText(rawCase.summary),
    judgmentUrl: '',
    judgmentLabel: '',
    hasLockedJudgment: hasJudgment,
    addressLocked: true,
    judgmentLocked: hasJudgment
  };
}
