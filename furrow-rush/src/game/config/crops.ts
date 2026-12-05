import { PAL } from './palette.ts';
import type { CropId } from '../state.ts';

export interface CropDef {
  id: CropId;
  name: string;
  icon: string;
  /** Farm level that unlocks it. */
  level: number;
  growSecs: number;
  /** Grain units per cell. */
  yield: number;
  /** $ per unit at base price. */
  price: number;
  /** $ per sown cell. */
  seed: number;
  young: number;
  ripe: number;
  over: number;
  /** Bright flower/cob colour for the marked geometry parts. */
  accent: number;
  /** Growth range (0..1) where the accent parts show (canola flowers). */
  accentFrom: number;
  accentTo: number;
  /** Tuft height in metres at full growth. */
  height: number;
  /** M2 crops: extra GLSL for the crop vertex shader (declarations, and a chunk run after the growth code on `transformed`). */
  shader?: CropShader;
}

export interface CropShader {
  head: string;
  body: string;
  uniforms: Record<string, { value: unknown }>;
}

// null prototype: CROPS['constructor'] / ['__proto__'] / ['toString'] are undefined,
// so every `CROPS[id]` guard in the save sanitizers really checks for a crop
export const CROPS: Record<string, CropDef> = Object.assign(Object.create(null) as Record<string, CropDef>, {
  wheat: { id: 'wheat', name: 'Wheat', icon: '🌾', level: 1, growSecs: 45, yield: 1, price: 3, seed: 0, young: PAL.wheatYoung, ripe: PAL.wheatRipe, over: PAL.wheatOver, accent: PAL.wheatRipe, accentFrom: 2, accentTo: 3, height: 0.85 },
  canola: { id: 'canola', name: 'Canola', icon: '🌼', level: 3, growSecs: 150, yield: 1, price: 5, seed: 1, young: PAL.canolaYoung, ripe: PAL.canolaRipe, over: PAL.canolaOver, accent: PAL.canolaFlower, accentFrom: 0.6, accentTo: 0.9, height: 0.95 },
  corn: { id: 'corn', name: 'Corn', icon: '🌽', level: 5, growSecs: 300, yield: 1.5, price: 5, seed: 2, young: PAL.cornYoung, ripe: PAL.cornRipe, over: PAL.cornOver, accent: PAL.cornCob, accentFrom: 0.55, accentTo: 99, height: 1.7 },
});

/** A real crop id (never an Object.prototype key). */
export const isCropId = (k: unknown): k is CropId => typeof k === 'string' && Object.hasOwn(CROPS, k);

/** Ripe lasts max(90 s, 1.5 x grow); overripe lasts the same again. */
export const ripeHoldSecs = (c: CropDef) => Math.max(90, 1.5 * c.growSecs);
/** Overripe yield floor. */
export const OVERRIPE_FLOOR = 0.5;

/** Yield factor for a cell at growth g (g >= 1 is ripe). */
export function overripeFactor(c: CropDef, g: number): number {
  const hold = ripeHoldSecs(c) / c.growSecs;
  if (g <= 1 + hold) return 1;
  const k = Math.min(1, (g - 1 - hold) / hold);
  return 1 - (1 - OVERRIPE_FLOOR) * k;
}

/** Profit per cell, for sorting the crop strip. Slower crops pay more per cell but
 *  less per second: they trade money for fewer tractor trips on a big farm.
 *  (Tuned with tools/sim pacing: wheat 45 s/$3, canola 150 s/$5, corn 300 s/$5 x1.5.) */
export const cropValue = (c: CropDef) => c.yield * c.price - c.seed;
