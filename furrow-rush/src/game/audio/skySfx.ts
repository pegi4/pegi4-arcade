// Weather and crow sounds, synthesized on the M1 Sfx audio graph: a rain loop and
// a storm wind bed on the ambient bus, plus thunder, hail pings, crow caws, wing
// flaps, forecast chimes and the storm alarm on the one-shot bus.
import type { Sfx } from './sfx';

export class SkySfx {
  private sfx: Sfx;
  private last = new Map<string, number>();
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainLevel = -1;
  private windLevel = -1;
  private windT = 0;

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  /** The context when one-shots may play now (unlocked, running, not muted). */
  private ready(): AudioContext | null {
    const c = this.sfx.ctx;
    if (!c || this.sfx.muted || c.state !== 'running' || !this.sfx.bus || !this.sfx.noiseBuf) return null;
    return c;
  }

  private ok(key: string, gap: number): AudioContext | null {
    const c = this.ready();
    if (!c) return null;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -1) < gap) return null;
    this.last.set(key, t);
    return c;
  }

  private tone(c: AudioContext, freq: number, dur: number, type: OscillatorType, vol: number, slideTo = 0, delay = 0, attack = 0.005): void {
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private noise(c: AudioContext, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 1, delay = 0, freqTo = 0, attack = 0.004): void {
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.sfx.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx.bus!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.03);
  }

  /** Rain loop and storm wind levels 0..1 (cheap to call every frame). */
  loops(rain: number, wind: number): void {
    const c = this.sfx.ctx;
    if (!c || !this.sfx.amb || !this.sfx.noiseBuf) return;
    if (!this.rainGain) {
      // rain: bright hiss with a softer body; wind: a slow-swept low band
      const src = c.createBufferSource();
      src.buffer = this.sfx.noiseBuf;
      src.loop = true;
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 6500;
      this.rainGain = c.createGain();
      this.rainGain.gain.value = 0;
      src.connect(hp).connect(lp).connect(this.rainGain).connect(this.sfx.amb);
      src.start();
      const w = c.createBufferSource();
      w.buffer = this.sfx.noiseBuf;
      w.loop = true;
      w.playbackRate.value = 0.5;
      this.windFilter = c.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 320;
      this.windFilter.Q.value = 1.4;
      this.windGain = c.createGain();
      this.windGain.gain.value = 0;
      w.connect(this.windFilter).connect(this.windGain).connect(this.sfx.amb);
      w.start();
    }
    const r = Math.round(rain * 50) / 50;
    if (r !== this.rainLevel) {
      this.rainLevel = r;
      this.rainGain.gain.setTargetAtTime(r * 0.22, c.currentTime, 0.4);
    }
    const wl = Math.round(wind * 50) / 50;
    if (wl !== this.windLevel) {
      this.windLevel = wl;
      this.windGain!.gain.setTargetAtTime(wl * 0.3, c.currentTime, 0.5);
    }
    if (wl > 0 && this.windFilter && c.currentTime - this.windT > 0.25) {
      this.windT = c.currentTime;
      this.windFilter.frequency.setTargetAtTime(260 + Math.sin(c.currentTime * 0.7) * 120 + wl * 140, c.currentTime, 0.3);
    }
  }

  /** Thunder: a crack (near) and a long low roll. near 0..1. */
  thunder(near: number): void {
    const c = this.ok('thunder', 0.4);
    if (!c) return;
    const delay = (1 - near) * 0.9;
    if (near > 0.45) this.noise(c, 0.35, 0.5 * near, 'highpass', 2200, 0.7, delay);
    this.noise(c, 2.6, 0.38 + 0.3 * near, 'lowpass', 260, 0.8, delay + 0.05, 70, 0.04);
    this.noise(c, 1.6, 0.25, 'lowpass', 140, 1.2, delay + 0.4, 50, 0.1);
  }

  /** One hail ping (rate-limited, call often). */
  hail(vol: number): void {
    const c = this.ok('hail', 0.045);
    if (!c) return;
    const f = 2400 + Math.random() * 2600;
    this.tone(c, f, 0.05, 'triangle', 0.05 * vol, f * 0.8);
    if (Math.random() < 0.4) this.noise(c, 0.04, 0.06 * vol, 'highpass', 5000, 1);
  }

  /** A crow's caw: a rough sawtooth bark through a nasal formant. */
  caw(pitch = 1, n = 2): void {
    const c = this.ok('caw', 0.12);
    if (!c) return;
    for (let k = 0; k < n; k++) {
      const t0 = k * 0.2;
      const f = (520 + Math.random() * 90) * pitch;
      const at = c.currentTime + t0;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, at);
      o.frequency.linearRampToValueAtTime(f * 1.18, at + 0.04);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, at + 0.17);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1300 * pitch;
      bp.Q.value = 3;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      o.connect(bp).connect(g).connect(this.sfx.bus!);
      o.start(at);
      o.stop(at + 0.2);
    }
  }

  /** Wing flaps of a startled crow + a pitched-up pop (the pop climbs per crow). */
  scatter(step: number): void {
    const c = this.ok('flap', 0.03);
    if (!c) return;
    for (let k = 0; k < 3; k++) this.noise(c, 0.06, 0.16, 'bandpass', 900 + k * 200, 1.5, k * 0.055);
    const scale = [0, 2, 4, 7, 9];
    const semis = scale[step % 5] + 12 * Math.floor(step / 5);
    const f = 520 * Math.pow(2, Math.min(24, semis) / 12);
    this.tone(c, f, 0.12, 'triangle', 0.14, f * 1.5, 0.02);
  }

  /** Smug crow bite (seed eaten). */
  munch(): void {
    const c = this.ok('munch', 0.08);
    if (!c) return;
    this.noise(c, 0.07, 0.2, 'bandpass', 1600, 2);
    this.noise(c, 0.07, 0.16, 'bandpass', 1300, 2, 0.09);
    this.tone(c, 330, 0.25, 'sine', 0.08, 220, 0.05);
  }

  /** Forecast chime: a soft bell, tinted per weather. */
  chime(kind: string): void {
    const c = this.ok('chime', 0.5);
    if (!c) return;
    const notes = kind === 'heat' ? [660, 880, 990] : kind === 'golden' ? [784, 988, 1175, 1568] : [523, 659, 784];
    notes.forEach((f, i) => this.tone(c, f, 0.5, 'sine', 0.09, 0, i * 0.11, 0.01));
  }

  /** Storm warning: two falling sirens and a drum. */
  alarm(): void {
    const c = this.ok('alarm', 1);
    if (!c) return;
    for (let k = 0; k < 2; k++) {
      this.tone(c, 880, 0.32, 'square', 0.06, 560, k * 0.4);
      this.tone(c, 440, 0.32, 'triangle', 0.08, 280, k * 0.4);
    }
    this.noise(c, 0.5, 0.3, 'lowpass', 180, 1, 0.05, 60);
  }

  /** Golden hour starts: a rising shimmer. */
  shimmer(): void {
    const c = this.ok('shimmer', 0.6);
    if (!c) return;
    [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(c, f, 0.35, 'triangle', 0.07, f * 1.01, i * 0.07));
    this.noise(c, 0.9, 0.06, 'highpass', 6000, 0.7, 0.1);
  }

  /** Rainbow: a sparkly major arpeggio. */
  rainbow(): void {
    const c = this.ok('rainbow', 2);
    if (!c) return;
    [392, 494, 587, 784, 988, 1175, 1568].forEach((f, i) => this.tone(c, f, 0.4, 'sine', 0.06, 0, i * 0.09));
  }

  /** Heat haze: a slow airy rise. */
  sizzle(): void {
    const c = this.ok('sizzle', 1);
    if (!c) return;
    this.noise(c, 1.4, 0.08, 'bandpass', 1500, 0.8, 0, 4500, 0.4);
  }
}
