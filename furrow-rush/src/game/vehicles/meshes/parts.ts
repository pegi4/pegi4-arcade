// Procedural low-poly building blocks: chamfered boxes, vertex paint, merge.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../util';

const _c = new THREE.Color();

/** Bake a colour into the vertex colours (per-triangle jitter for a hand-painted look). */
export function paint(geo: THREE.BufferGeometry, color: number, jitter = 0.06, seed = 1): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  if (g.getAttribute('uv1')) g.deleteAttribute('uv1');
  if (g.getAttribute('normal')) g.deleteAttribute('normal');
  g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i += 3) {
    const j = jitter ? 1 + (rnd() - 0.5) * jitter : 1;
    _c.setHex(color).multiplyScalar(j);
    for (let k = 0; k < 3 && i + k < n; k++) {
      cols[(i + k) * 3] = _c.r;
      cols[(i + k) * 3 + 1] = _c.g;
      cols[(i + k) * 3 + 2] = _c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (g !== geo) geo.dispose();
  return g;
}

export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!m) throw new Error('merge failed');
  m.computeBoundingSphere();
  m.computeBoundingBox();
  return m;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Transform in place. */
export function T(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1): THREE.BufferGeometry {
  if (Array.isArray(s)) _s.set(s[0], s[1], s[2]);
  else _s.set(s, s, s);
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
  g.applyMatrix4(_m);
  return g;
}

/** Box with chamfered edges (0.06 m by default), centred on the origin. */
export function cbox(w: number, h: number, d: number, c = 0.06): THREE.BufferGeometry {
  c = Math.min(c, w / 3, h / 3, d / 3);
  const pts: THREE.Vector3[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        pts.push(new THREE.Vector3((sx * w) / 2, sy * (h / 2 - c), sz * (d / 2 - c)));
        pts.push(new THREE.Vector3(sx * (w / 2 - c), (sy * h) / 2, sz * (d / 2 - c)));
        pts.push(new THREE.Vector3(sx * (w / 2 - c), sy * (h / 2 - c), (sz * d) / 2));
      }
  return new ConvexGeometry(pts);
}

/** Painted chamfered box at a position. */
export function pbox(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, ry = 0, c = 0.06): THREE.BufferGeometry {
  return T(paint(cbox(w, h, d, c), color), x, y, z, 0, ry, 0);
}

export function cyl(rt: number, rb: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  return T(paint(new THREE.CylinderGeometry(rt, rb, h, seg), color), x, y, z, rx, ry, rz);
}

/** Unit wheel (radius 1, width 1) along X: tyre with tread lugs and a rim, so spin reads. */
export function unitWheel(tyre: number, rim: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(T(paint(new THREE.CylinderGeometry(1, 1, 1, 12), tyre, 0.04), 0, 0, 0, 0, 0, Math.PI / 2));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    parts.push(T(paint(new THREE.BoxGeometry(0.9, 0.16, 0.3), tyre, 0.02), 0, Math.cos(a) * 1.0, Math.sin(a) * 1.0, a, 0, 0));
  }
  parts.push(T(paint(new THREE.CylinderGeometry(0.58, 0.58, 1.04, 10), rim, 0.02), 0, 0, 0, 0, 0, Math.PI / 2));
  parts.push(T(paint(new THREE.CylinderGeometry(0.2, 0.2, 1.1, 6), 0xffffff, 0), 0, 0, 0, 0, 0, Math.PI / 2));
  // spoke bars on the rim face make the spin obvious
  for (let i = 0; i < 3; i++) parts.push(T(paint(new THREE.BoxGeometry(1.08, 0.12, 1.0), 0xf2f2f2, 0), 0, 0, 0, (i / 3) * Math.PI, 0, 0, [1, 1, 0.95]));
  return merge(parts);
}
