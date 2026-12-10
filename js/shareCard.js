import { getCategoryMeta, showToast } from './utils.js';

export class ShareCardStudio {
  constructor() {
    this.modal = document.getElementById('share-modal');
    this.canvas = document.getElementById('share-canvas');
    this.caseSelect = document.getElementById('share-case-select');
    this.captionEl = document.getElementById('share-caption-textarea');
    this.ratio = '1:1';
    this.cases = [];
    this.currentCase = null;
    this.bindEvents();
  }

  bindEvents() {
    document.getElementById('share-modal-close')?.addEventListener('click', () => this.close());
    this.modal?.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });

    document.querySelectorAll('.ratio-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.ratio-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.ratio = btn.dataset.ratio;
        this.renderCard();
      });
    });

    this.caseSelect?.addEventListener('change', () => {
      const found = this.cases.find((c) => c.id === this.caseSelect.value);
      if (found) {
        this.currentCase = found;
        this.updateCaption();
        this.renderCard();
      }
    });

    document.getElementById('btn-copy-caption')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.captionEl.value);
        showToast('已複製社群貼文文案！', 'success');
      } catch {
        this.captionEl.select();
        document.execCommand('copy');
        showToast('已複製貼文文案！', 'success');
      }
    });

    document.getElementById('btn-download-png')?.addEventListener('click', () => {
      if (!this.canvas || !this.currentCase) return;
      const link = document.createElement('a');
      const safeName = `${this.currentCase.date}_${this.currentCase.county}_偵查圖卡.png`;
      link.download = safeName;
      link.href = this.canvas.toDataURL('image/png');
      link.click();
      showToast('PNG 偵查圖卡已開始下載', 'success');
    });
  }

  open(allCases, selectedCase = null) {
    this.cases = allCases || [];
    this.currentCase = selectedCase || this.cases[0];
    if (!this.currentCase) return;

    this.caseSelect.innerHTML = this.cases
      .map(
        (c) =>
          `<option value="${c.id}" ${c.id === this.currentCase.id ? 'selected' : ''}>[${c.date}] ${c.county}｜${c.title.slice(0, 26)}</option>`
      )
      .join('');

    this.modal.hidden = false;
    this.updateCaption();
    this.renderCard();
  }

  close() {
    this.modal.hidden = true;
  }

  updateCaption() {
    const c = this.currentCase;
    if (!c) return;
    const judgmentLine = c.judgmentLabel ? `\n⚖️ 司法紀錄：${c.judgmentLabel}` : '';
    this.captionEl.value = `【臺灣凶宅搜查檔案｜50年案件紀錄】\n📍 地點：${c.county}${c.district}\n📅 日期：${c.date}（${c.category}）${judgmentLine}\n\n${c.title}\n${c.summary}\n\n📰 來源：${c.source}\n#臺灣凶宅搜查檔案 #台灣事故屋 #居住安全 #凶宅資料庫 #${c.county.replace(/[市縣]/g, '')}`;
  }

  renderCard() {
    const c = this.currentCase;
    if (!c || !this.canvas) return;

    const isSquare = this.ratio === '1:1';
    const W = isSquare ? 1080 : 1280;
    const H = isSquare ? 1080 : 720;
    this.canvas.width = W;
    this.canvas.height = H;

    const ctx = this.canvas.getContext('2d');
    const meta = getCategoryMeta(c.category);

    // 1. Deep Navy Background Gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#07162e');
    bgGrad.addColorStop(0.55, '#0b1e3d');
    bgGrad.addColorStop(1, '#040c1a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Investigative Grid Pattern
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 3. Decorative Radar Rings on Top-Right
    const rx = W - 120;
    const ry = 130;
    [90, 170, 260].forEach((r) => {
      ctx.beginPath();
      ctx.arc(rx, ry, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // 4. Crimson Top Accent Strip & Outer Border
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, W, 14);
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 36, W - 56, H - 64);

    // 5. Header Brand Bar
    const padX = 72;
    let curY = isSquare ? 112 : 96;

    ctx.fillStyle = '#dc2626';
    this.roundRect(ctx, padX, curY - 34, 48, 48, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(padX + 24, curY - 10, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 30px "Noto Sans TC", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('臺灣凶宅搜查檔案', padX + 66, curY - 10);

    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillStyle = '#93c5fd';
    ctx.fillText('50-YEAR ARCHIVE DOSSIER · 1977–2026', padX + 66, curY + 18);

    // 6. Category + Date + Location Pill Row
    curY += isSquare ? 88 : 66;
    ctx.font = '800 22px "Noto Sans TC", sans-serif';
    const catText = `● ${c.category}`;
    const catW = ctx.measureText(catText).width + 36;
    ctx.fillStyle = meta.color === '#ffffff' ? '#dc2626' : meta.color;
    this.roundRect(ctx, padX, curY - 30, catW, 44, 22);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(catText, padX + 18, curY);

    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${c.date}  ｜  ${c.county} ${c.district}`, padX + catW + 24, curY);

    if (c.judgmentLabel) {
      curY += 54;
      ctx.font = '800 20px "Noto Sans TC", sans-serif';
      const jText = `⚖️ 司法判決紀錄：${c.judgmentLabel}`;
      const jW = ctx.measureText(jText).width + 32;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      this.roundRect(ctx, padX, curY - 28, jW, 40, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fcd34d';
      ctx.fillText(jText, padX + 16, curY - 1);
    }

    // 7. Headline (Wrapped)
    curY += isSquare ? 88 : 64;
    ctx.fillStyle = '#ffffff';
    const titleSize = isSquare ? 50 : 42;
    ctx.font = `900 ${titleSize}px "Noto Sans TC", sans-serif`;
    curY = this.drawWrappedText(ctx, c.title, padX, curY, W - padX * 2, titleSize * 1.38, 3);

    // 8. Red Divider Line
    curY += 20;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(padX, curY, 120, 5);

    // 9. Summary Card Box
    curY += 36;
    const summarySize = isSquare ? 28 : 24;
    ctx.font = `500 ${summarySize}px "Noto Sans TC", sans-serif`;
    ctx.fillStyle = '#cbd5e1';
    this.drawWrappedText(ctx, c.summary, padX, curY, W - padX * 2, summarySize * 1.55, isSquare ? 5 : 3);

    // 10. Footer Bar
    const footY = H - 76;
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, footY - 34);
    ctx.lineTo(W - padX, footY - 34);
    ctx.stroke();

    ctx.font = '600 20px "Noto Sans TC", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`資料來源：${c.source}`, padX, footY);

    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillStyle = '#f87171';
    const brandTag = 'FB / YT @unluckyhouse666';
    const tagW = ctx.measureText(brandTag).width;
    ctx.fillText(brandTag, W - padX - tagW, footY);
  }

  drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    let line = '';
    let lines = 0;
    for (let i = 0; i < text.length; i++) {
      const test = line + text[i];
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines++;
        if (lines === maxLines) {
          ctx.fillText(line.slice(0, -1) + '…', x, y);
          return y + lineHeight;
        }
        ctx.fillText(line, x, y);
        line = text[i];
        y += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
    }
    return y;
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
