// Haul module checks (DESIGN §16 "haul"): config + pacing sanity, the drifting
// trailer, the pure trailer/silo/depot logic, slice sanitize fuzz, and a headless
// end-to-end run of the real systems (Vite SSR + three.js in node, no browser):
// buy the truck, fill the trailer from the combine, tip at the pit, build the
// silo (sell + hold), build the depot (freight bonus), save -> load, M1 save.
import { tankCap } from '../../src/game/config/economy.ts';
import { DEPOT, HAUL_SITES, HAUL_UNLOCK, SILO, TIPPER, TRAILER, TRUCK, siloCap, tipperCost, trailerCap } from '../../src/game/config/haul.ts';
import { COMBINE, TRACTOR } from '../../src/game/config/vehicles.ts';
import { xpFor } from '../../src/game/config/levels.ts';
import { FIELD_BY_ID, PIT } from '../../src/game/world/layout.ts';
import {
  addLoad,
  depotDef,
  depotLoad,
  depotSanitize,
  haulDef,
  haulSanitize,
  siloDef,
  siloSanitize,
  siloSellable,
  siloStore,
  siloTake,
  siloTotal,
  takeLoad,
  type Load,
  type Take,
} from '../../src/game/systems/haulCore.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { tractrix } from '../../src/game/vehicles/hitch.ts';
import { alignDrift, newDrift, stepDrift } from '../../src/game/vehicles/trailerDrift.ts';
import { assert, type Suite } from './harness.ts';
import { runPacing } from './pacing.ts';

const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function junk(rnd: () => number, depth = 0): unknown {
  const k = Math.floor(rnd() * 11);
  switch (k) {
    case 0:
      return null;
    case 1:
      return undefined;
    case 2:
      return rnd() < 0.5 ? NaN : Infinity * (rnd() < 0.5 ? 1 : -1);
    case 3:
      return (rnd() - 0.5) * 1e12;
    case 4:
      return ['wheat', 'corn', 'canola', 'mud', '__proto__', ''][Math.floor(rnd() * 6)];
    case 5:
      return rnd() < 0.5;
    case 6:
      return depth > 2 ? 1 : [junk(rnd, depth + 1), junk(rnd, depth + 1)];
    default: {
      if (depth > 2) return {};
      const o: Record<string, unknown> = {};
      const keys = ['owned', 'tipper', 'x', 'z', 'heading', 'tx', 'tz', 'th', 'units', 'value', 'crop', 'active', 'hints', 'hauled', 'built', 'level', 'stock', 'soldUnits', 'soldMoney', 'train', 'trainMoney', 'trains', 'bonusMoney', 'hinted', 'wheat', 'corn', 'u', 'v'];
      for (const key of keys) if (rnd() < 0.5) o[key] = junk(rnd, depth + 1);
      return o;
    }
  }
}

const finiteDeep = (v: unknown): boolean => {
  if (typeof v === 'number') return Number.isFinite(v);
  if (v && typeof v === 'object') return Object.values(v).every(finiteDeep);
  return true;
};

export async function suite(t: Suite): Promise<void> {
  // ---- config + pacing ------------------------------------------------------
  await t.test('config: silo holds 2,000 x 2^L, gets pricier per level, truck road speed 14', () => {
    for (let l = 0; l <= SILO.max; l++) assert(siloCap(l) === 2000 * 2 ** l, `silo cap L${l} = ${siloCap(l)}`);
    for (let l = 1; l < SILO.costs.length; l++) assert(SILO.costs[l] > SILO.costs[l - 1], 'silo costs must climb');
    for (let l = 1; l < TIPPER.max; l++) assert(tipperCost(l) > tipperCost(l - 1), 'tipper costs must climb');
    assert(TRUCK.move.roadSpeed === 14, 'truck road speed');
    assert(TRUCK.move.roadSpeed > 2 * COMBINE.move.roadSpeed && TRUCK.move.roadSpeed > TRACTOR.move.roadSpeed, 'the truck is the fast machine');
    assert(TRAILER.grip === 0.85, 'trailer grip');
  });

  await t.test('config: the trailer takes 2.5 combine tanks at unlock and keeps up with tank upgrades', () => {
    assert(trailerCap(0) >= 2.5 * tankCap(3), `trailer ${trailerCap(0)} vs tank L3 ${tankCap(3)}`);
    assert(trailerCap(TIPPER.max) >= 1.5 * tankCap(8), `max trailer ${trailerCap(TIPPER.max)} vs max tank ${tankCap(8)}`);
  });

  await t.test('pacing: truck + silo cost under 10 min of income when L7 arrives; haul trips beat the combine on far fields', () => {
    const log = runPacing(40);
    const l7 = log.levelAt[7];
    assert(l7 !== undefined && l7 < 40 * 60, 'L7 reached in the pacing run');
    const perMin = log.incomeAt[30] ?? 3000;
    const mins = (TRUCK.price + SILO.buildPrice) / perMin;
    assert(mins <= 10, `truck + silo = ${mins.toFixed(1)} min of income`);
    // round trip to unload a full tank from F7 / F8 at engine 6: combine to the pit vs truck to the nearest sell point
    const eng = 1.36;
    const manh = (ax: number, az: number, bx: number, bz: number) => (Math.abs(ax - bx) + Math.abs(az - bz)) * 1.05;
    for (const id of ['F7', 'F8'] as const) {
      const f = FIELD_BY_ID[id];
      const g = f.gate;
      const combineTrip = (2 * manh(g.x, g.z, PIT.x, PIT.z)) / (COMBINE.move.roadSpeed * eng) + 2.25;
      const D = HAUL_SITES.depot.grate;
      const truckTrip = (2 * manh(g.x, g.z, D.x, D.z)) / (TRUCK.move.roadSpeed * eng) + TRAILER.tipSecs + TRAILER.unloadSecs;
      // the combine only pulls up beside the trailer at the gate (~6 s) instead
      const combineSide = 6 + 2.25;
      assert(combineSide < combineTrip * 0.25, `${id}: unloading into the trailer (${combineSide.toFixed(0)} s) vs pit trip ${combineTrip.toFixed(0)} s`);
      assert(truckTrip < combineTrip * 0.6, `${id}: truck to depot ${truckTrip.toFixed(0)} s vs combine to pit ${combineTrip.toFixed(0)} s`);
    }
  });

  // ---- trailer drift --------------------------------------------------------
  await t.test('drift: the drawbar stays exact over 10k random steps, nothing goes non-finite', () => {
    const rnd = mulberry32(11);
    const tr = newDrift();
    let x = 0;
    let z = 0;
    let h = 0;
    alignDrift(tr, x, z, h, TRAILER.drawbar);
    for (let i = 0; i < 10000; i++) {
      const dt = 1 / 240 + rnd() * 0.1;
      h += (rnd() - 0.5) * 3 * dt;
      const v = rnd() * 16;
      x += Math.sin(h) * v * dt;
      z += Math.cos(h) * v * dt;
      stepDrift(tr, x, z, TRAILER.drawbar, TRAILER.grip, dt);
      const d = Math.hypot(tr.x - x, tr.z - z);
      assert(Math.abs(d - TRAILER.drawbar) < 1e-6, `drawbar ${d}`);
      assert(Number.isFinite(tr.x) && Number.isFinite(tr.heading) && Number.isFinite(tr.slip), 'non-finite trailer');
    }
  });

  await t.test('drift: 0.85 grip swings a little wider than the tractrix on a fast sweeping turn, then settles', () => {
    /** A long highway sweep at 14 m/s (1.5 rad/s), not a pivot. */
    const SWEEP = 1.5;
    for (const fps of [30, 60, 144]) {
      const dt = 1 / fps;
      const tr = newDrift();
      const ref = { x: 0, z: 0, heading: 0 };
      let x = 0;
      let z = 0;
      let h = 0;
      alignDrift(tr, x, z, h, TRAILER.drawbar);
      ref.x = tr.x;
      ref.z = tr.z;
      let maxDiff = 0;
      for (let i = 0; i < fps * 5; i++) {
        const turning = i > fps && i < fps * 3;
        h += (turning ? SWEEP : 0) * dt;
        x += Math.sin(h) * 14 * dt;
        z += Math.cos(h) * 14 * dt;
        stepDrift(tr, x, z, TRAILER.drawbar, TRAILER.grip, dt);
        tractrix(ref, x, z, TRAILER.drawbar);
        if (turning) maxDiff = Math.max(maxDiff, angle(tr.heading, ref.heading));
      }
      const deg = (maxDiff * 180) / Math.PI;
      assert(deg > 2 && deg < 12, `${fps} fps: extra swing ${deg.toFixed(1)}°`);
      assert(Math.abs(tr.slip) < 0.2, `${fps} fps: still sliding ${tr.slip.toFixed(2)} m/s after 2 s straight`);
      assert(angle(tr.heading, h) < 0.05, `${fps} fps: trailer not back in line`);
    }
  });

  // ---- pure logic -----------------------------------------------------------
  await t.test('trailer load: value is conserved when poured in and tipped out in pieces', () => {
    const l: Load = { units: 0, value: 0, crop: null };
    const rnd = mulberry32(3);
    let inV = 0;
    for (let i = 0; i < 50; i++) {
      const u = rnd() * 40;
      const v = u * 3 * (1 + rnd());
      inV += v;
      addLoad(l, u, v, 'wheat');
    }
    let outV = 0;
    let guard = 0;
    while (l.units > 0 && guard++ < 1000) outV += takeLoad(l, 17.3);
    assert(Math.abs(outV - inV) < 1e-6 * inV, `value in ${inV} out ${outV}`);
    assert(l.units === 0 && l.value === 0, 'load not empty');
  });

  await t.test('silo: stores the market-neutral value, holds below base price, sells at or above it', () => {
    const s = siloDef();
    s.built = true;
    // 100 units whose harvest-time value without the market is $300
    siloStore(s, 100, 300, 'wheat');
    assert(Math.abs(s.stock.wheat.v - 300) < 1e-9, `base value ${s.stock.wheat.v}`);
    assert(siloSellable(s, () => 0.8) === null, 'must hold while the price is below base');
    assert(siloSellable(s, () => 0.95) === null, 'a run never starts below base');
    assert(siloSellable(s, () => 0.95, 'wheat') === 'wheat', 'a run keeps going through its own small dip');
    assert(siloSellable(s, () => SILO.holdAt - 0.01, 'wheat') === null, 'a real slump stops the run');
    assert(siloSellable(s, () => 1) === 'wheat', 'sells at base');
    const out: Take = { units: 0, money: 0, empty: false };
    siloTake(s, 'wheat', 40, 1.1, out);
    assert(Math.abs(out.money - 132) < 1e-9 && out.units === 40 && !out.empty, `first take ${JSON.stringify(out)}`);
    siloTake(s, 'wheat', 1000, 1, out);
    assert(out.empty && Math.abs(out.money - 180) < 1e-9 && siloTotal(s) === 0, `last take ${JSON.stringify(out)}`);
  });

  await t.test('depot: a full train pays the freight bonus and starts the next one', () => {
    const d = depotDef();
    d.built = true;
    assert(depotLoad(d, DEPOT.trainUnits - 1, 9000) === 0, 'no bonus before full');
    const b = depotLoad(d, 1, 1000);
    assert(Math.abs(b - 10000 * DEPOT.bonus) < 1e-9, `bonus ${b}`);
    assert(d.train === 0 && d.trainMoney === 0 && d.trains === 1, 'train reset');
  });

  await t.test('slices: M1 saves (no slice) load as defaults; 1000 junk slices never throw and stay sane', () => {
    const d = haulSanitize(undefined);
    assert(JSON.stringify(d) === JSON.stringify(haulDef()), 'haul default');
    assert(JSON.stringify(siloSanitize(undefined)) === JSON.stringify(siloDef()), 'silo default');
    assert(JSON.stringify(depotSanitize(undefined)) === JSON.stringify(depotDef()), 'depot default');
    const rnd = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const h = haulSanitize(junk(rnd));
      assert(finiteDeep(h), 'haul non-finite');
      assert(h.units >= 0 && h.units <= trailerCap(h.tipper) * 1.05, `trailer units ${h.units}`);
      assert(h.units === 0 ? h.crop === null && h.value === 0 : h.crop !== null, 'trailer crop/units mismatch');
      assert(Math.hypot(h.tx - h.x, h.tz - h.z) <= 12, 'trailer far from its truck');
      assert(!h.active || h.owned, 'active without owning');
      assert(h.tipper >= 0 && h.tipper <= TIPPER.max && Number.isInteger(h.tipper), 'tipper level');
      const s = siloSanitize(junk(rnd));
      assert(finiteDeep(s), 'silo non-finite');
      assert(siloTotal(s) <= siloCap(s.level) * 1.05 + 1e-6, 'silo over capacity');
      assert(s.built || siloTotal(s) === 0, 'stock in an unbuilt silo');
      const dp = depotSanitize(junk(rnd));
      assert(finiteDeep(dp), 'depot non-finite');
      assert(dp.train >= 0 && dp.train <= DEPOT.trainUnits, 'train load');
    }
  });

  // ---- headless end-to-end ----------------------------------------------------
  await e2e(t);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function e2e(t: Suite): Promise<void> {
  let vite: Any;
  try {
    vite = await import('vite');
  } catch {
    await t.test('e2e (skipped: vite not importable)', () => {});
    return;
  }
  const g = globalThis as Any;
  g.document ??= { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible', querySelectorAll: () => [] };
  g.window ??= { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
  const server = await vite.createServer({ root: new URL('../..', import.meta.url).pathname, configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const load = (p: string) => server.ssrLoadModule(p) as Promise<Any>;
    const THREE = (await import('three')) as Any;
    const { createCtx } = await load('/src/game/ctx.ts');
    const { Registry } = await load('/src/game/registry.ts');
    const { HudStore } = await load('/src/game/ui/hudStore.ts');
    const { Steer, steerSystem } = await load('/src/game/input/steer.ts');
    const { Particles } = await load('/src/game/fx/particles.ts');
    const { Grain } = await load('/src/game/fx/grain.ts');
    const { Waves } = await load('/src/game/fx/waves.ts');
    const { Juice } = await load('/src/game/fx/juice.ts');
    const { emptySave } = await load('/src/game/save/schema.ts');
    const { SYSTEMS } = await load('/src/game/systems/index.ts');
    const { haulHud } = await load('/src/game/ui/haulStore.ts');
    const M1 = new Set(['world', 'settings', 'garage', 'fields', 'tank', 'economy', 'combo', 'shop', 'pads', 'levels', 'goals', 'offline', 'fx', 'haul', 'silo', 'depot']);
    const noop = () => {};
    const stub = (o: Record<string, unknown> = {}) => new Proxy(o, { get: (tg, k) => (k in tg ? tg[k as string] : noop) });

    function boot(save: Any) {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 220);
      const hud = new HudStore();
      const particles = new Particles(scene);
      const texts: string[] = [];
      const fx = {
        overlay: stub({ text: (_x: number, _y: number, _z: number, s: string) => texts.push(s), holding: () => false }),
        particles,
        grain: new Grain(scene, particles),
        coins: stub({ onLand: null }),
        juice: new Juice(hud.draft.settings),
        anchors: stub(),
        waves: new Waves(scene),
      };
      const steer = new Steer({ read: () => ({ x: 0, y: 0 }) });
      const ctx = createCtx({ scene, camera, renderer: stub(), root: stub(), input: steer, rng: Math.random, hud, sfx: stub({ ctx: null, bus: null, noiseBuf: null, muted: false }), engine: stub(), fx, cam: stub({ focus: new THREE.Vector3(), look: new THREE.Vector3() }), save, flags: { dev: false, bench: false, fps: false, fresh: true }, saveNow: noop });
      const systems = (SYSTEMS as Array<() => Any>).map((f) => f()).filter((s) => M1.has(s.id));
      const reg = new Registry([() => steerSystem(steer), ...systems.map((s) => () => s)]);
      reg.init(ctx, save.slices);
      const stamps: string[] = [];
      const st0 = hud.stamp.bind(hud);
      hud.stamp = (s: string, k: string) => {
        stamps.push(s);
        st0(s, k);
      };
      const banners: string[] = [];
      const bn0 = hud.banner.bind(hud);
      hud.banner = (a: string, b: string, k: string, gr?: string) => {
        banners.push(a);
        bn0(a, b, k, gr);
      };
      const events: Array<[string, Any]> = [];
      for (const k of ['sold', 'unloaded', 'bought', 'upgraded'] as const) ctx.bus.on(k, (e: Any) => events.push([k, { ...e }]));
      const step = (secs: number) => {
        const n = Math.round(secs * 60);
        for (let i = 0; i < n; i++) {
          ctx.clock.real += 1 / 60;
          ctx.clock.time += 1 / 60;
          ctx.clock.farm += 1 / 60;
          reg.update(1 / 60);
          reg.late(1 / 60);
        }
      };
      const veh = (id: string) => ctx.garage.get(id);
      const place = (id: string, x: number, z: number, heading: number) => {
        const k = veh(id).kin;
        k.x = x;
        k.z = z;
        k.heading = heading;
        k.speed = 0;
      };
      const sink = (id: string) => ctx.storage.sinks.find((s: Any) => s.id === id);
      const levelTo = (l: number) => {
        ctx.economy.s.lifetime = Math.max(ctx.economy.s.lifetime, xpFor(l) + 1);
        step(0.5);
      };
      const collect = () => {
        const data = emptySave();
        data.slices = reg.collect({});
        reg.writeExtra(data);
        return JSON.parse(JSON.stringify(data));
      };
      return { ctx, reg, step, veh, place, sink, levelTo, collect, texts, stamps, banners, events, steer };
    }

    const G = HAUL_SITES.garage;
    const S = HAUL_SITES.silo;
    const D = HAUL_SITES.depot;
    const a = boot(emptySave());
    const { ctx } = a;
    const money = () => ctx.economy.s.money;
    /** Park the truck so the middle of its trailer bed sits at (x, z), facing `h`. */
    const parkTrailerAt = (x: number, z: number, h: number) => {
      const back = TRUCK.hitchBack + TRAILER.drawbar;
      a.place('truck', x + Math.sin(h) * back, z + Math.cos(h) * back, h);
      a.step(1 / 60);
    };
    let poured = 0;
    const trailerUnits = () => a.collect().slices.haul.units as number;

    await t.test('e2e: hidden until L5, pad locked until L7, then the truck is bought on its pad', () => {
      assert(!a.veh('truck'), 'truck exists before purchase');
      const pad = ctx.pads.list.find((p: Any) => p.id === 'haul:truck');
      assert(pad && !pad.visible(), 'truck pad visible at L1');
      a.levelTo(5);
      assert(pad.visible() && pad.locked() === 'L7', `teaser: visible + locked (${pad.locked()})`);
      a.levelTo(7);
      assert(ctx.unlocks.level >= 7 && pad.locked() === null, 'unlocked at L7');
      ctx.economy.s.money = 100000;
      a.place('combine', G.buyPad.x, G.buyPad.z + 1, Math.PI);
      a.step(3);
      assert(a.veh('truck'), 'truck not bought');
      assert(Math.abs(money() - (100000 - TRUCK.price)) < 1, `paid ${100000 - money()}`);
      assert(a.banners.includes('HAULER TRUCK!'), 'no purchase banner');
      const chips = ctx.hud.draft.dock.map((c: Any) => c.id);
      assert(chips.length === 3 && chips[2] === 'truck', `dock ${chips}`);
    });

    await t.test('e2e: the truck drives at road speed and its trailer follows on the drawbar', () => {
      ctx.garage.setActive('truck');
      a.place('combine', -3, 8, 0);
      const k = a.veh('truck').kin;
      a.steer.auto = { x: 0, z: -1, throttle: 1 };
      let top = 0;
      for (let i = 0; i < 4 * 60; i++) {
        a.step(1 / 60);
        top = Math.max(top, k.speed);
        const h = a.collect().slices.haul;
        const hx = k.x - Math.sin(k.heading) * TRUCK.hitchBack;
        const hz = k.z - Math.cos(k.heading) * TRUCK.hitchBack;
        assert(Math.abs(Math.hypot(h.tx - hx, h.tz - hz) - TRAILER.drawbar) < 0.05, 'trailer left the drawbar');
      }
      a.steer.auto = null;
      a.step(1);
      assert(top > 12 && top <= TRUCK.move.roadSpeed + 1e-6, `top speed ${top.toFixed(1)}`);
      assert(k.z < G.truck.z - 25, `did not drive north (z ${k.z.toFixed(1)})`);
      assert(k.speed < 0.05, 'did not stop when released');
    });

    await t.test('e2e: the combine unloads into the parked trailer from beside it', () => {
      ctx.garage.setActive('combine');
      parkTrailerAt(-30, 30, Math.PI / 2);
      const tank = ctx.storage.tankOf('combine');
      tank.units = tank.cap;
      tank.value = tank.cap * 3;
      poured = tank.cap;
      tank.crop = 'wheat';
      const h = a.collect().slices.haul;
      a.place('combine', h.tx, h.tz - 4.2, Math.PI / 2);
      a.step(4);
      assert(tank.units < 0.01, `tank still holds ${tank.units}`);
      assert(Math.abs(trailerUnits() - poured) < 0.5, `trailer holds ${trailerUnits()}`);
      assert(a.events.some(([k, e]) => k === 'unloaded' && e.vehicle === 'combine' && e.sink === 'trailer'), 'no unloaded(trailer) event');
    });

    await t.test('e2e: the truck tips at the Sell Pit: money, sold + unloaded events', () => {
      ctx.garage.setActive('truck');
      parkTrailerAt(PIT.x, PIT.z - 4.8, Math.PI / 2);
      const m0 = money();
      a.events.length = 0;
      a.step(5);
      assert(trailerUnits() === 0, `trailer still holds ${trailerUnits()}`);
      assert(money() - m0 >= poured * 3 - 1, `sale paid ${money() - m0}`);
      assert(a.events.some(([k, e]) => k === 'sold' && e.done), 'no final sold event');
      assert(a.events.some(([k, e]) => k === 'unloaded' && e.vehicle === 'truck' && e.sink === 'pit' && Math.abs(e.units - poured) < 0.5), 'no unloaded(truck) event');
    });

    await t.test('e2e: Tipper upgrade on its pad grows the trailer', () => {
      ctx.economy.s.money = 100000;
      a.place('truck', G.tipperPad.x, G.tipperPad.z - 1, Math.PI);
      a.step(3);
      a.place('truck', 0, 30, Math.PI / 2);
      a.step(0.2);
      assert(a.collect().slices.haul.tipper === 1, 'tipper level');
      assert(a.events.some(([k, e]) => k === 'upgraded' && e.track === 'tipper'), 'no upgraded event');
    });

    await t.test('e2e: silo built on its pad; tipped grain is stored, sells at base, holds when the price drops', () => {
      ctx.economy.s.money = 100000;
      a.place('truck', S.pad.x, S.pad.z + 1, 0);
      a.step(3);
      assert(a.collect().slices.silo.built, 'silo not built');
      a.place('truck', 0, 30, Math.PI / 2);
      a.step(0.2);
      let slump = false;
      ctx.economy.addPriceMod(() => (slump ? 0.8 : 1), { market: true });
      slump = true;
      a.sink('trailer').accept(1500, 4500, 'wheat', 'combine', true);
      parkTrailerAt(S.grate.x + 4.2, S.grate.z, 0);
      a.step(5);
      const sv = a.collect().slices.silo;
      const stored = sv.stock.wheat?.u ?? 0;
      assert(Math.abs(stored - 1500) < 1, `silo holds ${stored} while the price is low`);
      assert(trailerUnits() === 0, 'trailer not emptied into the silo');
      const m0 = money();
      slump = false;
      a.step(70);
      const left = a.collect().slices.silo.stock.wheat?.u ?? 0;
      assert(left < 1, `silo still holds ${left}`);
      const paid = money() - m0;
      // harvested at a 0.8 price, held, sold at base: the wait pays 25% more
      assert(Math.abs(paid - 4500 / 0.8) < 5, `silo paid ${paid.toFixed(0)} (stored at a 0.8 price)`);
    });

    await t.test('e2e: silo offline sale is reported and paid', () => {
      a.sink('silo').accept(600, 1800, 'wheat', 'truck', true);
      const m0 = money();
      const reports = a.reg.offline(3600);
      assert(reports.some((r: Any) => r.coins > 1700), `reports ${JSON.stringify(reports)}`);
      assert(money() - m0 > 1700, 'offline sale not paid');
    });

    await t.test('e2e: rail depot (L13) sells by the far fields and a full train pays the freight bonus', () => {
      a.levelTo(HAUL_UNLOCK.depot);
      ctx.economy.s.money = 500000;
      a.place('truck', D.pad.x, D.pad.z + 1, 0);
      a.step(3);
      assert(a.collect().slices.depot.built, 'depot not built');
      a.place('truck', D.grate.x + 20, D.grate.z + 6, -Math.PI / 2);
      a.step(6);
      const cap = trailerCap(1);
      let loads = 0;
      const m0 = money();
      while (a.collect().slices.depot.trains < 1 && loads < 6) {
        a.sink('trailer').accept(cap, cap * 3, 'wheat', 'combine', true);
        parkTrailerAt(D.grate.x + 4, D.grate.z, -Math.PI / 2);
        a.step(6);
        loads++;
      }
      const dp = a.collect().slices.depot;
      assert(dp.trains === 1, `trains ${dp.trains} after ${loads} loads`);
      const sold = loads * cap * 3;
      assert(money() - m0 > sold * 1.05, `paid ${money() - m0} for ${sold} of grain (no bonus?)`);
      assert(a.banners.includes('FREIGHT TRAIN FULL!'), 'no freight banner');
    });

    await t.test('e2e: save -> load keeps the truck, trailer load, silo and depot; the truck stays driven', () => {
      ctx.garage.setActive('truck');
      a.sink('trailer').accept(321, 963, 'corn', 'combine', true);
      a.step(0.1);
      const data = a.collect();
      const b = boot(data);
      const k1 = a.veh('truck').kin;
      const k2 = b.veh('truck')?.kin;
      assert(k2 && Math.hypot(k1.x - k2.x, k1.z - k2.z) < 0.05, 'truck position lost');
      assert(b.ctx.garage.activeId === 'truck', 'active truck not restored');
      const h = b.collect().slices.haul;
      assert(Math.abs(h.units - 321) < 0.5 && h.crop === 'corn' && h.tipper === 1, `trailer ${JSON.stringify(h)}`);
      assert(b.collect().slices.silo.built && b.collect().slices.depot.trains === 1, 'silo/depot lost');
      assert(Math.abs(b.ctx.economy.s.money - a.ctx.economy.s.money) < 1, 'money changed over the round trip');
    });

    await t.test('e2e: an M1 save (no haul slices) loads without loss', () => {
      const data = a.collect();
      delete data.slices.haul;
      delete data.slices.silo;
      delete data.slices.depot;
      const c = boot(data);
      assert(!c.veh('truck') && c.ctx.garage.activeId !== 'truck', 'truck appeared from nowhere');
      assert(Math.abs(c.ctx.economy.s.money - a.ctx.economy.s.money) < 1, 'money lost');
      assert(c.ctx.unlocks.level === a.ctx.unlocks.level, 'level lost');
      c.step(1);
      assert(haulHud.get().truckOwned === false, 'HUD shows a truck');
    });
  } finally {
    await server.close();
  }
}
