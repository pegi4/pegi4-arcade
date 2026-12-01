// Persistent save + the tiny external store the React HUD subscribes to.
import type { UpgradeId } from './config';

export interface SaveData {
  v: 1;
  level: number;
  coins: number;
  upgrades: Record<UpgradeId, number>;
  muted: boolean;
  best: number;
}

const KEY = 'swarmsurge.save.v1';

export function defaultSave(): SaveData {
  return { v: 1, level: 1, coins: 0, upgrades: { squad: 0, rate: 0, power: 0, income: 0 }, muted: false, best: 0 };
}

export function loadSave(): SaveData {
  const d = defaultSave();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<SaveData>;
    const num = (v: unknown, def: number, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, v) : def);
    d.level = Math.floor(num(s.level, 1, 1));
    d.coins = num(s.coins, 0);
    d.best = Math.floor(num(s.best, 0));
    d.muted = !!s.muted;
    for (const k of Object.keys(d.upgrades) as UpgradeId[]) d.upgrades[k] = Math.floor(num(s.upgrades?.[k], 0));
  } catch {
    /* corrupted save: start fresh */
  }
  return d;
}

export function writeSave(s: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full / blocked */
  }
}

export type Phase = 'menu' | 'run' | 'boss' | 'ladder' | 'won' | 'lost';

export interface HudUpgrade {
  id: UpgradeId;
  label: string;
  icon: string;
  level: number;
  cost: number;
  value: string;
  maxed: boolean;
  afford: boolean;
}

export interface HudResult {
  won: boolean;
  coins: number;
  mult: number;
  soldiers: number;
}

export interface HudState {
  phase: Phase;
  level: number;
  coins: number;
  progress: number;
  upgrades: HudUpgrade[];
  result: HudResult | null;
  boss: { hp: number; max: number } | null;
  muted: boolean;
  toast: { id: number; text: string } | null;
}

type Listener = () => void;

export class HudStore {
  state: HudState = {
    phase: 'menu',
    level: 1,
    coins: 0,
    progress: 0,
    upgrades: [],
    result: null,
    boss: null,
    muted: false,
    toast: null,
  };
  private listeners = new Set<Listener>();

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): HudState => this.state;

  set(patch: Partial<HudState>): void {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof HudState)[]) {
      if (this.state[k] !== patch[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
}
