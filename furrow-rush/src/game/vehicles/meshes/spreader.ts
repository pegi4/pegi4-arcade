// Mounted twin-disc fertilizer spreader: a pink square hopper on a blue frame, two
// spinning discs with vanes underneath that fling granules 6 m to each side.
// Origin = the tractor's 3-point mount, facing +Z.
import * as THREE from 'three';
import { AG_PAL } from '../../config/agronomy';
import { PAL } from '../../config/palette';
import { MAT } from '../../render/materials';
import { bakeRig } from './sprayer';
import { T, cyl, merge, paint, pbox } from './parts';

/** Disc centres (mount space). */
export const DISCS = { x: 0.38, y: 0.5, z: -1.0 };

export interface SpreaderRig {
  root: THREE.Group;
  discs: [THREE.Mesh, THREE.Mesh];
  /** Granule level inside the hopper (scale.y). */
  fill: THREE.Mesh;
  meshes: THREE.Mesh[];
}

function bodyGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(pbox(1.2, 0.14, 0.8, AG_PAL.frame, 0, 0.62, -0.4));
  p.push(pbox(0.5, 0.18, 0.5, PAL.metalDark, 0, 0.62, 0.1));
  for (const sx of [-0.55, 0.55]) p.push(pbox(0.12, 0.7, 0.12, AG_PAL.frameDark, sx, 0.95, -0.7));
  // the hopper: a square funnel (4-sided cylinder turned 45°) with a rolled rim
  p.push(T(paint(new THREE.CylinderGeometry(1.0, 0.32, 0.95, 4, 1), AG_PAL.hopper, 0.04), 0, 1.45, -0.62, 0, Math.PI / 4, 0));
  p.push(T(paint(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 4, 1), AG_PAL.hopperDark, 0.02), 0, 1.95, -0.62, 0, Math.PI / 4, 0));
  // outlet chutes down to the discs
  for (const s of [-1, 1]) p.push(pbox(0.14, 0.35, 0.14, PAL.metalDark, s * DISCS.x * 0.7, 0.82, DISCS.z + 0.12, 0, 0.02));
  // spread guard behind the discs
  p.push(pbox(1.5, 0.22, 0.06, AG_PAL.frameDark, 0, DISCS.y + 0.05, DISCS.z - 0.42));
  p.push(pbox(0.16, 0.06, 0.06, PAL.pinstripe, -0.78, DISCS.y + 0.12, DISCS.z - 0.42));
  p.push(pbox(0.16, 0.06, 0.06, PAL.pinstripe, 0.78, DISCS.y + 0.12, DISCS.z - 0.42));
  return merge(p);
}

function discGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [cyl(0.3, 0.3, 0.04, 12, AG_PAL.disc)];
  for (let k = 0; k < 4; k++) p.push(T(paint(new THREE.BoxGeometry(0.28, 0.08, 0.04), PAL.metal, 0), Math.cos((k * Math.PI) / 2) * 0.14, 0.05, Math.sin((k * Math.PI) / 2) * 0.14, 0, (-k * Math.PI) / 2, 0));
  return merge(p);
}

function fillGeo(): THREE.BufferGeometry {
  // granules heaped in the hopper: a low pyramid, scaled in y by the fill level
  return T(paint(new THREE.ConeGeometry(0.78, 0.4, 4, 1), AG_PAL.granule, 0.05), 0, 0, 0, 0, Math.PI / 4, 0);
}

export function buildSpreader(): SpreaderRig {
  const meshes: THREE.Mesh[] = [];
  const root = new THREE.Group();
  const add = (g: THREE.BufferGeometry, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(g, MAT.std);
    m.castShadow = true;
    parent.add(m);
    meshes.push(m);
    return m;
  };
  add(bodyGeo(), root);
  const fill = add(fillGeo(), root);
  fill.position.set(0, 1.82, -0.62);
  fill.castShadow = false;
  const geo = discGeo();
  const d0 = add(geo, root);
  d0.position.set(-DISCS.x, DISCS.y, DISCS.z);
  const d1 = add(geo.clone(), root);
  d1.position.set(DISCS.x, DISCS.y, DISCS.z);
  return { root, discs: [d0, d1], fill, meshes };
}

/** The spreader as one geometry (tool swap flyer, the one for sale at the shed). */
export function spreaderGeo(): THREE.BufferGeometry {
  const rig = buildSpreader();
  const g = bakeRig(rig.root);
  for (const me of rig.meshes) me.geometry.dispose();
  return g;
}
