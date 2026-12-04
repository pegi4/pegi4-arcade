// Agronomy sounds, synthesized on the shared Sfx context and bus: the boom's hydraulic
// hiss, the spray rush, spreader granule rattle, weeds popping up and wilting, and a
// little "uh-oh" when a field gets weeds.
import type { Sfx } from './sfx';

export class AgroSfx {
  private sfx: Sfx;
  private last = new Map<string, number>();

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private ok(key: string, gap: number): boolean {
    const c = this.sfx.ctx;
    if (!c || this.sfx.muted || c.state !== 'running' || !this.sfx.bus || !this.sfx.noiseBuf) return false;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -9) < gap) return false;
    this.last.set(key, t);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo = 0, delay = 0): void {
    const c = this.sfx.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, type: BiquadFilterType, freq: number, q: number, freqTo = 0, delay = 0, attack = 0.004): void {
    const c = this.sfx.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.sfx.noiseBuf;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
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
    src.stop(t + dur + 0.02);
  }

  /** Boom hydraulics: a falling hiss and a clack when the arms lock. */
  hiss(out: boolean): void {
    if (!this.ok('hiss', 0.3)) return;
    this.noise(0.75, 0.2, 'bandpass', out ? 2600 : 1500, 1.4, out ? 900 : 2400, 0, 0.05);
    this.tone(out ? 90 : 120, 0.3, 'sine', 0.12, out ? 60 : 160, 0.05);
    this.tone(1500, 0.05, 'square', 0.04, 1200, 0.72);
    this.noise(0.05, 0.14, 'highpass', 3500, 0.8, 0, 0.72);
  }

  /** Nozzle rush while spraying (call every frame; rate-limited into a soft loop). */
  spray(): void {
    if (!this.ok('spray', 0.11)) return;
    this.noise(0.16, 0.05, 'highpass', 6000 + Math.random() * 1500, 0.7, 0, 0, 0.03);
  }

  /** Granules ticking off the spinning discs. */
  rattle(): void {
    if (!this.ok('rattle', 0.05)) return;
    this.noise(0.035, 0.08, 'bandpass', 3200 + Math.random() * 2400, 3);
    if (Math.random() < 0.3) this.tone(2600 + Math.random() * 1600, 0.02, 'sine', 0.025);
  }

  /** A weed pops out of the soil. */
  pop(): void {
    if (!this.ok('wpop', 0.07)) return;
    const f = 260 + Math.random() * 120;
    this.tone(f, 0.12, 'sine', 0.09, f * 2.2);
  }

  /** Weeds wilting under the spray: a soft "pfft" with a falling squeak. */
  wilt(): void {
    if (!this.ok('wilt', 0.08)) return;
    const f = 900 + Math.random() * 300;
    this.tone(f, 0.16, 'triangle', 0.06, f * 0.35);
    this.noise(0.09, 0.1, 'bandpass', 1800, 2, 600);
  }

  /** A field just got weeds: two notes down, a wobble. */
  alarm(): void {
    if (!this.ok('walarm', 1.5)) return;
    this.tone(523, 0.16, 'square', 0.05, 0, 0);
    this.tone(392, 0.32, 'square', 0.05, 370, 0.16);
    this.tone(196, 0.36, 'sine', 0.12, 150, 0.16);
  }

  /** Rotation bonus sparkle: a bright rising triad. */
  bright(): void {
    if (!this.ok('bright', 0.5)) return;
    [659, 831, 988, 1319].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.08, 0, i * 0.06));
  }

  /** Tired soil: a low sigh. */
  sigh(): void {
    if (!this.ok('sigh', 0.8)) return;
    this.tone(330, 0.45, 'sine', 0.1, 196);
  }
}
