// Grain arc: pooled gold beads on parabolas from the auger tip into a sink, and a
// grain mound that rises in the Sell Pit while it pours (then drains into the grate).
import * as THREE from 'three';
import { PAL } from '../config/palette';
import { MAT } from '../render/materials';
import { paint } from '../vehicles/meshes/parts';
import type { Particles } from './particles';

const MAX = 200;
/** Beads per second while pouring, bead radius and how fast the pit mound fills. */
export const POUR = { rate: 200, bead: 0.26, moundFill: 1 / 260, moundDrain: 0.7, moundR: 1.7 };
const LIFE = 0.6;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export class Grain {
  readonly mesh: THREE.InstancedMesh;
  private a = new Float32Array(MAX * 3);
  private b = new Float32Array(MAX * 3);
  private t = new Float32Array(MAX).fill(-1);
  private h = new Float32Array(MAX);
  private next = 0;
  private acc = 0;
  private particles: Particles;
  private mound: THREE.Mesh | null = null;
  private level = 0;
  private idle = 9;

  constructor(scene: THREE.Scene, particles: Particles) {
    this.particles = particles;
    this.mesh = new THREE.InstancedMesh(paint(new THREE.IcosahedronGeometry(POUR.bead, 0), PAL.bead, 0.2), MAT.std, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = MAX;
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    scene.add(this.mesh);
  }

  /** The sink where the grain mound rises (the Sell Pit). */
  setMound(scene: THREE.Scene, x: number, z: number): void {
    const g = paint(new THREE.ConeGeometry(POUR.moundR, 1, 9, 2), PAL.bead, 0.15, 11);
    g.translate(0, 0.5, 0);
    this.mound = new THREE.Mesh(g, MAT.std);
    this.mound.position.set(x, 0.06, z);
    this.mound.scale.set(0.4, 0.01, 0.4);
    this.mound.visible = false;
    this.mound.receiveShadow = true;
    scene.add(this.mound);
  }

  /** Mound top (coins burst from here). */
  moundTop(): number {
    return 0.1 + this.level * 1.1;
  }

  /** Pour from (ax,ay,az) toward (bx,bz) at `rate` beads/s. */
  pour(dt: number, ax: number, ay: number, az: number, bx: number, bz: number, rate = POUR.rate): void {
    this.idle = 0;
    this.acc += dt * rate;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      this.a[i * 3] = ax + (Math.random() - 0.5) * 0.2;
      this.a[i * 3 + 1] = ay;
      this.a[i * 3 + 2] = az + (Math.random() - 0.5) * 0.2;
      this.b[i * 3] = bx + (Math.random() - 0.5) * 0.9;
      this.b[i * 3 + 1] = this.moundTop() * 0.8;
      this.b[i * 3 + 2] = bz + (Math.random() - 0.5) * 0.9;
      this.h[i] = 0.6 + Math.random() * 0.9;
      this.t[i] = 0;
    }
  }

  update(dt: number): void {
    this.idle += dt;
    if (this.mound) {
      // drain back into the grate once the pour stops
      if (this.idle > 0.5) this.level = Math.max(0, this.level - dt * POUR.moundDrain);
      const m = this.mound;
      m.visible = this.level > 0.005;
      if (m.visible) {
        const w = 0.45 + 0.55 * Math.min(1, this.level * 1.6);
        m.scale.set(w, Math.max(0.01, this.level * 1.1), w);
      }
    }
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.t[i] < 0) continue;
      this.t[i] += dt;
      const k = this.t[i] / LIFE;
      if (k >= 1) {
        this.t[i] = -1;
        this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
        // only grain landing in the pit raises its mound (other sinks pour elsewhere)
        const m = this.mound;
        if (m && Math.abs(this.b[i * 3] - m.position.x) < 3 && Math.abs(this.b[i * 3 + 2] - m.position.z) < 3) this.level = Math.min(1, this.level + POUR.moundFill);
        if (Math.random() < 0.25) this.particles.emit(Math.random() < 0.5 ? 'grain' : 'sparkle', this.b[i * 3], this.b[i * 3 + 1] + 0.1, this.b[i * 3 + 2], 1);
        any = true;
        continue;
      }
      const x = this.a[i * 3] + (this.b[i * 3] - this.a[i * 3]) * k;
      const z = this.a[i * 3 + 2] + (this.b[i * 3 + 2] - this.a[i * 3 + 2]) * k;
      const y = this.a[i * 3 + 1] + (this.b[i * 3 + 1] - this.a[i * 3 + 1]) * k + Math.sin(k * Math.PI) * this.h[i];
      _e.set(k * 9, k * 7, 0);
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(1, 1, 1));
      this.mesh.setMatrixAt(i, _m);
      any = true;
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
