// Every round bale in the world in ONE InstancedMesh (max BALES.pool): loose bales
// with bounce/roll physics, bales flying onto the stack or into the barn, the stack
// itself and the barn pile. Structure-of-arrays, no allocation per frame; live
// instances are packed so the draw count is the live count.
import * as THREE from 'three';
import { BALES } from '../config/bales';
import { PAL } from '../config/palette';
import { MAT } from '../render/materials';
import { merge, paint, T } from '../vehicles/meshes/parts';

export const B = {
  FREE: 0,
  /** On the ground: bouncing, rolling or asleep. */
  LOOSE: 1,
  /** Flying onto the trailer stack (slot = stack index). */
  TO_STACK: 2,
  STACK: 3,
  /** Flying into the barn (slot = pile index, or -1: vanish on landing). */
  TO_PILE: 4,
  PILE: 5,
} as const;

/** Round bale lying on its side, axis along local X. ~110 triangles. */
export function baleGeo(): THREE.BufferGeometry {
  const r = BALES.r;
  const w = BALES.w;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(T(paint(new THREE.CylinderGeometry(r, r, w, 12, 1), PAL.straw, 0.1, 11), 0, 0, 0, 0, 0, Math.PI / 2));
  // twine bands
  for (const x of [-0.3, 0.3]) parts.push(T(paint(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.06, 12, 1, true), 0xfff3d6, 0), x, 0, 0, 0, 0, Math.PI / 2));
  // darker rolled core on both faces
  for (const s of [-1, 1]) {
    const c = new THREE.CircleGeometry(r * 0.55, 10);
    c.rotateY((s * Math.PI) / 2);
    parts.push(T(paint(c, 0xd9a940, 0.08, 13), s * (w / 2 + 0.006), 0, 0));
  }
  return merge(parts);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const _y = new THREE.Vector3(0, 1, 0);

export interface SlotPose {
  x: number;
  y: number;
  z: number;
  /** Quaternion of the bale in that slot. */
  q: THREE.Quaternion;
}

/** Per-frame callbacks the system answers (stack slot poses, pile slots, events). */
export interface BaleHost {
  stackPose(slot: number, out: SlotPose): void;
  pilePose(slot: number, out: SlotPose): void;
  /** A loose bale hit the ground hard (first bounces). */
  onBounce(i: number, speed: number): void;
  onLanded(i: number, state: number): void;
}

export class BalePool {
  readonly n = BALES.pool;
  readonly mesh: THREE.InstancedMesh;
  readonly state = new Uint8Array(this.n);
  readonly x = new Float32Array(this.n);
  readonly y = new Float32Array(this.n);
  readonly z = new Float32Array(this.n);
  readonly vx = new Float32Array(this.n);
  readonly vy = new Float32Array(this.n);
  readonly vz = new Float32Array(this.n);
  readonly yaw = new Float32Array(this.n);
  readonly roll = new Float32Array(this.n);
  /** Flight: start point, time, duration, arc height, target slot. */
  readonly sx = new Float32Array(this.n);
  readonly sy = new Float32Array(this.n);
  readonly sz = new Float32Array(this.n);
  readonly t = new Float32Array(this.n);
  readonly dur = new Float32Array(this.n);
  readonly arc = new Float32Array(this.n);
  readonly slot = new Int16Array(this.n);
  readonly awake = new Uint8Array(this.n);
  readonly bounces = new Uint8Array(this.n);
  readonly still = new Float32Array(this.n);
  /** Spawn order (oldest loose bale is tidied first when the cap is hit). */
  readonly born = new Float64Array(this.n);
  /** Landing squash 0..1 (stack/pile pop). */
  readonly pop = new Float32Array(this.n);
  /** Home rectangle a loose bale stays inside (x0, z0, x1, z1); x1 < x0: none. */
  readonly home = new Float32Array(this.n * 4);
  private seq = 0;
  private host: BaleHost;
  private pose: SlotPose = { x: 0, y: 0, z: 0, q: new THREE.Quaternion() };
  /** Live loose bales. */
  looseCount = 0;

  constructor(scene: THREE.Scene, host: BaleHost) {
    this.host = host;
    this.mesh = new THREE.InstancedMesh(baleGeo(), MAT.std, this.n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 3).fill(1), 3);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** A free index, or -1. */
  alloc(): number {
    for (let i = 0; i < this.n; i++)
      if (this.state[i] === B.FREE) {
        this.born[i] = ++this.seq;
        this.pop[i] = 0;
        this.roll[i] = 0;
        this.bounces[i] = 0;
        this.still[i] = 0;
        this.awake[i] = 0;
        this.home[i * 4] = 1;
        this.home[i * 4 + 2] = -1;
        return i;
      }
    return -1;
  }

  free(i: number): void {
    if (this.state[i] === B.LOOSE) this.looseCount--;
    this.state[i] = B.FREE;
  }

  /** Oldest loose bale (to tidy away), or -1. */
  oldestLoose(): number {
    let best = -1;
    for (let i = 0; i < this.n; i++) if (this.state[i] === B.LOOSE && (best < 0 || this.born[i] < this.born[best])) best = i;
    return best;
  }

  /** Put bale `i` on the ground (or in the air) with a velocity. */
  setLoose(i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, yaw: number): void {
    if (this.state[i] !== B.LOOSE) this.looseCount++;
    this.state[i] = B.LOOSE;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.yaw[i] = yaw;
    this.awake[i] = 1;
    this.still[i] = 0;
  }

  /** Keep loose bale `i` inside this rectangle (its field plus a margin): it stops at the headland. */
  setHome(i: number, x0: number, z0: number, x1: number, z1: number): void {
    const o = i * 4;
    this.home[o] = x0;
    this.home[o + 1] = z0;
    this.home[o + 2] = x1;
    this.home[o + 3] = z1;
  }

  /** Start a flight from where the bale is now to a stack or pile slot. */
  fly(i: number, to: number, slot: number, secs: number, arc: number): void {
    if (this.state[i] === B.LOOSE) this.looseCount--;
    this.state[i] = to;
    this.slot[i] = slot;
    this.sx[i] = this.x[i];
    this.sy[i] = this.y[i];
    this.sz[i] = this.z[i];
    this.t[i] = 0;
    this.dur[i] = secs;
    this.arc[i] = arc;
    this.awake[i] = 0;
  }

  /** Wake a sleeping loose bale with a shove. */
  shove(i: number, vx: number, vz: number, vy = 0): void {
    this.vx[i] = vx;
    this.vz[i] = vz;
    if (vy > 0) this.vy[i] = vy;
    this.awake[i] = 1;
    this.still[i] = 0;
  }

  update(dt: number): void {
    const r = BALES.r;
    const host = this.host;
    const pose = this.pose;
    for (let i = 0; i < this.n; i++) {
      const s = this.state[i];
      if (s === B.FREE) continue;
      if (this.pop[i] > 0) this.pop[i] = Math.max(0, this.pop[i] - dt * 4);
      if (s === B.LOOSE) {
        if (!this.awake[i]) continue;
        this.vy[i] -= 20 * dt;
        this.x[i] += this.vx[i] * dt;
        this.y[i] += this.vy[i] * dt;
        this.z[i] += this.vz[i] * dt;
        // a round bale rolls across its axis and barely slides along it
        const ax = Math.cos(this.yaw[i]);
        const az = -Math.sin(this.yaw[i]);
        const along = this.vx[i] * ax + this.vz[i] * az;
        const ground = this.y[i] <= r + 1e-3;
        if (ground) {
          if (this.vy[i] < -2.2 && this.bounces[i] < 3) {
            const sp = -this.vy[i];
            this.vy[i] = sp * 0.36;
            this.bounces[i]++;
            host.onBounce(i, sp);
          } else this.vy[i] = 0;
          this.y[i] = r;
          // kill the sliding part fast, roll on with rolling resistance
          const k = Math.exp(-6 * dt);
          this.vx[i] -= ax * along * (1 - k);
          this.vz[i] -= az * along * (1 - k);
          const fr = Math.exp(-1.25 * dt);
          this.vx[i] *= fr;
          this.vz[i] *= fr;
          // a bale from the field stops at its edge (a soft bump back), never rolls onto the road
          const o = i * 4;
          const h = this.home;
          if (h[o + 2] >= h[o]) {
            if (this.x[i] < h[o]) {
              this.x[i] = h[o];
              if (this.vx[i] < 0) this.vx[i] *= -0.3;
            } else if (this.x[i] > h[o + 2]) {
              this.x[i] = h[o + 2];
              if (this.vx[i] > 0) this.vx[i] *= -0.3;
            }
            if (this.z[i] < h[o + 1]) {
              this.z[i] = h[o + 1];
              if (this.vz[i] < 0) this.vz[i] *= -0.3;
            } else if (this.z[i] > h[o + 3]) {
              this.z[i] = h[o + 3];
              if (this.vz[i] > 0) this.vz[i] *= -0.3;
            }
          }
        }
        // spin about the axis from the rolling speed (perpendicular part)
        const px = -az;
        const pz = ax;
        this.roll[i] += ((this.vx[i] * px + this.vz[i] * pz) / r) * dt;
        const sp2 = this.vx[i] * this.vx[i] + this.vz[i] * this.vz[i];
        if (ground && sp2 < 0.04 && Math.abs(this.vy[i]) < 0.01) {
          this.still[i] += dt;
          if (this.still[i] > 0.25) {
            this.awake[i] = 0;
            this.vx[i] = this.vz[i] = this.vy[i] = 0;
          }
        } else this.still[i] = 0;
        continue;
      }
      if (s === B.TO_STACK || s === B.TO_PILE) {
        this.t[i] += dt;
        const u = Math.min(1, this.t[i] / this.dur[i]);
        if (s === B.TO_STACK) host.stackPose(this.slot[i], pose);
        else host.pilePose(this.slot[i], pose);
        const e = u * u * (3 - 2 * u);
        this.x[i] = this.sx[i] + (pose.x - this.sx[i]) * e;
        this.z[i] = this.sz[i] + (pose.z - this.sz[i]) * e;
        this.y[i] = this.sy[i] + (pose.y - this.sy[i]) * u + this.arc[i] * 4 * u * (1 - u);
        this.roll[i] += dt * 9;
        if (u >= 1) {
          this.state[i] = s === B.TO_STACK ? B.STACK : B.PILE;
          this.pop[i] = 1;
          this.roll[i] = 0;
          host.onLanded(i, s);
        }
      }
    }
  }

  /** Loose-bale contacts: awake bales push the ones they touch (so a burst of bales spreads out instead of overlapping). */
  separate(): void {
    const min = BALES.r * 2 * 0.92;
    const min2 = min * min;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== B.LOOSE || !this.awake[i] || this.y[i] > BALES.r * 2.2) continue;
      for (let j = 0; j < this.n; j++) {
        if (j === i || this.state[j] !== B.LOOSE) continue;
        const dx = this.x[j] - this.x[i];
        const dz = this.z[j] - this.z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 >= min2 || d2 < 1e-6 || Math.abs(this.y[j] - this.y[i]) > BALES.r * 1.6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        this.x[i] -= nx * push;
        this.z[i] -= nz * push;
        this.x[j] += nx * push;
        this.z[j] += nz * push;
        // pass a share of the momentum on (a rolling bale knocks another)
        const rel = (this.vx[i] - this.vx[j]) * nx + (this.vz[i] - this.vz[j]) * nz;
        if (rel > 0) {
          this.vx[i] -= nx * rel * 0.5;
          this.vz[i] -= nz * rel * 0.5;
          this.vx[j] += nx * rel * 0.5;
          this.vz[j] += nz * rel * 0.5;
          this.awake[j] = 1;
          this.still[j] = 0;
        }
      }
    }
  }

  /** Write the instance buffers (packed). */
  render(time: number): void {
    const host = this.host;
    const pose = this.pose;
    let k = 0;
    for (let i = 0; i < this.n; i++) {
      const s = this.state[i];
      if (s === B.FREE) continue;
      const pop = this.pop[i];
      const sq = pop > 0 ? Math.sin(pop * Math.PI) * 0.22 : 0;
      if (s === B.STACK || s === B.PILE) {
        if (s === B.STACK) host.stackPose(this.slot[i], pose);
        else host.pilePose(this.slot[i], pose);
        _p.set(pose.x, pose.y - sq * BALES.r * 0.5, pose.z);
        _q.copy(pose.q);
      } else {
        _p.set(this.x[i], this.y[i], this.z[i]);
        _e.set(this.roll[i], this.yaw[i], 0, 'YXZ');
        _q.setFromEuler(_e);
        if (s === B.TO_STACK || s === B.TO_PILE) {
          // tumble end over end in the air
          _q2.setFromAxisAngle(_y, this.t[i] * 3);
          _q.premultiply(_q2);
        }
      }
      _s.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(k, _m);
      // every bale its own hue; fresh landings flash bright
      const h = ((i * 2654435761) >>> 0) / 4294967296;
      const lum = 0.9 + h * 0.18 + pop * 0.35;
      _c.setRGB(lum, lum * (0.97 + h * 0.04), lum * (0.92 + ((i * 7) % 5) * 0.02));
      this.mesh.setColorAt(k, _c);
      k++;
    }
    void time;
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
