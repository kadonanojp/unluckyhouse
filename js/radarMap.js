import { REGION_ZOOM_CENTERS } from './data/taiwanCases.js';
import { getCategoryMeta } from './utils.js';

const TAIWAN_TOPO_URL = 'https://cdn.jsdelivr.net/npm/taiwan-atlas@1/counties-10t.json';

// Clean fallback outline of Taiwan if CDN is unavailable
const FALLBACK_TAIWAN_GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { COUNTYNAME: '臺灣本島' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [121.55, 25.28], [121.98, 25.01], [121.85, 24.55], [121.65, 24.05],
          [121.45, 23.42], [121.18, 22.75], [120.88, 22.02], [120.72, 21.92],
          [120.52, 22.38], [120.22, 22.65], [120.08, 23.15], [120.14, 23.68],
          [120.38, 24.18], [120.78, 24.65], [121.15, 25.08], [121.55, 25.28]
        ]]
      }
    }
  ]
};

export class TaiwanRadarMap {
  constructor(containerEl, onSelectCase) {
    this.container = containerEl;
    this.onSelectCase = onSelectCase;
    this.svg = null;
    this.mapGroup = null;
    this.bubbleGroup = null;
    this.projection = null;
    this.path = null;
    this.zoom = null;
    this.geoData = null;
    this.cases = [];
    this.selectedId = null;
    this.width = 600;
    this.height = 680;
    this.currentRegion = 'all';
    this.ready = false;
  }

  async init() {
    this.measure();
    const d3 = window.d3;
    const topojson = window.topojson;
    if (!d3) return;

    this.svg = d3
      .select(this.container)
      .append('svg')
      .attr('class', 'taiwan-radar-svg');

    // Subtle radar sweep rings backdrop
    const defs = this.svg.append('defs');
    const glow = defs.append('filter').attr('id', 'bubble-glow');
    glow.append('feGaussianBlur').attr('stdDeviation', '2.5').attr('result', 'blur');
    const merge = glow.append('feMerge');
    merge.append('feMergeNode').attr('in', 'blur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

    this.bgGroup = this.svg.append('g').attr('class', 'radar-backdrop');
    this.mapGroup = this.svg.append('g').attr('class', 'map-viewport');
    this.countiesLayer = this.mapGroup.append('g').attr('class', 'counties-layer');
    this.bubbleGroup = this.mapGroup.append('g').attr('class', 'bubbles-layer');

    this.zoom = d3
      .zoom()
      .scaleExtent([0.85, 8])
      .on('zoom', (event) => {
        this.mapGroup.attr('transform', event.transform);
        // Keep bubbles readable across zoom levels
        const k = event.transform.k;
        this.bubbleGroup.selectAll('.bubble-node').attr('transform', function () {
          const base = d3.select(this).attr('data-xy');
          return `translate(${base}) scale(${1 / Math.pow(k, 0.52)})`;
        });
      });

    this.svg.call(this.zoom);

    try {
      const res = await fetch(TAIWAN_TOPO_URL);
      if (!res.ok) throw new Error('TopoJSON fetch failed');
      const topo = await res.json();
      const objKey = Object.keys(topo.objects)[0];
      this.geoData = topojson.feature(topo, topo.objects[objKey]);
    } catch {
      this.geoData = FALLBACK_TAIWAN_GEO;
    }

    const loader = document.getElementById('map-loading');
    if (loader) loader.remove();

    this.ready = true;
    this.setupProjection();
    this.renderBackdropRings();
    this.renderCounties();
    this.renderBubbles(this.cases, this.selectedId);

    window.addEventListener('resize', () => this.handleResize());
  }

  measure() {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(rect.width || window.innerWidth, 320);
    this.height = Math.max(rect.height || window.innerHeight - 130, 360);
  }

  setupProjection() {
    const d3 = window.d3;
    const isMobile = window.innerWidth < 960;
    const topPad = isMobile ? 112 : 108;
    const bottomPad = isMobile ? 210 : 48;
    const sidePad = isMobile ? 20 : 44;

    this.projection = d3.geoMercator().center([120.95, 23.75]);
    this.path = d3.geoPath().projection(this.projection);

    // Fit specifically to Taiwan main island + Penghu bounding box so outlying islands don't shrink Taiwan
    const taiwanFrame = {
      type: 'Feature',
      geometry: {
        type: 'MultiPoint',
        coordinates: [
          [119.45, 21.88],
          [122.08, 25.32]
        ]
      }
    };
    this.projection.fitExtent(
      [
        [sidePad, topPad],
        [this.width - sidePad, this.height - bottomPad]
      ],
      taiwanFrame
    );
  }

  renderBackdropRings() {
    const cx = this.width / 2;
    const cy = this.height / 2;
    this.bgGroup.selectAll('*').remove();
    [110, 200, 290, 390].forEach((r) => {
      this.bgGroup
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', r)
        .attr('fill', 'none')
        .attr('stroke', 'rgba(96, 165, 250, 0.08)')
        .attr('stroke-dasharray', r === 200 ? '5 6' : null);
    });
  }

  renderCounties() {
    if (!this.geoData) return;
    this.countiesLayer
      .selectAll('path')
      .data(this.geoData.features)
      .join('path')
      .attr('class', 'taiwan-county')
      .attr('d', this.path)
      .append('title')
      .text((d) => d.properties?.COUNTYNAME || '');
  }

  renderBubbles(cases, selectedId = null) {
    this.cases = cases || [];
    this.selectedId = selectedId;
    if (!this.ready || !this.projection) return;

    const d3 = window.d3;
    const currentTransform = d3.zoomTransform(this.svg.node());
    const invScale = 1 / Math.pow(currentTransform.k || 1, 0.52);

    // Sort so smaller bubbles render above larger ones for easier clicking
    const sorted = [...this.cases].sort((a, b) => (b.severity || 2) - (a.severity || 2));

    this.bubbleGroup.selectAll('*').remove();

    const nodes = this.bubbleGroup
      .selectAll('.bubble-node')
      .data(sorted, (d) => d.id)
      .join('g')
      .attr('class', 'bubble-node')
      .attr('data-xy', (d) => {
        const pt = this.projection([d.lng, d.lat]);
        return pt ? `${pt[0].toFixed(1)},${pt[1].toFixed(1)}` : '0,0';
      })
      .attr('transform', (d) => {
        const pt = this.projection([d.lng, d.lat]);
        if (!pt) return 'translate(-999,-999)';
        return `translate(${pt[0].toFixed(1)},${pt[1].toFixed(1)}) scale(${invScale})`;
      });

    // Dashed amber street-zone halo for news District+Street alerts
    nodes
      .filter((d) => d.zoneType === 'street' || Boolean(d.street))
      .append('circle')
      .attr('class', 'bubble-street-ring')
      .attr('r', (d) => this.getRadius(d) + 6)
      .attr('fill', 'rgba(245, 158, 11, 0.14)')
      .attr('stroke', '#fbbf24')
      .attr('stroke-width', 1.4)
      .attr('stroke-dasharray', '3 3')
      .style('pointer-events', 'none');

    // Pulsing outer ring for severe cases (severity >= 4) or selected
    nodes
      .filter((d) => (d.severity || 2) >= 4 || d.id === selectedId)
      .append('circle')
      .attr('class', 'bubble-pulse')
      .attr('r', (d) => this.getRadius(d) + 3)
      .attr('stroke', (d) => getCategoryMeta(d.category).color);

    // Main clickable bubble
    nodes
      .append('circle')
      .attr('class', (d) => `case-bubble ${d.id === selectedId ? 'selected' : ''}`)
      .attr('r', (d) => this.getRadius(d))
      .attr('fill', (d) => getCategoryMeta(d.category).color)
      .attr('fill-opacity', (d) => (d.category === '命案／陳屍' ? 0.92 : 0.8))
      .attr('stroke', (d) => getCategoryMeta(d.category).stroke)
      .attr('stroke-width', (d) => (d.category === '命案／陳屍' ? 2.4 : 1.5))
      .attr('filter', (d) => ((d.severity || 2) >= 4 ? 'url(#bubble-glow)' : null))
      .on('click', (event, d) => {
        event.stopPropagation();
        this.selectedId = d.id;
        this.updateSelectionHighlight();
        this.onSelectCase?.(d);
      })
      .append('title')
      .text((d) => `[${d.date}] ${d.county}${d.district}${d.street ? d.street : ''}｜${d.title}`);
  }

  getRadius(d) {
    const sev = d.severity || 2;
    return 5.5 + sev * 2.4;
  }

  updateSelectionHighlight() {
    if (!this.bubbleGroup) return;
    this.bubbleGroup
      .selectAll('.case-bubble')
      .classed('selected', (d) => d.id === this.selectedId);
  }

  focusCase(c) {
    if (!this.ready || !this.projection || !c) return;
    this.selectedId = c.id;
    this.updateSelectionHighlight();
    const d3 = window.d3;
    const pt = this.projection([c.lng, c.lat]);
    if (!pt) return;
    const scale = 3.2;
    const tx = this.width / 2 - pt[0] * scale;
    const ty = this.height * 0.44 - pt[1] * scale;
    this.svg
      .transition()
      .duration(520)
      .call(this.zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }

  zoomToRegion(regionKey) {
    if (!this.ready || !this.projection) return;
    this.currentRegion = regionKey;
    const d3 = window.d3;
    const cfg = REGION_ZOOM_CENTERS[regionKey] || REGION_ZOOM_CENTERS.all;
    if (regionKey === 'all' || cfg.scale === 1) {
      this.svg.transition().duration(480).call(this.zoom.transform, d3.zoomIdentity);
      return;
    }
    const pt = this.projection(cfg.coords);
    if (!pt) return;
    const tx = this.width / 2 - pt[0] * cfg.scale;
    const ty = this.height * 0.48 - pt[1] * cfg.scale;
    this.svg
      .transition()
      .duration(520)
      .call(this.zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(cfg.scale));
  }

  zoomBy(factor) {
    if (!this.ready) return;
    this.svg.transition().duration(260).call(this.zoom.scaleBy, factor);
  }

  resetZoom() {
    this.zoomToRegion('all');
  }

  handleResize() {
    if (!this.ready) return;
    this.measure();
    this.setupProjection();
    this.renderBackdropRings();
    this.renderCounties();
    if (this.svg && this.zoom && window.d3) {
      this.svg.call(this.zoom.transform, window.d3.zoomIdentity);
    }
    this.renderBubbles(this.cases, this.selectedId);
  }
}
