// Goblin/bandit waves, refillable arrow & catapult towers, projectiles.
// Goblins raid a pile (planks, logs, market stock, gold, bricks), carry the
// loot on their backs and run; walls stop them until they're bashed down.
import * as THREE from 'three';
import { BOSS, DRAGON, ITEM_HEIGHT, KILL_COINS, TOWER, waveChest, type CarryType, type TowerKind } from '../config';
import { COIN_PILE, MASON_OUT_PILE, SAW_IN_PILE, SAW_OUT_PILE } from './economy';
import { Humanoid, type HumanoidStyle } from '../entities/humanoid';
import { RaiderRig } from '../fx/raiders';
import { BUILDINGS, ZONES, ZONE_BY_ID, ammoPad, findPath, type ZoneId } from '../world/layout';
import { buildTower } from '../world/meshes';
import type { HudResult, Site } from './danger';
import { defenceAdvice } from './defence';
import type { Wall } from './walls';
import type { Worker } from './workers';
import type { Game } from '../Game';
import { HORDE, INTRO, RAID, SIDE_NAME, VETERAN, isHorde, planRaid, type Fresh, type RaidPlan, type Side, type Unit } from '../raids';
import { Raiders } from './raiders';
import { AGGRO, BRUTE, IRONCLAD, KING_THROUGH, MAX_STRIKERS, RAIDER, SHAMAN, SIGHT, SPIKES, STRONG, TO_HEART, WALL_BLOW, raidLevel, roleMix, smashMul, soloHp, spikes, strongDmg, strongHp, strongTower, type RaiderDef, type RaiderKind, type Role } from '../danger';
import { AFFIX, ELITE, SCALE_FROM, SIEGE, WARLORD, type Affix, eliteChance, waveDmgMul, waveHpMul } from '../war';
import { Rings } from '../fx/rings';
import { angleLerp, bezier, damp, fmt } from '../util';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  rig: Humanoid | RaiderRig;
  /** Its rig, when it is drawn with the crowd. */
  body: RaiderRig | null;
  scale: number;
  reach: number;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  state: 'march' | 'chase' | 'flee' | 'bash' | 'smash' | 'dying';
  path: Array<{ x: number; z: number }>;
  repath: number;
  attackT: number;
  swingT: number;
  kx: number;
  kz: number;
  stolen: number;
  /** How much of it came out of the purse. */
  purse: number;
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
  /** Seconds spent bashing the last wall (they give up eventually). */
  bashT: number;
  held: Wall | null;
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
  // --- raids (no siege, no minion)
  raid: boolean;
  role: Role;
  /** Building, tower or Heart it is after. */
  site: Site | null;
  /** Seconds it stays on the player after being hit; seconds it is stunned. */
  aggro: number;
  stun: number;
  lastHit: number;
  /** Damage not told yet, and when it was last; a BLOCKED may come again. */
  sum: number;
  sumT: number;
  blockT: number;
  /** Attack under way: seconds into the wind-up (0 = none), then left of the lunge. */
  wind: number;
  lunge: number;
  /** Who it is for (null: the player), and where it lands. */
  victim: Worker | null;
  aimX: number;
  aimZ: number;
  /** Seconds until it can attack again; until it looks around again. */
  cool: number;
  look: number;
  /** Got away: taken off the field after its turn. */
  away: boolean;
  /** What it shoots at or throws fire on (neither player nor helper). */
  mark: Site | Wall | null;
  /** Seconds a Shaman's chant still drives it. */
  haste: number;
  /** Archer: seconds spent backing off; Ironclad: until it clangs again. Brute: seconds its shield is open. */
  kite: number;
  open: number;
  /** Zombie: seconds on the ground until it gets up again; it did. */
  rise: number;
  risen: boolean;
}

/** What the running wave is made of. */
export interface WaveCtx {
  n: number;
  hpMul: number;
  dmgMul: number;
  siege: boolean;
  /** Raids: how hard they smash walls and the camp, how strong guards are, how fast they run at you. */
  smash?: number;
  guard?: number;
  tower?: number;
  rush?: number;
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

/** Stolen goods that pop out of a fallen thief; the rest goes straight home. */
const LOOT_POP = 8;
/** Stolen goods drawn on a back. */
const LOOT_SHOWN = 16;
const WALL_DMG: Partial<Record<EnemyKind, number>> = { goblin: 2, bandit: 5, boss: 14 };
/** Seconds at a wall that holds before a raider gives up. */
const GIVE_UP = 75;
/** Seconds between two damage numbers in a raid. */
const NUM_GAP = 0.16;
/** Seconds a Treasure Goblin sticks around before vanishing. */
const TREASURE_LIFE = 30;

export type EnemyKind = 'goblin' | 'bandit' | 'boss' | 'treasure' | 'archer' | 'brute' | 'torcher' | 'shaman' | 'ironclad' | 'zombie';

const ENEMY_STYLE = {
  goblin: { skin: 0x7bc043, shirt: 0x8a5a2e, pants: 0x5b4636, ears: true, tool: 'club', scale: 0.82, hat: 0x6b4226, hatKind: 'none' },
  bandit: { skin: 0x6aa83a, shirt: 0x4a4a5a, pants: 0x2b2b35, ears: true, tool: 'club', scale: 1.12, hat: 0x8b1e1e, hatKind: 'hood', belly: true },
  boss: { skin: 0x5f9a2e, shirt: 0x6b2a8a, pants: 0x2b2b35, ears: true, tool: 'club', scale: BOSS.scale, hat: 0xffc93c, hatKind: 'crown', belly: true },
  treasure: { skin: 0x9ad04a, shirt: 0xffc93c, pants: 0x8a5a00, ears: true, tool: 'sack', scale: 0.9, hat: 0xffe27a, hatKind: 'cap', backpack: true },
  archer: { skin: 0x8fc94a, shirt: 0x2f8f6a, pants: 0x3a4a2e, ears: true, tool: 'bow', scale: 1.0, hat: 0x1f6f8f, hatKind: 'hood', gear: 'quiver' },
  brute: { skin: 0x7f9a6a, shirt: 0x4a5260, pants: 0x2b2b35, ears: true, tool: 'maul', scale: 1.6, hat: 0x3a424e, hatKind: 'helmet', gear: 'tower', belly: true },
  torcher: { skin: 0x9ac04a, shirt: 0xc0452a, pants: 0x3a2a22, ears: true, tool: 'torch', scale: 1.0, hat: 0xff8a1f, hatKind: 'bandana', gear: 'barrel' },
  shaman: { skin: 0x6fae5a, shirt: 0x7a2fb0, pants: 0x4a1f6a, ears: false, tool: 'staff', scale: 1.15, hat: 0xf3ead2, hatKind: 'skull', gear: 'robe' },
  ironclad: { skin: 0x6f8f5a, shirt: 0x9aa6b2, pants: 0x59636f, ears: false, tool: 'hammer', scale: 1.35, hat: 0xc3ccd6, hatKind: 'knight', belly: true },
  zombie: { skin: 0xa9c79a, shirt: 0x46606a, pants: 0x353844, ears: false, tool: 'none', scale: 0.95, hat: null, hatKind: 'none', gear: 'rags' },
} as const;

/** What tells raiders apart: thieves carry a sack, wreckers a hammer, slayers a blade. */
const ROLE_STYLE: Record<'goblin' | 'bandit', Record<Role, Partial<HumanoidStyle>>> = {
  goblin: {
    thief: { tool: 'sack' },
    wrecker: { tool: 'hammer', shirt: 0x6a7078, hat: 0x8b95a1, hatKind: 'helmet' },
    slayer: { tool: 'sword', shirt: 0x9a2f2a, hat: 0xc0392b, hatKind: 'hood' },
  },
  bandit: {
    thief: { tool: 'sack' },
    wrecker: { tool: 'hammer', shirt: 0x5a6068, hat: 0x6f7884, hatKind: 'helmet' },
    slayer: { tool: 'sword', shirt: 0x6a1f24 },
  },
};

/** Numbers per kind (sieges, minions, Treasure Goblins; raids: danger.ts); `n` is the wave. */
const ENEMY_DEF: Record<EnemyKind, { hp: (n: number) => number; speed: number; jitter: number; dmg: number; knock: number; coins: number; worth: number; reach: number }> = {
  goblin: { hp: (n) => 3 + n * 1.3, speed: 2.5, jitter: 0.5, dmg: 1, knock: 6, coins: 2, worth: 1, reach: 1.15 },
  bandit: { hp: (n) => 10 + n * 3, speed: 1.8, jitter: 0, dmg: 3, knock: 3, coins: 5, worth: 1, reach: 1.15 },
  boss: { hp: (n) => BOSS.baseHp + n * BOSS.hpPerWave, speed: BOSS.speed, jitter: 0, dmg: BOSS.dmg, knock: 0.8, coins: 24, worth: 3, reach: 1.75 },
  treasure: { hp: (n) => 8 + n * 2.5, speed: 3.4, jitter: 0, dmg: 0, knock: 6, coins: 0, worth: 0, reach: 1.15 },
  // only ever raid (danger.ts has the rest)
  archer: { hp: RAIDER.archer.hp, speed: 2.3, jitter: 0.3, dmg: 2, knock: 5, coins: 4, worth: 1, reach: 1.15 },
  brute: { hp: RAIDER.brute.hp, speed: 1.4, jitter: 0, dmg: 4, knock: 0.3, coins: 10, worth: 1.2, reach: 1.6 },
  torcher: { hp: RAIDER.torcher.hp, speed: 2.3, jitter: 0.2, dmg: 2, knock: 4, coins: 5, worth: 1, reach: 1.15 },
  shaman: { hp: RAIDER.shaman.hp, speed: 2.2, jitter: 0, dmg: 1, knock: 4, coins: 8, worth: 1, reach: 1.15 },
  ironclad: { hp: RAIDER.ironclad.hp, speed: 1.7, jitter: 0, dmg: 3, knock: 1, coins: 8, worth: 1.2, reach: 1.3 },
  zombie: { hp: RAIDER.zombie.hp, speed: 1.5, jitter: 0.7, dmg: 1, knock: 3.5, coins: 1, worth: 1, reach: 1.15 },
};
/** The zone that lies on a side of the camp. */
const SIDE_ZONE: Record<Side, ZoneId> = { n: 'north', e: 'quarry', s: 'south', w: 'west' };
/** Only the king and the Treasure Goblin have a rig of their own. */
const OWN_RIG: ReadonlySet<EnemyKind> = new Set<EnemyKind>(['boss', 'treasure']);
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
  /** When the last damage number of a raid showed. */
  private numT = -9;
  private nextId = 1;
  /** Rigs by look. */
  private pool = new Map<string, Array<Humanoid | RaiderRig>>();
  private raiders: Raiders;
  /** Strikes on the player under way. */
  private strikers = 0;
  private treasureT = 75;
  private tmp = new THREE.Vector3();
  private ctrl = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private warned = false;
  private waveKills = 0;
  /** Raiders of the running wave in all. */
  private waveSize = 0;
  private waveKings = 0;
  /** Elites brought down this wave (their dust is paid when it ends). */
  private waveElites = 0;
  private ctx: WaveCtx = { n: 1, hpMul: 1, dmgMul: 1, siege: false };
  /** Siege: elites still to come this wave. */
  private elitesDue = 0;
  private bombs: Bomb[] = [];
  /** The next raid, once it was made; what is left of the running one. */
  private plan: RaidPlan | null = null;
  private planKey = '';
  private bursts: RaidPlan['bursts'] = [];
  private burst: { left: number; sides: Side[]; at: Array<{ x: number; z: number }>; i: number; size: number } | null = null;
  private burstT = 0;
  /** A Night Horde is on. */
  horde = false;
  /** Ground markers (flushed in render()). */
  rings: Rings;
  private waveEscaped = 0;
  /** Waves in a row without a thief getting away. */
  private cleanStreak = 0;
  private waveRepelled = 0;
  private waveTimedOut = 0;
  private waveStolen = 0;
  private waveLootLost = 0;
  private waveLootWorth = 0;
  private sepBuf: number[] = [];
  private raidWarned = false;
  private static UNIT_Z = new THREE.Vector3(0, 0, 1);
  private static ONE = new THREE.Vector3(1, 1, 1);

  constructor(private g: Game) {
    this.rings = new Rings(g.scene);
    this.raiders = new Raiders(g, this);
    this.ctx.n = g.save.wave + 1;
  }

  get enemiesLeft(): number {
    let n = this.spawnQueue.length;
    for (const e of this.enemies) if ((e.state !== 'dying' || e.rise > 0) && e.kind !== 'treasure' && !e.minion) n++;
    return n;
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
    e.body?.reset();
    e.rig.material.color.setHex(0xffffff);
    const key = lookKey(e);
    const free = this.pool.get(key);
    if (free) free.push(e.rig);
    else this.pool.set(key, [e.rig]);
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
    const g = this.g;
    const rank = s.meta.ascend.rank;
    const plan = this.planNext();
    const boss = plan.kings > 0;
    // as strong as the player is right now: nothing bought in the middle of it changes that
    const hit = g.power * g.war.blade();
    const strong = strongHp(hit, s.meta.stars);
    const mercy = g.danger.mercy * (g.season.vow('noTowers') ? STRONG.noTowers : 1);
    this.begin({
      n,
      hpMul: waveHpMul(n, s.scaleFrom) * strong * mercy,
      dmgMul: waveDmgMul(n, s.scaleFrom) * strongDmg(g.maxHp, g.war.plate(), s.meta.seasons > 0 ? n + VETERAN : n, rank) * mercy,
      siege: false,
      smash: smashMul(n, rank, s.meta.seasons) * mercy,
      guard: Math.pow(strong * mercy, STRONG.guard),
      tower: strongTower(hit),
      rush: 1 + STRONG.rushRank * rank,
    });
    g.danger.beginWave();
    if (called) g.danger.touched();
    this.spawnQueue = [...plan.units];
    this.waveSize = plan.units.length;
    this.bursts = plan.bursts.map((x) => ({ ...x }));
    this.burst = null;
    this.burstT = 0;
    this.horde = plan.horde;
    this.plan = null;
    g.hud.set({ result: null });
    const from = list(plan.sides);
    this.g.sfx.horn();
    // one dragon per 10th wave, ever (a reload mid-wave can't summon another hoard)
    if (plan.dragon) this.dragonIn(n, 6);
    else if (plan.horde) this.g.sfx.howl();
    if (!plan.dragon || plan.sides.length > 1) this.g.toast(plan.horde ? `🧟 Wave ${n}: NIGHT HORDE from ${from}!` : boss ? `👑 Wave ${n}: the Goblin King comes from ${from}!` : `⚔️ Wave ${n}: raiders from ${from}!`);
    if (plan.horde && plan.fresh === 'zombie') this.introduce('zombie');
    this.g.shake(boss ? 0.5 : 0.25);
  }

  /** The raid that comes next (made once, so it can be told in advance). */
  planNext(): RaidPlan {
    const s = this.g.save;
    const n = s.wave + 1;
    const sides: Side[] = ['n', 'e', 's', 'w'];
    const open = sides.filter((x) => this.g.zoneOpen(SIDE_ZONE[x]));
    const key = `${n}|${s.danger.losses}|${open.join('')}|${s.meta.seen.length}`;
    if (this.plan && this.planKey === key) return this.plan;
    this.planKey = key;
    return (this.plan = planRaid({ n, seasons: s.meta.seasons, rank: s.meta.ascend.rank, stars: s.meta.stars, losses: s.danger.losses, open, shut: sides.filter((x) => !open.includes(x)), seen: s.meta.seen, dragon: n % DRAGON.every === 0 && s.dragonWave < n }));
  }

  /** What the HUD tells about it: only shortly before. */
  preview(): RaidPlan | null {
    const s = this.g.save;
    if (this.waveActive || this.g.finale || s.danger.wait || s.waveTimer > RAID.preview) return null;
    return this.planNext();
  }

  /** It is getting dark (a Night Horde is on, or close). */
  get darkening(): boolean {
    if (this.waveActive) return this.horde;
    const s = this.g.save;
    return s.waveTimer <= HORDE.dusk && !s.danger.wait && !this.g.finale && isHorde(s.wave + 1);
  }

  /** Somebody new: told once, ever. */
  private introduce(k: Fresh): void {
    const g = this.g;
    if (g.save.meta.seen.includes(k)) return;
    g.save.meta.seen.push(k);
    const card = INTRO[k];
    g.hud.set({ intro: card });
    g.sfx.reveal();
    g.addTimer(7, () => {
      if (g.hud.state.intro === card) g.hud.set({ intro: null });
    });
  }

  /** The card after a wave. */
  private report(card: HudResult): void {
    const g = this.g;
    for (const w of g.walls.list) if (w.down) card.broken.push(g.wallLabel(w.def.id));
    g.hud.set({ result: card, intro: null });
    g.addTimer(6.5, () => {
      if (g.hud.state.result === card) g.hud.set({ result: null });
    });
  }

  /** How hard raiders hit things that stand still. */
  get smashing(): number {
    return this.ctx.smash ?? 1;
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
    this.waveLootWorth = 0;
    this.waveRepelled = 0;
    this.waveTimedOut = 0;
    this.raidWarned = false;
    this.bursts = [];
    this.burst = null;
    this.horde = false;
    this.raiders.clear();
  }

  private fillQueue(goblins: number, bandits: number, kings: number): void {
    const q = this.spawnQueue;
    for (let i = 0; i < goblins; i++) q.push('goblin');
    for (let i = 0; i < bandits; i++) q.splice(Math.floor(Math.random() * q.length), 0, 'bandit');
    for (let i = 0; i < kings; i++) q.splice(Math.floor(q.length / 2), 0, 'boss');
  }

  /** Guards' blows in the running raid. */
  get guardMul(): number {
    return this.waveActive ? (this.ctx.guard ?? 1) : 1;
  }

  /** What got away in the running wave. */
  get got(): { gold: number; items: number; worth: number } {
    return { gold: this.waveStolen, items: this.waveLootLost, worth: this.waveStolen + this.waveLootWorth };
  }

  /** Before the camp is looted: what they carry counts with it. */
  giveBack(): void {
    const s = this.g.save;
    for (const e of this.enemies) {
      s.gold += e.purse;
      s.coinPile += e.stolen - e.purse;
      e.stolen = e.purse = 0;
      this.dropLoot(e, 0);
    }
  }

  /** The raiders run off. */
  raidLost(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if ((e.state === 'dying' && e.rise <= 0) || !e.raid) continue;
      this.g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: 10, color: [0x5a8a3a, 0xff6a00, 0x3a3436], speed: 3, up: 4, size: 0.13 });
      this.remove(e, i);
    }
    this.bombs.length = 0;
    this.raiders.clear();
    this.spawnQueue = [];
    this.bursts = [];
    this.burst = null;
    this.horde = false;
    this.elitesDue = 0;
    this.waveActive = false;
    this.warned = false;
    this.cleanStreak = 0;
    this.g.war.lock();
  }

  /** Hits about to land (read by tests). */
  threats(): Array<{ id: number; x: number; z: number; r: number; t: number }> {
    const out: Array<{ id: number; x: number; z: number; r: number; t: number }> = [];
    for (const e of this.enemies) if (e.raid && e.wind > 0 && !e.victim && !e.mark && e.state !== 'dying') out.push({ id: e.id, x: e.aimX, z: e.aimZ, r: this.def(e).r, t: Math.max(0, this.def(e).wind - e.wind) + (e.kind === 'archer' || e.kind === 'torcher' ? 0.5 : 0) });
    this.raiders.threats(out);
    return out;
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

  /** A spot on this side of the camp where a squad gathers. */
  private front(side: Side): { x: number; z: number } {
    const g = this.g;
    const id = SIDE_ZONE[side];
    const p = g.player.pos;
    const best: Array<{ x: number; z: number }> = [];
    const rest: Array<{ x: number; z: number }> = [];
    if (!g.zoneOpen(id)) {
      // straight out of the woods at the edge of camp
      const r = ZONE_BY_ID.camp.rect;
      for (let i = 0; i < 12; i++) {
        const u = -10 + (i / 11) * 20;
        const at = side === 'n' ? { x: u, z: r.z0 + 0.6 } : side === 's' ? { x: u, z: r.z1 - 0.6 } : side === 'w' ? { x: r.x0 + 0.6, z: u } : { x: r.x1 - 0.6, z: u };
        if ((side === 'e' && Math.abs(u) < 3) || !g.walkable(at.x, at.z, 0.4)) continue;
        ((at.x - p.x) ** 2 + (at.z - p.z) ** 2 > 49 ? best : rest).push(at);
      }
    } else {
      const r = ZONE_BY_ID[id].rect;
      const M = 0.8;
      for (let i = 0; i < 24; i++) {
        const f = (i % 8) / 7;
        const x = r.x0 + M + (r.x1 - r.x0 - 2 * M) * f;
        const z = r.z0 + M + (r.z1 - r.z0 - 2 * M) * f;
        // the three edges that don't face the camp
        const e = Math.floor(i / 8);
        const at = side === 'n' || side === 's' ? (e === 0 ? { x, z: side === 'n' ? r.z0 + M : r.z1 - M } : { x: e === 1 ? r.x0 + M : r.x1 - M, z }) : e === 0 ? { x: side === 'w' ? r.x0 + M : r.x1 - M, z } : { x, z: e === 1 ? r.z0 + M : r.z1 - M };
        // far enough to be seen coming, close enough to arrive with the others
        const d = Math.hypot(at.x, at.z);
        if (d < 22 || d > 36 || !g.walkable(at.x, at.z, 0.4) || (at.x - p.x) ** 2 + (at.z - p.z) ** 2 < 36) continue;
        // out of the wild rather than out of a region the player owns
        let shared = false;
        for (const o of ZONES) {
          if (o.id === id || !g.zoneOpen(o.id) || o.id === 'bridge') continue;
          const q = o.rect;
          if (at.x > q.x0 - 1.5 && at.x < q.x1 + 1.5 && at.z > q.z0 - 1.5 && at.z < q.z1 + 1.5) shared = true;
        }
        (shared ? rest : best).push(at);
      }
    }
    const from = best.length ? best : rest;
    return from.length ? from[Math.floor(Math.random() * from.length)] : this.spawnPoint(42);
  }

  /** Squads: several sides at once, the next ones when these are nearly gone (or it takes too long). */
  private pour(dt: number): void {
    const g = this.g;
    let b = this.burst;
    if (!b || b.left <= 0) {
      this.burstT -= dt;
      let alive = 0;
      for (const e of this.enemies) if (e.raid && (e.state !== 'dying' || e.rise > 0) && !e.fleeing) alive++;
      if (b && alive <= b.size * RAID.thin) this.burstT = Math.min(this.burstT, 1.5);
      if (b && this.burstT > 0) return;
      const next = this.bursts.shift();
      // whatever else is queued comes the same way
      b = this.burst = { left: next ? next.n : this.spawnQueue.length, sides: next?.sides ?? b?.sides ?? ['n'], at: [], i: 0, size: next ? next.n : this.spawnQueue.length };
      b.at = b.sides.map((x) => this.front(x));
      this.burstT = RAID.gap;
      this.spawnT = 0.4;
      if (this.spawnQueue.length < this.waveSize) g.sfx.horn();
    }
    this.spawnT -= dt;
    while (this.spawnT <= 0 && b.left > 0 && this.spawnQueue.length) {
      this.spawnT += RAID.pour;
      if (!this.hasRoom()) {
        this.spawnT = 0.3;
        break;
      }
      b.left--;
      const at = b.at[b.i++ % b.at.length];
      this.spawnNext(this.beside(at, b.i));
    }
    if (!this.spawnQueue.length) b.left = 0;
  }

  /** Shoulder to shoulder around a spot. */
  private beside(at: { x: number; z: number }, i: number): { x: number; z: number } {
    for (let k = 0; k < 4; k++) {
      const a = i * 2.4 + k * 1.7;
      const r = (0.5 + Math.sqrt(i) * 0.5) * (1 - k * 0.2);
      const x = at.x + Math.cos(a) * r;
      const z = at.z + Math.sin(a) * r;
      if (this.g.walkable(x, z, 0.35)) return { x, z };
    }
    return at;
  }

  private spawnNext(at?: { x: number; z: number }): void {
    let left = 0;
    for (const k of this.spawnQueue) if (k !== 'boss') left++;
    const kind = this.spawnQueue.shift()!;
    this.spawn(kind, { at, elite: kind === 'goblin' || kind === 'bandit' ? this.rollElite(left) : null });
  }

  private spawn(kind: EnemyKind, o: SpawnOpts = {}): Enemy {
    const { ctx } = this;
    const wave = kind !== 'treasure';
    const def = ENEMY_DEF[kind];
    const elite = o.elite ?? null;
    const small = !!o.small;
    const warlord = !!o.warlord;
    const sp = o.at ?? this.spawnPoint(ctx.siege ? SIEGE.range : undefined);
    const raid = wave && !ctx.siege && o.minion === undefined;
    const role: Role = raid ? this.pickRole(kind as RaiderKind) : 'slayer';
    const style = { ...ENEMY_STYLE[kind], ...(raid && (kind === 'goblin' || kind === 'bandit') ? ROLE_STYLE[kind][role] : null) };
    const scale = warlord ? WARLORD.scale : style.scale * (elite ? ELITE.size : 1) * (small ? 0.7 : 1);
    const look = lookKey({ kind, raid, role });
    const rig = this.pool.get(look)?.pop() ?? (OWN_RIG.has(kind) ? new Humanoid(style) : new RaiderRig(look, style.scale));
    const body = rig instanceof RaiderRig ? rig : null;
    if (body) body.stance = kind === 'zombie' ? 'shamble' : kind === 'brute' ? 'guard' : 'none';
    rig.root.visible = true;
    rig.root.scale.setScalar(scale);
    rig.material.color.setHex(elite ? AFFIX[elite].tint : warlord ? 0xff9a8a : 0xffffff);
    if (!body) this.g.scene.add(rig.root);
    const hp = o.minion ?? (raid ? RAIDER[kind as RaiderKind].hp(raidLevel(ctx.n)) : def.hp(wave ? ctx.n : this.g.save.wave + 1)) * (wave ? ctx.hpMul : 1) * (elite ? ELITE.hp : 1) * (small ? 0.5 : 1) * (warlord ? WARLORD.hp : 1) * (raid ? soloHp(kind as RaiderKind, this.g.save.meta.stars) : 1);
    if (kind === 'boss') {
      this.g.sfx.horn();
      this.g.shake(0.4);
    }
    const target = ctx.siege ? this.campTarget() : this.pickTarget(kind, sp.x, null);
    const site = raid && role === 'wrecker' ? this.pickSite(sp.x, sp.z, kind) : null;
    const e: Enemy = {
      target,
      retargets: 0,
      loot: [],
      wall: null,
      fleeing: false,
      bashT: 0,
      held: null,
      id: this.nextId++,
      kind,
      rig,
      body,
      scale,
      reach: warlord ? WARLORD.reach : def.reach,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      yaw: Math.atan2(-sp.x, -sp.z),
      hp,
      maxHp: hp,
      speed: (warlord ? WARLORD.speed : def.speed + Math.random() * def.jitter) * (elite === 'swift' ? 1.6 : 1) * (small ? 1.2 : 1) * (kind === 'zombie' && role === 'slayer' ? 1.3 : 1),
      dmg: (raid ? RAIDER[kind as RaiderKind] : def).dmg * (wave ? ctx.dmgMul : 1) * (elite ? ELITE.dmg : 1),
      state: 'march',
      path: findPath(sp.x, sp.z, (site ?? target).x, (site ?? target).z),
      repath: 0,
      attackT: 0.6,
      swingT: -1,
      kx: 0,
      kz: 0,
      stolen: 0,
      purse: 0,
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
      raid,
      role,
      site,
      aggro: 0,
      stun: 0,
      lastHit: -99,
      sum: 0,
      sumT: -99,
      blockT: 0,
      wind: 0,
      lunge: 0,
      victim: null,
      aimX: 0,
      aimZ: 0,
      cool: 0.6 + Math.random() * 0.8,
      look: Math.random() * 0.5,
      away: false,
      mark: null,
      haste: 0,
      kite: 0,
      open: 0,
      rise: 0,
      risen: false,
    };
    this.enemies.push(e);
    if (kind === 'zombie') this.g.particles.burst(sp.x, 0.2, sp.z, { count: 10, color: [0x4a3a2a, 0x6b5138, 0x2f2a24], speed: 2.4, up: 5, size: 0.17, life: 0.9 });
    else this.g.particles.burst(sp.x, 0.6, sp.z, { count: 14, color: [0x5a8a3a, 0x3d6b2a, 0x8a5a2e], speed: 3, up: 4, size: 0.14 });
    if (elite) this.g.war.introduce(elite);
    if (kind in INTRO) this.introduce(kind as Fresh);
    return e;
  }

  private def(e: Enemy): RaiderDef {
    return RAIDER[e.kind as RaiderKind];
  }

  private pickRole(kind: RaiderKind): Role {
    const [thief, wrecker] = roleMix(kind, this.ctx.n, this.g.save.meta.seasons);
    const r = Math.random();
    return r < thief ? 'thief' : r < thief + wrecker ? 'wrecker' : 'slayer';
  }

  /** What a wrecker goes for: whatever stands on its way first, the Heart when nothing is left. */
  private pickSite(x: number, z: number, kind: EnemyKind): Site {
    const d = this.g.danger;
    let best = d.heart;
    let bs = Infinity;
    // the dead only know one way
    if (kind === 'zombie' || Math.random() < (kind === 'brute' ? 0.15 : kind === 'ironclad' ? IRONCLAD.toHeart : TO_HEART)) return best;
    for (const s of d.sites) {
      if (s.broken || s.kind === 'heart') continue;
      const way = Math.hypot(s.x - x, s.z - z);
      // places outside the camp only when they are close by
      if (!s.camp && (way > 24 || Math.random() < 0.75)) continue;
      const score = way * (0.6 + Math.random() * 0.8) * (s.camp ? 1 : 1.6) * (kind === 'brute' && s.kind === 'tower' ? 0.5 : 1);
      if (score < bs) {
        bs = score;
        best = s;
      }
    }
    return best;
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
    const R = this.def(e);
    const grasp = (have: number) => Math.min(have, R.maxItems, Math.max(3, Math.ceil(have * R.items)));
    const most = Math.max(R.purse * 2000 + (s.wave + 1) * 2, g.danger.income * R.secs);
    let took = 0;
    let what = '';
    const grab = (type: CarryType, n: number) => {
      for (let i = 0; i < n; i++) e.loot.push(type);
      took += n;
      what = `${n} ${type}${n > 1 ? 's' : ''}`;
    };
    switch (e.target.kind) {
      case 'sawOut': {
        const n = grasp(s.sawOut);
        s.sawOut -= n;
        grab('plank', n);
        break;
      }
      case 'sawIn': {
        const n = grasp(s.sawIn);
        s.sawIn -= n;
        grab('log', n);
        break;
      }
      case 'masonOut': {
        const n = grasp(s.masonOut);
        s.masonOut -= n;
        grab('brick', n);
        break;
      }
      case 'market': {
        const n = grasp(s.marketStock.length);
        for (const t of s.marketStock.splice(s.marketStock.length - n, n)) e.loot.push(t);
        took += n;
        what = `${n} item${n > 1 ? 's' : ''} from the market`;
        break;
      }
      case 'coins':
      case 'fire': {
        // the mound beside the market, or the purse by the campfire
        const pile = e.target.kind === 'coins';
        const have = pile ? s.coinPile : s.gold;
        const n = Math.floor(Math.min(have, most, Math.max(pile ? 18 : 6, have * (pile ? R.coins : R.purse))));
        if (pile) s.coinPile -= n;
        else {
          s.gold -= n;
          e.purse += n;
        }
        e.stolen += n;
        took += n;
        what = `${fmt(n)} gold`;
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
    if (!byPlayer && e.raid && e.kind === 'boss') dmg *= KING_THROUGH;
    else if (!byPlayer && e.kind === 'ironclad') {
      dmg *= IRONCLAD.through;
      if (e.kite <= 0) {
        e.kite = 1.5;
        this.g.sfx.clang();
        this.g.overlayText(e.pos, 'CLANG', 'info', 2.4);
      }
    }
    if (e.kind === 'brute') {
      if (!byPlayer) dmg *= BRUTE.tower;
      else if (e.open <= 0) {
        const dx = fromX - e.pos.x;
        const dz = fromZ - e.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        if ((dx / l) * Math.sin(e.yaw) + (dz / l) * Math.cos(e.yaw) > BRUTE.front) {
          dmg *= BRUTE.through;
          this.g.sfx.clang();
          if (this.g.time > e.blockT) {
            e.blockT = this.g.time + 1.2;
            this.g.overlayText(e.pos, 'BLOCKED', 'info', 2.6);
          }
          this.g.particles.burst(e.pos.x + (dx / l) * 0.9, 1.1, e.pos.z + (dz / l) * 0.9, { count: 6, color: [0xffe14a, 0xffffff], speed: 4, up: 2, size: 0.08, life: 0.3 });
        }
      }
    }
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

  private hit(e: Enemy, dmg: number, fromX: number, fromZ: number, byPlayer: boolean, crit: boolean, quiet = false): void {
    const shielded = this.bannered(e);
    if (shielded) dmg *= 0.5;
    e.hp -= dmg;
    e.rig.flash();
    const dx = e.pos.x - fromX;
    const dz = e.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    let kb: number = ENEMY_DEF[e.kind].knock * (e.warlord ? 0.3 : e.elite ? 0.6 : 1);
    if (e.raid) kb = this.react(e, byPlayer);
    e.kx += (dx / l) * kb;
    e.kz += (dz / l) * kb;
    this.g.particles.burst(e.pos.x, 0.9, e.pos.z, { count: 6, color: shielded ? [0xff5ad0, 0xffffff] : [0xffffff, 0xffe14a], speed: 3, up: 3, size: 0.09, life: 0.35 });
    if (!quiet) {
      // many quick blows add up to one number
      e.sum += dmg;
      if (this.g.time - e.sumT > 0.4 || (e.hp <= 0 && e.kind !== 'zombie')) {
        // in a raid small and few: the raiders have to stay visible
        if (!e.raid) this.g.overlayText(e.pos, `-${fmt(Math.max(1, Math.round(e.sum)))}`, 'bad', 1.6);
        else if (byPlayer && this.g.time - this.numT > NUM_GAP) {
          this.numT = this.g.time;
          this.tmp.set(e.pos.x + (Math.random() - 0.5) * 1.2, 0, e.pos.z + (Math.random() - 0.5) * 1.2);
          this.g.overlayText(this.tmp, fmt(Math.max(1, Math.round(e.sum))), 'dmg', 2.2);
        }
        e.sum = 0;
        e.sumT = this.g.time;
      }
      this.g.sfx.hit();
    }
    if (byPlayer) this.g.shake(0.12);
    if (e.hp <= 0) this.down(e, byPlayer, crit);
    else if (e.warlord) this.callAdds(e);
  }

  /** Out of HP: the dead get up once more, unless something put them down for good. */
  private down(e: Enemy, byPlayer: boolean, crit: boolean): void {
    if (e.kind !== 'zombie' || e.risen || !byPlayer || crit || this.g.frenzyT > 0) return this.kill(e, byPlayer, crit);
    e.state = 'dying';
    e.rise = HORDE.rise * (0.8 + Math.random() * 0.5);
    e.risen = true;
    e.dieT = 0;
    e.wind = e.lunge = 0;
    e.swingT = -1;
    e.victim = null;
    this.g.sfx.enemyDie();
  }

  /** On the ground, then up again. */
  private getUp(e: Enemy, dt: number, time: number): void {
    const g = this.g;
    e.rise -= dt;
    const b = e.body!;
    g.moveAgent(e.pos, e.pos.x + e.kx * dt, e.pos.z + e.kz * dt, 0.35, null);
    const k = Math.exp(-7 * dt);
    e.kx *= k;
    e.kz *= k;
    // a twitch before it stands
    b.down = e.rise > 0.7 ? Math.min(1, b.down + dt * 5) : Math.max(0, e.rise / 0.7);
    b.swing = -1;
    b.animate(dt, 0, time);
    b.root.position.copy(e.pos);
    b.root.rotation.z = e.rise < 1.4 && e.rise > 0.7 ? Math.sin(time * 40) * 0.07 : 0;
    if (e.rise > 0) return;
    e.rise = 0;
    b.down = 0;
    e.hp = e.maxHp * HORDE.riseHp;
    e.state = 'march';
    e.wall = null;
    e.path.length = 0;
    e.cool = 0.5;
    g.sfx.groan();
    g.particles.burst(e.pos.x, 0.3, e.pos.z, { count: 8, color: [0x9dff6a, 0x4a3a2a], speed: 2, up: 4, size: 0.12, life: 0.7 });
  }

  /** A raider was hit: only the first blow staggers it, and it turns on you. Returns the knockback. */
  private react(e: Enemy, byPlayer: boolean): number {
    const R = this.def(e);
    if (!byPlayer) return R.knock2;
    const t = this.g.time;
    const first = t - e.lastHit > 5;
    e.lastHit = t;
    // someone with the loot on its back only runs
    if (e.state !== 'flee' && e.kind !== 'brute' && (e.role !== 'thief' || e.aggro > 0 || Math.random() < 0.3)) e.aggro = e.kind === 'zombie' ? AGGRO * 0.4 : AGGRO;
    if (!first) return R.knock2;
    if (R.stun > 0 && !e.elite) {
      e.stun = R.stun;
      e.wind = e.lunge = 0;
      e.mark = null;
      e.victim = null;
    }
    return R.knock * (e.elite ? 0.6 : 1);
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
      else if (e.elite === 'bomber') this.bombs.push({ x: e.pos.x, z: e.pos.z, t: 0, dmg: ELITE.blast * this.ctx.hpMul, playerDmg: ELITE.blastPlayer * (e.raid ? 0.6 : 1) * this.ctx.dmgMul });
    }
    g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: e.kind === 'zombie' ? 16 : 26, color: e.kind === 'zombie' ? [0xa9c79a, 0xe8e6d0, 0x46606a, 0x9dff6a] : [0x7bc043, 0xffffff, 0x5a8a3a, 0xffe14a], speed: 5, up: 6, size: 0.15 });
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
      this.dropGold(e);
    }
    // recovered loot pops back out for the taking
    if (e.loot.length) g.overlayText(e.pos, 'Loot recovered!', 'info', 2.4 * e.scale);
    this.dropLoot(e);
    if (e.kind !== 'boss' && e.kind !== 'zombie' && Math.random() < (e.kind === 'bandit' || e.kind === 'brute' ? 1 : 0.5)) g.pickups.spawn('meat', e.pos.x, 0.8, e.pos.z, 1, 1.5);
  }

  /** Stolen gold: what came out of the purse is not earned twice. */
  private dropGold(e: Enemy): void {
    const chunks = Math.min(10, Math.ceil(e.stolen));
    for (let i = 0; i < chunks; i++) this.g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, e.stolen / chunks, 3, e.purse / chunks);
    e.stolen = e.purse = 0;
  }

  /** Stolen goods: a few pop out for the taking, a big load goes home by itself. */
  private dropLoot(e: Enemy, pop = LOOT_POP): void {
    const g = this.g;
    const s = g.save;
    for (let i = 0; i < e.loot.length; i++) {
      const t = e.loot[i];
      if (i < pop) g.pickups.spawn(t, e.pos.x, 1 * e.scale, e.pos.z, 1, 3.2);
      else if (e.target.kind === 'sawOut') s.sawOut++;
      else if (e.target.kind === 'sawIn') s.sawIn++;
      else if (e.target.kind === 'masonOut') s.masonOut++;
      else s.marketStock.push(t);
    }
    e.loot = [];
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
    if (s.danger.wait && s.waveTimer < 12) s.waveTimer = 12;
    if (g.finale && !this.waveActive) {
      // the Elder comes alone: the next wave waits
    } else if (!this.waveActive) {
      s.waveTimer -= dt;
      if (s.waveTimer <= RAID.preview && !this.warned && !s.danger.wait) {
        this.warned = true;
        g.sfx.drums();
        g.feel.haptic('alarm');
        if (this.planNext().horde) g.toast('🌙 Night falls early: the dead are coming!');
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
        if (!this.ctx.siege) this.pour(dt);
        else if ((this.spawnT -= dt) <= 0) {
          this.spawnT = SIEGE.spawnEvery;
          if (this.hasRoom()) this.spawnNext();
        }
      } else if (this.enemies.some((e) => e.kind !== 'treasure' && !e.minion) || this.bombs.length) {
        // still fighting
      } else if (this.ctx.siege) g.siege.onFieldClear();
      else {
        this.waveActive = false;
        this.horde = false;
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
        const def = g.danger.settle(clean);
        const bonus = Math.round((waveChest(s.wave) * g.valueMul + def.flat) * def.mul * chestMul * (total ? held / total : 1) * (clean ? 1.5 : 1));
        // a king that fell leaves a chest: in the save with the finished wave
        const king = this.waveKings > 0 && s.wave % BOSS.every === 0 ? g.relics.kingChest(s.wave) : null;
        if (bonus > 0) this.chest(bonus);
        // chest and dust are in the save together with the finished wave
        if (king || dust) g.persist();
        if (king) {
          g.relics.announce(king.tier, king.n);
        } else if (this.waveKings === 0 && s.wave % BOSS.every === 0 && s.chestWave < s.wave) g.toast('👑 The Goblin King got away with his chest!');
        this.cleanStreak = clean ? this.cleanStreak + 1 : 0;
        g.record('cleanWaves', this.cleanStreak);
        this.report({ wave: s.wave, rank: !clean ? 0 : def.rank === 2 ? 2 : 1, heart: Math.ceil(def.low * 100), chest: bonus, mul: def.mul, dust, gold: Math.round(this.waveStolen), items: this.waveLootLost, broken: g.danger.brokenNames(), note: !clean && !won && this.waveEscaped === 0 ? 'Too few of them fell for a clean wave' : null, tip: defenceAdvice(g)?.text ?? null });
        if (!clean) {
          g.sfx.deny();
        } else {
          if (def.rank === 2) {
            g.sfx.fanfare();
            g.feel.haptic('reveal');
          } else g.sfx.unlock2();
          g.react(3, 'wave');
        }
      }
    }

    // --- enemies
    // nobody bothers with a hero who is fast asleep
    const playerOk = pl.dead <= 0 && !g.danger.dozing;
    this.strikers = 0;
    for (const e of this.enemies) if ((e.wind > 0 || e.lunge > 0) && !e.victim && e.state !== 'dying') this.strikers++;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.spawnT += dt;
      // backstop: nobody lingers forever (prevents a wave from hanging)
      if (e.state !== 'dying' && !e.warlord && e.spawnT > (this.ctx.siege ? 240 : e.raid ? 180 : 110)) {
        this.despawn(e, i, true);
        continue;
      }
      if (e.rise > 0) {
        this.getUp(e, dt, time);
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
      if (e.raid) {
        speed01 = this.raider(e, dt, pdx, pdz, pd, playerOk);
        if (e.away) {
          this.despawn(e, i);
          continue;
        }
        this.hold(e, px, pz);
        e.rig.root.position.copy(e.pos);
        e.rig.root.rotation.y = e.yaw;
        e.rig.swing = e.wind > 0 ? Math.min(0.34, (e.wind / this.def(e).wind) * 0.35) : e.lunge > 0 ? 0.45 : e.swingT;
        if (e.body && e.kind === 'zombie' && e.spawnT < 0.9) e.rig.root.position.y = -1.5 * (1 - e.spawnT / 0.9);
        if (e.body && (e.kind === 'archer' || e.kind === 'shaman')) e.body.stance = e.wind > 0 ? (e.kind === 'archer' ? 'aim' : 'cast') : 'none';
        e.rig.animate(dt, speed01, time);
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
        // nothing to steal: from the middle of the camp they come for the player
        if (Math.hypot(e.pos.x - e.target.x, e.pos.z - e.target.z) < 2.5) e.hunt = true;
      } else if (e.state === 'bash') {
        const w = g.walls.get(e.wall);
        e.bashT += dt;
        if (!w || w.down || this.knockedOff(w, e)) {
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
              else g.walls.damage(w, (WALL_DMG[e.kind] ?? 2) * (e.elite === 'bomber' ? 3 : 1), wp);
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
      this.hold(e, px, pz);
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
      // nobody is shoved off the bridge or the map: there would be no way back
      if (!g.walkable(e.pos.x, e.pos.z) && g.walkable(pre[k * 2], pre[k * 2 + 1])) {
        e.pos.x = pre[k * 2];
        e.pos.z = pre[k * 2 + 1];
      }
      this.hold(e, pre[k * 2], pre[k * 2 + 1]);
    }

    this.updateBombs(dt);
    this.raiders.update(dt);

    // --- towers
    const perShot = g.war.ammo();
    const supply = g.atlas.supply;
    for (const t of this.towers) {
      const cfg = TOWER[t.kind];
      const st = s.towers[t.slot];
      if (st && supply) st.ammo = Math.max(st.ammo, Math.min(g.ammoCap(t.kind), st.ammo + g.ammoCap(t.kind) * supply * dt));
      t.cooldown -= dt * g.relics.towerRate(t.x, t.z);
      t.fireAnim = Math.max(0, t.fireAnim - dt * 3);
      // a broken one stands still until it is repaired
      if (g.danger.towerBroken(t.slot)) {
        t.cooldown = Math.max(0, t.cooldown);
        continue;
      }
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
    g.danger.addWindfall(gold);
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
      this.dropLoot(e);
      if (e.stolen > 0) this.dropGold(e);
    } else if (e.loot.length || e.stolen > 0) {
      this.waveEscaped++;
      this.waveStolen += e.stolen;
      this.waveLootLost += e.loot.length;
      for (const t of e.loot) this.waveLootWorth += g.priceOf(t);
    } else this.waveRepelled++;
    e.loot = [];
    e.stolen = e.purse = 0;
    this.remove(e, i);
  }

  /** Standing walls hold the line. */
  private hold(e: Enemy, px: number, pz: number): void {
    const w = this.g.walls.block(e.pos, px, pz);
    if (!w || e.state === 'bash') return;
    e.state = 'bash';
    // only a new wall starts the clock again
    if (e.held !== w) e.bashT = 0;
    e.held = w;
    e.wall = w.def.id;
    e.swingT = -1;
    e.attackT = 0.35;
    e.path = [];
  }

  // ---- raiders

  /** Where its job takes it. */
  private goal(e: Enemy): { x: number; z: number } {
    return e.fleeing ? e.home : e.role === 'thief' ? e.target : (e.site ?? this.g.danger.heart);
  }

  /** A way to (x,z). */
  route(e: Enemy, x: number, z: number): void {
    e.path = findPath(e.pos.x, e.pos.z, x, z);
  }

  private march(e: Enemy): void {
    e.state = e.fleeing ? 'flee' : 'march';
    e.swingT = -1;
    const to = this.goal(e);
    e.path = findPath(e.pos.x, e.pos.z, to.x, to.z);
  }

  /** One raider's turn; returns how fast it walks (0..1). */
  private raider(e: Enemy, dt: number, pdx: number, pdz: number, pd: number, playerOk: boolean): number {
    const g = this.g;
    const R = this.def(e);
    e.cool -= dt;
    e.aggro = Math.max(0, e.aggro - dt);
    e.open = Math.max(0, e.open - dt);
    if (e.kind === 'ironclad') e.kite -= dt;
    if (e.haste > 0) {
      e.haste -= dt;
      e.cool -= dt * 0.35;
    }
    // it is still climbing out of the ground
    if (e.kind === 'zombie' && e.spawnT < 0.9) return 0;
    if (e.stun > 0) {
      e.stun -= dt;
      e.swingT = -1;
      return 0;
    }
    if (e.state === 'bash') {
      e.bashT += dt;
      if (e.bashT > GIVE_UP && !e.fleeing && e.kind !== 'ironclad') {
        // the wall held: slink off empty-handed
        e.wall = null;
        e.fleeing = true;
        e.wind = e.lunge = 0;
        e.mark = null;
        this.march(e);
        g.overlayText(e.pos, 'Gave up!', 'info', 2 * e.scale);
        return 0;
      }
    }
    const own = e.fleeing ? null : this.raiders.turn(e, R, dt, pdx, pdz, pd, playerOk);
    if (own !== null) return own;
    if (e.lunge > 0) return this.lungeOn(e, R, dt);
    if (e.wind > 0) return this.windUp(e, R, dt, playerOk);
    if (e.state === 'flee') {
      e.away = this.walk(e, dt);
      return 1;
    }
    // close to what it came for, nothing turns an Ironclad away
    const job = e.kind === 'ironclad' && (e.site ?? g.danger.heart);
    const stubborn = job && (job.x - e.pos.x) ** 2 + (job.z - e.pos.z) ** 2 < IRONCLAD.stubborn ** 2;
    const hunts = playerOk && !e.fleeing && !stubborn && (e.aggro > 0 ? pd < SIGHT.aggro : e.role === 'slayer' ? pd < SIGHT.slayer : e.kind === 'zombie' ? pd < SIGHT.dead : e.role === 'wrecker' && pd < SIGHT.near && e.state !== 'smash');
    if (e.state === 'bash') return this.bash(e, R, dt, hunts, pd);
    if (hunts) return this.chase(e, R, dt, pdx, pdz, pd);
    if (e.state === 'chase') this.march(e);
    if (e.cool <= 0 && e.role !== 'thief' && e.kind !== 'ironclad' && this.findHelper(e, dt)) return 0;
    if (e.state === 'smash') return this.smash(e, R, dt);
    // --- on the way
    const to = this.goal(e);
    if (!e.path.length) e.path = findPath(e.pos.x, e.pos.z, to.x, to.z);
    const d = Math.hypot(e.pos.x - to.x, e.pos.z - to.z);
    if (e.role !== 'thief') {
      // a slayer without a victim goes for the Heart
      const site = e.site ?? g.danger.heart;
      if (d < site.r + 1.05 * Math.max(1, e.scale)) {
        e.site = site;
        e.state = 'smash';
        e.attackT = 0.2;
        e.path = [];
        return 0;
      }
      this.walk(e, dt);
      return 0.8;
    }
    this.walk(e, dt);
    if (d < 1.6) {
      // raid the pile; if it was emptied meanwhile, try somewhere else
      if (this.raid(e) > 0) {
        e.fleeing = true;
        this.march(e);
      } else if (e.retargets < 2) {
        e.retargets++;
        e.target = this.pickTarget(e.kind, e.home.x, e.target.kind);
        e.path = findPath(e.pos.x, e.pos.z, e.target.x, e.target.z);
      } else if (this.ctx.n < 3 && g.save.meta.seasons === 0) {
        // the very first ones just go home
        e.fleeing = true;
        this.march(e);
      } else {
        // nothing to steal: break something
        e.role = 'wrecker';
        e.site = this.pickSite(e.pos.x, e.pos.z, e.kind);
        this.march(e);
      }
    }
    return 0.8;
  }

  /** After the player: run up, spread around them, strike when it's their turn. */
  private chase(e: Enemy, R: RaiderDef, dt: number, pdx: number, pdz: number, pd: number): number {
    const g = this.g;
    const p = g.player.pos;
    if (e.state !== 'chase') {
      e.state = 'chase';
      e.swingT = -1;
      e.repath = 0;
    }
    const from = R.from * (e.kind === 'boss' ? 1 : Math.sqrt(e.scale));
    if (pd < from && e.cool <= 0 && (this.strikers < MAX_STRIKERS || e.kind === 'boss')) {
      this.strikers++;
      e.wind = 0.001;
      e.victim = null;
      e.aimX = p.x;
      e.aimZ = p.z;
      return 0;
    }
    if (pd > from + 2.2) {
      e.repath -= dt;
      if (e.repath <= 0 || !e.path.length) {
        e.repath = 0.4;
        e.path = findPath(e.pos.x, e.pos.z, p.x, p.z);
      }
      const v = e.speed;
      e.speed = v * R.rush * (this.ctx.rush ?? 1);
      this.walk(e, dt);
      e.speed = v;
      return 1;
    }
    // around the player, everyone on their own side
    const a = e.id * 2.399;
    const hold = Math.max(0.9, from * 0.8);
    const tx = p.x + Math.cos(a) * hold;
    const tz = p.z + Math.sin(a) * hold;
    const dx = tx - e.pos.x;
    const dz = tz - e.pos.z;
    const d = Math.hypot(dx, dz);
    e.yaw = angleLerp(e.yaw, Math.atan2(pdx, pdz), damp(e.kind === 'brute' ? BRUTE.turn : 10, dt));
    if (d < 0.3) return 0;
    const sp = Math.min(d, e.speed * R.rush * (this.ctx.rush ?? 1) * 0.85 * dt);
    g.moveAgent(e.pos, e.pos.x + (dx / d) * sp, e.pos.z + (dz / d) * sp, 0.35, null);
    return 0.7;
  }

  private windUp(e: Enemy, R: RaiderDef, dt: number, playerOk: boolean): number {
    const g = this.g;
    e.wind += dt;
    const w = e.victim;
    if (w) {
      e.aimX = w.pos.x;
      e.aimZ = w.pos.z;
    } else if (e.wind < R.wind * 0.6 && playerOk) {
      // aims a little ahead of where you run
      const v = g.player.vel;
      const lead = Math.min(1, 2.2 / Math.max(0.1, Math.hypot(v.x, v.z))) * R.wind * 0.4;
      let ax = g.player.pos.x + v.x * lead - e.pos.x;
      let az = g.player.pos.z + v.z * lead - e.pos.z;
      const l = Math.hypot(ax, az) || 1;
      const k = Math.min(1, (R.from + 1.2) / l);
      ax *= k;
      az *= k;
      e.aimX = e.pos.x + ax;
      e.aimZ = e.pos.z + az;
    }
    e.yaw = angleLerp(e.yaw, Math.atan2(e.aimX - e.pos.x, e.aimZ - e.pos.z), damp(e.kind === 'brute' ? BRUTE.turn * 1.5 : 14, dt));
    if (e.wind >= R.wind) {
      e.wind = 0;
      e.lunge = 0.16;
    }
    return 0;
  }

  /** The strike: a short dash to the marked spot, which hits whoever still stands there. */
  private lungeOn(e: Enemy, R: RaiderDef, dt: number): number {
    const g = this.g;
    const dx = e.aimX - e.pos.x;
    const dz = e.aimZ - e.pos.z;
    const d = Math.hypot(dx, dz);
    // stops short of it
    const way = Math.max(0, d - 0.55 * e.scale);
    const step = Math.min(way, (way / Math.max(dt, e.lunge)) * dt);
    if (d > 0.01) g.moveAgent(e.pos, e.pos.x + (dx / d) * step, e.pos.z + (dz / d) * step, 0.35, null);
    e.lunge -= dt;
    if (e.lunge > 0) return 1;
    e.lunge = 0;
    e.cool = R.cool * (0.8 + Math.random() * 0.5);
    if (e.kind === 'brute') e.open = BRUTE.open;
    const w = e.victim;
    e.victim = null;
    if (w) {
      if (Math.hypot(w.pos.x - e.pos.x, w.pos.z - e.pos.z) < 1.9) g.danger.strike(w, R.bash);
      return 1;
    }
    const p = g.player;
    const r = R.r + 0.3;
    if (e.kind === 'boss' || e.kind === 'brute') {
      g.sfx.boom();
      if (Math.hypot(p.pos.x - e.aimX, p.pos.z - e.aimZ) < 14) g.shake(0.3);
      g.particles.burst(e.aimX, 0.2, e.aimZ, { count: 16, color: [0xc89a62, 0x9a6f42, 0xffffff], speed: 5, up: 4, size: 0.15, life: 0.6 });
    }
    if (p.dead <= 0 && Math.hypot(p.pos.x - e.aimX, p.pos.z - e.aimZ) < r) g.hurtPlayer(e.dmg, e.pos);
    return 1;
  }

  /** A helper right beside it: worth a blow. */
  private findHelper(e: Enemy, dt: number): boolean {
    e.look -= dt;
    if (e.look > 0) return false;
    e.look = 0.35 + Math.random() * 0.2;
    const g = this.g;
    for (const w of g.workers.list) {
      if (w.dazed > 0 || g.time < w.safeUntil || (w.pos.x - e.pos.x) ** 2 + (w.pos.z - e.pos.z) ** 2 > 2.4) continue;
      e.victim = w;
      e.wind = 0.001;
      e.aimX = w.pos.x;
      e.aimZ = w.pos.z;
      return true;
    }
    return false;
  }

  /** Breaking a building, a tower or the Heart. */
  private smash(e: Enemy, R: RaiderDef, dt: number): number {
    const g = this.g;
    const s = e.site;
    if (!s || s.broken) {
      e.site = e.role === 'wrecker' ? this.pickSite(e.pos.x, e.pos.z, e.kind) : null;
      this.march(e);
      return 0;
    }
    if (Math.hypot(e.pos.x - s.x, e.pos.z - s.z) > s.r + 1.8 * Math.max(1, e.scale)) {
      this.march(e);
      return 0;
    }
    e.yaw = angleLerp(e.yaw, Math.atan2(s.x - e.pos.x, s.z - e.pos.z), damp(10, dt));
    if (this.blow(e, dt)) g.danger.hurt(s, R.smash * (e.role === 'wrecker' ? 1.25 : 1) * (e.elite === 'bomber' ? 3 : 1) * (this.ctx.smash ?? 1), e.pos.x, e.pos.z);
    return 0;
  }

  /** Swinging at something that stands still: true when the blow lands. */
  private blow(e: Enemy, dt: number): boolean {
    if (e.swingT < 0) {
      e.attackT -= dt;
      if (e.attackT <= 0) e.swingT = 0;
      return false;
    }
    e.swingT += dt / 0.55;
    const lands = e.swingT >= 0.55 && e.attackT <= 0;
    if (lands) e.attackT = 1.1;
    if (e.swingT >= 1) e.swingT = -1;
    return lands;
  }

  /** At a wall. */
  private bash(e: Enemy, R: RaiderDef, dt: number, hunts: boolean, pd: number): number {
    const g = this.g;
    const w = g.walls.get(e.wall);
    if (!w || w.down || this.knockedOff(w, e)) {
      e.wall = null;
      this.march(e);
      return 0;
    }
    // you on their side of it are the better target
    if (hunts && pd < 6 && g.walls.side(w, g.player.pos.x, g.player.pos.z) * g.walls.side(w, e.pos.x, e.pos.z) > 0) {
      e.wall = null;
      e.state = 'chase';
      e.swingT = -1;
      e.repath = 0;
      return 0;
    }
    if (e.cool <= 0 && e.kind !== 'ironclad' && this.findHelper(e, dt)) return 0;
    const wp = g.walls.nearestPoint(w, e.pos.x, e.pos.z, this.tmp);
    e.yaw = angleLerp(e.yaw, Math.atan2(wp.x - e.pos.x, wp.z - e.pos.z), damp(10, dt));
    if (this.blow(e, dt)) {
      g.walls.damage(w, R.smash * WALL_BLOW * (e.elite === 'bomber' ? 3 : e.kind === 'ironclad' ? IRONCLAD.wall : 1) * (this.ctx.smash ?? 1), wp);
      const sharp = spikes(g.save.upgrades.walls) * (e.kind === 'boss' || e.kind === 'ironclad' ? SPIKES.boss : e.kind === 'zombie' ? SPIKES.dead : 1);
      if (sharp > 0 && !w.down) this.hit(e, e.maxHp * sharp, wp.x, wp.z, false, false, true);
    }
    return 0;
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
    return n < (this.horde ? HORDE.alive : MAX_ALIVE);
  }

  walk(e: Enemy, dt: number): boolean {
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
    const sp = Math.min(d, e.speed * (e.haste > 0 ? SHAMAN.speed : 1) * dt);
    this.g.moveAgent(e.pos, e.pos.x + (dx / d) * sp, e.pos.z + (dz / d) * sp, 0.35, null);
    e.yaw = angleLerp(e.yaw, Math.atan2(dx, dz), damp(e.kind === 'brute' ? BRUTE.turn * 1.5 : 10, dt));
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
    const dmg = n * cfg.damage * this.g.caps.dmgMul * this.g.war.towers() * (this.ctx.tower ?? 1);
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
    this.raiders.render();
    this.renderMarks();
    // stolen goods ride on the thieves' backs
    for (const e of this.enemies) {
      if (!e.loot.length || e.state === 'dying') continue;
      const bx = e.pos.x - Math.sin(e.yaw) * 0.32 * e.scale;
      const bz = e.pos.z - Math.cos(e.yaw) * 0.32 * e.scale;
      let y = 0.95 * e.scale;
      const bob = Math.sin(e.spawnT * 12) * 0.04;
      for (let i = 0, n = Math.min(LOOT_SHOWN, e.loot.length); i < n; i++) {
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
    for (const e of this.enemies) {
      if (!e.raid || e.wind <= 0 || e.victim || e.mark || e.kind === 'shaman' || e.state === 'dying') continue;
      const R = this.def(e);
      this.rings.danger(e.aimX, e.aimZ, R.r + 0.3, Math.min(1, e.wind / R.wind));
    }
    for (const b of this.bombs) this.rings.danger(b.x, b.z, ELITE.blastRange, b.t / ELITE.fuse, 0xff7a1f);
    this.rings.flush();
  }

  /** Test hook: raiders next to the player. */
  debugRaider(kind: Unit, n: number, dx: number, dz: number): Enemy[] {
    const p = this.g.player.pos;
    if (!this.waveActive) this.startWave(true);
    const at = { x: p.x + dx, z: p.z + dz };
    return Array.from({ length: n }, (_, i) => this.spawn(kind, { at: this.beside(at, i) }));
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
    this.bursts = [];
    this.burst = null;
    this.horde = false;
    this.raiders.clear();
    this.projectiles = [];
    this.waveActive = false;
  }
}

/** Which pool a rig belongs to: raiding goblins and bandits look like their job. */
function lookKey(e: { kind: EnemyKind; raid: boolean; role: Role }): string {
  return e.raid && (e.kind === 'goblin' || e.kind === 'bandit') ? `${e.kind}:${e.role}` : e.kind;
}

/** … and what that looks like. */
export function styleOf(look: string): HumanoidStyle {
  const [kind, role] = look.split(':') as [EnemyKind, Role | undefined];
  return { ...ENEMY_STYLE[kind], ...(role ? ROLE_STYLE[kind as 'goblin'][role] : null) };
}

/** the North, East and South. */
function list(sides: Side[]): string {
  if (sides.length > 3) return 'all sides';
  const names = sides.map((x) => SIDE_NAME[x]);
  return 'the ' + (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
}
