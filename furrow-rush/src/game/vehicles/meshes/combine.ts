// Coral toy combine. Origin = front axle (the steering pivot), facing +Z; the
// body and rear wheels hang back so the tail swings out on turns.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { COMBINE } from '../../config/vehicles';
import { MAT } from '../../render/materials';
import { T, cyl, merge, paint, pbox } from './parts';

export interface CombineRig {
  root: THREE.Group;
  body: THREE.Group;
  header: THREE.Group;
  headerMesh: THREE.Mesh;
  reel: THREE.Mesh;
  tank: THREE.Group;
  tankWalls: THREE.Mesh;
  heap: THREE.Mesh;
  auger: THREE.Group;
  augerTip: THREE.Object3D;
  exhaust: THREE.Mesh;
  chrome: THREE.Mesh;
  stripe: THREE.Mesh;
  tip: THREE.Vector3;
  chaff: THREE.Vector3;
}

export function headerGeo(width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sections = Math.max(2, Math.round(width / 2));
  const sw = width / sections;
  for (let s = 0; s < sections; s++) {
    const cx = -width / 2 + sw * (s + 0.5);
    parts.push(pbox(sw - 0.04, 0.22, 1.3, s % 2 ? PAL.header : 0x464a54, cx, 0.32, 0.35));
    parts.push(pbox(sw - 0.04, 0.6, 0.14, PAL.header, cx, 0.7, -0.25));
    for (let k = 0; k < 3; k++) parts.push(T(paint(new THREE.ConeGeometry(0.07, 0.45, 4), PAL.metal), cx - sw / 3 + (k * sw) / 3, 0.28, 1.1, Math.PI / 2, 0, 0));
    if (s > 0) parts.push(pbox(0.06, 0.62, 0.16, PAL.pinstripe, cx - sw / 2, 0.7, -0.22));
  }
  parts.push(pbox(0.12, 0.9, 1.5, PAL.combine, -width / 2 - 0.06, 0.6, 0.3));
  parts.push(pbox(0.12, 0.9, 1.5, PAL.combine, width / 2 + 0.06, 0.6, 0.3));
  parts.push(T(paint(new THREE.ConeGeometry(0.2, 0.7, 4), PAL.combine), -width / 2 - 0.06, 0.4, 1.15, Math.PI / 2, 0, 0));
  parts.push(T(paint(new THREE.ConeGeometry(0.2, 0.7, 4), PAL.combine), width / 2 + 0.06, 0.4, 1.15, Math.PI / 2, 0, 0));
  // reel arms
  parts.push(pbox(0.08, 0.08, 1.3, PAL.combineDark, -width / 2 + 0.1, 1.1, 0.35, 0));
  parts.push(pbox(0.08, 0.08, 1.3, PAL.combineDark, width / 2 - 0.1, 1.1, 0.35, 0));
  return merge(parts);
}

export function reelGeo(width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(cyl(0.08, 0.08, width - 0.3, 6, PAL.metalDark, 0, 0, 0, 0, 0, Math.PI / 2));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    parts.push(T(paint(new THREE.BoxGeometry(width - 0.35, 0.07, 0.07), k % 2 ? PAL.trim : PAL.combine), 0, Math.cos(a) * 0.5, Math.sin(a) * 0.5));
  }
  const n = Math.max(2, Math.round(width / 2));
  for (let s = 0; s <= n; s++) {
    const x = -width / 2 + 0.2 + ((width - 0.4) * s) / n;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      parts.push(T(paint(new THREE.BoxGeometry(0.04, 0.5, 0.04), PAL.metalDark), x, Math.cos(a) * 0.25, Math.sin(a) * 0.25, a, 0, 0));
    }
  }
  return merge(parts);
}

export function tankWallsGeo(level: number): THREE.BufferGeometry {
  const rings = Math.min(4, Math.floor(level / 2));
  const parts: THREE.BufferGeometry[] = [];
  const h = 0.7 + rings * 0.22;
  parts.push(pbox(2.3, 0.12, 2.3, PAL.combineDark, 0, 0.06, 0));
  parts.push(pbox(0.12, h, 2.3, PAL.combine, -1.1, h / 2, 0));
  parts.push(pbox(0.12, h, 2.3, PAL.combine, 1.1, h / 2, 0));
  parts.push(pbox(2.3, h, 0.12, PAL.combine, 0, h / 2, -1.1));
  parts.push(pbox(2.3, h, 0.12, PAL.combine, 0, h / 2, 1.1));
  for (let r = 0; r < rings; r++) {
    const y = 0.7 + r * 0.22 + 0.02;
    parts.push(pbox(2.42, 0.06, 2.42, PAL.trim, 0, y, 0, 0, 0.02));
  }
  return merge(parts);
}

export function buildCombine(): CombineRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const c = PAL.combine;
  const cd = PAL.combineDark;
  const g = merge([
    pbox(2.3, 0.7, 5.0, cd, 0, 1.0, -1.7),
    pbox(2.6, 1.7, 4.4, c, 0, 2.15, -2.0, 0, 0.14),
    pbox(2.66, 0.12, 4.0, PAL.trim, 0, 1.55, -2.0, 0, 0.03),
    pbox(1.5, 0.9, 1.6, PAL.header, 0, 1.25, 1.2),
    pbox(1.8, 0.5, 1.6, c, 0, 3.15, 0.15),
    pbox(1.62, 1.15, 1.45, PAL.glass, 0, 3.95, 0.25, 0, 0.04),
    pbox(0.1, 1.2, 0.1, PAL.cab, -0.8, 3.95, 0.95),
    pbox(0.1, 1.2, 0.1, PAL.cab, 0.8, 3.95, 0.95),
    pbox(0.1, 1.2, 0.1, PAL.cab, -0.8, 3.95, -0.45),
    pbox(0.1, 1.2, 0.1, PAL.cab, 0.8, 3.95, -0.45),
    pbox(1.95, 0.2, 1.8, PAL.cab, 0, 4.62, 0.25, 0, 0.08),
    pbox(2.4, 0.6, 0.15, PAL.charcoal, 0, 2.3, -4.25),
    pbox(2.0, 0.12, 0.6, PAL.trim, 0, 3.1, -4.0),
    pbox(0.25, 0.18, 0.06, PAL.trim, -0.55, 3.2, 1.0),
    pbox(0.25, 0.18, 0.06, PAL.trim, 0.55, 3.2, 1.0),
    pbox(0.26, 0.2, 0.26, PAL.awningA, 0.7, 4.8, -0.4, 0, 0.04),
    // ladder
    pbox(0.08, 1.6, 0.08, PAL.metalDark, -1.35, 2.0, 0.7),
    pbox(0.08, 1.6, 0.08, PAL.metalDark, -1.35, 2.0, 0.3),
    pbox(0.08, 0.05, 0.45, PAL.metal, -1.35, 1.6, 0.5),
    pbox(0.08, 0.05, 0.45, PAL.metal, -1.35, 2.1, 0.5),
    pbox(0.08, 0.05, 0.45, PAL.metal, -1.35, 2.6, 0.5),
    // straw chopper hood
    pbox(1.6, 0.5, 0.6, PAL.header, 0, 0.95, -4.4),
  ]);
  const mesh = new THREE.Mesh(g, MAT.std);
  mesh.castShadow = true;
  body.add(mesh);

  const header = new THREE.Group();
  header.position.set(0, 0, COMBINE.headerFwd - 0.8);
  body.add(header);
  const headerMesh = new THREE.Mesh(headerGeo(4), MAT.std);
  headerMesh.castShadow = true;
  header.add(headerMesh);
  const reel = new THREE.Mesh(reelGeo(4), MAT.std);
  reel.position.set(0, 1.1, 0.5);
  reel.castShadow = true;
  header.add(reel);

  const tank = new THREE.Group();
  tank.position.set(0, 3.0, -2.3);
  body.add(tank);
  const tankWalls = new THREE.Mesh(tankWallsGeo(0), MAT.std);
  tankWalls.castShadow = true;
  tank.add(tankWalls);
  const heapGeo = merge([T(paint(new THREE.ConeGeometry(1.25, 1, 8, 2), PAL.bead, 0.12), 0, 0.5, 0, 0, Math.PI / 8, 0, [0.95, 1, 0.95])]);
  const heap = new THREE.Mesh(heapGeo, MAT.std);
  heap.scale.set(1, 0.01, 1);
  tank.add(heap);

  const auger = new THREE.Group();
  auger.position.set(1.15, 3.4, -1.2);
  body.add(auger);
  const pipe = new THREE.Mesh(merge([cyl(0.17, 0.17, 4.2, 7, PAL.combineDark, 0, 0, -2.1, Math.PI / 2, 0, 0), cyl(0.22, 0.22, 0.3, 7, PAL.trim, 0, 0, -1.0, Math.PI / 2, 0, 0), pbox(0.3, 0.45, 0.3, PAL.combineDark, 0, -0.15, -4.25)]), MAT.std);
  pipe.castShadow = true;
  auger.add(pipe);
  const augerTip = new THREE.Object3D();
  augerTip.position.set(0, -0.4, -4.25);
  auger.add(augerTip);

  const exhaust = new THREE.Mesh(merge([cyl(0.11, 0.13, 1.0, 7, PAL.charcoal, 0, 0.5, 0)]), MAT.std);
  exhaust.position.set(-0.7, 3.0, -3.5);
  exhaust.castShadow = true;
  body.add(exhaust);
  const chrome = new THREE.Mesh(merge([cyl(0.15, 0.12, 0.25, 7, PAL.chrome, 0, 0, 0)]), MAT.std);
  chrome.position.set(0, 1.05, 0);
  chrome.visible = false;
  exhaust.add(chrome);
  const stripe = new THREE.Mesh(merge([pbox(0.04, 0.1, 4.0, PAL.pinstripe, -1.33, 2.55, -2.0, 0, 0.01), pbox(0.04, 0.1, 4.0, PAL.pinstripe, 1.33, 2.55, -2.0, 0, 0.01), pbox(0.04, 0.05, 4.0, PAL.goldDeep, -1.335, 2.42, -2.0, 0, 0.01), pbox(0.04, 0.05, 4.0, PAL.goldDeep, 1.335, 2.42, -2.0, 0, 0.01)]), MAT.std);
  stripe.visible = false;
  body.add(stripe);
  return { root, body, header, headerMesh, reel, tank, tankWalls, heap, auger, augerTip, exhaust, chrome, stripe, tip: new THREE.Vector3(-0.7, 4.1, -3.5), chaff: new THREE.Vector3(0, 1.0, -4.8) };
}
