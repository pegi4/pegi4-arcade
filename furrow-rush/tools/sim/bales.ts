// Bales module checks: the bale op and its chamber, the rack rules, the stack
// wobble calibration on the real steering + tractrix, the save slice (fuzz, M1
// saves without a bales slice) and a straw economics sanity check.
import { BALE_TRAILER, BALER, BALES, BARN_SALE, SWAY, baleValue, stackCap, tipAccel, trailerCost } from '../../src/game/config/bales.ts';
import { CROPS } from '../../src/game/config/crops.ts';
import { ASSIST, TRACTOR, WIDTHS } from '../../src/game/config/vehicles.ts';
import { Field } from '../../src/game/field/Field.ts';
import { OPS, registerOp, type OpCtx } from '../../src/game/field/ops.ts';
import { sweepQuad } from '../../src/game/field/sweep.ts';
import { balerWants, createBaleOp, defBales, newChamber, RigMotion, sanitizeBales, Sway, swathLeft } from '../../src/game/systems/baleLogic.ts';
import { FLAG, STAGE, type CropId } from '../../src/game/state.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { alignTrailer, tractrix } from '../../src/game/vehicles/hitch.ts';
import { kinParams, newKin, stepKin } from '../../src/game/vehicles/kinematics.ts';
import { FIELDS, MAP } from '../../src/game/world/layout.ts';
import { assert, type Suite } from './harness.ts';

const opCtx = (): OpCtx => ({ room: 1e9, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 });

/** A field harvested clean: every cell stubble with straw on it. */
function harvested(idx: number): Field {
  const f = new Field(FIELDS[idx], idx);
  f.owned = true;
  f.reset(STAGE.SOWN, 'wheat', true);
  const h = OPS.get('harvest')!;
  const c = opCtx();
  for (let i = 0; i < f.n; i++) if (f.mask[i] && h.accepts(f, i, c)) h.apply(f, i, c);
  f.recount();
  return f;
}

/** Drive a working line of width W over the whole field in strips along its row axis (like the baler would). */
function sweepField(f: Field, W: number, visit: (i: number) => void): void {
  const along = f.axis === 'x';
  const len = along ? f.w : f.h;
  const across = along ? f.h : f.w;
  const v = { visit: (i: number) => visit(i) };
  for (let s = 0; s * W < across; s++) {
    const c = s * W + W / 2;
    let p = -2;
    for (let q = -2 + 0.15; q <= len + 2; q += 0.15) {
      // line across travel at "p" (previous) and "q" (now)
      if (along) sweepQuad(f, f.x0 + p, f.z0 + c - W / 2, f.x0 + p, f.z0 + c + W / 2, f.x0 + q, f.z0 + c + W / 2, f.x0 + q, f.z0 + c - W / 2, 0.35, v);
      else sweepQuad(f, f.x0 + c - W / 2, f.z0 + p, f.x0 + c + W / 2, f.z0 + p, f.x0 + c + W / 2, f.z0 + q, f.x0 + c - W / 2, f.z0 + q, 0.35, v);
      p = q;
    }
  }
}

type Input = (t: number) => [number, number];

/** The real tractor steering + the bale trailer's tractrix + the stack spring. Returns bales spilled. */
function drive(n: number, input: Input, secs: number, engine = 1): { spills: number; maxW: number; lead: number } {
  const p = kinParams(TRACTOR.move, TRACTOR.move.roadSpeed * engine);
  const k = newKin(0, 0, 0);
  const tr = { x: 0, z: 0, heading: 0 };
  alignTrailer(tr, 0, -TRACTOR.hitchBack, 0, BALE_TRAILER.drawbar);
  const sw = new Sway();
  const m = new RigMotion();
  let spills = 0;
  let maxW = 0;
  /** Shortest time the WOBBLE warning showed before a spill. */
  let lead = Infinity;
  let warnAt = -1;
  const dt = 1 / 60;
  for (let t = 0; t < secs; t += dt) {
    const [h, th] = input(t);
    stepKin(k, p, h, th, dt);
    tractrix(tr, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, BALE_TRAILER.drawbar, k.heading, ASSIST.maxFold);
    m.step(dt, tr.x, tr.z, tr.heading);
    // the game resets the spring on a tool swap; skip the hitch settling
    const s = t > 0.5 ? sw.step(dt, m.aLat, n) : 0;
    if (Math.abs(sw.w) <= SWAY.warn) warnAt = -1;
    else if (warnAt < 0) warnAt = t;
    if (s > 0) lead = Math.min(lead, t - warnAt);
    spills += s;
    n -= s;
    maxW = Math.max(maxW, Math.abs(sw.w));
  }
  return { spills, maxW, lead };
}
/** Full speed, then a 45° bend in the road taken flat out. */
const bend45 = (th: number): Input => (t) => [t < 4 ? 0 : Math.PI / 4, th];
/** Full speed for 4 s, then the stick snaps 90° (a road junction taken flat out). */
const sharp90 = (th: number): Input => (t) => [t < 4 ? 0 : Math.PI / 2, th];
/** The thumb sweeps 90° over `secs`. */
const arc90 = (th: number, secs: number): Input => (t) => [t < 4 ? 0 : (Math.min(1, (t - 4) / secs) * Math.PI) / 2, th];
const flick180 = (th: number): Input => (t) => [t < 4 ? 0 : Math.PI, th];
/** Small steering corrections while cruising. */
const cruise = (th: number): Input => (t) => [Math.sin(t * 1.3) * 0.25, th];

export async function suite(t: Suite): Promise<void> {
  const ch = newChamber();
  registerOp(createBaleOp(ch, 0xf0d27a));
  const bale = OPS.get('bale')!;

  await t.test('bale op: eats only straw on stubble, 10 cells a bale, FIELD BALED at zero', () => {
    const f = harvested(2);
    const straw = swathLeft(f);
    assert(straw === f.cells, `harvest left straw on ${straw}/${f.cells} cells`);
    assert(f.remaining('bale') === straw, `remaining('bale') ${f.remaining('bale')} != ${straw} (CellOp.remaining hook)`);
    ch.cells = 0;
    ch.ready = 0;
    let n = 0;
    sweepField(f, 6, (i) => {
      if (bale.accepts(f, i, opCtx())) {
        bale.apply(f, i, opCtx());
        n++;
      }
    });
    assert(n === straw, `baled ${n} of ${straw} straw cells (gaps in the sweep)`);
    assert(f.remaining('bale') === 0, 'straw left after a full sweep');
    assert(ch.ready === Math.floor(straw / BALES.cellsPerBale) && ch.cells === straw % BALES.cellsPerBale, `chamber ${ch.ready} bales + ${ch.cells} cells for ${straw} cells`);
    assert(f.counts[STAGE.STUBBLE] === f.cells, 'baling changed the stage (must stay stubble for the cultivator)');
    // nothing else is touched: tilled, sown and straw-less cells are refused
    const g = new Field(FIELDS[0], 0);
    g.owned = true;
    g.reset(STAGE.TILLED, null, false);
    for (let i = 0; i < g.n; i++) if (g.mask[i]) g.setFlag(i, FLAG.SWATH, true);
    for (let i = 0; i < g.n; i++) assert(!bale.accepts(g, i, opCtx()), 'bale accepted a tilled cell');
    g.reset(STAGE.STUBBLE, null, false);
    for (let i = 0; i < g.n; i++) assert(!bale.accepts(g, i, opCtx()), 'bale accepted stubble without straw');
    g.owned = false;
    g.setFlag(0, FLAG.SWATH, true);
    assert(!bale.accepts(g, 0, opCtx()), 'bale worked a field that is not owned');
  });

  await t.test('rack rules: baler only on a fully harvested, untilled field with a bale of straw', () => {
    const f = harvested(1);
    assert(balerWants(f, swathLeft(f), false), 'baler not wanted on a harvested field');
    assert(!balerWants(f, swathLeft(f), true), 'skipped field still wants the baler');
    assert(!balerWants(f, BALES.cellsPerBale - 1, false), 'baler wanted for less than one bale of straw');
    // a cell still standing: wait for the combine
    const g = new Field(FIELDS[1], 1);
    g.owned = true;
    g.reset(STAGE.SOWN, 'wheat', true);
    const h = OPS.get('harvest')!;
    const c = opCtx();
    for (let i = 0; i < g.n - 20; i++) if (g.mask[i]) h.apply(g, i, c);
    g.recount();
    assert(!balerWants(g, swathLeft(g), false), 'baler wanted while crop still stands');
    // the cultivator ploughs the straw under: no baler afterwards
    const cult = OPS.get('cultivate')!;
    cult.apply(f, f.cellOf[0], opCtx());
    assert(!balerWants(f, swathLeft(f), false), 'baler wanted on a field already being tilled');
    assert((f.flags[f.cellOf[0]] & FLAG.SWATH) === 0, 'cultivate kept the straw');
  });

  await t.test('trailer stack: 8 -> 64 (+8 a level), upgrade prices climb', () => {
    assert(stackCap(0) === 8 && stackCap(BALE_TRAILER.maxLevel) === 64, `caps ${stackCap(0)}..${stackCap(BALE_TRAILER.maxLevel)}`);
    for (let l = 1; l < BALE_TRAILER.maxLevel; l++) assert(trailerCost(l) > trailerCost(l - 1), `cost ${l} not above ${l - 1}`);
    assert(stackCap(99) === 64 && stackCap(-3) === 8, 'cap not clamped');
    assert(BALES.pool >= 64 + BARN_SALE.pileMax + BALES.maxLoose + 24, 'bale pool too small for stack + pile + loose + flights');
  });

  await t.test('wobble: short stacks never spill, gentle driving never spills, flat-out turns tip tall stacks', () => {
    for (const n of [4, 8, SWAY.minTip - 1]) {
      for (const f of [sharp90(1), flick180(1), cruise(1)]) assert(drive(n, f, 9, 1.6).spills === 0, `${n} bales spilled (below the tip minimum)`);
    }
    for (const n of [16, 32, 64]) {
      const a = drive(n, cruise(1), 12);
      assert(a.spills === 0, `${n} bales: cruising with small corrections spilled ${a.spills} (w ${a.maxW.toFixed(2)})`);
      const b = drive(n, arc90(0.55, 1.2), 9);
      assert(b.spills === 0, `${n} bales: an eased 90° turn spilled ${b.spills} (w ${b.maxW.toFixed(2)})`);
      const c = drive(n, sharp90(0.4), 9);
      assert(c.spills === 0, `${n} bales: a slow sharp turn spilled ${c.spills}`);
    }
    const tall = drive(32, sharp90(1), 9);
    assert(tall.spills >= 2, `32 bales: a flat-out 90° only spilled ${tall.spills} (w ${tall.maxW.toFixed(2)})`);
    const flick = drive(24, flick180(1), 9);
    assert(flick.spills >= 1, `24 bales: a flat-out 180° flick spilled nothing (w ${flick.maxW.toFixed(2)})`);
    const top = drive(64, sharp90(1), 9);
    assert(top.spills >= 3 && top.spills <= 12, `64 bales: flat-out 90° spilled ${top.spills} (want a few, never the whole stack)`);
    // ordinary driving: a 45° bend at full stick and full engine never spills a mid stack
    for (const n of [12, 16, 24, 32]) {
      const r = drive(n, bend45(1), 9, 1.1);
      assert(r.spills === 0, `${n} bales: a flat-out 45° bend (9.9 m/s) spilled ${r.spills} (w ${r.maxW.toFixed(2)})`);
    }
    // and every spill comes after the WOBBLE warning has shown for a moment
    for (const r of [tall, flick, top]) assert(r.lead >= SWAY.tipLead - 0.02, `a spill came ${r.lead.toFixed(2)} s after the warning (want >= ${SWAY.tipLead})`);
    // taller is touchier
    assert(tipAccel(64) < tipAccel(32) && tipAccel(32) < tipAccel(16), 'tip acceleration does not fall with height');
  });

  await t.test('save slice: M1 saves (no slice) default, round trip, 1,000 garbage inputs stay valid', () => {
    const d = sanitizeBales(undefined, MAP.half);
    assert(JSON.stringify(d) === JSON.stringify(defBales()), 'missing slice does not give the default');
    const good = { stack: 23, chamber: 7, loose: [1.5, -2.25, 0.3, 40, 41, 1], looseVal: [10.5, 26.25], stackValue: 412.5, trailerLv: 3, made: 512, sold: 480, earned: 12000, skip: ['F2', 'F4'], hints: 5 };
    const rt = sanitizeBales(JSON.parse(JSON.stringify(good)), MAP.half);
    assert(JSON.stringify(rt) === JSON.stringify(good), `round trip changed the slice: ${JSON.stringify(rt)}`);
    // early-M2 saves without straw values: every bale is worth the old flat price
    const old = sanitizeBales({ stack: 12, chamber: 2, loose: [1, 2, 0, 3, 4, 0] }, MAP.half);
    assert(old.stackValue === 12 * BALES.price && old.looseVal.length === 2 && old.looseVal.every((v) => v === BALES.price), `old save values ${JSON.stringify(old)}`);
    const rnd = mulberry32(99);
    const junk = (): unknown => {
      const r = rnd();
      if (r < 0.1) return null;
      if (r < 0.2) return 'x'.repeat((rnd() * 5) | 0);
      if (r < 0.3) return rnd() * 1e9 - 5e8;
      if (r < 0.35) return NaN;
      if (r < 0.4) return Infinity;
      if (r < 0.5) return [junk(), junk(), junk(), junk()];
      if (r < 0.6) return { stack: junk(), loose: junk(), skip: junk() };
      return rnd() < 0.5;
    };
    for (let k = 0; k < 1000; k++) {
      const raw = rnd() < 0.5 ? junk() : { stack: junk(), chamber: junk(), loose: Array.from({ length: (rnd() * 40) | 0 }, junk), looseVal: junk(), stackValue: junk(), trailerLv: junk(), made: junk(), sold: junk(), earned: junk(), skip: [junk(), 'F3', 'F3', 'nope'], hints: junk() };
      const s = sanitizeBales(raw, MAP.half);
      assert(Number.isInteger(s.stack) && s.stack >= 0 && s.stack <= 64, `stack ${s.stack}`);
      assert(Number.isInteger(s.chamber) && s.chamber >= 0 && s.chamber < BALES.cellsPerBale, `chamber ${s.chamber}`);
      assert(Number.isInteger(s.trailerLv) && s.trailerLv >= 0 && s.trailerLv <= BALE_TRAILER.maxLevel, `trailerLv ${s.trailerLv}`);
      assert(s.loose.length % 3 === 0 && s.loose.length <= BALES.maxLoose * 3, `loose length ${s.loose.length}`);
      for (const v of s.loose) assert(Number.isFinite(v) && Math.abs(v) <= MAP.half, `loose value ${v}`);
      assert(s.looseVal.length * 3 === s.loose.length && s.looseVal.every((v) => Number.isFinite(v) && v >= 0), `looseVal ${s.looseVal}`);
      assert(Number.isFinite(s.stackValue) && s.stackValue >= 0, `stackValue ${s.stackValue}`);
      assert(new Set(s.skip).size === s.skip.length && s.skip.every((x) => /^F[1-8]$/.test(x)), `skip ${s.skip}`);
      for (const v of [s.made, s.sold, s.earned, s.hints]) assert(Number.isFinite(v) && v >= 0, `counter ${v}`);
      JSON.stringify(s);
    }
  });

  await t.test('straw economics: worth a trip, never better than the crop itself', () => {
    // one field's straw: bale it, collect it, haul it (round trips to the barn), sell it
    const straw = (idx: number, W: number, cap: number, cropId: CropId): { perMin: number; secs: number; money: number } => {
      const L = FIELDS[idx];
      let cells = 0;
      for (const m of new Field(L, idx).mask) cells += m;
      const len = L.axis === 'x' ? L.w : L.h;
      const across = L.axis === 'x' ? L.h : L.w;
      const passes = Math.ceil(across / W);
      const bale = passes * (len / TRACTOR.move.workSpeed + 1.5);
      const bales = Math.floor(cells / BALES.cellsPerBale);
      const collect = passes * (len / TRACTOR.move.roadSpeed + 2.5);
      const dist = Math.abs(L.gate.x - BARN_SALE.x) + Math.abs(L.gate.z - BARN_SALE.z) + 10;
      const trips = Math.ceil(bales / cap);
      const trip = (2 * dist) / TRACTOR.move.roadSpeed + Math.min(BARN_SALE.maxSecs, cap * BARN_SALE.gap) + 5;
      const secs = bale + collect + trips * trip + 2 * 0.45;
      const crop = CROPS[cropId];
      const money = bales * baleValue(crop.price, crop.yield) + cells * 0.5;
      return { perMin: (money / secs) * 60, secs, money };
    };
    // L5 (~10 min): Mill Row, 6 m toolbar, first trailer upgrade. Farm income then ~$2k/min (pacing).
    const a = straw(2, WIDTHS[1], stackCap(1), 'canola');
    // L8 (~30 min): Long Acre, 8 m toolbar, 3 upgrades. Farm income then ~$3k/min.
    const b = straw(3, WIDTHS[2], stackCap(3), 'corn');
    // base trailer on the same field: hauling 8 at a time is the bottleneck the upgrades fix
    const c = straw(2, WIDTHS[1], stackCap(0), 'canola');
    console.log(`      straw: Mill Row $${a.money.toFixed(0)} in ${a.secs.toFixed(0)} s = $${a.perMin.toFixed(0)}/min; Long Acre $${b.money.toFixed(0)} in ${b.secs.toFixed(0)} s = $${b.perMin.toFixed(0)}/min; 8-bale trailer $${c.perMin.toFixed(0)}/min`);
    assert(a.perMin > 0.2 * 2000 && a.perMin < 0.8 * 2000, `L5 straw $${a.perMin.toFixed(0)}/min vs farm $2k/min`);
    assert(b.perMin > 0.25 * 3000 && b.perMin < 1.0 * 3000, `L8 straw $${b.perMin.toFixed(0)}/min vs farm $3k/min`);
    assert(c.perMin < a.perMin * 0.85, 'the first trailer upgrade does not pay off');
    // a bale is worth a share of the crop on its 10 cells: never better than the crop itself
    for (const c of Object.values(CROPS)) assert(baleValue(c.price, c.yield) < 0.5 * 10 * c.price * c.yield, `${c.id} straw out-earns the crop`);
    // late game: Big Sky corn with the full trailer still pays a real share
    const d = straw(7, WIDTHS[4], stackCap(BALE_TRAILER.maxLevel), 'corn');
    console.log(`      straw late: Big Sky corn $${d.money.toFixed(0)} in ${d.secs.toFixed(0)} s = $${d.perMin.toFixed(0)}/min`);
    assert(d.perMin > 1200 && trailerCost(BALE_TRAILER.maxLevel - 1) <= 45000, `late straw $${d.perMin.toFixed(0)}/min`);
    assert(BALER.doorSecs * 60 < 30, 'door cycle too slow for a full-width pass');
  });
}
