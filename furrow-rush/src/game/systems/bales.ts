// Bales (order 360, M2 module, DESIGN §16 "bales"). From Farm Level 5 the straw the
// combine leaves (SWATH flags) is worth money: the field rack hitches the Baler on
// a harvested field, its chamber packs 10 swath cells into a round bale that pops
// out of the tailgate, bounces twice and rolls. The rack then hitches the Bale
// Trailer: drive through the bales and they hop onto a tall wobbly stack (8 -> 64,
// +8 per upgrade). Hard turns tip a tall stack. Park on the ring by the Bale Barn
// and the bales fling over the fence one by one into the barn, $25 each.
import * as THREE from 'three';
import { BaleSfx } from '../audio/baleSfx';
import { BALE_TRAILER, BALER, BALES, BARN_SALE, HINT, SWAY, baleValue, stackCap, trailerCost } from '../config/bales';
import { CROPS } from '../config/crops';
import { PAL } from '../config/palette';
import { FIELD_ECON } from '../config/economy';
import { COMBINE, TRACTOR, WIDTHS } from '../config/vehicles';
import type { GameCtx, VehicleRec } from '../ctx';
import type { Field } from '../field/Field';
import { B, BalePool, type SlotPose } from '../fx/bales';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { STAGE } from '../state';
import { baleStore, type BaleTag } from '../ui/baleStore';
import { clamp, damp, fmt } from '../util';
import { alignTrailer } from '../vehicles/hitch';
import { BED, baleTrailerGeo } from '../vehicles/meshes/baleTrailer';
import { balerBodyGeo, balerDoorGeo, balerFlyerGeo, balerPickupGeo, BALER_PAL } from '../vehicles/meshes/baler';
import { merge, paint, T } from '../vehicles/meshes/parts';
import { Wheels, type WheelSlot } from '../vehicles/wheels';
import { hayBarn, type HayBarn } from '../world/hayBarn';
import { MAP } from '../world/layout';
import { balerWants, createBaleOp, defBales, newChamber, RigMotion, sanitizeBales, Sway, swathLeft, type BalesSlice } from './baleLogic';

const MAX_STACK = BALE_TRAILER.base + BALE_TRAILER.perLevel * BALE_TRAILER.maxLevel;
const _v = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const AX_X = new THREE.Vector3(1, 0, 0);

export function balesSystem(): System<BalesSlice> {
  let ctx: GameCtx;
  let st: BalesSlice;
  const chamber = newChamber();
  let pool: BalePool;
  /** $ value of each pooled bale (priced by the crop it came from when it was made). */
  const val = new Float32Array(BALES.pool);
  let sfx: BaleSfx;
  const sway = new Sway();
  /** Fore/aft lean of the stack (visual only). */
  let pitch = 0;
  let pitchV = 0;
  let barn: HayBarn;

  // meshes
  let baler: THREE.Group;
  let pickupPivot: THREE.Group;
  let pickup: THREE.Mesh;
  let doorHinge: THREE.Group;
  let balerBody: THREE.Mesh;
  let trailerG: THREE.Group;
  let trailerMesh: THREE.Mesh;
  let wheels: Wheels;
  const bw: WheelSlot[] = [];
  const tw: WheelSlot[] = [];
  let arrow: THREE.Mesh;
  let arrowA = 0;
  let pickupW = 4;
  let pickupLift = 1;
  let spinB = 0;
  let spinT = 0;

  // stack: pool index per slot; `stackN` slots are taken (landed or flying in)
  const stackIdx = new Int16Array(MAX_STACK).fill(-1);
  let stackN = 0;
  let flyingIn = 0;
  // barn pile
  const pileIdx = new Int16Array(BARN_SALE.pileMax).fill(-1);
  let pileN = 0;

  // trailer motion (for the wobble)
  const motion = new RigMotion();
  let prevSpeed = 0;
  let warnT = 0;

  // baler
  let doorT = 0;
  let ejectCD = 0;
  let shakeT = 0;
  let chunkT = 0;

  // selling
  let sellT = 0;
  let sellGap: number = BARN_SALE.gap;
  let sellMoney = 0;
  let sellBales = 0;
  let selling = false;

  // per-field caches
  const swath = new Int32Array(8);
  const swathMax = new Int32Array(8);
  const swathDirty = new Uint8Array(8).fill(1);
  const looseOn = new Int32Array(8);
  const looseMax = new Int32Array(8);
  let looseT = 0;
  let nearLoose = false;

  let hudT = 0;
  let camBase = TRACTOR.camDist;
  let camAdd = 0;
  let unlockT = -1;
  let wasFull = false;
  const tags: BaleTag[] = [];
  const pose: SlotPose = { x: 0, y: 0, z: 0, q: new THREE.Quaternion() };

  const unlocked = () => ctx.unlocks.level >= BALES.level;
  const tractor = (): VehicleRec | undefined => ctx.garage.get('tractor');
  const skipped = (f: Field) => st.skip.includes(f.id);

  function swathOf(f: Field): number {
    const i = f.index;
    if (swathDirty[i]) {
      swathDirty[i] = 0;
      swath[i] = swathLeft(f);
      if (swath[i] > swathMax[i] || f.counts[STAGE.SOWN] > 0) swathMax[i] = swath[i];
    }
    return swath[i];
  }

  function wantsBaler(f: Field): boolean {
    return unlocked() && f.owned && balerWants(f, swathOf(f), skipped(f));
  }

  function wantsTrailer(f: Field): boolean {
    return unlocked() && f.owned && looseOn[f.index] > 0 && !skipped(f) && !wantsBaler(f);
  }

  function hint(bit: number, icon: string, text: string): void {
    if (st.hints & bit) return;
    st.hints |= bit;
    ctx.hud.toast(icon, text);
  }

  // ---------------------------------------------------------------- meshes

  function buildMeshes(): void {
    wheels = new Wheels(ctx.scene, 4);
    baler = new THREE.Group();
    balerBody = new THREE.Mesh(balerBodyGeo(BALER.drawbar), MAT.std);
    balerBody.castShadow = true;
    baler.add(balerBody);
    doorHinge = new THREE.Group();
    doorHinge.position.set(0, 2.0, -0.62);
    const door = new THREE.Mesh(balerDoorGeo(), MAT.std);
    door.castShadow = true;
    doorHinge.add(door);
    baler.add(doorHinge);
    pickupPivot = new THREE.Group();
    pickupPivot.position.set(0, 0.7, 0.75);
    pickup = new THREE.Mesh(balerPickupGeo(4), MAT.std);
    pickup.castShadow = true;
    pickupPivot.add(pickup);
    baler.add(pickupPivot);
    baler.visible = false;
    ctx.scene.add(baler);
    for (const sx of [-1, 1]) bw.push(wheels.add(baler, sx * 1.02, 0.5, 0.02, 0.5, 0.34));

    trailerG = new THREE.Group();
    trailerMesh = new THREE.Mesh(baleTrailerGeo(BALE_TRAILER.drawbar, st.trailerLv), MAT.std);
    trailerMesh.castShadow = true;
    trailerG.add(trailerMesh);
    trailerG.visible = false;
    ctx.scene.add(trailerG);
    for (const sx of [-1, 1]) tw.push(wheels.add(trailerG, sx * (BED.w / 2 + 0.2), 0.55, 0, 0.55, 0.38));

    // pointer to the barn (pink, so it never reads as the goal arrow)
    const ag = merge([T(paint(new THREE.ConeGeometry(0.5, 1.0, 4), BALER_PAL.body, 0), 0, 0, 0.5, Math.PI / 2, Math.PI / 4, 0), T(paint(new THREE.BoxGeometry(0.36, 0.16, 0.8), BALER_PAL.body, 0), 0, 0, -0.3)]);
    arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0 }));
    arrow.renderOrder = 5;
    arrow.visible = false;
    ctx.scene.add(arrow);

    // the barn: one static batch (dissolves between the camera and the machine)
    barn = hayBarn(ctx.world.plot('baleBarn'), ctx.world.colliders);
    const m = new THREE.Mesh(merge(barn.geos), MAT.occl);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    ctx.scene.add(m);
  }

  function setPickupWidth(): void {
    const w = WIDTHS[Math.min(ctx.shop.level('toolbar'), WIDTHS.length - 1)];
    if (w === pickupW) return;
    pickupW = w;
    pickup.geometry.dispose();
    pickup.geometry = balerPickupGeo(w);
  }

  // ---------------------------------------------------------------- stack

  function layers(n: number): number {
    return Math.ceil(n / 4);
  }

  function stackPose(slot: number, out: SlotPose): void {
    const tr = ctx.garage.trailer;
    const L = (slot / 4) | 0;
    const j = slot & 3;
    const even = (L & 1) === 0;
    const a = j & 1 ? 1 : -1;
    const b = j & 2 ? 1 : -1;
    const r = BALES.r;
    let lx = even ? a * 0.6 : a * 0.64;
    let lz = even ? b * 0.64 : b * 0.6;
    const hh = r + L * 2 * r * 0.98;
    const H = Math.max(2.5, layers(Math.max(1, stackN)) * 2 * r);
    const u = hh / H;
    const amp = 0.95 * Math.min(1, H / 7);
    const w = sway.w;
    lx += w * amp * u * u;
    lz += pitch * 0.4 * u * u;
    const slope = (w * amp * 2 * u) / H;
    const pslope = (pitch * 0.4 * 2 * u) / H;
    const c = Math.cos(tr.heading);
    const s = Math.sin(tr.heading);
    out.x = tr.x + lx * c + lz * s;
    out.z = tr.z - lx * s + lz * c;
    out.y = BED.top + hh + 0.02;
    _qa.setFromAxisAngle(AX_Y, tr.heading);
    _qb.setFromAxisAngle(AX_Z, -slope);
    _qa.multiply(_qb);
    _qb.setFromAxisAngle(AX_X, pslope);
    _qa.multiply(_qb);
    _qc.setFromAxisAngle(AX_Y, even ? 0 : Math.PI / 2);
    out.q.copy(_qa).multiply(_qc);
  }

  function pilePose(slot: number, out: SlotPose): void {
    if (slot < 0) {
      out.x = barn.top.x;
      out.y = barn.top.y;
      out.z = barn.top.z;
      out.q.setFromAxisAngle(AX_Y, Math.PI / 2);
      return;
    }
    const o = slot * 4;
    out.x = barn.pile[o];
    out.y = barn.pile[o + 1];
    out.z = barn.pile[o + 2];
    out.q.setFromAxisAngle(AX_Y, barn.pile[o + 3]);
  }

  function capNow(): number {
    return stackCap(st.trailerLv);
  }

  /** A loose bale hops onto the trailer. */
  function load(i: number): void {
    const slot = stackN++;
    stackIdx[slot] = i;
    flyingIn++;
    const top = BED.top + slot / 4 * 1.2;
    pool.fly(i, B.TO_STACK, slot, BALE_TRAILER.flySecs + Math.min(0.25, slot * 0.004), 1.6 + top * 0.25);
    ctx.sfx.pop();
    ctx.fx.particles.emit('chaff', pool.x[i], 0.6, pool.z[i], 4, 0, 0, PAL.straw);
    if (stackN >= capNow() && !wasFull) {
      wasFull = true;
      sfx.full();
      ctx.hud.stamp('TRAILER FULL', 'full');
      ctx.fx.juice.haptic([40, 30, 40]);
      hint(HINT.full, '🏠', 'Trailer full! Sell the bales at the Bale Barn by the yard fence');
    }
  }

  /** The top bales tumble off the stack. */
  function spill(n: number, side: number): void {
    const tr = ctx.garage.trailer;
    const rx = Math.cos(tr.heading);
    const rz = -Math.sin(tr.heading);
    let lost = 0;
    for (let k = 0; k < n && stackN > 0; k++) {
      const slot = stackN - 1;
      const i = stackIdx[slot];
      stackPose(slot, pose);
      stackN--;
      stackIdx[slot] = -1;
      if (i < 0) continue;
      lost++;
      const out = side * (2.4 + Math.random() * 1.6);
      pool.setLoose(i, pose.x, pose.y, pose.z, rx * out + motion.vx * 0.6 + (Math.random() - 0.5), 1.5 + Math.random() * 1.5, rz * out + motion.vz * 0.6 + (Math.random() - 0.5), tr.heading + (Math.random() - 0.5) * 0.8);
      pool.bounces[i] = 0;
      const sf = ctx.fields.at(tr.x, tr.z, 2);
      if (sf) keepIn(i, sf);
    }
    if (!lost) return;
    wasFull = stackN >= capNow();
    sfx.spill();
    ctx.fx.juice.shake(0.12);
    ctx.fx.overlay.text(tr.x, BED.top + layers(stackN + lost) * 1.25 + 1, tr.z, `-${lost} bale${lost > 1 ? 's' : ''}!`, 'bad');
    hint(HINT.wobble, '⚠️', 'Tall stacks wobble! Ease off the stick in sharp turns');
  }

  // ---------------------------------------------------------------- baler

  function spawnLoose(x: number, y: number, z: number, vx: number, vy: number, vz: number, yaw: number): number {
    if (pool.looseCount >= BALES.maxLoose) {
      const old = pool.oldestLoose();
      if (old >= 0) {
        ctx.fx.particles.emit('dust', pool.x[old], 0.5, pool.z[old], 4);
        pool.free(old);
      }
    }
    let i = pool.alloc();
    if (i < 0) {
      const old = pool.oldestLoose();
      if (old >= 0) pool.free(old);
      i = pool.alloc();
    }
    if (i < 0) return -1;
    pool.setLoose(i, x, y, z, vx, vy, vz, yaw);
    val[i] = BALES.price;
    return i;
  }

  /** A loose bale stays on its field (plus a 1 m margin). */
  function keepIn(i: number, f: Field): void {
    pool.setHome(i, f.x0 - 1, f.z0 - 1, f.x0 + f.w + 1, f.z0 + f.h + 1);
  }

  function eject(t: VehicleRec): void {
    const tr = ctx.garage.trailer;
    const fx = Math.sin(tr.heading);
    const fz = Math.cos(tr.heading);
    const k = t.kin;
    const kvx = Math.sin(k.heading) * k.speed * 0.6;
    const kvz = Math.cos(k.heading) * k.speed * 0.6;
    const side = (Math.random() - 0.5) * 0.8;
    const x = tr.x - fx * 1.0 + fz * side * 0.3;
    const z = tr.z - fz * 1.0 - fx * side * 0.3;
    const i = spawnLoose(x, 1.05, z, -fx * BALER.ejectBack + kvx + fz * side, BALER.ejectUp, -fz * BALER.ejectBack + kvz - fx * side, tr.heading);
    chamber.ready--;
    doorT = BALER.openSecs * 2.4;
    ejectCD = BALER.doorSecs;
    sfx.wrap();
    st.made++;
    ctx.fx.particles.emit('chaff', x, 1.2, z, 8, -fx * 2, -fz * 2, PAL.straw);
    ctx.fx.overlay.text(x, 2.6, z, '+1 BALE', 'gold');
    const f = chamber.field ? ctx.fields.byId[chamber.field] : null;
    const home = fieldNear(t) ?? f;
    if (i >= 0) val[i] = chamberValue();
    if (i >= 0 && home) keepIn(i, home);
    if (i >= 0) {
      ctx.bus.emit('baleMade', { field: f ? f.id : 'F1', x, z, total: st.made });
      if (!(st.hints & HINT.firstBale)) {
        st.hints |= HINT.firstBale;
        ctx.hud.stamp('FIRST BALE!', 'perfect');
        ctx.fx.particles.emit('confetti', x, 2, z, 24);
      }
    }
  }

  /**
   * One bale from the chamber's field: a share of that crop's value with its steady,
   * non-market mods (Almanac stars, ribbons). The market moves it at the barn ('straw').
   */
  function chamberValue(): number {
    const f = chamber.field ? ctx.fields.byId[chamber.field] : null;
    const crop = f?.crop ?? f?.lastCrop ?? 'wheat';
    const c = CROPS[crop];
    if (!c) return BALES.price;
    const m = ctx.economy.marketMult(crop, true);
    return baleValue(ctx.economy.steadyPrice(crop) / (m > 0 ? m : 1), c.yield);
  }

  function updateBaler(dt: number, t: VehicleRec, on: boolean): void {
    baler.visible = on;
    ejectCD -= dt;
    shakeT -= dt;
    if (doorT > 0) doorT = Math.max(0, doorT - dt);
    // the backlog waits in the chamber off the field: bales never land on the road
    if (on && chamber.ready > 0 && ejectCD <= 0 && fieldNear(t)) eject(t);
    if (!on) return;
    const tr = ctx.garage.trailer;
    baler.position.set(tr.x, 0, tr.z);
    baler.rotation.y = tr.heading;
    const down = t.worker.down;
    pickupLift += ((down ? 0 : 1) - pickupLift) * damp(10, dt);
    pickupPivot.rotation.x = -pickupLift * 0.35;
    pickupPivot.position.y = 0.7 + pickupLift * 0.12;
    // tailgate: up while a bale rolls out
    const open = doorT > 0 ? Math.sin(Math.min(1, doorT / (BALER.openSecs * 2.4)) * Math.PI) : 0;
    doorHinge.rotation.x = open * 1.25;
    // the chamber swells as it fills, shudders while it wraps
    const fill = chamber.cells / BALES.cellsPerBale;
    const shudder = open > 0 ? Math.sin(ctx.clock.time * 60) * 0.015 : 0;
    balerBody.scale.set(1, 1 + fill * 0.05 + shudder, 1 + fill * 0.04);
    if (down) {
      chunkT -= dt;
      if (chunkT <= 0) {
        chunkT = 0.22;
        sfx.chunk();
      }
    }
    spinB += (t.kin.speed * dt) / 0.5;
    for (const s of bw) s.spin = spinB;
  }

  // ---------------------------------------------------------------- trailer

  /** Distance² from (x, z) to the rig line (tractor nose to trailer tail) and the closest point. */
  const _cl = { x: 0, z: 0 };
  function rigDist2(t: VehicleRec, x: number, z: number): number {
    const k = t.kin;
    const tr = ctx.garage.trailer;
    const ax = k.x + Math.sin(k.heading) * 2.6;
    const az = k.z + Math.cos(k.heading) * 2.6;
    const bx = tr.x - Math.sin(tr.heading) * 1.5;
    const bz = tr.z - Math.cos(tr.heading) * 1.5;
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const u = l2 > 1e-6 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
    _cl.x = ax + dx * u;
    _cl.z = az + dz * u;
    return (x - _cl.x) ** 2 + (z - _cl.z) ** 2;
  }

  function updateTrailer(dt: number, t: VehicleRec, on: boolean): void {
    trailerG.visible = on || stackN > 0;
    const tr = ctx.garage.trailer;
    const k = t.kin;
    // trailer motion -> lateral acceleration felt by the stack (+ = toward its right)
    motion.step(dt, tr.x, tr.z, tr.heading);
    const aLat = motion.aLat;
    const aLong = motion.aLong;
    // a knock (collision, shoving a machine) kicks the stack
    const drop = prevSpeed - k.speed;
    if (drop > SWAY.knock && stackN > 0) sway.kick(drop * (sway.w >= 0 ? 1 : -1), stackN);
    prevSpeed = k.speed;
    const landed = stackN - flyingIn;
    const spills = sway.step(dt, aLat, landed);
    if (spills > 0 && flyingIn === 0) spill(spills, sway.w >= 0 ? 1 : -1);
    // fore/aft lean (visual)
    const om = 7;
    const pt = clamp(-aLong / 25, -0.5, 0.5);
    pitchV += (-om * om * (pitch - pt) - 2 * 0.35 * om * pitchV) * Math.min(dt, 0.05);
    pitch += pitchV * Math.min(dt, 0.05);
    // creak before a spill
    warnT -= dt;
    if (landed >= SWAY.minTip && Math.abs(sway.w) > SWAY.warn) {
      sfx.creak((Math.abs(sway.w) - SWAY.warn) / (1 - SWAY.warn));
      if (warnT <= 0) {
        warnT = 3;
        ctx.fx.overlay.text(tr.x, BED.top + layers(landed) * 1.25 + 0.8, tr.z, 'WOBBLE!', 'bad');
      }
    }
    if (!trailerG.visible) return;
    trailerG.position.set(tr.x, 0, tr.z);
    trailerG.rotation.y = tr.heading;
    spinT += (k.speed * dt) / 0.55;
    for (const s of tw) s.spin = spinT;
    if (!on) return;
    // pick up: bales on the rig line hop on, nearby ones roll toward it
    const cap = capNow();
    const r2 = BALE_TRAILER.pickup * BALE_TRAILER.pickup;
    const m2 = BALE_TRAILER.magnet * BALE_TRAILER.magnet;
    for (let i = 0; i < pool.n && stackN < cap; i++) {
      if (pool.state[i] !== B.LOOSE || pool.y[i] > BALES.r * 2.5) continue;
      const d2 = rigDist2(t, pool.x[i], pool.z[i]);
      if (d2 < r2) load(i);
      else if (d2 < m2) {
        const d = Math.sqrt(d2);
        const sp = 3.2;
        const vx = ((_cl.x - pool.x[i]) / d) * sp;
        const vz = ((_cl.z - pool.z[i]) / d) * sp;
        if (!pool.awake[i] || pool.vx[i] * vx + pool.vz[i] * vz < sp * sp * 0.5) pool.shove(i, vx, vz, pool.awake[i] ? 0 : 1.2);
      }
    }
  }

  // ---------------------------------------------------------------- selling

  function rigInZone(t: VehicleRec): boolean {
    const tr = ctx.garage.trailer;
    const k = t.kin;
    const r = BARN_SALE.radius + 1;
    const d1 = (tr.x - BARN_SALE.x) ** 2 + (tr.z - BARN_SALE.z) ** 2;
    const d2 = (k.x - BARN_SALE.x) ** 2 + (k.z - BARN_SALE.z) ** 2;
    return Math.min(d1, d2) < r * r;
  }

  function updateSell(dt: number, t: VehicleRec): void {
    const landed = stackN - flyingIn;
    const can = unlocked() && landed > 0 && flyingIn === 0 && t.kin.speed < BARN_SALE.crawl && rigInZone(t);
    if (!can) {
      if (selling && stackN > 0) sellT = 0.25;
      selling = false;
      return;
    }
    if (!selling) {
      selling = true;
      sellGap = clamp(BARN_SALE.maxSecs / landed, 0.06, BARN_SALE.gap);
      sellT = Math.min(sellT, 0.2);
    }
    sellT -= dt;
    if (sellT > 0) return;
    sellT = sellGap;
    const slot = stackN - 1;
    const i = stackIdx[slot];
    stackIdx[slot] = -1;
    stackN--;
    wasFull = false;
    if (i < 0) return;
    stackPose(slot, pose);
    pool.x[i] = pose.x;
    pool.y[i] = pose.y;
    pool.z[i] = pose.z;
    let ps = -1;
    if (pileN < BARN_SALE.pileMax) {
      ps = pileN;
      pileIdx[pileN++] = i;
    }
    pool.fly(i, B.TO_PILE, ps, BARN_SALE.flySecs + Math.random() * 0.12, 3.5 + Math.random() * 1.5);
    // 'straw' lets the market (when on) move the bale price with grain demand
    const m = ctx.economy.saleValue(val[i] > 0 ? val[i] : BALES.price, 'straw');
    ctx.economy.earn(m, 'straw');
    st.sold++;
    st.earned += m;
    sellMoney += m;
    sellBales++;
    ctx.sfx.pop();
    ctx.fx.overlay.text(pose.x, pose.y + 0.8, pose.z, `+$${Math.round(m)}`, 'gold');
    ctx.fx.coins.toCounter(_v.set(pose.x, pose.y, pose.z), ctx.camera, 1, ctx.clock.real);
    const done = stackN === 0;
    ctx.bus.emit('balesSold', { bales: 1, money: m, done });
    if (done) {
      selling = false;
      const big = sellMoney >= 1000;
      ctx.fx.overlay.text(BARN_SALE.x, 4.2, BARN_SALE.z, `+$${fmt(sellMoney)}`, big ? 'big' : 'tier3', 0.2);
      if (big) ctx.sfx.jackpot();
      else ctx.sfx.coin();
      ctx.fx.juice.shake(big ? 0.35 : Math.min(0.3, 0.1 + sellMoney / 4000));
      ctx.fx.waves.spawn(BARN_SALE.x, BARN_SALE.z, 6, 0.7, 0xffd23f, 1.5);
      ctx.fx.particles.emit('confetti', barn.top.x, 3, barn.top.z, big ? 30 : 14);
      if (!(st.hints & HINT.sold)) {
        st.hints |= HINT.sold;
        ctx.hud.banner('BALES SOLD!', `${sellBales} bales • +$${fmt(sellMoney)}`, 'buy');
      }
      sellMoney = 0;
      sellBales = 0;
      ctx.saveNow();
    }
  }

  // ---------------------------------------------------------------- host + upgrade

  function onLanded(i: number, state: number): void {
    if (state === B.TO_STACK) {
      flyingIn = Math.max(0, flyingIn - 1);
      sfx.thump(0.35);
      return;
    }
    // into the barn
    sfx.fwump();
    ctx.fx.particles.emit('chaff', pool.x[i], pool.y[i], pool.z[i], 5, 0, 0, PAL.straw);
    if (pool.slot[i] < 0) {
      ctx.fx.particles.emit('dust', pool.x[i], pool.y[i], pool.z[i], 3);
      pool.free(i);
    }
  }

  function onBounce(i: number, speed: number): void {
    sfx.thump(speed / 6);
    ctx.fx.particles.emit('dust', pool.x[i], 0.3, pool.z[i], 2);
    if (pool.bounces[i] === 1 && shakeT <= 0) {
      const a = ctx.garage.active().kin;
      if ((a.x - pool.x[i]) ** 2 + (a.z - pool.z[i]) ** 2 < 900) {
        shakeT = BALER.shakeGap;
        ctx.fx.juice.shake(BALER.trauma);
      }
    }
  }

  function addPad(): void {
    ctx.pads.add({
      id: 'up:baleTrailer',
      x: BARN_SALE.padX,
      z: BARN_SALE.padZ,
      icon: '🌾',
      title: () => (st.trailerLv >= BALE_TRAILER.maxLevel ? 'Bale Trailer' : `Bale Trailer Lv${st.trailerLv + 1}`),
      price: () => (st.trailerLv >= BALE_TRAILER.maxLevel ? null : trailerCost(st.trailerLv)),
      locked: () => (unlocked() ? null : `L${BALES.level}`),
      visible: () => unlocked(),
      onBuy: () => {
        const from = capNow();
        st.trailerLv = Math.min(BALE_TRAILER.maxLevel, st.trailerLv + 1);
        const max = st.trailerLv >= BALE_TRAILER.maxLevel;
        ctx.sfx.upgrade();
        ctx.fx.juice.shake(0.15);
        ctx.fx.particles.emit('confetti', BARN_SALE.padX, 1, BARN_SALE.padZ, 24);
        ctx.hud.stamp(max ? `TRAILER ${capNow()} BALES MAX` : `TRAILER ${from} → ${capNow()} BALES!`, 'upgrade');
        trailerMesh.geometry.dispose();
        trailerMesh.geometry = baleTrailerGeo(BALE_TRAILER.drawbar, st.trailerLv);
        wasFull = stackN >= capNow();
        const t = tractor();
        if (t && t.tool === 'baleTrailer') ctx.fx.waves.spawn(ctx.garage.trailer.x, ctx.garage.trailer.z, 5, 0.8, 0xffd23f, 1.2);
        ctx.bus.emit('upgraded', { track: 'baleTrailer', level: st.trailerLv, max });
        ctx.saveNow();
      },
    });
  }

  // ---------------------------------------------------------------- HUD

  function publish(t: VehicleRec | undefined): void {
    const d = baleStore.draft;
    const on = unlocked();
    const active = !!t && ctx.garage.activeId === 'tractor';
    const tool = t?.tool ?? null;
    d.on = on;
    d.stack = stackN - flyingIn;
    d.cap = capNow();
    d.baler = active && tool === 'baler';
    d.chamber = chamber.cells / BALES.cellsPerBale;
    d.made = st.made;
    // only while the tractor is driven: the right edge also carries the tank, orders and weather
    d.gauge = on && active && (tool === 'baler' || tool === 'baleTrailer');
    d.wobble = clamp(sway.w, -1.2, 1.2);
    d.warn = d.stack >= SWAY.minTip && Math.abs(sway.w) > SWAY.warn;
    d.selling = selling;
    // skip chip: the tool the rack gave can be waved off for this field's cycle
    d.skip = '';
    if (active && t && (tool === 'baler' || (tool === 'baleTrailer' && stackN === 0))) {
      const f = fieldNear(t);
      if (f && (tool === 'baler' ? wantsBaler(f) : wantsTrailer(f)) && !t.worker.down) d.skip = tool === 'baler' ? 'Skip straw → Till' : 'Leave bales → Till';
    }
    d.barn = on ? (selling ? 'Selling bales…' : stackN > 0 ? `Bale Barn • ~$${Math.round(stackAvg())} a bale` : 'Bale Barn • straw pays by crop') : `Bale Barn • Lv ${BALES.level}`;
    d.barnLocked = !on;
    d.zone = on && stackN > 0 && !selling;
    // field tags: straw to bale / bales to collect (not on the field the tractor is in)
    tags.length = 0;
    if (on) {
      const inF = t ? fieldNear(t) : null;
      for (const f of ctx.fields.list) {
        if (!f.owned || f === inF) continue;
        if (wantsBaler(f)) tags.push({ id: f.id, text: 'BALE!', kind: 'bale' });
        else if (wantsTrailer(f)) tags.push({ id: f.id, text: `${looseOn[f.index]}`, kind: 'collect' });
      }
    }
    d.tags = tags;
    baleStore.publish();
  }

  function fieldNear(t: VehicleRec): Field | null {
    if (t.fieldId) return ctx.fields.byId[t.fieldId];
    const wf = t.worker.field;
    return wf && wf.owned && wf.contains(t.kin.x, t.kin.z, 8) ? wf : null;
  }

  function countLoose(): void {
    looseOn.fill(0);
    nearLoose = false;
    const t = tractor();
    const list = ctx.fields.list;
    for (let i = 0; i < pool.n; i++) {
      if (pool.state[i] !== B.LOOSE) continue;
      const x = pool.x[i];
      const z = pool.z[i];
      for (let k = 0; k < list.length; k++)
        // strays just off the edge still count for that field's "N bales" tag
        if (list[k].contains(x, z, 8)) {
          looseOn[k]++;
          break;
        }
      if (t && (x - t.kin.x) ** 2 + (z - t.kin.z) ** 2 < 30 * 30) nearLoose = true;
    }
    for (let k = 0; k < list.length; k++) if (looseOn[k] > looseMax[k] || looseOn[k] === 0) looseMax[k] = looseOn[k];
  }

  // ---------------------------------------------------------------- save/load

  function stackAvg(): number {
    let s = 0;
    let n = 0;
    for (let k = 0; k < stackN; k++) {
      const i = stackIdx[k];
      if (i < 0) continue;
      s += val[i];
      n++;
    }
    return n > 0 ? s / n : 0;
  }

  function restore(): void {
    // barn pile (visual) and loose bales
    const pn = Math.min(BARN_SALE.pileMax, st.sold);
    for (let k = 0; k < pn; k++) {
      const i = pool.alloc();
      if (i < 0) break;
      pool.state[i] = B.PILE;
      pool.slot[i] = k;
      pileIdx[k] = i;
      pileN++;
    }
    for (let k = 0; k + 2 < st.loose.length; k += 3) {
      const i = spawnLoose(st.loose[k], BALES.r, st.loose[k + 1], 0, 0, 0, st.loose[k + 2]);
      if (i >= 0) val[i] = st.looseVal[k / 3] ?? BALES.price;
    }
    for (let i = 0; i < pool.n; i++) if (pool.state[i] === B.LOOSE) pool.awake[i] = 0;
    // the stack: only on a hitched trailer, otherwise it is unloaded beside the tractor
    const t = tractor();
    const n = Math.min(st.stack, MAX_STACK);
    const each = n > 0 ? st.stackValue / n : 0;
    if (t && t.tool === 'baleTrailer') {
      for (let s = 0; s < n; s++) {
        const i = pool.alloc();
        if (i < 0) break;
        pool.state[i] = B.STACK;
        pool.slot[i] = s;
        stackIdx[s] = i;
        val[i] = each;
        stackN++;
      }
    } else if (t && n > 0) {
      for (let s = 0; s < n; s++) {
        const i = spawnLoose(t.kin.x + 3 + (s % 4) * 1.4, BALES.r, t.kin.z + 3 + Math.floor(s / 4) * 1.4, 0, 0, 0, 0);
        if (i >= 0) val[i] = each;
      }
    }
    chamber.cells = st.chamber;
    wasFull = stackN >= capNow();
  }

  function snapshot(): BalesSlice {
    const loose: number[] = [];
    const looseVal: number[] = [];
    const r2 = (v: number) => Math.round(v * 100) / 100;
    for (let i = 0; i < pool.n; i++) {
      const s = pool.state[i];
      if (s !== B.LOOSE) continue;
      loose.push(r2(pool.x[i]), r2(pool.z[i]), r2(pool.yaw[i]));
      looseVal.push(r2(val[i]));
    }
    // bales waiting at the door are kept as loose bales behind the baler
    const tr = ctx.garage.trailer;
    const ready = chamber.ready > 0 ? r2(chamberValue()) : 0;
    for (let k = 0; k < chamber.ready; k++) {
      loose.push(r2(tr.x) + k * 1.3, r2(tr.z), 0);
      looseVal.push(ready);
    }
    let stackValue = 0;
    for (let k = 0; k < stackN; k++) if (stackIdx[k] >= 0) stackValue += val[stackIdx[k]];
    return { ...st, stack: stackN, stackValue: r2(stackValue), chamber: chamber.cells, loose: loose.slice(0, BALES.maxLoose * 3), looseVal: looseVal.slice(0, BALES.maxLoose) };
  }

  return {
    id: 'bales',
    order: 360,
    slice: {
      def: defBales,
      sanitize: (raw) => sanitizeBales(raw, MAP.half),
    },
    init(c, state) {
      ctx = c;
      st = state;
      sfx = new BaleSfx(ctx.sfx);
      ctx.unlocks.add({ level: BALES.level, id: BALES.unlockId, label: 'Baler + Bale Barn 🌾' });
      ctx.fields.registerOp(createBaleOp(chamber, PAL.straw));
      buildMeshes();
      pool = new BalePool(ctx.scene, { stackPose, pilePose, onBounce, onLanded });
      ctx.garage.registerImplement({
        id: 'baler',
        name: 'Baler',
        op: 'bale',
        drawbar: BALER.drawbar,
        workBack: BALER.workBack,
        width: 0,
        flyer: balerFlyerGeo(BALER.drawbar),
        badge: 'BALE!',
        wants: wantsBaler,
        canDetach: () => chamber.ready === 0,
        progress: (f) => (swathMax[f.index] > 0 ? 1 - swathOf(f) / swathMax[f.index] : 0),
      });
      ctx.garage.registerImplement({
        id: 'baleTrailer',
        name: 'Bale Trailer',
        op: null,
        drawbar: BALE_TRAILER.drawbar,
        workBack: 0,
        width: 0,
        flyer: baleTrailerGeo(BALE_TRAILER.drawbar, 0),
        badge: 'BALES!',
        wants: wantsTrailer,
        canDetach: () => stackN === 0,
        progress: (f) => (looseMax[f.index] > 0 ? 1 - looseOn[f.index] / looseMax[f.index] : 0),
      });
      addPad();
      setPickupWidth();
      const t = tractor();
      if (t) {
        camBase = t.camDist;
        const d = ctx.garage.implement(t.tool);
        if (d && d.drawbar > 0) {
          const k = t.kin;
          alignTrailer(ctx.garage.trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, k.heading, d.drawbar);
        }
      }
      restore();
      countLoose();
      baleStore.onSkip = () => {
        const tt = tractor();
        const f = tt ? fieldNear(tt) : null;
        if (!f || st.skip.includes(f.id)) return;
        st.skip.push(f.id);
        ctx.sfx.pop();
        ctx.hud.toast('⏭️', `${FIELD_ECON[f.index].name}: straw left, tilling next`);
      };
      ctx.bus.on('cellsChanged', (e) => {
        const f = ctx.fields.byId[e.field];
        if (!f) return;
        swathDirty[f.index] = 1;
        if (e.op === 'harvest') {
          const k = st.skip.indexOf(f.id);
          if (k >= 0) st.skip.splice(k, 1);
        } else if (e.op === 'bale' && !e.finish && Math.random() < 0.6) ctx.fx.particles.emit('chaff', e.x, 0.5, e.z, 2, 0, 0, PAL.straw);
      });
      ctx.bus.on('fieldDone', (e) => {
        if (e.op !== 'bale') return;
        // a part-full chamber still makes one last bale
        if (chamber.cells >= BALES.finalMin) {
          chamber.cells = 0;
          chamber.ready++;
        }
      });
      ctx.bus.on('toolSwapped', (e) => {
        if (e.vehicle !== 'tractor') return;
        motion.reset();
        sway.reset();
        if (e.tool === 'baler') hint(HINT.baler, '🌾', 'Drive over the golden straw rows: every 10 cells packs a bale!');
        if (e.tool === 'baleTrailer') hint(HINT.trailer, '🧺', 'Drive through the bales and they hop onto the trailer');
      });
      ctx.bus.on('upgraded', (e) => {
        if (e.track === 'toolbar') setPickupWidth();
      });
      ctx.bus.on('levelUp', (e) => {
        if (e.level >= BALES.level && !(st.hints & HINT.unlocked)) unlockT = 3.2;
      });
      if (unlocked() && !(st.hints & HINT.unlocked)) unlockT = 4;
    },
    update(dt) {
      const t = tractor();
      if (!t) return;
      const tool = t.tool;
      updateBaler(dt, t, tool === 'baler');
      updateTrailer(dt, t, tool === 'baleTrailer');
      updateSell(dt, t);
      pool.update(dt);
      pool.separate();
      // machines shove loose bales (the trailer collects them first)
      const vs = ctx.garage.vehicles;
      for (let vi = 0; vi < vs.length; vi++) {
        const v = vs[vi];
        const k = v.kin;
        if (k.speed < 0.3) continue;
        const sn = Math.sin(k.heading);
        const cs = Math.cos(k.heading);
        const offs = v.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
        const rr = (v.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR) + BALES.r;
        for (let i = 0; i < pool.n; i++) {
          if (pool.state[i] !== B.LOOSE || pool.y[i] > BALES.r * 2.5) continue;
          const dx0 = pool.x[i] - k.x;
          const dz0 = pool.z[i] - k.z;
          if (dx0 * dx0 + dz0 * dz0 > 49) continue;
          for (let o = 0; o < offs.length; o++) {
            const cx = k.x + sn * offs[o];
            const cz = k.z + cs * offs[o];
            const dx = pool.x[i] - cx;
            const dz = pool.z[i] - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 >= rr * rr || d2 < 1e-6) continue;
            const d = Math.sqrt(d2);
            pool.x[i] = cx + (dx / d) * rr;
            pool.z[i] = cz + (dz / d) * rr;
            const sp = Math.max(1.5, k.speed * 0.9);
            const wasAwake = pool.awake[i];
            pool.shove(i, (dx / d) * sp + sn * k.speed * 0.4, (dz / d) * sp + cs * k.speed * 0.4, wasAwake ? 0 : 0.8);
            if (!wasAwake) sfx.thump(k.speed / 9);
            break;
          }
        }
      }
      looseT -= dt;
      if (looseT <= 0) {
        looseT = 0.2;
        countLoose();
      }
      if (unlockT > 0) {
        unlockT -= dt;
        if (unlockT <= 0) {
          st.hints |= HINT.unlocked;
          ctx.hud.toast('🌾', 'Straw pays now! Take the tractor to a harvested field to bale it');
          ctx.cam.peek(BARN_SALE.x - 6, BARN_SALE.z - 1, 26, 1.4);
          ctx.fx.waves.spawn(BARN_SALE.x, BARN_SALE.z, 7, 1, 0xffd23f, 1.5);
        }
      }
    },
    late(dt) {
      const t = tractor();
      pool.render(ctx.clock.time);
      wheels.update();
      if (t) {
        baler.updateMatrixWorld();
        trailerG.updateMatrixWorld();
        // a tall stack pulls the chase camera back so its top stays on screen
        const h = stackN > 0 ? layers(stackN) * 2 * BALES.r : 0;
        camAdd += (Math.min(12, h * 0.55) - camAdd) * damp(2, dt);
        t.camDist = camBase + camAdd;
        // pointer to the barn: full, or nothing left nearby to pick up
        const active = ctx.garage.activeId === 'tractor';
        const k = t.kin;
        const dx = BARN_SALE.x - k.x;
        const dz = BARN_SALE.z - k.z;
        const far = dx * dx + dz * dz > 14 * 14;
        const want = active && stackN > 0 && !selling && far && (stackN >= capNow() || !nearLoose);
        arrowA += ((want ? 1 : 0) - arrowA) * damp(6, dt);
        arrow.visible = arrowA > 0.02;
        if (arrow.visible) {
          const h2 = Math.atan2(dx, dz);
          arrow.position.set(k.x + Math.sin(h2) * 5.4, 0.7 + Math.sin(ctx.clock.time * 6) * 0.12, k.z + Math.cos(h2) * 5.4);
          arrow.rotation.set(0, h2, 0);
          (arrow.material as THREE.MeshBasicMaterial).opacity = 0.92 * arrowA;
        }
      }
      // world labels
      const sp = barn.sign;
      ctx.fx.anchors.set('bale:barn', sp.x, sp.y, sp.z);
      ctx.fx.anchors.set('bale:zone', BARN_SALE.x, 1.2, BARN_SALE.z);
      for (const f of ctx.fields.list) ctx.fx.anchors.set('bale:tag:' + f.id, f.cx, 3.4, f.cz);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish(t);
      }
    },
    save: snapshot,
  };
}
