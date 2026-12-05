// Pure-logic tests: kinematics, tractrix, sweep coverage, cell ops, save round-trip,
// sanitize fuzz and the newer-version guard (DESIGN §15).
import { ASSIST, TRACTOR, COMBINE } from '../../src/game/config/vehicles.ts';
import { CROPS } from '../../src/game/config/crops.ts';
import { Field } from '../../src/game/field/Field.ts';
import { OPS, type OpCtx } from '../../src/game/field/ops.ts';
import { sweepQuad } from '../../src/game/field/sweep.ts';
import { decodeCells, encodeCells, sowFromG8 } from '../../src/game/save/cells.ts';
import { SAVE_KEY, SAVE_VERSION, emptySave } from '../../src/game/save/schema.ts';
import { loadSave, sanitizeSave, writeSave, type StorageLike } from '../../src/game/save/store.ts';
import { NO_PLANT, STAGE } from '../../src/game/state.ts';
import { mulberry32, wrapAngle } from '../../src/game/util.ts';
import { kinParams, newKin, stepKin, yawCap } from '../../src/game/vehicles/kinematics.ts';
import { alignTrailer, tractrix } from '../../src/game/vehicles/hitch.ts';
import { blockedSpeed, newJam, shoveParked } from '../../src/game/vehicles/bump.ts';
import { FIELDS } from '../../src/game/world/layout.ts';
import { assert, type Suite } from './harness.ts';

class MemStore implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

const opCtx = (): OpCtx => ({ room: 1e9, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 });

export async function suite(t: Suite): Promise<void> {
  await t.test('kinematics: speed, yaw rate and no reverse stay inside the caps', () => {
    const rnd = mulberry32(7);
    for (const P of [TRACTOR.move, COMBINE.move]) {
      const p = kinParams(P, P.roadSpeed);
      const k = newKin();
      for (let i = 0; i < 20000; i++) {
        const dt = 1 / 240 + rnd() * 0.12;
        stepKin(k, p, rnd() * Math.PI * 2 - Math.PI, rnd() < 0.1 ? 0 : rnd(), dt);
        assert(k.speed >= 0, 'speed went negative (reverse)');
        assert(k.speed <= p.topSpeed + 1e-6, `speed ${k.speed} > top ${p.topSpeed}`);
        assert(Math.abs(k.yawRate) <= yawCap(p) + 1e-6, `yaw ${k.yawRate} > ${yawCap(p)}`);
        assert(Number.isFinite(k.x) && Number.isFinite(k.heading), 'non-finite state');
      }
    }
  });

  await t.test('kinematics: full speed in 0.3 s, letting go stops within 0.3 s (Back Stack crisp)', () => {
    for (const P of [TRACTOR.move, COMBINE.move]) {
      const p = kinParams(P, P.roadSpeed);
      const k = newKin();
      let tUp = 0;
      while (k.speed < p.topSpeed * 0.9 && tUp < 3) {
        stepKin(k, p, 0, 1, 1 / 60);
        tUp += 1 / 60;
      }
      assert(tUp <= 0.3, `90% speed after ${tUp.toFixed(2)} s`);
      for (let i = 0; i < 60; i++) stepKin(k, p, 0, 1, 1 / 60);
      let tStop = 0;
      while (k.speed > 0.05 && tStop < 3) {
        stepKin(k, p, 0, 0, 1 / 60);
        tStop += 1 / 60;
      }
      assert(tStop <= 0.3, `stopped after ${tStop.toFixed(2)} s`);
    }
  });

  await t.test('kinematics: a 180° flick comes round in a tight smooth arc in under 0.5 s, never a dead stop', () => {
    for (const P of [TRACTOR.move, COMBINE.move]) {
      for (const top of [P.roadSpeed, P.workSpeed]) {
        const p = kinParams(P, top);
        const k = newKin(0, 0, 0);
        for (let i = 0; i < 120; i++) stepKin(k, p, 0, 1, 1 / 60);
        const x0 = k.x;
        let minSpeed = 1e9;
        let width = 0;
        let t = 0;
        while (Math.abs(wrapAngle(k.heading - Math.PI)) > (10 * Math.PI) / 180 && t < 2) {
          stepKin(k, p, Math.PI - 0.01, 1, 1 / 60);
          t += 1 / 60;
          minSpeed = Math.min(minSpeed, k.speed);
          width = Math.max(width, Math.abs(k.x - x0));
        }
        assert(t <= 0.5, `${top} m/s: came round after ${t.toFixed(2)} s`);
        assert(minSpeed > top * 0.5, `speed dropped to ${minSpeed.toFixed(2)} (dead stop)`);
        assert(width < 3.5, `turn ${width.toFixed(1)} m wide (orbit)`);
      }
    }
  });

  await t.test('kinematics: turns from standstill, and the combine pivots about its body centre', () => {
    const p = kinParams(COMBINE.move, COMBINE.move.workSpeed);
    const k = newKin(0, 0, 0);
    // a light touch (10% stick) to the side: it swings round almost on the spot
    for (let i = 0; i < 30; i++) stepKin(k, p, Math.PI / 2, 0.1, 1 / 60);
    assert(Math.abs(wrapAngle(k.heading - Math.PI / 2)) < 0.2, `heading ${k.heading.toFixed(2)} after 0.5 s from rest`);
    // the body centre (pivot) barely moved: no tail swing
    const cx = k.x + Math.sin(k.heading) * COMBINE.move.pivot;
    const cz = k.z + Math.cos(k.heading) * COMBINE.move.pivot;
    assert(Math.hypot(cx, cz - COMBINE.move.pivot) < 0.8, `centre drifted to (${cx.toFixed(2)}, ${cz.toFixed(2)})`);
  });

  await t.test('tractrix keeps the drawbar length over 10k random steps', () => {
    const rnd = mulberry32(3);
    const tr = { x: 0, z: 0, heading: 0 };
    let hx = 0;
    let hz = 0;
    alignTrailer(tr, hx, hz, 0, 2.6);
    let worst = 0;
    for (let i = 0; i < 10000; i++) {
      hx += (rnd() - 0.5) * 0.8;
      hz += (rnd() - 0.3) * 0.8;
      tractrix(tr, hx, hz, 2.6);
      worst = Math.max(worst, Math.abs(Math.hypot(tr.x - hx, tr.z - hz) - 2.6));
    }
    assert(worst < 1e-6, `length drift ${worst}`);
  });

  await t.test('hitch: a 180° flick at full speed never folds a trailed tool past the cap (no jackknife)', () => {
    const p = kinParams(TRACTOR.move, TRACTOR.move.roadSpeed);
    const k = newKin(0, 0, 0);
    const tr = { x: 0, z: 0, heading: 0 };
    alignTrailer(tr, 0, -TRACTOR.hitchBack, 0, TRACTOR.seederLen);
    let worst = 0;
    let drift = 0;
    for (let i = 0; i < 600; i++) {
      const target = i < 120 ? 0 : i < 300 ? Math.PI : Math.PI / 2;
      stepKin(k, p, target, 1, 1 / 60);
      const hx = k.x - Math.sin(k.heading) * TRACTOR.hitchBack;
      const hz = k.z - Math.cos(k.heading) * TRACTOR.hitchBack;
      tractrix(tr, hx, hz, TRACTOR.seederLen, k.heading, ASSIST.maxFold);
      worst = Math.max(worst, Math.abs(wrapAngle(k.heading - tr.heading)));
      drift = Math.max(drift, Math.abs(Math.hypot(tr.x - hx, tr.z - hz) - TRACTOR.seederLen));
    }
    assert(worst <= ASSIST.maxFold + 1e-6, `folded ${((worst * 180) / Math.PI).toFixed(0)}°`);
    assert(drift < 1e-6, `drawbar drift ${drift}`);
  });

  await t.test('walls: pinned head-on the speed drops to ~0, a slide along keeps its share, open ground is untouched', () => {
    assert(blockedSpeed(9, 9, 0, 1 / 60) === 0, 'head-on into a wall kept speed');
    const slide = blockedSpeed(9, 9, 9 * Math.SQRT1_2 / 60, 1 / 60);
    assert(Math.abs(slide - 9 * Math.SQRT1_2) < 1e-6, `45° slide kept ${slide.toFixed(2)}`);
    assert(blockedSpeed(9, 9, 9 / 60, 1 / 60) === 9, 'free move lost speed');
  });

  await t.test('machines: driving head-on into a parked one that is pinned slips through instead of jamming', () => {
    const a = { kin: newKin(0, -6, 0), offs: COMBINE.colliders, r: COMBINE.colliderR };
    const b = { kin: newKin(0, 0, Math.PI / 2), offs: TRACTOR.colliders, r: TRACTOR.colliderR };
    const p = kinParams(COMBINE.move, COMBINE.move.roadSpeed);
    const jam = newJam();
    const bx = b.kin.x;
    const bz = b.kin.z;
    let t = 0;
    // the parked machine cannot move at all (a wall behind it)
    for (; t < 4 && a.kin.z < 8; t += 1 / 60) {
      stepKin(a.kin, p, 0, 1, 1 / 60);
      shoveParked(a, b, jam, true, 1 / 60, () => {
        b.kin.x = bx;
        b.kin.z = bz;
      });
    }
    assert(a.kin.z >= 8, `stuck behind the parked machine for 4 s (z ${a.kin.z.toFixed(1)})`);
    assert(t < 3, `took ${t.toFixed(1)} s to get past`);
  });

  await t.test('sweep leaves no gaps for dt from 1/240 to 0.1 s, straight and turning', () => {
    const w = 40;
    const h = 30;
    const g = { x0: 0, z0: 0, w, h, mask: new Uint8Array(w * h).fill(1) };
    for (const dt of [1 / 240, 1 / 120, 1 / 60, 1 / 30, 0.05, 0.1]) {
      for (const turn of [0, 0.5, 1.4]) {
        const hit = new Uint8Array(w * h);
        const vis = { visit: (i: number) => void (hit[i] = 1) };
        let x = 4;
        let z = 6;
        let hd = Math.PI / 2;
        const half = 2;
        const line = () => [x + Math.cos(hd) * half, z - Math.sin(hd) * half, x - Math.cos(hd) * half, z + Math.sin(hd) * half];
        let prev = line();
        const path: Array<[number, number, number]> = [];
        for (let s = 0; s < 2.5; s += dt) {
          hd += turn * dt * 0.5;
          x += Math.sin(hd) * 5 * dt;
          z += Math.cos(hd) * 5 * dt;
          const cur = line();
          sweepQuad(g, prev[0], prev[1], prev[2], prev[3], cur[0], cur[1], cur[2], cur[3], 0.35, vis);
          path.push([x, z, hd]);
          prev = cur;
        }
        // every cell centre within 1.4 m of a later path point's line (strictly inside the strip) must be hit
        let missed = 0;
        for (let k = 2; k < path.length - 2; k++) {
          const [px, pz, ph] = path[k];
          for (const o of [-1.4, -0.7, 0, 0.7, 1.4]) {
            const cx = px + Math.cos(ph) * o;
            const cz = pz - Math.sin(ph) * o;
            const ix = Math.round(cx - 0.5);
            const iz = Math.round(cz - 0.5);
            if (ix < 0 || iz < 0 || ix >= w || iz >= h) continue;
            // only test cells whose centre is close to the sampled point
            if (Math.hypot(ix + 0.5 - cx, iz + 0.5 - cz) > 0.25) continue;
            if (!hit[iz * w + ix]) missed++;
          }
        }
        assert(missed === 0, `dt ${dt.toFixed(4)} turn ${turn}: ${missed} gaps`);
      }
    }
  });

  await t.test('ops: stubble → tilled → sown → (ripe) → stubble', () => {
    const f = new Field(FIELDS[0], 0);
    f.owned = true;
    f.reset(STAGE.STUBBLE, null, false);
    const c = opCtx();
    const i = f.cellOf[5];
    assert(!OPS.get('sow')!.accepts(f, i, c), 'sow accepted stubble');
    assert(OPS.get('cultivate')!.accepts(f, i, c), 'cultivate refused stubble');
    OPS.get('cultivate')!.apply(f, i, c);
    assert(f.stage[i] === STAGE.TILLED, 'not tilled');
    assert(!OPS.get('cultivate')!.accepts(f, i, c), 'cultivate twice');
    OPS.get('sow')!.apply(f, i, c);
    assert((f.stage[i] as number) === STAGE.SOWN && f.crop === 'wheat', 'not sown / crop not locked');
    assert(!OPS.get('harvest')!.accepts(f, i, c), 'harvested unripe');
    f.clock += CROPS.wheat.growSecs + 0.01;
    assert(OPS.get('harvest')!.accepts(f, i, c), 'ripe not harvestable');
    const u = OPS.get('harvest')!.apply(f, i, c);
    assert(u >= 1 && (f.stage[i] as number) === STAGE.STUBBLE && f.sow[i] >= NO_PLANT, 'harvest did not clear');
    const full = opCtx();
    full.room = 0;
    f.reset(STAGE.SOWN, 'wheat', true);
    assert(!OPS.get('harvest')!.accepts(f, f.cellOf[0], full), 'harvested into a full tank');
  });

  await t.test('cells: encode/decode round-trip keeps stage, flags and growth', () => {
    const rnd = mulberry32(11);
    for (const L of FIELDS) {
      const f = new Field(L, 0);
      f.clock = 500;
      f.reset(STAGE.STUBBLE, null, false);
      f.crop = 'canola';
      for (let i = 0; i < f.n; i++) {
        if (!f.mask[i]) continue;
        const r = rnd();
        if (r < 0.3) f.stage[i] = STAGE.TILLED;
        else if (r < 0.7) {
          f.stage[i] = STAGE.SOWN;
          f.sow[i] = f.clock - rnd() * 150;
        }
        f.flags[i] = rnd() < 0.1 ? 8 : 0;
      }
      const d = decodeCells(encodeCells(f), f.n);
      assert(d, `${L.id}: decode failed`);
      const grow = f.cropDef.growSecs;
      for (let i = 0; i < f.n; i++) {
        assert(d.stage[i] === f.stage[i] && d.flags[i] === f.flags[i], `${L.id}: cell ${i} differs`);
        if (f.sow[i] < NO_PLANT) {
          const s = sowFromG8(d.g8[i], f.clock, grow);
          const g0 = Math.min(2.5, (f.clock - f.sow[i]) / grow);
          assert(Math.abs((f.clock - s) / grow - g0) < 0.012, `${L.id}: growth drift at ${i}`);
        }
      }
    }
    assert(decodeCells('!!notbase64', 10) === null, 'garbage decoded');
    assert(decodeCells(encodeCells(new Field(FIELDS[0], 0)), 5) === null, 'wrong length decoded');
  });

  await t.test('save: write → load round-trip', () => {
    const st = new MemStore();
    const d = emptySave();
    d.farm = 1234.5;
    d.slices = { economy: { money: 42 } };
    d.fields = { F1: { crop: null, sel: 'wheat', last: 'wheat', clock: 0, cycle: 0, gt: 0, gs: 0, gb: 0, cells: '' } };
    assert(writeSave(st, d) === 'ok', 'write refused');
    const l = loadSave(st);
    assert(l.status === 'ok' && !l.readonly, `status ${l.status}`);
    assert(l.data.farm === 1234.5 && (l.data.slices.economy as { money: number }).money === 42, 'data lost');
    assert(st.getItem('furrowrush.save.bak') === null, 'a load must not touch the backup');
    assert(writeSave(st, d) === 'ok' && st.getItem('furrowrush.save.bak') !== null, 'the previous good save did not become the backup');
  });

  const farmSave = (farm: number) => {
    const d = emptySave();
    d.farm = farm;
    d.slices = { economy: { money: 5, lifetime: 5 } };
    d.fields = { F1: { crop: null, sel: 'wheat', last: 'wheat', clock: 0, cycle: 0, gt: 0, gs: 0, gb: 0, cells: '' } };
    return d;
  };

  await t.test('save: a main save that reads as an empty shell falls back to the backup; damaged text is kept', () => {
    const st = new MemStore();
    writeSave(st, farmSave(77));
    writeSave(st, farmSave(78));
    st.setItem(SAVE_KEY, '{}');
    let l = loadSave(st);
    assert(l.status === 'bak' && l.data.farm === 77, `empty main: status ${l.status} farm ${l.data.farm}`);
    assert(st.getItem('furrowrush.save.corrupt') === '{}', 'damaged main not kept');
    // an empty shell never rotates into the backup
    writeSave(st, emptySave());
    writeSave(st, farmSave(80));
    assert(loadSave(st).data.farm === 80, 'good save lost');
    st.setItem(SAVE_KEY, '{"v":1,"slices":"oops","fields":7}');
    l = loadSave(st);
    assert(l.status === 'bak', `junk main: status ${l.status}`);
  });

  await t.test('save: an unreadable save with no backup starts fresh but keeps a copy', () => {
    const st = new MemStore();
    const bad = '{"v":1,"slices":{"economy":{"money":123456';
    st.setItem(SAVE_KEY, bad);
    const l = loadSave(st);
    assert(l.status === 'reset' && !l.readonly, `status ${l.status}`);
    assert(st.getItem('furrowrush.save.corrupt') === bad, 'no recoverable copy');
  });

  await t.test('save: crop ids that are Object.prototype keys never pass a crop check', async () => {
    const { siloSanitize, siloTotal, haulSanitize } = await import('../../src/game/systems/haulCore.ts');
    const { sanitizeCrew } = await import('../../src/game/systems/crewModel.ts');
    const bad = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'];
    for (const k of bad) assert(!CROPS[k], `CROPS['${k}'] is truthy`);
    const silo = siloSanitize(JSON.parse('{"built":true,"level":0,"stock":{"wheat":{"u":10,"v":30},"__proto__":{"u":5,"v":5},"constructor":{"u":5,"v":5}}}'));
    assert(Object.keys(silo.stock).join() === 'wheat' && siloTotal(silo) === 10, `silo stock ${JSON.stringify(silo.stock)}`);
    assert(haulSanitize({ owned: true, units: 10, value: 30, crop: 'constructor' }).crop === null, 'haul crop kept');
    const crew = sanitizeCrew({ hands: [{ crop: 'toString', sowCrop: 'constructor' }], hist: { F1: ['valueOf', 'wheat'] } }, 8);
    assert(crew.hands[0].crop === null && crew.hands[0].sowCrop === 'wheat' && crew.hist.F1?.join() === 'wheat', `crew ${JSON.stringify(crew)}`);
  });

  await t.test('save: a storage error is reported, not swallowed', () => {
    const st = new MemStore();
    const full: StorageLike = { getItem: (k) => st.getItem(k), setItem: () => { throw new Error('QuotaExceededError'); } };
    assert(writeSave(full, farmSave(1)) === 'fail', 'quota failure not reported');
  });

  await t.test('save: 1000 junk inputs never throw and always sanitize', () => {
    const rnd = mulberry32(99);
    const junk = (depth: number): unknown => {
      const r = rnd();
      if (depth > 3 || r < 0.15) return [null, undefined, NaN, Infinity, -1e308, '', 'x'.repeat(50), true, 0, -5][Math.floor(rnd() * 10)];
      if (r < 0.5) {
        const o: Record<string, unknown> = {};
        const keys = ['v', 'farm', 'slices', 'fields', 'savedAt', 'F1', 'crop', 'cells', 'clock', 'gb', '__proto__', 'constructor'];
        for (let i = 0; i < 1 + rnd() * 6; i++) o[keys[Math.floor(rnd() * keys.length)]] = junk(depth + 1);
        return o;
      }
      if (r < 0.7) return Array.from({ length: Math.floor(rnd() * 4) }, () => junk(depth + 1));
      return rnd() * 1e9 - 5e8;
    };
    for (let i = 0; i < 1000; i++) {
      const s = sanitizeSave(junk(0));
      if (!s) continue;
      assert(Number.isFinite(s.farm) && s.farm >= 0, 'bad farm clock');
      assert(s.v >= 1, 'bad version');
      for (const f of Object.values(s.fields)) assert(Number.isFinite(f.clock) && typeof f.cells === 'string', 'bad field');
      // and the loader survives the same junk as raw storage text
      const st = new MemStore();
      st.setItem(SAVE_KEY, JSON.stringify(junk(0)) ?? 'null');
      loadSave(st);
    }
  });

  await t.test('save: a newer-version save is never overwritten', () => {
    const st = new MemStore();
    const newer = JSON.stringify({ v: SAVE_VERSION + 1, farm: 9, slices: {}, fields: {} });
    st.setItem(SAVE_KEY, newer);
    const l = loadSave(st);
    assert(l.status === 'newer' && l.readonly, `status ${l.status}`);
    assert(writeSave(st, emptySave()) === 'newer', 'write was allowed');
    assert(st.getItem(SAVE_KEY) === newer, 'newer save changed');
  });

  await t.test('save: a damaged main save falls back to the backup', () => {
    const st = new MemStore();
    writeSave(st, farmSave(77));
    writeSave(st, farmSave(78)); // 77 becomes the backup
    st.setItem(SAVE_KEY, '{"v":1,"farm":');
    const l = loadSave(st);
    assert(l.status === 'bak' && l.data.farm === 77, `status ${l.status}`);
  });
}
