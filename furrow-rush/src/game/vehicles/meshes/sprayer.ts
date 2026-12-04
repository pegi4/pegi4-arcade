// Mounted field sprayer: a white tank on a blue frame and 12 m of boom in four arms
// that fold forward along the tractor and swing out (inner arm, then outer arm) to
// work. Origin = the tractor's 3-point mount, facing +Z (the tractor's forward).
import * as THREE from 'three';
import { AG_PAL } from '../../config/agronomy';
import { PAL } from '../../config/palette';
import { MAT } from '../../render/materials';
import { T, cyl, merge, paint, pbox } from './parts';

/** Boom layout (mount space): hinge x, arm lengths, boom height and offset. */
export const BOOM = { hinge: 1.4, inner: 2.3, outer: 2.3, y: 0.85, z: -1.4 };

export interface SprayerRig {
  root: THREE.Group;
  /** Raised/lowered with the implement (y). */
  lift: THREE.Group;
  /** Left and right inner arms (hinge pivots) and their outer arms. */
  inner: [THREE.Group, THREE.Group];
  outer: [THREE.Group, THREE.Group];
  meshes: THREE.Mesh[];
}

function bodyGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // frame + mast
  p.push(pbox(1.3, 0.14, 0.9, AG_PAL.frame, 0, 0.62, -0.45));
  p.push(pbox(0.14, 0.9, 0.14, AG_PAL.frameDark, -0.55, 0.95, -0.95));
  p.push(pbox(0.14, 0.9, 0.14, AG_PAL.frameDark, 0.55, 0.95, -0.95));
  p.push(pbox(0.5, 0.18, 0.5, PAL.metalDark, 0, 0.62, 0.1));
  // tank lying across, with two bands, a lid and a level window
  p.push(cyl(0.52, 0.52, 1.5, 12, AG_PAL.tank, 0, 1.2, -0.45, 0, 0, Math.PI / 2));
  p.push(cyl(0.54, 0.54, 0.1, 12, AG_PAL.tankBand, -0.48, 1.2, -0.45, 0, 0, Math.PI / 2));
  p.push(cyl(0.54, 0.54, 0.1, 12, AG_PAL.tankBand, 0.48, 1.2, -0.45, 0, 0, Math.PI / 2));
  p.push(cyl(0.16, 0.16, 0.12, 8, AG_PAL.frame, 0, 1.75, -0.45));
  p.push(pbox(0.1, 0.5, 0.04, AG_PAL.tankBand, 0.76, 1.2, -0.45, 0, 0.01));
  return merge(p);
}

/** Centre section of the boom (rides the lift group). */
function centreGeo(): THREE.BufferGeometry {
  const w = BOOM.hinge * 2;
  const p: THREE.BufferGeometry[] = [pbox(w, 0.1, 0.1, AG_PAL.boom, 0, 0.1, 0, 0, 0.02), pbox(w, 0.07, 0.07, AG_PAL.boom, 0, -0.08, 0, 0, 0.02), pbox(0.5, 0.3, 0.12, AG_PAL.frameDark, 0, 0.05, 0.08)];
  for (let x = -w / 2 + 0.25; x < w / 2; x += 0.5) p.push(pbox(0.06, 0.12, 0.06, AG_PAL.nozzle, x, -0.17, 0, 0, 0.01));
  return merge(p);
}

/** One arm along +x (side +1) or -x (side -1) from its hinge. */
function armGeo(len: number, side: number, tip: boolean): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const cx = (side * len) / 2;
  p.push(pbox(len, 0.08, 0.08, AG_PAL.boom, cx, 0.1, 0, 0, 0.02));
  p.push(pbox(len, 0.06, 0.06, AG_PAL.boom, cx, -0.08, 0, 0, 0.02));
  // truss diagonals
  const n = Math.max(2, Math.round(len / 0.8));
  for (let k = 0; k < n; k++) {
    const x = side * ((k + 0.5) * len) / n;
    p.push(T(paint(new THREE.BoxGeometry(0.05, 0.22, 0.05), AG_PAL.boom), x, 0.01, 0, 0, 0, k % 2 ? 0.6 : -0.6));
  }
  for (let x = 0.25; x < len; x += 0.5) p.push(pbox(0.06, 0.12, 0.06, AG_PAL.nozzle, side * x, -0.17, 0, 0, 0.01));
  if (tip) p.push(pbox(0.16, 0.3, 0.12, PAL.pinstripe, side * (len - 0.05), 0.02, 0));
  else p.push(pbox(0.14, 0.26, 0.14, AG_PAL.frameDark, side * 0.05, 0.02, 0));
  return merge(p);
}

function mesh(g: THREE.BufferGeometry, list: THREE.Mesh[]): THREE.Mesh {
  const m = new THREE.Mesh(g, MAT.std);
  m.castShadow = true;
  list.push(m);
  return m;
}

export function buildSprayer(): SprayerRig {
  const meshes: THREE.Mesh[] = [];
  const root = new THREE.Group();
  root.add(mesh(bodyGeo(), meshes));
  const lift = new THREE.Group();
  lift.position.set(0, BOOM.y, BOOM.z);
  root.add(lift);
  lift.add(mesh(centreGeo(), meshes));
  const inner: THREE.Group[] = [];
  const outer: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const gi = new THREE.Group();
    gi.position.set(side * BOOM.hinge, 0, 0);
    gi.add(mesh(armGeo(BOOM.inner, side, false), meshes));
    const go = new THREE.Group();
    // the outer arm rides a little higher: folded, it lies on top of the inner one
    go.position.set(side * BOOM.inner, 0.16, 0);
    go.add(mesh(armGeo(BOOM.outer, side, true), meshes));
    gi.add(go);
    lift.add(gi);
    inner.push(gi);
    outer.push(go);
  }
  return { root, lift, inner: [inner[0], inner[1]], outer: [outer[0], outer[1]], meshes };
}

/**
 * Fold 0 (working, booms out) .. 1 (transport, folded forward along the tractor).
 * The outer arms fold first, then the inner ones swing in.
 */
export function setFold(rig: SprayerRig, fold: number): void {
  const fi = Math.min(1, Math.max(0, fold * 1.6 - 0.6));
  const fo = Math.min(1, Math.max(0, fold * 1.6));
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? -1 : 1;
    rig.inner[s].rotation.y = side * (-Math.PI / 2) * fi;
    rig.outer[s].rotation.y = side * Math.PI * fo;
  }
}

/** Every mesh of a rig baked into one geometry in root space (the flying/parked copy). */
export function bakeRig(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    parts.push(me.geometry.clone().applyMatrix4(m.multiplyMatrices(inv, me.matrixWorld)));
  });
  return merge(parts);
}

/** The sprayer folded for transport, as one geometry. */
export function sprayerFoldedGeo(): THREE.BufferGeometry {
  const rig = buildSprayer();
  setFold(rig, 1);
  const g = bakeRig(rig.root);
  for (const me of rig.meshes) me.geometry.dispose();
  return g;
}
