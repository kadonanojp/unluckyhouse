import { YT_CONFIG, YT_CURATED_VIDEOS, YT_FEATURED_EPISODES } from './data/ytVideos.js';
import { escapeHtml, showToast } from './utils.js';

export class YtExhibitionController {
  constructor() {
    this.videos = [...YT_CURATED_VIDEOS];
    this.activeCat = 'ALL';
    this.searchQuery = '';
    this.modal = document.getElementById('yt-modal');
    this.iframe = document.getElementById('yt-iframe');
    this.bindEvents();
    this.renderFeatured();
    this.renderGrid();
  }

  bindEvents() {
    document.querySelectorAll('#yt-cat-chips .chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#yt-cat-chips .chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeCat = btn.dataset.ytcat;
        this.renderGrid();
      });
    });

    document.getElementById('yt-search')?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.renderGrid();
    });

    document.getElementById('yt-modal-close')?.addEventListener('click', () => this.closeModal());
    this.modal?.addEventListener('click', (e) => {
      if (e.target === this.modal) this.closeModal();
    });

    document.getElementById('btn-sync-yt')?.addEventListener('click', () => this.syncYouTubeRss());
  }

  thumbUrl(id) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
  }

  renderFeatured() {
    const strip = document.getElementById('yt-featured-strip');
    if (!strip) return;
    strip.innerHTML = YT_FEATURED_EPISODES.map(
      (ep) => `
      <article class="yt-featured-card" role="button" tabindex="0" data-yt-id="${escapeHtml(ep.id)}">
        <div class="yt-thumb-box">
          <img src="${this.thumbUrl(ep.id)}" alt="${escapeHtml(ep.title)}" loading="lazy" />
          <div class="yt-play-overlay">
            <div class="yt-play-circle"><i data-lucide="play"></i></div>
          </div>
          <span class="yt-cat-pill">${escapeHtml(ep.category)}</span>
          <span class="yt-duration-badge">${escapeHtml(ep.duration)}</span>
        </div>
        <div class="yt-card-body">
          <div class="yt-card-title">${escapeHtml(ep.title)}</div>
          <div class="yt-card-summary">${escapeHtml(ep.summary)}</div>
          <div class="yt-card-meta">
            <span>${escapeHtml(ep.channel)}</span>
            <span class="mono">${escapeHtml(ep.date)}</span>
          </div>
        </div>
      </article>
    `
    ).join('');

    strip.querySelectorAll('.yt-featured-card').forEach((card) => {
      const open = () => {
        const ep = YT_FEATURED_EPISODES.find((x) => x.id === card.dataset.ytId);
        if (ep) this.openModal(ep);
      };
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  }

  renderGrid() {
    const grid = document.getElementById('yt-video-grid');
    if (!grid) return;

    const filtered = this.videos.filter((v) => {
      if (this.activeCat !== 'ALL' && v.catCode !== this.activeCat) return false;
      if (this.searchQuery) {
        const hay = `${v.title} ${v.channel} ${v.catName} ${v.summary}`.toLowerCase();
        if (!hay.includes(this.searchQuery)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = '<div class="empty-state">找不到符合條件的影片館藏</div>';
      return;
    }

    grid.innerHTML = filtered
      .map(
        (v) => `
      <article class="yt-video-card" role="button" tabindex="0" data-yt-id="${escapeHtml(v.id)}">
        <div class="yt-thumb-box">
          <img src="${this.thumbUrl(v.id)}" alt="${escapeHtml(v.title)}" loading="lazy" />
          <div class="yt-play-overlay">
            <div class="yt-play-circle"><i data-lucide="play"></i></div>
          </div>
          <span class="yt-cat-pill">${escapeHtml(v.catCode)}. ${escapeHtml(v.catName)}</span>
          <span class="yt-duration-badge">${escapeHtml(v.duration)}</span>
        </div>
        <div class="yt-card-body">
          <div class="yt-card-title">${escapeHtml(v.title)}</div>
          <div class="yt-card-summary">${escapeHtml(v.summary)}</div>
          <div class="yt-card-meta">
            <span>${escapeHtml(v.channel)}</span>
            <span class="mono">${escapeHtml(v.date)}</span>
          </div>
        </div>
      </article>
    `
      )
      .join('');

    grid.querySelectorAll('.yt-video-card').forEach((card) => {
      const open = () => {
        const vid = this.videos.find((x) => x.id === card.dataset.ytId);
        if (vid) this.openModal(vid);
      };
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });

    window.lucide?.createIcons();
  }

  openModal(video) {
    document.getElementById('yt-modal-cat').textContent = video.catName || video.category || '專題';
    document.getElementById('yt-modal-title').textContent = video.title;
    document.getElementById('yt-modal-summary').textContent = video.summary || '';
    document.getElementById('yt-modal-meta').textContent = `${video.channel} · ${video.date}`;
    document.getElementById('yt-external-link').href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    this.iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0`;
    this.modal.hidden = false;
  }

  closeModal() {
    this.modal.hidden = true;
    this.iframe.src = '';
  }

  async syncYouTubeRss() {
    showToast('正在同步 @unluckyhouse666 最新影片…');
    try {
      const res = await fetch(YT_CONFIG.rssToJsonEndpoint);
      if (!res.ok) throw new Error('RSS sync failed');
      const data = await res.json();
      if (!data.items || !data.items.length) throw new Error('No items');

      let added = 0;
      const existingIds = new Set(this.videos.map((v) => v.id));
      data.items.forEach((item) => {
        const match = (item.link || '').match(/v=([a-zA-Z0-9_-]{11})/);
        const id = match ? match[1] : null;
        if (!id || existingIds.has(id)) return;
        existingIds.add(id);
        this.videos.unshift({
          id,
          title: item.title,
          channel: '臺灣凶宅搜查檔案',
          date: (item.pubDate || '').slice(0, 10),
          catCode: 'A',
          catName: '最新同步',
          duration: '最新上架',
          summary: '透過官方頻道 YouTube RSS 即時同步之最新影片。'
        });
        added++;
      });

      this.renderGrid();
      showToast(added > 0 ? `已新增 ${added} 支最新頻道影片！` : '目前已是最新頻道影片清單', 'success');
    } catch {
      showToast('無法連線 YouTube RSS，目前顯示內建 50 支精選館藏', 'error');
    }
  }
}
