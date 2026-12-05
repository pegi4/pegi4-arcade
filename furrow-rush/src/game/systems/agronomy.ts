// Agronomy (order 250, M2): weeds, the Sprayer, the Spreader, crop rotation and
// Sunflower (DESIGN §16 "agronomy").
//  - Weeds (L4): at 30% growth an unsprayed field gets value-noise blobs on 20% of its
//    cells (WEEDY: purple tint + thistle meshes) that spread by 5% of the field a
//    minute; a weedy cell yields x0.4 (yield mod).
//  - Sprayer (L4, $3k at the Chem Shed): a tractor implement the field racks hand out
//    while weeds are present (the rack glows, a hint chip says where). 12 m booms
//    unfold with a hydraulic hiss; spraying clears weeds and protects until harvest.
//  - Spreader (L9): FERT for x1.3 yield at $0.60 a cell; the soil darkens.
//  - Rotation (L3): a different crop than last cycle +10%; the same crop 3 times in a
//    row -20% ("tired soil"), which fertilizer cancels.
//  - Sunflower (L9) through registerCrop; its heads turn to the sun in the crop shader.
// Inits before the fields system (so a saved sunflower field loads) and does its
// field-dependent setup on the first update.
import * as THREE from 'three';
import { AG_HINT, AG_HUD_SECS, AG_PAL, AG_UNLOCKS, ROTATION, SPRAYER, SPREADER, SUNFLOWER, SUN_DIR, WEEDS } from '../config/agronomy';
import { CROPS } from '../config/crops';
import { FIELD_ECON } from '../config/economy';
import { AgroSfx } from '../audio/agronomySfx';
import type { GameCtx, PadHandle } from '../ctx';
import { Agronomy, defSlice, newRot, sanitizeSlice, type AgroSlice } from '../field/agronomy';
import { registerCropGeo } from '../field/cropGeo';
import { sunflowerGeo } from '../field/cropGeo.sunflower';
import type { Field } from '../field/Field';
import { RackGlow, WeedMesh } from '../fx/weeds';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { STAGE, type FieldId } from '../state';
import { agroStore, type AgroHintView, type WeedBadgeView } from '../ui/agronomyStore';
import { damp, easeOutBack, fmt } from '../util';
import { merge } from '../vehicles/meshes/parts';
import { buildSpreader, DISCS, spreaderGeo, type SpreaderRig } from '../vehicles/meshes/spreader';
import { BOOM, buildSprayer, setFold, sprayerFoldedGeo, type SprayerRig } from '../vehicles/meshes/sprayer';
import { chemShedGeos, shedLayout, type ShedLayout } from '../world/chemShed';
import { FIELDS } from '../world/layout';
import type { FloatKind } from '../fx/overlay';

const FIELD_IDS = FIELDS.map((f) => f.id);
const NAMES: Record<string, string> = Object.fromEntries(FIELD_ECON.map((e) => [e.id, e.name]));
/** Crop meshes hide past this distance from the camera focus; weeds do too. */
const FAR = 70;
/** The tractor's 3-point mount behind its rear axle (where the M1 cultivator sits). */
const MOUNT_Z = -1.1;
/** Feedback floats batch this long. */
const FLUSH = 0.35;
const WILT_FX_PER_FRAME = 5;

export function agronomySystem(): System<AgroSlice> {
  let ctx: GameCtx;
  let st: AgroSlice;
  let ag: Agronomy;
  let sfx: AgroSfx;
  let ready = false;
  let shed: ShedLayout;
  let sun: THREE.DirectionalLight | null = null;
  const weedMeshes: Array<WeedMesh | null> = [];
  let glow: RackGlow;
  let sprayer: SprayerRig;
  let spreader: SpreaderRig;
  let showSprayer: THREE.Mesh;
  let showSpreader: THREE.Mesh;
  let sprayerPad: PadHandle;
  let spreaderPad: PadHandle;
  /** Per field: growth seen last frame (onset), spreading carry, weeds at onset (spray done stamp). */
  let prevProg: Float32Array;
  let spreadAcc: Float32Array;
  let hadWeeds: Uint8Array;
  let recountI = 0;
  let recountT = 0;
  // boom fold 0 (out) .. 1 (folded), animated from `foldFrom` toward `foldTo`
  let foldT = 1;
  let foldTo = 1;
  let foldFrom = 1;
  let lift = 1;
  let discSpin = 0;
  // feedback batch
  let fbT = 0;
  let fbCleared = 0;
  let fbSaved = 0;
  let fbFert = 0;
  let fbCost = 0;
  let yieldT = 0;
  let hudT = 0;
  let wiltFx = 0;
  /** Delayed one-time intros (seconds until shown; < 0 idle). */
  let introT = -1;
  let introLevel = 0;
  let peekT = -1;
  let buyHint = false;
  const badges: WeedBadgeView[] = [];

  const level = () => ctx.unlocks.level;
  const seen = (bit: number) => (st.seen & bit) !== 0;
  const mark = (bit: number) => {
    st.seen |= bit;
  };
  const tractor = () => ctx.garage.get('tractor');

  function weedsOn(): boolean {
    return level() >= WEEDS.level;
  }

  /** Crop value of one unit on a field right now (for $ floats). */
  function unitValue(f: Field): number {
    return ctx.economy.price(f.crop ?? f.lastCrop) * ctx.economy.comboMult;
  }

  // ---- implements ---------------------------------------------------------------

  function registerImplements(): void {
    ctx.garage.registerImplement({
      id: 'sprayer',
      name: 'Sprayer',
      op: 'spray',
      drawbar: 0,
      workBack: SPRAYER.back,
      width: SPRAYER.width,
      // the rack offers it only where weeds grow (an optional pass)
      wants: (f) => ready && st.sprayer && weedsOn() && ag.weeds[f.index].n > 0,
      flyer: sprayerFoldedGeo(),
    });
    ctx.garage.registerImplement({
      id: 'spreader',
      name: 'Spreader',
      op: 'spread',
      drawbar: 0,
      workBack: SPREADER.back,
      width: SPREADER.width,
      wants: (f) => ready && st.spreader && f.phase() === 'grow' && ag.fertN[f.index] < f.counts[STAGE.SOWN] * SPREADER.offerBelow && ctx.economy.money >= SPREADER.costPerCell * 20,
      flyer: spreaderGeo(),
    });
  }

  function buildRigs(): void {
    const t = tractor();
    sprayer = buildSprayer();
    spreader = buildSpreader();
    for (const r of [sprayer.root, spreader.root]) {
      r.position.set(0, 0, MOUNT_Z);
      r.visible = false;
      if (t) t.root.add(r);
      else ctx.scene.add(r);
    }
    setFold(sprayer, 1);
  }

  // ---- the Chem Shed --------------------------------------------------------------

  function buildShed(): void {
    shed = shedLayout(ctx.world.plot('chemShed'));
    const m = new THREE.Mesh(merge(chemShedGeos(shed, ctx.world.colliders)), MAT.occl);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    ctx.scene.add(m);
    // the machines for sale, parked behind their pads
    showSprayer = new THREE.Mesh(sprayerFoldedGeo(), MAT.std);
    showSpreader = new THREE.Mesh(spreaderGeo(), MAT.std);
    for (const [k, me] of [showSprayer, showSpreader].entries()) {
      const s = shed.shows[k];
      me.position.set(s.x, 0.15, s.z);
      me.rotation.y = Math.PI;
      me.castShadow = true;
      me.updateMatrix();
      me.matrixAutoUpdate = false;
      ctx.scene.add(me);
      ctx.world.colliders.addCircle(s.x, s.z - 0.3, 1.2);
    }
    const p0 = shed.pads[0];
    const p1 = shed.pads[1];
    sprayerPad = ctx.pads.add({
      id: 'agro:sprayer',
      x: p0.x,
      z: p0.z,
      icon: '🧪',
      title: () => 'Sprayer',
      price: () => (st.sprayer ? null : SPRAYER.price),
      locked: () => (level() >= SPRAYER.level ? null : `L${SPRAYER.level}`),
      visible: () => !st.sprayer,
      onBuy: () => bought('sprayer'),
    });
    spreaderPad = ctx.pads.add({
      id: 'agro:spreader',
      x: p1.x,
      z: p1.z,
      icon: '🌱',
      title: () => 'Spreader',
      price: () => (st.spreader ? null : SPREADER.price),
      locked: () => (level() >= SPREADER.level ? null : `L${SPREADER.level}`),
      visible: () => !st.spreader,
      onBuy: () => bought('spreader'),
    });
  }

  function bought(what: 'sprayer' | 'spreader'): void {
    const spray = what === 'sprayer';
    if (spray) st.sprayer = true;
    else st.spreader = true;
    const show = spray ? showSprayer : showSpreader;
    show.visible = false;
    const x = show.position.x;
    const z = show.position.z;
    ctx.sfx.jackpot();
    ctx.sfx.upgrade();
    ctx.fx.juice.shake(0.25);
    ctx.fx.particles.emit('confetti', x, 1.5, z, 40);
    ctx.fx.particles.emit('dust', x, 0.6, z, 10);
    ctx.fx.particles.emit('sparkle', x, 1, z, 16, 0, 0, spray ? AG_PAL.tankBand : AG_PAL.hopper);
    ctx.fx.waves.spawn(x, z, 8, 0.9, spray ? AG_PAL.glow : AG_PAL.hopper, 1);
    ctx.hud.banner(spray ? 'SPRAYER BOUGHT!' : 'SPREADER BOUGHT!', spray ? 'Weedy fields hand it out at their racks' : `Growing fields hand it out: x${SPREADER.yield} yield`, 'buy');
    ctx.hud.stamp(spray ? '12 m BOOMS!' : 'x1.5 YIELD!', 'upgrade');
    mark(spray ? AG_HINT.sprayerBought : AG_HINT.spreaderBought);
    ctx.bus.emit('bought', { kind: 'tool', id: what, price: spray ? SPRAYER.price : SPREADER.price });
    ctx.saveNow();
  }

  // ---- first update: the fields are loaded now ----------------------------------

  function onReady(): void {
    const list = ctx.fields.list;
    prevProg = new Float32Array(list.length);
    spreadAcc = new Float32Array(list.length);
    hadWeeds = new Uint8Array(list.length);
    for (const f of list) {
      ag.recount(f);
      const r = st.rot[f.id];
      ag.rot[f.index] = r ? { ...r } : newRot();
      // growth already past the onset at load: no weeds out of the blue (offline is never punished)
      prevProg[f.index] = growth(f);
      hadWeeds[f.index] = ag.weeds[f.index].n > 0 ? 1 : 0;
      weedMeshes.push(null);
    }
    ag.rotationOn = level() >= ROTATION.level;
    for (const f of list) if (f.crop) ag.onSow(f);
    // an older save already past the unlocks: introduce them once, a moment after load
    if (level() >= ROTATION.level && !seen(AG_HINT.rotation)) queueIntro(level(), 4);
  }

  function growth(f: Field): number {
    return f.crop && f.counts[STAGE.SOWN] > 0 ? f.progress('grow') : 0;
  }

  function queueIntro(lvl: number, delay: number): void {
    introLevel = Math.max(introLevel, lvl);
    introT = delay;
  }

  /** Toasts (and a peek at the Chem Shed) for what just unlocked. */
  function intro(): void {
    const l = introLevel;
    if (l >= ROTATION.level && !seen(AG_HINT.rotation)) {
      mark(AG_HINT.rotation);
      ctx.hud.toast('🔄', `Crop rotation: sow a different crop than last time for +${Math.round(ROTATION.bonus * 100)}% yield!`);
    }
    if (l >= WEEDS.level && !seen(AG_HINT.weedsUnlocked)) {
      mark(AG_HINT.weedsUnlocked);
      ctx.hud.toast('🌿', 'Weeds now sprout on growing fields. The Sprayer is for sale at the Chem Shed!');
      peekT = 1.2;
    }
    if (l >= SUNFLOWER.level && !seen(AG_HINT.sunflower)) {
      mark(AG_HINT.sunflower);
      ctx.hud.toast('🌻', `Sunflower seed unlocked, and the Spreader (x${SPREADER.yield} yield) is for sale at the Chem Shed!`);
      peekT = 1.2;
    }
  }

  // ---- weeds ----------------------------------------------------------------------

  function weedsAppeared(f: Field, n: number): void {
    sfx.alarm();
    ctx.fx.waves.spawn(f.cx, f.cz, f.radius * 1.15, 1.1, AG_PAL.glow, 1);
    ctx.fx.overlay.text(f.cx, 3.2, f.cz, 'WEEDS!', 'weed' as FloatKind, 0.1);
    const ws = ag.weeds[f.index];
    for (let k = 0; k < 8 && ws.n > 0; k++) {
      const i = ws.list[(Math.random() * ws.n) | 0];
      ctx.fx.particles.emit('dust', f.x0 + (i % f.w) + 0.5, 0.4, f.z0 + Math.floor(i / f.w) + 0.5, 2, 0, 0, AG_PAL.weedMist);
    }
    if (!seen(AG_HINT.firstWeeds)) {
      mark(AG_HINT.firstWeeds);
      ctx.hud.toast('🌿', st.sprayer ? `Weeds on ${NAMES[f.id]}! Each weedy cell yields 60% less: spray them.` : `Weeds on ${NAMES[f.id]}! Each weedy cell yields 60% less. Get the Sprayer at the Chem Shed.`);
    }
    hadWeeds[f.index] = 1;
    void n;
  }

  function updateWeeds(f: Field, dt: number): void {
    const i = f.index;
    const g = growth(f);
    const ws = ag.weeds[i];
    if (g <= 0) {
      prevProg[i] = 0;
      spreadAcc[i] = 0;
      hadWeeds[i] = ws.n > 0 ? 1 : 0;
      return;
    }
    // a jump in growth is an offline catch-up (tab came back): never punished with weeds
    const live = g - prevProg[i] < 0.05;
    // farmhands never spray: weeds stay off the fields they run (and never nag the player there)
    const crewed = ctx.fields.claimed.has(f.id);
    if (live && !crewed && weedsOn() && prevProg[i] < WEEDS.onset && g >= WEEDS.onset && ws.n === 0 && ag.sprayN[i] < f.counts[STAGE.SOWN] * 0.5) {
      const n = ag.seedWeeds(f, WEEDS.start, f.index * 7919 + f.cycle * 131 + 17);
      if (n > 0) weedsAppeared(f, n);
    }
    prevProg[i] = g;
    if (ws.n > 0 && weedsOn() && !crewed) {
      spreadAcc[i] += ((f.cells * WEEDS.spreadPerMin) / 60) * dt;
      if (spreadAcc[i] >= 1) {
        const whole = Math.floor(spreadAcc[i]);
        spreadAcc[i] -= whole;
        const added = ag.spreadWeeds(f, whole, Math.random);
        if (added > 0 && near(f)) sfx.pop();
      }
    }
  }

  function near(f: Field): boolean {
    const c = ctx.cam.focus;
    return Math.hypot(f.cx - c.x, f.cz - c.z) - f.radius < 25;
  }

  // ---- rotation -------------------------------------------------------------------

  function rotationCheck(f: Field): void {
    const rec = ag.rot[f.index];
    if (!f.crop || rec.cy === f.cycle) return;
    const r = ag.onSow(f);
    if (r === null || r === 0) return;
    // say it where the seeder is, when it is on this field
    const t = tractor();
    const here = t && t.worker.field === f;
    const x = here ? (t.worker.ax + t.worker.bx) / 2 : f.cx;
    const z = here ? (t.worker.az + t.worker.bz) / 2 : f.cz;
    if (r > 0) {
      ctx.fx.overlay.text(x, 3, z, `🔄 ROTATION +${Math.round(r * 100)}%`, 'perfect', 0.15);
      ctx.fx.particles.emit('sparkle', x, 1, z, 12, 0, 0, 0xb6ff7a);
      sfx.bright();
    } else {
      ctx.fx.overlay.text(x, 3, z, `😴 TIRED SOIL ${Math.round(r * 100)}%`, 'bad', 0.15);
      sfx.sigh();
      if (!seen(AG_HINT.tired)) {
        mark(AG_HINT.tired);
        ctx.hud.toast('😴', st.spreader || level() >= SPREADER.level ? 'Same crop 3 times in a row tires the soil (-20%). Rotate, or fertilize to cancel it.' : 'Same crop 3 times in a row tires the soil (-20%). Rotate crops!');
      }
    }
  }

  // ---- op feedback ----------------------------------------------------------------

  function opFeedback(dt: number): void {
    // this frame's op tallies (the fields system ran the ops after our last update)
    if (ag.spread > 0) {
      const cost = ag.spread * SPREADER.costPerCell;
      fbCost += ctx.economy.spendUpTo(cost);
      fbFert += ag.spread;
    }
    if (ag.cleared > 0) {
      fbCleared += ag.cleared;
      st.weedsCleared += ag.cleared;
    }
    ag.sprayed = 0;
    ag.cleared = 0;
    ag.spread = 0;
    wiltFx = 0;
    fbT += dt;
    if (fbT < FLUSH) return;
    fbT = 0;
    const t = tractor();
    if (!t) return;
    const w = t.worker;
    const x = (w.ax + w.bx) / 2;
    const z = (w.az + w.bz) / 2;
    if (fbCleared > 0) {
      ctx.fx.overlay.text(x, 3.2, z, `🌿 +$${fmt(Math.max(1, Math.round(fbSaved)))} saved`, 'cash');
      fbCleared = 0;
      fbSaved = 0;
    }
    if (fbFert > 0) {
      ctx.fx.overlay.text(x, 3.3, z, `🌱 x1.5`, 'fert' as FloatKind);
      if (fbCost >= 1) ctx.fx.overlay.text(x, 1.6, z, `-$${Math.round(fbCost)} fertilizer`, 'bad', 0.2);
      fbFert = 0;
      fbCost = 0;
    }
  }

  /** While the combine harvests: what weeds cost, what fertilizer and rotation add. */
  function yieldFeedback(dt: number): void {
    yieldT += dt;
    if (yieldT < 0.7) return;
    yieldT = 0;
    const s = ag.stats;
    const c = ctx.garage.get('combine');
    const f = c?.worker.field;
    if (!c || !f || c.worker.op !== 'harvest') {
      s.weedLoss = s.fertGain = s.rotGain = s.tiredLoss = 0;
      return;
    }
    const v = unitValue(f);
    const x = (c.worker.ax + c.worker.bx) / 2;
    const z = (c.worker.az + c.worker.bz) / 2;
    let y = 3.6;
    if (s.fertGain * v >= 1) {
      ctx.fx.overlay.text(x, y, z, `🌱 +$${fmt(s.fertGain * v)}`, 'fert' as FloatKind);
      y += 0.6;
    }
    if (s.rotGain * v >= 1) {
      ctx.fx.overlay.text(x, y, z, `🔄 +$${fmt(s.rotGain * v)}`, 'fert' as FloatKind, 0.1);
      y += 0.6;
    }
    if (s.weedLoss * v >= 1) ctx.fx.overlay.text(x, 1.4, z, `🌿 -$${fmt(s.weedLoss * v)} weeds`, 'weed' as FloatKind, 0.2);
    if (s.tiredLoss * v >= 1) ctx.fx.overlay.text(x, 1.1, z, `😴 -$${fmt(s.tiredLoss * v)} tired soil`, 'bad', 0.3);
    s.weedLoss = s.fertGain = s.rotGain = s.tiredLoss = 0;
  }

  // ---- tractor-mounted rigs -------------------------------------------------------

  function updateRigs(dt: number): void {
    const t = tractor();
    if (!t) return;
    const tool = t.tool;
    sprayer.root.visible = tool === 'sprayer';
    spreader.root.visible = tool === 'spreader';
    const w = t.worker;
    const down = w.down && (tool === 'sprayer' || tool === 'spreader');
    lift += ((down ? 0 : 1) - lift) * damp(10, dt);
    if (tool === 'sprayer') {
      // booms out on a field (or while working near one), folded on the road
      const onField = !!t.fieldId || (!!w.field && w.field.contains(t.kin.x, t.kin.z, 4));
      const want = onField || down ? 0 : 1;
      if (want !== foldTo) {
        foldFrom = foldValue();
        foldTo = want;
        foldT = 0;
        sfx.hiss(want === 0);
        ctx.fx.juice.shake(0.04);
      }
      foldT = Math.min(1, foldT + dt / SPRAYER.unfoldSecs);
      setFold(sprayer, foldValue());
      sprayer.lift.position.y = BOOM.y + lift * 0.35;
      if (down) {
        sfx.spray();
        const n = 3;
        for (let k = 0; k < n; k++) {
          const u = Math.random();
          ctx.fx.particles.emit('seed', w.ax + (w.bx - w.ax) * u, 0.45, w.az + (w.bz - w.az) * u, 1, 0, 0, AG_PAL.mist, 0.5);
        }
      }
    } else {
      // snap folded while it is off the tractor (the next hitch unfolds it again)
      foldTo = foldFrom = foldT = 1;
    }
    if (tool === 'spreader') {
      discSpin += dt * (down ? 26 : t.kin.speed > 0.2 ? 4 : 1);
      spreader.discs[0].rotation.y = discSpin;
      spreader.discs[1].rotation.y = -discSpin;
      spreader.root.position.y = lift * 0.2;
      spreader.fill.scale.y = 0.85 + Math.sin(ctx.clock.time * 30) * (down ? 0.04 : 0);
      if (down) {
        sfx.rattle();
        // granules fan out sideways from both discs
        const k = t.kin;
        const sn = Math.sin(k.heading);
        const cs = Math.cos(k.heading);
        const bx = k.x - sn * (-MOUNT_Z - DISCS.z);
        const bz = k.z - cs * (-MOUNT_Z - DISCS.z);
        for (let s = -1; s <= 1; s += 2) {
          const sp = 5 + Math.random() * 3;
          ctx.fx.particles.emit('chaff', bx + cs * s * 0.4, DISCS.y + 0.1, bz - sn * s * 0.4, 1, cs * s * sp - sn * 1.5, -sn * s * sp - cs * 1.5, AG_PAL.granule, 0.4);
        }
      }
    }
  }

  /** Eased fold value between the animation's ends (a little overshoot as arms lock). */
  function foldValue(): number {
    const e = foldTo === 0 ? easeOutBack(foldT) : foldT * foldT;
    return foldFrom + (foldTo - foldFrom) * e;
  }

  // ---- HUD ------------------------------------------------------------------------

  function fieldUnder(x: number, z: number): Field | null {
    for (const f of ctx.fields.list) if (f.owned && f.cellAt(x, z) >= 0) return f;
    return null;
  }

  function seedField(x: number, z: number): Field | null {
    const f = fieldUnder(x, z);
    if (f && f.phase() === 'seed') return f;
    let best: Field | null = null;
    let bd = 1e9;
    for (const g of ctx.fields.list) {
      if (!g.owned || g.phase() !== 'seed') continue;
      const d = Math.hypot(g.cx - x, g.cz - z);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  /** Worst weedy field: [field, yield loss 0..1]. */
  function worstWeeds(): [Field | null, number] {
    let worst: Field | null = null;
    let wl = 0;
    for (const f of ctx.fields.list) {
      if (!f.owned || ctx.fields.claimed.has(f.id)) continue;
      const n = ag.weeds[f.index].n;
      const sown = f.counts[STAGE.SOWN];
      if (!n || !sown) continue;
      const loss = (n * (1 - WEEDS.yield)) / sown;
      if (loss > wl) {
        wl = loss;
        worst = f;
      }
    }
    return [worst, wl];
  }

  function hint(): AgroHintView | null {
    buyHint = false;
    const lv = level();
    const [wf, loss] = weedsOn() ? worstWeeds() : [null, 0];
    const t = tractor();
    const tractorActive = ctx.garage.activeId === 'tractor';
    if (wf) {
      if (!st.sprayer) {
        buyHint = lv >= SPRAYER.level;
        return { icon: '🧪', text: 'Weeds! Get the Sprayer', sub: `$${fmt(SPRAYER.price)} · Chem Shed`, pct: Math.min(1, ctx.economy.money / SPRAYER.price), kind: 'buy' };
      }
      const sown = Math.max(1, wf.counts[STAGE.SOWN]);
      return { icon: '🌿', text: `Spray ${NAMES[wf.id]}`, sub: `-${Math.max(1, Math.round(loss * 100))}% yield`, pct: Math.min(1, ag.sprayN[wf.index] / sown), kind: 'weed' };
    }
    // rotation advice while choosing a crop on the strip
    if (t && tractorActive && t.tool === 'seeder' && ag.rotationOn) {
      const f = seedField(t.kin.x, t.kin.z);
      if (f && !(f.crop && f.counts[STAGE.SOWN] > 0)) {
        const crop = f.selCrop;
        const p = ag.preview(f, crop);
        const name = CROPS[crop]?.name ?? crop;
        const lastName = p.last ? (CROPS[p.last]?.name ?? p.last) : '';
        if (p.r < 0) return { icon: '😴', text: `${name} ${p.streak}x in a row: tired soil`, sub: st.spreader ? '-20% · rotate or fertilize' : '-20% · rotate!', pct: -1, kind: 'tired' };
        if (p.r > 0) return { icon: '🔄', text: `${name} after ${lastName.toLowerCase()}`, sub: `+${Math.round(ROTATION.bonus * 100)}% rotation`, pct: -1, kind: 'rot' };
        if (p.last) return { icon: '🔄', text: `Rotate: not ${lastName.toLowerCase()} again`, sub: `+${Math.round(ROTATION.bonus * 100)}%`, pct: -1, kind: 'rot' };
      }
    }
    if (lv >= SPREADER.level && !st.spreader && ctx.economy.money >= SPREADER.price * 0.5) {
      buyHint = true;
      return { icon: '🌱', text: 'Spreader for sale', sub: `x${SPREADER.yield} yield · $${fmt(SPREADER.price)}`, pct: Math.min(1, ctx.economy.money / SPREADER.price), kind: 'buy' };
    }
    if (st.spreader && tractorActive && t && !t.worker.down) {
      for (const f of ctx.fields.list) {
        if (!f.owned || f.phase() !== 'grow' || ag.fertN[f.index] >= f.counts[STAGE.SOWN] * SPREADER.offerBelow) continue;
        return { icon: '🌱', text: `Fertilize ${NAMES[f.id]}`, sub: `x${SPREADER.yield} yield`, pct: -1, kind: 'fert' };
      }
    }
    return null;
  }

  function publish(): void {
    badges.length = 0;
    if (weedsOn()) {
      for (const f of ctx.fields.list) {
        const n = ag.weeds[f.index].n;
        const sown = f.counts[STAGE.SOWN];
        if (!f.owned || !n || !sown || ctx.fields.claimed.has(f.id)) continue;
        badges.push({ id: f.id as FieldId, pct: n / f.cells, loss: (n * (1 - WEEDS.yield)) / sown });
      }
    }
    agroStore.set(hint(), badges.slice());
  }

  /** The tractor's dock chip says SPRAY! when it has nothing else to do. */
  function patchDock(): void {
    if (!st.sprayer || !weedsOn()) return;
    const chips = ctx.hud.draft.dock;
    for (let i = 0; i < chips.length; i++) {
      const c = chips[i];
      if (c.id !== 'tractor' || c.badgeKind !== 'idle') continue;
      let any = false;
      for (const f of ctx.fields.list) if (f.owned && ag.weeds[f.index].n > 0 && !ctx.fields.claimed.has(f.id)) any = true;
      if (!any) return;
      c.badge = 'SPRAY!';
      c.badgeKind = 'hint';
      c.pulse = !c.active;
    }
  }

  return {
    id: 'agronomy',
    order: 250,
    slice: {
      def: defSlice,
      sanitize: (raw) => sanitizeSlice(raw, FIELD_IDS),
    },
    init(c, state) {
      ctx = c;
      st = state;
      ag = new Agronomy(ctx.fields.list);
      sfx = new AgroSfx(ctx.sfx);
      // before the fields system loads: a saved sunflower field must find its crop
      ctx.fields.registerCrop(SUNFLOWER);
      registerCropGeo(SUNFLOWER.id, sunflowerGeo);
      for (const u of AG_UNLOCKS) ctx.unlocks.add(u);
      ctx.fields.registerOp(ag.sprayOp);
      ctx.fields.registerOp(ag.spreadOp);
      const harvest = ctx.fields.ops().get('harvest');
      if (harvest) ctx.fields.registerOp(ag.wrapHarvest(harvest));
      ctx.fields.addYieldMod(ag.yieldMod);
      ag.canFert = () => ctx.economy.money >= SPREADER.costPerCell;
      ag.onWeedCleared = (f, i) => {
        // the value this weed would have cost at harvest
        fbSaved += f.cropDef.yield * (1 - WEEDS.yield) * unitValue(f);
        if (wiltFx++ >= WILT_FX_PER_FRAME) return;
        const x = f.x0 + (i % f.w) + 0.5;
        const z = f.z0 + Math.floor(i / f.w) + 0.5;
        ctx.fx.particles.emit('clod', x, 0.5, z, 1, 0, 0, AG_PAL.weedFlower);
        ctx.fx.particles.emit('dust', x, 0.4, z, 1, 0, 0, AG_PAL.weedMist);
        if (wiltFx === 1) {
          sfx.wilt();
          ctx.fx.particles.emit('sparkle', x, 0.8, z, 2, 0, 0, 0xb6ff7a);
        }
      };
      registerImplements();
      buildRigs();
      buildShed();
      glow = new RackGlow(ctx.scene);
      ctx.scene.traverse((o) => {
        if ((o as THREE.DirectionalLight).isDirectionalLight && !sun) sun = o as THREE.DirectionalLight;
      });
      ctx.bus.on('levelUp', (e) => {
        if (e.level === ROTATION.level || e.level === WEEDS.level || e.level === SUNFLOWER.level) queueIntro(e.level, 3.2);
      });
      ctx.bus.on('fieldDone', (e) => {
        const f = ctx.fields.byId[e.field];
        if (!f) return;
        if (e.op === 'spray') {
          if (hadWeeds[f.index]) {
            ctx.hud.stamp('WEED FREE!', 'perfect');
            ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 24, 0, 0, 0xb6ff7a);
            ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 16, 0, 0, AG_PAL.weedFlower);
            hadWeeds[f.index] = 0;
          }
          if (!seen(AG_HINT.firstSpray)) {
            mark(AG_HINT.firstSpray);
            ctx.hud.toast('🧪', 'Sprayed fields stay weed-free until harvest.');
          }
        } else if (e.op === 'spread') {
          ctx.hud.stamp('x1.5 YIELD!', 'upgrade');
          ctx.fx.particles.emit('confetti', f.cx, 1.5, f.cz, 20, 0, 0, AG_PAL.hopper);
        }
      });
      ctx.bus.on('toolSwapped', (e) => {
        if (e.vehicle !== 'tractor') return;
        if (e.tool === 'sprayer' || e.tool === 'spreader') {
          const t = tractor();
          if (t) ctx.fx.particles.emit('sparkle', t.kin.x, 1.5, t.kin.z, 10, 0, 0, e.tool === 'sprayer' ? AG_PAL.tankBand : AG_PAL.hopper);
        }
      });
    },
    update(dt) {
      if (!ready) {
        onReady();
        ready = true;
      }
      ag.time = ctx.clock.time;
      ag.rotationOn = level() >= ROTATION.level;
      opFeedback(dt);
      const list = ctx.fields.list;
      for (let k = 0; k < list.length; k++) {
        const f = list[k];
        if (!f.owned) continue;
        rotationCheck(f);
        updateWeeds(f, dt);
      }
      // drift fix: one field's weed set and counters rebuilt from its flags
      recountT += dt;
      if (recountT >= 0.5) {
        recountT = 0;
        ag.recount(list[recountI++ % list.length]);
      }
      yieldFeedback(dt);
      if (introT >= 0) {
        introT -= dt;
        if (introT < 0) intro();
      }
      if (peekT >= 0) {
        peekT -= dt;
        // a quick look at the shed, unless the player is busy working a field
        if (peekT < 0 && !ctx.garage.active().worker.down) ctx.cam.peek(shed.shows[0].x + 2, shed.shows[0].z, 20, 1.3);
      }
    },
    late(dt) {
      if (!ready) return;
      updateRigs(dt);
      const fc = ctx.cam.focus;
      const time = ctx.clock.time;
      const sprayerOn = tractor()?.tool === 'sprayer';
      glow.begin();
      for (const f of ctx.fields.list) {
        const ws = ag.weeds[f.index];
        let wm = weedMeshes[f.index];
        if (!wm && ws.n > 0) wm = weedMeshes[f.index] = new WeedMesh(ctx.scene, f);
        if (wm) wm.sync(ws, Math.hypot(f.cx - fc.x, f.cz - fc.z) - f.radius > FAR);
        if (ws.n > 0 && f.owned && !ctx.fields.claimed.has(f.id)) {
          ctx.fx.anchors.set('agro:' + f.id, f.cx, 3.4, f.cz);
          if (st.sprayer && weedsOn() && !sprayerOn) glow.add(f.layout.rack.x, f.layout.rack.z);
        }
      }
      if (buyHint) {
        const p = st.sprayer ? spreaderPad : sprayerPad;
        glow.add(p.x, p.z);
      }
      glow.end(time);
      showSprayer.visible = !st.sprayer;
      showSpreader.visible = !st.spreader;
      if (sun) {
        const d = SUN_DIR.value;
        const x = sun.position.x - sun.target.position.x;
        const y = sun.position.y - sun.target.position.y;
        const z = sun.position.z - sun.target.position.z;
        const l = Math.hypot(x, y, z) || 1;
        d[0] = x / l;
        d[1] = y / l;
        d[2] = z / l;
      }
      patchDock();
      hudT += dt;
      if (hudT >= AG_HUD_SECS) {
        hudT = 0;
        publish();
      }
    },
    save() {
      if (!ready) return st;
      const rot: AgroSlice['rot'] = {};
      for (const f of ctx.fields.list) {
        const r = ag.rot[f.index];
        if (r.cy >= 0) rot[f.id] = { c: r.c, n: r.n, cy: r.cy, r: r.r };
      }
      return { sprayer: st.sprayer, spreader: st.spreader, seen: st.seen, weedsCleared: st.weedsCleared, rot };
    },
  };
}
