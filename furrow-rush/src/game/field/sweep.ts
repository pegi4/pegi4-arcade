// Allocation-free swept-quad rasterizer (DESIGN §8.3). A working line from last
// frame (a0-b0) and this frame (a1-b1) spans a quad; every cell centre inside it is
// visited. Both triangulations are tested so a bow-tie (a sharp turn) still covers.

export interface SweepGeom {
  x0: number;
  z0: number;
  w: number;
  h: number;
  mask: Uint8Array;
}

export interface SweepVisitor {
  /** `inner`: the centre is inside the un-inflated quad (counts as swept for grading). */
  visit(i: number, inner: boolean): void;
}

const Q = new Float64Array(8);
const QI = new Float64Array(8);

function inTri(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  if (area > -1e-6 && area < 1e-6) return false;
  const d1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const d2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
  const d3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
  return area > 0 ? d1 >= 0 && d2 >= 0 && d3 >= 0 : d1 <= 0 && d2 <= 0 && d3 <= 0;
}

/** Quad order: a0, b0, b1, a1. */
function inQuad(q: Float64Array, px: number, pz: number): boolean {
  return (
    inTri(px, pz, q[0], q[1], q[2], q[3], q[4], q[5]) ||
    inTri(px, pz, q[0], q[1], q[4], q[5], q[6], q[7]) ||
    inTri(px, pz, q[0], q[1], q[2], q[3], q[6], q[7]) ||
    inTri(px, pz, q[2], q[3], q[4], q[5], q[6], q[7])
  );
}

function extend(out: Float64Array, o: number, ax: number, az: number, bx: number, bz: number, e: number): void {
  const dx = bx - ax;
  const dz = bz - az;
  const l = Math.hypot(dx, dz) || 1;
  const ux = (dx / l) * e;
  const uz = (dz / l) * e;
  out[o] = ax - ux;
  out[o + 1] = az - uz;
  out[o + 2] = bx + ux;
  out[o + 3] = bz + uz;
}

export function sweepQuad(
  g: SweepGeom,
  a0x: number, a0z: number, b0x: number, b0z: number,
  a1x: number, a1z: number, b1x: number, b1z: number,
  inflate: number,
  v: SweepVisitor,
): number {
  QI[0] = a0x; QI[1] = a0z; QI[2] = b0x; QI[3] = b0z;
  QI[4] = b1x; QI[5] = b1z; QI[6] = a1x; QI[7] = a1z;
  extend(Q, 0, a0x, a0z, b0x, b0z, inflate);
  // second line is stored b1, a1
  extend(Q, 4, a1x, a1z, b1x, b1z, inflate);
  const t0 = Q[4], t1 = Q[5];
  Q[4] = Q[6]; Q[5] = Q[7]; Q[6] = t0; Q[7] = t1;
  let mnx = Q[0], mxx = Q[0], mnz = Q[1], mxz = Q[1];
  for (let k = 2; k < 8; k += 2) {
    if (Q[k] < mnx) mnx = Q[k];
    if (Q[k] > mxx) mxx = Q[k];
    if (Q[k + 1] < mnz) mnz = Q[k + 1];
    if (Q[k + 1] > mxz) mxz = Q[k + 1];
  }
  const cx0 = Math.max(0, Math.floor(mnx - g.x0 - 0.5));
  const cx1 = Math.min(g.w - 1, Math.ceil(mxx - g.x0 - 0.5));
  const cz0 = Math.max(0, Math.floor(mnz - g.z0 - 0.5));
  const cz1 = Math.min(g.h - 1, Math.ceil(mxz - g.z0 - 0.5));
  let hits = 0;
  for (let cz = cz0; cz <= cz1; cz++) {
    const pz = g.z0 + cz + 0.5;
    for (let cx = cx0; cx <= cx1; cx++) {
      const i = cz * g.w + cx;
      if (!g.mask[i]) continue;
      const px = g.x0 + cx + 0.5;
      if (!inQuad(Q, px, pz)) continue;
      hits++;
      v.visit(i, inQuad(QI, px, pz));
    }
  }
  return hits;
}
