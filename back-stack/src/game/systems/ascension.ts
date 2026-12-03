// Ascension Trials at work: the gold, the wave and the Grand Offering a season
// asks for, what still keeps the Elder Dragon away, and lost tries. The fight
// itself is started and settled by systems/season.ts.
import * as THREE from 'three';
import { CARRY_TYPES, ITEM_VALUE, itemName, type CarryType } from '../config';
import { offeringRing } from '../fx/offering';
import { OFFER, OFFER_BY, TRIAL, TRY, clock, elderMercy, freshAscend, offerNeed, trialGold, trialWave, type AscendMeta, type OfferDef } from '../trials';
import { clamp, fmt } from '../util';
import { BUILDINGS, UNLOCK_BY_ID, ZONE_BY_ID, inRect } from '../world/layout';
import { FACTORIES } from './factories';
import type { Game } from '../Game';

export interface HudOffer {
  t: CarryType;
  name: string;
  have: number;
  need: number;
  /** On your back right now. */
  carry: number;
  /** Where to get it; what has to be opened first (empty: nothing). */
  from: string;
  locked: string;
}

export interface HudTrial {
  have: number;
  need: number;
  done: boolean;
}

export interface HudTrials {
  rank: number;
  gold: HudTrial & { away: number };
  wave: HudTrial;
  rows: HudOffer[];
  /** Goods complete. */
  goods: number;
  /** Trials done, out of three. */
  done: number;
  ready: boolean;
  /** Why the Elder can't be challenged (null: it can). */
  blocked: string | null;
  cool: number;
  losses: number;
  /** What is left of the Elder's HP, percent. */
  hp: number;
}

/** Progress card while you stand by the statue. */
export interface HudOffering {
  rows: HudOffer[];
  goods: number;
  pct: number;
}

const { statue: AT, offering: PAD, spirePad: SPIRE_PAD } = BUILDINGS;
const CARD = 5;
/** What late builds cost besides gold. */
const RICH: ReadonlySet<CarryType> = new Set<CarryType>(['gem', 'goldbar', 'ore', 'obsidian', 'crystal']);
/** Rare ones worth keeping for what is made of them (logs and stones grow everywhere). */
const PRODUCT: Partial<Record<CarryType, CarryType>> = { crystal: 'gem', ore: 'goldbar', obsidian: 'rune' };
const ONE = Object.fromEntries(CARRY_TYPES.map((t) => [t, [t]])) as Record<CarryType, CarryType[]>;
/** Where to go for a good (buildings: their way out). */
const SPOT: Partial<Record<CarryType, { x: number; z: number }>> = {
  log: { x: -25, z: 0 }, plank: BUILDINGS.sawmillOut, stone: { x: 34, z: 4 }, brick: BUILDINGS.masonOut, crystal: { x: 38, z: -24 }, gem: BUILDINGS.jewelerOut,
  ore: { x: 0, z: -46 }, goldbar: BUILDINGS.smelterOut, obsidian: { x: 58, z: 6 }, rune: BUILDINGS.runeforgeOut, fish: { x: 27, z: 22 }, pearl: { x: 27, z: 22 },
};

export class Ascension {
  /** The save comes from before the trials (or from another season): they were just set. */
  readonly fresh: boolean;
  private need = {} as Record<CarryType, number>;
  private want: CarryType[] = [];
  private from = new THREE.Vector3();
  private to: () => THREE.Vector3;
  private dest = new THREE.Vector3();
  private arrive: Partial<Record<CarryType, () => void>> = {};
  private sparkT = 0;
  private lookT = 0;
  private gild = 0;
  private row: HudOffering | null = null;
  private sig = '';
  private wasReady = false;
  private checkT = 0;
  private roomTold = false;

  constructor(private g: Game) {
    const m = g.save.meta;
    this.fresh = m.ascend.season !== m.seasons;
    if (this.fresh) m.ascend = freshAscend(m.seasons, m.stars);
    for (const d of OFFER) this.need[d.t] = offerNeed(d.t, this.m.rank);
    this.gild = this.frac();
    this.to = () => this.dest.set(AT.x, 2.4, AT.z);
  }

  /** New trials: the gold follows the prices the season starts with (known once everything is loaded). */
  settle(): void {
    if (this.fresh) this.m.gold = trialGold(this.m.rank, this.startPrice(), this.g.season.points);
    this.wasReady = this.ready;
  }

  /** Everything permanent on prices, as an average over all goods. */
  private startPrice(): number {
    const g = this.g;
    let n = 0;
    for (const d of OFFER) n += g.relics.goods(d.t) * g.renown.price(d.t);
    return (g.season.lasting * g.spire.price * g.relics.priceMul * n) / OFFER.length;
  }

  private get m(): AscendMeta {
    return this.g.save.meta.ascend;
  }

  /** The statue stands: goods can be offered. */
  get open(): boolean {
    return !!this.g.save.unlocks.monument?.done;
  }

  // ---- the trials

  private goldHave(): number {
    const st = this.g.save.stats;
    const away = Math.min(st.earned, st.offlineEarned);
    return st.earned - away + Math.min(away, this.m.gold * TRIAL.away);
  }

  private gold(): HudTrial & { away: number } {
    const need = this.m.gold;
    const have = Math.floor(this.goldHave());
    const st = this.g.save.stats;
    return { have, need, done: have >= need, away: Math.floor(Math.max(0, st.offlineEarned - need * TRIAL.away)) };
  }

  private wave(): HudTrial {
    const need = trialWave(this.m.rank);
    const have = this.g.save.wave;
    return { have, need, done: have >= need };
  }

  /** Delivered, never more than asked. */
  private have(t: CarryType): number {
    return Math.min(this.need[t], this.m.in[t] ?? 0);
  }

  missing(t: CarryType): number {
    return this.need[t] - this.have(t);
  }

  /** Goods still asked for. The same array every time. */
  wants(): CarryType[] {
    this.want.length = 0;
    for (const t of CARRY_TYPES) if (this.missing(t) > 0) this.want.push(t);
    return this.want;
  }

  /** Goods that are complete. */
  private goods(): number {
    let n = 0;
    for (const d of OFFER) if (this.missing(d.t) <= 0) n++;
    return n;
  }

  /** 0 … 1 over all goods (each counts the same). */
  frac(): number {
    let n = 0;
    for (const d of OFFER) n += this.have(d.t) / this.need[d.t];
    return n / OFFER.length;
  }

  /** Goods still to bring. */
  left(): number {
    let n = 0;
    for (const d of OFFER) n += this.missing(d.t);
    return n;
  }

  get offered(): boolean {
    for (const d of OFFER) if (this.missing(d.t) > 0) return false;
    return true;
  }

  get ready(): boolean {
    return this.open && this.goldHave() >= this.m.gold && this.g.save.wave >= trialWave(this.m.rank) && this.offered;
  }

  /** HP factor of the Elder after lost tries (lowest tier only, see Season). */
  get mercy(): number {
    return elderMercy(this.m.losses);
  }

  /** Why the Elder can't be challenged right now. */
  blocked(): string | null {
    const g = this.g;
    if (!this.open) return 'Build the Golden Statue in Pine Ridge';
    if (!this.ready) return 'Finish the trials first';
    if (this.m.cool > 0) return `The Elder rests: ${clock(this.m.cool)} of play`;
    if (g.finale) return 'The Elder is here';
    if (g.siege.active) return 'Not during a siege';
    if (g.combat.waveActive) return 'Beat this wave first';
    if (g.dragon.active) return 'A dragon is in the way';
    return null;
  }

  /** The Elder won, or the page was closed in the middle of the fight. */
  lost(): void {
    const s = this.g.save;
    s.meta.finaleState = 0;
    s.meta.finaleBonus = 0;
    s.nextVows = [];
    this.m.losses = Math.min(1000, this.m.losses + 1);
    this.m.cool = TRY.cool;
  }

  // ---- the Grand Offering

  /** Output of a building the carriers leave for the offering. */
  keep(t: CarryType, cap: number): number {
    if (!this.open) return 0;
    return Math.max(0, Math.min(this.missing(t) - this.g.player.carrier.countOf(t), Math.ceil(cap * 0.4)));
  }

  /** One pad tick. False when nothing on the back is asked for. */
  transfer(): boolean {
    const g = this.g;
    if (!this.open) return false;
    const t = g.player.carrier.take(this.wants(), this.from);
    if (!t) return false;
    // in the save the moment it leaves the back
    this.m.in[t] = this.have(t) + 1;
    g.save.stats.offered++;
    const full = this.missing(t) <= 0;
    if (full && this.offered) {
      g.save.stats.offerings++;
      g.persist();
    }
    const arrive = (this.arrive[t] ??= () => this.land(t));
    g.flyers.launch(t, this.from, this.to, arrive, 0.5 + Math.random() * 0.1, 2 + Math.random(), 1.1);
    if (full) g.addTimer(0.7, () => this.completed(t));
    return true;
  }

  // ---- a full back

  /** How many of these on the back help the offering: itself, or what is made of it. */
  private useful(t: CarryType): number {
    const p = PRODUCT[t];
    return this.missing(t) + (p ? Math.max(0, this.missing(p) - this.g.player.carrier.countOf(p)) : 0);
  }

  /** How many of these on the back are for something else: regions, buildings, towers, walls and the Spire. */
  private held(t: CarryType): number {
    const g = this.g;
    return g.buildNeeds(t) + (g.spire.founded && g.zoneOpen('south') ? g.spire.missing(t) : 0);
  }

  /** Something on a full back that can go so that this good fits (null: nothing, or this isn't asked for). */
  private spare(t: CarryType): CarryType | null {
    const g = this.g;
    const c = g.player.carrier;
    if (!this.open) return null;
    const asked = this.useful(t) > c.countOf(t);
    // a region or building opens more than the offering does: its goods come before what is offered
    const build = !asked || RICH.has(t) ? g.buildNeeds(t, true) > c.countOf(t) : false;
    if (!build && !asked) return null;
    let best: CarryType | null = null;
    // spare logs, stones, meat and planks can always go
    let bv = Math.max(ITEM_VALUE[t], asked && !build ? ITEM_VALUE.plank + 1 : 0);
    for (const u of CARRY_TYPES) {
      if (u === t) continue;
      const n = c.countOf(u);
      const v = ITEM_VALUE[u];
      if (n === 0 || v >= bv || n <= this.held(u) + (build ? 0 : this.useful(u))) continue;
      bv = v;
      best = u;
    }
    return best;
  }

  private roomT = -1;
  private room = new Set<CarryType>();

  /** Room for this good on a back full of cheaper things nobody asks for (looked up a few times a second). */
  canRoom(t: CarryType): boolean {
    const g = this.g;
    if (g.player.carrier.free > 0) return true;
    if (g.time >= this.roomT || g.time < this.roomT - 1) {
      this.roomT = g.time + 0.25;
      this.room.clear();
      for (const u of CARRY_TYPES) if (this.spare(u)) this.room.add(u);
    }
    return this.room.has(t);
  }

  /** The travelling trader takes one of them. False when nothing can go. */
  makeRoom(t: CarryType): boolean {
    return this.g.player.carrier.free > 0 || this.freeOne(t);
  }

  /** One more free place for this good, whatever is free already. */
  freeOne(t: CarryType): boolean {
    const g = this.g;
    const u = this.spare(t);
    if (!u || !g.player.carrier.take(ONE[u], this.from)) return false;
    g.traderBuys(u, this.from);
    if (!this.roomTold) {
      this.roomTold = true;
      g.toast(`🎒 A trader takes spare ${itemName(u)} to make room for ${itemName(t)}`);
    }
    return true;
  }

  private land(t: CarryType): void {
    const g = this.g;
    const pad = g.padOf('offering');
    pad.punch = 1;
    g.sfx.spireItem(this.frac());
    g.feel.haptic('item');
    if (this.sparkT > 0) return;
    this.sparkT = 0.05;
    g.particles.burst(AT.x, 2.4, AT.z, { count: 4, color: [0xffd23f, 0xfff2b0, t === 'rune' ? 0x6ef0ff : 0xffffff], speed: 2.4, up: 2.6, size: 0.1, life: 0.6, gravity: 6 });
  }

  /** The last one of a good has landed. */
  private completed(t: CarryType): void {
    const g = this.g;
    const n = this.goods();
    g.particles.burst(AT.x, 2.2, AT.z, { count: 40, color: [0xffc93c, 0xffe27a, 0xffffff], speed: 6, up: 7, size: 0.14, life: 1.1, gravity: 9 });
    g.sfx.unlock2();
    g.shake(0.25);
    if (!this.offered) {
      g.toast(`🏺 ${cap(itemName(t))} complete: ${n}/${OFFER.length} goods of the Grand Offering`);
      g.react(2, 'offer');
      return;
    }
    g.overlay.text(this.from.set(AT.x, 5, AT.z), 'GRAND OFFERING!', 'big');
    g.toast('🏺 The Grand Offering is complete: the statue shines!');
    g.sfx.jackpot();
    g.react(4, 'offering', this.from.set(AT.x, 0, AT.z));
  }

  // ---- every frame

  update(dt: number): void {
    const g = this.g;
    const m = this.m;
    this.sparkT -= dt;
    if (m.cool > 0 && !g.finale) {
      m.cool = Math.max(0, m.cool - dt);
      if (m.cool === 0) g.toast('🌋 The Elder Dragon can be challenged again');
    }
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.5;
      const ready = this.ready;
      if (ready && !this.wasReady) {
        g.toast('🌋 All trials done! Challenge the Elder Dragon at the star pad in Pine Ridge');
        g.sfx.jackpot();
        g.react(3, 'trials');
      }
      this.wasReady = ready;
    }
    const st = g.world.statue;
    if (!st) return;
    this.gild += (this.frac() - this.gild) * Math.min(1, dt * 2.5);
    st.gild.value = 1 + this.gild * 2.1;
    st.glow.value = this.offered ? 0.55 + Math.sin(g.time * 2.2) * 0.25 : 0;
    const p = g.player.pos;
    if (Math.abs(p.x - AT.x) + Math.abs(p.z - AT.z) > 46) return;
    offeringRing(g.items, AT.x, AT.z, this.share, g.time);
    this.lookT -= dt;
    if (this.offered && this.lookT <= 0) {
      this.lookT = 0.18;
      const a = Math.random() * Math.PI * 2;
      g.particles.burst(AT.x + Math.cos(a) * 1.3, 0.8 + Math.random() * 3.6, AT.z + Math.sin(a) * 1.3, { count: 1, color: [0xffe27a, 0xffffff], speed: 0.3, up: 1.6, size: 0.12, life: 1.2, gravity: -0.8 });
    }
  }

  private share = (t: CarryType): number => this.have(t) / this.need[t];

  // ---- hints

  /** Goods on your back the offering asks for. */
  private load(): number {
    const c = this.g.player.carrier;
    let n = 0;
    for (const d of OFFER) n += Math.min(this.missing(d.t), c.countOf(d.t));
    return n;
  }

  /** Something still has to be built for the rest of the kingdom: that comes first. */
  hint(building: boolean): { x: number; z: number; hint: string } | null {
    const g = this.g;
    if (!this.open || g.finale) return null;
    const n = this.load();
    const here = inRect(ZONE_BY_ID.south.rect, g.player.pos.x, g.player.pos.z);
    if (n >= (here ? 5 : building ? Infinity : 15) || (n > 0 && !building && g.player.carrier.full)) return { ...PAD, hint: `🏺 Bring ${n} goods to the Grand Offering` };
    if (g.player.carrier.count > 0 || building) return null;
    if (!this.blocked()) return { ...BUILDINGS.prestige, hint: `🌋 Challenge the Elder Dragon: +${fmt(g.season.gain())} stars` };
    return this.gather();
  }

  /** Hands free: a good to fetch next. */
  private gather(): { x: number; z: number; hint: string } | null {
    let raw: OfferDef | null = null;
    for (const d of OFFER) {
      const n = this.missing(d.t);
      if (n <= 0 || this.locked(d)) continue;
      const out = this.stock(d.t);
      if (out !== null) {
        if (out >= Math.min(n, 6)) return { ...SPOT[d.t]!, hint: `🏺 Fetch ${fmt(n)} ${itemName(d.t, n)} for the Grand Offering` };
      } else raw ??= SPOT[d.t] ? d : null;
    }
    if (!raw) return null;
    const n = this.missing(raw.t);
    return { ...SPOT[raw.t]!, hint: `🏺 Grand Offering: ${fmt(n)} more ${itemName(raw.t, n)}` };
  }

  /** Finished goods waiting at their building (null: not made in one). */
  private stock(t: CarryType): number | null {
    const g = this.g;
    if (t === 'plank') return g.save.sawOut;
    if (t === 'brick') return g.save.masonOut;
    if (t === 'gem') return g.save.jewelOut;
    const f = FACTORIES.find((x) => x.output === t);
    return f ? g.factories.slot(f.id).out : null;
  }

  // ---- views

  private locked(d: OfferDef): string {
    const s = this.g.save;
    if (!d.needs || s.unlocks[d.needs]?.done) return '';
    const u = UNLOCK_BY_ID[d.needs];
    return `${u.kind === 'zone' ? 'Open' : 'Build'} ${u.id === 'frost' ? '' : 'the '}${u.label} first`;
  }

  private rows(): HudOffer[] {
    const c = this.g.player.carrier;
    return OFFER.map((d) => ({ t: d.t, name: cap(itemName(d.t)), have: this.have(d.t), need: this.need[d.t], carry: Math.min(this.missing(d.t), c.countOf(d.t)), from: OFFER_BY[d.t].from, locked: this.locked(d) }));
  }

  view(): HudTrials {
    const gold = this.gold();
    const wave = this.wave();
    const offered = this.offered;
    return {
      rank: this.m.rank,
      gold,
      wave,
      rows: this.rows(),
      goods: this.goods(),
      done: (gold.done ? 1 : 0) + (wave.done ? 1 : 0) + (offered ? 1 : 0),
      ready: this.ready,
      blocked: this.blocked(),
      cool: Math.ceil(this.m.cool),
      losses: this.m.losses,
      hp: Math.round(this.mercy * 100),
    };
  }

  /** Same object back while nothing changed. */
  hud(): HudOffering | null {
    const p = this.g.player.pos;
    const d = Math.hypot(p.x - PAD.x, p.z - PAD.z);
    if (!this.open || this.g.finale || this.offered || d > CARD || d > Math.hypot(p.x - SPIRE_PAD.x, p.z - SPIRE_PAD.z)) return null;
    const rows = this.rows();
    let sig = '';
    for (const r of rows) sig += `${r.have},${r.carry}|`;
    if (sig !== this.sig) {
      this.sig = sig;
      this.row = { rows, goods: this.goods(), pct: Math.floor(this.frac() * 100) };
    }
    return this.row;
  }

  /** Pad labels. */
  relabel(): void {
    const g = this.g;
    if (!this.open) return;
    const n = this.goods();
    const pad = g.padOf('offering');
    pad.setLabel('Grand Offering', [{ icon: 'chest', text: `${n}/${OFFER.length}`, done: n >= OFFER.length }], 'statue');
    pad.progress = this.frac();
    const v = (this.goldHave() >= this.m.gold ? 1 : 0) + (g.save.wave >= trialWave(this.m.rank) ? 1 : 0) + (n >= OFFER.length ? 1 : 0);
    g.padOf('prestige').setLabel('New Season', [{ icon: 'star', text: `+${fmt(g.season.gain())}` }, { icon: 'up', text: v >= 3 ? (this.m.cool > 0 ? clock(this.m.cool) : 'READY!') : `${v}/3`, done: v >= 3 && this.m.cool <= 0 }]);
  }

  /** For the advisor. */
  summary(): Record<string, unknown> {
    const v = this.view();
    const left: Record<string, number> = {};
    for (const r of v.rows) if (r.have < r.need) left[r.name] = r.need - r.have;
    return {
      trialRank: v.rank,
      goldEarned: `${fmt(v.gold.have)}/${fmt(v.gold.need)}`,
      wave: `${v.wave.have}/${v.wave.need}`,
      grandOffering: v.goods >= OFFER.length ? 'complete' : { goodsComplete: `${v.goods}/${OFFER.length}`, stillNeeds: left, lockedGoods: v.rows.filter((r) => r.locked && r.have < r.need).map((r) => `${r.name}: ${r.locked}`) },
      elder: v.blocked ?? 'can be challenged now',
      lostTries: v.losses,
      elderHpPercentAtLowestTier: v.hp,
    };
  }

  /** One line for the advisor's tips. */
  tip(): { icon: string; text: string } | null {
    if (!this.open) return null;
    const v = this.view();
    if (!v.blocked) return { icon: '🌋', text: `All trials are done: challenge the Elder Dragon at the star pad. Slaying it starts the New Season with +${fmt(this.g.season.gain())} stars and more.` };
    if (v.cool > 0 && v.ready) return { icon: '🌋', text: `The Elder rests for ${clock(v.cool)}: upgrade Chop Power, load the towers and charge FRENZY. ${this.g.season.maxTier > this.g.season.minTier ? `At tier ${this.g.season.minTier} its` : 'Its'} HP is down to ${v.hp}%.` };
    const worst = v.rows.filter((r) => r.have < r.need).sort((a, b) => a.have / a.need - b.have / b.need);
    if (worst.length) return { icon: '🏺', text: `Grand Offering ${v.goods}/${OFFER.length}: still ${worst.slice(0, 3).map((r) => `${fmt(r.need - r.have)} ${r.name.toLowerCase()}`).join(', ')}${worst.length > 3 ? ' and more' : ''}. ${worst[0].locked || worst[0].from}.` };
    if (!v.wave.done) return { icon: '⚔️', text: `Trial: reach wave ${v.wave.need} (now ${v.wave.have}). Tap the wave pill to CALL waves early.` };
    if (!v.gold.done) return { icon: '💰', text: `Trial: earn ${fmt(v.gold.need)} gold this season (now ${fmt(v.gold.have)}).` };
    return null;
  }

  // ---- tests

  /** Fill the offering (these goods, or all of it). */
  debugOffer(share = 1, types?: CarryType[]): void {
    for (const d of OFFER) if (!types || types.includes(d.t)) this.m.in[d.t] = Math.round(this.need[d.t] * clamp(share, 0, 1));
  }

  /** Everything but the Elder. */
  debugReady(): void {
    this.debugOffer();
    const s = this.g.save;
    s.wave = Math.max(s.wave, trialWave(this.m.rank));
    s.stats.earned = Math.max(s.stats.earned, this.m.gold + s.stats.offlineEarned);
    this.m.cool = 0;
  }
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
