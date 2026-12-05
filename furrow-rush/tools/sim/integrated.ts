// Integrated M2 pacing bot (balance review): the M1 greedy bot of pacing.ts with every
// M2 module layered on through the real configs and models: market demand + hot crop,
// orders + ribbons (OrderBook), Almanac stars, rotation/tired soil, weeds + Sprayer,
// Sunflower + Spreader, weather (rain, heat, golden hour, storms), the daily chest and,
// optionally, farmhands and bales. Checks the full stack against the §6.5 targets.
import { BALES, BARN_SALE, baleValue, stackCap, trailerCost } from '../../src/game/config/bales.ts';
import { SPRAYER, SPREADER, ROTATION, SUNFLOWER, WEEDS } from '../../src/game/config/agronomy.ts';
import { CREW, handRate, tripSecs, type CrewLevels } from '../../src/game/config/crew.ts';
import { CROPS, overripeFactor } from '../../src/game/config/crops.ts';
import { BUMPER, COMBO, FIELD_ECON, PERFECT_ROW, TRACKS, UNLOAD, WORK_PAY, comboMult, gradeOf, tankCap } from '../../src/game/config/economy.ts';
import { GOAL_CHAIN, genReward } from '../../src/game/config/goals.ts';
import { levelFor } from '../../src/game/config/levels.ts';
import { MARKET_UNLOCKS } from '../../src/game/config/market.ts';
import { ALMANAC, chestCoins, masteryMult, masteryStars } from '../../src/game/config/meta.ts';
import { STORM, WEATHER, WEATHER_DEFS, flatYieldAt, type WeatherKind } from '../../src/game/config/sky.ts';
import { COMBINE, TRACTOR, WIDTHS, engineMult } from '../../src/game/config/vehicles.ts';
import { Field } from '../../src/game/field/Field.ts';
import '../../src/game/field/ops.ts';
import { acrossLen, alongLen } from '../../src/game/systems/crewModel.ts';
import { Demand, OrderBook, newDemand, newOrders, ribbonMult } from '../../src/game/systems/marketModel.ts';
import { mulberry32 } from '../../src/game/util.ts';
import { FIELDS, PIT, WORKSHOP, buildMask } from '../../src/game/world/layout.ts';
import { assert, near, type Suite } from './harness.ts';
import { INCOME_TARGETS, incomeAt } from './pacing.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Opts {
  market?: boolean;
  orders?: boolean;
  almanac?: boolean;
  agro?: boolean; // rotation, weeds+sprayer, sunflower, spreader
  weather?: boolean;
  hands?: 'none' | 'roi' | 'all';
  /** Player stops working fields once hands cover them (idle strategy). */
  idleAfterHands?: boolean;
  chest?: boolean;
  bales?: boolean;
  seed?: number;
  /** Override hire costs. */
  hire?: number[];
  verbose?: boolean;
  /** Cumulative XP per level (index = level-1). */
  xpTable?: number[];
}

type Phase = 'stubble' | 'tilled' | 'sown';
interface SF {
  i: number; id: string; cells: number; len: number; across: number;
  gate: { x: number; z: number }; pad: { x: number; z: number };
  box: { x0: number; z0: number; x1: number; z1: number };
  owned: boolean; phase: Phase; crop: any; sownAt: number; left: number; gradeBonus: number; cycleValue: number;
  hist: string[]; sprayed: boolean; fert: boolean; flat: number; hand: number; straw: number;
  growBoost: number;
}

export function run(minutes: number, o: Opts = {}) {
  const had = CROPS[SUNFLOWER.id];
  try {
    if (o.agro) CROPS[SUNFLOWER.id] = SUNFLOWER;
    else delete CROPS[SUNFLOWER.id];
    return runInner(minutes, o);
  } finally {
    if (had) CROPS[SUNFLOWER.id] = had;
    else delete CROPS[SUNFLOWER.id];
  }
}

function runInner(minutes: number, o: Opts) {
  const rng = mulberry32(o.seed ?? 1);
  const EFF = 0.75, UTURN = 1.5, HEADLAND = 2, SWAP = 1.0, PERFECT_SHARE = 0.33, GEN_GOAL_SECS = 180;
  const fields: SF[] = FIELDS.map((L: any, i: number) => {
    let cells = 0;
    for (const m of buildMask(L)) cells += m;
    return { i, id: L.id, cells, len: L.axis === 'x' ? L.w : L.h, across: L.axis === 'x' ? L.h : L.w, gate: L.gate, pad: L.pad, box: { x0: L.x0, z0: L.z0, x1: L.x0 + L.w, z1: L.z0 + L.h }, owned: i === 0, phase: FIELD_ECON[i].startsRipe ? 'sown' : 'stubble', crop: CROPS.wheat, sownAt: -1e6, left: cells, gradeBonus: 0, cycleValue: 0, hist: ['wheat'], sprayed: false, fert: false, flat: 0, hand: -1, straw: 0, growBoost: 0 };
  });
  for (const f of fields) if (f.phase === 'sown') f.sownAt = -CROPS.wheat.growSecs;
  const lv: Record<string, number> & CrewLevels = { header: 0, toolbar: 0, tank: 0, engine: 0 };
  let t = 0, money = 0, lifetime = 0, level = 1, tankUnits = 0, tankValue = 0, tankCrop = 'wheat';
  let goalIdx = 0, genNext = 0, harvestedUnits = 0, fieldsDone = 0, sGradeAt = -1, bestCombo = 0, canolaSown = false, cornSown = false;
  const pos = { combine: { x: -3, z: 8 }, tractor: { x: -16.5, z: 22 } } as Record<string, { x: number; z: number }>;
  let active = 'combine';
  const log: any = { levelAt: { 1: 0 }, boughtAt: {}, upgrades: [], snapshots: [], trace: [] as number[], incomeAt: {} as Record<number, number>, m2: [], src: {} as Record<string, number>, idle: 0, idleSpans: [] as number[] };
  const end = minutes * 60;
  let lastSnap = 0;
  const earn = (n: number, src: string) => {
    money += n;
    lifetime += n;
    log.src[src] = (log.src[src] ?? 0) + n;
  };
  const m2 = (what: string) => log.m2.push(`${what}@${mm(t)}`);
  // ---- M2 state
  const demand = new Demand(newDemand());
  const book = new OrderBook(newOrders());
  let orderPay = 0, refunds = 0, ordersDone = 0, ordersFailed = 0;
  book.onDone = (_o: any, p: number) => { orderPay += p; ordersDone++; };
  book.onFail = (_o: any, r: number) => { refunds += r; ordersFailed++; };
  const unitsBy: Record<string, number> = {};
  let sprayer = false, spreader = false;
  const hands: number[] = []; // field index per hand
  let handIncome = 0;
  let chestPaid = false;
  let balerLv = 0, straw = 0;
  // weather
  let wNext = -1, wKind = '', wHit = 0, wEnd = 0, stormTarget = -1;
  const lvlOf = (id: string) => MARKET_UNLOCKS.find((u: any) => u.id === id)!.level;
  const unlocked = () => Object.values(CROPS).filter((c: any) => c.level <= level).map((c: any) => c.id as string);
  const growing = () => {
    const g = fields.filter((f) => f.owned && f.phase === 'sown').map((f) => f.crop.id as string);
    if (tankUnits > 0) g.push(tankCrop);
    return g;
  };
  const biggest = () => Math.max(...fields.filter((f) => f.owned).map((f) => f.cells));
  const golden = () => o.weather && wKind === 'golden' && t >= wHit && t < wEnd;
  const priceMult = (crop: string) => {
    let m = 1;
    if (o.market && level >= lvlOf('market:prices')) m *= demand.mult(crop);
    if (o.orders) m *= ribbonMult(book.s.ribbons);
    if (o.almanac && level >= ALMANAC.level) m *= masteryMult(masteryStars(unitsBy[crop] ?? 0));
    if (golden()) m *= WEATHER.goldenMult;
    return m;
  };
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const checkLevel = () => {
    let l = levelFor(lifetime);
    if (o.xpTable) { l = 1; while (l < o.xpTable.length && lifetime >= o.xpTable[l]) l++; }
    while (level < l) {
      level++;
      log.levelAt[level] = t;
    }
  };
  const goals = () => {
    for (let guard = 0; guard < 4; guard++) {
      if (goalIdx >= GOAL_CHAIN.length) {
        // after the chain the Order Board drives the card (no generated cash goals)
        if (!o.orders && t >= genNext) {
          earn(genReward(level), 'goals');
          genNext = t + GEN_GOAL_SECS;
        }
        return;
      }
      const g = GOAL_CHAIN[goalIdx].goal;
      const F = (id: string) => fields.find((f) => f.id === id)!;
      let ok = false;
      switch (g.k) {
        case 'harvestField': ok = F(g.field).phase === 'stubble' && (g.field !== 'F1' || log.firstSale || tankUnits > 0); break;
        case 'sell': ok = !!log.firstSale; break;
        case 'buyField': ok = F(g.field).owned; break;
        case 'tillField': ok = F(g.field).phase !== 'stubble'; break;
        case 'seedField': ok = F(g.field).phase === 'sown' && F(g.field).sownAt > 0; break;
        case 'upgrade': ok = lv[g.track] >= g.level; break;
        case 'grade': ok = sGradeAt >= 0 && fieldsDone >= sGradeAt; break;
        case 'combo': ok = bestCombo >= COMBO.steps[g.step - 1].at; break;
        case 'sowCrop': ok = g.crop === 'canola' ? canolaSown : cornSown; break;
        case 'harvestUnits': ok = harvestedUnits >= g.n; break;
        case 'earn': ok = lifetime >= g.n; break;
        case 'maxWidth': ok = lv.header >= 4 || lv.toolbar >= 4; break;
        case 'anyUpgrade': ok = true; break;
      }
      if (g.k === 'grade' && sGradeAt < 0) sGradeAt = fieldsDone + 3;
      if (!ok) return;
      earn(GOAL_CHAIN[goalIdx].reward, 'goals');
      log.goalAt = log.goalAt ?? {};
      log.goalAt[goalIdx + 1] = t;
      goalIdx++;
      if (goalIdx >= GOAL_CHAIN.length) genNext = t + GEN_GOAL_SECS;
    }
  };
  const travel = (veh: string, x: number, z: number) => {
    const p = pos[veh];
    const d = (Math.abs(p.x - x) + Math.abs(p.z - z)) * 1.05;
    const sp = (veh === 'combine' ? COMBINE.move.roadSpeed : TRACTOR.move.roadSpeed) * engineMult(lv.engine);
    active = veh;
    t += d / sp + (d > 2 ? 1.5 : 0);
    p.x = x;
    p.z = z;
  };
  const toField = (veh: string, f: SF) => {
    const p = pos[veh];
    travel(veh, Math.max(f.box.x0, Math.min(f.box.x1, p.x)), Math.max(f.box.z0, Math.min(f.box.z1, p.z)));
  };
  const ripeAt = (f: SF) => f.sownAt + f.crop.growSecs - f.growBoost;
  const isRipe = (f: SF) => f.owned && f.hand < 0 && f.phase === 'sown' && t >= ripeAt(f);
  const comboAvg = (cells: number, perRow: number) => {
    let count = 0, sum = 0, inRow = 0;
    for (let c = 0; c < cells; c++) {
      count++;
      inRow++;
      sum += comboMult(count);
      if (inRow >= perRow) { inRow = 0; count = 0; }
      if (count > bestCombo) bestCombo = count;
    }
    return cells > 0 ? sum / cells : 1;
  };
  const sell = () => {
    if (tankUnits <= 0) return;
    travel('combine', PIT.x, PIT.z - 2.5);
    t += UNLOAD.augerSecs + UNLOAD.secs * (tankUnits / tankCap(lv.tank));
    let value = tankValue;
    if (o.orders) {
      const need = Math.min(tankUnits, book.room(tankCrop));
      if (need > 0) {
        t += 5;
        orderPay = 0;
        book.deliver(tankCrop, need, tankValue * (need / tankUnits));
        value = tankValue * (1 - need / tankUnits);
        earn(orderPay, 'orders');
        orderPay = 0;
      }
      const pit = tankUnits - need;
      if (pit > 0 && o.market && level >= lvlOf('market:prices')) demand.sold(tankCrop, pit, biggest() * (CROPS[tankCrop]?.yield ?? 1));
    } else if (o.market && level >= lvlOf('market:prices')) demand.sold(tankCrop, tankUnits, biggest() * (CROPS[tankCrop]?.yield ?? 1));
    earn(value, 'pit');
    if (!log.firstSale) log.firstSale = { t, value };
    tankUnits = 0;
    tankValue = 0;
  };
  const work = (f: SF, width: number, speed: number, cells: number) => {
    const rows = Math.max(1, Math.ceil((f.across * cells) / f.cells / width - 0.15));
    t += (rows * (f.len + HEADLAND)) / (speed * engineMult(lv.engine)) + (rows - 1) * UTURN;
    return rows;
  };
  const weedShare = (f: SF, at: number) => {
    if (!o.agro || level < WEEDS.level || f.sprayed) return 0;
    const grow = f.crop.growSecs;
    const onsetT = f.sownAt + grow * WEEDS.onset;
    if (at < onsetT) return 0;
    return Math.min(WEEDS.max, WEEDS.start + (WEEDS.spreadPerMin * (Math.min(at, ripeAt(f)) - onsetT)) / 60);
  };
  const rotMult = (f: SF, crop: string) => {
    if (!o.agro || level < ROTATION.level) return 1;
    const h = f.hist;
    let m = 1;
    if (h.length && h[h.length - 1] !== crop) m += ROTATION.bonus;
    if (h.length >= ROTATION.tiredAt - 1 && h.slice(-(ROTATION.tiredAt - 1)).every((c) => c === crop) && !f.fert) m += ROTATION.tired;
    return m;
  };
  const harvestLoad = (f: SF) => {
    if (active !== 'combine') t += 0.6;
    toField('combine', f);
    const cap = tankCap(lv.tank);
    const g = (t - f.sownAt) / f.crop.growSecs;
    const ws = weedShare(f, t);
    const agroMult = (1 - ws * (1 - WEEDS.yield)) * (f.fert ? SPREADER.yield : 1) * ((f as any).rot ?? 1);
    const upc = f.crop.yield * (1 + BUMPER.chance * (BUMPER.mult - 1)) * overripeFactor(f.crop, g) * agroMult * (f.flat > 0 ? flatYieldAt(level) : 1);
    const room = cap - tankUnits;
    const cells = Math.min(f.left, Math.max(1, Math.floor(room / upc)));
    const width = WIDTHS[lv.header];
    const rows = work(f, width, COMBINE.move.workSpeed, cells);
    const units = cells * upc;
    const perfect = Math.round(rows * PERFECT_SHARE) * PERFECT_ROW.units;
    const value = (units + perfect) * f.crop.price * priceMult(f.crop.id) * comboAvg(cells, f.len * width) * (1 + f.gradeBonus);
    if (tankUnits > 0 && tankCrop !== f.crop.id) {
      // mixed loads: sell first (the real tank takes one crop at a time)
    }
    tankCrop = f.crop.id;
    tankUnits += units;
    tankValue += value;
    unitsBy[f.crop.id] = (unitsBy[f.crop.id] ?? 0) + units;
    f.cycleValue += value;
    harvestedUnits += units;
    f.left -= cells;
    f.straw += cells;
    if (f.left <= f.cells * 0.05) {
      f.phase = 'stubble';
      f.left = f.cells;
      earn(Math.round(f.cycleValue * gradeOf(EFF).bonus), 'grade');
      f.cycleValue = 0;
      f.gradeBonus = 0;
      f.sprayed = false;
      f.fert = false;
      f.flat = 0;
      f.growBoost = 0;
      fieldsDone++;
    }
  };
  const cropScore = (f: SF, c: any) => (c.yield * c.price * rotMult(f, c.id) * priceMult(c.id) - c.seed);
  const tractorWork = (f: SF) => {
    if (active !== 'tractor') t += 0.6;
    toField('tractor', f);
    const L = FIELDS[f.i];
    travel('tractor', L.rack.x, L.rack.z);
    toField('tractor', f);
    const width = WIDTHS[lv.toolbar];
    // bales: bale the straw before tilling when the baler is out
    if (o.bales && level >= BALES.level && f.phase === 'stubble' && f.straw > 0) {
      const bw = width;
      t += SWAP;
      work(f, bw, TRACTOR.move.workSpeed, f.straw);
      const n = Math.floor(f.straw / BALES.cellsPerBale);
      // collect + haul to the barn in stacks
      const cap = stackCap(balerLv);
      const trips = Math.ceil(n / cap);
      const dist = Math.abs(f.gate.x - BARN_SALE.x) + Math.abs(f.gate.z - BARN_SALE.z) + 10;
      t += Math.ceil(f.across / bw) * (f.len / TRACTOR.move.roadSpeed + 2.5) + trips * ((2 * dist) / (TRACTOR.move.roadSpeed * engineMult(lv.engine)) + Math.min(BARN_SALE.maxSecs, cap * BARN_SALE.gap) + 5);
      let dm = 1;
      if (o.market && level >= lvlOf('market:prices')) { let s = 0; const u = unlocked(); for (const c of u) s += demand.d(c); dm = s / u.length; }
      earn(n * baleValue(f.crop.price * priceMult(f.crop.id) / (o.market && level >= lvlOf('market:prices') ? demand.mult(f.crop.id) : 1), f.crop.yield) * dm + f.straw * WORK_PAY.perCell * 1.3, 'bales');
      straw += n;
      f.straw = 0;
    }
    f.straw = 0;
    const best = Object.values(CROPS)
      .filter((c: any) => c.level <= level && c.seed * f.cells <= money)
      .sort((a: any, b: any) => cropScore(f, b) - cropScore(f, a))[0] ?? CROPS.wheat;
    if (f.phase === 'stubble') {
      t += SWAP;
      work(f, width, TRACTOR.move.workSpeed, f.cells);
      earn(f.cells * WORK_PAY.perCell * 1.3, 'work');
      f.phase = 'tilled';
    }
    if (money < (best as any).seed * f.cells) return;
    t += SWAP;
    money -= (best as any).seed * f.cells;
    work(f, width, TRACTOR.move.workSpeed, f.cells);
    earn(f.cells * WORK_PAY.perCell * 1.3, 'work');
    (f as any).rot = rotMult(f, (best as any).id);
    f.crop = best;
    f.hist.push((best as any).id);
    if (f.hist.length > 4) f.hist.shift();
    f.sownAt = t;
    f.phase = 'sown';
    f.left = f.cells;
    f.gradeBonus = gradeOf(EFF).bonus;
    f.sprayed = false;
    f.fert = false;
    if ((best as any).id === 'canola') canolaSown = true;
    if ((best as any).id === 'corn') cornSown = true;
    // spreader pass right after seeding (x1.5 yield)
    if (spreader && money >= f.cells * SPREADER.costPerCell) {
      t += SWAP;
      money -= f.cells * SPREADER.costPerCell;
      work(f, SPREADER.width, TRACTOR.move.workSpeed, f.cells);
      f.fert = true;
    }
  };
  const sprayJob = (f: SF) => {
    toField('tractor', f);
    const L = FIELDS[f.i];
    travel('tractor', L.rack.x, L.rack.z);
    toField('tractor', f);
    t += SWAP;
    work(f, SPRAYER.width, TRACTOR.move.workSpeed, f.cells);
    f.sprayed = true;
  };
  const handField = (fi: number) => {
    const f = fields[fi];
    const L = f;
    const fl = new Field(FIELDS[fi], fi);
    const trip = tripSecs(L.gate.x, L.gate.z, PIT.x, PIT.z, lv.engine);
    return { cells: fl.cells, along: alongLen(fl), across: acrossLen(fl), trip };
  };
  const handIncomePerSec = () => {
    let r = 0;
    for (const fi of hands) {
      const f = fields[fi];
      // hands alternate the last two crops sown there; never spray (weeds), rotation applies
      const crops = [...new Set(f.hist.slice(-2))];
      let sum = 0;
      for (const c of crops) {
        const cd = CROPS[c] ?? CROPS.wheat;
        const grow = cd.growSecs;
        const ws = o.agro && level >= WEEDS.level ? Math.min(WEEDS.max, WEEDS.start + (WEEDS.spreadPerMin * grow * (1 - WEEDS.onset)) / 60) : 0;
        const rot = o.agro && crops.length > 1 ? 1 + ROTATION.bonus : o.agro ? 1 + ROTATION.tired : 1;
        sum += handRate(handField(fi), cd, cd.price * priceMult(c) * (1 - ws * (1 - WEEDS.yield)) * rot, lv);
      }
      r += sum / crops.length;
    }
    return r;
  };
  const hire = (o.hire ?? CREW.hire) as number[];
  const tryBuy = (): boolean => {
    const next = fields.find((f) => !f.owned);
    if (next) {
      const e = FIELD_ECON[next.i];
      if (level >= e.level && money >= e.price) {
        travel(active, next.pad.x, next.pad.z);
        t += 1.2;
        money -= e.price;
        next.owned = true;
        log.boughtAt[next.id] = t;
        if (e.startsRipe) {
          next.phase = 'sown';
          next.sownAt = t - next.crop.growSecs;
        }
        return true;
      }
    }
    const saving = next && level >= FIELD_ECON[next.i].level ? FIELD_ECON[next.i].price : Infinity;
    const okSpend = (c: number) => money >= c && (c <= saving * 0.5 || money - c >= saving);
    // M2 buys
    if (o.agro && !sprayer && level >= SPRAYER.level && okSpend(SPRAYER.price)) { money -= SPRAYER.price; sprayer = true; m2('sprayer'); t += 3; return true; }
    if (o.agro && !spreader && level >= SPREADER.level && okSpend(SPREADER.price)) { money -= SPREADER.price; spreader = true; m2('spreader'); t += 3; return true; }
    if (o.hands && o.hands !== 'none' && level >= CREW.level && hands.length < hire.length) {
      const owned = fields.filter((f) => f.owned);
      const keep = o.hands === 'all' ? 0 : 2;
      if (hands.length < owned.length - keep) {
        const cost = hire[hands.length];
        // hands take the smallest free fields
        const free = owned.filter((f) => f.hand < 0).sort((a, b) => a.cells - b.cells)[0];
        if (free && money >= cost) {
          const before = handIncomePerSec();
          hands.push(free.i);
          free.hand = hands.length - 1;
          const gain = handIncomePerSec() - before;
          const roiMin = cost / Math.max(1e-6, gain) / 60;
          if (o.hands === 'all' || roiMin < 30) {
            money -= cost;
            m2(`hand${hands.length}(${free.id},roi ${roiMin.toFixed(0)}m)`);
            t += 3;
            // the field goes to the hand mid-cycle: drop whatever the player had there
            if (free.phase === 'sown') free.phase = 'stubble';
            return true;
          }
          hands.pop();
          free.hand = -1;
        }
      }
    }
    if (o.bales && level >= BALES.level && balerLv < 7 && okSpend(trailerCost(balerLv)) && trailerCost(balerLv) < money * 0.3) { money -= trailerCost(balerLv); balerLv++; m2(`baleTrailer${balerLv}`); return true; }
    const big = Math.max(...fields.filter((f) => f.owned).map((f) => f.cells * f.crop.yield * (f.fert ? SPREADER.yield : 1)));
    let pick: any = null;
    let pickCost = Infinity;
    for (const tr of TRACKS) {
      if (lv[tr.id] >= tr.max || (tr.gate && level < tr.gate(lv[tr.id]))) continue;
      if (tr.id === 'tank' && tankCap(lv.tank) > big * 0.6) continue;
      const c = tr.cost(lv[tr.id]);
      const weight = tr.id === 'engine' ? 1.6 : tr.id === 'toolbar' ? 1.2 : 1;
      if (c * weight < pickCost && okSpend(c)) {
        pick = tr;
        pickCost = c * weight;
      }
    }
    if (!pick) return false;
    const pi = TRACKS.indexOf(pick);
    travel(active, WORKSHOP.pads[pi].x, WORKSHOP.pads[pi].z);
    t += 1.2;
    money -= pick.cost(lv[pick.id]);
    lv[pick.id]++;
    log.upgrades.push({ t, id: pick.id, level: lv[pick.id] });
    return true;
  };
  let lastTick = 0;
  const tick = () => {
    const dt = t - lastTick;
    lastTick = t;
    if (dt <= 0) return;
    if (o.market && level >= lvlOf('market:prices')) { demand.tick(dt, unlocked(), unlocked().length >= 2, rng); for (const c of unlocked()) log.minD = Math.min(log.minD ?? 1, demand.d(c)); }
    if (o.orders) {
      const env = { has: (id: string) => level >= lvlOf(id), crops: unlocked(), biggest: biggest(), growing: (c: string) => growing().includes(c) };
      book.tick(dt, env, rng);
      book.s.slots.forEach((s: any, i: number) => {
        if (s.state !== 'offer') return;
        if (growing().includes(s.crop) || s.kind !== 'quick') book.take(i);
        else book.reroll(i, env, rng);
      });
      if (refunds) { earn(refunds, 'refund'); refunds = 0; }
    }
    if (hands.length) {
      const m = handIncomePerSec() * dt;
      handIncome += m;
      earn(m, 'hands');
      // hands' harvests count toward the Almanac
      for (const fi of hands) { const c = fields[fi].hist[fields[fi].hist.length - 1]; unitsBy[c] = (unitsBy[c] ?? 0) + (m / Math.max(0.5, CROPS[c]?.price ?? 3)); }
    }
    if (o.chest && !chestPaid && level >= 4) { chestPaid = true; earn(chestCoins(level, 1), 'chest'); }
    // weather
    if (o.weather && level >= WEATHER.level) {
      if (wNext < 0) wNext = t + WEATHER.firstGap;
      if (!wKind && t >= wNext) {
        const r = rng();
        const storms = level >= STORM.level;
        const tot = WEATHER_DEFS.rain.weight + WEATHER_DEFS.heat.weight + WEATHER_DEFS.golden.weight + (storms ? WEATHER_DEFS.storm.weight : 0);
        let x = r * tot;
        wKind = (x -= WEATHER_DEFS.rain.weight) < 0 ? 'rain' : (x -= WEATHER_DEFS.heat.weight) < 0 ? 'heat' : (x -= WEATHER_DEFS.golden.weight) < 0 ? 'golden' : 'storm';
        wHit = t + WEATHER.warn;
        wEnd = wHit + WEATHER_DEFS[wKind as WeatherKind].secs;
        stormTarget = -1;
        if (wKind === 'storm') {
          const ripe = fields.filter((f) => f.owned && f.phase === 'sown').sort((a, b) => ripeAt(a) - ripeAt(b))[0];
          stormTarget = ripe ? ripe.i : -1;
        }
        log.weather = log.weather ?? {};
        log.weather[wKind] = (log.weather[wKind] ?? 0) + 1;
      }
      if (wKind && t >= wHit) {
        const span = Math.min(t, wEnd) - Math.max(t - dt, wHit);
        if (span > 0) for (const f of fields) {
          if (!f.owned || f.phase !== 'sown' || t >= ripeAt(f)) continue;
          if (wKind === 'rain') f.growBoost += span * (WEATHER.rainGrowth - 1);
          if (wKind === 'heat' && !f.fert) f.growBoost -= span * (1 - WEATHER.heatGrowth);
        }
        if (wKind === 'storm' && stormTarget >= 0) {
          const f = fields[stormTarget];
          if (f.phase === 'sown' && t >= ripeAt(f) && f.left > 0) { f.flat = 1; log.flattened = (log.flattened ?? 0) + f.left; }
          stormTarget = -1;
        }
        if (t >= wEnd) {
          wKind = '';
          wNext = t + WEATHER.gapMin + (WEATHER.gapMax - WEATHER.gapMin) * rng();
        }
      }
    }
  };

  let idleRun = 0;
  let lastIdleEnd = -1;
  while (t < end) {
    tick();

    checkLevel();
    goals();
    // income trace without the one-off daily chest (a lump at L4, not a rate)
    log.trace.push(t, lifetime - (log.src.chest ?? 0));
    if (t - lastSnap >= 60) {
      lastSnap = t;
      log.snapshots.push({ t, level, money, lifetime, fields: fields.filter((f) => f.owned).length, header: WIDTHS[lv.header], tank: tankCap(lv.tank), hands: hands.length, handRate: handIncomePerSec() * 60 });
    }
    if (tryBuy()) continue;
    if (o.idleAfterHands && hands.length > 0 && fields.filter((f) => f.owned && f.hand < 0).length === 0) {
      log.idle += 5;
      t += 5;
      continue;
    }
    const cap = tankCap(lv.tank);
    let ripe = fields.filter(isRipe).sort((a, b) => ripeAt(a) - ripeAt(b));
    // storm: harvest the field under the cloud first; golden hour: harvest now
    if (o.weather && wKind === 'storm' && stormTarget >= 0) ripe = ripe.sort((a, b) => (b.i === stormTarget ? 1 : 0) - (a.i === stormTarget ? 1 : 0));
    if (tankUnits >= cap * 0.85 || (tankUnits > 0 && ripe.length === 0) || (tankUnits > 0 && ripe.length && ripe[0].crop.id !== tankCrop)) {
      sell();
      continue;
    }
    if (ripe.length) {
      harvestLoad(ripe[0]);
      continue;
    }
    const todo = fields.find((f) => f.owned && f.hand < 0 && f.phase !== 'sown');
    if (todo) {
      tractorWork(todo);
      if (todo.phase !== 'sown') t += 2;
      continue;
    }
    const weedy = sprayer ? fields.find((f) => f.owned && f.hand < 0 && f.phase === 'sown' && !f.sprayed && weedShare(f, t) > 0 && ripeAt(f) - t > 20) : undefined;
    if (weedy) {
      sprayJob(weedy);
      continue;
    }
    const pending = fields.filter((f) => f.owned && f.hand < 0 && f.phase === 'sown');
    const nextRipe = pending.length ? Math.min(...pending.map(ripeAt)) : t + 5;
    let nextWeed = Infinity;
    if (sprayer) for (const f of pending) if (!f.sprayed) nextWeed = Math.min(nextWeed, f.sownAt + f.crop.growSecs * WEEDS.onset);
    const until = Math.max(t + 1, Math.min(end, nextRipe, nextWeed > t ? nextWeed : Infinity));
    const step = Math.min(until, t + 5) - t;
    log.idle += step;
    if (lastIdleEnd !== t) {
      if (idleRun >= 30) log.idleSpans.push(idleRun);
      idleRun = 0;
    }
    idleRun += step;
    lastIdleEnd = t + step;
    // advance in 5 s steps so ticks (orders, weather) keep running
    t += step;
    continue;
  }
  if (idleRun >= 30) log.idleSpans.push(idleRun);
  log.trace.push(t, lifetime - (log.src.chest ?? 0));
  for (const m of [6, 10, 30, 60]) if (m <= minutes) log.incomeAt[m] = incomeAt(log.trace, m);
  log.final = { level, money, lifetime, lv: { ...lv }, hands: hands.length, handIncome, ordersDone, ordersFailed, ribbons: book.s.ribbons, stars: Object.fromEntries(Object.keys(unitsBy).map((k) => [k, masteryStars(unitsBy[k])])), straw, sprayer, spreader, minDemand: Math.min(...unlocked().map((c) => demand.d(c))) };
  return log;
}

export function report(name: string, log: any) {
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  console.log(`\n== ${name}`);
  console.log('  levels ' + Object.entries(log.levelAt).map(([l, s]: any) => `L${l} ${mm(s)}`).join(' · '));
  console.log('  fields ' + Object.entries(log.boughtAt).map(([f, s]: any) => `${f} ${mm(s)}`).join(' · '));
  console.log('  m2 ' + log.m2.join(' '));
  const tot = Object.values(log.src).reduce((a: number, b: any) => a + b, 0) as number;
  console.log('  income share ' + Object.entries(log.src).map(([k, v]: any) => `${k} ${((v / tot) * 100).toFixed(1)}%`).join(' · '));
  console.log('  final ' + JSON.stringify({ ...log.final, money: Math.round(log.final.money), lifetime: Math.round(log.final.lifetime), handIncome: Math.round(log.final.handIncome) }));
  console.log(`  idle ${(log.idle / 60).toFixed(1)} min, idle spans >=30s: ${log.idleSpans.length} (max ${Math.round(Math.max(0, ...log.idleSpans))} s)` + (log.weather ? ' weather ' + JSON.stringify(log.weather) : '') + (log.flattened ? ` flattened cells ${Math.round(log.flattened)}` : ''));
}

export async function suite(t: Suite): Promise<void> {
  const ALL: Opts = { market: true, orders: true, almanac: true, agro: true, weather: true, chest: true };
  const mm = (s: number | undefined) => (s === undefined ? 'never' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
  const logs: any[] = [];
  for (const seed of [1, 2, 3]) {
    const l = run(65, { ...ALL, seed });
    logs.push(l);
    const inc = [6, 10, 30, 60].map((m) => `${m}m $${Math.round(l.incomeAt[m] ?? 0)}`).join(' · ');
    console.log(`    all modules (seed ${seed}): ${[3, 5, 8, 10].map((n) => `L${n} ${mm(l.levelAt[n])}`).join(' · ')} · income ${inc} · orders ${l.final.ordersDone}/${l.final.ordersDone + l.final.ordersFailed}`);
  }
  await t.test('all modules on: L5 ≈ 10:00, L8 ≈ 30:00, L10 ≈ 60:00 (±20%, seeds 1-3)', () => {
    for (const l of logs) {
      near(l.levelAt[5] ?? 1e9, 600, 0.2, 'L5 s');
      near(l.levelAt[8] ?? 1e9, 1800, 0.2, 'L8 s');
      near(l.levelAt[10] ?? 1e9, 3600, 0.2, 'L10 s');
    }
  });
  await t.test('all modules on: income/min at 6, 10, 30, 60 min (seed average, ±25%)', () => {
    // one big order or golden hour swings a single seed's window; the average is the rate
    for (const m of [6, 10, 30, 60]) near(logs.reduce((a, l) => a + (l.incomeAt[m] ?? 0), 0) / logs.length, INCOME_TARGETS[m], 0.25, `income at ${m} min`);
  });
  await t.test('the bot leaves the crop table as it found it', () => {
    assert(!CROPS[SUNFLOWER.id], 'sunflower left registered');
  });
}
