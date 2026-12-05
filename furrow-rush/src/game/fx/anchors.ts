// World-anchored DOM elements (field rings, pad labels, goal marker). React renders
// the content; this moves them every frame with transforms only. "Edge" anchors
// that leave the screen are clamped to the screen edge (inside the HUD insets) and
// get a `data-off` attribute plus an arrow angle (--a) toward where they really are.
// "Inside" anchors (sale tags) slide to stay whole on screen while their point is
// near it. Edge and inside anchors are also pushed out from under HUD panels (the
// combo/tank column, the top bar, the dock); free anchors under a panel hide.
import * as THREE from 'three';

/** free: follows the point; edge: pinned to the screen edge when off; inside: kept whole on screen. */
export type AnchorMode = 'free' | 'edge' | 'inside';

interface Anchor {
  el: HTMLElement | null;
  x: number;
  y: number;
  z: number;
  shown: boolean;
  mode: AnchorMode;
  /** Box of the element relative to its anchor point (px), measured every HUD refresh; dx1 < 0: not measured. */
  dx0: number;
  dx1: number;
  dy0: number;
  dy1: number;
  /** Last placed screen point. */
  sx: number;
  sy: number;
  off: boolean;
  ang: number;
  /** Merge group of off-screen markers ('ring' for field rings; '' never merges). */
  group: string;
  /** Off-screen markers of the same group merged into this one this frame (shown as a count). */
  n: number;
  nShown: number;
  /** Faded: a free label overlapping a HUD panel. */
  under: boolean;
}

/** HUD panels anchors keep clear of (the world overlay, banners and modals are not panels). */
const HUD_SELECTOR = '.slot-topLeft > *, .slot-topCenter > *, .slot-topRight > *, .slot-rightEdge > *, .slot-bottomDock > *, .slot-aboveDock > *, .meta-dock > [data-meta-btn]';
/** Frames between HUD rect refreshes (one batched layout read). */
const REFRESH = 20;
const MAX_RECTS = 16;

export class Anchors {
  private map = new Map<string, Anchor>();
  private v = new THREE.Vector3();
  private w = 1;
  private h = 1;
  /** Screen insets kept free for the HUD (top, right, bottom, left). */
  private inset = [120, 70, 110, 40];
  /** HUD panel rects: x0, y0, x1, y1 per panel. */
  private rects = new Float32Array(MAX_RECTS * 4);
  private nRects = 0;
  /** Boxes of the edge/inside anchors placed this frame (x0, y0, x1, y1), so they do not stack. */
  private placed = new Float32Array(MAX_RECTS * 4);
  private placedA: Array<Anchor | null> = new Array(MAX_RECTS).fill(null);
  private nPlaced = 0;
  /** Insets after the HUD panels (dock, price row, side columns) are taken into account. */
  private dyn = [120, 70, 110, 40];
  private frame = 0;

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    const portrait = h > w;
    const short = h <= 500;
    // portrait: top bar + goal card, dock below; short landscape: dock column on the left
    if (portrait) this.inset = [150, 84, 130, 40];
    else if (short) this.inset = [70, 84, 40, 170];
    else this.inset = [100, 110, 150, 50];
    this.frame = 0;
  }

  private get(id: string): Anchor {
    let a = this.map.get(id);
    if (!a) {
      const c = id.indexOf(':');
      a = { el: null, x: 0, y: 0, z: 0, shown: true, mode: 'free', dx0: 0, dx1: -1, dy0: 0, dy1: 0, sx: 0, sy: 0, off: false, ang: 0, group: c > 0 && id.slice(0, c) === 'ring' ? 'ring' : '', n: 1, nShown: 1, under: false };
      this.map.set(id, a);
    }
    return a;
  }

  /** React ref callback target (see AnchorMode). */
  bind(id: string, el: HTMLElement | null, mode: AnchorMode = 'free'): void {
    const a = this.get(id);
    if (mode !== a.mode) a.dx1 = -1;
    a.mode = mode;
    if (el === a.el) return;
    a.el = el;
    a.dx1 = -1;
    // a new element starts hidden; the next update() shows and places it
    a.shown = false;
    a.off = false;
    a.nShown = 1;
    a.under = false;
    if (el) {
      el.style.visibility = 'hidden';
      el.removeAttribute('data-off');
      el.removeAttribute('data-n');
      el.removeAttribute('data-under');
    }
  }

  set(id: string, x: number, y: number, z: number): void {
    const a = this.get(id);
    a.x = x;
    a.y = y;
    a.z = z;
  }

  /** One batched layout read: HUD panel rects and every shown anchor's box. */
  private refresh(): void {
    this.nRects = 0;
    const els = document.querySelectorAll(HUD_SELECTOR);
    for (let i = 0; i < els.length && this.nRects < MAX_RECTS; i++) {
      const r = els[i].getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const o = this.nRects++ * 4;
      this.rects[o] = r.left;
      this.rects[o + 1] = r.top;
      this.rects[o + 2] = r.right;
      this.rects[o + 3] = r.bottom;
    }
    for (const a of this.map.values()) {
      if (a.el && a.shown) this.measure(a);
    }
    // edge markers stop at the HUD bands, not on them: the dock + price row below, the
    // dock column on the left in landscape, the tank/orders column on the right
    const w = this.w;
    const h = this.h;
    this.dyn[0] = this.inset[0];
    this.dyn[1] = this.inset[1];
    this.dyn[2] = this.inset[2];
    this.dyn[3] = this.inset[3];
    for (let i = 0; i < this.nRects; i++) {
      const o = i * 4;
      const x0 = this.rects[o], y0 = this.rects[o + 1], x1 = this.rects[o + 2], y1 = this.rects[o + 3];
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      if (cy > h * 0.62 && x1 > w * 0.3 && x0 < w * 0.7) this.dyn[2] = Math.max(this.dyn[2], Math.min(h * 0.45, h - y0 + 6));
      if (h < w && cx < w * 0.3 && y1 > h * 0.45) this.dyn[3] = Math.max(this.dyn[3], Math.min(w * 0.4, x1 + 6));
      if (cx > w * 0.75 && cy > h * 0.2 && cy < h * 0.8) this.dyn[1] = Math.max(this.dyn[1], Math.min(w * 0.3, w - x0 + 6));
    }
  }

  private measure(a: Anchor): void {
    const c = a.el?.firstElementChild;
    if (!c) return;
    const r = c.getBoundingClientRect();
    a.dx0 = r.left - a.sx;
    a.dx1 = r.right - a.sx;
    a.dy0 = r.top - a.sy;
    a.dy1 = r.bottom - a.sy;
    if (a.dx1 <= a.dx0) a.dx1 = -1;
  }

  /** Index of a HUD rect the anchor's box at (sx, sy) overlaps, or -1. */
  private hit(a: Anchor, sx: number, sy: number): number {
    if (a.dx1 < 0) return -1;
    const x0 = sx + a.dx0 - 4, x1 = sx + a.dx1 + 4, y0 = sy + a.dy0 - 4, y1 = sy + a.dy1 + 4;
    for (let i = 0; i < this.nRects; i++) {
      const o = i * 4;
      if (x1 > this.rects[o] && x0 < this.rects[o + 2] && y1 > this.rects[o + 1] && y0 < this.rects[o + 3]) return i;
    }
    return -1;
  }

  /** Push (sx, sy) out of HUD rect i along the shortest way that heads toward the screen centre. */
  private pushOut(a: Anchor, i: number, out: { x: number; y: number }): void {
    const o = i * 4;
    const rx0 = this.rects[o] - 6, ry0 = this.rects[o + 1] - 6, rx1 = this.rects[o + 2] + 6, ry1 = this.rects[o + 3] + 6;
    const cx = this.w / 2;
    const cy = this.h / 2;
    // candidate moves: left of, right of, above, below the rect
    const left = rx0 - (out.x + a.dx1);
    const right = rx1 - (out.x + a.dx0);
    const up = ry0 - (out.y + a.dy1);
    const down = ry1 - (out.y + a.dy0);
    let best = 1e9;
    let mx = 0;
    let my = 0;
    const consider = (dx: number, dy: number) => {
      // never push away from the centre (that would leave the screen)
      const toward = (cx - out.x) * dx + (cy - out.y) * dy >= 0;
      const cost = Math.abs(dx) + Math.abs(dy) + (toward ? 0 : 1e5);
      if (cost < best) {
        best = cost;
        mx = dx;
        my = dy;
      }
    };
    consider(left, 0);
    consider(right, 0);
    consider(0, up);
    consider(0, down);
    out.x += mx;
    out.y += my;
  }
  private out = { x: 0, y: 0 };

  update(cam: THREE.Camera): void {
    if (this.frame-- <= 0) {
      this.frame = REFRESH;
      this.refresh();
    }
    const it = this.dyn[0];
    const ir = this.dyn[1];
    const ib = this.dyn[2];
    const il = this.dyn[3];
    this.nPlaced = 0;
    for (const a of this.map.values()) a.n = 1;
    for (const a of this.map.values()) {
      if (!a.el) continue;
      this.v.set(a.x, a.y, a.z).project(cam);
      const behind = this.v.z >= 1;
      let sx = (this.v.x * 0.5 + 0.5) * this.w;
      let sy = (-this.v.y * 0.5 + 0.5) * this.h;
      const onScreen = !behind && sx > -60 && sx < this.w + 60 && sy > -60 && sy < this.h + 60;
      let vis = onScreen;
      let off = false;
      if (a.mode === 'inside' && vis) {
        // whole on screen and below/above the HUD bands (measured box, then a pure clamp)
        if (a.dx1 >= 0) {
          const minX = 8 - a.dx0;
          const maxX = this.w - 8 - a.dx1;
          const minY = Math.min(it, this.h * 0.3) - a.dy0;
          const maxY = this.h - Math.min(ib, this.h * 0.3) - a.dy1;
          // far past the band: it would only stack on the HUD edge, hide it instead
          if (sy < minY - 90 || sy > maxY + 90) vis = false;
          sx = Math.min(maxX, Math.max(minX, sx));
          sy = Math.min(maxY, Math.max(minY, sy));
        } else {
          sx = Math.min(this.w - 60, Math.max(60, sx));
        }
      }
      if (a.mode === 'edge') {
        const inside = !behind && sx > il && sx < this.w - ir && sy > it && sy < this.h - ib;
        if (!inside) {
          // clamp along the ray from the screen centre
          const cx = this.w / 2;
          const cy = this.h / 2;
          let dx = sx - cx;
          let dy = sy - cy;
          if (behind) {
            dx = -dx;
            dy = -dy;
          }
          const kx = dx > 0 ? (this.w - ir - cx) / dx : dx < 0 ? (il - cx) / dx : 1e9;
          const ky = dy > 0 ? (this.h - ib - cy) / dy : dy < 0 ? (it - cy) / dy : 1e9;
          const k = Math.min(kx, ky, 1e9);
          sx = cx + dx * k;
          sy = cy + dy * k;
          off = true;
          vis = true;
          const ang = Math.atan2(dy, dx);
          if (Math.abs(ang - a.ang) > 0.04) {
            a.ang = ang;
            a.el.style.setProperty('--a', ang.toFixed(2) + 'rad');
          }
        }
      }
      let under = false;
      if (vis && this.nRects) {
        const hi = this.hit(a, sx, sy);
        if (hi >= 0) {
          // a free label under a HUD panel fades (it is behind the panel, not cut by it)
          if (a.mode === 'free') under = true;
          else {
            // slide out from under the panel (twice: it may land on a neighbour)
            this.out.x = sx;
            this.out.y = sy;
            this.pushOut(a, hi, this.out);
            const h2 = this.hit(a, this.out.x, this.out.y);
            if (h2 >= 0) this.pushOut(a, h2, this.out);
            sx = this.out.x;
            sy = this.out.y;
          }
        }
      }
      if (vis && a.dx1 >= 0) {
        // never cut by the screen edge: the whole label stays 8 px inside
        const M = 8;
        if (sx + a.dx0 < M) sx = M - a.dx0;
        else if (sx + a.dx1 > this.w - M) sx = this.w - M - a.dx1;
        if (sy + a.dy0 < M) sy = M - a.dy0;
        else if (sy + a.dy1 > this.h - M) sy = this.h - M - a.dy1;
      }
      if (vis && a.mode !== 'free' && a.dx1 >= 0) {
        // two markers clamped to the same edge: the same kind merges into one (a count),
        // others slide past each other
        for (let i = 0; i < this.nPlaced && vis; i++) {
          const o = i * 4;
          const x0 = sx + a.dx0, x1 = sx + a.dx1, y0 = sy + a.dy0, y1 = sy + a.dy1;
          if (x1 <= this.placed[o] || x0 >= this.placed[o + 2] || y1 <= this.placed[o + 1] || y0 >= this.placed[o + 3]) continue;
          const other = this.placedA[i];
          if (off && other && other.off && a.group && other.group === a.group) {
            other.n++;
            vis = false;
            break;
          }
          const below = (y0 + y1) / 2 >= (this.placed[o + 1] + this.placed[o + 3]) / 2;
          // toward the screen centre when that is free, otherwise the other way
          const down = below || sy < this.h / 2;
          sy += down ? this.placed[o + 3] + 4 - y0 : this.placed[o + 1] - 4 - y1;
          // slid onto a HUD panel: an off-screen marker of a known kind joins the one it hit
          if (off && this.nRects && this.hit(a, sx, sy) >= 0) {
            if (other && a.group && other.group === a.group) other.n++;
            vis = false;
          }
        }
        if (vis && this.nPlaced < MAX_RECTS) {
          const o = this.nPlaced * 4;
          this.placedA[this.nPlaced++] = a;
          this.placed[o] = sx + a.dx0;
          this.placed[o + 1] = sy + a.dy0;
          this.placed[o + 2] = sx + a.dx1;
          this.placed[o + 3] = sy + a.dy1;
        }
      }
      if (under !== a.under) {
        a.under = under;
        if (under) a.el.setAttribute('data-under', '');
        else a.el.removeAttribute('data-under');
      }
      if (off !== a.off) {
        a.off = off;
        // a data attribute: React never rewrites it when the class changes
        if (off) a.el.setAttribute('data-off', '');
        else a.el.removeAttribute('data-off');
        // the pill and the ring differ in size: measure again next refresh
        this.frame = Math.min(this.frame, 1);
      }
      if (vis !== a.shown) {
        a.shown = vis;
        a.el.style.visibility = vis ? 'visible' : 'hidden';
        if (vis) this.frame = Math.min(this.frame, 1);
      }
      if (vis) {
        a.sx = sx;
        a.sy = sy;
        a.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      }
    }
    // merged markers show how many fields they stand for ("3")
    for (const a of this.map.values()) {
      const n = a.shown && a.off ? a.n : 1;
      if (n === a.nShown || !a.el) continue;
      a.nShown = n;
      if (n > 1) a.el.setAttribute('data-n', String(n));
      else a.el.removeAttribute('data-n');
    }
  }
}
