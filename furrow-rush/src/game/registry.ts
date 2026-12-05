// The System contract every gameplay module implements (DESIGN §13.2). Game.ts only
// knows this interface: it sorts systems by `order`, hands each its save slice,
// and calls update/late every frame.
import type { GameCtx } from './ctx.ts';
import type { SaveData } from './save/schema.ts';

export interface OfflineReport {
  lines: { icon: string; text: string }[];
  coins: number;
  xp: number;
  /** Called once by the Collect button: credit `coins` (M2 modules own their payout). */
  collect?: () => void;
}

export interface Slice<S> {
  def(): S;
  sanitize(raw: unknown): S;
}

export interface System<S = unknown> {
  /** Also the save-slice key. */
  id: string;
  /** 100 input, 200 vehicles, 300 fields, 350 tank, 400 economy, 500 goals, 600 world-ai, 900 fx. */
  order: number;
  slice?: Slice<S>;
  /**
   * Before ANY system's init: set shared context every init may read (the levels
   * system sets ctx.unlocks.level from the raw save, so systems that run before it
   * see the real level on load). Must only read the raw slices, never other systems.
   */
  boot?(ctx: GameCtx, slices: Record<string, unknown>): void;
  /** Register ops/crops/vehicles/pads/tracks/panels/unlocks here. */
  init(ctx: GameCtx, state: S): void;
  /** Gameplay; must not allocate. */
  update?(dt: number): void;
  /** After the camera: overlays, HUD publish. */
  late?(dt: number): void;
  /** Called once on load after the clock catch-up. */
  offline?(seconds: number): OfflineReport | null;
  /** The slice to save (defaults to the state object passed to init). */
  save?(): S;
  /** Write top-level save parts the system owns (the fields system writes cells). */
  writeSave?(data: SaveData): void;
  dispose?(): void;
}

export type SystemFactory = () => System<never> | System<unknown> | System<any>;

/** Loaded systems with their live slice state. */
export class Registry {
  readonly systems: System<any>[] = [];
  private states = new Map<string, unknown>();
  /** Systems whose init ran (a save before that keeps their previous slice). */
  private inited = new Set<string>();

  constructor(factories: SystemFactory[]) {
    for (const f of factories) this.systems.push(f() as System<any>);
    this.systems.sort((a, b) => a.order - b.order);
    const ids = new Set<string>();
    for (const s of this.systems) {
      if (ids.has(s.id)) throw new Error('duplicate system id ' + s.id);
      ids.add(s.id);
    }
  }

  /** Sanitize each slice from the save (or default it) and init every system in order. */
  init(ctx: GameCtx, slices: Record<string, unknown>): void {
    for (const s of this.systems) s.boot?.(ctx, slices);
    for (const s of this.systems) {
      let st: unknown = undefined;
      if (s.slice) {
        try {
          st = slices[s.id] === undefined ? s.slice.def() : s.slice.sanitize(slices[s.id]);
        } catch (e) {
          console.warn('slice reset', s.id, e);
          st = s.slice.def();
        }
        this.states.set(s.id, st);
      }
      s.init(ctx, st);
      this.inited.add(s.id);
    }
  }

  update(dt: number): void {
    const list = this.systems;
    for (let i = 0; i < list.length; i++) list[i].update?.(dt);
  }

  late(dt: number): void {
    const list = this.systems;
    for (let i = 0; i < list.length; i++) list[i].late?.(dt);
  }

  /** Slices for the save; unknown keys from `prev` (newer modules) are kept untouched. */
  collect(prev: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...prev };
    for (const s of this.systems) {
      if (!s.slice || !this.inited.has(s.id)) continue;
      const v = s.save ? s.save() : this.states.get(s.id);
      if (v !== undefined) out[s.id] = v;
    }
    return out;
  }

  writeExtra(data: SaveData): void {
    for (const s of this.systems) s.writeSave?.(data);
  }

  offline(seconds: number): OfflineReport[] {
    const out: OfflineReport[] = [];
    for (const s of this.systems) {
      const r = s.offline?.(seconds);
      if (r) out.push(r);
    }
    return out;
  }

  dispose(): void {
    for (const s of this.systems) s.dispose?.();
  }
}
