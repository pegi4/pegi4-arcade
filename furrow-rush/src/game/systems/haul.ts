// Haul system (order 360): the lavender Hauler truck (L7) towing the tipper trailer
// with a little lateral drift. It is a 3rd dock chip and a drivable machine; the
// combine unloads into its trailer from 3.5 m (a storage sink that rides along),
// and the truck tips its load into any sell/store sink (Sell Pit, Silo, Rail
// Depot, a contract truck) by stopping beside it. Tipper upgrades add boards.
import * as THREE from 'three';
import { haulAudio, type HaulAudio } from '../audio/haulSfx';
import { CROPS } from '../config/crops';
import { UNLOAD } from '../config/economy';
import { HAUL_PAL, HAUL_SITES, HAUL_UNLOCK, TIPPER, TRAILER, TRUCK, tipperCost, trailerCap } from '../config/haul';
import { ASSIST, COLLIDE, COMBINE, MOVE, TRACTOR, engineMult } from '../config/vehicles';
import { newWorker, type GameCtx, type Sink, type VehicleRec } from '../ctx';
import { Beacon, Spring, zoneRingGeo } from '../fx/haulFx';
import type { System } from '../registry';
import type { CropId } from '../state';
import type { DockChip } from '../ui/hudStore';
import { haulHud } from '../ui/haulStore';
import { clamp, damp, easeOutBack, fmt, hash3 } from '../util';
import { kinParams, newKin, stepKin, type KinParams, type KinState } from '../vehicles/kinematics';
import { buildTrailer, type TrailerRig } from '../vehicles/meshes/trailer';
import { buildTruck, loadScaleMax, trailerExtGeo, type TruckRig } from '../vehicles/meshes/truck';
import { merge } from '../vehicles/meshes/parts';
import { garageGeos } from '../world/siloMesh';
import { MAT } from '../render/materials';
import { alignDrift, newDrift, stepDrift } from '../vehicles/trailerDrift';
import { blockedSpeed, newJam, shoveParked, type Body, type Jam } from '../vehicles/bump';
import { Wheels, type WheelSlot } from '../vehicles/wheels';
import type { Hit } from '../world/colliders';
import { MAP } from '../world/layout';
import { HINT, addLoad, haulDef, haulSanitize, loadRoom, takeLoad, taken, type HaulSlice } from './haulCore';

const G = HAUL_SITES.garage;
const ID = 'truck';

export function haulSystem(): System<HaulSlice> {
  let ctx: GameCtx;
  let st: HaulSlice;
  let audio: HaulAudio;
  let rec: VehicleRec | null = null;
  let kin: KinState;
  const params: KinParams = kinParams(TRUCK.move, TRUCK.move.roadSpeed);
  const trailer = newDrift();
  let cap = trailerCap(0);
  let rig: TruckRig;
  let tr: TrailerRig;
  let ext: THREE.Mesh | null = null;
  let wheels: Wheels;
  const wFront: WheelSlot[] = [];
  const wRear: WheelSlot[] = [];
  const wTrailer: WheelSlot[] = [];
  let zone: THREE.Mesh;
  let zoneMat: THREE.MeshBasicMaterial;
  let zoneA = 0;
  let beacon: Beacon;
  let sink: Sink;
  const hit: Hit = { x: 0, z: 0, nx: 0, nz: 0, depth: 0 };
  const near = { x: 0, z: 0 };
  const tmp = new THREE.Vector3();
  const pitch = new Spring();
  const roll = new Spring();
  const heap = new Spring();
  const bedS = new Spring();
  // tipping
  let tip = 0;
  let tipWant = false;
  let pouring = false;
  let pourUnits = 0;
  let pourValue = 0;
  let pourSink = '';
  let pourCrop: CropId | null = null;
  // receiving from the combine
  let recvT = 0;
  let recvAcc = 0;
  let recvFloatT = 0;
  let full = false;
  // juice timers
  let spinF = 0;
  let spinR = 0;
  let spinT = 0;
  let puffT = 0;
  let lastThrottle = 0;
  let dustT = 0;
  let thonkT = 0;
  /** Last hitch point, to catch a teleport (respawn, unstuck) and re-hitch straight. */
  let lastHx = NaN;
  let lastHz = NaN;
  let maxSince = 0;
  let hudT = 0;
  let popT = 0;
  let unlockHintT = -1;
  let wasActive = false;
  const chip: DockChip = { id: ID, icon: 'svg:truck', name: 'Truck', badge: 'IDLE', badgeKind: 'idle', active: false, pulse: false };
  const unloaded = { vehicle: ID, sink: '', units: 0, value: 0, crop: null as CropId | null };

  const unlocked = () => ctx.unlocks.level >= HAUL_UNLOCK.truck;
  const isActive = () => st.owned && ctx.garage.activeId === ID;
  const fwdX = () => Math.sin(kin.heading);
  const fwdZ = () => Math.cos(kin.heading);

  function makeRec(): VehicleRec {
    return { id: ID, name: 'Truck', icon: 'svg:truck', kin, camDist: TRUCK.camDist, tool: null, worker: newWorker(ID), fieldId: null, harvests: false, ops: [], root: rig.root };
  }

  function build(): void {
    const lot = new THREE.Mesh(merge(garageGeos(ctx.world.colliders)), MAT.occl);
    lot.castShadow = true;
    lot.receiveShadow = true;
    lot.matrixAutoUpdate = false;
    ctx.scene.add(lot);
    rig = buildTruck();
    ctx.scene.add(rig.root);
    tr = buildTrailer(TRAILER.drawbar, HAUL_PAL.truck);
    tr.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    ctx.scene.add(tr.root);
    wheels = new Wheels(ctx.scene, 10);
    const r = rig.root;
    for (const sx of [-1, 1]) wFront.push(wheels.add(r, sx * 0.98, TRUCK.frontWheelR, TRUCK.frontAxle, TRUCK.frontWheelR, 0.42));
    for (const sz of [-TRUCK.tandem, TRUCK.tandem]) for (const sx of [-1, 1]) wRear.push(wheels.add(r, sx * 0.92, TRUCK.rearWheelR, sz, TRUCK.rearWheelR, 0.62));
    for (const sz of [-TRAILER.axleSpread, TRAILER.axleSpread]) for (const sx of [-1, 1]) wTrailer.push(wheels.add(tr.root, sx * 1.0, TRAILER.wheelR, sz, TRAILER.wheelR, 0.45));
    zoneMat = new THREE.MeshBasicMaterial({ color: HAUL_PAL.zone, transparent: true, opacity: 0, depthWrite: false });
    zone = new THREE.Mesh(zoneRingGeo(), zoneMat);
    zone.visible = false;
    zone.renderOrder = 4;
    ctx.scene.add(zone);
    beacon = new Beacon(ctx.scene);
    setTipper(st.tipper, false);
  }

  function setTipper(level: number, animate: boolean): void {
    cap = trailerCap(level);
    if (ext) {
      tr.bed.remove(ext);
      ext.geometry.dispose();
      ext = null;
    }
    const g = trailerExtGeo(level);
    if (g) {
      ext = new THREE.Mesh(g, MAT.std);
      ext.castShadow = true;
      tr.bed.add(ext);
      if (animate) {
        ext.scale.set(1, 0.01, 1);
        popT = 0;
      }
    }
    rig.stripe.visible = level >= TIPPER.max;
    full = st.units >= cap - 0.01;
  }

  // ---- pads -------------------------------------------------------------

  function buy(): void {
    st.owned = true;
    st.hints |= HINT.unlock | HINT.bought;
    if (!rec) {
      rec = makeRec();
      ctx.garage.registerVehicle(rec);
    }
    ctx.sfx.jackpot();
    audio.horn();
    ctx.fx.juice.shake(0.3);
    ctx.fx.juice.haptic([40, 30, 80]);
    ctx.fx.particles.emit('confetti', kin.x, 3, kin.z, 50);
    ctx.fx.waves.spawn(kin.x, kin.z, 9, 0.9, 0xb3a5e0, 1.5);
    ctx.fx.particles.emit('exhaust', kin.x - 1, 4, kin.z + 1.3, 6);
    ctx.cam.peek(kin.x, kin.z, TRUCK.camDist * 0.75, 1.1);
    ctx.hud.banner('HAULER TRUCK!', 'Tap the truck in the dock to drive it', 'buy');
    ctx.hud.toast('🚚', 'Park it by a field: the combine unloads into the trailer.');
    ctx.bus.emit('bought', { kind: 'truck', id: ID, price: TRUCK.price });
    ctx.saveNow();
  }

  function upgradeTipper(): void {
    const l = Math.min(TIPPER.max, st.tipper + 1);
    const before = cap;
    st.tipper = l;
    setTipper(l, true);
    ctx.sfx.upgrade();
    ctx.fx.juice.shake(0.15);
    ctx.fx.particles.emit('confetti', trailer.x, 2, trailer.z, 24);
    ctx.fx.waves.spawn(trailer.x, trailer.z, 7, 0.8, 0xffd23f, 1.5);
    ctx.hud.stamp(`TRAILER ${fmt(before)} → ${fmt(cap)}!${l >= TIPPER.max ? ' MAX' : ''}`, 'upgrade');
    if (!isActive()) ctx.cam.peek(trailer.x, trailer.z, TRUCK.camDist * 0.7, 0.9);
    ctx.bus.emit('upgraded', { track: TIPPER.id, level: l, max: l >= TIPPER.max });
    ctx.saveNow();
  }

  function addPads(): void {
    ctx.pads.add({
      id: 'haul:truck',
      x: G.buyPad.x,
      z: G.buyPad.z,
      icon: '🚚',
      title: () => 'Hauler Truck',
      price: () => (st.owned ? null : TRUCK.price),
      locked: () => (unlocked() ? null : `L${HAUL_UNLOCK.truck}`),
      visible: () => !st.owned && ctx.unlocks.level >= HAUL_UNLOCK.truck - HAUL_UNLOCK.teaser,
      onBuy: buy,
    });
    ctx.pads.add({
      id: 'haul:tipper',
      x: G.tipperPad.x,
      z: G.tipperPad.z,
      icon: '🧺',
      title: () => (st.tipper >= TIPPER.max ? 'Tipper' : `Tipper Lv${st.tipper + 1}`),
      price: () => (st.tipper >= TIPPER.max ? null : tipperCost(st.tipper)),
      locked: () => null,
      visible: () => st.owned,
      onBuy: upgradeTipper,
    });
  }

  // ---- the trailer as a sink for the combine ------------------------------

  function makeSink(): Sink {
    return {
      id: 'trailer',
      x: trailer.x,
      z: trailer.z,
      radius: TRAILER.sinkRadius,
      active: () => st.owned && tip < 0.02 && st.units < cap - 0.01 && kin.speed < TRAILER.receiveSpeed,
      // one crop per load: another crop waits until the trailer is tipped empty
      room: (crop) => loadRoom(st, cap, crop),
      accept(units, value, crop, _veh, _done, neutral) {
        addLoad(st, units, value, crop, neutral ?? value / Math.max(0.05, ctx.economy.marketMult(crop ?? 'wheat')));
        recvT = 0.6;
        recvAcc += units;
        heap.v += 0.4;
        if (!full && st.units >= cap - 0.01) {
          full = true;
          ctx.hud.stamp('TRAILER FULL', 'full');
          audio.horn();
          ctx.fx.juice.shake(0.2);
          ctx.fx.juice.haptic([50, 30, 50]);
          ctx.fx.particles.emit('sparkle', trailer.x, 2.4, trailer.z, 14);
        }
        if (!(st.hints & HINT.firstLoad)) {
          st.hints |= HINT.firstLoad;
          ctx.hud.toast('🚚', 'Grain in the trailer! Drive the truck to the Sell Pit and stop beside it.');
        }
      },
    };
  }

  // ---- driving ------------------------------------------------------------

  function terrainSpeed(): number {
    if (ctx.world.onRoad(kin.x, kin.z)) return TRUCK.move.roadSpeed;
    if (ctx.fields.at(kin.x, kin.z)) return TRUCK.fieldSpeed;
    return TRUCK.grassSpeed;
  }

  /** Push out and keep the along-wall speed: the truck slides along walls (Back Stack's moveAgent). */
  function collideWorld(dt: number, px: number, pz: number, active: boolean): void {
    const sn = fwdX();
    const cs = fwdZ();
    const was = touching;
    touching = false;
    for (const o of TRUCK.colliders) {
      const cx = kin.x + sn * o;
      const cz = kin.z + cs * o;
      if (!ctx.world.colliders.resolve(cx, cz, TRUCK.colliderR, hit, slipT > 0)) continue;
      touching = true;
      kin.x += hit.x - cx;
      kin.z += hit.z - cz;
      const vn = -kin.speed * (sn * hit.nx + cs * hit.nz);
      if (!was && vn > COLLIDE.hardHit && thonkT <= 0) {
        kin.speed *= COLLIDE.hitKeep;
        bump(vn, cx - hit.nx * TRUCK.colliderR, cz - hit.nz * TRUCK.colliderR);
      }
    }
    // wedged between thin props with the stick held: squeeze past them
    const wedged = active && touching && ctx.input.throttle > 0.3 && Math.hypot(kin.x - px, kin.z - pz) < kin.speed * dt * 0.15;
    wedgeT = wedged ? wedgeT + dt : 0;
    slipT = Math.max(0, slipT - dt);
    if (wedgeT > COLLIDE.wedgeSecs) {
      wedgeT = 0;
      slipT = COLLIDE.slipSecs;
    }
    const lim = MAP.half - 2;
    kin.x = clamp(kin.x, -lim, lim);
    kin.z = clamp(kin.z, -lim, lim);
    if (touching) kin.speed = blockedSpeed(kin.speed, params.topSpeed * (active ? ctx.input.throttle : 0), Math.hypot(kin.x - px, kin.z - pz), dt);
  }

  let touching = false;
  let capInit = false;
  let wedgeT = 0;
  let slipT = 0;
  function bump(speed: number, x: number, z: number): void {
    if (speed < COLLIDE.hardHit || thonkT > 0) return;
    thonkT = 0.4;
    ctx.sfx.thonk();
    ctx.fx.juice.shake(COLLIDE.trauma);
    ctx.fx.particles.emit('dust', x, 0.5, z, 5);
  }

  /**
   * Truck body vs the other machines, the same as the garage's pairings: the driven
   * one nudges the parked one aside and slides round it; pinned, it slips through.
   */
  let truckBody: Body | null = null;
  const truckJam: Jam = newJam();
  const jams: Record<string, Jam> = {};
  const bodies: Record<string, Body> = {};
  function bodyOf(v: VehicleRec): Body {
    let b = bodies[v.id];
    if (!b || b.kin !== v.kin) {
      const isC = v.id === 'combine';
      b = bodies[v.id] = { kin: v.kin, offs: isC ? COMBINE.colliders : TRACTOR.colliders, r: isC ? COMBINE.colliderR : TRACTOR.colliderR };
    }
    return b;
  }
  /** Push a parked tractor/combine back out of the world's colliders after a shove. */
  function settle(b: Body): void {
    const k = b.kin;
    for (const o of b.offs) {
      const cx = k.x + Math.sin(k.heading) * o;
      const cz = k.z + Math.cos(k.heading) * o;
      if (!ctx.world.colliders.resolve(cx, cz, b.r, hit, false)) continue;
      k.x += hit.x - cx;
      k.z += hit.z - cz;
    }
  }
  function collideMachines(active: boolean, dt: number): void {
    if (!truckBody || truckBody.kin !== kin) truckBody = { kin, offs: TRUCK.colliders, r: TRUCK.colliderR };
    const pushing = ctx.input.throttle > 0.3;
    for (const v of ctx.garage.vehicles) {
      if (v.id === ID) continue;
      if (v.id !== 'combine' && v.id !== 'tractor') continue;
      const drv = v.id === ctx.garage.activeId;
      if (!active && !drv) continue;
      const ob = bodyOf(v);
      let hs: number;
      if (active) {
        const jam = (jams[v.id] ??= newJam());
        hs = shoveParked(truckBody, ob, jam, pushing, dt, () => settle(ob));
      } else {
        // the unowned teaser truck in the garage lot never moves
        const sx = kin.x;
        const sz = kin.z;
        hs = shoveParked(ob, truckBody, truckJam, pushing, dt, () => {
          if (!st.owned) {
            kin.x = sx;
            kin.z = sz;
          } else collideWorld(0, kin.x, kin.z, false);
        });
      }
      if (hs > 0) bump(hs, (kin.x + v.kin.x) / 2, (kin.z + v.kin.z) / 2);
    }
  }

  function hitchX(): number {
    return kin.x - fwdX() * TRUCK.hitchBack;
  }
  function hitchZ(): number {
    return kin.z - fwdZ() * TRUCK.hitchBack;
  }

  /** Closest point of the trailer bed (its span along the trailer) to (px, pz) -> `near`. */
  function bedNear(px: number, pz: number): void {
    const fx = Math.sin(trailer.heading);
    const fz = Math.cos(trailer.heading);
    const t = clamp((px - trailer.x) * fx + (pz - trailer.z) * fz, TRAILER.span[0], TRAILER.span[1]);
    near.x = trailer.x + fx * t;
    near.z = trailer.z + fz * t;
  }

  // ---- tipping ------------------------------------------------------------

  function findTarget(): Sink | null {
    let best: Sink | null = null;
    let bd = 1e9;
    for (const s of ctx.storage.sinks) {
      if (s === sink || !s.active()) continue;
      // a sink with no room for this crop (an order for another crop, a full silo) is skipped
      if (s.room && s.room(st.crop) <= 0.01) continue;
      bedNear(s.x, s.z);
      const d = Math.hypot(near.x - s.x, near.z - s.z);
      if (d <= s.radius + UNLOAD.radius && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  function tipping(dt: number, active: boolean): void {
    const target = active && st.units > 0.01 && kin.speed < TRAILER.crawl + 0.3 ? findTarget() : null;
    const want = !!target;
    if (want !== tipWant) {
      tipWant = want;
      audio.hydraulic(want);
      if (want) ctx.fx.juice.shake(0.05);
    }
    tip = clamp(tip + (want ? dt / TRAILER.tipSecs : -dt / (TRAILER.tipSecs * 0.8)), 0, 1);
    pouring = false;
    if (!target || tip < 1) return;
    pouring = true;
    const out = Math.min(st.units, (cap / TRAILER.unloadSecs) * dt, target.room ? target.room(st.crop) : Infinity);
    if (out <= 0) return;
    const crop = st.crop;
    const val = takeLoad(st, out);
    const nv = taken.neutral;
    const done = st.units <= 0.01;
    if (pourSink !== target.id) {
      pourSink = target.id;
      pourUnits = 0;
      pourValue = 0;
    }
    pourUnits += out;
    pourValue += val;
    pourCrop = crop;
    st.hauled += out;
    target.accept(out, val, crop, ID, done, nv);
    // grain streams from the tailgate into the sink
    const rx = trailer.x - Math.sin(trailer.heading) * 2.3;
    const rz = trailer.z - Math.cos(trailer.heading) * 2.3;
    let tx = rx - target.x;
    let tz = rz - target.z;
    const l = Math.hypot(tx, tz);
    const lim = target.radius * 0.6;
    if (l > lim) {
      tx *= lim / l;
      tz *= lim / l;
    }
    ctx.fx.grain.pour(dt, rx, 1.4, rz, target.x + tx, target.z + tz, 260);
    if (Math.random() < dt * 6) ctx.fx.particles.emit('grain', rx, 1.0, rz, 1);
    if (done) {
      st.units = 0;
      st.value = 0;
      st.crop = null;
      full = false;
      unloaded.sink = target.id;
      unloaded.units = pourUnits;
      unloaded.value = pourValue;
      unloaded.crop = pourCrop;
      ctx.bus.emit('unloaded', unloaded);
      ctx.sfx.clang();
      ctx.fx.particles.emit('dust', rx, 0.6, rz, 8);
      if (pourUnits >= 1000) ctx.hud.stamp(`BIG HAUL ${fmt(pourUnits)}!`, 'upgrade');
      pourUnits = 0;
      pourValue = 0;
      pourSink = '';
    }
  }

  // ---- hints ----------------------------------------------------------------

  function unlockHint(): void {
    st.hints |= HINT.unlock;
    ctx.cam.peek(G.buyPad.x, G.buyPad.z + 4, 26, 1.8);
    ctx.hud.toast('🚚', 'NEW: the Hauler Truck is for sale at the Truck Garage, east of the yard!');
    audio.horn();
  }

  // ---- view -----------------------------------------------------------------

  function updateView(dt: number, active: boolean): void {
    const show = st.owned || ctx.unlocks.level >= HAUL_UNLOCK.truck - HAUL_UNLOCK.teaser;
    rig.root.visible = show;
    tr.root.visible = show;
    if (!show) {
      wheels.update();
      return;
    }
    const time = ctx.clock.time;
    rig.root.position.set(kin.x, 0, kin.z);
    rig.root.rotation.y = kin.heading;
    const p = pitch.step(clamp(-kin.accel * 0.01, -0.06, 0.06), 45, 7, dt);
    const n = ctx.world.onRoad(kin.x, kin.z) ? 0 : (hash3(Math.floor(kin.x * 1.5), Math.floor(kin.z * 1.5), 13) - 0.5) * 0.02 * Math.min(1, kin.speed / 5);
    const rl = roll.step(n + clamp(-kin.yawRate * Math.max(1.5, kin.speed) * 0.0035, -0.08, 0.08), 45, 7, dt);
    rig.body.rotation.set(p, 0, rl);
    // diesel shiver at idle, a little bounce at speed
    rig.body.position.y = Math.sin(time * (active ? 33 : 26)) * (st.owned ? 0.006 : 0) + Math.sin(time * 17) * 0.006 * (kin.speed / 14);
    const dist = kin.speed * dt;
    spinF += dist / TRUCK.frontWheelR;
    spinR += dist / TRUCK.rearWheelR;
    for (const w of wFront) {
      w.spin = spinF;
      w.steer = clamp(kin.yawRate * 0.12, -0.5, 0.5);
    }
    for (const w of wRear) w.spin = spinR;
    const tv = Math.hypot(trailer.vx, trailer.vz);
    spinT += (tv * dt) / TRAILER.wheelR;
    for (const w of wTrailer) w.spin = spinT;
    tr.root.position.set(trailer.x, 0, trailer.z);
    tr.root.rotation.y = trailer.heading;
    // a drifting trailer leans a touch away from the slide
    tr.root.rotation.z = clamp(-trailer.slip * 0.02, -0.05, 0.05);
    const b = bedS.step(tip, 60, 9, dt);
    tr.bed.rotation.x = -Math.max(0, b) * TRAILER.tipAngle;
    const fill = Math.min(1, st.units / cap);
    const h = heap.step(fill * loadScaleMax(st.tipper), 80, 9, dt);
    tr.load.scale.y = Math.max(0.01, h);
    tr.load.visible = h > 0.012;
    if (ext && popT < 1) {
      popT = Math.min(1, popT + dt / 0.6);
      ext.scale.y = Math.max(0.01, easeOutBack(popT));
    }
    // beacon blinks while the bed is up (and when full)
    rig.beaconMat.emissiveIntensity = tip > 0.02 || full ? (Math.sin(time * 14) > 0 ? 1.2 : 0.1) : 0;
    rig.root.updateMatrixWorld();
    tr.root.updateMatrixWorld();
    wheels.update();
  }

  function juice(dt: number, active: boolean): void {
    if (!st.owned) return;
    const thr = active ? ctx.input.throttle : 0;
    puffT -= dt;
    const burst = thr - lastThrottle > 0.25;
    lastThrottle += (thr - lastThrottle) * damp(4, dt);
    if (puffT <= 0 || burst) {
      puffT = active ? 0.3 - kin.speed * 0.01 : 1.8;
      for (const t of rig.tips) {
        rig.body.localToWorld(tmp.copy(t));
        ctx.fx.particles.emit('exhaust', tmp.x, tmp.y, tmp.z, burst ? 2 : 1);
      }
    }
    // dust off the road, scrub dust when the trailer slides
    dustT -= dt;
    if (dustT <= 0 && kin.speed > 5) {
      dustT = 0.09;
      if (!ctx.world.onRoad(kin.x, kin.z) || kin.speed > 11) ctx.fx.particles.emit('dust', kin.x - fwdX() * 1.4, 0.3, kin.z - fwdZ() * 1.4, 1, -fwdX() * 2, -fwdZ() * 2);
      if (Math.abs(trailer.slip) > 0.7) ctx.fx.particles.emit('dust', trailer.x, 0.3, trailer.z, 2);
    }
    // air brakes after a real stop
    maxSince = Math.max(maxSince, kin.speed);
    if (kin.speed < 0.4) {
      if (maxSince >= TRUCK.brakeFrom) {
        audio.airBrake();
        ctx.fx.particles.emit('dust', kin.x - fwdX() * 0.8, 0.4, kin.z - fwdZ() * 0.8, 3);
      }
      maxSince = 0;
    }
  }

  /** Dashed ring round the trailer while the combine (with grain) comes near. */
  function updateZone(dt: number): void {
    const comb = ctx.garage.get('combine');
    const tank = ctx.storage.tankOf('combine');
    let want = false;
    let inside = false;
    if (st.owned && comb && tank && ctx.garage.activeId === 'combine' && tank.units >= 1 && st.units < cap - 0.01 && tip < 0.02) {
      const d = Math.hypot(comb.kin.x - trailer.x, comb.kin.z - trailer.z);
      want = d < 40;
      inside = tank.unloading && d < TRAILER.sinkRadius + UNLOAD.radius + 5;
      if (want && d < 14 && !(st.hints & HINT.zone)) {
        st.hints |= HINT.zone;
        ctx.fx.overlay.text(trailer.x, 3, trailer.z, 'Stop beside the trailer to unload', 'info');
      }
    }
    zoneA += ((want ? 1 : 0) - zoneA) * damp(want ? 6 : 4, dt);
    zone.visible = zoneA > 0.02;
    if (!zone.visible) return;
    zone.position.set(trailer.x, 0.14, trailer.z);
    zone.rotation.y = trailer.heading + ctx.clock.time * 0.4;
    const r = TRAILER.sinkRadius + UNLOAD.radius - 0.6;
    zone.scale.setScalar(r * (1 + Math.sin(ctx.clock.time * 4) * 0.03));
    zoneMat.color.setHex(inside ? HAUL_PAL.zoneHot : HAUL_PAL.zone);
    zoneMat.opacity = zoneA * (0.7 + 0.2 * Math.sin(ctx.clock.time * 6));
  }

  function publish(active: boolean): void {
    const d = haulHud.draft;
    d.truckOwned = st.owned;
    d.truckActive = active;
    d.trailerShow = st.owned && (active || recvT > 0 || tip > 0.02);
    d.units = st.units;
    d.cap = cap;
    d.value = st.value;
    d.icon = st.crop ? CROPS[st.crop]?.icon ?? '🌾' : '🌾';
    d.tipping = tip > 0.02;
    d.receiving = recvT > 0;
    haulHud.touch();
    // dock chip
    if (!st.owned) return;
    const tank = ctx.storage.tankOf('combine');
    const comb = ctx.garage.get('combine');
    const pit = ctx.world.pit;
    chip.active = active;
    if (full) {
      chip.badge = 'FULL';
      chip.badgeKind = 'full';
    } else if (tip > 0.02) {
      chip.badge = 'TIP!';
      chip.badgeKind = 'pct';
    } else if (st.units >= 1) {
      chip.badge = `SELL $${fmt(st.value)}`;
      chip.badgeKind = 'sell';
    } else if (tank && comb && tank.units >= tank.cap * 0.85 && Math.hypot(comb.kin.x - pit.x, comb.kin.z - pit.z) > 60 && Math.hypot(comb.kin.x - kin.x, comb.kin.z - kin.z) > 15) {
      chip.badge = 'FETCH!';
      chip.badgeKind = 'hint';
    } else {
      chip.badge = 'IDLE';
      chip.badgeKind = 'idle';
    }
    chip.pulse = !active && (chip.badgeKind === 'full' || chip.badgeKind === 'hint' || (chip.badgeKind === 'sell' && ctx.garage.activeId !== 'combine'));
  }

  return {
    id: 'haul',
    order: 360,
    slice: { def: haulDef, sanitize: haulSanitize },
    init(c, state) {
      ctx = c;
      st = state;
      audio = haulAudio(ctx.sfx);
      // pay pads measure the truck's whole body
      ASSIST.padSpan[ID] = TRUCK.padSpan;
      ctx.unlocks.add({ level: HAUL_UNLOCK.truck, id: 'haul:truck', label: 'Hauler Truck 🚚' });
      if (!st.owned) {
        st.x = G.truck.x;
        st.z = G.truck.z;
        st.heading = G.truck.heading;
      }
      kin = newKin(st.x, st.z, st.heading);
      build();
      trailer.x = st.tx;
      trailer.z = st.tz;
      trailer.heading = st.th;
      if (!st.owned || Math.abs(Math.hypot(st.tx - hitchX(), st.tz - hitchZ()) - TRAILER.drawbar) > 0.5) alignDrift(trailer, hitchX(), hitchZ(), kin.heading, TRAILER.drawbar);
      else stepDrift(trailer, hitchX(), hitchZ(), TRAILER.drawbar, 1, 1 / 60);
      trailer.vx = trailer.vz = 0;
      lastHx = hitchX();
      lastHz = hitchZ();
      heap.x = Math.min(1, st.units / cap) * loadScaleMax(st.tipper);
      sink = makeSink();
      ctx.storage.addSink(sink);
      addPads();
      if (st.owned) {
        rec = makeRec();
        ctx.garage.registerVehicle(rec);
        if (st.active) {
          ctx.garage.activeId = ID;
          ctx.cam.snap(kin.x, kin.z, TRUCK.camDist);
        }
      }
      ctx.bus.on('levelUp', (e) => {
        if (e.level >= HAUL_UNLOCK.truck && !st.owned && !(st.hints & HINT.unlock)) unlockHintT = 3.2;
      });
      // already past the unlock (an older save): point it out once
      if (!st.owned && unlocked() && !(st.hints & HINT.unlock)) unlockHintT = 5;
      updateView(0, false);
    },
    update(dt) {
      thonkT -= dt;
      recvT -= dt;
      const active = isActive();
      if (active !== wasActive) {
        wasActive = active;
        if (active) audio.airBrake();
      }
      if (st.owned) {
        // leaving the road eases the cap down over ~0.5 s (no uncommanded brake)
        const want = terrainSpeed() * engineMult(ctx.shop.level('engine'));
        params.topSpeed = capInit ? params.topSpeed + (want - params.topSpeed) * damp(MOVE.capRate * 1.6, dt) : want;
        capInit = true;
        const px = kin.x;
        const pz = kin.z;
        if (active) stepKin(kin, params, ctx.input.heading, ctx.input.throttle, dt);
        else stepKin(kin, params, kin.heading, 0, dt);
        collideWorld(dt, px, pz, active);
        const hx = hitchX();
        const hz = hitchZ();
        if (!(Math.abs(hx - lastHx) + Math.abs(hz - lastHz) < 4)) alignDrift(trailer, hx, hz, kin.heading, TRAILER.drawbar);
        else stepDrift(trailer, hx, hz, TRAILER.drawbar, TRAILER.grip, dt, kin.heading, ASSIST.maxFold);
        lastHx = hx;
        lastHz = hz;
      }
      if (st.owned || ctx.unlocks.level >= HAUL_UNLOCK.truck - HAUL_UNLOCK.teaser) collideMachines(active, dt);
      tipping(dt, active);
      sink.x = trailer.x;
      sink.z = trailer.z;
      // "+N" pops while the combine pours in
      recvFloatT -= dt;
      if (recvAcc >= 1 && (recvFloatT <= 0 || recvT < 0.5)) {
        recvFloatT = 0.45;
        ctx.fx.overlay.text(trailer.x, 2.8, trailer.z, `+${fmt(recvAcc)}`, 'gold');
        ctx.fx.particles.emit('sparkle', trailer.x, 2, trailer.z, 3);
        recvAcc = 0;
      }
      if (unlockHintT > 0) {
        unlockHintT -= dt;
        if (unlockHintT <= 0) unlockHint();
      }
    },
    late(dt) {
      const active = isActive();
      updateView(dt, active);
      juice(dt, active);
      updateZone(dt);
      beacon.update(dt, !st.owned && unlocked(), G.buyPad.x, G.buyPad.z, ctx.clock.time);
      audio.engine(st.owned, active, Math.min(1, kin.speed / 12 + ctx.input.throttle * (active ? 0.2 : 0)));
      if (pouring) ctx.fx.juice.pouring = true;
      // the 3rd dock chip rides on the garage's list (rebuilt every 0.1 s)
      const dock = ctx.hud.draft.dock;
      if (st.owned && dock.indexOf(chip) < 0) {
        dock.push(chip);
        ctx.hud.touch();
      }
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish(active);
        haulHud.publish();
      }
    },
    save() {
      st.x = Math.round(kin.x * 100) / 100;
      st.z = Math.round(kin.z * 100) / 100;
      st.heading = Math.round(kin.heading * 1000) / 1000;
      st.tx = Math.round(trailer.x * 100) / 100;
      st.tz = Math.round(trailer.z * 100) / 100;
      st.th = Math.round(trailer.heading * 1000) / 1000;
      st.active = isActive();
      return { ...st, units: Math.round(st.units * 100) / 100, value: Math.round(st.value * 100) / 100 };
    },
  };
}
