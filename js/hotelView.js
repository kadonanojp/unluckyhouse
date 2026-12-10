import { HOTEL_REGIONS } from './data/hotelCases.js';
import { escapeHtml, fetchViaCorsProxy, formatIsoDate, getCategoryMeta, showToast } from './utils.js';

export class HotelRadarController {
  constructor(onOpenDossier) {
    this.onOpenDossier = onOpenDossier;
    this.country = 'TW';
    this.lang = 'zh';
    this.category = 'ALL';
    this.map = null;
    this.markersLayer = null;
    this.extraCasesByCountry = { TW: [], JP: [], KR: [], HKMO: [], TH: [] };
    this.bindEvents();
  }

  bindEvents() {
    document.querySelectorAll('#hotel-country-tabs .country-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.country = btn.dataset.country;
        this.lang = 'zh';
        this.category = 'ALL';
        document
          .querySelectorAll('#hotel-country-tabs .country-tab')
          .forEach((b) => b.classList.toggle('active', b === btn));
        this.renderAll(true);
      });
    });

    document.getElementById('btn-sync-hotel')?.addEventListener('click', () => this.syncCountryNews());
  }

  ensureMap() {
    const L = window.L;
    if (!L) return;
    if (!this.map) {
      const cfg = HOTEL_REGIONS[this.country];
      this.map = L.map('hotel-leaflet-map', {
        center: cfg.defaultView[0],
        zoom: cfg.defaultView[1],
        zoomControl: false
      });

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; World Dark Gray Canvas',
          maxZoom: 16
        }
      ).addTo(this.map);

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 16,
          opacity: 0.78
        }
      ).addTo(this.map);

      L.control.zoom({ position: 'topright' }).addTo(this.map);
      this.markersLayer = L.layerGroup().addTo(this.map);
      this.renderAll(true);
    } else {
      setTimeout(() => this.map.invalidateSize(), 80);
    }
  }

  getCountryCases() {
    const base = HOTEL_REGIONS[this.country].cases;
    const extras = this.extraCasesByCountry[this.country] || [];
    const seen = new Set();
    return [...extras, ...base].filter((c) => {
      const key = c.titleZh || c.titleEn || c.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  getLocalizedField(item, fieldPrefix) {
    const map = { zh: 'Zh', ja: 'Ja', ko: 'Ko', en: 'En' };
    const suffix = map[this.lang] || 'Zh';
    return item[`${fieldPrefix}${suffix}`] || item[`${fieldPrefix}Zh`] || item[`${fieldPrefix}En`] || '';
  }

  renderAll(flyDefault = false) {
    const cfg = HOTEL_REGIONS[this.country];
    document.getElementById('hotel-panel-title').textContent = cfg.name;
    document.getElementById('hotel-panel-sub').textContent = cfg.subtitle;

    // Language switcher
    const langWrap = document.getElementById('hotel-lang-switcher');
    langWrap.innerHTML = cfg.langs
      .map(
        (l) =>
          `<button class="lang-btn ${l.code === this.lang ? 'active' : ''}" data-lang="${l.code}">${l.label}</button>`
      )
      .join('');
    langWrap.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lang = btn.dataset.lang;
        this.renderAll(false);
      });
    });

    // Region fly-to chips
    const regionWrap = document.getElementById('hotel-region-chips');
    regionWrap.innerHTML = cfg.regionViews
      .map(
        (rv, i) =>
          `<button class="chip ${i === 0 ? 'active' : ''}" data-rv="${rv.id}">${rv.label}</button>`
      )
      .join('');
    regionWrap.querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        regionWrap.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = cfg.regionViews.find((r) => r.id === btn.dataset.rv);
        if (target && this.map) {
          this.map.flyTo(target.center, target.zoom, { duration: 0.7 });
        }
      });
    });

    // Category chips
    const catWrap = document.getElementById('hotel-cat-chips');
    catWrap.innerHTML = cfg.categories
      .map(
        (cat) =>
          `<button class="chip ${cat === this.category ? 'active' : ''}" data-hcat="${cat}">${
            cat === 'ALL' ? '全部類型' : cat
          }</button>`
      )
      .join('');
    catWrap.querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.category = btn.dataset.hcat;
        this.renderAll(false);
      });
    });

    // Filter cases
    const cases = this.getCountryCases().filter(
      (c) => this.category === 'ALL' || c.category === this.category
    );
    document.getElementById('hotel-count-pill').textContent = `${cases.length} 筆`;

    // Update map view & markers
    if (this.map && this.markersLayer) {
      if (flyDefault) {
        this.map.setView(cfg.defaultView[0], cfg.defaultView[1]);
      }
      this.markersLayer.clearLayers();
      const L = window.L;
      cases.forEach((c) => {
        const title = this.getLocalizedField(c, 'title');
        const city = this.getLocalizedField(c, 'city');
        const area = this.getLocalizedField(c, 'area');
        const color = c.severity === '高' ? '#ef4444' : cfg.accent;

        const marker = L.circleMarker([c.lat, c.lng], {
          radius: c.severity === '高' ? 10 : 8,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.85
        });

        marker.on('click', () => this.openNormalizedDossier(c));
        marker.bindTooltip(`${city}${area}｜${title.slice(0, 22)}…`, { direction: 'top' });
        marker.addTo(this.markersLayer);
      });
    }

    // Render list
    const listEl = document.getElementById('hotel-cards-list');
    if (cases.length === 0) {
      listEl.innerHTML = '<div class="empty-state">目前篩選條件下無旅宿事故案件</div>';
      return;
    }

    listEl.innerHTML = cases
      .map((c) => {
        const title = this.getLocalizedField(c, 'title');
        const city = this.getLocalizedField(c, 'city');
        const area = this.getLocalizedField(c, 'area');
        const date = formatIsoDate(c.publishedAt);
        const meta = getCategoryMeta(c.category);
        return `
          <button class="dossier-item" data-hotel-id="${escapeHtml(c.id)}">
            <div class="dossier-item-top">
              <span class="cat-badge ${meta.cls}">${escapeHtml(c.category)}</span>
              <span class="mono muted-sm">${escapeHtml(date)}</span>
            </div>
            <div class="dossier-item-title">${escapeHtml(title)}</div>
            <div class="dossier-item-meta">
              <span>📍 ${escapeHtml(city)} ${escapeHtml(area)}</span>
              <span>·</span>
              <span>${escapeHtml(c.sourceName)}</span>
            </div>
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.dossier-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = cases.find((x) => x.id === btn.dataset.hotelId);
        if (!found) return;
        if (this.map) {
          this.map.flyTo([found.lat, found.lng], Math.max(this.map.getZoom(), 11), { duration: 0.65 });
        }
        this.openNormalizedDossier(found);
      });
    });
  }

  openNormalizedDossier(c) {
    const normalized = {
      id: c.id,
      date: formatIsoDate(c.publishedAt),
      county: this.getLocalizedField(c, 'city'),
      district: this.getLocalizedField(c, 'area'),
      category: c.category,
      title: this.getLocalizedField(c, 'title'),
      summary: this.getLocalizedField(c, 'summary'),
      source: c.sourceName,
      url: c.url,
      lat: c.lat,
      lng: c.lng,
      severity: c.severity === '高' ? 4 : 2
    };
    this.onOpenDossier?.(normalized);
  }

  async syncCountryNews() {
    const btn = document.getElementById('btn-sync-hotel');
    const cfg = HOTEL_REGIONS[this.country];
    btn?.classList.add('syncing');
    showToast(`正在同步 ${cfg.code} 旅宿即時新聞…`);

    try {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cfg.rssQuery)}${cfg.rssParams}`;
      const xmlText = await fetchViaCorsProxy(rssUrl);
      const parser = new DOMParser();
      const doc = parser.parseFromString(xmlText, 'text/xml');
      const items = [...doc.querySelectorAll('item')].slice(0, 8);
      const [baseLat, baseLng] = cfg.defaultView[0];

      const fresh = items.map((item, idx) => {
        const rawTitle = item.querySelector('title')?.textContent?.trim() || '';
        const title = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim();
        const link = item.querySelector('link')?.textContent?.trim() || '';
        const pub = item.querySelector('pubDate')?.textContent?.trim() || new Date().toISOString();
        const src = item.querySelector('source')?.textContent?.trim() || 'Google 新聞';
        return {
          id: `live-${cfg.code}-${idx}-${Date.now().toString(36)}`,
          titleZh: title,
          titleEn: title,
          cityZh: cfg.regionViews[0].label,
          areaZh: '即時新聞',
          lat: baseLat + (Math.random() - 0.5) * 1.4,
          lng: baseLng + (Math.random() - 0.5) * 1.4,
          category: cfg.categories[1] || '火災',
          severity: '中',
          publishedAt: new Date(pub).toISOString(),
          sourceName: `${src} (即時同步)`,
          url: link,
          summaryZh: `即時同步自 Google 新聞（${src}），點擊原報導查看詳情。`
        };
      });

      this.extraCasesByCountry[this.country] = fresh;
      this.renderAll(false);
      showToast(`已同步 ${fresh.length} 筆 ${cfg.code} 旅宿最新新聞`, 'success');
    } catch {
      showToast('目前無法連線外部代理，顯示內建旅宿檔案', 'error');
    } finally {
      btn?.classList.remove('syncing');
    }
  }
}
