// DOM overlay for crisp floating numbers, the MAX badge and health bars.
// Elements are pooled and moved with transforms only (no layout thrash).
import * as THREE from 'three';

export type FloatKind = 'gold' | 'wood' | 'stone' | 'bad' | 'info' | 'big' | 'dmg' | 'crit';

interface Float {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  t: number;
  max: number;
  active: boolean;
}

interface Bar {
  el: HTMLDivElement;
  fill: HTMLDivElement;
  used: boolean;
  /** Icon over the bar. */
  tag: string;
}

export class Overlay {
  root: HTMLDivElement;
  private floats: Float[] = [];
  private bars: Bar[] = [];
  private barIdx = 0;
  private maxEl: HTMLDivElement;
  private v = new THREE.Vector3();
  private w = 1;
  private h = 1;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'overlay';
    parent.appendChild(this.root);
    for (let i = 0; i < 40; i++) {
      const el = document.createElement('div');
      el.className = 'float-text';
      el.style.display = 'none';
      this.root.appendChild(el);
      this.floats.push({ el, pos: new THREE.Vector3(), t: 0, max: 1, active: false });
    }
    this.maxEl = document.createElement('div');
    this.maxEl.className = 'max-badge';
    this.maxEl.textContent = 'MAX';
    this.maxEl.style.display = 'none';
    this.root.appendChild(this.maxEl);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  private project(p: THREE.Vector3, cam: THREE.Camera): { x: number; y: number; vis: boolean } {
    this.v.copy(p).project(cam);
    return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (-this.v.y * 0.5 + 0.5) * this.h, vis: this.v.z < 1 };
  }

  text(pos: THREE.Vector3, text: string, kind: FloatKind = 'gold'): void {
    let f = this.floats.find((x) => !x.active);
    if (!f) f = this.floats.reduce((a, b) => (a.t > b.t ? a : b));
    f.active = true;
    f.t = 0;
    f.max = kind === 'big' ? 1.6 : kind === 'dmg' ? 0.6 : 1.0;
    f.pos.copy(pos);
    f.el.textContent = text;
    f.el.className = `float-text ft-${kind}`;
    f.el.style.display = 'block';
  }

  bar(pos: THREE.Vector3, frac: number, cam: THREE.Camera, kind: 'hp' | 'ammo' | 'enemy' | 'elite' | 'raider' | 'heart' | 'broken' | 'me' | 'me mid' | 'me low' = 'enemy', tag = ''): void {
    let b = this.bars[this.barIdx];
    if (!b) {
      const el = document.createElement('div');
      el.className = 'bar';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      el.appendChild(fill);
      this.root.appendChild(el);
      b = { el, fill, used: false, tag: '' };
      this.bars.push(b);
    }
    this.barIdx++;
    b.used = true;
    const p = this.project(pos, cam);
    b.el.style.display = p.vis ? 'block' : 'none';
    b.el.className = `bar bar-${kind}`;
    if (b.tag !== tag) b.el.dataset.tag = b.tag = tag;
    b.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    b.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, frac)).toFixed(3)})`;
  }

  setMax(pos: THREE.Vector3 | null, cam: THREE.Camera, time: number): void {
    if (!pos) {
      if (this.maxEl.style.display !== 'none') this.maxEl.style.display = 'none';
      return;
    }
    const p = this.project(pos, cam);
    this.maxEl.style.display = 'block';
    const s = 1 + Math.sin(time * 8) * 0.06;
    this.maxEl.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${s.toFixed(3)})`;
  }

  /** Call once per frame before pushing bars. */
  beginBars(): void {
    this.barIdx = 0;
  }

  update(dt: number, cam: THREE.Camera): void {
    for (let i = this.barIdx; i < this.bars.length; i++) {
      const b = this.bars[i];
      if (b.used) {
        b.used = false;
        b.el.style.display = 'none';
      }
    }
    for (const f of this.floats) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.max;
      if (k >= 1) {
        f.active = false;
        f.el.style.display = 'none';
        continue;
      }
      this.v.copy(f.pos);
      this.v.y += k * 1.6;
      const p = this.project(this.v, cam);
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.8);
      const op = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      f.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      f.el.style.opacity = op.toFixed(3);
    }
  }
}
