// Grain Silo (plot `silo`) and the Truck Garage lot (plot `truckGarage`): painted
// geometry. The bin + elevator leg are rebuilt per silo level (taller each time);
// the intake grate, aprons and the garage lot are one static batch.
import * as THREE from 'three';
import { HAUL_PAL as H, HAUL_SITES, SILO } from '../config/haul';
import { PAL } from '../config/palette';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';
import type { Colliders } from './colliders';

const S = HAUL_SITES.silo;
const G = HAUL_SITES.garage;

/** Hazard-striped rim around a ground grate (w along x, d along z). */
export function grateGeos(x: number, z: number, w: number, d: number, out: THREE.BufferGeometry[]): void {
  out.push(pbox(w + 0.9, 0.08, d + 0.9, PAL.stone, x, 0.04, z, 0, 0.03));
  out.push(pbox(w, 0.1, d, 0x2c2e34, x, 0.06, z, 0, 0.02));
  for (let i = 0; i < Math.floor(w / 0.45); i++) out.push(pbox(0.12, 0.04, d - 0.2, PAL.metalDark, x - w / 2 + 0.3 + i * 0.45, 0.12, z, 0, 0.01));
  // yellow/black stripes on all four sides
  const n = 10;
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? H.hazard : H.hazardDark;
    const tx = x - w / 2 - 0.2 + ((w + 0.4) * (i + 0.5)) / n;
    out.push(pbox((w + 0.4) / n, 0.1, 0.22, c, tx, 0.1, z - d / 2 - 0.2, 0, 0.01));
    out.push(pbox((w + 0.4) / n, 0.1, 0.22, c, tx, 0.1, z + d / 2 + 0.2, 0, 0.01));
    const tz = z - d / 2 - 0.2 + ((d + 0.4) * (i + 0.5)) / n;
    out.push(pbox(0.22, 0.1, (d + 0.4) / n, c, x - w / 2 - 0.2, 0.1, tz, 0, 0.01));
    out.push(pbox(0.22, 0.1, (d + 0.4) / n, c, x + w / 2 + 0.2, 0.1, tz, 0, 0.01));
  }
}

/** Bin height + cone for a level. */
export const binTop = (level: number) => SILO.binH(level) + 0.6;
export const roofTop = (level: number) => binTop(level) + 2.1;

/** Bin, roof, ladder, walkway, elevator leg and its spout for a silo level (around the bin centre). */
export function siloGeo(level: number): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const r = SILO.binR;
  const h = SILO.binH(level);
  const bx = 0;
  const bz = 0;
  // concrete footing + corrugated bin with rib bands
  out.push(cyl(r + 0.45, r + 0.6, 0.6, 18, PAL.stone, bx, 0.3, bz));
  out.push(cyl(r, r, h, 18, H.silo, bx, 0.6 + h / 2, bz));
  for (let y = 1.6; y < h; y += 1.25) out.push(cyl(r + 0.06, r + 0.06, 0.12, 18, H.siloRib, bx, 0.6 + y, bz));
  // level bands: one gold ring per silo level, so each upgrade reads at a glance
  for (let l = 0; l < level; l++) out.push(cyl(r + 0.1, r + 0.1, 0.22, 18, PAL.gold, bx, 0.6 + h - 0.6 - l * 0.45, bz));
  out.push(T(paint(new THREE.ConeGeometry(r + 0.25, 2.1, 18), H.siloRoof, 0.04), bx, binTop(level) + 1.05, bz));
  out.push(cyl(0.45, 0.6, 0.6, 8, H.silo, bx, roofTop(level) + 0.2, bz));
  out.push(cyl(0.7, 0.7, 0.12, 8, H.siloRoof, bx, roofTop(level) + 0.55, bz));
  // walkway ring + rail at the eave
  out.push(cyl(r + 0.55, r + 0.55, 0.1, 18, PAL.metalDark, bx, binTop(level) - 0.05, bz));
  // ladder up the front (camera side) face
  const la = Math.PI * 0.25;
  const lx = bx + Math.sin(la) * (r + 0.18);
  const lz = bz + Math.cos(la) * (r + 0.18);
  out.push(pbox(0.06, h, 0.06, PAL.metalDark, lx - Math.cos(la) * 0.22, 0.6 + h / 2, lz + Math.sin(la) * 0.22, la));
  out.push(pbox(0.06, h, 0.06, PAL.metalDark, lx + Math.cos(la) * 0.22, 0.6 + h / 2, lz - Math.sin(la) * 0.22, la));
  for (let y = 1; y < h; y += 0.55) out.push(pbox(0.48, 0.04, 0.05, PAL.metal, lx, 0.6 + y, lz, la, 0.01));
  // sight-glass frame (the gold fill bar lives in its own mesh) on the other camera-side face
  const ga = Math.PI * 0.62;
  out.push(pbox(0.62, h - 1.2, 0.12, PAL.trim, bx + Math.sin(ga) * (r + 0.05), 0.6 + h / 2, bz + Math.cos(ga) * (r + 0.05), ga, 0.04));
  out.push(pbox(0.42, h - 1.5, 0.12, 0x5a5048, bx + Math.sin(ga) * (r + 0.09), 0.6 + h / 2, bz + Math.cos(ga) * (r + 0.09), ga, 0.03));
  // elevator leg (bucket tower) beside the bin, taller than the roof, with a head box
  const lgx = S.leg.x - S.bin.x;
  const lgz = S.leg.z - S.bin.z;
  const legH = roofTop(level) + 1.6;
  out.push(pbox(0.9, legH, 0.9, H.siloRib, lgx, legH / 2, lgz, 0, 0.08));
  for (let y = 2; y < legH; y += 2) out.push(pbox(1.0, 0.1, 1.0, PAL.metalDark, lgx, y, lgz, 0, 0.02));
  out.push(pbox(1.4, 1.0, 1.4, H.truck, lgx, legH + 0.4, lgz, 0, 0.1));
  out.push(pbox(1.5, 0.12, 1.5, PAL.trim, lgx, legH + 0.95, lgz, 0, 0.04));
  // spout from the leg head down to the roof cap
  const sx0 = lgx;
  const sy0 = legH + 0.2;
  const sx1 = bx;
  const sy1 = roofTop(level) + 0.4;
  const len = Math.hypot(sx1 - sx0, sy1 - sy0, lgz);
  const mid = new THREE.Vector3((sx0 + sx1) / 2, (sy0 + sy1) / 2, lgz / 2);
  const g = paint(new THREE.CylinderGeometry(0.16, 0.16, len, 6), PAL.metal);
  const dir = new THREE.Vector3(sx1 - sx0, sy1 - sy0, -lgz).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(mid.x, mid.y, mid.z);
  out.push(g);
  return merge(out);
}

/** The gold sight-glass bar: unit height, scaled by the fill (origin at its foot). */
export function sightGeo(level: number): { geo: THREE.BufferGeometry; x: number; y: number; z: number; h: number; rot: number } {
  const ga = Math.PI * 0.62;
  const h = SILO.binH(level) - 1.6;
  const g = pbox(0.34, 1, 0.1, PAL.gold, 0, 0.5, 0, 0, 0.02);
  return { geo: g, x: Math.sin(ga) * (SILO.binR + 0.15), y: 0.6 + 0.8, z: Math.cos(ga) * (SILO.binR + 0.15), h, rot: ga };
}

/** Silo site: apron, intake grate and the conveyor to the leg foot (shown once built). */
export function siloSiteGeos(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  out.push(pbox(9, 0.03, 8.5, H.gravel, 42, 0.012, 37.5, 0, 0.02));
  out.push(pbox(10, 0.03, 10, H.gravel, S.bin.x, 0.012, S.bin.z, 0, 0.02));
  grateGeos(S.grate.x, S.grate.z, 3.4, 2.8, out);
  const cx0 = S.grate.x + 1.2;
  const cz0 = S.grate.z + 1.2;
  const cx1 = S.leg.x;
  const cz1 = S.leg.z - 0.4;
  const len = Math.hypot(cx1 - cx0, cz1 - cz0);
  const rot = Math.atan2(cx1 - cx0, cz1 - cz0);
  const tilt = Math.atan2(1.6, len);
  const conv = merge([pbox(0.8, 0.3, len + 0.4, PAL.metalDark, 0, 0, 0, 0, 0.04), pbox(0.6, 0.06, len + 0.3, 0x2c2e34, 0, 0.17, 0, 0, 0.01), pbox(0.08, 0.35, len + 0.4, H.truck, -0.42, 0.2, 0, 0, 0.02), pbox(0.08, 0.35, len + 0.4, H.truck, 0.42, 0.2, 0, 0, 0.02)]);
  conv.rotateX(-tilt);
  conv.rotateY(rot);
  conv.translate((cx0 + cx1) / 2, 1.0, (cz0 + cz1) / 2);
  out.push(conv);
  for (const k of [0.25, 0.7]) out.push(pbox(0.12, 0.6 + 1.6 * k, 0.12, PAL.metalDark, cx0 + (cx1 - cx0) * k, (0.6 + 1.6 * k) / 2, cz0 + (cz1 - cz0) * k));
  return out;
}

export function siloColliders(col: Colliders): void {
  col.addCircle(S.bin.x, S.bin.z, SILO.binR + 0.5);
  col.addBox(S.leg.x, S.leg.z, 0.6, 0.6);
}

/** Truck garage lot: gravel with bay lines, a fuel pump, a tyre stack and a sign (static). */
export function garageGeos(col: Colliders): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  // truck garage: gravel lot with painted bay lines, a fuel pump, tyre stack and a sign
  const L = G.lot;
  const lx = (L.x0 + L.x1) / 2;
  const lz = (L.z0 + L.z1) / 2;
  out.push(pbox(L.x1 - L.x0 + 0.8, 0.02, L.z1 - L.z0 + 0.8, PAL.roadEdge, lx, 0.008, lz, 0, 0.01));
  out.push(pbox(L.x1 - L.x0, 0.03, L.z1 - L.z0, H.gravel, lx, 0.014, lz, 0, 0.01));
  for (const bx of [G.truck.x - 1.9, G.truck.x + 1.9]) out.push(pbox(0.16, 0.02, 11, PAL.trim, bx, 0.035, lz, 0, 0.01));
  // fuel pump island
  const fx = L.x0 + 1.4;
  const fz = lz + 1;
  out.push(pbox(1.2, 0.2, 2.4, PAL.stone, fx, 0.1, fz));
  out.push(pbox(0.6, 1.5, 0.5, H.truck, fx, 0.95, fz, 0, 0.08));
  out.push(pbox(0.5, 0.4, 0.06, PAL.glass, fx, 1.3, fz + 0.27));
  out.push(pbox(0.1, 0.5, 0.1, PAL.charcoal, fx + 0.35, 0.9, fz - 0.1));
  col.addBox(fx, fz, 0.6, 1.2);
  // tyre stack
  for (let i = 0; i < 3; i++) out.push(T(paint(new THREE.TorusGeometry(0.42, 0.2, 5, 10), PAL.tyre, 0.04), L.x1 - 1.2, 0.2 + i * 0.36, L.z1 - 1.2, Math.PI / 2, 0, 0));
  col.addCircle(L.x1 - 1.2, L.z1 - 1.2, 0.7);
  // sign: two posts and a lavender board with a truck silhouette in cream
  const sx = L.x0 + 0.6;
  const sz = L.z0 + 0.6;
  out.push(pbox(0.14, 3.4, 0.14, PAL.woodDark, sx - 1.3, 1.7, sz));
  out.push(pbox(0.14, 3.4, 0.14, PAL.woodDark, sx + 1.3, 1.7, sz));
  out.push(pbox(3.1, 1.2, 0.14, H.truck, sx, 3.0, sz, 0, 0.06));
  out.push(pbox(3.3, 0.14, 0.18, PAL.trim, sx, 3.65, sz));
  out.push(pbox(1.1, 0.42, 0.06, PAL.trim, sx - 0.25, 3.05, sz + 0.09));
  out.push(pbox(0.55, 0.62, 0.06, PAL.trim, sx + 0.6, 3.12, sz + 0.09));
  out.push(cyl(0.16, 0.16, 0.06, 8, PAL.charcoal, sx - 0.55, 2.78, sz + 0.12, Math.PI / 2, 0, 0));
  out.push(cyl(0.16, 0.16, 0.06, 8, PAL.charcoal, sx + 0.6, 2.78, sz + 0.12, Math.PI / 2, 0, 0));
  col.addCircle(sx - 1.3, sz, 0.3);
  col.addCircle(sx + 1.3, sz, 0.3);
  return out;
}
