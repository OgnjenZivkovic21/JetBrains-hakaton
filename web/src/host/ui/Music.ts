/*
 * Adaptive background music (Role C): a tiny WebAudio step sequencer, no audio files (works offline).
 * 32-bit retro (PS1 / Saturn era) in A minor: FM electric piano and plucks, a detuned saw lead,
 * a punchy drum machine and slap-ish bass, all in echo + reverb. The mood follows the game:
 *   lobby   - chill FM e-piano chords, pad, slow pluck arpeggio (118 BPM)
 *   kickoff - riser and snare roll into the match
 *   fight   - four-on-the-floor, pumping bass, fast plucks, lead hook every other phrase (140 BPM)
 *   final   - last seconds: faster, busier hats, plucks an octave up, lead all the time (150 BPM)
 *   slow    - slow-motion last second: tape stop (filter closes, music fades)
 *   result  - after the fanfare, a brighter loop in C major with bells and the lead (128 BPM)
 * The arena is followed through the event bus (timer / roundEnd); lobby and scoreboard call play().
 * Mute (M) silences it together with the effects.
 */
import { MUSIC, SINGULARITY } from '../game/config';
import { bus } from '../game/events';
import { sfx } from './Sound';
import { onSettings, settings } from '../game/settings';

export type Mood = 'off' | 'lobby' | 'kickoff' | 'fight' | 'final' | 'slow' | 'result';

interface Layers {
  bpm: number;
  /** four = every beat; drive = four plus syncopated extra kicks. */
  kick: 'none' | 'half' | 'four' | 'drive';
  snare: 'none' | 'backbeat' | 'roll';
  hats: 0 | 8 | 16;
  bass: 'none' | 'pulse' | 'pump' | 'run';
  arp: 'none' | 'slow' | 'fast' | 'high';
  /** FM chords: e-piano stabs or bells. */
  keys: 'none' | 'epiano' | 'bell';
  /** Lead hook: never, every other phrase, or always. */
  lead: 'none' | 'alt' | 'always';
  pad: boolean;
  major: boolean;
  /** Extra percussion: clap on the backbeat, 16th shaker, ghost snares. */
  perc: boolean;
  /** Tom fill at the end of every 4-bar phrase. */
  fills: boolean;
}

const MOODS: Record<Exclude<Mood, 'off' | 'slow'>, Layers> = {
  lobby: { bpm: MUSIC.bpm.lobby, kick: 'four', snare: 'backbeat', hats: 8, bass: 'pump', arp: 'slow', keys: 'epiano', lead: 'none', pad: true, major: false, perc: true, fills: true },
  kickoff: { bpm: MUSIC.bpm.kickoff, kick: 'four', snare: 'roll', hats: 16, bass: 'pulse', arp: 'none', keys: 'none', lead: 'none', pad: true, major: false, perc: true, fills: false },
  fight: { bpm: MUSIC.bpm.fight, kick: 'drive', snare: 'backbeat', hats: 16, bass: 'pump', arp: 'fast', keys: 'none', lead: 'alt', pad: false, major: false, perc: true, fills: true },
  final: { bpm: MUSIC.bpm.final, kick: 'drive', snare: 'backbeat', hats: 16, bass: 'run', arp: 'high', keys: 'none', lead: 'always', pad: true, major: false, perc: true, fills: true },
  result: { bpm: MUSIC.bpm.result, kick: 'four', snare: 'backbeat', hats: 16, bass: 'pump', arp: 'slow', keys: 'bell', lead: 'always', pad: true, major: true, perc: true, fills: true },
};

/** One chord per bar (MIDI notes), its bass root, and an 8th-note lead hook over the 4 bars (0 = rest). */
const MINOR = {
  chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
  bass: [45, 41, 36, 43],
  hook: [
    [69, 0, 72, 76, 74, 72, 71, 72],
    [69, 0, 65, 69, 72, 0, 69, 67],
    [67, 0, 64, 67, 72, 71, 67, 64],
    [62, 0, 67, 71, 74, 0, 72, 71],
  ],
};
const MAJOR = {
  chords: [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
  bass: [36, 43, 45, 41],
  hook: [
    [72, 0, 76, 79, 76, 0, 74, 72],
    [74, 0, 71, 67, 71, 0, 74, 79],
    [76, 0, 72, 69, 72, 0, 76, 74],
    [72, 0, 69, 65, 69, 72, 0, 0],
  ],
};
const STEPS = 64; // 4 bars of 16ths
const ARP = [0, 1, 2, 1, 2, 0, 1, 2];

const hz = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

class Music {
  private mood: Mood = 'off';
  private pending: Mood | null = null;
  private step = 0;
  /** Count of finished 4-bar phrases in this mood (the lead plays on every other one). */
  private phrase = 0;
  private next = 0;
  private holdUntil = 0;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  /** Send into echo + reverb (the 32-bit console space). */
  private send: GainNode | null = null;
  private echo: DelayNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private makeup: GainNode | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    window.setInterval(() => this.tick(), MUSIC.tickMs);
    bus.on('timer', ({ phase, remaining }) => {
      if (phase === 'kickoff') this.play('kickoff');
      else if (remaining <= SINGULARITY.juice.finale.at) this.play('slow');
      else if (remaining <= SINGULARITY.hud.finalSeconds) this.play('final');
      else this.play('fight');
    });
    bus.on('roundEnd', () => this.play('result'));
    onSettings(() => {
      if (this.makeup) this.makeup.gain.value = this.level();
    });
  }

  /** Output level: MUSIC.makeup scaled by the admin's music setting. */
  private level(): number {
    return MUSIC.makeup * (settings.music / 100);
  }

  /** Switches the mood; most changes wait for the next beat so the groove doesn't stumble. */
  play(mood: Mood): void {
    if (mood === this.mood && this.pending === null) return;
    if (mood === this.pending) return;
    if (mood === 'slow' || mood === 'off' || mood === 'result' || this.mood === 'off' || this.mood === 'slow') this.apply(mood);
    else this.pending = mood;
  }

  private apply(mood: Mood): void {
    const prev = this.mood;
    this.mood = mood;
    this.pending = null;
    const keepPhrase = (prev === 'fight' && mood === 'final') || (prev === 'final' && mood === 'fight');
    if (!keepPhrase) {
      this.step = 0;
      this.phrase = 0;
    }
    if (!this.ctx || !this.gain || !this.filter) return;
    const t = this.ctx.currentTime;
    const g = this.gain.gain;
    const f = this.filter.frequency;
    g.cancelScheduledValues(t);
    f.cancelScheduledValues(t);
    if (mood === 'slow') {
      // tape stop: the filter closes and the music sinks away, with a falling sweep
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.exponentialRampToValueAtTime(0.0001, t + MUSIC.tapeStop);
      f.setValueAtTime(f.value, t);
      f.exponentialRampToValueAtTime(180, t + MUSIC.tapeStop);
      this.voice(t, 220, MUSIC.tapeStop, 'sawtooth', 0.25, { slideTo: 40 });
      return;
    }
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(MUSIC.volume, t + 0.15);
    f.setValueAtTime(18000, t);
    const layers = MOODS[mood as keyof typeof MOODS];
    if (layers && this.echo) this.echo.delayTime.setValueAtTime((60 / layers.bpm) * MUSIC.echo.beats, t);
    if (mood === 'result') this.holdUntil = t + MUSIC.resultDelay;
    if (mood === 'kickoff') this.riser(t, SINGULARITY.kickoff);
  }

  // ---------- scheduler ----------

  private tick(): void {
    const o = sfx.output();
    if (!o) {
      this.next = 0;
      return;
    }
    this.setup(o.ctx, o.out);
    const now = o.ctx.currentTime;
    if (this.mood === 'off' || this.mood === 'slow' || now < this.holdUntil) {
      this.next = 0;
      return;
    }
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + MUSIC.lookahead) {
      if (this.pending && this.step % 4 === 0) this.apply(this.pending);
      const layers = MOODS[this.mood as keyof typeof MOODS];
      if (!layers) return;
      this.playStep(layers, this.step, this.next);
      this.next += 60 / layers.bpm / 4;
      this.step = (this.step + 1) % STEPS;
      if (this.step === 0) this.phrase++;
    }
  }

  private setup(ctx: AudioContext, out: AudioNode): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 18000;
    this.gain = ctx.createGain();
    this.gain.gain.value = this.mood === 'slow' ? 0.0001 : MUSIC.volume;
    // loud but clean: compressor, make-up gain, then a hard limiter before the speakers
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const makeup = ctx.createGain();
    makeup.gain.value = this.level();
    this.makeup = makeup;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    this.gain.connect(this.filter).connect(comp).connect(makeup).connect(limiter).connect(out);

    // echo: a feedback delay; reverb: a convolver with a generated decaying-noise impulse
    this.send = ctx.createGain();
    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = (60 / MUSIC.bpm.lobby) * MUSIC.echo.beats;
    const feedback = ctx.createGain();
    feedback.gain.value = MUSIC.echo.feedback;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.value = 3000;
    const echoWet = ctx.createGain();
    echoWet.gain.value = MUSIC.echo.wet;
    this.send.connect(this.echo);
    this.echo.connect(echoTone).connect(feedback).connect(this.echo);
    echoTone.connect(echoWet).connect(this.gain);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(ctx, MUSIC.reverb.seconds);
    const reverbWet = ctx.createGain();
    reverbWet.gain.value = MUSIC.reverb.wet;
    this.send.connect(reverb).connect(reverbWet).connect(this.gain);

    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  private impulse(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  private playStep(L: Layers, step: number, t: number): void {
    const beat = 60 / L.bpm;
    const s16 = beat / 4;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const key = L.major ? MAJOR : MINOR;
    const chord = key.chords[bar];
    const root = key.bass[bar];

    // drums
    const fill = L.fills && step >= STEPS - 4; // last beat of the phrase: toms instead
    const kickHit =
      (L.kick === 'half' && inBar % 8 === 0) ||
      ((L.kick === 'four' || L.kick === 'drive') && inBar % 4 === 0) ||
      (L.kick === 'drive' && (inBar === 7 || inBar === 10 || inBar === 15) && bar % 2 === 1);
    if (kickHit && !fill) this.kick(t);
    if (L.snare === 'backbeat' && (inBar === 4 || inBar === 12) && !fill) {
      this.snare(t, 1);
      if (L.perc) this.clap(t);
    }
    if (L.perc && !fill) {
      if (inBar % 2 === 1) this.shaker(t, inBar % 4 === 3 ? 0.09 : 0.05);
      if (inBar === 7 || inBar === 14) this.snare(t, 0.22); // ghost notes
    }
    if (fill) this.tom(t, [196, 165, 131, 98][step - (STEPS - 4)]);
    if (L.snare === 'roll' && (inBar >= 8 ? true : inBar % 2 === 0)) this.snare(t, 0.25 + 0.6 * (inBar / 16));
    if (L.hats === 16) this.hat(t, inBar % 4 === 2 ? 0.2 : 0.1, inBar % 4 === 2);
    else if (L.hats === 8 && inBar % 2 === 0) this.hat(t, inBar % 4 === 2 ? 0.18 : 0.08, inBar % 4 === 2);

    // bass
    if (L.bass === 'pulse' && inBar % 4 === 0) this.bass(t, root, beat * 0.9);
    if (L.bass === 'pump' && inBar % 2 === 0) this.bass(t, inBar % 4 === 2 ? root + 12 : root, s16 * 1.8);
    if (L.bass === 'run') this.bass(t, root + [0, 12, 7, 12][inBar % 4], s16 * 0.95);

    // FM pluck arpeggio
    if (L.arp === 'slow' && inBar % 2 === 0) this.pluck(t, chord[ARP[(inBar / 2) % 8]] + 12, s16 * 2.5, 0.16);
    if (L.arp === 'fast') this.pluck(t, chord[ARP[inBar % 8]] + 12, s16 * 1.5, 0.12);
    if (L.arp === 'high') this.pluck(t, chord[ARP[inBar % 8]] + 24, s16 * 1.5, 0.1);

    // FM chords: e-piano on 1 and the "and" of 2, bells on every bar start
    if (L.keys === 'epiano' && (inBar === 0 || inBar === 6)) for (const n of chord) this.epiano(t, n + 12, beat * 1.6);
    if (L.keys === 'bell' && inBar === 0) for (const n of chord) this.bell(t, n + 24, beat * 3);

    // lead hook (8ths)
    const leadOn = L.lead === 'always' || (L.lead === 'alt' && this.phrase % 2 === 1);
    if (leadOn && inBar % 2 === 0) {
      const note = key.hook[bar][inBar / 2];
      if (note) this.lead(t, note + (this.mood === 'final' ? 12 : 0), s16 * 1.9);
    }

    // pad: the whole chord for a bar, soft and filtered
    if (L.pad && inBar === 0) {
      for (const n of chord) {
        this.voice(t, hz(n), beat * 4, 'sawtooth', 0.05, { detune: 9, cutoff: 1800, attack: 0.35, send: true });
        this.voice(t, hz(n), beat * 4, 'sawtooth', 0.05, { detune: -9, cutoff: 1800, attack: 0.35, send: true });
      }
    }
  }

  // ---------- instruments ----------

  private voice(
    t: number,
    freq: number,
    dur: number,
    wave: OscillatorType,
    vol: number,
    opts: { slideTo?: number; detune?: number; cutoff?: number; cutoffTo?: number; attack?: number; send?: boolean; vibrato?: number } = {},
  ): void {
    if (!this.ctx || !this.gain) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t + dur);
    if (opts.detune) osc.detune.value = opts.detune;
    const end = t + Math.max(dur, (opts.attack ?? 0.005) + 0.02);
    if (opts.vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = opts.vibrato;
      lfo.connect(depth).connect(osc.detune);
      lfo.start(t);
      lfo.stop(end + 0.05);
    }
    const attack = opts.attack ?? 0.005;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(vol, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    let node: AudioNode = osc;
    if (opts.cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(opts.cutoff, t);
      if (opts.cutoffTo) lp.frequency.exponentialRampToValueAtTime(opts.cutoffTo, t + Math.min(dur, 0.2));
      node = node.connect(lp);
    }
    node.connect(amp).connect(this.gain);
    if (opts.send && this.send) amp.connect(this.send);
    osc.start(t);
    osc.stop(end + 0.05);
  }

  /** Two-operator FM note: a sine carrier whose pitch is wobbled by a sine modulator that fades out. */
  private fm(t: number, note: number, dur: number, vol: number, ratio: number, index: number, decay: number): void {
    if (!this.ctx || !this.gain) return;
    const ctx = this.ctx;
    const f = hz(note);
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const amp = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * ratio;
    modGain.gain.setValueAtTime(f * index, t);
    modGain.gain.exponentialRampToValueAtTime(Math.max(1, f * index * 0.05), t + decay);
    mod.connect(modGain).connect(car.frequency);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    car.connect(amp).connect(this.gain);
    if (this.send) amp.connect(this.send);
    car.start(t);
    mod.start(t);
    car.stop(t + dur + 0.05);
    mod.stop(t + dur + 0.05);
  }

  private pluck(t: number, note: number, dur: number, vol: number): void {
    this.fm(t, note, dur, vol, 2, 2.2, 0.12);
  }

  private epiano(t: number, note: number, dur: number): void {
    this.fm(t, note, dur, 0.11, 1, 1.6, 0.35);
  }

  private bell(t: number, note: number, dur: number): void {
    this.fm(t, note, dur, 0.1, 3.5, 3, dur * 0.6);
  }

  /** Detuned saw lead with vibrato, sent into the echo. */
  private lead(t: number, note: number, dur: number): void {
    const f = hz(note);
    this.voice(t, f, dur, 'sawtooth', 0.07, { detune: 7, cutoff: 2600, attack: 0.015, send: true, vibrato: 12 });
    this.voice(t, f, dur, 'sawtooth', 0.07, { detune: -7, cutoff: 2600, attack: 0.015, send: true, vibrato: 12 });
  }

  /** Sine thump plus a short click on top, so it is heard on small laptop / TV speakers too. */
  private kick(t: number): void {
    this.voice(t, 170, 0.22, 'sine', 0.9, { slideTo: 50 });
    this.voice(t, 900, 0.025, 'triangle', 0.25, { slideTo: 200 });
  }

  /** Slap-ish bass one octave up from the written root (small speakers barely play below ~100 Hz). */
  private bass(t: number, note: number, dur: number): void {
    this.voice(t, hz(note + 12), dur, 'sawtooth', 0.24, { cutoff: 2600, cutoffTo: 500, detune: 5 });
    this.voice(t, hz(note + 12), dur, 'square', 0.1, { cutoff: 900, detune: -5 });
  }

  private noise(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number, send = false): void {
    if (!this.ctx || !this.gain || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(vol, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(amp).connect(this.gain);
    if (send && this.send) amp.connect(this.send);
    src.start(t, Math.random() * 1.5, dur + 0.02);
  }

  /** Drum-machine snare with some room on it. */
  private snare(t: number, level: number): void {
    this.noise(t, 0.16, 0.45 * level, 'bandpass', 1900, true);
    this.voice(t, 190, 0.08, 'triangle', 0.25 * level);
  }

  private clap(t: number): void {
    for (let i = 0; i < 3; i++) this.noise(t + i * 0.011, 0.09 + i * 0.03, 0.28, 'bandpass', 1300, true);
  }

  private shaker(t: number, vol: number): void {
    this.noise(t, 0.05, vol, 'highpass', 5000);
  }

  private tom(t: number, freq: number): void {
    this.voice(t, freq, 0.22, 'sine', 0.6, { slideTo: freq * 0.6, send: true });
    this.noise(t, 0.04, 0.12, 'bandpass', 2500);
  }

  private hat(t: number, vol: number, open: boolean): void {
    this.noise(t, open ? 0.1 : 0.035, vol, 'highpass', 7500);
  }

  /** Noise sweep rising into the match over `dur` seconds. */
  private riser(t: number, dur: number): void {
    if (!this.ctx || !this.gain || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3;
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.35, t + dur * 0.95);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    src.connect(filter).connect(amp).connect(this.gain);
    if (this.send) amp.connect(this.send);
    src.start(t);
    src.stop(t + dur + 0.1);
  }
}

export const music = new Music();
