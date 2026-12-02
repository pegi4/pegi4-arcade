// Goblin/bandit waves, refillable arrow & catapult towers, projectiles.
// Goblins raid a pile (planks, logs, market stock, gold, bricks), carry the
// loot on their backs and run; walls stop them until they're bashed down.
import * as THREE from 'three';
import { BOSS, DRAGON, ITEM_HEIGHT, KILL_COINS, TOWER, WAVES, waveChest, type CarryType, type TowerKind } from '../config';
import { COIN_PILE, MASON_OUT_PILE, SAW_IN_PILE, SAW_OUT_PILE } from './economy';
import { Humanoid } from '../entities/humanoid';
import { BUILDINGS, ZONES, findPath } from '../world/layout';
import { buildTower } from '../world/meshes';
import type { Game } from '../Game';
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
  coins: approach(COIN_PILE.x, COIN_PILE.z, 1.1),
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
  private waveEscaped = 0;
  /** Waves in a row without a thief getting away. */
  private cleanStreak = 0;
  private waveRepelled = 0;
  private waveStolen = 0;
  private waveLootLost = 0;
  private sepBuf: number[] = [];
  private raidWarned = false;
  private static UNIT_Z = new THREE.Vector3(0, 0, 1);
  private static ONE = new THREE.Vector3(1, 1, 1);

  constructor(private g: Game) {}

  get enemiesLeft(): number {
    return this.enemies.filter((e) => e.state !== 'dying' && e.kind !== 'treasure').length + this.spawnQueue.length;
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
    e.gone = true;
    e.state = 'dying';
    for (const p of this.projectiles) if (p.target === e) p.target = null;
    g.scene.remove(e.rig.root);
    this.pool[e.kind].push(e.rig);
    this.enemies.splice(i, 1);
  }

  addTower(slot: number, kind: TowerKind, x: number, z: number, animate: boolean): Tower {
    const built = buildTower(kind);
    built.group.position.set(x, 0, z);
    built.group.rotation.y = Math.atan2(-x, -z);
    this.g.scene.add(built.group);
    // ammo pad sits towards the camp centre
    const l = Math.hypot(x, z) || 1;
    const padX = x - (x / l) * 2.3;
    const padZ = z - (z / l) * 2.3;
    const t: Tower = { slot, kind, group: built.group, head: built.head, arm: built.arm, x, z, cooldown: 0, fireAnim: 0, padX, padZ };
    this.towers.push(t);
    this.g.addCollider(x, z, kind === 'arrow' ? 1.0 : 1.1);
    if (animate) this.g.world.popIn(built.group);
    return t;
  }

  startWave(): void {
    const s = this.g.save;
    const n = s.wave + 1;
    const goblins = Math.min(26, 2 + n * 2);
    const bandits = n >= 3 ? Math.min(10, Math.floor((n - 1) / 2)) : 0;
    this.spawnQueue = [];
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].kind === 'treasure' && this.enemies[i].state !== 'dying') this.vanish(this.enemies[i], i, 'Poof!');
    for (let i = 0; i < goblins; i++) this.spawnQueue.push('goblin');
    for (let i = 0; i < bandits; i++) this.spawnQueue.splice(Math.floor(Math.random() * this.spawnQueue.length), 0, 'bandit');
    const boss = n % BOSS.every === 0;
    // the king shows up mid-wave, with one more king every 5 boss waves
    if (boss) for (let i = 0; i < 1 + Math.floor(n / (BOSS.every * 5)); i++) this.spawnQueue.splice(Math.floor(this.spawnQueue.length / 2), 0, 'boss');
    this.spawnT = 0.5;
    this.waveActive = true;
    this.warned = false;
    this.waveKills = 0;
    this.waveKings = 0;
    this.waveEscaped = 0;
    this.waveStolen = 0;
    this.waveLootLost = 0;
    this.waveRepelled = 0;
    this.raidWarned = false;
    this.g.sfx.horn();
    // one dragon per 10th wave, ever (a reload mid-wave can't summon another hoard)
    if (n % DRAGON.every === 0 && s.dragonWave < n) this.g.addTimer(6, () => this.g.dragon.spawn(n));
    else this.g.toast(boss ? `Wave ${n}: the Goblin King is coming!` : `Wave ${n}! Goblins incoming!`);
    this.g.shake(boss ? 0.5 : 0.25);
  }

  private spawnPoint(): { x: number; z: number } {
    // choose an outer edge of an open zone, preferring far ones
    const open = ZONES.filter((z) => this.g.zoneOpen(z.id) && z.spawnEdges.length);
    const cands: Array<{ x: number; z: number; w: number }> = [];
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
    if (!cands.length) return { x: 0, z: -11 };
    const total = cands.reduce((a, c) => a + c.w, 0);
    let r = Math.random() * total;
    for (const c of cands) {
      r -= c.w;
      if (r <= 0) return c;
    }
    return cands[cands.length - 1];
  }

  private spawn(kind: EnemyKind): void {
    const n = this.g.save.wave + 1;
    const sp = this.spawnPoint();
    const style = ENEMY_STYLE[kind];
    const rig = this.pool[kind].pop() ?? new Humanoid({ ...style });
    rig.root.visible = true;
    rig.root.scale.setScalar(style.scale);
    this.g.scene.add(rig.root);
    const hp = kind === 'goblin' ? 3 + n * 1.3 : kind === 'bandit' ? 10 + n * 3 : kind === 'treasure' ? 8 + n * 2.5 : BOSS.baseHp + n * BOSS.hpPerWave;
    if (kind === 'boss') {
      this.g.sfx.horn();
      this.g.shake(0.4);
    }
    const target = this.pickTarget(kind, sp.x, null);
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
      scale: style.scale,
      reach: kind === 'boss' ? 1.75 : 1.15,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      yaw: Math.atan2(-sp.x, -sp.z),
      hp,
      maxHp: hp,
      speed: kind === 'goblin' ? 2.5 + Math.random() * 0.5 : kind === 'bandit' ? 1.8 : kind === 'treasure' ? 3.4 : BOSS.speed,
      dmg: kind === 'goblin' ? 1 : kind === 'bandit' ? 3 : BOSS.dmg,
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
    };
    this.enemies.push(e);
    this.g.particles.burst(sp.x, 0.6, sp.z, { count: 14, color: [0x5a8a3a, 0x3d6b2a, 0x8a5a2e], speed: 3, up: 4, size: 0.14 });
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
    if (e.state === 'dying' || (e.kind === 'treasure' && !byPlayer)) return;
    e.hp -= dmg;
    e.rig.flash();
    const dx = e.pos.x - fromX;
    const dz = e.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    const kb = e.kind === 'boss' ? 0.8 : e.kind === 'bandit' ? 3 : 6;
    e.kx += (dx / l) * kb;
    e.kz += (dz / l) * kb;
    this.g.particles.burst(e.pos.x, 0.9, e.pos.z, { count: 6, color: [0xffffff, 0xffe14a], speed: 3, up: 3, size: 0.09, life: 0.35 });
    this.g.overlayText(e.pos, `-${Math.round(dmg)}`, 'bad', 1.6);
    if (byPlayer) this.g.shake(0.12);
    this.g.sfx.hit();
    if (e.hp <= 0) this.kill(e, byPlayer, crit);
  }

  private kill(e: Enemy, byPlayer: boolean, crit: boolean): void {
    e.state = 'dying';
    e.dieT = 0;
    const g = this.g;
    g.sfx.enemyDie();
    g.save.stats.kills++;
    if (e.kind === 'treasure') {
      const gold = Math.round((80 + g.save.wave * 25) * g.valueMul * (1 + g.perk('jackpot') * 0.5) * g.relics.treasureDrop());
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
    this.waveKills++;
    g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: 26, color: [0x7bc043, 0xffffff, 0x5a8a3a, 0xffe14a], speed: 5, up: 6, size: 0.15 });
    const n = g.save.wave + 1;
    const coins = (e.kind === 'goblin' ? 2 : e.kind === 'bandit' ? 5 : 24) + Math.floor(n / 2);
    const each = (2 + Math.floor(n / 3)) * (e.kind === 'boss' ? 3 : 1);
    // prices lift kill gold gently (square root); few, heavier coins so the pickup cap holds
    const total = coins * each * Math.sqrt(g.valueMul);
    const pieces = Math.min(KILL_COINS, coins);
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
      // the Treasure Goblin is yours to catch: towers leave it alone
      if (forTower && e.kind === 'treasure') continue;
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

    // --- wave timer
    if (!this.waveActive) {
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
        this.treasureT = (70 + Math.random() * 70) * Math.pow(0.82, this.g.perk('jackpot'));
        if (s.unlocks.north?.done && s.waveTimer > 35) this.spawnTreasure();
      }
    } else {
      if (this.spawnQueue.length) {
        this.spawnT -= dt;
        if (this.spawnT <= 0) {
          this.spawnT = 0.55;
          this.spawn(this.spawnQueue.shift()!);
        }
      } else if (!this.enemies.some((e) => e.kind !== 'treasure')) {
        this.waveActive = false;
        s.wave++;
        s.stats.waves++;
        s.waveTimer = WAVES.interval;
        // repelled goblins count like kills: the walls did their job
        const held = this.waveKills + this.waveRepelled;
        const total = held + this.waveEscaped;
        const clean = this.waveEscaped === 0;
        const bonus = Math.round(waveChest(s.wave) * g.valueMul * (total ? held / total : 1) * (clean ? 1.5 : 1));
        // a king that fell leaves a chest: in the save with the finished wave
        const king = this.waveKings > 0 && s.wave % BOSS.every === 0 ? g.relics.kingChest(s.wave) : null;
        if (bonus > 0) this.chest(bonus);
        if (king) {
          g.persist();
          g.relics.announce(king.tier, king.n);
        } else if (this.waveKings === 0 && s.wave % BOSS.every === 0 && s.chestWave < s.wave) g.toast('👑 The Goblin King got away with his chest!');
        this.cleanStreak = clean ? this.cleanStreak + 1 : 0;
        g.record('cleanWaves', this.cleanStreak);
        if (!clean) {
          const lost = [this.waveLootLost ? `${this.waveLootLost} items` : '', this.waveStolen ? `${Math.round(this.waveStolen)} gold` : ''].filter(Boolean).join(' and ');
          g.toast(lost ? `Wave ${s.wave} over: goblins escaped with ${lost}` : bonus > 0 ? `Wave ${s.wave} over: chest +${fmt(bonus)} gold at the campfire` : `Wave ${s.wave} over`);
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
      if (e.state !== 'dying' && e.spawnT > 110) {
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
          g.scene.remove(e.rig.root);
          e.rig.root.rotation.z = 0;
          this.pool[e.kind].push(e.rig);
          this.enemies.splice(i, 1);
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
      if (e.state !== 'flee' && e.state !== 'bash') {
        if (playerOk && pd < 6.5) e.state = 'chase';
        else if (e.state === 'chase' && (pd > 9 || !playerOk)) {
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
        if (Math.hypot(e.pos.x - e.target.x, e.pos.z - e.target.z) < 1.6) {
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
        if (w && !w.down && e.bashT > 40 && !e.fleeing) {
          // the wall held: give up and slink off empty-handed
          e.wall = null;
          e.swingT = -1;
          e.state = 'flee';
          e.fleeing = true;
          e.path = findPath(e.pos.x, e.pos.z, e.home.x, e.home.z);
          g.overlayText(e.pos, 'Gave up!', 'info', 2 * e.scale);
        } else if (!w || w.down) {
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
              else g.walls.damage(w, WALL_DMG[e.kind], wp);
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

    // --- towers
    for (const t of this.towers) {
      const cfg = TOWER[t.kind];
      const st = s.towers[t.slot];
      t.cooldown -= dt * g.relics.towerRate(t.x, t.z);
      t.fireAnim = Math.max(0, t.fireAnim - dt * 3);
      const target = this.nearest(t.x, t.z, cfg.range, true);
      const dr = g.dragon;
      // no goblins in range: arrows shoot the dragon in the air, catapults only once it's landed
      if (!target && st && st.ammo > 0 && dr.targetable(t.x, t.z, cfg.range) && (t.kind === 'arrow' || dr.settled)) {
        const want = Math.atan2(dr.pos.x - t.x, dr.pos.z - t.z);
        t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y + (t.kind === 'arrow' ? 0 : Math.PI), damp(8, dt));
        if (t.cooldown <= 0) {
          t.cooldown = cfg.fireInterval * this.g.caps.fireMul;
          st.ammo--;
          t.fireAnim = 1;
          this.fireAtDragon(t);
        }
      } else if (target) {
        const want = Math.atan2(target.pos.x - t.x, target.pos.z - t.z);
        if (t.kind === 'arrow') t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y, damp(10, dt));
        else t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y + Math.PI, damp(5, dt));
        if (t.cooldown <= 0 && st && st.ammo > 0) {
          t.cooldown = cfg.fireInterval * this.g.caps.fireMul;
          st.ammo--;
          t.fireAnim = 1;
          this.fire(t, target);
        }
      }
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
          for (const e of this.enemies) {
            if (e.state === 'dying' || e.kind === 'treasure') continue;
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
    if (timedOut) {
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
    e.gone = true;
    e.state = 'dying';
    for (const p of this.projectiles) if (p.target === e) p.target = null;
    g.scene.remove(e.rig.root);
    this.pool[e.kind].push(e.rig);
    this.enemies.splice(i, 1);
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

  private fireAtDragon(t: Tower): void {
    const cfg = TOWER[t.kind];
    const dr = this.g.dragon;
    const from = new THREE.Vector3(t.x, t.kind === 'arrow' ? 3.8 : 2.2, t.z);
    const to = dr.aim(new THREE.Vector3());
    const dmg = cfg.damage * this.g.caps.dmgMul * (t.kind === 'arrow' ? 1 : 1.5);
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

  private fire(t: Tower, target: Enemy): void {
    const cfg = TOWER[t.kind];
    const from = new THREE.Vector3(t.x, t.kind === 'arrow' ? 3.8 : 2.2, t.z);
    if (t.kind === 'arrow') {
      const d = Math.hypot(target.pos.x - t.x, target.pos.z - t.z);
      this.projectiles.push({ kind: 'arrow', from, to: new THREE.Vector3(target.pos.x, 0.8, target.pos.z), target, t: 0, dur: 0.12 + d * 0.035, dmg: cfg.damage * this.g.caps.dmgMul, splash: 0, pos: from.clone(), prev: from.clone() });
      this.g.sfx.arrow();
    } else {
      // lead the target a little
      const lead = 0.9;
      const tx = target.pos.x + (target.path[0] ? Math.sign(target.path[0].x - target.pos.x) * target.speed * lead * 0.5 : 0);
      const tz = target.pos.z + (target.path[0] ? Math.sign(target.path[0].z - target.pos.z) * target.speed * lead * 0.5 : 0);
      this.projectiles.push({ kind: 'rock', from, to: new THREE.Vector3(tx, 0.2, tz), target: null, t: 0, dur: 0.95, dmg: cfg.damage * this.g.caps.dmgMul, splash: TOWER.catapult.splash, pos: from.clone(), prev: from.clone() });
      this.g.sfx.catapult();
    }
  }

  render(): void {
    const items = this.g.items;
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

  clearAll(): void {
    for (const e of this.enemies) this.g.scene.remove(e.rig.root);
    this.enemies = [];
    this.spawnQueue = [];
    this.projectiles = [];
    this.waveActive = false;
  }
}
