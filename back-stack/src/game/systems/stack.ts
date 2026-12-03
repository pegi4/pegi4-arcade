// Back-stack carriers (player + workers), bezier flyers and ground pickups.
import * as THREE from 'three';
import { ITEM_HEIGHT, type CarryType, type ItemType } from '../config';
import type { ItemRenderer } from '../fx/items';
import { bezier, clamp, damp } from '../util';

/** Anything that carries a physical, wobbling stack of items on its back. */
export class Carrier {
  stack: CarryType[] = [];
  /** Displayed (animated) height of every item, parallel to `stack`. */
  private shownY: number[] = [];
  incoming = 0;
  /** Types of the reserved items still in the air (so saves can fold them in). */
  inFlight: CarryType[] = [];
  capacity: number;
  pos: THREE.Vector3;
  yaw = 0;
  anchorY: number;
  anchorBack: number;
  scale: number;
  // spring-driven bend of the stack (local side / forward)
  bendS = 0;
  bendF = 0;
  private vS = 0;
  private vF = 0;
  private lastVX = 0;
  private lastVZ = 0;
  private popT: number[] = [];
  onCatch: (() => void) | null = null;

  constructor(pos: THREE.Vector3, capacity: number, anchorY = 1.08, anchorBack = 0.42, scale = 1) {
    this.pos = pos;
    this.capacity = capacity;
    this.anchorY = anchorY;
    this.anchorBack = anchorBack;
    this.scale = scale;
  }

  get count(): number {
    return this.stack.length;
  }
  get free(): number {
    return this.capacity - this.stack.length - this.incoming;
  }
  get full(): boolean {
    return this.free <= 0;
  }

  heightAt(index: number): number {
    let h = 0;
    for (let i = 0; i < index && i < this.stack.length; i++) h += ITEM_HEIGHT[this.stack[i]];
    return h;
  }

  totalHeight(): number {
    return this.heightAt(this.stack.length);
  }

  countOf(t: CarryType): number {
    let n = 0;
    for (const s of this.stack) if (s === t) n++;
    return n;
  }

  /** World position of the slot at `index` (index may be >= length for incoming). */
  slotWorld(index: number, out: THREE.Vector3): THREE.Vector3 {
    let h = 0;
    for (let i = 0; i < Math.min(index, this.stack.length); i++) h += ITEM_HEIGHT[this.stack[i]];
    if (index > this.stack.length) h += (index - this.stack.length) * 0.2;
    return this.localToWorld(h + 0.1, out);
  }

  topWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.slotWorld(this.stack.length + this.incoming, out);
  }

  /** World position `h` above the anchor, following the bend of the stack. */
  localToWorld(h: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.scale;
    const hh = h * s;
    const k = (hh * hh) / 6;
    const side = this.bendS * k;
    const fwd = -this.anchorBack * s + this.bendF * k;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // local: x = side, z = forward (yaw=0 faces +z)
    out.set(this.pos.x + cos * side + sin * fwd, this.pos.y + this.anchorY * s + hh, this.pos.z - sin * side + cos * fwd);
    return out;
  }

  push(t: CarryType): void {
    this.stack.push(t);
    this.shownY.push(this.heightAt(this.stack.length - 1));
    this.popT.push(1);
    this.onCatch?.();
  }

  /** Remove the top-most item of one of the given types. Returns its world position. */
  take(types: readonly CarryType[], out: THREE.Vector3): CarryType | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (types.includes(this.stack[i])) {
        const t = this.stack[i];
        this.localToWorld(this.shownY[i] ?? this.heightAt(i), out);
        this.stack.splice(i, 1);
        this.shownY.splice(i, 1);
        this.popT.splice(i, 1);
        return t;
      }
    }
    return null;
  }

  clear(): void {
    this.stack.length = 0;
    this.shownY.length = 0;
    this.popT.length = 0;
  }

  setStack(items: CarryType[]): void {
    this.clear();
    for (const t of items) {
      this.stack.push(t);
      this.shownY.push(this.heightAt(this.stack.length - 1));
      this.popT.push(0);
    }
  }

  /** Spring physics: the stack lags behind accelerations and bends. */
  update(dt: number, vx: number, vz: number): void {
    const ax = (vx - this.lastVX) / Math.max(dt, 1e-4);
    const az = (vz - this.lastVZ) / Math.max(dt, 1e-4);
    this.lastVX = vx;
    this.lastVZ = vz;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // world accel -> local (side, forward)
    const aS = ax * cos - az * sin;
    const aF = ax * sin + az * cos;
    const n = this.stack.length;
    const tall = clamp(n / 14, 0.25, 1.6);
    const stiffness = 60 / tall;
    const dampK = 7;
    const tS = clamp(-aS * 0.012, -0.5, 0.5);
    const tF = clamp(-aF * 0.012, -0.5, 0.5);
    this.vS += ((tS - this.bendS) * stiffness - this.vS * dampK) * dt;
    this.vF += ((tF - this.bendF) * stiffness - this.vF * dampK) * dt;
    this.bendS += this.vS * dt;
    this.bendF += this.vF * dt;
    // idle sway
    this.bendS = clamp(this.bendS, -0.7, 0.7);
    this.bendF = clamp(this.bendF, -0.7, 0.7);
    // collapse animation
    let h = 0;
    const k = damp(18, dt);
    for (let i = 0; i < n; i++) {
      this.shownY[i] += (h - this.shownY[i]) * k;
      h += ITEM_HEIGHT[this.stack[i]];
      if (this.popT[i] > 0) this.popT[i] = Math.max(0, this.popT[i] - dt * 5);
    }
  }

  render(items: ItemRenderer, time: number, tmp: THREE.Vector3): void {
    const s = this.scale;
    for (let i = 0; i < this.stack.length; i++) {
      const t = this.stack[i];
      this.localToWorld(this.shownY[i] + ITEM_HEIGHT[t] / 2, tmp);
      const hh = this.shownY[i] * s;
      const tiltS = this.bendS * hh * 0.33;
      const tiltF = this.bendF * hh * 0.33;
      const wig = Math.sin(i * 2.3) * 0.08 + Math.sin(time * 1.6 + i * 0.35) * 0.035 * Math.min(1, hh * 0.4);
      const pop = this.popT[i];
      const sc = s * (1 + Math.sin(pop * Math.PI) * 0.35);
      // logs/planks lie across the back (perpendicular to facing)
      items.push(t, tmp.x, tmp.y, tmp.z, tiltF, this.yaw + wig + (t === 'stone' ? i : 0), -tiltS, sc);
    }
  }
}

// ---- flyers -------------------------------------------------------------------

export interface Flyer {
  type: ItemType;
  from: THREE.Vector3;
  to: () => THREE.Vector3;
  t: number;
  dur: number;
  arc: number;
  spin: number;
  scale: number;
  onArrive: () => void;
}

export class Flyers {
  list: Flyer[] = [];
  private ctrl = new THREE.Vector3();
  private p = new THREE.Vector3();
  private pool: THREE.Vector3[] = [];

  launch(type: ItemType, from: THREE.Vector3, to: () => THREE.Vector3, onArrive: () => void, dur = 0.42, arc = 1.6, scale = 1): void {
    const f = this.pool.pop() ?? new THREE.Vector3();
    f.copy(from);
    this.list.push({ type, from: f, to, t: 0, dur, arc, spin: (Math.random() - 0.5) * 9, scale, onArrive });
  }

  update(dt: number, items: ItemRenderer): void {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const f = L[i];
      f.t += dt / f.dur;
      const target = f.to();
      if (f.t >= 1) {
        L[i] = L[L.length - 1];
        L.pop();
        this.pool.push(f.from);
        f.onArrive();
        continue;
      }
      const e = f.t;
      this.ctrl.set((f.from.x + target.x) / 2, Math.max(f.from.y, target.y) + f.arc, (f.from.z + target.z) / 2);
      bezier(f.from, this.ctrl, target, e, this.p);
      const s = f.scale * (0.85 + Math.sin(e * Math.PI) * 0.3);
      items.push(f.type, this.p.x, this.p.y, this.p.z, f.spin * e, f.spin * e * 0.7, 0, s);
    }
  }
}

// ---- ground pickups ------------------------------------------------------------

export interface Pickup {
  type: ItemType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ry: number;
  age: number;
  value: number;
  /** How much of it was earned before (it was stolen out of the purse). */
  back: number;
  claimed: boolean;
}

/** Most loose things on the ground at once. */
export const PICKUP_CAP = 260;

export class Pickups {
  list: Pickup[] = [];

  /** Add `value` to the newest loose coin; false when there is none. */
  private mergeCoin(value: number, back: number): boolean {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.type !== 'coin' || p.claimed) continue;
      p.value += value;
      p.back += back;
      // a topped-up coin is as fresh as a new one
      p.age = Math.min(p.age, 0.5);
      return true;
    }
    return false;
  }

  spawn(type: ItemType, x: number, y: number, z: number, value = 1, spread = 2.5, back = 0): void {
    if (this.list.length >= PICKUP_CAP) {
      // full: coins merge instead of vanishing, so the cap never eats gold
      if (type === 'coin' && this.mergeCoin(value, back)) return;
      const coin = type === 'coin' ? -1 : this.list.findIndex((p) => p.type === 'coin' && !p.claimed);
      const [gone] = this.list.splice(Math.max(0, coin), 1);
      if (gone.type === 'coin' && !gone.claimed) this.mergeCoin(gone.value, gone.back);
    }
    const a = Math.random() * Math.PI * 2;
    const sp = spread * (0.4 + Math.random() * 0.6);
    this.list.push({ type, x, y, z, vx: Math.cos(a) * sp, vy: 4 + Math.random() * 2.5, vz: Math.sin(a) * sp, ry: Math.random() * 6, age: 0, value, back, claimed: false });
  }

  update(dt: number, items: ItemRenderer, time: number): void {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.age += dt;
      if (p.claimed || p.age > 120) {
        L[i] = L[L.length - 1];
        L.pop();
        continue;
      }
      if (p.y > 0.12 || p.vy > 0) {
        p.vy -= 22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y <= 0.12) {
          p.y = 0.12;
          if (Math.abs(p.vy) > 2.5) {
            p.vy = -p.vy * 0.35;
            p.vx *= 0.5;
            p.vz *= 0.5;
          } else {
            p.vy = 0;
            p.vx = p.vz = 0;
          }
        }
      }
      const resting = p.vy === 0;
      const bob = resting ? Math.sin(time * 3 + i) * 0.05 + 0.08 : 0;
      const fade = p.age > 110 ? (120 - p.age) / 10 : 1;
      const spin = p.type === 'coin' ? time * 3 + i : p.ry;
      items.push(p.type, p.x, p.y + bob, p.z, p.type === 'coin' ? Math.PI / 2 : 0, spin, 0, fade);
    }
  }
}
