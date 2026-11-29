// Persistent game state + a tiny observable store the React HUD subscribes to.
import { type CarryType, type UpgradeId, WAVES, type TowerKind } from './config';

export interface SaveData {
  v: number;
  gold: number;
  stack: CarryType[];
  upgrades: Record<UpgradeId, number>;
  /** id -> amount already paid per resource; `done` once complete. */
  unlocks: Record<string, { paid: Record<string, number>; done: boolean }>;
  sawIn: number;
  sawOut: number;
  marketStock: CarryType[];
  coinPile: number;
  towers: Record<number, { kind: TowerKind; ammo: number }>;
  workers: Array<'lumberjack' | 'carrier'>;
  /** Items on each worker's back, parallel to `workers`. */
  workerStacks: CarryType[][];
  /** Loose items lying on the ground (respawned near camp on load). */
  dropped: CarryType[];
  wave: number;
  waveTimer: number;
  px: number;
  pz: number;
  muted: boolean;
  stats: { felled: number; kills: number; earned: number };
  tutorial: number;
}

const KEY = 'backstack.save.v1';

export function defaultSave(): SaveData {
  return {
    v: 1,
    gold: 0,
    stack: [],
    upgrades: { speed: 0, power: 0, capacity: 0, workers: 0, tractor: 0, sawmill: 0, market: 0, towers: 0 },
    unlocks: {},
    sawIn: 0,
    sawOut: 0,
    marketStock: [],
    coinPile: 0,
    towers: {},
    workers: [],
    workerStacks: [],
    dropped: [],
    wave: 0,
    waveTimer: WAVES.firstDelay,
    px: 0,
    pz: 2.5,
    muted: false,
    stats: { felled: 0, kills: 0, earned: 0 },
    tutorial: 0,
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const d = defaultSave();
    const merged: SaveData = {
      ...d,
      ...parsed,
      upgrades: { ...d.upgrades, ...(parsed.upgrades ?? {}) },
      stats: { ...d.stats, ...(parsed.stats ?? {}) },
    };
    // Sanitize anything that could break the simulation.
    if (!Array.isArray(merged.stack)) merged.stack = [];
    if (!Array.isArray(merged.marketStock)) merged.marketStock = [];
    if (!Array.isArray(merged.workers)) merged.workers = [];
    if (!Array.isArray(merged.workerStacks)) merged.workerStacks = [];
    if (!Array.isArray(merged.dropped)) merged.dropped = [];
    if (!merged.towers || typeof merged.towers !== 'object') merged.towers = {};
    if (!merged.unlocks || typeof merged.unlocks !== 'object') merged.unlocks = {};
    for (const k of ['gold', 'sawIn', 'sawOut', 'coinPile', 'wave', 'waveTimer', 'px', 'pz'] as const) {
      if (typeof merged[k] !== 'number' || !Number.isFinite(merged[k])) merged[k] = d[k];
    }
    return merged;
  } catch {
    return defaultSave();
  }
}

export function writeSave(s: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full / private mode — ignore */
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// ---- HUD store -------------------------------------------------------------

export interface HudUpgrade {
  id: UpgradeId;
  level: number;
  max: number;
  cost: number;
  label: string;
  desc: string;
  next: string;
}

export interface HudState {
  gold: number;
  wood: number;
  stone: number;
  carried: number;
  capacity: number;
  waveActive: boolean;
  waveNumber: number;
  waveTimer: number;
  enemiesLeft: number;
  drawerOpen: boolean;
  upgrades: HudUpgrade[];
  muted: boolean;
  hint: string | null;
  hp: number;
  maxHp: number;
  toast: { id: number; text: string } | null;
  fps: number;
}

type Listener = (s: HudState) => void;

export class HudStore {
  state: HudState = {
    gold: 0,
    wood: 0,
    stone: 0,
    carried: 0,
    capacity: 0,
    waveActive: false,
    waveNumber: 0,
    waveTimer: 0,
    enemiesLeft: 0,
    drawerOpen: false,
    upgrades: [],
    muted: false,
    hint: null,
    hp: 1,
    maxHp: 1,
    toast: null,
    fps: 0,
  };
  private listeners = new Set<Listener>();

  /** Stable bound function so useSyncExternalStore doesn't resubscribe. */
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): HudState => this.state;

  /** Shallow-merge; only notifies when something actually changed. */
  set(patch: Partial<HudState>): void {
    let changed = false;
    for (const k in patch) {
      const key = k as keyof HudState;
      if (patch[key] !== this.state[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }
}
