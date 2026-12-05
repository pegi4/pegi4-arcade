// Sky (order 620): the 8-minute day tint, weather from L5 (one event every 6 to 10
// min, forecast 60 s ahead by a pill and the light turning), storms with hail from
// L7, mud, golden hour, the weather vane, and the module HUD publish (DESIGN §16).
//   Rain    growth ×1.5 (fields.addGrowthRate), mud −25% top speed in fields (garage.addSpeedMod)
//   Heat    unfertilized fields grow ×0.7
//   Golden  harvest ×2 for 45 s (economy.addPriceMod, booked into the tank at harvest)
//   Storm   a cloud locks onto the ripest field 45 s out; hail sweeps it and flattens
//           standing ripe cells (FLAG.FLAT, yield ×0.5, ×0.35 from L10, via fields.addYieldMod)
import * as THREE from 'three';
import { FIELD_ECON } from '../config/economy';
import { PAL } from '../config/palette';
import { DAY, STORM, WEATHER, WEATHER_DEFS, WEATHER_KINDS, effectAt, flatYieldAt, type WeatherKind } from '../config/sky';
import { SKY_PAL } from '../config/sky';
import type { GameCtx, VehicleRec } from '../ctx';
import { SkySfx } from '../audio/skySfx';
import type { Field } from '../field/Field';
import { buildVane, WeatherFx } from '../fx/weather';
import { isMobile } from '../render/quality';
import { GLOBAL } from '../render/materials';
import type { System } from '../registry';
import { fmt, mmss } from '../util';
import { skyHud, type ForecastView, type MarkView } from '../ui/skyHud';
import { moment } from '../ui/moment';
import { cellYield, cleanFlags, dayPhase, fertShare, flattenCols, goldenAmount, growthFactor, nextGap, pickKind, pickStormTarget, sanitizeSky, SEEN, skyDefault, standingRipe, streakMult, sweepCols, type SkySlice } from './skyModel';

const SEEN_KIND: Record<WeatherKind, number> = { rain: SEEN.rain, heat: SEEN.heat, golden: SEEN.golden, storm: SEEN.storm };
/** Wind drift direction (clouds come in from the far side of the view). */
const WIND_X = 0.94;
const WIND_Z = 0.34;

/** The first-time forecast bubble shows this long, then folds into the pill. */
const SKY_HINT_SECS = 6;
/** An absence this long ends any weather on or coming (closing the app is never punished). */
const CALM_SECS = 90;

export function skySystem(): System<SkySlice> {
  let ctx: GameCtx;
  let st: SkySlice;
  let wfx: WeatherFx;
  let snd: SkySfx;
  let sun: THREE.DirectionalLight | null = null;
  let hemi: THREE.HemisphereLight | null = null;
  let vane: { head: THREE.Object3D; cups: THREE.Object3D } | null = null;
  const rnd = Math.random;

  // colours (scratch + per-weather targets)
  const sunC = new THREE.Color();
  const hemiC = new THREE.Color();
  const skyC = new THREE.Color();
  const fogC = new THREE.Color();
  const sunNoon = new THREE.Color(DAY.sunNoon);
  const sunGolden = new THREE.Color(DAY.sunGolden);
  const hemiNoon = new THREE.Color(DAY.hemiNoon);
  const hemiGolden = new THREE.Color(DAY.hemiGolden);
  const skyBase = new THREE.Color(PAL.sky);
  const fogBase = new THREE.Color(PAL.fog);
  const skyGolden = new THREE.Color(0xffd9b0);
  const defSun: Record<WeatherKind, THREE.Color> = { rain: new THREE.Color(), heat: new THREE.Color(), golden: new THREE.Color(), storm: new THREE.Color() };
  const defHemi: Record<WeatherKind, THREE.Color> = { rain: new THREE.Color(), heat: new THREE.Color(), golden: new THREE.Color(), storm: new THREE.Color() };
  const defSky: Record<WeatherKind, THREE.Color> = { rain: new THREE.Color(), heat: new THREE.Color(), golden: new THREE.Color(), storm: new THREE.Color() };

  /** Smoothed tint weights per weather. */
  const mix: Record<WeatherKind, number> = { rain: 0, heat: 0, golden: 0, storm: 0 };
  let wet = 0;
  let flash = 0;
  let near = 0;
  let mudOn = false;
  let mudT = 0;
  // storm
  let target: Field | null = null;
  let cloudX = 0;
  let cloudZ = 0;
  let cloudA = 0;
  let hailCol = 0;
  let flatNow = 0;
  let boltT = 3;
  let standing = 0;
  let standT = 0;
  /** Seconds the first-time forecast hint bubble stays up (then it folds into the pill). */
  let hintT = 0;
  // golden hour tally
  let goldExtra = 0;
  let goldT = 0;
  // fertilized fields (heat-proof) and the flag cleanup, round robin
  const fert = new Uint8Array(16);
  let fertI = 0;
  let fertT = 0;
  let cleanI = 0;
  let cleanT = 0;
  // presentation
  let vaneYaw = 0;
  let windAng = 0;
  let hudT = 0;
  let lastEmpty = false;
  let pendingForce: WeatherKind | null = null;
  const forecast: ForecastView = { kind: 'rain', icon: '', name: '', phase: 'warn', secs: 0, frac: 1, effect: '', hint: '', mud: false };
  const stormMark: MarkView = { id: 'sky:storm', icon: '⛈️', text: '', sub: '', kind: 'storm', frac: 1, urgent: false };

  const weatherOn = () => ctx.unlocks.level >= WEATHER.level;
  /** Crew-run fields are never the storm's target: the player is only warned about fields they drive. */
  const crewRun = (f: Field) => ctx.fields.claimed.has(f.id);
  /** CROP SAVED bonus for the value at risk now (with the streak multiplier). */
  const saveBonus = () => Math.round(Math.max(STORM.savedMin, st.riskValue * STORM.savedShare) * streakMult(st.streak));
  const fieldName = (f: Field) => FIELD_ECON[f.index]?.name ?? f.id;

  // ---- registry hooks (allocation-free closures, created once) ---------------

  function growthRate(f: Field): number {
    return growthFactor(st.kind, st.phase === 2, fert[f.index] === 1);
  }
  function priceMod(): number {
    return st.kind === 'golden' && st.phase === 2 ? WEATHER.goldenMult : 1;
  }
  function yieldMod(f: Field, i: number): number {
    return cellYield(f.flags[i], ctx.unlocks.level);
  }
  function inField(x: number, z: number): boolean {
    const list = ctx.fields.list;
    for (let i = 0; i < list.length; i++) if (list[i].contains(x, z)) return true;
    return false;
  }
  function speedMod(v: VehicleRec): number {
    if (wet < 0.02) return 1;
    const k = v.kin;
    if (!inField(k.x, k.z) || ctx.world.onRoad(k.x, k.z)) return 1;
    return 1 - WEATHER.mud * wet;
  }

  // ---- event flow ---------------------------------------------------------------

  function chooseKind(): WeatherKind {
    if (!(st.seen & SEEN.weather)) return 'rain';
    // every field the player owns is crew-run: nothing of theirs to defend
    const open = !!pickStormTarget(ctx.fields.list, crewRun);
    if (ctx.unlocks.level >= STORM.level && st.storms === 0 && open) return 'storm';
    const k = pickKind(rnd, ctx.unlocks.level);
    return k === 'storm' && !open ? 'rain' : k;
  }

  function startForecast(kind: WeatherKind): void {
    const d = WEATHER_DEFS[kind];
    st.kind = kind;
    st.phase = 1;
    st.t = WEATHER.warn;
    st.target = '';
    st.riskCells = 0;
    st.riskValue = 0;
    target = null;
    st.seen |= SEEN.weather;
    // a first-time kind explains itself in a bubble for a few seconds (tap the pill for more)
    hintT = st.seen & SEEN_KIND[kind] ? 0 : SKY_HINT_SECS;
    // danger and short windows are announced now (urgent), with a live countdown, and
    // the warning is dropped the moment the weather moves on
    skyHud.phaseKey = kind + ':1';
    if (kind === 'storm') {
      snd.alarm();
      skyHud.alert('⛈️', 'STORM BREWING', 'Hail in {t}: get your ripe crop in!', 'storm', true, 'storm:1');
    } else {
      snd.chime(kind);
      skyHud.alert(d.icon, `${d.name.toUpperCase()} IN {t}`, effectAt(kind, ctx.unlocks.level) + (kind === 'golden' ? ': have a ripe field ready!' : ''), kind, kind === 'golden', kind + ':1');
    }
    if (kind === 'heat') refreshFert();
  }

  function lockTarget(): void {
    const f = pickStormTarget(ctx.fields.list, crewRun);
    target = f;
    st.target = f ? f.id : '';
    if (!f) {
      // the crew took over every field meanwhile: the cloud drifts past
      ctx.hud.toast('⛈️', 'The storm drifted past your fields');
      calm();
      return;
    }
    st.riskCells = standingRipe(f);
    const crop = f.crop ?? f.lastCrop;
    st.riskValue = st.riskCells * f.cropDef.yield * ctx.economy.price(crop);
    standing = st.riskCells;
    cloudX = f.cx - WIND_X * 42;
    cloudZ = f.cz - WIND_Z * 42;
    boltT = 2;
    snd.alarm();
    const first = st.storms === 0;
    skyHud.alert('⛈️', 'STORM IN {t}', st.riskCells > 0 ? `Hail is heading for ${fieldName(f)}! Harvest its ripe crop: +$${fmt(saveBonus())} if you save it all` : `Hail is heading for ${fieldName(f)}`, 'storm', true, 'storm:1');
    // the first storm: a quick look at the cloud gathering over the field
    if (first && Math.hypot(ctx.cam.focus.x - f.cx, ctx.cam.focus.z - f.cz) > 20) ctx.cam.peek(f.cx, f.cz, 30, 1.1);
  }

  function startActive(): void {
    const k = st.kind as WeatherKind;
    const d = WEATHER_DEFS[k];
    st.phase = 2;
    st.t = d.secs;
    st.seen |= SEEN_KIND[k];
    skyHud.phaseKey = k + ':2';
    if (k === 'rain') {
      snd.thunder(0.2);
      floatOverFields('🌱 ×1.5', 'gold', false);
      ctx.hud.toast('🌧️', 'Rain! Crops grow ×1.5. Fields are muddy');
    } else if (k === 'heat') {
      snd.sizzle();
      refreshFert();
      floatOverFields('🌡️ ×0.7', 'bad', true);
      ctx.hud.toast('🌡️', 'Heatwave! Growing crops slow to ×0.7');
    } else if (k === 'golden') {
      snd.shimmer();
      goldExtra = 0;
      goldT = 0;
      skyHud.alert('🌅', 'GOLDEN HOUR!', `Harvest pays ×${WEATHER.goldenMult} for ${d.secs} s`, 'golden', true, 'golden:2');
      const v = ctx.garage.active().kin;
      ctx.fx.particles.emit('sparkle', v.x, 2, v.z, 24);
      ctx.fx.juice.haptic([20, 30, 20]);
    } else if (k === 'storm') {
      if (!target) lockTarget();
      if (!target) return;
      hailCol = 0;
      flatNow = 0;
      st.storms++;
      skyHud.alert('🧊', 'HAIL!', `Hail is hitting ${fieldName(target)}`, 'storm', true, 'storm:2');
      ctx.fx.juice.shake(0.25 * Math.max(0.3, near));
      snd.thunder(Math.max(0.4, near));
    }
  }

  function endEvent(): void {
    const k = st.kind as WeatherKind;
    if (k === 'rain') {
      skyHud.draft.rainbow = skyHud.nextId();
      snd.rainbow();
      ctx.hud.toast('🌈', 'The rain stopped. Your crops loved it!');
    } else if (k === 'heat') {
      ctx.hud.toast('🌤️', 'The heatwave broke');
    } else if (k === 'golden') {
      if (goldExtra >= 1) ctx.hud.toast('🌅', `Golden hour paid +$${Math.round(goldExtra)} extra`);
      else ctx.hud.toast('🌅', 'Golden hour is over');
    } else if (k === 'storm') stormResult();
    skyHud.phaseKey = '';
    st.phase = 0;
    st.kind = '';
    st.t = 0;
    st.target = '';
    target = null;
    st.next = nextGap(rnd);
  }

  /** Long absence: whatever weather was on or coming simply passed (nothing flattened, no bonus). */
  function calm(): void {
    if (!st.phase) return;
    skyHud.phaseKey = '';
    st.phase = 0;
    st.kind = '';
    st.t = 0;
    st.target = '';
    st.riskCells = 0;
    st.riskValue = 0;
    target = null;
    hailCol = 0;
    flatNow = 0;
    standing = 0;
    cloudA = 0;
    hintT = 0;
    wet = 0;
    for (const k in mix) mix[k as WeatherKind] = 0;
    st.next = nextGap(rnd);
  }

  function stormResult(): void {
    const f = target;
    if (!f) return;
    // anything still standing ripe under the front gets hit
    if (hailCol < sweepCols(f)) {
      flatNow += flattenCols(f, hailCol, sweepCols(f));
      hailCol = sweepCols(f);
    }
    st.flattened += flatNow;
    if (flatNow === 0 && st.riskCells >= STORM.minRisk) {
      // storm-beat bonus: each storm beaten in a row pays +50% more (up to ×3)
      const mult = streakMult(st.streak);
      const bonus = saveBonus();
      st.saved++;
      st.streak++;
      ctx.economy.earn(bonus, 'storm');
      ctx.bus.emit('feat', { kind: 'stormSaved', n: 1 });
      skyHud.alert('🛡️', st.streak > 1 ? `CROP SAVED! ×${st.streak} IN A ROW` : 'CROP SAVED!', `Not one stalk flattened: +$${fmt(bonus)}${mult > 1 ? ` (streak ×${mult})` : ''}`, 'saved', true);
      ctx.hud.stamp('CROP SAVED', 'perfect');
      ctx.sfx.fanfare();
      ctx.fx.particles.emit('confetti', f.cx, 2, f.cz, 40);
      ctx.fx.overlay.text(f.cx, 3, f.cz, `+$${bonus}`, 'tier4', 0.3);
      ctx.fx.juice.haptic([30, 40, 60]);
    } else if (flatNow > 0) {
      if (st.streak > 1) ctx.hud.toast('🛡️', `Storm streak of ${st.streak} broken`);
      st.streak = 0;
      skyHud.alert('🧊', 'HAIL DAMAGE', `${flatNow} ripe cells flattened on ${fieldName(f)}: they yield ${Math.round(flatYieldAt(ctx.unlocks.level) * 100)}%`, 'damage');
      if (!(st.seen & SEEN.flat)) {
        st.seen |= SEEN.flat;
        ctx.hud.toast('🌾', `Flattened crop can still be harvested, at ${Math.round(flatYieldAt(ctx.unlocks.level) * 100)}%`);
      }
    } else ctx.hud.toast('⛈️', 'The storm passed: nothing ripe was hit');
  }

  function stepStorm(): void {
    const f = target;
    if (!f) return;
    const d = WEATHER_DEFS.storm;
    const elapsed = d.secs - st.t;
    if (elapsed < STORM.hailSecs) {
      const cols = sweepCols(f);
      const front = Math.min(cols, Math.floor((cols * elapsed) / STORM.hailSecs));
      if (front > hailCol) {
        const n = flattenCols(f, hailCol, front);
        hailCol = front;
        if (n > 0) {
          flatNow += n;
          const along = f.axis === 'x' ? f.x0 + front : f.cx;
          const across = f.axis === 'x' ? f.cz : f.z0 + front;
          ctx.fx.particles.emit('chaff', along, 0.5, across, Math.min(6, n), 0, 0, f.cropDef.ripe);
          if (near > 0.5 && rnd() < 0.3) ctx.fx.overlay.text(along, 1.4, across, `−${n}`, 'bad');
        }
      }
      if (near > 0.2) {
        snd.hail(near);
        ctx.fx.juice.shake(0.08 * near);
      }
    } else if (hailCol < sweepCols(f)) {
      flatNow += flattenCols(f, hailCol, sweepCols(f));
      hailCol = sweepCols(f);
    }
  }

  function strike(): void {
    const f = target;
    if (!f) return;
    const x = f.cx + (rnd() - 0.5) * f.w * 0.9;
    const z = f.cz + (rnd() - 0.5) * f.h * 0.9;
    wfx.strike(x, z);
    flash = 0.5 + 0.5 * near;
    snd.thunder(near);
    if (near > 0.45) {
      ctx.fx.juice.shake(0.14 * near);
      skyHud.draft.flash = skyHud.nextId();
      ctx.fx.particles.emit('sparkle', x, 0.3, z, 8);
    }
  }

  // ---- helpers --------------------------------------------------------------------

  function floatOverFields(text: string, kind: 'gold' | 'bad', unfertOnly: boolean): void {
    const list = ctx.fields.list;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (!f.owned || f.phase() !== 'grow') continue;
      if (unfertOnly && fert[f.index]) {
        ctx.fx.overlay.text(f.cx, 2.6, f.cz, '🧪 safe', 'info', i * 0.12);
        continue;
      }
      ctx.fx.overlay.text(f.cx, 2.6, f.cz, text, kind, i * 0.12);
    }
  }

  function refreshFert(): void {
    const list = ctx.fields.list;
    for (let i = 0; i < list.length; i++) fert[list[i].index] = fertShare(list[i]) >= WEATHER.fertShare ? 1 : 0;
  }

  function forceNow(kind: WeatherKind, phase: 1 | 2): void {
    if (st.phase) {
      st.phase = 0;
      st.kind = '';
    }
    startForecast(kind);
    if (phase === 2) {
      if (kind === 'storm') lockTarget();
      if (!st.phase) return;
      st.t = 0;
      startActive();
    }
  }

  // ---- presentation -------------------------------------------------------------

  function applyLight(dt: number): void {
    const day = goldenAmount(dayPhase(st.day));
    sunC.copy(sunNoon).lerp(sunGolden, day);
    hemiC.copy(hemiNoon).lerp(hemiGolden, day * 0.6);
    skyC.copy(skyBase).lerp(skyGolden, day * 0.35);
    fogC.copy(fogBase).lerp(skyGolden, day * 0.25);
    let sunI = DAY.sunIntensity * (1 - DAY.goldenDim * day);
    let hemiI = DAY.hemiIntensity;
    for (let i = 0; i < WEATHER_KINDS.length; i++) {
      const k = WEATHER_KINDS[i];
      const w = mix[k];
      if (w < 0.002) continue;
      const d = WEATHER_DEFS[k];
      sunC.lerp(defSun[k], w);
      hemiC.lerp(defHemi[k], w);
      skyC.lerp(defSky[k], w);
      fogC.lerp(defSky[k], w * 0.8);
      sunI += (d.sunI - sunI) * w;
      hemiI += (d.hemiI - hemiI) * w;
    }
    flash = Math.max(0, flash - dt * 6);
    if (sun) {
      sun.color.copy(sunC);
      sun.intensity = sunI + flash * 2.2;
    }
    if (hemi) {
      hemi.color.copy(hemiC);
      hemi.intensity = hemiI + flash * 2.5;
    }
    const bg = ctx.scene.background;
    if (bg && (bg as THREE.Color).isColor) (bg as THREE.Color).copy(skyC);
    const fog = ctx.scene.fog as THREE.Fog | null;
    if (fog) fog.color.copy(fogC);
  }

  function chase(k: WeatherKind, want: number, dt: number, rate: number): void {
    mix[k] += (want - mix[k]) * Math.min(1, dt * rate);
    if (mix[k] < 0.001) mix[k] = 0;
  }

  function publishHud(): void {
    const h = skyHud.draft;
    // forecast pill
    if (st.phase && st.kind) {
      const k = st.kind;
      const d = WEATHER_DEFS[k];
      forecast.kind = k;
      forecast.icon = d.icon;
      forecast.name = d.name;
      forecast.phase = st.phase === 1 ? 'warn' : 'active';
      // a storm's pill counts the hail down, then says it is passing
      const passing = k === 'storm' && st.phase === 2 && st.t < d.secs - STORM.hailSecs;
      forecast.secs = Math.ceil(k === 'storm' && st.phase === 2 && !passing ? st.t - (d.secs - STORM.hailSecs) : st.t);
      forecast.frac = st.phase === 1 ? st.t / WEATHER.warn : st.t / d.secs;
      forecast.effect = passing ? 'Passing…' : effectAt(k, ctx.unlocks.level);
      forecast.hint = st.phase === 1 && hintT > 0 && moment.free() ? d.hint : '';
      forecast.mud = mudOn;
      h.forecast = forecast;
    } else if (mudOn) {
      // drying fields stay muddy for a while after the rain
      forecast.kind = 'mud';
      forecast.icon = '🟫';
      forecast.name = 'Mud';
      forecast.phase = 'active';
      forecast.secs = Math.ceil(wet * WEATHER.drySecs);
      forecast.frac = wet;
      forecast.effect = 'Drying';
      forecast.hint = '';
      forecast.mud = true;
      h.forecast = forecast;
    } else h.forecast = null;
    // storm marker over the target field
    if (st.kind === 'storm' && target) {
      const hail = st.phase === 2;
      const elapsed = WEATHER_DEFS.storm.secs - st.t;
      if (hail && elapsed > STORM.hailSecs + 1.5) h.storm = null;
      else {
        stormMark.kind = hail ? 'hail' : 'storm';
        stormMark.icon = hail ? '🧊' : '⛈️';
        stormMark.text = hail ? 'HAIL!' : `STORM IN ${mmss(st.t)}`;
        stormMark.sub = hail ? `${flatNow} flattened` : standing > 0 ? `🌾 ${standing} at risk · save: +$${fmt(saveBonus())}` : 'nothing ripe yet';
        stormMark.frac = hail ? 0 : st.t / STORM.lockAt;
        stormMark.urgent = hail || st.t < 15;
        h.storm = stormMark;
        ctx.fx.anchors.set(stormMark.id, target.cx, 5, target.cz);
      }
    } else h.storm = null;
    const tint = h.tint;
    tint.rain = Math.round(mix.rain * 50) / 50;
    tint.heat = Math.round(mix.heat * 50) / 50;
    tint.golden = Math.round(Math.max(mix.golden, goldenAmount(dayPhase(st.day)) * 0.35) * 50) / 50;
    tint.storm = Math.round(mix.storm * 50) / 50;
    h.alertSecs = Math.ceil(st.t);
    const empty = !h.forecast && !h.storm && !h.crows.length && !h.alert && tint.rain + tint.heat + tint.golden + tint.storm === 0;
    if (empty && lastEmpty) return;
    lastEmpty = empty;
    skyHud.publish();
  }

  return {
    id: 'sky',
    order: 620,
    slice: { def: skyDefault, sanitize: sanitizeSky },
    init(c, s) {
      ctx = c;
      st = s;
      skyHud.reset();
      for (const k of WEATHER_KINDS) {
        const d = WEATHER_DEFS[k];
        defSun[k].setHex(d.sun);
        defHemi[k].setHex(d.hemi);
        defSky[k].setHex(d.sky);
      }
      for (const o of ctx.scene.children) {
        if ((o as THREE.DirectionalLight).isDirectionalLight && !sun) sun = o as THREE.DirectionalLight;
        if ((o as THREE.HemisphereLight).isHemisphereLight && !hemi) hemi = o as THREE.HemisphereLight;
      }
      wfx = new WeatherFx(ctx.scene, isMobile());
      snd = new SkySfx(ctx.sfx);
      const p = ctx.world.plot('weatherVane');
      vane = buildVane(ctx.scene, p.x, p.z);
      ctx.world.colliders.addCircle(p.x, p.z, 0.9);
      ctx.world.colliders.build();

      ctx.unlocks.add({ level: WEATHER.level, id: 'sky:weather', label: 'Weather ☁️ rain, heatwaves, golden hour' });
      ctx.unlocks.add({ level: STORM.level, id: 'sky:storms', label: 'Storms ⛈️ hail flattens ripe crops' });
      ctx.fields.addGrowthRate(growthRate);
      ctx.fields.addYieldMod(yieldMod);
      ctx.economy.addPriceMod(priceMod, { transient: true });
      ctx.garage.addSpeedMod(speedMod);

      if (st.target) target = ctx.fields.byId[st.target] ?? null;
      if (st.kind === 'storm' && st.phase === 2 && !target) st.phase = 1;
      skyHud.phaseKey = st.phase && st.kind ? `${st.kind}:${st.phase}` : '';
      if (st.kind === 'heat') refreshFert();
      // resume the tint where the save left it
      if (st.phase && st.kind) mix[st.kind] = st.phase === 2 ? 1 : 0.3;
      if (st.kind === 'rain' && st.phase === 2) wet = 1;
      if (target) {
        cloudX = target.cx;
        cloudZ = target.cz;
        cloudA = 0.9;
        standing = standingRipe(target);
      }

      ctx.bus.on('levelUp', (e) => {
        if (e.level === WEATHER.level) ctx.hud.toast('☁️', 'Weather unlocked! The pill on the right forecasts it');
        if (e.level === STORM.level) ctx.hud.toast('⛈️', 'Storms unlocked: hail flattens ripe crop under the cloud');
        if (st.phase) return;
        // a new level brings its weather soon: the first rain, then the first storm
        if (e.level === WEATHER.level && !(st.seen & SEEN.weather)) st.next = WEATHER.firstGap;
        if (e.level >= STORM.level && st.storms === 0) st.next = Math.min(st.next < 0 ? WEATHER.firstStormGap : st.next, WEATHER.firstStormGap);
      });
      ctx.bus.on('cellsChanged', (e) => {
        if (e.op !== 'harvest' || e.units <= 0 || st.kind !== 'golden' || st.phase !== 2) return;
        const f = ctx.fields.byId[e.field];
        const price = f ? ctx.economy.price(f.crop ?? f.lastCrop) : 0;
        goldExtra += e.units * price * 0.5 * ctx.economy.comboMult * (1 + (f ? f.gradeBonus : 0));
        ctx.fx.particles.emit('sparkle', e.x, 0.9, e.z, Math.min(4, 1 + e.cells), 0, 0, SKY_PAL.vaneGold);
        if (goldT <= 0) {
          goldT = 1.1;
          ctx.fx.overlay.text(e.x, 3.2, e.z, `×${WEATHER.goldenMult} GOLDEN`, 'perfect');
        }
      });

      skyHud.onPillTap = () => {
        if (st.phase === 1 && st.kind) hintT = SKY_HINT_SECS;
      };
      // a long absence (load or a hidden tab coming back): the weather passed
      ctx.bus.on('caughtUp', (e) => {
        if (e.secs >= CALM_SECS) calm();
      });

      // debug / tests: ?sky=rain|heat|golden|storm starts that weather now
      const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('sky');
      if (q && (WEATHER_KINDS as readonly string[]).includes(q)) pendingForce = q as WeatherKind;
      (window as unknown as { __sky?: unknown }).__sky = {
        force: (kind: WeatherKind, phase: 1 | 2 = 2) => forceNow(kind, phase),
        state: () => ({ ...st, wet, mix: { ...mix }, near, standing, flatNow }),
        skip: (sec: number) => {
          if (st.phase) st.t = Math.max(0.01, st.t - sec);
          else st.next = Math.max(0.01, st.next - sec);
        },
      };
    },
    update(dt) {
      st.day = (st.day + dt) % DAY.secs;
      // the hint bubble waits while a banner or alert has the centre, then shows its full time
      if (hintT > 0 && moment.free()) hintT -= dt;
      if (pendingForce && ctx.clock.real > 1.5) {
        const pk = pendingForce;
        pendingForce = null;
        forceNow(pk, 2);
      }
      // weather clock
      if (weatherOn() || st.phase) {
        if (st.phase === 0) {
          if (st.next < 0) st.next = st.seen & SEEN.weather ? nextGap(rnd) : WEATHER.firstGap;
          st.next -= dt;
          if (st.next <= 0) startForecast(chooseKind());
        } else if (st.phase === 1) {
          st.t -= dt;
          // a hand took the target field over: the cloud picks a field the player drives
          if (st.kind === 'storm' && target && crewRun(target)) {
            target = null;
            st.target = '';
          }
          if (st.kind === 'storm' && !target && st.t <= STORM.lockAt) lockTarget();
          if (st.phase === 1 && st.t <= 0) startActive();
        } else {
          st.t -= dt;
          if (st.kind === 'storm') stepStorm();
          if (st.t <= 0) endEvent();
        }
      }
      // mud: fields soak up fast in the rain and dry slowly
      const wetWant = st.kind === 'rain' && st.phase === 2 ? 1 : st.kind === 'storm' && st.phase === 2 ? 0.6 : 0;
      if (wetWant > wet) wet = Math.min(wetWant, wet + dt / WEATHER.wetSecs);
      else wet = Math.max(wetWant, wet - dt / WEATHER.drySecs);
      // storm: lightning while the cloud hangs over the field
      if (target && st.kind === 'storm') {
        boltT -= dt;
        if (boltT <= 0) {
          boltT = STORM.boltGap[0] + rnd() * (STORM.boltGap[1] - STORM.boltGap[0]);
          if (st.phase === 2 || st.t < STORM.lockAt - 4) strike();
        }
        standT -= dt;
        if (standT <= 0) {
          standT = 0.5;
          standing = standingRipe(target);
        }
      }
      if (goldT > 0) goldT -= dt;
      // heat-proofing (fertilizer) refresh and stale crow/storm marks, round robin
      const list = ctx.fields.list;
      fertT -= dt;
      if (fertT <= 0 && st.kind === 'heat') {
        fertT = 0.5;
        const f = list[fertI++ % list.length];
        fert[f.index] = fertShare(f) >= WEATHER.fertShare ? 1 : 0;
      }
      cleanT -= dt;
      if (cleanT <= 0) {
        cleanT = 0.25;
        cleanFlags(list[cleanI++ % list.length]);
      }
      // mud splatter + the hint the first time it slows you
      const v = ctx.garage.active();
      mudOn = speedMod(v) < 0.97;
      if (mudOn && v.kin.speed > 1) {
        mudT -= dt;
        if (mudT <= 0) {
          mudT = 0.09;
          const k = v.kin;
          ctx.fx.particles.emit('clod', k.x - Math.sin(k.heading) * 1.2, 0.2, k.z - Math.cos(k.heading) * 1.2, 2, 0, 0, SKY_PAL.mud, 0.6);
        }
        if (!(st.seen & SEEN.mud)) {
          st.seen |= SEEN.mud;
          ctx.hud.toast('🟫', 'Muddy field: −25% speed until it dries (roads are fine)');
        }
      }
    },
    late(dt) {
      // focus proximity to the storm field (tint, rain, sound)
      const fx = ctx.cam.focus;
      if (target) {
        const d = Math.hypot(fx.x - target.cx, fx.z - target.cz) - target.radius;
        near = 1 - Math.min(1, Math.max(0, d / 40));
      } else near = 0;
      // weather tint weights: the forecast eases the light toward the weather
      const k = st.kind;
      const warnK = st.phase === 1 ? 1 - st.t / WEATHER.warn : 0;
      chase('rain', k === 'rain' ? (st.phase === 2 ? 1 : 0.5 * warnK) : 0, dt, 0.8);
      chase('heat', k === 'heat' ? (st.phase === 2 ? 1 : 0.5 * warnK) : 0, dt, 0.8);
      chase('golden', k === 'golden' ? (st.phase === 2 ? 1 : 0.45 * warnK) : 0, dt, 1.2);
      const hailing = k === 'storm' && st.phase === 2 && WEATHER_DEFS.storm.secs - st.t < STORM.hailSecs;
      const stormWant = k === 'storm' ? (target ? (st.phase === 2 ? 0.45 + 0.55 * near : 0.3 + 0.6 * near * (1 - st.t / STORM.lockAt)) : 0.25 * warnK) : 0;
      chase('storm', stormWant, dt, 0.7);
      applyLight(dt);
      GLOBAL.uRainWet.value = wet;

      // storm cloud drifts in, hangs over the field, then drifts off
      if (target && k === 'storm') {
        cloudX += (target.cx - cloudX) * Math.min(1, dt * 0.35);
        cloudZ += (target.cz - cloudZ) * Math.min(1, dt * 0.35);
        cloudA = Math.min(1, cloudA + dt * 0.5);
      } else {
        cloudX += WIND_X * dt * 6;
        cloudZ += WIND_Z * dt * 6;
        cloudA = Math.max(0, cloudA - dt * 0.35);
      }
      // the cloud thins out while the machine works right under it
      const cloudOpacity = cloudA * (0.92 - 0.4 * Math.max(0, near - 0.7) / 0.3);
      const rainAmt = Math.max(mix.rain, k === 'storm' && target ? mix.storm * near * 0.9 : 0);
      const tw = target ?? null;
      const shadowCover = Math.max(mix.rain * 5, mix.storm * 6);
      const wind = Math.max(mix.storm, mix.rain * 0.4);
      wfx.update(dt, fx.x, fx.z, rainAmt, hailing ? 1 : 0, tw ? tw.cx : 0, tw ? tw.cz : 0, tw ? tw.w : 1, tw ? tw.h : 1, cloudOpacity, cloudX, cloudZ, shadowCover, wind);
      snd.loops(rainAmt, wind * (k === 'storm' ? 0.5 + 0.5 * near : 0.6));

      // the vane turns into the wind; storms make it swing and the cups race
      if (vane) {
        windAng += dt * 0.05 * Math.sin(ctx.clock.time * 0.13);
        const want = windAng + (wind > 0.3 ? Math.sin(ctx.clock.time * 2.3) * 0.6 * wind : 0);
        vaneYaw += (want - vaneYaw) * Math.min(1, dt * 2);
        vane.head.rotation.y = vaneYaw;
        vane.cups.rotation.y += dt * (2 + wind * 14);
      }

      skyHud.pump(dt);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publishHud();
      }
    },
    offline(seconds) {
      if (seconds >= CALM_SECS) calm();
      return null;
    },
    save: () => st,
  };
}
