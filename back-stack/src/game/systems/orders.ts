// Runs the goal card: the story goals of a season first, then (and for veterans
// all along, behind them) three Orders at once. An order's reward is in the
// save before any of it is shown.
import { CHESTS } from '../config';
import { GOALS, goalAt } from '../goals';
import { HORIZONS, NO_REPEAT, OFFERS, ORDERS, ORDER_BY_ID, ORDER_IDS, ORDER_PAY, SWAP_MS, makeSlot, type Horizon, type OrderDef, type OrderSlot, type OrdersMeta } from '../orders';
import type { RecordKey } from '../state';
import { fmt } from '../util';
import type { Game } from '../Game';

export interface HudGoal {
  /** Changes with every new goal. */
  id: string;
  icon: string;
  text: string;
  have: number;
  need: number;
  /** Gold (0: an Order, which pays dust). */
  reward: number;
  /** Orders are open: the card opens their tab and shows the other two as bars (0..1). */
  orders: { soon: number; big: number; choose: boolean } | null;
}

export interface OrderView {
  h: Horizon;
  id: string;
  icon: string;
  text: string;
  note: string;
  have: number;
  need: number;
  pay: string;
  /** Can't be done right now. */
  blocked: boolean;
  /** Seconds until the next free swap. */
  swapIn: number;
}

export interface OrdersView {
  rows: OrderView[];
  /** Big orders to choose from (empty while one is running). */
  offers: Array<{ id: string; icon: string; text: string; note: string; have: number; need: number }>;
  bigPay: string;
  done: number;
}

const TICK = 0.5;
/** Pause after something was finished, so cascades read well. */
const GAP = 1.4;
const PARTY = [0xffd23f, 0xffffff, 0x7ae582, 0x6ec6ff];

export class Orders {
  private t = 0.3;
  private hudSig = '';

  constructor(private g: Game) {
    const m = this.m;
    // orders a bag doesn't know yet (all of them at first) join it shuffled
    for (const h of HORIZONS) {
      const q = m.bags[h];
      for (const id of ORDER_IDS[h]) if (!q.includes(id)) q.splice(Math.floor(Math.random() * (q.length + 1)), 0, id);
    }
  }

  private get m(): OrdersMeta {
    return this.g.save.meta.orders;
  }

  /** The story goals were finished once (a New Season starts them over). */
  get open(): boolean {
    const s = this.g.save;
    return s.goal >= GOALS || s.meta.seasons > 0;
  }

  /** A big order can be chosen. */
  get choosing(): boolean {
    return this.open && !this.m.big && this.m.offer.length > 0;
  }

  update(dt: number): void {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.chain() || (this.open && this.tick()) ? GAP : TICK;
    this.sync();
  }

  // ---- story goals

  /** True when a goal was just paid. */
  private chain(): boolean {
    const g = this.g;
    const s = g.save;
    // a vow made this one impossible: on to the next
    for (let d = goalAt(s.goal); d?.vow && g.season.vow(d.vow) && d.metric(s) < d.need; d = goalAt(s.goal)) s.goal++;
    const goal = goalAt(s.goal);
    if (!goal || goal.metric(s) < goal.need) return false;
    s.goal++;
    g.addGold(goal.reward, g.player.pos, true);
    this.party(`Goal complete: ${goal.text}! +${fmt(goal.reward)} gold`);
    g.react(2, 'goal');
    return true;
  }

  private party(text: string): void {
    const g = this.g;
    const p = g.player.pos;
    g.sfx.unlock2();
    g.toast(text);
    g.particles.burst(p.x, 1.5, p.z, { count: 40, color: PARTY, speed: 6, up: 8, size: 0.14, life: 1.2, gravity: 10 });
  }

  // ---- orders

  /** True when an order was just paid. */
  private tick(): boolean {
    const m = this.m;
    if (!m.now && !m.soon && !m.big && !m.done && !m.offer.length) this.g.addTimer(1, () => this.g.toast('📋 Orders are open: tap the goal card'));
    for (const h of HORIZONS) {
      const slot = m[h];
      if (!slot) continue;
      const d = ORDER_BY_ID[slot.id]!;
      this.measure(d, slot);
      if (slot.have >= slot.need) {
        this.complete(h, d, slot);
        return true;
      }
      // can't be done this season: a short order, or one barely begun, just changes
      if (h !== 'big' && (h === 'now' || slot.have === 0) && !d.possible(this.g, slot)) m[h] = null;
    }
    this.fill();
    return false;
  }

  private measure(d: OrderDef, slot: OrderSlot): void {
    if (d.kind === 'peak') return;
    const v = d.metric!(this.g, slot);
    if (d.kind === 'level') slot.have = Math.max(0, Math.min(slot.need, v));
    else {
      // a restored backup may know less: the progress stays
      if (v < slot.base) slot.base = v - slot.have;
      slot.have = Math.min(slot.need, v - slot.base);
    }
  }

  private complete(h: Horizon, d: OrderDef, slot: OrderSlot): void {
    const g = this.g;
    const m = this.m;
    const pay = ORDER_PAY[h];
    m.done++;
    if (h === 'now') m.nowDone++;
    const chest = h !== 'now' || m.nowDone % pay.every === 0;
    g.save.meta.dust = Math.min(1e9, g.save.meta.dust + pay.dust);
    if (chest) g.relics.addChest(pay.chest);
    m[h] = null;
    this.fill();
    g.persist();
    // all of it is saved; now the show
    this.party(`${d.icon} Order done: ${d.text(slot.need, slot)}! +${pay.dust} dust`);
    g.react(h === 'big' ? 4 : h === 'soon' ? 3 : 2, `order-${h}`);
    if (chest) g.relics.announce(pay.chest);
    if (h === 'big') g.addTimer(2, () => g.toast('📋 Choose your next big order'));
    g.hub.refresh();
  }

  /** Empty slots get the next order from their bag. */
  private fill(not = ''): void {
    const m = this.m;
    m.now ??= this.draw('now');
    m.soon ??= this.draw('soon');
    if (m.big) return;
    m.offer = m.offer.filter((id) => this.usable(ORDER_BY_ID[id]!));
    while (m.offer.length < OFFERS) {
      const d = this.next('big', [...m.offer, not]);
      if (!d) break;
      m.offer.push(d.id);
    }
  }

  private usable(d: OrderDef): boolean {
    return d.possible(this.g, null) && (!d.offer || d.offer(this.g));
  }

  private draw(h: Horizon, skip: readonly string[] = []): OrderSlot | null {
    const d = this.next(h, skip);
    return d && makeSlot(d, this.g);
  }

  /** First usable order of a bag; it goes back in behind the next five usable ones. */
  private next(h: Horizon, skip: readonly string[]): OrderDef | null {
    const q = this.m.bags[h];
    const i = q.findIndex((id) => !skip.includes(id) && this.usable(ORDER_BY_ID[id]!));
    if (i < 0) return null;
    const [id] = q.splice(i, 1);
    let lo = q.length;
    for (let k = 0, seen = 0; k < q.length; k++) {
      if (!this.usable(ORDER_BY_ID[q[k]]!) || ++seen < NO_REPEAT) continue;
      lo = k + 1;
      break;
    }
    q.splice(lo + Math.floor(Math.random() * (q.length - lo + 1)), 0, id);
    return ORDER_BY_ID[id]!;
  }

  /** A run that counts by its best moment (combo, Rush): written down as it happens. */
  peak(k: RecordKey, v: number): void {
    const m = this.m;
    for (const h of HORIZONS) {
      const slot = m[h];
      if (slot && v > slot.have && ORDER_BY_ID[slot.id]!.peak === k) slot.have = Math.min(slot.need, v);
    }
  }

  // ---- the player's choices

  choose(id: string): boolean {
    const g = this.g;
    const m = this.m;
    const d = ORDER_BY_ID[id];
    const slot = !m.big && d && m.offer.includes(id) && d.possible(g, null) ? makeSlot(d, g) : null;
    if (!slot) {
      g.sfx.deny();
      return false;
    }
    m.big = slot;
    m.offer = [];
    this.acted();
    return true;
  }

  private swapAt(h: Horizon): number {
    return h === 'now' ? this.m.swapNow : h === 'soon' ? this.m.swapSoon : 0;
  }

  /** Another order instead (what was done of this one is lost). */
  swap(h: Horizon): boolean {
    const g = this.g;
    const m = this.m;
    const slot = m[h];
    if (!slot) return false;
    if (h === 'big') {
      m.big = null;
      this.fill(slot.id);
      this.acted();
      return true;
    }
    // one that can't be done is free to swap
    const free = !ORDER_BY_ID[slot.id]!.possible(g, slot);
    const next = free || Date.now() >= this.swapAt(h) ? this.draw(h, [slot.id]) : null;
    if (!next) {
      g.sfx.deny();
      return false;
    }
    m[h] = next;
    if (!free) {
      if (h === 'now') m.swapNow = Date.now() + SWAP_MS.now;
      else m.swapSoon = Date.now() + SWAP_MS.soon;
    }
    this.acted();
    return true;
  }

  private acted(): void {
    const g = this.g;
    g.persist();
    g.sfx.pop();
    g.hub.refresh();
    this.sync();
  }

  // ---- views

  private frac(slot: OrderSlot | null): number {
    return slot ? Math.floor((slot.have / slot.need) * 100) / 100 : 0;
  }

  /** The goal card: only touched when something on it changed. */
  private sync(): void {
    const g = this.g;
    const s = g.save;
    const m = this.m;
    const goal = goalAt(s.goal);
    const bars = this.open ? { soon: this.frac(m.soon), big: this.frac(m.big), choose: this.choosing } : null;
    let card: HudGoal | null = null;
    if (goal) card = { id: `g${s.goal}`, icon: '🎯', text: goal.text, have: Math.min(goal.need, Math.floor(goal.metric(s))), need: goal.need, reward: goal.reward, orders: bars };
    else if (m.now) {
      const d = ORDER_BY_ID[m.now.id]!;
      card = { id: `o${m.done}${d.id}`, icon: d.icon, text: d.card ?? d.text(m.now.need, m.now), have: Math.floor(m.now.have), need: m.now.need, reward: 0, orders: bars };
    }
    const sig = card ? `${card.id}|${card.have}|${card.need}|${bars ? `${bars.soon}|${bars.big}|${bars.choose}` : ''}` : '';
    if (sig === this.hudSig) return;
    this.hudSig = sig;
    g.hud.set({ goal: card });
  }

  /** The card was tapped. */
  openTab(): void {
    if (!this.open) return;
    this.g.sfx.pop();
    this.g.hub.open('orders');
  }

  private pay(h: Horizon): string {
    const p = ORDER_PAY[h];
    const c = CHESTS[p.chest];
    const left = p.every - (this.m.nowDone % p.every);
    return `✨ ${p.dust} dust${h === 'now' ? (left > 1 ? `, a ${c.name} chest in ${left}` : ` and a ${c.name} chest`) : ` and a ${c.name} chest`}`;
  }

  view(): OrdersView {
    const g = this.g;
    const m = this.m;
    const rows: OrderView[] = [];
    for (const h of HORIZONS) {
      const slot = m[h];
      if (!slot) continue;
      const d = ORDER_BY_ID[slot.id]!;
      const blocked = !d.possible(g, slot);
      rows.push({ h, id: slot.id, icon: d.icon, text: d.text(slot.need, slot), note: d.note ?? '', have: Math.floor(slot.have), need: slot.need, pay: this.pay(h), blocked, swapIn: blocked ? 0 : Math.max(0, Math.ceil((this.swapAt(h) - Date.now()) / 1000)) });
    }
    const offers: OrdersView['offers'] = [];
    if (!m.big) {
      for (const id of m.offer) {
        const d = ORDER_BY_ID[id]!;
        const slot = d.possible(g, null) ? makeSlot(d, g) : null;
        if (slot) offers.push({ id, icon: d.icon, text: d.text(slot.need, slot), note: d.note ?? '', have: Math.floor(slot.have), need: slot.need });
      }
    }
    return { rows, offers, bigPay: this.pay('big'), done: m.done };
  }

  /** The order closest to done, for the advisor. */
  nearest(): OrderView | null {
    if (!this.open) return null;
    return this.view().rows.filter((r) => !r.blocked).sort((a, b) => b.have / b.need - a.have / a.need)[0] ?? null;
  }

  summary(): Record<string, unknown> {
    const v = this.view();
    const out: Record<string, unknown> = { finished: v.done };
    for (const r of v.rows) out[r.h] = `${r.text}: ${fmt(r.have)}/${fmt(r.need)}, pays ${r.pay.replace('✨ ', '')}${r.blocked ? ' (not possible right now)' : ''}`;
    if (v.offers.length) out.bigOrdersToChooseFrom = v.offers.map((o) => o.text);
    return out;
  }

  /** Put an order in its slot. */
  debugSet(id: string): OrderSlot | null {
    const d = ORDERS.find((o) => o.id === id);
    if (d) this.m[d.h] = makeSlot(d, this.g);
    return d ? this.m[d.h] : null;
  }
}
