// Toast queue: up to three at once, identical messages merge, the rest wait.
// Runs on real time, so messages also clear while a dialog pauses the game.
import type { HudStore, HudToast } from './state';

const SHOW_MS = 1800;
const VISIBLE = 3;
/** Waiting messages beyond this drop the oldest one: nobody reads a backlog. */
const WAITING = 8;

export class Toasts {
  private shown: HudToast[] = [];
  private waiting: HudToast[] = [];
  private timers = new Map<number, number>();
  private nextId = 1;

  constructor(private hud: HudStore) {}

  push(text: string): void {
    const i = this.shown.findIndex((t) => t.text === text);
    if (i >= 0) {
      // count it and give it its full time again
      const t = { ...this.shown[i], n: this.shown[i].n + 1 };
      this.shown = this.shown.map((x, k) => (k === i ? t : x));
      this.arm(t.id);
      this.sync();
      return;
    }
    const w = this.waiting.find((t) => t.text === text);
    if (w) {
      w.n++;
      return;
    }
    this.waiting.push({ id: this.nextId++, text, n: 1 });
    if (this.waiting.length > WAITING) this.waiting.shift();
    this.fill();
  }

  private fill(): void {
    while (this.shown.length < VISIBLE && this.waiting.length) {
      const t = this.waiting.shift()!;
      this.shown = [...this.shown, t];
      this.arm(t.id);
    }
    this.sync();
  }

  private arm(id: number): void {
    const old = this.timers.get(id);
    if (old !== undefined) clearTimeout(old);
    this.timers.set(
      id,
      window.setTimeout(() => {
        this.timers.delete(id);
        this.shown = this.shown.filter((t) => t.id !== id);
        this.fill();
      }, SHOW_MS),
    );
  }

  private sync(): void {
    this.hud.set({ toasts: this.shown });
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
