// Fishers: helpers of the Coral Lagoon. They catch fish and open oysters, then
// carry the catch to the market themselves. The lagoon's water can't be crossed,
// so every helper's route is bent around it here.
import { ITEM_VALUE, type CarryType } from '../config';
import { BUILDINGS } from '../world/layout';
import { nodeItem, type ResNode } from './nodes';

const L = BUILDINGS.lagoon;
/** Helpers walk around the water on this circle, outside the oysters on the shore. */
const RING = L.r + 2.4;
/** A leg that gets closer to the middle than this is bent around. */
const CLEAR = L.r + 0.4;
/** Largest step along the ring (radians); short enough to stay clear of the shore. */
const STEP = 0.7;

export const CATCH: readonly CarryType[] = ['pearl', 'fish'];

export interface Waypoint {
  x: number;
  z: number;
}

export function isCatch(n: ResNode): boolean {
  return n.kind === 'clam' || n.kind === 'fishspot';
}

/** Distance score: a catch worth more may be a little further away. */
export function catchScore(n: ResNode, x: number, z: number): number {
  const worth = ITEM_VALUE[nodeItem(n.kind)] * n.yields;
  return Math.hypot(n.x - x, n.z - z) - Math.min(6, worth / 25);
}

/** Where to stand for a catch: always on dry land. */
export function catchSpot(n: ResNode, fromX: number, fromZ: number): Waypoint {
  let x: number;
  let z: number;
  if (n.kind === 'fishspot') {
    x = n.x;
    z = n.z;
  } else {
    const a = Math.atan2(fromZ - n.z, fromX - n.x);
    x = n.x + Math.cos(a) * (n.radius + 0.6);
    z = n.z + Math.sin(a) * (n.radius + 0.6);
  }
  const d = Math.hypot(x - L.x, z - L.z) || 1;
  const min = L.r + 0.75;
  if (d >= min) return { x, z };
  return { x: L.x + ((x - L.x) / d) * min, z: L.z + ((z - L.z) / d) * min };
}

/** Closest distance of the segment a-b to the middle of the lagoon. */
function clearance(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((L.x - ax) * dx + (L.z - az) * dz) / l2));
  return Math.hypot(ax + dx * t - L.x, az + dz * t - L.z);
}

/** Bends every leg of a route (starting at sx,sz) that would cross the water. */
export function aroundLagoon(sx: number, sz: number, path: Waypoint[]): Waypoint[] {
  const out: Waypoint[] = [];
  let x = sx;
  let z = sz;
  for (const p of path) {
    if (clearance(x, z, p.x, p.z) < CLEAR) {
      const a0 = Math.atan2(z - L.z, x - L.x);
      const turn = Math.atan2(p.z - L.z, p.x - L.x) - a0;
      // the shorter way round
      const da = Math.atan2(Math.sin(turn), Math.cos(turn));
      // next to its own spot on the shore: no need to walk out and back
      if (Math.abs(da) > 0.25) {
        const n = Math.max(1, Math.ceil(Math.abs(da) / STEP));
        for (let i = 0; i <= n; i++) {
          const a = a0 + (da * i) / n;
          out.push({ x: L.x + Math.cos(a) * RING, z: L.z + Math.sin(a) * RING });
        }
      }
    }
    out.push(p);
    x = p.x;
    z = p.z;
  }
  return out;
}
