// Trailed round baler (bales module). Origin = axle centre, facing +Z, drawbar
// reaching `drawbar` metres forward to the tractor hitch. Bubblegum pink with cream
// side discs: our own toy look, no maker's scheme.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { cyl, merge, paint, pbox, T } from './parts';

export const BALER_PAL = {
  body: 0xe56b9f,
  dark: 0xb9467a,
  cream: 0xfff3d6,
  twine: 0xf7e7b0,
};

/** Chamber, hood, feed housing, drawbar and fenders (the door and pickup are separate parts). */
export function balerBodyGeo(drawbar: number): THREE.BufferGeometry {
  const P = BALER_PAL;
  const parts: THREE.BufferGeometry[] = [];
  // round chamber, axis across the machine
  parts.push(T(paint(new THREE.CylinderGeometry(0.84, 0.84, 1.5, 14), P.body, 0.05), 0, 1.22, 0.02, 0, 0, Math.PI / 2));
  for (const sx of [-1, 1]) {
    parts.push(T(paint(new THREE.CylinderGeometry(0.66, 0.66, 0.05, 14), P.cream, 0.02), sx * 0.77, 1.22, 0.02, 0, 0, Math.PI / 2));
    parts.push(T(paint(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8), P.dark, 0), sx * 0.8, 1.22, 0.02, 0, 0, Math.PI / 2));
    // fenders over the wheels
    parts.push(pbox(0.36, 0.08, 1.1, P.dark, sx * 1.02, 0.98, 0.02));
  }
  // hood with the twine box on top
  parts.push(pbox(1.56, 0.22, 1.1, P.dark, 0, 2.02, 0.25, 0, 0.05));
  parts.push(pbox(0.56, 0.3, 0.4, P.cream, 0.35, 2.28, 0.35, 0, 0.05));
  for (let i = 0; i < 3; i++) parts.push(cyl(0.08, 0.08, 0.32, 8, P.twine, 0.22 + i * 0.13, 2.47, 0.35, 0, 0, Math.PI / 2));
  // feed housing under the mouth
  parts.push(pbox(1.5, 0.52, 0.62, P.dark, 0, 0.7, 0.72, 0, 0.06));
  // axle
  parts.push(pbox(2.0, 0.14, 0.16, PAL.metalDark, 0, 0.45, 0.02));
  // drawbar to the hitch
  const len = drawbar - 0.9;
  parts.push(pbox(0.16, 0.16, len, PAL.metalDark, 0.25, 0.64, 0.9 + len / 2, -0.08));
  parts.push(pbox(0.22, 0.16, 0.32, PAL.charcoal, 0.32, 0.64, drawbar - 0.1));
  return merge(parts);
}

/** The tailgate, hinged at its top edge (origin = hinge). */
export function balerDoorGeo(): THREE.BufferGeometry {
  const P = BALER_PAL;
  return merge([
    pbox(1.56, 1.42, 0.2, P.body, 0, -0.71, -0.1, 0, 0.08),
    pbox(1.2, 0.12, 0.06, P.cream, 0, -0.35, -0.22, 0, 0.02),
    pbox(1.2, 0.12, 0.06, P.cream, 0, -1.05, -0.22, 0, 0.02),
    pbox(0.16, 0.18, 0.08, PAL.rim, -0.55, -1.32, -0.2, 0, 0.02),
    pbox(0.16, 0.18, 0.08, PAL.rim, 0.55, -1.32, -0.2, 0, 0.02),
  ]);
}

/** Pickup reel as wide as the toolbar (origin = its pivot at the feed housing). */
export function balerPickupGeo(width: number): THREE.BufferGeometry {
  const P = BALER_PAL;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(cyl(0.13, 0.13, width, 8, P.dark, 0, -0.32, 0.28, 0, 0, Math.PI / 2));
  const n = Math.max(6, Math.round(width / 0.32));
  for (let k = 0; k < n; k++) {
    const x = -width / 2 + (width * (k + 0.5)) / n;
    parts.push(pbox(0.04, 0.3, 0.04, PAL.metal, x, -0.45, 0.36, 0, 0.01));
  }
  // guard sheet + side shields, cream like the side discs
  parts.push(pbox(width, 0.06, 0.4, P.cream, 0, -0.12, 0.2, 0, 0.02));
  for (const sx of [-1, 1]) parts.push(pbox(0.08, 0.42, 0.6, P.body, sx * (width / 2 + 0.04), -0.3, 0.25, 0, 0.03));
  // gauge wheels at the tips
  for (const sx of [-1, 1]) parts.push(cyl(0.16, 0.16, 0.1, 8, PAL.tyre, sx * (width / 2 - 0.2), -0.55, 0.5, 0, 0, Math.PI / 2));
  return merge(parts);
}

/** Small whole baler for the rack swap flight. */
export function balerFlyerGeo(drawbar: number): THREE.BufferGeometry {
  return merge([balerBodyGeo(drawbar), T(balerDoorGeo(), 0, 2.0, -0.62), T(balerPickupGeo(4), 0, 0.7, 0.75)]);
}
