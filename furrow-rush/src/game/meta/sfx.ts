// Meta module sounds, synthesised on the shared Sfx context and bus (so the master
// volume and mute apply): trophy chime, star ding, chest open, paint spray, page flip.
import type { Sfx } from '../audio/sfx';

export class MetaSfx {
  private sfx: Sfx;
  private last = new Map<string, number>();

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private ok(key: string, gap: number): AudioContext | null {
    const c = this.sfx.ctx;
    if (!c || !this.sfx.bus || this.sfx.muted || c.state !== 'running') return null;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -1) < gap) return null;
    this.last.set(key, t);
    return c;
  }

  private tone(c: AudioContext, f: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo = 0): void {
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(c: AudioContext, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, delay = 0, q = 0.8): void {
    if (!this.sfx.noiseBuf) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.sfx.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx.bus!);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  /** Achievement: a bright bell arpeggio with a shimmer tail. */
  trophy(): void {
    const c = this.ok('trophy', 0.5);
    if (!c) return;
    const notes = [659, 880, 1109, 1319];
    notes.forEach((f, i) => {
      this.tone(c, f, 0.45, 'triangle', 0.13, i * 0.07);
      this.tone(c, f * 2, 0.3, 'sine', 0.04, i * 0.07 + 0.01);
    });
    this.tone(c, 1760, 0.9, 'sine', 0.08, 0.3);
    for (let i = 0; i < 6; i++) this.tone(c, 2200 + Math.random() * 1400, 0.1, 'sine', 0.035, 0.32 + i * 0.05);
  }

  /** One star landing (pitch climbs with `i`). */
  star(i: number): void {
    const c = this.ok('star' + (i % 6), 0.05);
    if (!c) return;
    const f = 988 * Math.pow(2, Math.min(i, 10) / 5);
    this.tone(c, f, 0.18, 'sine', 0.1);
    this.tone(c, f * 1.5, 0.22, 'triangle', 0.05, 0.04);
  }

  /** Almanac mastery: a rising sweep into a major chord. */
  mastery(): void {
    const c = this.ok('mastery', 1);
    if (!c) return;
    this.tone(c, 330, 0.5, 'triangle', 0.12, 0, 990);
    for (const [f, d] of [[523, 0.35], [659, 0.42], [784, 0.49], [1046, 0.56]] as const) {
      this.tone(c, f, 0.8, 'triangle', 0.11, d);
      this.tone(c, f / 2, 0.8, 'sawtooth', 0.02, d);
    }
    for (let i = 0; i < 8; i++) this.tone(c, 1500 + Math.random() * 1500, 0.12, 'sine', 0.04, 0.6 + i * 0.06);
  }

  /** Daily task ticked off. */
  task(): void {
    const c = this.ok('task', 0.3);
    if (!c) return;
    this.tone(c, 784, 0.14, 'square', 0.05);
    this.tone(c, 1175, 0.3, 'triangle', 0.11, 0.08);
  }

  /** Chest: wooden creak, latch clunk, then a burst. */
  chest(): void {
    const c = this.ok('chest', 0.8);
    if (!c) return;
    this.tone(c, 140, 0.35, 'sawtooth', 0.05, 0, 220);
    this.hiss(c, 0.3, 0.12, 'bandpass', 600, 900, 0, 3);
    this.tone(c, 110, 0.12, 'sine', 0.3, 0.32, 60);
    const notes = [523, 659, 784, 1046, 1319, 1568];
    notes.forEach((f, i) => this.tone(c, f, 0.35, 'triangle', 0.12, 0.4 + i * 0.06));
    for (let i = 0; i < 12; i++) this.tone(c, 1300 + Math.random() * 1200, 0.12, 'sine', 0.05, 0.55 + i * 0.05);
  }

  /** Paint spray hiss and a sparkle. */
  spray(): void {
    const c = this.ok('spray', 0.4);
    if (!c) return;
    this.hiss(c, 0.55, 0.22, 'highpass', 3000, 6000);
    this.hiss(c, 0.35, 0.12, 'bandpass', 1800, 1200, 0.15, 1.2);
    this.tone(c, 1568, 0.25, 'sine', 0.08, 0.5);
    this.tone(c, 2093, 0.4, 'sine', 0.07, 0.58);
  }

  /** Book opens / page turns. */
  page(): void {
    const c = this.ok('page', 0.25);
    if (!c) return;
    this.hiss(c, 0.22, 0.14, 'bandpass', 2500, 900, 0, 1.4);
    this.tone(c, 520, 0.12, 'sine', 0.04, 0.05, 700);
  }

  /** Soft tap for tabs and buttons. */
  tap(): void {
    const c = this.ok('tap', 0.04);
    if (!c) return;
    this.tone(c, 880, 0.06, 'sine', 0.07, 0, 1200);
  }
}
