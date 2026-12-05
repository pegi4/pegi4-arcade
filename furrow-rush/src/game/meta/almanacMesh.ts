// The Crop Almanac house (plot `almanac`): a little timber-framed library with a
// giant open book on the roof, crop planters along the side the camera sees, and
// a gold star that spins on the ridge. Plus the reading pad and a star shape used
// for the mastery bursts. Painted geometry, merged.
import * as THREE from 'three';
import { META_PAL as M } from '../config/meta';
import { PAL } from '../config/palette';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';

function prism(w: number, h: number, d: number, color: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return paint(g, color, 0.05);
}

/** Five-point star in the XY plane, `depth` thick, centred. */
export function starGeo(r: number, depth: number, color: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.4, bevelSize: r * 0.08, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return paint(g, color, 0.08, 3);
}

function tuft(x: number, z: number, h: number, color: number, head: number): THREE.BufferGeometry[] {
  return [cyl(0.05, 0.07, h, 4, color, x, h / 2, z), cyl(0.09, 0.05, 0.22, 4, head, x, h + 0.08, z)];
}

/** The house, centred on (x, z), door facing -z (the yard). */
export function almanacHouse(x: number, z: number): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  const W = 4.6;
  const D = 3.4;
  const H = 2.5;
  const by = 0.3;
  g.push(pbox(W + 0.6, by, D + 0.6, M.stone, x, by / 2, z, 0, 0.06));
  g.push(pbox(W, H, D, M.wall, x, by + H / 2, z, 0, 0.06));
  // timber frame: corner posts, a belt beam and diagonal braces on the long faces
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) g.push(pbox(0.24, H + 0.05, 0.24, M.timber, x + sx * (W / 2 - 0.02), by + H / 2, z + sz * (D / 2 - 0.02)));
  for (const sz of [-1, 1]) {
    g.push(pbox(W + 0.1, 0.18, 0.12, M.timber, x, by + H - 0.1, z + sz * (D / 2 + 0.04)));
    g.push(pbox(W + 0.1, 0.14, 0.12, M.timber, x, by + 0.1, z + sz * (D / 2 + 0.04)));
  }
  for (const sx of [-1, 1]) {
    g.push(pbox(0.12, 0.18, D + 0.1, M.timber, x + sx * (W / 2 + 0.04), by + H - 0.1, z));
    // windows on the side walls (the camera sees the east one)
    g.push(pbox(0.1, 0.95, 1.2, PAL.trim, x + sx * (W / 2 + 0.05), by + 1.45, z));
    g.push(pbox(0.12, 0.75, 1.0, M.glass, x + sx * (W / 2 + 0.07), by + 1.45, z));
    g.push(pbox(0.14, 0.08, 1.0, M.timber, x + sx * (W / 2 + 0.08), by + 1.45, z));
    g.push(pbox(0.3, 0.1, 1.35, M.timber, x + sx * (W / 2 + 0.12), by + 0.93, z));
  }
  // front: door, porch step, two windows; back: a round window
  const fz = z - D / 2 - 0.05;
  g.push(pbox(1.05, 1.75, 0.1, M.timber, x, by + 0.88, fz));
  g.push(pbox(1.25, 0.12, 0.14, PAL.trim, x, by + 1.8, fz - 0.02));
  g.push(pbox(0.1, 0.1, 0.06, PAL.gold, x + 0.35, by + 0.9, fz - 0.06));
  g.push(pbox(1.6, 0.16, 0.7, M.stone, x, 0.08, fz - 0.35));
  for (const sx of [-1, 1]) {
    g.push(pbox(0.85, 0.8, 0.1, PAL.trim, x + sx * 1.45, by + 1.45, fz));
    g.push(pbox(0.65, 0.6, 0.12, M.glass, x + sx * 1.45, by + 1.45, fz - 0.02));
  }
  const bz = z + D / 2 + 0.05;
  g.push(T(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 12), PAL.trim), x, by + 1.6, bz, Math.PI / 2, 0, 0));
  g.push(T(paint(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 12), M.glass), x, by + 1.6, bz + 0.01, Math.PI / 2, 0, 0));
  // roof: ridge along x, gables east and west, eaves overhang
  const ry = by + H;
  g.push(T(prism(D + 1.0, 1.7, W + 0.9, M.roof), x, ry, z, 0, Math.PI / 2, 0));
  g.push(T(prism(D - 0.4, 1.15, W + 0.95, M.roofDark), x, ry + 0.02, z, 0, Math.PI / 2, 0));
  g.push(pbox(W + 1.0, 0.16, 0.22, M.roofDark, x, ry + 1.68, z, 0, 0.04));
  // chimney
  g.push(pbox(0.5, 1.2, 0.5, M.stone, x + 1.4, ry + 1.0, z + 0.6));
  g.push(pbox(0.62, 0.14, 0.62, PAL.charcoal, x + 1.4, ry + 1.62, z + 0.6));
  // the giant open book on the ridge, turned toward the camera (yaw 45°)
  const book: THREE.BufferGeometry[] = [];
  book.push(pbox(2.2, 0.12, 1.6, M.cover, 0, 0, 0, 0, 0.04));
  for (const s of [-1, 1]) {
    book.push(T(paint(new THREE.BoxGeometry(1.0, 0.1, 1.45), M.page, 0.02), s * 0.52, 0.12, 0, 0, 0, s * -0.16));
    for (let l = 0; l < 4; l++) book.push(T(paint(new THREE.BoxGeometry(0.7, 0.02, 0.06), 0x9aa3b8, 0), s * 0.55, 0.19, -0.45 + l * 0.28, 0, 0, s * -0.16));
  }
  book.push(cyl(0.06, 0.06, 1.6, 6, M.cover, 0, 0.06, 0, Math.PI / 2, 0, 0));
  const bm = merge(book);
  bm.rotateX(-0.55);
  bm.rotateY(Math.PI / 4);
  bm.translate(x - 0.6, ry + 2.15, z - 0.2);
  g.push(bm);
  g.push(pbox(0.14, 0.8, 0.14, M.timber, x - 0.6, ry + 1.6, z - 0.2));
  // planters with the three crops along the east side (seen by the camera)
  const px = x + W / 2 + 0.95;
  g.push(pbox(0.8, 0.45, D + 0.4, M.planter, px, 0.22, z, 0, 0.05));
  g.push(pbox(0.65, 0.06, D + 0.25, PAL.tilled, px, 0.46, z, 0, 0.02));
  const crops: Array<[number, number, number]> = [
    [PAL.wheatRipe, PAL.wheatRipe, 0.55],
    [PAL.canolaYoung, PAL.canolaFlower, 0.6],
    [PAL.cornYoung, PAL.cornCob, 0.9],
  ];
  crops.forEach(([c, h, ht], i) => {
    const cz = z - D / 2 + 0.55 + i * ((D - 1.1) / 2);
    for (let k = 0; k < 3; k++) g.push(...tuft(px - 0.18 + k * 0.18, cz + (k % 2 ? 0.15 : -0.12), ht, c, h).map((t) => T(t, 0, 0.48, 0)));
  });
  // a lamp post by the door
  g.push(cyl(0.06, 0.08, 2.0, 6, PAL.charcoal, x - 1.6, 1.0, fz - 0.9));
  g.push(pbox(0.3, 0.3, 0.3, 0xfff1b8, x - 1.6, 2.1, fz - 0.9, 0, 0.05));
  g.push(pbox(0.4, 0.08, 0.4, PAL.charcoal, x - 1.6, 2.28, fz - 0.9, 0, 0.02));
  return merge(g);
}

/** Reading pad: a lilac disc with a ring and an open-book inlay. Centred at the origin. */
export function readingPad(r: number): THREE.BufferGeometry {
  return merge([
    T(paint(new THREE.CylinderGeometry(r, r * 1.05, 0.12, 28), M.pad, 0), 0, 0.06, 0),
    T(paint(new THREE.TorusGeometry(r * 0.9, 0.07, 4, 28), M.padRing, 0), 0, 0.13, 0, Math.PI / 2, 0, 0),
    T(paint(new THREE.BoxGeometry(0.62, 0.04, 0.86), M.page, 0), -0.34, 0.14, 0, 0, 0, 0.1),
    T(paint(new THREE.BoxGeometry(0.62, 0.04, 0.86), M.page, 0), 0.34, 0.14, 0, 0, 0, -0.1),
    T(paint(new THREE.BoxGeometry(1.46, 0.03, 0.98), M.cover, 0), 0, 0.12, 0),
  ]);
}
