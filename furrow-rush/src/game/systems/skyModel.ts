// Pure sky/crow rules (no three.js, no DOM) shared by the sky + crows systems and
// tools/sim/sky.ts: event picking, the day tint curve, storm targeting, hail
// flattening, crow patches, the cell yield modifier and the save slices.
import { CROWS, DAY, STORM, WEATHER, WEATHER_DEFS, WEATHER_KINDS, flatYieldAt, type WeatherKind } from '../config/sky.ts';
import type { Field } from '../field/Field.ts';
import { clampNum, isObj, oneOf } from '../save/sanitize.ts';
import { FLAG, NO_PLANT, STAGE, type FieldId } from '../state.ts';

// ---- weather ----------------------------------------------------------------

/** Pick the next weather (storms need STORM.level). */
export function pickKind(rnd: () => number, level: number): WeatherKind {
  let total = 0;
  for (const k of WEATHER_KINDS) if (k !== 'storm' || level >= STORM.level) total += WEATHER_DEFS[k].weight;
  let r = rnd() * total;
  for (const k of WEATHER_KINDS) {
    if (k === 'storm' && level < STORM.level) continue;
    r -= WEATHER_DEFS[k].weight;
    if (r <= 0) return k;
  }
  return 'rain';
}

/** Seconds from one event's end to the next forecast. */
export const nextGap = (rnd: () => number) => WEATHER.gapMin + rnd() * (WEATHER.gapMax - WEATHER.gapMin);

/** Growth-rate factor of a field under the current weather. */
export function growthFactor(kind: WeatherKind | '', active: boolean, fertilized: boolean): number {
  if (!active) return 1;
  if (kind === 'rain') return WEATHER.rainGrowth;
  if (kind === 'heat') return fertilized ? 1 : WEATHER.heatGrowth;
  return 1;
}

// ---- day tint -----------------------------------------------------------------

/** 0..1 phase of the 8-minute day. */
export const dayPhase = (secs: number) => (((secs % DAY.secs) + DAY.secs) % DAY.secs) / DAY.secs;

/** 0..1 golden-hour strength of the day tint at a phase (a smooth bump, wraps). */
export function goldenAmount(phase: number): number {
  let d = Math.abs(phase - DAY.goldenAt);
  if (d > 0.5) d = 1 - d;
  const x = Math.max(0, 1 - d / DAY.goldenWidth);
  return x * x * (3 - 2 * x);
}

/** Linear mix of two 0xRRGGBB colours (sim checks; the game lerps THREE.Colors). */
export function mixHex(a: number, b: number, t: number): number {
  const ch = (s: number) => {
    const x = (a >> s) & 255;
    const y = (b >> s) & 255;
    return Math.round(x + (y - x) * t) & 255;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Sun colour of the plain day tint. */
export const daySun = (secs: number) => mixHex(DAY.sunNoon, DAY.sunGolden, goldenAmount(dayPhase(secs)));

// ---- cells --------------------------------------------------------------------

/** Yield factor of one cell from its sky flags at a farm level (registered with fields.addYieldMod). */
export function cellYield(flags: number, level = 1): number {
  return (flags & FLAG.FLAT ? flatYieldAt(level) : 1) * (flags & FLAG.EATEN ? CROWS.eatenYield : 1);
}

/** Clear crow/storm marks from cells whose plant is gone (after harvest). Returns cells cleared. */
export function cleanFlags(f: Field): number {
  const mask = FLAG.EATEN | FLAG.FLAT;
  let n = 0;
  for (let i = 0; i < f.n; i++) {
    if (!(f.flags[i] & mask)) continue;
    if (f.stage[i] === STAGE.SOWN && f.sow[i] < NO_PLANT) continue;
    f.setFlag(i, mask, false);
    n++;
  }
  return n;
}

/** Cells along the field's row axis (the hail front sweeps across this many columns). */
export const sweepCols = (f: Field) => (f.axis === 'x' ? f.w : f.h);

/** Flatten ripe, standing cells in columns [c0, c1) along the row axis. Returns cells flattened. */
export function flattenCols(f: Field, c0: number, c1: number): number {
  const cols = sweepCols(f);
  const rows = f.axis === 'x' ? f.h : f.w;
  let n = 0;
  for (let c = Math.max(0, c0); c < Math.min(cols, c1); c++) {
    for (let r = 0; r < rows; r++) {
      const i = f.axis === 'x' ? r * f.w + c : c * f.w + r;
      if (!f.mask[i] || f.flags[i] & FLAG.FLAT || !f.isRipe(i)) continue;
      f.setFlag(i, FLAG.FLAT, true);
      n++;
    }
  }
  return n;
}

/** Ripe cells of a field that are still standing (not flattened). */
export function standingRipe(f: Field): number {
  let n = 0;
  for (let i = 0; i < f.n; i++) if (f.mask[i] && !(f.flags[i] & FLAG.FLAT) && f.isRipe(i)) n++;
  return n;
}

/**
 * The storm's target: the owned field with the most ripe cells, else the most sown, else
 * the biggest. `skip` leaves out fields the player does not drive (crew-run): the
 * danger is only ever announced for, and applied to, a field the player can defend.
 */
export function pickStormTarget(fields: readonly Field[], skip?: (f: Field) => boolean): Field | null {
  let best: Field | null = null;
  let bestScore = -1;
  for (const f of fields) {
    if (!f.owned || (skip && skip(f))) continue;
    const score = f.ripeCount * 1e6 + f.counts[STAGE.SOWN] * 10 + f.cells / 1e4;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/** Sown cells with growth in [0, gMax): fresh seed crows go for. */
export function freshCells(f: Field, gMax: number = CROWS.fresh): number {
  if (!f.owned || f.counts[STAGE.SOWN] === 0) return 0;
  let n = 0;
  for (let i = 0; i < f.n; i++) {
    if (f.stage[i] !== STAGE.SOWN) continue;
    const g = f.growth(i);
    if (g >= 0 && g < gMax) n++;
  }
  return n;
}

/** A random fresh cell index, or -1. */
export function pickFreshCell(f: Field, rnd: () => number, gMax: number = CROWS.fresh): number {
  for (let k = 0; k < 48; k++) {
    const i = (rnd() * f.n) | 0;
    if (f.stage[i] !== STAGE.SOWN || !f.mask[i]) continue;
    const g = f.growth(i);
    if (g >= 0 && g < gMax) return i;
  }
  const start = (rnd() * f.n) | 0;
  for (let k = 0; k < f.n; k++) {
    const i = (start + k) % f.n;
    if (f.stage[i] !== STAGE.SOWN || !f.mask[i]) continue;
    const g = f.growth(i);
    if (g >= 0 && g < gMax) return i;
  }
  return -1;
}

/** Cells one crow eats: a share of the field (so each crow costs about 5% of its yield). */
export const patchSize = (f: Field) => Math.max(4, Math.round(f.cells * CROWS.patchShare));

/** Mark up to `n` sown cells nearest to (x, z) as EATEN (square rings outward). Returns cells eaten. */
export function eatPatch(f: Field, x: number, z: number, n: number): number {
  const cx = Math.floor(x - f.x0);
  const cz = Math.floor(z - f.z0);
  const maxR = Math.max(f.w, f.h);
  let eaten = 0;
  for (let r = 0; r <= maxR && eaten < n; r++) {
    for (let dz = -r; dz <= r && eaten < n; dz++) {
      for (let dx = -r; dx <= r && eaten < n; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const px = cx + dx;
        const pz = cz + dz;
        if (px < 0 || pz < 0 || px >= f.w || pz >= f.h) continue;
        const i = pz * f.w + px;
        if (!f.mask[i] || f.stage[i] !== STAGE.SOWN || f.flags[i] & FLAG.EATEN) continue;
        f.setFlag(i, FLAG.EATEN, true);
        eaten++;
      }
    }
  }
  return eaten;
}

/** Share of a field's sown cells that carry fertilizer (heat-proof at WEATHER.fertShare). */
export function fertShare(f: Field): number {
  let sown = 0;
  let fert = 0;
  for (let i = 0; i < f.n; i++) {
    if (f.stage[i] !== STAGE.SOWN) continue;
    sown++;
    if (f.flags[i] & FLAG.FERT) fert++;
  }
  return sown ? fert / sown : 0;
}

/** CROP SAVED multiplier for a storm streak: +50% per storm beaten in a row, up to ×3. */
export const streakMult = (streak: number) => 1 + 0.5 * Math.min(4, Math.max(0, streak));

/** Flock size for a farm level: 2..3 early, up to 6 later. */
export function flockSize(rnd: () => number, level: number): number {
  const hi = Math.min(CROWS.max, CROWS.min + 1 + Math.floor(Math.max(0, level - 2) / 2));
  return CROWS.min + Math.floor(rnd() * (hi - CROWS.min + 1));
}

// ---- save slices ----------------------------------------------------------------

/** Hint bits (`seen`): explainers shown once. */
export const SEEN = { weather: 1, rain: 2, heat: 4, golden: 8, storm: 16, mud: 32, flat: 64, crows: 128 } as const;

export interface SkySlice {
  seen: number;
  /** Seconds until the next forecast; -1 = not scheduled yet. */
  next: number;
  kind: WeatherKind | '';
  /** 0 idle, 1 forecast (warning), 2 active. */
  phase: number;
  /** Seconds left in the phase. */
  t: number;
  /** Storm: target field and the ripe cells/value at risk when it locked on. */
  target: FieldId | '';
  riskCells: number;
  riskValue: number;
  /** Day clock (s). */
  day: number;
  /** Storm counter: the first storm after L7 is forced. */
  storms: number;
  saved: number;
  /** Storms beaten in a row (each one raises the next CROP SAVED bonus). */
  streak: number;
  flattened: number;
}

export interface CrowsSlice {
  seen: number;
  scared: number;
  eaten: number;
  flocks: number;
}

const FIELD_IDS: readonly FieldId[] = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'];

export const skyDefault = (): SkySlice => ({ seen: 0, next: -1, kind: '', phase: 0, t: 0, target: '', riskCells: 0, riskValue: 0, day: DAY.secs * 0.3, storms: 0, saved: 0, streak: 0, flattened: 0 });

export function sanitizeSky(raw: unknown): SkySlice {
  const o = isObj(raw) ? raw : {};
  const kind = oneOf<WeatherKind | ''>(o.kind, ['', ...WEATHER_KINDS], '');
  let phase = clampNum(o.phase, 0, 2, true, 0);
  if (!kind) phase = 0;
  const maxT = phase === 1 ? WEATHER.warn : phase === 2 && kind ? WEATHER_DEFS[kind].secs : 0;
  return {
    seen: clampNum(o.seen, 0, 0xffff, true, 0),
    next: clampNum(o.next, -1, WEATHER.gapMax, false, -1),
    kind: phase ? kind : '',
    phase,
    t: clampNum(o.t, 0, maxT, false, 0),
    target: phase ? oneOf<FieldId | ''>(o.target, ['', ...FIELD_IDS], '') : '',
    riskCells: clampNum(o.riskCells, 0, 1e6, true, 0),
    riskValue: clampNum(o.riskValue, 0, 1e12, false, 0),
    day: clampNum(o.day, 0, DAY.secs, false, DAY.secs * 0.3),
    storms: clampNum(o.storms, 0, 1e9, true, 0),
    saved: clampNum(o.saved, 0, 1e9, true, 0),
    streak: clampNum(o.streak, 0, 1e6, true, 0),
    flattened: clampNum(o.flattened, 0, 1e12, true, 0),
  };
}

export const crowsDefault = (): CrowsSlice => ({ seen: 0, scared: 0, eaten: 0, flocks: 0 });

export function sanitizeCrows(raw: unknown): CrowsSlice {
  const o = isObj(raw) ? raw : {};
  return { seen: clampNum(o.seen, 0, 0xffff, true, 0), scared: clampNum(o.scared, 0, 1e12, true, 0), eaten: clampNum(o.eaten, 0, 1e12, true, 0), flocks: clampNum(o.flocks, 0, 1e9, true, 0) };
}
