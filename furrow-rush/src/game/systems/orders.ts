// Order Board + contract truck (order 420, M2 "market"). Three slots (Quick L2,
// Daily L5, Big L10) hold offers; taking one starts its clock. Grain for an active
// order goes to the contract truck at the yard gate (a sink that only takes what
// the orders still need, so the rest stays in the tank for the pit). A shipped
// order pays base price x 1.5 / 2.0 / 2.75 x the streak (+10% per success in a
// row, up to +50%), Daily adds a Seed Crate and Big a Gold Ribbon. After the
// tutorial chain the board drives the goal card (goals.setProvider).
import * as THREE from 'three';
import { MarketSfx } from '../audio/marketSfx';
import { CROPS } from '../config/crops';
import { CRATE, MARKET_UNLOCKS, ORDER_DEFS, RIBBON, TRUCK } from '../config/market';
import { PAL } from '../config/palette';
import type { GameCtx } from '../ctx';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import type { GoalView } from '../ui/hudStore';
import { marketStore, type MarketStore, type OrderView } from '../ui/marketStore';
import { fmt, mmss } from '../util';
import { merge, paint, T } from '../vehicles/meshes/parts';
import { BoardSlips, ContractTruck, boardGeo } from '../world/contractTruck';
import { OrderBook, ribbonMult, sanitizeOrders, streakBonus, type MarketEnv, type Order, type OrdersState } from './marketModel';
import { parkPrompt } from '../ui/parkPrompt';

/** Hint bits in the slice's `seen`. */
const SEEN = { opened: 1, intro: 2, taken: 4, deliver: 8, daily: 16, big: 32 };
const TALLY_SLOT = 3;
const PAD_R = 2.8;

export function ordersSystem(): System<OrdersState> {
  let ctx: GameCtx;
  let st: OrdersState;
  let book: OrderBook;
  let store: MarketStore;
  let msfx: MarketSfx;
  let truck: ContractTruck;
  let slips: BoardSlips;
  let marker: THREE.Mesh;
  let board: THREE.Group;
  const crops: string[] = [];
  let cropsT = 0;
  let hudT = 0;
  let padT = 0;
  let autoOpen = false;
  let pourIdle = 9;
  let fillStep = 0;
  let fillId = -1;
  let tallyGot = -1;
  let goalAt = -1;
  let leaveT = -1;
  let crateAcc = 0;
  let crateT = 0;
  let crateX = 0;
  let crateZ = 0;
  let introT = 0;
  const visible = new Float32Array(3);
  const pos = new THREE.Vector3();
  const padAt = { x: 0, z: 0 };
  const doneEvt = { kind: '', crop: '', units: 0, pay: 0, streak: 0 };
  const views: OrderView[] = [];
  const goal: GoalView = { index: 0, text: '', icon: '📋', progress: 0, count: '', reward: 0, vehicle: null };
  let goalOut: GoalView | null = null;

  const env: MarketEnv = {
    has: (id) => ctx.unlocks.has(id),
    crops,
    biggest: 192,
    growing(crop) {
      const t = ctx.storage.tankOf('combine');
      if (t && t.units > 0 && t.crop === crop) return true;
      for (const f of ctx.fields.list) if (f.owned && f.crop === crop) return true;
      return false;
    },
  };

  function refreshEnv(): void {
    crops.length = 0;
    const list = Object.values(CROPS)
      .filter((c) => ctx.unlocks.has('crop:' + c.id) && c.level <= ctx.unlocks.level)
      .sort((a, b) => b.yield * b.price - b.seed - (a.yield * a.price - a.seed));
    for (const c of list) crops.push(c.id);
    if (!crops.length) crops.push('wheat');
    let big = 0;
    for (const f of ctx.fields.list) if (f.owned && f.cells > big) big = f.cells;
    env.biggest = Math.max(1, big);
  }

  const cropIcon = (id: string) => CROPS[id]?.icon ?? '🌾';
  const cropName = (id: string) => CROPS[id]?.name ?? id;
  const unlockLevel = (id: string) => MARKET_UNLOCKS.find((u) => u.id === id)?.level ?? 1;

  function build(): void {
    const plot = ctx.world.plot('orderBoard');
    board = new THREE.Group();
    board.position.set(plot.x, 0, plot.z);
    board.rotation.y = Math.PI / 4;
    const b = new THREE.Mesh(boardGeo(), MAT.occl);
    b.castShadow = true;
    b.receiveShadow = true;
    board.add(b);
    slips = new BoardSlips(board);
    ctx.scene.add(board);
    const cs = Math.cos(board.rotation.y);
    const sn = Math.sin(board.rotation.y);
    const local = (lx: number, lz: number, r: number) => ctx.world.colliders.addCircle(plot.x + lx * cs + lz * sn, plot.z - lx * sn + lz * cs, r);
    local(-1.45, 0, 0.35);
    local(1.45, 0, 0.35);
    local(-1.9, 0.3, 0.5);
    // the board's pad: a cream disc with a gold rim on the yard side
    padAt.x = plot.pads[0].x;
    padAt.z = plot.pads[0].z;
    const pg = merge([T(paint(new THREE.CylinderGeometry(PAD_R * 0.86, PAD_R * 0.9, 0.08, 28), PAL.pad, 0), 0, 0.04, 0), T(paint(new THREE.TorusGeometry(PAD_R * 0.8, 0.07, 4, 28), PAL.padRing, 0), 0, 0.09, 0, Math.PI / 2, 0, 0)]);
    const pad = new THREE.Mesh(pg, MAT.std);
    pad.position.set(padAt.x, 0, padAt.z);
    pad.receiveShadow = true;
    pad.matrixAutoUpdate = false;
    pad.updateMatrix();
    ctx.scene.add(pad);
    // the truck, parked facing east inside the contractGate plot
    const g = ctx.world.plot('contractGate');
    truck = new ContractTruck(ctx.scene, g.x - 0.4, g.z + 0.3);
    ctx.world.colliders.addBox(truck.x + 0.1, truck.z, 3.45, 1.25);
    truck.onBeep = () => {
      if (near(truck.group.position.x, truck.group.position.z, 40)) msfx.beep();
    };
    truck.onParked = () => {
      ctx.fx.particles.emit('dust', truck.x - 3, 0.3, truck.z, 8);
    };
    const mg = merge([T(paint(new THREE.ConeGeometry(0.55, 1.1, 4), PAL.arrow, 0.1), 0, 0, 0, Math.PI, Math.PI / 4, 0)]);
    marker = new THREE.Mesh(mg, MAT.std);
    marker.visible = false;
    ctx.scene.add(marker);
  }

  function near(x: number, z: number, r: number): boolean {
    const k = ctx.garage.active().kin;
    return (k.x - x) ** 2 + (k.z - z) ** 2 < r * r;
  }

  function onDone(o: Order, pay: number): void {
    const c = CROPS[o.crop];
    ctx.economy.earn(pay, 'order');
    const bx = truck.bed.x;
    const bz = truck.bed.z;
    ctx.fx.overlay.text(bx, 3.6, bz, `+$${fmt(pay)}`, 'big');
    ctx.fx.coins.toCounter(pos.set(bx, 2.4, bz), ctx.camera, Math.min(16, 8 + Math.round(pay / 4000)), ctx.clock.real);
    ctx.fx.particles.emit('confetti', bx, 2.6, bz, 40);
    ctx.fx.particles.emit('sparkle', bx, 2.2, bz, 20);
    ctx.fx.waves.spawn(bx, bz, 7, 0.8, 0xffd23f, 1.6);
    ctx.fx.juice.shake(0.3);
    ctx.fx.juice.haptic([50, 30, 90]);
    ctx.sfx.jackpot();
    msfx.honk(true);
    truck.kick(2.2);
    const streak = Math.round(streakBonus(st.streak) * 100);
    ctx.hud.banner('ORDER SHIPPED!', `${fmt(o.units)} ${c?.name.toLowerCase() ?? o.crop} • +$${fmt(pay)}`, 'goal');
    if (st.streak > 1) ctx.hud.stamp(`STREAK ${st.streak} • +${streak}%`, 'combo');
    const def = ORDER_DEFS[o.kind];
    if (def.extra === 'crate') {
      const cells = Math.round(env.biggest * CRATE.fieldMult);
      st.crate += cells;
      ctx.hud.stamp('🌱 SEED CRATE!', 'finish');
      ctx.hud.toast('🌱', `Seed Crate: free seed for your next ${fmt(cells)} cells`);
    } else if (def.extra === 'ribbon') {
      ctx.hud.stamp('🎀 GOLD RIBBON!', 'grade');
      ctx.sfx.fanfare();
      const pct = Math.round((ribbonMult(st.ribbons) - 1) * 100);
      ctx.hud.toast('🎀', `Gold Ribbon #${st.ribbons}: every crop sells +${pct}%`);
    }
    doneEvt.kind = o.kind;
    doneEvt.crop = o.crop;
    doneEvt.units = o.units;
    doneEvt.pay = pay;
    doneEvt.streak = st.streak;
    ctx.bus.emit('orderDone', doneEvt);
    // the truck celebrates a moment, then drives the load away
    leaveT = 1.3;
    store.touch();
    ctx.saveNow();
  }

  function onFail(o: Order, refund: number): void {
    msfx.sad();
    if (refund > 0) {
      ctx.economy.earn(refund, 'order');
      ctx.hud.toast('⏰', `${cropName(o.crop)} order ran out of time: paid $${fmt(refund)} for what you delivered. Streak reset.`);
    } else ctx.hud.toast('⏰', `${cropName(o.crop)} order ran out of time. Streak reset.`);
    if (o.got > 0 && truck.parked) {
      msfx.honk(false);
      leaveT = 0.4;
    }
    store.touch();
    ctx.saveNow();
  }

  /** Tank grain for an active order? (truck label + marker) */
  function deliverable(): boolean {
    const t = ctx.storage.tankOf('combine');
    return !!t && t.units > 0.5 && book.room(t.crop) > 0.5;
  }

  function take(i: number): void {
    if (!book.take(i)) return;
    msfx.stamp();
    ctx.fx.juice.haptic(30);
    slips.flutter(i);
    const o = st.slots[i];
    if (!(st.seen & SEEN.taken)) {
      st.seen |= SEEN.taken;
      ctx.hud.toast('🚚', `Bring ${cropIcon(o.crop)} ${cropName(o.crop).toLowerCase()} to the contract truck by the yard gate`);
    }
    publish(true);
    ctx.saveNow();
  }

  function reroll(i: number): void {
    if (!book.reroll(i, env, ctx.rng)) return;
    msfx.paper();
    slips.flutter(i);
    publish(true);
  }

  function toggle(open: boolean): void {
    const d = store.draft;
    if (d.open === open) return;
    d.open = open;
    if (open) {
      st.seen |= SEEN.opened;
      d.fresh = 0;
      msfx.paper();
    }
    if (!open) autoOpen = false;
    publish(true);
  }

  function fillViews(): void {
    const d = store.draft;
    while (views.length < st.slots.length) views.push({} as OrderView);
    for (let i = 0; i < st.slots.length; i++) {
      const o = st.slots[i];
      const def = ORDER_DEFS[o.kind];
      const v = views[i];
      const open = ctx.unlocks.has(def.unlock);
      v.slot = i;
      v.kind = o.kind;
      v.kindName = def.name;
      v.kindIcon = def.icon;
      v.state = open ? o.state : 'locked';
      v.lock = open ? '' : `Lv ${unlockLevel(def.unlock)}`;
      v.crop = o.crop;
      v.cropIcon = cropIcon(o.crop);
      v.cropName = cropName(o.crop);
      v.units = o.units;
      v.got = Math.floor(o.got);
      v.secs = o.secs;
      v.left = Math.max(0, o.left);
      v.wait = Math.max(0, o.wait);
      v.pay = book.pay(o);
      v.extra = def.extra ?? '';
      v.canReroll = book.canReroll(i);
      v.rerollIn = def.reroll > 0 ? Math.max(0, o.reroll) : -1;
      v.id = o.id;
    }
    d.orders = views;
    d.ordersOn = ctx.unlocks.has('orders:quick');
    d.streak = streakBonus(st.streak);
    d.streakN = st.streak;
    d.ribbons = st.ribbons;
    d.crate = st.crate;
    d.discover = d.ordersOn && !!(st.seen & SEEN.intro) && !(st.seen & SEEN.opened);
    d.deliverable = deliverable();
    // parked right at the truck: the bed's tally and the goal ring say it all, no label on top
    const av = ctx.garage.active().kin;
    d.truckHere = truck.parked;
    d.atTruck = Math.hypot(av.x - truck.x, av.z - truck.z) < 9;
    // the active order closest to its deadline
    let best: Order | null = null;
    for (const o of st.slots) if (o.state === 'active' && (!best || o.left < best.left)) best = o;
    if (best) {
      const t = d.tracker ?? (d.tracker = { cropIcon: '', got: 0, units: 0, left: 0, urgent: false });
      t.cropIcon = cropIcon(best.crop);
      t.got = Math.floor(best.got);
      t.units = best.units;
      t.left = Math.max(0, best.left);
      t.urgent = best.left < 60;
    } else d.tracker = null;
  }

  function publish(force = false): void {
    fillViews();
    store.touch();
    store.publish(force);
  }

  /** The goal card after the tutorial chain: the most urgent order, or a nudge to the board. */
  function provide(): GoalView | null {
    if (goalOut && ctx.clock.real - goalAt < 0.1) return goalOut;
    goalAt = ctx.clock.real;
    let best: Order | null = null;
    let offer: Order | null = null;
    let wait = 1e9;
    for (const o of st.slots) {
      if (!ctx.unlocks.has(ORDER_DEFS[o.kind].unlock)) continue;
      if (o.state === 'active' && (!best || o.left < best.left)) best = o;
      if (o.state === 'offer' && (!offer || book.pay(o) > book.pay(offer))) offer = o;
      if (o.state === 'empty') wait = Math.min(wait, o.wait);
    }
    if (best) {
      goal.index = 1000 + best.id;
      goal.text = `Deliver ${fmt(best.units)} ${cropName(best.crop).toLowerCase()}`;
      goal.icon = cropIcon(best.crop);
      goal.progress = Math.min(1, best.got / best.units);
      goal.count = `${fmt(best.got)} / ${fmt(best.units)} · ⏱ ${mmss(best.left)}`;
      goal.reward = book.pay(best);
      goal.vehicle = 'combine';
      goalOut = goal;
    } else if (offer) {
      goal.index = 900;
      goal.text = 'Take an order on the Order Board';
      goal.icon = '📋';
      goal.progress = 0;
      goal.count = `${cropIcon(offer.crop)} ${fmt(offer.units)} waiting`;
      goal.reward = book.pay(offer);
      goal.vehicle = null;
      goalOut = goal;
    } else if (wait < 1e9) {
      goal.index = 901;
      goal.text = 'New orders are on the way';
      goal.icon = '📋';
      goal.progress = 0;
      goal.count = `⏱ ${mmss(wait)}`;
      goal.reward = 0;
      goal.vehicle = null;
      goalOut = goal;
    } else goalOut = null;
    ctx.hud.draft.goal = goalOut;
    ctx.hud.touch();
    return goalOut;
  }

  function hints(dt: number): void {
    if (!ctx.unlocks.has('orders:quick') || st.seen & SEEN.intro) return;
    // after the first tutorial steps, never in the middle of the opening minute
    const gi = ctx.goals.current?.index ?? 0;
    if (gi < 5 && ctx.unlocks.level < 3) return;
    introT += dt;
    if (introT < 2) return;
    st.seen |= SEEN.intro;
    ctx.hud.toast('📋', `The Order Board is open! Contracts pay up to ${ORDER_DEFS.quick.mult}× base. Tap 📋 or drive to the board.`);
    msfx.paper();
    store.touch();
  }

  function onLevel(level: number): void {
    refreshEnv();
    if (level >= unlockLevel('orders:daily') && !(st.seen & SEEN.daily)) {
      st.seen |= SEEN.daily;
      ctx.hud.toast('📅', `Daily orders: ${ORDER_DEFS.daily.mult}× base and a 🌱 Seed Crate of free seed!`);
    }
    if (level >= unlockLevel('orders:big') && !(st.seen & SEEN.big)) {
      st.seen |= SEEN.big;
      ctx.hud.toast('🏆', `Big orders: ${ORDER_DEFS.big.mult}× base and a 🎀 Gold Ribbon (+${Math.round(RIBBON.price * 100)}% on every crop)`);
    }
  }

  return {
    id: 'orders',
    order: 420,
    slice: { def: () => sanitizeOrders(undefined), sanitize: sanitizeOrders },
    init(c, s) {
      ctx = c;
      st = s;
      parkPrompt.hide('orders');
      book = new OrderBook(st);
      store = marketStore(ctx);
      msfx = new MarketSfx(ctx.sfx);
      for (const u of MARKET_UNLOCKS) if (u.id.startsWith('orders:')) ctx.unlocks.add(u);
      build();
      refreshEnv();
      // already past these levels (an older save): no catch-up toasts
      if (ctx.unlocks.level >= unlockLevel('orders:daily')) st.seen |= SEEN.daily;
      if (ctx.unlocks.level >= unlockLevel('orders:big')) st.seen |= SEEN.big;
      book.onDone = onDone;
      book.onFail = onFail;
      book.onOffer = (o) => {
        const i = st.slots.indexOf(o);
        if (i >= 0) slips.flutter(i);
        if (!store.draft.open) store.draft.fresh++;
      };
      store.actions.take = take;
      store.actions.reroll = reroll;
      store.actions.toggle = toggle;
      // Gold Ribbons lift every crop's price
      ctx.economy.addPriceMod(() => ribbonMult(st.ribbons));
      const bedX = truck.x - 0.95;
      ctx.storage.addSink({
        id: 'contract',
        x: bedX,
        z: truck.z,
        radius: TRUCK.sinkRadius,
        active: () => truck.parked && leaveT < 0 && book.anyActive(),
        room: (crop) => book.room(crop),
        accept(units, value, crop) {
          // the order the grain goes to first (closest deadline), read back after
          let o: Order | null = null;
          for (const x of st.slots) if (x.state === 'active' && x.crop === crop && x.got < x.units && (!o || x.left < o.left)) o = x;
          book.deliver(crop, units, value);
          pourIdle = 0;
          if (!o || o.units <= 0) return;
          // tally over the bed + a rising tick per 5% of the order
          const k = Math.min(1, o.got / o.units);
          if (o.id !== fillId) {
            fillId = o.id;
            fillStep = Math.floor(k * 20);
          }
          const got = Math.floor(o.got);
          if (got !== tallyGot) {
            tallyGot = got;
            ctx.fx.overlay.hold(TALLY_SLOT, truck.bed.x, 3.4, truck.bed.z, `${cropIcon(o.crop)} ${fmt(got)} / ${fmt(o.units)}`, 'gold');
          }
          const step = Math.floor(k * 20);
          if (step > fillStep) {
            fillStep = step;
            msfx.fill(k);
            truck.kick(0.25);
            ctx.fx.particles.emit('grain', truck.bed.x, truck.bed.y, truck.bed.z, 3);
          }
        },
      });
      ctx.bus.on('levelUp', (e) => onLevel(e.level));
      ctx.bus.on('bought', () => refreshEnv());
      // Seed Crates pay the seed of the next cells sown
      ctx.bus.on('cellsChanged', (e) => {
        if (e.op !== 'sow' || st.crate <= 0 || e.cells <= 0) return;
        const f = ctx.fields.byId[e.field];
        const seed = f?.crop ? CROPS[f.crop]?.seed ?? 0 : 0;
        if (seed <= 0) return;
        const n = Math.min(st.crate, e.cells);
        st.crate -= n;
        const refund = n * seed;
        ctx.economy.s.money += refund;
        crateAcc += refund;
        crateX = e.x;
        crateZ = e.z;
      });
      ctx.goals.setProvider(provide);
      publish(true);
    },
    update(dt) {
      cropsT -= dt;
      if (cropsT <= 0) {
        cropsT = 5;
        refreshEnv();
      }
      book.tick(dt, env, ctx.rng);
      hints(dt);
      if (leaveT >= 0) {
        leaveT -= dt;
        if (leaveT < 0) {
          truck.leave();
          fillId = -1;
        }
      }
      // pour tally ends a moment after the grain stops
      pourIdle += dt;
      if (pourIdle > 0.35 && ctx.fx.overlay.holding(TALLY_SLOT)) {
        ctx.fx.overlay.release(TALLY_SLOT, '', 'gold');
        tallyGot = -1;
      }
      if (crateAcc > 0) {
        crateT -= dt;
        if (crateT <= 0) {
          crateT = 0.5;
          ctx.fx.overlay.text(crateX, 2.2, crateZ, `🌱 FREE +$${fmt(crateAcc)}`, 'seed');
          crateAcc = 0;
        }
      }
      // parked on the board's pad: a "tap to open" bubble (a sheet that slid up by itself
      // would land under the thumb); driving off takes it down and closes a board it opened
      const k = ctx.garage.active().kin;
      const dPad = Math.hypot(k.x - padAt.x, k.z - padAt.z);
      if (store.draft.ordersOn && dPad < PAD_R && k.speed < 1.6) {
        padT += dt;
        if (padT > 0.35 && !store.draft.open) {
          ctx.fx.anchors.set('park', padAt.x, 3.2, padAt.z);
          parkPrompt.show({
            id: 'orders',
            icon: '📋',
            text: 'Order Board',
            open: () => {
              autoOpen = true;
              toggle(true);
            },
          });
        }
      } else padT = 0;
      if (store.draft.open || dPad > PAD_R + 1) parkPrompt.hide('orders');
      if (autoOpen && dPad > PAD_R + 3) toggle(false);
    },
    late(dt) {
      const t = ctx.clock.time;
      // the heap shows the active order filling at the truck
      let best: Order | null = null;
      for (const o of st.slots) if (o.state === 'active' && o.got > 0 && (!best || o.got / o.units > best.got / best.units)) best = o;
      if (best && truck.parked) truck.setFill(best.got / best.units, best.crop, CROPS[best.crop]?.ripe ?? PAL.bead);
      else if (leaveT < 0 && truck.parked) truck.setFill(0, '', PAL.bead);
      truck.update(dt, t);
      for (let i = 0; i < 3; i++) {
        const o = st.slots[i];
        visible[i] = o.state === 'offer' ? 1 : o.state === 'active' ? 2 : 0;
      }
      slips.update(dt, t, visible);
      // one bobbing marker: the truck when the tank holds what an order wants, else a new board
      const d = store.draft;
      const del = d.deliverable && truck.parked;
      if (del && !(st.seen & SEEN.deliver)) {
        st.seen |= SEEN.deliver;
        ctx.hud.toast('🚚', 'Your tank holds grain for an order: unload it at the contract truck!');
      }
      const showBoard = !del && d.ordersOn && (d.discover || (d.fresh > 0 && !d.open && !book.anyActive()));
      marker.visible = del || showBoard;
      if (del) marker.position.set(truck.bed.x, 4.4 + Math.sin(t * 4) * 0.3, truck.bed.z);
      else if (showBoard) marker.position.set(board.position.x, 4.6 + Math.sin(t * 4) * 0.3, board.position.z);
      marker.rotation.y = t * 2;
      ctx.fx.anchors.set('mk:board', board.position.x, 4.1, board.position.z);
      ctx.fx.anchors.set('mk:truck', truck.bed.x, 3.3, truck.bed.z);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish();
      }
    },
    offline() {
      // contracts wait while the farm sleeps: their clocks only run in play
      return null;
    },
    save: () => st,
  };
}
