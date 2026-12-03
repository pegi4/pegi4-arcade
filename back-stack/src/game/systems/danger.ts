// The camp at stake: the Camp Heart, buildings and towers with HP, repairs, dazed
// helpers, lost waves (with mercy) and what a well defended wave pays.
import * as THREE from 'three';
import { BOSS, type CarryType } from '../config';
import { BUILDINGS } from '../world/layout';
import { CAMP_HP, CHEST, DAZE, DOZE, DOZE_GRACE, FIRE, LONG_AWAY, OVERRUN, raidMercy } from '../danger';
import { Wounds } from '../fx/wounds';
import { clamp, damp } from '../util';
import { defenceAdvice } from './defence';
import { FACTORIES } from './factories';
import type { Pad } from './pads';
import type { Worker } from './workers';
import type { Game } from '../Game';

export interface Site {
  id: string;
  kind: 'heart' | 'building' | 'tower';
  name: string;
  x: number;
  z: number;
  /** Where its walls are (raiders stand outside). */
  r: number;
  /** Height of the fire and of its HP bar. */
  h: number;
  group: THREE.Object3D | null;
  slot: number;
  /** In the camp: part of what an overrun wrecks and Menders look after. */
  camp: boolean;
  frac: number;
  broken: boolean;
  lastHit: number;
  /** 0 = upright, 1 = leaning (broken). */
  lean: number;
  fx: number;
  /** Seconds it still burns, unless somebody puts it out. */
  burn: number;
  fireT: number;
}

export interface HudHeart {
  /** Percent left. */
  pct: number;
  hit: boolean;
  /** Broken or burning right now. */
  fix: Array<{ id: string; name: string; pct: number; down: boolean; hit: boolean; burn: boolean }>;
}

export interface HudOverrun {
  wave: number;
  gold: number;
  items: number;
  /** Percent weaker next time. */
  mercy: number;
  wait: boolean;
  /** What would help most. */
  tip: string | null;
}

/** A raid that was held. */
export interface HudResult {
  wave: number;
  /** 0 something got away, 1 clean, 2 nothing was even touched. */
  rank: 0 | 1 | 2;
  /** The Heart at its lowest, percent. */
  heart: number;
  chest: number;
  /** What the Heart did to the chest. */
  mul: number;
  dust: number;
  gold: number;
  items: number;
  broken: string[];
  note: string | null;
  tip: string | null;
}

/** Why the last defence pays more. */
export interface Defence {
  mul: number;
  flat: number;
  /** 0 nothing special, 1 a healthy Heart, 2 untouched. */
  rank: 0 | 1 | 2;
  /** The Heart at its lowest. */
  low: number;
}

const PAD_SITE: Record<string, string> = { sawIn: 'sawmill', market: 'market', masonIn: 'mason', jewelIn: 'jeweler', 'smelter:in': 'smelter', 'runeforge:in': 'runeforge' };
const FLAME = [0xff6a00, 0xffc93c, 0xff2a00];
const SMOKE = [0x5a5456, 0x787271, 0x464042];
/** Income is averaged over this many seconds. */
const INCOME_T = 240;

export class Danger {
  readonly sites: Site[] = [];
  private byId = new Map<string, Site>();
  readonly heart: Site;
  private wounds: Wounds;
  private syncT = 0;
  private hudSig = '';
  private hudRow: HudHeart | null = null;
  private tmp = new THREE.Vector3();
  /** The Heart fell: settled outside the enemy loop. */
  private fallen = false;
  /** Lowest the Heart was, and whether anything broke, this wave. */
  private lowest = 1;
  private broke = false;
  private earned0 = 0;
  /** Gold on its way that is no income (wave chests, loot coming back). */
  private windfall = 0;
  private incomeT = 0;
  private warnT = 0;
  /** The Heart at its lowest in the last raid. */
  lastLow = 1;
  private lastInput = 0;
  private beganAt = 0;
  private dozeT = 0;
  /** Seconds the screen still burns after an overrun. */
  private burnT = 0;

  constructor(private g: Game) {
    const F = BUILDINGS.campfire;
    this.heart = this.add({ id: 'heart', kind: 'heart', name: 'Camp Heart', x: F.x, z: F.z, r: 1.05, h: 2.9, group: null, camp: true });
    const B = BUILDINGS;
    this.add({ id: 'sawmill', kind: 'building', name: 'Sawmill', x: B.sawmill.x, z: B.sawmill.z, r: 2.3, h: 3, group: g.world.sawmill.group, camp: true });
    this.add({ id: 'market', kind: 'building', name: 'Market', x: B.market.x, z: B.market.z, r: 2.2, h: 3, group: g.world.market, camp: true });
    this.wounds = new Wounds(g.scene);
    this.earned0 = g.save.stats.earned;
    const s = g.save;
    // a raid was left: it goes on, unless that was long ago
    if (s.danger.raid) {
      if (Date.now() - s.lastSeen > LONG_AWAY * 1000) {
        s.danger.raid = false;
        this.heart.frac = Math.max(0.25, this.heart.frac);
      } else g.addTimer(1.5, () => g.toast('⚔️ The raiders come back: the Camp Heart is as you left it'));
    }
    if (s.danger.income < 0) s.danger.income = Math.max(0, s.stats.earned - s.stats.offlineEarned) / (150 + s.wave * 150);
  }

  private add(d: Pick<Site, 'id' | 'kind' | 'name' | 'x' | 'z' | 'r' | 'h' | 'group' | 'camp'>, slot = -1): Site {
    const sv = this.g.save.danger;
    const frac = sv.hp[d.id] ?? 1;
    const site: Site = { ...d, slot, frac, broken: !!sv.down[d.id] || (frac <= 0 && d.kind !== 'heart'), lastHit: -99, lean: 0, fx: Math.random(), burn: 0, fireT: 0 };
    this.sites.push(site);
    this.byId.set(site.id, site);
    return site;
  }

  /** Buildings and towers that were built since. */
  private sync(): void {
    const { g } = this;
    const B = BUILDINGS;
    if (g.world.mason && !this.byId.has('mason')) this.add({ id: 'mason', kind: 'building', name: 'Stonemason', x: B.mason.x, z: B.mason.z, r: 2.4, h: 3, group: g.world.mason.group, camp: false });
    if (g.world.jeweler && !this.byId.has('jeweler')) this.add({ id: 'jeweler', kind: 'building', name: 'Jeweler', x: B.jeweler.x, z: B.jeweler.z, r: 2.4, h: 3, group: g.world.jeweler.group, camp: false });
    for (const f of FACTORIES) {
      const b = g.factories.built.get(f.id);
      if (b && !this.byId.has(f.id)) this.add({ id: f.id, kind: 'building', name: f.label, x: f.b.x, z: f.b.z, r: 2.6, h: 3.4, group: b.mesh.group, camp: false });
    }
    for (const t of g.combat.towers) {
      const id = `tower${t.slot}`;
      if (!this.byId.has(id)) this.add({ id, kind: 'tower', name: t.kind === 'arrow' ? 'Arrow Tower' : 'Catapult', x: t.x, z: t.z, r: 1.15, h: t.kind === 'arrow' ? 5 : 2.6, group: t.group, camp: true }, t.slot);
    }
  }

  get(id: string): Site | undefined {
    return this.byId.get(id);
  }

  /** A building that does not work. */
  isBroken(id: string): boolean {
    return this.byId.get(id)?.broken ?? false;
  }

  towerBroken(slot: number): boolean {
    for (const s of this.sites) if (s.slot === slot) return s.broken;
    return false;
  }

  maxHp(s: Site): number {
    const u = this.g.save.upgrades;
    if (s.kind === 'heart') return CAMP_HP.heart;
    return s.kind === 'tower' ? CAMP_HP.tower + u.towers * CAMP_HP.towerPerLevel : CAMP_HP.building + u.walls * CAMP_HP.buildingPerWall;
  }

  // ---- strength of the next wave

  /** Factor for the raiders of the running try. */
  get mercy(): number {
    return raidMercy(this.g.save.danger.losses);
  }

  get income(): number {
    return Math.max(0, this.g.save.danger.income);
  }

  // ---- damage

  private set(s: Site, frac: number): void {
    s.frac = clamp(frac, 0, 1);
    const sv = this.g.save.danger;
    if (s.frac >= 1) delete sv.hp[s.id];
    else sv.hp[s.id] = s.frac;
  }

  hurt(s: Site, dmg: number, fromX: number, fromZ: number): void {
    const g = this.g;
    if (s.broken || this.fallen || (s.kind === 'heart' && s.frac <= 0)) return;
    this.set(s, s.frac - dmg / this.maxHp(s));
    s.lastHit = g.time;
    const near = (s.x - g.player.pos.x) ** 2 + (s.z - g.player.pos.z) ** 2 < 18 * 18;
    const l = Math.hypot(fromX - s.x, fromZ - s.z) || 1;
    const px = s.x + ((fromX - s.x) / l) * s.r;
    const pz = s.z + ((fromZ - s.z) / l) * s.r;
    if (s.kind === 'heart') {
      this.lowest = Math.min(this.lowest, s.frac);
      g.particles.burst(s.x, 1.9, s.z, { count: 5, color: [0xff4a6a, 0xffb0c0, 0xffffff], speed: 3, up: 3, size: 0.1, life: 0.5 });
      this.wounds.beat();
      if (near) g.sfx.mine();
      if (this.warnT <= 0) {
        this.warnT = 14;
        g.sfx.alarm();
        g.feel.haptic('alarm');
        g.toast(s.frac < 0.4 ? `❤️ The Camp Heart is failing: ${Math.ceil(s.frac * 100)}%!` : '❤️ They attack the Camp Heart! Defend the campfire!');
      }
      if (s.frac <= 0) this.fallen = true;
      return;
    }
    if (near) g.sfx.chop();
    g.particles.burst(px, 1.1, pz, { count: 5, color: [0xc58a4e, 0xf0c98e, 0x8a5a2e], speed: 3, up: 3, size: 0.1, life: 0.5 });
    if (s.frac <= 0) this.breakDown(s);
  }

  private breakDown(s: Site): void {
    const g = this.g;
    s.broken = true;
    s.burn = 0;
    s.frac = 0;
    g.save.danger.hp[s.id] = 0;
    g.save.danger.down[s.id] = true;
    this.broke = true;
    g.sfx.fell();
    g.sfx.boom();
    if ((s.x - g.player.pos.x) ** 2 + (s.z - g.player.pos.z) ** 2 < 22 * 22) g.shake(0.45);
    g.feel.haptic('alarm');
    g.particles.burst(s.x, 1.4, s.z, { count: 34, color: [...FLAME, 0x8a5a2e, 0x4a4040], speed: 6, up: 6, size: 0.18, life: 0.9 });
    g.toast(s.kind === 'tower' ? `🔥 ${s.name} broken! Repair it at its Ammo pad` : `🔥 ${s.name} broken! Bring planks, logs or bricks`);
  }

  /** A Torcher's fire caught. */
  ignite(s: Site): void {
    if (s.broken || s.burn > 0) return;
    s.burn = FIRE.secs;
    s.fireT = 0;
    this.g.sfx.fire();
    this.g.toast(`🔥 The ${s.name} is on fire! Walk up to it to put it out`);
  }

  private burning(s: Site, dt: number, calm: boolean): void {
    const g = this.g;
    s.burn -= calm ? dt * 4 : dt;
    const p = g.player;
    const by = p.dead <= 0 && (s.x - p.pos.x) ** 2 + (s.z - p.pos.z) ** 2 < (s.r + FIRE.reach) ** 2;
    let out = by;
    if (!by) for (const w of g.workers.list) if (w.kind === 'mender' && w.dazed <= 0 && w.site === s && (s.x - w.pos.x) ** 2 + (s.z - w.pos.z) ** 2 < (s.r + 2) ** 2) out = true;
    if (out) {
      s.burn -= dt * FIRE.douse;
      if (Math.random() < dt * 30) g.particles.burst(s.x + (Math.random() - 0.5) * s.r * 2, s.h * 0.7, s.z + (Math.random() - 0.5) * s.r * 2, { count: 2, color: [0x6ec6ff, 0xffffff], speed: 1.5, up: 2, size: 0.12, life: 0.5 });
      if (s.burn <= 0) {
        g.sfx.hiss();
        if (by) g.overlayText(this.tmp.set(s.x, 0, s.z), '💧 Put out!', 'info', 3);
        g.particles.burst(s.x, s.h * 0.5, s.z, { count: 22, color: [0xffffff, 0xdfe6ee, 0x6ec6ff], speed: 3, up: 5, size: 0.2, life: 1, gravity: -1 });
      }
    }
    s.burn = Math.max(0, s.burn);
    if (s.burn <= 0 || calm) return;
    s.fireT -= dt;
    if (s.fireT > 0) return;
    s.fireT = 0.5;
    this.set(s, s.frac - FIRE.dps * 0.5);
    s.lastHit = g.time;
    if (s.frac <= 0) this.breakDown(s);
  }

  /** Repair a share of the maximum; a broken one works again once it is half whole. */
  mend(s: Site, share: number): void {
    const g = this.g;
    if (s.frac >= 1 && !s.broken) return;
    this.set(s, s.frac + share);
    if (!s.broken || s.frac < CAMP_HP.back) return;
    s.broken = false;
    delete g.save.danger.down[s.id];
    g.particles.burst(s.x, 1.6, s.z, { count: 26, color: [0xffe14a, 0xffffff, 0x9dff8a], speed: 5, up: 6, size: 0.14, life: 0.9 });
    g.sfx.unlock2();
    g.toast(`🔨 ${s.name} works again!`);
  }

  /** Something in camp for a Mender (walls come from walls.ts). */
  *hurtSites(): Generator<Site> {
    for (const s of this.sites) if (s.camp && s.kind !== 'heart' && (s.broken || s.frac < 0.97)) yield s;
  }

  // ---- repair pads: the pads of a broken building take repair goods

  siteOf(pad: Pad): Site | null {
    if (!this.anyBroken) return null;
    const id = pad.kind === 'ammo' ? `tower${pad.id.slice(4)}` : PAD_SITE[pad.id];
    const s = id ? this.byId.get(id) : undefined;
    return s?.broken ? s : null;
  }

  /** Broken things right now. */
  private get anyBroken(): boolean {
    for (const s of this.sites) if (s.broken) return true;
    return false;
  }

  /** What is broken, for the advisor. */
  brokenNames(): string[] {
    return this.sites.filter((s) => s.broken).map((s) => s.name);
  }

  /** One item into a broken building. */
  repairWith(s: Site, pad: Pad): boolean {
    const g = this.g;
    const c = g.player.carrier;
    const from = this.tmp;
    const t = c.take(['plank'], from) ?? c.take(['log'], from) ?? c.take(['brick'], from);
    if (!t) return false;
    // counted at once, so nothing is lost on the way
    const share = CAMP_HP.item[t] ?? 0.02;
    const dest = new THREE.Vector3(s.x, 1.2, s.z);
    g.flyers.launch(t, from.clone(), () => dest, () => {
      g.sfx.drop();
      pad.punch = 1;
    }, 0.4, 1.6);
    this.mend(s, share);
    return true;
  }

  /** Label of a pad whose building is broken. */
  relabel(pad: Pad): boolean {
    const s = this.siteOf(pad);
    if (!s) return false;
    pad.progress = s.frac / CAMP_HP.back;
    pad.setLabel('Repair', [{ icon: 'wall', text: `${Math.floor((s.frac / CAMP_HP.back) * 100)}%` }], undefined, ['plank', 'log', 'brick']);
    return true;
  }

  /** Nearest broken thing the player can repair with what is carried. */
  repairHint(reach = 30): { x: number; z: number; hint: string } | null {
    const g = this.g;
    const c = g.player.carrier;
    if (c.countOf('plank') + c.countOf('log') + c.countOf('brick') === 0) return null;
    let best: Pad | null = null;
    let site: Site | null = null;
    let bd = reach;
    for (const p of g.pads) {
      if (!p.visible) continue;
      const s = this.siteOf(p);
      if (!s) continue;
      const d = Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z);
      if (d >= bd) continue;
      bd = d;
      best = p;
      site = s;
    }
    return best && site ? { x: best.x, z: best.z, hint: `🔨 Repair the ${site.name}` } : null;
  }

  /** Something burns. */
  fireHint(): { x: number; z: number; hint: string } | null {
    if (!this.raidOn) return null;
    const p = this.g.player.pos;
    let best: Site | null = null;
    let bd = Infinity;
    for (const s of this.sites) {
      if (s.burn <= 0) continue;
      const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
      if (d >= bd) continue;
      bd = d;
      best = s;
    }
    return best ? { x: best.x, z: best.z, hint: `🔥 Put out the ${best.name}: walk up to it` } : null;
  }

  /** The Heart is being hit. */
  heartHint(): { x: number; z: number; hint: string } | null {
    if (!this.raidOn || this.g.time - this.heart.lastHit > 3) return null;
    return { x: this.heart.x, z: this.heart.z, hint: '❤️ Defend the Camp Heart!' };
  }

  /** In a raid: what is being smashed, what can be rebuilt on the spot, else the raiders. */
  raidHint(): { x: number; z: number; hint: string } | null {
    const g = this.g;
    const p = g.player.pos;
    let x = 0;
    let z = 0;
    let name = '';
    let bd = Infinity;
    for (const s of this.sites) {
      if (s.broken || s.kind === 'heart' || g.time - s.lastHit > 3) continue;
      const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
      if (d < bd) [bd, x, z, name] = [d, s.x, s.z, s.name];
    }
    if (name) return { x, z, hint: `⚔️ They smash the ${name}!` };
    // a broken wall or tower close by, with the goods on the back and nobody in the way
    if (!g.combat.nearest(p.x, p.z, 8)) {
      const fix = this.repairHint(12);
      if (fix) return fix;
      const wall = g.wallHint(true);
      if (wall && Math.hypot(wall.x - p.x, wall.z - p.z) < 14) return wall;
    }
    for (const w of g.walls.list) {
      if (w.down || g.time - w.lastHit > 3) continue;
      const d = (w.hitX - p.x) ** 2 + (w.hitZ - p.z) ** 2;
      if (d < bd) [bd, x, z, name] = [d, w.hitX, w.hitZ, g.wallLabel(w.def.id)];
    }
    if (name) return { x, z, hint: `🛡️ They attack the ${name}!` };
    const e = g.combat.nearest(p.x, p.z, 60);
    return e ? { x: e.pos.x, z: e.pos.z, hint: e.loot.length || e.stolen > 0 ? '💰 Stop the thief!' : '⚔️ Fight the raiders!' } : null;
  }

  // ---- helpers

  /** A raider hit a helper. Guards take a few blows. */
  strike(w: Worker, blows: number): void {
    const g = this.g;
    if (w.dazed > 0 || g.time < w.safeUntil) return;
    if (w.kind === 'guard') {
      w.blows += blows;
      w.pose.squash = 1;
      if (w.blows < DAZE.guardHits) {
        g.particles.burst(w.pos.x, 1, w.pos.z, { count: 4, color: [0xffffff, 0xb9c3cf], speed: 3, up: 2, size: 0.08, life: 0.3 });
        return;
      }
    }
    w.blows = 0;
    w.dazed = DAZE.secs;
    w.swingT = -1;
    g.sfx.hurt();
    g.overlayText(w.pos, '💫 Dazed!', 'bad', 2.2);
    g.particles.burst(w.pos.x, 1.4, w.pos.z, { count: 12, color: [0xffe14a, 0xffffff], speed: 3, up: 3, size: 0.1, life: 0.6 });
  }

  // ---- waves

  /** A raid (no siege) is on. */
  get raidOn(): boolean {
    return this.g.combat.waveActive && !this.g.siege.active;
  }

  beginWave(): void {
    this.sync();
    this.lowest = this.heart.frac;
    this.broke = false;
    this.fallen = false;
    this.warnT = 0;
    this.beganAt = this.g.time;
    this.g.save.danger.raid = true;
  }

  /** A wave was held: the Heart decides what it pays on top. */
  settle(clean: boolean): Defence {
    const s = this.g.save.danger;
    s.raid = false;
    s.losses = 0;
    s.wait = false;
    this.lastLow = this.lowest;
    const perfect = clean && !this.broke && this.lowest >= 0.999;
    const good = this.lowest >= CHEST.goodAt;
    const mul = perfect ? CHEST.perfect : good ? CHEST.good : 1;
    return { mul, flat: this.income * CHEST.secs, rank: perfect ? 2 : good ? 1 : 0, low: this.lowest };
  }

  /** Gold that is no income (it comes back later as pickups). */
  addWindfall(n: number): void {
    this.windfall += n;
  }

  /** A raid is on and nobody holds the phone. */
  get dozing(): boolean {
    return this.raidOn && this.drowsy <= 0;
  }

  /** Seconds until the hero dozes off (a raid never begins that way). */
  private get drowsy(): number {
    return Math.max(this.lastInput + DOZE, this.beganAt + DOZE_GRACE) - this.g.time;
  }

  /** Somebody holds the phone: any touch or key. */
  awake(): void {
    this.lastInput = this.g.time;
  }

  /** Somebody moves, or calls a wave. */
  touched(): void {
    this.awake();
    const s = this.g.save;
    if (!s.danger.wait) return;
    s.danger.wait = false;
    s.waveTimer = Math.max(s.waveTimer, 15);
  }

  /** The Heart went out. */
  private overrun(): void {
    const g = this.g;
    const s = g.save;
    const d = s.danger;
    const n = s.wave + 1;
    this.fallen = false;
    // what they take: bounded by what the season makes in a few minutes, with
    // whatever they carry or got away with before
    const inc = this.income;
    const got = g.combat.got;
    g.combat.giveBack();
    let worth = s.coinPile;
    for (const t of s.marketStock) worth += g.priceOf(t);
    worth += s.sawOut * g.priceOf('plank') + s.sawIn * g.priceOf('log');
    const most = Math.min(worth * OVERRUN.piles, Math.max(20, inc * OVERRUN.pileSecs));
    const left = Math.max(0, most - got.worth);
    const purse = Math.floor(Math.max(0, Math.min(s.gold * OVERRUN.purse, Math.max(20, inc * OVERRUN.purseSecs)) - Math.max(0, got.worth - most)));
    s.gold = Math.max(0, s.gold - purse);
    const f = worth > 0 ? left / worth : 0;
    const coins = Math.floor(s.coinPile * f);
    s.coinPile -= coins;
    let items = 0;
    const cut = (have: number): number => {
      const k = Math.floor(have * f);
      items += k;
      return have - k;
    };
    const stock = cut(s.marketStock.length);
    // a bit of everything, not only the newest
    if (stock < s.marketStock.length) {
      const keep: CarryType[] = [];
      for (let i = 0; i < stock; i++) keep.push(s.marketStock[Math.floor((i * s.marketStock.length) / stock)]);
      s.marketStock.splice(0, s.marketStock.length, ...keep);
    }
    s.sawOut = cut(s.sawOut);
    s.sawIn = cut(s.sawIn);
    for (const st of this.sites) {
      if (!st.camp || st.kind === 'heart') continue;
      st.lastHit = g.time;
      if (!st.broken) this.set(st, Math.min(st.frac, OVERRUN.left));
    }
    d.raid = false;
    d.losses++;
    d.lost++;
    d.wait = g.time - this.lastInput > OVERRUN.idle;
    g.combat.raidLost();
    s.rush = Math.floor(s.rush / 2);
    s.waveTimer = Math.max(g.waveInterval, 60);
    this.set(this.heart, 0.35);
    g.persist();
    // the moment itself
    const H = this.heart;
    g.sfx.boom();
    g.sfx.horn();
    g.sfx.alarm();
    g.shake(1);
    g.feel.slow();
    g.feel.haptic('boss');
    this.wounds.shatter();
    this.burnT = 5;
    g.particles.burst(H.x, 1.8, H.z, { count: 70, color: [0xff2a4a, 0xff8aa0, 0xffffff, ...FLAME], speed: 8, up: 9, size: 0.2, life: 1.4, gravity: 8 });
    const mercy = Math.round((1 - raidMercy(d.losses)) * 100);
    this.lastLow = 0;
    const card: HudOverrun = { wave: n, gold: purse + coins + Math.round(got.gold), items: items + got.items, mercy, wait: d.wait, tip: defenceAdvice(g)?.text ?? null };
    g.hud.set({ overrun: card, result: null, intro: null });
    g.addTimer(6, () => {
      if (g.hud.state.overrun === card) g.hud.set({ overrun: null });
    });
    if (n % BOSS.every === 0) g.addTimer(1.2, () => g.toast('👑 The Goblin King will be back'));
  }

  // ---- per frame

  update(dt: number): void {
    const g = this.g;
    if (this.fallen) {
      if (this.raidOn) this.overrun();
      else {
        this.fallen = false;
        this.set(this.heart, 0.35);
      }
    }
    this.syncT -= dt;
    if (this.syncT <= 0) {
      this.syncT = 1;
      this.sync();
    }
    this.warnT -= dt;
    this.dozeT -= dt;
    if (this.dozeT <= 0 && this.raidOn && this.drowsy < 8 && g.player.dead <= 0) {
      this.dozeT = 3;
      g.overlayText(g.player.pos, this.dozing ? '💤 Tap to fight' : '🥱 Tap to stay awake', 'info', 2.6);
    }
    this.trackIncome(dt);
    const calm = !this.raidOn;
    const pp = g.player.pos;
    for (const s of this.sites) {
      if (calm && s.frac < 1) {
        // a raid that was left comes back first
        if (s.kind === 'heart') {
          if (!g.save.danger.raid) this.set(s, s.frac + dt / CAMP_HP.healHeart);
        }
        else this.mend(s, dt / (s.broken ? CAMP_HP.healBroken : CAMP_HP.healHurt));
      }
      if (s.burn > 0) this.burning(s, dt, calm);
      this.look(s, dt, (s.x - pp.x) ** 2 + (s.z - pp.z) ** 2 < 28 * 28);
    }
    if (this.burnT > 0) {
      this.burnT -= dt;
      const s = this.sites[Math.floor(Math.random() * this.sites.length)];
      if (s.camp && Math.random() < dt * 30) g.particles.burst(s.x + (Math.random() - 0.5) * 3, 1 + Math.random(), s.z + (Math.random() - 0.5) * 3, { count: 5, color: [...FLAME, 0x4a4040], speed: 1.5, up: 4, size: 0.2, life: 0.9, gravity: -2, drag: 1.5 });
    }
    this.wounds.update(dt, g, this.heart.frac, this.raidOn);
  }

  /** Smoke, fire and a lean. */
  private look(s: Site, dt: number, near: boolean): void {
    const g = this.g;
    if (s.group) {
      const want = s.broken ? 1 : 0;
      if (s.lean !== want) {
        s.lean += (want - s.lean) * damp(5, dt);
        if (Math.abs(s.lean - want) < 0.01) s.lean = want;
        s.group.rotation.z = s.lean * 0.09;
        s.group.position.y = -s.lean * 0.22;
      }
    }
    if (!near || s.kind === 'heart' || (!s.broken && s.frac > 0.6 && s.burn <= 0)) return;
    s.fx -= dt;
    if (s.fx > 0) return;
    const bad = s.burn > 0 ? 1.8 : s.broken ? 1 : s.frac < 0.3 ? 0.6 : 0.25;
    s.fx = 0.11 / bad;
    const x = s.x + (Math.random() - 0.5) * s.r * 1.4;
    const z = s.z + (Math.random() - 0.5) * s.r * 1.4;
    const y = s.h * (0.35 + Math.random() * 0.35);
    g.particles.burst(x, y, z, { count: 1, color: SMOKE, speed: 0.5, up: 2.6, size: 0.27, life: 1.5, gravity: -1.2, drag: 0.6 });
    if (s.broken || s.frac < 0.3 || s.burn > 0) g.particles.burst(x, y * 0.8, z, { count: s.burn > 0 ? 3 : 1, color: FLAME, speed: 0.6, up: 2.4, size: s.burn > 0 ? 0.3 : 0.22, life: 0.6, gravity: -1.5, drag: 1 });
  }

  private trackIncome(dt: number): void {
    this.incomeT += dt;
    if (this.incomeT < 2) return;
    const s = this.g.save;
    let got = Math.max(0, s.stats.earned - this.earned0);
    this.earned0 = s.stats.earned;
    const free = Math.min(this.windfall, got);
    this.windfall -= free;
    got -= free;
    const k = damp(1 / INCOME_T, this.incomeT);
    // one lucky sale or prize is no income either
    const rate = Math.min(got / this.incomeT, Math.max(5, this.income * 6));
    s.danger.income += (rate - s.danger.income) * k;
    this.incomeT = 0;
  }

  /** HP bars over what is being hit. */
  bars(cam: THREE.Camera): void {
    const g = this.g;
    const raid = this.raidOn;
    const H = this.heart;
    if (raid || H.frac < 0.999) g.overlay.bar(this.tmp.set(H.x, H.h, H.z), H.frac, cam, 'heart', '❤️');
    for (const s of this.sites) {
      if (s.kind === 'heart' || (s.frac >= 0.999 && !s.broken)) continue;
      if (!s.broken && g.time - s.lastHit > 6) continue;
      g.overlay.bar(this.tmp.set(s.x, s.h, s.z), s.broken ? s.frac / CAMP_HP.back : s.frac, cam, s.broken || s.burn > 0 ? 'broken' : 'hp', s.broken ? '🔨' : s.burn > 0 ? '🔥' : '');
    }
  }

  /** Same object back while nothing changed. */
  hud(): HudHeart | null {
    const raid = this.raidOn;
    const H = this.heart;
    const t = this.g.time;
    const pct = Math.ceil(H.frac * 100);
    let sig = `${pct}${t - H.lastHit < 1.2 ? 'h' : ''}`;
    let n = 0;
    for (const s of this.sites) if (s.kind !== 'heart' && (s.broken || (raid && t - s.lastHit < 3))) {
      sig += `|${s.id}${Math.ceil(s.frac * 20)}${s.broken ? 'd' : ''}${s.burn > 0 ? 'f' : ''}${t - s.lastHit < 1.2 ? 'h' : ''}`;
      n++;
    }
    if (!raid && pct >= 100 && !n) sig = '';
    if (sig === this.hudSig) return this.hudRow;
    this.hudSig = sig;
    if (!sig) return (this.hudRow = null);
    const fix = this.sites
      .filter((s) => s.kind !== 'heart' && (s.broken || (raid && t - s.lastHit < 3)))
      .map((s) => ({ id: s.id, name: SHORT[s.id] ?? s.name, pct: Math.ceil((s.broken ? s.frac / CAMP_HP.back : s.frac) * 100), down: s.broken, hit: t - s.lastHit < 1.2, burn: s.burn > 0 }));
    return (this.hudRow = { pct, hit: t - H.lastHit < 1.2, fix });
  }

  /** Test hook, read by the danger harness. */
  debug() {
    const t = this.g.time;
    this.sync();
    return {
      heart: { hp: this.heart.frac * this.maxHp(this.heart), max: this.maxHp(this.heart) },
      buildings: this.sites.filter((s) => s.kind === 'building').map((s) => ({ id: s.id, hp: s.frac * this.maxHp(s), max: this.maxHp(s), broken: s.broken })),
      towers: this.sites.filter((s) => s.kind === 'tower').map((s) => ({ slot: s.slot, hp: s.frac * this.maxHp(s), max: this.maxHp(s), broken: s.broken })),
      lost: this.g.save.danger.lost,
      threats: this.g.combat.threats(),
      alerts: this.sites.filter((s) => t - s.lastHit < 3).map((s) => ({ x: s.x, z: s.z })),
    };
  }

  /** Test hook: damage something by a share of its maximum. */
  debugHurt(id: string, share: number): void {
    this.sync();
    const s = this.byId.get(id);
    if (s) this.hurt(s, share * this.maxHp(s), s.x, s.z + 3);
  }
}

const SHORT: Record<string, string> = { sawmill: 'Saw', market: 'Market', mason: 'Mason', jeweler: 'Jewel', smelter: 'Smelt', runeforge: 'Rune', tower0: 'N Tower', tower1: 'E Tower', tower2: 'W Cata', tower3: 'S Cata' };
