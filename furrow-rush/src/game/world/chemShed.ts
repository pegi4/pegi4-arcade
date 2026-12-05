// The Chem Shed (plot `chemShed`): a small cream shed with a blue roof, drums and a
// droplet sign. The Sprayer and Spreader pay pads sit at the plot's pad slots, each
// with the machine for sale parked behind it.
import * as THREE from 'three';
import { AG_PAL } from '../config/agronomy';
import { PAL } from '../config/palette';
import { T, cyl, paint, pbox } from '../vehicles/meshes/parts';
import type { Colliders } from './colliders';
import type { Plot } from './layout';

/** Where things stand inside the plot (world space). */
export interface ShedLayout {
  /** Shed footprint centre and half sizes. */
  x: number;
  z: number;
  hw: number;
  hd: number;
  /** Pay pads (sprayer, spreader) and the display spots behind them. */
  pads: Array<{ x: number; z: number }>;
  shows: Array<{ x: number; z: number }>;
}

export function shedLayout(p: Plot): ShedLayout {
  // pads on the road side of the plot, the shed in its west corner, each machine for
  // sale parked behind its pad (east of the shed, so the shed never hides them)
  const pads = [
    { x: p.x + 1.5, z: p.z - p.d / 2 - 2.5 },
    // 7 m apart: two pads in reach of one long machine never fight over it
    { x: p.x + 8.5, z: p.z - p.d / 2 - 2.5 },
  ];
  return { x: p.x - 3, z: p.z + 1.5, hw: 2, hd: 3, pads, shows: pads.map((q) => ({ x: q.x, z: q.z + 4.4 })) };
}

function prism(w: number, h: number, d: number, color: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return paint(g, color, 0.05);
}

export function chemShedGeos(L: ShedLayout, col: Colliders): THREE.BufferGeometry[] {
  const { x, z, hw, hd } = L;
  const out: THREE.BufferGeometry[] = [];
  const w = hw * 2;
  const d = hd * 2;
  out.push(pbox(w + 0.3, 0.3, d + 0.3, PAL.stone, x, 0.15, z, 0, 0.06));
  out.push(pbox(w, 2.6, d, AG_PAL.shedWall, x, 1.45, z, 0, 0.08));
  // roof runs along z: gable faces east (toward the pads and the camera)
  out.push(T(prism(d + 0.7, 1.4, w + 0.7, AG_PAL.shedRoof), x, 2.75, z, 0, Math.PI / 2, 0));
  out.push(T(prism(d - 1.2, 0.55, w + 0.72, AG_PAL.shedTrim), x, 2.76, z, 0, Math.PI / 2, 0));
  out.push(T(prism(d - 2.0, 0.35, w + 0.74, AG_PAL.shedRoofDark), x, 2.77, z, 0, Math.PI / 2, 0));
  // east face: a roll door with stripes and a sign with a droplet
  const fx = x + hw + 0.06;
  out.push(pbox(0.12, 2.0, 2.6, AG_PAL.shedRoofDark, fx, 1.2, z - 0.6));
  for (let k = 0; k < 5; k++) out.push(pbox(0.14, 0.06, 2.5, AG_PAL.shedTrim, fx + 0.01, 0.45 + k * 0.38, z - 0.6, 0, 0.01));
  out.push(pbox(0.1, 0.9, 1.3, AG_PAL.shedTrim, fx + 0.02, 2.2, z + 1.5));
  out.push(T(paint(new THREE.OctahedronGeometry(0.26, 0), AG_PAL.tankBand, 0.05), fx + 0.1, 2.15, z + 1.5, 0, 0, 0, [0.5, 1.25, 1]));
  out.push(T(paint(new THREE.ConeGeometry(0.2, 0.35, 6), AG_PAL.tankBand, 0.05), fx + 0.1, 2.5, z + 1.5));
  // drums by the door, a green tank on the north side
  const drums = [AG_PAL.drumA, AG_PAL.drumB, AG_PAL.drumC, AG_PAL.drumA];
  for (let k = 0; k < 4; k++) {
    const dx = fx + 0.6 + (k % 2) * 0.62;
    const dz = z + 1.0 + Math.floor(k / 2) * 0.66 + (k % 2) * 0.1;
    out.push(cyl(0.3, 0.3, 0.9, 10, drums[k], dx, 0.45, dz));
    out.push(cyl(0.31, 0.31, 0.06, 10, PAL.metalDark, dx, 0.75, dz));
  }
  out.push(cyl(0.7, 0.7, 2.2, 12, AG_PAL.drumA, x - 0.8, 1.1, z + hd + 0.9));
  out.push(cyl(0.72, 0.72, 0.1, 12, AG_PAL.shedTrim, x - 0.8, 2.2, z + hd + 0.9));
  col.addBox(x, z, hw + 0.2, hd + 0.2);
  col.addCircle(fx + 0.9, z + 1.4, 0.8);
  col.addCircle(x - 0.8, z + hd + 0.9, 0.8);
  // a signpost by the pads: "AGRO" plank with a leaf
  const sp = L.pads[0];
  out.push(pbox(0.12, 1.6, 0.12, PAL.woodDark, sp.x - 3.2, 0.8, sp.z + 1.2));
  out.push(pbox(1.3, 0.5, 0.08, PAL.trim, sp.x - 3.2, 1.6, sp.z + 1.2));
  out.push(pbox(0.5, 0.26, 0.09, AG_PAL.weedLeaf, sp.x - 3.45, 1.6, sp.z + 1.2));
  out.push(pbox(0.36, 0.26, 0.09, AG_PAL.hopper, sp.x - 2.9, 1.6, sp.z + 1.2));
  col.addCircle(sp.x - 3.2, sp.z + 1.2, 0.3);
  return out;
}
