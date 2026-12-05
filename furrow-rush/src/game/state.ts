// Shared ids and plain types used across systems. Pure (no three.js, no DOM).

export type CropId = 'wheat' | 'canola' | 'corn' | (string & { __crop?: never });
export type FieldId = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8';
export type VehicleId = 'tractor' | 'combine' | (string & { __veh?: never });
export type ToolId = 'cultivator' | 'seeder' | (string & { __tool?: never });
export type TrackId = 'header' | 'toolbar' | 'tank' | 'engine' | (string & { __track?: never });
export type OpId = 'cultivate' | 'sow' | 'harvest' | (string & { __op?: never });

/** Cell stages (DESIGN §8.1). Ripe is derived from growth, never stored. */
export const STAGE = { GRASS: 0, STUBBLE: 1, TILLED: 2, SOWN: 3, WINDROW: 4, FLAT: 5 } as const;
export const STAGE_COUNT = 6;

/** Cell flag bits. All reserved now so M2 modules never edit Field.ts. */
export const FLAG = {
  FERT: 1 << 0,
  SPRAYED: 1 << 1,
  WEEDY: 1 << 2,
  BUMPER: 1 << 3,
  SWATH: 1 << 4,
  EATEN: 1 << 5,
  PERFECT: 1 << 6,
  RESERVED: 1 << 7,
  /** Storm-flattened crop (M2 sky): yields 50%. The stage stays SOWN so harvest and counters still work. */
  FLAT: 1 << 7,
} as const;

/** "No plant" sentinel for Field.sow. */
export const NO_PLANT = 1e9;

/** What a field needs next. */
export type FieldPhase = 'till' | 'seed' | 'grow' | 'harvest';

export type Grade = 'S' | 'A' | 'B';
