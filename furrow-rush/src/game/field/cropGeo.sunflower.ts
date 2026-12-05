// Sunflower tuft (24 tris): stem, three arching leaves and a head (dark disc + a ring
// of petals) built facing +z and tilted up. The crop shader (SUNFLOWER.shader) turns
// the whole tuft about its stem so every head faces the sun. Same attributes as the
// M1 tufts: position + part (shade, accent); petals are the accent (they bloom).
import * as THREE from 'three';
import { mulberry32 } from '../util';

const STEM_H = 1.62;
/** Head tilt from vertical (rad): faces up toward a high sun and the camera. */
const TILT = 0.75;

export function sunflowerGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const part: number[] = [];
  const tri = (a: number[], b: number[], c: number[], shade: number, acc: number) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) part.push(shade, acc);
  };
  const r = mulberry32(53);
  // stem: crossed tapering quads
  for (const [dx, dz] of [[0.035, 0], [0, 0.035]]) {
    tri([-dx, 0, -dz], [dx, 0, dz], [dx * 0.6, STEM_H, dz * 0.6], 0.85, 0);
    tri([-dx, 0, -dz], [dx * 0.6, STEM_H, dz * 0.6], [-dx * 0.6, STEM_H, -dz * 0.6], 0.85, 0);
  }
  // leaves: two tris each, arching out and down
  for (let k = 0; k < 3; k++) {
    const a = k * 2.3 + r() * 0.4 + 0.9;
    const y = 0.45 + k * 0.32;
    const cx = Math.cos(a);
    const sz = Math.sin(a);
    const mx = cx * 0.13;
    const mz = sz * 0.13;
    tri([-sz * 0.03, y, cx * 0.03], [sz * 0.03, y, -cx * 0.03], [mx, y + 0.12, mz], 1.0, 0);
    tri([mx - sz * 0.07, y + 0.12, mz + cx * 0.07], [mx + sz * 0.07, y + 0.12, mz - cx * 0.07], [cx * 0.24, y + 0.02, sz * 0.24], 1.05, 0);
  }
  // head frame: n faces +z tilted up; e1 across, e2 "up" inside the disc plane
  const n = [0, Math.cos(TILT), Math.sin(TILT)];
  const e1 = [1, 0, 0];
  const e2 = [0, Math.sin(TILT), -Math.cos(TILT)];
  const C = [0, STEM_H + 0.02, 0.05];
  const at = (u: number, v: number, lift: number) => [C[0] + e1[0] * u + e2[0] * v + n[0] * lift, C[1] + e1[1] * u + e2[1] * v + n[1] * lift, C[2] + e1[2] * u + e2[2] * v + n[2] * lift];
  // seed disc (a hexagon, dark)
  const R0 = 0.075;
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2;
    const a1 = ((k + 1) / 6) * Math.PI * 2;
    tri(at(0, 0, 0.012), at(Math.cos(a0) * R0, Math.sin(a0) * R0, 0), at(Math.cos(a1) * R0, Math.sin(a1) * R0, 0), 0.42, 0);
  }
  // petals (accent: they bloom gold in the second half of growth)
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    const rb = R0 * 0.9;
    const rt = 0.175;
    tri(at(Math.cos(a - 0.3) * rb, Math.sin(a - 0.3) * rb, -0.004), at(Math.cos(a + 0.3) * rb, Math.sin(a + 0.3) * rb, -0.004), at(Math.cos(a) * rt, Math.sin(a) * rt, -0.03), 1.15, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 2));
  g.computeVertexNormals();
  // soften normals toward up like the M1 tufts (thin cards light like a lawn)
  const nn = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nn.count; i++) {
    const x = nn.getX(i) * 0.5;
    const y = Math.abs(nn.getY(i)) * 0.5 + 0.5;
    const z = nn.getZ(i) * 0.5;
    const l = Math.hypot(x, y, z);
    nn.setXYZ(i, x / l, y / l, z / l);
  }
  g.computeBoundingSphere();
  return g;
}
