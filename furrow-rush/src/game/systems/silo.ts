// Grain Silo (order 420, plot `silo`, L7): a store sink beside the yard with
// capacity 2,000 x 2^L and a taller bin per level. The combine pours in at its
// intake grate, the truck tips in. Its stock sells (at Sell Pit prices, with all
// sale mods) only while the price is at or above base, so with a Market it holds
// grain through a slump; with no price below base it simply sells at once.
// Stock is kept at its market-neutral value (Tank.neutral, booked at harvest), so
// only the market moves between storing and selling.
import * as THREE from 'three';
import { haulAudio, type HaulAudio } from '../audio/haulSfx';
import { CROPS } from '../config/crops';
import { HAUL_SITES, HAUL_UNLOCK, SILO, siloCap, siloCost, siloGate } from '../config/haul';
import type { GameCtx, PadHandle, Sink } from '../ctx';
import { Beacon, Spring } from '../fx/haulFx';
import { MAT, occlFade } from '../render/materials';
import type { OfflineReport, System } from '../registry';
import type { CropId } from '../state';
import { haulHud } from '../ui/haulStore';
import { easeOutBack, fmt, money } from '../util';
import { merge } from '../vehicles/meshes/parts';
import { roofTop, sightGeo, siloColliders, siloGeo, siloSiteGeos } from '../world/siloMesh';
import { siloDef, siloRate, siloSanitize, siloSellable, siloStore, siloTake, siloTotal, type SiloSlice, type Take } from './haulCore';

const S = HAUL_SITES.silo;

export function siloSystem(): System<SiloSlice> {
  let ctx: GameCtx;
  let st: SiloSlice;
  let audio: HaulAudio;
  let bin: THREE.Group;
  let binMesh: THREE.Mesh;
  let site: THREE.Mesh;
  let sight: THREE.Mesh;
  let sightH = 1;
  let beacon: Beacon;
  let colliders = false;
  let grow = 1;
  const fillS = new Spring();
  const binMat = occlFade(2.5);
  const take: Take = { units: 0, money: 0, empty: true };
  const sold = { money: 0, units: 0, crop: null as CropId | null, x: S.bin.x, z: S.bin.z, done: false, src: 'silo' };
  const pos = new THREE.Vector3();
  let total = 0;
  let intakeT = 0;
  let intakeAcc = 0;
  let intakeFloatT = 0;
  let wasFull = false;
  let saleAcc = 0;
  let saleUnits = 0;
  let saleFloatT = 0;
  let runMoney = 0;
  let state: 'sell' | 'hold' | 'empty' | 'full' = 'empty';
  let hintT = -1;
  let hudT = 0;
  let pad: PadHandle;
  /** The market factor (demand x hot crop) the stock sells at now. */
  const ratioOf = (crop: CropId) => ctx.economy.marketMult(crop);
  /** Offline: the steady market factor (no hot crop over hours). */
  const steadyOf = (crop: CropId) => ctx.economy.marketMult(crop, true);
  let runCrop: CropId | null = null;
  const cap = () => siloCap(st.level);
  const unlocked = () => ctx.unlocks.level >= HAUL_UNLOCK.silo;

  function build(): void {
    site = new THREE.Mesh(merge(siloSiteGeos()), MAT.occl);
    site.receiveShadow = true;
    site.castShadow = true;
    site.matrixAutoUpdate = false;
    ctx.scene.add(site);
    bin = new THREE.Group();
    bin.position.set(S.bin.x, 0, S.bin.z);
    ctx.scene.add(bin);
    // the bin turns see-through while you park at its pad (it stands beside the camera line)
    binMesh = new THREE.Mesh(siloGeo(st.level), binMat.mat);
    binMesh.castShadow = true;
    binMesh.receiveShadow = true;
    bin.add(binMesh);
    const sg = sightGeo(st.level);
    sight = new THREE.Mesh(sg.geo, MAT.std);
    bin.add(sight);
    placeSight();
    beacon = new Beacon(ctx.scene);
    show();
  }

  function placeSight(): void {
    const sg = sightGeo(st.level);
    sg.geo.dispose();
    sight.position.set(sg.x, sg.y, sg.z);
    sight.rotation.y = sg.rot;
    sightH = sg.h;
  }

  function show(): void {
    site.visible = st.built;
    bin.visible = st.built;
    if (st.built && !colliders) {
      colliders = true;
      siloColliders(ctx.world.colliders);
    }
  }

  function rebuildBin(): void {
    binMesh.geometry.dispose();
    binMesh.geometry = siloGeo(st.level);
    placeSight();
  }

  function onBuy(): void {
    if (!st.built) {
      st.built = true;
      st.level = 0;
      st.hinted = true;
      pad.icon = '🌾';
      show();
      rebuildBin();
      grow = 0;
      ctx.sfx.jackpot();
      ctx.fx.juice.shake(0.3);
      ctx.fx.juice.haptic([40, 30, 80]);
      ctx.fx.particles.emit('dust', S.bin.x, 0.5, S.bin.z, 24);
      ctx.fx.particles.emit('confetti', S.bin.x, 6, S.bin.z, 50);
      ctx.fx.waves.spawn(S.bin.x, S.bin.z, 10, 1, 0xffd23f, 2);
      ctx.cam.pullBack(8, 1.4, S.bin.x - 2, S.bin.z - 2);
      ctx.hud.banner('GRAIN SILO!', `Unload here • ${fmt(cap())} units • sells while the price is good`, 'buy');
      ctx.bus.emit('bought', { kind: 'silo', id: 'silo', price: SILO.buildPrice });
    } else {
      const before = cap();
      st.level = Math.min(SILO.max, st.level + 1);
      rebuildBin();
      grow = 0.55;
      ctx.sfx.upgrade();
      ctx.fx.juice.shake(0.2);
      ctx.fx.particles.emit('confetti', S.bin.x, roofTop(st.level), S.bin.z, 30);
      ctx.fx.waves.spawn(S.bin.x, S.bin.z, 9, 0.9, 0xffd23f, 3);
      ctx.cam.peek(S.bin.x, S.bin.z, 26, 0.9);
      ctx.hud.stamp(`SILO ${fmt(before)} → ${fmt(cap())}!${st.level >= SILO.max ? ' MAX' : ''}`, 'upgrade');
      ctx.bus.emit('upgraded', { track: 'silo', level: st.level, max: st.level >= SILO.max });
    }
    wasFull = false;
    ctx.saveNow();
  }

  function makeSink(): Sink {
    return {
      id: 'silo',
      x: S.grate.x,
      z: S.grate.z,
      radius: SILO.intakeRadius,
      active: () => st.built && total < cap() - 0.01,
      accept(units, value, crop, _veh, _done, neutral) {
        if (!crop) return;
        siloStore(st, units, neutral ?? value / Math.max(0.05, ratioOf(crop)), crop);
        total += units;
        intakeT = 0.35;
        intakeAcc += units;
        fillS.v += 0.6;
        if (!wasFull && total >= cap() - 0.01) {
          wasFull = true;
          ctx.hud.stamp('SILO FULL', 'full');
          ctx.sfx.horn();
          ctx.fx.juice.shake(0.2);
        }
      },
    };
  }

  /** Sell what the price allows; returns true while selling. */
  function sell(dt: number): boolean {
    if (!st.built || total <= 0.01) return false;
    const crop = siloSellable(st, ratioOf, runCrop);
    runCrop = crop;
    if (!crop) return false;
    siloTake(st, crop, siloRate(st.level) * dt, ratioOf(crop), take);
    if (take.units <= 0) return false;
    total = Math.max(0, total - take.units);
    const m = ctx.economy.saleValue(take.money, crop);
    ctx.economy.earn(m, 'sale');
    ctx.economy.s.sold[crop] = (ctx.economy.s.sold[crop] ?? 0) + take.units;
    st.soldUnits += take.units;
    st.soldMoney += m;
    saleAcc += m;
    saleUnits += take.units;
    runMoney += m;
    sold.money = m;
    sold.units = take.units;
    sold.crop = crop;
    sold.done = take.empty && total <= 0.01;
    ctx.bus.emit('sold', sold);
    if (sold.done) {
      // the last of the stock: a proper sale burst at the roof
      const top = roofTop(st.level);
      const big = runMoney >= 1000;
      ctx.fx.overlay.text(S.bin.x, top + 1.5, S.bin.z, `SILO SOLD ${money(runMoney)}`, big ? 'big' : 'gold');
      if (big) ctx.sfx.jackpot();
      ctx.fx.particles.emit('confetti', S.bin.x, top, S.bin.z, big ? 30 : 12);
      if (nearCam(30)) ctx.fx.coins.toCounter(pos.set(S.bin.x, top, S.bin.z), ctx.camera, big ? 8 : 4, ctx.clock.real);
      runMoney = 0;
    }
    return true;
  }

  function nearCam(r: number): boolean {
    const v = ctx.garage.active().kin;
    return Math.hypot(v.x - S.bin.x, v.z - S.bin.z) < r;
  }

  function juice(dt: number, selling: boolean): void {
    const top = roofTop(st.level);
    // intake: the bucket leg rattles and grain arcs from the leg head into the roof
    if (intakeT > 0) {
      intakeT -= dt;
      audio.rattle();
      const lh = top + 1.6 + 0.2;
      ctx.fx.grain.pour(dt, S.leg.x, lh, S.leg.z, S.bin.x, S.bin.z, 60);
    }
    intakeFloatT -= dt;
    if (intakeAcc >= 1 && (intakeFloatT <= 0 || intakeT <= 0)) {
      intakeFloatT = 0.5;
      ctx.fx.overlay.text(S.grate.x, 2.4, S.grate.z, `+${fmt(intakeAcc)} STORED`, 'info');
      intakeAcc = 0;
    }
    // selling: coins hop off the roof about once a second
    saleFloatT -= dt;
    if (selling && saleFloatT <= 0 && saleAcc > 0) {
      saleFloatT = 1;
      ctx.fx.overlay.text(S.bin.x, top + 1, S.bin.z, `+${money(saleAcc)}`, 'cash');
      ctx.fx.particles.emit('sparkle', S.bin.x, top, S.bin.z, 6);
      if (nearCam(35)) {
        ctx.fx.coins.toCounter(pos.set(S.bin.x, top, S.bin.z), ctx.camera, Math.max(1, Math.min(4, Math.round(saleUnits / 150))), ctx.clock.real);
        ctx.sfx.coin();
      }
      saleAcc = 0;
      saleUnits = 0;
    }
  }

  function updateView(dt: number): void {
    if (!st.built) return;
    if (grow < 1) {
      grow = Math.min(1, grow + dt / 0.9);
      const e = Math.max(0.02, easeOutBack(grow));
      bin.scale.set(1, e, 1);
    }
    // fade the bin while the driven machine is at the pad or the grate
    const v = ctx.garage.active().kin;
    const dn = Math.min(Math.hypot(v.x - S.pad.x, v.z - S.pad.z), Math.hypot(v.x - S.grate.x, v.z - S.grate.z));
    const want = dn < 9 ? 1 : dn < 14 ? (14 - dn) / 5 : 0;
    binMat.fade.value += (want - binMat.fade.value) * Math.min(1, dt * 4);
    const f = fillS.step(Math.min(1, total / cap()), 70, 10, dt);
    sight.scale.y = Math.max(0.01, f * sightH);
    sight.visible = f > 0.005;
    ctx.fx.anchors.set('haul:silo', S.bin.x, roofTop(st.level) + 2.4, S.bin.z);
  }

  function publish(selling: boolean): void {
    const d = haulHud.draft;
    total = siloTotal(st);
    state = total >= cap() - 0.01 ? 'full' : selling ? 'sell' : total > 0.01 ? 'hold' : 'empty';
    d.siloBuilt = st.built;
    d.siloLevel = st.level;
    d.siloUnits = total;
    d.siloCap = cap();
    d.siloState = state;
    let best = 0;
    d.siloIcon = '🌾';
    for (const k in st.stock) {
      if (st.stock[k].u > best) {
        best = st.stock[k].u;
        d.siloIcon = CROPS[k]?.icon ?? '🌾';
      }
    }
    const v = ctx.garage.active().kin;
    d.siloNear = Math.hypot(v.x - S.grate.x, v.z - S.grate.z) < 12;
    haulHud.touch();
  }

  let selling = false;

  return {
    id: 'silo',
    order: 420,
    slice: { def: siloDef, sanitize: siloSanitize },
    init(c, s) {
      ctx = c;
      st = s;
      audio = haulAudio(ctx.sfx);
      total = siloTotal(st);
      wasFull = total >= cap() - 0.01;
      ctx.unlocks.add({ level: HAUL_UNLOCK.silo, id: 'haul:silo', label: 'Grain Silo' });
      for (let l = 1; l <= SILO.max; l++) {
        if (siloGate(l) > HAUL_UNLOCK.silo) ctx.unlocks.add({ level: siloGate(l), id: `haul:silo${l}`, label: `Silo Lv${l + 1}: ${fmt(siloCap(l))} grain 🌾` });
      }
      build();
      ctx.storage.addSink(makeSink());
      pad = ctx.pads.add({
        id: 'haul:silo',
        x: S.pad.x,
        z: S.pad.z,
        icon: st.built ? '🌾' : '🏗️',
        title: () => (!st.built || st.level >= SILO.max ? 'Grain Silo' : `Silo Lv${st.level + 2}`),
        price: () => (!st.built ? SILO.buildPrice : st.level >= SILO.max ? null : siloCost(st.level)),
        locked: () => (!unlocked() ? `L${HAUL_UNLOCK.silo}` : st.built && st.level < SILO.max && ctx.unlocks.level < siloGate(st.level + 1) ? `L${siloGate(st.level + 1)}` : null),
        visible: () => ctx.unlocks.level >= HAUL_UNLOCK.silo - HAUL_UNLOCK.teaser,
        onBuy,
      });
      ctx.bus.on('levelUp', (e) => {
        if (e.level >= HAUL_UNLOCK.silo && !st.built && !st.hinted) hintT = 9;
      });
      if (unlocked() && !st.built && !st.hinted) hintT = 11;
    },
    update(dt) {
      selling = sell(dt);
      if (hintT > 0) {
        hintT -= dt;
        if (hintT <= 0 && !st.built) {
          st.hinted = true;
          ctx.cam.peek(S.bin.x, S.bin.z, 26, 1.6);
          ctx.hud.toast('🌾', 'NEW: build a Grain Silo east of the yard: unload close to the fields, it sells by itself.');
        }
      }
    },
    late(dt) {
      updateView(dt);
      juice(dt, selling);
      beacon.update(dt, unlocked() && !st.built, S.pad.x, S.pad.z, ctx.clock.time);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish(selling);
      }
    },
    offline(seconds) {
      // the silo keeps selling while you are away (at steady market prices, only when at or above base)
      if (!st.built || seconds <= 0) return null;
      let units = 0;
      let m = 0;
      let budget = siloRate(st.level) * seconds;
      for (let guard = 0; guard < 16 && budget > 0.01; guard++) {
        const crop = siloSellable(st, steadyOf);
        if (!crop) break;
        siloTake(st, crop, budget, steadyOf(crop), take);
        if (take.units <= 0) break;
        budget -= take.units;
        units += take.units;
        const v = ctx.economy.saleValue(take.money, crop);
        m += v;
        ctx.economy.s.sold[crop] = (ctx.economy.s.sold[crop] ?? 0) + take.units;
      }
      total = siloTotal(st);
      if (units < 1) return null;
      ctx.economy.earn(m, 'sale');
      st.soldUnits += units;
      st.soldMoney += m;
      const r: OfflineReport = { lines: [{ icon: '🌾', text: `Your silo sold ${fmt(units)} units: +$${fmt(m)}` }], coins: Math.round(m), xp: 0 };
      return r;
    },
    save: () => {
      const stock: SiloSlice['stock'] = {};
      for (const k in st.stock) stock[k] = { u: Math.round(st.stock[k].u * 100) / 100, v: Math.round(st.stock[k].v * 100) / 100 };
      return { ...st, stock };
    },
  };
}
