// Ground: vertex-coloured terrain, dirt roads, gravel yard and the creek.
import * as THREE from 'three';
import { PAL } from '../config/palette';
import { mulberry32 } from '../util';
import { merge, paint, T } from '../vehicles/meshes/parts';
import { CREEK, CREEK_W, MAP, ROADS, YARD } from './layout';

const _c = new THREE.Color();
const _g = new THREE.Color(PAL.grass);
const _gd = new THREE.Color(PAL.grassDark);
const _gl = new THREE.Color(PAL.grassLight);

function noise2(x: number, z: number): number {
  const s = Math.sin(x * 0.045 + Math.sin(z * 0.03) * 2) * 0.5 + Math.sin(z * 0.05 + x * 0.02) * 0.5;
  return s * 0.5 + 0.5;
}

export function creekDist(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < CREEK.length - 1; i++) {
    const [ax, az] = CREEK[i];
    const [bx, bz] = CREEK[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best) best = d;
  }
  return best;
}

export function buildTerrain(scene: THREE.Scene): void {
  const size = MAP.half * 2 + 120;
  const seg = 90;
  const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).toNonIndexed();
  const pos = g.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const rnd = mulberry32(5);
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const n = noise2(x, z);
    _c.copy(_g).lerp(n > 0.6 ? _gl : _gd, Math.abs(n - 0.5) * 0.9);
    const cd = creekDist(x, z);
    if (cd < CREEK_W + 3) _c.lerp(_gd, 0.4);
    if (Math.abs(x) > MAP.half || Math.abs(z) > MAP.half) _c.lerp(_gd, 0.5);
    _c.multiplyScalar(0.97 + rnd() * 0.06);
    for (let k = 0; k < 3; k++) {
      cols[(i + k) * 3] = _c.r;
      cols[(i + k) * 3 + 1] = _c.g;
      cols[(i + k) * 3 + 2] = _c.b;
    }
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  scene.add(m);
}

/** Roads + yard as flat painted ribbons (merged into the static batch). */
export function roadGeos(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const r of ROADS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
    const h = Math.atan2(r.bx - r.ax, r.bz - r.az);
    const cx = (r.ax + r.bx) / 2;
    const cz = (r.az + r.bz) / 2;
    out.push(T(paint(new THREE.BoxGeometry(r.w + 0.6, 0.02, len + 0.6), PAL.roadEdge, 0.04), cx, 0.005, cz, 0, h, 0));
    out.push(T(paint(new THREE.BoxGeometry(r.w, 0.02, len), PAL.road, 0.05, 3), cx, 0.015, cz, 0, h, 0));
  }
  const yw = YARD.x1 - YARD.x0;
  const yd = YARD.z1 - YARD.z0;
  out.push(T(paint(new THREE.BoxGeometry(yw + 0.8, 0.02, yd + 0.8), PAL.roadEdge, 0.03), (YARD.x0 + YARD.x1) / 2, 0.006, (YARD.z0 + YARD.z1) / 2));
  out.push(T(paint(new THREE.BoxGeometry(yw, 0.02, yd), 0xe3c89c, 0.05, 9), (YARD.x0 + YARD.x1) / 2, 0.016, (YARD.z0 + YARD.z1) / 2));
  return out;
}

export function buildCreek(scene: THREE.Scene): void {
  const water: THREE.BufferGeometry[] = [];
  const banks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < CREEK.length - 1; i++) {
    const [ax, az] = CREEK[i];
    const [bx, bz] = CREEK[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const h = Math.atan2(bx - ax, bz - az);
    banks.push(T(paint(new THREE.BoxGeometry(CREEK_W + 2.2, 0.03, len + 2), PAL.soilDry, 0.08, i), (ax + bx) / 2, 0.01, (az + bz) / 2, 0, h, 0));
    water.push(T(paint(new THREE.BoxGeometry(CREEK_W, 0.03, len + 1), PAL.water, 0.04, i), (ax + bx) / 2, 0.04, (az + bz) / 2, 0, h, 0));
  }
  const b = new THREE.Mesh(merge(banks), new THREE.MeshLambertMaterial({ vertexColors: true }));
  b.receiveShadow = true;
  b.matrixAutoUpdate = false;
  scene.add(b);
  const w = new THREE.Mesh(merge(water), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1a5f80, emissiveIntensity: 0.25 }));
  w.matrixAutoUpdate = false;
  w.receiveShadow = true;
  scene.add(w);
}
