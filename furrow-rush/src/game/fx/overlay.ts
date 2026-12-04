// DOM overlay for crisp floating numbers (copied from back-stack and trimmed).
// Elements are pooled and moved with transforms only (no layout thrash). A float
// can also be "held": a live tally that follows a world point and climbs, then is
// released into a normal rising pop.
import * as THREE from 'three';

export type FloatKind = 'gold' | 'cash' | 'bad' | 'info' | 'big' | 'crit' | 'perfect' | 'work' | 'seed' | 'xp' | 'tier0' | 'tier1' | 'tier2' | 'tier3' | 'tier4';

interface Float {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  t: number;
  max: number;
  active: boolean;
  rise: number;
  /** Held tallies stay at full size until released. */
  held: boolean;
  /** Bumped on every tally change (a little pop). */
  pump: number;
  /** Hold slot while held, else -1. */
  slot: number;
}

const HOLD_SLOTS = 4;

export class Overlay {
  root: HTMLDivElement;
  private floats: Float[] = [];
  private holds: Array<Float | null> = [];
  /** Per slot: a fresh tally stays hidden this long after the last release, so the
   * next row's number never sits on top of the one rising away. */
  private quiet = new Float32Array(HOLD_SLOTS);
  private v = new THREE.Vector3();
  private w = 1;
  private h = 1;
  private px = 0;
  private py = 0;
  private pvis = false;
  /** Big screens: floats grow with the HUD zoom. */
  private zoom = 1;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'overlay';
    parent.appendChild(this.root);
    for (let i = 0; i < 40; i++) {
      const el = document.createElement('div');
      el.className = 'float-text';
      el.style.display = 'none';
      this.root.appendChild(el);
      this.floats.push({ el, pos: new THREE.Vector3(), t: 0, max: 1, active: false, rise: 1.6, held: false, pump: 0, slot: -1 });
    }
    for (let i = 0; i < HOLD_SLOTS; i++) this.holds.push(null);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.zoom = w >= 1200 && h >= 760 ? 1.4 : 1;
  }

  private project(p: THREE.Vector3, cam: THREE.Camera): void {
    this.v.copy(p).project(cam);
    this.px = (this.v.x * 0.5 + 0.5) * this.w;
    this.py = (-this.v.y * 0.5 + 0.5) * this.h;
    this.pvis = this.v.z < 1;
  }

  private take(): Float {
    let oldest: Float | null = null;
    for (const c of this.floats) {
      if (!c.active) return c;
      if (!c.held && (!oldest || c.t > oldest.t)) oldest = c;
    }
    return oldest ?? this.floats[0];
  }

  private setKind(f: Float, text: string, kind: FloatKind): void {
    if (f.el.textContent !== text) f.el.textContent = text;
    const cls = `float-text ft-${kind}`;
    if (f.el.className !== cls) f.el.className = cls;
  }

  /** A rising pop. `delay` seconds before it appears (staggered moments). */
  text(x: number, y: number, z: number, text: string, kind: FloatKind = 'gold', delay = 0): void {
    const f = this.take();
    f.active = true;
    f.held = false;
    f.t = -delay;
    f.max = kind === 'big' || kind === 'perfect' || kind.startsWith('tier') ? 1.6 : kind === 'work' || kind === 'seed' ? 0.8 : 1.0;
    f.rise = kind === 'big' || kind.startsWith('tier') ? 2.4 : 1.6;
    f.pos.set(x, y, z);
    this.setKind(f, text, kind);
    f.el.style.display = delay > 0 ? 'none' : 'block';
  }

  /** Live tally in `slot`: follows (x,y,z); a new text pumps it. */
  hold(slot: number, x: number, y: number, z: number, text: string, kind: FloatKind): void {
    let f = this.holds[slot];
    if (!f) {
      f = this.take();
      this.holds[slot] = f;
      f.active = true;
      f.held = true;
      f.t = 0;
      f.max = 1;
      f.rise = 0;
      f.pump = 1;
      f.slot = slot;
      f.el.style.display = 'block';
      f.el.style.opacity = this.quiet[slot] > 0 ? '0' : '1';
    }
    if (f.el.textContent !== text) f.pump = 1;
    f.pos.set(x, y, z);
    this.setKind(f, text, kind);
  }

  /** Move a live tally without touching its text. */
  moveHold(slot: number, x: number, y: number, z: number): void {
    const f = this.holds[slot];
    if (f) f.pos.set(x, y, z);
  }

  /** Is a tally live in `slot`? */
  holding(slot: number): boolean {
    return this.holds[slot] !== null;
  }

  /** End the tally: it pops into `text` and rises away (or just fades when text is empty). */
  release(slot: number, text: string, kind: FloatKind): void {
    const f = this.holds[slot];
    if (!f) return;
    this.holds[slot] = null;
    this.quiet[slot] = 0.55;
    f.held = false;
    f.slot = -1;
    if (!text) {
      f.t = 0.7;
      f.max = 1;
      return;
    }
    this.setKind(f, text, kind);
    f.t = 0;
    f.max = 1.7;
    f.rise = 2.6;
  }

  update(dt: number, cam: THREE.Camera): void {
    for (let i = 0; i < HOLD_SLOTS; i++) {
      if (this.quiet[i] <= 0) continue;
      this.quiet[i] -= dt;
      const f = this.holds[i];
      if (this.quiet[i] <= 0 && f) {
        f.el.style.opacity = '1';
        f.pump = 1;
      }
    }
    for (const f of this.floats) {
      if (!f.active) continue;
      if (f.held) {
        f.pump = Math.max(0, f.pump - dt * 6);
        this.project(f.pos, cam);
        if (!this.pvis) continue;
        const s = (1 + f.pump * 0.25) * this.zoom;
        f.el.style.transform = `translate3d(${this.px.toFixed(1)}px, ${this.py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        continue;
      }
      const was = f.t;
      f.t += dt;
      if (f.t < 0) continue;
      if (was < 0) f.el.style.display = 'block';
      const k = f.t / f.max;
      if (k >= 1) {
        f.active = false;
        f.el.style.display = 'none';
        continue;
      }
      this.v.copy(f.pos);
      // ease-out: it clears the spot it popped from quickly, then drifts
      this.v.y += (1 - (1 - k) * (1 - k)) * f.rise;
      this.project(this.v, cam);
      if (!this.pvis) {
        f.el.style.opacity = '0';
        continue;
      }
      const pop = (k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.8)) * this.zoom;
      const op = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      f.el.style.transform = `translate3d(${this.px.toFixed(1)}px, ${this.py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      f.el.style.opacity = op.toFixed(3);
    }
  }
}
