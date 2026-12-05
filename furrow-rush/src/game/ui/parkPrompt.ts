// "Tap to open" bubble for places that used to slide a menu up by themselves when you
// parked (Order Board pad, Bunkhouse, Almanac pad). A menu that opens on its own lands
// under the thumb and eats the next drag; this small bubble over the spot never does.
// One prompt at a time: the last place asked wins, and only it can take it down.

export interface ParkPrompt {
  id: string;
  icon: string;
  text: string;
  open: () => void;
}

type Listener = () => void;
let cur: ParkPrompt | null = null;
const listeners = new Set<Listener>();
const emit = () => {
  for (const l of listeners) l();
};

export const parkPrompt = {
  get: (): ParkPrompt | null => cur,
  subscribe: (fn: Listener): (() => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Show the bubble for `p` (no-op while it already shows). */
  show(p: ParkPrompt): void {
    if (cur && cur.id === p.id) return;
    cur = p;
    emit();
  },
  /** Take down the bubble `id` showed (another place's bubble stays). */
  hide(id: string): void {
    if (!cur || cur.id !== id) return;
    cur = null;
    emit();
  },
  /** Tap: open what the bubble stands for. */
  tap(): void {
    const p = cur;
    if (!p) return;
    cur = null;
    emit();
    p.open();
  },
  /** Fresh game (tests, restart). */
  reset(): void {
    cur = null;
    emit();
  },
};
