// Typed event bus. Listener arrays are fixed after init and payload objects are
// reused by the emitters, so emitting allocates nothing (DESIGN §13.3).
import type { CropId, FieldId, Grade, OpId, ToolId, TrackId, VehicleId } from './state.ts';

export interface CellsChanged {
  field: FieldId;
  op: OpId;
  vehicle: VehicleId;
  cells: number;
  units: number;
  bumpers: number;
  /** Cells of a FINISH wave (not the player's own work). */
  finish: boolean;
  x: number;
  z: number;
}
export interface FieldDone {
  field: FieldId;
  op: OpId;
  grade: Grade;
  efficiency: number;
  crop: CropId | null;
}
export interface Harvested {
  field: FieldId;
  crop: CropId;
  units: number;
  value: number;
}
export interface VehicleEvt {
  vehicle: VehicleId;
}
export interface Unloaded {
  vehicle: VehicleId;
  sink: string;
  units: number;
  value: number;
  crop: CropId | null;
}
export interface Sold {
  money: number;
  units: number;
  crop: CropId | null;
  x: number;
  z: number;
  /** The tank emptied: this was the end of the load. */
  done: boolean;
  /** Who sold it when not the player at the pit: 'crew' (farmhands: no daily/trophy
   * credit), 'silo' and 'depot' (automatic trickles). */
  src?: string;
}
/** The farm caught up after an absence (load or a hidden tab coming back). */
export interface CaughtUp {
  secs: number;
}
export interface LevelUp {
  level: number;
  unlocks: string[];
}
export interface Bought {
  kind: 'field' | (string & { __k?: never });
  id: string;
  price: number;
}
export interface Upgraded {
  track: TrackId;
  level: number;
  max: boolean;
}
export interface VehicleEntered {
  vehicle: VehicleId;
  field: FieldId | null;
}
export interface ToolSwapped {
  vehicle: VehicleId;
  tool: ToolId | null;
}
export interface PadEvt {
  pad: string;
}
export interface ComboStep {
  step: number;
  mult: number;
  label: string;
  count: number;
}
export interface ComboBreak {
  count: number;
}
export interface GoalDone {
  index: number;
  reward: number;
  text: string;
}
/** M2 market: a contract order shipped. */
export interface OrderDone {
  kind: string;
  crop: string;
  units: number;
  pay: number;
  streak: number;
}
export interface Earned {
  amount: number;
  src: string;
}
/** A pass that earned PERFECT ROW (any op). */
export interface PerfectRow {
  field: FieldId;
  op: OpId;
}
/** Crop Almanac: a crop reached a new mastery star. */
export interface Mastery {
  crop: CropId;
  stars: number;
  /** Stars over all crops. */
  total: number;
}

/** Bales module: a bale dropped out of the baler. */
export interface BaleMade {
  field: FieldId;
  x: number;
  z: number;
  /** Lifetime bales made. */
  total: number;
}
/** Bales module: bales sold at the Bale Barn (one event per bale). */
export interface BalesSold {
  bales: number;
  money: number;
  /** The stack is empty: this was the last bale of the load. */
  done: boolean;
}

/**
 * M2 module milestones for trophies and dailies (one generic event so modules stay
 * decoupled): 'stormSaved', 'crows' (scared off), 'train' (a full freight train left).
 */
export interface Feat {
  kind: string;
  n: number;
}

export interface Events {
  cellsChanged: CellsChanged;
  fieldDone: FieldDone;
  harvested: Harvested;
  tankFull: VehicleEvt;
  unloaded: Unloaded;
  sold: Sold;
  earned: Earned;
  levelUp: LevelUp;
  bought: Bought;
  upgraded: Upgraded;
  vehicleEntered: VehicleEntered;
  vehicleActive: VehicleEvt;
  toolSwapped: ToolSwapped;
  padEnter: PadEvt;
  padLeave: PadEvt;
  comboStep: ComboStep;
  comboBreak: ComboBreak;
  goalDone: GoalDone;
  baleMade: BaleMade;
  balesSold: BalesSold;
  orderDone: OrderDone;
  feat: Feat;
  perfectRow: PerfectRow;
  mastery: Mastery;
  caughtUp: CaughtUp;
  /** Game: a hidden tab is visible again after `secs`. */
  resumed: CaughtUp;
}

type Listener<K extends keyof Events> = (p: Events[K]) => void;

export class Bus {
  private map: { [K in keyof Events]?: Listener<K>[] } = {};

  on<K extends keyof Events>(k: K, fn: Listener<K>): () => void {
    const list = (this.map[k] ??= []) as Listener<K>[];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit<K extends keyof Events>(k: K, p: Events[K]): void {
    const list = this.map[k] as Listener<K>[] | undefined;
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](p);
  }
}
