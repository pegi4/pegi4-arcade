// HUD store of the meta module (its own useSyncExternalStore, so the shared HUD
// state never grows): the trophy button, the sheet (daily, trophies, almanac,
// paint), unlock cards and one-time intro bubbles. The meta and almanac systems
// write `draft` and the meta system publishes it at most ~8 times a second.

export type MetaTab = 'daily' | 'trophies' | 'almanac' | 'paint';

export interface TrophyView {
  id: string;
  name: string;
  desc: string;
  icon: string;
  stars: number;
  have: number;
  need: number;
  done: boolean;
  fresh: boolean;
  money: boolean;
}

export interface TaskView {
  icon: string;
  text: string;
  have: number;
  n: number;
  done: boolean;
  hard: boolean;
}

export interface DailyView {
  unlocked: boolean;
  level: number;
  tasks: TaskView[];
  done: number;
  claimed: boolean;
  streak: number;
  best: number;
  resetIn: string;
  coins: number;
  stars: number;
}

export interface CropMastery {
  id: string;
  icon: string;
  name: string;
  units: number;
  stars: number;
  /** Units at the current and the next star (next = 0 when mastered). */
  prev: number;
  next: number;
  bonus: number;
  locked: boolean;
  lockLevel: number;
  grow: number;
  price: number;
  base: number;
  yield: number;
  seed: number;
  fields: number;
}

export interface AlmanacView {
  unlocked: boolean;
  level: number;
  crops: CropMastery[];
  stars: number;
  maxStars: number;
}

export interface SwatchView {
  id: string;
  name: string;
  main: string;
  dark: string;
  cost: number;
  owned: boolean;
}

export interface PaintView {
  swatches: SwatchView[];
  /** Machine id -> swatch id on it. */
  on: Record<string, string>;
  machines: Array<{ id: string; name: string; main: string; dark: string }>;
}

export interface Popup {
  id: number;
  kind: 'trophy' | 'task' | 'chest' | 'mastery' | 'info';
  icon: string;
  title: string;
  name: string;
  desc: string;
  stars: number;
}

export interface MetaHud {
  /** The trophy button is out (after the first trophy or L2). */
  visible: boolean;
  stars: number;
  earned: number;
  total: number;
  /** Things waiting behind the button (new trophies, chest ready, new almanac). */
  badge: number;
  open: boolean;
  tab: MetaTab;
  trophies: TrophyView[];
  daily: DailyView;
  almanac: AlmanacView;
  paint: PaintView;
  popup: Popup | null;
  /** One-time intro bubble next to the button ('' = none). */
  intro: string;
  /** Chest opening animation id (0 = none) and what it paid. */
  chest: { id: number; coins: number; stars: number };
  /** Bumps on every star gained (button pop). */
  starHits: number;
  /** World label of the Almanac house. */
  /** `pin`: edge-pinned (only for a while after it opens, so it never sits on the HUD for good). */
  almanacLabel: { show: boolean; locked: boolean; level: number; stars: number; fresh: boolean; pin: boolean };
}

export interface MetaActions {
  open(tab?: MetaTab): void;
  close(): void;
  tab(tab: MetaTab): void;
  claim(): void;
  buy(swatch: string, machine: string): void;
  apply(swatch: string, machine: string): void;
  dismissIntro(): void;
}

type Listener = () => void;

const noop = () => {};

const empty = (): MetaHud => ({
  visible: false,
  stars: 0,
  earned: 0,
  total: 0,
  badge: 0,
  open: false,
  tab: 'trophies',
  trophies: [],
  daily: { unlocked: false, level: 4, tasks: [], done: 0, claimed: false, streak: 0, best: 0, resetIn: '', coins: 0, stars: 0 },
  almanac: { unlocked: false, level: 3, crops: [], stars: 0, maxStars: 0 },
  paint: { swatches: [], on: {}, machines: [] },
  popup: null,
  intro: '',
  chest: { id: 0, coins: 0, stars: 0 },
  starHits: 0,
  almanacLabel: { show: false, locked: true, level: 3, stars: 0, fresh: false, pin: false },
});

export class MetaStore {
  draft: MetaHud = empty();
  state: MetaHud = this.draft;
  actions: MetaActions = { open: noop, close: noop, tab: noop, claim: noop, buy: noop, apply: noop, dismissIntro: noop };
  private listeners = new Set<Listener>();
  private dirty = true;
  private seq = 1;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): MetaHud => this.state;

  reset(): void {
    this.draft = empty();
    this.state = this.draft;
    this.actions = { open: noop, close: noop, tab: noop, claim: noop, buy: noop, apply: noop, dismissIntro: noop };
    this.dirty = true;
  }

  nextId(): number {
    return this.seq++;
  }

  touch(): void {
    this.dirty = true;
  }

  flush(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    // a shallow copy is enough: the systems replace the inner views when they change
    this.state = { ...this.draft };
    for (const l of this.listeners) l();
  }
}

/** The one meta HUD store (the game is a singleton per page). */
export const metaHud = new MetaStore();
