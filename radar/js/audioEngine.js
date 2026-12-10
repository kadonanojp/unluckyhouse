/**
 * ProximityAudioEngine
 * Pure Web Audio API tactical proximity synthesizer featuring:
 * - "elise" (default for incident targets): Music-box Für Elise (給愛麗絲) escalating slow -> frantic.
 * - "tigers" (auto-used for Taipei Pedestrian Trash Bins / 臺北市行人專用清潔箱):
 *   Cheerful glockenspiel Two Tigers (兩隻老虎 / Frère Jacques) melody speeding up as you walk closer.
 * - "sonar": Investigative underwater sonar ping.
 * - "silent": Visual flash + haptic vibration only.
 */

// Exact Beethoven WoO 59 (Für Elise / 給愛麗絲) melody sequence
const FUR_ELISE_NOTES = [
  { f: 659.25, d: 1, n: 'E5' },
  { f: 622.25, d: 1, n: 'D#5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 622.25, d: 1, n: 'D#5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 493.88, d: 1, n: 'B4' },
  { f: 587.33, d: 1, n: 'D5' },
  { f: 523.25, d: 1, n: 'C5' },
  { f: 440.00, d: 2.2, n: 'A4' },

  { f: 261.63, d: 1, n: 'C4' },
  { f: 329.63, d: 1, n: 'E4' },
  { f: 440.00, d: 1, n: 'A4' },
  { f: 493.88, d: 2.2, n: 'B4' },

  { f: 329.63, d: 1, n: 'E4' },
  { f: 415.30, d: 1, n: 'G#4' },
  { f: 493.88, d: 1, n: 'B4' },
  { f: 523.25, d: 2.2, n: 'C5' },

  { f: 329.63, d: 1, n: 'E4' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 622.25, d: 1, n: 'D#5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 622.25, d: 1, n: 'D#5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 493.88, d: 1, n: 'B4' },
  { f: 587.33, d: 1, n: 'D5' },
  { f: 523.25, d: 1, n: 'C5' },
  { f: 440.00, d: 2.2, n: 'A4' },

  { f: 261.63, d: 1, n: 'C4' },
  { f: 329.63, d: 1, n: 'E4' },
  { f: 440.00, d: 1, n: 'A4' },
  { f: 493.88, d: 2.2, n: 'B4' },

  { f: 329.63, d: 1, n: 'E4' },
  { f: 523.25, d: 1, n: 'C5' },
  { f: 493.88, d: 1, n: 'B4' },
  { f: 440.00, d: 2.6, n: 'A4' }
];

// Classic Two Tigers (兩隻老虎 / Frère Jacques) in C Major
// 1 2 3 1 | 1 2 3 1 | 3 4 5 - | 3 4 5 - | 5 6 5 4 3 1 | 5 6 5 4 3 1 | 1 5. 1 - | 1 5. 1 -
const TWO_TIGERS_NOTES = [
  // 兩隻老虎
  { f: 523.25, d: 1, n: 'C5' },
  { f: 587.33, d: 1, n: 'D5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 523.25, d: 1, n: 'C5' },
  // 兩隻老虎
  { f: 523.25, d: 1, n: 'C5' },
  { f: 587.33, d: 1, n: 'D5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 523.25, d: 1, n: 'C5' },
  // 跑得快
  { f: 659.25, d: 1, n: 'E5' },
  { f: 698.46, d: 1, n: 'F5' },
  { f: 783.99, d: 2, n: 'G5' },
  // 跑得快
  { f: 659.25, d: 1, n: 'E5' },
  { f: 698.46, d: 1, n: 'F5' },
  { f: 783.99, d: 2, n: 'G5' },
  // 一隻沒有眼睛
  { f: 783.99, d: 0.55, n: 'G5' },
  { f: 880.00, d: 0.55, n: 'A5' },
  { f: 783.99, d: 0.55, n: 'G5' },
  { f: 698.46, d: 0.55, n: 'F5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 523.25, d: 1, n: 'C5' },
  // 一隻沒有尾巴
  { f: 783.99, d: 0.55, n: 'G5' },
  { f: 880.00, d: 0.55, n: 'A5' },
  { f: 783.99, d: 0.55, n: 'G5' },
  { f: 698.46, d: 0.55, n: 'F5' },
  { f: 659.25, d: 1, n: 'E5' },
  { f: 523.25, d: 1, n: 'C5' },
  // 真奇怪
  { f: 523.25, d: 1, n: 'C5' },
  { f: 392.00, d: 1, n: 'G4' },
  { f: 523.25, d: 2, n: 'C5' },
  // 真奇怪
  { f: 523.25, d: 1, n: 'C5' },
  { f: 392.00, d: 1, n: 'G4' },
  { f: 523.25, d: 2.2, n: 'C5' }
];

export class ProximityAudioEngine {
  constructor(onBeepVisual) {
    this.ctx = null;
    this.masterGain = null;
    this.onBeepVisual = onBeepVisual;

    this.enabled = false;
    this.muted = false;
    this.profile = 'elise'; // 'elise' | 'tigers' | 'sonar' | 'silent'
    this.volume = 0.8;
    this.alertRadius = 1500;
    this.vibrateEnabled = true;

    this.currentDistance = Infinity;
    this.isStreetZone = false;
    this.isTrashTarget = false;
    this.timerId = null;
    this.noteIndex = 0;
  }

  getEffectiveProfile() {
    if (this.profile === 'silent') return 'silent';
    if (this.isTrashTarget) return 'tigers';
    return this.profile;
  }

  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setProfile(profile) {
    this.profile = profile;
    if (profile === 'elise' || profile === 'tigers') this.noteIndex = 0;
  }

  setVolume(val01) {
    this.volume = Math.max(0, Math.min(1, val01));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setAlertRadius(meters) {
    this.alertRadius = Math.max(200, meters);
  }

  setVibrate(enabled) {
    this.vibrateEnabled = enabled;
  }

  /**
   * Compute acoustic & visual telemetry for any given distance (meters).
   */
  computeProfile(distanceMeters) {
    const effProfile = this.getEffectiveProfile();
    const isTrash = this.isTrashTarget;
    const isMelody = effProfile === 'elise' || effProfile === 'tigers';

    if (!Number.isFinite(distanceMeters) || distanceMeters > this.alertRadius) {
      return {
        level: isTrash ? 'trash' : 'safe',
        badge: isTrash ? '🗑️ 搜尋清潔箱中' : 'LV.0 安全巡航',
        shouldBeep: false,
        intervalMs: 1200,
        freq: 0,
        duration: 0.25,
        intensity: 0,
        melody: effProfile
      };
    }

    const r = this.alertRadius;

    if (distanceMeters <= 40) {
      return {
        level: isTrash ? 'trash' : 'critical',
        badge: isTrash ? '🗑️ 已抵達清潔箱！' : 'LV.4 極近警報',
        shouldBeep: true,
        intervalMs: effProfile === 'tigers' ? 115 : isMelody ? 88 : 95,
        freq: 1680,
        duration: effProfile === 'tigers' ? 0.18 : isMelody ? 0.16 : 0.06,
        intensity: 1,
        melody: effProfile
      };
    }
    if (distanceMeters <= 150) {
      const t = (150 - distanceMeters) / 110;
      return {
        level: isTrash ? 'trash' : 'danger',
        badge: isTrash ? '🗑️ 清潔箱就在附近' : 'LV.3 高危迫近',
        shouldBeep: true,
        intervalMs: effProfile === 'tigers'
          ? Math.round(230 - t * 95)
          : isMelody
          ? Math.round(190 - t * 80)
          : Math.round(300 - t * 175),
        freq: Math.round(1080 + t * 400),
        duration: isMelody ? 0.24 : 0.08,
        intensity: 0.72 + t * 0.25,
        melody: effProfile
      };
    }
    if (distanceMeters <= 500) {
      const t = (500 - distanceMeters) / 350;
      return {
        level: isTrash ? 'trash' : 'warn',
        badge: isTrash ? '🗑️ 接近清潔箱' : 'LV.2 逼近警戒',
        shouldBeep: true,
        intervalMs: effProfile === 'tigers'
          ? Math.round(390 - t * 150)
          : isMelody
          ? Math.round(360 - t * 155)
          : Math.round(780 - t * 440),
        freq: Math.round(760 + t * 280),
        duration: isMelody ? 0.34 : 0.1,
        intensity: 0.45 + t * 0.25,
        melody: effProfile
      };
    }

    const span = Math.max(100, r - 500);
    const t = Math.max(0, Math.min(1, (r - distanceMeters) / span));
    return {
      level: isTrash ? 'trash' : 'caution',
      badge: isTrash ? '🗑️ 偵測到清潔箱' : 'LV.1 進入偵測圈',
      shouldBeep: true,
      intervalMs: effProfile === 'tigers'
        ? Math.round(560 - t * 165)
        : isMelody
        ? Math.round(580 - t * 190)
        : Math.round(1550 - t * 700),
      freq: Math.round(540 + t * 200),
      duration: isMelody ? 0.44 : 0.14,
      intensity: 0.22 + t * 0.2,
      melody: effProfile
    };
  }

  start() {
    this.unlock();
    this.enabled = true;
    this.noteIndex = 0;
    this.scheduleNext(true);
  }

  stop() {
    this.enabled = false;
    clearTimeout(this.timerId);
    this.timerId = null;
    this.noteIndex = 0;
  }

  updateDistance(distanceMeters, isStreetZone = false, isTrashTarget = false) {
    const switchedTargetType = this.isTrashTarget !== Boolean(isTrashTarget);
    const prev = this.computeProfile(this.currentDistance);
    this.currentDistance = distanceMeters;
    this.isStreetZone = Boolean(isStreetZone);
    this.isTrashTarget = Boolean(isTrashTarget);
    if (switchedTargetType) this.noteIndex = 0;

    const next = this.computeProfile(distanceMeters);

    if (
      this.enabled &&
      next.shouldBeep &&
      (switchedTargetType || !prev.shouldBeep || next.intervalMs < prev.intervalMs * 0.65)
    ) {
      clearTimeout(this.timerId);
      this.scheduleNext(true);
    }
    return next;
  }

  scheduleNext(fireImmediately = false, beatMultiplier = 1) {
    if (!this.enabled) return;
    clearTimeout(this.timerId);

    const p = this.computeProfile(this.currentDistance);
    const delay = fireImmediately ? 15 : Math.round(p.intervalMs * beatMultiplier);

    this.timerId = setTimeout(() => {
      if (!this.enabled) return;
      const latest = this.computeProfile(this.currentDistance);
      let nextMult = 1;
      if (latest.shouldBeep) {
        nextMult = this.emitPulse(latest) || 1;
      }
      this.scheduleNext(false, nextMult);
    }, delay);
  }

  emitPulse(profileData) {
    const effProfile = this.getEffectiveProfile();
    let beatMult = 1;
    let currentNote = null;

    if (effProfile === 'tigers') {
      currentNote = TWO_TIGERS_NOTES[this.noteIndex % TWO_TIGERS_NOTES.length];
      this.noteIndex = (this.noteIndex + 1) % TWO_TIGERS_NOTES.length;
      beatMult = profileData.intensity >= 0.95 ? Math.min(currentNote.d, 1.5) : currentNote.d;
    } else if (effProfile === 'elise') {
      currentNote = FUR_ELISE_NOTES[this.noteIndex % FUR_ELISE_NOTES.length];
      this.noteIndex = (this.noteIndex + 1) % FUR_ELISE_NOTES.length;
      beatMult = profileData.level === 'critical' ? Math.min(currentNote.d, 1.4) : currentNote.d;
    }

    this.onBeepVisual?.({
      ...profileData,
      melody: effProfile,
      noteName: currentNote?.n || null,
      playedFreq: currentNote ? Math.round(currentNote.f) : profileData.freq
    });

    // Haptic vibration
    if (this.vibrateEnabled && navigator.vibrate) {
      if (this.isTrashTarget && profileData.intensity >= 0.95 && this.noteIndex % 4 === 0) navigator.vibrate(25);
      else if (profileData.level === 'critical' && this.noteIndex % 2 === 0) navigator.vibrate(32);
      else if (profileData.level === 'danger' && this.noteIndex % 4 === 0) navigator.vibrate(25);
      else if (effProfile === 'silent' && profileData.level === 'warn') navigator.vibrate(22);
    }

    if (this.muted || effProfile === 'silent' || this.volume <= 0.01) return beatMult;
    if (!this.ctx || !this.masterGain) this.unlock();
    if (!this.ctx || this.ctx.state === 'suspended') return beatMult;

    const now = this.ctx.currentTime;

    if (effProfile === 'tigers' && currentNote) {
      this.playTwoTigersNote(currentNote.f, profileData, now);
    } else if (effProfile === 'elise' && currentNote) {
      this.playMusicBoxNote(currentNote.f, profileData, now);
    } else if (effProfile === 'sonar') {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(profileData.freq, now);
      osc.frequency.exponentialRampToValueAtTime(profileData.freq * 0.96, now + 0.24);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.65, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
    }

    return beatMult;
  }

  /**
   * Bright, friendly glockenspiel / xylophone chime for Two Tigers (兩隻老虎).
   */
  playTwoTigersNote(baseFreq, profileData, now) {
    const dur = Math.max(0.16, profileData.duration || 0.26);

    const osc1 = this.ctx.createOscillator();
    const env1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    env1.gain.setValueAtTime(0.0001, now);
    env1.gain.linearRampToValueAtTime(0.68, now + 0.005);
    env1.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.14);

    osc1.connect(env1);
    env1.connect(this.masterGain);
    osc1.start(now);
    osc1.stop(now + dur + 0.16);

    // Gentle wooden/bell harmonic overtone
    const osc2 = this.ctx.createOscillator();
    const env2 = this.ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2, now);

    env2.gain.setValueAtTime(0.0001, now);
    env2.gain.linearRampToValueAtTime(0.18, now + 0.004);
    env2.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.65);

    osc2.connect(env2);
    env2.connect(this.masterGain);
    osc2.start(now);
    osc2.stop(now + dur * 0.7);
  }

  /**
   * Synthesizes a crystalline music-box / haunted celesta note for Für Elise.
   */
  playMusicBoxNote(baseFreq, profileData, now) {
    const isCritical = profileData.level === 'critical';
    const isDanger = profileData.level === 'danger';
    const freq = isCritical ? baseFreq * 1.5 : baseFreq;
    const dur = profileData.duration;

    const osc1 = this.ctx.createOscillator();
    const env1 = this.ctx.createGain();
    osc1.type = isCritical ? 'sawtooth' : 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isCritical ? 3600 : isDanger ? 3000 : 2400, now);

    env1.gain.setValueAtTime(0.0001, now);
    env1.gain.linearRampToValueAtTime(0.62, now + 0.004);
    env1.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.12);

    osc1.connect(filter);
    filter.connect(env1);
    env1.connect(this.masterGain);
    osc1.start(now);
    osc1.stop(now + dur + 0.14);

    const osc2 = this.ctx.createOscillator();
    const env2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    env2.gain.setValueAtTime(0.0001, now);
    env2.gain.linearRampToValueAtTime(this.isStreetZone ? 0.28 : 0.2, now + 0.003);
    env2.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.7);

    osc2.connect(env2);
    env2.connect(this.masterGain);
    osc2.start(now);
    osc2.stop(now + dur * 0.75);
  }

  /**
   * Plays an 18-note Für Elise demo accelerating smoothly from far -> near.
   */
  playEscalationPreview() {
    this.unlock();
    const prevProfile = this.profile;
    const prevTrash = this.isTrashTarget;
    const prevIndex = this.noteIndex;
    this.profile = 'elise';
    this.isTrashTarget = false;
    this.noteIndex = 0;

    const totalNotes = 18;
    let elapsed = 0;
    for (let i = 0; i < totalNotes; i++) {
      const progress = i / (totalNotes - 1);
      const dist = Math.round(1200 * Math.pow(1 - progress, 1.8) + 20);
      const p = this.computeProfile(dist);
      const note = FUR_ELISE_NOTES[i % FUR_ELISE_NOTES.length];
      const scheduledAt = elapsed;

      setTimeout(() => {
        const now = this.ctx?.currentTime || 0;
        if (this.ctx && this.ctx.state !== 'suspended' && !this.muted) {
          this.playMusicBoxNote(note.f, p, now);
        }
        this.onBeepVisual?.({ ...p, noteName: note.n, playedFreq: Math.round(note.f) });
      }, scheduledAt);

      elapsed += Math.round(p.intervalMs * (p.level === 'critical' ? Math.min(note.d, 1.35) : note.d));
    }

    this.profile = prevProfile;
    this.isTrashTarget = prevTrash;
    this.noteIndex = prevIndex;
  }

  /**
   * Plays a cheerful Two Tigers (兩隻老虎) accelerating preview for Taipei Trash Bin Radar!
   */
  playTwoTigersPreview() {
    this.unlock();
    const prevTrash = this.isTrashTarget;
    this.isTrashTarget = true;

    const totalNotes = 14; // 兩隻老虎 兩隻老虎 跑得快 跑得快
    let elapsed = 0;
    for (let i = 0; i < totalNotes; i++) {
      const progress = i / (totalNotes - 1);
      const dist = Math.round(800 * Math.pow(1 - progress, 1.5) + 25);
      const p = this.computeProfile(dist);
      const note = TWO_TIGERS_NOTES[i % TWO_TIGERS_NOTES.length];
      const scheduledAt = elapsed;

      setTimeout(() => {
        const now = this.ctx?.currentTime || 0;
        if (this.ctx && this.ctx.state !== 'suspended' && !this.muted) {
          this.playTwoTigersNote(note.f, p, now);
        }
        this.onBeepVisual?.({ ...p, melody: 'tigers', noteName: note.n, playedFreq: Math.round(note.f) });
      }, scheduledAt);

      elapsed += Math.round(p.intervalMs * note.d);
    }

    this.isTrashTarget = prevTrash;
  }
}
