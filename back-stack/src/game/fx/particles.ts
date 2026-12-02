// Pooled, instanced particle bursts (wood chips, leaves, sparkles, dust, poofs).
import * as THREE from 'three';

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; vr: number;
  life: number; max: number;
  size: number;
  grav: number;
  drag: number;
  r: number; g: number; b: number;
  shrink: boolean;
}

export interface BurstOpts {
  count: number;
  color: number | number[];
  speed?: number;
  up?: number;
  spread?: number;
  size?: number;
  life?: number;
  gravity?: number;
  drag?: number;
  shape?: 'cube' | 'leaf';
}

export class Particles {
  private cubes: THREE.InstancedMesh;
  private pool: P[] = [];
  private live: P[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private readonly cap: number;
  /** Share of particles actually spawned (Effects setting). */
  density = 1;

  constructor(scene: THREE.Scene, cap = 600) {
    this.cap = cap;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.cubes = new THREE.InstancedMesh(geo, mat, cap);
    this.cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cubes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.cubes.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.cubes.frustumCulled = false;
    this.cubes.count = 0;
    scene.add(this.cubes);
  }

  burst(x: number, y: number, z: number, o: BurstOpts): void {
    const cols = Array.isArray(o.color) ? o.color : [o.color];
    const count = this.density >= 1 ? o.count : Math.max(1, Math.round(o.count * this.density));
    for (let i = 0; i < count; i++) {
      if (this.live.length >= this.cap) {
        // recycle oldest
        const old = this.live.shift()!;
        this.pool.push(old);
      }
      const p = this.pool.pop() ?? ({} as P);
      const a = Math.random() * Math.PI * 2;
      const sp = (o.speed ?? 4) * (0.4 + Math.random() * 0.8);
      const spread = o.spread ?? 1;
      p.x = x + (Math.random() - 0.5) * 0.3;
      p.y = y + (Math.random() - 0.5) * 0.3;
      p.z = z + (Math.random() - 0.5) * 0.3;
      p.vx = Math.cos(a) * sp * spread;
      p.vz = Math.sin(a) * sp * spread;
      p.vy = (o.up ?? 4) * (0.5 + Math.random() * 0.8);
      p.rx = Math.random() * 6;
      p.ry = Math.random() * 6;
      p.vr = (Math.random() - 0.5) * 14;
      p.max = p.life = (o.life ?? 0.7) * (0.6 + Math.random() * 0.7);
      p.size = (o.size ?? 0.12) * (0.6 + Math.random() * 0.8);
      p.grav = o.gravity ?? 14;
      p.drag = o.drag ?? 1.5;
      this.c.set(cols[(Math.random() * cols.length) | 0]);
      p.r = this.c.r;
      p.g = this.c.g;
      p.b = this.c.b;
      p.shrink = true;
      this.live.push(p);
    }
  }

  update(dt: number): void {
    let n = 0;
    const live = this.live;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.life -= dt;
      if (p.life <= 0) {
        live[i] = live[live.length - 1];
        live.pop();
        this.pool.push(p);
        continue;
      }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vz *= d;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.35;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      p.rx += p.vr * dt;
      p.ry += p.vr * 0.7 * dt;
    }
    for (const p of live) {
      const k = p.life / p.max;
      const s = p.size * (p.shrink ? Math.min(1, k * 2.5) : 1);
      this.e.set(p.rx, p.ry, 0);
      this.q.setFromEuler(this.e);
      this.v.set(p.x, p.y, p.z);
      this.s.set(s, s, s);
      this.m.compose(this.v, this.q, this.s);
      this.cubes.setMatrixAt(n, this.m);
      this.c.setRGB(p.r, p.g, p.b);
      this.cubes.setColorAt(n, this.c);
      n++;
    }
    this.cubes.count = n;
    if (n) {
      const im = this.cubes.instanceMatrix;
      const ic = this.cubes.instanceColor!;
      im.clearUpdateRanges();
      im.addUpdateRange(0, n * 16);
      im.needsUpdate = true;
      ic.clearUpdateRanges();
      ic.addUpdateRange(0, n * 3);
      ic.needsUpdate = true;
    }
  }
}
