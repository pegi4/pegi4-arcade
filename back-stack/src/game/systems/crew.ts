// Camp hands: Suppliers, Menders, Bankers, Guards, Gardeners and Spire Porters.
// Each one plans an errand, walks there and works; an errand that takes too long
// is planned anew, so nobody stays stuck. Nothing here can end or hold up a wave.
import * as THREE from 'three';
import { CARRY_TYPES, HIRE_KIND, TOWER, UPGRADE_MAX, HIRE_ORDER, WORKER, itemName, upgradeCost, type CarryType, type HireId, type UpgradeId, type WorkerKind } from '../config';
import { CAMP, CAMP_KINDS, HELPERS, isCamp, type CampKind } from '../crew';
import { BUILDINGS, inRect, ZONE_BY_ID } from '../world/layout';
import { CAMP_HP } from '../danger';
import { angleLerp, damp, fmt } from '../util';
import { VOW } from '../vows';
import { FACTORIES, FACTORY_BY_ID, type FactoryId } from './factories';
import { COIN_PILE, JEWEL_OUT_PILE, MASON_IN_PILE, MASON_OUT_PILE, SAW_IN_PILE, SAW_OUT_PILE } from './economy';
import { catchSpot } from './fishers';
import { isMineral, respawnOf, type ResNode } from './nodes';
import type { Carrier } from './stack';
import type { Site } from './danger';
import type { Wall } from './walls';
import type { Worker, Workers } from './workers';
import type { Game } from '../Game';

export type Step = 'rest' | 'load' | 'ammo' | 'putBack' | 'mend' | 'collect' | 'bank' | 'fight' | 'tend' | 'spire';

/** An errand that takes longer than this (seconds) is planned anew. */
const ERRAND = 30;
/** Goods a Supplier can bring. */
const AMMO: readonly CarryType[] = ['log', 'stone'];
/** Beside the hut, where the gold goes. */
const BANK = { x: 4.1, z: 5.2 };

/** Finished goods a Porter can fetch. */
interface Source {
  x: number;
  z: number;
  where: string;
  left: () => number;
  take: (c: Carrier) => void;
}

export interface HudHelper {
  kind: WorkerKind;
  icon: string;
  name: string;
  job: string;
  n: number;
  max: number;
  /** What they are up to, or why they are not. */
  status: string;
  idle: boolean;
  /** Hires the next one (null: not from this row, or all hired). */
  hire: { id: UpgradeId; cost: number; afford: boolean } | null;
  locked: string | null;
  /** Can be sent to rest: working (true) or resting (false). */
  on: boolean | null;
}

export interface CrewView {
  total: number;
  max: number;
  working: number;
  gold: number;
  /** Thin Crew: how many there may be. */
  limit: number | null;
  training: { level: number; max: number; cost: number; afford: boolean; desc: string; next: string };
  rows: HudHelper[];
}

const HIRE_IDS = Object.keys(HIRE_KIND) as HireId[];

export class Crew {
  private tmp = new THREE.Vector3();
  private resting = new Set<CampKind>();
  private gardeners: Worker[] = [];
  private sources: Partial<Record<CarryType, Source>>;

  constructor(private g: Game, private ws: Workers) {
    for (const k of g.save.meta.resting) this.resting.add(k);
    const s = g.save;
    const fac = (id: FactoryId): Source => {
      const f = FACTORY_BY_ID[id];
      return { x: f.outPad.x, z: f.outPad.z + 1.4, where: f.label, left: () => (g.factories.built.has(id) ? g.factories.slot(id).out - g.ascension.keep(f.output, g.factories.caps(f).out) : 0), take: (c) => void g.factories.take(id, c) };
    };
    this.sources = {
      plank: { x: SAW_OUT_PILE.x + 0.4, z: SAW_OUT_PILE.z + 1.3, where: 'Sawmill', left: () => s.sawOut - g.ascension.keep('plank', g.caps.sawOut), take: (c) => g.takePlankFromSaw(c) },
      brick: { x: MASON_OUT_PILE.x - 0.3, z: MASON_OUT_PILE.z + 1.9, where: 'Stonemason', left: () => (g.world.mason ? s.masonOut - g.ascension.keep('brick', g.caps.masonOut) : 0), take: (c) => g.takeBrickFromMason(c) },
      gem: { x: JEWEL_OUT_PILE.x - 0.3, z: JEWEL_OUT_PILE.z + 2.4, where: 'Jeweler', left: () => (g.world.jeweler ? s.jewelOut - g.ascension.keep('gem', g.caps.jewelOut) : 0), take: (c) => g.takeGemFromJeweler(c) },
      ...Object.fromEntries(FACTORIES.map((f) => [f.output, fac(f.id)])),
    };
  }

  // ---- what the rest of the game asks

  /** Why this kind can't be hired yet (besides vows and gold). */
  locked(id: UpgradeId): string | undefined {
    const g = this.g;
    switch (id) {
      case 'suppliers':
        return g.combat.towers.length ? undefined : 'Build a tower first';
      case 'menders':
      case 'guards':
        return g.walls.list.length ? undefined : 'Build a camp wall first';
      case 'bankers':
      case 'gardeners':
        return g.zoneOpen('south') ? undefined : 'Open Pine Ridge first';
      case 'porters':
        return !this.spireOpen && g.spire.stage >= CAMP.porter.stage ? 'Open Pine Ridge first' : g.spire.stage >= CAMP.porter.stage ? undefined : `Build Great Spire stage ${CAMP.porter.stage}`;
      default:
        return undefined;
    }
  }

  /** Somebody joined. */
  recruited(): void {
    this.gardeners = this.ws.list.filter((w) => w.kind === 'gardener');
  }

  /** Respawn factor of a node: somebody tends the ground around it. */
  regrow(n: ResNode): number {
    for (const w of this.gardeners) if (w.state === 'do' && (w.pos.x - n.x) ** 2 + (w.pos.z - n.z) ** 2 < CAMP.gardener.radius ** 2) return CAMP.gardener.regrow;
    return 1;
  }

  /** Gold on its way to the wallet. */
  get cash(): number {
    let n = 0;
    for (const w of this.ws.list) n += w.cash;
    return n;
  }

  /** The season ends: whatever is in the sacks counts. */
  settle(): void {
    for (const w of this.ws.list) {
      if (w.cash > 0) this.g.addGold(w.cash, null);
      w.cash = 0;
    }
  }

  isResting(k: WorkerKind): boolean {
    return isCamp(k) && this.resting.has(k);
  }

  /** Send a kind to rest, or back to work. */
  toggle(k: CampKind): void {
    const g = this.g;
    if (!this.resting.delete(k)) this.resting.add(k);
    g.save.meta.resting = CAMP_KINDS.filter((c) => this.resting.has(c));
    g.sfx.pop();
    g.persist();
    g.hub.refresh();
  }

  // ---- errands

  private begin(w: Worker, step: Step, x: number, z: number): void {
    w.step = step;
    w.state = 'go';
    w.swingT = -1;
    w.errand = 0;
    w.think = 1;
    w.at.x = x;
    w.at.z = z;
    this.ws.go(w, x, z);
  }

  /** Nothing to do: wait at (x, z), looking out for work. */
  private rest(w: Worker, why: string, x: number, z: number): void {
    w.why = why;
    w.tower = -1;
    w.wall = null;
    w.site = null;
    w.foe = null;
    w.target = null;
    if (Math.hypot(w.pos.x - x, w.pos.z - z) > 1.3) {
      // already on the way: only look for work
      if (w.step === 'rest' && w.state === 'go' && w.path.length && w.at.x === x && w.at.z === z && w.errand < ERRAND) {
        w.think = 1;
        return;
      }
      this.begin(w, 'rest', x, z);
      return;
    }
    this.wait(w, why);
  }

  /** Nothing to do: wait right here. */
  private wait(w: Worker, why: string): void {
    w.why = why;
    w.step = 'rest';
    w.state = 'idle';
    w.swingT = -1;
    w.timer = 0.8 + Math.random() * 0.4;
    w.path.length = 0;
  }

  private home(w: Worker, why: string): void {
    // around the campfire
    const a = w.id * 2.4;
    this.rest(w, why, BUILDINGS.campfire.x + Math.cos(a) * 2.25, BUILDINGS.campfire.z + Math.sin(a) * 2.25);
  }

  /** Decide what to do next. */
  plan(w: Worker): void {
    if (w.carrier.incoming > 0) return; // let it land first
    w.swingT = -1;
    const off = this.resting.has(w.kind as CampKind);
    switch (w.kind as CampKind) {
      case 'supplier':
        return this.planSupplier(w, off);
      case 'mender':
        return this.planMender(w, off);
      case 'banker':
        return this.planBanker(w, off);
      case 'guard':
        return this.planGuard(w, off);
      case 'gardener':
        return this.planGardener(w, off);
      case 'porter':
        return this.planPorter(w, off);
    }
  }

  /** Walking to, or busy with, an errand. */
  update(w: Worker, dt: number): void {
    w.errand += dt;
    if (w.state === 'do') return this.work(w, dt);
    if (w.step === 'rest') {
      w.think -= dt;
      if (w.think <= 0) {
        this.plan(w);
        if (w.state !== 'go' || w.step !== 'rest') return;
      }
    } else if (w.errand > ERRAND || !this.stillNeeded(w)) {
      this.plan(w);
      return;
    }
    const d = Math.hypot(w.pos.x - w.at.x, w.pos.z - w.at.z);
    // close enough counts when something stands in the way
    if (!this.ws.follow(w, dt) && !(w.errand > 6 && d < 2.2)) return;
    if (w.step === 'rest') return this.wait(w, w.why);
    w.state = 'do';
    w.timer = w.step === 'collect' || w.step === 'bank' ? 0.9 : 0.15;
    w.errand = 0;
    w.path.length = 0;
  }

  private stillNeeded(w: Worker): boolean {
    switch (w.step) {
      case 'ammo':
        return this.g.ammoRoom(w.tower) > 0;
      case 'mend':
        return w.site ? w.site.broken || w.site.frac < 1 : !!w.wall && w.wall.hp < this.g.walls.maxHp();
      case 'tend':
        return w.target?.state === 'stump';
      default:
        return true;
    }
  }

  private work(w: Worker, dt: number): void {
    switch (w.step) {
      case 'load':
        return this.load(w, dt);
      case 'ammo':
        return this.ammo(w, dt);
      case 'putBack':
        return this.putBack(w, dt);
      case 'mend':
        return this.mend(w, dt);
      case 'collect':
      case 'bank':
        return this.bank(w, dt);
      case 'fight':
        return this.fight(w, dt);
      case 'tend':
        return this.tend(w, dt);
      case 'spire':
        return this.toSpire(w, dt);
      default:
        this.wait(w, w.why);
    }
  }

  private face(w: Worker, x: number, z: number, dt: number): void {
    w.yaw = angleLerp(w.yaw, Math.atan2(x - w.pos.x, z - w.pos.z), damp(10, dt));
  }

  /** Counts down to the next beat of the work. */
  private beat(w: Worker, dt: number, secs: number): boolean {
    w.timer -= dt;
    if (w.timer > 0) return false;
    w.timer = secs;
    return true;
  }

  // ---- Supplier: tower ammo

  /** The tower that needs this most (`type` null: any kind of ammo). */
  private neediest(w: Worker, type: CarryType | null): number {
    const g = this.g;
    let best = -1;
    let bs = Infinity;
    for (const t of g.combat.towers) {
      const cfg = TOWER[t.kind];
      if (type && cfg.ammoItem !== type) continue;
      let room = g.ammoRoom(t.slot);
      const cap = g.ammoCap(t.kind) / cfg.ammoPerItem;
      let score = 1 - room / cap;
      for (const o of this.ws.list) {
        if (o === w || o.kind !== 'supplier' || o.tower !== t.slot) continue;
        room -= o.carrier.count + o.carrier.incoming;
        score += 0.25;
      }
      // with a load in hand every gap will do
      if (room < (type ? 1 : Math.max(1, Math.min(CAMP.supplier.minItems, cap * CAMP.supplier.minShare)))) continue;
      if (score < bs) {
        bs = score;
        best = t.slot;
      }
    }
    return best;
  }

  private planSupplier(w: Worker, off: boolean): void {
    const g = this.g;
    const c = w.carrier;
    if (w.target?.claimedBy === w.id) w.target.claimedBy = -1;
    w.target = null;
    if (c.count > 0) {
      const type: CarryType = c.countOf('log') > 0 ? 'log' : c.countOf('stone') > 0 ? 'stone' : c.stack[0];
      const slot = off || !AMMO.includes(type) ? -1 : this.neediest(w, type);
      if (slot < 0) {
        // these are of no use, but others may be
        if (off || !AMMO.includes(type) || this.neediest(w, null) >= 0) return this.beginPutBack(w, type);
        w.tower = -1;
        return this.home(w, 'All towers are full');
      }
      w.tower = slot;
      w.want = type;
      if (c.free < 2 || c.count >= g.ammoRoom(slot) || !this.gather(w, type)) {
        const t = g.combat.towers.find((x) => x.slot === slot)!;
        this.begin(w, 'ammo', t.padX, t.padZ);
      }
      return;
    }
    if (off) return this.home(w, 'Resting');
    const slot = this.neediest(w, null);
    if (slot < 0) return this.home(w, g.combat.towers.length ? 'All towers are full' : 'No towers to load');
    w.tower = slot;
    const t = g.combat.towers.find((x) => x.slot === slot)!;
    w.want = TOWER[t.kind].ammoItem;
    if (this.spare(w.want) > 0) {
      const at = this.ammoPile(w.want);
      this.begin(w, 'load', at.x, at.z);
    } else if (!this.gather(w, w.want)) this.home(w, w.want === 'log' ? 'Waiting for trees to grow back' : 'Waiting for rocks to grow back');
  }

  /** Logs / stones the building next to them can do without. */
  private spare(t: CarryType): number {
    const s = this.g.save;
    return (t === 'log' ? s.sawIn : this.g.world.mason ? s.masonIn : 0) - CAMP.supplier.reserve;
  }

  private ammoPile(t: CarryType): { x: number; z: number } {
    return t === 'log' ? { x: SAW_IN_PILE.x + 0.9, z: SAW_IN_PILE.z + 1.2 } : { x: MASON_IN_PILE.x + 0.2, z: MASON_IN_PILE.z + 1.7 };
  }

  /** Off to the nearest tree / rock (golden finds are yours). */
  private gather(w: Worker, t: CarryType): boolean {
    const g = this.g;
    const tower = g.combat.towers.find((x) => x.slot === w.tower);
    let best: ResNode | null = null;
    let bd = Infinity;
    for (const n of g.nodes.list) {
      if (n.state !== 'alive' || n.ancient || n.golden || n.claimedBy >= 0 || (t === 'log' ? isMineral(n.kind) : n.kind !== 'rock') || !g.zoneOpen(n.zone)) continue;
      const d = Math.hypot(n.x - w.pos.x, n.z - w.pos.z) + (tower ? Math.hypot(n.x - tower.padX, n.z - tower.padZ) * 0.5 : 0);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    if (!best) return false;
    best.claimedBy = w.id;
    w.target = best;
    const a = Math.atan2(w.pos.z - best.z, w.pos.x - best.x);
    this.ws.go(w, best.x + Math.cos(a) * (best.radius + 0.6), best.z + Math.sin(a) * (best.radius + 0.6));
    w.state = 'walk';
    w.step = 'load';
    return true;
  }

  /** At a pile: take what the errand needs. */
  private load(w: Worker, dt: number): void {
    this.face(w, w.at.x - 0.6, w.at.z - 1.3, dt);
    if (!this.beat(w, dt, 0.12)) return;
    const c = w.carrier;
    const t = w.want;
    if (t && w.kind === 'supplier') {
      const s = this.g.save;
      if (this.spare(t) > 0 && c.free > 0 && c.count + c.incoming < this.g.ammoRoom(w.tower)) {
        if (t === 'log') this.g.economy.logPileSlot(--s.sawIn, this.tmp);
        else this.g.economy.stonePileSlot(--s.masonIn, this.tmp);
        this.g.sendToCarrier(t, this.tmp, c, 0.34);
        return;
      }
    } else if (t) {
      const src = this.sources[t];
      if (src && src.left() > 0 && c.free > 0 && this.spireNeeds(w, t) > c.countOf(t) + c.incoming) {
        src.take(c);
        w.errand = 0;
        return;
      }
      // a moment for the next one, if there is time
      if (c.free > 0 && c.count > 0 && w.errand < 1.5) return;
    }
    this.plan(w);
  }

  private ammo(w: Worker, dt: number): void {
    const t = this.g.combat.towers.find((x) => x.slot === w.tower);
    if (!t) return this.plan(w);
    this.face(w, t.x, t.z, dt);
    if (!this.beat(w, dt, 0.08)) return;
    const item = this.g.ammoRoom(w.tower) > 0 ? w.carrier.take([TOWER[t.kind].ammoItem], this.tmp) : null;
    if (item) this.g.loadAmmo(w.tower, this.tmp);
    else this.plan(w);
  }

  private beginPutBack(w: Worker, t: CarryType): void {
    w.tower = -1;
    const at = t === 'stone' && this.g.world.mason ? this.ammoPile('stone') : this.ammoPile('log');
    this.begin(w, 'putBack', at.x, at.z);
  }

  /** Goods nobody needs: back on their pile, or on the ground. */
  private putBack(w: Worker, dt: number): void {
    if (!this.beat(w, dt, 0.1)) return;
    const g = this.g;
    const s = g.save;
    const t = w.carrier.take(CARRY_TYPES, this.tmp);
    if (!t) return this.plan(w);
    if (t === 'log' && s.sawIn + g.sawInIncoming < g.caps.sawIn) g.depositToSaw(this.tmp);
    else if (t === 'stone' && g.world.mason && s.masonIn + g.masonInIncoming < g.caps.masonIn) g.depositToMason(this.tmp);
    else g.pickups.spawn(t, this.tmp.x, this.tmp.y, this.tmp.z);
  }

  // ---- Mender: walls

  private planMender(w: Worker, off: boolean): void {
    const g = this.g;
    if (off) return this.home(w, 'Resting');
    const max = g.walls.maxHp();
    let best: Wall | null = null;
    let bs = Infinity;
    for (const wall of g.walls.list) {
      const f = wall.hp / max;
      if (f >= CAMP.mender.below) continue;
      let score = f;
      for (const o of this.ws.list) if (o !== w && o.kind === 'mender' && o.wall === wall) score += 0.3;
      if (score < bs) {
        bs = score;
        best = wall;
      }
    }
    let site: Site | null = null;
    for (const s of g.danger.hurtSites()) {
      // what stopped working comes first
      let score = s.broken ? s.frac - 0.5 : s.frac;
      for (const o of this.ws.list) if (o !== w && o.kind === 'mender' && o.site === s) score += 0.3;
      if (score >= bs) continue;
      bs = score;
      site = s;
    }
    w.site = site;
    if (site) {
      w.wall = null;
      const l = Math.hypot(w.pos.x - site.x, w.pos.z - site.z) || 1;
      // on the side of the camp
      const cx = site.x - (site.x / (Math.hypot(site.x, site.z) || 1)) * (site.r + 0.75);
      const cz = site.z - (site.z / (Math.hypot(site.x, site.z) || 1)) * (site.r + 0.75);
      if (l < site.r + 1.6) this.begin(w, 'mend', w.pos.x, w.pos.z);
      else this.begin(w, 'mend', cx, cz);
      return;
    }
    w.wall = best;
    if (!best) return this.home(w, g.walls.list.length ? 'Everything is whole' : 'No walls to mend');
    // just inside, where they get to it first, beside the gates
    const d = best.def;
    let u = Math.max(d.from + 0.8, Math.min(d.to - 0.8, d.axis === 'z' ? w.pos.x : w.pos.z));
    for (const [a, b] of d.gaps) if (u > a - 0.5 && u < b + 0.5 && a - 0.8 > d.from) u = a - 0.8;
    const off1 = d.line - d.out * 1;
    if (d.axis === 'z') this.begin(w, 'mend', u, off1);
    else this.begin(w, 'mend', off1, u);
  }

  private mend(w: Worker, dt: number): void {
    const g = this.g;
    const wall = w.wall;
    const site = w.site;
    if (site ? !site.broken && site.frac >= 1 : !wall || wall.hp >= g.walls.maxHp()) return this.plan(w);
    const p = site ? this.tmp.set(site.x, 1, site.z) : g.walls.nearestPoint(wall!, w.pos.x, w.pos.z, this.tmp);
    this.face(w, p.x, p.z, dt);
    if (w.swingT < 0) {
      w.timer -= dt;
      if (w.timer <= 0) {
        w.swingT = 0;
        w.swingHit = false;
      }
      return;
    }
    w.swingT += dt / WORKER.swingTime;
    if (!w.swingHit && w.swingT >= 0.55) {
      w.swingHit = true;
      const M = CAMP.mender;
      if (site) {
        g.danger.mend(site, CAMP_HP.mender * (1 + g.save.upgrades.crew * M.perCrew));
        // seen to the end, but not for ever
        w.errand = Math.min(w.errand, 20);
      } else g.walls.repair(wall!, (M.flat + g.walls.maxHp() * M.share) * (1 + g.save.upgrades.crew * M.perCrew));
      g.particles.burst(p.x, 1, p.z, { count: 3, color: [0xffe14a, 0xffffff, 0xf0c98e], speed: 2.2, up: 2.4, size: 0.08, life: 0.4 });
      if (this.near(w, 12)) g.sfx.chop();
    }
    if (w.swingT >= 1) {
      w.swingT = -1;
      w.timer = 0.1;
    }
  }

  private near(w: Worker, r: number): boolean {
    const p = this.g.player.pos;
    return (w.pos.x - p.x) ** 2 + (w.pos.z - p.z) ** 2 < r * r;
  }

  // ---- Banker: the gold mound

  private planBanker(w: Worker, off: boolean): void {
    if (w.cash > 0) return this.begin(w, 'bank', BANK.x, BANK.z + (w.id % 2) * 0.9);
    const k = this.nth(w);
    if (off) return this.home(w, 'Resting');
    if (this.g.save.coinPile < CAMP.banker.from) return this.rest(w, 'No gold to collect', 11.3, -4.4 + k * 1.6);
    // at the foot of the mound, on the side away from its pad
    const dx = 1.2 - k * 0.5;
    const dz = 3.1;
    const l = Math.hypot(dx, dz);
    const r = this.g.economy.gold.radius + 0.75;
    this.begin(w, 'collect', COIN_PILE.x + (dx / l) * r, COIN_PILE.z + (dz / l) * r);
  }

  /** How many of the same kind were hired before. */
  private nth(w: Worker): number {
    let n = 0;
    for (const o of this.ws.list) {
      if (o === w) break;
      if (o.kind === w.kind) n++;
    }
    return n;
  }

  private bank(w: Worker, dt: number): void {
    const g = this.g;
    const s = g.save;
    const filling = w.step === 'collect';
    if (filling) this.face(w, COIN_PILE.x, COIN_PILE.z, dt);
    else this.face(w, BUILDINGS.hut.x, BUILDINGS.hut.z, dt);
    w.think -= dt;
    if (w.think <= 0) {
      w.think = 0.13;
      const here = new THREE.Vector3(w.pos.x, 1.4, w.pos.z);
      if (filling) {
        g.economy.gold.taken();
        g.flyers.launch('coin', g.economy.gold.spot(this.tmp), () => here, () => (w.pose.squash = 1), 0.34, 1.2);
      } else {
        const hut = new THREE.Vector3(BUILDINGS.hut.x, 2, BUILDINGS.hut.z);
        g.flyers.launch('coin', here, () => hut, NOOP, 0.4, 1.4);
      }
    }
    w.timer -= dt;
    if (w.timer > 0) return;
    if (filling) {
      const B = CAMP.banker;
      const n = Math.floor(Math.min(s.coinPile, Math.max(B.sack, s.coinPile * (B.share + s.upgrades.crew * B.perCrew))));
      s.coinPile -= n;
      w.cash = n;
    } else {
      g.addGold(w.cash, null);
      if (this.near(w, 16)) {
        g.overlayText(w.pos, `+${fmt(w.cash)}`, 'gold', 2.2);
        g.sfx.coin();
      }
      w.cash = 0;
    }
    this.plan(w);
  }

  /** The sack on a Banker's back. */
  renderCash(w: Worker, time: number): void {
    const n = Math.min(9, 2 + Math.floor(Math.log10(w.cash + 1)));
    const bx = w.pos.x - Math.sin(w.yaw) * 0.4;
    const bz = w.pos.z - Math.cos(w.yaw) * 0.4;
    for (let i = 0; i < n; i++) this.g.items.push(i % 3 === 2 ? 'goldbar' : 'coin', bx, 1.05 + i * 0.12, bz, 0, w.yaw + Math.sin(time * 2 + i) * 0.15, 0, 1);
  }

  // ---- Guard: the gates

  /** Where a guard stands watch: outside a gate. */
  private post(w: Worker): { x: number; z: number } | null {
    const walls = this.g.walls.list;
    if (!walls.length) return null;
    const k = this.nth(w);
    const d = walls[k % walls.length].def;
    const [a, b] = d.gaps[0];
    const half = Math.min((b - a) / 2 + 0.7, (d.to - d.from) / 2 - 0.6);
    const u = (a + b) / 2 + (Math.floor(k / walls.length) % 2 ? half : -half);
    const o = d.line + d.out * 1.4;
    return d.axis === 'z' ? { x: u, z: o } : { x: o, z: u };
  }

  private planGuard(w: Worker, off: boolean): void {
    w.foe = null;
    if (off) return this.home(w, 'Resting');
    const post = this.post(w);
    if (!post) return this.home(w, 'No gates to guard');
    let bs = Infinity;
    for (const e of this.g.combat.enemies) {
      if (e.state === 'dying' || e.kind === 'treasure' || e.elite === 'gilded' || e.spawnT < 0.6 || !this.inReach(post, e.pos.x, e.pos.z)) continue;
      let d = Math.hypot(e.pos.x - w.pos.x, e.pos.z - w.pos.z);
      for (const o of this.ws.list) if (o !== w && o.foe === e) d += 3;
      if (d < bs) {
        bs = d;
        w.foe = e;
      }
    }
    if (!w.foe) return this.rest(w, 'On watch', post.x, post.z);
    this.begin(w, 'fight', w.foe.pos.x, w.foe.pos.z);
    w.state = 'do';
    w.timer = 0;
  }

  /** Close to its gate, or inside the camp. */
  private inReach(post: { x: number; z: number }, x: number, z: number): boolean {
    return inRect(ZONE_BY_ID.camp.rect, x, z, -1) || (x - post.x) ** 2 + (z - post.z) ** 2 < CAMP.guard.leash ** 2;
  }

  private fight(w: Worker, dt: number): void {
    const g = this.g;
    const e = w.foe;
    const G = CAMP.guard;
    if (!e || e.gone || e.state === 'dying' || w.errand > 14) {
      w.swingT = -1;
      return this.plan(w);
    }
    const d = Math.hypot(e.pos.x - w.pos.x, e.pos.z - w.pos.z);
    const reach = G.reach + e.scale * 0.2;
    if (w.swingT >= 0 || d < reach) {
      this.face(w, e.pos.x, e.pos.z, dt);
      if (w.swingT < 0) {
        w.timer -= dt;
        if (w.timer <= 0) {
          w.swingT = 0;
          w.swingHit = false;
        }
        return;
      }
      w.swingT += dt / WORKER.swingTime;
      if (!w.swingHit && w.swingT >= 0.55) {
        w.swingHit = true;
        if (d < reach + 0.5) {
          w.errand = 0;
          g.combat.damage(e, (G.base + G.perWave * Math.min(G.waves, g.save.wave + 1)) * Math.sqrt(g.crewPower) * g.combat.guardMul, w.pos.x, w.pos.z, false);
        }
      }
      if (w.swingT >= 1) {
        w.swingT = -1;
        w.timer = 0.1;
      }
      return;
    }
    w.think -= dt;
    if (w.think <= 0 || !w.path.length) {
      w.think = 0.4;
      const post = this.post(w);
      if (!post || !this.inReach(post, e.pos.x, e.pos.z)) return this.plan(w);
      this.ws.go(w, e.pos.x, e.pos.z);
    }
    this.ws.follow(w, dt, 0.5);
  }

  // ---- Gardener: regrowth

  private planGardener(w: Worker, off: boolean): void {
    const g = this.g;
    w.target = null;
    if (off) return this.home(w, 'Resting');
    const p = g.player.pos;
    const apart = (CAMP.gardener.radius * 0.8) ** 2;
    let best: ResNode | null = null;
    let bd = Infinity;
    let far: ResNode | null = null;
    let fd = Infinity;
    const pace = WORKER.speed * g.crewSpeed;
    for (const n of g.nodes.list) {
      if (n.state !== 'stump' || n.t < 1 || n.kind === 'fishspot' || !g.zoneOpen(n.zone)) continue;
      // close to you first: that is where it helps
      const way = Math.hypot(n.x - w.pos.x, n.z - w.pos.z);
      const d = way + Math.hypot(n.x - p.x, n.z - p.z) * 0.6;
      // grown back before anyone could get there
      if (way / pace > respawnOf(n.kind) * Math.max(0.5, g.nodes.respawnMul(n)) - n.t - 1) {
        if (d < fd) {
          fd = d;
          far = n;
        }
        continue;
      }
      if (d >= bd) continue;
      let taken = false;
      for (const o of this.gardeners) if (o !== w && o.target && (o.target.x - n.x) ** 2 + (o.target.z - n.z) ** 2 < apart) taken = true;
      if (taken) continue;
      bd = d;
      best = n;
    }
    if (!best) return far ? this.rest(w, 'On the way to you', far.x, far.z) : this.home(w, 'Nothing to regrow');
    w.target = best;
    if (best.kind === 'clam') {
      const at = catchSpot(best, w.pos.x, w.pos.z);
      this.begin(w, 'tend', at.x, at.z);
      return;
    }
    const a = Math.atan2(w.pos.z - best.z, w.pos.x - best.x);
    this.begin(w, 'tend', best.x + Math.cos(a) * (best.radius + 0.7), best.z + Math.sin(a) * (best.radius + 0.7));
  }

  private tend(w: Worker, dt: number): void {
    const n = w.target;
    if (!n || w.errand > CAMP.gardener.secs || (n.state !== 'stump' && w.errand > 1)) {
      w.target = null;
      return this.plan(w);
    }
    // the can held out, water everywhere
    w.swingT = 0.16;
    this.face(w, n.x, n.z, dt);
    if (!this.beat(w, dt, 0.11) || !this.near(w, 30)) return;
    const a = Math.random() * Math.PI * 2;
    const r = 0.2 + Math.random() * 0.5;
    this.g.particles.burst(n.x + Math.cos(a) * r, 0.8, n.z + Math.sin(a) * r, { count: 2, color: [0x6ec6ff, 0xbfeaff, 0x9dff8a], speed: 0.6, up: 0.6, size: 0.08, life: 0.5, gravity: 7 });
  }

  // ---- Spire Porter

  private get spireOpen(): boolean {
    return this.g.spire.founded && this.g.zoneOpen('south');
  }

  /** How many of these the running stage needs from this one. */
  private spireNeeds(w: Worker, t: CarryType): number {
    let n = this.g.spire.missing(t);
    for (const o of this.ws.list) {
      if (o === w || o.kind !== 'porter') continue;
      n -= o.carrier.countOf(t) + (o.want === t ? o.carrier.incoming : 0);
    }
    return n;
  }

  private planPorter(w: Worker, off: boolean): void {
    const g = this.g;
    const c = w.carrier;
    if (c.count > 0) {
      let use = false;
      if (this.spireOpen) for (const t of g.spire.wants()) if (c.countOf(t) > 0) use = true;
      // the stage was finished without these: off to the market
      if (!use) return this.ws.goSell(w);
      return this.begin(w, 'spire', BUILDINGS.spirePad.x, BUILDINGS.spirePad.z);
    }
    w.want = null;
    if (off) return this.home(w, 'Resting');
    if (!this.spireOpen) return this.home(w, 'Pine Ridge is closed');
    let bs = 0;
    let kept: CarryType | null = null;
    let wanted: CarryType | null = null;
    for (const t of g.spire.wants()) {
      const src = this.sources[t];
      wanted ??= t;
      if (!src) continue;
      // a build you can work on goes first
      if (g.buildWants(t)) {
        kept ??= t;
        continue;
      }
      let left = src.left();
      for (const o of this.ws.list) if (o !== w && o.kind === 'porter' && o.want === t && o.carrier.count === 0) left -= o.carrier.free;
      const n = Math.min(left, this.spireNeeds(w, t), c.free);
      if (n <= 0 || (n < 4 && n < g.spire.missing(t))) continue;
      if (n > bs) {
        bs = n;
        w.want = t;
      }
    }
    if (w.want) {
      const src = this.sources[w.want]!;
      return this.begin(w, 'load', src.x, src.z);
    }
    const src = wanted && this.sources[wanted];
    this.home(w, kept ? `A build still needs ${itemName(kept)}` : !wanted ? 'The stage is complete' : src ? `Waiting for ${itemName(wanted)} at the ${src.where}` : `The stage needs ${itemName(wanted)}: only you can bring them`);
  }

  private toSpire(w: Worker, dt: number): void {
    this.face(w, BUILDINGS.spire.x, BUILDINGS.spire.z, dt);
    if (!this.beat(w, dt, 0.08)) return;
    const t = w.carrier.take(this.g.spire.wants(), this.tmp);
    if (t) this.g.spire.deliver(t, this.tmp);
    else this.plan(w);
  }

  // ---- the Crew tab

  /** Standing around, and why (null: busy). */
  private idleWhy(w: Worker): string | null {
    const g = this.g;
    const s = g.save;
    if (w.dazed > 0) return 'Dazed by a raider';
    if (this.isResting(w.kind)) return 'Resting';
    switch (w.state) {
      case 'idle':
        return w.why || 'Looking for work';
      case 'go':
        return w.step === 'rest' ? w.why : null;
      case 'sell':
        return w.carrier.count > 0 && s.marketStock.length + g.marketIncoming >= g.caps.market ? 'The Market is full' : null;
      case 'load':
        return w.kind === 'carrier' && w.carrier.count === 0 && w.stuckT > 1 ? 'Nothing to carry yet' : null;
      case 'unload':
        if (w.kind === 'miner' && s.masonIn + g.masonInIncoming >= g.caps.masonIn) return 'The Stonemason is full';
        if (w.kind === 'prospector' && s.jewelIn + g.jewelInIncoming >= g.caps.jewelIn) return 'The Jeweler is full';
        if (w.kind === 'lumberjack' && s.sawIn + g.sawInIncoming >= g.caps.sawIn) return 'The Sawmill is full';
        if (w.kind === 'digger') for (const f of FACTORIES) if (w.carrier.countOf(f.input) > 0 && !g.factories.canAccept(f.id)) return `The ${f.label} is full`;
        return null;
      default:
        return null;
    }
  }

  view(): CrewView {
    const g = this.g;
    const s = g.save;
    const u = s.upgrades;
    let working = 0;
    const rows = HELPERS.map((d): HudHelper => {
      let n = 0;
      let idle = 0;
      let why = '';
      for (const w of this.ws.list) {
        if (w.kind !== d.kind) continue;
        n++;
        const y = this.idleWhy(w);
        if (y === null) working++;
        else {
          idle++;
          why = y;
        }
      }
      const pair = d.upg === 'workers';
      const max = pair ? HIRE_ORDER.filter((k) => k === d.kind).length : UPGRADE_MAX[d.upg];
      const full = u[d.upg] >= UPGRADE_MAX[d.upg];
      const next = !pair || HIRE_ORDER[u.workers] === d.kind;
      const cost = upgradeCost(d.upg, u[d.upg]);
      const locked = full || !next ? null : (g.upgradeLocked(d.upg) ?? null);
      return {
        kind: d.kind,
        icon: d.icon,
        name: n === 1 || !n ? d.name : d.many,
        job: d.job,
        n,
        max,
        status: !n ? '' : idle === n ? (n > 1 ? `All waiting: ${lower(why)}` : why) : idle ? `${n - idle} at work, ${idle} waiting: ${lower(why)}` : n > 1 ? 'All at work' : 'At work',
        idle: n > 0 && idle === n,
        hire: full || !next ? null : { id: d.upg, cost, afford: !locked && s.gold >= cost },
        locked,
        on: isCamp(d.kind) && n ? !this.resting.has(d.kind) : null,
      };
    });
    const tc = upgradeCost('crew', u.crew);
    return {
      total: this.ws.list.length,
      max: UPGRADE_MAX.workers + HIRE_IDS.reduce((a, id) => a + UPGRADE_MAX[id], 0),
      working,
      gold: Math.floor(s.gold),
      limit: g.season.vow('thin') ? VOW.hires : null,
      training: { level: u.crew, max: UPGRADE_MAX.crew, cost: tc, afford: s.gold >= tc, desc: `+${u.crew * 8}% speed · +${u.crew} carried`, next: `+${(u.crew + 1) * 8}% · +${u.crew + 1}` },
      rows,
    };
  }

  /** What each kind is up to, for the advisor. */
  summary(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of this.view().rows) if (r.n) out[r.name] = `${r.n}/${r.max}, ${lower(r.status)}`;
    return out;
  }
}

const lower = (t: string) => (t ? t[0].toLowerCase() + t.slice(1) : t);
const NOOP = () => {};
