// Pacing bot (DESIGN §6.5): a time-stepped "average player" plays 60 minutes on the
// real config numbers, and every checkpoint must land within ±20%.
// Average player: drives clean passes but grades A (75% efficiency), loses the
// combo at every row end, gets a Perfect Row on a third of the rows, sells when the
// tank is nearly full or nothing is ripe, and buys fields first, upgrades second.
import { CROPS, overripeFactor, ripeHoldSecs, type CropDef } from '../../src/game/config/crops.ts';
import { BUMPER, COMBO, FIELD_ECON, PERFECT_ROW, TRACKS, UNLOAD, WORK_PAY, comboMult, gradeOf, tankCap } from '../../src/game/config/economy.ts';
import { GOAL_CHAIN, genReward } from '../../src/game/config/goals.ts';
import { levelFor } from '../../src/game/config/levels.ts';
import { COMBINE, TRACTOR, WIDTHS, engineMult } from '../../src/game/config/vehicles.ts';
import type { TrackId } from '../../src/game/state.ts';
import { FIELDS, PIT, WORKSHOP, buildMask } from '../../src/game/world/layout.ts';
import { near, type Suite } from './harness.ts';

const EFF = 0.75;
const UTURN = 1.5;
/** Metres driven past each headland per pass. */
const HEADLAND = 2;
const SWAP = 1.0;
const PERFECT_SHARE = 0.33;
const GEN_GOAL_SECS = 180;

type Phase = 'stubble' | 'tilled' | 'sown';
interface SimField {
  i: number;
  id: string;
  cells: number;
  len: number;
  across: number;
  gate: { x: number; z: number };
  pad: { x: number; z: number };
  box: { x0: number; z0: number; x1: number; z1: number };
  owned: boolean;
  phase: Phase;
  crop: CropDef;
  sownAt: number;
  left: number;
  gradeBonus: number;
  cycleValue: number;
}

export interface PacingLog {
  firstSale: { t: number; value: number } | null;
  levelAt: Record<number, number>;
  boughtAt: Record<string, number>;
  upgrades: Array<{ t: number; id: TrackId; level: number }>;
  incomeAt: Record<number, number>;
  /** Lifetime earnings trace: flat [t, lifetime, ...] at every bot step (idle waits included). */
  trace: number[];
  snapshots: Array<{ t: number; level: number; money: number; lifetime: number; fields: number; header: number; tank: number }>;
}

/** What M2 pacing hooks see of the bot's farm. */
export interface PacingView {
  level: number;
  /** Cells of the biggest owned field. */
  biggest: number;
  /** Unlocked crop ids. */
  crops: string[];
  /** Crops sown on owned fields or in the tank. */
  growing: string[];
}

/** Optional M2 hooks (tools/sim/<module>.ts) to replay the pacing with a module on. */
export interface PacingHooks {
  /** Harvest price multiplier for a crop at time t. */
  price?(crop: string, t: number, v: PacingView): number;
  /** A tank load is sold: returns the money it really makes and extra seconds spent. */
  sell?(crop: string, units: number, value: number, t: number, v: PacingView): { value: number; secs: number };
  /** Every bot step: returns money earned outside sales (or nothing). */
  tick?(t: number, v: PacingView): number | void;
}

/**
 * How well the bot drives. The default is the average player above; SLOPPY is a
 * new player at ~50% driving efficiency: wobbly passes that take twice as long,
 * slower road trips, B-ish grades, no Perfect Rows and a combo lost mid-row.
 */
export interface PacingProfile {
  /** Share of the clean-pass work rate achieved (1: clean serpentine). */
  drive: number;
  /** Share of the road speed achieved. */
  road: number;
  /** Grade efficiency (gradeOf). */
  grade: number;
  perfectShare: number;
  /** Combo kept for this share of a row. */
  comboRow: number;
}
export const AVERAGE: PacingProfile = { drive: 1, road: 1, grade: EFF, perfectShare: PERFECT_SHARE, comboRow: 1 };
export const SLOPPY: PacingProfile = { drive: 0.5, road: 0.75, grade: 0.5, perfectShare: 0, comboRow: 0.5 };

export function runPacing(minutes = 60, hooks: PacingHooks = {}, prof: PacingProfile = AVERAGE): PacingLog {
  const fields: SimField[] = FIELDS.map((L, i) => {
    let cells = 0;
    for (const m of buildMask(L)) cells += m;
    return { i, id: L.id, cells, len: L.axis === 'x' ? L.w : L.h, across: L.axis === 'x' ? L.h : L.w, gate: L.gate, pad: L.pad, box: { x0: L.x0, z0: L.z0, x1: L.x0 + L.w, z1: L.z0 + L.h }, owned: i === 0, phase: FIELD_ECON[i].startsRipe ? 'sown' : 'stubble', crop: CROPS.wheat, sownAt: -1e6, left: cells, gradeBonus: 0, cycleValue: 0 };
  });
  for (const f of fields) if (f.phase === 'sown') f.sownAt = -CROPS.wheat.growSecs;
  const lv: Record<TrackId, number> = { header: 0, toolbar: 0, tank: 0, engine: 0 };
  let t = 0;
  let money = 0;
  let lifetime = 0;
  let bonusXp = 0;
  let level = 1;
  let tankUnits = 0;
  let tankValue = 0;
  let tankCrop = 'wheat';
  let goalIdx = 0;
  let genNext = 0;
  let harvestedUnits = 0;
  let fieldsDone = 0;
  let sGradeAt = -1;
  let bestCombo = 0;
  let canolaSown = false;
  let cornSown = false;
  const pos = { combine: { x: -3, z: 8 }, tractor: { x: -16.5, z: 22 } };
  let active: 'combine' | 'tractor' = 'combine';
  const log: PacingLog = { firstSale: null, levelAt: { 1: 0 }, boughtAt: {}, upgrades: [], incomeAt: {}, trace: [], snapshots: [] };
  const end = minutes * 60;
  let lastSnap = 0;

  const view = (): PacingView => {
    const owned = fields.filter((f) => f.owned);
    const growing = owned.filter((f) => f.phase === 'sown').map((f) => f.crop.id as string);
    if (tankUnits > 0) growing.push(tankCrop);
    return { level, biggest: Math.max(...owned.map((f) => f.cells)), crops: Object.values(CROPS).filter((c) => c.level <= level).map((c) => c.id as string), growing };
  };
  const earn = (n: number) => {
    money += n;
    lifetime += n;
  };
  const checkLevel = () => {
    const l = levelFor(lifetime + bonusXp);
    while (level < l) {
      level++;
      log.levelAt[level] = t;
    }
  };
  const goals = () => {
    for (let guard = 0; guard < 4; guard++) {
      if (goalIdx >= GOAL_CHAIN.length) {
        if (t >= genNext) {
          earn(genReward(level));
          genNext = t + GEN_GOAL_SECS;
        }
        return;
      }
      const g = GOAL_CHAIN[goalIdx].goal;
      const F = (id: string) => fields.find((f) => f.id === id)!;
      let ok = false;
      switch (g.k) {
        case 'harvestField': ok = F(g.field).phase === 'stubble' && (g.field !== 'F1' || log.firstSale !== null || tankUnits > 0); break;
        case 'sell': ok = log.firstSale !== null; break;
        case 'buyField': ok = F(g.field).owned; break;
        case 'tillField': ok = F(g.field).phase !== 'stubble'; break;
        case 'seedField': ok = F(g.field).phase === 'sown' && F(g.field).sownAt > 0; break;
        case 'upgrade': ok = lv[g.track] >= g.level; break;
        case 'grade': ok = sGradeAt >= 0 && fieldsDone >= sGradeAt; break;
        case 'combo': ok = bestCombo >= COMBO.steps[g.step - 1].at; break;
        case 'sowCrop': ok = g.crop === 'canola' ? canolaSown : cornSown; break;
        case 'harvestUnits': ok = harvestedUnits >= g.n; break;
        case 'earn': ok = lifetime >= g.n; break;
        case 'maxWidth': ok = lv.header >= 4 || lv.toolbar >= 4; break;
        case 'anyUpgrade': ok = true; break;
      }
      if (g.k === 'grade' && sGradeAt < 0) sGradeAt = fieldsDone + 3; // the average player lands an S within ~3 fields
      if (!ok) return;
      earn(GOAL_CHAIN[goalIdx].reward);
      goalIdx++;
      if (goalIdx >= GOAL_CHAIN.length) genNext = t + GEN_GOAL_SECS;
    }
  };
  const travel = (veh: 'combine' | 'tractor', x: number, z: number) => {
    const p = pos[veh];
    const d = (Math.abs(p.x - x) + Math.abs(p.z - z)) * 1.05;
    const sp = (veh === 'combine' ? COMBINE.move.roadSpeed : TRACTOR.move.roadSpeed) * engineMult(lv.engine);
    if (active !== veh) active = veh;
    t += d / (sp * prof.road) + (d > 2 ? 1.5 : 0);
    p.x = x;
    p.z = z;
  };
  /** Fields are open: drive to the nearest edge point, from the nearest edge point. */
  const toField = (veh: 'combine' | 'tractor', f: SimField) => {
    const p = pos[veh];
    travel(veh, Math.max(f.box.x0, Math.min(f.box.x1, p.x)), Math.max(f.box.z0, Math.min(f.box.z1, p.z)));
  };
  const ripeAt = (f: SimField) => f.sownAt + f.crop.growSecs;
  const isRipe = (f: SimField) => f.owned && f.phase === 'sown' && t >= ripeAt(f);
  /** Average combo multiplier over `cells` cells worked in rows of `perRow`. */
  const comboAvg = (cells: number, perRow: number) => {
    let count = 0;
    let sum = 0;
    let row = 0;
    let inRow = 0;
    for (let c = 0; c < cells; c++) {
      count++;
      inRow++;
      sum += comboMult(count);
      if (inRow >= perRow) {
        inRow = 0;
        row++;
        count = 0;
      }
      if (count > bestCombo) bestCombo = count;
    }
    return cells > 0 ? sum / cells : 1;
  };
  const sell = () => {
    if (tankUnits <= 0) return;
    travel('combine', PIT.x, PIT.z - 2.5);
    t += UNLOAD.augerSecs + UNLOAD.secs * (tankUnits / tankCap(lv.tank));
    if (hooks.sell) {
      const r = hooks.sell(tankCrop, tankUnits, tankValue, t, view());
      t += r.secs;
      tankValue = r.value;
    }
    earn(tankValue);
    if (!log.firstSale) log.firstSale = { t, value: tankValue };
    tankUnits = 0;
    tankValue = 0;
  };
  /** Clean passes: ceil(across / width) rows of (len + headland), U-turns between. */
  const work = (f: SimField, width: number, speed: number, cells: number) => {
    const rows = Math.max(1, Math.ceil((f.across * cells) / f.cells / width - 0.15));
    t += ((rows * (f.len + HEADLAND)) / (speed * engineMult(lv.engine)) + (rows - 1) * UTURN) / prof.drive;
    return rows;
  };
  const harvestLoad = (f: SimField) => {
    if (active !== 'combine') t += 0.6;
    toField('combine', f);
    const cap = tankCap(lv.tank);
    const g = (t - f.sownAt) / f.crop.growSecs;
    const upc = f.crop.yield * (1 + BUMPER.chance * (BUMPER.mult - 1)) * overripeFactor(f.crop, g);
    const room = cap - tankUnits;
    const cells = Math.min(f.left, Math.max(1, Math.floor(room / upc)));
    const width = WIDTHS[lv.header];
    const rows = work(f, width, COMBINE.move.workSpeed, cells);
    const units = cells * upc;
    const perfect = Math.round(rows * prof.perfectShare) * PERFECT_ROW.units;
    const value = (units + perfect) * f.crop.price * (hooks.price ? hooks.price(f.crop.id, t, view()) : 1) * comboAvg(cells, Math.max(1, f.len * width * prof.comboRow)) * (1 + f.gradeBonus);
    tankCrop = f.crop.id;
    tankUnits += units;
    tankValue += value;
    f.cycleValue += value;
    harvestedUnits += units;
    f.left -= cells;
    if (f.left <= f.cells * 0.05) {
      // FINISH wave sweeps the last 5%
      f.phase = 'stubble';
      f.left = f.cells;
      earn(Math.round(f.cycleValue * gradeOf(prof.grade).bonus));
      f.cycleValue = 0;
      f.gradeBonus = 0;
      fieldsDone++;
    }
  };
  const tractorWork = (f: SimField) => {
    if (active !== 'tractor') t += 0.6;
    toField('tractor', f);
    const L = FIELDS[f.i];
    // the tool rack sits at the gate: the auto-swap needs a pass by it
    travel('tractor', L.rack.x, L.rack.z);
    toField('tractor', f);
    const width = WIDTHS[lv.toolbar];
    // the most valuable unlocked crop the player can pay the seed for (wheat is free),
    // at today's prices when a module moves them (the player reads the price arrows)
    const pm = (c: CropDef) => (hooks.price ? hooks.price(c.id, t, view()) : 1);
    const best = Object.values(CROPS)
      .filter((c) => c.level <= level && c.seed * f.cells <= money)
      .sort((a, b) => b.yield * b.price * pm(b) - b.seed - (a.yield * a.price * pm(a) - a.seed))[0] ?? CROPS.wheat;
    if (f.phase === 'stubble') {
      t += SWAP;
      work(f, width, TRACTOR.move.workSpeed, f.cells);
      earn(f.cells * WORK_PAY.perCell * 1.3);
      f.phase = 'tilled';
    }
    if (money < best.seed * f.cells) return;
    t += SWAP;
    money -= best.seed * f.cells;
    work(f, width, TRACTOR.move.workSpeed, f.cells);
    earn(f.cells * WORK_PAY.perCell * 1.3);
    f.crop = best;
    f.sownAt = t;
    f.phase = 'sown';
    f.left = f.cells;
    f.gradeBonus = gradeOf(prof.grade).bonus;
    if (best.id === 'canola') canolaSown = true;
    if (best.id === 'corn') cornSown = true;
  };
  const tryBuy = (): boolean => {
    const next = fields.find((f) => !f.owned);
    if (next) {
      const e = FIELD_ECON[next.i];
      if (level >= e.level && money >= e.price) {
        travel(active, next.pad.x, next.pad.z);
        t += 1.2;
        money -= e.price;
        next.owned = true;
        log.boughtAt[next.id] = t;
        if (e.startsRipe) {
          next.phase = 'sown';
          next.sownAt = t - next.crop.growSecs;
        }
        return true;
      }
    }
    const saving = next && level >= FIELD_ECON[next.i].level ? FIELD_ECON[next.i].price : Infinity;
    const biggest = Math.max(...fields.filter((f) => f.owned).map((f) => f.cells * f.crop.yield));
    let pick: (typeof TRACKS)[number] | null = null;
    let pickCost = Infinity;
    for (const tr of TRACKS) {
      if (lv[tr.id] >= tr.max || (tr.gate && level < tr.gate(lv[tr.id]))) continue;
      if (tr.id === 'tank' && tankCap(lv.tank) > biggest * 0.6) continue;
      const c = tr.cost(lv[tr.id]);
      const weight = tr.id === 'engine' ? 1.6 : tr.id === 'toolbar' ? 1.2 : 1;
      if (c * weight < pickCost && money >= c && (c <= saving * 0.5 || money - c >= saving)) {
        pick = tr;
        pickCost = c * weight;
      }
    }
    if (!pick) return false;
    const pi = TRACKS.indexOf(pick);
    travel(active, WORKSHOP.pads[pi].x, WORKSHOP.pads[pi].z);
    t += 1.2;
    money -= pick.cost(lv[pick.id]);
    lv[pick.id]++;
    log.upgrades.push({ t, id: pick.id, level: lv[pick.id] });
    return true;
  };

  while (t < end) {
    if (hooks.tick) {
      const m = hooks.tick(t, view());
      if (m) earn(m);
    }
    checkLevel();
    goals();
    log.trace.push(t, lifetime);
    if (t - lastSnap >= 60) {
      lastSnap = t;
      log.snapshots.push({ t, level, money, lifetime, fields: fields.filter((f) => f.owned).length, header: WIDTHS[lv.header], tank: tankCap(lv.tank) });
    }
    if (tryBuy()) continue;
    const cap = tankCap(lv.tank);
    const ripe = fields.filter(isRipe).sort((a, b) => ripeAt(a) - ripeAt(b));
    if (tankUnits >= cap * 0.85 || (tankUnits > 0 && ripe.length === 0)) {
      sell();
      continue;
    }
    if (ripe.length) {
      harvestLoad(ripe[0]);
      continue;
    }
    const todo = fields.find((f) => f.owned && f.phase !== 'sown');
    if (todo) {
      tractorWork(todo);
      if (todo.phase !== 'sown') t += 2;
      continue;
    }
    // nothing to do: wait for the next field to ripen
    const nextRipe = Math.min(...fields.filter((f) => f.owned && f.phase === 'sown').map(ripeAt));
    t = Math.max(t + 1, Math.min(end, nextRipe));
  }
  log.trace.push(t, lifetime);
  for (const m of [6, 10, 30, 60]) log.incomeAt[m] = incomeAt(log.trace, m);
  void ripeHoldSecs;
  return log;
}

/** Lifetime earned at second T, from a [t, lifetime, ...] trace (a step function). */
export function lifetimeAt(trace: number[], T: number): number {
  let v = 0;
  for (let k = 0; k + 1 < trace.length && trace[k] <= T; k += 2) v = trace[k + 1];
  return v;
}

/**
 * Income per minute up to minute m, from the lifetime trace (idle waits count as time):
 * a 5-minute window early on, 10 minutes from 30 min (one big field sale is ~$10k there).
 */
export function incomeAt(trace: number[], m: number): number {
  const a = Math.max(0, m - (m >= 30 ? 10 : 5)) * 60;
  return ((lifetimeAt(trace, m * 60) - lifetimeAt(trace, a)) / (m * 60 - a)) * 60;
}

/**
 * §6.5 income targets ($/min). They follow the XP table: L8 at 30:00 is 75k lifetime and
 * L10 at 60:00 is 230k, so the farm makes ~$4.5k/min at 30 min and ~$7.5k at 60 min.
 */
export const INCOME_TARGETS: Record<number, number> = { 6: 1100, 10: 1400, 30: 4500, 60: 7500 };

export async function suite(t: Suite): Promise<void> {
  const log = runPacing(62);
  const lv = (n: number) => log.levelAt[n] ?? Infinity;
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  console.log(
    `    first sale ${log.firstSale ? `$${log.firstSale.value.toFixed(0)} at ${mm(log.firstSale.t)}` : 'never'} · ` +
      Object.entries(log.levelAt)
        .map(([l, s]) => `L${l} ${mm(s)}`)
        .join(' · '),
  );
  console.log('    fields ' + Object.entries(log.boughtAt).map(([f, s]) => `${f} ${mm(s)}`).join(' · '));
  console.log('    upgrades ' + log.upgrades.map((u) => `${u.id}${u.level}@${mm(u.t)}`).join(' '));
  console.log('    income/min ' + Object.entries(log.incomeAt).map(([m, v]) => `${m}m $${Math.round(v)}`).join(' · '));
  await t.test('first sale ≈ $630', () => near(log.firstSale?.value ?? 0, 630, 0.2, 'first sale $'));
  await t.test('first sale + L2 at ≈ 0:25', () => {
    near(log.firstSale?.t ?? 1e9, 25, 0.2, 'first sale s');
    near(lv(2), 25, 0.2, 'L2 s');
  });
  await t.test('F2 bought at ≈ 0:35', () => near(log.boughtAt.F2 ?? 1e9, 35, 0.2, 'F2 s'));
  await t.test('L5 at ≈ 10:00', () => near(lv(5), 600, 0.2, 'L5 s'));
  await t.test('L8 at ≈ 30:00', () => near(lv(8), 1800, 0.2, 'L8 s'));
  await t.test('L10 at ≈ 60:00', () => near(lv(10), 3600, 0.2, 'L10 s'));
  await t.test('income/min at 6, 10, 30 and 60 min (±25%)', () => {
    for (const m of [6, 10, 30, 60]) near(log.incomeAt[m] ?? 0, INCOME_TARGETS[m], 0.25, `income at ${m} min`);
  });
  // a new player who drives at ~50% efficiency still sees the first big unlocks
  const slow = runPacing(12, {}, SLOPPY);
  const sl = (n: number) => slow.levelAt[n] ?? Infinity;
  console.log('    50% driver: ' + Object.entries(slow.levelAt).map(([l, s]) => `L${l} ${mm(s)}`).join(' · '));
  await t.test('a 50%-efficiency driver reaches L4 by 10:00', () => {
    if (!(sl(4) <= 600)) throw new Error(`L4 at ${mm(sl(4))}`);
  });
}
