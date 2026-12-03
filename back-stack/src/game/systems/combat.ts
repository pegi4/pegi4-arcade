// Goblin/bandit waves, refillable arrow & catapult towers, projectiles.
// Goblins raid a pile (planks, logs, market stock, gold, bricks), carry the
// loot on their backs and run; walls stop them until they're bashed down.
import * as THREE from 'three';
import { BOSS, DRAGON, ITEM_HEIGHT, KILL_COINS, TOWER, waveChest, type CarryType, type TowerKind } from '../config';
import { COIN_PILE, MASON_OUT_PILE, SAW_IN_PILE, SAW_OUT_PILE } from './economy';
import { Humanoid } from '../entities/humanoid';
import { BUILDINGS, ZONES, ammoPad, findPath } from '../world/layout';
import { buildTower } from '../world/meshes';
import type { Wall } from './walls';
import type { Game } from '../Game';
import { AFFIX, ELITE, SCALE_FROM, SIEGE, WARLORD, type Affix, eliteChance, waveDmgMul, waveHpMul } from '../war';
import { Rings } from '../fx/rings';
import { angleLerp, bezier, damp, fmt } from '../util';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  rig: Humanoid;
  scale: number;
  reach: number;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  state: 'march' | 'chase' | 'flee' | 'bash' | 'dying';
  path: Array<{ x: number; z: number }>;
  repath: number;
  attackT: number;
  swingT: number;
  kx: number;
  kz: number;
  stolen: number;
  dieT: number;
  home: { x: number; z: number };
  spawnT: number;
  lastX: number;
  lastZ: number;
  stuckT: number;
  gone: boolean;
  /** Pile this enemy is going to raid. */
  target: RaidTarget;
  retargets: number;
  /** Items carried off (dropped when killed, lost if it escapes). */
  loot: CarryType[];
  /** Wall currently being bashed. */
  wall: string | null;
  fleeing: boolean;
  /** Seconds spent bashing the current wall (they give up eventually). */
  bashT: number;
  elite: Affix | null;
  /** Half of a fallen Splitter. */
  small: boolean;
  /** Siege: reached the camp and now goes for the player, wherever that is. */
  hunt: boolean;
  warlord: boolean;
  /** Called by the Elder Dragon: no part of the wave, pays nothing. */
  minion: boolean;
  /** Warlord: calls for help already made. */
  addsCalled: number;
  /** Warlord: seconds to the next slam; seconds into the current one (-1 = none). */
  slamT: number;
  slamming: number;
}

/** What the running wave is made of. */
export interface WaveCtx {
  n: number;
  hpMul: number;
  dmgMul: number;
  siege: boolean;
}

/** Something a Bomber left behind. */
interface Bomb {
  x: number;
  z: number;
  t: number;
  dmg: number;
  playerDmg: number;
}

interface SpawnOpts {
  at?: { x: number; z: number };
  elite?: Affix | null;
  small?: boolean;
  warlord?: boolean;
  /** HP of a minion. */
  minion?: number;
}

type RaidKind = 'sawOut' | 'sawIn' | 'market' | 'coins' | 'masonOut' | 'fire';
interface RaidTarget {
  kind: RaidKind;
  x: number;
  z: number;
}

/** Stand-off point in front of a pile, nudged towards the camp centre. */
function approach(x: number, z: number, d = 1.3): { x: number; z: number } {
  const l = Math.hypot(x, z) || 1;
  return { x: x - (x / l) * d, z: z - (z / l) * d };
}

const RAID_SPOT: Record<RaidKind, { x: number; z: number }> = {
  sawOut: approach(SAW_OUT_PILE.x, SAW_OUT_PILE.z),
  sawIn: approach(SAW_IN_PILE.x, SAW_IN_PILE.z, 1.6),
  market: { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z - 0.4 },
  coins: approach(COIN_PILE.x, COIN_PILE.z, 2.6),
  masonOut: { x: MASON_OUT_PILE.x, z: MASON_OUT_PILE.z + 1.6 },
  fire: { x: BUILDINGS.campfire.x, z: BUILDINGS.campfire.z },
};

const LOOT_CAP = { goblin: 3, bandit: 6, boss: 20, treasure: 0 } as const;
const WALL_DMG = { goblin: 2, bandit: 5, boss: 14, treasure: 0 } as const;
/** Seconds a Treasure Goblin sticks around before vanishing. */
const TREASURE_LIFE = 30;

export type EnemyKind = 'goblin' | 'bandit' | 'boss' | 'treasure';

const ENEMY_STYLE = {
  goblin: { skin: 0x7bc043, shirt: 0x8a5a2e, pants: 0x5b4636, ears: true, tool: 'club', scale: 0.82, hat: 0x6b4226, hatKind: 'none' },
  bandit: { skin: 0x6aa83a, shirt: 0x4a4a5a, pants: 0x2b2b35, ears: true, tool: 'club', scale: 1.12, hat: 0x8b1e1e, hatKind: 'hood', belly: true },
  boss: { skin: 0x5f9a2e, shirt: 0x6b2a8a, pants: 0x2b2b35, ears: true, tool: 'club', scale: BOSS.scale, hat: 0xffc93c, hatKind: 'crown', belly: true },
  treasure: { skin: 0x9ad04a, shirt: 0xffc93c, pants: 0x8a5a00, ears: true, tool: 'sack', scale: 0.9, hat: 0xffe27a, hatKind: 'cap', backpack: true },
} as const;

/** Numbers per kind; `n` is the wave. */
const ENEMY_DEF: Record<EnemyKind, { hp: (n: number) => number; speed: number; jitter: number; dmg: number; knock: number; coins: number; worth: number; reach: number }> = {
  goblin: { hp: (n) => 3 + n * 1.3, speed: 2.5, jitter: 0.5, dmg: 1, knock: 6, coins: 2, worth: 1, reach: 1.15 },
  bandit: { hp: (n) => 10 + n * 3, speed: 1.8, jitter: 0, dmg: 3, knock: 3, coins: 5, worth: 1, reach: 1.15 },
  boss: { hp: (n) => BOSS.baseHp + n * BOSS.hpPerWave, speed: BOSS.speed, jitter: 0, dmg: BOSS.dmg, knock: 0.8, coins: 24, worth: 3, reach: 1.75 },
  treasure: { hp: (n) => 8 + n * 2.5, speed: 3.4, jitter: 0, dmg: 0, knock: 6, coins: 0, worth: 0, reach: 1.15 },
};
/** Enemies on the map at once: the rest of the wave waits its turn. */
const MAX_ALIVE = 40;
/** Shots a tower makes up for in one frame. */
const MAX_VOLLEY = 3;

export interface Tower {
  slot: number;
  kind: TowerKind;
  group: THREE.Group;
  head: THREE.Object3D;
  arm?: THREE.Object3D;
  x: number;
  z: number;
  cooldown: number;
  fireAnim: number;
  padX: number;
  padZ: number;
}

interface Projectile {
  kind: 'arrow' | 'rock';
  from: THREE.Vector3;
  to: THREE.Vector3;
  target: Enemy | null;
  t: number;
  dur: number;
  dmg: number;
  splash: number;
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  /** Dragon shots: re-aim each frame and apply damage on arrival. */
  track?: (out: THREE.Vector3) => void;
  onHit?: () => void;
}

export class Combat {
  enemies: Enemy[] = [];
  towers: Tower[] = [];
  private projectiles: Projectile[] = [];
  private spawnQueue: EnemyKind[] = [];
  private spawnT = 0;
  waveActive = false;
  private nextId = 1;
  private pool: Record<EnemyKind, Humanoid[]> = { goblin: [], bandit: [], boss: [], treasure: [] };
  private treasureT = 75;
  private tmp = new THREE.Vector3();
  private ctrl = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private warned = false;
  private waveKills = 0;
  private waveKings = 0;
  /** Elites brought down this wave (their dust is paid when it ends). */
  private waveElites = 0;
  private ctx: WaveCtx = { n: 1, hpMul: 1, dmgMul: 1, siege: false };
  /** Siege: elites still to come this wave. */
  private elitesDue = 0;
  private bombs: Bomb[] = [];
  /** Ground markers (flushed in render()). */
  rings: Rings;
  private waveEscaped = 0;
  /** Waves in a row without a thief getting away. */
  private cleanStreak = 0;
  private waveRepelled = 0;
  private waveTimedOut = 0;
  private waveStolen = 0;
  private waveLootLost = 0;
  private sepBuf: number[] = [];
  private raidWarned = false;
  private static UNIT_Z = new THREE.Vector3(0, 0, 1);
  private static ONE = new THREE.Vector3(1, 1, 1);

  constructor(private g: Game) {
    this.rings = new Rings(g.scene);
    this.ctx.n = g.save.wave + 1;
  }

  get enemiesLeft(): number {
    return this.enemies.filter((e) => e.state !== 'dying' && e.kind !== 'treasure' && !e.minion).length + this.spawnQueue.length;
  }

  /** A shiny goblin with a sack of gold that runs from you. Catch it for a jackpot. */
  spawnTreasure(): boolean {
    if (this.enemies.some((e) => e.kind === 'treasure')) return false;
    this.spawn('treasure');
    // pop it up somewhere close enough to chase
    const e = this.enemies[this.enemies.length - 1];
    const p = this.g.player.pos;
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = 10 + Math.random() * 5;
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      if (!this.g.walkable(x, z, 0.6)) continue;
      e.pos.set(x, 0, z);
      e.home = { x, z };
      e.lastX = x;
      e.lastZ = z;
      e.path = [];
      break;
    }
    this.g.particles.burst(e.pos.x, 0.8, e.pos.z, { count: 30, color: [0xffe14a, 0xffffff, 0x9ad04a], speed: 4, up: 6, size: 0.14 });
    this.g.toast('💰 A Treasure Goblin appeared! Catch it before it escapes!');
    this.g.sfx.combo(6);
    return true;
  }

  /** Remove a treasure goblin without counting anything (timed out / wave start). */
  private vanish(e: Enemy, i: number, msg: string): void {
    const g = this.g;
    g.particles.burst(e.pos.x, 0.8, e.pos.z, { count: 24, color: [0xffe14a, 0xffffff, 0x9ad04a], speed: 4, up: 5, size: 0.13 });
    g.overlayText(e.pos, msg, 'info', 2);
    this.remove(e, i);
  }

  /** Off the map: the rig goes back to its pool looking like new. */
  private remove(e: Enemy, i: number): void {
    e.gone = true;
    e.state = 'dying';
    for (const p of this.projectiles) if (p.target === e) p.target = null;
    this.g.scene.remove(e.rig.root);
    e.rig.root.rotation.z = 0;
    e.rig.material.color.setHex(0xffffff);
    this.pool[e.kind].push(e.rig);
    this.enemies.splice(i, 1);
  }

  addTower(slot: number, kind: TowerKind, x: number, z: number, animate: boolean): Tower {
    const built = buildTower(kind);
    built.group.position.set(x, 0, z);
    built.group.rotation.y = Math.atan2(-x, -z);
    this.g.scene.add(built.group);
    const { x: padX, z: padZ } = ammoPad(slot, x, z);
    const t: Tower = { slot, kind, group: built.group, head: built.head, arm: built.arm, x, z, cooldown: 0, fireAnim: 0, padX, padZ };
    this.towers.push(t);
    this.g.addCollider(x, z, kind === 'arrow' ? 1.0 : 1.1);
    if (animate) this.g.world.popIn(built.group);
    return t;
  }

  /** The next wave: its timer ran out, or the player called it. */
  startWave(called = false): void {
    const s = this.g.save;
    const n = s.wave + 1;
    if (!called) this.g.war.timedOut();
    const goblins = Math.min(26, 2 + n * 2);
    const bandits = n >= 3 ? Math.min(10, Math.floor((n - 1) / 2)) : 0;
    const boss = n % BOSS.every === 0;
    this.begin({ n, hpMul: waveHpMul(n, s.scaleFrom), dmgMul: waveDmgMul(n, s.scaleFrom), siege: false });
    // the king shows up mid-wave, with one more king every 5 boss waves
    this.fillQueue(goblins, bandits, boss ? 1 + Math.floor(n / (BOSS.every * 5)) : 0);
    this.g.sfx.horn();
    // one dragon per 10th wave, ever (a reload mid-wave can't summon another hoard)
    if (n % DRAGON.every === 0 && s.dragonWave < n) this.dragonIn(n, 6);
    else this.g.toast(boss ? `Wave ${n}: the Goblin King is coming!` : `Wave ${n}! Goblins incoming!`);
    this.g.shake(boss ? 0.5 : 0.25);
  }

  private dragonIn(n: number, secs: number): void {
    // never into a siege
    this.g.addTimer(secs, () => (this.g.siege.active ? this.dragonIn(n, 5) : this.g.dragon.spawn(n)));
  }

  private begin(ctx: WaveCtx): void {
    this.ctx = ctx;
    this.spawnQueue = [];
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].kind === 'treasure' && this.enemies[i].state !== 'dying') this.vanish(this.enemies[i], i, 'Poof!');
    this.spawnT = 0.5;
    this.elitesDue = 0;
    this.waveActive = true;
    this.warned = false;
    this.waveKills = 0;
    this.waveKings = 0;
    this.waveElites = 0;
    this.waveEscaped = 0;
    this.waveStolen = 0;
    this.waveLootLost = 0;
    this.waveRepelled = 0;
    this.waveTimedOut = 0;
    this.raidWarned = false;
  }

  private fillQueue(goblins: number, bandits: number, kings: number): void {
    const q = this.spawnQueue;
    for (let i = 0; i < goblins; i++) q.push('goblin');
    for (let i = 0; i < bandits; i++) q.splice(Math.floor(Math.random() * q.length), 0, 'bandit');
    for (let i = 0; i < kings; i++) q.splice(Math.floor(q.length / 2), 0, 'boss');
  }

  // ---- sieges (systems/siege.ts runs them; the field is ours)

  openSiege(ctx: WaveCtx): void {
    this.begin(ctx);
  }

  siegeWave(elites: number): void {
    this.fillQueue(SIEGE.goblins, SIEGE.bandits, SIEGE.kings);
    this.elitesDue = elites;
    this.spawnT = 0.5;
    this.g.sfx.horn();
  }

  siegeWarlord(): void {
    this.spawn('boss', { warlord: true });
  }

  /** Two kings at the Elder Dragon's side: they go straight for the player. */
  elderKings(x: number, z: number, hp: number): void {
    for (const dx of [-3, 3]) {
      const at = this.g.walkable(x + dx, z, 0.6) ? { x: x + dx, z } : { x: this.g.player.pos.x + dx, z: this.g.player.pos.z };
      this.spawn('boss', { at, minion: hp }).hunt = true;
    }
  }

  /** The Elder flew off: so do the kings it called. */
  dismissKings(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].hunt && this.enemies[i].minion && this.enemies[i].state !== 'dying') this.vanish(this.enemies[i], i, 'Gone!');
  }

  warlord(): Enemy | null {
    for (const e of this.enemies) if (e.warlord && e.state !== 'dying') return e;
    return null;
  }

  /** The siege is over: whoever is left runs off. */
  closeSiege(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.state === 'dying' || e.kind === 'treasure') continue;
      this.g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: 10, color: [0x5a8a3a, 0xffffff], speed: 3, up: 4, size: 0.13 });
      this.remove(e, i);
    }
    this.bombs.length = 0;
    this.spawnQueue = [];
    this.elitesDue = 0;
    this.waveActive = false;
    this.warned = false;
    this.ctx = { n: this.g.save.wave + 1, hpMul: 1, dmgMul: 1, siege: false };
  }

  /** Shove everyone away from a point. */
  repel(p: THREE.Vector3, range: number): void {
    for (const e of this.enemies) {
      if (e.state === 'dying' || e.kind === 'treasure') continue;
      const dx = e.pos.x - p.x;
      const dz = e.pos.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > range) continue;
      const k = e.kind === 'boss' ? 10 : 34;
      e.kx += (dx / d) * k;
      e.kz += (dz / d) * k;
    }
    this.g.particles.burst(p.x, 0.5, p.z, { count: 40, color: [0xffffff, 0x9dff8a], speed: 9, up: 3, size: 0.15, life: 0.6 });
    this.g.sfx.boom();
  }

  private spawnPoint(within = Infinity): { x: number; z: number } {
    // choose an outer edge of an open zone, preferring far ones
    const open = ZONES.filter((z) => this.g.zoneOpen(z.id) && z.spawnEdges.length);
    let cands: Array<{ x: number; z: number; w: number }> = [];
    for (const z of open) {
      for (const e of z.spawnEdges) {
        // skip edges that touch another open zone
        for (let i = 0; i < 6; i++) {
          const f = (i + 0.5) / 6;
          let x = 0;
          let zz = 0;
          const r = z.rect;
          if (e === 'n') { x = r.x0 + (r.x1 - r.x0) * f; zz = r.z0 + 0.6; }
          if (e === 's') { x = r.x0 + (r.x1 - r.x0) * f; zz = r.z1 - 0.6; }
          if (e === 'w') { x = r.x0 + 0.6; zz = r.z0 + (r.z1 - r.z0) * f; }
          if (e === 'e') { x = r.x1 - 0.6; zz = r.z0 + (r.z1 - r.z0) * f; }
          // must not lie inside another open zone (shared edges)
          let shared = false;
          for (const o of open) {
            if (o.id === z.id || o.id === 'bridge') continue;
            const rr = o.rect;
            if (x >= rr.x0 - 1 && x <= rr.x1 + 1 && zz >= rr.z0 - 1 && zz <= rr.z1 + 1) shared = true;
          }
          if (shared) continue;
          // once the bridge exists, raiders from the east come over it (through the gate)
          if (z.id === 'camp' && e === 'e' && (Math.abs(zz) < 3 || this.g.zoneOpen('quarry'))) continue;
          // far edges are preferred, but capped so the huge map doesn't send every raid on a long march
          const dist = Math.min(30, Math.hypot(x, zz));
          cands.push({ x, z: zz, w: dist * dist });
        }
      }
    }
    const close = within < Infinity ? cands.filter((c) => Math.hypot(c.x, c.z) < within) : cands;
    if (close.length) cands = close;
    if (!cands.length) return { x: 0, z: -11 };
    const total = cands.reduce((a, c) => a + c.w, 0);
    let r = Math.random() * total;
    for (const c of cands) {
      r -= c.w;
      if (r <= 0) return c;
    }
    return cands[cands.length - 1];
  }

  private eliteAlive(): number {
    let n = 0;
    for (const e of this.enemies) if (e.elite && e.state !== 'dying') n++;
    return n;
  }

  /** Is the next goblin or bandit an elite? (`left`: how many of them are still to come, this one included.) */
  private rollElite(left: number): Affix | null {
    const chance = this.ctx.siege ? this.elitesDue / Math.max(1, left) : eliteChance(this.ctx.n, this.g.save.rush);
    if (Math.random() >= chance || this.eliteAlive() >= ELITE.maxAlive) return null;
    this.elitesDue = Math.max(0, this.elitesDue - 1);
    return this.g.war.randomAffix();
  }

  private spawnNext(): void {
    const left = this.spawnQueue.filter((k) => k !== 'boss').length;
    const kind = this.spawnQueue.shift()!;
    this.spawn(kind, { elite: kind === 'goblin' || kind === 'bandit' ? this.rollElite(left) : null });
  }

  private spawn(kind: EnemyKind, o: SpawnOpts = {}): Enemy {
    const { ctx } = this;
    const wave = kind !== 'treasure';
    const def = ENEMY_DEF[kind];
    const elite = o.elite ?? null;
    const small = !!o.small;
    const warlord = !!o.warlord;
    const sp = o.at ?? this.spawnPoint(ctx.siege ? SIEGE.range : undefined);
    const style = ENEMY_STYLE[kind];
    const scale = warlord ? WARLORD.scale : style.scale * (elite ? ELITE.size : 1) * (small ? 0.7 : 1);
    const rig = this.pool[kind].pop() ?? new Humanoid({ ...style });
    rig.root.visible = true;
    rig.root.scale.setScalar(scale);
    rig.material.color.setHex(elite ? AFFIX[elite].tint : warlord ? 0xff9a8a : 0xffffff);
    this.g.scene.add(rig.root);
    const hp = o.minion ?? def.hp(wave ? ctx.n : this.g.save.wave + 1) * (wave ? ctx.hpMul : 1) * (elite ? ELITE.hp : 1) * (small ? 0.5 : 1) * (warlord ? WARLORD.hp : 1);
    if (kind === 'boss') {
      this.g.sfx.horn();
      this.g.shake(0.4);
    }
    const target = ctx.siege ? this.campTarget() : this.pickTarget(kind, sp.x, null);
    const e: Enemy = {
      target,
      retargets: 0,
      loot: [],
      wall: null,
      fleeing: false,
      bashT: 0,
      id: this.nextId++,
      kind,
      rig,
      scale,
      reach: warlord ? WARLORD.reach : def.reach,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      yaw: Math.atan2(-sp.x, -sp.z),
      hp,
      maxHp: hp,
      speed: (warlord ? WARLORD.speed : def.speed + Math.random() * def.jitter) * (elite === 'swift' ? 1.6 : 1) * (small ? 1.2 : 1),
      dmg: def.dmg * (wave ? ctx.dmgMul : 1) * (elite ? ELITE.dmg : 1),
      state: 'march',
      path: findPath(sp.x, sp.z, target.x, target.z),
      repath: 0,
      attackT: 0.6,
      swingT: -1,
      kx: 0,
      kz: 0,
      stolen: 0,
      dieT: 0,
      home: sp,
      spawnT: 0,
      lastX: sp.x,
      lastZ: sp.z,
      stuckT: 0,
      gone: false,
      elite,
      small,
      hunt: false,
      warlord,
      minion: o.minion !== undefined,
      addsCalled: 0,
      slamT: 2.5,
      slamming: -1,
    };
    this.enemies.push(e);
    this.g.particles.burst(sp.x, 0.6, sp.z, { count: 14, color: [0x5a8a3a, 0x3d6b2a, 0x8a5a2e], speed: 3, up: 4, size: 0.14 });
    if (elite) this.g.war.introduce(elite);
    return e;
  }

  /** Siege: straight for the middle of the camp. */
  private campTarget(): RaidTarget {
    return { kind: 'fire', x: (Math.random() - 0.5) * 3, z: 2 + (Math.random() - 0.5) * 2 };
  }

  /** Weighted pick of a pile worth raiding; the campfire (gold) is the fallback. */
  private pickTarget(kind: EnemyKind, fromX: number, skip: RaidKind | null): RaidTarget {
    const s = this.g.save;
    const boss = kind === 'boss' ? 3 : 1;
    const opts: Array<[RaidKind, number]> = [];
    if (s.sawOut > 0) opts.push(['sawOut', 3]);
    if (s.sawIn > 2) opts.push(['sawIn', 2]);
    if (s.marketStock.length > 0) opts.push(['market', 3 * boss]);
    if (s.coinPile >= 5) opts.push(['coins', 3 * boss]);
    // the brick yard sits outside the walls: only raided from the quarry side
    if (this.g.world.mason && s.masonOut > 0 && fromX > 20) opts.push(['masonOut', 2]);
    opts.push(['fire', 1]);
    const live = opts.filter(([k]) => k !== skip);
    let r = Math.random() * live.reduce((a, [, w]) => a + w, 0);
    let pick: RaidKind = 'fire';
    for (const [k, w] of live) {
      r -= w;
      if (r <= 0) {
        pick = k;
        break;
      }
    }
    const spot = RAID_SPOT[pick];
    return { kind: pick, x: spot.x + (Math.random() - 0.5) * 0.8, z: spot.z + (Math.random() - 0.5) * 0.8 };
  }

  /** Grab what the target pile has; returns how many things were taken. */
  private raid(e: Enemy): number {
    const g = this.g;
    const s = g.save;
    const cap = LOOT_CAP[e.kind];
    let took = 0;
    let what = '';
    const grab = (type: CarryType, n: number) => {
      for (let i = 0; i < n; i++) e.loot.push(type);
      took += n;
      what = `${n} ${type}${n > 1 ? 's' : ''}`;
    };
    switch (e.target.kind) {
      case 'sawOut': {
        const n = Math.min(cap, s.sawOut);
        s.sawOut -= n;
        grab('plank', n);
        break;
      }
      case 'sawIn': {
        const n = Math.min(cap, s.sawIn);
        s.sawIn -= n;
        grab('log', n);
        break;
      }
      case 'masonOut': {
        const n = Math.min(cap, s.masonOut);
        s.masonOut -= n;
        grab('brick', n);
        break;
      }
      case 'market': {
        const n = Math.min(cap, s.marketStock.length);
        const taken = s.marketStock.splice(s.marketStock.length - n, n);
        for (const t of taken) e.loot.push(t);
        took += n;
        what = `${n} item${n > 1 ? 's' : ''} from the market`;
        break;
      }
      case 'coins': {
        const n = Math.floor(Math.min(s.coinPile, cap * 6));
        s.coinPile -= n;
        e.stolen += n;
        took += n;
        what = `${n} gold`;
        break;
      }
      case 'fire': {
        const n = Math.floor(Math.min(s.gold, (4 + (s.wave + 1) * 2) * (e.kind === 'boss' ? 10 : 1)));
        s.gold -= n;
        e.stolen += n;
        took += n;
        what = `${n} gold`;
        break;
      }
    }
    if (took > 0) {
      g.overlayText(e.pos, `-${what}`, 'bad', 2.2 * e.scale);
      g.sfx.hurt();
      e.rig.squash = 1;
      if (!this.raidWarned && Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) > 8) {
        this.raidWarned = true;
        g.toast(`Goblins stole ${what}! Catch them before they escape`);
      }
    }
    return took;
  }

  /** Damage an enemy (from player, tower or splash). */
  damage(e: Enemy, dmg: number, fromX: number, fromZ: number, byPlayer: boolean, crit = false): void {
    if (e.state === 'dying') return;
    if (!byPlayer && (e.kind === 'treasure' || e.elite === 'gilded')) return;
    if (byPlayer) dmg *= this.g.war.blade();
    else if (e.elite === 'stone') dmg *= 0.5;
    this.hit(e, dmg, fromX, fromZ, byPlayer, crit);
  }

  /** A living Banner close by (they don't cover each other). */
  private bannered(e: Enemy): boolean {
    if (e.elite === 'banner') return false;
    for (const o of this.enemies) {
      if (o.elite !== 'banner' || o.state === 'dying') continue;
      if ((o.pos.x - e.pos.x) ** 2 + (o.pos.z - e.pos.z) ** 2 < ELITE.bannerRange ** 2) return true;
    }
    return false;
  }

  private hit(e: Enemy, dmg: number, fromX: number, fromZ: number, byPlayer: boolean, crit: boolean): void {
    const shielded = this.bannered(e);
    if (shielded) dmg *= 0.5;
    e.hp -= dmg;
    e.rig.flash();
    const dx = e.pos.x - fromX;
    const dz = e.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    const kb = ENEMY_DEF[e.kind].knock * (e.warlord ? 0.3 : e.elite ? 0.6 : 1);
    e.kx += (dx / l) * kb;
    e.kz += (dz / l) * kb;
    this.g.particles.burst(e.pos.x, 0.9, e.pos.z, { count: 6, color: shielded ? [0xff5ad0, 0xffffff] : [0xffffff, 0xffe14a], speed: 3, up: 3, size: 0.09, life: 0.35 });
    this.g.overlayText(e.pos, `-${fmt(Math.max(1, Math.round(dmg)))}`, 'bad', 1.6);
    if (byPlayer) this.g.shake(0.12);
    this.g.sfx.hit();
    if (e.hp <= 0) this.kill(e, byPlayer, crit);
    else if (e.warlord) this.callAdds(e);
  }

  /** The Warlord calls for help as he weakens. */
  private callAdds(e: Enemy): void {
    while (e.addsCalled < WARLORD.addsAt.length && e.hp <= e.maxHp * WARLORD.addsAt[e.addsCalled]) {
      e.addsCalled++;
      this.g.toast('👹 The Warlord calls for help!');
      this.g.sfx.horn();
      for (let i = 0; i < WARLORD.adds; i++) {
        const a = (i / WARLORD.adds) * Math.PI * 2;
        const x = e.pos.x + Math.cos(a) * 3;
        const z = e.pos.z + Math.sin(a) * 3;
        const add = this.spawn('goblin', { at: this.g.walkable(x, z) ? { x, z } : { x: e.pos.x, z: e.pos.z } });
        add.hunt = e.hunt;
      }
    }
  }

  /** What a Bomber leaves behind: a fuse, a red circle, a bang. */
  private updateBombs(dt: number): void {
    const g = this.g;
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.t += dt;
      if (b.t < ELITE.fuse) continue;
      this.bombs.splice(i, 1);
      g.sfx.boom();
      g.particles.burst(b.x, 0.5, b.z, { count: 34, color: [0xff6a00, 0xffc93c, 0x4a4040, 0xffffff], speed: 8, up: 7, size: 0.18, life: 0.8 });
      if (Math.hypot(g.player.pos.x - b.x, g.player.pos.z - b.z) < 16) g.shake(0.35);
      // whoever it takes along may push new enemies: only the ones standing now are hit
      for (let k = 0, n = this.enemies.length; k < n; k++) {
        const e = this.enemies[k];
        if (e.state === 'dying' || e.kind === 'treasure') continue;
        if (Math.hypot(e.pos.x - b.x, e.pos.z - b.z) < ELITE.blastRange) this.hit(e, b.dmg, b.x, b.z, false, false);
      }
      if (Math.hypot(g.player.pos.x - b.x, g.player.pos.z - b.z) < ELITE.blastRange) g.hurtPlayer(b.playerDmg, this.tmp.set(b.x, 0, b.z));
    }
  }

  /** Warlord: a red circle, a moment to step out, then the ground shakes. True while he's at it. */
  private slam(e: Enemy, dt: number, pd: number, playerOk: boolean): boolean {
    const g = this.g;
    if (e.slamming < 0) {
      e.slamT -= dt;
      if (e.slamT > 0 || !playerOk || pd > WARLORD.slamSight) return false;
      e.slamT = WARLORD.slamEvery;
      e.slamming = 0;
      e.swingT = -1;
      g.sfx.deny();
    }
    e.slamming += dt;
    e.swingT = Math.min(0.5, (e.slamming / WARLORD.slamWarn) * 0.5);
    if (e.slamming < WARLORD.slamWarn) return true;
    e.slamming = -1;
    e.swingT = -1;
    g.sfx.boom();
    if (pd < 16) g.shake(0.55);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.particles.burst(e.pos.x + Math.cos(a) * 3, 0.2, e.pos.z + Math.sin(a) * 3, { count: 5, color: [0xc89a62, 0x9a6f42, 0xffffff], speed: 4, up: 5, size: 0.16, life: 0.7 });
    }
    if (playerOk && pd < WARLORD.slamRange) g.hurtPlayer(WARLORD.slamDmg * this.ctx.dmgMul, e.pos);
    return true;
  }

  private kill(e: Enemy, byPlayer: boolean, crit: boolean): void {
    e.state = 'dying';
    e.dieT = 0;
    const g = this.g;
    g.sfx.enemyDie();
    g.save.stats.kills++;
    if (e.kind === 'treasure') {
      const gold = Math.round((80 + g.save.wave * 25) * g.valueMul * (1 + g.perk('jackpot') * 0.5) * g.relics.treasureDrop() * g.atlas.treasureDrop);
      for (let i = 0; i < 26; i++) g.pickups.spawn('coin', e.pos.x, 1, e.pos.z, gold / 26, 5);
      g.sfx.jackpot();
      g.shake(0.6);
      g.save.stats.treasures++;
      g.relics.treasureCaught();
      g.toast(`💰 JACKPOT! Treasure Goblin dropped ${gold.toLocaleString('en-US')} gold`);
      g.react(3, 'treasure', e.pos);
      g.particles.burst(e.pos.x, 1.4, e.pos.z, { count: 70, color: [0xffc93c, 0xffe27a, 0xffffff, 0x9ad04a], speed: 8, up: 10, size: 0.17, life: 1.5, gravity: 10 });
      return;
    }
    if (e.minion) {
      g.particles.burst(e.pos.x, 1.5, e.pos.z, { count: 40, color: [0xffc93c, 0xffffff, 0x6b2a8a], speed: 6, up: 8, size: 0.16, life: 1.2, gravity: 10 });
      g.feel.bossDown(e.pos, byPlayer, crit);
      return;
    }
    this.waveKills++;
    if (e.elite) {
      g.save.stats.elites++;
      this.waveElites++;
      g.overlayText(e.pos, `${AFFIX[e.elite].icon} Elite down!`, 'info', 2.4 * e.scale);
      if (e.elite === 'splitter') for (const dx of [-0.6, 0.6]) this.spawn('goblin', { at: g.walkable(e.pos.x + dx, e.pos.z) ? { x: e.pos.x + dx, z: e.pos.z } : { x: e.pos.x, z: e.pos.z }, small: true }).hunt = e.hunt;
      else if (e.elite === 'bomber') this.bombs.push({ x: e.pos.x, z: e.pos.z, t: 0, dmg: ELITE.blast * this.ctx.hpMul, playerDmg: ELITE.blastPlayer * this.ctx.dmgMul });
    }
    g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: 26, color: [0x7bc043, 0xffffff, 0x5a8a3a, 0xffe14a], speed: 5, up: 6, size: 0.15 });
    if (this.ctx.siege) {
      // a siege pays at its end, not per head
      if (e.warlord) g.siege.onWarlordDown(e.pos, byPlayer, crit);
      else if (e.kind === 'boss') {
        g.save.stats.bosses++;
        g.shake(0.5);
        g.feel.bossDown(e.pos, byPlayer, crit);
        g.particles.burst(e.pos.x, 1.5, e.pos.z, { count: 40, color: [0xffc93c, 0xffffff, 0x6b2a8a], speed: 6, up: 8, size: 0.16, life: 1.2, gravity: 10 });
      }
      return;
    }
    const def = ENEMY_DEF[e.kind];
    const n = this.ctx.n;
    const coins = (def.coins + Math.floor(n / 2)) * (e.small ? 0.5 : 1);
    const each = (2 + Math.floor(n / 3)) * def.worth * (e.elite === 'gilded' ? 5 : 1);
    // prices lift kill gold gently (square root); few, heavier coins so the pickup cap holds
    const total = coins * each * Math.sqrt(g.valueMul);
    const pieces = Math.min(KILL_COINS, Math.ceil(coins));
    for (let i = 0; i < pieces; i++) g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, total / pieces, e.kind === 'boss' ? 4.5 : 2.6);
    if (e.kind === 'boss') {
      g.save.stats.bosses++;
      this.waveKings++;
      g.shake(0.7);
      g.sfx.unlock2();
      g.toast(`The Goblin King is defeated! +${fmt(Math.round(total))} gold dropped`);
      g.react(4, 'king', e.pos);
      g.feel.bossDown(e.pos, byPlayer, crit);
      g.particles.burst(e.pos.x, 1.5, e.pos.z, { count: 60, color: [0xffc93c, 0xffe27a, 0xffffff, 0x6b2a8a], speed: 7, up: 9, size: 0.17, life: 1.4, gravity: 10 });
      for (let i = 0; i < 3; i++) g.pickups.spawn('meat', e.pos.x, 0.8, e.pos.z, 1, 2.5);
    }
    if (e.stolen > 0) {
      const chunks = Math.min(10, e.stolen);
      for (let i = 0; i < chunks; i++) g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, e.stolen / chunks, 3);
      e.stolen = 0;
    }
    // recovered loot pops back out for the taking
    for (const t of e.loot) g.pickups.spawn(t, e.pos.x, 1 * e.scale, e.pos.z, 1, 3.2);
    if (e.loot.length) g.overlayText(e.pos, 'Loot recovered!', 'info', 2.4 * e.scale);
    e.loot = [];
    if (e.kind !== 'boss' && Math.random() < (e.kind === 'bandit' ? 1 : 0.5)) g.pickups.spawn('meat', e.pos.x, 0.8, e.pos.z, 1, 1.5);
  }

  /** Nearest living enemy to (x,z) within range. */
  nearest(x: number, z: number, range: number, forTower = false): Enemy | null {
    let best: Enemy | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (e.state === 'dying' || e.spawnT < 0.4) continue;
      // Treasure Goblins and gilded elites are yours to catch: towers leave them alone
      if (forTower && (e.kind === 'treasure' || e.elite === 'gilded')) continue;
      const d = (e.pos.x - x) ** 2 + (e.pos.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  update(dt: number, time: number): void {
    const g = this.g;
    const s = g.save;
    const pl = g.player;

    // --- wave timer (a siege keeps waveActive set, so it stands still)
    if (g.finale && !this.waveActive) {
      // the Elder comes alone: the next wave waits
    } else if (!this.waveActive) {
      s.waveTimer -= dt;
      if (s.waveTimer <= 10 && !this.warned) {
        this.warned = true;
        g.toast('Goblins approach in 10s — get ready!');
      }
      if (s.waveTimer <= 5 && s.waveTimer > 0) g.sfx.tick();
      if (s.waveTimer <= 0) this.startWave();
      // between waves, now and then, a Treasure Goblin
      this.treasureT -= dt;
      if (this.treasureT <= 0) {
        this.treasureT = (70 + Math.random() * 70) * Math.pow(0.82, this.g.perk('jackpot')) * g.atlas.treasureWait;
        if (s.unlocks.north?.done && s.waveTimer > 35) this.spawnTreasure();
      }
    } else {
      if (this.spawnQueue.length) {
        this.spawnT -= dt;
        if (this.spawnT <= 0) {
          this.spawnT = this.ctx.siege ? SIEGE.spawnEvery : 0.55;
          if (this.hasRoom()) this.spawnNext();
        }
      } else if (this.enemies.some((e) => e.kind !== 'treasure' && !e.minion) || this.bombs.length) {
        // still fighting
      } else if (this.ctx.siege) g.siege.onFieldClear();
      else {
        this.waveActive = false;
        s.wave++;
        s.stats.waves++;
        s.waveTimer = g.waveInterval;
        // repelled goblins count like kills: the walls did their job
        const held = this.waveKills + this.waveRepelled;
        const total = held + this.waveEscaped;
        // past the scaling point sitting a wave out behind the walls isn't winning it
        const won = this.ctx.n <= Math.max(SCALE_FROM, s.scaleFrom) || this.waveKills * 2 >= total + this.waveTimedOut;
        const clean = this.waveEscaped === 0 && won;
        if (clean) s.stats.clean++;
        const { chestMul, dust } = g.war.settleWave(clean, this.waveElites);
        const bonus = Math.round(waveChest(s.wave) * g.valueMul * chestMul * (total ? held / total : 1) * (clean ? 1.5 : 1));
        // a king that fell leaves a chest: in the save with the finished wave
        const king = this.waveKings > 0 && s.wave % BOSS.every === 0 ? g.relics.kingChest(s.wave) : null;
        if (bonus > 0) this.chest(bonus);
        // chest and dust are in the save together with the finished wave
        if (king || dust) g.persist();
        if (dust) g.toast(`✨ +${dust} dust`);
        if (king) {
          g.relics.announce(king.tier, king.n);
        } else if (this.waveKings === 0 && s.wave % BOSS.every === 0 && s.chestWave < s.wave) g.toast('👑 The Goblin King got away with his chest!');
        this.cleanStreak = clean ? this.cleanStreak + 1 : 0;
        g.record('cleanWaves', this.cleanStreak);
        if (!clean) {
          const lost = [this.waveLootLost ? `${this.waveLootLost} items` : '', this.waveStolen ? `${Math.round(this.waveStolen)} gold` : ''].filter(Boolean).join(' and ');
          g.toast(lost ? `Wave ${s.wave} over: goblins escaped with ${lost}` : !won ? `Wave ${s.wave} over: too few of them fell for a clean one` : bonus > 0 ? `Wave ${s.wave} over: chest +${fmt(bonus)} gold at the campfire` : `Wave ${s.wave} over`);
          g.sfx.deny();
        } else {
          g.toast(`Wave ${s.wave} cleared! Bonus chest +${fmt(bonus)} gold at the campfire`);
          g.sfx.unlock2();
          g.react(3, 'wave');
        }
      }
    }

    // --- enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.spawnT += dt;
      // backstop: nobody lingers forever (prevents a wave from hanging)
      if (e.state !== 'dying' && !e.warlord && e.spawnT > (this.ctx.siege ? 240 : 110)) {
        this.despawn(e, i, true);
        continue;
      }
      if (e.state === 'dying') {
        e.dieT += dt;
        const t = e.dieT / 0.45;
        e.rig.root.position.set(e.pos.x, Math.sin(Math.min(1, t) * Math.PI) * 0.9, e.pos.z);
        e.rig.root.rotation.z = t * 4;
        e.rig.root.scale.setScalar(e.scale * Math.max(0.01, 1 - t * t));
        if (t >= 1) {
          this.remove(e, i);
        }
        continue;
      }
      let speed01 = 0;
      const px = e.pos.x;
      const pz = e.pos.z;
      // knockback
      if (Math.abs(e.kx) + Math.abs(e.kz) > 0.01) {
        g.moveAgent(e.pos, e.pos.x + e.kx * dt, e.pos.z + e.kz * dt, 0.35, null);
        const k = Math.exp(-10 * dt);
        e.kx *= k;
        e.kz *= k;
      }
      const pdx = pl.pos.x - e.pos.x;
      const pdz = pl.pos.z - e.pos.z;
      const pd = Math.hypot(pdx, pdz);
      const playerOk = pl.dead <= 0;
      if (e.kind === 'treasure') {
        if (e.spawnT > TREASURE_LIFE + g.relics.treasureStay()) {
          this.vanish(e, i, 'It got away!');
          continue;
        }
        // scamper around near the player, bolt away when they get close
        if (playerOk && pd < 6) {
          if (e.repath <= 0 || !e.path.length) {
            e.repath = 0.5;
            const l = pd || 1;
            const a = Math.atan2(-pdz / l, -pdx / l) + (Math.random() - 0.5) * 1.2;
            e.path = [{ x: e.pos.x + Math.cos(a) * 6, z: e.pos.z + Math.sin(a) * 6 }];
          }
          e.repath -= dt;
        } else if (!e.path.length) {
          const a = Math.random() * Math.PI * 2;
          const r = 7 + Math.random() * 6;
          const tx = pl.pos.x + Math.cos(a) * r;
          const tz = pl.pos.z + Math.sin(a) * r;
          e.path = g.walkable(tx, tz) ? findPath(e.pos.x, e.pos.z, tx, tz) : [];
        }
        if (e.path.length) this.walk(e, dt);
        // hopping gait + sparkles so it reads as special
        if (Math.random() < dt * 10) g.particles.burst(e.pos.x, 0.9, e.pos.z, { count: 1, color: [0xffe14a, 0xffffff], speed: 0.6, up: 1.5, size: 0.1, life: 0.5 });
        e.rig.root.position.set(e.pos.x, Math.abs(Math.sin(e.spawnT * 9)) * 0.25, e.pos.z);
        e.rig.root.rotation.y = e.yaw;
        e.rig.swing = -1;
        e.rig.animate(dt, 1, time);
        continue;
      }
      const siege = this.ctx.siege;
      const sight = e.hunt ? Infinity : siege ? 10 : 6.5;
      if (e.warlord && this.slam(e, dt, pd, playerOk)) {
        e.yaw = angleLerp(e.yaw, Math.atan2(pdx, pdz), damp(6, dt));
        e.rig.root.position.copy(e.pos);
        e.rig.root.rotation.y = e.yaw;
        e.rig.swing = e.swingT;
        e.rig.animate(dt, 0, time);
        continue;
      }
      if (e.state !== 'flee' && e.state !== 'bash') {
        if (playerOk && pd < sight) e.state = 'chase';
        else if (e.state === 'chase' && (pd > sight + 2.5 || !playerOk)) {
          e.state = 'march';
          e.path = findPath(e.pos.x, e.pos.z, e.target.x, e.target.z);
        }
      }
      if (e.state === 'chase') {
        e.repath -= dt;
        if (e.repath <= 0) {
          e.repath = 0.4;
          e.path = findPath(e.pos.x, e.pos.z, pl.pos.x, pl.pos.z);
        }
        if (pd < e.reach) {
          // attack
          e.yaw = angleLerp(e.yaw, Math.atan2(pdx, pdz), damp(12, dt));
          if (e.swingT < 0) {
            e.attackT -= dt;
            if (e.attackT <= 0) {
              e.swingT = 0;
            }
          } else {
            e.swingT += dt / 0.5;
            if (e.swingT >= 0.55 && e.attackT <= 0) {
              e.attackT = 1.0;
              if (pd < e.reach + 0.35) g.hurtPlayer(e.dmg, e.pos);
            }
            if (e.swingT >= 1) e.swingT = -1;
          }
        } else {
          e.swingT = -1;
          this.walk(e, dt);
          speed01 = 0.8;
        }
      } else if (e.state === 'march') {
        if (!e.path.length) e.path = findPath(e.pos.x, e.pos.z, e.target.x, e.target.z);
        this.walk(e, dt);
        speed01 = 0.8;
        if (siege || e.minion) {
          // nothing to steal: from the middle of the camp they come for the player
          if (Math.hypot(e.pos.x - e.target.x, e.pos.z - e.target.z) < 2.5) e.hunt = true;
        } else if (Math.hypot(e.pos.x - e.target.x, e.pos.z - e.target.z) < 1.6) {
          // raid the pile; if it was emptied meanwhile, try somewhere else
          const took = this.raid(e);
          if (took === 0 && e.retargets < 2) {
            e.retargets++;
            e.target = this.pickTarget(e.kind, e.home.x, e.target.kind);
            e.path = findPath(e.pos.x, e.pos.z, e.target.x, e.target.z);
          } else {
            e.state = 'flee';
            e.fleeing = true;
            e.path = findPath(e.pos.x, e.pos.z, e.home.x, e.home.z);
          }
        }
      } else if (e.state === 'bash') {
        const w = g.walls.get(e.wall);
        e.bashT += dt;
        if (w && !w.down && e.bashT > 40 && !e.fleeing && !siege && !e.minion) {
          // the wall held: give up and slink off empty-handed
          e.wall = null;
          e.swingT = -1;
          e.state = 'flee';
          e.fleeing = true;
          e.path = findPath(e.pos.x, e.pos.z, e.home.x, e.home.z);
          g.overlayText(e.pos, 'Gave up!', 'info', 2 * e.scale);
        } else if (!w || w.down || this.knockedOff(w, e)) {
          e.wall = null;
          e.swingT = -1;
          e.state = e.fleeing ? 'flee' : 'march';
          e.path = e.fleeing ? findPath(e.pos.x, e.pos.z, e.home.x, e.home.z) : [];
        } else {
          const wp = g.walls.nearestPoint(w, e.pos.x, e.pos.z, this.tmp);
          // the player standing right by them on their side of the wall gets hit instead
          const hitPlayer = playerOk && pd < e.reach && g.walls.side(w, pl.pos.x, pl.pos.z) * g.walls.side(w, e.pos.x, e.pos.z) > 0;
          const fx = hitPlayer ? pl.pos.x : wp.x;
          const fz = hitPlayer ? pl.pos.z : wp.z;
          e.yaw = angleLerp(e.yaw, Math.atan2(fx - e.pos.x, fz - e.pos.z), damp(10, dt));
          if (e.swingT < 0) {
            e.attackT -= dt;
            if (e.attackT <= 0) e.swingT = 0;
          } else {
            e.swingT += dt / 0.55;
            if (e.swingT >= 0.55 && e.attackT <= 0) {
              e.attackT = 1.1;
              if (hitPlayer) g.hurtPlayer(e.dmg, e.pos);
              else g.walls.damage(w, WALL_DMG[e.kind] * (e.elite === 'bomber' ? 3 : 1), wp);
            }
            if (e.swingT >= 1) e.swingT = -1;
          }
        }
      } else if (e.state === 'flee') {
        const done = this.walk(e, dt);
        speed01 = 1;
        if (done) {
          // escaped
          this.despawn(e, i);
          continue;
        }
      }
      // standing walls hold the line
      if (e.state !== 'bash') {
        const w = g.walls.block(e.pos, px, pz);
        if (w) {
          e.state = 'bash';
          e.bashT = 0;
          e.wall = w.def.id;
          e.swingT = -1;
          e.attackT = 0.35;
          e.path = [];
        }
      } else g.walls.block(e.pos, px, pz);
      e.rig.root.position.copy(e.pos);
      e.rig.root.rotation.y = e.yaw;
      e.rig.swing = e.swingT;
      e.rig.animate(dt, speed01, time);
    }

    // separation (then re-apply the walls so crowds can't shove anyone through a gate)
    const E = this.enemies;
    const pre = this.sepBuf;
    pre.length = 0;
    for (const e of E) pre.push(e.pos.x, e.pos.z);
    for (let a = 0; a < E.length; a++) {
      for (let b = a + 1; b < E.length; b++) {
        const A = E[a].pos;
        const B = E[b].pos;
        const dx = B.x - A.x;
        const dz = B.z - A.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.64 && d2 > 1e-5) {
          const d = Math.sqrt(d2);
          const push = (0.8 - d) * 0.5;
          A.x -= (dx / d) * push;
          A.z -= (dz / d) * push;
          B.x += (dx / d) * push;
          B.z += (dz / d) * push;
        }
      }
    }
    for (let k = 0; k < E.length; k++) {
      const e = E[k];
      if (e.state === 'dying' || e.kind === 'treasure') continue;
      const w = g.walls.block(e.pos, pre[k * 2], pre[k * 2 + 1]);
      if (w && e.state !== 'bash') {
        e.state = 'bash';
        e.bashT = 0;
        e.wall = w.def.id;
        e.swingT = -1;
        e.attackT = 0.35;
        e.path = [];
      }
    }

    this.updateBombs(dt);

    // --- towers
    const perShot = g.war.ammo();
    const supply = g.atlas.supply;
    for (const t of this.towers) {
      const cfg = TOWER[t.kind];
      const st = s.towers[t.slot];
      if (st && supply) st.ammo = Math.max(st.ammo, Math.min(g.ammoCap(t.kind), st.ammo + g.ammoCap(t.kind) * supply * dt));
      t.cooldown -= dt * g.relics.towerRate(t.x, t.z);
      t.fireAnim = Math.max(0, t.fireAnim - dt * 3);
      const target = this.nearest(t.x, t.z, cfg.range, true);
      const dr = g.dragon;
      // no goblins in range: arrows shoot the dragon in the air, catapults only once it's landed
      if (!target && st && st.ammo > 0 && dr.targetable(t.x, t.z, cfg.range) && (t.kind === 'arrow' || dr.settled)) {
        const want = Math.atan2(dr.pos.x - t.x, dr.pos.z - t.z);
        t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y + (t.kind === 'arrow' ? 0 : Math.PI), damp(8, dt));
        const n = this.shots(t, st, perShot);
        if (n) this.fireAtDragon(t, n);
      } else if (target) {
        const want = Math.atan2(target.pos.x - t.x, target.pos.z - t.z);
        if (t.kind === 'arrow') t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y, damp(10, dt));
        else t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y + Math.PI, damp(5, dt));
        const n = st ? this.shots(t, st, perShot) : 0;
        if (n) this.fire(t, target, n);
      } else t.cooldown = Math.max(0, t.cooldown);
      if (t.arm) t.arm.rotation.x = -0.5 + (t.fireAnim > 0 ? Math.sin(t.fireAnim * Math.PI) * -1.6 : 0);
      if (t.kind === 'arrow') t.head.position.y = 3.65 - t.fireAnim * 0.05;
    }

    // --- projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt / p.dur;
      if (p.target && p.target.state !== 'dying' && !p.target.gone && p.kind === 'arrow') p.to.set(p.target.pos.x, 0.8, p.target.pos.z);
      else if (p.track && p.t < 0.9) p.track(p.to);
      p.prev.copy(p.pos);
      const arc = p.kind === 'arrow' ? 1.2 : 5;
      this.ctrl.set((p.from.x + p.to.x) / 2, Math.max(p.from.y, p.to.y) + arc, (p.from.z + p.to.z) / 2);
      bezier(p.from, this.ctrl, p.to, Math.min(1, p.t), p.pos);
      if (p.t >= 1) {
        if (p.onHit) {
          p.onHit();
          if (p.kind === 'rock') {
            g.sfx.boom();
            g.particles.burst(p.to.x, 0.3, p.to.z, { count: 22, color: [0x9aa3ad, 0xc89a62, 0x6f7884], speed: 6, up: 5, size: 0.16 });
          }
        } else if (p.kind === 'arrow') {
          if (p.target && p.target.state !== 'dying' && !p.target.gone) this.damage(p.target, p.dmg, p.from.x, p.from.z, false);
        } else {
          g.sfx.boom();
          g.shake(0.18);
          g.particles.burst(p.to.x, 0.3, p.to.z, { count: 22, color: [0x9aa3ad, 0xc89a62, 0x6f7884], speed: 6, up: 5, size: 0.16 });
          for (let k = 0, n = this.enemies.length; k < n; k++) {
            const e = this.enemies[k];
            if (e.state === 'dying' || e.kind === 'treasure' || e.elite === 'gilded') continue;
            if (Math.hypot(e.pos.x - p.to.x, e.pos.z - p.to.z) < p.splash) this.damage(e, p.dmg, p.to.x, p.to.z, false);
          }
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  /** Wave reward: a burst of gold from the campfire. */
  private chest(gold: number): void {
    const g = this.g;
    const f = BUILDINGS.campfire;
    const n = Math.min(24, Math.max(6, Math.round(gold / 8)));
    for (let i = 0; i < n; i++) g.pickups.spawn('coin', f.x, 1.2, f.z + 1.6, gold / n, 4.5);
    g.particles.burst(f.x, 1.2, f.z + 1.6, { count: 46, color: [0xffc93c, 0xffe27a, 0xffffff, 0xff9f1c], speed: 6, up: 9, size: 0.16, life: 1.3, gravity: 10 });
    g.shake(0.2);
  }

  /**
   * Enemy leaves the map alive. Only thieves that got away with something
   * count as escaped; ones that left empty-handed (or timed out, dropping
   * whatever they held) count as repelled.
   */
  private despawn(e: Enemy, i: number, timedOut = false): void {
    const g = this.g;
    g.particles.burst(e.pos.x, 0.6, e.pos.z, { count: 10, color: [0x5a8a3a, 0x3d6b2a], speed: 2, up: 3, size: 0.12 });
    if (e.minion) {
      this.remove(e, i);
      return;
    }
    if (timedOut) {
      this.waveTimedOut++;
      for (const t of e.loot) g.pickups.spawn(t, e.pos.x, 1, e.pos.z, 1, 3);
      if (e.stolen > 0) {
        const chunks = Math.min(10, Math.ceil(e.stolen));
        for (let k = 0; k < chunks; k++) g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, e.stolen / chunks, 3);
      }
    } else if (e.loot.length || e.stolen > 0) {
      this.waveEscaped++;
      this.waveStolen += e.stolen;
      this.waveLootLost += e.loot.length;
    } else this.waveRepelled++;
    e.loot = [];
    e.stolen = 0;
    this.remove(e, i);
  }

  /** Knocked back out of reach of the wall it was bashing: walk up again. */
  private knockedOff(w: Wall, e: Enemy): boolean {
    const p = this.g.walls.nearestPoint(w, e.pos.x, e.pos.z, this.tmp);
    return (p.x - e.pos.x) ** 2 + (p.z - e.pos.z) ** 2 > 6;
  }

  /** Room for one more, counting what living Splitters will add. */
  private hasRoom(): boolean {
    let n = this.enemies.length;
    for (const e of this.enemies) if (e.elite === 'splitter' && e.state !== 'dying') n++;
    return n < MAX_ALIVE;
  }

  private walk(e: Enemy, dt: number): boolean {
    // stuck detection: wedged between colliders -> sidestep and re-plan
    const moved = Math.hypot(e.pos.x - e.lastX, e.pos.z - e.lastZ);
    e.lastX = e.pos.x;
    e.lastZ = e.pos.z;
    if (moved < 0.3 * e.speed * dt) {
      e.stuckT += dt;
      if (e.stuckT > 0.7) {
        e.stuckT = 0;
        const wp0 = e.path[0];
        const gx = wp0 ? wp0.x - e.pos.x : 0;
        const gz = wp0 ? wp0.z - e.pos.z : 1;
        const gl = Math.hypot(gx, gz) || 1;
        const side = Math.random() < 0.5 ? 1 : -1;
        this.g.moveAgent(e.pos, e.pos.x + (-gz / gl) * side * 1.0, e.pos.z + (gx / gl) * side * 1.0, 0.35, null);
        const dest = e.path[e.path.length - 1];
        if (dest) e.path = findPath(e.pos.x, e.pos.z, dest.x, dest.z);
      }
    } else e.stuckT = 0;
    if (!e.path.length) return true;
    const wp = e.path[0];
    const dx = wp.x - e.pos.x;
    const dz = wp.z - e.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < (e.path.length === 1 ? 0.5 : 0.8)) {
      e.path.shift();
      return e.path.length === 0;
    }
    const sp = Math.min(d, e.speed * dt);
    this.g.moveAgent(e.pos, e.pos.x + (dx / d) * sp, e.pos.z + (dz / d) * sp, 0.35, null);
    e.yaw = angleLerp(e.yaw, Math.atan2(dx, dz), damp(10, dt));
    return false;
  }

  /**
   * Shots a tower has due in this frame (0 = still reloading). Time left over
   * counts towards the next one, so quick towers aren't held back by the frame
   * rate; several at once fly as one stronger projectile.
   */
  private shots(t: Tower, st: { ammo: number }, perShot: number): number {
    if (t.cooldown > 0) return 0;
    if (st.ammo <= 0) {
      t.cooldown = 0;
      return 0;
    }
    const interval = TOWER[t.kind].fireInterval * this.g.caps.fireMul;
    let n = 1 + Math.floor(-t.cooldown / interval);
    if (perShot > 0) n = Math.min(n, Math.ceil(st.ammo / perShot));
    n = Math.min(n, MAX_VOLLEY);
    t.cooldown = Math.max(0, t.cooldown + n * interval);
    st.ammo = Math.max(0, st.ammo - perShot * n);
    t.fireAnim = 1;
    return n;
  }

  private fireAtDragon(t: Tower, n: number): void {
    const cfg = TOWER[t.kind];
    const dr = this.g.dragon;
    const from = new THREE.Vector3(t.x, t.kind === 'arrow' ? 3.8 : 2.2, t.z);
    const to = dr.aim(new THREE.Vector3());
    const dmg = n * cfg.damage * this.g.caps.dmgMul * this.g.war.towers() * (t.kind === 'arrow' ? 1 : 1.5);
    const d = Math.hypot(to.x - t.x, to.z - t.z);
    this.projectiles.push({
      kind: t.kind === 'arrow' ? 'arrow' : 'rock',
      from, to, target: null, t: 0,
      dur: t.kind === 'arrow' ? 0.15 + d * 0.035 : 0.95,
      dmg, splash: 0, pos: from.clone(), prev: from.clone(),
      track: t.kind === 'arrow' ? (out) => dr.aim(out) : undefined,
      onHit: () => {
        // rocks only connect if it's still on the ground nearby
        if (t.kind === 'arrow' || (dr.landed && Math.hypot(dr.pos.x - to.x, dr.pos.z - to.z) < 2.6)) dr.damage(dmg, false);
      },
    });
    if (t.kind === 'arrow') this.g.sfx.arrow();
    else this.g.sfx.catapult();
  }

  private fire(t: Tower, target: Enemy, n: number): void {
    const cfg = TOWER[t.kind];
    const dmg = n * cfg.damage * this.g.caps.dmgMul * this.g.war.towers();
    const from = new THREE.Vector3(t.x, t.kind === 'arrow' ? 3.8 : 2.2, t.z);
    if (t.kind === 'arrow') {
      const d = Math.hypot(target.pos.x - t.x, target.pos.z - t.z);
      this.projectiles.push({ kind: 'arrow', from, to: new THREE.Vector3(target.pos.x, 0.8, target.pos.z), target, t: 0, dur: 0.12 + d * 0.035, dmg, splash: 0, pos: from.clone(), prev: from.clone() });
      this.g.sfx.arrow();
    } else {
      // lead the target a little
      const lead = 0.9;
      const tx = target.pos.x + (target.path[0] ? Math.sign(target.path[0].x - target.pos.x) * target.speed * lead * 0.5 : 0);
      const tz = target.pos.z + (target.path[0] ? Math.sign(target.path[0].z - target.pos.z) * target.speed * lead * 0.5 : 0);
      this.projectiles.push({ kind: 'rock', from, to: new THREE.Vector3(tx, 0.2, tz), target: null, t: 0, dur: 0.95, dmg, splash: TOWER.catapult.splash, pos: from.clone(), prev: from.clone() });
      this.g.sfx.catapult();
    }
  }

  render(): void {
    const items = this.g.items;
    this.renderMarks();
    // stolen goods ride on the thieves' backs
    for (const e of this.enemies) {
      if (!e.loot.length || e.state === 'dying') continue;
      const bx = e.pos.x - Math.sin(e.yaw) * 0.32 * e.scale;
      const bz = e.pos.z - Math.cos(e.yaw) * 0.32 * e.scale;
      let y = 0.95 * e.scale;
      const bob = Math.sin(e.spawnT * 12) * 0.04;
      for (let i = 0; i < e.loot.length; i++) {
        const t = e.loot[i];
        const h = ITEM_HEIGHT[t];
        items.push(t, bx, y + h / 2 + bob * (i + 1) * 0.3, bz, 0, e.yaw + (t === 'log' ? Math.PI / 2 : 0) + Math.PI / 2, 0, 0.85);
        y += h * 0.85;
      }
    }
    for (const p of this.projectiles) {
      if (p.kind === 'arrow') {
        this.tmp.copy(p.pos).sub(p.prev);
        if (this.tmp.lengthSq() < 1e-8) this.tmp.set(0, 0, 1);
        this.tmp.normalize();
        this.q.setFromUnitVectors(Combat.UNIT_Z, this.tmp);
        this.m.compose(p.pos, this.q, Combat.ONE);
        items.pushMatrix('arrow', this.m);
      } else {
        items.push('stone', p.pos.x, p.pos.y, p.pos.z, p.t * 8, p.t * 5, 0, 2.2);
      }
    }
  }

  /** Rings under elites, the Warlord's and the bombs' red circles. */
  private renderMarks(): void {
    const pulse = 1 + Math.sin(this.g.time * 6) * 0.08;
    for (const e of this.enemies) {
      if (e.state === 'dying') continue;
      if (e.elite) {
        this.rings.ring(e.pos.x, e.pos.z, 0.75 * e.scale * pulse, AFFIX[e.elite].color);
        if (e.elite === 'banner') this.rings.area(e.pos.x, e.pos.z, ELITE.bannerRange, AFFIX.banner.color);
      } else if (e.warlord) {
        this.rings.ring(e.pos.x, e.pos.z, 0.6 * e.scale * pulse, 0xff2a1f);
        if (e.slamming >= 0) this.rings.danger(e.pos.x, e.pos.z, WARLORD.slamRange, Math.min(1, e.slamming / WARLORD.slamWarn));
      }
    }
    for (const b of this.bombs) this.rings.danger(b.x, b.z, ELITE.blastRange, b.t / ELITE.fuse, 0xff7a1f);
    this.rings.flush();
  }

  /** Test hook: one elite next to the player. */
  debugElite(a: Affix, kind: 'goblin' | 'bandit' = 'goblin'): Enemy {
    const p = this.g.player.pos;
    if (!this.waveActive) this.startWave(true);
    return this.spawn(kind, { at: { x: p.x + 2, z: p.z }, elite: a });
  }

  clearAll(): void {
    for (const e of this.enemies) this.g.scene.remove(e.rig.root);
    this.enemies = [];
    this.spawnQueue = [];
    this.projectiles = [];
    this.waveActive = false;
  }
}
