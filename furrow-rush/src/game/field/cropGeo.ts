// Procedural crop tufts (DESIGN §8.5): wheat ~20 tris, canola ~24, corn ~28.
// Attribute `part` = (shade, accent): accent parts are ears/flowers/cobs.
import * as THREE from 'three';
import { mulberry32 } from '../util';

class TuftBuilder {
  pos: number[] = [];
  part: number[] = [];
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, shade: number, acc: number): void {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) this.part.push(shade, acc);
  }
  /** A single tapered blade from (x,z) leaning toward yaw. */
  blade(x: number, z: number, h: number, w: number, lean: number, yaw: number, shade = 1): void {
    const cx = Math.cos(yaw);
    const sz = Math.sin(yaw);
    this.tri(x - cx * w, 0, z + sz * w, x + cx * w, 0, z - sz * w, x + sz * lean, h, z + cx * lean, shade, 0);
  }
  /** Crossed pair of quads (4 tris) from y0 to y1. */
  cross(x: number, y0: number, y1: number, z: number, w: number, shade: number, acc: number, taper = 0.4): void {
    const t = w * taper;
    for (const [dx, dz] of [[w, 0], [0, w]]) {
      const tx = dx === 0 ? 0 : t;
      const tz = dz === 0 ? 0 : t;
      this.tri(x - dx, y0, z - dz, x + dx, y0, z + dz, x + tx, y1, z + tz, shade, acc);
      this.tri(x - dx, y0, z - dz, x + tx, y1, z + tz, x - tx, y1, z - tz, shade, acc);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 2));
    g.computeVertexNormals();
    // soften normals toward up so thin blades light like a lawn, not like cards
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i) * 0.35;
      const y = Math.abs(n.getY(i)) * 0.35 + 0.65;
      const z = n.getZ(i) * 0.35;
      const l = Math.hypot(x, y, z);
      n.setXYZ(i, x / l, y / l, z / l);
    }
    g.computeBoundingSphere();
    return g;
  }
}

export function wheatGeo(): THREE.BufferGeometry {
  const b = new TuftBuilder();
  const r = mulberry32(11);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + r() * 0.5;
    b.blade(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.45 + r() * 0.15, 0.05, 0.18, a, 0.9);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const x = Math.cos(a) * 0.14;
    const z = Math.sin(a) * 0.14;
    const h = 0.6 + i * 0.06;
    b.tri(x - 0.02, 0, z, x + 0.02, 0, z, x, h, z, 0.95, 0);
    b.cross(x, h - 0.04, h + 0.25, z, 0.045, 1.15, 1, 0.3);
  }
  return b.build();
}

export function canolaGeo(): THREE.BufferGeometry {
  const b = new TuftBuilder();
  const r = mulberry32(23);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.4;
    b.blade(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.35 + r() * 0.15, 0.11, 0.3, a, 0.85);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 1.1;
    const x = Math.cos(a) * 0.1;
    const z = Math.sin(a) * 0.1;
    const h = 0.7 + i * 0.08;
    b.tri(x - 0.025, 0, z, x + 0.025, 0, z, x, h, z, 0.9, 0);
    b.cross(x, h - 0.08, h + 0.12, z, 0.1, 1.1, 1, 0.9);
  }
  b.cross(0, 0.25, 0.55, 0, 0.12, 0.9, 0, 0.5);
  return b.build();
}

export function cornGeo(): THREE.BufferGeometry {
  const b = new TuftBuilder();
  const r = mulberry32(37);
  b.cross(0, 0, 1.55, 0, 0.05, 0.9, 0, 0.6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + r() * 0.5;
    const y = 0.35 + i * 0.18;
    const cx = Math.cos(a);
    const sz = Math.sin(a);
    // arching leaf: two tris out and down
    const mx = cx * 0.35;
    const mz = sz * 0.35;
    b.tri(-sz * 0.05, y, cx * 0.05, sz * 0.05, y, -cx * 0.05, mx, y + 0.3, mz, 1.0, 0);
    b.tri(mx - sz * 0.05, y + 0.3, mz + cx * 0.05, mx + sz * 0.05, y + 0.3, mz - cx * 0.05, cx * 0.6, y + 0.1, sz * 0.6, 1.05, 0);
  }
  b.cross(0.06, 0.65, 1.0, 0.04, 0.07, 1.1, 1, 0.7);
  b.tri(-0.04, 1.5, 0, 0.04, 1.5, 0, 0, 1.75, 0, 1.2, 0);
  b.tri(0, 1.5, -0.04, 0, 1.5, 0.04, 0, 1.72, 0, 1.2, 0);
  return b.build();
}

/** Short stubble burst for the cut-stalk pool. */
export function stalkGeo(): THREE.BufferGeometry {
  const b = new TuftBuilder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.blade(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.5, 0.06, 0.3, a, 1);
  }
  return b.build();
}

const GEOS: Record<string, () => THREE.BufferGeometry> = { wheat: wheatGeo, canola: canolaGeo, corn: cornGeo };
const cache = new Map<string, THREE.BufferGeometry>();

/** M2 crops register their tuft here (registerCrop). */
export function registerCropGeo(id: string, make: () => THREE.BufferGeometry): void {
  GEOS[id] = make;
}

export function cropGeo(id: string): THREE.BufferGeometry {
  let g = cache.get(id);
  if (!g) {
    g = (GEOS[id] ?? wheatGeo)();
    cache.set(id, g);
  }
  return g;
}
