// Meta module checks (achievements, Crop Almanac, daily tasks, paint shop):
// pure config/model tests, a save fuzz, the repaint speed, a pacing bound with the
// meta bonuses switched on, and an integration run of the real meta + almanac
// systems on a headless GameCtx (three.js scene, no DOM, no renderer).
import { parkPrompt } from '../../src/game/ui/parkPrompt.ts';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { CROPS } from '../../src/game/config/crops.ts';
import { levelFor, xpFor } from '../../src/game/config/levels.ts';
import {
  ACHIEVEMENTS, ALMANAC, DAILY, GAUGES, PAINT_TARGETS, STAT_KEYS, SWATCHES, TOTAL_ACH_STARS,
  chestCoins, chestStars, dailyTarget, localDay, makeDailyTasks, masteryMult, masteryStars, secsToNextDay, type CropLite, type DailyKind,
} from '../../src/game/config/meta.ts';
import { bumpDaily, claimDaily, dailyDone, defDaily, liveStreak, rollDaily, sanitizeAlmanac, sanitizeMeta } from '../../src/game/meta/model.ts';
import { Painter, analyzePaint } from '../../src/game/meta/repaint.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { assert, near, type Suite } from './harness.ts';
import { runPacing } from './pacing.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../../src/game');
const crops = (): CropLite[] => Object.values(CROPS).map((c) => ({ id: c.id, name: c.name, icon: c.icon, level: c.level }));

/** A painted test mesh like parts.ts makes: per-triangle jitter around a base colour. */
function paintedGeo(colors: number[], tris: number, seed = 1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(tris * 9);
  const col = new Float32Array(tris * 9);
  const rnd = mulberry32(seed);
  const c = new THREE.Color();
  for (let t = 0; t < tris; t++) {
    c.setHex(colors[t % colors.length]).multiplyScalar(1 + (rnd() - 0.5) * 0.06);
    for (let k = 0; k < 3; k++) {
      pos[t * 9 + k * 3] = rnd();
      col[t * 9 + k * 3] = c.r;
      col[t * 9 + k * 3 + 1] = c.g;
      col[t * 9 + k * 3 + 2] = c.b;
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function junk(rnd: () => number, depth = 0): unknown {
  const r = rnd();
  if (depth > 3 || r < 0.15) return [null, undefined, NaN, -1, 1e300, 'x', true, '__proto__', 42][Math.floor(rnd() * 9)];
  if (r < 0.4) return Array.from({ length: Math.floor(rnd() * 5) }, () => junk(rnd, depth + 1));
  const o: Record<string, unknown> = {};
  const keys = ['stars', 'got', 'seen', 'stats', 'sown', 'crown', 'daily', 'paint', 'owned', 'on', 'hints', 'tasks', 'day', 'k', 'n', 'have', 'units', 'fields', 'visited', 'wheat', 'tractor', 'festival', 'streak', 'last', 'claimed', 'constructor'];
  for (let i = 0; i < 6; i++) o[keys[Math.floor(rnd() * keys.length)]] = junk(rnd, depth + 1);
  return o;
}

export async function suite(t: Suite): Promise<void> {
  await t.test('achievements: ~30 with unique ids, known stats and reachable paint', () => {
    assert(ACHIEVEMENTS.length >= 28 && ACHIEVEMENTS.length <= 52, `${ACHIEVEMENTS.length} achievements`);
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    assert(ids.size === ACHIEVEMENTS.length, 'duplicate achievement id');
    for (const a of ACHIEVEMENTS) {
      assert(STAT_KEYS.includes(a.stat), `${a.id}: unknown stat ${a.stat}`);
      assert(a.need > 0 && a.stars >= 1 && a.stars <= 3, `${a.id}: bad need/stars`);
    }
    for (const g of GAUGES) assert(STAT_KEYS.includes(g), 'gauge not a stat');
    const paint = SWATCHES.reduce((s, w) => s + w.cost, 0);
    // trophies alone buy most of the shop; daily chests (2+ stars a day) finish it
    assert(TOTAL_ACH_STARS >= paint * 0.6, `achievement stars ${TOTAL_ACH_STARS} vs paint ${paint}`);
    assert(SWATCHES[0].cost <= 5, 'first swatch should come within minutes');
    console.log(`    ${ACHIEVEMENTS.length} trophies, ${TOTAL_ACH_STARS} ★ · paint shop ${SWATCHES.length} swatches, ${paint} ★`);
  });

  await t.test('paint swatches are original (no brand schemes: green+yellow, solid red, orange, lime, mustard)', () => {
    const c = new THREE.Color();
    const hsl = { h: 0, s: 0, l: 0 };
    for (const s of SWATCHES) {
      c.setHex(s.main).getHSL(hsl);
      const h = hsl.h * 360;
      const vivid = hsl.s > 0.45 && hsl.l > 0.25 && hsl.l < 0.75;
      assert(!(vivid && (h < 15 || h > 345)), `${s.id} reads as solid red`);
      assert(!(vivid && h >= 15 && h < 45), `${s.id} reads as orange`);
      assert(!(vivid && h >= 45 && h < 65), `${s.id} reads as mustard/yellow`);
      assert(!(vivid && h >= 65 && h < 160), `${s.id} reads as green/lime`);
    }
    const ids = new Set(SWATCHES.map((s) => s.id));
    assert(ids.size === 6 && !ids.has('factory'), 'six swatches');
  });

  await t.test('almanac: stars at 1k/10k/100k/1M/10M, +5% price each', () => {
    assert(masteryStars(0) === 0 && masteryStars(999) === 0 && masteryStars(1000) === 1, 'first star at 1k');
    assert(masteryStars(9999) === 1 && masteryStars(1e4) === 2 && masteryStars(1e5) === 3 && masteryStars(1e6) === 4 && masteryStars(1e7) === 5 && masteryStars(1e12) === 5, 'star thresholds');
    assert(Math.abs(masteryMult(3) - (1 + 3 * ALMANAC.bonus)) < 1e-9 && ALMANAC.bonus === 0.05 && masteryMult(0) === 1, 'price mult');
    assert(ALMANAC.level === 3, 'Almanac at L3');
  });

  await t.test('daily: deterministic, 2 everyday + 1 challenge, targets grow with level', () => {
    const cl = crops();
    for (let day = 19000; day < 19400; day++)
      for (const lvl of [4, 5, 7, 10, 14, 20, 30]) {
        const a = makeDailyTasks(day, lvl, cl, mulberry32(day * 7919 + 17));
        const b = makeDailyTasks(day, lvl, cl, mulberry32(day * 7919 + 17));
        assert(JSON.stringify(a) === JSON.stringify(b), 'not deterministic');
        assert(a.length === 3 && new Set(a.map((x) => x.k)).size === 3, 'three distinct tasks');
        assert(!a[0].hard && !a[1].hard && a[2].hard, 'two everyday + one challenge');
        for (const x of a) {
          assert(Number.isInteger(x.n) && x.n > 0, `bad target ${x.k} ${x.n}`);
          if (x.k === 'harvestCrop') assert(CROPS[x.crop] && CROPS[x.crop].level <= lvl && x.crop !== 'wheat', `locked crop ${x.crop} at L${lvl}`);
          if (x.k === 'combo') assert(x.step >= 2 && x.step <= 4, 'combo step');
        }
      }
    for (const k of ['harvest', 'earn', 'work', 'sell', 'fields'] as DailyKind[]) {
      let prev = 0;
      for (let l = DAILY.level; l <= 30; l++) {
        const n = dailyTarget(k, l).n;
        assert(n >= prev, `${k} target shrinks at L${l}`);
        prev = n;
      }
    }
    assert(chestCoins(10, 3) > chestCoins(10, 1) && chestCoins(12, 1) > chestCoins(6, 1), 'chest grows with level and streak');
    assert(chestCoins(10, 99) === chestCoins(10, DAILY.streakCap + 1), 'streak bonus is capped');
    assert(chestStars(7) === DAILY.chestStars + DAILY.weekStars && chestStars(3) === DAILY.chestStars, 'week bonus stars');
    const s = secsToNextDay(Date.now());
    assert(s > 0 && s <= 86400, 'seconds to midnight');
    assert(localDay(Date.now() + 86400000) === localDay(Date.now()) + 1, 'local day steps');
  });

  await t.test('daily: roll, progress, claim, streak and clock tricks', () => {
    const d = defDaily();
    const cl = crops();
    assert(rollDaily(d, 20000, 6, cl) !== null && d.tasks.length === 3 && d.day === 20000, 'first roll');
    assert(rollDaily(d, 20000, 6, cl) === null, 'same day keeps tasks');
    assert(rollDaily(d, 19990, 6, cl) === null, 'clock set back keeps tasks');
    const finish = () => {
      for (const x of d.tasks) bumpDaily(d, x.k, x.n, x.crop, x.step || 0, 0);
    };
    // combo: one combo counts once however far it climbs
    const c = defDaily();
    c.tasks = [{ k: 'combo', n: 3, crop: '', step: 2, have: 0, hard: true }, { k: 'sell', n: 1, crop: '', step: 0, have: 0, hard: false }, { k: 'work', n: 1, crop: '', step: 0, have: 0, hard: false }];
    bumpDaily(c, 'combo', 1, '', 1, 0);
    bumpDaily(c, 'combo', 1, '', 2, 1);
    bumpDaily(c, 'combo', 1, '', 3, 2);
    bumpDaily(c, 'combo', 1, '', 4, 3);
    assert(c.tasks[0].have === 1, `one combo counted ${c.tasks[0].have} times`);
    bumpDaily(c, 'combo', 1, '', 3, 0);
    assert((c.tasks[0].have as number) === 2, 'a new combo counts again');
    finish();
    assert(dailyDone(d), 'tasks finish');
    let r = claimDaily(d, 20000, 6);
    assert(r.streak === 1 && d.claimed && r.coins === chestCoins(6, 1), 'first claim');
    assert(bumpDaily(d, 'sell', 5) === 0, 'no progress after the claim');
    rollDaily(d, 20001, 6, cl);
    assert(!d.claimed && liveStreak(d, 20001) === 1, 'next day keeps the streak alive');
    finish();
    r = claimDaily(d, 20001, 6);
    assert(r.streak === 2 && d.best === 2, 'streak 2');
    rollDaily(d, 20004, 6, cl);
    assert(liveStreak(d, 20004) === 0, 'a missed day breaks the streak');
    finish();
    r = claimDaily(d, 20004, 6);
    assert(r.streak === 1 && d.best === 2, 'streak restarts, best stays');
    // a finished but unopened chest is reported on the next roll (the system pays it)
    rollDaily(d, 20005, 6, cl);
    finish();
    const late = rollDaily(d, 20006, 7, cl);
    assert(late && late.unclaimed && late.oldDay === 20005 && late.oldLevel === 6, 'unopened chest is handed over');
    for (let i = 0, day = 20010; i < 7; i++, day++) {
      rollDaily(d, day, 8, cl);
      finish();
      r = claimDaily(d, day, 8);
    }
    assert(r.streak === 7 && r.stars === DAILY.chestStars + DAILY.weekStars, 'a week in a row pays the week stars');
  });

  await t.test('save: meta + almanac slices survive 1000 junk inputs and round-trip', () => {
    const rnd = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const raw = junk(rnd);
      const m = sanitizeMeta(raw);
      const a = sanitizeAlmanac(raw);
      assert(Number.isFinite(m.stars) && m.stars >= 0 && Array.isArray(m.got) && m.seen <= m.got.length, 'meta shape');
      assert(m.daily.tasks.length === 0 || m.daily.tasks.length === 3, 'daily tasks');
      assert(!m.fresh && !a.fresh, 'sanitized slices are not fresh');
      for (const k of Object.keys(m.paint.on)) assert(m.paint.on[k] === 'factory' || m.paint.owned.includes(m.paint.on[k]), 'paint on an unowned swatch');
      for (const k of Object.keys(a.stars)) assert(a.stars[k] <= masteryStars(a.units[k] ?? 0), 'almanac stars above units');
      assert(Object.getPrototypeOf(m.stats) === Object.prototype && !Object.hasOwn(m.stats, '__proto__'), 'prototype pollution');
    }
    const m = sanitizeMeta({ stars: 7, got: ['first_cut', 'future_trophy'], seen: 1, stats: { harvest: 1500, sunflowerThing: 2 }, daily: { day: 20000, level: 6, tasks: makeDailyTasks(20000, 6, crops(), mulberry32(1)), claimed: false, streak: 2, best: 3, last: 19999 }, paint: { owned: ['berry'], on: { tractor: 'berry', combine: 'pearl', truck: 'factory' } }, hints: 3, ribbons: 2, festival: { level: 1, at: 5 } });
    const back = sanitizeMeta(JSON.parse(JSON.stringify(m)));
    assert(JSON.stringify(back) === JSON.stringify(m), 'meta round-trip');
    assert(m.got.includes('future_trophy') && m.stats.sunflowerThing === 2, 'unknown ids from newer modules are kept');
    assert(m.paint.on.tractor === 'berry' && !m.paint.on.combine && m.paint.on.truck === 'factory', 'paint ownership enforced');
    assert(m.ribbons === 2 && m.festival.level === 1, 'festival placeholders kept');
    const a = sanitizeAlmanac({ units: { wheat: 12000, sunflower: 2000 }, fields: { wheat: 4 }, stars: { wheat: 5, sunflower: 1 }, visited: true });
    assert(a.stars.wheat === 2 && a.stars.sunflower === 1 && a.units.sunflower === 2000, 'almanac clamps stars to units, keeps module crops');
  });

  await t.test('repaint: only factory paint changes, factory restores exactly, < 1 ms', () => {
    const main = PAINT_TARGETS.tractor.main;
    const dark = PAINT_TARGETS.tractor.dark;
    const other = [0xfff3d6, 0x3a3d45, 0xbfe9ff, 0xffd23f];
    const geo = paintedGeo([main, dark, ...other], 3000);
    const before = (geo.getAttribute('color').array as Float32Array).slice();
    const a = analyzePaint(geo, main, dark);
    assert(a && a.idx.length === (3000 / 6) * 2 * 3, `matched ${a?.idx.length}`);
    const p = new Painter(main, dark);
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geo));
    const sw = SWATCHES[0];
    p.set(sw.id, sw.main, sw.dark);
    const t0 = performance.now();
    p.sync(root);
    const ms = performance.now() - t0;
    const after = geo.getAttribute('color').array as Float32Array;
    let changed = 0;
    for (let i = 0; i < after.length; i += 3) if (after[i] !== before[i] || after[i + 1] !== before[i + 1] || after[i + 2] !== before[i + 2]) changed++;
    assert(changed === a!.idx.length, `changed ${changed} vertices`);
    // second sync is a no-op (already in this paint)
    p.sync(root);
    assert(p.touched === 0, 'repainted twice');
    p.set('factory', main, dark);
    const t1 = performance.now();
    p.sync(root);
    const ms2 = performance.now() - t1;
    let err = 0;
    for (let i = 0; i < after.length; i++) err = Math.max(err, Math.abs(after[i] - before[i]));
    assert(err < 1e-5, `factory paint off by ${err}`);
    // a rebuilt geometry (upgrade) is found and painted on the next sync
    p.set(sw.id, sw.main, sw.dark);
    p.sync(root);
    const fresh = paintedGeo([main], 60, 5);
    root.add(new THREE.Mesh(fresh));
    p.sync(root);
    assert((p.touched as number) === 180, `new geometry not painted (${p.touched})`);
    console.log(`    repaint ${a!.idx.length} vertices: ${ms.toFixed(3)} ms, back to factory ${ms2.toFixed(3)} ms`);
    assert(ms2 < 1, `repaint took ${ms2.toFixed(2)} ms`);
  });

  await t.test('pacing with meta on (upper bound): checkpoints stay within ±20%', () => {
    const log = runPacing(62);
    const snaps = log.snapshots;
    const at = (n: number) => log.levelAt[n] ?? Infinity;
    // upper bound: every $ earned counts as wheat sold at base price, so mastery stars
    // come as early as they possibly can, and the bonus multiplies all income
    const unlockT = at(ALMANAC.level);
    const chestT = at(DAILY.level) + 300;
    let boosted = 0;
    let prev = 0;
    let prevT = 0;
    let prevB = 0;
    let chestPaid = false;
    const lvAt: Record<number, number> = {};
    for (const s of snaps) {
      const d = s.lifetime - prev;
      prev = s.lifetime;
      const stars = s.t >= unlockT ? masteryStars(s.lifetime / CROPS.wheat.price) : 0;
      boosted += d * masteryMult(stars);
      if (!chestPaid && s.t >= chestT) {
        chestPaid = true;
        boosted += chestCoins(levelFor(boosted), 1);
      }
      // the level-up moment, interpolated between snapshots
      for (let k = 2; k <= levelFor(boosted); k++) {
        if (lvAt[k] !== undefined) continue;
        const need = xpFor(k);
        lvAt[k] = boosted > prevB ? prevT + ((Math.max(prevB, need) - prevB) / (boosted - prevB)) * (s.t - prevT) : s.t;
      }
      prevT = s.t;
      prevB = boosted;
    }
    const mm = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
    console.log(`    meta-boosted (bound): L5 ${mm(lvAt[5])} · L8 ${mm(lvAt[8])} · L10 ${mm(lvAt[10])} (base ${mm(at(5))} · ${mm(at(8))} · ${mm(at(10))})`);
    near(lvAt[5], 600, 0.2, 'L5 s');
    near(lvAt[8], 1800, 0.2, 'L8 s');
    near(lvAt[10], 3600, 0.2, 'L10 s');
  });

  await t.test('integration: meta + almanac systems on a headless farm', async () => {
    await integration();
  });
}

// ---- headless integration --------------------------------------------------------

/** Node can't resolve the app's extensionless imports: try `.ts` for relative specifiers. */
let hooked = false;
function hook(): void {
  if (hooked) return;
  hooked = true;
  const code = `export async function resolve(s, c, next) {
    try { return await next(s, c); } catch (e) {
      if ((s.startsWith('./') || s.startsWith('../')) && !/\\.[a-z]+$/i.test(s)) { try { return await next(s + '.ts', c); } catch {} }
      throw e;
    }
  }`;
  register('data:text/javascript,' + encodeURIComponent(code));
}

const imp = async (rel: string) => (await import(pathToFileURL(join(SRC, rel)).href)) as Record<string, any>;

/** Any method is a no-op; listed fields keep their values. */
function stub(fields: Record<string, unknown> = {}): any {
  return new Proxy(fields, { get: (o, k) => (k in o ? o[k as string] : () => {}) });
}

async function integration(): Promise<void> {
  hook();
  const [{ createCtx, newWorker }, { Registry }, { HudStore }, { emptySave }, { almanacSystem }, { metaSystem }, { economySystem }, { levelsSystem }, { shopSystem }, { metaHud }, { buildTractor }, { buildCombine, headerGeo }, { newKin }, { moment }] = await Promise.all([
    imp('ctx.ts'),
    imp('registry.ts'),
    imp('ui/hudStore.ts'),
    imp('save/schema.ts'),
    imp('systems/almanac.ts'),
    imp('systems/meta.ts'),
    imp('systems/economy.ts'),
    imp('systems/levels.ts'),
    imp('systems/shop.ts'),
    imp('meta/store.ts'),
    imp('vehicles/meshes/tractor.ts'),
    imp('vehicles/meshes/combine.ts'),
    imp('vehicles/kinematics.ts'),
    imp('ui/moment.ts'),
  ]);
  let now = Date.UTC(2026, 5, 10, 12);
  const realNow = Date.now;
  Date.now = () => now;
  const timeout = globalThis.setTimeout;
  (globalThis as any).setTimeout = (fn: () => void) => {
    fn();
    return 0;
  };
  try {
    const boot = (slices: Record<string, unknown>) => {
      const hud = new HudStore();
      const save = emptySave();
      let saves = 0;
      const ctx = createCtx({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        renderer: null,
        root: null,
        input: stub({ touched: true }),
        rng: mulberry32(3),
        hud,
        sfx: stub({ ctx: null, bus: null, muted: false, noiseBuf: null }),
        engine: stub(),
        fx: { overlay: stub(), particles: stub(), grain: stub({ moundTop: () => 0 }), coins: stub(), juice: stub(), anchors: stub(), waves: stub() },
        cam: stub(),
        save,
        flags: { dev: false, bench: false, fps: false, fresh: true },
        saveNow: () => saves++,
      });
      const rigs = { tractor: buildTractor(), combine: buildCombine() };
      for (const id of ['combine', 'tractor'] as const) {
        ctx.garage.registerVehicle({ id, name: id, icon: '', kin: newKin(id === 'combine' ? -3 : -16, 8), camDist: 20, tool: null, worker: newWorker(id), fieldId: null, harvests: id === 'combine', ops: [], root: rigs[id].root });
      }
      ctx.fields.byId.F1.owned = true;
      ctx.fields.byId.F1.crop = 'wheat';
      const reg = new Registry([shopSystem, economySystem, levelsSystem, almanacSystem, metaSystem]);
      moment.reset();
      reg.init(ctx, slices);
      const step = (sec: number) => {
        for (let k = 0; k < sec * 30; k++) {
          ctx.clock.time += 1 / 30;
          ctx.clock.real += 1 / 30;
          // no fx system here: tick the shared HUD moment gate the way HudStore.pump does
          moment.tick(1 / 30);
          reg.update(1 / 30);
          reg.late(1 / 30);
        }
      };
      return { ctx, reg, rigs, step, saves: () => saves };
    };
    const cells = (ctx: any, op: string, n: number, units = 0, bumpers = 0) => ctx.bus.emit('cellsChanged', { field: 'F1', op, vehicle: 'combine', cells: n, units, bumpers, finish: false, x: 0, z: 0 });
    const done = (ctx: any, op: string, grade: string) => ctx.bus.emit('fieldDone', { field: 'F1', op, grade, efficiency: 0.9, crop: 'wheat' });
    const sell = (ctx: any, money: number) => {
      ctx.bus.emit('sold', { money: money / 2, units: 10, crop: 'wheat', x: 0, z: 0, done: false });
      ctx.bus.emit('sold', { money: money / 2, units: 10, crop: 'wheat', x: 0, z: 0, done: true });
    };

    // --- a new farm ---
    const g = boot({});
    const { ctx } = g;
    g.step(1);
    assert(!metaHud.getState().visible, 'trophy button hidden on a brand-new farm');
    done(ctx, 'harvest', 'S');
    g.step(0.5);
    const st = () => g.reg.collect({}).meta as any;
    assert(st().got.includes('first_cut') && st().got.includes('spotless'), `first trophies: ${st().got}`);
    g.step(0.3);
    assert(metaHud.getState().popup && metaHud.getState().visible, 'unlock card + button show');
    assert(metaHud.getState().intro !== '', 'button intro bubble');
    // almanac: counts before L3, celebrates once open
    cells(ctx, 'harvest', 400, 1200, 3);
    g.step(0.5);
    assert((g.reg.collect({}).almanac as any).units.wheat === 1200, 'almanac counts units');
    assert(Math.abs(ctx.economy.price('wheat') - CROPS.wheat.price) < 1e-9, 'no bonus before the Almanac opens');
    ctx.economy.earn(2000, 'debug');
    g.step(0.5);
    assert(ctx.unlocks.level >= 3, `level ${ctx.unlocks.level}`);
    g.step(4);
    const alm = g.reg.collect({}).almanac as any;
    assert(alm.stars.wheat === 1, `wheat mastery star: ${JSON.stringify(alm.stars)}`);
    assert(Math.abs(ctx.economy.price('wheat') - CROPS.wheat.price * (1 + ALMANAC.bonus)) < 1e-9, `wheat price ${ctx.economy.price('wheat')}`);
    assert(st().got.includes('scholar'), 'Almanac star trophy');
    assert(metaHud.getState().almanac.unlocked && metaHud.getState().almanacLabel.fresh, 'almanac view + NEW label');
    // the reading pad opens the book when parked on it
    const plot = ctx.world.plot('almanac');
    const comb = ctx.garage.get('combine');
    comb.kin.x = plot.pads[0].x;
    comb.kin.z = plot.pads[0].z;
    comb.kin.speed = 0;
    g.step(1);
    assert(!metaHud.getState().open, 'parking never slides the book up by itself (it would sit under the thumb)');
    assert(parkPrompt.get()?.id === 'almanac', 'parking on the pad shows the tap-to-open bubble');
    parkPrompt.tap();
    assert(metaHud.getState().open && metaHud.getState().tab === 'almanac', 'tapping the bubble opens the Almanac');
    assert((g.reg.collect({}).almanac as any).visited, 'visit remembered');
    comb.kin.x = 0;
    comb.kin.z = 30;
    g.step(0.5);
    assert(!metaHud.getState().open, 'driving off closes the book');

    // --- daily tasks at L4 ---
    ctx.economy.earn(3000, 'debug');
    g.step(3);
    assert(ctx.unlocks.level >= DAILY.level, 'L4');
    let d = st().daily;
    assert(d.tasks.length === 3 && d.day === localDay(now), 'tasks rolled today');
    const feed = (k: string, n: number, crop: string, stepN: number) => {
      for (let i = 0; i < n + 2; i++) {
        switch (k) {
          case 'harvest': cells(ctx, 'harvest', 1, n); i = 1e9; break;
          case 'harvestCrop': ctx.fields.byId.F1.crop = crop; cells(ctx, 'harvest', 1, n); i = 1e9; break;
          case 'sell': sell(ctx, 10); break;
          case 'earn': sell(ctx, n); i = 1e9; break;
          case 'fields': done(ctx, 'cultivate', 'B'); break;
          case 'work': cells(ctx, 'cultivate', n); i = 1e9; break;
          case 'bumper': cells(ctx, 'harvest', 1, 1, n); i = 1e9; break;
          case 'sGrade': done(ctx, 'sow', 'S'); break;
          case 'combo': ctx.bus.emit('comboStep', { step: stepN, mult: 1, label: '', count: 0 }); ctx.bus.emit('comboBreak', { count: 0 }); break;
          case 'perfect': ctx.bus.emit('perfectRow', { field: 'F1', op: 'harvest' }); break;
          case 'bales': ctx.bus.emit('baleMade', { field: 'F1', x: 0, z: 0, total: i + 1 }); break;
          case 'order': ctx.bus.emit('orderDone', { kind: 'quick', crop: 'wheat', units: 100, pay: 100, streak: i + 1 }); break;
        }
      }
    };
    for (const task of d.tasks) feed(task.k, task.n, task.crop, task.step);
    g.step(0.5);
    d = st().daily;
    assert(d.tasks.every((x: any) => x.have >= x.n), `tasks done: ${JSON.stringify(d.tasks)}`);
    assert(metaHud.getState().badge > 0, 'badge for the ready chest');
    const money0 = ctx.economy.s.money;
    const stars0 = st().stars;
    metaHud.actions.open();
    assert(metaHud.getState().tab === 'daily', 'the button opens on the ready chest');
    metaHud.actions.claim();
    assert(ctx.economy.s.money - money0 === chestCoins(ctx.unlocks.level, 1), 'chest coins paid');
    assert(st().stars - stars0 === DAILY.chestStars, 'chest stars paid');
    metaHud.actions.claim();
    assert(ctx.economy.s.money - money0 === chestCoins(ctx.unlocks.level, 1), 'a chest pays once');
    g.step(2.5);
    assert(!metaHud.getState().open, 'sheet closes after the chest');
    // next day: new tasks, streak alive
    now += 86400000;
    g.step(2.5);
    d = st().daily;
    assert(d.day === localDay(now) && !d.claimed && d.tasks.every((x: any) => x.have === 0), 'new day, new tasks');
    assert(metaHud.getState().daily.streak === 1, 'streak shows 1');

    // --- paint shop ---
    const body = g.rigs.tractor.root;
    const colorsOf = (o: THREE.Object3D) => {
      const out: number[] = [];
      o.traverse((m: any) => {
        if (m.isMesh) out.push(...(m.geometry.getAttribute('color')?.array ?? []));
      });
      return out;
    };
    const before = colorsOf(body);
    const sw = SWATCHES[0];
    const need = sw.cost - st().stars;
    if (need > 0) (g.reg.systems.find((s: any) => s.id === 'meta') as any).save().stars += need;
    metaHud.actions.buy(sw.id, 'tractor');
    const after = colorsOf(body);
    let diff = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
    assert(diff > 100, `tractor repainted (${diff} channels)`);
    assert(st().paint.on.tractor === sw.id && st().paint.owned.includes(sw.id), 'swatch owned + on');
    g.step(1);
    assert(st().got.includes('fresh_coat'), 'Fresh Coat trophy');
    // an upgrade rebuilds the combine header in factory colours: it gets the paint too
    const sw2 = SWATCHES[1];
    (g.reg.systems.find((s: any) => s.id === 'meta') as any).save().stars += sw2.cost;
    metaHud.actions.buy(sw2.id, 'combine');
    const head = g.rigs.combine.headerMesh;
    head.geometry = headerGeo(9);
    const c0 = Array.from(head.geometry.getAttribute('color').array as Float32Array);
    ctx.bus.emit('upgraded', { track: 'header', level: 2, max: false });
    const c1 = Array.from(head.geometry.getAttribute('color').array as Float32Array);
    assert(c0.some((v, i) => v !== c1[i]), 'rebuilt header painted');

    // --- save round-trip ---
    const slices = JSON.parse(JSON.stringify(g.reg.collect({})));
    const g2 = boot(slices);
    g2.step(0.5);
    const st2 = g2.reg.collect({}).meta as any;
    assert(JSON.stringify(st2.got) === JSON.stringify(st().got) && st2.stars === st().stars, 'trophies + stars reload');
    assert(st2.paint.on.tractor === sw.id && JSON.stringify(colorsOf(g2.rigs.tractor.root)) === JSON.stringify(colorsOf(body)), 'paint reloads onto the meshes');
    assert(metaHud.getState().popup === null, 'no unlock cards replay on load');

    // --- an M1 save (no meta, no almanac slices): nothing lost, earned trophies come quietly ---
    const m1 = { economy: { money: 5000, lifetime: 60000, harvested: 9000, sold: { wheat: 8000, canola: 1200 } }, levels: { bonusXp: 0, level: 7 }, shop: { tracks: { header: 1, toolbar: 0, tank: 2, engine: 3 } } };
    const g3 = boot(JSON.parse(JSON.stringify(m1)));
    g3.step(1);
    const st3 = g3.reg.collect({}).meta as any;
    const a3 = g3.reg.collect({}).almanac as any;
    assert(g3.ctx.economy.s.money === 5000 && g3.ctx.economy.s.lifetime === 60000, 'M1 money kept');
    assert(st3.got.includes('pocket') && st3.got.includes('tinkerer') && st3.got.includes('grain_heap') && st3.got.includes('growing'), `retro trophies: ${st3.got}`);
    assert(a3.units.wheat === 8000 && a3.stars.wheat === 1 && a3.stars.canola === 1, `retro almanac ${JSON.stringify(a3)}`);
    assert(metaHud.getState().popup === null, 'retro trophies come without cards');
    assert(Math.abs(g3.ctx.economy.price('canola') - CROPS.canola.price * (1 + ALMANAC.bonus)) < 1e-9, 'retro canola bonus');
    g3.reg.dispose();
  } finally {
    Date.now = realNow;
    globalThis.setTimeout = timeout;
  }
}
