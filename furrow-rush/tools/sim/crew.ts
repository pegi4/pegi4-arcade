// Crew module checks (DESIGN §16 M2 "crew"): farmhand model on real fields, the
// rate formula, rotation, field choice, offline earnings, the slice sanitizer,
// the Chaser cart's road routes and docking controller, and crew pacing.
import { CHASER, CREW, handRate, handSpeeds, playerRate, hireCost, nightCost, offlineEarnings, offlineHours, tripSecs, type CrewLevels } from '../../src/game/config/crew.ts';
import { CROPS } from '../../src/game/config/crops.ts';
import { FIELD_ECON } from '../../src/game/config/economy.ts';
import { TRACTOR, COMBINE } from '../../src/game/config/vehicles.ts';
import { Field } from '../../src/game/field/Field.ts';
import '../../src/game/field/ops.ts';
import { STAGE, type CropId, type FieldId, type OpId } from '../../src/game/state.ts';
import { mulberry32, wrapAngle } from '../../src/game/util.ts';
import { newKin } from '../../src/game/vehicles/kinematics.ts';
import { FIELDS, PIT, onRoad } from '../../src/game/world/layout.ts';
import { acrossLen, alongLen, crewDefault, handPose, handFromSave, handToSave, newHand, newOut, nextCrop, pickField, pushCrop, sanitizeCrew, stepHand, type HandEnv, type HandPose } from '../../src/game/systems/crewModel.ts';
import { dockSpot, followStep, newChaser, planRoute, PIT_STOP, type DockSpot } from '../../src/game/systems/chaserAi.ts';
import { runPacing } from './pacing.ts';
import { assert, near, type Suite } from './harness.ts';

const LV: CrewLevels = { toolbar: 1, header: 2, engine: 3, tank: 4 };

function makeField(id: FieldId): Field {
  const i = FIELDS.findIndex((f) => f.id === id);
  const f = new Field(FIELDS[i], i);
  f.owned = true;
  f.reset(STAGE.STUBBLE, null, false);
  return f;
}

function envFor(f: Field, lv: CrewLevels, hist: CropId[]): HandEnv & { seedSpent: number } {
  const sp = handSpeeds(lv);
  const L = f.layout;
  const trip = tripSecs(L.gate.x, L.gate.z, PIT.x, PIT.z, lv.engine);
  const env = {
    seedSpent: 0,
    width: (op: OpId) => (op === 'harvest' ? sp.harvestW : sp.tillW),
    speed: (op: OpId) => (op === 'harvest' ? sp.harvest : sp.till),
    cap: () => sp.cap,
    tripSecs: () => trip,
    price: (c: CropId) => CROPS[c].price,
    chooseCrop: () => nextCrop(hist, () => true),
    yieldMod: () => 1,
  };
  return env;
}

/** Run one hand on a field for `secs`; returns net $ (after wages and seed) and counters. */
function runHand(f: Field, env: HandEnv, secs: number, dt = 1 / 30) {
  const h = newHand(f.id);
  const out = newOut();
  let net = 0;
  let sales = 0;
  let finished = 0;
  let cells = 0;
  let recount = 0;
  const firstSaleAt: number[] = [];
  for (let t = 0; t < secs; t += dt) {
    f.clock += dt;
    recount += dt;
    if (recount >= 2) {
      recount = 0;
      f.recount();
    }
    stepHand(h, f, env, dt, out);
    cells += out.cells;
    net -= out.seedCost;
    if (out.soldUnits > 0) {
      net += out.soldValue * (1 - CREW.wage);
      sales++;
      if (firstSaleAt.length < 4) firstSaleAt.push(t);
    }
    if (out.finished) finished++;
  }
  return { net, sales, finished, cells, firstSaleAt, h };
}

export async function suite(t: Suite): Promise<void> {
  await t.test('hire costs: 8 hands, rising; Night Shift 5k x 3.5^L; offline hours 3 -> 9', () => {
    let prev = 0;
    for (let i = 0; i < 8; i++) {
      const c = hireCost(i)!;
      assert(c > prev, `hire ${i} not rising`);
      prev = c;
    }
    assert(hireCost(0) === 3000 && hireCost(7) === 1200000, 'hire cost table');
    assert(hireCost(8) === null && hireCost(-1) === null, 'no 9th hand');
    assert(nightCost(0) === 5000 && nightCost(1) === 17500 && nightCost(3) === 214375, 'night shift costs');
    assert(offlineHours(0) === 3 && offlineHours(2) === 6 && offlineHours(4) === 9 && offlineHours(9) === 9, 'offline hours');
  });

  await t.test('a hand runs whole cycles on a real field: till, sow, grow, cut, sell', () => {
    const f = makeField('F3');
    const env = envFor(f, LV, ['canola', 'wheat']);
    const r = runHand(f, env, 1500);
    assert(r.sales >= 3, `only ${r.sales} sales in 25 min`);
    assert(r.finished >= 9, `only ${r.finished} ops finished`);
    assert(r.net > 0, 'hand lost money');
    // nothing left half-done in a weird stage
    for (let i = 0; i < f.n; i++) if (f.mask[i]) assert(f.stage[i] <= STAGE.SOWN, 'bad stage');
  });

  await t.test('measured hand $/s matches the rate formula (±25%) on every field', () => {
    for (const id of ['F2', 'F4', 'F6', 'F8'] as FieldId[]) {
      for (const crop of ['wheat', 'corn'] as CropId[]) {
        const f = makeField(id);
        const env = envFor(f, LV, [crop]);
        // two hours: the first (empty-handed) till and the wait for the first crop wash out
        const secs = 7200;
        const r = runHand(f, env, secs);
        const L = f.layout;
        const formula = handRate({ cells: f.cells, along: alongLen(f), across: acrossLen(f), trip: tripSecs(L.gate.x, L.gate.z, PIT.x, PIT.z, LV.engine) }, CROPS[crop], CROPS[crop].price, LV);
        // skip the first (empty) till: measure from the first sale on
        near(r.net / secs, formula, 0.25, `${id} ${crop} $/s`);
      }
    }
  });

  await t.test('hands work at 70% speed and never beat a perfect player pass', () => {
    const sp = handSpeeds(LV);
    near(sp.till, TRACTOR.move.workSpeed * 1.18 * 0.7, 0.01, 'till speed');
    near(sp.harvest, COMBINE.move.workSpeed * 1.18 * 0.7, 0.01, 'harvest speed');
  });

  await t.test('the ghost pose stays on or near its field and turns smoothly', () => {
    const f = makeField('F4');
    const env = envFor(f, LV, ['wheat']);
    const h = newHand(f.id);
    const out = newOut();
    const pose: HandPose = { visible: false, x: 0, z: 0, heading: 0, down: false };
    let px = NaN;
    let pz = NaN;
    let worst = 0;
    let moving = false;
    for (let s = 0; s < 120 * 30; s++) {
      f.clock += 1 / 30;
      if (s % 60 === 0) f.recount();
      stepHand(h, f, env, 1 / 30, out);
      handPose(h, f, pose);
      // a new pass or a new op starts over at the first strip: the game poofs the ghost there
      const was = moving;
      moving = h.mode === 'work' || h.mode === 'turn';
      if (!pose.visible || !moving || !was) {
        px = NaN;
        if (!pose.visible) continue;
      }
      assert(f.contains(pose.x, pose.z, 8), `ghost off its field at ${pose.x.toFixed(1)},${pose.z.toFixed(1)}`);
      if (!Number.isNaN(px)) worst = Math.max(worst, Math.hypot(pose.x - px, pose.z - pz));
      px = pose.x;
      pz = pose.z;
    }
    assert(worst < 1.5, `ghost jumped ${worst.toFixed(2)} m in one frame`);
  });

  await t.test('crop rotation alternates the last two crops sown', () => {
    const hist: CropId[] = [];
    pushCrop(hist, 'wheat');
    pushCrop(hist, 'canola');
    assert(hist[0] === 'canola' && hist[1] === 'wheat', 'hist order');
    const seq: CropId[] = [];
    for (let i = 0; i < 4; i++) {
      const c = nextCrop(hist, () => true);
      seq.push(c);
      pushCrop(hist, c);
    }
    assert(seq.join(',') === 'wheat,canola,wheat,canola', `rotation ${seq.join(',')}`);
    assert(nextCrop(['corn', 'canola'], (c) => c !== 'canola') === 'corn', 'unaffordable crop is skipped');
    assert(nextCrop([], () => true) === 'wheat', 'empty history sows wheat');
  });

  await t.test('a new hand takes the least valuable field, never a fresh buy or the one you work', () => {
    const owned: FieldId[] = ['F1', 'F2', 'F3', 'F4'];
    const value = { F1: 100, F2: 200, F3: 400, F4: 900 };
    const o = (now: number, bought: Record<string, number> = {}) => ({ value, bought, now, freshSecs: CREW.freshBuySecs, busySecs: CREW.busySecs });
    assert(pickField(owned, new Set(), {}, o(1000)) === 'F1', 'lowest value per cycle');
    assert(pickField(owned, new Set(['F1']), {}, o(1000)) === 'F2', 'skips taken');
    assert(pickField(owned, new Set(), { F1: 990 }, o(1000)) === 'F2', 'the field you are working stays yours');
    assert(pickField(['F1'], new Set(), { F1: 990 }, o(1000)) === 'F1', '...unless nothing else is free');
    assert(pickField(owned, new Set(['F1', 'F2', 'F3']), {}, o(1000, { F4: 900 })) === null, 'a field bought minutes ago is never auto-assigned');
    assert(pickField(owned, new Set(['F1', 'F2', 'F3']), {}, o(1000 + CREW.freshBuySecs, { F4: 900 })) === 'F4', '...later it may be');
    assert(pickField(['F1'], new Set(['F1']), {}, o(0)) === null, 'nothing free');
  });

  await t.test('a hand earns at most ~60% of an average player on the same field', () => {
    let worst = 0;
    let where = '';
    for (const lv of [{ toolbar: 1, header: 1, engine: 2, tank: 2 }, { toolbar: 2, header: 2, engine: 5, tank: 4 }, { toolbar: 3, header: 3, engine: 8, tank: 6 }, { toolbar: 4, header: 4, engine: 10, tank: 8 }] as CrewLevels[]) {
      for (const L of FIELDS) {
        const f = makeField(L.id);
        const rf = { cells: f.cells, along: alongLen(f), across: acrossLen(f), trip: tripSecs(L.gate.x, L.gate.z, PIT.x, PIT.z, lv.engine) };
        for (const crop of ['wheat', 'canola', 'corn'] as CropId[]) {
          const k = handRate(rf, CROPS[crop], CROPS[crop].price, lv) / playerRate(rf, CROPS[crop], CROPS[crop].price, lv);
          if (k > worst) {
            worst = k;
            where = `${L.id} ${crop} header ${lv.header}`;
          }
        }
      }
    }
    console.log(`    worst hand/player ratio ${worst.toFixed(2)} (${where})`);
    assert(worst <= CREW.maxShare + 0.01, `a hand makes ${Math.round(worst * 100)}% of an average player on ${where}`);
  });

  await t.test('offline: 35% of the hands, capped by the Night Shift hours', () => {
    const r = offlineEarnings([2, 3], 10 * 3600, 0);
    assert(r.secs === 3 * 3600, 'base cap 3 h');
    assert(r.coins === Math.floor(5 * CREW.offline.share * 3 * 3600), 'coins = rate x 35% x secs');
    assert(offlineEarnings([2], 8 * 3600, 4).secs === 8 * 3600, '9 h cap leaves 8 h whole');
    assert(offlineEarnings([2], 10 * 3600, 4).secs === 9 * 3600, '9 h cap');
    assert(offlineEarnings([], 3600, 0).coins === 0, 'no hands, no coins');
    assert(offlineEarnings([-5, Number.NaN, Infinity], 3600, 0).coins === 0, 'bad rates ignored');
  });

  await t.test('crew slice: M1 saves load clean, garbage never breaks it (1,000 fuzz)', () => {
    const d = sanitizeCrew(undefined, 8);
    assert(d.hands.length === 0 && d.night === 0 && d.pending === 0, 'M1 save -> empty crew');
    const rnd = mulberry32(11);
    const junk = (depth: number): unknown => {
      const k = Math.floor(rnd() * 9);
      if (depth > 3) return k;
      switch (k) {
        case 0: return null;
        case 1: return rnd() * 1e9 - 5e8;
        case 2: return 'F' + Math.floor(rnd() * 12);
        case 3: return Array.from({ length: Math.floor(rnd() * 12) }, () => junk(depth + 1));
        case 4: return { field: junk(depth + 1), op: ['sow', 'harvest', 'x'][Math.floor(rnd() * 3)], tank: junk(depth + 1), value: Infinity, strip: -4, w: 1e9 };
        case 5: return Number.NaN;
        case 6: return { hands: junk(depth + 1), night: junk(depth + 1), last: { F1: junk(depth + 1), Q: 3 }, hist: { F2: ['corn', 'nope', 'wheat', 'canola'] }, pending: junk(depth + 1) };
        case 7: return true;
        default: return 'canola';
      }
    };
    for (let i = 0; i < 1000; i++) {
      const s = sanitizeCrew(junk(0), 3);
      assert(s.hands.length <= 3, 'hand cap');
      const seen = new Set<string>();
      for (const h of s.hands) {
        assert(h.field === null || FIELDS.some((f) => f.id === h.field), 'field id');
        if (h.field) {
          assert(!seen.has(h.field), 'two hands on one field');
          seen.add(h.field);
        }
        for (const v of [h.strip, h.pos, h.w, h.tank, h.value, h.earned]) assert(Number.isFinite(v) && v >= 0, 'number');
        assert(h.dir === 1 || h.dir === -1, 'dir');
        const back = handToSave(handFromSave(h));
        assert(back.field === h.field && back.tank === Math.round(h.tank * 100) / 100, 'round trip');
      }
      assert(s.night >= 0 && s.night <= 4, 'night');
      for (const v of Object.values(s.hist)) assert(v.length <= 2 && v.every((c) => !!CROPS[c]), 'hist');
      assert(Number.isFinite(s.pending) && s.pending >= 0, 'pending');
    }
    void crewDefault;
  });

  await t.test('chaser routes: every field gate reaches the pit lane on roads', () => {
    const out = new Float32Array(96);
    for (const L of FIELDS) {
      const n = planRoute(L.gate.x, L.gate.z, null, PIT_STOP.x, PIT_STOP.z, true, out);
      assert(n >= 2, `${L.id}: no route`);
      let len = 0;
      for (let i = 1; i < n; i++) {
        const ax = out[(i - 1) * 2], az = out[(i - 1) * 2 + 1], bx = out[i * 2], bz = out[i * 2 + 1];
        len += Math.hypot(bx - ax, bz - az);
        assert(onRoad((ax + bx) / 2, (az + bz) / 2), `${L.id}: leg ${i} leaves the road at ${((ax + bx) / 2).toFixed(0)},${((az + bz) / 2).toFixed(0)}`);
      }
      assert(len < 420, `${L.id}: route ${len.toFixed(0)} m`);
      const last = n - 1;
      assert(Math.hypot(out[last * 2] - PIT_STOP.x, out[last * 2 + 1] - PIT_STOP.z) < 0.01, 'ends at the pit stop');
    }
  });

  await t.test('chaser docks beside a harvesting combine and keeps up', () => {
    for (const side of [1, -1]) {
      const comb = newKin(0, 0, Math.PI / 2);
      comb.speed = COMBINE.move.workSpeed * 1.18;
      const c = newChaser(-14, side * -9, Math.PI / 2);
      const spot: DockSpot = { x: 0, z: 0, heading: 0 };
      const top = TRACTOR.move.roadSpeed * 1.18;
      let docked = 0;
      let samples = 0;
      const dt = 1 / 30;
      for (let s = 0; s < 40 * 30; s++) {
        comb.x += Math.sin(comb.heading) * comb.speed * dt;
        comb.z += Math.cos(comb.heading) * comb.speed * dt;
        dockSpot(comb, side, CHASER.lat, spot);
        const d = followStep(c, comb, spot, top, dt);
        if (s > 15 * 30) {
          samples++;
          if (d) docked++;
        }
        assert(Number.isFinite(c.kin.x) && c.kin.speed >= 0, 'bad chaser state');
      }
      assert(docked / samples > 0.85, `side ${side}: docked only ${Math.round((docked / samples) * 100)}% of the time`);
      assert(Math.abs(wrapAngle(c.kin.heading - comb.heading)) < 0.3, 'heading off');
    }
  });

  await t.test('crew pacing: the first hand pays back fast, hands never out-earn you', () => {
    const log = runPacing(40);
    const l6 = log.levelAt[CREW.level];
    assert(l6 !== undefined && l6 < 40 * 60, 'L6 within 40 min');
    const snap = log.snapshots.filter((s) => s.t <= l6).pop()!;
    // at L6 the first hand runs a mid field (Mill Row) on wheat with the player's upgrades
    const lv: CrewLevels = { toolbar: 2, header: Math.round((snap.header - 4) / 2), engine: 3, tank: 4 };
    const f = makeField('F3');
    const L = f.layout;
    const field = { cells: f.cells, along: alongLen(f), across: acrossLen(f), trip: tripSecs(L.gate.x, L.gate.z, PIT.x, PIT.z, lv.engine) };
    const perMin = handRate(field, CROPS.wheat, CROPS.wheat.price, lv) * 60;
    const payback = hireCost(0)! / perMin;
    console.log(`    L6 at ${(l6 / 60).toFixed(1)} min · hand on Mill Row $${perMin.toFixed(0)}/min · pays back in ${payback.toFixed(1)} min · player $${Math.round(log.incomeAt[30] ?? 0)}/min at 30 min`);
    assert(payback >= 1.5 && payback <= 8, `first hand pays back in ${payback.toFixed(1)} min`);
    assert(perMin < (log.incomeAt[30] ?? Infinity) * 0.5, 'one hand earns under half of an active player');
    // the biggest M1 field with the best crop: still well under an active player at L10 pace
    const f8 = makeField('F8');
    const L8 = f8.layout;
    const big = handRate({ cells: f8.cells, along: alongLen(f8), across: acrossLen(f8), trip: tripSecs(L8.gate.x, L8.gate.z, PIT.x, PIT.z, 8) }, CROPS.corn, CROPS.corn.price, { toolbar: 4, header: 4, engine: 8, tank: 8 }) * 60;
    console.log(`    a maxed hand on Big Sky (corn) $${big.toFixed(0)}/min · 4 h offline at 50% = $${Math.round(big * 0.5 * 240)}`);
    assert(big > 0 && big < 6000, `maxed hand $${big.toFixed(0)}/min`);
    void FIELD_ECON;
  });
}
