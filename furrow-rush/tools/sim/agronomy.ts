// Agronomy (M2) checks: weed onset blobs, spread rate and cap, the spray / spread ops,
// the yield modifier (weeds, fertilizer, rotation), rotation streaks, the save slice
// (sanitize fuzz, M1 saves), Sunflower economics, and the pacing curve with Sunflower in.
import { AG_UNLOCKS, ROTATION, SPRAYER, SPREADER, SUNFLOWER, WEEDS } from '../../src/game/config/agronomy.ts';
import { CROPS } from '../../src/game/config/crops.ts';
import { FIELD_ECON } from '../../src/game/config/economy.ts';
import { Agronomy, WeedSet, defSlice, fertable, sanitizeSlice, sprayable, weedable } from '../../src/game/field/agronomy.ts';
import { Field } from '../../src/game/field/Field.ts';
import { OPS, type OpCtx } from '../../src/game/field/ops.ts';
import { FLAG, STAGE, type CropId } from '../../src/game/state.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { FIELDS } from '../../src/game/world/layout.ts';
import { assert, near, type Suite } from './harness.ts';
import { runPacing } from './pacing.ts';

const IDS = FIELDS.map((f) => f.id);
const opCtx = (crop: CropId = 'wheat'): OpCtx => ({ room: 1e9, crop, units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 });

/** A fresh owned field (index k) and an Agronomy around all fields. */
function setup(k = 2): { f: Field; ag: Agronomy; fields: Field[] } {
  const fields = FIELDS.map((l, i) => new Field(l, i));
  const f = fields[k];
  f.owned = true;
  f.reset(STAGE.TILLED, null, false);
  return { f, ag: new Agronomy(fields), fields };
}

/** Sow every tilled cell of f with `crop` (a new cycle). */
function sowAll(f: Field, crop: CropId): void {
  const c = opCtx(crop);
  const sow = OPS.get('sow')!;
  for (let i = 0; i < f.n; i++) if (sow.accepts(f, i, c)) sow.apply(f, i, c);
}

function tillAll(f: Field): void {
  const c = opCtx();
  const op = OPS.get('cultivate')!;
  for (let i = 0; i < f.n; i++) if (op.accepts(f, i, c)) op.apply(f, i, c);
}

/** Harvest every ripe cell through the wrapped harvest; returns units. */
function harvestAll(f: Field, ag: Agronomy): number {
  const h = ag.wrapHarvest(OPS.get('harvest')!);
  const c = opCtx();
  c.yieldMod = (ff, i) => ag.yieldMod(ff, i);
  let u = 0;
  for (let i = 0; i < f.n; i++) if (h.accepts(f, i, c)) u += h.apply(f, i, c);
  return u;
}

function cycle(f: Field, ag: Agronomy, crop: CropId): number | null {
  tillAll(f);
  sowAll(f, crop);
  const r = ag.onSow(f);
  f.clock += CROPS[crop].growSecs + 0.01;
  f.recount();
  harvestAll(f, ag);
  return r;
}

/** Share of weeds that touch another weed (4-neighbourhood): blobs score high. */
function clustered(f: Field): number {
  let w = 0;
  let touch = 0;
  for (let i = 0; i < f.n; i++) {
    if (!(f.flags[i] & FLAG.WEEDY)) continue;
    w++;
    const x = i % f.w;
    const nb = [x > 0 ? i - 1 : -1, x < f.w - 1 ? i + 1 : -1, i - f.w, i + f.w];
    if (nb.some((j) => j >= 0 && j < f.n && f.flags[j] & FLAG.WEEDY)) touch++;
  }
  return w ? touch / w : 0;
}

function weedCount(f: Field): number {
  let n = 0;
  for (let i = 0; i < f.n; i++) if (f.flags[i] & FLAG.WEEDY) n++;
  return n;
}

export async function suite(t: Suite): Promise<void> {
  await t.test('weed onset: 20% of cells in blobs, deterministic per seed', () => {
    for (const k of [0, 2, 4, 5]) {
      const { f, ag } = setup(k);
      sowAll(f, 'wheat');
      const n = ag.seedWeeds(f, WEEDS.start, 1234 + k);
      assert(n === Math.round(f.cells * WEEDS.start), `${f.id}: ${n} weeds, want ${Math.round(f.cells * WEEDS.start)}`);
      assert(weedCount(f) === n && ag.weeds[k].n === n, `${f.id}: flags/set out of sync`);
      const c = clustered(f);
      assert(c > 0.85, `${f.id}: weeds not in blobs (${(c * 100).toFixed(0)}% touch a neighbour)`);
      for (let i = 0; i < f.n; i++) assert(!(f.flags[i] & FLAG.WEEDY) || f.mask[i] === 1, 'weed outside the field shape');
      const again = setup(k);
      sowAll(again.f, 'wheat');
      again.ag.seedWeeds(again.f, WEEDS.start, 1234 + k);
      for (let i = 0; i < f.n; i++) assert((f.flags[i] & FLAG.WEEDY) === (again.f.flags[i] & FLAG.WEEDY), 'seeding not deterministic');
    }
  });

  await t.test('weeds never grow on sprayed or unsown cells', () => {
    const { f, ag } = setup(2);
    sowAll(f, 'wheat');
    const spray = ag.sprayOp;
    const c = opCtx();
    // spray the west half
    for (let i = 0; i < f.n; i++) if (i % f.w < f.w / 2 && spray.accepts(f, i, c)) spray.apply(f, i, c);
    ag.seedWeeds(f, 0.2, 9);
    const rnd = mulberry32(3);
    ag.spreadWeeds(f, 2000, rnd);
    for (let i = 0; i < f.n; i++) {
      if (f.flags[i] & FLAG.WEEDY) assert(!(f.flags[i] & FLAG.SPRAYED) && f.stage[i] === STAGE.SOWN, 'weed on a sprayed/unsown cell');
    }
    assert(!weedable(f, f.cellOf[0]) || !(f.flags[f.cellOf[0]] & FLAG.SPRAYED), 'weedable sprayed cell');
  });

  await t.test('spread: +5% of the field a minute, capped at 60%', () => {
    const { f, ag } = setup(4);
    sowAll(f, 'wheat');
    const start = ag.seedWeeds(f, WEEDS.start, 77);
    const rnd = mulberry32(5);
    let acc = 0;
    const dt = 1 / 30;
    for (let s = 0; s < 60 / dt; s++) {
      acc += ((f.cells * WEEDS.spreadPerMin) / 60) * dt;
      if (acc >= 1) {
        const whole = Math.floor(acc);
        acc -= whole;
        ag.spreadWeeds(f, whole, rnd);
      }
    }
    const grew = (ag.weeds[4].n - start) / f.cells;
    near(grew, WEEDS.spreadPerMin, 0.1, 'weeds spread per minute (share of field)');
    assert(clustered(f) > 0.85, 'spread broke the blobs');
    ag.spreadWeeds(f, f.cells * 2, rnd);
    assert(ag.weeds[4].n === Math.floor(f.cells * WEEDS.max), `cap: ${ag.weeds[4].n} vs ${Math.floor(f.cells * WEEDS.max)}`);
  });

  await t.test('WeedSet: packed list stays consistent under random add/remove', () => {
    const ws = new WeedSet(500);
    const rnd = mulberry32(11);
    const ref = new Set<number>();
    for (let k = 0; k < 20000; k++) {
      const i = (rnd() * 500) | 0;
      if (rnd() < 0.55) {
        ws.add(i, k);
        ref.add(i);
      } else {
        ws.remove(i);
        ref.delete(i);
      }
      if (k % 997 === 0) {
        ws.clear();
        ref.clear();
      }
    }
    assert(ws.n === ref.size, `n ${ws.n} vs ${ref.size}`);
    for (let k = 0; k < ws.n; k++) assert(ws.slot[ws.list[k]] === k, 'slot/list mismatch');
    for (let i = 0; i < 500; i++) assert(ws.has(i) === ref.has(i), `membership of ${i}`);
  });

  await t.test('spray op: clears weeds, protects until harvest, FINISH count', () => {
    const { f, ag } = setup(1);
    sowAll(f, 'wheat');
    ag.seedWeeds(f, 0.3, 4);
    const spray = ag.sprayOp;
    let cleared = 0;
    ag.onWeedCleared = () => cleared++;
    const before = ag.weeds[1].n;
    assert(spray.remaining!(f) === f.cells, 'remaining before');
    const c = opCtx();
    for (let i = 0; i < f.n; i++) if (spray.accepts(f, i, c)) spray.apply(f, i, c);
    assert(spray.remaining!(f) === 0 && ag.weeds[1].n === 0 && weedCount(f) === 0, 'weeds left after spraying');
    assert(cleared === before && ag.cleared === before, 'cleared tally');
    assert(ag.sprayN[1] === f.cells, 'sprayN');
    assert(ag.seedWeeds(f, 0.2, 5) === 0, 'weeds seeded on a sprayed field');
    f.clock += CROPS.wheat.growSecs + 0.01;
    f.recount();
    harvestAll(f, ag);
    for (let i = 0; i < f.n; i++) assert(!(f.flags[i] & (FLAG.SPRAYED | FLAG.WEEDY | FLAG.FERT)), 'flags survived the harvest');
    assert(ag.sprayN[1] === 0 && ag.fertN[1] === 0, 'counters survived the harvest');
    assert(!sprayable(f, f.cellOf[0]), 'stubble sprayable');
  });

  await t.test('spread op: tilled or growing cells, not ripe, money gate, no work pay', () => {
    const { f, ag } = setup(0);
    const op = ag.spreadOp;
    assert(op.pay === 0, 'spreader pays work money');
    const c = opCtx();
    const i0 = f.cellOf[0];
    assert(op.accepts(f, i0, c), 'tilled refused');
    ag.canFert = () => false;
    assert(!op.accepts(f, i0, c), 'spread without money');
    ag.canFert = () => true;
    op.apply(f, i0, c);
    assert(!op.accepts(f, i0, c) && ag.fertN[0] === 1 && ag.spread === 1, 'fert twice / tally');
    sowAll(f, 'wheat');
    assert(f.flags[i0] & FLAG.FERT, 'sowing dropped fertilizer');
    const i1 = f.cellOf[1];
    assert(fertable(f, i1), 'growing cell refused');
    f.clock += CROPS.wheat.growSecs + 0.01;
    assert(!fertable(f, i1), 'ripe cell fertable');
    assert(op.remaining!(f) === 0, 'remaining on a ripe field');
  });

  await t.test('yield: weeds x0.4, fertilizer x1.5, rotation +15%, tired -20% cancelled by fertilizer', () => {
    const { f, ag } = setup(2);
    ag.rotationOn = true;
    // cycle 1 wheat (adopted), 2 canola (+15%), 3 canola, 4 canola (tired)
    assert(cycle(f, ag, 'wheat') === null, 'first cycle adopts');
    tillAll(f);
    sowAll(f, 'canola');
    assert(ag.onSow(f) === ROTATION.bonus, 'rotation bonus');
    const [a, b, w, fw] = [f.cellOf[0], f.cellOf[1], f.cellOf[2], f.cellOf[3]];
    ag.setWeed(f, w);
    ag.setWeed(f, fw);
    f.setFlag(b, FLAG.FERT, true);
    f.setFlag(fw, FLAG.FERT, true);
    const y = (i: number) => ag.yieldMod(f, i);
    near(y(a), 1 + ROTATION.bonus, 1e-6, 'rotation');
    near(y(w), WEEDS.yield * (1 + ROTATION.bonus), 1e-6, 'weedy');
    near(y(b), SPREADER.yield * (1 + ROTATION.bonus), 1e-6, 'fert');
    near(y(fw), WEEDS.yield * SPREADER.yield * (1 + ROTATION.bonus), 1e-6, 'weedy + fert');
    f.clock += CROPS.canola.growSecs + 0.01;
    f.recount();
    harvestAll(f, ag);
    assert(cycle(f, ag, 'canola') === 0, 'second canola is neutral');
    tillAll(f);
    sowAll(f, 'canola');
    assert(ag.onSow(f) === ROTATION.tired, 'third canola is tired');
    f.setFlag(b, FLAG.FERT, true);
    near(y(a), 1 + ROTATION.tired, 1e-6, 'tired');
    near(y(b), SPREADER.yield, 1e-6, 'fertilizer cancels tired soil');
    f.clock += CROPS.canola.growSecs + 0.01;
    f.recount();
    harvestAll(f, ag);
    assert(cycle(f, ag, 'canola') === ROTATION.tired, 'fourth canola still tired');
    assert(cycle(f, ag, 'wheat') === ROTATION.bonus, 'rotating back is a bonus');
    ag.rotationOn = false;
    assert(cycle(f, ag, 'canola') === null && ag.rotMod(f) === 0, 'rotation off: no mods');
  });

  await t.test('harvest wrap: same units as M1 without agronomy flags, idempotent wrap', () => {
    const { f, ag } = setup(0);
    sowAll(f, 'wheat');
    f.clock += CROPS.wheat.growSecs + 0.01;
    f.recount();
    const base = OPS.get('harvest')!;
    const w1 = ag.wrapHarvest(base);
    const w2 = ag.wrapHarvest(w1);
    const c = opCtx();
    const i = f.cellOf[5];
    const ref = base.apply === w2.apply ? -1 : 0;
    assert(ref === 0, 'wrap returned the base op');
    const u = w2.apply(f, i, c);
    assert(u > 0 && f.stage[i] === STAGE.STUBBLE, 'wrapped harvest did not harvest');
    // a second wrap wraps the original (one endCell per cell, not two)
    let calls = 0;
    const ag2 = new Agronomy(FIELDS.map((l, k) => new Field(l, k)));
    ag2.endCell = () => {
      calls++;
    };
    const w3 = ag2.wrapHarvest(ag2.wrapHarvest(base));
    const g = new Field(FIELDS[0], 0);
    g.owned = true;
    g.reset(STAGE.SOWN, 'wheat', true);
    w3.apply(g, g.cellOf[0], opCtx());
    assert(calls === 1, `endCell ran ${calls} times`);
  });

  await t.test('save slice: M1 saves, junk fuzz, unknown fields, round trip', () => {
    const d = sanitizeSlice(undefined, IDS);
    assert(JSON.stringify(d) === JSON.stringify(defSlice()), 'M1 save (no slice) is not the default');
    const rnd = mulberry32(21);
    const junk = (): unknown => {
      const r = rnd();
      if (r < 0.15) return null;
      if (r < 0.3) return rnd() * 1e12 - 5e11;
      if (r < 0.4) return 'x'.repeat((rnd() * 40) | 0);
      if (r < 0.5) return NaN;
      if (r < 0.6) return [1, 2];
      if (r < 0.7) return true;
      return { c: rnd() < 0.5 ? 'wheat' : 7, n: rnd() * 1e9 - 10, cy: rnd() * 1e3 - 500, r: rnd() * 10 - 5 };
    };
    for (let k = 0; k < 2000; k++) {
      const raw: Record<string, unknown> = { sprayer: junk(), spreader: junk(), seen: junk(), weedsCleared: junk(), rot: rnd() < 0.2 ? junk() : {} };
      if (raw.rot && typeof raw.rot === 'object' && !Array.isArray(raw.rot)) {
        for (const id of [...IDS, 'F99', '__proto__']) (raw.rot as Record<string, unknown>)[id] = junk();
      }
      const s = sanitizeSlice(raw, IDS);
      assert(typeof s.sprayer === 'boolean' && typeof s.spreader === 'boolean', 'bools');
      assert(Number.isInteger(s.seen) && s.seen >= 0 && Number.isFinite(s.weedsCleared) && s.weedsCleared >= 0, 'numbers');
      for (const [id, r] of Object.entries(s.rot)) {
        assert(IDS.includes(id as never), `unknown field ${id} kept`);
        assert(r.c === null || typeof r.c === 'string', 'crop');
        assert(Number.isInteger(r.n) && r.n >= 0 && Number.isInteger(r.cy) && r.cy >= -1, 'streak/cycle');
        assert(r.r >= ROTATION.tired && r.r <= ROTATION.bonus, `mod ${r.r}`);
      }
      const again = sanitizeSlice(JSON.parse(JSON.stringify(s)), IDS);
      assert(JSON.stringify(again) === JSON.stringify(s), 'round trip changed the slice');
    }
  });

  await t.test('unlocks: weeds + sprayer L4, spreader + sunflower L9, rotation L3', () => {
    assert(WEEDS.level === 4 && SPRAYER.level === 4 && SPRAYER.price === 3000, 'L4 sprayer');
    assert(SPREADER.level === 9 && SUNFLOWER.level === 9, 'L9 spreader + sunflower');
    assert(ROTATION.level === 3, 'L3 rotation');
    const ids = new Set(AG_UNLOCKS.map((u) => u.id));
    assert(ids.size === AG_UNLOCKS.length, 'duplicate unlock ids');
  });

  await t.test('economics: sunflower ≈ corn per second; sprayer and spreader pay back', () => {
    const corn = CROPS.corn;
    const perSec = (c: typeof corn) => (c.yield * c.price - c.seed) / c.growSecs;
    near(perSec(SUNFLOWER), perSec(corn), 0.15, 'sunflower $/cell/s vs corn');
    assert(SUNFLOWER.yield * SUNFLOWER.price - SUNFLOWER.seed > corn.yield * corn.price - corn.seed, 'sunflower not worth more per cycle');
    // weeds on a corn F4 from 20% at 30% growth, spreading until harvest
    const F4 = FIELDS.findIndex((f) => f.id === 'F4');
    const cells = new Field(FIELDS[F4], F4).cells;
    const minutes = (corn.growSecs * (1 - WEEDS.onset)) / 60;
    const share = Math.min(WEEDS.max, WEEDS.start + WEEDS.spreadPerMin * minutes);
    const loss = share * (1 - WEEDS.yield) * cells * corn.yield * corn.price;
    const sprayerCycles = SPRAYER.price / loss;
    console.log(`    F4 corn: weeds reach ${(share * 100).toFixed(0)}%, cost $${loss.toFixed(0)}/cycle, sprayer pays back in ${sprayerCycles.toFixed(1)} cycles`);
    assert(sprayerCycles > 0.8 && sprayerCycles < 4, 'sprayer payback out of range');
    const gain = (SPREADER.yield - 1) * SUNFLOWER.yield * SUNFLOWER.price - SPREADER.costPerCell;
    const all = FIELDS.reduce((a, l, i) => a + (FIELD_ECON[i].level <= SPREADER.level ? new Field(l, i).cells : 0), 0);
    const spreaderCycles = SPREADER.price / (gain * all);
    console.log(`    spreader: +$${gain.toFixed(2)}/cell (sunflower), pays back in ${spreaderCycles.toFixed(1)} farm cycles (${all} cells)`);
    assert(gain > SPREADER.costPerCell * 5, 'fertilizer barely pays');
    assert(spreaderCycles > 0.5 && spreaderCycles < 4, 'spreader payback out of range');
  });

  await t.test('pacing with Sunflower in the crop list (L5 ≈ 10:00, L8 ≈ 30:00, L10 ≈ 60:00)', () => {
    const had = CROPS[SUNFLOWER.id];
    CROPS[SUNFLOWER.id] = SUNFLOWER;
    try {
      const log = runPacing(62);
      const lv = (n: number) => log.levelAt[n] ?? Infinity;
      console.log(`    L5 ${(lv(5) / 60).toFixed(1)}m · L8 ${(lv(8) / 60).toFixed(1)}m · L9 ${(lv(9) / 60).toFixed(1)}m · L10 ${(lv(10) / 60).toFixed(1)}m`);
      near(lv(5), 600, 0.2, 'L5 s');
      near(lv(8), 1800, 0.2, 'L8 s');
      near(lv(10), 3600, 0.2, 'L10 s');
    } finally {
      if (had) CROPS[SUNFLOWER.id] = had;
      else delete CROPS[SUNFLOWER.id];
    }
  });
}
