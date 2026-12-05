// Game shell: renderer, rAF loop, dt clamp, system run order, camera + lights,
// resize, adaptive DPR, visibility pause and the autosave timer. NO gameplay here:
// everything the player does lives in systems (see systems/index.ts).
import * as THREE from 'three';
import { EngineVoice } from './audio/engine';
import { Sfx } from './audio/sfx';
import { PAL } from './config/palette';
import { TRUCK } from './config/haul';
import { COMBINE, MOVE, TRACTOR } from './config/vehicles';
import { createCtx, type GameCtx } from './ctx';
import { installBench } from './debug/bench';
import { installHook } from './debug/hook';
import { PerfPanel } from './debug/perf';
import { Anchors } from './fx/anchors';
import { Coins } from './fx/coins';
import { Grain } from './fx/grain';
import { Juice } from './fx/juice';
import { Overlay } from './fx/overlay';
import { Particles } from './fx/particles';
import { Waves } from './fx/waves';
import { Joystick } from './input/joystick';
import { Steer, steerSystem } from './input/steer';
import { Registry } from './registry';
import { CAM, CAMERA_YAW, CameraRig } from './render/camera';
import { Lights } from './render/lights';
import { occludeUniforms } from './render/materials';
import { PerfTracker, shadowSize } from './render/quality';
import { SaveOwner } from './save/owner';
import { emptySave, type SaveData } from './save/schema';
import { BAK_KEY } from './save/schema';
import { loadSave, writeSave } from './save/store';
import { OFFLINE } from './systems/offline';
import { SYSTEMS } from './systems/index';
import type { HudStore } from './ui/hudStore';
import { moment } from './ui/moment';

/** What the centre slot shows (the ghost thumb is fixed elsewhere and does not count). */
const CENTER_ITEMS = '.banner, .stamp, .toast, .meta-pop, .sky-alert';

const AUTOSAVE_SECS = 10;
const MIN_SAVE_GAP_MS = 2000;

export class Game {
  readonly ctx: GameCtx;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private container: HTMLElement;
  private hud: HudStore;
  private registry: Registry;
  private rig: CameraRig;
  /** The centre HUD slot, and whether it sits low (see placeCenter). */
  private centerEl: HTMLElement | null = null;
  private centerLow = false;
  private centerWantT = 0;
  private lights: Lights;
  private perf = new PerfTracker();
  private joy: Joystick;
  private owner: SaveOwner | null = null;
  private saveData: SaveData;
  private readonly: boolean;
  private raf = 0;
  private last = 0;
  private running = false;
  private leaving = false;
  private saveT = 0;
  private lastSaveAt = 0;
  /** False until every system is initialised and the offline pass ran: saves wait. */
  private booted = false;
  /** A write failed (storage full): the player was told once. */
  private saveFailed = false;
  /** Date.now() when the tab was hidden (0: visible). */
  private hiddenAt = 0;
  private perfPanel: PerfPanel | null = null;
  /** JS ms spent in update+late this frame (bench, ?fps). */
  updateMs = 0;
  /** Debug/bench hook run at the start of every step. */
  onStep: ((dt: number) => void) | null = null;

  constructor(container: HTMLElement, hud: HudStore) {
    this.container = container;
    this.hud = hud;
    const q = new URLSearchParams(location.search);
    const flags = { dev: q.has('dev'), bench: q.has('bench'), fps: q.has('fps') || q.has('bench'), fresh: false };

    const dpr = window.devicePixelRatio || 1;
    this.renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.perf.pixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(PAL.sky);
    this.scene.fog = new THREE.Fog(PAL.fog, 55, 130);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 220);
    this.lights = new Lights(this.scene, shadowSize());

    // save: a bench never touches the real save
    if (flags.bench) {
      this.saveData = emptySave();
      this.readonly = true;
      flags.fresh = true;
    } else {
      const loaded = loadSave(this.storage());
      this.saveData = loaded.data;
      this.readonly = loaded.readonly;
      flags.fresh = loaded.status === 'fresh' || loaded.status === 'reset' || loaded.status === 'newer' || loaded.status === 'stuck';
      if (loaded.status === 'newer' || loaded.status === 'stuck') hud.draft.newer = true;
      // a read-only tab never claims the save: it must not stop the tab that can write
      if (!loaded.readonly) this.owner = new SaveOwner(() => this.lose());
      if (loaded.status === 'bak') setTimeout(() => hud.toast('🛟', 'Restored your farm from a backup'), 900);
      if (loaded.status === 'reset') setTimeout(() => hud.toast('⚠️', 'Your save could not be read: a copy was kept. Starting a new farm.'), 900);
    }

    const sfx = new Sfx();
    const juice = new Juice(hud.draft.settings);
    this.rig = new CameraRig(this.camera, juice);
    const overlay = new Overlay(container);
    const particles = new Particles(this.scene);
    const fx = { overlay, particles, grain: new Grain(this.scene, particles), coins: new Coins(overlay.root), juice, anchors: new Anchors(), waves: new Waves(this.scene) };
    this.joy = new Joystick(container);
    const steer = new Steer(this.joy);
    this.ctx = createCtx({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      root: container,
      input: steer,
      rng: Math.random,
      hud,
      sfx,
      engine: new EngineVoice(sfx),
      fx,
      cam: this.rig,
      save: this.saveData,
      flags,
      saveNow: () => this.persist(false),
      restart: (make) => this.restart(make),
    });
    moment.reset();
    this.registry = new Registry([() => steerSystem(steer), ...SYSTEMS]);
    this.registry.init(this.ctx, this.saveData.slices);
    const reports = this.registry.offline(this.ctx.clock.away);
    if (reports.length) hud.draft.offline = reports;
    // only now may anything write the save (a save during init would store half-built
    // slices and reset savedAt before the offline pass read it)
    this.booted = true;
    this.ctx.actions.dismissOffline = () => {
      hud.draft.offline = null;
      hud.flush(true);
    };
    if (hud.draft.newer) setTimeout(() => hud.toast('⚠️', 'This save is from a newer version: playing without saving.'), 800);

    this.perf.onChange = (r) => {
      this.renderer.setPixelRatio(r);
      this.resize();
    };
    if (flags.fps) this.perfPanel = new PerfPanel(container);
    if (flags.bench) {
      this.perf.adaptive = false;
      installBench(this);
    }
    installHook(this);

    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    this.resize();
    hud.flush(true);
  }

  private storage(): Storage | null {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  start(): void {
    if (this.running || this.leaving) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Another tab took the save over: stop and never write again. */
  private lose(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.stop();
    this.ctx.sfx.suspend();
    this.hud.draft.elsewhere = true;
    this.hud.flush(true);
  }

  /** Write the save (throttled to once per 2 s unless forced). */
  persist(force: boolean): void {
    if (this.leaving || this.readonly) return;
    if (!this.booted) {
      // asked during start-up: save soon after instead
      this.saveT = Math.max(this.saveT, AUTOSAVE_SECS - 2);
      return;
    }
    const now = performance.now();
    if (!force && now - this.lastSaveAt < MIN_SAVE_GAP_MS) {
      this.saveT = Math.max(this.saveT, AUTOSAVE_SECS - 2);
      return;
    }
    if (this.owner && !this.owner.mine) {
      this.lose();
      return;
    }
    this.lastSaveAt = now;
    const d = this.saveData;
    d.farm = this.ctx.clock.farm;
    d.slices = this.registry.collect(d.slices);
    this.registry.writeExtra(d);
    const store = this.storage();
    let r = writeSave(store, d);
    if (r === 'fail' && store) {
      // storage full (the arcade's games share one origin): drop our backup and retry
      try {
        store.removeItem(BAK_KEY);
      } catch {
        /* ignore */
      }
      r = writeSave(store, d, false);
    }
    if (r === 'fail' && !this.saveFailed) {
      this.saveFailed = true;
      this.hud.toast('⚠️', "Can't save: browser storage is full");
    } else if (r === 'ok') this.saveFailed = false;
  }

  /** A new farm from the kept slices (Harvest Festival): write it, drop the backup, reload. */
  private restart(make: (slices: Record<string, unknown>) => Record<string, unknown>): void {
    if (this.leaving || this.readonly) return;
    this.persist(true);
    if (this.leaving) return;
    const next = emptySave();
    next.farm = 0;
    next.slices = make(this.saveData.slices);
    const store = this.storage();
    this.leaving = true;
    this.stop();
    if (writeSave(store, next, false) !== 'ok') {
      this.leaving = false;
      this.start();
      this.hud.toast('⚠️', "Can't start the festival: browser storage is full");
      return;
    }
    // the new farm has no fields yet: without this the loader would bring the backup back
    try {
      store?.removeItem(BAK_KEY);
    } catch {
      /* ignore */
    }
    this.ctx.sfx.suspend();
    location.reload();
  }

  /** A hidden tab is back after `away` s: fields catch up, and a real absence runs the offline pass. */
  private resume(away: number): void {
    if (!(away > 0) || this.leaving) return;
    const ctx = this.ctx;
    ctx.bus.emit('resumed', { secs: away });
    if (away < OFFLINE.minSecs || ctx.flags.bench) return;
    ctx.clock.away = Math.min(OFFLINE.capSecs, away);
    ctx.clock.awayRaw = away;
    const reports = this.registry.offline(ctx.clock.away);
    ctx.clock.away = 0;
    if (reports.length) this.hud.draft.offline = reports;
    this.persist(true);
    this.hud.flush(true);
  }

  private onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
      this.persist(true);
      this.ctx.sfx.suspend();
      this.joy.cancel();
    } else {
      this.ctx.sfx.resume();
      this.last = performance.now();
      const away = this.hiddenAt ? (Date.now() - this.hiddenAt) / 1000 : 0;
      this.hiddenAt = 0;
      this.resume(away);
    }
  };

  private onPageHide = () => this.persist(true);

  resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.rig.resize(w, h);
    this.ctx.fx.overlay.resize(w, h);
    this.ctx.fx.anchors.resize(w, h);
    this.ctx.fx.coins.resize(w, h);
  };

  private frame = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) dt = 1 / 60;
    this.perf.track(dt);
    this.step(dt);
    this.renderer.render(this.scene, this.camera);
    this.perfPanel?.update(this.perf, this.renderer, this.updateMs);
  };

  /** One simulation + presentation step (also used by the debug hook). */
  step(dt: number): void {
    const t0 = performance.now();
    const ctx = this.ctx;
    this.onStep?.(dt);
    ctx.clock.real += dt;
    ctx.clock.time += dt;
    const scale = ctx.fx.juice.tick(dt);
    if (scale > 0) {
      const sdt = dt * scale;
      ctx.clock.farm += sdt;
      this.registry.update(sdt);
    }
    this.updateCamera(dt);
    this.registry.late(dt);
    this.saveT += dt;
    if (this.saveT >= AUTOSAVE_SECS) {
      this.saveT = 0;
      this.persist(false);
    }
    this.updateMs = performance.now() - t0;
  }

  private updateCamera(dt: number): void {
    const ctx = this.ctx;
    const v = ctx.garage.active();
    const k = v.kin;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    // follow the turn pivot (body centre): a fast pivot spins the machine in place on screen
    const back = -(v.id === 'combine' ? COMBINE.move.pivot : v.id === 'tractor' ? TRACTOR.move.pivot : v.id === 'truck' ? TRUCK.move.pivot : 0);
    // keep the owned field the vehicle works in on screen
    const w = v.worker;
    const f = w.field && w.field.owned && w.field.contains(k.x, k.z, 8) ? w.field : v.fieldId ? ctx.fields.byId[v.fieldId] : null;
    if (f && f.owned) this.rig.frameField(true, f.cx, f.cz, f.radius);
    else if (!ctx.input.touched && ctx.goals.target.has) {
      // opening shot: until the first drag, frame the machine together with the goal's field
      const g = ctx.goals.target;
      const gf = ctx.fields.at(g.x, g.z);
      if (gf && Math.hypot(g.x - k.x, g.z - k.z) < 40) this.rig.frameField(true, gf.cx, gf.cz, gf.radius, CAM.introBlend);
      else this.rig.frameField(false);
    } else this.rig.frameField(false);
    const held = this.joy.active || ctx.input.throttle > MOVE.steerFrom;
    this.rig.update(dt, k.x - sn * back, k.z - cs * back, sn * k.speed, cs * k.speed, v.camDist, k.speed, w.width, held);
    if (this.rig.pending.on) ctx.fx.anchors.set('peek', this.rig.pending.x, 2, this.rig.pending.z);
    moment.driving = held || k.speed > 0.5;
    this.placeCenter(dt, sn, cs, k.speed);
    occludeUniforms.uPlayer.value.set(k.x - sn * back, 1.4, k.z - cs * back);
    occludeUniforms.uCam.value.copy(this.camera.position);
    this.lights.follow(this.rig.look.x, this.rig.look.z);
  }

  /**
   * Banners, stamps and tips sit at the top, unless the machine drives up the screen:
   * then they move to the bottom (behind it) so they never cover where it is heading.
   * The side only flips while nothing is showing (no jump mid-banner).
   */
  private placeCenter(dt: number, sn: number, cs: number, speed: number): void {
    if (!this.centerEl || !this.centerEl.isConnected) this.centerEl = document.querySelector<HTMLElement>('.slot-center');
    const el = this.centerEl;
    if (!el) return;
    // screen-up in world is (-sin yaw, -cos yaw)
    const up = -(sn * Math.sin(CAMERA_YAW) + cs * Math.cos(CAMERA_YAW));
    const want = speed > 1 && up > 0.35 ? true : speed > 1 && up < -0.2 ? false : this.centerLow;
    this.centerWantT = want !== this.centerLow ? this.centerWantT + dt : 0;
    if (this.centerWantT < 0.25 || el.querySelector(CENTER_ITEMS)) return;
    this.centerLow = want;
    this.centerWantT = 0;
    el.classList.toggle('slot-center-low', want);
  }

  dispose(): void {
    this.stop();
    this.persist(true);
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
    this.registry.dispose();
    this.joy.dispose();
    this.owner?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
