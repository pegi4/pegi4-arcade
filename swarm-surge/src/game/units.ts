// Crowds of robots. The real head-count can be far larger than what we draw;
// visuals are capped and packed in a sunflower (Vogel) spiral around the
// crowd centre. Rendering goes through the team's RobotPool.
import * as THREE from 'three';
import { UNIT } from './config';
import type { Clip, RobotPool } from './robots';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Robot height in world units. */
export const ROBOT_H = 0.66;

interface U {
  x: number;
  z: number;
  ph: number;
}

export class Crowd {
  units: U[] = [];
  /** Real head-count. */
  count = 0;
  x = 0;
  z = 0;
  /** Facing: −1 = towards −z (squad), +1 = towards +z (enemies). */
  face: number;
  running = true;
  /** Front ranks throw punches. */
  fighting = false;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(ROBOT_H, ROBOT_H, ROBOT_H);

  constructor(
    private pool: RobotPool,
    private cap: number,
    face: number,
    private onDie?: (x: number, z: number) => void,
  ) {
    this.face = face;
  }

  /** Radius of the drawn formation. */
  get radius(): number {
    return UNIT.spacing * Math.sqrt(Math.max(1, this.units.length)) * 1.02;
  }

  private slot(i: number): [number, number] {
    const r = UNIT.spacing * Math.sqrt(i + 0.5);
    const a = i * GOLDEN;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  /** Change the head-count. New soldiers run in from (fromX, fromZ) if given. */
  setCount(n: number, fromX?: number, fromZ?: number, silent = false): void {
    n = Math.max(0, Math.round(n));
    this.count = n;
    const want = Math.min(n, this.cap);
    while (this.units.length < want) {
      const [sx, sz] = this.slot(this.units.length);
      const fx = fromX ?? this.x + sx;
      const fz = fromZ ?? this.z + sz;
      this.units.push({ x: fx + (Math.random() - 0.5) * 0.6, z: fz + (Math.random() - 0.5) * 0.6, ph: Math.random() });
    }
    while (this.units.length > want) {
      const u = this.units.pop()!;
      if (!silent) this.onDie?.(u.x, u.z);
    }
  }

  /** Move soldiers towards their slots and push them into the team pool. */
  update(dt: number, time: number): void {
    const k = 1 - Math.exp(-9 * dt);
    const n = this.units.length;
    // baked robots face +z
    const yaw = this.face < 0 ? Math.PI : 0;
    const pool = this.pool;
    const runF = pool.frames('Running');
    const idleF = pool.frames('Idle');
    const punchF = pool.frames('Punch');
    const front = this.radius * 0.25;
    for (let i = 0; i < n; i++) {
      const u = this.units[i];
      const [sx, sz] = this.slot(i);
      u.x += (this.x + sx - u.x) * k;
      u.z += (this.z + sz - u.z) * k;
      let clip: Clip;
      let f: number;
      if (this.fighting && (u.z - this.z) * this.face > front) {
        clip = 'Punch';
        f = Math.floor((time * 1.6 + u.ph) * punchF) % punchF;
      } else if (this.running) {
        clip = 'Running';
        f = Math.floor((time * 1.5 + u.ph) * runF) % runF;
      } else {
        clip = 'Idle';
        f = Math.floor((time * 0.45 + u.ph) * idleF) % idleF;
      }
      this.e.set(0, yaw + (u.ph - 0.5) * 0.25, 0);
      this.q.setFromEuler(this.e);
      this.p.set(u.x, 0, u.z);
      this.m.compose(this.p, this.q, this.s);
      pool.add(clip, f, this.m);
    }
  }

  dispose(): void {
    this.units = [];
    this.count = 0;
  }
}
