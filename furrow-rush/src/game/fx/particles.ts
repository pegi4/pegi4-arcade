// Pooled particles in two InstancedMeshes (chunks + puffs). Active particles stay
// packed at the front of the arrays (swap-remove), so draw count = live count.
import * as THREE from 'three';
import { PAL } from '../config/palette';

export type PKind = 'clod' | 'dust' | 'seed' | 'chaff' | 'exhaust' | 'flame' | 'confetti' | 'sparkle' | 'grain' | 'ring';

interface KindDef {
  puff: boolean;
  color: number;
  size: [number, number];
  life: [number, number];
  gravity: number;
  drag: number;
  spread: number;
  up: [number, number];
  /** Scale over life: >1 grows (puffs), <1 shrinks. */
  grow: number;
  spin: number;
}

const K: Record<PKind, KindDef> = {
  clod: { puff: false, color: PAL.clod, size: [0.12, 0.22], life: [0.5, 0.8], gravity: 16, drag: 1, spread: 1.6, up: [2.5, 4.5], grow: 0.6, spin: 8 },
  dust: { puff: true, color: PAL.dust, size: [0.35, 0.6], life: [0.7, 1.1], gravity: -0.6, drag: 2.5, spread: 1.2, up: [0.4, 1.2], grow: 2.4, spin: 1 },
  seed: { puff: true, color: PAL.seedPuff, size: [0.18, 0.3], life: [0.35, 0.55], gravity: 2, drag: 3, spread: 1.6, up: [1.2, 2.2], grow: 1.8, spin: 0 },
  chaff: { puff: false, color: PAL.chaff, size: [0.07, 0.13], life: [0.6, 1.0], gravity: 3, drag: 2.2, spread: 3, up: [1, 3], grow: 0.7, spin: 10 },
  exhaust: { puff: true, color: PAL.exhaust, size: [0.22, 0.32], life: [0.8, 1.2], gravity: -1.8, drag: 1.6, spread: 0.35, up: [1.0, 1.6], grow: 3.2, spin: 0.2 },
  flame: { puff: true, color: PAL.flame, size: [0.2, 0.3], life: [0.3, 0.45], gravity: -4, drag: 1.5, spread: 0.5, up: [1.5, 2.5], grow: 1.6, spin: 0.5 },
  confetti: { puff: false, color: 0xffffff, size: [0.14, 0.22], life: [1.4, 2.2], gravity: 6, drag: 1.8, spread: 6, up: [6, 11], grow: 1, spin: 9 },
  sparkle: { puff: false, color: PAL.sparkle, size: [0.1, 0.18], life: [0.35, 0.6], gravity: -1, drag: 2, spread: 2.2, up: [1, 2.5], grow: 0.2, spin: 12 },
  grain: { puff: true, color: PAL.straw, size: [0.25, 0.4], life: [0.4, 0.6], gravity: -1, drag: 3, spread: 1.4, up: [0.6, 1.4], grow: 2, spin: 0 },
  ring: { puff: true, color: 0xffffff, size: [0.25, 0.35], life: [0.5, 0.7], gravity: 0, drag: 2, spread: 0, up: [0.3, 0.5], grow: 1.5, spin: 0 },
};

// no vertex colours on these geometries: the colour is per instance only
const CHUNK_MAT = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
// puffs are soft blobs, not rocks: smooth spheres, light and self-lit, with a radial
// alpha (edges facing away from the camera fade out) and a per-instance fade over life
const PUFF_MAT = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x606060, transparent: true, depthWrite: false });
PUFF_MAT.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;\nvarying float vRim;')
    .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvFade = aFade;\nvRim = abs(normalize(transformedNormal).z);');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;\nvarying float vRim;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade * smoothstep(0.05, 0.75, vRim);');
};
PUFF_MAT.customProgramCacheKey = () => 'puff';

class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly max: number;
  n = 0;
  readonly p: Float32Array;
  readonly v: Float32Array;
  readonly life: Float32Array;
  readonly age: Float32Array;
  readonly size: Float32Array;
  readonly kind: Uint8Array;
  readonly rot: Float32Array;
  readonly col: Float32Array;
  /** Per-instance opacity (puffs only). */
  readonly fade: Float32Array | null = null;
  private fadeAttr: THREE.InstancedBufferAttribute | null = null;
  private colDirty = false;

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, max: number, mat: THREE.Material) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.size = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.rot = new Float32Array(max * 2);
    this.col = this.mesh.instanceColor.array as Float32Array;
    if (mat === PUFF_MAT) {
      this.fade = new Float32Array(max);
      this.fadeAttr = new THREE.InstancedBufferAttribute(this.fade, 1);
      this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aFade', this.fadeAttr);
    }
  }

  flushFade(): void {
    if (this.fadeAttr && this.n) this.fadeAttr.needsUpdate = true;
  }

  spawn(): number {
    if (this.n >= this.max) {
      // recycle the oldest-looking slot
      return (Math.random() * this.max) | 0;
    }
    return this.n++;
  }

  setColor(i: number, c: THREE.Color): void {
    this.col[i * 3] = c.r;
    this.col[i * 3 + 1] = c.g;
    this.col[i * 3 + 2] = c.b;
    this.colDirty = true;
  }

  kill(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.p[i * 3] = this.p[j * 3];
    this.p[i * 3 + 1] = this.p[j * 3 + 1];
    this.p[i * 3 + 2] = this.p[j * 3 + 2];
    this.v[i * 3] = this.v[j * 3];
    this.v[i * 3 + 1] = this.v[j * 3 + 1];
    this.v[i * 3 + 2] = this.v[j * 3 + 2];
    this.life[i] = this.life[j];
    this.age[i] = this.age[j];
    this.size[i] = this.size[j];
    this.kind[i] = this.kind[j];
    this.rot[i * 2] = this.rot[j * 2];
    this.rot[i * 2 + 1] = this.rot[j * 2 + 1];
    this.col[i * 3] = this.col[j * 3];
    this.col[i * 3 + 1] = this.col[j * 3 + 1];
    this.col[i * 3 + 2] = this.col[j * 3 + 2];
    this.colDirty = true;
  }

  flushColors(): void {
    if (!this.colDirty) return;
    this.colDirty = false;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

const KINDS = Object.keys(K) as PKind[];
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Particles {
  private chunks: Pool;
  private puffs: Pool;

  constructor(scene: THREE.Scene) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const puff = new THREE.IcosahedronGeometry(0.6, 1);
    puff.deleteAttribute('uv');
    box.deleteAttribute('uv');
    this.chunks = new Pool(scene, box, 420, CHUNK_MAT);
    this.puffs = new Pool(scene, puff, 320, PUFF_MAT);
  }

  /** Spawn n particles of a kind. Optional base velocity (vx, vz) and colour override. */
  emit(kind: PKind, x: number, y: number, z: number, n: number, vx = 0, vz = 0, color = -1, spreadMul = 1): void {
    const d = K[kind];
    const pool = d.puff ? this.puffs : this.chunks;
    const ki = KINDS.indexOf(kind);
    for (let k = 0; k < n; k++) {
      const i = pool.spawn();
      pool.p[i * 3] = x + (Math.random() - 0.5) * 0.3;
      pool.p[i * 3 + 1] = y;
      pool.p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      const a = Math.random() * Math.PI * 2;
      const sp = Math.random() * d.spread * spreadMul;
      pool.v[i * 3] = vx + Math.cos(a) * sp;
      pool.v[i * 3 + 1] = d.up[0] + Math.random() * (d.up[1] - d.up[0]);
      pool.v[i * 3 + 2] = vz + Math.sin(a) * sp;
      pool.life[i] = d.life[0] + Math.random() * (d.life[1] - d.life[0]);
      pool.age[i] = 0;
      pool.size[i] = d.size[0] + Math.random() * (d.size[1] - d.size[0]);
      pool.kind[i] = ki;
      pool.rot[i * 2] = Math.random() * 6;
      pool.rot[i * 2 + 1] = Math.random() * 6;
      let c = color >= 0 ? color : d.color;
      if (kind === 'confetti' && color < 0) c = PAL.confetti[(Math.random() * PAL.confetti.length) | 0];
      _c.setHex(c);
      if (kind !== 'confetti') _c.multiplyScalar(0.9 + Math.random() * 0.2);
      pool.setColor(i, _c);
    }
  }

  update(dt: number): void {
    this.step(this.chunks, dt);
    this.step(this.puffs, dt);
  }

  private step(pool: Pool, dt: number): void {
    for (let i = 0; i < pool.n; i++) {
      pool.age[i] += dt;
      if (pool.age[i] >= pool.life[i]) {
        pool.kill(i);
        i--;
        continue;
      }
      const d = K[KINDS[pool.kind[i]]];
      const dr = Math.exp(-d.drag * dt);
      pool.v[i * 3] *= dr;
      pool.v[i * 3 + 2] *= dr;
      pool.v[i * 3 + 1] = pool.v[i * 3 + 1] * dr - d.gravity * dt;
      pool.p[i * 3] += pool.v[i * 3] * dt;
      pool.p[i * 3 + 1] += pool.v[i * 3 + 1] * dt;
      pool.p[i * 3 + 2] += pool.v[i * 3 + 2] * dt;
      if (pool.p[i * 3 + 1] < 0.05 && d.gravity > 0) {
        pool.p[i * 3 + 1] = 0.05;
        pool.v[i * 3 + 1] *= -0.3;
        pool.v[i * 3] *= 0.6;
        pool.v[i * 3 + 2] *= 0.6;
      }
      const k = pool.age[i] / pool.life[i];
      let s = pool.size[i] * (1 + (d.grow - 1) * k);
      if (d.puff && pool.fade) {
        // puffs swell and fade out instead of shrinking away
        pool.fade[i] = (k < 0.12 ? k / 0.12 : 1) * (1 - k) * (1 - k) * 0.9;
        if (k < 0.1) s *= 0.4 + (k / 0.1) * 0.6;
      } else if (k > 0.75) s *= 1 - (k - 0.75) / 0.25;
      pool.rot[i * 2] += d.spin * dt;
      _e.set(pool.rot[i * 2], pool.rot[i * 2 + 1], 0);
      _m.compose(_p.set(pool.p[i * 3], pool.p[i * 3 + 1], pool.p[i * 3 + 2]), _q.setFromEuler(_e), _s.set(s, KINDS[pool.kind[i]] === 'confetti' ? s * 0.25 : s, s));
      pool.mesh.setMatrixAt(i, _m);
    }
    pool.mesh.count = pool.n;
    if (pool.n) pool.mesh.instanceMatrix.needsUpdate = true;
    pool.flushColors();
    pool.flushFade();
  }
}
