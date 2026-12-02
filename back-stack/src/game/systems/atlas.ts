// The Star Atlas at work: buying nodes, the North Star, the refund once a season, and
// the node effects the rest of the game reads or that run by themselves.
import * as THREE from 'three';
import type { CarryType } from '../config';
import { ATLAS, ATLAS_BY_ID, BRANCHES, FX, MEMORY, NORTH, TIERS, atlasSpent, isKeystone, nodeCost, northCost, prevNode, starPct, type AtlasDef, type AtlasId, type BranchId } from '../atlas';
import { spireGates } from '../spire';
import { BUILDINGS } from '../world/layout';
import { quicken, type ResNode } from './nodes';
import type { Game } from '../Game';

export interface AtlasNode {
  id: AtlasId;
  icon: string;
  label: string;
  desc: string;
  tier: number;
  cost: number;
  owned: boolean;
  key: boolean;
  /** Could be bought with enough stars. */
  open: boolean;
  /** Why it can't be bought yet ('' = it can). */
  why: string;
}

export interface AtlasView {
  branches: Array<{ id: BranchId; icon: string; name: string; color: string; nodes: AtlasNode[] }>;
  owned: number;
  all: number;
  north: { level: number; cost: number; open: boolean; pct: number };
  /** Stars the refund would bring back, and why it isn't possible ('' = it is). */
  respec: { refund: number; why: string };
  income: { stars: number; capped: boolean; memory: number; mastery: number; north: number };
  /** Stars a New Season would pay now. */
  next: number;
}

export class Atlas {
  private own = {} as Record<AtlasId, boolean>;
  /** The swing in progress, for chains: hits it has left. */
  private striking = false;
  private chainLeft: { n: number } | null = null;
  private swings = 0;
  private ploughT = 0;
  private springs: ResNode[] = [];
  private tipSum = 0;
  private tipT = 0;
  private tmp = new THREE.Vector3();
  private readonly counter = new THREE.Vector3(BUILDINGS.market.x, 0, BUILDINGS.market.z);

  constructor(private g: Game) {
    this.rebuild();
  }

  private get m() {
    return this.g.save.meta;
  }

  private rebuild(): void {
    for (const d of ATLAS) this.own[d.id] = !!this.m.atlas[d.id];
  }

  // ---- buying

  has(id: AtlasId): boolean {
    return this.own[id];
  }

  /** Shown from the second season on. */
  get unlocked(): boolean {
    const m = this.m;
    return m.seasons > 0 || m.stars >= nodeCost(ATLAS[0]) || m.northStar > 0 || this.count > 0;
  }

  get count(): number {
    let n = 0;
    for (const d of ATLAS) if (this.own[d.id]) n++;
    return n;
  }

  get avail(): number {
    return this.m.stars - this.m.starsSpent;
  }

  private keystones(): number {
    let n = 0;
    for (const d of ATLAS) if (isKeystone(d) && this.own[d.id]) n++;
    return n;
  }

  /** What stands between you and a node, stars aside. */
  private gate(d: AtlasDef): string {
    const prev = prevNode(d);
    if (prev && !this.own[prev.id]) return `Needs ${prev.label}`;
    if (isKeystone(d)) {
      const n = this.keystones() + 1;
      if (spireGates(this.g.spire.stage) < n) return `Needs Great Spire stage ${n * 10}`;
    }
    return '';
  }

  buy(id: AtlasId): boolean {
    const g = this.g;
    const d = ATLAS_BY_ID[id];
    if (!d || this.own[id] || this.gate(d) || this.avail < nodeCost(d)) {
      g.sfx.deny();
      return false;
    }
    this.m.starsSpent += nodeCost(d);
    this.m.atlas[id] = 1;
    this.rebuild();
    if (id === 'w1' && g.player.dead <= 0) g.player.hp = Math.min(g.maxHp, g.player.hp + FX.hp);
    g.persist();
    g.sfx.upgrade();
    g.sfx.jackpot();
    g.feel.haptic('reveal');
    g.toast(`${d.icon} ${d.label}: ${d.desc}`);
    const all = this.count === ATLAS.length;
    g.react(all ? 5 : isKeystone(d) ? 4 : 2, all ? 'atlasFull' : `atlas${d.tier}`);
    if (all) g.toast('🌟 The Star Atlas is complete: the North Star rises!');
    g.refreshShop();
    g.syncHud(true);
    return true;
  }

  buyNorth(): boolean {
    const g = this.g;
    const cost = northCost(this.m.northStar);
    if (this.count < ATLAS.length || this.avail < cost) {
      g.sfx.deny();
      return false;
    }
    this.m.starsSpent += cost;
    this.m.northStar++;
    g.persist();
    g.sfx.upgrade();
    g.sfx.jackpot();
    g.feel.haptic('reveal');
    g.toast(`🌟 North Star ${this.m.northStar}: all prices +${Math.round(NORTH.price * 100 * this.m.northStar)}%`);
    g.react(3, 'north');
    g.refreshShop();
    g.syncHud(true);
    return true;
  }

  private respecWhy(): string {
    if (!this.count) return 'Nothing to refund';
    return this.m.respecSeason === this.m.seasons + 1 ? 'Once per season' : '';
  }

  /** Every node back for its stars, once per season (the North Star stays). */
  respec(): boolean {
    const g = this.g;
    const m = this.m;
    if (this.respecWhy()) {
      g.sfx.deny();
      return false;
    }
    m.starsSpent = Math.max(0, m.starsSpent - atlasSpent(m.atlas));
    m.atlas = {};
    m.respecSeason = m.seasons + 1;
    this.rebuild();
    g.save.rush = Math.min(g.save.rush, g.war.maxRush);
    g.player.hp = Math.min(g.player.hp, g.maxHp);
    g.persist();
    g.sfx.unlock2();
    g.refreshShop();
    g.syncHud(true);
    return true;
  }

  // ---- numbers the rest of the game reads

  get reach(): number {
    return this.own.h1 ? FX.reach : 0;
  }
  get regrow(): number {
    return this.own.h2 ? FX.regrow : 1;
  }
  get goldens(): number {
    return this.own.h4 ? FX.golden.atOnce : 1;
  }
  get goldenWait(): number {
    return this.own.h4 ? FX.golden.wait : 1;
  }
  /** Items a pad moves per tick after standing on it for so long. */
  hands(stay: number): number {
    return this.own.c1 ? Math.max(1, Math.min(FX.hands, 1 + Math.floor(stay * 4))) : 1;
  }
  trader(base: number): number {
    return this.own.c2 ? Math.min(1, base + FX.haggler) : base;
  }
  get window(): number {
    return this.own.c3 ? FX.window : 0;
  }
  get combo(): number {
    return this.own.c4 ? FX.combo : 0;
  }
  get overdrive(): number {
    return this.own.c5 ? FX.overdrive : 1;
  }
  /** Length a lapsed sale combo starts over with. */
  kept(combo: number): number {
    return this.own.c7 ? Math.floor(combo / 2) : 0;
  }
  get hp(): number {
    return this.own.w1 ? FX.hp : 0;
  }
  get crit(): number {
    return this.own.w2 ? FX.crit : 0;
  }
  /** Share of its ammo a tower makes per second. */
  get supply(): number {
    return this.own.w3 ? FX.supply : 0;
  }
  get rush(): number {
    return this.own.w5 ? FX.rush : 0;
  }
  get chest(): number {
    return this.own.w6 ? FX.bounty.chest : 1;
  }
  get eliteDust(): number {
    return this.own.w6 ? FX.bounty.dust : 1;
  }
  /** Damage in FRENZY. */
  rage(base: number): number {
    return this.own.w7 ? Math.max(base, FX.berserk) : base;
  }
  get wheel(): number {
    return this.own.f1 ? FX.wheel : 1;
  }
  get treasureWait(): number {
    return this.own.f3 ? FX.treasure.wait : 1;
  }
  get treasureDrop(): number {
    return this.own.f3 ? FX.treasure.drop : 1;
  }
  get legendary(): number {
    return this.own.f4 ? FX.legendary : 1;
  }
  get magnet(): number {
    return this.own.f5 ? FX.magnet : 0;
  }
  get away(): number {
    return this.own.f7 ? FX.night.gold : 1;
  }

  // ---- Whirlwind, Chain Fell

  /** A swing lands: true when it is a Whirlwind. */
  onSwing(): boolean {
    if (!this.own.w4) return false;
    if (++this.swings < FX.whirl.every) return false;
    this.swings = 0;
    return true;
  }

  whirlFx(reach: number): void {
    const g = this.g;
    const p = g.player.pos;
    g.player.spin = 1;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      g.particles.burst(p.x + Math.cos(a) * reach * 0.8, 0.7, p.z + Math.sin(a) * reach * 0.8, { count: 1, color: [0xffffff, 0xbfe8ff], speed: 2.5, up: 1.2, size: 0.15, life: 0.4, gravity: 2 });
    }
    g.overlayText(p, 'WHIRL!', 'info', 2.6);
  }

  /** Everything felled until strikeEnd() may start a chain. */
  strikeStart(): void {
    this.striking = this.own.h3;
    this.chainLeft = null;
  }
  strikeEnd(): void {
    this.striking = false;
    this.chainLeft = null;
  }

  /** Something fell (whoever did it). */
  onFelled(n: ResNode, byPlayer: boolean): void {
    if (n.ancient) return;
    const g = this.g;
    const p = g.player.pos;
    if (this.own.h5 && Math.random() < FX.second.chance) {
      quicken(n, FX.second.secs);
      if ((n.x - p.x) ** 2 + (n.z - p.z) ** 2 < 400) g.particles.burst(n.x, 0.4, n.z, { count: 6, color: [0x9dff8a, 0xffffff], speed: 1, up: 3, size: 0.1, life: 0.9, gravity: -1 });
    }
    if (this.own.h7 && g.frenzyT > 0) this.spring(n);
    if (!byPlayer || !this.striking) return;
    const left = (this.chainLeft ??= { n: FX.chain.max });
    if (left.n <= 0) return;
    left.n--;
    g.addTimer(FX.chain.delay, () => this.chain(n, left));
  }

  private chain(from: ResNode, left: { n: number }): void {
    const g = this.g;
    let hit: ResNode | null = null;
    let bd = FX.chain.range * FX.chain.range;
    let stone: boolean | null = null;
    for (const n of g.nodes.list) {
      if (n === from || n.state !== 'alive') continue;
      const d = (n.x - from.x) ** 2 + (n.z - from.z) ** 2;
      if (d >= bd) continue;
      // like your own swings: no stones you have no use for, nothing at all with a full back
      if (n.kind === 'rock' && !n.golden && !n.ancient && !(stone ??= g.wantsStone())) continue;
      if (!n.ancient && g.player.carrier.free <= 0) continue;
      bd = d;
      hit = n;
    }
    if (!hit || g.player.dead > 0) return;
    for (let i = 1; i <= 5; i++) {
      const k = i / 6;
      g.particles.burst(from.x + (hit.x - from.x) * k, 0.9, from.z + (hit.z - from.z) * k, { count: 1, color: [0xfff1a0, 0x9dff8a], speed: 0.6, up: 1, size: 0.16, life: 0.35, gravity: 1 });
    }
    // still the same strike: what falls now chains on
    this.striking = true;
    this.chainLeft = left;
    g.hitNode(hit, g.power, this.tmp.set(from.x, 0, from.z), g.player, true);
    this.strikeEnd();
  }

  // ---- Everspring

  private spring(n: ResNode): void {
    const p = this.g.player.pos;
    if ((n.x - p.x) ** 2 + (n.z - p.z) ** 2 > FX.spring.range ** 2) return;
    const L = this.springs;
    for (let i = L.length - 1; i >= 0; i--) if (!L[i].quick || (L[i].state !== 'falling' && L[i].state !== 'stump')) L.splice(i, 1);
    if (L.length >= FX.spring.max || L.includes(n)) return;
    L.push(n);
    quicken(n, FX.spring.secs);
  }

  // ---- every frame

  update(dt: number): void {
    const g = this.g;
    if (this.own.h6) this.plough(dt);
    for (const n of this.springs) {
      if (n.quick && n.state === 'stump' && Math.random() < dt * 3) g.particles.burst(n.x, 0.3, n.z, { count: 1, color: [0x6ee7ff, 0xffffff], speed: 0.4, up: 2.4, size: 0.1, life: 0.7, gravity: -0.5 });
    }
    if (this.tipSum > 0) {
      this.tipT -= dt;
      if (this.tipT <= 0) {
        this.tipT = 0.9;
        if (Math.hypot(g.player.pos.x - this.counter.x, g.player.pos.z - this.counter.z) < 14) g.overlayText(this.counter, `tip +${Math.max(1, Math.round(this.tipSum))}`, 'gold', 2.6);
        this.tipSum = 0;
      }
    }
  }

  /** A carrier just put an item on the counter. */
  tip(t: CarryType): void {
    if (!this.own.c6) return;
    const v = this.g.priceOf(t) * FX.tips;
    this.g.save.coinPile += v;
    this.tipSum += v;
  }

  private plough(dt: number): void {
    const g = this.g;
    const p = g.player;
    if (!p.hasTruck || p.dead > 0 || p.speed01 < 0.5) return;
    this.ploughT += dt;
    if (this.ploughT < FX.plough.every) return;
    this.ploughT -= FX.plough.every;
    const r = g.reach;
    const dmg = g.power * FX.plough.power;
    const E = g.combat.enemies;
    for (let i = 0, n = E.length; i < n; i++) {
      const e = E[i];
      if (e.state !== 'dying' && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < r + 0.9) g.combat.damage(e, dmg * (g.frenzyT > 0 ? this.rage(1) : 1) * (e.kind === 'boss' ? g.relics.bane() : 1), p.pos.x, p.pos.z, true);
    }
    const dr = g.dragon;
    if (dr.landed && dr.alt < 1 && Math.hypot(dr.pos.x - p.pos.x, dr.pos.z - p.pos.z) < r + 2.4) dr.damage(dmg * g.dragonHit(), true);
    const stone = g.wantsStone();
    let hits = 0;
    for (const n of g.nodes.list) {
      if (n.state !== 'alive' || Math.hypot(n.x - p.pos.x, n.z - p.pos.z) - n.radius >= r + 0.15) continue;
      if (!n.ancient && (p.carrier.free <= 0 || (n.kind === 'rock' && !n.golden && !stone))) continue;
      g.hitNode(n, dmg, p.pos, p, true);
      hits++;
    }
    if (hits) g.shakeTo(0.16);
  }

  // ---- views

  /** Something in the Atlas (or the North Star) can be bought right now. */
  affordable(): AtlasDef | 'north' | null {
    if (!this.unlocked) return null;
    let best: AtlasDef | null = null;
    for (const d of ATLAS) if (!this.own[d.id] && !this.gate(d) && nodeCost(d) <= this.avail && (!best || nodeCost(d) > nodeCost(best))) best = d;
    return best ?? (this.count === ATLAS.length && northCost(this.m.northStar) <= this.avail ? 'north' : null);
  }

  view(): AtlasView {
    const m = this.m;
    const avail = this.avail;
    return {
      branches: BRANCHES.map((b) => ({
        ...b,
        nodes: ATLAS.filter((d) => d.branch === b.id).map((d) => {
          const owned = this.own[d.id];
          const gate = owned ? '' : this.gate(d);
          const cost = nodeCost(d);
          return { id: d.id, icon: d.icon, label: d.label, desc: d.desc, tier: d.tier, cost, owned, key: isKeystone(d), open: !owned && !gate, why: gate || (!owned && avail < cost ? `${cost - avail} more stars` : '') };
        }),
      })),
      owned: this.count,
      all: ATLAS.length,
      north: { level: m.northStar, cost: northCost(m.northStar), open: this.count === ATLAS.length, pct: Math.round(m.northStar * NORTH.price * 100) },
      respec: { refund: atlasSpent(m.atlas), why: this.respecWhy() },
      income: { stars: Math.round(starPct(m.stars, m.starK)), capped: m.stars > m.starK, memory: Math.round(m.bestMastery * MEMORY.price * 1000) / 10, mastery: m.bestMastery, north: Math.round(m.northStar * NORTH.price * 100) },
      next: this.g.prestigeGain(),
    };
  }

  summary(): Record<string, unknown> {
    return { owned: ATLAS.filter((d) => this.own[d.id]).map((d) => d.label), nextNodes: BRANCHES.map((b) => ATLAS.find((d) => d.branch === b.id && !this.own[d.id])).filter((d): d is AtlasDef => !!d).map((d) => `${d.label} (${nodeCost(d)} stars${this.gate(d) ? `, ${this.gate(d)}` : ''}): ${d.desc}`), northStar: this.m.northStar };
  }

  debugOwn(ids: readonly AtlasId[]): void {
    this.m.atlas = Object.fromEntries(ids.map((id) => [id, 1])) as typeof this.m.atlas;
    this.rebuild();
    this.g.relics.refresh();
  }

  /** Ids of the first `n` tiers of every branch. */
  static upTo(n: number): AtlasId[] {
    return ATLAS.filter((d) => d.tier <= Math.min(TIERS, n)).map((d) => d.id);
  }
}
