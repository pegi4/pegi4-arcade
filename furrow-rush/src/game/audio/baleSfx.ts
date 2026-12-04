// Bales module sounds, synthesised on the shared Sfx context/bus (so the master
// volume, mute and the compressor apply): bale thump, net-wrap whirr, tailgate
// clack, stack creak, trailer-full bell and the barn "fwump".
import type { Sfx } from './sfx';

export class BaleSfx {
  private sfx: Sfx;
  private last = new Map<string, number>();

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private ok(key: string, gap: number): boolean {
    const c = this.sfx.ctx;
    if (!c || this.sfx.muted || c.state !== 'running' || !this.sfx.bus) return false;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -1) < gap) return false;
    this.last.set(key, t);
    return true;
  }

  private tone(f: number, dur: number, type: OscillatorType, vol: number, to?: number, delay = 0): void {
    const c = this.sfx.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, type: BiquadFilterType, f: number, q = 1, delay = 0, to?: number): void {
    const c = this.sfx.ctx!;
    if (!this.sfx.noiseBuf) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.sfx.noiseBuf;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
    fl.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl);
    fl.connect(g);
    g.connect(this.sfx.bus!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  /** A bale hits the ground: a soft low thud (vol 0..1). */
  thump(vol = 1): void {
    if (!this.ok('thump', 0.07)) return;
    const v = Math.max(0.15, Math.min(1, vol));
    this.tone(95 + Math.random() * 15, 0.16, 'sine', 0.32 * v, 42);
    this.noise(0.12, 0.22 * v, 'lowpass', 520, 0.8);
  }

  /** Net wrap spinning round the bale, then the tailgate clack. */
  wrap(): void {
    if (!this.ok('wrap', 0.12)) return;
    this.tone(180, 0.2, 'sawtooth', 0.035, 520);
    this.noise(0.2, 0.06, 'bandpass', 1500, 3, 0, 3200);
    this.tone(260, 0.06, 'square', 0.05, 140, 0.18);
    this.noise(0.05, 0.12, 'highpass', 2600, 1, 0.18);
  }

  /** Pickup tines while baling (rhythmic, quiet). */
  chunk(): void {
    if (!this.ok('chunk', 0.2)) return;
    this.noise(0.05, 0.05, 'bandpass', 700 + Math.random() * 200, 2);
  }

  /** The stack strains: a wooden creak (warning before a spill). */
  creak(amount: number): void {
    if (!this.ok('creak', 0.55)) return;
    const v = 0.05 + 0.07 * Math.min(1, amount);
    this.tone(150 + Math.random() * 40, 0.32, 'sawtooth', v * 0.6, 110);
    this.noise(0.3, v, 'bandpass', 420, 6, 0, 300);
  }

  /** Bales tumble off the stack. */
  spill(): void {
    if (!this.ok('spill', 0.25)) return;
    this.tone(320, 0.25, 'triangle', 0.1, 120);
    this.noise(0.25, 0.14, 'lowpass', 900, 1, 0, 300);
  }

  /** Trailer full: a two-note bell. */
  full(): void {
    if (!this.ok('full', 0.5)) return;
    this.tone(784, 0.25, 'triangle', 0.12);
    this.tone(1046, 0.4, 'triangle', 0.12, undefined, 0.12);
    this.tone(2093, 0.3, 'sine', 0.04, undefined, 0.12);
  }

  /** A bale lands in the barn pile. */
  fwump(): void {
    if (!this.ok('fwump', 0.05)) return;
    this.noise(0.14, 0.12, 'lowpass', 700, 1, 0, 250);
    this.tone(120, 0.1, 'sine', 0.12, 60);
  }
}
