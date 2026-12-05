// Late-game chase: par times (beatable by a clean driver, not a sloppy one), the
// S-grade bounty, wider header/toolbar tiers, and the Harvest Festival prestige,
// partly on the REAL systems (headless, like marketGame.ts).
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
  const { xpFor } = await load('../../src/game/config/levels.ts');
  const { mulberry32 } = await load('../../src/game/util.ts');
  const { CHALLENGE, FESTIVAL, parSecs, festivalCost, festivalMult } = await load('../../src/game/config/challenges.ts');
  const { COMBINE, TRACTOR, WIDTHS, engineMult } = await load('../../src/game/config/vehicles.ts');
  const { TRACKS } = await load('../../src/game/config/economy.ts');
  const { FIELDS, buildMask } = await load('../../src/game/world/layout.ts');
  const { challengeStore } = await load('../../src/game/ui/challengeStore.ts');

  function boot(save = emptySave()) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 390 / 844, 0.5, 220);
    const hud = new HudStore();
    const juice = new Juice(hud.draft.settings);
    const particles = new Particles(scene);
    const fx = { overlay: stub(), particles, grain: new Grain(scene, particles), coins: stub(), juice, anchors: stub(), waves: new Waves(scene) };
    const steer = new Steer({ read: () => ({ x: 0, y: 0 }) } as any);
    const ctx: any = createCtx({
      scene, camera, renderer: stub(), root: stub(), input: steer, rng: mulberry32(5), hud,
      sfx: stub(['ctx', 'bus', 'noiseBuf']), engine: stub(), fx: fx as any, cam: new CameraRig(camera, juice), save,
      flags: { dev: false, bench: false, fps: false, fresh: true }, saveNow: () => {},
    });
    const reg = new Registry([() => steerSystem(steer), ...SYSTEMS]);
    reg.init(ctx, save.slices);
    const step = (sec: number) => {
      const n = Math.max(1, Math.round(sec * 30));
      for (let i = 0; i < n; i++) {
        const dt = 1 / 30;
        ctx.clock.real += dt;
        ctx.clock.time += dt;
        ctx.clock.farm += dt;
        reg.update(dt);
        reg.late(dt);
        ctx.hud.pump(dt);
      }
    };
    return { ctx, reg, step };
  }
  const reach = (ctx: any, level: number) => ctx.economy.earn(Math.max(0, xpFor(level) - ctx.unlocks.xp + 1), 'test');

  await t.test('par: a clean serpentine beats it, a 50%-efficiency driver does not', () => {
    for (const L of FIELDS) {
      let cells = 0;
      for (const m of buildMask(L)) cells += m;
      if (cells < CHALLENGE.minCells) continue;
      const along = L.axis === 'x' ? L.w : L.h;
      const across = L.axis === 'x' ? L.h : L.w;
      for (const [op, lv] of [['harvest', 2], ['sow', 3], ['cultivate', 4]] as const) {
        const w = WIDTHS[lv];
        const v = (op === 'harvest' ? COMBINE : TRACTOR).move.workSpeed * engineMult(5);
        const rows = Math.ceil(across / w);
        const clean = (rows * (along + 2)) / v + (rows - 1) * 1.5;
        const par = parSecs(op, along, across, lv, lv, 5);
        assert(clean < par, `${L.id} ${op}: clean ${clean.toFixed(0)} s vs par ${par.toFixed(0)} s`);
        assert(clean / 0.5 > par, `${L.id} ${op}: a 50% driver (${(clean / 0.5).toFixed(0)} s) beats par ${par.toFixed(0)} s`);
      }
    }
  });

  await t.test('tiers: header + toolbar reach 16 m, the two new tiers are level-gated', () => {
    assert(WIDTHS[WIDTHS.length - 1] === 16, `widths ${WIDTHS}`);
    for (const id of ['header', 'toolbar']) {
      const tr = TRACKS.find((x: any) => x.id === id);
      assert(tr.max === WIDTHS.length - 1, `${id} max ${tr.max}`);
      assert(tr.gate && tr.gate(4) > tr.gate(3) && tr.gate(0) <= 1, `${id} gates`);
      for (let l = 1; l < tr.max; l++) assert(tr.cost(l) > tr.cost(l - 1), `${id} cost ${l}`);
    }
  });

  await t.test('festival: cost doubles, +50% prices per festival', () => {
    assert(festivalCost(1) === 2 * festivalCost(0) && festivalCost(0) === FESTIVAL.costBase, 'cost');
    assert(festivalMult(0) === 1 && festivalMult(2) === 2, 'mult');
  });

  await t.test('game: a par run pays, an S on the bounty field pays, crew fields never count', () => {
    const g = boot();
    reach(g.ctx, CHALLENGE.level);
    g.step(0.5);
    const f = g.ctx.fields.list.find((x: any) => x.cells >= CHALLENGE.minCells && x.id !== 'F1');
    f.owned = true;
    const op = f.phase() === 'harvest' ? 'harvest' : f.phase() === 'seed' ? 'sow' : 'cultivate';
    if (op !== 'harvest') g.ctx.garage.setActive('tractor');
    const veh = g.ctx.garage.active();
    veh.kin.x = f.cx;
    veh.kin.z = f.cz;
    g.step(0.3);
    assert(veh.fieldId === f.id, `vehicle in ${veh.fieldId}, wanted ${f.id}`);
    const evt = { field: f.id, op, vehicle: veh.id, cells: 5, units: op === 'harvest' ? 10 : 0, bumpers: 0, finish: false, x: f.cx, z: f.cz };
    g.ctx.bus.emit('cellsChanged', evt);
    g.step(3);
    const chip = challengeStore.getState().chip;
    assert(chip && chip.state === 'run', `chip ${JSON.stringify(chip)}`);
    // post the bounty on this field
    const sl = g.reg.collect({}).challenges;
    sl.bounty = f.id;
    sl.bountyPay = 1000;
    const m0 = g.ctx.economy.money;
    g.ctx.bus.emit('fieldDone', { field: f.id, op, grade: 'S', efficiency: 0.95, crop: null });
    const got = g.ctx.economy.money - m0;
    assert(got > 1000, `paid ${got.toFixed(0)} (par prize + 1000 bounty)`);
    assert(g.reg.collect({}).challenges.pars === 1 && g.reg.collect({}).challenges.bounties === 1, 'counted');
    // a crew-run field: no run, no chip
    // (the crew system rebuilds the set every frame from its hands: pin it for the test)
    g.ctx.fields.claimed.add(f.id);
    g.ctx.fields.claimed.clear = () => {};
    g.ctx.bus.emit('cellsChanged', evt);
    g.step(0.5);
    assert(!challengeStore.getState().chip, 'chip on a crew field');
  });

  await t.test('game: the festival pad opens a card; Not yet refunds, Start keeps only the meta slices', () => {
    const g = boot();
    reach(g.ctx, FESTIVAL.level);
    g.step(0.5);
    const pad = g.ctx.pads.list.find((p: any) => p.id === 'festival');
    assert(pad && pad.visible(), 'pad visible at L15');
    assert(pad.locked() === 'own Big Sky', `locked ${pad.locked()}`);
    g.ctx.fields.byId.F8.owned = true;
    assert(pad.locked() === null, `locked ${pad.locked()}`);
    const cost = pad.price();
    g.ctx.economy.spend(cost);
    const m0 = g.ctx.economy.money;
    const life0 = g.ctx.economy.s.lifetime;
    pad.onBuy();
    g.step(0.2);
    assert(challengeStore.getState().festival?.next === 1, 'card open');
    challengeStore.actions.cancel();
    assert(Math.abs(g.ctx.economy.money - m0 - cost) < 1e-6 && g.ctx.economy.s.lifetime === life0, 'refund');
    let kept: any = null;
    g.ctx.restart = (make: any) => (kept = make(g.reg.collect({})));
    pad.onBuy();
    challengeStore.actions.hold();
    assert(kept, 'restart called');
    const keys = Object.keys(kept).sort().join(',');
    assert(keys === 'almanac,crows,economy,festival,fields,goals,meta,settings,sky', keys);
    assert(kept.festival.level === 1 && kept.economy.money === FESTIVAL.startMoney, 'festival slice');
    // the new farm boots with the bonus on every price
    const save = emptySave();
    save.slices = JSON.parse(JSON.stringify(kept));
    const n = boot(save);
    n.step(0.2);
    const p = n.ctx.economy.price('wheat');
    const b = boot();
    assert(Math.abs(p / b.ctx.economy.price('wheat') - 1.5) < 1e-9, `price x${p / b.ctx.economy.price('wheat')}`);
    assert(n.ctx.unlocks.level === 1 && n.ctx.economy.money === FESTIVAL.startMoney, 'new farm');
  });

  await t.test('save: challenge + festival slices survive junk', () => {
    const junk = [null, 1, 'x', [], { best: { 'F3:harvest': 'a', 'ZZ:harvest': 4, 'F3:fly': 2, 'F4:sow': -5 }, bounty: 'F9', cool: 1e9 }, { level: -3, fresh: 7, refund: NaN }];
    for (const j of junk) {
      const save = emptySave();
      save.slices = { challenges: j, festival: j };
      const g = boot(save);
      g.step(0.1);
      const out = g.reg.collect({});
      const c = out.challenges;
      assert(Object.keys(c.best).every((k: string) => /^F[1-8]:(harvest|sow|cultivate)$/.test(k)), `best ${JSON.stringify(c.best)}`);
      assert(c.bounty === '' || /^F[1-8]$/.test(c.bounty), 'bounty');
      assert(out.festival.level >= 0 && out.festival.refund === 0, `festival ${JSON.stringify(out.festival)}`);
    }
  });
}
