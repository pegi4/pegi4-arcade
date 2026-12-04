// Only one tab plays the save (copied from back-stack). The game that started last
// owns it; an older one must not write its own, outdated copy over it.
import { newId } from '../util.ts';

const KEY = 'furrowrush.owner';

export class SaveOwner {
  private id = newId();
  private claimed = false;
  private lost: () => void;

  constructor(lost: () => void) {
    this.lost = lost;
    this.claim();
    window.addEventListener('storage', this.onStorage);
  }

  private claim(): void {
    try {
      localStorage.setItem(KEY, this.id);
      this.claimed = true;
    } catch {
      this.claimed = false;
    }
  }

  private onStorage = (e: StorageEvent) => {
    if (e.key === KEY && e.newValue !== null && !this.mine) this.lost();
  };

  /** This game may write the save. */
  get mine(): boolean {
    if (!this.claimed) return true;
    try {
      const now = localStorage.getItem(KEY);
      if (now === null) this.claim();
      return now === null || now === this.id;
    } catch {
      return true;
    }
  }

  dispose(): void {
    window.removeEventListener('storage', this.onStorage);
  }
}
