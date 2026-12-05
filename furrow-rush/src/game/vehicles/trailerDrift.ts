// Pure trailer with limited lateral grip: the M1 tractrix (hitch.ts) plus a bit
// of sideways slide, so a fast tipper swings wide and drifts a little on turns.
// The drawbar length is always exact (the axle is re-projected onto it).
import { limitFold, type TrailerState } from './hitch.ts';

export interface DriftTrailer extends TrailerState {
  /** Axle velocity (m/s) of the last step. */
  vx: number;
  vz: number;
  /** Sideways slide speed (m/s) of the last step (dust, wobble). */
  slip: number;
}

export const newDrift = (x = 0, z = 0, heading = 0): DriftTrailer => ({ x, z, heading, vx: 0, vz: 0, slip: 0 });

/**
 * Drag the axle behind the hitch (hx, hz) at `len`. `grip` 0..1: the share of the
 * sideways slide removed per 0.1 s (1 = perfect tractrix, no drift).
 */
export function stepDrift(t: DriftTrailer, hx: number, hz: number, len: number, grip: number, dt: number, tow?: number, maxFold?: number): void {
  if (!(dt > 0)) return;
  const px = t.x;
  const pz = t.z;
  // the axle rolls on with its old velocity; the tyres scrub off the sideways part
  // (all of it at grip 1, which is the pure tractrix)
  const fx = Math.sin(t.heading);
  const fz = Math.cos(t.heading);
  const along = t.vx * fx + t.vz * fz;
  const keep = Math.pow(Math.max(0, 1 - grip), dt * 10);
  const lat = (t.vx * fz - t.vz * fx) * keep;
  let nx = px + (fx * along + fz * lat) * dt;
  let nz = pz + (fz * along - fx * lat) * dt;
  // then the drawbar holds it at exactly `len` from the hitch
  const dx = nx - hx;
  const dz = nz - hz;
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) {
    nx = hx + (dx / d) * len;
    nz = hz + (dz / d) * len;
  } else {
    nx = hx - fx * len;
    nz = hz - fz * len;
  }
  t.x = nx;
  t.z = nz;
  t.heading = Math.atan2(hx - nx, hz - nz);
  if (tow !== undefined && maxFold !== undefined && limitFold(t, hx, hz, len, tow, maxFold)) {
    nx = t.x;
    nz = t.z;
  }
  t.vx = (nx - px) / dt;
  t.vz = (nz - pz) / dt;
  // slide = velocity across the trailer axis
  t.slip = t.vx * Math.cos(t.heading) - t.vz * Math.sin(t.heading);
}

/** Snap straight behind the hitch (spawn, load). */
export function alignDrift(t: DriftTrailer, hx: number, hz: number, heading: number, len: number): void {
  t.heading = heading;
  t.x = hx - Math.sin(heading) * len;
  t.z = hz - Math.cos(heading) * len;
  t.vx = 0;
  t.vz = 0;
  t.slip = 0;
}
