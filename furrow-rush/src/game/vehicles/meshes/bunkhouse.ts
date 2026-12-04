// The Bunkhouse: a two-storey log cabin with eight bunk windows (one lights up
// per farmhand hired), a hard-hat sign over the door, a stone chimney that smokes
// while the crew works, and a pennant on a pole. Origin = cabin centre on the
// ground; the bunk windows face +Z and the door +X (both toward the camera).
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { MAT } from '../../render/materials';
import { T, cbox, cyl, merge, paint, pbox } from './parts';

/** Cabin size (m). */
export const CABIN = { w: 7, d: 5, h: 3.5 };
/** Crew colours (module-owned, not brand schemes). */
const ROOF = 0x4f6d8f;
const ROOF_DARK = 0x3c5675;
const PENNANT = 0x5b9bd5;
const GLASS_OFF = 0x34495e;
const GLASS_ON = 0xffd36b;

export interface BunkRig {
  root: THREE.Group;
  windows: THREE.InstancedMesh;
  pennant: THREE.Mesh;
  /** Chimney top (local). */
  chimney: THREE.Vector3;
  /** Window centres (local), lit in this order. */
  slots: THREE.Vector3[];
}

function gable(d: number, h: number, thick: number, color: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, 0);
  s.lineTo(d / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-d / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  // shape in (z, y), extruded along x
  g.rotateY(Math.PI / 2);
  return paint(g, color, 0.05);
}

export function buildBunkhouse(): BunkRig {
  const { w: W, d: D, h: H } = CABIN;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(pbox(W + 0.5, 0.3, D + 0.5, PAL.stone, 0, 0.15, 0, 0, 0.08));
  // log courses
  const courses = 10;
  const ch = (H - 0.3) / courses;
  for (let i = 0; i < courses; i++) parts.push(pbox(W, ch - 0.02, D, i % 2 ? PAL.wood : 0xa86c36, 0, 0.3 + ch * (i + 0.5), 0, 0, 0.1));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(pbox(0.4, H - 0.2, 0.4, PAL.woodDark, (sx * W) / 2, 0.3 + (H - 0.3) / 2, (sz * D) / 2, 0, 0.08));
  // floor band between the storeys
  parts.push(pbox(W + 0.12, 0.14, D + 0.12, PAL.woodDark, 0, 1.95, 0, 0, 0.03));
  // gables + roof (ridge along X)
  const rise = 1.7;
  for (const sx of [-1, 1]) parts.push(T(gable(D, rise, 0.2, PAL.wood), (sx * W) / 2, H, 0));
  const half = D / 2 + 0.45;
  const slope = Math.atan2(rise, D / 2);
  const len = Math.hypot(half, rise * (half / (D / 2)));
  for (const sz of [-1, 1]) {
    parts.push(T(paint(cbox(W + 1.0, 0.2, len, 0.06), sz > 0 ? ROOF : ROOF_DARK, 0.05), 0, H + rise / 2 - 0.05, (sz * half) / 2, sz * slope, 0, 0));
  }
  parts.push(pbox(W + 1.1, 0.18, 0.34, PAL.trim, 0, H + rise + 0.02, 0, 0, 0.05));
  // stone chimney at the west end
  const chim = new THREE.Vector3(-W / 2 + 1.1, H + rise + 1.0, -0.7);
  parts.push(pbox(0.75, 2.2, 0.75, PAL.stone, chim.x, H + rise - 0.1, chim.z, 0, 0.06));
  parts.push(pbox(0.92, 0.16, 0.92, PAL.charcoal, chim.x, chim.y - 0.05, chim.z, 0, 0.04));
  // eight bunk windows on the +Z face, two rows of four
  const slots: THREE.Vector3[] = [];
  const zf = D / 2;
  for (const y of [1.15, 2.6])
    for (const x of [-2.55, -0.85, 0.85, 2.55]) {
      slots.push(new THREE.Vector3(x, y, zf + 0.07));
      parts.push(pbox(1.02, 0.82, 0.08, PAL.trim, x, y, zf + 0.03, 0, 0.02));
      parts.push(pbox(1.16, 0.08, 0.2, PAL.trim, x, y - 0.46, zf + 0.09, 0, 0.02));
      parts.push(pbox(0.05, 0.66, 0.04, PAL.trim, x, y, zf + 0.1, 0, 0.01));
    }
  // door, step and the hard-hat sign on the +X face
  const xf = W / 2;
  parts.push(pbox(0.08, 1.95, 1.15, PAL.woodDark, xf + 0.04, 1.28, 0.9, 0, 0.02));
  parts.push(pbox(0.1, 2.1, 0.12, PAL.trim, xf + 0.06, 1.3, 0.28, 0, 0.02));
  parts.push(pbox(0.1, 2.1, 0.12, PAL.trim, xf + 0.06, 1.3, 1.52, 0, 0.02));
  parts.push(pbox(0.1, 0.12, 1.36, PAL.trim, xf + 0.06, 2.32, 0.9, 0, 0.02));
  parts.push(pbox(0.1, 0.1, 0.1, PAL.gold, xf + 0.11, 1.2, 0.48, 0, 0.02));
  parts.push(pbox(0.9, 0.22, 1.8, PAL.stone, xf + 0.45, 0.11, 0.9, 0, 0.05));
  parts.push(pbox(0.1, 0.7, 1.6, PAL.trim, xf + 0.08, 2.95, -1.0, 0, 0.03));
  parts.push(T(paint(new THREE.SphereGeometry(0.26, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), PAL.gold, 0.04), xf + 0.2, 2.88, -1.0));
  parts.push(cyl(0.36, 0.36, 0.05, 10, PAL.goldDeep, xf + 0.2, 2.88, -1.0));
  // a small porch lamp
  parts.push(pbox(0.16, 0.24, 0.16, PAL.charcoal, xf + 0.15, 2.45, 1.75, 0, 0.03));
  // flag pole at the front corner
  const pole = new THREE.Vector3(xf + 1.4, 0, zf + 1.1);
  parts.push(cyl(0.06, 0.07, 5.2, 6, PAL.metal, pole.x, 2.6, pole.z));
  parts.push(T(paint(new THREE.IcosahedronGeometry(0.13, 0), PAL.gold), pole.x, 5.25, pole.z));
  parts.push(pbox(0.5, 0.2, 0.5, PAL.stone, pole.x, 0.1, pole.z, 0, 0.05));

  const root = new THREE.Group();
  const body = new THREE.Mesh(merge(parts), MAT.occl);
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // windows: instanced, unlit so a lit bunk glows warm
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(0.86, 0.66, 0.04), winMat, slots.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color(GLASS_OFF);
  for (let i = 0; i < slots.length; i++) {
    windows.setMatrixAt(i, m.makeTranslation(slots[i].x, slots[i].y, slots[i].z));
    windows.setColorAt(i, c);
  }
  root.add(windows);

  // pennant: pivots on the pole, flutters in late()
  const s = new THREE.Shape();
  s.moveTo(0, 0.3);
  s.lineTo(1.3, 0);
  s.lineTo(0, -0.3);
  s.lineTo(0, 0.3);
  const pg = paint(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }), PENNANT, 0.08);
  const pennant = new THREE.Mesh(pg, MAT.std);
  pennant.position.set(pole.x, 4.75, pole.z);
  pennant.castShadow = true;
  root.add(pennant);

  return { root, windows, pennant, chimney: chim, slots };
}

const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/** Light `lit` bunk windows; `pop` (0..1) bounces the newest one. */
export function setBunkLights(rig: BunkRig, lit: number, pop: number, time: number): void {
  for (let i = 0; i < rig.slots.length; i++) {
    const on = i < lit;
    const newest = on && i === lit - 1;
    const k = newest ? 1 + 0.6 * pop * Math.abs(Math.sin(pop * 9)) : 1;
    // lit bunks flicker very slightly, like a lamp
    const fl = on ? 0.94 + 0.06 * Math.sin(time * 3.1 + i * 1.7) : 1;
    _m.compose(_p.copy(rig.slots[i]), _q.identity(), _s.set(k, k, 1));
    rig.windows.setMatrixAt(i, _m);
    _c.setHex(on ? GLASS_ON : GLASS_OFF).multiplyScalar(fl);
    rig.windows.setColorAt(i, _c);
  }
  rig.windows.instanceMatrix.needsUpdate = true;
  if (rig.windows.instanceColor) rig.windows.instanceColor.needsUpdate = true;
}
