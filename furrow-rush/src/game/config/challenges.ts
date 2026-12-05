// Late-game chase (balance review): per-field par times and records, S-grade
// bounties, and the Harvest Festival prestige. Pure data + formulas (the sim imports it).
import { engineMult, COMBINE, TRACTOR, WIDTHS } from './vehicles.ts';

export const CHALLENGE = {
  /** Farm level that opens par times, records and bounties. */
  level: 6,
  /** Par = a clean serpentine at full work speed (rows x (length + headland) + U-turns), times this. */
  slack: 1.35,
  headland: 2,
  uturnSecs: 1.6,
  /** A run starts with the first cells of a pass that is at most this far along. */
  startBelow: 0.2,
  /** Fields smaller than this have no par (Home Patch is the tutorial field). */
  minCells: 300,
  /** Beat par: this share of what the run harvested (harvest), or of the field's crop value (till/sow). */
  parShare: { harvest: 0.15, cultivate: 0.05, sow: 0.05 } as Record<string, number>,
  /** S-grade bounty: this share of the field's crop value; a new one this long after the last. */
  bountyShare: 0.3,
  bountyGap: 45,
};

/** Seconds of a par run on a field of `along` x `across` cells for an op at upgrade levels. */
export function parSecs(op: string, along: number, across: number, header: number, toolbar: number, engine: number): number {
  const harvest = op === 'harvest';
  const w = WIDTHS[Math.min(harvest ? header : toolbar, WIDTHS.length - 1)];
  const v = (harvest ? COMBINE.move.workSpeed : TRACTOR.move.workSpeed) * engineMult(engine);
  const rows = Math.max(1, Math.ceil(across / w));
  return CHALLENGE.slack * ((rows * (along + CHALLENGE.headland)) / v + (rows - 1) * CHALLENGE.uturnSecs);
}

export const FESTIVAL = {
  /** Farm level that opens the festival (with Big Sky owned). */
  level: 15,
  /** The pad shows (locked) from this level. */
  showAt: 12,
  /** Every festival adds this to every crop price, for good. */
  bonus: 0.5,
  /** Hosting cost: base x 2^festivals held. */
  costBase: 250000,
  /** Seed money for the new farm, per festival held. */
  startMoney: 1500,
};

export const festivalCost = (held: number) => FESTIVAL.costBase * Math.pow(2, Math.max(0, held));
export const festivalMult = (held: number) => 1 + FESTIVAL.bonus * Math.max(0, held);
