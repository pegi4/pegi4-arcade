// The crew module's own HUD store (useSyncExternalStore), so the shared HudState
// never grows crew fields. The crew + chaser systems write `draft` and publish at
// most 10 times a second; the panels call back through `actions`.
import type { FieldId } from '../state';

export interface HandView {
  idx: number;
  name: string;
  avatar: string;
  color: string;
  field: FieldId | null;
  fieldName: string;
  icon: string;
  status: string;
  pct: number;
  /** Expected $/min on its field. */
  rate: number;
  earned: number;
  /** Stepped aside: you are driving in its field. */
  paused: boolean;
}

export interface FieldChip {
  id: FieldId;
  name: string;
  /** Hand index on it, or -1. */
  hand: number;
}

export interface CrewTag {
  id: FieldId;
  avatar: string;
  color: string;
  text: string;
  paused: boolean;
}

export interface ChaserView {
  owned: boolean;
  state: string;
  icon: string;
  fill: number;
}

export interface SheetState {
  /** 'list': the whole crew; 'field': a held field ring (who runs this field?). */
  mode: 'list' | 'field';
  field: FieldId | null;
  /** Opened by parking at the Bunkhouse (closes when you drive off). */
  auto: boolean;
  /** Hand whose field chips are open. */
  pick: number;
}

export interface CrewState {
  unlocked: boolean;
  level: number;
  hands: HandView[];
  /** Hands you may have (fields owned, at most 8). */
  cap: number;
  nextCost: number | null;
  /** Total expected $/min of the crew. */
  rate: number;
  /** What the player made per minute themselves (last 5 minutes), and the crew's real pay over the same window. */
  you: number;
  crewReal: number;
  earned: number;
  fields: FieldChip[];
  tags: CrewTag[];
  sheet: SheetState | null;
  /** Latest crew sale (the pill flashes it). */
  pop: { id: number; text: string } | null;
  night: number;
  nightMax: number;
  hours: number;
  chaser: ChaserView;
  /** Ghost name plates over the machines near the camera. */
  ghosts: Array<{ key: string; avatar: string; name: string; color: string }>;
  /** Long-press charge under the finger. */
  hold: { x: number; y: number; id: number } | null;
  /** The pill pulses (nothing hired yet). */
  nudge: boolean;
}

type Listener = () => void;

export interface CrewActions {
  open(): void;
  close(): void;
  pick(hand: number): void;
  assign(hand: number, field: FieldId | null): void;
  showBunkhouse(): void;
}

const noop = () => {};

export class CrewStore {
  draft: CrewState = {
    unlocked: false,
    level: 6,
    hands: [],
    cap: 0,
    nextCost: null,
    rate: 0,
    you: 0,
    crewReal: 0,
    earned: 0,
    fields: [],
    tags: [],
    sheet: null,
    pop: null,
    night: 0,
    nightMax: 4,
    hours: 4,
    chaser: { owned: false, state: '', icon: '🚜', fill: 0 },
    ghosts: [],
    hold: null,
    nudge: false,
  };
  state: CrewState = { ...this.draft };
  actions: CrewActions = { open: noop, close: noop, pick: noop, assign: noop, showBunkhouse: noop };
  private listeners = new Set<Listener>();
  private seq = 1;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): CrewState => this.state;

  nextId(): number {
    return this.seq++;
  }

  flush(): void {
    const d = this.draft;
    this.state = {
      ...d,
      hands: d.hands.map((h) => ({ ...h })),
      fields: d.fields.map((f) => ({ ...f })),
      tags: d.tags.map((t) => ({ ...t })),
      ghosts: d.ghosts.map((g) => ({ ...g })),
      chaser: { ...d.chaser },
      sheet: d.sheet ? { ...d.sheet } : null,
    };
    for (const l of this.listeners) l();
  }

  reset(): void {
    this.draft.sheet = null;
    this.draft.hold = null;
    this.draft.pop = null;
    this.draft.hands = [];
    this.draft.tags = [];
    this.draft.ghosts = [];
  }
}

/** One store per page (the game is a singleton). */
export const crewStore = new CrewStore();
