// Chaser cart (order 610, DESIGN §16 M2 "crew"): L8, $40k at the Bunkhouse. An AI
// tractor + tipper trailer that drives out to your combine while you harvest,
// rides alongside on the stubble side, takes the grain through the auger while
// you keep cutting, then hauls it to the Sell Pit by road and tips it in.
import * as THREE from 'three';
import { BUNK, CHASER } from '../config/crew';
import { tankCap } from '../config/economy';
import { PAL } from '../config/palette';
import { TRACTOR, WIDTHS, engineMult } from '../config/vehicles';
import type { GameCtx, Sink, Tank, VehicleRec } from '../ctx';
import type { Field } from '../field/Field';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { bool, clampNum, isObj } from '../save/sanitize';
import { STAGE } from '../state';
import { crewStore } from '../ui/crewStore';
import { clamp, damp, easeOutBack, fmt } from '../util';
import { alignTrailer } from '../vehicles/hitch';
import { merge, paint } from '../vehicles/meshes/parts';
import { buildTractor } from '../vehicles/meshes/tractor';
import { buildTrailer } from '../vehicles/meshes/trailer';
import { Wheels, type WheelSlot } from '../vehicles/wheels';
import { MAP } from '../world/layout';
import { dockSpot, followStep, newChaser, PARK, PIT_STOP, routeStep, setRoute, syncTrailer, type Chaser, type DockSpot } from './chaserAi';

interface ChaserSlice {
  owned: boolean;
  units: number;
  value: number;
  crop: string | null;
  x: number;
  z: number;
  heading: number;
  hints: number;
}

const HINT_UNLOCK = 1;
const HINT_DOCK = 2;
const HINT_SOLD = 4;
const BEADS = 96;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _a = new THREE.Color();

/** Repaint the tractor's teal into the chaser's own blue (keeps the hand-painted jitter). */
function recolor(geo: THREE.BufferGeometry, from: number[], to: number[]): void {
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i);
    const g = col.getY(i);
    const b = col.getZ(i);
    for (let k = 0; k < from.length; k++) {
      _c.setHex(from[k]);
      const j = r / Math.max(1e-4, _c.r);
      if (Math.abs(g - _c.g * j) < 0.02 && Math.abs(b - _c.b * j) < 0.02 && j > 0.8 && j < 1.2) {
        _a.setHex(to[k]).multiplyScalar(j);
        col.setXYZ(i, _a.r, _a.g, _a.b);
        break;
      }
    }
  }
  col.needsUpdate = true;
}

/** Every mesh under `group` merged into one geometry in the group's space. */
function bake(group: THREE.Object3D): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const list: THREE.BufferGeometry[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    let v: THREE.Object3D | null = o;
    while (v && v !== group) {
      if (!v.visible) return;
      v = v.parent;
    }
    const g = (o.geometry as THREE.BufferGeometry).clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    list.push(g);
  });
  return merge(list);
}

export function chaserSystem(): System<ChaserSlice> {
  let ctx: GameCtx;
  let st: ChaserSlice;
  let c: Chaser;
  let tractor: THREE.Group;
  let trailer: THREE.Group;
  let tipper: THREE.Group;
  let load: THREE.Mesh;
  let wheels: Wheels;
  const tWheels: WheelSlot[] = [];
  const rWheels: WheelSlot[] = [];
  let beads: THREE.InstancedMesh;
  const ba = new Float32Array(BEADS * 3);
  const bb = new Float32Array(BEADS * 3);
  const bt = new Float32Array(BEADS).fill(-1);
  const bh = new Float32Array(BEADS);
  let bNext = 0;
  let bAcc = 0;
  let pit: Sink | null = null;
  const spot: DockSpot = { x: 0, z: 0, heading: 0 };
  let aug = 0;
  let pouring = false;
  let wantT = 0;
  let replanT = 0;
  let sideT = 0;
  let beepT = 0;
  let puffT = 0;
  let spinR = 0;
  let spinF = 0;
  let spinT = 0;
  let showS = 1;
  let lastField: string | null = null;
  let hintT = -1;
  let sold = 0;
  let unloadUnits = 0;
  let unloadValue = 0;
  const exhaust = new THREE.Vector3(0.35, 3.0, 1.65);

  const cap = () => tankCap(ctx.shop.level('tank')) * CHASER.capMul;
  const topSpeed = () => TRACTOR.move.roadSpeed * engineMult(ctx.shop.level('engine'));
  const combine = (): VehicleRec | undefined => ctx.garage.get('combine');

  function beep(): void {
    const s = ctx.sfx;
    const a = s.ctx;
    if (!a || !s.bus || s.muted || a.state !== 'running') return;
    // a friendly two-tone toot
    for (let i = 0; i < 2; i++) {
      const t = a.currentTime + i * 0.16;
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(i ? 523 : 440, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g);
      g.connect(s.bus);
      o.start(t);
      o.stop(t + 0.14);
    }
  }

  function build(): void {
    // tractor: one merged mesh repainted in the chaser's blue
    const rig = buildTractor();
    rig.chrome.visible = false;
    rig.stripe.visible = false;
    const g = bake(rig.root);
    recolor(g, [PAL.tractor, PAL.tractorDark], [CHASER.color, CHASER.colorDark]);
    tractor = new THREE.Group();
    const body = new THREE.Mesh(g, MAT.std);
    body.castShadow = true;
    tractor.add(body);
    ctx.scene.add(tractor);
    // trailer: the M1 tipper, its bed on a side-tip pivot
    const tr = buildTrailer(CHASER.drawbar, CHASER.color);
    trailer = tr.root;
    tipper = new THREE.Group();
    tipper.position.set(-1.1, tr.bed.position.y, tr.bed.position.z);
    tr.bed.position.set(1.1, 0, 0);
    tipper.add(tr.bed);
    trailer.add(tipper);
    load = tr.load;
    ctx.scene.add(trailer);
    wheels = new Wheels(ctx.scene, 8);
    tWheels.push(wheels.add(tractor, -0.98, TRACTOR.rearWheelR, 0, TRACTOR.rearWheelR, 0.55));
    tWheels.push(wheels.add(tractor, 0.98, TRACTOR.rearWheelR, 0, TRACTOR.rearWheelR, 0.55));
    tWheels.push(wheels.add(tractor, -0.82, TRACTOR.frontWheelR, TRACTOR.frontAxle, TRACTOR.frontWheelR, 0.38));
    tWheels.push(wheels.add(tractor, 0.82, TRACTOR.frontWheelR, TRACTOR.frontAxle, TRACTOR.frontWheelR, 0.38));
    for (const z of [-0.62, 0.62]) for (const x of [-1.22, 1.22]) rWheels.push(wheels.add(trailer, x, 0.55, z, 0.55, 0.4));
    // grain beads from the combine's auger into the cart
    beads = new THREE.InstancedMesh(paint(new THREE.IcosahedronGeometry(0.24, 0), PAL.bead, 0.2), MAT.std, BEADS);
    beads.frustumCulled = false;
    for (let i = 0; i < BEADS; i++) beads.setMatrixAt(i, _m.makeScale(0, 0, 0));
    beads.visible = false;
    ctx.scene.add(beads);
  }

  function place(x: number, z: number, heading: number): void {
    c = newChaser(x, z, heading);
    c.units = st.units;
    c.value = st.value;
    c.crop = st.crop;
  }

  function wanted(comb: VehicleRec | undefined): boolean {
    if (!st.owned || !comb || ctx.garage.activeId !== 'combine' || !comb.fieldId) return false;
    const f = ctx.fields.byId[comb.fieldId];
    if (!f?.owned) return false;
    return (f.phase() === 'harvest' || comb.worker.down) && c.units < cap() * 0.97;
  }

  function leave(): void {
    if (c.units > 1) {
      c.state = 'sell';
      setRoute(c, PIT_STOP.x, PIT_STOP.z, true);
    } else {
      c.state = 'home';
      setRoute(c, PARK.x, PARK.z, false);
    }
  }

  /** The side with stubble (fewer standing crop cells) beside the combine. */
  function pickSide(comb: VehicleRec, f: Field, lat: number): void {
    const k = comb.kin;
    const fx = Math.sin(k.heading);
    const fz = Math.cos(k.heading);
    const rx = Math.cos(k.heading);
    const rz = -Math.sin(k.heading);
    let r = 0;
    let l = 0;
    for (let s = -1; s <= 3; s++) {
      for (const side of [1, -1]) {
        const x = k.x + rx * side * lat + fx * (s * 2 - 1);
        const z = k.z + rz * side * lat + fz * (s * 2 - 1);
        const i = f.cellAt(x, z);
        if (i >= 0 && f.stage[i] === STAGE.SOWN) {
          if (side > 0) r++;
          else l++;
        }
      }
    }
    if (c.side > 0 && r >= l + 2) c.side = -1;
    else if (c.side < 0 && l >= r + 2) c.side = 1;
  }

  /** The player's machine right ahead: stop and toot. */
  function blocked(): boolean {
    const v = ctx.garage.active();
    if (c.state === 'follow' && v.id === 'combine') return false;
    const k = c.kin;
    const fx = Math.sin(k.heading);
    const fz = Math.cos(k.heading);
    const dx = v.kin.x - (k.x + fx * 2);
    const dz = v.kin.z - (k.z + fz * 2);
    const d = Math.hypot(dx, dz);
    if (d > CHASER.yieldDist || (dx * fx + dz * fz) / Math.max(0.01, d) < 0.45) return false;
    if (beepT <= 0) {
      beepT = 3;
      beep();
    }
    return true;
  }

  function pourFromCombine(dt: number, tank: Tank): void {
    const room = cap() - c.units;
    const out = Math.min(tank.units, (tank.cap / CHASER.pourSecs) * dt, Math.max(0, room));
    if (out <= 0) return;
    const frac = tank.units > 0 ? out / tank.units : 1;
    let val = tank.value * frac;
    tank.units -= out;
    tank.value -= val;
    tank.neutral -= tank.neutral * frac;
    unloadUnits += out;
    if (tank.units <= 0.01) {
      // bonus value with no grain rides along with the last pour
      val += tank.value;
      tank.units = 0;
      tank.value = 0;
      tank.neutral = 0;
    }
    unloadValue += val;
    c.units += out;
    c.value += val;
    c.crop = tank.crop;
    if (tank.units <= 0) {
      ctx.bus.emit('unloaded', { vehicle: 'combine', sink: 'chaser', units: unloadUnits, value: unloadValue, crop: tank.crop });
      unloadUnits = 0;
      unloadValue = 0;
    }
    // beads arc from the auger tip into the bed
    const fill = Math.min(1, c.units / cap());
    const by = 1.75 + fill * 0.75;
    bAcc += dt * 150;
    while (bAcc >= 1) {
      bAcc -= 1;
      const i = bNext;
      bNext = (bNext + 1) % BEADS;
      ba[i * 3] = tank.tip.x + (Math.random() - 0.5) * 0.2;
      ba[i * 3 + 1] = tank.tip.y;
      ba[i * 3 + 2] = tank.tip.z + (Math.random() - 0.5) * 0.2;
      bb[i * 3] = c.trailer.x + (Math.random() - 0.5) * 1.4;
      bb[i * 3 + 1] = by;
      bb[i * 3 + 2] = c.trailer.z + (Math.random() - 0.5) * 1.4;
      bh[i] = 0.5 + Math.random() * 0.8;
      bt[i] = 0;
    }
  }

  function dump(dt: number): void {
    const k = c.trailer;
    // the bed tips toward the pit (its left side when parked in the lane)
    c.tip = Math.min(1, c.tip + dt / CHASER.tipSecs);
    if (c.tip < 0.8 || !pit) return;
    const rate = cap() / CHASER.dumpSecs;
    const out = Math.min(c.units, rate * dt);
    const frac = c.units > 0 ? out / c.units : 1;
    let val = c.value * frac;
    c.units -= out;
    c.value -= val;
    const done = c.units <= 0.01;
    if (done) {
      val += c.value;
      c.units = 0;
      c.value = 0;
    }
    sold += val;
    pit.accept(out, val, c.crop, 'chaser', done);
    const ex = -Math.cos(k.heading) * 1.4;
    const ez = Math.sin(k.heading) * 1.4;
    ctx.fx.grain.pour(dt, k.x + ex, 1.5, k.z + ez, pit.x, pit.z);
    pouring = true;
    if (done) {
      if (!(st.hints & HINT_SOLD)) {
        st.hints |= HINT_SOLD;
        ctx.hud.toast('🚜', `Chaser sold $${fmt(sold)} for you!`);
      }
      sold = 0;
      c.timer = 0.6;
    }
  }

  function step(dt: number): void {
    const comb = combine();
    const tank = ctx.storage.tankOf('combine');
    const top = topSpeed();
    beepT -= dt;
    if (comb) c.idle = comb.worker.down ? 0 : c.idle + dt;
    const want = wanted(comb);
    wantT = want ? wantT + dt : 0;
    let docked = false;
    switch (c.state) {
      case 'park':
        routeStep(c, top, dt, true);
        if (wantT > 0.6 && comb) {
          c.state = 'go';
          setRoute(c, comb.kin.x, comb.kin.z, false);
          lastField = comb.fieldId;
          beep();
        }
        break;
      case 'go': {
        replanT -= dt;
        if (comb && comb.fieldId && (comb.fieldId !== lastField || replanT <= 0)) {
          // re-aim at the combine (it moves; it may change fields)
          replanT = 3;
          if (comb.fieldId !== lastField || c.i >= c.n - 1) setRoute(c, comb.kin.x, comb.kin.z, false);
          lastField = comb.fieldId;
        }
        const arrived = routeStep(c, top, dt, blocked());
        const f = comb?.fieldId ? ctx.fields.byId[comb.fieldId] : null;
        if (comb && f && (arrived || (f.contains(c.kin.x, c.kin.z, 4) && Math.hypot(comb.kin.x - c.kin.x, comb.kin.z - c.kin.z) < 30))) c.state = 'follow';
        if (!want && wantT === 0 && c.idle > 3) leave();
        break;
      }
      case 'follow': {
        if (!comb || !comb.fieldId) {
          leave();
          break;
        }
        const f = ctx.fields.byId[comb.fieldId];
        const lat = Math.max(CHASER.lat, WIDTHS[Math.min(WIDTHS.length - 1, ctx.shop.level('header'))] / 2 + CHASER.latPad);
        sideT -= dt;
        if (sideT <= 0) {
          sideT = 0.5;
          pickSide(comb, f, lat);
        }
        dockSpot(comb.kin, c.side, lat, spot);
        docked = followStep(c, comb.kin, spot, top, dt);
        if (docked && c.dockT === 0) {
          beep();
          if (!(st.hints & HINT_DOCK)) {
            st.hints |= HINT_DOCK;
            ctx.hud.stamp('CHASER ALONGSIDE!', 'upgrade');
            ctx.hud.toast('🚜', 'Keep cutting: the chaser takes your grain');
          }
        }
        c.dockT = docked ? c.dockT + dt : 0;
        if (c.units >= cap() - 0.5) {
          ctx.fx.overlay.text(c.kin.x, 4, c.kin.z, '🚜 Full! Off to the pit', 'info');
          leave();
        } else if (!want && c.idle > CHASER.idleLeave) leave();
        break;
      }
      case 'sell':
        if (routeStep(c, top, dt, blocked())) {
          c.state = 'dump';
          c.timer = 0;
          c.tip = 0;
        }
        break;
      case 'dump':
        routeStep(c, top, dt, true);
        if (c.units > 0) dump(dt);
        else {
          c.timer -= dt;
          c.tip = Math.max(0, c.tip - dt / CHASER.tipSecs);
          if (c.timer <= 0 && c.tip <= 0) {
            if (want && comb) {
              c.state = 'go';
              setRoute(c, comb.kin.x, comb.kin.z, false);
              lastField = comb.fieldId;
            } else {
              c.state = 'home';
              setRoute(c, PARK.x, PARK.z, false);
            }
          }
        }
        break;
      case 'home':
        if (want && comb) {
          c.state = 'go';
          setRoute(c, comb.kin.x, comb.kin.z, false);
          lastField = comb.fieldId;
          break;
        }
        if (routeStep(c, top, dt, blocked())) c.state = 'park';
        break;
    }
    if (c.state !== 'follow') c.dockT = 0;
    // the combine's auger swings out over the cart and pours while you keep cutting
    // one crop per cart: a load of another crop waits until the cart is tipped
    const pour = c.state === 'follow' && docked && c.dockT > 0.35 && !!tank && tank.units > 0.01 && c.units < cap() - 0.5 && (c.units <= 0.01 || !c.crop || c.crop === tank.crop);
    if (tank && (pour || aug > 0.01)) {
      if (tank.auger < 0.05 && pour) tank.side = c.side;
      aug += ((pour ? 1 : 0) - aug) * damp(pour ? 7 : 4, dt);
      if (aug < 0.01) aug = 0;
      tank.auger = aug;
      tank.unloading = pour;
      if (pour && aug > 0.85) {
        pourFromCombine(dt, tank);
        pouring = true;
      }
    }
    // never wander off the map
    c.kin.x = clamp(c.kin.x, -MAP.half + 2, MAP.half - 2);
    c.kin.z = clamp(c.kin.z, -MAP.half + 2, MAP.half - 2);
  }

  function render(dt: number): void {
    const k = c.kin;
    showS = Math.min(1, showS + dt * 2.5);
    const s = Math.max(0.01, easeOutBack(showS));
    tractor.position.set(k.x, 0, k.z);
    tractor.rotation.set(clamp(-k.accel * 0.01, -0.06, 0.06), k.heading, Math.sin(ctx.clock.time * 23) * 0.004 * (0.3 + k.speed / 9));
    tractor.scale.setScalar(s);
    trailer.position.set(c.trailer.x, 0, c.trailer.z);
    trailer.rotation.y = c.trailer.heading;
    trailer.scale.setScalar(s);
    tipper.rotation.z = easeOutBack(c.tip) * 0.75;
    const fill = Math.min(1, c.units / Math.max(1, cap()));
    load.scale.y = Math.max(0.01, fill);
    load.visible = fill > 0.005;
    const dist = k.speed * dt;
    spinR += dist / TRACTOR.rearWheelR;
    spinF += dist / TRACTOR.frontWheelR;
    spinT += dist / 0.55;
    tWheels[0].spin = tWheels[1].spin = spinR;
    tWheels[2].spin = tWheels[3].spin = spinF;
    tWheels[2].steer = tWheels[3].steer = clamp(k.yawRate * 0.12, -0.5, 0.5);
    for (const w of rWheels) w.spin = spinT;
    tractor.updateMatrixWorld();
    trailer.updateMatrixWorld();
    wheels.update();
    // exhaust puffs, more when pulling away
    puffT -= dt;
    if (puffT <= 0) {
      puffT = k.speed > 0.5 ? 0.3 : 1.2;
      _p.copy(exhaust);
      tractor.localToWorld(_p);
      ctx.fx.particles.emit('exhaust', _p.x, _p.y, _p.z, k.accel > 2 ? 2 : 1);
    }
    // beads
    let any = false;
    for (let i = 0; i < BEADS; i++) {
      if (bt[i] < 0) continue;
      bt[i] += dt;
      const t = bt[i] / 0.55;
      if (t >= 1) {
        bt[i] = -1;
        beads.setMatrixAt(i, _m.makeScale(0, 0, 0));
        if (Math.random() < 0.2) ctx.fx.particles.emit('grain', bb[i * 3], bb[i * 3 + 1] + 0.1, bb[i * 3 + 2], 1);
        any = true;
        continue;
      }
      const x = ba[i * 3] + (bb[i * 3] - ba[i * 3]) * t;
      const z = ba[i * 3 + 2] + (bb[i * 3 + 2] - ba[i * 3 + 2]) * t;
      const y = ba[i * 3 + 1] + (bb[i * 3 + 1] - ba[i * 3 + 1]) * t + Math.sin(t * Math.PI) * bh[i];
      _e.set(t * 9, t * 7, 0);
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(1, 1, 1));
      beads.setMatrixAt(i, _m);
      any = true;
    }
    if (any) beads.instanceMatrix.needsUpdate = true;
    beads.visible = any;
    ctx.fx.anchors.set('crew:chaser', k.x, 4.2, k.z);
  }

  const stateText: Record<string, [string, string]> = {
    park: ['🅿️', 'Parked'],
    go: ['💨', 'On its way'],
    follow: ['🌾', 'Alongside'],
    sell: ['💰', 'To the pit'],
    dump: ['⬇️', 'Tipping'],
    home: ['🏠', 'Going home'],
  };

  return {
    id: 'chaser',
    order: 610,
    slice: {
      def: () => ({ owned: false, units: 0, value: 0, crop: null, x: PARK.x, z: PARK.z, heading: PARK.heading, hints: 0 }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        return {
          owned: bool(o.owned, false),
          units: clampNum(o.units, 0, 1e9, false, 0),
          value: clampNum(o.value, 0, 1e15, false, 0),
          crop: typeof o.crop === 'string' && o.crop.length < 32 ? o.crop : null,
          x: clampNum(o.x, -MAP.half, MAP.half, false, PARK.x),
          z: clampNum(o.z, -MAP.half, MAP.half, false, PARK.z),
          heading: clampNum(o.heading, -Math.PI * 2, Math.PI * 2, false, PARK.heading),
          hints: clampNum(o.hints, 0, 1 << 20, true, 0),
        };
      },
    },
    init(cx, state) {
      ctx = cx;
      st = state;
      ctx.unlocks.add({ level: CHASER.level, id: 'crew:chaser', label: 'Chaser cart 🚜' });
      build();
      // a cart that was out on a job resumes it: sell what it carries, or go home
      place(st.x, st.z, st.heading);
      const home = Math.hypot(st.x - PARK.x, st.z - PARK.z) < 3;
      if (c.units > 1) leave();
      else if (!home) leave();
      else alignTrailer(c.trailer, c.kin.x - Math.sin(c.kin.heading) * TRACTOR.hitchBack, c.kin.z - Math.cos(c.kin.heading) * TRACTOR.hitchBack, c.kin.heading, CHASER.drawbar);
      syncTrailer(c);
      tractor.visible = trailer.visible = st.owned;
      pit = ctx.storage.sinks.find((s) => s.id === 'pit') ?? null;
      const plot = ctx.world.plot('bunkhouse');
      const px = plot.x + BUNK.chaserPad.dx;
      const pz = plot.z + BUNK.chaserPad.dz;
      ctx.pads.add({
        id: 'crew:chaser',
        x: px,
        z: pz,
        icon: '🚜',
        title: () => 'Chaser Cart',
        price: () => (st.owned ? null : CHASER.price),
        locked: () => (ctx.unlocks.level >= CHASER.level ? null : `L${CHASER.level}`),
        visible: () => !st.owned,
        onBuy: () => {
          st.owned = true;
          place(PARK.x, PARK.z, PARK.heading);
          syncTrailer(c);
          tractor.visible = trailer.visible = true;
          showS = 0;
          ctx.sfx.jackpot();
          ctx.fx.juice.shake(0.25);
          ctx.fx.particles.emit('confetti', PARK.x, 3, PARK.z, 50);
          ctx.fx.waves.spawn(PARK.x, PARK.z, 8, 1, 0x8fc8ff, 1);
          ctx.cam.peek(PARK.x, PARK.z - 2, 20, 1.5);
          ctx.hud.banner('CHASER CART!', 'Harvest away: it brings the trailer to you', 'buy');
          ctx.bus.emit('bought', { kind: 'chaser', id: 'chaser', price: CHASER.price });
          ctx.saveNow();
        },
      });
      ctx.bus.on('levelUp', (e) => {
        if (e.level >= CHASER.level && !st.owned && !(st.hints & HINT_UNLOCK)) hintT = 6.5;
      });
      if (ctx.unlocks.level >= CHASER.level && !st.owned && !(st.hints & HINT_UNLOCK)) hintT = 7;
    },
    update(dt) {
      if (!st.owned) return;
      step(dt);
    },
    late(dt) {
      if (hintT > 0) {
        hintT -= dt;
        if (hintT <= 0) {
          st.hints |= HINT_UNLOCK;
          const plot = ctx.world.plot('bunkhouse');
          ctx.hud.toast('🚜', 'Chaser cart for sale at the Bunkhouse!');
          ctx.cam.peek(plot.x + BUNK.chaserPad.dx, plot.z + BUNK.chaserPad.dz, 22, 1.4);
          ctx.fx.waves.spawn(plot.x + BUNK.chaserPad.dx, plot.z + BUNK.chaserPad.dz, 5, 0.9, 0xffd23f, 1);
        }
      }
      const d = crewStore.draft;
      d.chaser.owned = st.owned;
      // not bought yet: its wheel pool stays hidden (8 identity matrices would sit at the origin)
      wheels.mesh.visible = st.owned;
      if (!st.owned) return;
      if (pouring) ctx.fx.juice.pouring = true;
      pouring = false;
      render(dt);
      const [icon, text] = stateText[c.state];
      d.chaser.icon = icon;
      d.chaser.state = text;
      d.chaser.fill = Math.min(1, c.units / Math.max(1, cap()));
    },
    save: () => {
      if (c) {
        st.units = Math.round(c.units * 100) / 100;
        st.value = Math.round(c.value * 100) / 100;
        st.crop = c.crop;
        st.x = Math.round(c.kin.x * 100) / 100;
        st.z = Math.round(c.kin.z * 100) / 100;
        st.heading = Math.round(c.kin.heading * 1000) / 1000;
      }
      return st;
    },
  };
}
