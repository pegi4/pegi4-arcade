// Pure steering/speed integrator (DESIGN §2.2). No three.js.
// Back Stack feel: the stick is a world direction; the heading chases it fast
// (exponential approach, capped by a high angular speed) at any speed, even from
// standstill, and the speed eases toward topSpeed x |stick|. No turn radius, no
// minimum speed to turn, nothing ever takes the wheel away.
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
  /** Heading approach rate (1/s): the remaining error shrinks by e^-turn per second. */
  turn: number;
  /** Max angular speed (rad/s). */
  maxYaw: number;
  /** Turn pivot, metres along the heading from the vehicle origin (the body centre). */
  pivot: number;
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

const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Absolute heading steering: turn toward `target` with `throttle` 0..1. Never reverses. */
export function stepKin(s: KinState, p: KinParams, target: number, throttle: number, dt: number): void {
  dt = Math.min(dt, MOVE.dtMax);
  if (!(dt > 0)) return;
  const steering = throttle > MOVE.steerFrom;
  let diff = steering ? wrapAngle(target - s.heading) : 0;
  // a near-exact reversal keeps turning the way it already turns (no dithering at 180°)
  if (Math.abs(diff) > MOVE.flipHold && Math.abs(s.yawRate) > 0.5 && Math.sign(diff) !== Math.sign(s.yawRate)) diff += Math.sign(s.yawRate) * Math.PI * 2;
  const ad = Math.abs(diff);
  // near standstill the machine pivots on the spot first (Back Stack: you go where the
  // thumb points at once); `low` fades that out between pivotFrom and pivotTo m/s
  const low = 1 - smooth(MOVE.pivotFrom, MOVE.pivotTo, s.speed);
  // a reversal also swings round faster (it is braking hard: Back Stack turns on the spot)
  const flip = steering ? smooth(MOVE.flipFrom, MOVE.flipTo, ad) : 0;
  const maxYaw = Math.max(p.maxYaw, Math.min(MOVE.pivotYaw, Math.max(p.maxYaw * (1 + MOVE.flipYaw * flip), p.maxYaw + (MOVE.pivotYaw - p.maxYaw) * low)));
  // exponential approach (Back Stack's angleLerp with damp(turn)), capped at maxYaw
  const ease = 1 - Math.exp(-p.turn * dt);
  const dh = clamp(diff * ease, -maxYaw * dt, maxYaw * dt);
  const ph = s.heading;
  s.heading = wrapAngle(s.heading + dh);
  s.yawRate = dh / dt;
  // turn about the pivot (body centre), not the origin: no tail swing
  if (p.pivot !== 0 && dh !== 0) {
    const cx = s.x + Math.sin(ph) * p.pivot;
    const cz = s.z + Math.cos(ph) * p.pivot;
    s.x = cx - Math.sin(s.heading) * p.pivot;
    s.z = cz - Math.cos(s.heading) * p.pivot;
  }
  // speed eases toward the stick; a hard turn takes some off so it stays tight, a
  // near-reversal more; slow, it asks only for the share of speed that already points
  // the right way (cos of the error), so a restart never bulges off along the old heading
  let want = 0;
  if (steering) {
    const cut = MOVE.turnSlow * smooth(MOVE.slowFrom, MOVE.slowTo, ad) + MOVE.flipSlow * flip;
    want = p.topSpeed * throttle * (1 - cut) * (1 - low * (1 - Math.max(0, Math.cos(ad))));
  }
  const prev = s.speed;
  if (want >= s.speed) s.speed += (want - s.speed) * (1 - Math.exp(-MOVE.accel * dt));
  else {
    // a reversal brakes as hard as letting go, so the U-turn stays tight
    const rate = steering ? MOVE.slow + (MOVE.release - MOVE.slow) * flip : MOVE.release;
    // exponential plus a small linear term so it really reaches zero
    s.speed = Math.max(want, s.speed + (want - s.speed) * (1 - Math.exp(-rate * dt)) - MOVE.stopLinear * dt);
  }
  if (s.speed < 0) s.speed = 0;
  s.accel = (s.speed - prev) / dt;
  s.x += Math.sin(s.heading) * s.speed * dt;
  s.z += Math.cos(s.heading) * s.speed * dt;
}

/** Largest yaw rate stepKin may use for these params (the slow pivot may beat `maxYaw`). */
export const yawCap = (p: KinParams): number => Math.max(p.maxYaw, MOVE.pivotYaw);

/** KinParams for a machine's move config at a given top speed. */
export function kinParams(m: { turn: number; maxYaw: number; pivot: number }, topSpeed: number): KinParams {
  return { topSpeed, turn: m.turn, maxYaw: m.maxYaw, pivot: m.pivot };
}
