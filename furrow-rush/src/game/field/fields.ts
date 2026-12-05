// Fields system (order 300): per-field clocks, sweeping implement lines through the
// op registry, FINISH waves, grades, Perfect Rows, feedback batching and rendering.
import * as THREE from 'three';
import { CROPS } from '../config/crops';
import { BUMPER, FIELD_ECON, FINISH, FLUSH_SECS, PERFECT_ROW, WORK_PAY, gradeOf } from '../config/economy';
import { PAL } from '../config/palette';
import { ASSIST } from '../config/vehicles';
import type { CellsChanged, FieldDone } from '../bus';
import type { GameCtx, Worker } from '../ctx';
import type { System } from '../registry';
import { decodeCells, encodeCells, sowFromG8 } from '../save/cells';
import { clampNum, isObj, strList } from '../save/sanitize';
import type { SaveData } from '../save/schema';
import { NO_PLANT, STAGE, type FieldId, type Grade, type OpId } from '../state';
import { mmss } from '../util';
import type { Field } from './Field';
import { CutStalks, FieldRender } from './fieldRender';
import { OPS, type CellOp, type OpCtx } from './ops';
import { sweepQuad, type SweepVisitor } from './sweep';

interface FieldsSlice {
  owned: FieldId[];
  tutorialArcs: number;
}

const IDS = new Set<string>(FIELD_ECON.map((f) => f.id));
const GRADE_NUM: Record<string, number> = { B: 1, A: 2, S: 3 };
const NUM_GRADE: Array<Grade | null> = [null, 'B', 'A', 'S'];
/** Remaining cells glow above this progress. */
const GLOW_AT = 0.85;
/**
 * Past this progress, stray leftover cells within `reach` m of the implement's ends
 * are swept up as the machine passes (no circling for the last specks).
 */
const MAGNET = { at: 0.9, reach: 3 };
const OP_DONE: Record<string, string> = { cultivate: 'FIELD TILLED', sow: 'FIELD SEEDED', harvest: 'FIELD HARVESTED' };
/** Till/seed grades pay at harvest: say so on the banner. */
const GRADE_NOTE: Record<string, string> = { S: '+20% at harvest', A: '+10% at harvest', B: '' };

interface Batch {
  cells: number;
  units: number;
  bumpers: number;
  seed: number;
  t: number;
  x: number;
  z: number;
  op: OpId | null;
  passBumpers: number;
  /** Till/seed cash earned since the last flush (credited at the flush). */
  pay: number;
  /** Harvest value lost to overripe cells since the last "-$" float, and time since it. */
  lost: number;
  lostT: number;
  /** Row tally: what this pass made so far (units, $ with combo, seed spend). */
  passUnits: number;
  passValue: number;
  passSeed: number;
  passBumps: number;
  tallyText: string;
  /** A pass is running (its tally may show). */
  live: boolean;
}

const TIERS = ['tier0', 'tier1', 'tier2', 'tier3', 'tier4'] as const;
const _coinAt = new THREE.Vector3();

export function fieldsSystem(): System<FieldsSlice> {
  let ctx: GameCtx;
  let st: FieldsSlice;
  const renders: FieldRender[] = [];
  let cut: CutStalks;
  let recountT = 0;
  let recountI = 0;
  let hudT = 0;
  const batches: Batch[] = [];
  const evt: CellsChanged = { field: 'F1', op: 'harvest', vehicle: 'combine', cells: 0, units: 0, bumpers: 0, finish: false, x: 0, z: 0 };
  const doneEvt: FieldDone = { field: 'F1', op: 'harvest', grade: 'B', efficiency: 1, crop: null };
  const perfEvt = { field: 'F1' as FieldId, op: 'harvest' as OpId };
  let waveWorker: Array<Worker | null> = [];
  /** Purchase sweep: haze front per field (-0.1 locked .. 1.2 open). */
  let reveal: Float32Array;
  let glow: Float32Array;
  /** Till/seed cash a field's current op has paid so far (the FIELD TILLED payout). */
  let opPay: Float32Array;
  const dist = new Float32Array(4096);

  const opCtx: OpCtx = {
    room: 0,
    crop: 'wheat',
    units: 0,
    bumpers: 0,
    lost: 0,
    seedCost: 0,
    yieldMod(f, i) {
      let m = 1;
      const mods = ctx.fields.yieldMods;
      for (let k = 0; k < mods.length; k++) m *= mods[k](f, i);
      return m;
    },
  };

  // sweep visitor state (no closures per frame)
  let vField: Field;
  let vOp: CellOp;
  let vWorker: Worker;
  let vChanged = 0;
  let vSwept = 0;
  const visitor: SweepVisitor = {
    visit(i, inner) {
      if (inner) vSwept++;
      if (!vOp.accepts(vField, i, opCtx)) return;
      vOp.apply(vField, i, opCtx);
      vChanged++;
    },
  };
  // wheel-track visitor
  let tField: Field;
  const trackVisitor: SweepVisitor = {
    visit(i) {
      const s = tField.stage[i];
      if (s === STAGE.SOWN || tField.track[i] >= 220) return;
      tField.track[i] = 220;
      tField.markTex(i);
    },
  };

  /** Cells the op can still change: M2 ops count their own (CellOp.remaining). */
  function remaining(f: Field, op: OpId): number {
    const o = OPS.get(op);
    return o?.remaining ? o.remaining(f) : f.remaining(op);
  }

  /** A start-ripe field (the neighbour's crop) stays freshly ripe until its first cell is cut. */
  function holdsRipe(f: Field): boolean {
    return f.cycle === 0 && FIELD_ECON[f.index].startsRipe && f.counts[STAGE.SOWN] === f.cells;
  }

  function defaults(f: Field): void {
    const e = FIELD_ECON[f.index];
    if (e.startsRipe) f.reset(STAGE.SOWN, 'wheat', true);
    else f.reset(STAGE.STUBBLE, null, false);
  }

  function load(data: SaveData): void {
    for (const f of ctx.fields.list) {
      const s = data.fields[f.id];
      f.owned = st.owned.includes(f.id);
      if (!s) {
        defaults(f);
        continue;
      }
      const crop = s.crop === null ? null : CROPS[s.crop] ? s.crop : undefined;
      const dec = decodeCells(s.cells, f.n);
      if (!dec || crop === undefined) {
        // damaged or unknown: stubble for owned fields, the ripe start for F1/F2
        f.clock = s.clock;
        if (f.owned || !FIELD_ECON[f.index].startsRipe) f.reset(STAGE.STUBBLE, null, false);
        else defaults(f);
        continue;
      }
      f.clock = s.clock;
      f.crop = crop;
      f.selCrop = CROPS[s.sel] ? s.sel : 'wheat';
      f.lastCrop = CROPS[s.last] ? s.last : 'wheat';
      f.cycle = s.cycle;
      f.gradeTill = NUM_GRADE[s.gt] ?? null;
      f.gradeSow = NUM_GRADE[s.gs] ?? null;
      f.gradeBonus = s.gb;
      const grow = f.cropDef.growSecs;
      for (let i = 0; i < f.n; i++) {
        if (!f.mask[i]) continue;
        let stg = dec.stage[i];
        if (stg > STAGE.FLAT) stg = 0;
        f.stage[i] = stg;
        f.flags[i] = dec.flags[i];
        f.sow[i] = stg === STAGE.SOWN && crop ? sowFromG8(dec.g8[i], f.clock, grow) : NO_PLANT;
        if (stg === STAGE.SOWN && f.sow[i] >= NO_PLANT) f.stage[i] = STAGE.TILLED;
      }
      if (!crop) for (let i = 0; i < f.n; i++) if (f.stage[i] === STAGE.SOWN) f.stage[i] = STAGE.TILLED;
      f.recount();
      f.dirtyAll();
    }
  }

  function batchFor(k: number): Batch {
    while (batches.length <= k) batches.push({ cells: 0, units: 0, bumpers: 0, seed: 0, t: 0, x: 0, z: 0, op: null, pay: 0, lost: 0, lostT: 0, passBumpers: 0, passUnits: 0, passValue: 0, passSeed: 0, passBumps: 0, tallyText: '', live: false });
    return batches[k];
  }

  function emitCells(f: Field, op: OpId, w: Worker, cells: number, units: number, bumpers: number, finish: boolean, x: number, z: number): void {
    evt.field = f.id;
    evt.op = op;
    evt.vehicle = w.vehicle;
    evt.cells = cells;
    evt.units = units;
    evt.bumpers = bumpers;
    evt.finish = finish;
    evt.x = x;
    evt.z = z;
    ctx.bus.emit('cellsChanged', evt);
  }

  function effects(op: OpId, w: Worker, cells: number, f: Field): void {
    const p = ctx.fx.particles;
    const n = Math.min(10, cells);
    for (let k = 0; k < n; k++) {
      const t = Math.random();
      const x = w.ax + (w.bx - w.ax) * t;
      const z = w.az + (w.bz - w.az) * t;
      if (op === 'cultivate') {
        p.emit('clod', x, 0.2, z, 3, 0, 0, Math.random() < 0.5 ? PAL.clod : PAL.tilled);
        if (Math.random() < 0.35) p.emit('dust', x, 0.3, z, 1);
      } else if (op === 'sow') {
        if (Math.random() < 0.6) p.emit('seed', x, 0.35, z, 1);
      } else if (op === 'harvest') {
        p.emit('chaff', x, 0.6, z, 1, 0, 0, f.cropDef.ripe);
      }
    }
    if (op === 'cultivate') ctx.sfx.crunch();
    else if (op === 'sow') ctx.sfx.tick();
    else if (op === 'harvest') ctx.sfx.tsk();
  }

  function startPass(w: Worker): void {
    w.passCells = 0;
    w.passSwept = 0;
    w.passMin = 1e9;
    w.passMax = -1e9;
    const k = ctx.fields.workers.indexOf(w);
    const b = batchFor(k);
    b.passBumpers = 0;
    b.passUnits = 0;
    b.passValue = 0;
    b.live = true;
    b.passSeed = 0;
    b.passBumps = 0;
  }

  /** The row tally pops into the row's result: $ with the combo applied. */
  function popTally(k: number): void {
    const b = batchFor(k);
    const o = ctx.fx.overlay;
    b.live = false;
    if (!o.holding(k)) return;
    const tier = TIERS[Math.min(4, ctx.hud.draft.comboStep)];
    const big = b.passValue >= 1;
    o.release(k, big ? `+$${Math.round(b.passValue)}` : '', tier);
    if (big) ctx.sfx.coin();
    if (b.passSeed >= 1) o.text(b.x, 1.6, b.z, `-$${Math.round(b.passSeed)} seed`, 'bad', 0.35);
    b.tallyText = '';
  }

  function endPass(w: Worker, k: number): void {
    popTally(k);
    const f = w.field;
    if (!f || w.passCells < PERFECT_ROW.minCells || !w.op) return;
    const extent = f.axis === 'x' ? f.w : f.h;
    const cover = (w.passMax - w.passMin + 0.7) / extent;
    const overlap = w.passSwept > 0 ? 1 - w.passCells / w.passSwept : 1;
    const b = batchFor(k);
    if (b.passBumpers >= 3) {
      ctx.fx.overlay.text(w.ax, 2.4, w.az, 'TRIPLE BUMPER!', 'perfect', 1.3);
      ctx.sfx.jackpot();
      bonusUnits(w, BUMPER.tripleBonus);
    }
    if (cover >= PERFECT_ROW.cover && overlap < PERFECT_ROW.maxOverlap) {
      const mx = (w.ax + w.bx) / 2;
      const mz = (w.az + w.bz) / 2;
      // say it in money: harvest bonus units ride in the tank at the crop's price
      const cash = w.op === 'harvest' ? PERFECT_ROW.units * ctx.economy.price(f.crop ?? f.lastCrop) : PERFECT_ROW.cash;
      ctx.fx.overlay.text(mx, 2.4, mz, `PERFECT ROW +$${Math.round(cash)}`, 'perfect', 0.85);
      ctx.sfx.combo(6);
      ctx.fx.particles.emit('sparkle', mx, 0.8, mz, 10);
      if (w.op === 'harvest') bonusUnits(w, PERFECT_ROW.units);
      else ctx.economy.earn(PERFECT_ROW.cash, 'perfect');
      perfEvt.field = f.id;
      perfEvt.op = w.op;
      ctx.bus.emit('perfectRow', perfEvt);
    }
  }

  /** Bonus units ride in the tank as value only (they never take tank space). */
  function bonusUnits(w: Worker, units: number): void {
    const tank = ctx.storage.tankOf(w.vehicle);
    const f = w.field;
    if (!tank || !f) return;
    const crop = tank.crop ?? f.crop ?? f.lastCrop;
    const v = units * ctx.economy.price(crop);
    tank.value += v;
    tank.neutral += v / Math.max(0.05, ctx.economy.marketMult(crop));
  }

  function startWave(f: Field, op: OpId, w: Worker): void {
    const o = OPS.get(op)!;
    opCtx.room = w.room;
    opCtx.lock = w.op === 'harvest' ? w.lock : null;
    let n = 0;
    const cx = (w.ax + w.bx) / 2;
    const cz = (w.az + w.bz) / 2;
    for (let i = 0; i < f.n; i++) {
      if (!f.mask[i] || !o.accepts(f, i, opCtx)) continue;
      f.waveList[n++] = i;
    }
    if (!n) return;
    for (let k = 0; k < n; k++) {
      const i = f.waveList[k];
      const x = f.x0 + (i % f.w) + 0.5;
      const z = f.z0 + Math.floor(i / f.w) + 0.5;
      dist[k] = (x - cx) ** 2 + (z - cz) ** 2;
    }
    // insertion sort by distance (n is at most 5% of a field)
    for (let a = 1; a < n; a++) {
      const vi = f.waveList[a];
      const vd = dist[a];
      let b = a - 1;
      while (b >= 0 && dist[b] > vd) {
        f.waveList[b + 1] = f.waveList[b];
        dist[b + 1] = dist[b];
        b--;
      }
      f.waveList[b + 1] = vi;
      dist[b + 1] = vd;
    }
    f.waveOp = op;
    f.waveT = 0;
    f.waveLen = n;
    f.waveIdx = 0;
    waveWorker[f.index] = w;
    // FINISH reads as a golden wave rolling over the field, not as more text
    ctx.fx.waves.spawn(cx, cz, f.radius * 1.6, FINISH.secs + 0.3, 0xffe27a, 1);
    ctx.sfx.whoosh();
  }

  function stepWave(f: Field, dt: number): void {
    const op = f.waveOp!;
    const o = OPS.get(op)!;
    const w = waveWorker[f.index]!;
    f.waveT += dt;
    const target = Math.min(f.waveLen, Math.ceil((f.waveLen * f.waveT) / FINISH.secs));
    opCtx.room = w.room;
    opCtx.lock = w.op === 'harvest' ? w.lock : null;
    opCtx.crop = w.crop;
    opCtx.units = 0;
    opCtx.bumpers = 0;
    opCtx.lost = 0;
    opCtx.seedCost = 0;
    let cells = 0;
    let lx = 0;
    let lz = 0;
    while (f.waveIdx < target) {
      const i = f.waveList[f.waveIdx++];
      if (!o.accepts(f, i, opCtx)) continue;
      o.apply(f, i, opCtx);
      cells++;
      lx = f.x0 + (i % f.w) + 0.5;
      lz = f.z0 + Math.floor(i / f.w) + 0.5;
      if (cells < 6) ctx.fx.particles.emit(op === 'cultivate' ? 'clod' : op === 'sow' ? 'seed' : 'chaff', lx, 0.3, lz, 2, 0, 0, op === 'harvest' ? f.cropDef.ripe : -1);
      if (cells < 3) ctx.fx.particles.emit('sparkle', lx, 0.4, lz, 1);
    }
    w.room = opCtx.room;
    const seedCost = opCtx.seedCost;
    if (cells) {
      emitCells(f, op, w, cells, opCtx.units, opCtx.bumpers, true, lx, lz);
      const b = batchFor(ctx.fields.workers.indexOf(w));
      if (op !== 'harvest') workPay(f, b, cells, o);
      b.cells += cells;
      b.units += opCtx.units;
      b.bumpers += opCtx.bumpers;
    }
    // charged after the cells event, like the live path: a Seed Crate refund lands first
    // and is taken straight back, so it is free seed, never cash
    if (seedCost > 0) ctx.economy.spendUpTo(seedCost);
    if (f.waveIdx >= f.waveLen || (op === 'harvest' && w.room <= 0)) {
      f.waveOp = null;
      waveWorker[f.index] = null;
      checkDone(f, op);
    }
  }

  function checkDone(f: Field, op: OpId): void {
    if (remaining(f, op) > 0) return;
    if (f.gradeOp !== op && f.swept === 0) return;
    const eff = f.swept > 0 ? Math.min(1, f.changed / f.swept) : 1;
    const g = gradeOf(eff);
    f.lastGrade = g.grade;
    if (op === 'cultivate') f.gradeTill = g.grade;
    else if (op === 'sow') {
      f.gradeSow = g.grade;
      f.gradeBonus = (gradeOf(gradeEff(f.gradeTill)).bonus + g.bonus) / 2;
    }
    let bonus = 0;
    if (op === 'harvest') {
      bonus = Math.round(f.cycleValue * g.bonus);
      if (bonus > 0) ctx.economy.earn(bonus, 'grade');
      f.gradeTill = f.gradeSow = null;
      f.gradeBonus = 0;
      f.cycleValue = 0;
    }
    f.gradeOp = null;
    f.swept = 0;
    f.changed = 0;
    // till/seed: what the whole field paid, counted up on the banner and over the field
    const pay = op === 'harvest' ? 0 : Math.round(opPay[f.index]);
    opPay[f.index] = 0;
    doneEvt.field = f.id;
    doneEvt.op = op;
    doneEvt.grade = g.grade;
    doneEvt.efficiency = eff;
    doneEvt.crop = f.crop ?? f.lastCrop;
    celebrate(f, op, g.grade, bonus, pay);
    ctx.bus.emit('fieldDone', doneEvt);
  }

  const gradeEff = (g: Grade | null) => (g === 'S' ? 0.9 : g === 'A' ? 0.8 : 0);

  function celebrate(f: Field, op: OpId, grade: Grade, bonus: number, pay: number): void {
    const j = ctx.fx.juice;
    j.hitstop(60);
    j.shake(0.4);
    j.haptic([30, 40, 60]);
    // pull back onto the field itself, not the vehicle at its edge
    ctx.cam.pullBack(9, 1.2, f.cx, f.cz);
    ctx.sfx.fanfare();
    const color = op === 'harvest' ? f.cropDef.ripe : op === 'sow' ? PAL.wheatYoung : PAL.tilled;
    ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 40);
    ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 20, 0, 0, color);
    const name = FIELD_ECON[f.index].name;
    const ext = OPS.get(op);
    if (ext?.done) ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 20, 0, 0, ext.done.color);
    const note = op === 'harvest' ? (bonus > 0 ? `+$${bonus} grade bonus` : '') : OP_DONE[op] ? GRADE_NOTE[grade] : '';
    const sub = [name, pay > 0 ? `+$${pay} earned` : '', note].filter(Boolean).join(' • ');
    ctx.hud.banner(`${OP_DONE[op] ?? ext?.done?.title ?? ext?.doneText ?? 'FIELD DONE'} 100%`, sub, 'field', grade);
    if (pay > 0) {
      // after the PERFECT FIELD stamp has gone: both land mid-screen
      ctx.fx.overlay.text(f.cx, 3.2, f.cz, `+$${pay}`, 'tier4', grade === 'S' ? 1.3 : 0.2);
      ctx.fx.coins.toCounter(_coinAt.set(f.cx, 1, f.cz), ctx.camera, 10, ctx.clock.real);
      ctx.sfx.coin();
    }
    if (grade === 'S') ctx.hud.stamp('PERFECT FIELD', 'grade');
  }

  /** Till/seed cells pay a little cash (with the combo): booked now, credited at the flush. */
  function workPay(f: Field, b: Batch, cells: number, o: CellOp): void {
    const cash = cells * (o.pay ?? WORK_PAY.perCell) * ctx.economy.comboMult;
    b.pay += cash;
    b.passValue += cash;
    opPay[f.index] += cash;
  }

  function processWorker(w: Worker, k: number, dt: number): void {
    w.cells = 0;
    w.units = 0;
    w.bumpers = 0;
    if (!w.down || !w.op) {
      if (w.hasPrev) endPass(w, k);
      w.hasPrev = false;
      return;
    }
    if (!w.hasPrev) {
      w.pax = w.ax;
      w.paz = w.az;
      w.pbx = w.bx;
      w.pbz = w.bz;
      w.hasPrev = true;
      startPass(w);
      return;
    }
    const op = OPS.get(w.op);
    if (!op) return;
    const b = batchFor(k);
    opCtx.room = w.room;
    opCtx.lock = w.op === 'harvest' ? w.lock : null;
    opCtx.crop = w.crop;
    opCtx.units = 0;
    opCtx.bumpers = 0;
    opCtx.lost = 0;
    opCtx.seedCost = 0;
    const mnx = Math.min(w.ax, w.bx, w.pax, w.pbx) - 1;
    const mxx = Math.max(w.ax, w.bx, w.pax, w.pbx) + 1;
    const mnz = Math.min(w.az, w.bz, w.paz, w.pbz) - 1;
    const mxz = Math.max(w.az, w.bz, w.paz, w.pbz) + 1;
    let total = 0;
    for (const f of ctx.fields.list) {
      if (!f.owned || mxx < f.x0 || mnx > f.x0 + f.w || mxz < f.z0 || mnz > f.z0 + f.h) continue;
      vField = f;
      vOp = op;
      vWorker = w;
      vChanged = 0;
      vSwept = 0;
      const u0 = opCtx.units;
      const b0 = opCtx.bumpers;
      const l0 = opCtx.lost;
      sweepQuad(f, w.pax, w.paz, w.pbx, w.pbz, w.ax, w.az, w.bx, w.bz, ASSIST.inflate, visitor);
      if (vSwept === 0 && vChanged === 0) continue;
      if (!f.waveOp && remaining(f, w.op) <= f.cells * (1 - MAGNET.at)) magnet(f, w, op);
      if (f.gradeOp !== w.op) {
        f.gradeOp = w.op;
        f.swept = 0;
        f.changed = 0;
        opPay[f.index] = 0;
      }
      // a hard turn on the field is free: its overlap does not count against the grade
      f.swept += vSwept * w.gradeW;
      f.changed += Math.min(vChanged, vSwept) * w.gradeW;
      if (w.field !== f) {
        if (w.field) endPass(w, k);
        w.field = f;
        startPass(w);
      }
      w.passSwept += vSwept;
      w.passCells += vChanged;
      const along = f.axis === 'x' ? (w.ax + w.bx) / 2 : (w.az + w.bz) / 2;
      if (along < w.passMin) w.passMin = along;
      if (along > w.passMax) w.passMax = along;
      if (vChanged > 0) {
        const units = opCtx.units - u0;
        const bumps = opCtx.bumpers - b0;
        total += vChanged;
        w.cells += vChanged;
        w.units += units;
        w.bumpers += bumps;
        b.passBumpers += bumps;
        b.passBumps += bumps;
        if (w.op === 'harvest') {
          const price = ctx.economy.price(f.crop ?? f.lastCrop);
          b.passUnits += units;
          // the same value the tank books: price x combo x the field's grade bonus
          b.passValue += units * price * ctx.economy.comboMult * (1 + f.gradeBonus);
          b.lost += (opCtx.lost - l0) * price;
        } else workPay(f, b, vChanged, op);
        emitCells(f, w.op, w, vChanged, units, bumps, false, (w.ax + w.bx) / 2, (w.az + w.bz) / 2);
        effects(w.op, w, vChanged, f);
        if (bumps > 0) {
          ctx.sfx.crit();
          ctx.fx.particles.emit('sparkle', (w.ax + w.bx) / 2, 1, (w.az + w.bz) / 2, 8);
        }
        checkDone(f, w.op);
        if (!f.waveOp && remaining(f, w.op) > 0 && remaining(f, w.op) <= f.cells * (1 - FINISH.at) && (w.op !== 'harvest' || opCtx.room > 0)) startWave(f, w.op, w);
      }
    }
    void vWorker;
    w.room = opCtx.room;
    if (opCtx.seedCost > 0) {
      const paid = ctx.economy.spendUpTo(opCtx.seedCost);
      b.seed += paid;
      b.passSeed += paid;
    }
    if (total > 0) {
      b.cells += total;
      b.units += w.units;
      b.bumpers += w.bumpers;
      b.op = w.op;
    }
    b.x = (w.ax + w.bx) / 2;
    b.z = (w.az + w.bz) / 2;
    w.pax = w.ax;
    w.paz = w.az;
    w.pbx = w.bx;
    w.pbz = w.bz;
    void dt;
  }

  /** Leftover cells near the working line (past MAGNET.at): worked as if swept (grade-neutral). */
  function magnet(f: Field, w: Worker, op: CellOp): void {
    const r = w.width / 2 + MAGNET.reach;
    const cx = (w.ax + w.bx) / 2;
    const cz = (w.az + w.bz) / 2;
    const x0 = Math.max(0, Math.floor(cx - r - f.x0));
    const x1 = Math.min(f.w - 1, Math.floor(cx + r - f.x0));
    const z0 = Math.max(0, Math.floor(cz - r - f.z0));
    const z1 = Math.min(f.h - 1, Math.floor(cz + r - f.z0));
    const r2 = r * r;
    let n = 0;
    for (let z = z0; z <= z1; z++) {
      const dz = f.z0 + z + 0.5 - cz;
      for (let x = x0; x <= x1; x++) {
        const dx = f.x0 + x + 0.5 - cx;
        if (dx * dx + dz * dz > r2) continue;
        const i = z * f.w + x;
        if (!f.mask[i] || !op.accepts(f, i, opCtx)) continue;
        visitor.visit(i, true);
        if (n++ < 3) ctx.fx.particles.emit('sparkle', f.x0 + x + 0.5, 0.4, f.z0 + z + 0.5, 1);
      }
    }
  }

  /** Every FLUSH_SECS the row tally climbs (one live number that follows the line). */
  function flushBatch(b: Batch, k: number, dt: number): void {
    b.t += dt;
    if (b.t < FLUSH_SECS) return;
    b.t = 0;
    const o = ctx.fx.overlay;
    if (b.pay > 0) {
      ctx.economy.earn(b.pay, 'work');
      b.pay = 0;
    }
    if (b.cells > 0 && b.op) {
      const harvest = b.op === 'harvest';
      const text = harvest ? `+${Math.round(b.passUnits)}${b.passBumps > 0 ? ' ✦' : ''}` : `+$${Math.round(b.passValue)}`;
      // only a live pass shows a tally (late cells of a popped row must not revive it)
      if (b.live && text !== b.tallyText && text !== '+$0') {
        b.tallyText = text;
        o.hold(k, b.x, 2.6, b.z, text, TIERS[Math.min(4, ctx.hud.draft.comboStep)]);
        ctx.sfx.pop();
      }
      if (b.bumpers > 0) o.text(b.x, 3.4, b.z, `✦ BUMPER ×${BUMPER.mult}`, 'crit');
    }
    // overripe cells pay less: say how much the wait is costing (one float a second)
    b.lostT += FLUSH_SECS;
    if (b.lost >= 1 && b.lostT >= 1.2) {
      o.text(b.x, 1.2, b.z, `-$${Math.round(b.lost)} overripe`, 'bad', 0.25);
      b.lost = 0;
      b.lostT = 0;
    }
    b.seed = 0;
    b.cells = 0;
    b.units = 0;
    b.bumpers = 0;
  }

  function sweepTracks(): void {
    const fa = ctx.fields;
    for (let k = 0; k < fa.trackN; k++) {
      const o = k * 4;
      const x0 = fa.tracks[o], z0 = fa.tracks[o + 1], x1 = fa.tracks[o + 2], z1 = fa.tracks[o + 3];
      const f = fa.at(x1, z1);
      if (!f) continue;
      tField = f;
      // a 0.5 m line across the direction of travel
      const dx = x1 - x0;
      const dz = z1 - z0;
      const l = Math.hypot(dx, dz);
      if (l < 1e-4) continue;
      const px = (-dz / l) * 0.25;
      const pz = (dx / l) * 0.25;
      sweepQuad(f, x0 - px, z0 - pz, x0 + px, z0 + pz, x1 - px, z1 - pz, x1 + px, z1 + pz, 0, trackVisitor);
    }
    fa.trackN = 0;
  }

  function publishRings(): void {
    const rings = ctx.hud.draft.rings;
    rings.length = 0;
    // the field being worked has the dock chip's %: no ring on top of the action
    const v = ctx.garage.active();
    const wf = v.worker.field && v.worker.field.contains(v.kin.x, v.kin.z, 6) ? v.worker.field : v.fieldId ? ctx.fields.byId[v.fieldId] : null;
    for (const f of ctx.fields.list) {
      // ...unless its crop is spoiling: that warning always shows
      if (f === wf && f.phase() !== 'grow' && !(f.phase() === 'harvest' && f.overCount > 0)) continue;
      if (!f.owned) {
        // a small tag: the price lives on the field's pay pad label
        const e = FIELD_ECON[f.index];
        const open = ctx.unlocks.level >= e.level;
        rings.push({ id: f.id, icon: open ? '🏷️' : '🔒', text: open ? 'FOR SALE' : `Lv ${e.level}`, kind: 'sale', pct: open ? 1 : 0 });
        continue;
      }
      const ph = f.phase();
      if (ctx.fields.claimed.has(f.id) && !(ph === 'harvest' && f.overCount > 0)) {
        // a farmhand runs it: its progress, never a TILL/SEED/RIPE call to the player
        // (the crew tag under it names the hand; off screen it simply hides)
        const p = f.progress(ph);
        rings.push({ id: f.id, icon: ph === 'grow' || ph === 'harvest' ? f.cropDef.icon : ph === 'till' ? 'svg:tractor' : '🌱', text: ph === 'grow' ? mmss(f.ripeIn()) : `${Math.floor(p * 100)}%`, kind: 'crew', pct: p });
        continue;
      }
      const working = f.gradeOp !== null && f.progress(ph) > 0 && f.progress(ph) < 1;
      let text: string;
      let kind: 'work' | 'grow' | 'ripe' | 'over' | 'idle';
      let icon: string;
      const pct = f.progress(ph);
      if (ph === 'harvest') {
        // spoiling: orange HURRY with what it costs; the last minute of ripe counts down
        const over = f.overCount > 0;
        const left = f.spoilIn();
        icon = f.cropDef.icon;
        kind = over ? 'over' : 'ripe';
        text = over ? `HURRY -${Math.max(1, Math.round(f.spoilLoss() * 100))}%` : working ? `${Math.floor(pct * 100)}%` : left <= 60 ? `RIPE ${Math.ceil(left)}s` : 'RIPE!';
      } else if (ph === 'grow') {
        icon = f.cropDef.icon;
        kind = 'grow';
        text = mmss(f.ripeIn());
      } else {
        icon = ph === 'till' ? 'svg:tractor' : '🌱';
        kind = working ? 'work' : 'idle';
        text = working ? `${Math.floor(pct * 100)}%` : ph === 'till' ? 'TILL' : 'SEED';
      }
      rings.push({ id: f.id, icon, text, kind, pct });
    }
    ctx.hud.touch();
  }

  return {
    id: 'fields',
    order: 300,
    slice: {
      def: () => ({ owned: ['F1'], tutorialArcs: 3 }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const owned = strList<FieldId>(o.owned, IDS, 8, true);
        if (!owned.includes('F1')) owned.unshift('F1');
        return { owned, tutorialArcs: clampNum(o.tutorialArcs, 0, 3, true, 3) };
      },
    },
    init(c, state) {
      ctx = c;
      st = state;
      ctx.fields.tutorialArcs = st.tutorialArcs;
      load(ctx.save);
      for (const f of ctx.fields.list) renders.push(new FieldRender(ctx.scene, f));
      cut = new CutStalks(ctx.scene);
      waveWorker = ctx.fields.list.map(() => null);
      reveal = new Float32Array(ctx.fields.list.length);
      opPay = new Float32Array(ctx.fields.list.length);
      glow = new Float32Array(ctx.fields.list.length);
      for (const f of ctx.fields.list) reveal[f.index] = f.owned ? 1.2 : -0.1;
      ctx.bus.on('bought', (b) => {
        if (b.kind !== 'field') return;
        const f = ctx.fields.byId[b.id as FieldId];
        if (!f || f.owned) return;
        f.owned = true;
        if (!st.owned.includes(f.id)) st.owned.push(f.id);
        // a start-ripe field is freshly ripe the moment it is bought
        if (FIELD_ECON[f.index].startsRipe && f.counts[STAGE.SOWN] === f.cells && f.cycle === 0) f.reset(STAGE.SOWN, 'wheat', true);
        f.dirtyAll();
        // the haze lifts in a gold sweep and the camera shows the new field
        reveal[f.index] = 0;
        ctx.cam.pullBack(Math.min(16, 4 + f.radius * 0.5), 1.4, f.cx, f.cz);
        ctx.fx.waves.spawn(f.cx, f.cz, f.radius * 1.3, 1.2, 0xffd23f, 1);
      });
    },
    update(dt) {
      const list = ctx.fields.list;
      const rates = ctx.fields.growthRates;
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f.owned || holdsRipe(f)) continue;
        let r = 1;
        for (let k = 0; k < rates.length; k++) r *= rates[k](f);
        f.rate = r;
        f.clock += dt * r;
        if (f.clock > 1e6) f.rebase();
      }
      recountT += dt;
      if (recountT >= 0.25) {
        recountT = 0;
        list[recountI % list.length].recount();
        recountI++;
      }
      const ws = ctx.fields.workers;
      for (let k = 0; k < ws.length; k++) {
        processWorker(ws[k], k, dt);
        const b = batches[k];
        if (b) ctx.fx.overlay.moveHold(k, b.x, 2.6, b.z);
      }
      sweepTracks();
      for (let i = 0; i < list.length; i++) if (list[i].waveOp) stepWave(list[i], dt);
      for (let k = 0; k < batches.length; k++) flushBatch(batches[k], k, dt);
    },
    late(dt) {
      const fx = ctx.cam.focus;
      for (let i = 0; i < renders.length; i++) {
        const r = renders[i];
        const f = r.field;
        const d = Math.hypot(f.cx - fx.x, f.cz - fx.z) - f.radius;
        if (reveal[f.index] < 1.2 && f.owned) reveal[f.index] = Math.min(1.2, reveal[f.index] + dt / 1.3);
        // nearly done: the remaining cells of the op being worked glow
        const op = f.gradeOp;
        const p = op === 'cultivate' || op === 'sow' || op === 'harvest' ? f.progress(op === 'cultivate' ? 'till' : op === 'sow' ? 'seed' : 'harvest') : 0;
        const want = op && p > GLOW_AT && p < 1 ? 1 : 0;
        glow[f.index] += (want - glow[f.index]) * Math.min(1, dt * 4);
        r.sync(reveal[f.index], d > 70, glow[f.index], op === 'cultivate' ? 1 : op === 'sow' ? 2 : op === 'harvest' ? 3 : 0);
        // cut stalks for cells harvested this frame
        for (let k = 0; k < f.cutN; k++) {
          const c = f.cut[k];
          cut.spawn(f.x0 + (c % f.w) + 0.5, f.z0 + Math.floor(c / f.w) + 0.5, f.cropDef.ripe);
        }
        f.cutN = 0;
        ctx.fx.anchors.set('ring:' + f.id, f.cx, f.owned ? 2.2 : 1.2, f.cz);
      }
      cut.update(dt);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publishRings();
      }
    },
    save: () => ({ owned: st.owned, tutorialArcs: ctx.fields.tutorialArcs }),
    writeSave(data) {
      // field ids this build does not know (a newer build or module) are kept untouched (DESIGN §14)
      const prev = data.fields;
      data.fields = {};
      let kept = 0;
      for (const k in prev) if (!Object.hasOwn(ctx.fields.byId, k) && kept++ < 64) data.fields[k] = prev[k];
      for (const f of ctx.fields.list) {
        data.fields[f.id] = {
          crop: f.crop,
          sel: f.selCrop,
          last: f.lastCrop,
          clock: Math.round(f.clock * 100) / 100,
          cycle: f.cycle,
          gt: f.gradeTill ? GRADE_NUM[f.gradeTill] : 0,
          gs: f.gradeSow ? GRADE_NUM[f.gradeSow] : 0,
          gb: f.gradeBonus,
          cells: encodeCells(f),
        };
      }
    },
  };
}
