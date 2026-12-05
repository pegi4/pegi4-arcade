// Headless run of the REAL systems (all of them, through systems/index.ts) with
// the market on: boots a fresh farm and an M1 save, takes an order, unloads the
// combine at the contract truck (only what the order needs leaves the tank), ships
// it, checks the hot crop on the price, the goal-card takeover and the save
// round-trip. DOM, WebGL and audio are stubbed; three.js geometry is real.
import { parkPrompt } from '../../src/game/ui/parkPrompt.ts';
import { register } from 'node:module';
import { assert, type Suite } from './harness.ts';

// the game sources import without extensions (bundler style): resolve them for node
const hooks = `
export async function resolve(spec, context, next) {
  try {
    return await next(spec, context);
  } catch (e) {
    if (spec.startsWith('.') && !/\\.[cm]?[jt]sx?$/.test(spec)) {
      for (const ext of ['.ts', '/index.ts']) {
        try { return await next(spec + ext, context); } catch {}
      }
    }
    throw e;
  }
}`;
register('data:text/javascript,' + encodeURIComponent(hooks), import.meta.url);

/** Anything: every property is a no-op function (or null for the audio graph). */
function stub(nulls: string[] = []): any {
  return new Proxy(
    {},
    {
      get: (t: Record<string | symbol, unknown>, k) => (k in t ? t[k] : nulls.includes(String(k)) ? null : () => undefined),
      set: (t: Record<string | symbol, unknown>, k, v) => ((t[k] = v), true),
    },
  );
}

function installDom(): void {
  const el = (): any => ({ style: { setProperty() {} }, className: '', textContent: '', appendChild() {}, setAttribute() {}, removeAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }) });
  const g = globalThis as any;
  g.document ??= { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el };
  g.window ??= { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
}

// The game sources use bundler-style imports, which tsconfig.node.json cannot type
// check; they load through an untyped specifier so tsc does not follow them.
const load = (rel: string): Promise<any> => import(new URL(rel, import.meta.url).href);

export async function suite(t: Suite): Promise<void> {
  installDom();
  const THREE = await import('three');
  const { createCtx } = await load('../../src/game/ctx.ts');
  const { Registry } = await load('../../src/game/registry.ts');
  const { SYSTEMS } = await load('../../src/game/systems/index.ts');
  const { HudStore } = await load('../../src/game/ui/hudStore.ts');
  const { Juice } = await load('../../src/game/fx/juice.ts');
  const { Particles } = await load('../../src/game/fx/particles.ts');
  const { Grain } = await load('../../src/game/fx/grain.ts');
  const { Waves } = await load('../../src/game/fx/waves.ts');
  const { CameraRig } = await load('../../src/game/render/camera.ts');
  const { Steer, steerSystem } = await load('../../src/game/input/steer.ts');
  const { emptySave } = await load('../../src/game/save/schema.ts');
  const { sanitizeSave } = await load('../../src/game/save/store.ts');
  const { marketStore } = await load('../../src/game/ui/marketStore.ts');
  const { CROPS } = await load('../../src/game/config/crops.ts');
  const { ORDER_DEFS, HOT } = await load('../../src/game/config/market.ts');
  const { xpFor } = await load('../../src/game/config/levels.ts');
  const { mulberry32 } = await load('../../src/game/util.ts');
  type Ctx = any;

  function boot(save = emptySave(), fresh = true) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 390 / 844, 0.5, 220);
    const hud = new HudStore();
    const juice = new Juice(hud.draft.settings);
    const particles = new Particles(scene);
    const fx = { overlay: stub(), particles, grain: new Grain(scene, particles), coins: stub(), juice, anchors: stub(), waves: new Waves(scene) };
    const steer = new Steer({ read: () => ({ x: 0, y: 0 }) } as any);
    const ctx: Ctx = createCtx({
      scene,
      camera,
      renderer: stub(),
      root: stub(),
      input: steer,
      rng: mulberry32(5),
      hud,
      sfx: stub(['ctx', 'bus', 'noiseBuf']),
      engine: stub(),
      fx: fx as any,
      cam: new CameraRig(camera, juice),
      save,
      flags: { dev: false, bench: false, fps: false, fresh },
      saveNow: () => {},
    });
    const reg = new Registry([() => steerSystem(steer), ...SYSTEMS]);
    reg.init(ctx, save.slices);
    const step = (sec: number) => {
      const n = Math.max(1, Math.round(sec * 30));
      for (let i = 0; i < n; i++) {
        const dt = 1 / 30;
        ctx.clock.real += dt;
        ctx.clock.time += dt;
        if (ctx.fx.juice.tick(dt) > 0) {
          ctx.clock.farm += dt;
          reg.update(dt);
        }
        reg.late(dt);
        ctx.hud.pump(dt);
      }
    };
    const saveNow = () => {
      save.farm = ctx.clock.farm;
      save.slices = reg.collect(save.slices);
      reg.writeExtra(save);
      return JSON.parse(JSON.stringify(save));
    };
    return { ctx, reg, step, saveNow };
  }

  /** Lifetime XP to reach `level` (levels follow lifetime money). */
  const reach = (ctx: Ctx, level: number) => {
    ctx.economy.earn(Math.max(0, xpFor(level) - ctx.unlocks.xp + 1), 'test');
  };

  await t.test('game: boots with market + orders; locked before L2, an offer at L2', () => {
    const g = boot();
    const ids = g.reg.systems.map((s: any) => s.id);
    assert(ids.includes('market') && ids.includes('orders'), `systems ${ids.join(',')}`);
    g.step(1);
    const m = marketStore(g.ctx);
    assert(!m.draft.ordersOn, 'orders open at L1');
    reach(g.ctx, 2);
    g.step(1);
    assert(g.ctx.unlocks.level === 2, `level ${g.ctx.unlocks.level}`);
    const slots = (g.saveNow().slices.orders as any).slots;
    assert(slots[0].state === 'offer', `quick slot ${slots[0].state}`);
    assert(slots[1].state === 'empty' && slots[2].state === 'empty', 'daily/big open at L2');
    assert(m.state.ordersOn && m.state.orders[0].state === 'offer', 'HUD shows the offer');
    assert(m.state.orders[1].state === 'locked' && m.state.orders[1].lock === 'Lv 5', 'daily shows its lock');
  });

  await t.test('game: an order fills at the contract truck from the tank, leftovers stay for the pit', () => {
    const g = boot();
    reach(g.ctx, 2);
    g.step(1);
    const m = marketStore(g.ctx);
    m.actions.take(0);
    g.step(0.2);
    const o = m.state.orders[0];
    assert(o.state === 'active', `state ${o.state}`);
    const tank = g.ctx.storage.tankOf('combine')!;
    tank.crop = o.crop;
    tank.units = Math.min(tank.cap, o.units + 40);
    if (tank.units < o.units + 40) tank.cap = tank.units = o.units + 40;
    tank.value = tank.units * 3;
    const before = g.ctx.economy.money;
    const sink = g.ctx.storage.sinks.find((s: any) => s.id === 'contract')!;
    assert(sink, 'contract sink');
    const v = g.ctx.garage.get('combine')!;
    g.ctx.garage.setActive('combine');
    v.kin.x = sink.x;
    v.kin.z = sink.z - 4.6;
    v.kin.heading = Math.PI / 2;
    v.kin.speed = 0;
    g.step(6);
    const left = tank.units;
    assert(Math.abs(left - 40) < 1, `tank kept ${left.toFixed(1)} (want 40)`);
    const pay = Math.round(o.units * CROPS[o.crop].price * ORDER_DEFS.quick.mult);
    const got = g.ctx.economy.money - before;
    assert(got >= pay - 1, `paid ${got} want ${pay}`);
    const s = g.saveNow().slices.orders as any;
    assert(s.streak === 1 && s.done === 1, `streak ${s.streak} done ${s.done}`);
    assert(s.slots[0].state === 'empty', 'slot waits for the next offer');
    // the truck drives off and backs in again; the leftover never went into it
    assert(!sink.active(), 'truck still taking grain right after shipping');
    g.step(20);
    assert(m.state.truckHere, 'truck back');
  });

  await t.test('game: prices + hot crop from L5; selling at the pit lowers demand', () => {
    const g = boot();
    reach(g.ctx, 5);
    g.step(HOT.firstGap + 2);
    const mk = g.saveNow().slices.market as any;
    assert(mk.hot, 'no hot crop after the first gap');
    const hot = mk.hot as string;
    const p = g.ctx.economy.price(hot) / CROPS[hot].price;
    assert(Math.abs(p - HOT.mult * (mk.demand[hot] ?? 1)) < 0.02, `hot price x${p.toFixed(3)}`);
    const pv = marketStore(g.ctx).state.prices.find((x: any) => x.id === hot);
    assert(pv && pv.hot && pv.trend === 1, 'price pill shows the hot crop');
    const pit = g.ctx.storage.sinks.find((s: any) => s.id === 'pit')!;
    const d0 = mk.demand.wheat ?? 1;
    pit.accept(2000, 6000, 'wheat', 'combine', true);
    const d1 = (g.saveNow().slices.market as any).demand.wheat;
    assert(d1 < d0 - 0.05, `demand ${d0} -> ${d1}`);
  });

  await t.test('game: after the tutorial chain the board drives the goal card', () => {
    const g = boot();
    reach(g.ctx, 12);
    const save = g.saveNow();
    (save.slices.goals as any).idx = 20;
    const h = boot(sanitizeSave(save) ?? save, false);
    h.step(2);
    const goal = h.ctx.hud.draft.goal;
    assert(goal && /Order Board|Deliver|orders/.test(goal.text), `goal card: ${goal?.text}`);
    marketStore(h.ctx).actions.take(0);
    h.step(0.5);
    assert(/Deliver/.test(h.ctx.hud.draft.goal?.text ?? ''), `after taking: ${h.ctx.hud.draft.goal?.text}`);
  });

  await t.test('game: an M1 save (no market slices) loads; market state survives a save round-trip', () => {
    const g = boot();
    reach(g.ctx, 6);
    g.step(2);
    const m1 = g.saveNow();
    delete m1.slices.market;
    delete m1.slices.orders;
    const h = boot(m1, false);
    h.step(1);
    assert(h.ctx.unlocks.level === 6, `level ${h.ctx.unlocks.level}`);
    assert(marketStore(h.ctx).state.ordersOn, 'orders on after an M1 save');
    marketStore(h.ctx).actions.take(1);
    h.step(1);
    const s1 = h.saveNow();
    const k = boot(s1, false);
    k.step(0.1);
    const a = (s1.slices.orders as any).slots[1];
    const b = (k.saveNow().slices.orders as any).slots[1];
    assert(a.state === 'active' && b.state === 'active' && a.crop === b.crop && a.units === b.units, 'active order lost on reload');
    assert(Math.abs(a.left - b.left) < 0.5, 'order clock jumped on reload');
  });

  await t.test('game: parking on the board pad offers the Order Board (tap opens it), driving off closes it', () => {
    const g = boot();
    reach(g.ctx, 2);
    g.step(0.5);
    const pad = g.ctx.world.plot('orderBoard').pads[0];
    const v = g.ctx.garage.active();
    v.kin.x = pad.x;
    v.kin.z = pad.z;
    v.kin.speed = 0;
    g.step(1);
    const m = marketStore(g.ctx);
    assert(!m.state.open, 'the board slid up by itself (under the thumb)');
    assert(parkPrompt.get()?.id === 'orders', 'no tap-to-open bubble on the pad');
    parkPrompt.tap();
    g.step(0.1);
    assert(m.state.open, 'tapping the bubble did not open the board');
    v.kin.x = pad.x + 12;
    g.step(0.5);
    assert(!m.state.open, 'board stayed open after driving off');
  });
}
