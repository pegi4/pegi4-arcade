// Personal bests: kept the moment they happen, announced (with a little dust)
// once the run is over, so a combo shows its final number.
import { RECORD_KEYS, type RecordKey } from '../state';
import { fmt } from '../util';
import type { Game } from '../Game';

export const RECORD_LABEL: Record<RecordKey, { icon: string; label: string }> = {
  combo: { icon: '🔥', label: 'Longest sale combo' },
  rush: { icon: '📯', label: 'Highest Rush' },
  stack: { icon: '🎒', label: 'Tallest stack' },
  bestSale: { icon: '💰', label: 'Best single sale' },
  frenzy: { icon: '⚡', label: 'Most hits in one FRENZY' },
  cleanWaves: { icon: '🛡️', label: 'Clean waves in a row' },
};

const DUST = 10;
/** Only a real improvement is news. */
const BEAT = 1.05;
/** Smaller numbers are no news at all. */
const FROM: Record<RecordKey, number> = { combo: 24, rush: 3, stack: 60, bestSale: 100, frenzy: 25, cleanWaves: 5 };
/** The run is over when the number hasn't moved for this many seconds. */
const SETTLE = 2.5;
const COOLDOWN_MS = 600_000;

export class Records {
  /** The number to beat, when a new one was last told, seconds since a pending one last moved (-1: none). */
  private ref = {} as Record<RecordKey, number>;
  private toldAt = {} as Record<RecordKey, number>;
  private still = {} as Record<RecordKey, number>;
  private any = false;

  constructor(private g: Game) {
    for (const k of RECORD_KEYS) {
      this.ref[k] = g.save.meta.records[k] ?? 0;
      this.toldAt[k] = -COOLDOWN_MS;
      this.still[k] = -1;
    }
  }

  note(k: RecordKey, v: number): void {
    const r = this.g.save.meta.records;
    if (v <= (r[k] ?? 0)) return;
    r[k] = v;
    this.still[k] = 0;
    this.any = true;
  }

  update(dt: number): void {
    if (!this.any) return;
    this.any = false;
    for (const k of RECORD_KEYS) {
      if (this.still[k] < 0) continue;
      this.still[k] += dt;
      if (this.still[k] < SETTLE) {
        this.any = true;
        continue;
      }
      this.still[k] = -1;
      this.tell(k);
    }
  }

  private tell(k: RecordKey): void {
    const g = this.g;
    const v = g.save.meta.records[k] ?? 0;
    const old = this.ref[k];
    // before Orders open (and the first time ever) it just counts
    if (!g.orders.open || old <= 0) {
      this.ref[k] = v;
      return;
    }
    const now = performance.now();
    if (v < FROM[k] || v < old * BEAT || now - this.toldAt[k] < COOLDOWN_MS) return;
    this.ref[k] = v;
    this.toldAt[k] = now;
    g.save.meta.dust = Math.min(1e9, g.save.meta.dust + DUST);
    g.persist();
    const l = RECORD_LABEL[k];
    g.toast(`${l.icon} New best ${fmt(Math.floor(v))}: ${l.label.toLowerCase()}! +${DUST} dust`);
    g.sfx.combo(8);
    g.react(2, `best-${k}`);
  }
}
