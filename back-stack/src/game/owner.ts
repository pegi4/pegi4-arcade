// Only one tab plays the save. The game that started last owns it; an older one
// (another tab, or a page the browser brought back) must not write its own,
// outdated copy over it and stops instead.
import { newId } from './util';

const KEY = 'backstack.owner';

export class SaveOwner {
  private id = newId();
  /** The storage works: without it there is nothing to fight over. */
  private claimed = false;

  constructor(private lost: () => void) {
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
      // the storage was cleared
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
