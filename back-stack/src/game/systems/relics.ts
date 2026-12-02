// Relics at work: chests earned and opened, what is worn, and the numbers the
// rest of the game reads. Everything is in the save before it is shown.
import * as THREE from 'three';
import { CARRY_TYPES, CHESTS, type CarryType } from '../config';
import { lifetime } from '../state';
import {
  BULK_AFTER, FULL_BONUS, PITY_EPIC, PITY_LEGENDARY, RELICS, RELIC_BY_ID, SETS, SLOT_AT,
  chestOdds, describe, levelCost, rollChest, trimWorn, wearSlots,
  type RelicDef, type RelicSet,
} from '../relics';
import { isMineral, quicken, type ResNode } from './nodes';
import { PICKUP_CAP } from './stack';
import type { Game } from '../Game';

export interface HudRelic {
  id: string;
  icon: string;
  name: string;
  rarity: number;
  /** 0 = not found yet. */
  level: number;
  worn: boolean;
  desc: string;
  /** What the next level does ('' at the top). */
  next: string;
  /** Dust for the next level (null at the top or when not owned). */
  cost: number | null;
}

export interface RelicsView {
  chests: Array<{ name: string; icon: string; color: string; n: number }>;
  total: number;
  dust: number;
  owned: number;
  all: number;
  slots: number;
  /** Relics needed for the next slots. */
  slotAt: number[];
  worn: HudRelic[];
  sets: Array<{ id: RelicSet; name: string; icon: string; bonus: string; have: number; done: boolean; relics: HudRelic[] }>;
  /** Percent per chest tier and rarity. */
  odds: ReadonlyArray<readonly number[]>;
  /** Chests until the guaranteed Epic / Legendary. */
  epicIn: number;
  legIn: number;
  /** Opened enough to unlock "Open all" and skipping the animation. */
  bulk: boolean;
  fast: boolean;
}

export interface HudReveal {
  /** New number per opening, so the animation restarts. */
  seq: number;
  tier: number;
  /** What to show: the one result, or every new relic of a bulk opening. */
  items: Array<{ relic: HudRelic; isNew: boolean; dust: number }>;
  opened: number;
  dust: number;
  /** Duplicates in a bulk opening. */
  dupes: number;
  /** Straight to the result. */
  skip: boolean;
}

/** Treasure Goblins per Wooden chest. */
const TREASURE_PER_CHEST = 6;
const ANVIL_GOODS = new Set<CarryType>(['gem', 'goldbar', 'rune']);

export class Relics {
  /** Values of the worn relics; 0 for everything else. Rebuilt on change. */
  private vals: Record<string, number> = {};
  private vals2: Record<string, number> = {};
  private setDone: Partial<Record<RelicSet, boolean>> = {};
  /** All of them found. */
  complete = false;
  /** Respawn time factors from relics and sets. */
  private treeRegrow = 1;
  private rockRegrow = 1;
  /** Global price factor. */
  priceMul = 1;
  private swings = 0;
  private mined = 0;
  private sales = 0;
  private phoenixAt = -1;
  private seq = 0;
  /** Falling Giant hits left for this swing. */
  private chains = 0;
  private chaining = false;
  private felled: ResNode[] = [];
  private tmp = new THREE.Vector3();

  constructor(private g: Game) {
    for (const d of RELICS) this.vals[d.id] = this.vals2[d.id] = 0;
    this.rebuild();
  }

  // ---- cached numbers

  private rebuild(): void {
    const m = this.g.save.meta;
    for (const d of RELICS) {
      const l = m.worn.includes(d.id) ? (m.relics[d.id] ?? 0) : 0;
      this.vals[d.id] = l ? d.vals[l - 1] : 0;
      this.vals2[d.id] = l ? (d.vals2?.[l - 1] ?? 0) : 0;
    }
    this.complete = true;
    for (const s of SETS) this.setDone[s.id] = true;
    for (const d of RELICS) {
      if (m.relics[d.id]) continue;
      this.complete = false;
      this.setDone[d.set] = false;
    }
    const seed = 1 - this.vals2.worldSeed / 100;
    this.treeRegrow = seed * (this.hasSet('forest') ? 0.92 : 1);
    this.rockRegrow = seed * (this.hasSet('mine') ? 0.92 : 1);
    this.priceMul = 1 + (this.hasSet('trade') ? 0.05 : 0) + (this.complete ? 0.1 : 0);
  }

  /** Value of a relic, 0 while it isn't worn. */
  v(id: string): number {
    return this.vals[id];
  }
  hasSet(id: RelicSet): boolean {
    return !!this.setDone[id];
  }

  /** A chest has been earned at least once: show the pad and the tab. */
  get unlocked(): boolean {
    const m = this.g.save.meta;
    if (m.dust > 0) return true;
    for (const c of m.chests) if (c > 0) return true;
    for (const id in m.relics) if (id) return true;
    return false;
  }

  /** After anything changed what is owned, worn or levelled. */
  refresh(): void {
    const g = this.g;
    this.rebuild();
    g.applyUpgrades();
    g.player.hp = Math.min(g.player.hp, g.maxHp);
    // a smaller back: the surplus drops at your feet (what the ground can't hold stays on the back)
    const c = g.player.carrier;
    let over = Math.min(c.count + c.incoming - c.capacity, c.count, PICKUP_CAP - g.pickups.list.length);
    for (; over > 0; over--) {
      const t = c.take(CARRY_TYPES, this.tmp);
      if (!t) break;
      g.pickups.spawn(t, this.tmp.x, Math.min(3, this.tmp.y), this.tmp.z, 1, 2);
    }
  }

  // ---- chests

  /** Put unopened chests on the pile. Persist before showing anything. */
  addChest(tier: number, n = 1): void {
    const c = this.g.save.meta.chests;
    c[tier] = Math.max(0, Math.min(9999, c[tier] + n));
  }

  /** A chest just earned: on the pile, saved, then shown. */
  grant(tier: number, n = 1): void {
    if (n <= 0) return;
    this.addChest(tier, n);
    this.g.persist();
    this.announce(tier, n);
  }

  /** Show chests that are already in the save. */
  announce(tier: number, n = 1): void {
    const g = this.g;
    const d = CHESTS[tier];
    g.toast(`${d.icon} ${n > 1 ? `${n} ${d.name} chests` : `${d.name} chest`} earned!`);
    g.crates.pop();
    g.sfx.combo(5);
    const p = g.player.pos;
    g.particles.burst(p.x, 1.6, p.z, { count: 20, color: [Number.parseInt(d.color.slice(1), 16), 0xffe27a, 0xffffff], speed: 4, up: 6, size: 0.13 });
    if (tier >= 2) g.react(3, 'chest');
  }

  /** King (and siege) chests, with the War Banner's extra. */
  warChests(): number {
    return Math.random() * 100 < this.vals.warBanner ? 2 : 1;
  }

  /** King wave cleared: its chest, once per season. Saved and announced by the caller. */
  kingChest(wave: number): { tier: number; n: number } | null {
    const s = this.g.save;
    if (wave <= s.chestWave) return null;
    s.chestWave = wave;
    const tier = wave % 25 === 0 ? 2 : wave % 10 === 0 ? 1 : 0;
    const n = this.warChests();
    this.addChest(tier, n);
    return { tier, n };
  }

  treasureCaught(): void {
    const m = this.g.save.meta;
    m.treasureN++;
    if (m.treasureN % TREASURE_PER_CHEST === 0) this.grant(0);
  }

  /** Open one chest of a tier: rolled, applied and saved, then revealed. */
  openChest(tier: number): boolean {
    const g = this.g;
    const m = g.save.meta;
    if (!(m.chests[tier] > 0)) {
      g.sfx.deny();
      return false;
    }
    m.chests[tier]--;
    const r = rollChest(m, tier, Math.random, g.atlas.legendary);
    g.save.stats.chests++;
    this.refresh();
    g.persist();
    this.show({ tier, items: [{ relic: this.hudRelic(RELIC_BY_ID[r.id]!), isNew: r.isNew, dust: r.dust }], opened: 1, dust: r.dust, dupes: r.isNew ? 0 : 1, skip: m.settings.fastOpen === 1 });
    return true;
  }

  /** Open every chest on the pile at once. */
  openAll(): boolean {
    const g = this.g;
    const m = g.save.meta;
    let opened = 0;
    let dust = 0;
    let dupes = 0;
    let top = 0;
    const fresh: string[] = [];
    for (let tier = 0; tier < m.chests.length; tier++) {
      while (m.chests[tier] > 0) {
        m.chests[tier]--;
        const r = rollChest(m, tier, Math.random, g.atlas.legendary);
        opened++;
        dust += r.dust;
        top = tier;
        if (r.isNew) fresh.push(r.id);
        else dupes++;
      }
    }
    if (!opened) {
      g.sfx.deny();
      return false;
    }
    g.save.stats.chests += opened;
    this.refresh();
    g.persist();
    const items = fresh.map((id) => ({ relic: this.hudRelic(RELIC_BY_ID[id]!), isNew: true, dust: 0 })).sort((a, b) => b.relic.rarity - a.relic.rarity);
    this.show({ tier: top, items, opened, dust, dupes, skip: true });
    return true;
  }

  private show(r: Omit<HudReveal, 'seq'>): void {
    this.g.hud.set({ reveal: { ...r, seq: ++this.seq } });
    this.g.hub.refresh(true);
  }

  closeReveal(): void {
    const g = this.g;
    const r = g.hud.state.reveal;
    if (!r) return;
    g.hud.set({ reveal: null });
    g.hub.refresh();
    // back in the world the find gets its moment
    let best = -1;
    for (const it of r.items) if (it.isNew) best = Math.max(best, it.relic.rarity);
    if (best === 4) g.react(4, 'relic4');
    else if (best >= 2) g.react(3, 'relic');
  }

  // ---- wearing & levelling

  /** Put a relic on (swapping `replace` out if given) or take it off. */
  wear(id: string, replace?: string): boolean {
    const g = this.g;
    const m = g.save.meta;
    if (!m.relics[id]) return false;
    let next: string[];
    if (m.worn.includes(id)) next = m.worn.filter((w) => w !== id);
    else if (replace && m.worn.includes(replace)) next = m.worn.map((w) => (w === replace ? id : w));
    else if (m.worn.length < this.slots()) next = [...m.worn, id];
    else {
      g.sfx.deny();
      return false;
    }
    m.worn = trimWorn(next, m.relics);
    this.refresh();
    g.persist();
    g.sfx.pop();
    g.hub.refresh();
    g.syncHud(true);
    return true;
  }

  slots(): number {
    return wearSlots(Object.keys(this.g.save.meta.relics).length);
  }

  level(id: string): boolean {
    const g = this.g;
    const m = g.save.meta;
    const d = RELIC_BY_ID[id];
    const l = m.relics[id] ?? 0;
    const cost = d && l ? levelCost(d, l) : null;
    if (!d || cost === null || m.dust < cost) {
      g.sfx.deny();
      return false;
    }
    m.dust -= cost;
    m.relics[id] = l + 1;
    this.refresh();
    g.persist();
    g.sfx.upgrade();
    g.feel.haptic('reveal');
    g.hub.refresh();
    g.syncHud(true);
    return true;
  }

  setFast(on: boolean): void {
    this.g.setSetting('fastOpen', on ? 1 : 0);
    this.g.hub.refresh();
  }

  // ---- views

  hudRelic(d: RelicDef): HudRelic {
    const m = this.g.save.meta;
    const level = m.relics[d.id] ?? 0;
    const cost = level ? levelCost(d, level) : null;
    return { id: d.id, icon: d.icon, name: d.name, rarity: d.rarity, level, worn: m.worn.includes(d.id), desc: describe(d, level), next: cost === null ? '' : describe(d, level + 1), cost };
  }

  view(): RelicsView {
    const s = this.g.save;
    const m = s.meta;
    const group = (id: RelicSet) => RELICS.filter((d) => d.set === id).map((d) => this.hudRelic(d));
    const set = (id: RelicSet, name: string, icon: string, bonus: string) => {
      const relics = group(id);
      const have = relics.filter((r) => r.level).length;
      return { id, name, icon, bonus, have, done: have === relics.length, relics };
    };
    const owned = Object.keys(m.relics).length;
    return {
      chests: CHESTS.map((c, i) => ({ ...c, n: m.chests[i] })),
      total: m.chests.reduce((a, b) => a + b, 0),
      dust: m.dust,
      owned,
      all: RELICS.length,
      slots: this.slots(),
      slotAt: SLOT_AT.filter((n) => owned < n),
      worn: m.worn.map((id) => this.hudRelic(RELIC_BY_ID[id]!)),
      sets: [...SETS.map((d) => set(d.id, d.name, d.icon, d.bonus)), { ...set('legend', 'Legendary', '👑', ''), bonus: `All ${RELICS.length} relics: ${FULL_BONUS}`, done: this.complete }],
      odds: CHESTS.map((_, i) => chestOdds(i, this.g.atlas.legendary)),
      epicIn: PITY_EPIC - m.pityEpic,
      legIn: PITY_LEGENDARY - m.pityLeg,
      bulk: lifetime(s, 'chests') >= BULK_AFTER,
      fast: m.settings.fastOpen === 1,
    };
  }

  // ---- effects read by the rest of the game

  /** Extra items from a node the player felled. */
  extraYield(n: ResNode): number {
    const chance = isMineral(n.kind) ? this.vals.veinFinder : this.vals.splitWedge;
    return chance > 0 && Math.random() * 100 < chance ? 1 : 0;
  }

  regrow(n: ResNode): number {
    return isMineral(n.kind) ? this.rockRegrow : this.treeRegrow;
  }

  /** Extra chance of a double craft. */
  double(): number {
    return this.vals.bellows / 100 + (this.hasSet('forge') ? 0.05 : 0);
  }

  capacity(): number {
    return this.vals.tongs + this.vals.bottomless;
  }

  maxHp(): number {
    return this.vals.ironRing + (this.hasSet('war') ? 10 : 0);
  }

  speed(): number {
    return 1 + this.vals.mossBoots / 100;
  }

  helpers(): number {
    return this.hasSet('wild') ? 1.1 : 1;
  }

  goods(t: CarryType): number {
    return ANVIL_GOODS.has(t) ? 1 + this.vals.anvilHeart / 100 : 1;
  }

  goldenOften(): number {
    return 1 + this.vals.lamp / 100;
  }

  goldenPay(): number {
    return this.vals.geode || 1;
  }

  traderPays(): number {
    return (this.vals.merchantSeal || 70) / 100;
  }

  critFoe(): number {
    return this.vals.emberCore || 3;
  }

  bane(): number {
    return 1 + this.vals.kingsbane / 100;
  }

  /** Fire rate of a tower at (x, z). */
  towerRate(x: number, z: number): number {
    const v = this.vals.whistle;
    if (!v) return 1;
    const p = this.g.player.pos;
    return (p.x - x) ** 2 + (p.z - z) ** 2 < 64 ? 1 + v / 100 : 1;
  }

  fox(): number {
    return 1 + this.vals.foxBell / 100;
  }

  treasureStay(): number {
    return this.vals.honeyTrap;
  }
  treasureDrop(): number {
    return 1 + this.vals2.honeyTrap / 100;
  }

  stars(): number {
    return 1 + this.vals.elderScale / 100;
  }

  /** Ancient node cooldown factor (Region Renown). */
  ancientCooldown(): number {
    return 1 - this.vals.worldSeed / 100;
  }

  /** Bonus factor on top of the price for this sale (the bell rings every 10th). */
  bellBonus(): number {
    if (!this.vals.bell) return 0;
    if (++this.sales < 10) return 0;
    this.sales = 0;
    return this.vals.bell - 1;
  }

  /** A player swing lands: true when the Echo Axe repeats it. */
  onSwing(): boolean {
    this.chains = this.vals.fallingGiant ? 1 : 0;
    this.felled.length = 0;
    if (!this.vals.echoAxe) return false;
    if (++this.swings < this.vals.echoAxe) return false;
    this.swings = 0;
    return true;
  }

  /** The player felled something. */
  onFelled(n: ResNode): void {
    const g = this.g;
    if (isMineral(n.kind)) {
      if (this.vals.seismicPick && ++this.mined >= this.vals.seismicPick) {
        this.mined = 0;
        quicken(n, 1);
        g.overlayText(this.tmp.set(n.x, 0, n.z), 'Rumble!', 'info', 1.8);
      }
      return;
    }
    if (!this.chaining && this.chains > 0) this.felled.push(n);
  }

  /** The strike is over: one felled tree may topple onto one that still stands. */
  afterStrike(): void {
    const g = this.g;
    let from: ResNode | null = null;
    let aim: ResNode | null = null;
    let bd = Infinity;
    for (const n of this.felled) {
      const o = this.neighbour(n);
      const d = o ? Math.hypot(o.x - n.x, o.z - n.z) : Infinity;
      if (d >= bd) continue;
      bd = d;
      from = n;
      aim = o;
    }
    this.felled.length = 0;
    if (!from || !aim) return;
    const n = from;
    const hit = aim;
    // one domino per swing, and a domino never starts another
    this.chains--;
    n.fallX = (hit.x - n.x) / (bd || 1);
    n.fallZ = (hit.z - n.z) / (bd || 1);
    const dmg = g.power * this.vals.fallingGiant;
    g.addTimer(0.42, () => {
      if (hit.state !== 'alive') return;
      this.chaining = true;
      g.hitNode(hit, dmg, this.tmp.set(n.x, 0, n.z), g.player);
      this.chaining = false;
      g.overlayText(this.tmp.set(hit.x, 0, hit.z), 'CRASH!', 'info', 2.4);
    });
  }

  /** Nearest standing tree within 4 m of another. */
  private neighbour(n: ResNode): ResNode | null {
    let best: ResNode | null = null;
    let bd = 16;
    for (const o of this.g.nodes.list) {
      if (o === n || o.state !== 'alive' || isMineral(o.kind)) continue;
      const d = (o.x - n.x) ** 2 + (o.z - n.z) ** 2;
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /** Knocked out: true when the Phoenix Feather catches you. */
  revive(): boolean {
    const g = this.g;
    if (!this.vals.phoenix || g.time < this.phoenixAt) return false;
    this.phoenixAt = g.time + this.vals.phoenix;
    const p = g.player;
    p.hp = g.maxHp / 2;
    p.invuln = 2;
    g.sfx.frenzy();
    g.overlayText(p.pos, 'PHOENIX!', 'big', 3);
    g.particles.burst(p.pos.x, 1, p.pos.z, { count: 60, color: [0xff6a00, 0xffc93c, 0xfff1a0, 0xffffff], speed: 6, up: 9, size: 0.17, life: 1.2, gravity: 4 });
    g.toast('🪶 The Phoenix Feather brought you back!');
    g.react(2, 'phoenix');
    return true;
  }
}
