// Crop Almanac (order 420, DESIGN §16 meta): every crop earns mastery stars at
// 1k / 10k / 100k / 1M / 10M units harvested; each star is +5% price on that
// crop (economy.addPriceMod). Opens at L3 in its own little library (plot
// `almanac`): park on the reading pad to open the book. A new star bursts golden
// stars out of the machine with a banner and a chord.
import * as THREE from 'three';
import { CROPS } from '../config/crops';
import { ALMANAC, META_PAL, masteryMult, masteryStars } from '../config/meta';
import { ASSIST } from '../config/vehicles';
import type { GameCtx } from '../ctx';
import { almanacHouse, readingPad, starGeo } from '../meta/almanacMesh';
import { defAlmanac, sanitizeAlmanac, type AlmanacSlice } from '../meta/model';
import { MetaSfx } from '../meta/sfx';
import { metaHud, type CropMastery } from '../meta/store';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import type { CropId } from '../state';
import { closestOnSpan } from '../vehicles/kinematics';
import { parkPrompt } from '../ui/parkPrompt';

const UNLOCK_ID = 'meta:almanac';
const MAX_BURST = 14;
/** Seconds the fresh "Almanac NEW!" label stays pinned to the screen edge. */
const PIN_SECS = 120;
const NO_SPAN: readonly [number, number] = [0, 0];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function almanacSystem(): System<AlmanacSlice> {
  let ctx: GameCtx;
  let st: AlmanacSlice;
  let sfx: MetaSfx;
  let spinner: THREE.Mesh;
  let beacon: THREE.Mesh;
  let bursts: THREE.InstancedMesh;
  const bx = new Float32Array(MAX_BURST * 3);
  const bv = new Float32Array(MAX_BURST * 3);
  const bage = new Float32Array(MAX_BURST).fill(9);
  const pad = { x: 0, z: 0 };
  const house = { x: 0, z: 0 };
  const near = { x: 0, z: 0 };
  let onPad = false;
  /** Opened on this visit: leave the pad before it opens again. */
  let opened = false;
  let park = 0;
  /** A crop whose next star waits to be celebrated (checked each frame, cheap). */
  let pending = false;
  let burstGap = 0;
  let viewT = 0;
  let viewDirty = true;
  let pinT = 0;
  let wasUnlocked = false;
  /** An older save's stars are granted quietly on the first frame. */
  let retro = false;
  let started = false;
  const evt = { crop: 'wheat' as CropId, stars: 0, total: 0 };

  const unlocked = () => ctx.unlocks.has(UNLOCK_ID);

  function count(crop: CropId, units: number): void {
    if (!(units > 0)) return;
    st.units[crop] = (st.units[crop] ?? 0) + units;
    if (masteryStars(st.units[crop]) > (st.stars[crop] ?? 0)) pending = true;
    viewDirty = true;
  }

  function totalStars(): number {
    let n = 0;
    for (const k in st.stars) n += st.stars[k];
    return n;
  }

  function build(): void {
    const plot = ctx.world.plot('almanac');
    house.x = plot.x;
    house.z = plot.z;
    pad.x = plot.pads[0].x;
    pad.z = plot.pads[0].z;
    const hm = new THREE.Mesh(almanacHouse(plot.x, plot.z), MAT.occl);
    hm.castShadow = true;
    hm.receiveShadow = true;
    hm.matrixAutoUpdate = false;
    ctx.scene.add(hm);
    ctx.world.colliders.addBox(plot.x, plot.z, 2.6, 2.0);
    ctx.world.colliders.addBox(plot.x + 3.25, plot.z, 0.45, 2.0);
    const pm = new THREE.Mesh(readingPad(ALMANAC.padR), MAT.std);
    pm.position.set(pad.x, 0.01, pad.z);
    pm.receiveShadow = true;
    pm.updateMatrix();
    pm.matrixAutoUpdate = false;
    ctx.scene.add(pm);
    spinner = new THREE.Mesh(starGeo(0.45, 0.16, META_PAL.star), MAT.std);
    spinner.position.set(plot.x + 0.9, 5.15, plot.z + 0.2);
    spinner.castShadow = true;
    ctx.scene.add(spinner);
    beacon = new THREE.Mesh(starGeo(0.55, 0.2, META_PAL.star), new THREE.MeshBasicMaterial({ vertexColors: true }));
    beacon.visible = false;
    ctx.scene.add(beacon);
    bursts = new THREE.InstancedMesh(starGeo(0.32, 0.12, META_PAL.star), new THREE.MeshBasicMaterial({ vertexColors: true }), MAX_BURST);
    bursts.count = 0;
    bursts.frustumCulled = false;
    ctx.scene.add(bursts);
  }

  /** Golden stars pop out of the machine and tumble away. */
  function burst(x: number, z: number, n: number): void {
    let k = 0;
    for (let i = 0; i < MAX_BURST && k < n; i++) {
      if (bage[i] < 1.4) continue;
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.4;
      bx[i * 3] = x;
      bx[i * 3 + 1] = 2.6;
      bx[i * 3 + 2] = z;
      const sp = 3 + Math.random() * 2;
      bv[i * 3] = Math.cos(a) * sp;
      bv[i * 3 + 1] = 6 + Math.random() * 3;
      bv[i * 3 + 2] = Math.sin(a) * sp;
      bage[i] = 0;
      k++;
    }
  }

  function updateBursts(dt: number): void {
    let n = 0;
    for (let i = 0; i < MAX_BURST; i++) {
      if (bage[i] >= 1.4) continue;
      bage[i] += dt;
      bv[i * 3 + 1] -= 9 * dt;
      bx[i * 3] += bv[i * 3] * dt;
      bx[i * 3 + 1] = Math.max(0.3, bx[i * 3 + 1] + bv[i * 3 + 1] * dt);
      bx[i * 3 + 2] += bv[i * 3 + 2] * dt;
      const t = bage[i];
      const sc = t < 0.15 ? t / 0.15 * 1.3 : t > 1.0 ? Math.max(0, (1.4 - t) / 0.4) : 1.3 - (t - 0.15) * 0.3;
      _m.compose(_p.set(bx[i * 3], bx[i * 3 + 1], bx[i * 3 + 2]), _q.setFromEuler(_e.set(t * 3, t * 9, 0)), _s.setScalar(Math.max(0.001, sc)));
      bursts.setMatrixAt(n++, _m);
    }
    bursts.count = n;
    bursts.visible = n > 0;
    if (n) bursts.instanceMatrix.needsUpdate = true;
  }

  /** Celebrate the first crop with an uncelebrated star (one per call, spaced out). */
  function celebrate(): void {
    for (const id in st.units) {
      const want = masteryStars(st.units[id]);
      const have = st.stars[id] ?? 0;
      if (want <= have) continue;
      const crop = CROPS[id];
      const s = have + 1;
      st.stars[id] = s;
      const v = ctx.garage.active().kin;
      const name = crop ? crop.name : id;
      ctx.hud.banner(`${name.toUpperCase()} MASTERY ${'★'.repeat(s)}`, `${crop?.icon ?? '🌾'} ${name} sells +${Math.round(ALMANAC.bonus * s * 100)}% forever`, 'goal');
      sfx.mastery();
      ctx.fx.juice.shake(0.2);
      ctx.fx.juice.haptic([30, 30, 30, 30, 80]);
      ctx.fx.particles.emit('sparkle', v.x, 2.2, v.z, 30);
      ctx.fx.particles.emit('confetti', v.x, 2.5, v.z, 26, 0, 0, META_PAL.star);
      ctx.fx.waves.spawn(v.x, v.z, 7, 0.8, META_PAL.star, 1.2);
      burst(v.x, v.z, 7);
      ctx.fx.overlay.text(v.x, 3.6, v.z, `+${Math.round(ALMANAC.bonus * 100)}% ${name.toLowerCase()} price`, 'perfect', 0.5);
      evt.crop = id;
      evt.stars = s;
      evt.total = totalStars();
      ctx.bus.emit('mastery', evt);
      viewDirty = true;
      ctx.saveNow();
      // more waiting: the next one after this has had its moment
      pending = true;
      burstGap = 3.2;
      return;
    }
    pending = false;
  }

  function updatePad(dt: number): void {
    const v = ctx.garage.active();
    const k = v.kin;
    const span = ASSIST.padSpan[v.id] ?? NO_SPAN;
    closestOnSpan(k, span, pad.x, pad.z, near);
    const r = ALMANAC.padR + 0.5;
    const inside = (near.x - pad.x) ** 2 + (near.z - pad.z) ** 2 < r * r;
    if (!inside) {
      // drove off: the book closes with you leaving, and can open again next visit
      if (onPad && opened && metaHud.draft.open && metaHud.draft.tab === 'almanac') metaHud.actions.close();
      onPad = false;
      opened = false;
      park = 0;
      parkPrompt.hide('almanac');
      return;
    }
    onPad = true;
    if (opened || !unlocked()) return;
    park = k.speed < ALMANAC.parkSpeed ? park + dt : 0;
    if (park < ALMANAC.parkSecs) return;
    if (metaHud.draft.open) {
      parkPrompt.hide('almanac');
      return;
    }
    // parked: a "tap to open" bubble (the book sliding up by itself would sit under the thumb)
    ctx.fx.anchors.set('park', pad.x, 3, pad.z);
    parkPrompt.show({ id: 'almanac', icon: '📖', text: 'Almanac', open: openBook });
  }

  function openBook(): void {
    if (opened || !onPad) return;
    opened = true;
    if (!st.visited) {
      st.visited = true;
      ctx.fx.particles.emit('sparkle', pad.x, 0.6, pad.z, 16);
      ctx.fx.waves.spawn(pad.x, pad.z, 5, 0.6, META_PAL.padRing, 1);
      ctx.saveNow();
    }
    sfx.page();
    ctx.fx.juice.haptic(20);
    metaHud.actions.open('almanac');
    viewDirty = true;
  }

  function view(): void {
    const crops: CropMastery[] = [];
    let stars = 0;
    for (const id in CROPS) {
      const c = CROPS[id];
      const units = st.units[id] ?? 0;
      const s = st.stars[id] ?? 0;
      stars += s;
      crops.push({
        id,
        icon: c.icon,
        name: c.name,
        units,
        stars: s,
        prev: s ? ALMANAC.stars[s - 1] : 0,
        next: s < ALMANAC.stars.length ? ALMANAC.stars[s] : 0,
        bonus: Math.round(ALMANAC.bonus * s * 100),
        locked: ctx.unlocks.level < c.level,
        lockLevel: c.level,
        grow: c.growSecs,
        price: ctx.economy.price(id),
        base: c.price,
        yield: c.yield,
        seed: c.seed,
        fields: st.fields[id] ?? 0,
      });
    }
    crops.sort((a, b) => Number(a.locked) - Number(b.locked) || a.lockLevel - b.lockLevel);
    const lvl = ctx.unlocks.levelOf(UNLOCK_ID);
    metaHud.draft.almanac = { unlocked: unlocked(), level: lvl, crops, stars, maxStars: crops.length * ALMANAC.stars.length };
    const fresh = unlocked() && !st.visited;
    metaHud.draft.almanacLabel = { show: true, locked: !unlocked(), level: lvl, stars, fresh, pin: fresh && pinT < PIN_SECS };
    metaHud.touch();
  }

  return {
    id: 'almanac',
    order: 420,
    slice: { def: defAlmanac, sanitize: sanitizeAlmanac },
    init(c, s) {
      ctx = c;
      st = s;
      parkPrompt.hide('almanac');
      sfx = new MetaSfx(ctx.sfx);
      ctx.unlocks.add({ level: ALMANAC.level, id: UNLOCK_ID, label: 'Crop Almanac 📖' });
      if (st.fresh) {
        // an older save: what was sold counts toward mastery, and those stars come quietly
        st.fresh = false;
        const sold = ctx.economy.s.sold;
        for (const id in sold) if (sold[id] > 0) st.units[id] = Math.max(st.units[id] ?? 0, sold[id]);
        // the farm level is known after init (levels runs later): grant them on the first frame
        retro = true;
        st.visited = false;
      }
      wasUnlocked = false;
      ctx.economy.addPriceMod((crop) => masteryMult(st.stars[crop] ?? 0));
      ctx.bus.on('cellsChanged', (e) => {
        if (e.op !== 'harvest' || e.units <= 0) return;
        const f = ctx.fields.byId[e.field];
        count(f.crop ?? f.lastCrop, e.units);
      });
      // modules that harvest without touching cells (abstract crews) report here
      ctx.bus.on('harvested', (e) => count(e.crop, e.units));
      ctx.bus.on('fieldDone', (e) => {
        if (e.op !== 'harvest' || !e.crop) return;
        st.fields[e.crop] = (st.fields[e.crop] ?? 0) + 1;
        viewDirty = true;
      });
      ctx.bus.on('levelUp', () => {
        viewDirty = true;
      });
      for (const id in st.units) if (masteryStars(st.units[id]) > (st.stars[id] ?? 0)) pending = true;
      build();
      view();
    },
    update(dt) {
      const ok = unlocked();
      // the NEW label leads the way for a couple of minutes, then rests over the house
      if (ok && !st.visited && pinT < PIN_SECS) {
        pinT += dt;
        if (pinT >= PIN_SECS) viewDirty = true;
      }
      // reading it in the trophy sheet counts as a visit
      if (ok && !st.visited && metaHud.draft.open && metaHud.draft.tab === 'almanac') {
        st.visited = true;
        viewDirty = true;
      }
      if (retro) {
        retro = false;
        if (ok) {
          for (const id in st.units) st.stars[id] = masteryStars(st.units[id]);
          pending = false;
          evt.total = totalStars();
          if (evt.total > 0) ctx.bus.emit('mastery', evt);
          viewDirty = true;
        }
      }
      if (ok !== wasUnlocked) {
        wasUnlocked = ok;
        viewDirty = true;
        // opened during play (not on load): say where it is; the beacon and NEW label lead the way
        if (ok && started && !st.visited) {
          ctx.hud.toast('📖', 'The Crop Almanac is open: park on its pad by the yard fence!');
          burstGap = Math.max(burstGap, 2.5);
        }
      }
      started = true;
      burstGap -= dt;
      if (pending && ok && burstGap <= 0) celebrate();
      updatePad(dt);
    },
    late(dt) {
      const t = ctx.clock.time;
      const ok = wasUnlocked;
      const fresh = ok && !st.visited;
      spinner.rotation.y = t * (fresh ? 3 : 0.9);
      spinner.position.y = 5.15 + Math.sin(t * 2) * 0.08;
      beacon.visible = fresh && !onPad;
      if (beacon.visible) {
        beacon.position.set(pad.x, 3.0 + Math.abs(Math.sin(t * 3.2)) * 0.9, pad.z);
        beacon.rotation.y = t * 2.4;
      }
      updateBursts(dt);
      ctx.fx.anchors.set('almanac', house.x, 6.3, house.z);
      viewT -= dt;
      if (viewDirty && viewT <= 0) {
        viewT = 0.25;
        viewDirty = false;
        view();
      } else if (metaHud.draft.open && metaHud.draft.tab === 'almanac' && viewT <= 0) {
        // the open book follows live prices and counts
        viewT = 0.5;
        view();
      }
    },
    save: () => st,
  };
}
