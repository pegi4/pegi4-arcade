// Machine vs machine (any pairing: tractor, combine, truck). The driven machine
// nudges the parked one aside and slides round it; if the parked one is pinned
// (a wall, a rack) the driver slips through it after a moment instead of jamming.
// Pure: no three.js.
import { ASSIST, COLLIDE } from '../config/vehicles.ts';
import type { KinState } from './kinematics.ts';

export interface Body {
  kin: KinState;
  /** Collider circle centres along the heading (m) and their radius. */
  offs: readonly number[];
  r: number;
}

/** Per parked machine: seconds the driver has been stuck shoving it, and whether it now lets the driver through. */
export interface Jam {
  jamT: number;
  ghost: boolean;
}

export const newJam = (): Jam => ({ jamT: 0, ghost: false });

export function bodiesOverlap(a: Body, b: Body): boolean {
  const ka = a.kin;
  const kb = b.kin;
  const min = a.r + b.r;
  for (const oa of a.offs) {
    for (const ob of b.offs) {
      const dx = kb.x + Math.sin(kb.heading) * ob - ka.x - Math.sin(ka.heading) * oa;
      const dz = kb.z + Math.cos(kb.heading) * ob - ka.z - Math.cos(ka.heading) * oa;
      if (dx * dx + dz * dz < min * min) return true;
    }
  }
  return false;
}

/**
 * Driver `a` against parked `b`. `settle` pushes the parked machine back out of the
 * world's colliders after it was shoved; `pushing` is the stick held. Returns the
 * closing speed of the hardest contact (0 when they did not touch).
 */
export function shoveParked(a: Body, b: Body, jam: Jam, pushing: boolean, dt: number, settle: () => void): number {
  const ka = a.kin;
  const kb = b.kin;
  // cheap reject: bodies are under ~9 m long
  const far = Math.max(10, a.offs.length * 4 + b.offs.length * 4);
  if ((ka.x - kb.x) ** 2 + (ka.z - kb.z) ** 2 > far * far) {
    jam.jamT = 0;
    jam.ghost = false;
    return 0;
  }
  if (jam.ghost) {
    if (!bodiesOverlap(a, b)) jam.ghost = false;
    return 0;
  }
  const sa = Math.sin(ka.heading);
  const ca = Math.cos(ka.heading);
  const sb = Math.sin(kb.heading);
  const cb = Math.cos(kb.heading);
  const min = a.r + b.r;
  let hitSpeed = 0;
  /** Overlap left after the shove: the parked machine is pinned (by a wall, a rack). */
  let pinned = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const oa of a.offs) {
      for (const ob of b.offs) {
        const ax = ka.x + sa * oa;
        const az = ka.z + ca * oa;
        const dx = kb.x + sb * ob - ax;
        const dz = kb.z + cb * ob - az;
        const d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const nx = dx / d;
        const nz = dz / d;
        const push = min - d;
        if (pass === 1 && push > 0.02) pinned = true;
        // the first pass shoves the parked machine aside (biased sideways off the
        // driver's path, so it is nudged out of the way, not bulldozed ahead); what it
        // cannot take (walls) moves the driver round it
        const share = pass === 0 ? COLLIDE.shove : 0;
        const lat = (kb.x - ka.x) * ca - (kb.z - ka.z) * sa >= 0 ? 1 : -1;
        let px = nx + ca * lat * 0.8;
        let pz = nz - sa * lat * 0.8;
        const pl = Math.hypot(px, pz) || 1;
        px /= pl;
        pz /= pl;
        kb.x += px * push * share;
        kb.z += pz * push * share;
        ka.x -= nx * push * (1 - share);
        ka.z -= nz * push * (1 - share);
        const vn = (sa * nx + ca * nz) * ka.speed;
        if (vn > hitSpeed) hitSpeed = vn;
      }
    }
    if (pass === 0) settle();
  }
  jam.jamT = pinned && pushing ? jam.jamT + dt : Math.max(0, jam.jamT - dt);
  if (jam.jamT > ASSIST.jamSecs) {
    jam.ghost = true;
    jam.jamT = 0;
  }
  return hitSpeed;
}

/**
 * Speed left after the colliders had their say: only the share of this frame's move
 * that really happened (Back Stack: pinned head-on, or in a corner, you just stand
 * there; sliding along a wall keeps the along-wall part). `want` is the speed the
 * stick asks for (0 when released), so a glancing slide does not decay frame by frame.
 */
export function blockedSpeed(speed: number, want: number, moved: number, dt: number): number {
  const tried = speed * dt;
  if (!(dt > 0) || tried < 1e-4) return speed;
  const frac = Math.min(1, moved / tried);
  return Math.min(speed, (want > 0 ? want : speed) * frac);
}
