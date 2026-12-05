// Goal chain (DESIGN §7). Pure data; systems/goals.ts evaluates it.
import type { CropId, FieldId, TrackId, VehicleId } from '../state.ts';

export type GoalKind =
  | { k: 'harvestField'; field: FieldId }
  | { k: 'sell' }
  | { k: 'buyField'; field: FieldId }
  | { k: 'tillField'; field: FieldId }
  | { k: 'seedField'; field: FieldId }
  | { k: 'upgrade'; track: TrackId; level: number }
  | { k: 'grade'; grade: 'S' | 'A' }
  | { k: 'combo'; step: number }
  | { k: 'sowCrop'; crop: CropId }
  | { k: 'harvestUnits'; n: number; crop?: CropId }
  | { k: 'earn'; n: number }
  | { k: 'maxWidth' }
  | { k: 'anyUpgrade' };

export interface GoalDef {
  text: string;
  icon: string;
  goal: GoalKind;
  reward: number;
  /** Machine the goal wants (its dock chip pulses when another one is driven). */
  vehicle?: VehicleId;
}

export const GOAL_CHAIN: GoalDef[] = [
  { text: 'Harvest Home Patch', icon: '🌾', goal: { k: 'harvestField', field: 'F1' }, reward: 50, vehicle: 'combine' },
  { text: 'Sell your grain at the pit', icon: '💰', goal: { k: 'sell' }, reward: 50, vehicle: 'combine' },
  { text: 'Buy Creek Strip', icon: '🏷️', goal: { k: 'buyField', field: 'F2' }, reward: 60 },
  { text: 'Till Home Patch', icon: 'svg:tractor', goal: { k: 'tillField', field: 'F1' }, reward: 60, vehicle: 'tractor' },
  { text: 'Seed Home Patch', icon: '🌱', goal: { k: 'seedField', field: 'F1' }, reward: 60, vehicle: 'tractor' },
  { text: 'Harvest Creek Strip', icon: '🌾', goal: { k: 'harvestField', field: 'F2' }, reward: 80, vehicle: 'combine' },
  { text: 'Upgrade the Header', icon: '🔧', goal: { k: 'upgrade', track: 'header', level: 1 }, reward: 100 },
  { text: 'Get an S grade', icon: '⭐', goal: { k: 'grade', grade: 'S' }, reward: 150 },
  { text: 'Hit a HOT combo', icon: '🔥', goal: { k: 'combo', step: 2 }, reward: 100 },
  { text: 'Buy Mill Row', icon: '🏷️', goal: { k: 'buyField', field: 'F3' }, reward: 200 },
  { text: 'Sow canola', icon: '🌼', goal: { k: 'sowCrop', crop: 'canola' }, reward: 200, vehicle: 'tractor' },
  { text: 'Upgrade the Grain Tank twice', icon: '🛢️', goal: { k: 'upgrade', track: 'tank', level: 2 }, reward: 300 },
  { text: 'Harvest 2,000 grain', icon: '🌾', goal: { k: 'harvestUnits', n: 2000 }, reward: 400, vehicle: 'combine' },
  { text: 'Buy Long Acre', icon: '🏷️', goal: { k: 'buyField', field: 'F4' }, reward: 600 },
  { text: 'Sow corn', icon: '🌽', goal: { k: 'sowCrop', crop: 'corn' }, reward: 800, vehicle: 'tractor' },
  { text: 'Hit ON FIRE', icon: '🔥', goal: { k: 'combo', step: 3 }, reward: 1000 },
  { text: 'Earn $50k in total', icon: '💰', goal: { k: 'earn', n: 50000 }, reward: 3000 },
  { text: 'Buy Hill Patch', icon: '🏷️', goal: { k: 'buyField', field: 'F5' }, reward: 5000 },
  { text: 'Reach 12 m on any width', icon: '📏', goal: { k: 'maxWidth' }, reward: 10000 },
  { text: 'Buy Big Sky', icon: '🏷️', goal: { k: 'buyField', field: 'F8' }, reward: 50000 },
];

/** Dashed road path and ghost hints show for the first goals only. */
export const PATH_GOALS = 5;

/** Generated goals after the chain: reward scales with farm level. */
export const genReward = (level: number) => Math.round(150 * Math.pow(1.45, level));

/** Tutorial hint bits in the goals slice's `hintsSeen`. */
export const HINT_UTURN = 1;
