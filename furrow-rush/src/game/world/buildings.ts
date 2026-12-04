// Yard buildings as painted geometry merged into one static batch: barn, Sell Pit
// with its striped stall, workshop lean-to, windmill tower, footbridge.
import * as THREE from 'three';
import { PAL } from '../config/palette';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';
import type { Colliders } from './colliders';
import { BARN, BRIDGE, PIT, STALL, WINDMILL, WORKSHOP } from './layout';

function prism(w: number, h: number, d: number, color: number): THREE.BufferGeometry {
  // triangular roof prism along Z
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return paint(g, color, 0.05);
}

export function barnGeos(col: Colliders): THREE.BufferGeometry[] {
  const { x, z, w, d } = BARN;
  const out: THREE.BufferGeometry[] = [];
  out.push(pbox(w, 5, d, PAL.barn, x, 2.5, z, 0, 0.1));
  out.push(pbox(w + 0.2, 0.4, d + 0.2, PAL.stone, x, 0.2, z, 0, 0.06));
  // gambrel-ish roof: two slopes + ridge prism
  out.push(T(prism(w + 0.8, 2.6, d + 0.6, PAL.barnRoof), x, 5, z));
  out.push(T(prism(w - 1.6, 1.0, d + 0.62, PAL.trim), x, 5.0, z));
  out.push(T(prism(w - 2.4, 0.7, d + 0.64, PAL.barnRoof), x, 5.05, z));
  // big doors with white X trim on the north face (toward the road)
  const fz = z - d / 2 - 0.06;
  out.push(pbox(4.2, 3.8, 0.12, PAL.barnRoof, x, 1.9, fz));
  out.push(pbox(4.4, 0.22, 0.16, PAL.trim, x, 3.85, fz - 0.02));
  out.push(pbox(0.22, 3.9, 0.16, PAL.trim, x - 2.15, 1.95, fz - 0.02));
  out.push(pbox(0.22, 3.9, 0.16, PAL.trim, x + 2.15, 1.95, fz - 0.02));
  out.push(pbox(0.22, 3.9, 0.16, PAL.trim, x, 1.95, fz - 0.02));
  for (const sx of [-1, 1]) {
    out.push(T(paint(new THREE.BoxGeometry(0.18, 4.6, 0.1), PAL.trim), x + sx * 1.07, 1.95, fz - 0.03, 0, 0, sx * 0.55));
    out.push(T(paint(new THREE.BoxGeometry(0.18, 4.6, 0.1), PAL.trim), x + sx * 1.07, 1.95, fz - 0.03, 0, 0, -sx * 0.55));
  }
  // hay loft
  out.push(pbox(1.6, 1.3, 0.12, PAL.barnRoof, x, 5.6, fz + 0.3));
  out.push(pbox(1.8, 1.5, 0.08, PAL.trim, x, 5.6, fz + 0.26));
  out.push(pbox(1.5, 0.6, 0.14, PAL.straw, x, 5.2, fz + 0.22));
  // side windows
  for (const sz of [-2, 2]) {
    out.push(pbox(0.1, 1.0, 1.2, PAL.trim, x - w / 2 - 0.05, 3, z + sz));
    out.push(pbox(0.12, 0.8, 1.0, PAL.glass, x - w / 2 - 0.07, 3, z + sz));
  }
  col.addBox(x, z, w / 2 + 0.2, d / 2 + 0.2);
  // hay bales stacked by the barn
  for (let i = 0; i < 3; i++) out.push(cyl(0.7, 0.7, 1.1, 10, PAL.straw, x + w / 2 + 1.2, 0.7, z - 2 + i * 1.5, 0, 0, Math.PI / 2));
  out.push(cyl(0.7, 0.7, 1.1, 10, PAL.straw, x + w / 2 + 1.2, 1.9, z - 1.25, 0, 0, Math.PI / 2));
  col.addBox(x + w / 2 + 1.2, z - 0.5, 0.8, 2.4);
  return out;
}

export function pitGeos(col: Colliders): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const { x, z, w, d } = PIT;
  out.push(pbox(w + 1.2, 0.08, d + 1.2, PAL.stone, x, 0.04, z, 0, 0.04));
  out.push(pbox(w, 0.06, d, 0x4a4d55, x, 0.08, z, 0, 0.02));
  for (let i = 0; i <= 8; i++) out.push(pbox(0.12, 0.05, d - 0.2, PAL.metal, x - w / 2 + 0.3 + (i * (w - 0.6)) / 8, 0.12, z, 0, 0.01));
  // yellow/black hazard edges
  for (let i = 0; i < 8; i++) {
    out.push(pbox(w / 8, 0.06, 0.3, i % 2 ? PAL.gold : PAL.charcoal, x - w / 2 + (w / 8) * (i + 0.5), 0.1, z - d / 2 - 0.35, 0, 0.01));
    out.push(pbox(w / 8, 0.06, 0.3, i % 2 ? PAL.charcoal : PAL.gold, x - w / 2 + (w / 8) * (i + 0.5), 0.1, z + d / 2 + 0.35, 0, 0.01));
  }
  // striped awning stall behind the pit
  const sx = STALL.x;
  const sz = STALL.z;
  for (const px of [-3, 3]) {
    out.push(pbox(0.2, 2.8, 0.2, PAL.wood, sx + px, 1.4, sz + 1));
    out.push(pbox(0.2, 3.2, 0.2, PAL.wood, sx + px, 1.6, sz - 1));
    col.addCircle(sx + px, sz + 1, 0.35);
    col.addCircle(sx + px, sz - 1, 0.35);
  }
  for (let i = 0; i < 7; i++) out.push(T(paint(new THREE.BoxGeometry(6.8 / 7, 0.1, 2.9), i % 2 ? PAL.awningA : PAL.awningB, 0.02), sx - 3.4 + (6.8 / 7) * (i + 0.5), 3.15, sz, 0.18, 0, 0));
  for (let i = 0; i < 7; i++) out.push(T(paint(new THREE.ConeGeometry(0.42, 0.45, 3), i % 2 ? PAL.awningA : PAL.awningB, 0), sx - 3.4 + (6.8 / 7) * (i + 0.5), 2.78, sz + 1.48, Math.PI, 0, 0));
  out.push(pbox(6, 1.0, 0.8, PAL.wood, sx, 0.5, sz + 0.5));
  out.push(pbox(6.2, 0.12, 1.0, PAL.trim, sx, 1.06, sz + 0.5));
  // crates of produce on the counter
  for (let i = 0; i < 4; i++) {
    out.push(pbox(0.9, 0.4, 0.6, PAL.woodDark, sx - 2.2 + i * 1.45, 1.3, sz + 0.5));
    out.push(pbox(0.8, 0.2, 0.5, [PAL.wheatRipe, PAL.cornCob, PAL.canolaFlower, PAL.awningA][i], sx - 2.2 + i * 1.45, 1.55, sz + 0.5, 0, 0.08));
  }
  // sign board
  out.push(pbox(2.8, 0.9, 0.12, PAL.trim, sx, 3.9, sz + 1.1));
  out.push(pbox(2.5, 0.6, 0.14, PAL.combine, sx, 3.9, sz + 1.12));
  col.addBox(sx, sz + 0.5, 3.1, 0.5);
  return out;
}

export function workshopGeos(col: Colliders): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const r = WORKSHOP.shed;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  // a small barn-red shed with a big open door facing the pad row (west)
  out.push(pbox(w, 3.4, d, PAL.barn, cx, 1.7, cz, 0, 0.1));
  out.push(pbox(0.12, 0.35, d + 0.1, PAL.trim, r.x0 - 0.02, 3.3, cz));
  for (const side of [-1, 1]) out.push(T(paint(new THREE.BoxGeometry(w / 2 + 0.9, 0.22, d + 0.8), PAL.barnRoof, 0.04), cx + side * (w / 4 + 0.1), 4.05, cz, 0, 0, -side * 0.5));
  out.push(pbox(0.1, 2.8, 5, PAL.charcoal, r.x0 - 0.03, 1.4, cz));
  out.push(pbox(0.14, 0.25, 5.4, PAL.trim, r.x0 - 0.05, 2.9, cz));
  // tools on the open floor + a sign with a wrench badge
  out.push(pbox(1.2, 0.9, 0.7, PAL.woodDark, r.x0 + 1.2, 0.45, cz - 1.6));
  out.push(cyl(0.35, 0.35, 0.9, 8, PAL.awningA, r.x0 + 1.1, 0.45, cz + 1.8));
  out.push(cyl(0.35, 0.35, 0.9, 8, PAL.implement, r.x0 + 1.1, 0.45, cz + 2.6));
  out.push(pbox(0.12, 1.1, 3.2, PAL.trim, r.x0 - 0.1, 3.9, cz));
  out.push(pbox(0.14, 0.7, 2.8, PAL.tractor, r.x0 - 0.12, 3.9, cz));
  col.addBox(cx, cz, w / 2, d / 2);
  return out;
}

export function windmillGeos(col: Colliders): { geos: THREE.BufferGeometry[]; hub: THREE.Vector3 } {
  const out: THREE.BufferGeometry[] = [];
  const { x, z } = WINDMILL;
  out.push(cyl(1.1, 1.9, 9, 8, PAL.trim, x, 4.5, z));
  out.push(cyl(1.25, 1.25, 0.25, 8, PAL.barn, x, 3, z));
  out.push(cyl(1.15, 1.15, 0.25, 8, PAL.barn, x, 6, z));
  out.push(T(paint(new THREE.ConeGeometry(1.5, 2, 8), PAL.barnRoof, 0.04), x, 10, z));
  out.push(pbox(1.2, 1.8, 0.1, PAL.woodDark, x + 0.6, 0.9, z + 1.6, 0.4));
  out.push(pbox(0.6, 0.6, 0.1, PAL.glass, x + 1.05, 5, z + 1.2, 0.6));
  col.addCircle(x, z, 2.0);
  return { geos: out, hub: new THREE.Vector3(x + 1.3, 8.8, z + 1.3) };
}

export function bladeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(cyl(0.3, 0.3, 0.5, 8, PAL.charcoal, 0, 0, 0, Math.PI / 2, 0, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const g = merge([pbox(0.14, 4.2, 0.1, PAL.woodDark, 0, 2.3, 0, 0, 0.02), pbox(1.0, 3.4, 0.06, i % 2 ? PAL.trim : 0xf4e6c4, 0.55, 2.6, 0.04, 0, 0.02)]);
    parts.push(T(g, 0, 0, 0.2, 0, 0, a));
  }
  return merge(parts);
}

export function bridgeGeos(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const { x, z } = BRIDGE;
  out.push(pbox(2.4, 0.25, 10, PAL.wood, x, 0.45, z, 0, 0.04));
  for (let i = 0; i < 9; i++) out.push(pbox(2.5, 0.06, 0.5, PAL.woodDark, x, 0.6, z - 4.4 + i * 1.1, 0, 0.01));
  for (const sx of [-1.2, 1.2]) {
    out.push(pbox(0.12, 0.12, 10, PAL.woodDark, x + sx, 1.3, z));
    for (let i = 0; i < 5; i++) out.push(pbox(0.14, 1.0, 0.14, PAL.woodDark, x + sx, 0.9, z - 4.5 + i * 2.25));
  }
  return out;
}
