// Ascension Trials: what a season asks for before a New Season may begin. The
// numbers only; what runs them is systems/ascension.ts.
import { CARRY_TYPES, type CarryType } from './config';
import { clampNum, isObj, numMap } from './sanitize';
import type { Goods } from './spire';

export interface OfferDef {
  t: CarryType;
  /** Amount in the first season, and how much of it every step of GROWTH adds. */
  base: number;
  step: number;
  /** Where it comes from, and what has to be open for it (null: nothing). */
  from: string;
  needs: string | null;
}

/** The Grand Offering: every good there is, cheap ones first. */
export const OFFER: readonly OfferDef[] = [
  { t: 'log', base: 100, step: 1, from: 'Chop trees', needs: null },
  { t: 'plank', base: 100, step: 1, from: 'Logs become planks at the Sawmill', needs: null },
  { t: 'stone', base: 80, step: 0.9, from: 'Mine rocks, most of them in the Quarry', needs: 'quarry' },
  { t: 'brick', base: 50, step: 1.1, from: 'Stones become bricks at the Stonemason', needs: 'mason' },
  { t: 'meat', base: 25, step: 0.2, from: 'Raiders drop it', needs: null },
  { t: 'crystal', base: 30, step: 1.1, from: 'Mine crystals in the Crystal Caverns', needs: 'caverns' },
  { t: 'gem', base: 20, step: 1.2, from: 'Crystals become gems at the Jeweler', needs: 'jeweler' },
  { t: 'ore', base: 30, step: 1.1, from: 'Mine gold veins in Frostpeak', needs: 'frost' },
  { t: 'goldbar', base: 15, step: 1.4, from: 'Gold ore becomes bars at the Smelter', needs: 'smelter' },
  { t: 'obsidian', base: 20, step: 1.3, from: 'Mine spires in the Ember Wastes', needs: 'ember' },
  { t: 'rune', base: 10, step: 1.6, from: 'Obsidian becomes runes at the Runeforge', needs: 'runeforge' },
  { t: 'fish', base: 20, step: 1, from: 'Fish at the shore of the Coral Lagoon', needs: 'lagoon' },
  { t: 'pearl', base: 12, step: 1.2, from: 'Open oysters in the Coral Lagoon', needs: 'lagoon' },
];
export const OFFER_BY = Object.fromEntries(OFFER.map((d) => [d.t, d])) as Record<CarryType, OfferDef>;

/**
 * Offering steps by trial rank, measured with a bot that plays the real game: the
 * second and third season are where players get strong fast, later it levels off.
 * (A quarter to a third less than at first: defending the camp takes its share of a season.)
 */
const GROWTH = [0, 2.3, 4.5, 6.8, 8.9, 9.7, 10.3, 10.9, 11.4, 11.9, 12.3, 12.7, 13.1];
/** Trials stop growing at this rank. */
export const MAX_TRIAL = GROWTH.length - 1;

export const TRIAL = {
  gold: 350_000,
  /** More throughput from the third season on: this much per rank after the first. */
  goldStep: 0.9,
  /** Every vow point of the season makes it this much smaller. */
  goldVow: 1.1,
  wave: 10,
  waveStep: 1,
  /** Away gold counts up to this share of the gold trial. */
  away: 0.25,
};

/** A lost try: seconds of play until the next one, and what it takes off the Elder's HP. */
export const TRY = { cool: 300, hpPerLoss: 0.08, hpFloor: 0.6 };

/**
 * How hard the trials of a season are: one rank per finished season, as far as
 * the stars earned in them show the strength for it.
 */
export function trialRank(seasons: number, stars: number): number {
  return Math.max(0, Math.min(MAX_TRIAL, Math.floor(seasons), Math.round(1.6 * Math.log2(1 + Math.max(0, stars)))));
}

/** Two digits and zeros. */
function neat(n: number): number {
  const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1));
  return Math.round(n / p) * p;
}

/**
 * `price`: everything permanent on sale prices. Measured: 20 to 30% of the gold a
 * season makes by the time the other trials are done, with every vow on up to half.
 */
export function trialGold(rank: number, price: number, vows = 0): number {
  const n = (TRIAL.gold * (1 + TRIAL.goldStep * Math.max(0, rank - 1)) * Math.max(1, price)) / Math.pow(TRIAL.goldVow, vows);
  return neat(Math.min(1e15, Math.max(TRIAL.gold, n)));
}

export function trialWave(rank: number): number {
  return TRIAL.wave + TRIAL.waveStep * rank;
}

export function offerNeed(t: CarryType, rank: number): number {
  const d = OFFER_BY[t];
  const n = d.base * (1 + d.step * GROWTH[rank]);
  return Math.round(n / 5) * 5;
}

/** What is left of the Elder's HP after so many lost tries in a row. */
export function elderMercy(losses: number): number {
  return Math.max(TRY.hpFloor, 1 - TRY.hpPerLoss * losses);
}

/** 4:05 */
export function clock(secs: number): string {
  const s = Math.ceil(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- saves

export interface AscendMeta {
  /** Seasons finished when this season's trials were set (-1: not set yet). */
  season: number;
  rank: number;
  gold: number;
  /** Goods delivered to the Grand Offering. */
  in: Goods;
  /** Elder Dragons lost to in a row, and seconds of play until the next try. */
  losses: number;
  cool: number;
}

export function defaultAscend(): AscendMeta {
  return { season: -1, rank: 0, gold: 0, in: {}, losses: 0, cool: 0 };
}

/** The trials of a new season. */
export function freshAscend(seasons: number, stars: number): AscendMeta {
  const rank = trialRank(seasons, stars);
  return { ...defaultAscend(), season: seasons, rank, gold: trialGold(rank, 1) };
}

export function cleanAscend(raw: unknown): AscendMeta {
  const d = defaultAscend();
  if (!isObj(raw)) return d;
  d.season = clampNum(raw.season, -1, 1e6, true, -1);
  d.rank = clampNum(raw.rank, 0, MAX_TRIAL, true, 0);
  d.gold = clampNum(raw.gold, 0, 1e15, true, 0);
  d.in = numMap(raw.in, CARRY_TYPES, 0, 1e6, true) as Goods;
  d.losses = clampNum(raw.losses, 0, 1000, true, 0);
  d.cool = clampNum(raw.cool, 0, TRY.cool, false, 0);
  // a target that got lost is set again
  if (d.gold < 1) d.season = -1;
  return d;
}
