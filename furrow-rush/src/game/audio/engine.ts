// One persistent engine voice per vehicle type plus work loops (DESIGN §10).
// Everything is built once after audio unlock and only steered with setTargetAtTime.
import type { Sfx } from './sfx';

interface Voice {
  saw: OscillatorNode;
  sub: OscillatorNode;
  lp: BiquadFilterNode;
  gain: GainNode;
}

interface Loop {
  gain: GainNode;
  filter: BiquadFilterNode;
}

export interface EngineInput {
  active: string;
  /** 0..1 throttle/speed. */
  rpm: number;
  load: boolean;
  /** Turning hard (dip). */
  turn: number;
  reel: number;
  pouring: boolean;
  tilling: boolean;
}

export class EngineVoice {
  private sfx: Sfx;
  private built = false;
  private voices: Record<string, Voice> = {};
  private whirr: Loop | null = null;
  private whirrAm: GainNode | null = null;
  private whirrLfo: OscillatorNode | null = null;
  private pour: Loop | null = null;
  private hiss: Loop | null = null;
  private wind: Loop | null = null;

  constructor(sfx: Sfx) {
    this.sfx = sfx;
  }

  private build(): void {
    const ctx = this.sfx.ctx;
    if (!ctx || !this.sfx.bus || !this.sfx.amb || !this.sfx.noiseBuf) return;
    this.built = true;
    const out = this.sfx.bus;
    const voice = (): Voice => {
      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      const subG = ctx.createGain();
      subG.gain.value = 0.9;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      lp.Q.value = 1.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      saw.connect(lp);
      sub.connect(subG);
      subG.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      saw.start();
      sub.start();
      return { saw, sub, lp, gain };
    };
    this.voices.tractor = voice();
    this.voices.combine = voice();
    const loop = (type: BiquadFilterType, freq: number, q: number, dest: AudioNode): Loop => {
      const src = ctx.createBufferSource();
      src.buffer = this.sfx.noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start();
      return { gain, filter };
    };
    // combine whirr: bandpass noise amplitude-modulated at the reel speed
    this.whirrAm = ctx.createGain();
    this.whirrAm.gain.value = 0.6;
    this.whirrAm.connect(out);
    this.whirr = loop('bandpass', 900, 2, this.whirrAm);
    this.whirrLfo = ctx.createOscillator();
    this.whirrLfo.frequency.value = 3;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.35;
    this.whirrLfo.connect(lfoG);
    lfoG.connect(this.whirrAm.gain);
    this.whirrLfo.start();
    // grain pour with an 8 Hz flutter
    const pourOut = ctx.createGain();
    pourOut.gain.value = 0.7;
    pourOut.connect(out);
    this.pour = loop('lowpass', 2200, 0.8, pourOut);
    const fl = ctx.createOscillator();
    fl.frequency.value = 8;
    const flG = ctx.createGain();
    flG.gain.value = 0.3;
    fl.connect(flG);
    flG.connect(pourOut.gain);
    fl.start();
    this.hiss = loop('highpass', 2600, 0.7, out);
    this.wind = loop('lowpass', 380, 0.6, this.sfx.amb);
    this.wind.gain.gain.value = 0.05;
  }

  update(dt: number, s: EngineInput): void {
    if (!this.built) this.build();
    const ctx = this.sfx.ctx;
    if (!this.built || !ctx) return;
    void dt;
    const t = ctx.currentTime;
    const tc = 0.08;
    for (const id of ['tractor', 'combine']) {
      const v = this.voices[id];
      const on = s.active === id;
      const tractor = id === 'tractor';
      const lo = tractor ? 42 : 34;
      const hi = tractor ? 115 : 90;
      let f = lo + (hi - lo) * s.rpm + (s.load && on ? 15 : 0) - s.turn * 8;
      if (!on) f = lo;
      v.saw.frequency.setTargetAtTime(f, t, tc);
      v.sub.frequency.setTargetAtTime(f / 2, t, tc);
      v.lp.frequency.setTargetAtTime(600 + 800 * (on ? s.rpm : 0), t, tc);
      v.gain.gain.setTargetAtTime(on ? 0.05 + 0.05 * s.rpm : 0.012, t, 0.2);
    }
    const combineOn = s.active === 'combine';
    this.whirr!.gain.gain.setTargetAtTime(combineOn ? 0.03 + 0.07 * Math.min(1, s.reel) : 0, t, 0.15);
    this.whirrLfo!.frequency.setTargetAtTime(2 + 6 * Math.min(1, s.reel), t, 0.2);
    this.pour!.gain.gain.setTargetAtTime(s.pouring ? 0.22 : 0, t, 0.08);
    this.hiss!.gain.gain.setTargetAtTime(s.tilling ? 0.05 : 0, t, 0.1);
  }
}
