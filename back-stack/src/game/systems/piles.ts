// Item piles at buildings. A pile is a box of slots at most about two units tall:
// the first items are drawn one by one, after that every drawn item stands for
// more and more of them, so a full building shows a full box and never a tower
// that hides the pads behind it. The exact count is on the pad.
import * as THREE from 'three';

export interface Pile {
  x: number;
  z: number;
  /** Slots along x and z, and how far apart. */
  cols: number;
  rows: number;
  dx: number;
  dz: number;
  /** Height of the lowest slot, of a layer, and how many layers. */
  y: number;
  dy: number;
  layers: number;
  /** Every other layer is shifted this much along x. */
  stagger?: number;
}

/** Items a pile draws at most. */
export const pileMax = (p: Pile) => p.cols * p.rows * p.layers;

/** Share of the slots that show single items. */
const SINGLE = 0.6;

/** How many of `n` items are drawn when the building holds `cap`. */
export function pileShown(p: Pile, n: number, cap: number): number {
  const max = pileMax(p);
  if (n <= 0) return 0;
  if (cap <= max) return Math.min(n, max);
  const one = Math.floor(max * SINGLE);
  if (n <= one) return n;
  return Math.min(max, one + Math.ceil(((n - one) * (max - one)) / (cap - one)));
}

/** World position of drawn item `i`. */
export function pileSlot(p: Pile, i: number, out: THREE.Vector3): THREE.Vector3 {
  const per = p.cols * p.rows;
  const layer = Math.min(p.layers - 1, Math.floor(i / per));
  const k = i % per;
  const c = k % p.cols;
  const r = Math.floor(k / p.cols);
  return out.set(p.x + (c - (p.cols - 1) / 2) * p.dx + (layer % 2 ? (p.stagger ?? 0) : 0), p.y + layer * p.dy, p.z + (r - (p.rows - 1) / 2) * p.dz);
}

/** Where item number `i` (counted from 0) of a building lands. */
export function pileTop(p: Pile, i: number, cap: number, out: THREE.Vector3): THREE.Vector3 {
  return pileSlot(p, Math.max(0, pileShown(p, i + 1, cap) - 1), out);
}
