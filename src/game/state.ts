// Persistent game state + a tiny observable store the React HUD subscribes to.
import { type CarryType, type PerkId, type UpgradeId, PERKS, WAVES, type TowerKind, type WorkerKind, UPGRADE_MAX } from './config';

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
  /** Last wave whose dragon already appeared (reloading can't bring it back). */
  dragonWave: number;
  waveTimer: number;
  px: number;
  pz: number;
  muted: boolean;
  stats: { felled: number; kills: number; earned: number; bricks: number; bosses: number; gems: number; dragons: number; spins: number; crits: number; frenzies: number; golden: number; treasures: number; bars: number; runes: number; pearls: number; fish: number; jackpots: number };
  tutorial: number;
  /** Stonemason piles (stones waiting / bricks ready). */
  masonIn: number;
  masonOut: number;
  /** Smelter / Runeforge piles by factory id. */
  factories: Record<string, { in: number; out: number }>;
  /** Jeweler piles (crystals waiting / gems ready). */
  jewelIn: number;
  jewelOut: number;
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
  /** Stars spent in the Star Shop (stars still count for the passive bonuses). */
  starsSpent: number;
  seasons: number;
  lifetimeEarned: number;
  bestWave: number;
  /** Epoch ms when the Lucky Wheel is free again (0 = ready). */
  wheelAt: number;
  /** Slice won by a spin that hasn't been paid yet (-1 = none). */
  wheelPending: number;
  perks: Record<PerkId, number>;
  /** Achievement id -> epoch ms unlocked (kept forever). */
  achievements: Record<string, number>;
  /** Elder Dragons slain at season's end. */
  elders: number;
  /** New Season finale: 0 none, 1 running, 2 decided (finaleBonus stars). A reload finishes it. */
  finaleState: number;
  finaleBonus: number;
}

export function defaultPerks(): Record<PerkId, number> {
  return Object.fromEntries(PERKS.map((p) => [p.id, 0])) as Record<PerkId, number>;
}

export function defaultMeta(): Meta {
  return { stars: 0, starsSpent: 0, seasons: 0, lifetimeEarned: 0, bestWave: 0, wheelAt: 0, wheelPending: -1, perks: defaultPerks(), achievements: {}, elders: 0, finaleState: 0, finaleBonus: 0 };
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
    dragonWave: 0,
    waveTimer: WAVES.firstDelay,
    px: 0,
    pz: 2.5,
    muted: false,
    stats: { felled: 0, kills: 0, earned: 0, bricks: 0, bosses: 0, gems: 0, dragons: 0, spins: 0, crits: 0, frenzies: 0, golden: 0, treasures: 0, bars: 0, runes: 0, pearls: 0, fish: 0, jackpots: 0 },
    tutorial: 0,
    masonIn: 0,
    masonOut: 0,
    jewelIn: 0,
    jewelOut: 0,
    factories: {},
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
      meta: { ...d.meta, ...(parsed.meta ?? {}), perks: { ...d.meta.perks, ...(parsed.meta?.perks ?? {}) }, achievements: { ...(parsed.meta?.achievements ?? {}) } },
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
    if (!merged.factories || typeof merged.factories !== 'object') merged.factories = {};
    for (const [k, v] of Object.entries(merged.factories)) {
      const ok = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
      if (!v || typeof v !== 'object') delete merged.factories[k];
      else merged.factories[k] = { in: ok(v.in), out: ok(v.out) };
    }
    for (const k of ['gold', 'sawIn', 'sawOut', 'coinPile', 'wave', 'waveTimer', 'px', 'pz', 'masonIn', 'masonOut', 'jewelIn', 'jewelOut', 'goal', 'lastSeen', 'dragonWave'] as const) {
      if (typeof merged[k] !== 'number' || !Number.isFinite(merged[k])) merged[k] = d[k];
    }
    // saves from before the goal chain: let the game fast-forward it
    if (parsed.goal === undefined) merged.goal = -1;
    // saves from before the Frontier update: 5 fixed goals were added after index 17,
    // so keep players already in the endless chain on the same endless goal
    else if (parsed.stats?.spins === undefined && merged.goal >= 17) merged.goal += 5;
    for (const k of Object.keys(merged.upgrades) as UpgradeId[]) {
      const v = merged.upgrades[k];
      if (!(k in UPGRADE_MAX)) delete merged.upgrades[k];
      else merged.upgrades[k] = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(UPGRADE_MAX[k], Math.floor(v))) : 0;
    }
    for (const k of Object.keys(d.meta) as Array<keyof Meta>) {
      if (k === 'perks' || k === 'achievements') continue;
      const v = merged.meta[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) (merged.meta as unknown as Record<string, number>)[k] = d.meta[k] as number;
    }
    for (const k of Object.keys(merged.meta.perks) as PerkId[]) {
      const def = PERKS.find((p) => p.id === k);
      const v = merged.meta.perks[k];
      if (!def) delete merged.meta.perks[k];
      else merged.meta.perks[k] = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(def.max, Math.floor(v))) : 0;
    }
    for (const [k, v] of Object.entries(merged.meta.achievements)) if (typeof v !== 'number' || !Number.isFinite(v)) delete merged.meta.achievements[k];
    merged.meta.starsSpent = Math.max(0, Math.min(merged.meta.stars, merged.meta.starsSpent));
    const wp = Math.floor(merged.meta.wheelPending);
    merged.meta.wheelPending = wp >= 0 && wp < 8 ? wp : -1;
    for (const k of Object.keys(d.stats) as Array<keyof SaveData['stats']>) {
      if (typeof merged.stats[k] !== 'number' || !Number.isFinite(merged.stats[k])) merged.stats[k] = d.stats[k];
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
  /** Endless upgrade (no level pips). */
  endless?: boolean;
}

export interface HudPerk {
  id: PerkId;
  label: string;
  desc: string;
  icon: string;
  level: number;
  max: number;
  cost: number;
}

export interface HudWheel {
  labels: string[];
  colors: string[];
  /** Winning slice once spun (null before the spin). */
  result: number | null;
  /** Seconds until free again (0 = ready). */
  readyIn: number;
  prize: string;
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
  /** Star Shop modal (stars available to spend). */
  shop: { avail: number; perks: HudPerk[] } | null;
  /** Lucky Wheel modal. */
  wheel: HudWheel | null;
  /** Dragon HP while one is in the sky (elder = the New Season finale). */
  dragon: { hp: number; max: number; elder?: boolean; secs?: number } | null;
  /** Achievements list while the trophy room is open. */
  achievements: HudAchievement[] | null;
  achCount: number;
  /** Advisor panel: local tips + Claude chat. */
  advisor: HudAdvisor | null;
}

export interface HudAchievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
  have: number;
  goal: number;
  done: boolean;
  gold: number;
  stars: number;
}

export interface HudAdvisor {
  tips: Array<{ icon: string; text: string }>;
  hasKey: boolean;
  /** Claude's answer so far (streams in). */
  answer: string;
  busy: boolean;
  error: string | null;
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
    shop: null,
    wheel: null,
    dragon: null,
    achievements: null,
    achCount: 0,
    advisor: null,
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
