// Cell operations (DESIGN §8.3). An implement's working line visits cells; the op
// decides whether a cell can change and changes it. M2 adds spray/spread/mow/bale
// through registerOp from its own system init.
import { BUMPER } from '../config/economy.ts';
import { CROPS, overripeFactor } from '../config/crops.ts';
import { FLAG, STAGE, type CropId, type OpId } from '../state.ts';
import { hash3 } from '../util.ts';
import type { Field } from './Field.ts';

export interface OpCtx {
  /** Units the receiving tank can still take (harvest). */
  room: number;
  /** Harvest only this crop (the tank already holds it); null: any. */
  lock?: CropId | null;
  /** Crop the seeder sows when the field has none yet. */
  crop: CropId;
  /** Running totals for this frame (written by ops). */
  units: number;
  bumpers: number;
  /** Harvest units lost to overripeness (for the "-$" warning float). */
  lost: number;
  seedCost: number;
  /** Product of registered yield modifiers for a cell. */
  yieldMod(field: Field, i: number): number;
}

export interface CellOp {
  id: OpId;
  accepts(field: Field, i: number, ctx: OpCtx): boolean;
  /** Changes the cell; returns harvested units (0 for non-harvest ops). */
  apply(field: Field, i: number, ctx: OpCtx): number;
  /** M2 ops: cells still to work on the field (FINISH wave + FIELD DONE). M1 ops use Field.remaining. */
  remaining?(field: Field): number;
  /** M2 ops: the FIELD DONE banner title and confetti colour. */
  done?: { title: string; color: number };
  /** M2 ops: work pay per changed cell (default WORK_PAY.perCell; 0 pays nothing). */
  pay?: number;
  /** M2 ops: the FIELD DONE banner title ("FIELD SPRAYED") when `done` is not given. */
  doneText?: string;
}

export const OPS = new Map<string, CellOp>();

export function registerOp(op: CellOp): void {
  OPS.set(op.id, op);
}

export const cultivate: CellOp = {
  id: 'cultivate',
  accepts: (f, i) => f.owned && f.mask[i] === 1 && (f.stage[i] === STAGE.GRASS || f.stage[i] === STAGE.STUBBLE),
  apply(f, i) {
    f.setStage(i, STAGE.TILLED);
    f.setFlag(i, FLAG.SWATH, false);
    f.setFlag(i, FLAG.PERFECT, false);
    f.track[i] = 0;
    return 0;
  },
};

export const sow: CellOp = {
  id: 'sow',
  accepts: (f, i) => f.owned && f.mask[i] === 1 && f.stage[i] === STAGE.TILLED,
  apply(f, i, ctx) {
    if (!f.crop) {
      // first seed of a new cycle locks the crop
      f.crop = CROPS[ctx.crop] ? ctx.crop : 'wheat';
      f.cycle++;
    }
    f.setStage(i, STAGE.SOWN);
    f.plant(i, f.clock);
    f.track[i] = 0;
    f.setFlag(i, FLAG.BUMPER, hash3(f.index + 1, i, f.cycle) < BUMPER.chance);
    ctx.seedCost += f.cropDef.seed;
    return 0;
  },
};

export const harvest: CellOp = {
  id: 'harvest',
  accepts: (f, i, ctx) => f.owned && ctx.room > 0 && (!ctx.lock || ctx.lock === f.crop) && f.stage[i] === STAGE.SOWN && f.growth(i) >= 1,
  apply(f, i, ctx) {
    const c = f.cropDef;
    const bumper = (f.flags[i] & FLAG.BUMPER) !== 0;
    const full = c.yield * (bumper ? BUMPER.mult : 1) * ctx.yieldMod(f, i);
    const u = full * overripeFactor(c, f.growth(i));
    if (bumper) ctx.bumpers++;
    ctx.units += u;
    ctx.lost += full - u;
    ctx.room -= u;
    f.setStage(i, STAGE.STUBBLE);
    f.setFlag(i, FLAG.BUMPER, false);
    f.setFlag(i, FLAG.SWATH, true);
    f.clearPlant(i);
    if (f.counts[STAGE.SOWN] === 0 && f.crop) {
      f.lastCrop = f.crop;
      f.crop = null;
    }
    return u;
  },
};

registerOp(cultivate);
registerOp(sow);
registerOp(harvest);

/** Which op a tool runs. M2 implements map to their own ops. */
export const TOOL_OP: Record<string, OpId> = { cultivator: 'cultivate', seeder: 'sow', header: 'harvest' };
