// Market sounds on the shared synth bus (same compressor, volume and mute as Sfx):
// paper slips, a stamp, the truck's honk and reversing beeper, the hot-crop sizzle.
import type { Sfx } from './sfx';

export class MarketSfx {
  private sfx: Sfx;
  private last = new Map<string, number>();

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private ok(key: string, gap: number): AudioContext | null {
    const c = this.sfx.ctx;
    if (!c || this.sfx.muted || c.state !== 'running' || !this.sfx.bus) return null;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -9) < gap) return null;
    this.last.set(key, t);
    return c;
  }

  private tone(c: AudioContext, f: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0): void {
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(c: AudioContext, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, delay = 0): void {
    if (!this.sfx.noiseBuf) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.sfx.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx.bus!);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  /** Paper flutter (board opens, reroll). */
  paper(): void {
    const c = this.ok('paper', 0.12);
    if (!c) return;
    for (let i = 0; i < 3; i++) this.hiss(c, 0.06, 0.12, 'bandpass', 2600 + i * 500, 1800, i * 0.045);
  }

  /** Rubber stamp + bright pair: an order taken. */
  stamp(): void {
    const c = this.ok('stamp', 0.15);
    if (!c) return;
    this.tone(c, 160, 0.14, 'sine', 0.35, 70);
    this.hiss(c, 0.07, 0.25, 'lowpass', 1400, 400);
    this.tone(c, 880, 0.12, 'triangle', 0.09, 0, 0.08);
    this.tone(c, 1320, 0.2, 'triangle', 0.09, 0, 0.16);
  }

  /** Short two-tone truck honk. */
  honk(happy: boolean): void {
    const c = this.ok('honk', 0.6);
    if (!c) return;
    const a = happy ? 466 : 330;
    const b = happy ? 587 : 294;
    this.tone(c, a, 0.16, 'square', 0.06);
    this.tone(c, a * 1.5, 0.16, 'sawtooth', 0.025);
    this.tone(c, b, 0.22, 'square', 0.06, 0, 0.2);
    this.tone(c, b * 1.5, 0.22, 'sawtooth', 0.025, 0, 0.2);
  }

  /** Reversing beeper. */
  beep(): void {
    const c = this.ok('beep', 0.5);
    if (!c) return;
    this.tone(c, 1040, 0.16, 'sine', 0.05);
  }

  /** Hot crop: a sizzle and a rising sting. */
  sizzle(): void {
    const c = this.ok('sizzle', 1);
    if (!c) return;
    this.hiss(c, 0.7, 0.22, 'highpass', 2000, 7000);
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(c, f, 0.16, 'square', 0.05, 0, 0.12 + i * 0.06));
  }

  /** Shortage / price-up alert. */
  ding(): void {
    const c = this.ok('ding', 0.6);
    if (!c) return;
    this.tone(c, 1175, 0.25, 'sine', 0.09);
    this.tone(c, 1568, 0.35, 'sine', 0.08, 0, 0.12);
  }

  /** Grain into the truck bed: a soft rising tick per delivered share. */
  fill(k: number): void {
    const c = this.ok('fill', 0.05);
    if (!c) return;
    const f = 520 * Math.pow(2, Math.min(1.5, k) * 1.2);
    this.tone(c, f, 0.07, 'triangle', 0.07, f * 1.3);
  }

  /** An order ran out of time: a soft falling pair (never harsh). */
  sad(): void {
    const c = this.ok('sad', 0.8);
    if (!c) return;
    this.tone(c, 494, 0.2, 'triangle', 0.08, 440);
    this.tone(c, 392, 0.32, 'triangle', 0.08, 330, 0.18);
  }
}
