// Pure steering/speed integrator (DESIGN §2.2). No three.js.
import { MOVE } from '../config/vehicles.ts';
import { clamp, wrapAngle } from '../util.ts';

export interface KinState {
  x: number;
  z: number;
  /** Direction (sin h, cos h) in world XZ. */
  heading: number;
  speed: number;
  yawRate: number;
  /** Acceleration of the last step (suspension pitch, exhaust puffs). */
  accel: number;
}

export interface KinParams {
  topSpeed: number;
  turnRadius: number;
  maxYaw: number;
}

export const newKin = (x = 0, z = 0, heading = 0): KinState => ({ x, z, heading, speed: 0, yawRate: 0, accel: 0 });

/** Closest point to (px, pz) on the body segment [back, front] along the heading; writes `out`. */
export function closestOnSpan(s: KinState, span: readonly [number, number], px: number, pz: number, out: { x: number; z: number }): void {
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const t = clamp((px - s.x) * fx + (pz - s.z) * fz, span[0], span[1]);
  out.x = s.x + fx * t;
  out.z = s.z + fz * t;
}

/** Absolute heading steering: turn toward `target` with `throttle` 0..1. Never reverses. */
export function stepKin(s: KinState, p: KinParams, target: number, throttle: number, dt: number): void {
  dt = Math.min(dt, MOVE.dtMax);
  const diff = throttle > 0 ? wrapAngle(target - s.heading) : 0;
  const ad = Math.abs(diff);
  // crawling machines turn tight (radius -> 1.5 m) so they can stop on a pad, not orbit it
  const tight = clamp((s.speed - MOVE.tightBelow) / (MOVE.tightBlend - MOVE.tightBelow), 0, 1);
  const radius = MOVE.tightRadius + (p.turnRadius - MOVE.tightRadius) * tight;
  const turnCap = Math.min(p.maxYaw, Math.max(MOVE.minTurn, s.speed / radius));
  s.yawRate = clamp(diff * 4, -turnCap, turnCap);
  let want: number;
  if (ad > MOVE.swingAngle) {
    // swing round in a tight arc, never a pivot on the spot
    want = Math.min(MOVE.swingMax, p.topSpeed * throttle * MOVE.swingSpeed);
    s.yawRate = diff > 0 ? turnCap : -turnCap;
  } else {
    want = p.topSpeed * throttle * (1 - 0.55 * clamp(ad / (Math.PI / 2), 0, 1));
  }
  // the vehicle can only turn while rolling a little (keeps it from spinning in place)
  if (s.speed < 0.3 && throttle > 0) s.yawRate *= 0.35 + s.speed;
  s.heading = wrapAngle(s.heading + s.yawRate * dt);
  const prev = s.speed;
  if (want > s.speed) s.speed = Math.min(want, s.speed + MOVE.accel * dt);
  else {
    const rate = throttle < 0.05 ? MOVE.release : ad > 0.5 ? MOVE.brake : MOVE.coast;
    s.speed = Math.max(want, s.speed - rate * dt);
  }
  if (s.speed < 0) s.speed = 0;
  s.accel = dt > 0 ? (s.speed - prev) / dt : 0;
  s.x += Math.sin(s.heading) * s.speed * dt;
  s.z += Math.cos(s.heading) * s.speed * dt;
}
