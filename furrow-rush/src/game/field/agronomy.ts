// Agronomy logic (pure: no three.js, so tools/sim tests the same code the game runs):
// weed sets per field, weed onset + spreading, the spray and spread cell ops, the
// per-cell yield modifier (weeds, fertilizer, rotation) and crop-rotation records.
import { ROTATION, SPREADER, WEEDS } from '../config/agronomy.ts';
import { clampNum, isObj } from '../save/sanitize.ts';
import { FLAG, STAGE, type CropId } from '../state.ts';
import { hash3 } from '../util.ts';
import type { Field } from './Field.ts';
import type { CellOp, OpCtx } from './ops.ts';

/** Flags this module owns on a cell; all three end with the harvest of that cell. */
export const AG_FLAGS = FLAG.WEEDY | FLAG.SPRAYED | FLAG.FERT;

/**
 * Weedy cells of one field as a packed list (swap-remove), so spreading picks a random
 * weed in O(1) and the instanced weed mesh can mirror the list slot for slot.
 */
export class WeedSet {
  readonly list: Int32Array;
  /** Cell -> slot in `list`, or -1. */
  readonly slot: Int32Array;
  /** Cell -> time the weed sprouted (pop-in animation). */
  readonly born: Float32Array;
  n = 0;
  /** Slots changed since the renderer last synced (inclusive range). */
  dirtyMin = 1 << 30;
  dirtyMax = -1;

  constructor(cells: number) {
    this.list = new Int32Array(cells);
    this.slot = new Int32Array(cells).fill(-1);
    this.born = new Float32Array(cells);
  }

  has(i: number): boolean {
    return this.slot[i] >= 0;
  }

  private dirty(k: number): void {
    if (k < this.dirtyMin) this.dirtyMin = k;
    if (k > this.dirtyMax) this.dirtyMax = k;
  }

  add(i: number, time: number): void {
    if (this.slot[i] >= 0) return;
    const k = this.n++;
    this.list[k] = i;
    this.slot[i] = k;
    this.born[i] = time;
    this.dirty(k);
  }

  remove(i: number): void {
    const k = this.slot[i];
    if (k < 0) return;
    const last = --this.n;
    if (k !== last) {
      const j = this.list[last];
      this.list[k] = j;
      this.slot[j] = k;
    }
    this.slot[i] = -1;
    this.dirty(k);
    this.dirty(last);
  }

  clear(): void {
    for (let k = 0; k < this.n; k++) this.slot[this.list[k]] = -1;
    this.dirty(0);
    this.dirty(Math.max(0, this.n - 1));
    this.n = 0;
  }
}

/** Crop history of one field: the crop of the current (or last) cycle and its streak. */
export interface RotRec {
  /** Crop of cycle `cy` (null: nothing tracked yet). */
  c: CropId | null;
  /** Cycles in a row sown with `c`. */
  n: number;
  /** Field cycle the record describes (-1: adopt the field as it is). */
  cy: number;
  /** Yield modifier of that cycle: +bonus, tired, or 0. */
  r: number;
}

export interface AgroSlice {
  sprayer: boolean;
  spreader: boolean;
  /** One-time hint bits (AG_HINT). */
  seen: number;
  /** Lifetime stats for the hint card and achievements. */
  weedsCleared: number;
  rot: Record<string, RotRec>;
}

export const newRot = (): RotRec => ({ c: null, n: 0, cy: -1, r: 0 });

export const defSlice = (): AgroSlice => ({ sprayer: false, spreader: false, seen: 0, weedsCleared: 0, rot: {} });

/** Untrusted JSON -> a valid slice (unknown field ids dropped, numbers clamped). */
export function sanitizeSlice(raw: unknown, fieldIds: readonly string[]): AgroSlice {
  const o = isObj(raw) ? raw : {};
  const out = defSlice();
  out.sprayer = o.sprayer === true;
  out.spreader = o.spreader === true;
  out.seen = clampNum(o.seen, 0, 0x7fffffff, true, 0);
  out.weedsCleared = clampNum(o.weedsCleared, 0, 1e12, true, 0);
  const rot = isObj(o.rot) ? o.rot : {};
  for (const id of fieldIds) {
    const r = rot[id];
    if (!isObj(r)) continue;
    const c = typeof r.c === 'string' && r.c.length > 0 && r.c.length <= 24 ? r.c : null;
    out.rot[id] = {
      c,
      n: c ? clampNum(r.n, 0, 1e6, true, 1) : 0,
      cy: clampNum(r.cy, -1, 1e9, true, -1),
      r: c ? clampNum(r.r, ROTATION.tired, ROTATION.bonus, false, 0) : 0,
    };
  }
  return out;
}

/** 2-octave value noise in [0, 1) on a lattice hashed with `seed`. */
export function valueNoise(x: number, z: number, seed: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < 2; o++) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash3(ix, iz, seed + o * 101);
    const b = hash3(ix + 1, iz, seed + o * 101);
    const c = hash3(ix, iz + 1, seed + o * 101);
    const d = hash3(ix + 1, iz + 1, seed + o * 101);
    sum += amp * (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz);
    norm += amp;
    amp *= 0.45;
    x = x * 2.1 + 17.3;
    z = z * 2.1 + 5.7;
  }
  return sum / norm;
}

/** Can a weed grow here? A sown, unsprayed, weed-free cell. */
export function weedable(f: Field, i: number): boolean {
  return f.mask[i] === 1 && f.stage[i] === STAGE.SOWN && (f.flags[i] & (FLAG.SPRAYED | FLAG.WEEDY)) === 0;
}

/** Can the spreader fertilize here? Tilled ground or a crop that is not ripe yet. */
export function fertable(f: Field, i: number): boolean {
  if (f.mask[i] !== 1 || f.flags[i] & FLAG.FERT) return false;
  const s = f.stage[i];
  return s === STAGE.TILLED || (s === STAGE.SOWN && f.growth(i) < 1);
}

/** Can the sprayer work here? Any standing crop not sprayed this cycle. */
export function sprayable(f: Field, i: number): boolean {
  return f.mask[i] === 1 && f.stage[i] === STAGE.SOWN && (f.flags[i] & FLAG.SPRAYED) === 0;
}

const HIST = new Int32Array(64);
/** The 8 neighbours of a cell. */
const NB_X = [-1, 0, 1, -1, 1, -1, 0, 1];
const NB_Z = [-1, -1, -1, 0, 0, 1, 1, 1];
let noiseBuf = new Float32Array(0);

/** Harvest-time numbers the yield modifier adds up (the system turns them into floats). */
export interface YieldStats {
  /** Units lost to weeds, gained from fertilizer, gained or lost to rotation. */
  weedLoss: number;
  fertGain: number;
  rotGain: number;
  tiredLoss: number;
}

/** Wrapped harvest op -> the op it wraps. */
const WRAPPED = new WeakMap<CellOp, CellOp>();

/**
 * Everything agronomy keeps per field, plus the ops and the yield modifier. The game
 * system owns one; tools/sim builds its own around plain Field objects.
 */
export class Agronomy {
  readonly fields: Field[];
  readonly weeds: WeedSet[];
  readonly rot: RotRec[];
  /** FERT / SPRAYED cells per field (exact: ops, harvest and recount keep them). */
  readonly fertN: Int32Array;
  readonly sprayN: Int32Array;
  readonly stats: YieldStats = { weedLoss: 0, fertGain: 0, rotGain: 0, tiredLoss: 0 };
  /** Clock for weed birth stamps (seconds, set by the owner). */
  time = 0;
  /** Rotation mods apply (farm level gate). */
  rotationOn = false;
  /** The spreader may fertilize one more cell (money check). */
  canFert: () => boolean = () => true;
  /** A weed was sprayed away at cell i of field f (wilt fx). */
  onWeedCleared: (f: Field, i: number) => void = () => {};
  /** This frame's op tallies (read and reset by the owner). */
  sprayed = 0;
  cleared = 0;
  spread = 0;

  readonly sprayOp: CellOp;
  readonly spreadOp: CellOp;

  constructor(fields: Field[]) {
    this.fields = fields;
    this.weeds = fields.map((f) => new WeedSet(f.n));
    this.rot = fields.map(() => newRot());
    this.fertN = new Int32Array(fields.length);
    this.sprayN = new Int32Array(fields.length);
    this.sprayOp = {
      id: 'spray',
      doneText: 'FIELD SPRAYED',
      accepts: (f, i) => f.owned && sprayable(f, i),
      apply: (f, i) => {
        if (f.flags[i] & FLAG.WEEDY) {
          this.clearWeed(f, i);
          this.cleared++;
          this.onWeedCleared(f, i);
        }
        f.setFlag(i, FLAG.SPRAYED, true);
        this.sprayN[f.index]++;
        this.sprayed++;
        return 0;
      },
      remaining(f) {
        let n = 0;
        for (let i = 0; i < f.n; i++) if (sprayable(f, i)) n++;
        return n;
      },
    };
    this.spreadOp = {
      id: 'spread',
      doneText: 'FIELD FERTILIZED',
      // fertilizer is bought, not paid for: no work pay
      pay: 0,
      accepts: (f, i) => f.owned && fertable(f, i) && this.canFert(),
      apply: (f, i) => {
        f.setFlag(i, FLAG.FERT, true);
        this.fertN[f.index]++;
        this.spread++;
        return 0;
      },
      remaining(f) {
        let n = 0;
        for (let i = 0; i < f.n; i++) if (fertable(f, i)) n++;
        return n;
      },
    };
  }

  /** Per-cell yield factor (registered with ctx.fields.addYieldMod); also tallies stats. */
  yieldMod = (f: Field, i: number): number => {
    const fl = f.flags[i];
    const base = f.cropDef.yield;
    let m = 1;
    if (fl & FLAG.WEEDY) {
      m *= WEEDS.yield;
      this.stats.weedLoss += base * (1 - WEEDS.yield);
    }
    if (fl & FLAG.FERT) {
      m *= SPREADER.yield;
      this.stats.fertGain += base * (SPREADER.yield - 1) * (fl & FLAG.WEEDY ? WEEDS.yield : 1);
    }
    const r = this.rotMod(f);
    if (r > 0) {
      this.stats.rotGain += base * m * r;
      m *= 1 + r;
    } else if (r < 0 && !(fl & FLAG.FERT)) {
      this.stats.tiredLoss += base * m * -r;
      m *= 1 + r;
    }
    return m;
  };

  /** Rotation modifier of the field's current cycle (0 when off or not tracked). */
  rotMod(f: Field): number {
    if (!this.rotationOn || !f.crop) return 0;
    const rec = this.rot[f.index];
    return rec.cy === f.cycle && rec.c === f.crop ? rec.r : 0;
  }

  /**
   * Call when a field's crop is locked for a new cycle (first cell sown). Returns the
   * rotation modifier of that cycle, or null when nothing changed.
   */
  onSow(f: Field): number | null {
    const rec = this.rot[f.index];
    if (!f.crop || rec.cy === f.cycle) return null;
    if (rec.cy < 0) {
      // first sight of this field (an older save): adopt it, no retroactive bonus
      rec.c = this.rotationOn ? f.crop : null;
      rec.n = rec.c ? 1 : 0;
      rec.cy = f.cycle;
      rec.r = 0;
      return null;
    }
    if (!this.rotationOn) {
      // history starts with the rotation unlock
      rec.c = null;
      rec.n = 0;
      rec.cy = f.cycle;
      rec.r = 0;
      return null;
    }
    const same = rec.c === f.crop;
    rec.n = same ? rec.n + 1 : 1;
    rec.r = rec.c && !same ? ROTATION.bonus : rec.n >= ROTATION.tiredAt ? ROTATION.tired : 0;
    rec.c = f.crop;
    rec.cy = f.cycle;
    return rec.r;
  }

  /** What sowing `crop` on the field next would give (crop strip advice). */
  preview(f: Field, crop: CropId): { r: number; streak: number; last: CropId | null } {
    const rec = this.rot[f.index];
    // a field mid-cycle compares with its current crop; an empty one with the last
    const last = rec.c;
    const streak = last === crop ? rec.n + 1 : 1;
    const r = !this.rotationOn ? 0 : last && last !== crop ? ROTATION.bonus : streak >= ROTATION.tiredAt ? ROTATION.tired : 0;
    return { r, streak, last };
  }

  setWeed(f: Field, i: number): void {
    f.setFlag(i, FLAG.WEEDY, true);
    this.weeds[f.index].add(i, this.time);
  }

  clearWeed(f: Field, i: number): void {
    f.setFlag(i, FLAG.WEEDY, false);
    this.weeds[f.index].remove(i);
  }

  /** Harvest ends a cell's cycle: weeds are cut, spray and fertilizer are used up. */
  endCell(f: Field, i: number): void {
    const fl = f.flags[i];
    if (!(fl & AG_FLAGS)) return;
    if (fl & FLAG.WEEDY) this.clearWeed(f, i);
    if (fl & FLAG.SPRAYED) {
      f.setFlag(i, FLAG.SPRAYED, false);
      this.sprayN[f.index]--;
    }
    if (fl & FLAG.FERT) {
      f.setFlag(i, FLAG.FERT, false);
      this.fertN[f.index]--;
    }
  }

  /** The harvest op with endCell after it (re-registered over the M1 one). */
  wrapHarvest(op: CellOp): CellOp {
    // a second game in the same page (dev StrictMode) wraps the original, not a wrapper
    const base = WRAPPED.get(op) ?? op;
    const w: CellOp = {
      ...base,
      apply: (f: Field, i: number, c: OpCtx) => {
        const u = base.apply(f, i, c);
        this.endCell(f, i);
        return u;
      },
    };
    WRAPPED.set(w, base);
    return w;
  }

  /** Rebuild a field's weed set and counters from its cell flags (load, drift fix). */
  recount(f: Field): void {
    const ws = this.weeds[f.index];
    let fert = 0;
    let spray = 0;
    for (let i = 0; i < f.n; i++) {
      if (!f.mask[i]) continue;
      let fl = f.flags[i];
      // a flag on a cell with no crop (or a stray one) is cleaned up
      if (fl & (FLAG.WEEDY | FLAG.SPRAYED) && f.stage[i] !== STAGE.SOWN) {
        f.setFlag(i, FLAG.WEEDY | FLAG.SPRAYED, false);
        fl = f.flags[i];
      }
      if (fl & FLAG.FERT) fert++;
      if (fl & FLAG.SPRAYED) spray++;
      const weedy = (fl & FLAG.WEEDY) !== 0;
      if (weedy !== ws.has(i)) {
        if (weedy) ws.add(i, this.time - 10);
        else ws.remove(i);
      }
    }
    this.fertN[f.index] = fert;
    this.sprayN[f.index] = spray;
  }

  /**
   * Weed onset: blobs (value noise) on `frac` of the field's cells, only where a weed
   * can grow. Returns the number of weeds sown.
   */
  seedWeeds(f: Field, frac: number, seed: number): number {
    if (noiseBuf.length < f.n) noiseBuf = new Float32Array(f.n);
    HIST.fill(0);
    let eligible = 0;
    const s = 1 / WEEDS.blob;
    for (let i = 0; i < f.n; i++) {
      if (!weedable(f, i)) {
        noiseBuf[i] = -1;
        continue;
      }
      const x = i % f.w;
      const z = (i - x) / f.w;
      const v = valueNoise(x * s, z * s, seed);
      noiseBuf[i] = v;
      HIST[Math.min(63, (v * 64) | 0)]++;
      eligible++;
    }
    const want = Math.min(eligible, Math.round(f.cells * frac));
    if (want <= 0) return 0;
    // the top `want` noise values: walk the histogram down to the threshold bin
    let acc = 0;
    let bin = 63;
    for (; bin >= 0; bin--) {
      acc += HIST[bin];
      if (acc >= want) break;
    }
    bin = Math.max(0, bin);
    const over = acc - want;
    // inside the threshold bin, skip `over` cells (lowest noise first is not needed: hash order)
    let skip = over;
    const lo = bin / 64;
    const hi = (bin + 1) / 64;
    let n = 0;
    for (let i = 0; i < f.n; i++) {
      const v = noiseBuf[i];
      if (v < lo) continue;
      if (v < hi && skip > 0) {
        skip--;
        continue;
      }
      this.setWeed(f, i);
      n++;
    }
    return n;
  }

  /**
   * Spread `count` new weeds: mostly next to an existing weed (blobs grow), sometimes a
   * new seedling anywhere. Never past `WEEDS.max` of the field. Returns weeds added.
   */
  spreadWeeds(f: Field, count: number, rnd: () => number): number {
    const ws = this.weeds[f.index];
    const cap = Math.floor(f.cells * WEEDS.max);
    let added = 0;
    for (let k = 0; k < count && ws.n < cap; k++) {
      for (let tries = 0; tries < 8; tries++) {
        let i: number;
        if (ws.n === 0 || rnd() < WEEDS.newBlob) {
          i = (rnd() * f.n) | 0;
        } else {
          const from = ws.list[(rnd() * ws.n) | 0];
          const x = from % f.w;
          const dir = (rnd() * 8) | 0;
          const nx = x + NB_X[dir];
          if (nx < 0 || nx >= f.w) continue;
          i = from + NB_X[dir] + NB_Z[dir] * f.w;
          if (i < 0 || i >= f.n) continue;
        }
        if (!weedable(f, i)) continue;
        this.setWeed(f, i);
        added++;
        break;
      }
    }
    return added;
  }
}
