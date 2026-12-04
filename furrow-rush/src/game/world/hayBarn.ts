// Bale Barn (bales module): an open hay barn with a curved roof in the baleBarn
// plot, a pile of sold bales growing inside, and the painted drive-up sell ring
// just inside the yard fence. One merged static batch.
import * as THREE from 'three';
import { BALES, BARN_SALE } from '../config/bales';
import { PAL } from '../config/palette';
import { BALER_PAL } from '../vehicles/meshes/baler';
import { cyl, paint, pbox, T } from '../vehicles/meshes/parts';
import type { Colliders } from './colliders';
import type { Plot } from './layout';

const ROOF = 0x6fa38a;
const ROOF_DARK = 0x4f8069;

/** Ground ring + chevrons pointing into the ring (the sell zone). */
function sellRing(): THREE.BufferGeometry[] {
  const { x, z, radius } = BARN_SALE;
  const out: THREE.BufferGeometry[] = [];
  const ring = new THREE.RingGeometry(radius - 0.32, radius, 40);
  ring.rotateX(-Math.PI / 2);
  out.push(T(paint(ring, PAL.trim, 0), x, 0.05, z));
  const inner = new THREE.RingGeometry(radius - 0.75, radius - 0.6, 40);
  inner.rotateX(-Math.PI / 2);
  out.push(T(paint(inner, BALER_PAL.body, 0), x, 0.05, z));
  // a big painted bale in the middle (two discs) so the spot reads from far away
  const disc = new THREE.CircleGeometry(1.25, 20);
  disc.rotateX(-Math.PI / 2);
  out.push(T(paint(disc, PAL.straw, 0), x, 0.055, z));
  const core = new THREE.CircleGeometry(0.55, 14);
  core.rotateX(-Math.PI / 2);
  out.push(T(paint(core, 0xd9b04a, 0), x, 0.06, z));
  // chevrons on the lane in from the yard and out toward the gate
  for (const dz of [-1, 1])
    for (let i = 0; i < 2; i++) {
      const cz = z + dz * (radius + 1.1 + i * 1.3);
      for (const s of [-1, 1]) out.push(pbox(1.0, 0.02, 0.24, PAL.gold, x + s * 0.32, 0.05, cz, s * dz * 0.6, 0));
    }
  return out;
}

export interface HayBarn {
  geos: THREE.BufferGeometry[];
  /** Pile slots inside the barn: x, y, z, yaw per bale. */
  pile: Float32Array;
  /** Where flung bales land once the pile is full. */
  top: { x: number; y: number; z: number };
  /** Point the barn label floats over. */
  sign: { x: number; y: number; z: number };
}

export function hayBarn(p: Plot, col: Colliders): HayBarn {
  const geos: THREE.BufferGeometry[] = [];
  const x0 = p.x - p.w / 2;
  const x1 = p.x + p.w / 2;
  const z0 = p.z - p.d / 2;
  const z1 = p.z + p.d / 2;
  const postH = 5.2;
  // concrete floor
  geos.push(pbox(p.w + 0.4, 0.14, p.d + 0.4, PAL.stone, p.x, 0.07, p.z, 0, 0.05));
  // posts (3 x 2) with knee braces
  for (const px of [x0 + 0.3, p.x, x1 - 0.3])
    for (const pz of [z0 + 0.3, z1 - 0.3]) {
      geos.push(pbox(0.34, postH, 0.34, PAL.woodDark, px, postH / 2, pz, 0, 0.05));
      col.addCircle(px, pz, 0.35);
    }
  // tie beams along the long sides
  for (const pz of [z0 + 0.3, z1 - 0.3]) geos.push(pbox(p.w, 0.3, 0.3, PAL.wood, p.x, postH - 0.1, pz, 0, 0.04));
  // curved roof: an arch of panels along x, spanning z
  const segs = 9;
  const halfSpan = p.d / 2 + 0.6;
  const rise = 2.4;
  for (let i = 0; i < segs; i++) {
    const a0 = -halfSpan + (2 * halfSpan * i) / segs;
    const a1 = -halfSpan + (2 * halfSpan * (i + 1)) / segs;
    const y0 = postH + rise * (1 - (a0 / halfSpan) ** 2);
    const y1 = postH + rise * (1 - (a1 / halfSpan) ** 2);
    const len = Math.hypot(a1 - a0, y1 - y0);
    const g = paint(new THREE.BoxGeometry(p.w + 1.2, 0.14, len + 0.04), i % 2 ? ROOF : ROOF_DARK, 0.03, i + 3);
    g.rotateX(-Math.atan2(y1 - y0, a1 - a0));
    geos.push(T(g, p.x, (y0 + y1) / 2, p.z + (a0 + a1) / 2));
  }
  // cream gable trim
  for (const gx of [x0 - 0.62, x1 + 0.62]) geos.push(pbox(0.1, 0.24, 2 * halfSpan, PAL.trim, gx, postH + 0.1, p.z, 0, 0.02));
  // back wall (west) and the far side (north): open toward the yard and the camera
  geos.push(pbox(0.16, postH - 0.4, p.d - 0.6, 0xc98a4d, x0 + 0.15, (postH - 0.4) / 2 + 0.14, p.z, 0, 0.02));
  geos.push(pbox(p.w - 0.6, 2.2, 0.16, 0xc98a4d, p.x, 1.24, z0 + 0.15, 0, 0.02));
  for (let i = 0; i < 5; i++) geos.push(pbox(0.06, postH - 0.6, 0.06, PAL.woodDark, x0 + 0.26, postH / 2, z0 + 1 + i * ((p.d - 2) / 4), 0, 0.01));
  col.addWall(x0 + 0.15, z0 + 0.3, x0 + 0.15, z1 - 0.3, 0.3);
  col.addWall(x0 + 0.3, z0 + 0.15, x1 - 0.3, z0 + 0.15, 0.3);
  // a big bale emblem on the east gable
  geos.push(T(paint(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 16), PAL.straw, 0.02), x1 + 0.7, postH + 1.2, p.z, 0, 0, Math.PI / 2));
  geos.push(T(paint(new THREE.CylinderGeometry(0.4, 0.4, 0.16, 10), 0xd9b04a, 0.02), x1 + 0.72, postH + 1.2, p.z, 0, 0, Math.PI / 2));
  geos.push(cyl(0.06, 0.06, 1.0, 6, PAL.woodDark, x1 + 0.66, postH + 0.4, p.z));
  geos.push(...sellRing());
  // pile slots: two layers, bales lying along z, nested in the grooves
  const pile = new Float32Array(BARN_SALE.pileMax * 4);
  let k = 0;
  const r = BALES.r;
  const cx = p.x - 0.8;
  for (let l = 0; l < 2 && k < BARN_SALE.pileMax; l++) {
    const nx = 5 - l;
    const nz = 6 - l;
    for (let iz = 0; iz < nz && k < BARN_SALE.pileMax; iz++)
      for (let ix = 0; ix < nx && k < BARN_SALE.pileMax; ix++) {
        pile[k * 4] = cx + (ix - (nx - 1) / 2) * (2 * r + 0.06);
        pile[k * 4 + 1] = 0.14 + r + l * (2 * r * 0.84);
        pile[k * 4 + 2] = p.z + (iz - (nz - 1) / 2) * (BALES.w + 0.08);
        pile[k * 4 + 3] = Math.PI / 2;
        k++;
      }
  }
  return { geos, pile, top: { x: cx, y: 2.6, z: p.z }, sign: { x: x1 + 0.7, y: postH + 2.6, z: p.z } };
}
