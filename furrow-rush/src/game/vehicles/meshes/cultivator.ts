// Mounted cultivator: a centre frame plus a wing section per 2 m of width (wings
// visibly unfold as the toolbar track grows). Origin at the 3-point mount.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { cyl, merge, pbox } from './parts';

export function cultivatorGeo(width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sections = Math.max(2, Math.round(width / 2));
  const sw = width / sections;
  parts.push(pbox(0.8, 0.7, 0.3, PAL.implementDark, 0, 0.75, 0.15));
  for (let s = 0; s < sections; s++) {
    const cx = -width / 2 + sw * (s + 0.5);
    const col = s % 2 ? PAL.implement : PAL.implementDark;
    parts.push(pbox(sw - 0.06, 0.16, 0.22, col, cx, 0.62, -0.35));
    parts.push(pbox(sw - 0.06, 0.12, 0.18, col, cx, 0.62, -0.95));
    for (let k = 0; k < 2; k++) {
      const tx = cx - sw / 4 + (k * sw) / 2;
      parts.push(pbox(0.07, 0.6, 0.08, PAL.metalDark, tx, 0.32, -0.35 - k * 0.6, 0, 0.02));
      parts.push(pbox(0.12, 0.06, 0.22, PAL.metal, tx, 0.04, -0.28 - k * 0.6, 0, 0.02));
    }
    parts.push(cyl(0.16, 0.16, sw - 0.1, 7, PAL.metalDark, cx, 0.18, -1.45, 0, 0, Math.PI / 2));
    if (s > 0) parts.push(pbox(0.1, 0.24, 0.3, PAL.pinstripe, cx - sw / 2, 0.66, -0.35));
  }
  parts.push(pbox(0.2, 0.12, 1.0, PAL.implementDark, 0, 0.62, -0.5));
  return merge(parts);
}
