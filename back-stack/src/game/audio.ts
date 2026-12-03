// Fully procedural SFX via the Web Audio API — no audio files.
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;
  private popStep = 0;
  private lastPop = 0;
  private lastPlay = new Map<string, number>();
  private birdT = 4;

  constructor() {
    // Touch "pointerdown" is not a user-activation event in every browser;
    // keep trying on activation events until the context is running.
    const tryUnlock = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.removeEventListener(ev, tryUnlock, true);
      }
    };
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, tryUnlock, { capture: true, passive: true });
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
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }
  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ok(key: string, minGap: number): boolean {
    if (!this.ctx || this.muted) return false;
    const t = this.ctx.currentTime;
    const last = this.lastPlay.get(key) ?? -1;
    if (t - last < minGap) return false;
    this.lastPlay.set(key, t);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0, attack = 0.004): void {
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
    g.connect(this.master!);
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
    g.connect(this.master!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Pitch climbs a pentatonic scale for rapid successive pops. */
  pop(): void {
    if (!this.ok('pop', 0.025)) return;
    const now = this.ctx!.currentTime;
    if (now - this.lastPop > 0.7) this.popStep = 0;
    this.lastPop = now;
    const scale = [0, 2, 4, 7, 9];
    const st = this.popStep++;
    const semis = scale[st % 5] + 12 * Math.floor(st / 5);
    const f = 420 * Math.pow(2, Math.min(semis, 30) / 12);
    this.tone(f, 0.09, 'triangle', 0.22, f * 1.5);
    this.tone(f * 2, 0.05, 'sine', 0.06);
  }

  drop(): void {
    if (!this.ok('drop', 0.03)) return;
    const f = 300 + Math.random() * 60;
    this.tone(f, 0.08, 'triangle', 0.18, f * 0.6);
  }

  chop(): void {
    if (!this.ok('chop', 0.05)) return;
    this.tone(150, 0.12, 'sine', 0.5, 55);
    this.noise(0.08, 0.35, 'bandpass', 1800, 1.2);
    this.noise(0.05, 0.25, 'highpass', 4000, 0.7);
  }

  mine(): void {
    if (!this.ok('mine', 0.05)) return;
    this.tone(900 + Math.random() * 200, 0.12, 'square', 0.06, 700);
    this.tone(1800, 0.08, 'sine', 0.1);
    this.noise(0.06, 0.3, 'highpass', 3000, 1);
  }

  fell(): void {
    if (!this.ok('fell', 0.1)) return;
    this.noise(0.35, 0.18, 'bandpass', 500, 4, 0, 200);
    this.tone(90, 0.3, 'sine', 0.55, 40, 0.18);
    this.noise(0.2, 0.25, 'lowpass', 600, 1, 0.18);
  }

  /** Rising arpeggio + shimmer: FRENZY start. */
  frenzy(): void {
    if (!this.ok('frenzy', 0.5)) return;
    const notes = [523, 659, 784, 1047, 1319, 1568];
    notes.forEach((f, i) => this.tone(f, 0.18, 'square', 0.07, f * 1.01, i * 0.05));
    this.tone(196, 0.6, 'sawtooth', 0.08, 392, 0.05);
    this.noise(0.6, 0.12, 'highpass', 6000, 0.7, 0.1);
  }

  /** Punchy high hit for critical strikes. */
  crit(): void {
    if (!this.ok('crit', 0.06)) return;
    this.tone(1600, 0.09, 'square', 0.08, 2400);
    this.tone(880, 0.16, 'triangle', 0.16, 1760, 0.02);
    this.noise(0.08, 0.3, 'highpass', 5000, 0.8);
  }

  /** Big win: fanfare + coin shower. */
  jackpot(): void {
    if (!this.ok('jackpot', 0.4)) return;
    const notes = [784, 988, 1175, 1568];
    notes.forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, undefined, i * 0.08));
    this.tone(2093, 0.5, 'sine', 0.1, undefined, 0.34);
    for (let i = 0; i < 10; i++) {
      const f = 1300 + Math.random() * 900;
      this.tone(f, 0.12, 'sine', 0.06, undefined, 0.15 + i * 0.06);
    }
  }

  /** Firework rocket: rising whistle + hiss. */
  fwLaunch(): void {
    if (!this.ok('fwl', 0.06)) return;
    const f = 500 + Math.random() * 300;
    this.tone(f, 0.95, 'sine', 0.035, f * 3.2, 0, 0.05);
    this.noise(0.5, 0.06, 'highpass', 3000, 0.7, 0, 7000);
  }

  /** Firework burst: deep thump + rolling noise (+ crackle tail). */
  fwBoom(crackle: boolean): void {
    if (!this.ok('fwb', 0.05)) return;
    this.tone(70 + Math.random() * 30, 0.7, 'sine', 0.45, 32);
    this.noise(1.1, 0.42, 'lowpass', 1800, 0.8, 0, 160);
    this.noise(0.25, 0.18, 'highpass', 2500, 0.7);
    if (crackle) for (let i = 0; i < 14; i++) this.noise(0.03, 0.12, 'highpass', 4000 + Math.random() * 3000, 1, 0.55 + Math.random() * 0.8);
  }

  fwCrackle(): void {
    if (!this.ok('fwc', 0.025)) return;
    this.noise(0.035, 0.1, 'highpass', 4500 + Math.random() * 3000, 1);
  }

  /** Combo tick, pitch climbs with the combo level. */
  combo(level: number): void {
    if (!this.ok('combo', 0.08)) return;
    const f = 660 * Math.pow(2, Math.min(level, 12) / 6);
    this.tone(f, 0.14, 'square', 0.07, f * 1.5);
    this.tone(f * 1.5, 0.2, 'sine', 0.08, undefined, 0.05);
  }

  coin(): void {
    if (!this.ok('coin', 0.03)) return;
    const d = 1 + (Math.random() - 0.5) * 0.04;
    this.tone(1318 * d, 0.12, 'sine', 0.16);
    this.tone(1976 * d, 0.22, 'sine', 0.12, undefined, 0.05);
  }

  hit(): void {
    if (!this.ok('hit', 0.04)) return;
    this.tone(220, 0.1, 'square', 0.14, 90);
    this.noise(0.09, 0.4, 'lowpass', 2500, 1);
  }

  hurt(): void {
    if (!this.ok('hurt', 0.15)) return;
    this.tone(260, 0.18, 'sawtooth', 0.12, 120);
  }

  enemyDie(): void {
    if (!this.ok('die', 0.05)) return;
    this.tone(700, 0.25, 'square', 0.08, 140);
    this.noise(0.25, 0.2, 'bandpass', 900, 2, 0.02, 300);
  }

  arrow(): void {
    if (!this.ok('arrow', 0.06)) return;
    this.noise(0.14, 0.18, 'bandpass', 2500, 3, 0, 900);
    this.tone(500, 0.05, 'triangle', 0.08, 300);
  }

  catapult(): void {
    if (!this.ok('cata', 0.1)) return;
    this.tone(110, 0.2, 'sine', 0.4, 60);
    this.noise(0.2, 0.2, 'lowpass', 800, 1);
  }

  boom(): void {
    if (!this.ok('boom', 0.08)) return;
    this.tone(80, 0.4, 'sine', 0.6, 35);
    this.noise(0.35, 0.4, 'lowpass', 1200, 1, 0, 200);
  }

  unlock2(): void {
    if (!this.ok('unlock', 0.2)) return;
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this.tone(n, 0.35, 'triangle', 0.18, undefined, i * 0.07));
    this.noise(0.6, 0.06, 'highpass', 6000, 0.5, 0.2);
  }

  upgrade(): void {
    if (!this.ok('upg', 0.08)) return;
    this.tone(400, 0.3, 'triangle', 0.2, 1200);
    this.tone(800, 0.25, 'sine', 0.1, 1600, 0.08);
    this.tone(1568, 0.3, 'sine', 0.08, undefined, 0.22);
  }

  deny(): void {
    if (!this.ok('deny', 0.2)) return;
    this.tone(180, 0.12, 'square', 0.08);
    this.tone(140, 0.16, 'square', 0.08, undefined, 0.1);
  }

  /** Somebody new steps out: two low drums and a rising sting. */
  reveal(): void {
    if (!this.ok('reveal', 1)) return;
    for (const d of [0, 0.22]) this.tone(90, 0.3, 'sine', 0.5, 42, d);
    this.tone(220, 0.5, 'sawtooth', 0.07, 330, 0.44);
    this.tone(330, 0.6, 'triangle', 0.1, 494, 0.5);
  }

  /** A blade on a shield. */
  clang(): void {
    if (!this.ok('clang', 0.09)) return;
    this.tone(1240, 0.18, 'square', 0.05, 1100);
    this.tone(1870, 0.25, 'triangle', 0.09, 1700);
    this.noise(0.05, 0.22, 'highpass', 3800, 0.8);
  }

  hurl(): void {
    if (!this.ok('hurl', 0.15)) return;
    this.noise(0.4, 0.16, 'bandpass', 500, 1.2, 0, 1500);
  }

  /** Fire catches. */
  fire(): void {
    if (!this.ok('fire', 0.12)) return;
    this.noise(0.6, 0.32, 'lowpass', 900, 0.8, 0, 250);
    for (let i = 0; i < 6; i++) this.noise(0.03, 0.1, 'highpass', 3000, 1, 0.1 + Math.random() * 0.5);
  }

  /** … and goes out. */
  hiss(): void {
    if (!this.ok('hiss', 0.3)) return;
    this.noise(0.8, 0.2, 'highpass', 5200, 0.6, 0, 2200);
  }

  /** A Shaman's chant. */
  chime(): void {
    if (!this.ok('chime', 0.3)) return;
    [392, 523, 622].forEach((f, i) => this.tone(f, 0.5, 'sine', 0.07, f * 1.02, i * 0.06, 0.03));
  }

  /** A wolf far away: night falls. */
  howl(): void {
    if (!this.ok('howl', 4)) return;
    this.tone(300, 1.5, 'sine', 0.13, 620, 0, 0.3);
    this.tone(620, 1.4, 'sine', 0.12, 260, 1.2, 0.1);
    this.tone(225, 1.5, 'triangle', 0.05, 470, 0.5, 0.3);
  }

  /** The dead. */
  groan(): void {
    if (!this.ok('groan', 0.5)) return;
    const f = 70 + Math.random() * 45;
    this.tone(f, 0.9, 'sawtooth', 0.075, f * 0.6, 0, 0.18);
    this.noise(0.8, 0.05, 'bandpass', 380 + Math.random() * 200, 4, 0.05, 220);
  }

  private drumT = 0;
  /** Under a Night Horde: a slow drum and groans; no birds. */
  night(dt: number): void {
    if (!this.ctx || this.muted) return;
    this.drumT -= dt;
    if (this.drumT > 0) return;
    this.drumT = 1.25;
    this.tone(62, 0.34, 'sine', 0.36, 34);
    this.tone(58, 0.3, 'sine', 0.2, 34, 0.26);
    this.tone(98, 1.3, 'triangle', 0.028, 97, 0, 0.4);
    this.tone(104, 1.3, 'triangle', 0.028, 103, 0, 0.4);
    if (Math.random() < 0.6) this.groan();
  }

  /** Two-tone alarm bell. */
  alarm(): void {
    if (!this.ok('alarm', 1.5)) return;
    for (let i = 0; i < 4; i++) this.tone(i % 2 ? 660 : 880, 0.16, 'triangle', 0.16, undefined, i * 0.17);
  }

  /** A raid is coming: two pairs of low drums. */
  drums(): void {
    if (!this.ok('drums', 3)) return;
    for (const d of [0, 0.2, 0.75, 0.95]) {
      this.tone(96, 0.28, 'sine', 0.42, 44, d);
      this.noise(0.05, 0.12, 'lowpass', 700, 1, d);
    }
  }

  /** Blows on wood, somewhere out of sight. */
  knock(): void {
    if (!this.ok('knock', 1)) return;
    for (const d of [0, 0.16, 0.32]) this.tone(190, 0.1, 'triangle', 0.22, 110, d);
  }

  /** Nothing got through: a short fanfare. */
  fanfare(): void {
    if (!this.ok('fanfare', 2)) return;
    const notes: Array<[number, number, number]> = [[392, 0, 0.16], [523, 0.14, 0.16], [659, 0.28, 0.16], [784, 0.42, 0.55], [1046, 0.42, 0.55]];
    for (const [f, d, l] of notes) {
      this.tone(f, l, 'triangle', 0.17, undefined, d, 0.01);
      this.tone(f / 2, l, 'sawtooth', 0.035, undefined, d, 0.01);
    }
  }

  horn(): void {
    if (!this.ok('horn', 1)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(146, t);
    o.frequency.linearRampToValueAtTime(174, t + 0.25);
    lfo.frequency.value = 5;
    lg.gain.value = 3;
    lfo.connect(lg);
    lg.connect(o.frequency);
    f.type = 'lowpass';
    f.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.15);
    g.gain.setValueAtTime(0.22, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    o.connect(f);
    f.connect(g);
    g.connect(this.master!);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.6);
    lfo.stop(t + 1.6);
  }

  /** An item lands in the Spire: a bell that climbs as the stage fills up (k 0..1). */
  spireItem(k: number): void {
    if (!this.ok('spire', 0.035)) return;
    const scale = [0, 2, 4, 7, 9];
    const st = Math.round(Math.max(0, Math.min(1, k)) * 14) + ((Math.random() * 2) | 0);
    const f = 294 * Math.pow(2, (scale[st % 5] + 12 * Math.floor(st / 5)) / 12);
    this.tone(f, 0.16, 'triangle', 0.16);
    this.tone(f * 2.76, 0.09, 'sine', 0.045);
    this.tone(120, 0.05, 'sine', 0.16, 70);
  }

  /** The finished segment winds up … */
  spireRise(): void {
    if (!this.ok('spireRise', 0.4)) return;
    this.tone(110, 1.0, 'sawtooth', 0.07, 660, 0, 0.3);
    this.tone(165, 1.0, 'triangle', 0.1, 990, 0, 0.3);
    this.noise(1.0, 0.1, 'bandpass', 500, 1.5, 0, 5000);
    for (let i = 0; i < 12; i++) this.tone(523 * Math.pow(2, i / 6), 0.1, 'sine', 0.05, undefined, 0.1 + i * 0.07);
  }

  /** … and slams down: thump, gong and a chord (richer for a blueprint). */
  spireSlam(big: boolean): void {
    if (!this.ok('spireSlam', 0.3)) return;
    this.tone(64, 0.7, 'sine', 0.75, 28);
    this.noise(0.3, 0.45, 'lowpass', 1400, 1, 0, 180);
    for (const [f, v] of [[196, 0.13], [293, 0.08], [417, 0.06], [588, 0.05], [811, 0.03]] as const) this.tone(f, 2.2, 'sine', v, f * 0.995, 0.01);
    const chord = big ? [523, 659, 784, 1047, 1319, 1568] : [523, 659, 784, 1047];
    chord.forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.13, undefined, 0.16 + i * 0.07));
    this.noise(0.9, 0.06, 'highpass', 6500, 0.6, 0.2);
  }

  tick(): void {
    if (!this.ok('tick', 0.5)) return;
    this.tone(1100, 0.05, 'square', 0.05);
  }

  /** Ambient birdsong; call every frame. */
  ambient(dt: number): void {
    if (!this.ctx || this.muted) return;
    this.birdT -= dt;
    if (this.birdT > 0) return;
    this.birdT = 3 + Math.random() * 6;
    const base = 2200 + Math.random() * 1400;
    const n = 2 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) this.tone(base * (1 + Math.random() * 0.2), 0.09, 'sine', 0.025, base * 1.3, i * 0.11);
  }
}
