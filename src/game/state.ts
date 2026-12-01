// Persistent game state + a tiny observable store the React HUD subscribes to.
import { type CarryType, type UpgradeId, WAVES, type TowerKind, type WorkerKind, UPGRADE_MAX } from './config';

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
  workers: WorkerKind[];
  /** Items on each worker's back, parallel to `workers`. */
  workerStacks: CarryType[][];
  /** Loose items lying on the ground (respawned near camp on load). */
  dropped: CarryType[];
  wave: number;
  waveTimer: number;
  px: number;
  pz: number;
  muted: boolean;
  stats: { felled: number; kills: number; earned: number; bricks: number; bosses: number };
  tutorial: number;
  /** Stonemason piles (stones waiting / bricks ready). */
  masonIn: number;
  masonOut: number;
  /** Index into the goal chain. */
  goal: number;
  /** Epoch ms of the last save, for offline earnings. */
  lastSeen: number;
  /** Wall id -> current HP. */
  walls: Record<string, number>;
  /** Walls currently smashed (stay down until repaired to 30%). */
  wallsDown: Record<string, boolean>;
  /** Survives "New Season" (prestige); wiped only by Reset progress. */
  meta: Meta;
}

export interface Meta {
  stars: number;
  seasons: number;
  lifetimeEarned: number;
  bestWave: number;
}

export function defaultMeta(): Meta {
  return { stars: 0, seasons: 0, lifetimeEarned: 0, bestWave: 0 };
}

export function defaultUpgrades(): Record<UpgradeId, number> {
  return Object.fromEntries(Object.keys(UPGRADE_MAX).map((k) => [k, 0])) as Record<UpgradeId, number>;
}

const KEY = 'backstack.save.v1';

export function defaultSave(): SaveData {
  return {
    v: 1,
    gold: 0,
    stack: [],
    upgrades: defaultUpgrades(),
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
    stats: { felled: 0, kills: 0, earned: 0, bricks: 0, bosses: 0 },
    tutorial: 0,
    masonIn: 0,
    masonOut: 0,
    goal: 0,
    walls: {},
    wallsDown: {},
    lastSeen: 0,
    meta: defaultMeta(),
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
      meta: { ...d.meta, ...(parsed.meta ?? {}) },
    };
    // Sanitize anything that could break the simulation.
    if (!Array.isArray(merged.stack)) merged.stack = [];
    if (!Array.isArray(merged.marketStock)) merged.marketStock = [];
    if (!Array.isArray(merged.workers)) merged.workers = [];
    if (!Array.isArray(merged.workerStacks)) merged.workerStacks = [];
    if (!Array.isArray(merged.dropped)) merged.dropped = [];
    if (!merged.towers || typeof merged.towers !== 'object') merged.towers = {};
    if (!merged.unlocks || typeof merged.unlocks !== 'object') merged.unlocks = {};
    if (!merged.walls || typeof merged.walls !== 'object') merged.walls = {};
    if (!merged.wallsDown || typeof merged.wallsDown !== 'object') merged.wallsDown = {};
    for (const k of ['gold', 'sawIn', 'sawOut', 'coinPile', 'wave', 'waveTimer', 'px', 'pz', 'masonIn', 'masonOut', 'goal', 'lastSeen'] as const) {
      if (typeof merged[k] !== 'number' || !Number.isFinite(merged[k])) merged[k] = d[k];
    }
    // saves from before the goal chain: let the game fast-forward it
    if (parsed.goal === undefined) merged.goal = -1;
    for (const k of Object.keys(merged.upgrades) as UpgradeId[]) {
      const v = merged.upgrades[k];
      if (!(k in UPGRADE_MAX)) delete merged.upgrades[k];
      else merged.upgrades[k] = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(UPGRADE_MAX[k], Math.floor(v))) : 0;
    }
    for (const k of Object.keys(d.meta) as Array<keyof Meta>) {
      if (typeof merged.meta[k] !== 'number' || !Number.isFinite(merged.meta[k])) merged.meta[k] = d.meta[k];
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
  /** Shown instead of the price while the upgrade isn't available yet. */
  locked?: string;
}

export interface HudWall {
  id: string;
  name: string;
  /** 0..1 of max HP (0 while collapsed). */
  frac: number;
  hp: number;
  down: boolean;
  /** Under attack right now. */
  hit: boolean;
}

export interface HudGoal {
  id: number;
  text: string;
  have: number;
  need: number;
  reward: number;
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
  stars: number;
  season: number;
  goal: HudGoal | null;
  /** FRENZY: meter 0..1 while charging, seconds left while active. */
  frenzy: number;
  frenzyT: number;
  /** "While you were away" payout to celebrate. */
  offline: { gold: number; secs: number } | null;
  /** Camp walls that exist, for the wall-health panel. */
  walls: HudWall[];
  /** Set while the player stands on the New Season pad. */
  prestige: { gain: number; total: number; earned: number } | null;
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
    stars: 0,
    season: 1,
    goal: null,
    prestige: null,
    frenzy: 0,
    frenzyT: 0,
    offline: null,
    walls: [],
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
