import { curve } from '../util.ts';
import type { FieldId, TrackId } from '../state.ts';
import { WIDTHS, engineMult } from './vehicles.ts';

export const START_MONEY = 0;

/** Work combo thresholds (cells with no gap > `gap` seconds). */
export const COMBO = {
  gap: 0.7,
  /**
   * Headland grace: once the implement lifts within `graceReach` m of the field just
   * worked, the player has this long to get it back down (turning round at the end
   * of a row).
   */
  grace: 2.5,
  graceReach: 6,
  showFrom: 10,
  steps: [
    { at: 25, mult: 1.1, label: 'NICE' },
    { at: 60, mult: 1.25, label: 'HOT' },
    { at: 120, mult: 1.5, label: 'ON FIRE' },
    { at: 250, mult: 2.0, label: 'HARVEST GOD' },
  ],
};

/** Till/seed passes pay a little cash per cell changed (times the combo multiplier). */
export const WORK_PAY = { perCell: 0.5 };

export const comboStep = (count: number) => {
  let s = 0;
  for (let i = 0; i < COMBO.steps.length; i++) if (count >= COMBO.steps[i].at) s = i + 1;
  return s;
};
export const comboMult = (count: number) => {
  const s = comboStep(count);
  return s ? COMBO.steps[s - 1].mult : 1;
};

export const BUMPER = { chance: 0.03, mult: 5, tripleBonus: 25 };

export const PERFECT_ROW = { maxOverlap: 0.15, cover: 0.9, units: 10, cash: 10, minCells: 8 };

/** Free driving is graded leniently: overlap from hard turns does not count at all (ASSIST.gradeTurn*). */
export const GRADES = [
  { grade: 'S' as const, min: 0.82, bonus: 0.2 },
  { grade: 'A' as const, min: 0.65, bonus: 0.1 },
  { grade: 'B' as const, min: 0, bonus: 0 },
];
export const gradeOf = (eff: number) => GRADES.find((g) => eff >= g.min)!;

export const FINISH = { at: 0.95, secs: 0.8 };

/** Grain tank capacity per level: 220 x 1.6^L. */
export const tankCap = (level: number) => Math.round(220 * Math.pow(1.6, level));

/** The auger pours while the combine rolls past a sink below `crawl` (+0.3) m/s. */
export const UNLOAD = { radius: 3.5, crawl: 2.7, secs: 2.25, augerSecs: 0.4 };

export const FLUSH_SECS = 0.3;

export interface FieldEcon {
  id: FieldId;
  name: string;
  level: number;
  price: number;
  startsRipe: boolean;
}

export const FIELD_ECON: FieldEcon[] = [
  { id: 'F1', name: 'Home Patch', level: 1, price: 0, startsRipe: true },
  { id: 'F2', name: 'Creek Strip', level: 1, price: 700, startsRipe: true },
  { id: 'F3', name: 'Mill Row', level: 2, price: 2500, startsRipe: false },
  { id: 'F4', name: 'Long Acre', level: 4, price: 9000, startsRipe: false },
  { id: 'F5', name: 'Hill Patch', level: 6, price: 30000, startsRipe: false },
  { id: 'F6', name: 'Windmill Rise', level: 8, price: 90000, startsRipe: false },
  { id: 'F7', name: 'Riverbend', level: 10, price: 260000, startsRipe: false },
  { id: 'F8', name: 'Big Sky', level: 12, price: 700000, startsRipe: false },
];

export interface TrackDef {
  id: TrackId;
  name: string;
  icon: string;
  max: number;
  cost(level: number): number;
  /** What buying level `to` changes, for the upgrade stamp ("HEADER 4 m → 6 m!"). */
  effect(to: number): string;
  /** Farm level needed to buy level `level + 1` (late-game tiers); omitted: none. */
  gate?(level: number): number;
}

/** Late width tiers: Lv5 (14 m) opens at L14, Lv6 (16 m) at L16. */
export const WIDTH_GATES = [0, 0, 0, 0, 14, 16];
const widthGate = (l: number) => WIDTH_GATES[Math.min(l, WIDTH_GATES.length - 1)];

const w = (l: number) => WIDTHS[Math.min(l, WIDTHS.length - 1)];
const pct = (l: number) => Math.round((engineMult(l) - 1) * 100);

const fixed = (list: number[]) => (l: number) => list[Math.min(l, list.length - 1)];

export const TRACKS: TrackDef[] = [
  { id: 'header', name: 'Header', icon: '🌾', max: 6, cost: fixed([600, 3000, 15000, 70000, 260000, 900000]), effect: (l) => `HEADER ${w(l - 1)} m → ${w(l)} m!`, gate: widthGate },
  { id: 'toolbar', name: 'Toolbar', icon: '🔧', max: 6, cost: fixed([500, 2500, 12000, 55000, 200000, 700000]), effect: (l) => `TOOLBAR ${w(l - 1)} m → ${w(l)} m!`, gate: widthGate },
  { id: 'tank', name: 'Grain Tank', icon: '🛢️', max: 8, cost: (l) => curve(250, 1.7, l, 6), effect: (l) => `TANK ${tankCap(l - 1)} → ${tankCap(l)}!` },
  // the first levels stay cheap (early game), the top ones are a real mid-game buy
  { id: 'engine', name: 'Engine', icon: '⚙️', max: 10, cost: fixed([300, 480, 768, 1230, 2600, 5000, 9000, 14000, 20000, 28000]), effect: (l) => `ENGINE +${pct(l - 1)}% → +${pct(l)}% SPEED!` },
];

/**
 * Pay pads drain over this long while the vehicle is on the pad below `parkSpeed` with
 * the stick let go for `releaseSecs` (letting go on a pad buys; driving past, or being
 * slowed by a fence while the stick is held, never does).
 */
export const PAD = { drainSecs: 1.2, radius: 2.6, parkSpeed: 4.2, settleSecs: 0.08, releaseSecs: 0.15 };
