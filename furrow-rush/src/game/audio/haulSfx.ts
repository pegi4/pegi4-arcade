// Haul sounds on the shared synth bus: a deep diesel voice for the truck (with a
// turbo whistle), air-brake hiss, tipper hydraulics, the truck's two-tone horn,
// the freight train's whistle and chuffs, and a silo elevator rattle.
import type { Sfx } from './sfx';

interface Voice {
  saw: OscillatorNode;
  sub: OscillatorNode;
  lp: BiquadFilterNode;
  gain: GainNode;
  turbo: OscillatorNode;
  turboG: GainNode;
}

export class HaulAudio {
  private sfx: Sfx;
  private v: Voice | null = null;
  private last = new Map<string, number>();

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private ready(): AudioContext | null {
    const c = this.sfx.ctx;
    if (!c || !this.sfx.bus || !this.sfx.noiseBuf || c.state !== 'running') return null;
    return c;
  }

  private ok(key: string, gap: number): AudioContext | null {
    const c = this.ready();
    if (!c || this.sfx.muted) return null;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -9) < gap) return null;
    this.last.set(key, t);
    return c;
  }

  private build(c: AudioContext): Voice {
    const saw = c.createOscillator();
    saw.type = 'sawtooth';
    const sub = c.createOscillator();
    sub.type = 'square';
    const subG = c.createGain();
    subG.gain.value = 0.5;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    lp.Q.value = 2.2;
    const gain = c.createGain();
    gain.gain.value = 0;
    saw.connect(lp);
    sub.connect(subG);
    subG.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfx.bus!);
    const turbo = c.createOscillator();
    turbo.type = 'sine';
    turbo.frequency.value = 1800;
    const turboG = c.createGain();
    turboG.gain.value = 0;
    turbo.connect(turboG);
    turboG.connect(this.sfx.bus!);
    saw.start();
    sub.start();
    turbo.start();
    return { saw, sub, lp, gain, turbo, turboG };
  }

  /** Persistent diesel voice: loud while driven, a low idle while parked, silent unowned. */
  engine(owned: boolean, active: boolean, rpm: number): void {
    const c = this.ready();
    if (!c) return;
    if (!this.v) {
      if (!owned) return;
      this.v = this.build(c);
    }
    const v = this.v;
    const t = c.currentTime;
    const f = active ? 30 + 48 * rpm : 30;
    v.saw.frequency.setTargetAtTime(f, t, 0.1);
    v.sub.frequency.setTargetAtTime(f / 2, t, 0.1);
    v.lp.frequency.setTargetAtTime(380 + 900 * (active ? rpm : 0), t, 0.1);
    v.gain.gain.setTargetAtTime(!owned ? 0 : active ? 0.055 + 0.05 * rpm : 0.01, t, 0.2);
    v.turbo.frequency.setTargetAtTime(1500 + 1400 * rpm, t, 0.3);
    v.turboG.gain.setTargetAtTime(active ? 0.006 * rpm * rpm : 0, t, 0.3);
  }

  private noise(c: AudioContext, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, delay = 0): void {
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.sfx.noiseBuf;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t);
    fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl);
    fl.connect(g);
    g.connect(this.sfx.bus!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  private tone(c: AudioContext, f0: number, f1: number, dur: number, type: OscillatorType, vol: number, delay = 0, attack = 0.02): void {
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx.bus!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Pssh: air brakes when the truck stops. */
  airBrake(): void {
    const c = this.ok('brake', 0.8);
    if (c) this.noise(c, 0.55, 0.16, 'highpass', 3500, 1800, 0.6);
  }

  /** Tipper rams: a rising hydraulic whine (or falling when the bed lowers). */
  hydraulic(up: boolean): void {
    const c = this.ok('hyd', 0.5);
    if (!c) return;
    this.tone(c, up ? 150 : 260, up ? 270 : 140, 0.65, 'sawtooth', 0.035);
    this.noise(c, 0.6, 0.05, 'bandpass', up ? 700 : 1100, up ? 1200 : 600, 4);
  }

  /** Deep two-tone truck horn (lower than the combine's). */
  horn(): void {
    const c = this.ok('thorn', 1);
    if (!c) return;
    this.tone(c, 147, 147, 0.55, 'sawtooth', 0.07, 0, 0.03);
    this.tone(c, 185, 185, 0.55, 'sawtooth', 0.06, 0, 0.03);
    this.tone(c, 147, 147, 0.7, 'sawtooth', 0.07, 0.65, 0.03);
    this.tone(c, 185, 185, 0.7, 'sawtooth', 0.06, 0.65, 0.03);
  }

  /** Freight train whistle: a chord with a little droop. */
  whistle(long = false): void {
    const c = this.ok('whistle', 1.5);
    if (!c) return;
    const d = long ? 1.3 : 0.6;
    for (const f of [587, 740, 880]) {
      this.tone(c, f, f * 0.985, d, 'triangle', 0.05, 0, 0.06);
      if (long) this.tone(c, f, f * 0.98, 0.5, 'triangle', 0.045, d + 0.18, 0.05);
    }
    this.noise(c, d, 0.03, 'bandpass', 2400, 2200, 3);
  }

  /** One diesel chuff of the departing loco. */
  chuff(vol = 1): void {
    const c = this.ok('chuff', 0.12);
    if (c) this.noise(c, 0.22, 0.12 * vol, 'lowpass', 600, 200, 1.2);
  }

  /** Bucket elevator rattle while the silo takes grain. */
  rattle(): void {
    const c = this.ok('rattle', 0.09);
    if (c) this.noise(c, 0.06, 0.05, 'bandpass', 1600 + Math.random() * 600, 900, 3);
  }
}

const shared = new WeakMap<Sfx, HaulAudio>();

/** One HaulAudio per synth (the truck, silo and depot systems share it). */
export function haulAudio(sfx: Sfx): HaulAudio {
  let a = shared.get(sfx);
  if (!a) {
    a = new HaulAudio(sfx);
    shared.set(sfx, a);
  }
  return a;
}
