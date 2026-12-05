// Meta module model: save slices, sanitizers, daily roll/claim and the achievement
// check. Pure (no three.js, no DOM) so tools/sim/meta.ts can test it under node.
import { ACHIEVEMENTS, FACTORY, STAT_KEYS, SWATCH_BY_ID, chestCoins, chestStars, makeDailyTasks, masteryStars, type CropLite, type DailyKind, type DailyTask, type StatKey } from '../config/meta.ts';
import { clampNum, isObj } from '../save/sanitize.ts';
import { mulberry32 } from '../util.ts';

const MAXN = 1e15;
const ID_RE = /^[a-z0-9_:-]{1,40}$/i;

export interface DailyState {
  /** Local day the tasks belong to (0 = never rolled). */
  day: number;
  level: number;
  tasks: DailyTask[];
  claimed: boolean;
  /** Days in a row with a claimed chest, up to `last`. */
  streak: number;
  best: number;
  /** Day of the last claimed chest. */
  last: number;
}

export interface MetaSlice {
  /** True only for a slice made by def() (an older save without meta): migrate once. */
  fresh: boolean;
  /** Spendable trophy stars. */
  stars: number;
  /** Unlocked achievement ids, in unlock order. */
  got: string[];
  /** How many of `got` the player has looked at in the trophy sheet. */
  seen: number;
  stats: Record<string, number>;
  /** Distinct crops ever sown. */
  sown: string[];
  /** Per field: S grade bits this cycle (1 till, 2 seed). */
  crown: Record<string, number>;
  daily: DailyState;
  paint: { owned: string[]; on: Record<string, string> };
  hints: number;
  /** Placeholders for a future prestige ("Harvest Festival"), DESIGN §16. */
  ribbons: number;
  festival: { level: number; at: number };
}

export interface AlmanacSlice {
  fresh: boolean;
  /** Lifetime units harvested per crop. */
  units: Record<string, number>;
  /** Whole fields harvested per crop. */
  fields: Record<string, number>;
  /** Mastery stars already celebrated per crop. */
  stars: Record<string, number>;
  /** The player has opened the book at least once. */
  visited: boolean;
}

export const defDaily = (): DailyState => ({ day: 0, level: 1, tasks: [], claimed: false, streak: 0, best: 0, last: -1e9 });

export const defMeta = (): MetaSlice => ({
  fresh: true,
  stars: 0,
  got: [],
  seen: 0,
  stats: {},
  sown: [],
  crown: {},
  daily: defDaily(),
  paint: { owned: [], on: {} },
  hints: 0,
  ribbons: 0,
  festival: { level: 0, at: 0 },
});

export const defAlmanac = (): AlmanacSlice => ({ fresh: true, units: {}, fields: {}, stars: {}, visited: false });

/** Unique id-like strings (unknown ids are kept: a newer module's data survives). */
function idList(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string' || !ID_RE.test(x) || out.includes(x)) continue;
    out.push(x);
    if (out.length >= max) break;
  }
  return out;
}

/** Id-keyed record of clamped numbers (unknown keys kept, bad ones dropped). */
function idNumMap(v: unknown, min: number, max: number, int: boolean, maxKeys = 64): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  let n = 0;
  for (const k of Object.keys(v)) {
    if (!ID_RE.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const x = v[k];
    if (typeof x !== 'number' || !Number.isFinite(x)) continue;
    out[k] = clampNum(x, min, max, int, min);
    if (++n >= maxKeys) break;
  }
  return out;
}

const DAILY_KINDS: readonly DailyKind[] = ['harvest', 'harvestCrop', 'sell', 'earn', 'fields', 'work', 'bumper', 'sGrade', 'combo', 'perfect', 'bales', 'order'];

function sanitizeTask(v: unknown): DailyTask | null {
  if (!isObj(v) || !DAILY_KINDS.includes(v.k as DailyKind)) return null;
  const n = clampNum(v.n, 1, MAXN, true, 0);
  if (!n) return null;
  return {
    k: v.k as DailyKind,
    n,
    crop: typeof v.crop === 'string' && (v.crop === '' || ID_RE.test(v.crop)) ? v.crop : '',
    step: clampNum(v.step, 0, 9, true, 0),
    have: clampNum(v.have, 0, MAXN, false, 0),
    hard: v.hard === true,
  };
}

export function sanitizeDaily(v: unknown): DailyState {
  const d = defDaily();
  if (!isObj(v)) return d;
  d.day = clampNum(v.day, 0, 1e7, true, 0);
  d.level = clampNum(v.level, 1, 99, true, 1);
  const tasks = Array.isArray(v.tasks) ? v.tasks.slice(0, 3).map(sanitizeTask) : [];
  d.tasks = tasks.every((t) => t) && tasks.length === 3 ? (tasks as DailyTask[]) : [];
  // broken task list: re-roll today
  if (!d.tasks.length) d.day = 0;
  d.claimed = v.claimed === true && d.tasks.length === 3;
  d.streak = clampNum(v.streak, 0, 1e6, true, 0);
  d.best = Math.max(d.streak, clampNum(v.best, 0, 1e6, true, 0));
  d.last = clampNum(v.last, -1e9, 1e7, true, -1e9);
  return d;
}

export function sanitizeMeta(raw: unknown): MetaSlice {
  const m = defMeta();
  m.fresh = false;
  if (!isObj(raw)) return m;
  m.stars = clampNum(raw.stars, 0, 1e6, true, 0);
  m.got = idList(raw.got, 256);
  m.seen = clampNum(raw.seen, 0, m.got.length, true, 0);
  m.stats = idNumMap(raw.stats, 0, MAXN, false, 128);
  m.sown = idList(raw.sown, 64);
  m.crown = idNumMap(raw.crown, 0, 3, true, 64);
  m.daily = sanitizeDaily(raw.daily);
  const p = isObj(raw.paint) ? raw.paint : {};
  m.paint.owned = idList(p.owned, 64);
  const on = isObj(p.on) ? p.on : {};
  for (const k of Object.keys(on)) {
    const s = on[k];
    if (!ID_RE.test(k) || typeof s !== 'string' || !ID_RE.test(s)) continue;
    // a swatch you do not own (or that no longer exists) falls back to the factory paint
    if (s !== FACTORY && (!SWATCH_BY_ID[s] || !m.paint.owned.includes(s))) continue;
    m.paint.on[k] = s;
  }
  m.hints = clampNum(raw.hints, 0, 0xffff, true, 0);
  m.ribbons = clampNum(raw.ribbons, 0, 1e6, true, 0);
  const f = isObj(raw.festival) ? raw.festival : {};
  m.festival = { level: clampNum(f.level, 0, 1e4, true, 0), at: clampNum(f.at, 0, 1e15, false, 0) };
  return m;
}

export function sanitizeAlmanac(raw: unknown): AlmanacSlice {
  const a = defAlmanac();
  a.fresh = false;
  if (!isObj(raw)) return a;
  a.units = idNumMap(raw.units, 0, MAXN, false);
  a.fields = idNumMap(raw.fields, 0, 1e9, true);
  a.stars = idNumMap(raw.stars, 0, 5, true);
  // never more celebrated stars than the units earn
  for (const k of Object.keys(a.stars)) a.stars[k] = Math.min(a.stars[k], masteryStars(a.units[k] ?? 0));
  a.visited = raw.visited === true;
  return a;
}

// ---- daily ------------------------------------------------------------------------

/**
 * New day: roll fresh tasks (only ever forward: a clock set back keeps today's tasks).
 * A finished but unclaimed chest from the old day is returned so the caller can pay it.
 * Returns null when nothing changed.
 */
export function rollDaily(d: DailyState, today: number, level: number, crops: readonly CropLite[]): { unclaimed: boolean; oldDay: number; oldLevel: number } | null {
  if (d.day && today <= d.day) return null;
  const unclaimed = d.tasks.length === 3 && !d.claimed && dailyDone(d);
  const oldDay = d.day;
  const oldLevel = d.level;
  d.day = today;
  d.level = level;
  d.tasks = makeDailyTasks(today, level, crops, mulberry32(today * 7919 + 17));
  d.claimed = false;
  return { unclaimed, oldDay, oldLevel };
}

export function dailyDone(d: DailyState): boolean {
  if (d.tasks.length !== 3) return false;
  for (const t of d.tasks) if (t.have < t.n) return false;
  return true;
}

/** Streak as the player sees it today (0 once a day was missed). */
export function liveStreak(d: DailyState, today: number): number {
  return d.last >= today - 1 ? d.streak : 0;
}

/** Pay the chest of `day` (today, or the old day for a late auto-claim). */
export function claimDaily(d: DailyState, day: number, level: number): { coins: number; stars: number; streak: number } {
  d.streak = d.last === day - 1 ? d.streak + 1 : d.last === day ? d.streak : 1;
  d.last = day;
  d.best = Math.max(d.best, d.streak);
  d.claimed = true;
  return { coins: chestCoins(level, d.streak), stars: chestStars(d.streak), streak: d.streak };
}

/**
 * Count progress into today's tasks. Returns the number of tasks that just finished.
 * Combo: `step` is the step just reached and `from` the best step of the same combo
 * before it, so one combo counts once per task however far it climbs.
 */
export function bumpDaily(d: DailyState, k: DailyKind, amount: number, crop = '', step = 0, from = 0): number {
  if (d.claimed || d.tasks.length !== 3) return 0;
  let done = 0;
  for (const t of d.tasks) {
    if (t.k !== k || t.have >= t.n) continue;
    if (k === 'harvestCrop' && t.crop !== crop) continue;
    if (k === 'combo' && (step < t.step || from >= t.step)) continue;
    t.have = Math.min(t.n, t.have + amount);
    if (t.have >= t.n) done++;
  }
  return done;
}

// ---- achievements --------------------------------------------------------------

export function stat(m: MetaSlice, k: StatKey): number {
  return m.stats[k] ?? 0;
}

export function addStat(m: MetaSlice, k: StatKey, n: number): void {
  m.stats[k] = Math.min(MAXN, (m.stats[k] ?? 0) + n);
}

export function maxStat(m: MetaSlice, k: StatKey, n: number): void {
  if (n > (m.stats[k] ?? 0)) m.stats[k] = Math.min(MAXN, n);
}

/** Index of the next achievement that is met but not yet unlocked, or -1. No allocation. */
export function nextUnlock(m: MetaSlice): number {
  for (let i = 0; i < ACHIEVEMENTS.length; i++) {
    const a = ACHIEVEMENTS[i];
    if ((m.stats[a.stat] ?? 0) >= a.need && !m.got.includes(a.id)) return i;
  }
  return -1;
}

export function knownStat(k: string): k is StatKey {
  return (STAT_KEYS as readonly string[]).includes(k);
}
