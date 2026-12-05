// Crew module (DESIGN §16 M2 "crew"): farmhands, the Chaser cart and offline
// earnings. Pure data + formulas: the node sim imports this file.
import { BUMPER, UNLOAD, tankCap } from './economy.ts';
import { COMBINE, TRACTOR, WIDTHS, engineMult } from './vehicles.ts';
import type { CropDef } from './crops.ts';

export const CREW = {
  /** Farm level that opens the Bunkhouse (first farmhand + offline earnings). */
  level: 6,
  /** Hire cost of hand n (0-based). Hands are capped by the fields you own. */
  /** Each about 10-120 min of that hand's own pay on the field it takes (balance review). */
  hire: [3000, 12000, 30000, 70000, 150000, 300000, 600000, 1200000],
  /**
   * Hands drive at 70% of your machines' speed, never combo, and keep 12% of each sale:
   * a hand earns at most ~60% of what an average player makes on the same field
   * (playerRate, asserted by tools/sim/crew.ts).
   */
  speed: 0.7,
  combo: 1.0,
  wage: 0.12,
  /** Cap: a hand's $/s against an average player on the same field. */
  maxShare: 0.6,
  /** A field bought this recently (s) is never handed to a new farmhand: it is the player's new toy. */
  freshBuySecs: 300,
  /** A field the player worked this recently (s) is left to them when another one is free. */
  busySecs: 60,
  /** Seconds per headland turn, per tool/machine change, and before a new look at an idle field. */
  turnSecs: 2.2,
  swapSecs: 1.6,
  waitSecs: 2.5,
  /** Farmhand ghosts only render near the camera focus (m). */
  ghostRange: 62,
  /** Hold a field ring this long to reassign its farmhand. */
  holdSecs: 0.55,
  /** Offline: hands earn this share for up to baseHours, +hoursPer per Night Shift level. */
  offline: { share: 0.35, baseHours: 3, hoursPer: 1.5, maxLevel: 4, minSecs: 90 },
  /** Farm level each Night Shift level needs (index = the level bought): 3 and 4 wait for L14/L16. */
  nightGate: [0, 0, 0, 14, 16],
  /** Night Shift track cost: 5k x 3.5^L. */
  nightBase: 5000,
  nightGrowth: 3.5,
};

/** The eight farmhands (original names), in hire order. Tint colours the ghost machine. */
export const HANDS: Array<{ name: string; avatar: string; tint: number; css: string }> = [
  { name: 'Rosa', avatar: '👩‍🌾', tint: 0xc9e4ff, css: '#5b9bd5' },
  { name: 'Bram', avatar: '🧔', tint: 0xffd9c9, css: '#e07a5f' },
  { name: 'Juno', avatar: '👩', tint: 0xd8ffd0, css: '#4fb06d' },
  { name: 'Otto', avatar: '👴', tint: 0xf2d9ff, css: '#a26fd1' },
  { name: 'Mika', avatar: '🧑', tint: 0xfff2b8, css: '#d9a31a' },
  { name: 'Wren', avatar: '👧', tint: 0xc9fff4, css: '#2bb5a3' },
  { name: 'Tilly', avatar: '👵', tint: 0xffd0e4, css: '#d9608f' },
  { name: 'Pip', avatar: '👦', tint: 0xe2e2ff, css: '#6a76d9' },
];

/** Bunkhouse plot layout (offsets from the `bunkhouse` plot centre). */
export const BUNK = {
  /** Cabin footprint centre and size. */
  house: { dx: -1, dz: 2.5, w: 7, d: 5 },
  /** Pay pads in a row in front of the cabin, 8 m apart (a parked combine reaches one only). */
  hirePad: { dx: -1, dz: -6.5 },
  nightPad: { dx: 7, dz: -6.5 },
  chaserPad: { dx: -9, dz: -6.5 },
  /** The Chaser cart parks east of the cabin, nose to the road. */
  park: { dx: 8, dz: 1, heading: 0 },
};

/** Chaser cart: L8, $40k. Holds 1.5 tanks; drives alongside the combine on the stubble side. */
export const CHASER = {
  level: 8,
  price: 40000,
  capMul: 1.5,
  color: 0x5b9bd5,
  colorDark: 0x3f7cb8,
  /** Trailer axle beside the combine: lateral (m, at least) and along (m from the combine pivot). */
  lat: 5.4,
  latPad: 1.7,
  along: -1.2,
  /** Tractor rear axle to trailer axle when straight. */
  reach: TRACTOR.hitchBack + 3.2,
  drawbar: 3.2,
  /** Docked: trailer within this of its spot and heading within dockAngle. */
  dockDist: 2.4,
  dockAngle: 0.55,
  /** Combine tank -> cart, and cart -> pit (seconds for a full load). */
  pourSecs: UNLOAD.secs,
  dumpSecs: 2.6,
  tipSecs: 0.6,
  /** No harvesting for this long: take the grain to the pit (or go home empty). */
  idleLeave: 5,
  /** Yield to the player's machine when it is this close ahead. */
  yieldDist: 5.5,
  /** Waypoint reached within this (m). */
  waypoint: 3.2,
};

export const hireCost = (n: number): number | null => (n >= 0 && n < CREW.hire.length ? CREW.hire[n] : null);
export const nightCost = (level: number): number => Math.round(CREW.nightBase * Math.pow(CREW.nightGrowth, level));
/** Hours of offline work at a Night Shift level (4 -> 12). */
/** Farm level needed to buy Night Shift level `level` (1..maxLevel). */
export const nightGate = (level: number): number => CREW.nightGate[Math.max(0, Math.min(level, CREW.nightGate.length - 1))];
export const offlineHours = (level: number): number => CREW.offline.baseHours + CREW.offline.hoursPer * Math.max(0, Math.min(CREW.offline.maxLevel, level));

/** Upgrade levels that set a hand's machines (shared with the player's). */
export interface CrewLevels {
  toolbar: number;
  header: number;
  engine: number;
  tank: number;
}

export interface HandSpeeds {
  tillW: number;
  harvestW: number;
  /** m/s while working. */
  till: number;
  harvest: number;
  cap: number;
}

export function handSpeeds(lv: CrewLevels): HandSpeeds {
  const e = engineMult(lv.engine) * CREW.speed;
  return {
    tillW: WIDTHS[Math.min(lv.toolbar, WIDTHS.length - 1)],
    harvestW: WIDTHS[Math.min(lv.header, WIDTHS.length - 1)],
    till: TRACTOR.move.workSpeed * e,
    harvest: COMBINE.move.workSpeed * e,
    cap: tankCap(lv.tank),
  };
}

/** Round trip field -> Sell Pit -> field for a hand's combine (s), plus the unload. */
export function tripSecs(gateX: number, gateZ: number, pitX: number, pitZ: number, engine: number): number {
  const d = (Math.abs(gateX - pitX) + Math.abs(gateZ - pitZ)) * 1.05;
  return (2 * d) / (COMBINE.move.roadSpeed * engineMult(engine)) + UNLOAD.augerSecs + UNLOAD.secs;
}

export interface RateField {
  cells: number;
  /** Cells along a row and rows across (field-local). */
  along: number;
  across: number;
  trip: number;
}

/** Seconds a hand needs for one full cycle on a field, and the money it makes per cycle. */
export function handCycle(f: RateField, crop: CropDef, price: number, lv: CrewLevels): { secs: number; net: number } {
  const s = handSpeeds(lv);
  const pass = (w: number, v: number) => Math.ceil(f.across / w) * (f.along / v + CREW.turnSecs);
  const till = pass(s.tillW, s.till) + CREW.swapSecs;
  const seed = pass(s.tillW, s.till) + CREW.swapSecs;
  const units = f.cells * crop.yield * (1 + BUMPER.chance * (BUMPER.mult - 1));
  const trips = Math.max(1, Math.ceil(units / s.cap));
  const harvest = pass(s.harvestW, s.harvest) + CREW.swapSecs + trips * f.trip;
  // the ripening tide follows the sowing order: harvest starts when the first cells
  // are ripe (or once the seeder is done) and cannot finish before the last cell ripens
  const start = Math.max(crop.growSecs, seed);
  const end = Math.max(start + harvest, seed + crop.growSecs + f.trip);
  const secs = till + end;
  const net = units * price * CREW.combo * (1 - CREW.wage) - f.cells * crop.seed;
  return { secs, net };
}

/**
 * The average player on the same field (balance reference, DESIGN §16 crew): full
 * machine speed, a HOT-ish combo (×1.25 average), an A grade (+10%), no wage.
 */
export const AVG_PLAYER = { combo: 1.25, grade: 1.1 };

/** $/s an average player makes running one field through whole cycles (the crew cap's yardstick). */
export function playerRate(f: RateField, crop: CropDef, price: number, lv: CrewLevels): number {
  const e = engineMult(lv.engine);
  const tillW = WIDTHS[Math.min(lv.toolbar, WIDTHS.length - 1)];
  const harvW = WIDTHS[Math.min(lv.header, WIDTHS.length - 1)];
  const pass = (w: number, v: number) => Math.ceil(f.across / w) * (f.along / v + CREW.turnSecs * 0.5);
  const till = pass(tillW, TRACTOR.move.workSpeed * e) + CREW.swapSecs;
  const seed = pass(tillW, TRACTOR.move.workSpeed * e) + CREW.swapSecs;
  const units = f.cells * crop.yield * (1 + BUMPER.chance * (BUMPER.mult - 1));
  const trips = Math.max(1, Math.ceil(units / tankCap(lv.tank)));
  const harvest = pass(harvW, COMBINE.move.workSpeed * e) + CREW.swapSecs + trips * f.trip;
  const start = Math.max(crop.growSecs, seed);
  const end = Math.max(start + harvest, seed + crop.growSecs + f.trip);
  const secs = till + end;
  const net = units * price * AVG_PLAYER.combo * AVG_PLAYER.grade - f.cells * crop.seed;
  return secs > 0 ? Math.max(0, net / secs) : 0;
}

/** Expected $/s of one hand on a field: area x value / cycle time at 70% speed. */
export function handRate(f: RateField, crop: CropDef, price: number, lv: CrewLevels): number {
  const c = handCycle(f, crop, price, lv);
  return c.secs > 0 ? Math.max(0, c.net / c.secs) : 0;
}

/** Offline earnings: every hand at `share` of its rate, for at most the Night Shift hours. */
export function offlineEarnings(ratesPerSec: number[], awaySecs: number, nightLevel: number): { secs: number; coins: number } {
  const secs = Math.max(0, Math.min(awaySecs, offlineHours(nightLevel) * 3600));
  let r = 0;
  for (const x of ratesPerSec) if (Number.isFinite(x) && x > 0) r += x;
  return { secs, coins: Math.floor(r * CREW.offline.share * secs) };
}
