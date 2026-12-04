// Trailed seeder: hopper, coulter row and drawbar. Origin = seeder axle, facing +Z,
// drawbar reaching forward `len` metres to the tractor hitch.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { cyl, merge, pbox } from './parts';

export function seederGeo(width: number, len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sections = Math.max(2, Math.round(width / 2));
  const sw = width / sections;
  for (let s = 0; s < sections; s++) {
    const cx = -width / 2 + sw * (s + 0.5);
    parts.push(pbox(sw - 0.08, 0.6, 0.9, s % 2 ? PAL.seeder : 0xf7b673, cx, 1.15, 0.1, 0, 0.1));
    parts.push(pbox(sw - 0.04, 0.1, 0.95, PAL.trim, cx, 1.5, 0.1, 0, 0.03));
    parts.push(pbox(sw - 0.04, 0.12, 0.2, PAL.implementDark, cx, 0.55, -0.35));
    for (let k = 0; k < 4; k++) {
      const tx = cx - sw / 2 + sw * ((k + 0.5) / 4);
      parts.push(cyl(0.2, 0.2, 0.05, 8, PAL.metal, tx, 0.2, -0.45, 0, 0, Math.PI / 2));
      parts.push(pbox(0.05, 0.35, 0.05, PAL.metalDark, tx, 0.42, -0.4, 0, 0.01));
    }
  }
  parts.push(pbox(width, 0.12, 0.14, PAL.implementDark, 0, 0.8, 0.45));
  // drawbar A-frame to the hitch
  const half = 0.7;
  const a = Math.atan2(half, len - 0.5);
  const l = Math.hypot(half, len - 0.5);
  parts.push(pbox(0.12, 0.12, l, PAL.implementDark, -half / 2, 0.62, 0.5 + (len - 0.5) / 2, a));
  parts.push(pbox(0.12, 0.12, l, PAL.implementDark, half / 2, 0.62, 0.5 + (len - 0.5) / 2, -a));
  parts.push(pbox(0.2, 0.14, 0.3, PAL.metalDark, 0, 0.62, len - 0.1));
  // row markers
  parts.push(pbox(0.06, 0.06, 0.7, PAL.metalDark, -width / 2 - 0.05, 0.7, 0.0));
  parts.push(pbox(0.06, 0.06, 0.7, PAL.metalDark, width / 2 + 0.05, 0.7, 0.0));
  return merge(parts);
}
