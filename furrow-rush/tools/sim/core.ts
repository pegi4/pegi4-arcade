// Pure-logic tests: kinematics, tractrix, sweep coverage, cell ops, save round-trip,
// sanitize fuzz and the newer-version guard (DESIGN §15).
import { TRACTOR, COMBINE } from '../../src/game/config/vehicles.ts';
import { CROPS } from '../../src/game/config/crops.ts';
import { Field } from '../../src/game/field/Field.ts';
import { OPS, type OpCtx } from '../../src/game/field/ops.ts';
import { sweepQuad } from '../../src/game/field/sweep.ts';
import { decodeCells, encodeCells, sowFromG8 } from '../../src/game/save/cells.ts';
import { SAVE_KEY, SAVE_VERSION, emptySave } from '../../src/game/save/schema.ts';
import { loadSave, sanitizeSave, writeSave, type StorageLike } from '../../src/game/save/store.ts';
import { NO_PLANT, STAGE } from '../../src/game/state.ts';
import { mulberry32, wrapAngle } from '../../src/game/util.ts';
import { newKin, stepKin } from '../../src/game/vehicles/kinematics.ts';
import { alignTrailer, tractrix } from '../../src/game/vehicles/hitch.ts';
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
      const p = { topSpeed: P.roadSpeed, turnRadius: P.turnRadius, maxYaw: P.maxYaw };
      const k = newKin();
      for (let i = 0; i < 20000; i++) {
        const dt = 1 / 240 + rnd() * 0.12;
        stepKin(k, p, rnd() * Math.PI * 2 - Math.PI, rnd() < 0.1 ? 0 : rnd(), dt);
        assert(k.speed >= 0, 'speed went negative (reverse)');
        assert(k.speed <= p.topSpeed + 1e-6, `speed ${k.speed} > top ${p.topSpeed}`);
        assert(Math.abs(k.yawRate) <= p.maxYaw + 1e-6, `yaw ${k.yawRate} > ${p.maxYaw}`);
        assert(Number.isFinite(k.x) && Number.isFinite(k.heading), 'non-finite state');
      }
    }
  });

  await t.test('kinematics: letting go stops within 0.7 s', () => {
    const p = { topSpeed: TRACTOR.move.roadSpeed, turnRadius: TRACTOR.move.turnRadius, maxYaw: TRACTOR.move.maxYaw };
    const k = newKin();
    for (let i = 0; i < 240; i++) stepKin(k, p, 0, 1, 1 / 60);
    let tStop = 0;
    while (k.speed > 0.01 && tStop < 3) {
      stepKin(k, p, 0, 0, 1 / 60);
      tStop += 1 / 60;
    }
    assert(tStop <= 0.7, `stopped after ${tStop.toFixed(2)} s`);
  });

  await t.test('kinematics: a 180° flick swings round, never spins in place', () => {
    const p = { topSpeed: COMBINE.move.workSpeed, turnRadius: COMBINE.move.turnRadius, maxYaw: COMBINE.move.maxYaw };
    const k = newKin(0, 0, 0);
    for (let i = 0; i < 120; i++) stepKin(k, p, 0, 1, 1 / 60);
    let minSpeed = 1e9;
    for (let i = 0; i < 240; i++) {
      stepKin(k, p, Math.PI, 1, 1 / 60);
      minSpeed = Math.min(minSpeed, k.speed);
    }
    assert(minSpeed > 0.5, `speed dropped to ${minSpeed.toFixed(2)} (pivot)`);
    assert(Math.abs(wrapAngle(k.heading - Math.PI)) < 0.2, 'did not come round');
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
    assert(writeSave(st, d), 'write refused');
    const l = loadSave(st);
    assert(l.status === 'ok' && !l.readonly, `status ${l.status}`);
    assert(l.data.farm === 1234.5 && (l.data.slices.economy as { money: number }).money === 42, 'data lost');
    assert(st.getItem('furrowrush.save.bak') !== null, 'no backup written on load');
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
    assert(!writeSave(st, emptySave()), 'write was allowed');
    assert(st.getItem(SAVE_KEY) === newer, 'newer save changed');
  });

  await t.test('save: a damaged main save falls back to the backup', () => {
    const st = new MemStore();
    const d = emptySave();
    d.farm = 77;
    writeSave(st, d);
    loadSave(st); // copies to .bak
    st.setItem(SAVE_KEY, '{"v":1,"farm":');
    const l = loadSave(st);
    assert(l.status === 'bak' && l.data.farm === 77, `status ${l.status}`);
  });
}
