// Region Renown at work: felling a region's nodes raises its rank for good, and
// from rank 10 an Ancient Node wakes there. XP is counted in sweeps, so a small
// region and a big one rank up at the same pace.
import * as THREE from 'three';
import { CARRY_TYPES, TREE, itemName, type CarryType } from '../config';
import {
  ANCIENT, FELL_XP, REGIONS, REGION_IDS, TOP, WOOD_REGIONS,
  addXp, ancientCooldown, ancientHp, chestAt, extraItems, goldenMul, isRegion, milestone, nextMilestone, priceBonus, rankAt, rankXp, regrowMul,
  type RegionDef, type RegionId,
} from '../renown';
import { Banners } from '../fx/banners';
import { fmt } from '../util';
import { BUILDINGS, PORTALS, UNLOCKS, ZONE_BY_ID, zoneAt } from '../world/layout';
import { isMineral, nodeItem, respawnOf, type ResNode } from './nodes';
import type { Game } from '../Game';

export interface HudRegion {
  name: string;
  rank: number;
  /** Whole percent to the next rank. */
  pct: number;
  /** The Ancient is awake here. */
  ancient: boolean;
}

export interface RegionRow {
  id: RegionId;
  icon: string;
  name: string;
  open: boolean;
  rank: number;
  /** Sweeps into the rank, sweeps the next one takes. */
  have: number;
  need: number;
  /** What the rank gives now. */
  now: string[];
  nextRank: number;
  next: string;
  /** The Ancient: null before rank 10. */
  ancient: { text: string; awake: boolean } | null;
}

export interface RenownView {
  rows: RegionRow[];
  /** Regions not discovered yet. */
  hidden: number;
}

interface Region {
  id: RegionId;
  def: RegionDef;
  name: string;
  rank: number;
  /** XP at which the next rank comes. */
  nextXp: number;
  /** XP of a node is its regrow time times this. */
  share: number;
  /** Where the Ancient wakes. */
  node: ResNode | null;
}

/** Ground a sleeping spot keeps clear of pads, buildings and portals. */
const CLEAR = 4;
const HOUSES = [BUILDINGS.sawmill, BUILDINGS.market, BUILDINGS.hut, BUILDINGS.upgrade, BUILDINGS.mason, BUILDINGS.statue, BUILDINGS.jeweler, BUILDINGS.smelter, BUILDINGS.runeforge, BUILDINGS.spire];
const GLOW = 0x7af0ff;
const SPARK = [0x7af0ff, 0xffffff, 0xb6ffe8];
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const LEGEND = [0xffe27a, 0xffffff, 0xffc93c];

export class Renown {
  private list: Region[] = [];
  private by = {} as Record<RegionId, Region>;
  private prices = {} as Record<CarryType, number>;
  private banners: Banners;
  private bannerSig = '';
  private slowT = 0;
  private on = false;
  private told = false;
  /** Region the player is in (the last one while on the bridge). */
  private here: Region;
  private hudRow: HudRegion | null = null;
  private hudSig = '';
  private tmp = new THREE.Vector3();

  constructor(private g: Game) {
    const count: Partial<Record<RegionId, number>> = {};
    for (const n of g.nodes.list) if (isRegion(n.zone) && !n.blocked) count[n.zone] = (count[n.zone] ?? 0) + 1;
    for (const id of REGION_IDS) {
      const r: Region = { id, def: REGIONS[id], name: ZONE_BY_ID[id].name, rank: 0, nextXp: 0, share: 1 / (TREE.respawn * (count[id] ?? 1)), node: this.pickSpot(id) };
      this.list.push(r);
      this.by[id] = r;
      r.rank = rankAt(this.xp(r));
      r.nextXp = rankXp(r.rank + 1);
    }
    this.here = this.by.camp;
    this.banners = new Banners(g.scene);
    this.rebuildPrices();
  }

  // ---- numbers the rest of the game reads

  private xp(r: Region): number {
    return this.g.save.meta.renown[r.id] ?? 0;
  }

  rank(id: RegionId): number {
    return this.by[id].rank;
  }

  /** Opens with the bridge and stays open in every later season. */
  get unlocked(): boolean {
    if (this.on) return true;
    const s = this.g.save;
    this.on = s.meta.seasons > 0 || !!s.unlocks.quarry?.done || this.list.some((r) => this.xp(r) > 0);
    return this.on;
  }

  /** Ancients standing right now. */
  get awake(): number {
    let n = 0;
    for (const r of this.list) if (r.node?.ancient) n++;
    return n;
  }

  private rebuildPrices(): void {
    for (const t of CARRY_TYPES) this.prices[t] = 1;
    let wood = 0;
    for (const r of this.list) {
      if (r.def.wood) wood += priceBonus(r.rank);
      else for (const t of r.def.goods) this.prices[t] = 1 + priceBonus(r.rank);
    }
    this.prices.log = this.prices.plank = 1 + wood / WOOD_REGIONS;
  }

  /** Price factor of one kind of goods. */
  price(t: CarryType): number {
    return this.prices[t];
  }

  regrow(n: ResNode): number {
    return isRegion(n.zone) ? regrowMul(this.by[n.zone].rank) : 1;
  }

  golden(n: ResNode): number {
    return isRegion(n.zone) ? goldenMul(this.by[n.zone].rank) : 1;
  }

  extraYield(n: ResNode, byPlayer: boolean): number {
    return isRegion(n.zone) ? extraItems(this.by[n.zone].rank, byPlayer) : 0;
  }

  // ---- earning

  onFelled(n: ResNode, byPlayer: boolean, golden: boolean): void {
    if (!isRegion(n.zone)) return;
    const r = this.by[n.zone];
    this.gain(r, respawnOf(n.kind) * n.waited * r.share * (byPlayer ? FELL_XP.player : FELL_XP.helper) * (golden ? FELL_XP.golden : 1));
  }

  private gain(r: Region, n: number): void {
    if (!this.unlocked) return;
    const m = this.g.save.meta;
    m.renown[r.id] = addXp(this.xp(r), n);
    if (m.renown[r.id]! + 1e-6 >= r.nextXp) this.rankUp(r);
  }

  private rankUp(r: Region): void {
    const g = this.g;
    const m = g.save.meta;
    const from = r.rank;
    r.rank = rankAt(this.xp(r));
    r.nextXp = rankXp(r.rank + 1);
    this.rebuildPrices();
    // everything is in the save before any of it is shown
    const chests = this.payChests(r);
    if (m.ancientT[r.id]) m.ancientT[r.id] = Math.min(m.ancientT[r.id]!, ancientCooldown(r.rank));
    g.persist();
    if (r.rank <= from) return;
    let news: string | null = null;
    for (let k = from + 1; k <= r.rank; k++) news = milestone(k, r.def.ancient) ?? news;
    const here = this.here === r;
    if (news) g.toast(`${r.def.icon} ${r.name} rank ${r.rank}: ${news}`);
    if (here) {
      g.overlayText(g.player.pos, `${r.def.icon} RANK ${r.rank}!`, 'big', 3.2);
      g.sfx.unlock2();
    }
    if (news || here) g.react(r.rank === TOP ? 5 : news ? (r.rank >= ANCIENT.rank ? 4 : 3) : 2, `renown${news ? r.rank : ''}`);
    for (const t of chests) g.relics.announce(t);
  }

  /** Chests of ranks not paid yet, straight onto the pile. Saved and shown by the caller. */
  private payChests(r: Region): number[] {
    const paid = this.g.save.meta.renownPaid;
    const out: number[] = [];
    for (let k = (paid[r.id] ?? 0) + 1; k <= r.rank; k++) {
      const t = chestAt(k);
      if (t >= 0) out.push(t);
    }
    paid[r.id] = Math.max(paid[r.id] ?? 0, r.rank);
    for (const t of out) this.g.relics.addChest(t);
    return out;
  }

  // ---- Ancient Nodes

  /** Nearest fitting node to the middle that blocks no pad, building or portal and isn't behind a house. */
  private pickSpot(id: RegionId): ResNode | null {
    const rect = ZONE_BY_ID[id].rect;
    const cx = (rect.x0 + rect.x1) / 2;
    const cz = (rect.z0 + rect.z1) / 2;
    const keep: Array<{ x: number; z: number }> = [...Object.values(BUILDINGS), ...UNLOCKS, ...PORTALS];
    let best: ResNode | null = null;
    let bs = Infinity;
    for (const n of this.g.nodes.list) {
      if (n.zone !== id || n.blocked) continue;
      const kind = REGIONS[id].kinds.indexOf(n.kind);
      if (kind < 0) continue;
      // how far it hides the ground behind it (the camera looks along -x -z)
      const tall = isMineral(n.kind) ? 2.5 : 8;
      let bad = 0;
      for (const p of keep) {
        const dx = p.x - n.x;
        const dz = p.z - n.z;
        if (dx * dx + dz * dz < CLEAR * CLEAR) bad += 2;
        const back = -(dx + dz) * Math.SQRT1_2;
        if (back > 0 && back < tall && Math.abs(dx - dz) * Math.SQRT1_2 < 3.4) bad++;
      }
      for (const b of HOUSES) {
        const dx = b.x - n.x;
        const dz = b.z - n.z;
        const front = (dx + dz) * Math.SQRT1_2;
        if (front > 0 && front < 6 && Math.abs(dx - dz) * Math.SQRT1_2 < 3) bad++;
      }
      // no clean spot in a crowded region: the least bad one
      const score = bad * 1000 + kind * 100 + Math.hypot(n.x - cx, n.z - cz);
      if (score < bs) {
        bs = score;
        best = n;
      }
    }
    return best;
  }

  /** Damage an axe needs before the Ancient bothers to wake. */
  private wakePower(r: Region): number {
    return r.node ? Math.ceil(ancientHp(r.node.ancient?.hp ?? r.node.maxHp) / ANCIENT.swings) : Infinity;
  }

  private tryWake(r: Region): void {
    const g = this.g;
    const n = r.node;
    if (!n || n.ancient || n.golden || (n.state !== 'alive' && n.state !== 'stump') || !g.zoneOpen(r.id) || g.power < this.wakePower(r)) return;
    // never grows into you
    const p = g.player.pos;
    if (Math.hypot(n.x - p.x, n.z - p.z) < n.radius * ANCIENT.radius + 1.2) return;
    g.nodes.wakeAncient(n, ancientHp(n.maxHp), ANCIENT.size, ANCIENT.radius);
    if (Math.hypot(n.x - p.x, n.z - p.z) > 26) return;
    g.particles.burst(n.x, 1.5, n.z, { count: 40, color: SPARK, speed: 5, up: 7, size: 0.15, life: 1.2 });
    g.sfx.unlock2();
    g.toast(`🌟 The ${r.def.ancient} awakes!`);
  }

  ancientItems(n: ResNode): number {
    return isRegion(n.zone) ? ANCIENT.items + this.by[n.zone].rank : 0;
  }

  /** An Ancient fell: `count` items, `over` of them don't fit on the back. */
  onAncient(n: ResNode, type: CarryType, count: number, over: number): void {
    if (!isRegion(n.zone)) return;
    const g = this.g;
    const s = g.save;
    const r = this.by[n.zone];
    const gold = over * g.priceOf(type) * ANCIENT.overflow;
    // all of it is in the save before any of it is shown
    s.meta.ancientT[r.id] = ancientCooldown(r.rank);
    s.meta.dust = Math.min(1e9, s.meta.dust + ANCIENT.dust);
    s.stats.ancients++;
    if (gold > 0) g.addGold(gold, null);
    this.gain(r, ANCIENT.sweeps);
    g.persist();
    g.toast(`🌟 ${r.def.ancient} felled! +${count} ${itemName(type, count)}, +${ANCIENT.dust} dust${over > 0 ? ` (${over} sold for ${fmt(Math.round(gold))})` : ''}`);
    g.sfx.jackpot();
    g.shake(0.5);
    const at = this.tmp.set(n.x, 0, n.z);
    g.overlayText(at, 'ANCIENT!', 'big', 3.4);
    g.react(3, 'ancient', at);
    g.particles.burst(n.x, 1.8, n.z, { count: 60, color: [...SPARK, 0xffe27a], speed: 7, up: 9, size: 0.17, life: 1.4, gravity: 9 });
  }

  // ---- every frame

  update(dt: number): void {
    const g = this.g;
    const p = g.player.pos;
    const z = zoneAt(p.x, p.z);
    if (isRegion(z)) this.here = this.by[z];
    if (!this.unlocked) return;
    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.5;
      this.slow();
    }
    const left = g.save.meta.ancientT;
    const clock = dt / g.relics.ancientCooldown();
    for (const r of this.list) {
      const t = left[r.id] ?? 0;
      if (t > 0) left[r.id] = Math.max(0, t - clock);
      else if (r.rank >= ANCIENT.rank) this.tryWake(r);
      const n = r.node;
      if (!n?.ancient || n.state === 'falling') continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d > 30) continue;
      g.combat.rings.ring(n.x, n.z, (n.radius + 0.55) * (1 + Math.sin(g.time * 3) * 0.04), GLOW);
      if (Math.random() < dt * 9) {
        const a = Math.random() * Math.PI * 2;
        const w = n.radius + 0.4 + Math.random() * 0.8;
        g.particles.burst(n.x + Math.cos(a) * w, 0.2 + Math.random() * (isMineral(n.kind) ? 1.8 : 5), n.z + Math.sin(a) * w, { count: 1, color: SPARK, speed: 0.3, up: 1.6, size: 0.12, life: 1.1, gravity: -0.8 });
      }
    }
    // Legendary regions glitter for good
    if (this.here.rank >= TOP && Math.random() < dt * 5) {
      const rect = ZONE_BY_ID[this.here.id].rect;
      const x = p.x + (Math.random() - 0.5) * 22;
      const zz = p.z + (Math.random() - 0.5) * 22;
      if (x > rect.x0 && x < rect.x1 && zz > rect.z0 && zz < rect.z1) g.particles.burst(x, 0.3 + Math.random() * 2.4, zz, { count: 1, color: LEGEND, speed: 0.3, up: 1.1, size: 0.1, life: 1.4, gravity: -0.6 });
    }
  }

  /** Twice a second. */
  private slow(): void {
    const g = this.g;
    if (!this.told) {
      this.told = true;
      // a chest whose rank is in the save but was never paid
      let owed = 0;
      for (const r of this.list) owed += this.payChests(r).length;
      if (owed) {
        g.persist();
        g.toast(`🗺️ Region chests paid: ${owed}`);
      }
      if (this.list.every((r) => this.xp(r) <= 0)) g.addTimer(3, () => g.toast('🗺️ Regions now gain Renown: fell everything in them to rank them up'));
    }
    let sig = '';
    for (const r of this.list) if (this.bannered(r)) sig += `${r.id}${r.rank >= TOP ? '*' : ''} `;
    if (sig === this.bannerSig) return;
    this.bannerSig = sig;
    this.banners.set(this.list.filter((r) => this.bannered(r)));
  }

  private bannered(r: Region): boolean {
    return r.rank >= 15 && this.g.zoneOpen(r.id);
  }

  /** HP bars of Ancients that have been hit. */
  bars(cam: THREE.Camera): void {
    const g = this.g;
    const p = g.player.pos;
    for (const r of this.list) {
      const n = r.node;
      if (!n?.ancient || n.state !== 'alive' || n.hp >= n.maxHp || Math.hypot(n.x - p.x, n.z - p.z) > 22) continue;
      g.overlay.bar(this.tmp.set(n.x, isMineral(n.kind) ? 3.2 : 4.2, n.z), n.hp / n.maxHp, cam, 'elite', '🌟');
    }
  }

  /** Objective of last resort: the Ancient of the region you stand in. */
  hint(): { x: number; z: number; hint: string } | null {
    const n = this.here.node;
    if (!n?.ancient || n.state !== 'alive') return null;
    return { x: n.x, z: n.z, hint: `🌟 Fell the ${this.here.def.ancient}!` };
  }

  // ---- views

  private pct(r: Region): number {
    const base = rankXp(r.rank);
    return Math.max(0, Math.min(99, Math.floor(((this.xp(r) - base) / (r.nextXp - base)) * 100)));
  }

  /** Same object back while nothing changed. */
  hud(): HudRegion | null {
    if (!this.unlocked) return null;
    const r = this.here;
    const pct = this.pct(r);
    const ancient = !!r.node?.ancient;
    const sig = `${r.id}${r.rank}|${pct}${ancient}`;
    if (sig !== this.hudSig) {
      this.hudSig = sig;
      this.hudRow = { name: r.name, rank: r.rank, pct, ancient };
    }
    return this.hudRow;
  }

  /** An Ancient to fell, for the advisor. */
  awakeName(): { name: string; region: string; items: string } | null {
    const r = this.list.find((x) => x.node?.ancient && x.node.state === 'alive');
    if (!r) return null;
    const n = this.ancientItems(r.node!);
    return { name: r.def.ancient, region: r.name, items: `${n} ${itemName(nodeItem(r.node!.kind), n)}` };
  }

  summary(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of this.list) {
      if (!this.g.zoneOpen(r.id) && !r.rank) continue;
      const a = this.ancientState(r);
      out[r.name] = `rank ${r.rank}, ${Math.floor(this.xp(r) - rankXp(r.rank))}/${r.nextXp - rankXp(r.rank)} sweeps${a ? `, ${a.text}` : ''}`;
    }
    return out;
  }

  private ancientState(r: Region): RegionRow['ancient'] {
    if (r.rank < ANCIENT.rank) return null;
    const g = this.g;
    const name = r.def.ancient;
    if (r.node?.ancient) return { text: `${name} is awake!`, awake: true };
    const t = g.save.meta.ancientT[r.id] ?? 0;
    if (t > 0) {
      const secs = Math.ceil(t * g.relics.ancientCooldown());
      return { text: `${name} returns in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, awake: false };
    }
    if (g.zoneOpen(r.id) && g.power < this.wakePower(r)) return { text: `${name} wakes for ${this.wakePower(r)} Chop Power`, awake: false };
    return { text: g.zoneOpen(r.id) ? `${name} is stirring` : `${name} sleeps while the region is locked`, awake: false };
  }

  view(): RenownView {
    const s = this.g.save;
    const rows: RegionRow[] = [];
    let hidden = 0;
    for (const r of this.list) {
      const open = this.g.zoneOpen(r.id);
      const unlock = UNLOCKS.find((u) => u.id === ZONE_BY_ID[r.id].unlock);
      // no names of places you have never heard of
      if (!open && this.xp(r) <= 0 && unlock?.requires && !s.unlocks[unlock.requires]?.done) {
        hidden++;
        continue;
      }
      const base = rankXp(r.rank);
      const bonus = (priceBonus(r.rank) * 100) / (r.def.wood ? WOOD_REGIONS : 1);
      const now: string[] = [];
      if (bonus > 0) now.push(`${cap(r.def.goods.map((t) => itemName(t)).join(', '))} +${Math.round(bonus * 10) / 10}%`);
      if (regrowMul(r.rank) < 1) now.push(`regrow -${Math.round((1 - regrowMul(r.rank)) * 100)}%`);
      if (extraItems(r.rank, true)) now.push(extraItems(r.rank, false) ? '+1 item (helpers too)' : '+1 item');
      if (goldenMul(r.rank) > 1) now.push('golden x2');
      const nextRank = nextMilestone(r.rank);
      rows.push({
        id: r.id,
        icon: r.def.icon,
        name: r.name,
        open,
        rank: r.rank,
        have: Math.max(0, this.xp(r) - base),
        need: r.nextXp - base,
        now,
        nextRank,
        next: milestone(nextRank, r.def.ancient) ?? '',
        ancient: this.ancientState(r),
      });
    }
    return { rows, hidden };
  }

  debugRank(id: RegionId, rank: number): void {
    const r = this.by[id];
    this.g.save.meta.renown[id] = rankXp(rank);
    this.rankUp(r);
  }
}
