/*
 * Sound effects (Role C): tiny WebAudio synth, no audio files (works offline).
 * Browsers keep audio suspended until the first key press / click on the booth page.
 * M toggles mute (remembered in localStorage).
 */
import { FX, SOUND } from '../game/config';
import { onSettings, settings } from '../game/settings';

type Wave = OscillatorType;

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private lastPickup = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem(SOUND.storageKey) === '1';
    } catch {
      this.muted = false;
    }
    if (typeof window === 'undefined') return;
    const unlock = (): void => {
      this.ensure();
      void this.ctx?.resume();
    };
    window.addEventListener('keydown', (e) => {
      unlock();
      if (e.key === 'm' || e.key === 'M') this.toggleMute();
    });
    window.addEventListener('pointerdown', unlock);
    onSettings(() => this.applyVolume());
  }

  /** Effects level: the SOUND volume scaled by the admin's sfx setting, 0 when muted. */
  private level(): number {
    return this.muted ? 0 : SOUND.volume * (settings.sfx / 100);
  }

  private applyVolume(): void {
    if (this.master) this.master.gain.value = this.level();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.applyVolume();
    try {
      localStorage.setItem(SOUND.storageKey, this.muted ? '1' : '0');
    } catch {
      // storage unavailable: mute just isn't remembered
    }
  }

  /**
   * Audio context and output for the music, once audio is unlocked (null before / while muted).
   * The music has its own level (MUSIC), so it goes straight to the speakers, not through the
   * effects' master volume; it stops scheduling notes while muted.
   */
  output(): { ctx: AudioContext; out: AudioNode } | null {
    if (this.muted || !this.ensure() || !this.ctx || this.ctx.state !== 'running') return null;
    return { ctx: this.ctx, out: this.ctx.destination };
  }

  // ---------- effects ----------

  pickup(): void {
    const now = this.now();
    if (now - this.lastPickup < FX.pickupSoundGap) return;
    this.lastPickup = now;
    this.tone(880 + Math.random() * 120, 0.05, 'triangle', 0.25);
  }
  /** One committed token landing on the score: each one in a row a semitone higher. */
  commitTick(step: number): void {
    this.tone(440 * Math.pow(2, step / 12), 0.07, 'triangle', 0.2);
  }
  /** Commit task done: a bright major chord with an octave on top. */
  taskDone(): void {
    [523, 659, 784].forEach((f) => this.tone(f, 0.5, 'triangle', 0.18));
    this.tone(1047, 0.6, 'square', 0.12, 0.12);
    this.tone(1319, 0.5, 'triangle', 0.14, 0.22);
  }
  commit(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.09, 'square', 0.18, i * 0.07));
  }
  contextFull(): void {
    this.tone(660, 0.08, 'square', 0.2);
    this.tone(660, 0.08, 'square', 0.2, 0.12);
  }
  hit(): void {
    this.tone(220, 0.25, 'sawtooth', 0.3, 0, 80);
  }
  squash(): void {
    this.noise(0.15, 0.35);
    this.tone(330, 0.12, 'square', 0.2, 0, 110);
  }
  spawn(): void {
    this.tone(500, 0.07, 'sine', 0.2);
    this.tone(750, 0.09, 'sine', 0.2, 0.06);
  }
  descoped(): void {
    this.tone(400, 0.25, 'triangle', 0.25, 0, 200);
  }
  powerUp(): void {
    [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.07, 'triangle', 0.22, i * 0.05));
  }
  shipped(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.14, 'square', 0.16, i * 0.08));
  }
  milestone(): void {
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.25, i * 0.09));
  }
  alarm(): void {
    for (let i = 0; i < 3; i++) {
      this.tone(880, 0.12, 'square', 0.18, i * 0.25);
      this.tone(660, 0.12, 'square', 0.18, i * 0.25 + 0.12);
    }
  }
  review(): void {
    this.tone(587, 0.12, 'triangle', 0.25);
    this.tone(440, 0.2, 'triangle', 0.25, 0.14);
  }
  /** Glitchy digital stutter (secret ending teaser). */
  glitch(): void {
    for (let i = 0; i < 6; i++) {
      this.tone(200 + Math.random() * 1600, 0.035, 'square', 0.12, i * 0.045);
    }
    this.noise(0.18, 0.2);
  }
  /** Low, mysterious reveal: a minor chord with a slow bend down. */
  mystery(): void {
    [220, 261.6, 329.6].forEach((f, i) => this.tone(f, 1.4, 'triangle', 0.16, i * 0.06, f * 0.94));
    this.tone(880, 0.6, 'sine', 0.08, 0.3, 830);
  }
  countdown(go: boolean): void {
    this.tone(go ? 880 : 440, go ? 0.3 : 0.12, 'square', 0.2);
  }
  /** A syllable of the Air face talking (DelegateScene). */
  talk(): void {
    this.tone(300 + Math.random() * 160, 0.04, 'triangle', 0.12);
  }
  /** Whoosh as the gloves throw the marbles into the arena. */
  whoosh(): void {
    this.tone(220, 0.35, 'sine', 0.22, 0, 900);
  }
  join(): void {
    this.tone(660, 0.06, 'triangle', 0.25);
    this.tone(990, 0.1, 'triangle', 0.25, 0.06);
  }
  result(good: boolean): void {
    const notes = good ? [523, 659, 784, 1047, 784, 1047] : [392, 370, 349, 330];
    notes.forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.25, i * 0.13));
  }

  // ---------- synth ----------

  private ensure(): boolean {
    if (this.ctx) return true;
    try {
      const Ctor = window.AudioContext;
      if (!Ctor) return false;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.level();
      this.master.connect(this.ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  private now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Plays one note; slideTo bends the pitch. Silently does nothing until audio is unlocked. */
  private tone(freq: number, dur: number, wave: Wave, vol: number, delay = 0, slideTo?: number): void {
    if (this.muted || !this.ensure() || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number): void {
    if (this.muted || !this.ensure() || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.buffer = buffer;
    src.connect(gain).connect(this.master);
    src.start();
  }
}

export const sfx = new Sfx();
