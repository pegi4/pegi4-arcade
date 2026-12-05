// GameCtx: the registries every system talks through (DESIGN §13.3). Systems never
// import each other; they read/write these objects and the bus.
import type * as THREE from 'three';
import type { Sfx } from './audio/sfx';
import type { EngineVoice } from './audio/engine';
import { Bus } from './bus';
import { CROPS, type CropDef } from './config/crops';
import { M1_UNLOCKS, type UnlockDef } from './config/levels';
import type { TrackDef } from './config/economy';
import { Field } from './field/Field';
import { OPS, TOOL_OP, registerOp, type CellOp, type OpCtx } from './field/ops';
import type { Anchors } from './fx/anchors';
import type { Coins } from './fx/coins';
import type { Waves } from './fx/waves';
import type { Grain } from './fx/grain';
import type { Juice } from './fx/juice';
import type { Overlay } from './fx/overlay';
import type { Particles } from './fx/particles';
import type { Steer } from './input/steer';
import type { CameraRig } from './render/camera';
import type { SaveData } from './save/schema';
import type { CropId, FieldId, OpId, ToolId, TrackId, VehicleId } from './state';
import type { GoalView, HudStore, SettingsState } from './ui/hudStore';
import type { KinState } from './vehicles/kinematics';
import { Colliders } from './world/colliders';
import { FIELDS, PIT, PLOTS, onRoad, type Plot, type PlotName } from './world/layout';

/** One implement's working line, filled by the garage and swept by the fields system. */
export interface Worker {
  vehicle: VehicleId;
  op: OpId | null;
  down: boolean;
  width: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  pax: number;
  paz: number;
  pbx: number;
  pbz: number;
  hasPrev: boolean;
  /** Field under the working line. */
  field: Field | null;
  /** Units the receiving tank can still take (harvest). */
  room: number;
  /** Harvest only this crop (the part-full tank holds it); null: any. */
  lock: CropId | null;
  crop: CropId;
  /** This frame's results. */
  cells: number;
  units: number;
  bumpers: number;
  /** Current pass (Perfect Row). */
  passCells: number;
  passSwept: number;
  passMin: number;
  passMax: number;
}

export const newWorker = (vehicle: VehicleId): Worker => ({
  vehicle, op: null, down: false, width: 4, ax: 0, az: 0, bx: 0, bz: 0, pax: 0, paz: 0, pbx: 0, pbz: 0, hasPrev: false,
  field: null, room: 0, lock: null, crop: 'wheat', cells: 0, units: 0, bumpers: 0, passCells: 0, passSwept: 0, passMin: 1e9, passMax: -1e9,
});

export class FieldsApi {
  readonly list: Field[] = FIELDS.map((l, i) => new Field(l, i));
  readonly byId = Object.fromEntries(this.list.map((f) => [f.id, f])) as Record<FieldId, Field>;
  readonly workers: Worker[] = [];
  readonly growthRates: Array<(f: Field) => number> = [];
  readonly yieldMods: Array<(f: Field, i: number) => number> = [];
  /** Fields an AI crew is running: dock nags skip them. */
  readonly claimed = new Set<FieldId>();
  /** Tutorial: U-turn ghost arcs left to show (first 3 fields). */
  tutorialArcs = 3;
  /** Wheel-track segments written by the garage each frame: (x0, z0, x1, z1)*. */
  readonly tracks = new Float32Array(4 * 24);
  trackN = 0;
  private probeCtx: OpCtx = { room: 0, lock: null, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 };

  /** Would `op` change any cell under the line a-b? (implements lower only then) */
  probe(op: OpId, ax: number, az: number, bx: number, bz: number, room: number, lock: CropId | null = null): Field | null {
    const o = OPS.get(op);
    if (!o) return null;
    const c = this.probeCtx;
    c.room = room;
    c.lock = lock;
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(len / 0.7) + 1);
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      for (let j = 0; j < this.list.length; j++) {
        const f = this.list[j];
        if (!f.owned) continue;
        const i = f.cellAt(x, z);
        if (i >= 0 && o.accepts(f, i, c)) return f;
      }
    }
    return null;
  }

  addTrack(x0: number, z0: number, x1: number, z1: number): void {
    if (this.trackN >= 24) return;
    const o = this.trackN++ * 4;
    this.tracks[o] = x0;
    this.tracks[o + 1] = z0;
    this.tracks[o + 2] = x1;
    this.tracks[o + 3] = z1;
  }

  get(id: FieldId): Field {
    return this.byId[id];
  }
  at(x: number, z: number, pad = 0): Field | null {
    for (const f of this.list) if (f.contains(x, z, pad)) return f;
    return null;
  }
  ops(): Map<string, CellOp> {
    return OPS;
  }
  registerOp(op: CellOp): void {
    registerOp(op);
  }
  registerCrop(def: CropDef): void {
    CROPS[def.id] = def;
  }
  addGrowthRate(fn: (f: Field) => number): void {
    this.growthRates.push(fn);
  }
  addYieldMod(fn: (f: Field, i: number) => number): void {
    this.yieldMods.push(fn);
  }
  addWorker(w: Worker): void {
    this.workers.push(w);
  }
  owned(): Field[] {
    return this.list.filter((f) => f.owned);
  }
}

/** The assisted headland U-turn the garage would run now (also drawn as the ghost arc). */
export interface UturnPlan {
  ok: boolean;
  /** +1 turns toward the vehicle's right ((cos h, -sin h)), -1 toward its left. */
  side: number;
  /** Travel heading the turn starts from. */
  heading: number;
  /** Straight run (keyhole) before the half-circle, from the pivot now. */
  run: number;
  radius: number;
  /** Arc centre in world space. */
  cx: number;
  cz: number;
  /** Metres from the implement to the field edge (preview distance). */
  toEdge: number;
}

export const newPlan = (): UturnPlan => ({ ok: false, side: 1, heading: 0, run: 0, radius: 2, cx: 0, cz: 0, toEdge: 99 });

export interface VehicleRec {
  id: VehicleId;
  name: string;
  icon: string;
  kin: KinState;
  camDist: number;
  tool: ToolId | null;
  worker: Worker;
  /** Field the vehicle body is in. */
  fieldId: FieldId | null;
  /** Seconds left of a scripted U-turn. */
  uturn: number;
  /** U-turn the assist would run (side chosen by the unworked strip). */
  plan: UturnPlan;
  /** This machine harvests (dock RIPE! badge). */
  harvests: boolean;
  /** The ops this machine can run on a field. */
  ops: OpId[];
  root: THREE.Object3D;
}

/**
 * A tractor implement added by an M2 module (registerImplement). The field racks
 * hitch it whenever `wants(field)` says so (the seeder still wins on a seed-phase field); the module draws
 * its own mesh at `GarageApi.trailer` (trailed) or behind the tractor (mounted).
 */
export interface ImplementDef {
  id: ToolId;
  name: string;
  /** Op its working line runs (null: carries only, like a trailer). */
  op: OpId | null;
  /** Drawbar length when trailed (tractrix pose in GarageApi.trailer); 0 = mounted. */
  drawbar: number;
  /** Working line this far behind the trailed axle (or behind the tractor's rear axle when mounted). */
  workBack: number;
  /** Fixed working width (m); 0 uses the toolbar width. */
  width: number;
  /** Geometry flown on the swap parabola (vertex-coloured). */
  flyer?: THREE.BufferGeometry;
  /** Dock badge on the tractor chip while some owned field wants this tool. */
  badge?: string;
  /** The rack hitches this tool on `f` (checked before the M1 cultivator/seeder). */
  wants(f: Field): boolean;
  /** False keeps it hitched (a loaded trailer). */
  canDetach?(): boolean;
  /** 0..1 progress on `f` for the dock badge while working it. */
  progress?(f: Field): number;
}

export class GarageApi {
  readonly vehicles: VehicleRec[] = [];
  activeId: VehicleId = 'combine';
  /** Set by the garage system. */
  setActive: (id: VehicleId) => void = () => {};
  /** M2 tractor implements (see ImplementDef). */
  readonly implements: ImplementDef[] = [];
  /** Pose of the tractor's trailed tool (seeder or an M2 implement), written by the garage. */
  readonly trailer = { x: 0, z: 0, heading: 0 };

  registerImplement(d: ImplementDef): void {
    this.implements.push(d);
    if (d.op) TOOL_OP[d.id] = d.op;
  }
  implement(id: ToolId | null): ImplementDef | undefined {
    if (!id) return undefined;
    for (const d of this.implements) if (d.id === id) return d;
    return undefined;
  }

  active(): VehicleRec {
    return this.get(this.activeId) ?? this.vehicles[0];
  }
  get(id: VehicleId): VehicleRec | undefined {
    for (const v of this.vehicles) if (v.id === id) return v;
    return undefined;
  }
  registerVehicle(v: VehicleRec): void {
    this.vehicles.push(v);
  }
  /** Top-speed multipliers (M2: mud). Called every frame per vehicle: must not allocate. */
  readonly speedMods: Array<(v: VehicleRec) => number> = [];
  addSpeedMod(fn: (v: VehicleRec) => number): void {
    this.speedMods.push(fn);
  }
  speedMult(v: VehicleRec): number {
    let m = 1;
    for (let i = 0; i < this.speedMods.length; i++) m *= this.speedMods[i](v);
    return m;
  }
}

export interface PadDef {
  id: string;
  x: number;
  z: number;
  radius?: number;
  icon: string;
  title: () => string;
  /** Null hides the price (max level). */
  price: () => number | null;
  /** Reason the pad is closed ("L4"), or null when it can be bought. */
  locked: () => string | null;
  visible: () => boolean;
  onBuy: () => void;
}

export interface PadHandle extends PadDef {
  progress: number;
  near: boolean;
  punch: number;
}

export class PadsApi {
  readonly list: PadHandle[] = [];
  /** Money drained into the pad being paid right now (saves add it back). */
  held = 0;
  add(def: PadDef): PadHandle {
    const h: PadHandle = { radius: 2.6, ...def, progress: 0, near: false, punch: 0 };
    this.list.push(h);
    return h;
  }
}

export interface ShopTrack extends TrackDef {
  x: number;
  z: number;
}

export class ShopApi {
  readonly tracks: ShopTrack[] = [];
  levels: Record<string, number> = {};
  /** Set by the shop system: creates the pay pad. */
  onAdd: (t: ShopTrack) => void = () => {};

  addTrack(t: ShopTrack): void {
    this.tracks.push(t);
    this.onAdd(t);
  }
  level(id: TrackId): number {
    return this.levels[id] ?? 0;
  }
}

export interface EconomyState {
  money: number;
  lifetime: number;
  harvested: number;
  sold: Record<string, number>;
}

export class EconomyApi {
  s: EconomyState = { money: 0, lifetime: 0, harvested: 0, sold: {} };
  /** Current work-combo multiplier (set by the combo system). */
  comboMult = 1;
  readonly saleMods: Array<(value: number, crop: CropId | null) => number> = [];
  readonly priceMods: Array<(crop: CropId) => number> = [];
  /** Per price mod: part of the market (demand, hot crop: the silo re-applies it at sale). */
  private readonly modMarket: boolean[] = [];
  /** Per price mod: short-lived (golden hour, hot crop): offline earnings skip it. */
  private readonly modTransient: boolean[] = [];
  private bus: Bus;
  private evt = { amount: 0, src: '' };

  constructor(bus: Bus) {
    this.bus = bus;
  }
  get money(): number {
    return this.s.money;
  }
  addSaleMod(fn: (value: number, crop: CropId | null) => number): void {
    this.saleMods.push(fn);
  }
  /**
   * `market`: a market factor (demand, hot crop) the silo strips at intake and
   * re-applies at sale. `transient`: lasts seconds or minutes (golden hour, hot
   * crop), so offline earnings over hours never use it.
   */
  addPriceMod(fn: (crop: CropId) => number, opts?: { market?: boolean; transient?: boolean }): void {
    this.priceMods.push(fn);
    this.modMarket.push(!!opts?.market);
    this.modTransient.push(!!opts?.transient);
  }
  price(crop: CropId): number {
    let p = CROPS[crop]?.price ?? 0;
    for (let i = 0; i < this.priceMods.length; i++) p *= this.priceMods[i](crop);
    return p;
  }
  /** The price without short-lived mods (offline earnings over hours). */
  steadyPrice(crop: CropId): number {
    let p = CROPS[crop]?.price ?? 0;
    for (let i = 0; i < this.priceMods.length; i++) if (!this.modTransient[i]) p *= this.priceMods[i](crop);
    return p;
  }
  /** The market part of the price multiplier (demand x hot crop); `steady` skips the hot crop. */
  marketMult(crop: CropId, steady = false): number {
    let m = 1;
    for (let i = 0; i < this.priceMods.length; i++) if (this.modMarket[i] && !(steady && this.modTransient[i])) m *= this.priceMods[i](crop);
    return m;
  }
  saleValue(value: number, crop: CropId | null): number {
    for (let i = 0; i < this.saleMods.length; i++) value *= this.saleMods[i](value, crop);
    return value;
  }
  earn(n: number, src: string): void {
    if (!(n > 0)) return;
    this.s.money = Math.min(1e15, this.s.money + n);
    this.s.lifetime = Math.min(1e15, this.s.lifetime + n);
    this.evt.amount = n;
    this.evt.src = src;
    this.bus.emit('earned', this.evt);
  }
  spend(n: number): boolean {
    if (n > this.s.money + 1e-9) return false;
    this.s.money = Math.max(0, this.s.money - n);
    return true;
  }
  /** Spends what it can; returns the amount taken. */
  spendUpTo(n: number): number {
    const t = Math.min(n, this.s.money);
    this.s.money -= t;
    return t;
  }
}

export class UnlocksApi {
  readonly list: UnlockDef[] = [...M1_UNLOCKS];
  level = 1;
  xp = 0;
  bonusXp = 0;
  add(u: UnlockDef): void {
    this.list.push(u);
  }
  has(id: string): boolean {
    for (const u of this.list) if (u.id === id) return this.level >= u.level;
    return true;
  }
  levelOf(id: string): number {
    for (const u of this.list) if (u.id === id) return u.level;
    return 1;
  }
  at(level: number): string[] {
    return this.list.filter((u) => u.level === level).map((u) => u.label);
  }
}

export class GoalsApi {
  current: GoalView | null = null;
  /** World target of the current goal. */
  target = { x: 0, z: 0, has: false, path: false };
  provider: (() => GoalView | null) | null = null;
  setProvider(fn: (() => GoalView | null) | null): void {
    this.provider = fn;
  }
}

export class WorldApi {
  readonly colliders = new Colliders();
  readonly pit = PIT;
  plot(name: PlotName): Plot {
    return PLOTS[name];
  }
  onRoad(x: number, z: number): boolean {
    return onRoad(x, z);
  }
}

export interface Tank {
  units: number;
  value: number;
  /** The same grain's value with the market (demand x hot) taken out: what the silo stores. */
  neutral: number;
  cap: number;
  crop: CropId | null;
  unloading: boolean;
  /** 0..1 auger swing. */
  auger: number;
  /** Side the auger swings to: +1 right, -1 left (toward the sink). */
  side: number;
  /** Auger tip in world space (written by the garage). */
  tip: { x: number; y: number; z: number };
}

export interface Sink {
  id: string;
  x: number;
  z: number;
  radius: number;
  active(): boolean;
  /** Units of `crop` it can take right now (omitted: no limit). A tank never pours more. */
  room?(crop: CropId | null): number;
  /**
   * Receive grain; called every frame while pouring. `neutral` is the grain's
   * value with the market factor of harvest time taken out (omitted: work it out now).
   */
  accept(units: number, value: number, crop: CropId | null, vehicle: VehicleId, done: boolean, neutral?: number): void;
}

export class StorageApi {
  readonly tanks = new Map<VehicleId, Tank>();
  readonly sinks: Sink[] = [];
  tankOf(id: VehicleId): Tank | undefined {
    return this.tanks.get(id);
  }
  addTank(id: VehicleId, t: Tank): void {
    this.tanks.set(id, t);
  }
  addSink(s: Sink): void {
    this.sinks.push(s);
  }
}

export interface HudActions {
  selectVehicle(id: VehicleId): void;
  selectCrop(id: CropId): void;
  setSettings(p: Partial<SettingsState>): void;
  toggleSettings(open: boolean): void;
  dismissOffline(): void;
}

export interface Fx {
  overlay: Overlay;
  particles: Particles;
  grain: Grain;
  coins: Coins;
  juice: Juice;
  anchors: Anchors;
  waves: Waves;
}

export interface GameCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  root: HTMLElement;
  input: Steer;
  /** `away`: capped offline seconds for module reports (0 below 90 s); `awayRaw`: the real absence at load. */
  clock: { farm: number; real: number; time: number; away: number; awayRaw: number };
  rng: () => number;
  bus: Bus;
  hud: HudStore;
  sfx: Sfx;
  engine: EngineVoice;
  fx: Fx;
  cam: CameraRig;
  fields: FieldsApi;
  garage: GarageApi;
  pads: PadsApi;
  shop: ShopApi;
  economy: EconomyApi;
  unlocks: UnlocksApi;
  goals: GoalsApi;
  world: WorldApi;
  storage: StorageApi;
  settings: SettingsState;
  actions: HudActions;
  save: SaveData;
  flags: { dev: boolean; bench: boolean; fps: boolean; fresh: boolean };
  saveNow(): void;
  /**
   * Start a new farm (Harvest Festival): saves, hands the current slices to `make`,
   * writes a save holding only the slices it returns (no fields), and reloads.
   */
  restart(make: (slices: Record<string, unknown>) => Record<string, unknown>): void;
}

export interface CtxDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  root: HTMLElement;
  input: Steer;
  rng: () => number;
  hud: HudStore;
  sfx: Sfx;
  engine: EngineVoice;
  fx: Fx;
  cam: CameraRig;
  save: SaveData;
  flags: GameCtx['flags'];
  saveNow(): void;
  restart?: GameCtx['restart'];
}

export function createCtx(d: CtxDeps): GameCtx {
  const bus = new Bus();
  const noop = () => {};
  return {
    restart: noop,
    ...d,
    clock: { farm: d.save.farm, real: 0, time: 0, away: 0, awayRaw: 0 },
    bus,
    fields: new FieldsApi(),
    garage: new GarageApi(),
    pads: new PadsApi(),
    shop: new ShopApi(),
    economy: new EconomyApi(bus),
    unlocks: new UnlocksApi(),
    goals: new GoalsApi(),
    world: new WorldApi(),
    storage: new StorageApi(),
    settings: d.hud.draft.settings,
    actions: { selectVehicle: noop, selectCrop: noop, setSettings: noop, toggleSettings: noop, dismissOffline: noop },
  };
}
