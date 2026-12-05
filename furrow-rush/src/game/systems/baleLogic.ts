// Pure bale logic (no three.js, so tools/sim tests the same code the game runs):
// the `bale` cell op and its chamber, the stack wobble spring, the rack rules and
// the save slice sanitizer.
import { BALES, SWAY, tipAccel } from '../config/bales.ts';
import type { CellOp } from '../field/ops.ts';
import type { Field } from '../field/Field.ts';
import { clampNum, isObj } from '../save/sanitize.ts';
import { FLAG, STAGE, type FieldId } from '../state.ts';
import { wrapAngle } from '../util.ts';

/** Straw the combine left on this field (stubble cells still carrying the swath flag). */
export function swathLeft(f: Field): number {
  let n = 0;
  const st = f.stage;
  const fl = f.flags;
  for (let i = 0; i < f.n; i++) if (st[i] === STAGE.STUBBLE && (fl[i] & FLAG.SWATH) !== 0 && f.mask[i]) n++;
  return n;
}

/** Baler chamber: swath cells in, bales out. */
export interface Chamber {
  /** Cells packed toward the next bale (0..cellsPerBale-1). */
  cells: number;
  /** Finished bales waiting for the door. */
  ready: number;
  /** Field the last cell came from. */
  field: FieldId | null;
}

export const newChamber = (): Chamber => ({ cells: 0, ready: 0, field: null });

/** Feed `n` cells; returns the bales finished. */
export function feed(ch: Chamber, n: number): number {
  ch.cells += n;
  let out = 0;
  while (ch.cells >= BALES.cellsPerBale) {
    ch.cells -= BALES.cellsPerBale;
    ch.ready++;
    out++;
  }
  return out;
}

/** The `bale` op: eats the swath on stubble cells into the chamber. */
export function createBaleOp(ch: Chamber, doneColor: number): CellOp {
  return {
    id: 'bale',
    accepts: (f, i) => f.owned && f.mask[i] === 1 && f.stage[i] === STAGE.STUBBLE && (f.flags[i] & FLAG.SWATH) !== 0,
    apply(f, i) {
      f.setFlag(i, FLAG.SWATH, false);
      f.track[i] = 0;
      ch.field = f.id;
      feed(ch, 1);
      return 0;
    },
    remaining: swathLeft,
    done: { title: 'FIELD BALED', color: doneColor },
  };
}

/**
 * Stack wobble. `w` is normalised: |w| >= 1 tips the top bales. It is a damped
 * spring pulled toward a_lat / a_tip(n), so taller stacks lean further, swing
 * slower and spill in turns a short stack takes with ease.
 */
export class Sway {
  w = 0;
  v = 0;
  /** Seconds until another spill may happen. */
  gap = 0;
  /** The lateral acceleration the stack feels, smoothed (a quick bend is a nudge, not a shove). */
  a = 0;
  /** Seconds the wobble has been past the warning (the stack only tips after `SWAY.tipLead`). */
  warnT = 0;

  /** Step with the rig's lateral acceleration (m/s², + = toward its right). Returns bales to spill (0 most frames). */
  step(dt: number, aLat: number, n: number): number {
    const a = tipAccel(n);
    this.a += (aLat - this.a) * (1 - Math.exp(-Math.min(dt, 0.1) / SWAY.feel));
    const target = Number.isFinite(a) ? this.a / a : (this.a / tipAccel(SWAY.minTip)) * 0.6;
    const f = SWAY.freq / Math.sqrt(1 + n / 16);
    const om = 2 * Math.PI * f;
    // semi-implicit Euler in small steps (stable for any frame dt)
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      const acc = -om * om * (this.w - target) - 2 * SWAY.zeta * om * this.v;
      this.v += acc * h;
      this.w += this.v * h;
      left -= h;
    }
    this.gap = Math.max(0, this.gap - dt);
    this.warnT = Math.abs(this.w) > SWAY.warn ? this.warnT + dt : 0;
    // the WOBBLE warning always shows for a moment first: time to ease off the stick
    if (n < SWAY.minTip || this.gap > 0 || Math.abs(this.w) < 1 || this.warnT < SWAY.tipLead) return 0;
    // a spill: the further past the edge, the more bales go
    const k = Math.min(4, 1 + Math.floor((Math.abs(this.w) - 1) * 6));
    this.w -= Math.sign(this.w) * SWAY.spillRelief;
    this.v *= 0.4;
    this.gap = SWAY.spillGap;
    return k;
  }

  /** A knock (collision) kicks the stack sideways. */
  kick(dv: number, n: number): void {
    const a = tipAccel(Math.max(n, SWAY.minTip));
    this.v += (dv * 14) / a;
  }

  reset(): void {
    this.w = 0;
    this.v = 0;
    this.gap = 0;
    this.a = 0;
    this.warnT = 0;
  }
}

/**
 * Motion of the trailer the stack rides on, from its pose each frame: velocity,
 * the lateral acceleration the stack feels (+ = pushed toward the trailer's right,
 * i.e. the outside of a left turn) and the fore/aft acceleration.
 */
export class RigMotion {
  aLat = 0;
  aLong = 0;
  vx = 0;
  vz = 0;
  private px = 0;
  private pz = 0;
  private ph = 0;
  private pv = 0;
  private yaw = 0;
  private has = false;

  step(dt: number, x: number, z: number, heading: number): void {
    if (this.has && dt > 0) {
      const dx = x - this.px;
      const dz = z - this.pz;
      // a jump (hitch alignment, load) is not motion
      if (dx * dx + dz * dz <= 9) {
        this.vx = dx / dt;
        this.vz = dz / dt;
        const v = Math.hypot(dx, dz) / dt;
        const yr = wrapAngle(heading - this.ph) / dt;
        this.yaw += (yr - this.yaw) * (1 - Math.exp(-18 * dt));
        this.aLat = Math.max(-SWAY.maxLat, Math.min(SWAY.maxLat, -v * this.yaw));
        this.aLong = (v - this.pv) / dt;
        this.pv = v;
      }
    }
    this.px = x;
    this.pz = z;
    this.ph = heading;
    this.has = true;
  }

  reset(): void {
    this.has = false;
    this.aLat = this.aLong = this.yaw = 0;
  }
}

/** Save slice of the bales system. */
export interface BalesSlice {
  /** Bales on the trailer. */
  stack: number;
  /** Chamber cells toward the next bale. */
  chamber: number;
  /** Loose bales in the world: flat [x, z, yaw, ...]. */
  loose: number[];
  /** $ value of each loose bale (same order as `loose`); missing (older saves): BALES.price. */
  looseVal: number[];
  /** $ value of the whole stack on the trailer; missing (older saves): stack x BALES.price. */
  stackValue: number;
  /** Trailer capacity upgrade level. */
  trailerLv: number;
  /** Lifetime bales made / sold, and straw money earned. */
  made: number;
  sold: number;
  earned: number;
  /** Fields whose straw the player skipped this cycle. */
  skip: string[];
  /** Tutorial hint bits seen (HINT). */
  hints: number;
}

export const defBales = (): BalesSlice => ({ stack: 0, chamber: 0, loose: [], looseVal: [], stackValue: 0, trailerLv: 0, made: 0, sold: 0, earned: 0, skip: [], hints: 0 });

const FIELD_IDS = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8']);

export function sanitizeBales(raw: unknown, mapHalf: number): BalesSlice {
  const o = isObj(raw) ? raw : {};
  const loose: number[] = [];
  const looseVal: number[] = [];
  const vals: unknown[] = Array.isArray(o.looseVal) ? o.looseVal : [];
  if (Array.isArray(o.loose)) {
    const n = Math.min(BALES.maxLoose, Math.floor(o.loose.length / 3));
    for (let k = 0; k < n; k++) {
      const x = o.loose[k * 3];
      const z = o.loose[k * 3 + 1];
      const y = o.loose[k * 3 + 2];
      if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) continue;
      loose.push(clampNum(x, -mapHalf + 1, mapHalf - 1, false, 0), clampNum(z, -mapHalf + 1, mapHalf - 1, false, 0), clampNum(y, -10, 10, false, 0));
      looseVal.push(clampNum(vals[k], 0, 1e6, false, BALES.price));
    }
  }
  const stack = clampNum(o.stack, 0, 64, true, 0);
  const skip: string[] = [];
  if (Array.isArray(o.skip)) for (const s of o.skip) if (typeof s === 'string' && FIELD_IDS.has(s) && !skip.includes(s)) skip.push(s);
  return {
    stack,
    chamber: clampNum(o.chamber, 0, BALES.cellsPerBale - 1, true, 0),
    loose,
    looseVal,
    stackValue: clampNum(o.stackValue, 0, 64 * 1e6, false, stack * BALES.price),
    trailerLv: clampNum(o.trailerLv, 0, 7, true, 0),
    made: clampNum(o.made, 0, 1e12, true, 0),
    sold: clampNum(o.sold, 0, 1e12, true, 0),
    earned: clampNum(o.earned, 0, 1e15, false, 0),
    skip,
    hints: clampNum(o.hints, 0, 1 << 20, true, 0),
  };
}

/** Rack rule: the baler goes on a fully harvested field that still has straw for a bale and was never tilled. */
export function balerWants(f: Field, swath: number, skipped: boolean): boolean {
  return f.owned && !skipped && f.counts[STAGE.SOWN] === 0 && f.counts[STAGE.TILLED] === 0 && swath >= BALES.cellsPerBale;
}
