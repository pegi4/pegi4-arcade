// Arrows at the screen's edge: what is under attack out of sight, and (shortly
// before a raid) where it will come from. Pooled elements, moved by transform only.
import * as THREE from 'three';
import { CAMERA_YAW } from '../config';
import type { Side } from '../raids';
import type { Game } from '../Game';

const MAX = 6;
/** Half the size of an arrow with its icon. */
const R = 23;
/** Under attack until this long after the last blow. */
const FRESH = 3;
/** A side's arrow points here. */
const SIDE_AT: Record<Side, [number, number]> = { n: [0, -15], e: [15, 0], s: [0, 15], w: [-15, 0] };
/** Below the top bars. */
const TOP = 118;
const TOP_LOW = 106;
/** Arrows keep off these. */
const KEEP_OFF = '.side-btns,.walls-panel > *,.frenzy,.mid-col .toast,.mid-col .raid-card,.hint,.spire-card,.dragon-bar,.drawer.open';
/** Two in nearly the same direction become one. */
const MERGE = 0.3;
const SIN = Math.sin(CAMERA_YAW);
const COS = Math.cos(CAMERA_YAW);
const PITCH = Math.sin((52 * Math.PI) / 180);

interface Arrow {
  el: HTMLDivElement;
  icon: HTMLSpanElement;
  head: HTMLElement;
  tag: string;
  kind: string;
  shown: boolean;
  // this frame's
  a: number;
  prio: number;
  px: number;
  py: number;
}

export class Alerts {
  private pool: Arrow[] = [];
  private n = 0;
  private v = new THREE.Vector3();
  private boxes: DOMRect[] = [];
  private boxT = 0;
  private calledAt = -99;
  private w = 1;
  private h = 1;
  private top = TOP;

  constructor(private root: HTMLElement) {}

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.boxT = 0;
    this.top = h < 480 ? TOP_LOW : TOP;
  }

  private make(): Arrow {
    const el = document.createElement('div');
    el.className = 'edge-alert';
    el.style.display = 'none';
    const head = document.createElement('i');
    const icon = document.createElement('span');
    el.append(head, icon);
    this.root.appendChild(el);
    const a: Arrow = { el, icon, head, tag: '', kind: '', shown: false, a: 0, prio: 0, px: 0, py: 0 };
    this.pool.push(a);
    return a;
  }

  /** Something at (x,z): an arrow if it is out of sight. */
  private point(g: Game, x: number, z: number, tag: string, kind: 'hit' | 'heart' | 'come', prio: number): void {
    const f = g.player.pos;
    const v = this.v.set(x, 1, z).project(g.camera);
    const m = 26;
    const sx = (v.x * 0.5 + 0.5) * this.w;
    const sy = (-v.y * 0.5 + 0.5) * this.h;
    if (v.z < 1 && sx > m && sx < this.w - m && sy > 92 && sy < this.h - m) return;
    const dx = x - f.x;
    const dz = z - f.z;
    // towards it on the screen (the camera never turns)
    const a = Math.atan2((dx * SIN + dz * COS) * PITCH, dx * COS - dz * SIN);
    for (let i = 0; i < this.n; i++) {
      const o = this.pool[i];
      const d = Math.abs(o.a - a);
      if (Math.min(d, Math.PI * 2 - d) > MERGE) continue;
      if (prio > o.prio) this.fill(o, a, tag, kind, prio);
      return;
    }
    if (this.n >= MAX) return;
    this.fill(this.pool[this.n] ?? this.make(), a, tag, kind, prio);
    this.n++;
  }

  private fill(o: Arrow, a: number, tag: string, kind: string, prio: number): void {
    o.a = a;
    o.prio = prio;
    if (o.tag !== tag) o.icon.textContent = o.tag = tag;
    if (o.kind !== kind) {
      o.kind = kind;
      o.el.className = `edge-alert ${kind}`;
    }
  }

  update(dt: number, g: Game): void {
    this.n = 0;
    const t = g.time;
    const raid = g.danger.raidOn;
    if (raid && !g.hud.state.overrun) {
      for (const s of g.danger.sites) {
        if (t - s.lastHit > FRESH && s.burn <= 0) continue;
        if (s.kind === 'heart') this.point(g, s.x, s.z, '❤️', 'heart', 3);
        else if (s.broken) continue;
        else this.point(g, s.x, s.z, s.burn > 0 ? '🔥' : s.kind === 'tower' ? '🏹' : '🏠', 'hit', 2);
      }
      for (const w of g.walls.list) if (!w.down && t - w.lastHit < FRESH) this.point(g, w.hitX, w.hitZ, '🛡️', 'hit', 1);
    } else {
      const p = g.hud.state.preview;
      if (p) for (const s of p.sides) this.point(g, SIDE_AT[s][0], SIDE_AT[s][1], p.horde ? '🧟' : p.kings ? '👑' : '⚔️', 'come', 0);
    }
    if (this.n) {
      this.boxT -= dt;
      if (this.boxT <= 0) {
        this.boxT = 0.25;
        this.boxes.length = 0;
        for (const el of document.querySelectorAll(KEEP_OFF)) this.boxes.push(el.getBoundingClientRect());
      }
    } else this.boxT = 0;
    const cx = this.w / 2;
    const cy = this.h / 2;
    for (let i = 0; i < this.pool.length; i++) {
      const o = this.pool[i];
      const on = i < this.n;
      if (o.shown !== on) {
        o.shown = on;
        o.el.style.display = on ? 'block' : 'none';
        // a knock when something new is attacked out of sight
        if (on && raid && o.kind === 'hit' && t - this.calledAt > 6) {
          this.calledAt = t;
          g.sfx.knock();
          g.feel.haptic('crit');
        }
      }
      if (!on) continue;
      const c = Math.cos(o.a);
      const s = Math.sin(o.a);
      const kx = c > 0 ? (this.w - R - 6 - cx) / c : c < 0 ? (R + 6 - cx) / c : Infinity;
      const ky = s > 0 ? (this.h - R - 8 - cy) / s : s < 0 ? (this.top - cy) / s : Infinity;
      const k = Math.min(kx, ky);
      this.settle(o, cx + c * k, cy + s * k, i);
      o.el.style.transform = `translate3d(${o.px.toFixed(1)}px, ${o.py.toFixed(1)}px, 0)`;
      o.head.style.transform = `rotate(${o.a.toFixed(2)}rad)`;
    }
  }

  /** The free spot nearest to (x,y): along the edge, else further in. */
  private settle(o: Arrow, x: number, y: number, i: number): void {
    const inner = x < this.w / 2 ? 1 : -1;
    o.px = x;
    o.py = y;
    for (let col = 0; col < 3; col++) {
      const px = x + inner * col * 64;
      for (let k = 0; k < 44; k++) {
        const py = y + (k & 1 ? 1 : -1) * ((k + 1) >> 1) * 12;
        if (py < this.top || py > this.h - R - 8 || !this.free(px, py, i)) continue;
        o.px = px;
        o.py = py;
        return;
      }
    }
  }

  private free(x: number, y: number, i: number): boolean {
    for (const b of this.boxes) if (b.width && x + R > b.left && x - R < b.right && y + R > b.top && y - R < b.bottom) return false;
    for (let j = 0; j < i; j++) if (Math.abs(this.pool[j].px - x) < R * 2 && Math.abs(this.pool[j].py - y) < R * 2) return false;
    return true;
  }
}
