// Sky module checks (DESIGN §16 sky): weather picking + cadence, the day tint,
// growth/price/yield effects, storm targeting and the hail sweep, crow patches,
// save slices (fuzz + M1 compatibility) and the weather's effect on pacing.
import { CROPS } from '../../src/game/config/crops.ts';
import { CROWS, DAY, STORM, WEATHER, WEATHER_DEFS, WEATHER_KINDS, flatYieldAt, type WeatherKind } from '../../src/game/config/sky.ts';
import { COMBINE, WIDTHS } from '../../src/game/config/vehicles.ts';
import { Field } from '../../src/game/field/Field.ts';
import { OPS, type OpCtx } from '../../src/game/field/ops.ts';
import { decodeCells, encodeCells } from '../../src/game/save/cells.ts';
import { emptySave } from '../../src/game/save/schema.ts';
import { sanitizeSave } from '../../src/game/save/store.ts';
import { FLAG, NO_PLANT, STAGE } from '../../src/game/state.ts';
import {
  cellYield,
  cleanFlags,
  crowsDefault,
  daySun,
  dayPhase,
  eatPatch,
  fertShare,
  flattenCols,
  flockSize,
  freshCells,
  goldenAmount,
  growthFactor,
  nextGap,
  patchSize,
  pickFreshCell,
  pickKind,
  pickStormTarget,
  sanitizeCrows,
  sanitizeSky,
  skyDefault,
  standingRipe,
  sweepCols,
} from '../../src/game/systems/skyModel.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { FIELDS } from '../../src/game/world/layout.ts';
import { assert, type Suite } from './harness.ts';

const field = (i: number) => {
  const f = new Field(FIELDS[i], i);
  f.owned = true;
  f.clock = 1000;
  return f;
};

/** A field sown `age` seconds ago with wheat (age >= grow: ripe). */
function sown(i: number, age: number): Field {
  const f = field(i);
  f.reset(STAGE.SOWN, 'wheat', false);
  f.crop = 'wheat';
  for (let c = 0; c < f.n; c++) if (f.mask[c]) f.plant(c, f.clock - age);
  f.recount();
  return f;
}

const harvestCtx = (): OpCtx => ({ room: 1e9, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: (f, i) => cellYield(f.flags[i]) });

export async function suite(t: Suite): Promise<void> {
  await t.test('weather: kinds follow 40/25/20/15 and no storm before L7', () => {
    const rnd = mulberry32(11);
    const n = 40000;
    const hi: Record<string, number> = {};
    const lo: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const a = pickKind(rnd, 9);
      hi[a] = (hi[a] ?? 0) + 1;
      const b = pickKind(rnd, 5);
      lo[b] = (lo[b] ?? 0) + 1;
    }
    for (const k of WEATHER_KINDS) {
      const share = (hi[k] ?? 0) / n;
      assert(Math.abs(share - WEATHER_DEFS[k].weight) < 0.012, `${k} share ${share.toFixed(3)} vs ${WEATHER_DEFS[k].weight}`);
    }
    assert(!lo.storm, `a storm before L${STORM.level}`);
    const rest = 1 - WEATHER_DEFS.storm.weight;
    assert(Math.abs((lo.rain ?? 0) / n - WEATHER_DEFS.rain.weight / rest) < 0.012, 'L5 rain share not renormalised');
  });

  await t.test('weather: one event every 6 to 10 minutes, forecast 60 s ahead', () => {
    const rnd = mulberry32(3);
    let mn = 1e9;
    let mx = 0;
    for (let i = 0; i < 5000; i++) {
      const g = nextGap(rnd);
      mn = Math.min(mn, g);
      mx = Math.max(mx, g);
    }
    assert(mn >= 360 && mx <= 600, `gap range ${mn.toFixed(0)}..${mx.toFixed(0)}`);
    assert(WEATHER.warn === 60, 'forecast lead must be 60 s');
    assert(STORM.lockAt === 45, 'storm locks on 45 s out ("STORM IN 0:45")');
    assert(WEATHER_DEFS.golden.secs === 45, 'golden hour lasts 45 s');
  });

  await t.test('day tint: 8-minute cycle, 0xfff0d0 at noon to 0xffd9a8 at golden hour, never night', () => {
    assert(DAY.secs === 480, 'day is 8 minutes');
    assert(daySun(DAY.secs * 0.3) === 0xfff0d0, `noon sun ${daySun(DAY.secs * 0.3).toString(16)}`);
    assert(daySun(DAY.secs * DAY.goldenAt) === 0xffd9a8, `golden sun ${daySun(DAY.secs * DAY.goldenAt).toString(16)}`);
    assert(daySun(DAY.secs * 1.3) === daySun(DAY.secs * 0.3), 'cycle does not wrap');
    let minI = 1e9;
    for (let s = 0; s < DAY.secs; s += 1) minI = Math.min(minI, DAY.sunIntensity * (1 - DAY.goldenDim * goldenAmount(dayPhase(s))));
    assert(minI > DAY.sunIntensity * 0.85, `sun dims to ${minI.toFixed(2)}: that is night`);
  });

  await t.test('growth: rain ×1.5, heat ×0.7 unless fertilized, nothing when idle', () => {
    assert(growthFactor('rain', true, false) === 1.5, 'rain');
    assert(growthFactor('heat', true, false) === 0.7, 'heat');
    assert(growthFactor('heat', true, true) === 1, 'fertilized field must ignore heat');
    assert(growthFactor('rain', false, false) === 1, 'forecast must not change growth');
    assert(growthFactor('golden', true, false) === 1 && growthFactor('storm', true, false) === 1, 'golden/storm growth');
    const f = sown(2, 10);
    assert(fertShare(f) === 0, 'fert share');
    for (let i = 0; i < f.n; i++) if (f.mask[i] && i % 3) f.setFlag(i, FLAG.FERT, true);
    assert(fertShare(f) >= WEATHER.fertShare, `fert share ${fertShare(f).toFixed(2)}`);
  });

  await t.test('storm: locks onto the ripest field; the hail front flattens standing ripe cells to 50%', () => {
    const a = sown(0, 20);
    const b = sown(1, CROPS.wheat.growSecs + 5);
    const c = field(2);
    c.reset(STAGE.STUBBLE, null, false);
    assert(pickStormTarget([a, b, c]) === b, 'storm must pick the field with the most ripe cells');
    assert(pickStormTarget([c]) === c, 'with nothing sown the storm still has a target');
    // half the cells harvested before impact
    const H = OPS.get('harvest')!;
    const ctx0 = harvestCtx();
    let left = 0;
    for (let i = 0; i < b.n; i++) {
      if (!b.mask[i]) continue;
      if (i % b.w < b.w / 2) H.apply(b, i, ctx0);
      else left++;
    }
    assert(standingRipe(b) === left, 'standing ripe count');
    const cols = sweepCols(b);
    let flat = 0;
    for (let k = 0; k < 6; k++) flat += flattenCols(b, Math.floor((cols * k) / 6), Math.floor((cols * (k + 1)) / 6));
    assert(flat === left, `flattened ${flat}, expected ${left}`);
    assert(flattenCols(b, 0, cols) === 0, 'flattening twice');
    // flattened cells still harvest, at half yield
    const hc = harvestCtx();
    for (let i = 0; i < b.n; i++) if (b.isRipe(i)) H.apply(b, i, hc);
    assert(Math.abs(hc.units - left * CROPS.wheat.yield * STORM.flatYield) < 1e-6, `flat harvest ${hc.units} vs ${left * 0.5}`);
    // stale marks are cleaned once the plant is gone, so the next crop is healthy
    assert(cleanFlags(b) === left, 'flags not cleaned after harvest');
    for (let i = 0; i < b.n; i++) assert(!(b.flags[i] & (FLAG.FLAT | FLAG.EATEN)), 'stale flag');
  });

  await t.test('storm: flags survive the save round trip', () => {
    const f = sown(3, CROPS.wheat.growSecs + 1);
    flattenCols(f, 0, 5);
    eatPatch(f, f.x0 + 20, f.z0 + 10, 30);
    const dec = decodeCells(encodeCells(f), f.n)!;
    let flat = 0;
    let eaten = 0;
    for (let i = 0; i < f.n; i++) {
      assert(dec.flags[i] === f.flags[i], 'flags differ after decode');
      if (dec.flags[i] & FLAG.FLAT) flat++;
      if (dec.flags[i] & FLAG.EATEN) eaten++;
    }
    assert(flat === 5 * f.h && eaten === 30, `flat ${flat}, eaten ${eaten}`);
  });

  await t.test('storm: small fields are winnable in 45 s at their era header, big ones lose at most half', () => {
    // pass time = strip / work speed + an assisted U-turn
    const plan: Array<[number, number]> = [
      [0, WIDTHS[1]],
      [1, WIDTHS[1]],
      [2, WIDTHS[2]],
      [3, WIDTHS[2]],
    ];
    for (const [i, w] of plan) {
      const L = FIELDS[i];
      const passes = Math.ceil(L.h / w);
      const secs = passes * (L.w / COMBINE.move.workSpeed + 1.5);
      assert(secs < STORM.lockAt, `${L.id}: ${secs.toFixed(0)} s to clear at ${w} m`);
    }
    assert(STORM.flatYield >= 0.5, 'hail must never take more than half before L10');
    assert(flatYieldAt(STORM.hardLevel - 1) === STORM.flatYield && flatYieldAt(STORM.hardLevel) === STORM.hardYield && STORM.hardYield >= 0.3, 'hard hail from L10 keeps at least 30%');
    assert(cellYield(FLAG.FLAT, STORM.hardLevel) === STORM.hardYield && cellYield(FLAG.FLAT) === STORM.flatYield, 'cellYield follows the level');
  });

  await t.test('crows: a crow that eats costs about 5% of the field; patches and flocks stay in range', () => {
    for (let fi = 0; fi < FIELDS.length; fi++) {
      const f = sown(fi, 3);
      const n = eatPatch(f, f.cx, f.cz, patchSize(f));
      assert(n === patchSize(f), `${f.id}: ate ${n} of ${patchSize(f)}`);
      let full = 0;
      let got = 0;
      for (let i = 0; i < f.n; i++) {
        if (!f.mask[i]) continue;
        full += 1;
        got += cellYield(f.flags[i]);
      }
      const loss = 1 - got / full;
      assert(Math.abs(loss - 0.05) < 0.012, `${f.id}: one crow costs ${(loss * 100).toFixed(1)}%`);
    }
    const rnd = mulberry32(9);
    for (let i = 0; i < 2000; i++) {
      const lv = 2 + Math.floor(rnd() * 20);
      const s = flockSize(rnd, lv);
      assert(s >= CROWS.min && s <= CROWS.max, `flock ${s} at L${lv}`);
      if (lv <= 3) assert(s <= 3, `early flock too big: ${s}`);
    }
    assert(CROWS.cash === 2, '+$2 per scared crow');
  });

  await t.test('crows: only land on fresh seed', () => {
    const f = sown(2, CROPS.wheat.growSecs * 0.9);
    assert(freshCells(f) === 0, 'grown crop counted as fresh');
    assert(pickFreshCell(f, mulberry32(1)) === -1, 'picked a grown cell');
    const g = sown(2, 2);
    assert(freshCells(g) === g.cells, 'fresh count');
    const c = pickFreshCell(g, mulberry32(1));
    assert(c >= 0 && g.stage[c] === STAGE.SOWN && g.sow[c] < NO_PLANT, 'fresh pick');
  });

  await t.test('save slices: defaults, 1000-input garbage fuzz, and M1 saves load untouched', () => {
    const d = sanitizeSky(undefined);
    assert(JSON.stringify(d) === JSON.stringify(skyDefault()), 'missing slice must be the default');
    assert(JSON.stringify(sanitizeCrows(undefined)) === JSON.stringify(crowsDefault()), 'crows default');
    const rnd = mulberry32(77);
    const junk = (): unknown => {
      const r = rnd();
      if (r < 0.15) return null;
      if (r < 0.3) return rnd() * 1e12 - 5e11;
      if (r < 0.4) return 'storm';
      if (r < 0.5) return NaN;
      if (r < 0.6) return [1, 2, 3];
      if (r < 0.7) return { kind: 'storm', phase: 2, t: 1e9, target: 'F9' };
      if (r < 0.8) return Infinity;
      return { x: rnd() };
    };
    const keys = Object.keys(skyDefault());
    for (let i = 0; i < 1000; i++) {
      const raw: Record<string, unknown> = {};
      for (const k of keys) if (rnd() < 0.7) raw[k] = junk();
      const s = sanitizeSky(rnd() < 0.1 ? junk() : raw);
      for (const k of keys) assert(k in s, `missing ${k}`);
      assert((['', ...WEATHER_KINDS] as string[]).includes(s.kind), `kind ${s.kind}`);
      assert(s.phase >= 0 && s.phase <= 2 && (s.phase === 0) === (s.kind === ''), `phase ${s.phase} kind ${s.kind}`);
      const maxT = s.phase === 1 ? WEATHER.warn : s.phase === 2 ? WEATHER_DEFS[s.kind as WeatherKind].secs : 0;
      assert(Number.isFinite(s.t) && s.t >= 0 && s.t <= maxT, `t ${s.t}`);
      assert(Number.isFinite(s.next) && s.next <= WEATHER.gapMax, `next ${s.next}`);
      assert(s.day >= 0 && s.day <= DAY.secs, `day ${s.day}`);
      assert(s.target === '' || /^F[1-8]$/.test(s.target), `target ${s.target}`);
      const c = sanitizeCrows(junk());
      assert(Number.isFinite(c.seen + c.scared + c.eaten + c.flocks), 'crows slice');
    }
    // an M1 save (no sky/crows slices) keeps every slice it had; a newer sky slice survives an older build
    const m1 = emptySave();
    m1.slices = { economy: { money: 123, lifetime: 456 }, levels: { bonusXp: 0, level: 3 }, fields: { owned: ['F1', 'F2'], tutorialArcs: 0 } };
    const back = sanitizeSave(JSON.parse(JSON.stringify(m1)))!;
    assert(JSON.stringify(back.slices) === JSON.stringify(m1.slices), 'M1 slices changed on load');
    const withSky = emptySave();
    withSky.slices = { sky: { seen: 3, kind: 'rain', phase: 2, t: 30, future: 1 } };
    assert(JSON.stringify(sanitizeSave(JSON.parse(JSON.stringify(withSky)))!.slices.sky) === JSON.stringify(withSky.slices.sky), 'sky slice altered by the core sanitizer');
    const sk = sanitizeSky(withSky.slices.sky);
    assert(sk.kind === 'rain' && sk.phase === 2 && sk.t === 30 && sk.seen === 3, 'valid sky slice lost on load');
  });

  await t.test('pacing: weather is a mild net boost to growth, never a slog (60 min after L5)', () => {
    // event-level model: average growth multiplier over an hour of play at L7+
    const rnd = mulberry32(2024);
    let total = 0;
    let weighted = 0;
    let events = 0;
    let storms = 0;
    const runs = 200;
    for (let r = 0; r < runs; r++) {
      let time = 0;
      while (time < 3600) {
        const gap = nextGap(rnd) + WEATHER.warn;
        time += gap;
        weighted += gap;
        const k = pickKind(rnd, 9);
        const secs = WEATHER_DEFS[k].secs;
        time += secs;
        events++;
        if (k === 'storm') storms++;
        weighted += secs * growthFactor(k, true, false);
        total += gap + secs;
      }
    }
    const mean = weighted / total;
    const perHour = events / runs;
    assert(mean > 1 && mean < 1.06, `mean growth multiplier ${mean.toFixed(3)}`);
    assert(perHour >= 5 && perHour <= 9.5, `${perHour.toFixed(1)} events per hour`);
    // storms are the main hazard: a quarter of the events from L7 (balance review)
    assert(storms / events > 0.2 && storms / events < 0.3, `storm share ${(storms / events).toFixed(2)}`);
  });
}
