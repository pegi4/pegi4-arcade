// Crowds of little soldiers drawn with one InstancedMesh per crowd. The real
// head-count can be far larger than what we draw; visuals are capped and
// packed in a sunflower (Vogel) spiral around the crowd centre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS, UNIT } from './config';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function part(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  ng.deleteAttribute('uv');
  return ng;
}

export function soldierGeometry(team: 'blue' | 'red'): THREE.BufferGeometry {
  const main = team === 'blue' ? COLORS.blue : COLORS.red;
  const dark = team === 'blue' ? COLORS.blueDark : COLORS.redDark;
  const parts = [
    part(new THREE.BoxGeometry(0.2, 0.13, 0.12), 0x343a46, 0, 0.065, 0),
    part(new THREE.CylinderGeometry(0.1, 0.125, 0.27, 6), main, 0, 0.26, 0),
    part(new THREE.IcosahedronGeometry(0.105, 0), COLORS.skin, 0, 0.48, 0),
  ];
  if (team === 'blue') {
    parts.push(part(new THREE.SphereGeometry(0.118, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 0.5, 0));
    parts.push(part(new THREE.BoxGeometry(0.05, 0.05, 0.26), 0x2a2e36, 0.1, 0.3, -0.1));
  } else {
    parts.push(part(new THREE.ConeGeometry(0.035, 0.1, 4), 0xfff1d6, -0.07, 0.6, 0));
    parts.push(part(new THREE.ConeGeometry(0.035, 0.1, 4), 0xfff1d6, 0.07, 0.6, 0));
    parts.push(part(new THREE.BoxGeometry(0.2, 0.05, 0.05), dark, 0, 0.36, -0.06));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

const MAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const GEO: Record<string, THREE.BufferGeometry> = {};

interface U {
  x: number;
  z: number;
  ph: number;
}

export class Crowd {
  mesh: THREE.InstancedMesh;
  units: U[] = [];
  /** Real head-count. */
  count = 0;
  x = 0;
  z = 0;
  /** Facing: −1 = towards −z (squad), +1 = towards +z (enemies). */
  face: number;
  running = true;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);

  constructor(
    scene: THREE.Scene,
    team: 'blue' | 'red',
    private cap: number,
    private onDie?: (x: number, z: number) => void,
  ) {
    GEO[team] ??= soldierGeometry(team);
    this.mesh = new THREE.InstancedMesh(GEO[team], MAT, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.face = team === 'blue' ? -1 : 1;
    scene.add(this.mesh);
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
      this.units.push({ x: fx + (Math.random() - 0.5) * 0.6, z: fz + (Math.random() - 0.5) * 0.6, ph: Math.random() * 6.28 });
    }
    while (this.units.length > want) {
      // remove from the front edge (towards the enemy) for a "they fell here" read
      const u = this.units.pop()!;
      if (!silent) this.onDie?.(u.x, u.z);
    }
    // never draw more soldiers than are alive (dead crowds stop updating)
    this.mesh.count = Math.min(this.mesh.count, this.units.length);
  }

  update(dt: number, time: number): void {
    const k = 1 - Math.exp(-9 * dt);
    const n = this.units.length;
    const rot = this.face < 0 ? 0 : Math.PI;
    for (let i = 0; i < n; i++) {
      const u = this.units[i];
      const [sx, sz] = this.slot(i);
      u.x += (this.x + sx - u.x) * k;
      u.z += (this.z + sz - u.z) * k;
      const bob = this.running ? Math.abs(Math.sin(time * 13 + u.ph)) * 0.09 : Math.abs(Math.sin(time * 3 + u.ph)) * 0.02;
      const lean = this.running ? 0.18 * this.face : 0;
      this.e.set(lean, rot + Math.sin(time * 13 + u.ph) * (this.running ? 0.12 : 0.03), 0);
      this.q.setFromEuler(this.e);
      this.p.set(u.x, bob, u.z);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }
}
