// Rail Depot (plot `railDepot`, near F7 and F8): track, hopper grate, conveyor to
// a loading spout over the wagons, a station hut, a dirt spur from the north road,
// and the freight train (loco + three hopper wagons) with its grain heaps.
import * as THREE from 'three';
import { HAUL_PAL as H, HAUL_SITES } from '../config/haul';
import { PAL } from '../config/palette';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';
import type { Colliders } from './colliders';
import { grateGeos } from './siloMesh';

const D = HAUL_SITES.depot;

/** Train layout along -x from the loco nose (x = 0). */
export const TRAIN = {
  locoLen: 6.4,
  wagonLen: 5.2,
  gap: 0.6,
  wagons: 3,
  /** Wagon centre offsets (x, from the nose). */
  wagonX: [] as number[],
  length: 0,
};
for (let i = 0; i < TRAIN.wagons; i++) TRAIN.wagonX.push(-(TRAIN.locoLen + TRAIN.gap + TRAIN.wagonLen / 2 + i * (TRAIN.wagonLen + TRAIN.gap)));
TRAIN.length = TRAIN.locoLen + TRAIN.wagons * (TRAIN.wagonLen + TRAIN.gap);

/** World x of the middle wagon's centre while the train stands at the platform. */
export const spoutX = () => D.stopX + TRAIN.wagonX[1];

/** Track, spur, platform, grate, conveyor + spout tower, station hut. */
export function depotGeos(col: Colliders): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const z = D.railZ;
  const len = D.railX1 - D.railX0;
  const cx = (D.railX0 + D.railX1) / 2;
  // ballast, sleepers and two rails
  out.push(pbox(len + 1, 0.12, 3.2, H.ballast, cx, 0.05, z, 0, 0.04));
  for (let x = D.railX0 + 0.4; x < D.railX1; x += 0.95) out.push(pbox(0.32, 0.1, 2.5, H.sleeper, x, 0.15, z, 0, 0.02));
  out.push(pbox(len, 0.12, 0.12, H.rail, cx, 0.26, z - 0.72, 0, 0.02));
  out.push(pbox(len, 0.12, 0.12, H.rail, cx, 0.26, z + 0.72, 0, 0.02));
  // buffer stop at the east end
  out.push(pbox(0.5, 0.9, 2.6, PAL.charcoal, D.railX1 + 0.2, 0.55, z, 0, 0.06));
  out.push(pbox(0.3, 0.3, 2.2, PAL.awningA, D.railX1 - 0.1, 0.8, z, 0, 0.06));
  col.addBox(D.railX1 + 0.2, z, 0.4, 1.4);
  // dirt spur from the north road to the hopper
  const s = D.spur;
  const sl = Math.hypot(s.bx - s.ax, s.bz - s.az);
  const sh = Math.atan2(s.bx - s.ax, s.bz - s.az);
  out.push(T(paint(new THREE.BoxGeometry(s.w + 0.6, 0.02, sl + 0.6), PAL.roadEdge, 0.04), (s.ax + s.bx) / 2, 0.006, (s.az + s.bz) / 2, 0, sh, 0));
  out.push(T(paint(new THREE.BoxGeometry(s.w, 0.02, sl), PAL.road, 0.05, 3), (s.ax + s.bx) / 2, 0.016, (s.az + s.bz) / 2, 0, sh, 0));
  // concrete platform between the spur and the track
  out.push(pbox(20, 0.3, 1.7, PAL.stone, -41, 0.15, z + 2.25, 0, 0.05));
  out.push(pbox(20, 0.06, 0.22, H.hazard, -41, 0.32, z + 1.55, 0, 0.01));
  grateGeos(D.grate.x, D.grate.z, 3.6, 3.0, out);
  // conveyor from the grate up to the loading tower over the middle wagon
  const tx = spoutX();
  const tz = z;
  const gx = D.grate.x - 1.4;
  const gz = D.grate.z - 1.1;
  const run = Math.hypot(tx - gx, tz + 1.6 - gz);
  const rot = Math.atan2(tx - gx, tz + 1.6 - gz);
  const rise = 4.6;
  const conv = merge([pbox(0.9, 0.34, run + 0.4, PAL.metalDark, 0, 0, 0, 0, 0.04), pbox(0.66, 0.06, run + 0.3, 0x2c2e34, 0, 0.2, 0, 0, 0.01), pbox(0.08, 0.4, run + 0.4, H.wagon, -0.48, 0.22, 0, 0, 0.02), pbox(0.08, 0.4, run + 0.4, H.wagon, 0.48, 0.22, 0, 0, 0.02)]);
  conv.rotateX(-Math.atan2(rise, run));
  conv.rotateY(rot);
  conv.translate((gx + tx) / 2, 0.5 + rise / 2, (gz + tz + 1.6) / 2);
  out.push(conv);
  for (const k of [0.3, 0.65]) out.push(pbox(0.14, 0.5 + rise * k, 0.14, PAL.metalDark, gx + (tx - gx) * k, (0.5 + rise * k) / 2, gz + (tz + 1.6 - gz) * k));
  // loading tower straddling the track: four legs, a head house and a chute
  for (const sx of [-1.6, 1.6]) for (const sz of [-2.0, 2.0]) out.push(pbox(0.22, 6.2, 0.22, PAL.metalDark, tx + sx, 3.1, tz + sz));
  out.push(pbox(3.8, 0.2, 4.6, PAL.metalDark, tx, 5.6, tz));
  out.push(pbox(2.6, 1.4, 2.4, H.wagon, tx, 6.5, tz + 0.6, 0, 0.1));
  out.push(pbox(2.9, 0.16, 2.7, PAL.trim, tx, 7.3, tz + 0.6, 0, 0.04));
  out.push(cyl(0.45, 0.25, 1.2, 8, PAL.metal, tx, 5.0, tz));
  for (const sx of [-1.6, 1.6]) for (const sz of [-2.0, 2.0]) col.addCircle(tx + sx, tz + sz, 0.3);
  // station hut with a coral roof, a bench and a lamp
  const hx = D.hut.x;
  const hz = D.hut.z;
  out.push(pbox(5, 2.8, 3.2, PAL.trim, hx, 1.4, hz, 0, 0.08));
  out.push(pbox(5.2, 0.3, 3.4, PAL.stone, hx, 0.15, hz, 0, 0.04));
  for (const side of [-1, 1]) out.push(T(paint(new THREE.BoxGeometry(5.8, 0.2, 2.3), PAL.awningA, 0.04), hx, 3.25, hz + side * 0.95, side * 0.45, 0, 0));
  out.push(pbox(1.0, 1.9, 0.08, PAL.woodDark, hx - 1.1, 0.95, hz + 1.64));
  out.push(pbox(1.2, 0.8, 0.08, PAL.glass, hx + 1.0, 1.6, hz + 1.64));
  out.push(pbox(2.4, 0.6, 0.12, H.loco, hx, 3.0, hz + 1.75, 0, 0.04));
  out.push(pbox(0.5, 0.12, 1.8, PAL.wood, hx + 2.9, 0.5, hz + 0.2));
  out.push(cyl(0.08, 0.1, 3.4, 6, PAL.charcoal, hx + 3.2, 1.7, hz + 1.2));
  out.push(pbox(0.4, 0.3, 0.4, 0xfff6c8, hx + 3.2, 3.5, hz + 1.2, 0, 0.05));
  col.addBox(hx, hz, 2.7, 1.8);
  return out;
}

/** Loco + three hopper wagons along -x from the nose at x = 0, bogies included. */
export function trainGeo(): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const L = TRAIN.locoLen;
  // loco: long hood, cab at the front, cream stripe, headlight, horn, stack
  out.push(pbox(L, 0.3, 2.5, PAL.charcoal, -L / 2, 1.05, 0, 0, 0.05));
  out.push(pbox(L - 2.0, 1.7, 1.9, H.loco, -L / 2 - 0.9, 2.05, 0, 0, 0.14));
  out.push(pbox(1.9, 2.4, 2.4, H.loco, -1.15, 2.4, 0, 0, 0.14));
  out.push(pbox(1.6, 0.8, 2.42, PAL.glass, -1.0, 2.95, 0, 0, 0.05));
  out.push(pbox(2.2, 0.18, 2.6, PAL.cab, -1.15, 3.66, 0, 0, 0.05));
  out.push(pbox(L - 0.2, 0.22, 2.54, PAL.trim, -L / 2, 1.45, 0, 0, 0.03));
  out.push(pbox(0.2, 0.9, 2.3, H.locoDark, -0.12, 1.65, 0, 0, 0.06));
  out.push(cyl(0.18, 0.18, 0.12, 8, 0xfff6c8, 0.02, 2.0, 0, 0, 0, Math.PI / 2));
  out.push(cyl(0.16, 0.2, 0.6, 8, PAL.charcoal, -3.2, 3.1, 0));
  out.push(pbox(0.6, 0.18, 0.2, PAL.chrome, -2.2, 3.85, 0.5));
  out.push(pbox(0.5, 0.2, 2.7, PAL.awningA, 0.1, 0.7, 0, 0, 0.04));
  // wagons: open hoppers with sloped bottoms, ribs and couplers
  for (const wx of TRAIN.wagonX) {
    const W = TRAIN.wagonLen;
    out.push(pbox(W, 0.25, 2.2, PAL.charcoal, wx, 0.95, 0, 0, 0.04));
    out.push(pbox(W - 0.2, 1.5, 0.12, H.wagon, wx, 1.95, -1.15, 0, 0.03));
    out.push(pbox(W - 0.2, 1.5, 0.12, H.wagon, wx, 1.95, 1.15, 0, 0.03));
    out.push(pbox(0.12, 1.5, 2.4, H.wagon, wx - W / 2 + 0.16, 1.95, 0, 0, 0.03));
    out.push(pbox(0.12, 1.5, 2.4, H.wagon, wx + W / 2 - 0.16, 1.95, 0, 0, 0.03));
    out.push(T(paint(new THREE.ConeGeometry(1.0, 0.9, 4), H.wagonDark, 0.05), wx - 1.2, 1.0, 0, Math.PI, Math.PI / 4, 0));
    out.push(T(paint(new THREE.ConeGeometry(1.0, 0.9, 4), H.wagonDark, 0.05), wx + 1.2, 1.0, 0, Math.PI, Math.PI / 4, 0));
    for (const rx of [-1.6, 0, 1.6]) {
      out.push(pbox(0.12, 1.55, 0.06, H.wagonDark, wx + rx, 1.95, -1.23, 0, 0.01));
      out.push(pbox(0.12, 1.55, 0.06, H.wagonDark, wx + rx, 1.95, 1.23, 0, 0.01));
    }
    out.push(pbox(W - 0.1, 0.1, 2.5, PAL.trim, wx, 2.72, 0, 0, 0.02));
    out.push(pbox(0.7, 0.16, 0.16, PAL.charcoal, wx + W / 2 + 0.25, 0.95, 0));
  }
  // bogies (two per car) with wheels as dark discs on both sides
  const cars = [-L / 2, ...TRAIN.wagonX];
  const half = [L / 2 - 1.2, ...TRAIN.wagonX.map(() => TRAIN.wagonLen / 2 - 1.0)];
  cars.forEach((c, i) => {
    for (const b of [-half[i], half[i]]) {
      out.push(pbox(1.6, 0.35, 1.7, PAL.metalDark, c + b, 0.62, 0, 0, 0.04));
      for (const wx of [-0.45, 0.45]) for (const wz of [-0.76, 0.76]) out.push(cyl(0.42, 0.42, 0.14, 10, PAL.tyre, c + b + wx, 0.48, wz, Math.PI / 2, 0, 0));
    }
  });
  return merge(out);
}

/** The three grain heaps (one per wagon), unit fill: scale.y follows the train load. */
export function trainLoadGeo(): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  for (const wx of TRAIN.wagonX) out.push(pbox(TRAIN.wagonLen - 0.5, 1.2, 2.1, PAL.bead, wx, 0.6, 0, 0, 0.35));
  return merge(out);
}
