// Pure tractrix for trailed tools and trailers: the axle is dragged behind the
// hitch point at a fixed drawbar length, so it cuts corners like the real thing.
// Given the towing machine's heading, the fold is capped (no jackknife: on a hard
// pivot the tool is dragged round with the machine instead of ending up beside it).
import { wrapAngle } from '../util.ts';

export interface TrailerState {
  x: number;
  z: number;
  heading: number;
}

export function tractrix(t: TrailerState, hx: number, hz: number, len: number, tow?: number, maxFold?: number): void {
  const dx = t.x - hx;
  const dz = t.z - hz;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) {
    t.x = hx - Math.sin(t.heading) * len;
    t.z = hz - Math.cos(t.heading) * len;
    return;
  }
  t.x = hx + (dx / d) * len;
  t.z = hz + (dz / d) * len;
  t.heading = Math.atan2(hx - t.x, hz - t.z);
  if (tow !== undefined && maxFold !== undefined) limitFold(t, hx, hz, len, tow, maxFold);
}

/** Swing the trailer back to at most `maxFold` off the towing heading `tow` (the drawbar length is kept). */
export function limitFold(t: TrailerState, hx: number, hz: number, len: number, tow: number, maxFold: number): boolean {
  const fold = wrapAngle(tow - t.heading);
  if (Math.abs(fold) <= maxFold) return false;
  t.heading = wrapAngle(tow - Math.sign(fold) * maxFold);
  t.x = hx - Math.sin(t.heading) * len;
  t.z = hz - Math.cos(t.heading) * len;
  return true;
}

/**
 * A stiff drawbar: on top of the tractrix, ease the tool's heading toward the towing
 * heading at `rate` (1/s), so a towed tool lines up behind the machine within a
 * metre or two after a turn instead of trailing off for a whole tool length.
 */
export function stiffen(t: TrailerState, hx: number, hz: number, len: number, tow: number, rate: number, dt: number): void {
  const d = wrapAngle(tow - t.heading);
  if (d === 0 || !(dt > 0)) return;
  t.heading = wrapAngle(t.heading + d * (1 - Math.exp(-rate * dt)));
  t.x = hx - Math.sin(t.heading) * len;
  t.z = hz - Math.cos(t.heading) * len;
}

/** Place a trailer straight behind a hitch. */
export function alignTrailer(t: TrailerState, hx: number, hz: number, heading: number, len: number): void {
  t.heading = heading;
  t.x = hx - Math.sin(heading) * len;
  t.z = hz - Math.cos(heading) * len;
}
