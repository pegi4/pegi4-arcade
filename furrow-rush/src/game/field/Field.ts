// One field as structure-of-arrays (DESIGN §8.1). Pure: no three.js, so the
// node sim and tests use the same class as the game.
import { CROPS, overripeFactor, ripeHoldSecs, type CropDef } from '../config/crops.ts';
import { OPS } from './ops.ts';
import { FLAG, NO_PLANT, STAGE, STAGE_COUNT, type CropId, type FieldId, type FieldPhase, type Grade, type OpId } from '../state.ts';
import { buildMask, type FieldLayout } from '../world/layout.ts';

export class Field {
  readonly id: FieldId;
  readonly layout: FieldLayout;
  readonly x0: number;
  readonly z0: number;
  readonly w: number;
  readonly h: number;
  /** Rect size (w*h); masked cells are included but never change. */
  readonly n: number;
  /** Real cells (mask = 1). */
  readonly cells: number;
  readonly axis: 'x' | 'z';
  readonly index: number;
  readonly mask: Uint8Array;
  readonly stage: Uint8Array;
  readonly flags: Uint8Array;
  readonly sow: Float32Array;
  readonly track: Uint8Array;
  /** Cell -> crop instance index (-1 when masked) and back. */
  readonly inst: Int32Array;
  readonly cellOf: Int32Array;

  crop: CropId | null = null;
  /** Crop the seeder will sow next (crop strip choice). */
  selCrop: CropId = 'wheat';
  lastCrop: CropId = 'wheat';
  /** Field clock in seconds (advances by dt x growth rate while owned). */
  clock = 0;
  owned = false;
  cycle = 0;
  /** Current growth-rate product (set by the fields system each frame). */
  rate = 1;

  readonly counts = new Int32Array(STAGE_COUNT);
  ripeCount = 0;
  overCount = 0;
  sowMin = NO_PLANT;
  sowMax = -NO_PLANT;

  /** Grading of the op being worked now. */
  gradeOp: OpId | null = null;
  swept = 0;
  changed = 0;
  /** Grades of this cycle: cultivate and sow average into gradeBonus. */
  gradeTill: Grade | null = null;
  gradeSow: Grade | null = null;
  gradeBonus = 0;
  lastGrade: Grade | null = null;
  /** Harvested value of this cycle (for the harvest grade payout). */
  cycleValue = 0;

  /** Dirty ranges for the renderer (texels and crop instances). */
  texMin = 0;
  texMax = -1;
  instMin = 0;
  instMax = -1;
  /** Cells cut this frame (for the cut-stalk pool), ring buffer. */
  readonly cut = new Int32Array(64);
  cutN = 0;

  /** FINISH wave. */
  waveOp: OpId | null = null;
  waveT = 0;
  readonly waveList: Int32Array;
  waveLen = 0;
  waveIdx = 0;

  constructor(layout: FieldLayout, index: number) {
    this.id = layout.id;
    this.layout = layout;
    this.index = index;
    this.x0 = layout.x0;
    this.z0 = layout.z0;
    this.w = layout.w;
    this.h = layout.h;
    this.n = layout.w * layout.h;
    this.axis = layout.axis;
    this.mask = buildMask(layout);
    this.stage = new Uint8Array(this.n);
    this.flags = new Uint8Array(this.n);
    this.sow = new Float32Array(this.n).fill(NO_PLANT);
    this.track = new Uint8Array(this.n);
    this.inst = new Int32Array(this.n).fill(-1);
    let c = 0;
    for (let i = 0; i < this.n; i++) if (this.mask[i]) this.inst[i] = c++;
    this.cells = c;
    this.cellOf = new Int32Array(c);
    for (let i = 0; i < this.n; i++) if (this.inst[i] >= 0) this.cellOf[this.inst[i]] = i;
    this.waveList = new Int32Array(this.n);
    this.recount();
  }

  get cropDef(): CropDef {
    return CROPS[this.crop ?? this.selCrop] ?? CROPS.wheat;
  }

  get cx(): number {
    return this.x0 + this.w / 2;
  }
  get cz(): number {
    return this.z0 + this.h / 2;
  }
  get radius(): number {
    return Math.hypot(this.w, this.h) / 2;
  }

  contains(x: number, z: number, pad = 0): boolean {
    return x >= this.x0 - pad && x < this.x0 + this.w + pad && z >= this.z0 - pad && z < this.z0 + this.h + pad;
  }

  /** Cell index at a world point, or -1. */
  cellAt(x: number, z: number): number {
    const cx = Math.floor(x - this.x0);
    const cz = Math.floor(z - this.z0);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    const i = cz * this.w + cx;
    return this.mask[i] ? i : -1;
  }

  markTex(i: number): void {
    if (this.texMax < this.texMin) {
      this.texMin = this.texMax = i;
    } else {
      if (i < this.texMin) this.texMin = i;
      if (i > this.texMax) this.texMax = i;
    }
  }

  private markInst(i: number): void {
    const k = this.inst[i];
    if (k < 0) return;
    if (this.instMax < this.instMin) {
      this.instMin = this.instMax = k;
    } else {
      if (k < this.instMin) this.instMin = k;
      if (k > this.instMax) this.instMax = k;
    }
  }

  setStage(i: number, s: number): void {
    const old = this.stage[i];
    if (old === s) return;
    this.counts[old]--;
    this.counts[s]++;
    this.stage[i] = s;
    this.markTex(i);
  }

  setFlag(i: number, bit: number, on: boolean): void {
    const f = this.flags[i];
    const nf = on ? f | bit : f & ~bit;
    if (nf === f) return;
    this.flags[i] = nf;
    this.markTex(i);
    if (bit & (FLAG.BUMPER | FLAG.EATEN | FLAG.FLAT)) this.markInst(i);
  }

  plant(i: number, at: number): void {
    this.sow[i] = at;
    if (at < this.sowMin) this.sowMin = at;
    if (at > this.sowMax) this.sowMax = at;
    this.markInst(i);
  }

  clearPlant(i: number): void {
    this.sow[i] = NO_PLANT;
    this.markInst(i);
    if (this.cutN < this.cut.length) this.cut[this.cutN++] = i;
  }

  /** Growth of a cell: <0 none, 0..1 growing, >=1 ripe. */
  growth(i: number): number {
    const s = this.sow[i];
    if (s >= NO_PLANT) return -1;
    return (this.clock - s) / this.cropDef.growSecs;
  }

  isRipe(i: number): boolean {
    return this.stage[i] === STAGE.SOWN && this.growth(i) >= 1;
  }

  /** Full recount of stages and ripeness (load, and round-robin once a second). */
  recount(): void {
    this.counts.fill(0);
    let ripe = 0;
    let over = 0;
    let mn = NO_PLANT;
    let mx = -NO_PLANT;
    const grow = this.cropDef.growSecs;
    const hold = ripeHoldSecs(this.cropDef);
    for (let i = 0; i < this.n; i++) {
      if (!this.mask[i]) continue;
      this.counts[this.stage[i]]++;
      const s = this.sow[i];
      if (this.stage[i] !== STAGE.SOWN || s >= NO_PLANT) continue;
      if (s < mn) mn = s;
      if (s > mx) mx = s;
      const age = this.clock - s;
      if (age >= grow) ripe++;
      if (age >= grow + hold) over++;
    }
    this.ripeCount = ripe;
    this.overCount = over;
    this.sowMin = mn;
    this.sowMax = mx;
  }

  /** What the field needs next. */
  phase(): FieldPhase {
    const c = this.counts;
    const open = c[STAGE.GRASS] + c[STAGE.STUBBLE];
    if (c[STAGE.SOWN] === 0) return c[STAGE.TILLED] > 0 && open === 0 ? 'seed' : open > 0 ? 'till' : 'seed';
    if (c[STAGE.TILLED] > 0) return 'seed';
    return this.ripeCount > 0 ? 'harvest' : 'grow';
  }

  /** 0..1 of the op that the phase asks for. */
  progress(phase: FieldPhase = this.phase()): number {
    const c = this.counts;
    const n = this.cells;
    if (phase === 'till') return 1 - (c[STAGE.GRASS] + c[STAGE.STUBBLE]) / n;
    if (phase === 'seed') return c[STAGE.SOWN] / n;
    if (phase === 'harvest') return 1 - c[STAGE.SOWN] / n;
    return this.sowMax > -NO_PLANT ? Math.min(1, (this.clock - this.sowMin) / this.cropDef.growSecs) : 0;
  }

  /** Seconds until the first cell is ripe (growing fields). */
  ripeIn(): number {
    if (this.sowMin >= NO_PLANT) return 0;
    return Math.max(0, this.sowMin + this.cropDef.growSecs - this.clock);
  }

  /** Seconds until the oldest ripe cell starts losing yield (0 once it has). */
  spoilIn(): number {
    if (this.sowMin >= NO_PLANT) return 0;
    const c = this.cropDef;
    return Math.max(0, this.sowMin + c.growSecs + ripeHoldSecs(c) - this.clock);
  }

  /** Yield the oldest cell has lost to overripeness (0..0.5). */
  spoilLoss(): number {
    if (this.sowMin >= NO_PLANT) return 0;
    const c = this.cropDef;
    return 1 - overripeFactor(c, (this.clock - this.sowMin) / c.growSecs);
  }

  /** Clock value at which the last sown cell turns ripe (offline no-spoil clamp). */
  latestRipeMoment(): number {
    if (this.sowMax <= -NO_PLANT) return this.clock;
    return this.sowMax + this.cropDef.growSecs;
  }

  /** Remaining cells the op accepts, for FINISH. */
  remaining(op: OpId): number {
    const c = this.counts;
    if (op === 'cultivate') return c[STAGE.GRASS] + c[STAGE.STUBBLE];
    if (op === 'sow') return c[STAGE.TILLED];
    if (op === 'harvest') return c[STAGE.SOWN];
    return OPS.get(op)?.remaining?.(this) ?? 0;
  }

  /** Every cell to a state (new game, sanitize fallback). */
  reset(stage: number, crop: CropId | null, ripe: boolean): void {
    this.crop = crop;
    for (let i = 0; i < this.n; i++) {
      this.flags[i] = 0;
      this.track[i] = 0;
      this.sow[i] = NO_PLANT;
      this.stage[i] = this.mask[i] ? stage : 0;
    }
    if (ripe && crop) {
      const grow = CROPS[crop].growSecs;
      for (let i = 0; i < this.n; i++) {
        if (!this.mask[i]) continue;
        this.stage[i] = STAGE.SOWN;
        // a slight tide so the start field shimmers in a wave
        this.sow[i] = this.clock - grow - (i % this.w) * 0.02;
      }
    }
    this.recount();
    this.dirtyAll();
  }

  dirtyAll(): void {
    this.texMin = 0;
    this.texMax = this.n - 1;
    this.instMin = 0;
    this.instMax = this.cells - 1;
  }

  /** Keep float32 sow times precise: shift the clock and every sow value. */
  rebase(): void {
    if (this.clock < 1e6) return;
    const shift = Math.floor(this.clock) - 1000;
    this.clock -= shift;
    for (let i = 0; i < this.n; i++) if (this.sow[i] < NO_PLANT) this.sow[i] -= shift;
    this.recount();
    this.dirtyAll();
  }
}
