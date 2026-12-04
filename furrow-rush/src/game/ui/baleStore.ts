// Bales HUD state: the bales system fills `draft` and publishes a fresh snapshot
// at most 10 times a second (only when something changed); BaleGauge and BaleTags
// read it through useSyncExternalStore.

export interface BaleTag {
  id: string;
  text: string;
  kind: 'bale' | 'collect';
}

export interface BaleView {
  /** Feature unlocked (Farm Level 5). */
  on: boolean;
  /** Show the stack gauge. */
  gauge: boolean;
  stack: number;
  cap: number;
  /** Baler hitched: show the chamber ring (0..1 fill, bales waiting at the door). */
  baler: boolean;
  chamber: number;
  /** Lifetime bales made (the gauge pops when it changes). */
  made: number;
  /** -1.2..1.2, |w| >= 1 spills. */
  wobble: number;
  warn: boolean;
  /** Selling at the barn right now. */
  selling: boolean;
  /** Skip chip: shown with this label ('' hides it). */
  skip: string;
  /** Barn label text and the "park here" ring label. */
  barn: string;
  barnLocked: boolean;
  zone: boolean;
  tags: BaleTag[];
}

type Listener = () => void;

const empty = (): BaleView => ({ on: false, gauge: false, stack: 0, cap: 8, baler: false, chamber: 0, made: 0, wobble: 0, warn: false, selling: false, skip: '', barn: '', barnLocked: true, zone: false, tags: [] });

class BaleStore {
  draft: BaleView = empty();
  state: BaleView = empty();
  private listeners = new Set<Listener>();
  private sig = '';
  /** Tap on the skip chip (set by the system). */
  onSkip: () => void = () => {};

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): BaleView => this.state;

  /** Publish if anything changed (called at <= 10 Hz). */
  publish(): void {
    const d = this.draft;
    let tags = '';
    for (const t of d.tags) tags += t.id + t.text + t.kind;
    const sig = `${d.on}|${d.gauge}|${d.stack}|${d.cap}|${d.baler}|${d.chamber.toFixed(2)}|${d.made}|${d.wobble.toFixed(2)}|${d.warn}|${d.selling}|${d.skip}|${d.barn}|${d.barnLocked}|${d.zone}|${tags}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.state = { ...d, tags: d.tags.map((t) => ({ ...t })) };
    for (const l of this.listeners) l();
  }
}

export const baleStore = new BaleStore();
