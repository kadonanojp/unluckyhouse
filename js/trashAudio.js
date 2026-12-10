/**
 * TwoTigersBuzzer
 * Lightweight Web Audio API proximity melody synthesizer playing
 * 《兩隻老虎》(Two Tigers / Frère Jacques) for Taipei City Pedestrian Trash Bin Radar.
 */

const TWO_TIGERS_NOTES = [
  // 兩隻老虎
  { f: 523.25, d: 1 },
  { f: 587.33, d: 1 },
  { f: 659.25, d: 1 },
  { f: 523.25, d: 1 },
  // 兩隻老虎
  { f: 523.25, d: 1 },
  { f: 587.33, d: 1 },
  { f: 659.25, d: 1 },
  { f: 523.25, d: 1 },
  // 跑得快
  { f: 659.25, d: 1 },
  { f: 698.46, d: 1 },
  { f: 783.99, d: 2 },
  // 跑得快
  { f: 659.25, d: 1 },
  { f: 698.46, d: 1 },
  { f: 783.99, d: 2 },
  // 一隻沒有眼睛
  { f: 783.99, d: 0.55 },
  { f: 880.00, d: 0.55 },
  { f: 783.99, d: 0.55 },
  { f: 698.46, d: 0.55 },
  { f: 659.25, d: 1 },
  { f: 523.25, d: 1 },
  // 一隻沒有尾巴
  { f: 783.99, d: 0.55 },
  { f: 880.00, d: 0.55 },
  { f: 783.99, d: 0.55 },
  { f: 698.46, d: 0.55 },
  { f: 659.25, d: 1 },
  { f: 523.25, d: 1 },
  // 真奇怪
  { f: 523.25, d: 1 },
  { f: 392.00, d: 1 },
  { f: 523.25, d: 2 },
  // 真奇怪
  { f: 523.25, d: 1 },
  { f: 392.00, d: 1 },
  { f: 523.25, d: 2.2 }
];

export class TwoTigersBuzzer {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.playing = false;
    this.timerId = null;
    this.noteIndex = 0;
    this.distanceMeters = 180;
  }

  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.65;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  computeStepMs(dist) {
    if (!Number.isFinite(dist)) return 360;
    if (dist <= 40) return 120;
    if (dist <= 150) return Math.round(230 - ((150 - dist) / 110) * 95);
    if (dist <= 500) return Math.round(380 - ((500 - dist) / 350) * 145);
    return 480;
  }

  playNote(freq, durSec = 0.24) {
    if (!this.ctx || !this.master || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;

    const osc1 = this.ctx.createOscillator();
    const env1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    env1.gain.setValueAtTime(0.0001, now);
    env1.gain.linearRampToValueAtTime(0.68, now + 0.005);
    env1.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.14);
    osc1.connect(env1);
    env1.connect(this.master);
    osc1.start(now);
    osc1.stop(now + durSec + 0.16);

    const osc2 = this.ctx.createOscillator();
    const env2 = this.ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    env2.gain.setValueAtTime(0.0001, now);
    env2.gain.linearRampToValueAtTime(0.18, now + 0.004);
    env2.gain.exponentialRampToValueAtTime(0.0001, now + durSec * 0.65);
    osc2.connect(env2);
    env2.connect(this.master);
    osc2.start(now);
    osc2.stop(now + durSec * 0.7);
  }

  start(distanceMeters = 180) {
    this.unlock();
    this.distanceMeters = Number.isFinite(distanceMeters) ? distanceMeters : 180;
    this.playing = true;
    this.noteIndex = 0;
    this.scheduleNext(true);
  }

  updateDistance(distanceMeters) {
    if (Number.isFinite(distanceMeters)) {
      this.distanceMeters = distanceMeters;
    }
  }

  scheduleNext(immediate = false, mult = 1) {
    if (!this.playing) return;
    clearTimeout(this.timerId);
    const stepMs = this.computeStepMs(this.distanceMeters);
    const delay = immediate ? 20 : Math.round(stepMs * mult);
    this.timerId = setTimeout(() => {
      if (!this.playing) return;
      const note = TWO_TIGERS_NOTES[this.noteIndex % TWO_TIGERS_NOTES.length];
      this.noteIndex = (this.noteIndex + 1) % TWO_TIGERS_NOTES.length;
      this.playNote(note.f, Math.max(0.16, (stepMs / 1000) * 0.85));
      this.scheduleNext(false, note.d);
    }, delay);
  }

  stop() {
    this.playing = false;
    clearTimeout(this.timerId);
    this.timerId = null;
    this.noteIndex = 0;
  }

  playPhrasePreview(distanceMeters = 120) {
    this.unlock();
    const stepMs = this.computeStepMs(distanceMeters);
    let elapsed = 0;
    for (let i = 0; i < 14; i++) {
      const note = TWO_TIGERS_NOTES[i];
      const at = elapsed;
      setTimeout(() => {
        this.playNote(note.f, Math.max(0.16, (stepMs / 1000) * 0.85));
      }, at);
      elapsed += Math.round(stepMs * note.d);
    }
  }
}
