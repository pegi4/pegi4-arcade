// What is on your back, for the HUD: counts per type, and the priced list.
import { CARRY_TYPES, itemName, type CarryType } from '../config';
import type { HudCarry, HudCarryList } from '../state';
import type { Game } from '../Game';

export class CarryHud {
  private n = Object.fromEntries(CARRY_TYPES.map((t) => [t, 0])) as Record<CarryType, number>;
  private last = Object.fromEntries(CARRY_TYPES.map((t) => [t, 0])) as Record<CarryType, number>;
  private rows: HudCarry[] = [];
  private order: CarryType[] = [];

  constructor(private g: Game) {}

  /** Types carried, most valuable first; the same array back while nothing changed. */
  list(): HudCarry[] {
    for (const t of CARRY_TYPES) this.n[t] = 0;
    for (const t of this.g.player.carrier.stack) this.n[t]++;
    let same = true;
    for (const t of CARRY_TYPES) if (this.n[t] !== this.last[t]) same = false;
    if (same) return this.rows;
    for (const t of CARRY_TYPES) this.last[t] = this.n[t];
    this.order = [...CARRY_TYPES].sort((a, b) => this.g.priceOf(b) - this.g.priceOf(a));
    this.rows = this.order.filter((t) => this.n[t] > 0).map((t) => ({ t, n: this.n[t] }));
    return this.rows;
  }

  /** Open or close the full list. */
  show(on: boolean): void {
    const g = this.g;
    if (!on || !this.list().length) {
      g.hud.set({ carryList: null });
      return;
    }
    g.sfx.unlock();
    g.sfx.pop();
    const c = g.player.carrier;
    let worth = 0;
    const rows = this.rows.map((r): HudCarryList['rows'][number] => {
      const price = g.priceOf(r.t);
      worth += price * r.n;
      return { ...r, name: itemName(r.t, r.n), price, total: price * r.n };
    });
    g.hud.set({ carryList: { rows, count: c.count, capacity: c.capacity, worth } });
  }
}
