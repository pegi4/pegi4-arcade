// Procedural level layout. Each level is a seeded sequence of sections down a
// straight road (towards −z). While generating we simulate an "expected"
// squad size so hordes, barricades and the boss scale to what a decent run
// would have at that point: good play wins comfortably, sloppy play loses.
import { TRACK, bulletDmg, meleeDmg, squadFireRate, startSquad } from './config';
import type { SaveData } from './state';

export type Op = '+' | '-' | 'x' | '/';

export interface GateSide {
  op: Op;
  val: number;
}
export interface GateDef {
  kind: 'gate';
  z: number;
  left: GateSide;
  right: GateSide;
}
export interface BlockDef {
  kind: 'block';
  z: number;
  x: number;
  w: number;
  hp: number;
  reward: number;
  style: 'tile' | 'crate';
}
export interface HordeDef {
  kind: 'horde';
  z: number;
  x: number;
  count: number;
}
export interface WallDef {
  kind: 'wall';
  z: number;
  hp: number;
}
export interface BossDef {
  kind: 'boss';
  z: number;
  hp: number;
  /** Soldiers the boss crushes per second in melee. */
  kill: number;
}
export type ItemDef = GateDef | BlockDef | HordeDef | WallDef | BossDef;

export interface LevelDef {
  level: number;
  items: ItemDef[];
  /** z of the boss arena line (squad stops a bit before the boss). */
  bossZ: number;
  /** z where the finish ladder starts, and the cost of each step. */
  ladderZ: number;
  stepCosts: number[];
  steps: number[];
  /** Whole track length (positive). */
  length: number;
  /** Base coin reward. */
  coins: number;
  seed: number;
}

export function applyOp(n: number, s: GateSide): number {
  switch (s.op) {
    case '+':
      return n + s.val;
    case '-':
      // a minus gate hurts, but never wipes the squad on its own
      return Math.max(1, n - s.val);
    case 'x':
      return n * s.val;
    case '/':
      return Math.ceil(n / s.val);
  }
}

export function opText(s: GateSide): string {
  return s.op === 'x' ? `×${s.val}` : s.op === '/' ? `÷${s.val}` : `${s.op}${s.val}`;
}

export const isGood = (s: GateSide) => s.op === '+' || s.op === 'x';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Section = 'gates' | 'blocks' | 'horde' | 'wall';

export function makeLevel(save: SaveData): LevelDef {
  const lvl = save.level;
  const seed = lvl * 7919 + 17;
  const r = rng(seed);
  const ri = (a: number, b: number) => Math.floor(a + r() * (b - a + 1));
  const d = lvl - 1;
  const up = save.upgrades;
  const melee = meleeDmg(up.power);
  const dmg = bulletDmg(up.power);
  let E = startSquad(up.squad);
  const items: ItemDef[] = [];
  let z = -16;

  const sections: Section[] = ['gates'];
  const n = 6 + Math.min(9, Math.floor(d / 2));
  const pool: Section[] = ['gates', 'blocks', 'horde', 'gates', 'horde', 'wall', 'blocks'];
  while (sections.length < n) {
    const prev = sections[sections.length - 1];
    let s = pool[Math.floor(r() * pool.length)];
    if (s === prev) s = prev === 'gates' ? 'horde' : 'gates';
    if (s === 'wall' && lvl < 2) s = 'blocks';
    sections.push(s);
  }
  // make sure every level has a fight and a choice
  if (!sections.includes('horde')) sections[Math.min(sections.length - 1, 2)] = 'horde';

  const half = TRACK.halfW;
  for (const s of sections) {
    if (s === 'gates') {
      const plus = Math.round(ri(4, 9) + d * 1.6 + E * 0.15);
      let a: GateSide;
      let b: GateSide;
      const roll = r();
      if (E < 12 || roll < 0.3) {
        a = { op: '+', val: plus };
        b = r() < 0.5 ? { op: '-', val: Math.max(2, Math.round(plus * 0.6)) } : { op: '+', val: Math.max(2, Math.round(plus * 0.45)) };
      } else if (roll < 0.65) {
        // the classic dilemma: add or multiply?
        a = { op: 'x', val: lvl > 6 && r() < 0.3 ? 3 : 2 };
        b = { op: '+', val: Math.round(E * (0.7 + r() * 0.6)) };
      } else {
        a = { op: 'x', val: 2 };
        b = r() < 0.5 ? { op: '/', val: 2 } : { op: '-', val: Math.round(E * 0.4) };
      }
      const swap = r() < 0.5;
      items.push({ kind: 'gate', z, left: swap ? b : a, right: swap ? a : b });
      E = Math.max(applyOp(E, a), applyOp(E, b));
      z -= 17;
    } else if (s === 'blocks') {
      const side = r() < 0.5 ? -1 : 1;
      const tiles = ri(4, 7);
      const tileHp = Math.round(2 + d * 0.9 + dmg);
      const tileReward = d > 8 ? 2 : 1;
      const colX = side * (half - 1.05);
      for (let i = 0; i < tiles; i++) items.push({ kind: 'block', z: z - i * 2.2, x: colX, w: 1.9, hp: tileHp, reward: tileReward, style: 'tile' });
      const crateHp = Math.round((14 + d * 9) * dmg);
      const crateReward = Math.round(8 + d * 3.5 + E * 0.25);
      items.push({ kind: 'block', z: z - tiles * 1.1, x: -side * (half - 1.5), w: 2.7, hp: crateHp, reward: crateReward, style: 'crate' });
      E += tiles * tileReward + crateReward * 0.85;
      z -= tiles * 2.2 + 12;
    } else if (s === 'horde') {
      const f = Math.min(0.92, 0.62 + d * 0.025);
      const count = Math.max(3, Math.round(E * f));
      items.push({ kind: 'horde', z: z - 4, x: (r() - 0.5) * 3, count });
      E = Math.max(1, E - count * 0.75);
      z -= 22;
    } else {
      // barricade across the whole road: shoot it down or pay in soldiers
      const shots = squadFireRate(up.rate, E) * 2.2;
      const hp = Math.round(shots * dmg * (1.1 + d * 0.03) + E * 0.2 * melee);
      items.push({ kind: 'wall', z: z - 4, hp });
      E = Math.max(1, E * 0.82);
      z -= 20;
    }
  }

  // boss arena
  const bossZ = z - 12;
  const bossHp = Math.round(E * melee * 0.7 + squadFireRate(up.rate, E) * dmg * 8 * (1 + d * 0.05));
  items.push({ kind: 'boss', z: bossZ, hp: bossHp, kill: Math.round(6 + d * 1.2 + E * 0.05) });
  E = Math.max(1, E * 0.65);

  // finish ladder: 10 steps, multipliers 1.2 … 5
  const ladderZ = bossZ - 9;
  const steps = [1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 3.5, 4, 5];
  const c = Math.max(1, (E * 0.85) / 7.4);
  const stepCosts = steps.map((_, i) => Math.max(1, Math.round(c * Math.pow(1.2, i))));
  const length = -ladderZ + steps.length * 3 + 10;
  return { level: lvl, items, bossZ, ladderZ, stepCosts, steps, length, coins: 25 + lvl * 10, seed };
}
