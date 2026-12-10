/**
 * TacticalRadarScope
 * 60fps Canvas 2D circular proximity radar with rotating sweep beam,
 * expanding sonar ping rings synced with audio beeps, compass heading rotation,
 * and glowing locked-target crosshair.
 */
export class TacticalRadarScope {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sweepAngle = 0; // radians
    this.rangeMeters = 1500;
    this.headingDeg = 0;
    this.accentRgb = '56, 189, 248';
    this.targets = []; // [{ id, distance, bearing, title, isLocked, severity }]
    this.pulses = []; // expanding sonar rings triggered on each beep
    this.running = true;
    this.active = false;
    this.lastTs = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());
    requestAnimationFrame((ts) => this.loop(ts));
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(rect.width, 260);
    this.height = Math.max(rect.height, 240);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setState({ rangeMeters, headingDeg, accentRgb, targets, active }) {
    if (rangeMeters !== undefined) this.rangeMeters = rangeMeters;
    if (headingDeg !== undefined) this.headingDeg = headingDeg;
    if (accentRgb !== undefined) this.accentRgb = accentRgb;
    if (targets !== undefined) this.targets = targets;
    if (active !== undefined) this.active = active;
  }

  triggerSonarPulse(intensity = 0.6) {
    this.pulses.push({ progress: 0, intensity });
    if (this.pulses.length > 6) this.pulses.shift();
  }

  loop(ts) {
    if (!this.running) return;
    const dt = this.lastTs ? Math.min((ts - this.lastTs) / 1000, 0.1) : 0.016;
    this.lastTs = ts;

    // Faster sweep when active / closer threat
    const speed = this.active ? 1.85 : 0.65;
    this.sweepAngle = (this.sweepAngle + dt * speed) % (Math.PI * 2);

    this.pulses.forEach((p) => {
      p.progress += dt * 1.45;
    });
    this.pulses = this.pulses.filter((p) => p.progress < 1);

    this.draw();
    requestAnimationFrame((t) => this.loop(t));
  }

  draw() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const cx = W / 2;
    const cy = H / 2 - 14;
    const R = Math.min(W, H) * 0.365;

    ctx.clearRect(0, 0, W, H);

    // 1. Subtle radial glow background
    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, R * 1.15);
    bg.addColorStop(0, `rgba(${this.accentRgb}, 0.11)`);
    bg.addColorStop(0.65, `rgba(${this.accentRgb}, 0.03)`);
    bg.addColorStop(1, 'rgba(4, 9, 19, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // 2. Concentric distance rings (25%, 50%, 75%, 100%)
    const ringFracs = [0.25, 0.5, 0.75, 1];
    ringFracs.forEach((f, idx) => {
      const r = R * f;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        idx === 3 ? `rgba(${this.accentRgb}, 0.48)` : `rgba(${this.accentRgb}, 0.2)`;
      ctx.lineWidth = idx === 3 ? 1.5 : 1;
      ctx.setLineDash(idx === 1 ? [4, 5] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      // Distance ring label
      const distVal = Math.round(this.rangeMeters * f);
      const label = distVal >= 1000 ? `${(distVal / 1000).toFixed(1)}k` : `${distVal}m`;
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(${this.accentRgb}, 0.68)`;
      ctx.fillText(label, cx + 4, cy - r + 11);
    });

    // 3. Crosshair axes & cardinal markers (rotated by -headingDeg)
    const rotRad = (-this.headingDeg * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad);

    ctx.strokeStyle = `rgba(${this.accentRgb}, 0.16)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-R, 0);
    ctx.lineTo(R, 0);
    ctx.moveTo(0, -R);
    ctx.lineTo(0, R);
    ctx.stroke();

    const cardinals = [
      { label: 'N', x: 0, y: -R - 10, color: '#ef4444' },
      { label: 'E', x: R + 10, y: 4, color: '#94a3b8' },
      { label: 'S', x: 0, y: R + 15, color: '#94a3b8' },
      { label: 'W', x: -R - 12, y: 4, color: '#94a3b8' }
    ];
    ctx.font = '800 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    cardinals.forEach((c) => {
      ctx.fillStyle = c.color;
      ctx.fillText(c.label, c.x, c.y);
    });
    ctx.textAlign = 'left';
    ctx.restore();

    // 4. Rotating Radar Sweep Cone
    const sweepSpan = 0.62;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.sweepAngle - Math.PI / 2);

    const coneSteps = 18;
    for (let i = 0; i < coneSteps; i++) {
      const a0 = -sweepSpan * ((i + 1) / coneSteps);
      const a1 = -sweepSpan * (i / coneSteps);
      const alpha = (1 - i / coneSteps) * (this.active ? 0.24 : 0.1);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = `rgba(${this.accentRgb}, ${alpha.toFixed(3)})`;
      ctx.fill();
    }

    // Leading edge beam line
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(R, 0);
    ctx.strokeStyle = `rgba(${this.accentRgb}, ${this.active ? 0.9 : 0.45})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 5. Audio-synced Expanding Sonar Rings
    this.pulses.forEach((p) => {
      const r = 8 + p.progress * R;
      const alpha = (1 - p.progress) * (0.45 + p.intensity * 0.45);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${this.accentRgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    });

    // 6. Plot Target Blips
    this.targets.forEach((t) => {
      if (t.distance > this.rangeMeters && !t.isLocked) return;

      const clampedDist = Math.min(t.distance, this.rangeMeters);
      const frac = clampedDist / this.rangeMeters;
      const relBearingRad = ((t.bearing - this.headingDeg - 90) * Math.PI) / 180;
      const bx = cx + Math.cos(relBearingRad) * (R * frac);
      const by = cy + Math.sin(relBearingRad) * (R * frac);

      const isEdge = t.distance > this.rangeMeters;
      const isStreet = t.zoneType === 'street';
      const isTrash = t.zoneType === 'trash';
      const blipColor = t.isLocked
        ? `rgb(${this.accentRgb})`
        : isTrash
        ? t.hotspot
          ? '#34d399'
          : '#10b981'
        : isStreet
        ? '#f59e0b'
        : '#f87171';

      // Street-zone dashed caution radius ring on radar canvas
      if (isStreet && !isEdge) {
        const zonePx = Math.max(12, Math.min(R * 0.45, ((t.alertRadius || 380) / this.rangeMeters) * R));
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, zonePx, 0, Math.PI * 2);
        ctx.fillStyle = t.isLocked ? `rgba(${this.accentRgb}, 0.10)` : 'rgba(245, 158, 11, 0.08)';
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = t.isLocked ? `rgba(${this.accentRgb}, 0.65)` : 'rgba(245, 158, 11, 0.48)';
        ctx.lineWidth = t.isLocked ? 1.5 : 1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Outer halo
      ctx.beginPath();
      ctx.arc(bx, by, t.isLocked ? 12 : 7, 0, Math.PI * 2);
      ctx.fillStyle = t.isLocked
        ? `rgba(${this.accentRgb}, 0.25)`
        : isTrash
        ? 'rgba(16, 185, 129, 0.26)'
        : isStreet
        ? 'rgba(245, 158, 11, 0.22)'
        : 'rgba(239, 68, 68, 0.22)';
      ctx.fill();

      // Core dot
      ctx.beginPath();
      ctx.arc(bx, by, t.isLocked ? 5.5 : isTrash && t.hotspot ? 4.4 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = isEdge ? '#fbbf24' : isTrash && t.hotspot ? '#fde047' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = blipColor;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Locked target tactical bracket & line to center
      if (t.isLocked) {
        ctx.save();
        ctx.strokeStyle = `rgba(${this.accentRgb}, 0.5)`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);

        // Corner brackets around locked blip
        const s = 12;
        ctx.strokeStyle = `rgb(${this.accentRgb})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx - s, by - s + 5);
        ctx.lineTo(bx - s, by - s);
        ctx.lineTo(bx - s + 5, by - s);
        ctx.moveTo(bx + s - 5, by - s);
        ctx.lineTo(bx + s, by - s);
        ctx.lineTo(bx + s, by - s + 5);
        ctx.moveTo(bx + s, by + s - 5);
        ctx.lineTo(bx + s, by + s);
        ctx.lineTo(bx + s - 5, by + s);
        ctx.moveTo(bx - s + 5, by + s);
        ctx.lineTo(bx - s, by + s);
        ctx.lineTo(bx - s, by + s - 5);
        ctx.stroke();
        ctx.restore();
      }
    });

    // 7. Center User Marker (You)
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${this.accentRgb}, 0.28)`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = `rgb(${this.accentRgb})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
