import {
  canAccess,
  getCurrentTier,
  getRequiredTierForFeature,
  sanitizeCaseForTier,
  setCurrentTier,
  TIER_DEFINITIONS
} from './accessControl.js';
import { TAIWAN_SEED_CASES } from './data/taiwanCases.js';
import { HotelRadarController } from './hotelView.js';
import { TaiwanRadarMap } from './radarMap.js';
import { ShareCardStudio } from './shareCard.js';
import { geocodeTaiwanStreet, parseTaiwanNewsLocation } from './streetParser.js';
import { TwoTigersBuzzer } from './trashAudio.js';
import {
  CACHE_KEY,
  escapeHtml,
  getCategoryMeta,
  loadSavedIds,
  loadUserStreetAlerts,
  normalizeExternalCase,
  persistSavedIds,
  saveUserStreetAlerts,
  showToast
} from './utils.js';
import { YtExhibitionController } from './ytView.js';

const VIEW_META = {
  radar: {
    title: '台灣 50 年事故屋案件泡泡雷達',
    badge: '1977–2026',
    sub: '50年檔案 1977–2026 · 高對比偵查版'
  },
  archive: {
    title: '案件檔案庫與司法院判決專區',
    badge: 'JUDICIAL',
    sub: '完整檢索 · 民事凶宅求償與歷審判決'
  },
  hotel: {
    title: '亞洲五區旅宿事故即時雷達',
    badge: 'TW·JP·KR·HK·TH',
    sub: '台／日／韓／港澳／泰 · 多語旅宿監測'
  },
  yt: {
    title: '檔案館 YT 數位畫報展廳',
    badge: '10TH ARCHIVE',
    sub: '@unluckyhouse666 · 50+ 精選深度影音'
  },
  more: {
    title: '我的收藏・圖卡工坊與 App 設定',
    badge: 'PWA APP',
    sub: '離線暫存 · 社群圖卡生成器 · 官方頻道'
  }
};

class UnluckyHouseApp {
  constructor() {
    this.tier = getCurrentTier();
    this.liveCases = [];
    this.lastSync = null;
    this.weeklyCases = [];
    this.weeklyMeta = null;
    this.trashBins = [];
    this.trashMeta = null;
    this.userCoords = null;
    this.trashWatchId = null;
    this.trashBuzzer = new TwoTigersBuzzer();
    this.realtySummary = null;
    this.userStreetCases = loadUserStreetAlerts().map((c) => ({ ...c, isUserParsed: true }));
    this.lastParsedNews = null;
    this.inspectorLimit = 60;
    this.archiveLimit = 60;
    this.savedIds = loadSavedIds();
    this.savedExtraMap = new Map();

    this.state = {
      activeTab: 'radar',
      search: '',
      category: 'ALL',
      era: 'ALL',
      year: 'ALL',
      onlyJudgment: false,
      onlyStreet: false,
      onlyRealty: false,
      showTrashBins: false,
      trashDistrict: 'ALL',
      sourceFilter: 'ALL',
      sort: 'date-desc',
      selectedCase: null,
      autoSync: false
    };

    this.deferredInstallPrompt = null;
    this.autoSyncTimer = null;
    this.desktopChart = null;
    this.mobileChart = null;
    this.mapMode = 'vector'; // 'vector' | 'osm'
    this.osmMap = null;
    this.osmLayerGroup = null;
    this.osmTrashLayerGroup = null;
    this.osmUserMarker = null;

    this.shareStudio = new ShareCardStudio();
    this.radarMap = new TaiwanRadarMap(
      document.getElementById('taiwan-map-container'),
      (c) => this.openCaseSheet(c)
    );
    this.hotelCtrl = new HotelRadarController((c) => this.openCaseSheet(c));
    this.ytCtrl = new YtExhibitionController();

    this.init();
  }

  async init() {
    this.populateYearSelects();
    this.bindNavigation();
    this.bindFilters();
    this.bindMapModeControls();
    this.bindSheetsAndActions();
    this.bindTierControls();
    this.bindNewsParser();
    this.setupPWA();
    this.updateTierUI();
    this.updateLastSyncUI();
    this.updateSavedBadges();

    await this.radarMap.init();
    this.refreshAllViews();
    this.loadWeeklyDatabase();
    this.loadTaipeiTrashBins();
    this.loadRealtySummary();
    window.lucide?.createIcons();
  }

  haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  async loadTaipeiTrashBins() {
    try {
      const res = await fetch('./data/taipei_trash_bins.json');
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.rows)) return;
      const notice = data.notice || '嚴禁投入家用垃圾，違者重罰新臺幣6000元';
      const updatedAt = data.updatedAt || '2026-12-03';
      const sourceUrl = data.sourceUrl || 'https://data.taipei/dataset/detail?id=a835f3ba-7f50-4b0d-91a6-9df128632d1c';
      this.trashMeta = { total: data.total || data.rows.length, hotspotCount: data.hotspotCount || 0, updatedAt };
      this.trashBins = data.rows.map((r, idx) => {
        const [district, address, lng, lat, unit, hotspot, customNote] = r;
        const isHot = Boolean(hotspot);
        const noteLine = customNote ? `備註：${customNote}｜${notice}` : notice;
        return {
          id: `tpe-bin-${idx + 1}`,
          date: updatedAt,
          year: Number(updatedAt.slice(0, 4)) || 2026,
          county: '臺北市',
          district,
          street: address,
          category: isHot ? '景點商圈清潔箱' : '行人專用清潔箱',
          incidentType: isHot ? '⭐ 景點商圈清潔箱' : '🗑️ 行人專用清潔箱',
          title: `🗑️ ${district}・${address}`,
          summary: `設置單位：${unit || '臺北市政府環境保護局'}｜${noteLine}（資料來源：臺北市資料大平臺・近距蜂鳴採用《兩隻老虎》曲調）。`,
          source: '臺北市資料大平臺（環保局）',
          url: sourceUrl,
          lat: Number(lat),
          lng: Number(lng),
          severity: isHot ? 3 : 2,
          hotspot: isHot,
          isTrashBin: true,
          addressLocked: false
        };
      });
      const chip = document.getElementById('chip-trash-radar');
      if (chip) {
        chip.innerHTML = `<i data-lucide="trash-2"></i>🗑️ 台北清潔箱 (${this.trashBins.length})`;
        window.lucide?.createIcons();
      }
      if (this.state.showTrashBins) {
        this.renderOsmTrashBins();
        this.renderInspectorList(this.getFilteredCases());
      }
    } catch {
      // Optional open data layer
    }
  }

  getFilteredTrashBins() {
    const q = (this.state.search || '').trim().toLowerCase();
    const distFilter = this.state.trashDistrict || 'ALL';
    let list = this.trashBins.filter((b) => {
      if (distFilter === 'HOTSPOT' && !b.hotspot) return false;
      if (distFilter !== 'ALL' && distFilter !== 'HOTSPOT' && b.district !== distFilter) return false;
      if (q) {
        const hay = `${b.district} ${b.street} ${b.title} ${b.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (this.userCoords) {
      list = list
        .map((b) => ({
          ...b,
          distanceMeters: this.haversineMeters(this.userCoords.lat, this.userCoords.lng, b.lat, b.lng)
        }))
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
    }
    return list;
  }

  toggleTrashRadar(forceState = null) {
    const next = forceState === null ? !this.state.showTrashBins : Boolean(forceState);
    this.state.showTrashBins = next;
    document.getElementById('chip-trash-radar')?.classList.toggle('active', next);
    document.getElementById('rail-trash-radar')?.classList.toggle('active', next);
    document.getElementById('btn-topbar-trash-radar')?.classList.toggle('active', next);
    document.getElementById('bottom-trash-radar')?.classList.toggle('active', next);
    const bar = document.getElementById('trash-radar-bar');
    if (bar) bar.hidden = !next;

    if (next) {
      if (this.state.activeTab !== 'radar') {
        document.querySelector('[data-tab="radar"]')?.click();
      }
      this.switchMapMode('osm');
      this.renderOsmTrashBins();
      const targetCenter = this.userCoords
        ? [this.userCoords.lat, this.userCoords.lng]
        : [25.0478, 121.5319];
      setTimeout(() => this.osmMap?.flyTo(targetCenter, this.userCoords ? 15 : 13, { duration: 0.65 }), 80);
      showToast(`🗑️ 已開啟臺北市行人專用清潔箱雷達（${this.trashBins.length || 751} 處・《兩隻老虎》蜂鳴音）`, 'success');
    } else {
      this.stopTrashBuzzer(true);
      this.osmTrashLayerGroup?.clearLayers();
    }
    this.renderInspectorList(this.getFilteredCases());
  }

  toggleTrashBuzzer() {
    if (this.trashBuzzer.playing) {
      this.stopTrashBuzzer(false);
      return;
    }
    const bins = this.getFilteredTrashBins();
    const nearestDist =
      bins[0] && Number.isFinite(bins[0].distanceMeters) ? bins[0].distanceMeters : 140;
    this.trashBuzzer.start(nearestDist);
    const btn = document.getElementById('btn-trash-tigers-buzzer');
    if (btn) {
      btn.classList.add('active');
      btn.textContent = '⏹ 停止兩隻老虎';
    }
    showToast('🐯 已啟動臺北市清潔箱《兩隻老虎》近距蜂鳴（越靠近清潔箱節奏越快）！', 'success');

    if (navigator.geolocation && this.trashWatchId === null) {
      this.trashWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          const ranked = this.getFilteredTrashBins();
          if (ranked[0] && Number.isFinite(ranked[0].distanceMeters)) {
            this.trashBuzzer.updateDistance(ranked[0].distanceMeters);
          }
          if (this.state.showTrashBins) {
            this.renderInspectorList(this.getFilteredCases());
          }
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 2500, timeout: 10000 }
      );
    }
  }

  stopTrashBuzzer(silent = false) {
    this.trashBuzzer.stop();
    if (this.trashWatchId !== null) {
      navigator.geolocation?.clearWatch(this.trashWatchId);
      this.trashWatchId = null;
    }
    const btn = document.getElementById('btn-trash-tigers-buzzer');
    if (btn) {
      btn.classList.remove('active');
      btn.textContent = '🐯 兩隻老虎蜂鳴';
    }
    if (!silent) showToast('已停止《兩隻老虎》清潔箱蜂鳴音');
  }

  async loadRealtySummary() {
    const statusEl = document.getElementById('realty-db-status');
    try {
      const res = await fetch('./data/realty_summary.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      this.realtySummary = data;
      const t = data.totals || {};
      if (statusEl) {
        statusEl.textContent = `已彙整 ${t.incidents || 759} 筆履歷統計（${t.counties || 21} 縣市／${t.districts || 209} 區・${t.addressVerified || 574} 筆藍字查核・${t.foreclosure || 57} 筆法拍）；明細鎖定於中高級／高級訂閱制。`;
      }
      this.renderRealtySummaryStats();
    } catch {
      if (statusEl) {
        statusEl.textContent = '全國不動產履歷庫（759 筆事件・574 筆藍字地址・57 筆法拍）；明細鎖定於中高級／高級訂閱制。';
      }
    }
  }

  renderRealtySummaryStats() {
    const kpiEl = document.getElementById('tier-realty-kpis');
    const noteEl = document.getElementById('tier-realty-note');
    const data = this.realtySummary;
    if (!data || !kpiEl) return;
    const t = data.totals || {};
    kpiEl.innerHTML = `
      <div class="rkpi"><strong class="mono">${t.incidents || 759}</strong><span>事件總筆數</span></div>
      <div class="rkpi"><strong class="mono">${t.counties || 21} / ${t.districts || 209}</strong><span>縣市 / 行政區</span></div>
      <div class="rkpi"><strong class="mono">${t.addressVerified || 574}</strong><span>藍字查核地址</span></div>
      <div class="rkpi"><strong class="mono">${t.foreclosure || 57}</strong><span>法拍屋標記</span></div>
      <div class="rkpi"><strong class="mono">${t.attachments || 114} / ${t.relations || 24}</strong><span>附件 / 同址關聯</span></div>
    `;
    if (noteEl && Array.isArray(data.topCounties)) {
      const topText = data.topCounties.slice(0, 5).map((c) => `${c.name} ${c.count}筆`).join('、');
      noteEl.textContent = `資料區間：${data.dateRange || '2024–2025'}｜主要縣市分布：${topText}。為落實分級保護，明細與地址不於公開靜態端下發，僅供中高級／高級訂閱核准後取用。`;
    }
  }

  requireFeature(feature, customMsg) {
    if (canAccess(feature, this.tier)) return true;
    const reqTier = getRequiredTierForFeature(feature);
    const tierDef = TIER_DEFINITIONS[reqTier];
    showToast(customMsg || `🔒 此功能限【${tierDef.shortLabel}】解鎖，目前尚未對外開放`, 'error');
    this.openTierModal(reqTier);
    return false;
  }

  openTierModal(highlightTier = null) {
    const modal = document.getElementById('tier-modal');
    if (!modal) return;
    this.updateTierUI();
    document.querySelectorAll('#tier-cards-grid .tier-card').forEach((card) => {
      card.classList.toggle('tier-highlight', Boolean(highlightTier && card.dataset.tierCard === highlightTier));
    });
    modal.hidden = false;
    window.lucide?.createIcons();
  }

  closeTierModal() {
    const modal = document.getElementById('tier-modal');
    if (modal) modal.hidden = true;
  }

  applyTier(newTier) {
    this.tier = setCurrentTier(newTier);
    this.state.selectedCase = null;
    this.closeCaseSheet();
    this.updateTierUI();
    this.updateLastSyncUI();
    this.refreshAllViews();
    const def = TIER_DEFINITIONS[this.tier];
    showToast(`已切換為【${def.shortLabel}】模式`, 'success');
  }

  updateTierUI() {
    const isBasic = this.tier === 'basic';
    const def = TIER_DEFINITIONS[this.tier];

    const topBtn = document.getElementById('btn-open-tier-modal');
    const topLbl = document.getElementById('topbar-tier-label');
    if (topLbl) topLbl.textContent = def.shortLabel;
    if (topBtn) topBtn.classList.toggle('tier-is-basic', isBasic);

    const ribbon = document.getElementById('radar-tier-ribbon');
    const ribbonText = document.getElementById('radar-tier-ribbon-text');
    const enterBasicBtn = document.getElementById('btn-ribbon-enter-basic');
    if (ribbon) ribbon.classList.toggle('mode-basic', isBasic);
    if (ribbonText) {
      ribbonText.innerHTML = isBasic
        ? '<strong>初級閱覽（訂閱者開放）</strong>：已顯示台灣 50 年縣市＋行政區摘要；詳細路段地址、法院判決書與 759 筆不動產履歷已鎖定。'
        : '<strong>免費使用模式</strong>：僅開放「新聞區＋街解析與 OpenStreetMap 定位」，內建資料庫已鎖定。';
    }
    if (enterBasicBtn) {
      enterBasicBtn.textContent = isBasic ? '切換回免費模式' : '🔓 進入初級閱覽';
    }

    const archiveDesc = document.getElementById('archive-tier-desc');
    if (archiveDesc) {
      archiveDesc.textContent = isBasic
        ? '目前為【初級閱覽（訂閱者開放）】僅顯示縣市＋行政區摘要，自動遮罩精確地址與法院判決書。完整地址、判決書與 759 筆不動產履歷限中高級以上訂閱制解鎖。'
        : '目前為【免費使用模式】僅開放「新聞區＋街解析與 OpenStreetMap 定位」。訂閱者可切換「初級閱覽」瀏覽縣市＋行政區摘要；中高級與高級機構層級全面鎖定。';
    }

    const moreBadge = document.getElementById('more-tier-badge');
    const moreDesc = document.getElementById('more-tier-desc');
    if (moreBadge) {
      moreBadge.textContent = def.shortLabel;
      moreBadge.classList.toggle('is-basic', isBasic);
    }
    if (moreDesc) {
      moreDesc.textContent = isBasic
        ? '目前權限：初級閱覽（縣市＋行政區摘要；詳細地址、判決書與 759 筆履歷明細鎖定）'
        : '目前權限：免費使用（僅開放新聞區＋街解析與 OpenStreetMap 定位）';
    }

    const modalCurrent = document.getElementById('tier-modal-current-name');
    if (modalCurrent) modalCurrent.textContent = def.title;

    document.querySelectorAll('#tier-cards-grid .tier-card').forEach((card) => {
      card.classList.toggle('tier-active', card.dataset.tierCard === this.tier);
    });
  }

  bindTierControls() {
    document.getElementById('btn-open-tier-modal')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('btn-ribbon-tier-info')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('btn-archive-tier-modal')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('btn-more-open-tier-modal')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('tier-modal-close')?.addEventListener('click', () => this.closeTierModal());
    document.getElementById('tier-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'tier-modal') this.closeTierModal();
    });

    document.getElementById('btn-ribbon-news-parser')?.addEventListener('click', () => {
      document.getElementById('btn-open-news-parser')?.click();
    });
    document.getElementById('btn-ribbon-trash-radar')?.addEventListener('click', () => {
      this.toggleTrashRadar(true);
    });
    document.getElementById('btn-hotel-try-osm')?.addEventListener('click', () => {
      document.getElementById('btn-open-news-parser')?.click();
    });
    document.getElementById('btn-ribbon-enter-basic')?.addEventListener('click', () => {
      this.applyTier(this.tier === 'basic' ? 'free' : 'basic');
    });

    document.getElementById('btn-modal-set-free')?.addEventListener('click', () => {
      this.applyTier('free');
      this.closeTierModal();
    });
    document.getElementById('btn-modal-set-basic')?.addEventListener('click', () => {
      this.applyTier('basic');
      this.closeTierModal();
    });
    document.getElementById('btn-more-tier-free')?.addEventListener('click', () => this.applyTier('free'));
    document.getElementById('btn-more-tier-basic')?.addEventListener('click', () => this.applyTier('basic'));
    document.getElementById('btn-sheet-unlock-tier')?.addEventListener('click', () => {
      this.closeCaseSheet();
      this.openTierModal('pro');
    });

    document.querySelectorAll('[data-open-tier]').forEach((btn) => {
      btn.addEventListener('click', () => this.openTierModal(btn.dataset.openTier || null));
    });
  }

  async loadWeeklyDatabase() {
    try {
      const res = await fetch('./data/weekly_cases.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (Array.isArray(data.cases)) {
        this.weeklyCases = data.cases
          .map((c) => normalizeExternalCase({ ...c, isWeeklySync: true }, c.source || '公開新聞底庫'))
          .filter((c) => c.title && Number.isFinite(c.lat) && Number.isFinite(c.lng));
        this.weeklyMeta = {
          updatedAt: data.updatedAt || '',
          count: this.weeklyCases.length
        };
        this.updateLastSyncUI();
        this.refreshAllViews();
      }
    } catch {
      // Keep core seed cases for basic tier
    }
  }

  getAllTaiwanCases() {
    // Free tier: ONLY user's own OSM-parsed news street entries
    if (!canAccess('basic_db', this.tier)) {
      return [...this.userStreetCases];
    }
    // Basic tier (only currently open subscriber tier): county + district summaries only
    const merged = [
      ...this.userStreetCases,
      ...this.weeklyCases.map((c) => sanitizeCaseForTier(c, this.tier)),
      ...TAIWAN_SEED_CASES.map((c) => sanitizeCaseForTier(c, this.tier))
    ];
    const seen = new Set();
    return merged.filter((c) => {
      if (!c || !c.title) return false;
      const key = c.eventCode ? `${c.eventCode}` : `${c.id || ''}_${c.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  getFilteredCases() {
    const { search, category, era, year, onlyJudgment, onlyStreet, onlyRealty, sourceFilter, sort } = this.state;
    const q = search.trim().toLowerCase();

    const list = this.getAllTaiwanCases().filter((c) => {
      if (category !== 'ALL' && c.category !== category) return false;
      if (onlyJudgment && !c.judgmentUrl) return false;
      if (onlyStreet && !(c.zoneType === 'street' || c.street)) return false;
      if (onlyRealty && !c.isRealtyDb) return false;

      if (sourceFilter === 'REALTY' && !c.isRealtyDb) return false;
      if (sourceFilter === 'STREET' && !(c.zoneType === 'street' || c.street)) return false;
      if (sourceFilter === 'CORE' && (c.isRealtyDb || c.isLiveSync || c.isCsvSync)) return false;
      if (sourceFilter === 'VERIFIED' && !c.isAddressVerified) return false;
      if (sourceFilter === 'FORECLOSURE' && !c.isForeclosure) return false;

      if (year !== 'ALL' && String(c.year) !== String(year)) return false;
      if (era !== 'ALL') {
        const [start, end] = era.split('-').map(Number);
        if (c.year < start || c.year > end) return false;
      }

      if (q) {
        const hay = `${c.title} ${c.county} ${c.district} ${c.street || ''} ${c.eventCode || ''} ${c.buildingType || ''} ${c.incidentType || ''} ${c.caseStatus || ''} ${c.summary} ${c.source} ${c.judgmentLabel || ''} ${c.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'date-asc') return a.date.localeCompare(b.date);
      if (sort === 'severity-desc') return (b.severity || 2) - (a.severity || 2) || b.date.localeCompare(a.date);
      return b.date.localeCompare(a.date);
    });

    return list;
  }

  populateYearSelects() {
    const opts = ['<option value="ALL">單一年份…</option>'];
    for (let y = 2026; y >= 1977; y--) {
      opts.push(`<option value="${y}">${y} 年</option>`);
    }
    const html = opts.join('');
    document.getElementById('radar-year-select').innerHTML = html;
    document.getElementById('mobile-year-select').innerHTML = html.replace('單一年份…', '不限單一年份');
  }

  bindNavigation() {
    const switchTab = (tab) => {
      if (!VIEW_META[tab]) return;
      this.state.activeTab = tab;

      document.querySelectorAll('.app-view').forEach((v) => v.classList.remove('active'));
      document.getElementById(`view-${tab}`)?.classList.add('active');

      document.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
      });

      const meta = VIEW_META[tab];
      document.getElementById('desktop-title').textContent = meta.title;
      document.getElementById('desktop-badge').textContent = meta.badge;
      document.getElementById('topbar-sub').textContent = meta.sub;

      if (tab === 'radar') {
        if (this.mapMode === 'osm') {
          setTimeout(() => this.osmMap?.invalidateSize(), 60);
        } else {
          setTimeout(() => this.radarMap.handleResize(), 60);
        }
      } else if (tab === 'hotel') {
        this.hotelCtrl.ensureMap();
      } else if (tab === 'archive') {
        this.renderArchiveView(this.getFilteredCases());
      } else if (tab === 'more') {
        this.renderSavedList();
      }
    };

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('[data-go-tab]').forEach((el) => {
      el.addEventListener('click', () => switchTab(el.dataset.goTab));
    });

    document.getElementById('btn-peek-to-archive')?.addEventListener('click', () => switchTab('archive'));
  }

  bindFilters() {
    const radarSearch = document.getElementById('radar-search');
    const clearBtn = document.getElementById('radar-search-clear');
    const archiveSearch = document.getElementById('archive-search');

    const applySearch = (val) => {
      this.state.search = val;
      if (radarSearch.value !== val) radarSearch.value = val;
      if (archiveSearch.value !== val) archiveSearch.value = val;
      clearBtn.hidden = !val;
      this.refreshAllViews();
    };

    radarSearch.addEventListener('input', (e) => applySearch(e.target.value));
    archiveSearch.addEventListener('input', (e) => applySearch(e.target.value));
    clearBtn.addEventListener('click', () => applySearch(''));

    // Quick category chips
    document.querySelectorAll('#radar-quick-chips [data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.category = btn.dataset.cat;
        this.syncFilterControls();
        this.refreshAllViews();
      });
    });

    // Only judgment toggle (locked -> Pro tier)
    const toggleJudgment = () => {
      this.requireFeature('judgment', '🔒 司法院法院判決書檢索限【中高級訂閱制】解鎖');
    };
    document.getElementById('chip-only-judgment')?.addEventListener('click', toggleJudgment);
    document.getElementById('btn-archive-judgment-toggle')?.addEventListener('click', toggleJudgment);

    document.getElementById('chip-only-street')?.addEventListener('click', () => {
      this.state.onlyStreet = !this.state.onlyStreet;
      this.inspectorLimit = 60;
      this.archiveLimit = 60;
      this.syncFilterControls();
      this.refreshAllViews();
    });

    document.getElementById('chip-trash-radar')?.addEventListener('click', () => {
      this.toggleTrashRadar();
    });
    document.getElementById('rail-trash-radar')?.addEventListener('click', () => {
      this.toggleTrashRadar(true);
    });
    document.getElementById('btn-topbar-trash-radar')?.addEventListener('click', () => {
      this.toggleTrashRadar();
    });
    document.getElementById('bottom-trash-radar')?.addEventListener('click', () => {
      this.toggleTrashRadar(true);
    });

    document.getElementById('trash-district-select')?.addEventListener('change', (e) => {
      this.state.trashDistrict = e.target.value;
      this.renderOsmTrashBins();
      this.renderInspectorList(this.getFilteredCases());
      const bins = this.getFilteredTrashBins();
      if (bins[0] && this.osmMap) {
        this.osmMap.flyTo([bins[0].lat, bins[0].lng], e.target.value === 'ALL' ? 13 : 14, { duration: 0.6 });
      }
    });

    document.getElementById('btn-trash-find-nearest')?.addEventListener('click', () => {
      this.locateUserOnOsm(true);
    });

    document.getElementById('btn-trash-tigers-buzzer')?.addEventListener('click', () => {
      this.toggleTrashBuzzer();
    });

    document.getElementById('btn-trash-bar-close')?.addEventListener('click', () => {
      this.toggleTrashRadar(false);
    });

    document.getElementById('chip-only-realty')?.addEventListener('click', () => {
      this.requireFeature('realty_db', '🔒 759 筆全國不動產履歷事件明細限【中高級／高級訂閱制】解鎖');
    });

    // Desktop era strip toggle
    const eraStrip = document.getElementById('radar-era-strip');
    const toggleBtn = document.getElementById('btn-desktop-filter-toggle');
    toggleBtn?.addEventListener('click', () => {
      eraStrip.classList.toggle('open');
      toggleBtn.classList.toggle('active', eraStrip.classList.contains('open'));
    });

    // Era pills (desktop + mobile)
    const applyEra = (era) => {
      this.state.era = era;
      this.state.year = 'ALL';
      this.syncFilterControls();
      this.refreshAllViews();
    };

    document.querySelectorAll('#era-pills .era-pill, #mobile-era-pills .era-pill').forEach((btn) => {
      btn.addEventListener('click', () => applyEra(btn.dataset.era));
    });

    // Single year selects
    const applyYear = (y) => {
      this.state.year = y;
      if (y !== 'ALL') this.state.era = 'ALL';
      this.syncFilterControls();
      this.refreshAllViews();
    };
    document.getElementById('radar-year-select')?.addEventListener('change', (e) => applyYear(e.target.value));
    document.getElementById('mobile-year-select')?.addEventListener('change', (e) => applyYear(e.target.value));

    // Archive selects
    document.getElementById('archive-era-select')?.addEventListener('change', (e) => applyEra(e.target.value));
    document.getElementById('archive-cat-select')?.addEventListener('change', (e) => {
      this.state.category = e.target.value;
      this.syncFilterControls();
      this.refreshAllViews();
    });
    document.getElementById('archive-sort-select')?.addEventListener('change', (e) => {
      this.state.sort = e.target.value;
      this.archiveLimit = 60;
      this.refreshAllViews();
    });
    document.getElementById('archive-source-select')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (['REALTY', 'VERIFIED', 'FORECLOSURE'].includes(val)) {
        e.target.value = this.state.sourceFilter;
        this.requireFeature('realty_db', '🔒 不動產履歷明細、藍字查核地址與法拍標記限【中高級訂閱制】解鎖');
        return;
      }
      this.state.sourceFilter = val;
      this.archiveLimit = 60;
      this.inspectorLimit = 60;
      this.refreshAllViews();
    });

    // Region zoom buttons (map bottom bar + mobile filter sheet)
    const applyRegion = (region) => {
      document.querySelectorAll('#map-region-bar .region-btn, #mobile-region-pills .era-pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.region === region);
      });
      this.radarMap.zoomToRegion(region);
    };
    document.querySelectorAll('#map-region-bar .region-btn, #mobile-region-pills .era-pill').forEach((btn) => {
      btn.addEventListener('click', () => applyRegion(btn.dataset.region));
    });

    // Map zoom buttons
    document.getElementById('map-zoom-in')?.addEventListener('click', () => this.radarMap.zoomBy(1.45));
    document.getElementById('map-zoom-out')?.addEventListener('click', () => this.radarMap.zoomBy(0.7));
    document.getElementById('map-zoom-reset')?.addEventListener('click', () => applyRegion('all'));
  }

  bindMapModeControls() {
    document.querySelectorAll('#map-mode-switch [data-map-mode]').forEach((btn) => {
      btn.addEventListener('click', () => this.switchMapMode(btn.dataset.mapMode));
    });
    document.getElementById('btn-osm-locate-me')?.addEventListener('click', () => this.locateUserOnOsm());
    document.getElementById('btn-sheet-view-osm')?.addEventListener('click', () => {
      const target = this.state.selectedCase;
      if (!target) return;
      this.closeCaseSheet();
      document.querySelector('[data-tab="radar"]')?.click();
      this.focusCaseOnOsm(target);
    });
  }

  switchMapMode(mode = 'vector') {
    const next = mode === 'osm' ? 'osm' : 'vector';
    this.mapMode = next;
    const isOsm = next === 'osm';

    document.querySelectorAll('#map-mode-switch [data-map-mode]').forEach((b) => {
      const active = b.dataset.mapMode === next;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });

    const vecEl = document.getElementById('taiwan-map-container');
    const osmEl = document.getElementById('osm-street-map-container');
    const regBar = document.getElementById('map-region-bar');
    const zoomCtrl = document.querySelector('.map-zoom-controls');
    const locBtn = document.getElementById('btn-osm-locate-me');

    if (vecEl) vecEl.hidden = isOsm;
    if (osmEl) osmEl.hidden = !isOsm;
    if (regBar) regBar.hidden = isOsm;
    if (zoomCtrl) zoomCtrl.hidden = isOsm;
    if (locBtn) locBtn.hidden = !isOsm;

    if (isOsm) {
      this.ensureOsmMap();
      this.renderOsmMarkers(this.getFilteredCases());
      this.renderOsmTrashBins();
    } else {
      setTimeout(() => this.radarMap.handleResize(), 50);
    }
  }

  ensureOsmMap() {
    const L = window.L;
    const container = document.getElementById('osm-street-map-container');
    if (!L || !container) return;

    if (!this.osmMap) {
      this.osmMap = L.map(container, {
        center: [25.0418, 121.5435],
        zoom: 12,
        zoomControl: false,
        preferCanvas: true
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(this.osmMap);

      this.osmTrashLayerGroup = L.layerGroup().addTo(this.osmMap);
      this.osmLayerGroup = L.layerGroup().addTo(this.osmMap);
    }
    setTimeout(() => this.osmMap?.invalidateSize(), 60);
  }

  renderOsmTrashBins() {
    const L = window.L;
    if (!L || !this.osmMap || !this.osmTrashLayerGroup) return;
    this.osmTrashLayerGroup.clearLayers();
    if (!this.state.showTrashBins) return;

    const bins = this.getFilteredTrashBins();
    const countEl = document.getElementById('trash-bar-count');
    if (countEl) countEl.textContent = `${bins.length} 處`;

    bins.forEach((b) => {
      if (!Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return;
      const isSel = this.state.selectedCase?.id === b.id;
      const m = L.circleMarker([b.lat, b.lng], {
        radius: isSel ? 9 : b.hotspot ? 6.5 : 5,
        color: b.hotspot ? '#fde047' : '#ffffff',
        weight: isSel ? 2.6 : 1.4,
        fillColor: isSel ? '#34d399' : '#10b981',
        fillOpacity: 0.9
      });
      m.on('click', () => {
        this.openCaseSheet(b);
      });
      const distTip = Number.isFinite(b.distanceMeters) ? ` · ${Math.round(b.distanceMeters)}m` : '';
      m.bindTooltip(`🗑️ ${b.district}｜${b.street}${b.hotspot ? ' ⭐景點商圈' : ''}${distTip}`);
      m.addTo(this.osmTrashLayerGroup);
    });
  }

  renderOsmMarkers(cases) {
    const L = window.L;
    if (!L || !this.osmMap || !this.osmLayerGroup) return;
    this.osmLayerGroup.clearLayers();

    (cases || []).forEach((c) => {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
      const isStreet = c.zoneType === 'street' || Boolean(c.street);
      const isSel = this.state.selectedCase?.id === c.id;
      const color = isStreet ? '#f59e0b' : getCategoryMeta(c.category).color;

      if (isStreet) {
        L.circle([c.lat, c.lng], {
          radius: c.alertRadius || 380,
          color: isSel ? '#ef4444' : '#f59e0b',
          weight: isSel ? 2.5 : 1.6,
          dashArray: '6 6',
          fillColor: isSel ? '#ef4444' : '#f59e0b',
          fillOpacity: isSel ? 0.2 : 0.12
        }).addTo(this.osmLayerGroup);
      }

      const marker = L.circleMarker([c.lat, c.lng], {
        radius: isSel ? 10 : 7,
        color: '#ffffff',
        weight: isSel ? 2.6 : 1.8,
        fillColor: color,
        fillOpacity: 0.92
      });
      marker.on('click', () => this.openCaseSheet(c));
      const labelLoc = `${c.county || ''}${c.district || ''}${c.street || ''}`;
      marker.bindTooltip(`${isStreet ? '📰 路段警戒｜' : ''}${labelLoc}｜${(c.title || '').slice(0, 22)}`);
      marker.addTo(this.osmLayerGroup);
    });
  }

  focusCaseOnOsm(c) {
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
    this.state.selectedCase = c;
    this.switchMapMode('osm');
    this.renderOsmMarkers(this.getFilteredCases());
    setTimeout(() => {
      this.osmMap?.flyTo([c.lat, c.lng], c.street ? 16 : 14, { duration: 0.65 });
    }, 80);
  }

  locateUserOnOsm(focusNearestTrash = false) {
    if (!navigator.geolocation) {
      showToast('此瀏覽器不支援 GPS 定位', 'error');
      return;
    }
    showToast(focusNearestTrash ? '正在透過 GPS 搜尋距離您最近的臺北市清潔箱…' : '正在透過 GPS 取得目前位置並標註於 OSM 街道圖…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        this.userCoords = { lat, lng };
        this.ensureOsmMap();
        const L = window.L;
        if (this.osmUserMarker) {
          this.osmUserMarker.setLatLng([lat, lng]);
        } else if (L && this.osmMap) {
          this.osmUserMarker = L.circleMarker([lat, lng], {
            radius: 9,
            color: '#ffffff',
            weight: 3,
            fillColor: '#38bdf8',
            fillOpacity: 1
          })
            .bindTooltip('📍 您目前的位置')
            .addTo(this.osmMap);
        }
        this.osmMap?.flyTo([lat, lng], 16, { duration: 0.7 });
        if (this.state.showTrashBins || focusNearestTrash) {
          this.renderOsmTrashBins();
          this.renderInspectorList(this.getFilteredCases());
          const nearest = this.getFilteredTrashBins()[0];
          if (nearest && Number.isFinite(nearest.distanceMeters)) {
            const d = Math.round(nearest.distanceMeters);
            this.trashBuzzer.updateDistance(d);
            if (focusNearestTrash) {
              this.trashBuzzer.playPhrasePreview(d);
            }
            showToast(`🗑️ 最近清潔箱：${nearest.district} ${nearest.street}（約 ${d}m，播放《兩隻老虎》提示）`, 'success');
            return;
          }
        }
        showToast(`已定位您的位置（精度 ±${Math.round(pos.coords.accuracy || 15)}m）`, 'success');
      },
      () => {
        showToast('無法取得 GPS 定位權限，您仍可手動縮放 OpenStreetMap 檢視清潔箱與路段', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  syncFilterControls() {
    const { category, era, year, onlyJudgment, onlyStreet, onlyRealty, sourceFilter } = this.state;

    document.querySelectorAll('#radar-quick-chips [data-cat]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cat === category);
    });
    document.getElementById('chip-only-judgment')?.classList.toggle('active', onlyJudgment);
    document.getElementById('chip-only-street')?.classList.toggle('active', onlyStreet);
    document.getElementById('chip-only-realty')?.classList.toggle('active', onlyRealty);
    const srcSel = document.getElementById('archive-source-select');
    if (srcSel) srcSel.value = sourceFilter;
    const archJudgeBtn = document.getElementById('btn-archive-judgment-toggle');
    if (archJudgeBtn) {
      archJudgeBtn.className = onlyJudgment ? 'btn-amber-outline' : 'btn-secondary-navy';
    }

    document.querySelectorAll('#era-pills .era-pill, #mobile-era-pills .era-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.era === era);
    });

    document.getElementById('radar-year-select').value = year;
    document.getElementById('mobile-year-select').value = year;
    document.getElementById('archive-era-select').value = era;
    document.getElementById('archive-cat-select').value = category;

    const hasActiveAdv = era !== 'ALL' || year !== 'ALL' || onlyJudgment || onlyStreet || onlyRealty || sourceFilter !== 'ALL';
    document.getElementById('mobile-filter-dot').hidden = !hasActiveAdv;
  }

  bindSheetsAndActions() {
    // Case Dossier Bottom Sheet
    document.getElementById('sheet-close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeCaseSheet();
    });
    document.querySelector('#case-sheet .sheet-handle-bar')?.addEventListener('click', () => this.closeCaseSheet());
    document.getElementById('case-sheet-backdrop')?.addEventListener('click', () => this.closeCaseSheet());

    document.getElementById('sheet-bookmark-btn')?.addEventListener('click', () => {
      if (!this.state.selectedCase) return;
      this.toggleBookmark(this.state.selectedCase);
      this.updateSheetBookmarkIcon();
    });

    document.getElementById('sheet-share-btn')?.addEventListener('click', () => {
      if (!this.requireFeature('share_card', '🔒 社群偵查圖卡下載限【中高級訂閱制】解鎖')) return;
      const target = this.state.selectedCase;
      this.closeCaseSheet();
      const pool = this.getAllTaiwanCases();
      const list = target && !pool.some((x) => x.id === target.id) ? [target, ...pool] : pool;
      this.shareStudio.open(list, target);
    });

    // Mobile Filter Sheet
    const openFilterSheet = () => {
      document.getElementById('filter-sheet-backdrop').hidden = false;
      document.getElementById('filter-sheet').classList.add('open');
      document.getElementById('filter-sheet').setAttribute('aria-hidden', 'false');
    };
    const closeFilterSheet = () => {
      document.getElementById('filter-sheet-backdrop').hidden = true;
      document.getElementById('filter-sheet').classList.remove('open');
      document.getElementById('filter-sheet').setAttribute('aria-hidden', 'true');
    };

    document.getElementById('btn-open-filters')?.addEventListener('click', openFilterSheet);
    document.getElementById('filter-sheet-close')?.addEventListener('click', closeFilterSheet);
    document.getElementById('filter-sheet-backdrop')?.addEventListener('click', closeFilterSheet);
    document.getElementById('btn-apply-filters')?.addEventListener('click', closeFilterSheet);
    document.getElementById('btn-reset-filters')?.addEventListener('click', () => {
      this.state.search = '';
      this.state.category = 'ALL';
      this.state.era = 'ALL';
      this.state.year = 'ALL';
      this.state.onlyJudgment = false;
      this.state.onlyStreet = false;
      this.state.onlyRealty = false;
      this.state.sourceFilter = 'ALL';
      this.inspectorLimit = 60;
      this.archiveLimit = 60;
      document.getElementById('radar-search').value = '';
      document.getElementById('archive-search').value = '';
      document.getElementById('radar-search-clear').hidden = true;
      this.syncFilterControls();
      this.radarMap.resetZoom();
      this.refreshAllViews();
      showToast('已重設所有篩選條件');
    });

    // Topbar actions (gated by subscription tier)
    document.getElementById('btn-sync-news')?.addEventListener('click', () => {
      this.requireFeature('live_news_rss', '🔒 即時新聞 RSS 同步限【中高級訂閱制】解鎖');
    });
    document.getElementById('btn-open-share')?.addEventListener('click', () => {
      this.requireFeature('share_card', '🔒 社群偵查圖卡工坊限【中高級訂閱制】解鎖');
    });
    document.getElementById('btn-more-share-studio')?.addEventListener('click', () => {
      this.requireFeature('share_card', '🔒 社群偵查圖卡工坊限【中高級訂閱制】解鎖');
    });

    // Settings controls (gated by subscription tier)
    document.getElementById('toggle-auto-sync')?.addEventListener('change', (e) => {
      e.target.checked = false;
      this.requireFeature('live_news_rss', '🔒 每 30 分鐘自動同步 Google 新聞限【中高級訂閱制】解鎖');
    });

    document.getElementById('btn-export-json')?.addEventListener('click', () => {
      this.requireFeature('batch_export', '🔒 JSON／CSV 批次匯出限【高級訂閱制（不動產業者及金融鑑價機構）】解鎖');
    });

    document.getElementById('btn-sync-csv')?.addEventListener('click', () => {
      this.requireFeature('csv_sync', '🔒 每週一 CSV 自動化同步排程限【高級訂閱制（不動產業者及金融鑑價機構）】解鎖');
    });

    document.getElementById('btn-sync-realty-api')?.addEventListener('click', () => {
      this.requireFeature('api_sync', '🔒 不動產履歷 FastAPI 即時串接限【高級訂閱制（不動產業者及金融鑑價機構）】解鎖');
    });

    document.getElementById('btn-reset-cache')?.addEventListener('click', () => {
      localStorage.removeItem(CACHE_KEY);
      this.userStreetCases = [];
      saveUserStreetAlerts([]);
      this.updateLastSyncUI();
      this.refreshAllViews();
      showToast('已清除本機暫存與自行解析紀錄');
    });

    // Escape closes sheets/modals
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeCaseSheet();
        closeFilterSheet();
        this.shareStudio.close();
        this.ytCtrl.closeModal();
        this.closeNewsParser();
        this.closeTierModal();
      }
    });
  }

  bindNewsParser() {
    const modal = document.getElementById('news-parser-modal');
    const pasteInput = document.getElementById('news-paste-input');
    const urlInput = document.getElementById('news-url-input');

    const openParser = () => {
      if (!modal) return;
      modal.hidden = false;
      pasteInput?.focus();
    };
    this.closeNewsParser = () => {
      if (modal) modal.hidden = true;
    };

    document.getElementById('btn-open-news-parser')?.addEventListener('click', openParser);
    document.getElementById('btn-more-news-parser')?.addEventListener('click', openParser);
    document.getElementById('news-parser-close')?.addEventListener('click', () => this.closeNewsParser());
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) this.closeNewsParser();
    });

    const updatePreview = () => {
      const text = pasteInput?.value || '';
      const parsed = parseTaiwanNewsLocation(text);
      this.lastParsedNews = parsed;
      const pvRegion = document.getElementById('pv-region');
      const pvStreet = document.getElementById('pv-street');
      const pvCat = document.getElementById('pv-cat');
      if (!parsed) {
        if (pvRegion) pvRegion.textContent = '尚未輸入';
        if (pvStreet) pvStreet.textContent = '等待解析…';
        if (pvCat) pvCat.textContent = '新聞路段警戒 · 380m';
        return;
      }
      if (pvRegion) pvRegion.textContent = `${parsed.county}${parsed.district ? ' ' + parsed.district : ''}`;
      if (pvStreet) pvStreet.textContent = parsed.street || '（未含路／街名，將以行政區警戒）';
      if (pvCat) pvCat.textContent = `${parsed.category} · ${parsed.alertRadius}m`;
    };

    pasteInput?.addEventListener('input', updatePreview);

    document.querySelectorAll('#news-sample-chips [data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (pasteInput) pasteInput.value = btn.dataset.sample || '';
        updatePreview();
      });
    });

    const submitParsedNews = async (openOsmAfter = false) => {
      const text = (pasteInput?.value || '').trim();
      if (!text) {
        showToast('請先貼上新聞標題或內容', 'error');
        return;
      }
      const addBtn = document.getElementById('btn-add-street-alert');
      const osmBtn = document.getElementById('btn-add-and-osm');
      if (addBtn) addBtn.disabled = true;
      if (osmBtn) osmBtn.disabled = true;
      showToast('正在以統一新聞引擎解析區＋街並透過 OpenStreetMap 定位…');

      try {
        const parsed = parseTaiwanNewsLocation(text);
        if (!parsed) {
          showToast('請輸入包含台灣「縣市／行政區／路或街」的新聞文字', 'error');
          return;
        }
        const geo = await geocodeTaiwanStreet(parsed);
        const today = new Date().toISOString().slice(0, 10);
        const newCase = normalizeExternalCase(
          {
            id: `user-street-${Date.now().toString(36)}`,
            date: today,
            year: Number(today.slice(0, 4)),
            county: geo.county,
            district: geo.district || '路段警戒',
            street: geo.street || '',
            category: geo.category || '新聞路段警戒',
            title: text.slice(0, 68),
            summary: `由統一新聞解析引擎建立之【${geo.locationLabel}】路段警戒區（警戒半徑 ${geo.alertRadius}m · 定位來源：${geo.geocodeSource === 'osm-nominatim' ? 'OpenStreetMap Nominatim 路段定位' : '行政區中心定位'}；僅標示新聞報導路段，非指特定門牌）。`,
            source: geo.geocodeSource === 'osm-nominatim' ? '新聞解析（OSM 路段定位）' : '新聞解析（行政區定位）',
            url: (urlInput?.value || '').trim() || '#',
            lat: geo.lat,
            lng: geo.lng,
            severity: geo.severity || 3,
            zoneType: 'street',
            alertRadius: geo.alertRadius || 380,
            isUserParsed: true
          },
          '新聞路段解析'
        );
        newCase.isUserParsed = true;
        newCase.geocodeSource = geo.geocodeSource;

        this.userStreetCases.unshift(newCase);
        saveUserStreetAlerts(this.userStreetCases);
        this.closeNewsParser();
        if (pasteInput) pasteInput.value = '';
        if (urlInput) urlInput.value = '';
        updatePreview();

        this.refreshAllViews();
        if (openOsmAfter || this.mapMode === 'osm') {
          document.querySelector('[data-tab="radar"]')?.click();
          this.focusCaseOnOsm(newCase);
        } else {
          this.radarMap.focusCase(newCase);
        }
        this.openCaseSheet(newCase);
        showToast(`✅ 已透過 OSM 定位並加入【${geo.locationLabel}】警戒路段！`, 'success');
      } finally {
        if (addBtn) addBtn.disabled = false;
        if (osmBtn) osmBtn.disabled = false;
      }
    };

    document.getElementById('btn-add-street-alert')?.addEventListener('click', () => submitParsedNews(false));
    document.getElementById('btn-add-and-osm')?.addEventListener('click', () => submitParsedNews(true));
  }

  refreshAllViews() {
    const filtered = this.getFilteredCases();
    const fireCount = filtered.filter((c) => c.category === '重大火災').length;
    const countyCount = new Set(filtered.map((c) => c.county)).size;
    const judgmentCount = filtered.filter((c) => c.judgmentUrl).length;

    // KPIs (Desktop + Mobile Peek + Rail)
    document.getElementById('kpi-total').textContent = filtered.length;
    document.getElementById('kpi-fire').textContent = fireCount;
    document.getElementById('kpi-counties').textContent = countyCount;
    document.getElementById('kpi-judgment').textContent = judgmentCount;

    document.getElementById('peek-case-count').textContent = filtered.length;
    document.getElementById('peek-fire-count').textContent = fireCount;
    document.getElementById('peek-county-count').textContent = countyCount;

    document.getElementById('rail-radar-count').textContent = filtered.length;
    document.getElementById('inspector-list-count').textContent = `${filtered.length} 筆`;
    document.getElementById('archive-result-count').textContent = `${filtered.length} 筆`;

    // Update D3 Radar Map + OSM Street Map
    this.radarMap.renderBubbles(filtered, this.state.selectedCase?.id || null);
    if (this.osmMap) {
      this.renderOsmMarkers(filtered);
      if (this.state.showTrashBins) this.renderOsmTrashBins();
    }

    // Update Desktop Inspector List
    this.renderInspectorList(filtered);

    // Update Archive Cards
    this.renderArchiveView(filtered);

    // Update 50-Year Timeline Charts
    this.renderTrendCharts(filtered);

    window.lucide?.createIcons();
  }

  renderInspectorList(cases) {
    const el = document.getElementById('inspector-dossier-list');
    if (!el) return;

    // When Taipei Pedestrian Trash Bin Radar is active, show filtered / GPS-sorted trash bins in inspector
    if (this.state.showTrashBins) {
      const bins = this.getFilteredTrashBins();
      const countEl = document.getElementById('inspector-list-count');
      if (countEl) countEl.textContent = `🗑️ ${bins.length} 處`;
      const visibleBins = bins.slice(0, 80);
      el.innerHTML = visibleBins
        .map((b) => {
          const isSel = this.state.selectedCase?.id === b.id;
          const distTag = Number.isFinite(b.distanceMeters)
            ? `${b.distanceMeters >= 1000 ? (b.distanceMeters / 1000).toFixed(2) + 'km' : Math.round(b.distanceMeters) + 'm'}`
            : b.district;
          return `
          <button class="dossier-item ${isSel ? 'selected' : ''}" data-trash-id="${escapeHtml(b.id)}">
            <div class="dossier-item-top">
              <div class="archive-card-badges">
                <span class="cat-badge cat-trash">${b.hotspot ? '⭐ 景點商圈清潔箱' : '🗑️ 行人專用清潔箱'}</span>
                <span class="cat-badge cat-tigers">🐯 兩隻老虎</span>
              </div>
              <span class="mono muted-sm">${escapeHtml(distTag)}</span>
            </div>
            <div class="dossier-item-title">${escapeHtml(b.district)}・${escapeHtml(b.street)}</div>
            <div class="dossier-item-meta">
              <span>📍 臺北市${escapeHtml(b.district)}</span>
              <span>·</span>
              <span>臺北市資料大平臺（環保局）</span>
            </div>
          </button>`;
        })
        .join('');

      el.querySelectorAll('[data-trash-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const b = visibleBins.find((x) => x.id === btn.dataset.trashId);
          if (!b) return;
          this.focusCaseOnOsm(b);
          this.openCaseSheet(b);
        });
      });
      return;
    }

    if (cases.length === 0) {
      if (!canAccess('basic_db', this.tier)) {
        el.innerHTML = `
          <div class="free-empty-cta">
            <strong>🆓 免費使用模式：僅開放新聞區＋街解析與 OpenStreetMap 定位</strong>
            <p>內建 50 年歷史事故資料庫已依分級管理鎖定。您可立即免費貼上新聞自動解析區／街並以 OSM 定位，或以訂閱者身分進入目前唯一開放的「初級閱覽」。</p>
            <div class="free-empty-btns">
              <button class="btn-secondary-navy btn-sm" data-empty-act="osm">📰 貼上新聞解析＋OSM</button>
              <button class="btn-primary-red btn-sm" data-empty-act="basic">🔓 進入初級閱覽</button>
              <button class="btn-amber-outline btn-sm" data-empty-act="tier">📋 分級與訂閱說明</button>
            </div>
          </div>
        `;
        el.querySelector('[data-empty-act="osm"]')?.addEventListener('click', () => document.getElementById('btn-open-news-parser')?.click());
        el.querySelector('[data-empty-act="basic"]')?.addEventListener('click', () => this.applyTier('basic'));
        el.querySelector('[data-empty-act="tier"]')?.addEventListener('click', () => this.openTierModal());
      } else {
        el.innerHTML = '<div class="empty-state">找不到符合篩選條件的案件檔案</div>';
      }
      return;
    }

    const visible = cases.slice(0, this.inspectorLimit);
    const remaining = cases.length - visible.length;

    el.innerHTML =
      visible
        .map((c) => {
          const meta = getCategoryMeta(c.category);
          const isSel = this.state.selectedCase?.id === c.id;
          return `
          <button class="dossier-item ${isSel ? 'selected' : ''}" data-case-id="${escapeHtml(c.id)}">
            <div class="dossier-item-top">
              <div class="archive-card-badges">
                <span class="cat-badge ${meta.cls}">${escapeHtml(c.incidentType || c.category)}</span>
                ${c.isRealtyDb ? `<span class="cat-badge cat-realty">🏛️ 履歷</span>` : ''}
                ${c.buildingType ? `<span class="cat-badge cat-btype">${escapeHtml(c.buildingType)}</span>` : ''}
                ${c.hasLockedJudgment ? `<span class="cat-badge cat-judgment">🔒 判決（中高級）</span>` : ''}
                ${c.isUserParsed ? `<span class="cat-badge cat-street">📰 OSM 免費解析</span>` : ''}
              </div>
              <span class="mono muted-sm">${escapeHtml(c.date)}</span>
            </div>
            <div class="dossier-item-title">${escapeHtml(c.title)}</div>
            <div class="dossier-item-meta">
              <span>📍 ${escapeHtml(c.county)}${escapeHtml(c.district)}${c.street ? escapeHtml(c.street) : (c.addressLocked ? '（地址🔒中高級）' : '')}</span>
              <span>·</span>
              <span>${escapeHtml(c.source)}</span>
            </div>
          </button>
        `;
        })
        .join('') +
      (remaining > 0
        ? `<div class="load-more-wrap"><button class="btn-secondary-navy btn-sm btn-load-more" id="btn-inspector-more">載入更多案件（剩餘 ${remaining} 筆）</button></div>`
        : '');

    el.querySelectorAll('.dossier-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = visible.find((x) => x.id === btn.dataset.caseId);
        if (!c) return;
        if (this.mapMode === 'osm') {
          this.focusCaseOnOsm(c);
        } else {
          this.radarMap.focusCase(c);
        }
        this.openCaseSheet(c);
      });
    });

    el.querySelector('#btn-inspector-more')?.addEventListener('click', () => {
      this.inspectorLimit += 80;
      this.renderInspectorList(cases);
    });
  }

  renderArchiveView(cases) {
    const grid = document.getElementById('archive-cards-grid');
    if (!grid) return;
    if (cases.length === 0) {
      if (!canAccess('basic_db', this.tier)) {
        grid.innerHTML = `
          <div class="free-empty-cta" style="grid-column: 1 / -1;">
            <strong>🆓 免費模式不開放內建案件檔案庫</strong>
            <p>免費訪客僅開放「新聞區＋街解析與 OpenStreetMap 定位」。訂閱者可進入「初級閱覽」查看縣市＋行政區摘要；精確地址、法院判決書與 759 筆不動產履歷限中高級以上訂閱制解鎖。</p>
            <div class="free-empty-btns">
              <button class="btn-secondary-navy btn-sm" data-empty-act="osm">📰 免費解析新聞＋OSM 定位</button>
              <button class="btn-primary-red btn-sm" data-empty-act="basic">🔓 進入初級閱覽（訂閱者開放）</button>
              <button class="btn-amber-outline btn-sm" data-empty-act="tier">📋 查看 4 級權限與訂閱機制</button>
            </div>
          </div>
        `;
        grid.querySelector('[data-empty-act="osm"]')?.addEventListener('click', () => document.getElementById('btn-open-news-parser')?.click());
        grid.querySelector('[data-empty-act="basic"]')?.addEventListener('click', () => this.applyTier('basic'));
        grid.querySelector('[data-empty-act="tier"]')?.addEventListener('click', () => this.openTierModal());
      } else {
        grid.innerHTML = '<div class="empty-state">目前篩選條件下無案件檔案，請嘗試放寬年份或關鍵字</div>';
      }
      return;
    }

    const visible = cases.slice(0, this.archiveLimit);
    const remaining = cases.length - visible.length;

    grid.innerHTML =
      visible
        .map((c) => {
          const meta = getCategoryMeta(c.category);
          const saved = this.savedIds.has(c.id);
          return `
          <article class="archive-card" data-case-id="${escapeHtml(c.id)}">
            <div class="archive-card-head">
              <div class="archive-card-badges">
                <span class="cat-badge ${meta.cls}">${escapeHtml(c.incidentType || c.category)}</span>
                ${c.isRealtyDb ? `<span class="cat-badge cat-realty">🏛️ ${escapeHtml(c.eventCode || '履歷庫')}</span>` : ''}
                ${c.buildingType ? `<span class="cat-badge cat-btype">${escapeHtml(c.buildingType)}</span>` : ''}
                ${c.isAddressVerified ? `<span class="cat-badge cat-verified">✓ 藍字查核</span>` : ''}
                ${c.isForeclosure ? `<span class="cat-badge cat-foreclosure">法拍屋</span>` : ''}
                ${c.hasLockedJudgment ? `<span class="cat-badge cat-judgment">🔒 判決書（中高級）</span>` : ''}
                ${c.isUserParsed ? `<span class="cat-badge cat-street">📰 OSM 免費解析</span>` : ''}
              </div>
              <button class="card-bookmark-btn ${saved ? 'saved' : ''}" data-bm-id="${escapeHtml(c.id)}" aria-label="收藏案件">
                <i data-lucide="bookmark"></i>
              </button>
            </div>
            <h3 class="archive-card-title">${escapeHtml(c.title)}</h3>
            <p class="archive-card-summary">${escapeHtml(c.summary)}</p>
            <div class="archive-card-foot">
              <span>📍 ${escapeHtml(c.county)}${escapeHtml(c.district)}${c.street ? escapeHtml(c.street) : (c.addressLocked ? '（詳細地址🔒中高級）' : '')}</span>
              <span class="mono">${escapeHtml(c.date)}</span>
            </div>
          </article>
        `;
        })
        .join('') +
      (remaining > 0
        ? `<div class="load-more-wrap"><button class="btn-secondary-navy btn-load-more" id="btn-archive-more">載入更多檔案（剩餘 ${remaining} 筆）</button></div>`
        : '');

    grid.querySelectorAll('.archive-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        const bmBtn = e.target.closest('.card-bookmark-btn');
        const c = visible.find((x) => x.id === card.dataset.caseId);
        if (!c) return;
        if (bmBtn) {
          e.stopPropagation();
          this.toggleBookmark(c);
          bmBtn.classList.toggle('saved', this.savedIds.has(c.id));
          return;
        }
        this.openCaseSheet(c);
      });
    });

    grid.querySelector('#btn-archive-more')?.addEventListener('click', () => {
      this.archiveLimit += 80;
      this.renderArchiveView(cases);
    });

    window.lucide?.createIcons();
  }

  renderTrendCharts(cases) {
    const Chart = window.Chart;
    if (!Chart) return;

    const buckets = [
      { label: '77–86', min: 1977, max: 1986 },
      { label: '87–96', min: 1987, max: 1996 },
      { label: '97–06', min: 1997, max: 2006 },
      { label: '07–16', min: 2007, max: 2016 },
      { label: '17–21', min: 2017, max: 2021 },
      { label: '22–24', min: 2022, max: 2024 },
      { label: '25–26', min: 2025, max: 2026 }
    ];

    const fireCounts = buckets.map(
      (b) => cases.filter((c) => c.year >= b.min && c.year <= b.max && c.category === '重大火災').length
    );
    const otherCounts = buckets.map(
      (b) => cases.filter((c) => c.year >= b.min && c.year <= b.max && c.category !== '重大火災').length
    );

    const buildConfig = () => ({
      type: 'bar',
      data: {
        labels: buckets.map((b) => b.label),
        datasets: [
          {
            label: '重大火災',
            data: fireCounts,
            backgroundColor: '#ef4444',
            borderRadius: 4
          },
          {
            label: '命案／墜樓／判決',
            data: otherCounts,
            backgroundColor: '#60a5fa',
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            position: 'bottom',
            labels: { color: '#93c5fd', boxWidth: 10, font: { size: 10 } }
          }
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            ticks: { color: '#94a3b8', font: { size: 10, family: 'JetBrains Mono' } }
          },
          y: {
            stacked: true,
            beginAtZero: true,
            grid: { color: 'rgba(148, 197, 255, 0.08)' },
            ticks: { color: '#94a3b8', precision: 0, font: { size: 10 } }
          }
        }
      }
    });

    const ctx1 = document.getElementById('trendChart');
    if (ctx1) {
      if (this.desktopChart) this.desktopChart.destroy();
      this.desktopChart = new Chart(ctx1, buildConfig());
    }

    const ctx2 = document.getElementById('archiveTrendChart');
    if (ctx2) {
      if (this.mobileChart) this.mobileChart.destroy();
      this.mobileChart = new Chart(ctx2, buildConfig());
    }
  }

  openCaseSheet(c) {
    this.state.selectedCase = c;
    const isTrash = Boolean(c.isTrashBin);
    const meta = getCategoryMeta(c.category);

    document.getElementById('sheet-badges').innerHTML = `
      <span class="cat-badge ${isTrash ? 'cat-trash' : meta.cls}">${escapeHtml(c.incidentType || c.category)}</span>
      ${isTrash ? `<span class="cat-badge cat-tigers">🐯 兩隻老虎蜂鳴音</span>` : ''}
      ${c.hasLockedJudgment ? `<span class="cat-badge cat-judgment">🔒 法院判決書（中高級）</span>` : ''}
      ${c.isUserParsed ? `<span class="cat-badge cat-street">📰 OSM 免費解析</span>` : ''}
      ${c.addressLocked ? `<span class="cat-badge" style="background:rgba(56,189,248,0.2);color:#7dd3fc">初級閱覽・縣市區摘要</span>` : ''}
    `;

    document.getElementById('sheet-case-title').textContent = c.title;
    document.getElementById('sheet-meta-row').innerHTML = `
      <span><i data-lucide="calendar"></i><strong class="mono">${escapeHtml(c.date)}</strong></span>
      <span><i data-lucide="map-pin"></i>${escapeHtml(c.county)} ${escapeHtml(c.district)}${c.street ? ' ' + escapeHtml(c.street) : (c.addressLocked ? '（路段地址已鎖定）' : '')}</span>
    `;
    document.getElementById('sheet-case-summary').textContent = c.summary || '';
    document.getElementById('sheet-case-source').textContent = c.source || '公開新聞媒體';

    const osmBox = document.getElementById('sheet-osm-box');
    const osmCoords = document.getElementById('sheet-osm-coords');
    const isOsmStreet = Boolean(!isTrash && (c.isUserParsed || c.zoneType === 'street' || c.street));
    if (osmBox) osmBox.hidden = !isOsmStreet;
    if (osmCoords && isOsmStreet) {
      const coordStr = Number.isFinite(c.lat) && Number.isFinite(c.lng)
        ? `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`
        : '';
      osmCoords.textContent = `警戒半徑 ${c.alertRadius || 380}m${coordStr ? ` · OSM 座標 ${coordStr}` : ''}（僅標示新聞報導路段，非特定門牌）`;
    }

    const lockBox = document.getElementById('sheet-address-lock-box');
    if (lockBox) lockBox.hidden = !c.addressLocked;

    const shareBtn = document.getElementById('sheet-share-btn');
    if (shareBtn) shareBtn.hidden = isTrash;

    const tigersBtn = document.getElementById('sheet-tigers-btn');
    if (tigersBtn) {
      tigersBtn.hidden = !isTrash;
      tigersBtn.onclick = () => {
        const d = Number.isFinite(c.distanceMeters) ? c.distanceMeters : 120;
        this.trashBuzzer.playPhrasePreview(d);
        showToast('🐯 正在播放臺北市清潔箱《兩隻老虎》提示音！', 'success');
      };
    }

    const navBtn = document.getElementById('sheet-nav-btn');
    if (navBtn) {
      if (isTrash && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
        navBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}&travelmode=walking`;
        navBtn.hidden = false;
      } else {
        navBtn.hidden = true;
      }
    }

    const newsBtn = document.getElementById('sheet-news-btn');
    newsBtn.href = c.url || '#';
    newsBtn.hidden = !c.url || c.url === '#';
    const newsSpan = newsBtn.querySelector('span');
    if (newsSpan) newsSpan.textContent = isTrash ? '官方開放資料頁' : '閱讀原報導';

    const judgeBtn = document.getElementById('sheet-judgment-btn');
    if (c.hasLockedJudgment) {
      judgeBtn.hidden = false;
      judgeBtn.href = '#';
      judgeBtn.onclick = (e) => {
        e.preventDefault();
        this.closeCaseSheet();
        this.requireFeature('judgment', '🔒 司法院法院判決書與字號限【中高級訂閱制】解鎖');
      };
      document.getElementById('sheet-judgment-label').textContent = '🔒 法院判決書（中高級）';
    } else {
      judgeBtn.hidden = true;
      judgeBtn.onclick = null;
    }

    this.updateSheetBookmarkIcon();

    document.getElementById('case-sheet-backdrop').hidden = false;
    const sheet = document.getElementById('case-sheet');
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    window.lucide?.createIcons();
  }

  closeCaseSheet() {
    document.getElementById('case-sheet-backdrop').hidden = true;
    const sheet = document.getElementById('case-sheet');
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
  }

  toggleBookmark(c) {
    if (this.savedIds.has(c.id)) {
      this.savedIds.delete(c.id);
      showToast('已從我的收藏移除');
    } else {
      this.savedIds.add(c.id);
      this.savedExtraMap.set(c.id, c);
      showToast('已加入「我的收藏」', 'success');
    }
    persistSavedIds(this.savedIds);
    this.updateSavedBadges();
    if (this.state.activeTab === 'more') this.renderSavedList();
  }

  updateSheetBookmarkIcon() {
    const btn = document.getElementById('sheet-bookmark-btn');
    if (!btn || !this.state.selectedCase) return;
    btn.classList.toggle('saved', this.savedIds.has(this.state.selectedCase.id));
  }

  updateSavedBadges() {
    const n = this.savedIds.size;
    const railBadge = document.getElementById('rail-saved-count');
    const bottomBadge = document.getElementById('bottom-saved-badge');
    const listBadge = document.getElementById('saved-list-count');

    if (railBadge) {
      railBadge.textContent = n;
      railBadge.hidden = n === 0;
    }
    if (bottomBadge) {
      bottomBadge.textContent = n;
      bottomBadge.hidden = n === 0;
    }
    if (listBadge) listBadge.textContent = `${n} 筆`;
  }

  renderSavedList() {
    const container = document.getElementById('saved-cases-list');
    if (!container) return;
    const allTw = this.getAllTaiwanCases();
    const items = [...this.savedIds]
      .map((id) => allTw.find((c) => c.id === id) || this.savedExtraMap.get(id))
      .filter(Boolean);

    if (items.length === 0) {
      container.innerHTML =
        '<div class="empty-state">尚未收藏任何案件。點擊地圖泡泡或檔案卡片上的書籤即可加入個人追蹤清單。</div>';
      return;
    }

    container.innerHTML = items
      .map((c) => {
        const meta = getCategoryMeta(c.category);
        return `
          <button class="dossier-item" data-saved-id="${escapeHtml(c.id)}">
            <div class="dossier-item-top">
              <span class="cat-badge ${meta.cls}">${escapeHtml(c.category)}</span>
              <span class="mono muted-sm">${escapeHtml(c.date)}</span>
            </div>
            <div class="dossier-item-title">${escapeHtml(c.title)}</div>
            <div class="dossier-item-meta">
              <span>📍 ${escapeHtml(c.county)}${escapeHtml(c.district)}</span>
              <span>·</span>
              <span>${escapeHtml(c.source)}</span>
            </div>
          </button>
        `;
      })
      .join('');

    container.querySelectorAll('.dossier-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = items.find((x) => x.id === btn.dataset.savedId);
        if (target) this.openCaseSheet(target);
      });
    });
  }

  updateLastSyncUI() {
    const label = document.getElementById('last-sync-label');
    const badge = document.getElementById('cache-status-badge');
    const totalCount = this.getAllTaiwanCases().length;
    if (canAccess('basic_db', this.tier)) {
      if (label) label.textContent = `初級閱覽（已載入 ${totalCount} 筆縣市＋區摘要；即時 RSS 同步限中高級訂閱制）`;
      if (badge) badge.textContent = `初級 ${totalCount} 筆`;
    } else {
      if (label) label.textContent = `免費使用（僅含您以 OSM 解析之 ${this.userStreetCases.length} 筆新聞路段）`;
      if (badge) badge.textContent = `免費 OSM`;
    }
  }

  setupPWA() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      const desc = document.getElementById('pwa-install-desc');
      if (desc) desc.textContent = '此裝置支援一鍵安裝！點擊立即將「臺灣凶宅搜查檔案」加入主畫面';
    });

    document.getElementById('btn-more-install-pwa')?.addEventListener('click', async () => {
      if (this.deferredInstallPrompt) {
        this.deferredInstallPrompt.prompt();
        await this.deferredInstallPrompt.userChoice;
        this.deferredInstallPrompt = null;
      } else {
        showToast('iOS 請點瀏覽器「分享 → 加入主畫面」；Android 請點選單「安裝應用程式」');
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new UnluckyHouseApp();
});
