// Fully procedural SFX via the Web Audio API (copied from back-stack audio.ts and
// trimmed), plus farm sounds: horn, tsk, crunch, tick, thonk, clank.
export class Sfx {
  ctx: AudioContext | null = null;
  /** Everything (master volume / mute). */
  master: GainNode | null = null;
  /** One-shots. */
  bus: GainNode | null = null;
  /** Ambient birds and wind. */
  amb: GainNode | null = null;
  noiseBuf: AudioBuffer | null = null;
  muted = false;
  private volume = 0.8;
  private ambient = 0.6;
  private popStep = 0;
  private lastPop = 0;
  private lastPlay = new Map<string, number>();
  private birdT = 4;
  onUnlock: (() => void) | null = null;

  constructor() {
    const tryUnlock = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.removeEventListener(ev, tryUnlock, true);
      }
    };
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, tryUnlock, { capture: true, passive: true });
  }

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume * 0.7;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    this.bus = this.ctx.createGain();
    this.bus.connect(this.master);
    this.amb = this.ctx.createGain();
    this.amb.gain.value = this.ambient;
    this.amb.connect(this.master);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.onUnlock?.();
  }

  setVolumes(volume: number, ambient: number, mute: boolean): void {
    this.volume = volume;
    this.ambient = ambient;
    this.muted = mute;
    if (!this.ctx || !this.master || !this.amb) return;
    this.master.gain.setTargetAtTime(mute ? 0 : volume * 0.7, this.ctx.currentTime, 0.03);
    this.amb.gain.setTargetAtTime(ambient, this.ctx.currentTime, 0.03);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }
  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ok(key: string, minGap: number): boolean {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    const last = this.lastPlay.get(key) ?? -1;
    if (t - last < minGap) return false;
    this.lastPlay.set(key, t);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0, attack = 0.004, out: AudioNode | null = null): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(out ?? this.bus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, filterType: BiquadFilterType, freq: number, q = 1, delay = 0, freqTo?: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus!);
    src.start(t, Math.random() * 1.0);
    src.stop(t + dur + 0.02);
  }

  /** Pitch climbs a pentatonic scale for rapid successive pops (flush ticks). */
  pop(): void {
    if (!this.ok('pop', 0.025)) return;
    const now = this.ctx!.currentTime;
    if (now - this.lastPop > 0.9) this.popStep = 0;
    this.lastPop = now;
    const scale = [0, 2, 4, 7, 9];
    const st = this.popStep++;
    const semis = scale[st % 5] + 12 * Math.floor(st / 5);
    const f = 420 * Math.pow(2, Math.min(semis, 30) / 12);
    this.tone(f, 0.09, 'triangle', 0.16, f * 1.5);
    this.tone(f * 2, 0.05, 'sine', 0.05);
  }

  crit(): void {
    if (!this.ok('crit', 0.06)) return;
    this.tone(1600, 0.09, 'square', 0.07, 2400);
    this.tone(880, 0.16, 'triangle', 0.14, 1760, 0.02);
    this.noise(0.08, 0.25, 'highpass', 5000, 0.8);
  }

  jackpot(): void {
    if (!this.ok('jackpot', 0.4)) return;
    const notes = [784, 988, 1175, 1568];
    notes.forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, undefined, i * 0.08));
    this.tone(2093, 0.5, 'sine', 0.1, undefined, 0.34);
    for (let i = 0; i < 10; i++) this.tone(1300 + Math.random() * 900, 0.12, 'sine', 0.06, undefined, 0.15 + i * 0.06);
  }

  combo(level: number): void {
    if (!this.ok('combo', 0.08)) return;
    const f = 660 * Math.pow(2, Math.min(level, 12) / 6);
    this.tone(f, 0.14, 'square', 0.07, f * 1.5);
    this.tone(f * 1.5, 0.2, 'sine', 0.08, undefined, 0.05);
  }

  /** Soft descending blip: never a punishment sound. */
  comboBreak(): void {
    if (!this.ok('cbreak', 0.3)) return;
    this.tone(520, 0.16, 'sine', 0.07, 300);
  }

  coin(): void {
    if (!this.ok('coin', 0.03)) return;
    const d = 1 + (Math.random() - 0.5) * 0.04;
    this.tone(1318 * d, 0.12, 'sine', 0.13);
    this.tone(1976 * d, 0.22, 'sine', 0.1, undefined, 0.05);
  }

  upgrade(): void {
    if (!this.ok('upg', 0.08)) return;
    this.tone(400, 0.3, 'triangle', 0.2, 1200);
    this.tone(800, 0.25, 'sine', 0.1, 1600, 0.08);
    this.tone(1568, 0.3, 'sine', 0.08, undefined, 0.22);
  }

  deny(): void {
    if (!this.ok('deny', 0.4)) return;
    this.tone(180, 0.12, 'square', 0.06);
    this.tone(140, 0.16, 'square', 0.06, undefined, 0.1);
  }

  /** Metal clank of a hitch. */
  clang(): void {
    if (!this.ok('clang', 0.09)) return;
    this.tone(1240, 0.18, 'square', 0.05, 1100);
    this.tone(1870, 0.25, 'triangle', 0.08, 1700);
    this.tone(180, 0.12, 'sine', 0.25, 90);
    this.noise(0.05, 0.22, 'highpass', 3800, 0.8);
  }

  /** Implement lifts (up) or drops (down). */
  clunk(up: boolean): void {
    if (!this.ok('clunk', 0.15)) return;
    this.tone(up ? 140 : 110, 0.12, 'sine', 0.3, up ? 210 : 70);
    this.noise(0.06, 0.15, 'lowpass', 900, 1);
  }

  fanfare(): void {
    if (!this.ok('fanfare', 1.2)) return;
    const notes: Array<[number, number, number]> = [[392, 0, 0.16], [523, 0.14, 0.16], [659, 0.28, 0.16], [784, 0.42, 0.55], [1046, 0.42, 0.55]];
    for (const [f, d, l] of notes) {
      this.tone(f, l, 'triangle', 0.16, undefined, d, 0.01);
      this.tone(f / 2, l, 'sawtooth', 0.03, undefined, d, 0.01);
    }
  }

  horn(): void {
    if (!this.ok('horn', 1)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const [f0, f1] of [[220, 233], [277, 294]]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const fl = ctx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.linearRampToValueAtTime(f1, t + 0.1);
      fl.type = 'lowpass';
      fl.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
      g.gain.setValueAtTime(0.12, t + 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      g.gain.setValueAtTime(0.0001, t + 0.36);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.39);
      g.gain.setValueAtTime(0.12, t + 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      o.connect(fl);
      fl.connect(g);
      g.connect(this.bus!);
      o.start(t);
      o.stop(t + 0.9);
    }
  }

  /** Header cut. */
  tsk(): void {
    if (!this.ok('tsk', 0.03)) return;
    this.noise(0.04, 0.12, 'highpass', 5000 + Math.random() * 1500, 0.8);
  }

  /** Cultivator tines in soil. */
  crunch(): void {
    if (!this.ok('crunch', 0.045)) return;
    this.noise(0.07, 0.22, 'bandpass', 380 * (0.9 + Math.random() * 0.2), 2.5);
  }

  /** Seed drop. */
  tick(): void {
    if (!this.ok('tick', 0.06)) return;
    this.tone(1800 * (0.97 + Math.random() * 0.06), 0.03, 'sine', 0.06);
  }

  /** Bump into something. */
  thonk(): void {
    if (!this.ok('thonk', 0.25)) return;
    this.tone(120, 0.18, 'sine', 0.45, 55);
    this.noise(0.1, 0.25, 'lowpass', 700, 1);
  }

  /** FINISH wave whoosh. */
  whoosh(): void {
    if (!this.ok('whoosh', 0.5)) return;
    this.noise(0.6, 0.18, 'bandpass', 400, 1.5, 0, 3000);
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.08, undefined, 0.1 + i * 0.07));
  }

  /** Ambient birdsong; call every frame. */
  ambientTick(dt: number): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    this.birdT -= dt;
    if (this.birdT > 0) return;
    this.birdT = 3 + Math.random() * 6;
    const base = 2200 + Math.random() * 1400;
    const n = 2 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) this.tone(base * (1 + Math.random() * 0.2), 0.09, 'sine', 0.025, base * 1.3, i * 0.11, 0.004, this.amb);
  }
}
