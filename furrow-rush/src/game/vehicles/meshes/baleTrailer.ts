// Bale trailer (bales module): a short flat bed with corner stakes that grow with
// the stack upgrades. Origin = axle centre, facing +Z, drawbar `drawbar` forward.
import type * as THREE from 'three';
import { PAL } from '../../config/palette';
import { BALER_PAL } from './baler';
import { cyl, merge, pbox } from './parts';

/** Bed size (m): bales stand 2 x 2 per layer on it. */
export const BED = { w: 2.7, d: 2.85, top: 0.95 };

export function baleTrailerGeo(drawbar: number, level: number): THREE.BufferGeometry {
  const P = BALER_PAL;
  const parts: THREE.BufferGeometry[] = [];
  const hw = BED.w / 2;
  const hd = BED.d / 2;
  // frame rails + cross members
  for (const sx of [-1, 1]) parts.push(pbox(0.18, 0.22, BED.d + 0.1, P.body, sx * (hw - 0.12), 0.72, 0));
  for (const z of [-hd + 0.2, 0, hd - 0.2]) parts.push(pbox(BED.w - 0.3, 0.14, 0.14, P.dark, 0, 0.7, z));
  // plank bed
  const planks = 6;
  for (let i = 0; i < planks; i++) {
    const x = -hw + (BED.w * (i + 0.5)) / planks;
    parts.push(pbox(BED.w / planks - 0.04, 0.1, BED.d, i % 2 ? PAL.wood : 0xc98a4d, x, BED.top - 0.06, 0, 0, 0.02));
  }
  // headboard lattice at the front
  parts.push(pbox(BED.w, 0.12, 0.12, P.body, 0, BED.top + 1.1, hd - 0.06));
  parts.push(pbox(BED.w, 0.1, 0.1, P.cream, 0, BED.top + 0.55, hd - 0.06));
  // corner stakes: each upgrade level adds height (and a gold cap at max)
  const h = 0.8 + Math.min(7, level) * 0.32;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      parts.push(pbox(0.14, h, 0.14, P.body, sx * (hw - 0.07), BED.top + h / 2, sz * (hd - 0.07), 0, 0.03));
      parts.push(pbox(0.2, 0.12, 0.2, level >= 7 ? PAL.gold : P.cream, sx * (hw - 0.07), BED.top + h + 0.06, sz * (hd - 0.07), 0, 0.03));
    }
  // fenders + axle
  for (const sx of [-1, 1]) parts.push(pbox(0.42, 0.08, 1.1, P.dark, sx * (hw + 0.2), 0.95, 0));
  parts.push(pbox(BED.w + 0.5, 0.14, 0.16, PAL.metalDark, 0, 0.5, 0));
  // drawbar A-frame to the hitch
  const len = drawbar - hd;
  for (const sx of [-1, 1]) parts.push(pbox(0.12, 0.12, Math.hypot(len, 0.6), PAL.metalDark, sx * 0.3, 0.66, hd + len / 2, -sx * Math.atan2(0.6, len)));
  parts.push(pbox(0.22, 0.16, 0.32, PAL.charcoal, 0, 0.66, drawbar - 0.1));
  // jack stand + a little amber lamp on each rear corner
  parts.push(cyl(0.05, 0.05, 0.5, 6, PAL.metal, 0.35, 0.4, hd + 0.5));
  for (const sx of [-1, 1]) parts.push(pbox(0.16, 0.1, 0.06, 0xff9f1c, sx * (hw - 0.3), 0.78, -hd - 0.04, 0, 0.02));
  return merge(parts);
}
