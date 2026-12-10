import {
  canAccess,
  getCurrentTier,
  getRequiredTierForFeature,
  sanitizeCaseForTier,
  setCurrentTier,
  TIER_DEFINITIONS
} from './accessControl.js';
import { ProximityAudioEngine } from './audioEngine.js';
import { ALL_RADAR_CASES } from './casesData.js';
import { TacticalRadarScope } from './radarScope.js';
import { geocodeTaiwanStreet, parseTaiwanNewsLocation } from './streetParser.js';

const USER_STREET_STORAGE_KEY = 'uh_proximity_user_street_alerts_v1';

const THREAT_RGB = {
  safe: '56, 189, 248',
  trash: '16, 185, 129',
  caution: '245, 158, 11',
  warn: '249, 115, 22',
  danger: '239, 68, 68',
  critical: '255, 34, 71'
};

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calcBearingDeg(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function bearingToCompass(deg) {
  const dirs = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  return dirs[Math.round(deg / 45) % 8];
}

function offsetLatLng(lat, lng, distMeters, bearingDeg) {
  const R = 6371000;
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distMeters * Math.cos(rad)) / R;
  const dLng = (distMeters * Math.sin(rad)) / (R * Math.cos((lat * Math.PI) / 180));
  return {
    lat: lat + (dLat * 180) / Math.PI,
    lng: lng + (dLng * 180) / Math.PI
  };
}

class ProximityRadarApp {
  constructor() {
    this.tier = getCurrentTier();
    // Default starting position near Taipei Zhongshan (classic landmark zone) until GPS locks
    this.userPos = { lat: 25.0522, lng: 121.5225, accuracy: 25 };
    this.headingDeg = 0;
    this.rangeMeters = 1500;
    this.regionScope = 'TW'; // 'TW' | 'STREET' | 'TRASH'
    this.customCases = this.loadUserStreetAlerts().map((c) => ({ ...c, isCustom: true, isUserParsed: true }));
    this.weeklyCases = [];
    this.trashBins = [];
    this.trashMeta = null;
    this.realtySummary = null;
    this.lastParsedNews = null;

    this.mode = 'standby'; // 'standby' | 'gps' | 'sim'
    this.watchId = null;
    this.lockedCaseId = null;

    // Simulator state
    this.simDistance = 950;
    this.simBearingFromTarget = 215; // user approaches from SW toward target
    this.simAutoWalk = true;
    this.simTimer = null;

    // Leaflet map
    this.map = null;
    this.userMarker = null;
    this.rangeCircle = null;
    this.caseMarkersLayer = null;
    this.walkTrail = null;
    this.trailPoints = [];

    // Audio Engine & Scope
    this.audio = new ProximityAudioEngine((profileData) => this.handleBeepPulse(profileData));
    this.scope = new TacticalRadarScope(document.getElementById('radar-canvas'));

    this.init();
  }

  init() {
    this.bindUI();
    this.bindTierUI();
    this.registerServiceWorker();
    this.updateTierUI();
    this.updateAll();
    this.loadWeeklyDatabase();
    this.loadTaipeiTrashBins();
    this.loadRealtySummary();
    window.lucide?.createIcons();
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
        const noteText = customNote ? `備註：${customNote}｜${notice}` : notice;
        return {
          id: `tpe-bin-${idx + 1}`,
          region: 'TW',
          title: `🗑️ ${district}・${address}`,
          date: updatedAt,
          county: '臺北市',
          district,
          address,
          location: `臺北市${district} ${address}`,
          category: isHot ? '景點商圈清潔箱' : '行人專用清潔箱',
          unit: unit || '臺北市政府環境保護局',
          hotspot: isHot,
          summary: `設置單位：${unit || '臺北市政府環境保護局'}｜${noteText}（資料來源：臺北市資料大平臺・靠近時將播放《兩隻老虎》提示音）。`,
          source: '臺北市資料大平臺（環保局）',
          url: sourceUrl,
          lat: Number(lat),
          lng: Number(lng),
          severity: isHot ? 3 : 2,
          zoneType: 'trash',
          isTrashBin: true,
          addressLocked: false
        };
      });
      this.updateAll();
    } catch {
      // Optional open data layer
    }
  }

  async loadRealtySummary() {
    try {
      const res = await fetch('./data/realty_summary.json');
      if (!res.ok) return;
      const data = await res.json();
      this.realtySummary = data;
      const t = data.totals || {};
      const kpiEl = document.getElementById('tier-realty-kpis');
      const noteEl = document.getElementById('tier-realty-note');
      if (kpiEl) {
        kpiEl.innerHTML = `
          <div class="rkpi"><strong class="mono">${t.incidents || 759}</strong><span>事件總筆數</span></div>
          <div class="rkpi"><strong class="mono">${t.counties || 21} / ${t.districts || 209}</strong><span>縣市 / 行政區</span></div>
          <div class="rkpi"><strong class="mono">${t.addressVerified || 574}</strong><span>藍字查核地址</span></div>
          <div class="rkpi"><strong class="mono">${t.foreclosure || 57}</strong><span>法拍屋標記</span></div>
          <div class="rkpi"><strong class="mono">${t.attachments || 114} / ${t.relations || 24}</strong><span>附件 / 同址關聯</span></div>
        `;
      }
      if (noteEl && Array.isArray(data.topCounties)) {
        const topText = data.topCounties.slice(0, 5).map((c) => `${c.name} ${c.count}筆`).join('、');
        noteEl.textContent = `資料區間：${data.dateRange || '2024–2025'}｜主要縣市：${topText}。為落實分級保護，履歷明細不於公開靜態端下發。`;
      }
    } catch {
      // keep static fallback numbers
    }
  }

  requireFeature(feature, msg) {
    if (canAccess(feature, this.tier)) return true;
    const req = getRequiredTierForFeature(feature);
    const def = TIER_DEFINITIONS[req];
    this.toast(msg || `🔒 此功能限【${def.shortLabel}】解鎖，目前尚未對外開放`);
    this.openTierModal(req);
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

  applyTier(nextTier) {
    this.tier = setCurrentTier(nextTier);
    this.lockedCaseId = null;
    this.updateTierUI();
    this.updateAll();
    this.toast(`已切換為【${TIER_DEFINITIONS[this.tier].shortLabel}】模式`);
  }

  updateTierUI() {
    const isBasic = this.tier === 'basic';
    const def = TIER_DEFINITIONS[this.tier];
    const topBtn = document.getElementById('btn-open-tier-modal');
    const topLbl = document.getElementById('topbar-tier-label');
    if (topLbl) topLbl.textContent = def.shortLabel;
    if (topBtn) topBtn.classList.toggle('tier-is-basic', isBasic);

    const banner = document.getElementById('free-radar-banner');
    const bannerText = document.getElementById('free-radar-banner-text');
    const basicBtn = document.getElementById('btn-banner-basic');
    if (banner) banner.classList.toggle('mode-basic', isBasic);
    if (bannerText) {
      bannerText.innerHTML = isBasic
        ? '<strong>初級閱覽（訂閱者開放）</strong>：已開放台灣 50 年縣市＋行政區摘要；精確地址、法院判決書與 759 筆履歷已鎖定。'
        : '<strong>免費使用模式</strong>：僅開放「新聞區＋街解析與 OpenStreetMap 定位」；內建資料庫已依分級鎖定。';
    }
    if (basicBtn) basicBtn.textContent = isBasic ? '切換回免費模式' : '🔓 進入初級閱覽';

    const modalCurrent = document.getElementById('tier-modal-current-name');
    if (modalCurrent) modalCurrent.textContent = def.title;

    document.querySelectorAll('#tier-cards-grid .tier-card').forEach((card) => {
      card.classList.toggle('tier-active', card.dataset.tierCard === this.tier);
    });
  }

  bindTierUI() {
    document.getElementById('btn-open-tier-modal')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('btn-banner-tier')?.addEventListener('click', () => this.openTierModal());
    document.getElementById('btn-close-tier-modal')?.addEventListener('click', () => this.closeTierModal());
    document.getElementById('tier-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'tier-modal') this.closeTierModal();
    });
    document.getElementById('btn-banner-osm')?.addEventListener('click', () => {
      document.getElementById('btn-open-news-parser')?.click();
    });
    document.getElementById('btn-banner-basic')?.addEventListener('click', () => {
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
    document.getElementById('btn-detail-unlock-tier')?.addEventListener('click', () => {
      document.getElementById('detail-backdrop').hidden = true;
      document.getElementById('detail-sheet').hidden = true;
      this.openTierModal('pro');
    });
  }

  loadUserStreetAlerts() {
    try {
      const raw = localStorage.getItem(USER_STREET_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  saveUserStreetAlerts() {
    try {
      localStorage.setItem(USER_STREET_STORAGE_KEY, JSON.stringify(this.customCases.slice(0, 60)));
    } catch {
      // ignore quota
    }
  }

  async loadWeeklyDatabase() {
    try {
      const res = await fetch('./data/weekly_cases.json');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.cases)) {
        this.weeklyCases = data.cases;
        this.updateAll();
      }
    } catch {
      // Optional static dataset
    }
  }

  getActiveCases() {
    // Public Taipei City Open Data: Pedestrian Trash Bins are always open in Free & Basic modes
    if (this.regionScope === 'TRASH') {
      return this.trashBins;
    }

    // Free tier: ONLY user's own OSM-parsed news street alerts & custom test points
    if (!canAccess('basic_db', this.tier)) {
      return [...this.customCases];
    }

    // Basic tier: user's OSM items + county/district masked Taiwan core radar cases
    const twCore = [...this.weeklyCases, ...ALL_RADAR_CASES]
      .filter((c) => c.region === 'TW')
      .map((c) => sanitizeCaseForTier(c, this.tier));

    const merged = [...this.customCases, ...twCore];
    const seen = new Set();
    const deduped = merged.filter((c) => {
      const key = c.eventCode || `${c.id || ''}_${c.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (this.regionScope === 'STREET') {
      return deduped.filter((c) => c.isCustom || c.isUserParsed || c.zoneType === 'street' || Boolean(c.street));
    }
    return deduped;
  }

  getRankedCases() {
    const list = this.getActiveCases().map((c) => {
      const distance = haversineMeters(this.userPos.lat, this.userPos.lng, c.lat, c.lng);
      const bearing = calcBearingDeg(this.userPos.lat, this.userPos.lng, c.lat, c.lng);
      return { ...c, distance, bearing };
    });
    list.sort((a, b) => a.distance - b.distance);
    return list;
  }

  bindUI() {
    // Scope / Map view switcher
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        document.querySelectorAll('.mode-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', String(b === btn));
        });
        document.getElementById('scope-pane').classList.toggle('active', view === 'scope');
        document.getElementById('map-pane').classList.toggle('active', view === 'map');
        if (view === 'map') {
          this.ensureMap();
        } else {
          setTimeout(() => this.scope.resize(), 40);
        }
      });
    });

    // Range pills
    document.querySelectorAll('#range-pills .range-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.rangeMeters = Number(btn.dataset.range);
        document.querySelectorAll('#range-pills .range-pill').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('hud-range-label').textContent =
          this.rangeMeters >= 1000 ? `${this.rangeMeters / 1000} km` : `${this.rangeMeters} m`;
        this.updateAll();
      });
    });

    // Region filter chips (with tier gating)
    document.querySelectorAll('#region-filter-row .filter-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scope = btn.dataset.scope;
        if (scope === 'REALTY') {
          this.requireFeature('realty_db', '🔒 759 筆全國不動產履歷明細限【中高級訂閱制】解鎖');
          return;
        }
        if (scope === 'ALL') {
          this.requireFeature('hotel_db', '🔒 日韓港澳泰海外旅宿事故檔案限【中高級訂閱制】解鎖');
          return;
        }
        this.regionScope = scope;
        this.lockedCaseId = null;
        document
          .querySelectorAll('#region-filter-row .filter-chip')
          .forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('btn-topbar-trash')?.classList.toggle('active', scope === 'TRASH');
        this.updateAll();
        if (scope === 'TRASH') {
          this.toast(`🗑️ 已切換「臺北市行人專用清潔箱雷達」（${this.trashBins.length} 處・《兩隻老虎》近距加速提示音）`);
        }
      });
    });

    document.getElementById('btn-topbar-trash')?.addEventListener('click', () => {
      const targetBtn =
        this.regionScope === 'TRASH'
          ? document.getElementById('filter-chip-tw')
          : document.getElementById('filter-chip-trash');
      targetBtn?.click();
    });

    // Primary GPS toggle
    document.getElementById('btn-toggle-gps')?.addEventListener('click', () => {
      if (this.mode === 'gps') {
        this.stopAllModes();
      } else {
        this.startLiveGps();
      }
    });

    // Primary Walk Simulator toggle
    document.getElementById('btn-toggle-sim')?.addEventListener('click', () => {
      if (this.mode === 'sim') {
        this.stopAllModes();
      } else {
        this.startWalkSimulator();
      }
    });

    // Mute toggle
    document.getElementById('btn-toggle-mute')?.addEventListener('click', () => {
      const nextMuted = !this.audio.muted;
      this.audio.setMuted(nextMuted);
      const btn = document.getElementById('btn-toggle-mute');
      btn.classList.toggle('muted', nextMuted);
      btn.innerHTML = `<i data-lucide="${nextMuted ? 'volume-x' : 'volume-2'}"></i>`;
      window.lucide?.createIcons();
      this.toast(nextMuted ? '已靜音（保留視覺與震動警示）' : '已開啟蜂鳴警示音效');
    });

    // Simulator controls
    const simSlider = document.getElementById('sim-distance-slider');
    simSlider?.addEventListener('input', (e) => {
      this.simDistance = Number(e.target.value);
      this.simAutoWalk = false;
      this.syncSimAutoWalkBtn();
      this.applySimulatorPosition();
    });

    document.getElementById('btn-sim-autowalk')?.addEventListener('click', () => {
      this.simAutoWalk = !this.simAutoWalk;
      if (this.simAutoWalk && this.simDistance <= 20) this.simDistance = 1100;
      this.syncSimAutoWalkBtn();
    });

    document.getElementById('btn-sim-reset')?.addEventListener('click', () => {
      this.simDistance = 1200;
      simSlider.value = '1200';
      this.applySimulatorPosition();
    });

    document.querySelectorAll('.sim-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.simDistance = Number(btn.dataset.dist);
        simSlider.value = String(this.simDistance);
        this.simAutoWalk = false;
        this.syncSimAutoWalkBtn();
        this.applySimulatorPosition();
        this.audio.unlock();
      });
    });

    // Live Google News RSS Sync (locked -> Pro tier)
    document.getElementById('btn-sync-live-news')?.addEventListener('click', () => {
      this.requireFeature('live_news_rss', '🔒 即時同步 Google 新聞限【中高級訂閱制】解鎖');
    });

    // Drop custom nearby test case (240m Northeast of current user position)
    document.getElementById('btn-drop-nearby-test')?.addEventListener('click', () => {
      const pos = offsetLatLng(this.userPos.lat, this.userPos.lng, 240, 25);
      const custom = {
        id: `custom-${Date.now().toString(36)}`,
        region: 'TW',
        title: `自訂測試案點（距目前位置東北方約 240m）`,
        date: new Date().toISOString().slice(0, 10),
        location: '目前位置附近測試點',
        street: '附近試測路段',
        category: '自訂試測點',
        summary: '此點位建立於你目前定位座標約 240 公尺處，可用於實際走出戶外步行測試 GPS 距離縮短時的急促警示蜂鳴。',
        source: '本地測試標記',
        url: '#',
        lat: pos.lat,
        lng: pos.lng,
        severity: 4,
        zoneType: 'street',
        alertRadius: 350,
        isCustom: true
      };
      this.customCases.unshift(custom);
      this.saveUserStreetAlerts();
      this.lockedCaseId = custom.id;
      this.updateAll();
      this.toast('已在你附近 240m 建立測試路段警戒並鎖定追蹤！');
    });

    // News Paste Parser Sheet
    const parserBackdrop = document.getElementById('parser-backdrop');
    const parserSheet = document.getElementById('news-parser-sheet');
    const newsTextarea = document.getElementById('news-paste-input');
    const newsUrlInput = document.getElementById('news-url-input');

    const updateParserPreview = () => {
      const parsed = parseTaiwanNewsLocation(newsTextarea.value);
      this.lastParsedNews = parsed;
      if (!parsed) {
        document.getElementById('pv-region').textContent = '尚未輸入';
        document.getElementById('pv-street').textContent = '等待解析…';
        document.getElementById('pv-cat').textContent = '新聞路段警戒 · 380m';
        return;
      }
      document.getElementById('pv-region').textContent = `${parsed.county}${parsed.district || '（未指定區）'}`;
      document.getElementById('pv-street').textContent = parsed.street || '僅偵測到行政區（將以區中心 650m 警戒）';
      document.getElementById('pv-cat').textContent = `${parsed.category} · 警戒半徑 ${parsed.alertRadius}m`;
    };

    const openParser = () => {
      parserBackdrop.hidden = false;
      parserSheet.hidden = false;
      updateParserPreview();
      window.lucide?.createIcons();
    };
    const closeParser = () => {
      parserBackdrop.hidden = true;
      parserSheet.hidden = true;
    };

    document.getElementById('btn-open-news-parser')?.addEventListener('click', openParser);
    document.getElementById('btn-close-parser')?.addEventListener('click', closeParser);
    parserBackdrop?.addEventListener('click', closeParser);
    newsTextarea?.addEventListener('input', updateParserPreview);

    document.querySelectorAll('#news-sample-chips .sim-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        newsTextarea.value = btn.dataset.sample || '';
        updateParserPreview();
      });
    });

    const addParsedStreetAlert = async (startSim = false) => {
      const raw = newsTextarea.value.trim();
      const parsed = parseTaiwanNewsLocation(raw);
      if (!parsed) {
        this.toast('請先貼上包含「縣市／區／路或街」的新聞標題');
        return;
      }
      this.toast('正在透過 OpenStreetMap 定位該路段座標…');
      const geo = await geocodeTaiwanStreet(parsed);
      const newAlert = {
        id: `news-street-${Date.now().toString(36)}`,
        region: 'TW',
        title: raw.slice(0, 72),
        date: new Date().toISOString().slice(0, 10),
        county: geo.county,
        district: geo.district,
        street: geo.street,
        location: geo.locationLabel,
        category: geo.category,
        summary: `由新聞文字自動解析之【${geo.locationLabel}】區域路段警戒（定位來源：${geo.geocodeSource}）。本警戒僅代表新聞記載路段，非指特定門牌。`,
        source: '新聞路段自動解析',
        url: newsUrlInput.value.trim() || '#',
        lat: geo.lat,
        lng: geo.lng,
        severity: geo.severity,
        zoneType: 'street',
        alertRadius: geo.alertRadius,
        isCustom: true
      };
      this.customCases.unshift(newAlert);
      this.saveUserStreetAlerts();
      this.lockedCaseId = newAlert.id;
      closeParser();
      this.updateAll();
      this.toast(`✅ 已加入路段警戒：${geo.locationLabel}`);
      if (startSim) {
        this.startWalkSimulator(newAlert.id);
      }
    };

    document.getElementById('btn-add-street-alert')?.addEventListener('click', () => addParsedStreetAlert(false));
    document.getElementById('btn-add-and-walk')?.addEventListener('click', () => addParsedStreetAlert(true));

    // CSV sync settings button (locked -> Enterprise tier)
    document.getElementById('btn-sync-csv')?.addEventListener('click', () => {
      this.requireFeature('csv_sync', '🔒 每週一 CSV 自動化同步排程限【高級訂閱制（不動產業者及金融鑑價機構）】解鎖');
    });

    // Map recenter
    document.getElementById('btn-recenter-map')?.addEventListener('click', () => {
      if (this.map) this.map.flyTo([this.userPos.lat, this.userPos.lng], 15, { duration: 0.6 });
    });

    // Settings sheet
    const openSettings = () => {
      document.getElementById('settings-backdrop').hidden = false;
      document.getElementById('settings-sheet').hidden = false;
    };
    const closeSettings = () => {
      document.getElementById('settings-backdrop').hidden = true;
      document.getElementById('settings-sheet').hidden = true;
    };
    document.getElementById('btn-audio-settings')?.addEventListener('click', openSettings);
    document.getElementById('btn-close-settings')?.addEventListener('click', closeSettings);
    document.getElementById('settings-backdrop')?.addEventListener('click', closeSettings);

    // Sound profile selection
    document.querySelectorAll('#sound-profile-grid .profile-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document
          .querySelectorAll('#sound-profile-grid .profile-btn')
          .forEach((b) => b.classList.toggle('active', b === btn));
        this.audio.setProfile(btn.dataset.profile);
        this.audio.unlock();
        if (btn.dataset.profile !== 'silent') {
          this.audio.emitPulse(this.audio.computeProfile(120));
        }
      });
    });

    // Volume & Alert Radius sliders
    document.getElementById('volume-slider')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      document.getElementById('volume-value').textContent = `${pct}%`;
      this.audio.setVolume(pct / 100);
    });

    document.getElementById('alert-radius-slider')?.addEventListener('input', (e) => {
      const m = Number(e.target.value);
      document.getElementById('alert-radius-value').textContent = `${m} m`;
      this.audio.setAlertRadius(m);
      this.updateAll();
    });

    document.getElementById('toggle-vibrate')?.addEventListener('change', (e) => {
      this.audio.setVibrate(e.target.checked);
    });

    document.getElementById('btn-test-beep')?.addEventListener('click', () => {
      this.toast('正在播放「遠距 → 零距離」《給愛麗絲》音樂盒加速示範…');
      this.audio.playEscalationPreview();
    });

    document.getElementById('btn-test-tigers')?.addEventListener('click', () => {
      this.toast('正在播放臺北市清潔箱「遠距 → 近距」《兩隻老虎》加速示範…');
      this.audio.playTwoTigersPreview();
    });

    document.getElementById('btn-enable-compass')?.addEventListener('click', () => this.enableCompass());

    // Detail sheet close
    const closeDetail = () => {
      document.getElementById('detail-backdrop').hidden = true;
      document.getElementById('detail-sheet').hidden = true;
    };
    document.getElementById('btn-close-detail')?.addEventListener('click', closeDetail);
    document.getElementById('detail-backdrop')?.addEventListener('click', closeDetail);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSettings();
        closeDetail();
        closeParser();
        this.closeTierModal();
      }
    });
  }

  startLiveGps() {
    this.stopAllModes(true);
    this.audio.unlock();

    if (!navigator.geolocation) {
      this.toast('此瀏覽器不支援 GPS 定位，自動切換至「模擬步行測試」');
      this.startWalkSimulator();
      return;
    }

    this.mode = 'gps';
    this.trailPoints = [];
    this.syncModeButtons();
    this.audio.start();
    document.getElementById('gps-status-text').textContent = 'ACQUIRING GPS · 搜尋衛星訊號中…';
    this.toast('已啟動真實 GPS 步行雷達與聲納警示！');

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        this.userPos = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 15)
        };
        if (typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)) {
          this.headingDeg = Math.round(pos.coords.heading);
        }
        this.trailPoints.push([this.userPos.lat, this.userPos.lng]);
        if (this.trailPoints.length > 120) this.trailPoints.shift();

        // In live GPS mode, auto-lock nearest case unless user dropped a custom nearby test point
        const ranked = this.getRankedCases();
        if (ranked[0] && !this.customCases.some((c) => c.id === this.lockedCaseId)) {
          this.lockedCaseId = ranked[0].id;
        }

        document.getElementById('gps-status-text').textContent = `GPS LIVE · 精度 ±${this.userPos.accuracy}m`;
        this.updateAll();
      },
      (err) => {
        const msg =
          err.code === 1
            ? '定位權限被拒絕，可改用「模擬步行測試」體驗'
            : '無法取得 GPS 訊號（室內常見），已保留目前雷達位置';
        document.getElementById('gps-status-text').textContent = 'GPS 訊號受限 · 可切換模擬步行';
        this.toast(msg);
      },
      { enableHighAccuracy: true, maximumAge: 1500, timeout: 10000 }
    );
  }

  startWalkSimulator(targetCaseId = null) {
    const active = this.getActiveCases();
    if (active.length === 0) {
      this.toast('免費模式請先使用「解析新聞路段（OSM 定位）」或點「附近試測點」建立目標');
      document.getElementById('btn-open-news-parser')?.click();
      return;
    }
    this.stopAllModes(true);
    this.audio.unlock();
    if (targetCaseId) this.lockedCaseId = targetCaseId;

    this.mode = 'sim';
    this.simDistance = 1150;
    this.simAutoWalk = true;
    this.trailPoints = [];

    document.getElementById('sim-panel').hidden = false;
    document.getElementById('sim-distance-slider').value = String(this.simDistance);
    this.syncSimAutoWalkBtn();
    this.syncModeButtons();

    this.applySimulatorPosition();
    this.audio.start();
    const simTarget = this.getActiveCases().find((c) => c.id === this.lockedCaseId) || this.getActiveCases()[0];
    if (simTarget?.isTrashBin) {
      document.getElementById('gps-status-text').textContent = 'SIMULATOR ACTIVE · 模擬步行尋找清潔箱';
      this.toast('🗑️ 模擬步行開始：越靠近清潔箱，《兩隻老虎》曲調將越來越輕快急促！');
    } else {
      document.getElementById('gps-status-text').textContent = 'SIMULATOR ACTIVE · 模擬步行逼近中';
      this.toast('模擬步行開始：距離縮短時《給愛麗絲》將越來越急促！');
    }

    // Walk smoothly toward locked target (~28m every 350ms so user hears full ramp in ~14s)
    this.simTimer = setInterval(() => {
      if (!this.simAutoWalk || this.mode !== 'sim') return;
      const step = this.simDistance > 450 ? 28 : this.simDistance > 140 ? 14 : 6;
      this.simDistance = Math.max(15, this.simDistance - step);
      document.getElementById('sim-distance-slider').value = String(Math.round(this.simDistance));
      this.applySimulatorPosition();
      if (this.simDistance <= 15) {
        this.simAutoWalk = false;
        this.syncSimAutoWalkBtn();
        const curT = this.getActiveCases().find((c) => c.id === this.lockedCaseId);
        this.toast(curT?.isTrashBin ? '🗑️ 已抵達臺北市行人專用清潔箱（15m）！' : '⚠️ 已抵達案件零距離警戒範圍（15m）！');
      }
    }, 350);
  }

  applySimulatorPosition() {
    const all = this.getActiveCases();
    const target = all.find((c) => c.id === this.lockedCaseId) || all[0];
    if (!target) return;

    const pos = offsetLatLng(target.lat, target.lng, this.simDistance, this.simBearingFromTarget);
    this.userPos = { lat: pos.lat, lng: pos.lng, accuracy: 5 };
    this.headingDeg = (this.simBearingFromTarget + 180) % 360;
    this.trailPoints.push([pos.lat, pos.lng]);
    if (this.trailPoints.length > 80) this.trailPoints.shift();

    this.updateAll();
  }

  stopAllModes(silent = false) {
    if (this.watchId !== null) {
      navigator.geolocation?.clearWatch(this.watchId);
      this.watchId = null;
    }
    clearInterval(this.simTimer);
    this.simTimer = null;
    this.audio.stop();
    this.mode = 'standby';

    document.getElementById('sim-panel').hidden = true;
    document.body.dataset.threat = 'safe';
    document.getElementById('gps-status-text').textContent = 'STANDBY · 雷達待機中';
    document.getElementById('hud-freq-label').textContent = 'OFF';
    document.getElementById('beep-rate-label').textContent = '給愛麗絲待機';
    this.syncModeButtons();
    this.updateAll();
    if (!silent) this.toast('已停止定位雷達與警示音效');
  }

  syncModeButtons() {
    const gpsBtn = document.getElementById('btn-toggle-gps');
    const simBtn = document.getElementById('btn-toggle-sim');
    const dot = document.getElementById('power-status-dot');

    gpsBtn.classList.toggle('active', this.mode === 'gps');
    document.getElementById('btn-gps-label').textContent =
      this.mode === 'gps' ? '停止 GPS 雷達' : '啟動真實 GPS 雷達';

    simBtn.classList.toggle('active', this.mode === 'sim');
    document.getElementById('btn-sim-label').textContent =
      this.mode === 'sim' ? '停止模擬步行' : '模擬步行測試';

    dot.className = `status-dot ${this.mode === 'gps' ? 'live' : this.mode === 'sim' ? 'sim' : ''}`;
  }

  syncSimAutoWalkBtn() {
    const btn = document.getElementById('btn-sim-autowalk');
    if (!btn) return;
    btn.classList.toggle('active', this.simAutoWalk);
    btn.innerHTML = `<i data-lucide="${this.simAutoWalk ? 'pause' : 'play'}"></i><span>${
      this.simAutoWalk ? '暫停步行' : '自動逼近'
    }</span>`;
    window.lucide?.createIcons();
  }

  handleBeepPulse(profileData) {
    this.scope.triggerSonarPulse(profileData.intensity);

    if (profileData.noteName) {
      const hzEl = document.getElementById('hud-freq-label');
      if (hzEl) hzEl.textContent = `♪ ${profileData.noteName}`;
    }

    const meter = document.getElementById('beep-meter');
    const vignette = document.getElementById('danger-vignette');
    meter?.classList.add('pulse');
    if (profileData.level === 'danger' || profileData.level === 'critical') {
      vignette?.classList.add('flash');
    }
    setTimeout(() => {
      meter?.classList.remove('pulse');
      vignette?.classList.remove('flash');
    }, Math.min(120, Math.max(55, profileData.intervalMs * 0.55)));
  }

  updateAll() {
    const ranked = this.getRankedCases();
    let locked = ranked.find((c) => c.id === this.lockedCaseId) || ranked[0];
    if (locked) this.lockedCaseId = locked.id;

    // Update chip counts dynamically
    const twBaseCount = canAccess('basic_db', this.tier)
      ? [...this.customCases, ...this.weeklyCases.filter((c) => c.region === 'TW'), ...ALL_RADAR_CASES.filter((c) => c.region === 'TW')].length
      : this.customCases.length;
    const streetCount = (canAccess('basic_db', this.tier)
      ? [...this.customCases, ...this.weeklyCases.filter((c) => c.region === 'TW'), ...ALL_RADAR_CASES.filter((c) => c.region === 'TW')]
      : this.customCases
    ).filter((c) => c.isCustom || c.isUserParsed || c.zoneType === 'street' || Boolean(c.street)).length;
    const chipTw = document.getElementById('filter-chip-tw');
    const chipSt = document.getElementById('filter-chip-street');
    const chipTrash = document.getElementById('filter-chip-trash');
    if (chipTw) {
      chipTw.textContent = canAccess('basic_db', this.tier)
        ? `初級閱覽 (${twBaseCount})`
        : `免費 OSM (${twBaseCount})`;
    }
    if (chipSt) chipSt.textContent = `📰 路段警戒 (${streetCount})`;
    if (chipTrash) chipTrash.textContent = `🗑️ 台北清潔箱 (${this.trashBins.length || 751})`;

    if (!locked) {
      document.getElementById('locked-target-title').textContent = '尚未建立 OSM 新聞路段目標';
      document.getElementById('locked-target-meta').textContent =
        '免費模式請點右側「解析新聞路段」以 OpenStreetMap 定位，或點「進入初級閱覽」瀏覽縣市區摘要';
      document.getElementById('distance-value').textContent = '---';
      document.getElementById('distance-unit').textContent = 'm';
      document.getElementById('walk-eta').textContent = '步行約 -- 分';
    }

    // Update acoustic profile & HUD threat state
    const dist = locked ? locked.distance : Infinity;
    const isTrashTarget = Boolean(locked && locked.isTrashBin);
    const isStreetZone = Boolean(locked && !isTrashTarget && (locked.zoneType === 'street' || locked.street));
    const streetAlertRadius = locked?.alertRadius || 380;
    const inStreetZone = isStreetZone && dist <= streetAlertRadius;

    const acoustic = this.mode === 'standby'
      ? { level: isTrashTarget ? 'trash' : 'safe', badge: isTrashTarget ? '🗑️ 清潔箱雷達待機' : 'LV.0 雷達待機', shouldBeep: false, intervalMs: 2200, freq: 0, melody: isTrashTarget ? 'tigers' : this.audio.profile }
      : this.audio.updateDistance(dist, inStreetZone, isTrashTarget);

    // Street-Zone Warning Banner
    const szBanner = document.getElementById('street-zone-banner');
    if (szBanner) {
      if (this.mode !== 'standby' && inStreetZone && locked) {
        szBanner.hidden = false;
        document.getElementById('street-zone-title').textContent =
          `⚠️ 新聞報導路段警戒｜已進入【${locked.location}】警戒區（距中心 ${Math.round(dist)}m）`;
        document.getElementById('street-zone-sub').textContent =
          `${locked.date} · ${locked.category}（《給愛麗絲》音樂盒加速提醒中，僅標示報導路段非特定門牌）`;
      } else {
        szBanner.hidden = true;
      }
    }

    document.body.dataset.threat = acoustic.level;
    document.getElementById('threat-label').textContent = acoustic.badge;

    if (locked) {
      document.getElementById('locked-target-title').textContent = locked.title;
      document.getElementById('locked-target-meta').textContent =
        `${locked.location} · ${locked.category} · ${bearingToCompass(locked.bearing)}方 (${Math.round(locked.bearing)}°)`;

      const isKm = dist >= 1000;
      document.getElementById('distance-value').textContent = isKm
        ? (dist / 1000).toFixed(2)
        : Math.round(dist).toString();
      document.getElementById('distance-unit').textContent = isKm ? 'km' : 'm';

      const walkMins = Math.max(1, Math.round(dist / 75));
      document.getElementById('walk-eta').textContent =
        dist > 15000 ? `距 ${Math.round(dist / 1000)} km` : `步行約 ${walkMins} 分`;

      if (this.mode === 'standby') {
        document.getElementById('beep-rate-label').textContent = isTrashTarget ? '兩隻老虎待機' : '給愛麗絲待機';
        document.getElementById('hud-freq-label').textContent = 'OFF';
      } else if (!acoustic.shouldBeep) {
        document.getElementById('beep-rate-label').textContent = isTrashTarget ? '超出偵測圈' : '安全無聲';
        document.getElementById('hud-freq-label').textContent = 'SAFE';
      } else {
        const bps = (1000 / acoustic.intervalMs).toFixed(1);
        const effMelody = acoustic.melody || this.audio.getEffectiveProfile();
        document.getElementById('beep-rate-label').textContent =
          effMelody === 'tigers'
            ? `🐯 兩隻老虎 ${bps} 音/秒`
            : effMelody === 'elise'
            ? `♪ 給愛麗絲 ${bps} 音/秒`
            : `${bps} 次/秒`;
        if (effMelody !== 'elise' && effMelody !== 'tigers') {
          document.getElementById('hud-freq-label').textContent = `${acoustic.freq} Hz`;
        }
      }
    }

    document.getElementById('hud-heading-label').textContent =
      `${String(Math.round(this.headingDeg)).padStart(3, '0')}° ${bearingToCompass(this.headingDeg)}`;

    // Feed scope canvas
    this.scope.setState({
      rangeMeters: this.rangeMeters,
      headingDeg: this.headingDeg,
      accentRgb: THREAT_RGB[acoustic.level] || THREAT_RGB.safe,
      active: this.mode !== 'standby',
      targets: ranked.slice(0, 35).map((c) => ({
        id: c.id,
        distance: c.distance,
        bearing: c.bearing,
        title: c.title,
        isLocked: c.id === this.lockedCaseId,
        severity: c.severity,
        zoneType: c.zoneType || 'point',
        hotspot: Boolean(c.hotspot),
        alertRadius: c.alertRadius || 380
      }))
    });

    // Render nearby sorted list
    this.renderNearbyList(ranked.slice(0, 25));

    // Update Leaflet map if initialized
    if (this.map) this.updateMapLayers(ranked, acoustic);
  }

  renderNearbyList(items) {
    const container = document.getElementById('nearby-list');
    if (!container) return;

    if (items.length === 0) {
      container.innerHTML = `
        <div class="free-empty-box">
          <strong>🆓 免費使用模式：僅開放新聞區＋街解析與 OpenStreetMap 定位</strong>
          <p>內建事故與不動產履歷資料庫已鎖定。您可以直接免費貼上新聞標題以 OSM 定位警戒路段，或以訂閱者身分進入「初級閱覽」查看縣市＋行政區摘要。</p>
          <div class="free-empty-actions">
            <button class="frb-btn frb-osm" data-empty="osm">📰 貼上新聞解析＋OSM</button>
            <button class="frb-btn frb-basic" data-empty="basic">🔓 進入初級閱覽</button>
            <button class="frb-btn frb-info" data-empty="tier">📋 分級與訂閱說明</button>
          </div>
        </div>
      `;
      container.querySelector('[data-empty="osm"]')?.addEventListener('click', () => document.getElementById('btn-open-news-parser')?.click());
      container.querySelector('[data-empty="basic"]')?.addEventListener('click', () => this.applyTier('basic'));
      container.querySelector('[data-empty="tier"]')?.addEventListener('click', () => this.openTierModal());
      return;
    }

    container.innerHTML = items
      .map((c) => {
        const isLocked = c.id === this.lockedCaseId;
        const distStr = c.distance >= 1000 ? `${(c.distance / 1000).toFixed(2)} km` : `${Math.round(c.distance)} m`;
        const isClose = c.distance <= 500;
        const isStreet = c.zoneType === 'street' || Boolean(c.street);
        return `
          <div class="nearby-card ${isLocked ? 'locked' : ''}" role="button" tabindex="0" data-case-id="${escapeHtml(c.id)}">
            <div class="nc-main">
              <div class="nc-top">
                <span class="nc-cat ${c.isTrashBin ? 'trash' : c.isCustom ? 'custom' : ''}">${escapeHtml(c.category)}</span>
                ${c.isTrashBin ? `<span class="nc-cat hotspot">🐯 兩隻老虎提示音</span>` : ''}
                ${c.hotspot ? `<span class="nc-cat street">⭐ 景點商圈</span>` : ''}
                ${c.isCustom ? `<span class="nc-cat street">📰 OSM 免費解析</span>` : ''}
                ${c.addressLocked ? `<span class="nc-cat realty">初級・縣市區摘要</span>` : ''}
                ${c.hasLockedJudgment ? `<span class="nc-cat">🔒 判決（中高級）</span>` : ''}
                ${isLocked ? '<span class="nc-lock-tag mono">● 鎖定偵測中</span>' : ''}
              </div>
              <div class="nc-title">${escapeHtml(c.title)}</div>
              <div class="nc-meta">${escapeHtml(c.location)}${c.addressLocked ? '（地址🔒中高級）' : ''} · ${escapeHtml(c.date)}</div>
            </div>
            <div class="nc-dist-col">
              <span class="nc-dist mono ${isClose ? 'close' : ''}">${distStr}</span>
              <span class="nc-bearing mono">${bearingToCompass(c.bearing)} ${Math.round(c.bearing)}°</span>
              <button class="nc-info-btn" data-detail-id="${escapeHtml(c.id)}">詳情</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.nearby-card').forEach((card) => {
      const id = card.dataset.caseId;
      card.addEventListener('click', (e) => {
        const detailBtn = e.target.closest('.nc-info-btn');
        const found = items.find((x) => x.id === id);
        if (!found) return;
        if (detailBtn) {
          e.stopPropagation();
          this.openDetailSheet(found);
          return;
        }
        this.lockedCaseId = found.id;
        if (this.mode === 'sim') {
          this.applySimulatorPosition();
        } else {
          this.updateAll();
        }
        this.toast(`已鎖定追蹤：${found.location}`);
      });
    });
  }

  openDetailSheet(c) {
    document.getElementById('detail-badges').innerHTML = `
      <span class="nc-cat ${c.isTrashBin ? 'trash' : c.isCustom ? 'custom' : ''}">${escapeHtml(c.category)}</span>
      ${c.isTrashBin ? `<span class="nc-cat hotspot">🐯 兩隻老虎提示音</span>` : ''}
      ${c.hotspot ? `<span class="nc-cat street">⭐ 景點商圈 130 點</span>` : ''}
      ${c.isCustom ? `<span class="nc-cat street">📰 OSM 免費解析</span>` : ''}
      ${c.addressLocked ? `<span class="nc-cat realty">初級閱覽・縣市區摘要</span>` : ''}
      ${c.hasLockedJudgment ? `<span class="nc-cat">🔒 判決書（中高級）</span>` : ''}
    `;
    document.getElementById('detail-title').textContent = c.title;
    const distStr = c.distance >= 1000 ? `${(c.distance / 1000).toFixed(2)} km` : `${Math.round(c.distance)} m`;
    document.getElementById('detail-meta').textContent =
      `距離 ${distStr} (${bearingToCompass(c.bearing)}方) · ${c.location}${c.addressLocked ? '（詳細地址已鎖定）' : ''} · ${c.date}`;
    document.getElementById('detail-summary').textContent = c.summary;

    const lockBox = document.getElementById('detail-address-lock-box');
    if (lockBox) lockBox.hidden = !c.addressLocked;

    const navBtn = document.getElementById('btn-detail-nav');
    if (navBtn) {
      if (c.isTrashBin && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
        navBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}&travelmode=walking`;
        navBtn.hidden = false;
      } else {
        navBtn.hidden = true;
      }
    }

    const newsBtn = document.getElementById('btn-detail-news');
    newsBtn.href = c.url || '#';
    newsBtn.hidden = !c.url || c.url === '#';
    const newsSpan = newsBtn.querySelector('span');
    if (newsSpan) newsSpan.textContent = c.isTrashBin ? '官方開放資料頁' : '閱讀原始報導';

    const trackBtn = document.getElementById('btn-detail-track');
    trackBtn.onclick = () => {
      document.getElementById('detail-backdrop').hidden = true;
      document.getElementById('detail-sheet').hidden = true;
      this.startWalkSimulator(c.id);
    };

    document.getElementById('detail-backdrop').hidden = false;
    document.getElementById('detail-sheet').hidden = false;
  }

  ensureMap() {
    const L = window.L;
    if (!L) return;
    if (!this.map) {
      this.map = L.map('proximity-map', {
        center: [this.userPos.lat, this.userPos.lng],
        zoom: 14,
        zoomControl: false
      });

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        { attribution: 'Esri World Dark Gray', maxZoom: 18 }
      ).addTo(this.map);

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 18, opacity: 0.78 }
      ).addTo(this.map);

      this.caseMarkersLayer = L.layerGroup().addTo(this.map);
      this.walkTrail = L.polyline([], { color: '#38bdf8', weight: 3, dashArray: '6 6' }).addTo(this.map);
      this.rangeCircle = L.circle([this.userPos.lat, this.userPos.lng], {
        radius: this.audio.alertRadius,
        color: '#ef4444',
        weight: 1.5,
        fillColor: '#ef4444',
        fillOpacity: 0.08
      }).addTo(this.map);

      this.userMarker = L.circleMarker([this.userPos.lat, this.userPos.lng], {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: '#38bdf8',
        fillOpacity: 1
      }).addTo(this.map);

      this.updateAll();
    } else {
      setTimeout(() => this.map.invalidateSize(), 60);
    }
  }

  updateMapLayers(ranked, acoustic) {
    const L = window.L;
    if (!L || !this.map) return;

    const accentHex =
      acoustic.level === 'trash'
        ? '#10b981'
        : acoustic.level === 'critical' || acoustic.level === 'danger'
        ? '#ef4444'
        : acoustic.level === 'warn'
        ? '#f97316'
        : '#38bdf8';

    this.userMarker.setLatLng([this.userPos.lat, this.userPos.lng]);
    this.rangeCircle
      .setLatLng([this.userPos.lat, this.userPos.lng])
      .setRadius(this.audio.alertRadius)
      .setStyle({ color: accentHex, fillColor: accentHex });
    this.walkTrail.setLatLngs(this.trailPoints);

    this.caseMarkersLayer.clearLayers();
    const mapLimit = this.regionScope === 'TRASH' ? 80 : 35;
    ranked.slice(0, mapLimit).forEach((c) => {
      const isLocked = c.id === this.lockedCaseId;
      const isTrash = Boolean(c.isTrashBin);
      const isStreet = !isTrash && (c.zoneType === 'street' || Boolean(c.street));

      if (isStreet) {
        L.circle([c.lat, c.lng], {
          radius: c.alertRadius || 380,
          color: isLocked ? '#ef4444' : '#f59e0b',
          weight: isLocked ? 2 : 1.2,
          dashArray: '5 5',
          fillColor: isLocked ? '#ef4444' : '#f59e0b',
          fillOpacity: isLocked ? 0.14 : 0.07
        }).addTo(this.caseMarkersLayer);
      }

      const m = L.circleMarker([c.lat, c.lng], {
        radius: isLocked ? 9 : isTrash && c.hotspot ? 7 : 6,
        color: isTrash && c.hotspot ? '#fde047' : '#ffffff',
        weight: isLocked ? 2.5 : 1.5,
        fillColor: isTrash
          ? isLocked
            ? '#34d399'
            : '#10b981'
          : isLocked
          ? '#ef4444'
          : isStreet
          ? '#f59e0b'
          : '#f97316',
        fillOpacity: 0.92
      });
      m.on('click', () => this.openDetailSheet(c));
      m.bindTooltip(
        isTrash
          ? `🗑️ ${c.district}｜${c.address}${c.hotspot ? ' ⭐景點商圈' : ''}`
          : `${isStreet ? '📰 路段警戒｜' : ''}${c.location}｜${c.title.slice(0, 18)}…`
      );
      m.addTo(this.caseMarkersLayer);
    });

    if (this.mode === 'sim' || this.mode === 'gps') {
      this.map.panTo([this.userPos.lat, this.userPos.lng], { animate: true, duration: 0.35 });
    }
  }

  async enableCompass() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this.toast('未取得羅盤方向權限');
          return;
        }
      } catch {
        this.toast('此環境無法請求羅盤權限');
        return;
      }
    }
    window.addEventListener('deviceorientation', (e) => {
      const heading = e.webkitCompassHeading ?? (typeof e.alpha === 'number' ? 360 - e.alpha : null);
      if (heading !== null && !Number.isNaN(heading)) {
        this.headingDeg = Math.round(heading);
        this.updateAll();
      }
    });
    this.toast('已啟用手機羅盤方向同步');
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  toast(msg) {
    const box = document.getElementById('toast-box');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new ProximityRadarApp();
});
