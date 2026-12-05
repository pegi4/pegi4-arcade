// Market module checks: demand, shortages, the hot crop, the Order Board rules,
// slice sanitizing, and the pacing replayed with the market on (an average
// player who takes the orders that match what they grow).
import { CROPS } from '../../src/game/config/crops.ts';
import { DEMAND, HOT, MARKET_UNLOCKS, ORDER_DEFS, STREAK } from '../../src/game/config/market.ts';
import { Demand, OrderBook, newDemand, newOrders, ribbonMult, sanitizeDemand, sanitizeOrders, streakBonus, type MarketEnv } from '../../src/game/systems/marketModel.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { runPacing, type PacingHooks, type PacingLog } from './pacing.ts';
import { assert, near, type Suite } from './harness.ts';

const lvOf = (id: string) => MARKET_UNLOCKS.find((u) => u.id === id)!.level;

function env(level: number, biggest: number, growing: string[], crops = ['wheat', 'canola', 'corn']): MarketEnv {
  const unlocked = crops.filter((c) => CROPS[c].level <= level);
  return { has: (id) => level >= lvOf(id), crops: unlocked, biggest, growing: (c) => growing.includes(c) };
}

/** The pacing bot with the market on. */
function marketHooks(seed: number): { hooks: PacingHooks; stats: { done: number; failed: number; paid: number; hot: number; shortages: number; minD: number } } {
  const rng = mulberry32(seed);
  const demand = new Demand(newDemand());
  const book = new OrderBook(newOrders());
  const stats = { done: 0, failed: 0, paid: 0, hot: 0, shortages: 0, minD: 1 };
  let last = 0;
  let pay = 0;
  let refunds = 0;
  book.onDone = (_o, p) => {
    stats.done++;
    stats.paid += p;
    pay += p;
  };
  book.onFail = (_o, r) => {
    stats.failed++;
    refunds += r;
  };
  demand.onHot = (_c, start) => {
    if (start) stats.hot++;
  };
  demand.onShortage = () => stats.shortages++;
  const pricesOn = (level: number) => level >= lvOf('market:prices');
  const mk = (v: { level: number; biggest: number; crops: string[]; growing: string[] }): MarketEnv => ({ has: (id) => v.level >= lvOf(id), crops: v.crops, biggest: v.biggest, growing: (c) => v.growing.includes(c) });
  const hooks: PacingHooks = {
    tick(t, v) {
      const dt = t - last;
      last = t;
      if (dt <= 0) return;
      const e = mk(v);
      if (pricesOn(v.level)) demand.tick(dt, v.crops, v.crops.length >= 2, rng);
      book.tick(dt, e, rng);
      // the average player takes orders for what they grow, rerolls the rest when free
      book.s.slots.forEach((o, i) => {
        if (o.state !== 'offer') return;
        if (v.growing.includes(o.crop) || o.kind !== 'quick') book.take(i);
        else book.reroll(i, e, rng);
      });
      for (const c of v.crops) stats.minD = Math.min(stats.minD, demand.d(c));
      const r = refunds;
      refunds = 0;
      return r;
    },
    price(crop, _t, v) {
      return (pricesOn(v.level) ? demand.mult(crop) : 1) * ribbonMult(book.s.ribbons);
    },
    sell(crop, units, value, _t, v) {
      const need = Math.min(units, book.room(crop));
      let secs = 0;
      let out = value;
      if (need > 0) {
        // a detour past the contract truck by the yard gate
        secs += 5;
        pay = 0;
        book.deliver(crop, need, value * (need / units));
        out = value * (1 - need / units) + pay;
      }
      const pit = units - need;
      if (pit > 0 && pricesOn(v.level)) demand.sold(crop, pit, v.biggest * (CROPS[crop]?.yield ?? 1));
      return { value: out, secs };
    },
  };
  return { hooks, stats };
}

export async function suite(t: Suite): Promise<void> {
  await t.test(`demand: selling ${DEMAND.fieldMult}x the biggest field expected yield lowers d by 0.25`, () => {
    const d = new Demand(newDemand());
    const expected = 320;
    d.sold('wheat', DEMAND.fieldMult * expected, expected);
    near(d.d('wheat'), 1 - DEMAND.drop, 0.001, 'demand');
    d.sold('wheat', 1e9, expected);
    assert(d.d('wheat') === DEMAND.min, `floor ${d.d('wheat')}`);
  });

  await t.test('demand: +0.005 per 10 s back to normal, shortage after 10 min unsold rises to 1.30', () => {
    const d = new Demand(newDemand());
    let short = 0;
    d.onShortage = () => short++;
    d.sold('wheat', 160, 320);
    const a = d.d('wheat');
    for (let i = 0; i < 100; i++) d.tick(0.1, ['wheat'], false, Math.random);
    near(d.d('wheat') - a, DEMAND.recover * 10, 0.02, 'recovery in 10 s');
    for (let i = 0; i < 600 * 10; i++) d.tick(0.1, ['wheat'], false, Math.random);
    assert(short === 1, `shortage fired ${short}x`);
    assert(d.shortage('wheat'), 'not in shortage');
    for (let i = 0; i < 400 * 10; i++) d.tick(0.1, ['wheat'], false, Math.random);
    assert(Math.abs(d.d('wheat') - DEMAND.max) < 1e-9, `shortage cap ${d.d('wheat')}`);
    d.sold('wheat', 10, 320);
    assert(!d.shortage('wheat'), 'a sale ends the shortage');
    // back down at DEMAND.recover; checked just before the next 10-min shortage
    for (let i = 0; i < 595 * 10; i++) d.tick(0.1, ['wheat'], false, Math.random);
    assert(Math.abs(d.d('wheat') - 1) < 0.01, `settles at 1 (${d.d('wheat')})`);
  });

  await t.test('hot crop: x1.5 for 4 min every 4 min, never the same twice, never with one crop', () => {
    const d = new Demand(newDemand());
    const crops = ['wheat', 'canola', 'corn'];
    const starts: Array<[string, number]> = [];
    let tm = 0;
    d.onHot = (c, s) => {
      if (s) starts.push([c, tm]);
    };
    for (let i = 0; i < 3600 * 10; i++) {
      tm += 0.1;
      d.tick(0.1, crops, true, mulberry32(i));
      if (d.s.hot) assert(near1(d.mult(d.s.hot) / d.d(d.s.hot), HOT.mult), 'hot mult');
    }
    assert(starts.length >= 7, `${starts.length} hot crops in an hour`);
    near(starts[0][1], HOT.firstGap, 0.05, 'first hot crop');
    for (let i = 1; i < starts.length; i++) {
      assert(starts[i][0] !== starts[i - 1][0], 'same hot crop twice in a row');
      near(starts[i][1] - starts[i - 1][1], HOT.secs + HOT.gap, 0.02, 'hot cycle');
    }
    const one = new Demand(newDemand());
    for (let i = 0; i < 3000; i++) one.tick(1, ['wheat'], true, Math.random);
    assert(!one.s.hot, 'hot crop with a single crop');
  });

  await t.test('orders: unlock per kind, offers sized to the farm, quick asks for what grows', () => {
    const rng = mulberry32(3);
    for (const [lvl, open] of [[1, 0], [2, 1], [5, 2], [lvOf('orders:big'), 3]] as const) {
      const b = new OrderBook(newOrders());
      b.tick(0.1, env(lvl, 560, ['wheat']), rng);
      const n = b.s.slots.filter((o) => o.state === 'offer').length;
      assert(n === open, `L${lvl}: ${n} offers, want ${open}`);
    }
    for (let k = 0; k < 300; k++) {
      const b = new OrderBook(newOrders());
      const e = env(12, 1728, ['canola']);
      b.tick(0.1, e, rng);
      for (const o of b.s.slots) {
        const def = ORDER_DEFS[o.kind];
        const y = 1728 * CROPS[o.crop].yield;
        assert(o.units >= y * def.sizeMin * 0.9 && o.units <= y * def.sizeMax * 1.1, `${o.kind} ${o.units} vs ${y}`);
        assert(o.secs >= def.minSecs && o.secs <= def.maxSecs + 1, `${o.kind} ${o.secs}s`);
        if (o.kind === 'quick') assert(o.crop === 'canola', `quick asked for ${o.crop}`);
      }
    }
    // nothing growing: quick still gets time to sow and grow the crop
    const b = new OrderBook(newOrders());
    b.tick(0.1, env(5, 560, []), mulberry32(9));
    const q = b.s.slots[0];
    assert(q.secs >= CROPS[q.crop].growSecs * 1.3, `quick window ${q.secs}s for ${q.crop}`);
  });

  await t.test('orders: deliveries fill the closest deadline, pay base x mult x streak, streak caps at +50%', () => {
    const b = new OrderBook(newOrders());
    const e = env(10, 320, ['wheat']);
    let paid = 0;
    b.onDone = (_o, p) => (paid += p);
    for (let round = 0; round < 7; round++) {
      b.tick(ORDER_DEFS.quick.cooldown + 0.1, e, mulberry32(round));
      const o = b.s.slots[0];
      o.crop = 'wheat';
      assert(b.take(0), 'take');
      const want = o.units * CROPS.wheat.price * ORDER_DEFS.quick.mult * (1 + streakBonus(b.s.streak));
      assert(b.room('wheat') >= o.units, 'room');
      paid = 0;
      const took = b.deliver('wheat', o.units + 500, 1);
      assert(took >= o.units, `took ${took}`);
      near(paid, want, 0.01, 'quick pay');
    }
    assert(streakBonus(b.s.streak) === STREAK.max, `streak ${streakBonus(b.s.streak)}`);
    assert(b.s.slots[0].state === 'empty' && b.s.slots[0].wait > 0, 'slot refills after a pause');
  });

  await t.test('orders: expiry refunds the grain value, resets the streak; rerolls are timed; big never rerolls', () => {
    const b = new OrderBook(newOrders());
    const e = env(10, 320, ['wheat', 'canola', 'corn']);
    b.s.streak = 4;
    let refund = -1;
    b.onFail = (_o, r) => (refund = r);
    b.tick(0.1, e, mulberry32(1));
    const o = b.s.slots[0];
    b.take(0);
    b.deliver(o.crop, Math.floor(o.units / 2), 123);
    for (let i = 0; i < o.secs + 1; i++) b.tick(1, e, mulberry32(i));
    assert(refund === 123, `refund ${refund}`);
    assert(b.s.streak === 0, 'streak kept after a failure');
    const c = new OrderBook(newOrders());
    c.tick(0.1, e, mulberry32(2));
    assert(c.reroll(0, e, mulberry32(4)), 'first quick reroll is free');
    assert(!c.reroll(0, e, mulberry32(5)), 'second reroll right away');
    for (let i = 0; i < ORDER_DEFS.quick.reroll; i++) c.tick(1, e, mulberry32(i));
    assert(c.reroll(0, e, mulberry32(6)), 'reroll after 60 s');
    assert(c.reroll(1, e, mulberry32(7)) && !c.reroll(1, e, mulberry32(8)), 'daily reroll timing');
    assert(!c.reroll(2, e, mulberry32(9)), 'big rerolled');
  });

  await t.test('slices: 1000 junk inputs sanitize without throwing; round-trip keeps the state', () => {
    const rnd = mulberry32(11);
    const junk = (d: number): unknown => {
      const r = rnd();
      if (d > 3 || r < 0.2) return [null, NaN, -1e99, 1e99, 'x', true, 3.5, '__proto__', {}][Math.floor(rnd() * 9)];
      if (r < 0.5) return Array.from({ length: Math.floor(rnd() * 5) }, () => junk(d + 1));
      const o: Record<string, unknown> = {};
      for (const k of ['demand', 'unsold', 'hot', 'hotLeft', 'coolLeft', 'slots', 'streak', 'ribbons', 'crate', 'state', 'units', 'got', 'left', 'wheat', '__proto__']) if (rnd() < 0.5) o[k] = junk(d + 1);
      return o;
    };
    for (let i = 0; i < 1000; i++) {
      const a = sanitizeDemand(junk(0));
      const b = sanitizeOrders(junk(0));
      for (const v of Object.values(a.demand)) assert(v >= DEMAND.min && v <= DEMAND.max, 'demand range');
      assert(b.slots.length === 3, 'slots');
      for (const o of b.slots) assert(o.got <= o.units && o.left <= o.secs && Number.isFinite(o.units), 'order range');
    }
    const s = newOrders();
    const book = new OrderBook(s);
    book.tick(0.1, env(lvOf('orders:big'), 500, ['corn']), mulberry32(1));
    book.take(1);
    s.ribbons = 3;
    const back = sanitizeOrders(JSON.parse(JSON.stringify(s)));
    assert(JSON.stringify(back) === JSON.stringify(s), 'orders round-trip');
    const d = newDemand();
    new Demand(d).sold('corn', 100, 300);
    assert(JSON.stringify(sanitizeDemand(JSON.parse(JSON.stringify(d)))) === JSON.stringify(d), 'demand round-trip');
    // an M1 save has no market slices: defaults
    assert(sanitizeOrders(undefined).streak === 0 && sanitizeDemand(undefined).hot === '', 'missing slices');
  });

  // pacing with the market on: same checkpoints, same ±20%
  const base = runPacing(75);
  const logs: Array<{ log: PacingLog; stats: ReturnType<typeof marketHooks>['stats'] }> = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const m = marketHooks(seed);
    logs.push({ log: runPacing(75, m.hooks), stats: m.stats });
  }
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  for (const { log, stats } of logs) {
    console.log(
      `    market on: L3 ${mm(log.levelAt[3])} · L5 ${mm(log.levelAt[5])} · L8 ${mm(log.levelAt[8])} · L10 ${mm(log.levelAt[10] ?? 1e9)} · ` +
        `orders ${stats.done} done ${stats.failed} failed ($${Math.round(stats.paid)}) · ${stats.hot} hot · ${stats.shortages} shortages · min demand ${stats.minD.toFixed(2)}`,
    );
  }
  const earned = (l: PacingLog) => [10, 30, 60].map((m) => `${m}m $${Math.round(l.snapshots.filter((x) => x.t <= m * 60).pop()?.lifetime ?? 0)}`).join(' · ');
  console.log(`    lifetime earned: market off ${earned(base)}`);
  console.log(`    lifetime earned: market on  ${earned(logs[0].log)}`);
  await t.test('pacing with the market on: L5 ≈ 10:00, L8 ≈ 30:00, L10 ≈ 60:00 (±20%)', () => {
    for (const { log } of logs) {
      near(log.levelAt[5] ?? 1e9, 600, 0.2, 'L5 s');
      near(log.levelAt[8] ?? 1e9, 1800, 0.2, 'L8 s');
      near(log.levelAt[10] ?? 1e9, 3600, 0.2, 'L10 s');
    }
  });
  await t.test('pacing with the market on: orders are doable and worth it', () => {
    for (const { log, stats } of logs) {
      assert(stats.done >= 6, `only ${stats.done} orders done`);
      assert(stats.failed <= stats.done / 3, `${stats.failed} failed vs ${stats.done} done`);
      assert(stats.hot >= 5, `${stats.hot} hot crops`);
      assert((log.levelAt[8] ?? 1e9) <= (base.levelAt[8] ?? 1e9) * 1.05, 'the market made the farm slower');
    }
  });
}

const near1 = (a: number, b: number) => Math.abs(a - b) < 1e-9;
