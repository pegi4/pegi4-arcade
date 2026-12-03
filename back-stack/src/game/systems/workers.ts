// Autonomous helpers: lumberjacks chop & deliver logs to the sawmill, miners
// break rocks for the stonemason, carriers haul goods to the market, fishers work
// the lagoon (see fishers.ts), camp hands keep everything going (see crew.ts).
import * as THREE from 'three';
import { CARRY_TYPES, WORKER, type CarryType, type WorkerKind } from '../config';
import type { HumanoidStyle } from '../entities/humanoid';
import { CrewPose, CrewRenderer } from '../fx/crew';
import { CAMP, isCamp } from '../crew';
import { BUILDINGS, findPath } from '../world/layout';
import type { Game } from '../Game';
import { isMineral, type NodeKind, type ResNode } from './nodes';
import { Carrier } from './stack';
import { Crew, type Step } from './crew';
import type { Enemy } from './combat';
import type { Site } from './danger';
import type { Wall } from './walls';
import { CATCH, aroundLagoon, catchScore, catchSpot, isCatch } from './fishers';
import { FACTORIES, type FactoryDef, type FactoryId } from './factories';
import { DAZE } from '../danger';
import { angleLerp, damp } from '../util';
import { JEWEL_IN_PILE, JEWEL_OUT_PILE, MASON_IN_PILE, MASON_OUT_PILE, SAW_IN_PILE, SAW_OUT_PILE } from './economy';

type WState = 'seek' | 'walk' | 'chop' | 'deliver' | 'unload' | 'toSaw' | 'load' | 'toMarket' | 'sell' | 'idle' | 'go' | 'do';

const LOOK: Record<WorkerKind, Omit<HumanoidStyle, 'skin'>> = {
  lumberjack: { backpack: true, shirt: 0xff9f1c, pants: 0x5b4636, hat: 0xffd23f, hatKind: 'helmet', tool: 'axe' },
  carrier: { backpack: true, shirt: 0x2ec4b6, pants: 0x5b4636, hat: 0xffffff, hatKind: 'cap', tool: 'none' },
  miner: { backpack: true, shirt: 0x7d8796, pants: 0x3c4a66, hat: 0xff7b39, hatKind: 'helmet', tool: 'pick' },
  prospector: { backpack: true, shirt: 0x8f5bff, pants: 0x3c4a66, hat: 0xff4fd8, hatKind: 'helmet', tool: 'pick' },
  digger: { backpack: true, shirt: 0x3a2f36, pants: 0x3c4a66, hat: 0xffc21a, hatKind: 'helmet', tool: 'pick' },
  fisher: { backpack: true, shirt: 0x2f6fd0, pants: 0xf2b632, hat: 0xf0d58a, hatKind: 'straw', tool: 'rod' },
  supplier: { backpack: true, shirt: 0x3f9a52, pants: 0x4a5a2e, hat: 0x2f7d46, hatKind: 'hood', tool: 'none' },
  mender: { shirt: 0xc9703a, pants: 0x3c4a66, hat: 0xf4f1e6, hatKind: 'helmet', tool: 'hammer' },
  banker: { backpack: true, shirt: 0x2d2a4a, pants: 0x2b2b35, hat: 0x26233c, hatKind: 'tophat', tool: 'none' },
  guard: { shirt: 0xc03a3a, pants: 0x3c4450, hat: 0xb9c3cf, hatKind: 'knight', tool: 'sword', shield: true },
  gardener: { shirt: 0x8ccf4d, pants: 0x3a6ea5, hat: 0xe8d28a, hatKind: 'straw', tool: 'can' },
  porter: { backpack: true, shirt: 0x7a4fd0, pants: 0x3a2f5a, hat: 0xffc93c, hatKind: 'cap', tool: 'none' },
};

/** Loose goods a harvester picks up around it (diggers: whatever their factory takes). */
const LOOSE: Record<WorkerKind, readonly CarryType[]> = {
  lumberjack: ['log'],
  carrier: [],
  miner: ['stone'],
  prospector: ['crystal'],
  digger: ['ore'],
  fisher: CATCH,
  supplier: [],
  mender: [],
  banker: [],
  guard: [],
  gardener: [],
  porter: [],
};

/** What a Supplier picks up while it gathers. */
const PICK: Partial<Record<CarryType, readonly CarryType[]>> = { log: ['log'], stone: ['stone'] };
const NONE: readonly CarryType[] = [];

export class Worker {
  pose = new CrewPose();
  pos: THREE.Vector3;
  yaw = 0;
  carrier: Carrier;
  state: WState;
  target: ResNode | null = null;
  path: Array<{ x: number; z: number }> = [];
  timer = 0;
  swingT = -1;
  swingHit = false;
  speed01 = 0;
  stuckT = 0;
  /** Seconds a fisher has waited for something to catch. */
  waited = 0;
  lastX = 0;
  lastZ = 0;
  /** Where a carrier is currently loading from. */
  src: 'saw' | 'mason' | 'jeweler' | FactoryId = 'saw';
  // --- camp hands (crew.ts)
  step: Step = 'rest';
  /** Why it has nothing to do. */
  why = '';
  /** Seconds on this errand; seconds until it thinks again. */
  errand = 0;
  think = 0;
  /** Where it works. */
  at = { x: 0, z: 0 };
  want: CarryType | null = null;
  tower = -1;
  wall: Wall | null = null;
  site: Site | null = null;
  /** Knocked silly by a raider: seconds left, blows a guard took, and no more until then. */
  dazed = 0;
  blows = 0;
  safeUntil = 0;
  foe: Enemy | null = null;
  /** Gold in a Banker's sack. */
  cash = 0;

  constructor(public id: number, public kind: WorkerKind, x: number, z: number, bonusCap: number) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.carrier = new Carrier(this.pos, Worker.baseCapacity(kind) + bonusCap, 1.08, 0.46, 0.86);
    this.carrier.onCatch = () => (this.pose.squash = 1);
    this.state = kind === 'carrier' ? 'toSaw' : 'seek';
    this.lastX = x;
    this.lastZ = z;
  }

  static baseCapacity(kind: WorkerKind): number {
    return WORKER.capacity + (kind === 'carrier' || kind === 'supplier' ? 3 : kind === 'porter' ? 5 : 0);
  }

  get harvester(): boolean {
    return this.kind !== 'carrier';
  }
}

export class Workers {
  list: Worker[] = [];
  readonly crew: Crew;
  private nextId = 1;
  private tmp = new THREE.Vector3();
  private bodies: CrewRenderer;

  constructor(private g: Game) {
    this.crew = new Crew(g, this);
    this.bodies = new CrewRenderer(g.scene, LOOK);
  }

  countOf(kind: WorkerKind): number {
    let n = 0;
    for (const w of this.list) if (w.kind === kind) n++;
    return n;
  }

  hire(kind: WorkerKind, animate: boolean): Worker {
    const w = new Worker(this.nextId++, kind, BUILDINGS.hut.x - 1.5 + Math.random(), BUILDINGS.hut.z - 2.2, this.g.crewCap);
    this.list.push(w);
    this.crew.recruited();
    if (animate) {
      this.g.particles.burst(w.pos.x, 1, w.pos.z, { count: 24, color: [0xffffff, 0xffe14a, 0x9dff8a], speed: 4, up: 5, size: 0.12 });
      w.pose.squash = 1;
    }
    return w;
  }

  go(w: Worker, x: number, z: number): void {
    w.path = aroundLagoon(w.pos.x, w.pos.z, findPath(w.pos.x, w.pos.z, x, z));
  }

  /** Take the load to the market stall (fishers queue on the other side). */
  goSell(w: Worker): void {
    w.state = 'toMarket';
    this.go(w, BUILDINGS.marketIn.x + (w.kind === 'fisher' ? 1.3 : -1.3), BUILDINGS.marketIn.z + 0.4);
  }

  /** Nearest free catch in the lagoon (locked: none). */
  private findCatch(w: Worker): ResNode | null {
    let best: ResNode | null = null;
    let bd = Infinity;
    for (const n of this.g.nodes.list) {
      if (n.state !== 'alive' || n.ancient || !isCatch(n) || n.claimedBy >= 0 || !this.g.zoneOpen(n.zone)) continue;
      const d = catchScore(n, w.pos.x, w.pos.z);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** Fisher's next move: sell a full load, else the nearest catch. */
  private seekCatch(w: Worker): void {
    if (w.carrier.incoming > 0) return; // let the last catch land first
    const n = w.carrier.free < 2 ? null : this.findCatch(w);
    if (n) {
      n.claimedBy = w.id;
      w.target = n;
      const p = catchSpot(n, w.pos.x, w.pos.z);
      this.go(w, p.x, p.z);
      w.state = 'walk';
      w.waited = 0;
    } else if (w.carrier.free < 2 || (w.carrier.count > 0 && (w.waited >= 9 || w.carrier.count * 2 >= w.carrier.capacity))) {
      w.waited = 0;
      this.goSell(w);
    } else {
      // everything is caught: wait a little rather than walk off with half a load
      w.waited += 1.5;
      w.state = 'idle';
      w.timer = 1.5;
      w.why = 'Waiting for the next catch';
    }
  }

  /** Follows the path; returns true once at the final waypoint. */
  follow(w: Worker, dt: number, arrive = 0.35): boolean {
    if (!w.path.length) return true;
    const wp = w.path[0];
    const dx = wp.x - w.pos.x;
    const dz = wp.z - w.pos.z;
    const d = Math.hypot(dx, dz);
    const last = w.path.length === 1;
    if (d < (last ? arrive : 0.6)) {
      w.path.shift();
      return w.path.length === 0;
    }
    const sp = WORKER.speed * this.g.crewSpeed * dt * (w.kind === 'guard' ? CAMP.guard.pace : 1);
    const nx = w.pos.x + (dx / d) * Math.min(sp, d);
    const nz = w.pos.z + (dz / d) * Math.min(sp, d);
    this.g.moveAgent(w.pos, nx, nz, 0.32, w.target);
    w.yaw = angleLerp(w.yaw, Math.atan2(dx, dz), damp(10, dt));
    w.speed01 = 0.75;
    return false;
  }

  /** The factory a digger works for (split evenly between built ones). */
  private digFactory(w: Worker): FactoryDef | null {
    const built = FACTORIES.filter((f) => this.g.factories.built.has(f.id));
    if (!built.length) return null;
    // split by position among diggers (hire order), not the global worker id
    const idx = this.list.filter((o) => o.kind === 'digger').indexOf(w);
    return built[Math.max(0, idx) % built.length];
  }

  /** Factory that accepts what this digger is already carrying (after a reassignment). */
  private carriedFactory(w: Worker): FactoryDef | null {
    for (const f of FACTORIES) if (this.g.factories.built.has(f.id) && w.carrier.countOf(f.input) > 0) return f;
    return null;
  }

  /** Where a harvester drops its haul: sawmill for logs, stonemason for stones. */
  private dropSpot(w: Worker): { x: number; z: number } {
    if (w.kind === 'digger') {
      const f = this.carriedFactory(w) ?? this.digFactory(w);
      if (f) return { x: f.inPad.x - 0.2, z: f.inPad.z + 1.6 };
    }
    if (w.kind === 'prospector') return { x: JEWEL_IN_PILE.x + 0.2, z: JEWEL_IN_PILE.z + 2.6 };
    return w.kind === 'miner' ? { x: MASON_IN_PILE.x + 0.2, z: MASON_IN_PILE.z + 1.7 } : { x: SAW_IN_PILE.x + 0.9, z: SAW_IN_PILE.z + 1.2 };
  }

  /** Carriers pick the busier pile: bricks are worth far more, so prefer them. */
  private pickSource(w: Worker): void {
    const s = this.g.save;
    // only send another carrier to the bricks if those already heading there can't take them all
    let claimed = 0;
    for (const o of this.list) if (o !== w && o.kind === 'carrier' && o.src === 'mason' && (o.state === 'toSaw' || o.state === 'load')) claimed += o.carrier.free;
    const keep = this.g.ascension;
    const planks = Math.max(0, s.sawOut - keep.keep('plank', this.g.caps.sawOut));
    const spare = s.masonOut - claimed - keep.keep('brick', this.g.caps.masonOut);
    // gems are worth the long walk: fetch them first when a batch is waiting
    let gemClaimed = 0;
    for (const o of this.list) if (o !== w && o.kind === 'carrier' && o.src === 'jeweler' && (o.state === 'toSaw' || o.state === 'load')) gemClaimed += o.carrier.free;
    const gemSpare = s.jewelOut - gemClaimed - keep.keep('gem', this.g.caps.jewelOut);
    // runes and gold bars beat everything: fetch a waiting batch first
    let best: FactoryDef | null = null;
    let bestVal = 0;
    for (const f of FACTORIES) {
      if (!this.g.factories.built.has(f.id)) continue;
      let cl = 0;
      for (const o of this.list) if (o !== w && o.kind === 'carrier' && o.src === f.id && (o.state === 'toSaw' || o.state === 'load')) cl += o.carrier.free;
      const spareF = this.g.factories.slot(f.id).out - cl - keep.keep(f.output, this.g.factories.caps(f).out);
      const val = spareF >= 3 ? spareF * (f.output === 'rune' ? 400 : 150) : 0;
      if (val > bestVal) {
        bestVal = val;
        best = f;
      }
    }
    if (best) w.src = best.id;
    else if (this.g.world.jeweler && gemSpare >= 4) w.src = 'jeweler';
    else w.src = this.g.world.mason && spare >= 4 && (planks < 6 || spare >= planks / 3) ? 'mason' : 'saw';
    const fsrc = FACTORIES.find((f) => f.id === w.src);
    if (fsrc) this.go(w, fsrc.outPad.x, fsrc.outPad.z + 1.4);
    else if (w.src === 'jeweler') this.go(w, JEWEL_OUT_PILE.x - 0.3, JEWEL_OUT_PILE.z + 2.4);
    else if (w.src === 'mason') this.go(w, MASON_OUT_PILE.x - 0.3, MASON_OUT_PILE.z + 1.9);
    else this.go(w, SAW_OUT_PILE.x + 0.4, SAW_OUT_PILE.z + 1.3);
  }

  update(dt: number, time: number): void {
    const g = this.g;
    const s = g.save;
    for (const w of this.list) {
      w.speed01 = 0;
      if (w.dazed > 0) {
        w.dazed -= dt;
        if (w.dazed <= 0) {
          w.dazed = 0;
          w.safeUntil = g.time + DAZE.safe;
          w.pose.squash = 1;
        } else {
          if (Math.random() < dt * 4) g.particles.burst(w.pos.x, 0.9, w.pos.z, { count: 1, color: [0xffe14a, 0xffffff], speed: 0.7, up: 1.2, size: 0.1, life: 0.6, gravity: 0 });
          w.carrier.update(dt, 0, 0);
          w.pose.lie();
          continue;
        }
      }
      switch (w.state) {
        case 'idle':
          w.timer -= dt;
          if (w.timer <= 0) w.state = w.harvester ? 'seek' : 'toSaw';
          break;
        case 'seek': {
          if (isCamp(w.kind)) {
            this.crew.plan(w);
            break;
          }
          if (w.kind === 'fisher') {
            this.seekCatch(w);
            break;
          }
          // a tree yields at least 2 logs: deliver when there's no room for them
          if ((w.kind === 'miner' && !g.world.mason) || (w.kind === 'prospector' && !g.world.jeweler) || (w.kind === 'digger' && !this.digFactory(w))) {
            w.state = 'idle';
            w.timer = 2;
            w.why = 'Its building is not built yet';
            break;
          }
          // reassigned digger still holding the other factory's input: drop it off there first
          const held = w.kind === 'digger' ? this.carriedFactory(w) : null;
          const mismatch = !!held && held !== this.digFactory(w);
          if ((w.carrier.free < 2 || mismatch) && w.carrier.count > 0) {
            if (w.carrier.incoming > 0) break; // let in-flight logs land first
            w.state = 'deliver';
            const d = this.dropSpot(w);
            this.go(w, d.x, d.z);
            break;
          }
          const wantRock = w.kind === 'miner';
          const wantCrystal = w.kind === 'prospector';
          const fac = w.kind === 'digger' ? this.digFactory(w) : null;
          const wantKind = (k: string) => (fac ? k === fac.node : wantCrystal ? k === 'crystal' : wantRock ? k === 'rock' : !isMineral(k as NodeKind));
          const home = wantRock ? MASON_IN_PILE : wantCrystal ? JEWEL_IN_PILE : fac ? { x: fac.inPad.x, z: fac.inPad.z } : null;
          let best: ResNode | null = null;
          let bd = Infinity;
          for (const n of g.nodes.list) {
            if (n.state !== 'alive' || n.ancient || !wantKind(n.kind) || n.claimedBy >= 0) continue;
            if (!g.zoneOpen(n.zone)) continue;
            // prefer nodes near home so helpers don't wander forever
            let d = Math.hypot(n.x - w.pos.x, n.z - w.pos.z) + (home ? Math.hypot(n.x - home.x, n.z - home.z) : Math.hypot(n.x, n.z)) * 0.35;
            // miners stick to the quarry unless it's been mined out
            if (wantRock && n.zone !== 'quarry') d += 60;
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
          if (!best) {
            if (w.carrier.count > 0) {
              w.state = 'deliver';
              const d = this.dropSpot(w);
              this.go(w, d.x, d.z);
            } else {
              w.state = 'idle';
              w.timer = 1.5;
              w.why = wantRock ? 'Waiting for rocks to grow back' : wantCrystal ? 'Waiting for crystals to grow back' : fac ? `Waiting for ${fac.input === 'ore' ? 'gold ore' : fac.input} to grow back` : 'Waiting for trees to grow back';
            }
            break;
          }
          best.claimedBy = w.id;
          w.target = best;
          const a = Math.atan2(w.pos.z - best.z, w.pos.x - best.x);
          this.go(w, best.x + Math.cos(a) * (best.radius + 0.6), best.z + Math.sin(a) * (best.radius + 0.6));
          w.state = 'walk';
          break;
        }
        case 'go':
        case 'do':
          this.crew.update(w, dt);
          break;
        case 'walk': {
          const t = w.target;
          if (!t || t.state !== 'alive') {
            if (t && t.claimedBy === w.id) t.claimedBy = -1;
            w.target = null;
            w.state = 'seek';
            break;
          }
          const dd = Math.hypot(t.x - w.pos.x, t.z - w.pos.z) - t.radius;
          if (dd < 0.95 || this.follow(w, dt, 0.3)) {
            w.state = 'chop';
            w.timer = 0.15;
          }
          break;
        }
        case 'chop': {
          const t = w.target;
          if (!t || t.state !== 'alive') {
            w.swingT = -1;
            w.target = null;
            w.state = 'seek';
            break;
          }
          w.yaw = angleLerp(w.yaw, Math.atan2(t.x - w.pos.x, t.z - w.pos.z), damp(12, dt));
          if (w.swingT < 0) {
            w.timer -= dt;
            if (w.timer <= 0) {
              w.swingT = 0;
              w.swingHit = false;
            }
          } else {
            w.swingT += dt / WORKER.swingTime;
            if (!w.swingHit && w.swingT >= 0.55) {
              w.swingHit = true;
              g.hitNode(t, WORKER.power * g.crewPower, w.pos, w);
            }
            if (w.swingT >= 1) {
              w.swingT = -1;
              w.timer = 0.12;
            }
          }
          break;
        }
        case 'deliver':
          if (this.follow(w, dt)) {
            w.state = 'unload';
            w.timer = 0.1;
          }
          break;
        case 'unload': {
          const miner = w.kind === 'miner';
          const pros = w.kind === 'prospector';
          const dig = w.kind === 'digger' ? (this.carriedFactory(w) ?? this.digFactory(w)) : null;
          const pile = dig ? { x: dig.inPad.x, z: dig.b.z + 2.4 } : pros ? JEWEL_IN_PILE : miner ? MASON_IN_PILE : SAW_IN_PILE;
          w.yaw = angleLerp(w.yaw, Math.atan2(pile.x - w.pos.x, pile.z - w.pos.z), damp(10, dt));
          w.timer -= dt;
          if (w.timer > 0) break;
          w.timer = 0.13;
          if (w.carrier.count === 0) {
            w.state = 'seek';
            break;
          }
          if (dig) {
            if (!g.factories.canAccept(dig.id)) break;
            const it = w.carrier.take([dig.input], this.tmp);
            if (it) g.factories.deposit(dig.id, this.tmp.clone());
            else {
              const other = w.carrier.take(CARRY_TYPES, this.tmp);
              if (other) g.pickups.spawn(other, this.tmp.x, this.tmp.y, this.tmp.z);
            }
            break;
          }
          if (pros ? s.jewelIn + g.jewelInIncoming >= g.caps.jewelIn : miner ? s.masonIn + g.masonInIncoming >= g.caps.masonIn : s.sawIn + g.sawInIncoming >= g.caps.sawIn) break;
          const item = w.carrier.take([pros ? 'crystal' : miner ? 'stone' : 'log'], this.tmp);
          if (!item) {
            // anything else: just drop it on the ground
            const other = w.carrier.take(CARRY_TYPES, this.tmp);
            if (other) g.pickups.spawn(other, this.tmp.x, this.tmp.y, this.tmp.z);
            break;
          }
          if (pros) g.depositToJeweler(this.tmp);
          else if (miner) g.depositToMason(this.tmp);
          else g.depositToSaw(this.tmp);
          break;
        }
        case 'toSaw':
          if (w.path.length === 0) this.pickSource(w);
          if (this.follow(w, dt)) {
            w.state = 'load';
            w.timer = 0.2;
            w.stuckT = 0;
          }
          break;
        case 'load': {
          const fromMason = w.src === 'mason';
          const fromJewel = w.src === 'jeweler';
          const fromFac = FACTORIES.find((f) => f.id === w.src) ?? null;
          const pile = fromFac ? { x: fromFac.outPad.x, z: fromFac.b.z + 2.4 } : fromJewel ? JEWEL_OUT_PILE : fromMason ? MASON_OUT_PILE : SAW_OUT_PILE;
          w.yaw = angleLerp(w.yaw, Math.atan2(pile.x - w.pos.x, pile.z - w.pos.z), damp(10, dt));
          w.timer -= dt;
          w.stuckT += dt;
          if (w.timer > 0) break;
          w.timer = 0.15;
          // what the Grand Offering still asks for stays there for the player
          const avail = fromFac ? g.factories.slot(fromFac.id).out - g.ascension.keep(fromFac.output, g.factories.caps(fromFac).out) : fromJewel ? s.jewelOut - g.ascension.keep('gem', g.caps.jewelOut) : fromMason ? s.masonOut - g.ascension.keep('brick', g.caps.masonOut) : s.sawOut - g.ascension.keep('plank', g.caps.sawOut);
          if (w.carrier.free > 0 && avail > 0) {
            if (fromFac) g.factories.take(fromFac.id, w.carrier);
            else if (fromJewel) g.takeGemFromJeweler(w.carrier);
            else if (fromMason) g.takeBrickFromMason(w.carrier);
            else g.takePlankFromSaw(w.carrier);
            w.stuckT = 0;
          } else if (w.carrier.count === 0 && w.stuckT > 3) {
            // nothing here for a while: re-evaluate which pile to serve
            w.stuckT = 0;
            w.state = 'toSaw';
            w.path = [];
          } else if (w.carrier.free <= 0 || (w.carrier.count > 0 && w.stuckT > 2.5)) {
            if (w.carrier.incoming === 0) this.goSell(w);
          }
          break;
        }
        case 'toMarket':
          if (this.follow(w, dt)) {
            w.state = 'sell';
            w.timer = 0.1;
          }
          break;
        case 'sell': {
          w.yaw = angleLerp(w.yaw, Math.PI, damp(10, dt));
          w.timer -= dt;
          if (w.timer > 0) break;
          w.timer = 0.12;
          if (w.carrier.count === 0) {
            w.state = w.harvester ? 'seek' : 'toSaw';
            w.path = [];
            break;
          }
          if (s.marketStock.length + g.marketIncoming >= g.caps.market) break;
          const item = w.carrier.take(CARRY_TYPES, this.tmp);
          if (item) {
            g.depositToMarket(item, this.tmp);
            if (w.kind === 'carrier') g.atlas.tip(item);
          }
          break;
        }
      }
      // harvesters vacuum up loose logs / stones nearby
      if (w.kind === 'supplier') {
        if ((w.state === 'walk' || w.state === 'chop') && w.want && w.carrier.free > 0) g.collectPickups(w.pos, w.carrier, 1.4, PICK[w.want] ?? NONE);
      } else if (w.harvester && !isCamp(w.kind) && w.carrier.free > 0) g.collectPickups(w.pos, w.carrier, 1.4, w.kind === 'digger' ? [this.digFactory(w)?.input ?? 'ore'] : LOOSE[w.kind]);

      // stuck detection while walking: re-path
      if (w.speed01 > 0) {
        const moved = Math.hypot(w.pos.x - w.lastX, w.pos.z - w.lastZ);
        if (moved < 0.4 * dt) {
          w.stuckT += dt;
          if (w.stuckT > 1.2) {
            w.stuckT = 0;
            // sidestep then re-plan
            const a = Math.random() * Math.PI * 2;
            g.moveAgent(w.pos, w.pos.x + Math.cos(a) * 0.5, w.pos.z + Math.sin(a) * 0.5, 0.32, null);
            if (w.target && w.target.claimedBy === w.id) w.target.claimedBy = -1;
            w.target = null;
            w.path = [];
            w.why = '';
            if (w.harvester) w.state = 'seek';
            else if (w.carrier.count > 0) this.goSell(w);
            else w.state = 'toSaw';
          }
        } else if (w.state !== 'load') w.stuckT = 0;
      }
      w.lastX = w.pos.x;
      w.lastZ = w.pos.z;

      w.pose.swing = w.swingT;
      w.carrier.yaw = w.yaw;
      const vx = Math.sin(w.yaw) * w.speed01 * WORKER.speed * g.crewSpeed;
      const vz = Math.cos(w.yaw) * w.speed01 * WORKER.speed * g.crewSpeed;
      w.carrier.update(dt, vx, vz);
      w.pose.animate(dt, w.speed01, time);
    }
  }

  render(time: number): void {
    this.bodies.begin(this.g.camera);
    for (const w of this.list) {
      this.bodies.push(w.kind, w.pos, w.yaw, w.pose);
      w.carrier.render(this.g.items, time, this.tmp);
      if (w.cash > 0) this.crew.renderCash(w, time);
    }
    this.bodies.end();
  }
}
