// Teal toy tractor. Origin = rear axle on the ground, facing +Z.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { TRACTOR } from '../../config/vehicles';
import { MAT } from '../../render/materials';
import { cyl, merge, pbox } from './parts';

export interface TractorRig {
  root: THREE.Group;
  body: THREE.Group;
  exhaust: THREE.Mesh;
  chrome: THREE.Mesh;
  stripe: THREE.Mesh;
  /** Exhaust tip in body space. */
  tip: THREE.Vector3;
  hitch: THREE.Object3D;
}

export function buildTractor(): TractorRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const t = PAL.tractor;
  const td = PAL.tractorDark;
  const g = merge([
    pbox(1.0, 0.45, 3.5, td, 0, 0.95, 1.1),
    pbox(1.05, 0.8, 1.9, t, 0, 1.45, 2.05, 0, 0.12),
    pbox(0.95, 0.6, 0.1, PAL.charcoal, 0, 1.4, 3.02),
    pbox(0.22, 0.16, 0.06, PAL.trim, -0.32, 1.6, 3.08),
    pbox(0.22, 0.16, 0.06, PAL.trim, 0.32, 1.6, 3.08),
    pbox(1.55, 0.38, 1.5, t, 0, 1.3, 0.05),
    pbox(1.3, 1.0, 1.25, PAL.glass, 0, 2.0, 0.05, 0, 0.04),
    pbox(0.1, 1.05, 0.1, PAL.cab, -0.66, 2.0, 0.66),
    pbox(0.1, 1.05, 0.1, PAL.cab, 0.66, 2.0, 0.66),
    pbox(0.1, 1.05, 0.1, PAL.cab, -0.66, 2.0, -0.56),
    pbox(0.1, 1.05, 0.1, PAL.cab, 0.66, 2.0, -0.56),
    pbox(1.7, 0.2, 1.6, PAL.cab, 0, 2.6, 0.05, 0, 0.08),
    pbox(0.55, 0.14, 1.7, t, -0.98, 1.62, 0.0, 0, 0.05),
    pbox(0.55, 0.14, 1.7, t, 0.98, 1.62, 0.0, 0, 0.05),
    pbox(0.36, 0.12, 0.9, t, -0.82, 1.0, 2.3),
    pbox(0.36, 0.12, 0.9, t, 0.82, 1.0, 2.3),
    pbox(0.5, 0.25, 0.5, PAL.metalDark, 0, 0.75, -0.75),
    pbox(0.16, 0.16, 0.6, PAL.metalDark, 0, 0.6, -1.15),
    pbox(0.9, 0.12, 0.3, PAL.trim, 0, 2.73, 0.6),
    // mirrors + beacon
    pbox(0.08, 0.25, 0.08, PAL.charcoal, -0.9, 2.2, 0.7),
    pbox(0.08, 0.25, 0.08, PAL.charcoal, 0.9, 2.2, 0.7),
    pbox(0.22, 0.18, 0.22, PAL.awningA, 0.5, 2.8, -0.4, 0, 0.04),
  ]);
  const mesh = new THREE.Mesh(g, MAT.std);
  mesh.castShadow = true;
  body.add(mesh);
  const exhaust = new THREE.Mesh(merge([cyl(0.09, 0.11, 1.1, 7, PAL.charcoal, 0, 0.55, 0)]), MAT.std);
  exhaust.position.set(0.35, 1.8, 1.65);
  exhaust.castShadow = true;
  body.add(exhaust);
  const chrome = new THREE.Mesh(merge([cyl(0.13, 0.1, 0.25, 7, PAL.chrome, 0, 0, 0)]), MAT.std);
  chrome.position.set(0, 1.15, 0);
  chrome.visible = false;
  exhaust.add(chrome);
  const stripe = new THREE.Mesh(merge([pbox(0.04, 0.08, 1.7, PAL.pinstripe, -0.54, 1.62, 2.05, 0, 0.01), pbox(0.04, 0.08, 1.7, PAL.pinstripe, 0.54, 1.62, 2.05, 0, 0.01), pbox(0.04, 0.05, 1.7, PAL.trim, -0.545, 1.5, 2.05, 0, 0.01), pbox(0.04, 0.05, 1.7, PAL.trim, 0.545, 1.5, 2.05, 0, 0.01)]), MAT.std);
  stripe.visible = false;
  body.add(stripe);
  const hitch = new THREE.Object3D();
  hitch.position.set(0, 0.6, -TRACTOR.hitchBack);
  root.add(hitch);
  return { root, body, exhaust, chrome, stripe, tip: new THREE.Vector3(0.35, 3.0, 1.65), hitch };
}
