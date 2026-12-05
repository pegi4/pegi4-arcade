// Rail Depot (order 430, plot `railDepot`, L12): a sell point near F7 and F8.
// Grain poured into its hopper sells at once (Sell Pit prices + sale mods) and is
// loaded onto the freight train at the platform; a full train pays a freight
// bonus, whistles and rolls out west, and an empty one rolls back in.
import * as THREE from 'three';
import { haulAudio, type HaulAudio } from '../audio/haulSfx';
import { DEPOT, HAUL_SITES, HAUL_UNLOCK } from '../config/haul';
import type { GameCtx } from '../ctx';
import { Beacon, Spring } from '../fx/haulFx';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import type { CropId } from '../state';
import { haulHud } from '../ui/haulStore';
import { easeInOut, money } from '../util';
import { merge } from '../vehicles/meshes/parts';
import { depotGeos, spoutX, trainGeo, trainLoadGeo } from '../world/depotMesh';
import { depotDef, depotLoad, depotSanitize, type DepotSlice } from './haulCore';

const D = HAUL_SITES.depot;
/** How far west the train rolls to leave the scene. */
const AWAY = D.stopX - D.railX0 + 8;

export function depotSystem(): System<DepotSlice> {
  let ctx: GameCtx;
  let st: DepotSlice;
  let audio: HaulAudio;
  let site: THREE.Mesh;
  let train: THREE.Group;
  let load: THREE.Mesh;
  let beacon: Beacon;
  let siteShown = false;
  /** 'here' | 'leaving' | 'away' | 'arriving' and its timer. */
  let phase: 'here' | 'leaving' | 'away' | 'arriving' = 'here';
  let phaseT = 0;
  /** Heap height of the departing train (frozen full). */
  let departFill = 0;
  const heap = new Spring();
  const pos = new THREE.Vector3();
  const sold = { money: 0, units: 0, crop: null as CropId | null, x: D.grate.x, z: D.grate.z, done: false, src: 'depot' };
  let saleMoney = 0;
  let coinAcc = 0;
  let spoutT = 0;
  let chuffT = 0;
  let hintT = -1;
  let hudT = 0;
  let pendingBonus = 0;
  const unlocked = () => ctx.unlocks.level >= HAUL_UNLOCK.depot;
  const teaser = () => ctx.unlocks.level >= HAUL_UNLOCK.depot - HAUL_UNLOCK.teaser;

  function build(): void {
    train = new THREE.Group();
    const body = new THREE.Mesh(trainGeo(), MAT.std);
    body.castShadow = true;
    train.add(body);
    load = new THREE.Mesh(trainLoadGeo(), MAT.std);
    load.position.y = 1.5;
    load.scale.y = 0.01;
    train.add(load);
    train.position.set(D.stopX, 0, D.railZ);
    train.visible = false;
    ctx.scene.add(train);
    beacon = new Beacon(ctx.scene);
  }

  /** Track, hut and hopper appear (with their colliders) from the teaser level on. */
  function showSite(): void {
    if (siteShown || !(teaser() || st.built)) return;
    siteShown = true;
    site = new THREE.Mesh(merge(depotGeos(ctx.world.colliders)), MAT.occl);
    site.castShadow = true;
    site.receiveShadow = true;
    site.matrixAutoUpdate = false;
    ctx.scene.add(site);
  }

  function setPhase(p: typeof phase): void {
    phase = p;
    phaseT = 0;
  }

  function onBuy(): void {
    st.built = true;
    st.hinted = true;
    ctx.sfx.jackpot();
    ctx.fx.juice.shake(0.3);
    ctx.fx.juice.haptic([40, 30, 80]);
    ctx.fx.particles.emit('confetti', D.grate.x, 4, D.grate.z, 50);
    ctx.fx.waves.spawn(D.grate.x, D.grate.z, 10, 1, 0xffd23f, 2);
    ctx.cam.pullBack(10, 2.2, spoutX(), D.railZ);
    ctx.hud.banner('RAIL DEPOT!', 'Sell right by the far fields • full trains pay a bonus', 'buy');
    ctx.bus.emit('bought', { kind: 'depot', id: 'depot', price: DEPOT.buildPrice });
    // the first train rolls in to meet you
    setPhase('arriving');
    audio.whistle(true);
    ctx.saveNow();
  }

  function accept(units: number, value: number, crop: CropId | null, _veh: string, done: boolean): void {
    const m = ctx.economy.saleValue(value, crop);
    ctx.economy.earn(m, 'sale');
    if (crop) ctx.economy.s.sold[crop] = (ctx.economy.s.sold[crop] ?? 0) + units;
    saleMoney += m;
    spoutT = 0.4;
    pendingBonus += depotLoad(st, units, m);
    coinAcc += units / 10;
    if (coinAcc >= 1) {
      const n = Math.min(4, Math.floor(coinAcc));
      coinAcc -= n;
      ctx.fx.coins.toCounter(pos.set(D.grate.x, 0.6, D.grate.z), ctx.camera, n, ctx.clock.real);
    }
    sold.money = m;
    sold.units = units;
    sold.crop = crop;
    sold.done = done;
    if (done) {
      const big = saleMoney >= 1000;
      ctx.fx.overlay.text(D.grate.x, 3.2, D.grate.z, `+${money(saleMoney)}`, big ? 'big' : 'gold');
      if (big) ctx.sfx.jackpot();
      else ctx.sfx.coin();
      ctx.fx.juice.shake(big ? 0.35 : Math.min(0.3, 0.1 + saleMoney / 4000));
      ctx.fx.particles.emit('confetti', D.grate.x, 1, D.grate.z, big ? 30 : 12);
      ctx.fx.particles.emit('sparkle', D.grate.x, 1, D.grate.z, 16);
      ctx.fx.coins.toCounter(pos.set(D.grate.x, 1, D.grate.z), ctx.camera, big ? 10 : 6, ctx.clock.real);
      ctx.fx.waves.spawn(D.grate.x, D.grate.z, 6, 0.7, 0xffd23f, 1.5);
      saleMoney = 0;
      coinAcc = 0;
    }
    ctx.bus.emit('sold', sold);
  }

  /** A full train: the freight bonus, then it leaves. */
  function trainFull(bonus: number): void {
    ctx.economy.earn(bonus, 'bonus');
    ctx.bus.emit('feat', { kind: 'train', n: 1 });
    // a train already on the move just pays; the one at the platform rolls out
    if (phase === 'here') {
      departFill = 1;
      setPhase('leaving');
    }
    audio.whistle(true);
    ctx.hud.banner('FREIGHT TRAIN FULL!', `+${money(bonus)} freight bonus • train #${st.trains}`, 'goal');
    ctx.fx.juice.shake(0.3);
    ctx.fx.juice.haptic([40, 30, 40, 30, 80]);
    const tx = spoutX();
    ctx.fx.particles.emit('confetti', tx, 4, D.railZ, 40);
    ctx.fx.overlay.text(tx, 5, D.railZ, `+${money(bonus)} BONUS`, 'big', 0.3);
    ctx.fx.coins.toCounter(pos.set(tx, 3, D.railZ), ctx.camera, 12, ctx.clock.real);
    ctx.sfx.jackpot();
  }

  function trainX(): number {
    const t = phaseT;
    if (phase === 'leaving') {
      const k = Math.min(1, t / DEPOT.departSecs);
      return D.stopX - AWAY * k * k;
    }
    if (phase === 'arriving') {
      const k = Math.min(1, t / DEPOT.arriveSecs);
      return D.stopX - AWAY * (1 - easeInOut(k)) ** 1.5;
    }
    return phase === 'away' ? D.stopX - AWAY : D.stopX;
  }

  function updateTrain(dt: number): void {
    phaseT += dt;
    if (phase === 'leaving' && phaseT >= DEPOT.departSecs) setPhase('away');
    else if (phase === 'away' && phaseT >= DEPOT.awaySecs) {
      setPhase('arriving');
      audio.whistle(false);
    } else if (phase === 'arriving' && phaseT >= DEPOT.arriveSecs) {
      setPhase('here');
      audio.chuff(0.6);
      ctx.fx.particles.emit('exhaust', D.stopX - 3.2, 3.6, D.railZ, 4);
    }
    const x = trainX();
    const moving = phase === 'leaving' || phase === 'arriving';
    train.visible = st.built && phase !== 'away';
    train.position.x = x;
    // chuffs and stack puffs while it rolls
    if (moving) {
      chuffT -= dt;
      if (chuffT <= 0) {
        chuffT = phase === 'leaving' ? Math.max(0.18, 0.6 - phaseT * 0.08) : 0.25 + phaseT * 0.06;
        audio.chuff(Math.max(0.2, 1 - Math.abs(x - D.stopX) / AWAY));
        ctx.fx.particles.emit('exhaust', x - 3.2, 3.6, D.railZ, 2);
      }
    }
    const fill = phase === 'leaving' ? departFill : phase === 'here' ? Math.min(1, st.train / DEPOT.trainUnits) : 0;
    const h = heap.step(fill, 60, 9, dt);
    load.scale.y = Math.max(0.01, h);
    load.visible = h > 0.012;
    // grain streams from the loading spout into the middle wagon while selling
    if (spoutT > 0) {
      spoutT -= dt;
      if (phase === 'here') ctx.fx.grain.pour(dt, spoutX(), 4.5, D.railZ, spoutX(), D.railZ, 90);
    }
  }

  function publish(): void {
    const d = haulHud.draft;
    d.depotBuilt = st.built;
    d.train = st.train;
    d.trainCap = DEPOT.trainUnits;
    d.trainState = phase;
    d.trains = st.trains;
    const v = ctx.garage.active().kin;
    d.depotNear = Math.hypot(v.x - D.grate.x, v.z - D.grate.z) < 14;
    haulHud.touch();
  }

  return {
    id: 'depot',
    order: 430,
    slice: { def: depotDef, sanitize: depotSanitize },
    init(c, s) {
      ctx = c;
      st = s;
      audio = haulAudio(ctx.sfx);
      ctx.unlocks.add({ level: HAUL_UNLOCK.depot, id: 'haul:depot', label: 'Rail Depot 🚂' });
      build();
      showSite();
      ctx.storage.addSink({ id: 'depot', x: D.grate.x, z: D.grate.z, radius: DEPOT.intakeRadius, active: () => st.built, accept });
      ctx.pads.add({
        id: 'haul:depot',
        x: D.pad.x,
        z: D.pad.z,
        icon: '🚂',
        title: () => 'Rail Depot',
        price: () => (st.built ? null : DEPOT.buildPrice),
        locked: () => (unlocked() ? null : `L${HAUL_UNLOCK.depot}`),
        visible: () => !st.built && teaser(),
        onBuy,
      });
      ctx.bus.on('levelUp', (e) => {
        showSite();
        if (e.level >= HAUL_UNLOCK.depot && !st.built && !st.hinted) hintT = 3.5;
      });
      if (unlocked() && !st.built && !st.hinted) hintT = 6;
    },
    update(dt) {
      // init order safety: the site also appears on the first frame after a load
      if (!siteShown) showSite();
      if (pendingBonus > 0) {
        const b = pendingBonus;
        pendingBonus = 0;
        trainFull(b);
      }
      if (st.built) updateTrain(dt);
      if (hintT > 0) {
        hintT -= dt;
        if (hintT <= 0 && !st.built) {
          st.hinted = true;
          ctx.cam.peek(D.grate.x, D.grate.z, 30, 1.8);
          ctx.hud.toast('🚂', 'NEW: a Rail Depot site near Big Sky: sell grain right by the far fields!');
        }
      }
    },
    late(dt) {
      if (st.built && phase === 'here') ctx.fx.anchors.set('haul:depot', spoutX(), 8.6, D.railZ);
      else if (st.built) ctx.fx.anchors.set('haul:depot', D.grate.x, 4, D.grate.z);
      beacon.update(dt, unlocked() && !st.built, D.pad.x, D.pad.z, ctx.clock.time);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish();
      }
    },
    save: () => ({ ...st, train: Math.round(st.train * 100) / 100, trainMoney: Math.round(st.trainMoney * 100) / 100 }),
  };
}
