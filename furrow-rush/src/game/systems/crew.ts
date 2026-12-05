// Crew (order 600, DESIGN §16 M2 "crew"): the Bunkhouse (plot `bunkhouse`, L6),
// farmhands that run whole field cycles on their own, tinted ghost machines near
// the camera, the Night Shift track and offline earnings. Hands are capped by the
// fields you own; a new hand takes the field you worked least recently; holding a
// field ring reassigns. The Chaser cart lives in systems/chaser.ts.
import * as THREE from 'three';
import { BUNK, CREW, HANDS, handCycle, handRate, handSpeeds, hireCost, nightCost, nightGate, offlineEarnings, offlineHours, tripSecs, type CrewLevels, type HandSpeeds, type RateField } from '../config/crew';
import { CROPS } from '../config/crops';
import { FIELD_ECON } from '../config/economy';
import { COMBINE, TRACTOR } from '../config/vehicles';
import type { Harvested } from '../bus';
import type { GameCtx } from '../ctx';
import type { Field } from '../field/Field';
import type { OfflineReport, System } from '../registry';
import type { CropId, FieldId, OpId } from '../state';
import { crewStore, type HandView } from '../ui/crewStore';
import { damp, easeOutBack, fmt, wrapAngle } from '../util';
import { alignTrailer, tractrix, type TrailerState } from '../vehicles/hitch';
import { newKin, type KinState } from '../vehicles/kinematics';
import { buildBunkhouse, CABIN, setBunkLights, type BunkRig } from '../vehicles/meshes/bunkhouse';
import { CombineView, TractorView, type ViewInput } from '../vehicles/Vehicle';
import { Wheels } from '../vehicles/wheels';
import { parkPrompt } from '../ui/parkPrompt';
import {
  acrossLen, alongLen, crewDefault, handFromSave, handPose, handStatus, handToSave, newHand, newOut, nextCrop, pickField, pushCrop, sanitizeCrew,
  stepHand, type CrewSlice, type Hand, type HandEnv, type HandPose,
} from './crewModel';

const HINT_UNLOCK = 1;
const HINT_HOLD = 2;
const HINT_NIGHT = 4;

interface Ghost {
  kind: 'tractor' | 'combine';
  root: THREE.Object3D;
  mat: THREE.MeshLambertMaterial;
  kin: KinState;
  trailer: TrailerState;
  /** Hand shown (-1: none). */
  hand: number;
  /** 0..1 pop-in scale. */
  show: number;
  lift: number;
  tool: string | null;
  fxT: number;
}

const _v = new THREE.Vector3();

export function crewSystem(): System<CrewSlice> {
  let ctx: GameCtx;
  let st: CrewSlice;
  const hands: Hand[] = [];
  const out = newOut();
  const harvEvt: Harvested = { field: 'f1' as FieldId, crop: 'wheat', units: 0, value: 0 };
  const pose: HandPose = { visible: false, x: 0, z: 0, heading: 0, down: false };
  const lv: CrewLevels = { toolbar: 0, header: 0, engine: 0, tank: 0 };
  let sp: HandSpeeds;
  let env: HandEnv;
  const trips = new Float32Array(8);
  const paused: boolean[] = [];
  let bunk: BunkRig;
  let bx = 0;
  let bz = 0;
  let hireX = 0;
  let hireZ = 0;
  let pop = 0;
  let smokeT = 0;
  let hudT = 0;
  let hintT = -1;
  let tipT = -1;
  let autoT = 0;
  /** Closed by hand at the Bunkhouse: no auto re-open until you drive away. */
  let autoBlock = false;
  const view: ViewInput = { kin: newKin(), lift: 1, onField: true, active: false, time: 0 };
  let wheels: Wheels;
  let tv: TractorView;
  let cv: CombineView;
  const ghosts: Ghost[] = [];
  let report: OfflineReport | null = null;
  let unlockedSeen = false;
  /** Rolling 5-minute earnings, 10 s buckets: the player's own and the crew's (you vs crew). */
  const youB = new Float64Array(30);
  const crewB = new Float64Array(30);
  let bucketT = 0;
  let bucketI = 0;
  let bucketsFilled = 1;
  let autoPickT = 0;
  /** Long-press on a field ring. */
  let press: { id: number; x: number; y: number; field: FieldId; t0: number } | null = null;

  const unlocked = () => ctx.unlocks.level >= CREW.level;
  const ownedIds = (): FieldId[] => ctx.fields.list.filter((f) => f.owned).map((f) => f.id);
  const fieldName = (id: FieldId | null) => (id ? FIELD_ECON.find((e) => e.id === id)?.name ?? id : 'Bunkhouse');

  function refreshLevels(): void {
    lv.toolbar = ctx.shop.level('toolbar');
    lv.header = ctx.shop.level('header');
    lv.engine = ctx.shop.level('engine');
    lv.tank = ctx.shop.level('tank');
    sp = handSpeeds(lv);
    const pit = ctx.world.pit;
    for (const f of ctx.fields.list) trips[f.index] = tripSecs(f.layout.gate.x, f.layout.gate.z, pit.x, pit.z, lv.engine);
  }

  function yieldMod(f: Field, i: number): number {
    let m = 1;
    const mods = ctx.fields.yieldMods;
    for (let k = 0; k < mods.length; k++) m *= mods[k](f, i);
    return m;
  }

  function cropOk(c: CropId, f: Field): boolean {
    const d = CROPS[c];
    if (!d || d.level > ctx.unlocks.level || !ctx.unlocks.has('crop:' + c)) return false;
    return d.seed * f.cells <= ctx.economy.money;
  }

  function histOf(f: Field): CropId[] {
    let h = st.hist[f.id];
    if (!h) {
      h = [f.lastCrop];
      st.hist[f.id] = h;
    }
    return h;
  }

  function rateField(f: Field): RateField {
    return { cells: f.cells, along: alongLen(f), across: acrossLen(f), trip: trips[f.index] };
  }

  /** Expected $/s of a hand on its field (average over its crop rotation). `steady`:
   * without short-lived price mods (golden hour, hot crop) for hours-long offline pay. */
  function rateOf(h: Hand, steady = false): number {
    if (!h.field) return 0;
    const f = ctx.fields.byId[h.field];
    if (!f?.owned) return 0;
    const hist = histOf(f);
    const crops = hist.length ? hist : ['wheat'];
    let r = 0;
    for (const c of crops) {
      const d = CROPS[c] ?? CROPS.wheat;
      r += handRate(rateField(f), d, steady ? ctx.economy.steadyPrice(d.id) : ctx.economy.price(d.id), lv);
    }
    return r / crops.length;
  }

  /** $ one cycle makes on a field (the rotation's average), for "the least valuable field". */
  function cycleValue(f: Field): number {
    const hist = histOf(f);
    let v = 0;
    for (const c of hist) {
      const d = CROPS[c] ?? CROPS.wheat;
      v += handCycle(rateField(f), d, ctx.economy.steadyPrice(d.id), lv).net;
    }
    return hist.length ? v / hist.length : 0;
  }

  /** The field a new (or waiting) hand may take now, or null. */
  function freeField(): FieldId | null {
    const taken = new Set<string>();
    for (const h of hands) if (h.field) taken.add(h.field);
    const value: Record<string, number> = {};
    for (const f of ctx.fields.list) if (f.owned) value[f.id] = cycleValue(f);
    return pickField(ownedIds(), taken, st.last, { value, bought: st.bought, now: ctx.clock.farm, freshSecs: CREW.freshBuySecs, busySecs: CREW.busySecs });
  }

  // ---- hiring, moving and the Night Shift -----------------------------------

  function hire(): void {
    const n = hands.length;
    const field = freeField();
    const h = newHand(field);
    h.auto = !field;
    hands.push(h);
    paused.push(false);
    const who = HANDS[n];
    pop = 1;
    ctx.sfx.jackpot();
    ctx.fx.juice.shake(0.22);
    ctx.fx.juice.haptic([30, 30, 50]);
    ctx.fx.particles.emit('confetti', bx, 3.5, bz, 40);
    ctx.fx.particles.emit('sparkle', bx, 2.5, bz + CABIN.d / 2, 16);
    ctx.hud.banner('FARMHAND HIRED!', field ? `${who.avatar} ${who.name} runs ${fieldName(field)}` : `${who.avatar} ${who.name} takes the next free field`, 'buy');
    if (field) {
      const f = ctx.fields.byId[field];
      // show where the new hand starts work
      ctx.cam.peek(f.cx, f.cz, 24 + f.radius * 0.5, 1.6);
      ctx.fx.waves.spawn(f.cx, f.cz, f.radius * 1.2, 1.2, 0x8fc8ff, 1);
    }
    ctx.bus.emit('bought', { kind: 'hand', id: 'hand' + (n + 1), price: hireCost(n) ?? 0 });
    if (!(st.hints & HINT_HOLD)) tipT = 4.5;
    ctx.saveNow();
    publish();
  }

  function resetHand(h: Hand): void {
    h.op = null;
    h.mode = 'rest';
    h.timer = 0;
    h.strip = 0;
    h.prev = 0;
    h.pos = 0;
    h.col = 0;
    h.checked = false;
  }

  /** Put hand i on a field (swapping with the hand there), or send it home (null). */
  function assign(i: number, field: FieldId | null): void {
    const h = hands[i];
    if (!h || h.field === field) return;
    if (field && !ctx.fields.byId[field]?.owned) return;
    const other = field ? hands.findIndex((x) => x.field === field) : -1;
    if (other >= 0) {
      if (!h.field) flush(other, hands[other].field);
      hands[other].field = h.field;
      resetHand(hands[other]);
    }
    if (!field) flush(i, h.field);
    h.field = field;
    // a hand you place (or send to rest) stays where you put it
    h.auto = false;
    if (other >= 0) hands[other].auto = false;
    resetHand(h);
    const who = HANDS[i];
    ctx.sfx.pop();
    ctx.fx.juice.haptic(20);
    if (field) {
      const f = ctx.fields.byId[field];
      ctx.fx.overlay.text(f.cx, 3.4, f.cz, `${who.avatar} ${who.name} on it!`, 'info');
      ctx.fx.waves.spawn(f.cx, f.cz, f.radius, 0.9, 0x8fc8ff, 1);
    } else ctx.hud.toast(who.avatar, `${who.name} rests at the Bunkhouse`);
    const sh = crewStore.draft.sheet;
    if (sh) sh.pick = -1;
    ctx.saveNow();
    publish();
  }

  function buyNight(): void {
    const from = offlineHours(st.night);
    st.night = Math.min(CREW.offline.maxLevel, st.night + 1);
    const max = st.night >= CREW.offline.maxLevel;
    ctx.sfx.upgrade();
    ctx.fx.juice.shake(0.15);
    ctx.fx.particles.emit('confetti', bx, 3, bz, 24);
    ctx.hud.stamp(`NIGHT SHIFT ${from} h → ${offlineHours(st.night)} h!${max ? ' MAX' : ''}`, 'upgrade');
    ctx.bus.emit('upgraded', { track: 'night', level: st.night, max });
    if (!(st.hints & HINT_NIGHT)) {
      st.hints |= HINT_NIGHT;
      ctx.hud.toast('🌙', `Your crew works ${offlineHours(st.night)} h while you're away`);
    }
    ctx.saveNow();
    publish();
  }

  // ---- crew sales -------------------------------------------------------------

  /** A hand leaving its field for the Bunkhouse sells what it has on board right away. */
  function flush(i: number, from: FieldId | null): void {
    const h = hands[i];
    if (!h || h.tank <= 0.01) return;
    out.soldUnits = h.tank;
    out.soldValue = h.value;
    out.soldCrop = h.crop;
    h.tank = 0;
    h.value = 0;
    sale(i, from ? ctx.fields.byId[from] ?? null : null);
    out.soldUnits = 0;
    out.soldValue = 0;
  }

  function sale(i: number, f: Field | null): void {
    const crop = out.soldCrop ?? f?.lastCrop ?? 'wheat';
    const gross = ctx.economy.saleValue(out.soldValue, crop);
    const net = gross * (1 - CREW.wage);
    if (!(net > 0)) return;
    ctx.economy.earn(net, 'crew');
    const s = ctx.economy.s;
    s.sold[crop] = (s.sold[crop] ?? 0) + out.soldUnits;
    hands[i].earned += net;
    st.earned += net;
    const pit = ctx.world.pit;
    ctx.bus.emit('sold', { money: net, units: out.soldUnits, crop, x: pit.x, z: pit.z, done: true, src: 'crew' });
    const who = HANDS[i];
    crewStore.draft.pop = { id: crewStore.nextId(), text: `${who.avatar} +$${fmt(net)}` };
    // on screen: the money pops over the field and flies to the counter
    const look = ctx.cam.look;
    if (f && Math.hypot(f.cx - look.x, f.cz - look.z) < f.radius + 30) {
      ctx.fx.overlay.text(f.cx, 3.6, f.cz, `${who.avatar} +$${fmt(net)}`, 'gold');
      ctx.fx.coins.toCounter(_v.set(f.cx, 1.5, f.cz), ctx.camera, 4, ctx.clock.real);
    }
    ctx.sfx.coin();
    publish();
  }

  // ---- offline earnings ---------------------------------------------------------

  function collect(): void {
    if (st.pending > 0) {
      ctx.economy.earn(st.pending, 'crew-offline');
      st.earned += st.pending;
      st.pending = 0;
    }
    report = null;
    ctx.saveNow();
  }

  function buildReport(away: number): OfflineReport | null {
    const working = hands.filter((h) => h.field && ctx.fields.byId[h.field]?.owned);
    if (!working.length && st.pending <= 0) return null;
    const rates = hands.map((h) => rateOf(h, true));
    const r = offlineEarnings(rates, away, st.night);
    const total = rates.reduce((a, b) => a + b, 0);
    const lines: OfflineReport['lines'] = [];
    hands.forEach((h, i) => {
      if (!h.field || rates[i] <= 0 || total <= 0) return;
      const who = HANDS[i];
      lines.push({ icon: who.avatar, text: `${who.name} ran ${fieldName(h.field)}: +$${fmt((r.coins * rates[i]) / total)}` });
    });
    const H = offlineHours(st.night);
    const capped = away > r.secs + 1;
    const hh = Math.floor(r.secs / 3600);
    const mm = Math.floor((r.secs % 3600) / 60);
    if (r.coins > 0) lines.push({ icon: '🌙', text: capped ? `Night shift full: ${H} h at ${Math.round(CREW.offline.share * 100)}% pay` : `${hh ? hh + ' h ' : ''}${mm} min at ${Math.round(CREW.offline.share * 100)}% pay` });
    if (capped && st.night < CREW.offline.maxLevel) lines.push({ icon: '💡', text: `Night Shift at the Bunkhouse adds +${CREW.offline.hoursPer} h` });
    st.pending += r.coins;
    if (st.pending <= 0) return null;
    return { lines, coins: st.pending, xp: 0, collect };
  }

  // ---- ghost machines ----------------------------------------------------------

  function ghostMat(): THREE.MeshLambertMaterial {
    return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.84, emissive: 0x6688aa, emissiveIntensity: 0.18 });
  }

  function tint(obj: THREE.Object3D, mat: THREE.Material): void {
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = mat;
        o.castShadow = false;
      }
    });
  }

  function buildGhosts(): void {
    wheels = new Wheels(ctx.scene, 12);
    wheels.mesh.castShadow = false;
    wheels.mesh.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.84 });
    tv = new TractorView(ctx.scene, wheels);
    cv = new CombineView(ctx.scene, wheels);
    const tm = ghostMat();
    const cm = ghostMat();
    tint(tv.rig.root, tm);
    tint(tv.seeder, tm);
    tint(tv.flyer, tm);
    tint(cv.rig.root, cm);
    tv.rig.root.visible = false;
    tv.seeder.visible = false;
    cv.rig.root.visible = false;
    ghosts.push({ kind: 'tractor', root: tv.rig.root, mat: tm, kin: newKin(), trailer: { x: 0, z: 0, heading: 0 }, hand: -1, show: 0, lift: 1, tool: null, fxT: 0 });
    ghosts.push({ kind: 'combine', root: cv.rig.root, mat: cm, kin: newKin(), trailer: { x: 0, z: 0, heading: 0 }, hand: -1, show: 0, lift: 1, tool: null, fxT: 0 });
    applyWidths();
  }

  function applyWidths(): void {
    if (!tv) return;
    tv.setWidth(sp.tillW, false);
    cv.setWidth(sp.harvestW, false);
    cv.setTank(lv.tank);
  }

  /** Line point -> machine pivot (the combine's header leads, tractor tools trail). */
  function pivotOffset(g: Ghost): number {
    if (g.kind === 'combine') return -COMBINE.headerFwd;
    return g.tool === 'seeder' ? TRACTOR.hitchBack + TRACTOR.seederLen : TRACTOR.cultivatorBack;
  }

  function updateGhost(g: Ghost, dt: number): void {
    const look = ctx.cam.look;
    // the nearest working hand of this machine type near the camera
    let best = -1;
    let bd = CREW.ghostRange * CREW.ghostRange;
    for (let i = 0; i < hands.length; i++) {
      const h = hands[i];
      if (!h.field || !h.op) continue;
      if ((h.op === 'harvest') !== (g.kind === 'combine')) continue;
      const f = ctx.fields.byId[h.field];
      handPose(h, f, pose);
      if (!pose.visible) continue;
      let d = (pose.x - look.x) ** 2 + (pose.z - look.z) ** 2;
      if (i === g.hand) d *= 0.6;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    const k = g.kin;
    if (best !== g.hand) {
      if (g.hand >= 0 && g.show > 0) {
        // shrink the old one away first
        g.show = Math.max(0, g.show - dt * 4);
        if (g.show <= 0) g.hand = -1;
      } else {
        g.hand = best;
        g.show = 0;
        if (best >= 0) {
          const h = hands[best];
          handPose(h, ctx.fields.byId[h.field!], pose);
          g.tool = h.op === 'sow' ? 'seeder' : h.op === 'cultivate' ? 'cultivator' : null;
          const off = pivotOffset(g);
          k.x = pose.x + Math.sin(pose.heading) * off;
          k.z = pose.z + Math.cos(pose.heading) * off;
          k.heading = pose.heading;
          k.speed = 0;
          alignTrailer(g.trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, k.heading, TRACTOR.seederLen);
          ctx.fx.particles.emit('dust', k.x, 0.5, k.z, 8);
          ctx.fx.particles.emit('sparkle', k.x, 1.5, k.z, 6);
          g.mat.color.setHex(HANDS[best].tint);
        }
      }
    } else if (g.hand >= 0) g.show = Math.min(1, g.show + dt * 3);
    const gh = g.hand >= 0 ? hands[g.hand] : null;
    if (gh?.field) handPose(gh, ctx.fields.byId[gh.field], pose);
    else pose.visible = false;
    const on = g.hand >= 0 && g.show > 0;
    if (!on) {
      g.root.visible = false;
      if (g.kind === 'tractor') tv.seeder.visible = false;
      return;
    }
    const h = hands[g.hand];
    const tool = h.op === 'sow' ? 'seeder' : h.op === 'cultivate' ? 'cultivator' : null;
    if (pose.visible) {
      if (g.kind === 'tractor' && tool !== g.tool) {
        g.tool = tool;
        ctx.sfx.clang();
        ctx.fx.particles.emit('sparkle', k.x, 1.2, k.z, 6);
      }
      const off = pivotOffset(g);
      const tx = pose.x + Math.sin(pose.heading) * off;
      const tz = pose.z + Math.cos(pose.heading) * off;
      const jump = Math.hypot(tx - k.x, tz - k.z);
      const px = k.x;
      const pz = k.z;
      const ph = k.heading;
      if (jump > 4) {
        // a new pass starts over at the first strip: poof there
        ctx.fx.particles.emit('dust', k.x, 0.5, k.z, 6);
        k.x = tx;
        k.z = tz;
        k.heading = pose.heading;
        alignTrailer(g.trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, k.heading, TRACTOR.seederLen);
        ctx.fx.particles.emit('dust', k.x, 0.5, k.z, 6);
        g.show = 0.3;
      } else {
        const a = damp(12, dt);
        k.x += (tx - k.x) * a;
        k.z += (tz - k.z) * a;
        k.heading = wrapAngle(k.heading + wrapAngle(pose.heading - k.heading) * a);
      }
      k.speed = dt > 0 ? Math.min(12, Math.hypot(k.x - px, k.z - pz) / dt) : 0;
      k.yawRate = dt > 0 ? wrapAngle(k.heading - ph) / dt : 0;
      k.accel = 0;
    } else k.speed = 0;
    g.lift += ((pose.visible && pose.down ? 0 : 1) - g.lift) * damp(8, dt);
    g.root.visible = true;
    const s = easeOutBack(Math.min(1, g.show));
    g.root.scale.setScalar(Math.max(0.01, s));
    const time = ctx.clock.time;
    if (g.kind === 'tractor') {
      tv.showTool(g.tool);
      tv.seeder.scale.setScalar(Math.max(0.01, s));
      if (g.tool === 'seeder') tractrix(g.trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, TRACTOR.seederLen);
      view.kin = k;
      view.lift = g.lift;
      view.time = time;
      tv.update(dt, view, g.trailer, g.tool);
      tv.rig.root.updateMatrixWorld();
      tv.seeder.updateMatrixWorld();
    } else {
      view.kin = k;
      view.lift = g.lift;
      view.time = time;
      cv.update(dt, view, sp.cap > 0 ? h.tank / sp.cap : 0, 0, 1);
      cv.rig.root.updateMatrixWorld();
    }
    // a little work dust while cutting / tilling (rate limited)
    g.fxT -= dt;
    if (pose.down && g.fxT <= 0 && k.speed > 0.5) {
      g.fxT = 0.14;
      const lx = pose.x + (Math.random() - 0.5) * h.w;
      const lz = pose.z + (Math.random() - 0.5) * h.w;
      if (h.op === 'cultivate') ctx.fx.particles.emit('clod', lx, 0.2, lz, 2);
      else if (h.op === 'sow') ctx.fx.particles.emit('seed', lx, 0.35, lz, 1);
      else ctx.fx.particles.emit('chaff', k.x - Math.sin(k.heading) * 4.6, 1, k.z - Math.cos(k.heading) * 4.6, 2);
    }
    ctx.fx.anchors.set('crewghost:' + g.kind, k.x, g.kind === 'combine' ? 6.2 : 4.4, k.z);
  }

  // ---- long-press a field ring --------------------------------------------------

  function ringAt(x: number, y: number): FieldId | null {
    const els = document.querySelectorAll<HTMLElement>('[data-field]');
    for (const el of els) {
      const c = el.firstElementChild;
      if (!c || el.style.visibility === 'hidden') continue;
      const r = c.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) {
        const id = el.dataset.field as FieldId;
        if (ctx.fields.byId[id]?.owned) return id;
      }
    }
    return null;
  }

  const onDown = (e: PointerEvent) => {
    if (!ctx || !unlocked() || press) return;
    if (e.target instanceof Element && e.target.closest('[data-ui]')) return;
    const field = ringAt(e.clientX, e.clientY);
    if (!field) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, field, t0: performance.now() };
    crewStore.draft.hold = { x: e.clientX, y: e.clientY, id: crewStore.nextId() };
    crewStore.flush();
  };
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 14) cancelPress();
  };
  const onUp = (e: PointerEvent) => {
    if (press && e.pointerId === press.id) cancelPress();
  };
  function cancelPress(): void {
    press = null;
    if (crewStore.draft.hold) {
      crewStore.draft.hold = null;
      crewStore.flush();
    }
  }

  function openSheet(mode: 'list' | 'field', field: FieldId | null, auto: boolean): void {
    crewStore.draft.sheet = { mode, field, auto, pick: -1 };
    publish();
  }

  function showBunkhouse(): void {
    crewStore.draft.sheet = null;
    ctx.cam.peek(bx, bz - 2, 26, 1.8);
    ctx.fx.waves.spawn(hireX, hireZ, 5, 0.9, 0xffd23f, 1);
    publish();
  }

  // ---- HUD -----------------------------------------------------------------------

  function publish(): void {
    const d = crewStore.draft;
    d.unlocked = unlocked();
    d.level = CREW.level;
    const owned = ctx.fields.list.filter((f) => f.owned);
    d.cap = Math.min(CREW.hire.length, owned.length);
    d.nextCost = hands.length < CREW.hire.length ? hireCost(hands.length) : null;
    let total = 0;
    const views: HandView[] = [];
    hands.forEach((h, i) => {
      const f = h.field ? ctx.fields.byId[h.field] : null;
      const stt = handStatus(h, f, f ? trips[f.index] : 0);
      const r = rateOf(h) * 60;
      total += r;
      const who = HANDS[i];
      views.push({ idx: i, name: who.name, avatar: who.avatar, color: who.css, field: h.field, fieldName: fieldName(h.field), icon: paused[i] ? '👋' : stt.icon, status: paused[i] ? `All yours! · ${stt.text}` : stt.text, pct: stt.pct, rate: r, earned: h.earned, paused: paused[i] });
    });
    d.hands = views;
    d.rate = total;
    let you = 0;
    let crew = 0;
    for (let k = 0; k < youB.length; k++) {
      you += youB[k];
      crew += crewB[k];
    }
    const mins = (Math.max(1, bucketsFilled - 1) * 10 + bucketT) / 60;
    d.you = you / mins;
    d.crewReal = crew / mins;
    d.earned = st.earned;
    d.fields = owned.map((f) => ({ id: f.id, name: fieldName(f.id), hand: hands.findIndex((h) => h.field === f.id) }));
    d.tags = views.filter((v) => v.field).map((v) => ({ id: v.field!, avatar: v.avatar, color: v.color, text: v.paused ? 'All yours!' : `${v.name} ${v.icon}`, paused: v.paused }));
    d.night = st.night;
    d.nightMax = CREW.offline.maxLevel;
    d.hours = offlineHours(st.night);
    d.nudge = d.unlocked && hands.length === 0;
    d.ghosts = ghosts.filter((g) => g.hand >= 0 && g.root.visible).map((g) => ({ key: 'crewghost:' + g.kind, avatar: HANDS[g.hand].avatar, name: HANDS[g.hand].name, color: HANDS[g.hand].css }));
    crewStore.flush();
  }

  // ---- system -------------------------------------------------------------------

  return {
    id: 'crew',
    order: 600,
    slice: {
      def: crewDefault,
      sanitize: (raw) => sanitizeCrew(raw, CREW.hire.length),
    },
    init(c, state) {
      ctx = c;
      st = state;
      crewStore.reset();
      parkPrompt.hide('crew');
      ctx.unlocks.add({ level: CREW.level, id: 'crew:hands', label: 'Farmhands 👷 + offline pay' });
      for (let l = 1; l <= CREW.offline.maxLevel; l++) {
        if (nightGate(l) > CREW.level) ctx.unlocks.add({ level: nightGate(l), id: `crew:night${l}`, label: `Night Shift ${offlineHours(l)} h 🌙` });
      }
      refreshLevels();
      for (const s of st.hands) {
        hands.push(handFromSave(s));
        paused.push(false);
      }
      env = {
        width: (op: OpId) => (op === 'harvest' ? sp.harvestW : sp.tillW),
        speed: (op: OpId) => (op === 'harvest' ? sp.harvest : sp.till),
        cap: () => sp.cap,
        tripSecs: (f) => trips[f.index],
        price: (crop) => ctx.economy.price(crop),
        chooseCrop: (f) => nextCrop(histOf(f), (cr) => cropOk(cr, f)),
        yieldMod,
      };
      // the Bunkhouse on its plot
      const plot = ctx.world.plot('bunkhouse');
      bx = plot.x + BUNK.house.dx;
      bz = plot.z + BUNK.house.dz;
      bunk = buildBunkhouse();
      bunk.root.position.set(bx, 0, bz);
      ctx.scene.add(bunk.root);
      bunk.root.updateMatrixWorld(true);
      ctx.world.colliders.addBox(bx, bz, CABIN.w / 2 + 0.3, CABIN.d / 2 + 0.3);
      ctx.world.colliders.addCircle(bx + CABIN.w / 2 + 1.4, bz + CABIN.d / 2 + 1.1, 0.35);
      hireX = plot.x + BUNK.hirePad.dx;
      hireZ = plot.z + BUNK.hirePad.dz;
      ctx.pads.add({
        id: 'crew:hire',
        x: hireX,
        z: hireZ,
        icon: '👷',
        title: () => (hands.length >= CREW.hire.length ? 'Crew full' : `Hire ${HANDS[hands.length].name}`),
        price: () => (hands.length >= CREW.hire.length ? null : hireCost(hands.length)),
        locked: () => (!unlocked() ? `L${CREW.level}` : hands.length >= ctx.fields.list.filter((f) => f.owned).length ? 'buy a field' : null),
        visible: () => true,
        onBuy: hire,
      });
      ctx.pads.add({
        id: 'crew:night',
        x: plot.x + BUNK.nightPad.dx,
        z: plot.z + BUNK.nightPad.dz,
        icon: '🌙',
        title: () => (st.night >= CREW.offline.maxLevel ? `Night Shift ${offlineHours(st.night)} h` : `Night Shift ${offlineHours(st.night + 1)} h`),
        price: () => (st.night >= CREW.offline.maxLevel ? null : nightCost(st.night)),
        locked: () =>
          !unlocked() ? `L${CREW.level}` : !hands.length ? 'hire first' : st.night < CREW.offline.maxLevel && ctx.unlocks.level < nightGate(st.night + 1) ? `L${nightGate(st.night + 1)}` : null,
        visible: () => true,
        onBuy: buyNight,
      });
      buildGhosts();
      ctx.bus.on('cellsChanged', (e) => {
        // your own work (hands never emit cells): remember when, and what was sown
        st.last[e.field] = ctx.clock.farm;
        if (e.op === 'sow') {
          const f = ctx.fields.byId[e.field];
          if (f.crop) pushCrop(histOf(f), f.crop);
        }
      });
      ctx.bus.on('bought', (e) => {
        if (e.kind === 'field') st.bought[e.id] = ctx.clock.farm;
      });
      ctx.bus.on('earned', (e) => {
        if (e.src === 'crew') crewB[bucketI] += e.amount;
        else if (e.src !== 'crew-offline' && e.src !== 'goal') youB[bucketI] += e.amount;
      });
      ctx.bus.on('upgraded', (e) => {
        if (e.track === 'night') return;
        refreshLevels();
        applyWidths();
      });
      ctx.bus.on('levelUp', (e) => {
        if (e.level >= CREW.level && !(st.hints & HINT_UNLOCK)) hintT = 3.4;
      });
      crewStore.actions = {
        open: () => openSheet('list', null, false),
        close: () => {
          if (crewStore.draft.sheet) autoBlock = true;
          crewStore.draft.sheet = null;
          ctx.sfx.pop();
          publish();
        },
        pick: (i) => {
          const sh = crewStore.draft.sheet;
          if (!sh) return;
          sh.pick = sh.pick === i ? -1 : i;
          ctx.sfx.pop();
          publish();
        },
        assign,
        showBunkhouse,
      };
      // an M1 save already past L6 still gets the discovery moment
      if (unlocked() && !(st.hints & HINT_UNLOCK)) hintT = 4;
      unlockedSeen = unlocked();
      window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
      window.addEventListener('pointermove', onMove, { capture: true, passive: true });
      window.addEventListener('pointerup', onUp, { capture: true, passive: true });
      window.addEventListener('pointercancel', onUp, { capture: true, passive: true });
      publish();
    },
    update(dt) {
      bucketT += dt;
      if (bucketT >= 10) {
        bucketT = 0;
        bucketI = (bucketI + 1) % youB.length;
        youB[bucketI] = 0;
        crewB[bucketI] = 0;
        if (bucketsFilled < youB.length) bucketsFilled++;
      }
      // a hand hired while every free field was fresh waits, then takes one
      autoPickT -= dt;
      if (autoPickT <= 0) {
        autoPickT = 2;
        for (let i = 0; i < hands.length; i++) {
          const h = hands[i];
          if (h.field || !h.auto) continue;
          const id = freeField();
          if (!id) break;
          h.field = id;
          h.auto = false;
          resetHand(h);
          const f = ctx.fields.byId[id];
          ctx.fx.overlay.text(f.cx, 3.4, f.cz, `${HANDS[i].avatar} ${HANDS[i].name} on it!`, 'info');
          ctx.hud.toast(HANDS[i].avatar, `${HANDS[i].name} now runs ${fieldName(id)}`);
          publish();
        }
      }
      const claimed = ctx.fields.claimed;
      claimed.clear();
      const av = ctx.garage.active();
      for (let i = 0; i < hands.length; i++) {
        const h = hands[i];
        if (!h.field) continue;
        const f = ctx.fields.byId[h.field];
        if (!f || !f.owned) {
          flush(i, f ? f.id : null);
          h.field = null;
          continue;
        }
        claimed.add(f.id);
        // you drive in: the hand steps aside until you leave
        const stop = av.fieldId === f.id;
        if (stop !== paused[i]) {
          paused[i] = stop;
          if (stop && h.op && h.mode !== 'trip') {
            for (const g of ghosts)
              if (g.hand === i && g.root.visible) ctx.fx.overlay.text(g.kin.x, 4.5, g.kin.z, `👋 ${HANDS[i].name}: all yours!`, 'info');
          }
        }
        if (stop) continue;
        stepHand(h, f, env, dt, out);
        if (out.seedCost > 0) ctx.economy.spendUpTo(out.seedCost);
        if (out.units > 0) {
          ctx.economy.s.harvested += out.units;
          // the Almanac and trophies count crew harvests (no cellsChanged: no combo)
          const crop = f.crop ?? f.lastCrop;
          if (crop) {
            harvEvt.field = f.id;
            harvEvt.crop = crop;
            harvEvt.units = out.units;
            harvEvt.value = out.units * ctx.economy.price(crop);
            ctx.bus.emit('harvested', harvEvt);
          }
        }
        if (out.op === 'sow' && out.cells > 0 && f.crop) pushCrop(histOf(f), f.crop);
        if (out.finished === 'harvest') {
          // the hand closed the cycle: no grade bonus carries over
          f.gradeTill = null;
          f.gradeSow = null;
          f.gradeBonus = 0;
          f.cycleValue = 0;
          f.gradeOp = null;
          f.swept = 0;
          f.changed = 0;
        }
        if (out.soldUnits > 0) sale(i, f);
      }
    },
    late(dt) {
      const time = ctx.clock.time;
      // the Bunkhouse: lit bunks, smoke while the crew works, a fluttering pennant
      pop = Math.max(0, pop - dt * 0.8);
      setBunkLights(bunk, hands.length, pop, time);
      bunk.pennant.rotation.y = -0.6 + Math.sin(time * 1.3) * 0.35;
      bunk.pennant.scale.set(1 + Math.sin(time * 7.3) * 0.06, 1, 1);
      smokeT -= dt;
      if (hands.length > 0 && smokeT <= 0) {
        smokeT = 0.55;
        const p = bunk.chimney;
        ctx.fx.particles.emit('exhaust', bx + p.x, p.y + 0.2, bz + p.z, 1);
      }
      for (const g of ghosts) updateGhost(g, dt);
      wheels.update();
      for (const h of hands) {
        if (!h.field) continue;
        const f = ctx.fields.byId[h.field];
        ctx.fx.anchors.set('crew:' + h.field, f.cx, 2.2, f.cz);
      }
      // the discovery moment when the crew unlocks
      if (!unlockedSeen && unlocked()) {
        unlockedSeen = true;
        publish();
      }
      if (hintT > 0) {
        hintT -= dt;
        if (hintT <= 0) {
          st.hints |= HINT_UNLOCK;
          ctx.hud.toast('👷', 'Farmhands! Hire one at the Bunkhouse');
          showBunkhouse();
        }
      }
      if (tipT > 0) {
        tipT -= dt;
        if (tipT <= 0) {
          st.hints |= HINT_HOLD;
          ctx.hud.toast('👆', 'Hold a field ring to move your crew');
        }
      }
      // long-press: open "who runs this field?"
      if (press && performance.now() - press.t0 >= CREW.holdSecs * 1000) {
        const id = press.field;
        cancelPress();
        ctx.sfx.pop();
        ctx.fx.juice.haptic(35);
        openSheet('field', id, false);
      }
      // parked at the Bunkhouse: the crew sheet slides up; driving off closes it
      const k = ctx.garage.active().kin;
      const near = unlocked() && Math.hypot(k.x - bx, k.z - (bz - 4)) < 9;
      const sh = crewStore.draft.sheet;
      if (!near) autoBlock = false;
      // parked there: a "tap to open" bubble, never a sheet sliding up under the thumb
      if (near && k.speed < 0.6 && !sh && !autoBlock) {
        autoT += dt;
        if (autoT > 0.7) {
          ctx.fx.anchors.set('park', k.x, 5, k.z);
          parkPrompt.show({ id: 'crew', icon: '👷', text: 'Bunkhouse', open: () => openSheet('list', null, true) });
        }
      } else autoT = 0;
      if (!near || sh) parkPrompt.hide('crew');
      if (sh && (k.speed > 2.5 || (sh.auto && !near))) {
        crewStore.draft.sheet = null;
        publish();
      }
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish();
      }
    },
    offline(): OfflineReport | null {
      if (ctx.flags.fresh || ctx.flags.bench) return null;
      // the true time away, read at load or tab return (the clock catch-up is capped at
      // 8 h; Night Shift may allow more). Never the live savedAt: a save made while
      // the game starts up would reset it.
      const away = ctx.clock.away > 0 ? ctx.clock.awayRaw : 0;
      if (away < CREW.offline.minSecs && st.pending <= 0) return null;
      report = buildReport(away);
      return report;
    },
    save: () => ({ ...st, hands: hands.map(handToSave) }),
    dispose() {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('pointermove', onMove, { capture: true });
      window.removeEventListener('pointerup', onUp, { capture: true });
      window.removeEventListener('pointercancel', onUp, { capture: true });
    },
  };
}
