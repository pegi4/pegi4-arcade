// Money fountain: pooled DOM coins that fly from a world point to the HUD money
// counter (sales) or from the counter to a pad (purchases).
import * as THREE from 'three';

interface Coin {
  el: HTMLDivElement;
  active: boolean;
  t: number;
  delay: number;
  dur: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  arc: number;
  land: boolean;
}

export class Coins {
  private pool: Coin[] = [];
  private v = new THREE.Vector3();
  private w = 1;
  private h = 1;
  private target = { x: 60, y: 30, t: -1 };
  /** Called when a sale coin reaches the counter. */
  onLand: () => void = () => {};

  constructor(parent: HTMLElement) {
    for (let i = 0; i < 48; i++) {
      const el = document.createElement('div');
      el.className = 'coin-fly';
      el.style.display = 'none';
      parent.appendChild(el);
      this.pool.push({ el, active: false, t: 0, delay: 0, dur: 0.7, ax: 0, ay: 0, bx: 0, by: 0, arc: 0, land: false });
    }
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.target.t = -1;
  }

  private counter(now: number): { x: number; y: number } {
    if (now - this.target.t > 1) {
      this.target.t = now;
      const el = document.querySelector('[data-money]');
      if (el) {
        const r = el.getBoundingClientRect();
        this.target.x = r.left + 22;
        this.target.y = r.top + r.height / 2;
      }
    }
    return this.target;
  }

  private screen(p: THREE.Vector3, cam: THREE.Camera): void {
    this.v.copy(p).project(cam);
    this.v.x = (this.v.x * 0.5 + 0.5) * this.w;
    this.v.y = (-this.v.y * 0.5 + 0.5) * this.h;
  }

  private take(): Coin | null {
    for (const c of this.pool) if (!c.active) return c;
    return null;
  }

  /** Sale: n coins from a world point to the counter. */
  toCounter(p: THREE.Vector3, cam: THREE.Camera, n: number, now: number): void {
    this.screen(p, cam);
    const tg = this.counter(now);
    for (let i = 0; i < n; i++) {
      const c = this.take();
      if (!c) return;
      c.active = true;
      c.t = 0;
      c.delay = i * 0.045;
      c.dur = 0.55 + Math.random() * 0.25;
      c.ax = this.v.x + (Math.random() - 0.5) * 40;
      c.ay = this.v.y + (Math.random() - 0.5) * 20;
      c.bx = tg.x;
      c.by = tg.y;
      c.arc = 80 + Math.random() * 90;
      c.land = true;
    }
  }

  /** Reward: n coins from a HUD element (the goal card) to the counter. */
  fromElement(selector: string, n: number, now: number): void {
    const el = document.querySelector(selector);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const tg = this.counter(now);
    for (let i = 0; i < n; i++) {
      const c = this.take();
      if (!c) return;
      c.active = true;
      c.t = 0;
      c.delay = i * 0.06;
      c.dur = 0.5 + Math.random() * 0.2;
      c.ax = r.right - 30 + (Math.random() - 0.5) * 24;
      c.ay = r.top + r.height / 2 + (Math.random() - 0.5) * 10;
      c.bx = tg.x;
      c.by = tg.y;
      c.arc = 40 + Math.random() * 50;
      c.land = true;
    }
  }

  /** Purchase: coins from the counter down to a world point. */
  toWorld(p: THREE.Vector3, cam: THREE.Camera, n: number, now: number): void {
    this.screen(p, cam);
    const tg = this.counter(now);
    for (let i = 0; i < n; i++) {
      const c = this.take();
      if (!c) return;
      c.active = true;
      c.t = 0;
      c.delay = i * 0.05;
      c.dur = 0.5 + Math.random() * 0.2;
      c.ax = tg.x;
      c.ay = tg.y;
      c.bx = this.v.x + (Math.random() - 0.5) * 30;
      c.by = this.v.y + (Math.random() - 0.5) * 16;
      c.arc = 60 + Math.random() * 40;
      c.land = false;
    }
  }

  update(dt: number): void {
    for (const c of this.pool) {
      if (!c.active) continue;
      c.t += dt;
      const k = (c.t - c.delay) / c.dur;
      if (k < 0) continue;
      if (k >= 1) {
        c.active = false;
        c.el.style.display = 'none';
        if (c.land) this.onLand();
        continue;
      }
      const e = k * k * (3 - 2 * k);
      const x = c.ax + (c.bx - c.ax) * e;
      const y = c.ay + (c.by - c.ay) * e - Math.sin(k * Math.PI) * c.arc;
      if (c.el.style.display !== 'block') c.el.style.display = 'block';
      c.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(1.1 - k * 0.35).toFixed(3)})`;
    }
  }
}
