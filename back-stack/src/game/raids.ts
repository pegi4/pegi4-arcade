// What a raid is made of: who comes, from which sides and in how many squads. Made
// before the wave begins, so it can be told in advance. No game objects in here.
import { BOSS, DRAGON } from './config';
import { STRONG } from './danger';
import { strList } from './sanitize';
import { mulberry32 } from './util';

export type Side = 'n' | 'e' | 's' | 'w';
export const SIDE_NAME: Record<Side, string> = { n: 'North', e: 'East', s: 'South', w: 'West' };

export type Special = 'archer' | 'ironclad' | 'brute' | 'torcher' | 'shaman';
export type Unit = 'goblin' | 'bandit' | 'boss' | 'zombie' | Special;
/** Raiders that introduce themselves once. */
export type Fresh = Special | 'zombie';

export interface IntroDef {
  icon: string;
  name: string;
  tip: string;
}

export const INTRO: Record<Fresh, IntroDef> = {
  archer: { icon: '🏹', name: 'Archer', tip: 'Shoots from afar and keeps its distance. Step out of the red circle, or leave it to your towers.' },
  ironclad: { icon: '🪖', name: 'Ironclad', tip: 'Arrows, rocks and guards bounce off. Your towers need you: hit it yourself!' },
  brute: { icon: '🛡️', name: 'Brute', tip: 'Breaks walls and towers. Its shield stops you: hit it from behind. Towers hit it hard.' },
  torcher: { icon: '🔥', name: 'Torcher', tip: 'Sets buildings on fire. Walk up to the flames to put them out.' },
  shaman: { icon: '💚', name: 'Shaman', tip: 'Heals and speeds up everyone around it. Take it down first!' },
  zombie: { icon: '🧟', name: 'Night Horde', tip: 'The dead walk to the Camp Heart. They get up once, unless a tower, a crit or FRENZY fells them.' },
};
const FRESH = new Set<string>(Object.keys(INTRO));

/** Saved: the raiders that were introduced. */
export const cleanSeen = (raw: unknown): Fresh[] => strList<Fresh>(raw, FRESH as ReadonlySet<string>, FRESH.size, true);

/** Veterans of a season meet everything this many waves sooner. */
export const VETERAN = 4;

/** From this wave on, one more every so many waves. */
const SPECIAL: Record<Special, { from: number; every: number; max: number; instead: 'goblin' | 'bandit' }> = {
  archer: { from: 4, every: 3, max: 5, instead: 'goblin' },
  ironclad: { from: 7, every: 2, max: 2, instead: 'bandit' },
  brute: { from: 8, every: 7, max: 2, instead: 'bandit' },
  torcher: { from: 9, every: 5, max: 3, instead: 'goblin' },
  shaman: { from: 11, every: 10, max: 2, instead: 'bandit' },
};
export const SPECIALS = Object.keys(SPECIAL) as Special[];

/** Raiders of a plain wave; the first waves are small, a first season picks up after wave `late`. */
const SIZE = { from: 5, goblins: 34, bandits: 9, perWave: 2.7, banditsPerWave: 0.65, veteran: 8, late: 5 };

export const HORDE = {
  every: 6,
  base: 19,
  perWave: 3.4,
  perRank: 1,
  max: 90,
  /** A second Ironclad from here on. */
  more: 14,
  /** Alive at once. */
  alive: 60,
  /** It gets dark this long before. */
  dusk: 12,
  /** On the ground before it gets up again, and what is left of its HP. */
  rise: 3,
  riseHp: 0.5,
};

export const RAID = {
  /** The raid is known (HUD) this long before. */
  preview: 15,
  /** Seconds between two squads of the same side of time, at most … */
  gap: 10,
  /** … or as soon as no more than this share of the last one is left. */
  thin: 0.4,
  /** Raiders of a squad come out this close after each other. */
  pour: 0.14,
};

export interface RaidPlan {
  n: number;
  horde: boolean;
  kings: number;
  dragon: boolean;
  /** Everyone, in the order they come. */
  units: Unit[];
  /** How many come at once and from where. */
  bursts: Array<{ n: number; sides: Side[] }>;
  sides: Side[];
  counts: Array<{ kind: Unit; n: number }>;
  /** Somebody new. */
  fresh: Fresh | null;
}

export function isHorde(n: number): boolean {
  return n % HORDE.every === 0 && n % BOSS.every !== 0 && n % DRAGON.every !== 0;
}

/** Sides attacked at once. */
export function frontsAt(n: number, seasons: number): number {
  const m = seasons > 0 ? n + 3 : n;
  return m < 4 ? 1 : m < 8 ? 2 : m < 13 ? 3 : 4;
}

export interface PlanInput {
  n: number;
  seasons: number;
  rank: number;
  stars: number;
  losses: number;
  /** Sides with land to come over, and the rest (straight out of the woods at camp). */
  open: Side[];
  shut: Side[];
  seen: readonly Fresh[];
  dragon: boolean;
}

/** The same wave of the same season is the same raid: a reload changes nothing. */
export function planRaid(o: PlanInput): RaidPlan {
  const { n, seasons, rank } = o;
  const rnd = mulberry32(seasons * 7919 + n * 131 + o.losses * 17 + 5);
  const m = seasons > 0 ? n + VETERAN : n;
  const horde = isHorde(n);
  const kings = n % BOSS.every === 0 ? 1 + Math.floor(n / (BOSS.every * 5)) : 0;
  let fresh: Fresh | null = null;
  const pool: Unit[] = [];
  if (horde) {
    const z = Math.min(HORDE.max, Math.round(HORDE.base + (seasons > 0 ? n + 3 : n) * HORDE.perWave + rank * HORDE.perRank));
    for (let i = 0; i < z; i++) pool.push('zombie');
    if (!o.seen.includes('zombie')) fresh = 'zombie';
    else {
      // the dead bring what arrows don't stop, and somebody who drives them
      if (m >= SPECIAL.ironclad.from && o.seen.includes('ironclad')) for (let i = 0; i < (m < HORDE.more ? 1 : 2); i++) pool.push('ironclad');
      if (m >= 12 && o.seen.includes('shaman')) for (let i = 0; i < 1 + Math.floor(m / 24); i++) pool.push('shaman');
    }
  } else {
    const c = SIZE;
    const tough = n >= c.from || seasons > 0;
    const fame = Math.log10(1 + Math.max(0, o.stars));
    let goblins = Math.min(c.goblins, Math.round(2 + n * (tough ? c.perWave : 2) + (seasons ? c.veteran : Math.max(0, n - c.late) * 1.5) + rank * STRONG.goblins + fame * STRONG.starGoblins));
    let bandits = Math.min(c.bandits, Math.floor(n >= 3 ? (n - 1) * (tough ? c.banditsPerWave : 0.5) : 0) + Math.round(rank * STRONG.bandits + fame * STRONG.starBandits + (seasons ? 0 : Math.max(0, n - c.late) * 0.35)));
    for (const k of SPECIALS) {
      const d = SPECIAL[k];
      if (m < d.from) continue;
      const known = o.seen.includes(k);
      // one new face per wave, and never together with a king
      if (!known && (fresh || kings)) continue;
      if (!known) fresh = k;
      let add = known ? Math.min(d.max, 1 + Math.floor((m - d.from) / d.every)) : 1;
      // a king brings fewer of them
      if (kings) add >>= 1;
      for (let i = 0; i < add; i++) pool.push(k);
      if (d.instead === 'goblin') goblins = Math.max(2, goblins - add);
      else bandits = Math.max(0, bandits - add);
    }
    for (let i = 0; i < goblins; i++) pool.push('goblin');
    for (let i = 0; i < bandits; i++) pool.push('bandit');
  }
  // a Fisher-Yates shuffle, the king(s) in the middle of it
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (let i = 0; i < kings; i++) pool.splice(Math.floor(pool.length * 0.6), 0, 'boss');
  // --- sides
  const mix = (list: Side[]) => list.map((s) => [rnd(), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const order = [...mix(o.open), ...mix(o.shut)];
  const fronts = Math.max(1, Math.min(order.length, horde ? Math.max(2, Math.min(4, o.open.length)) : frontsAt(n, seasons)));
  const sides = order.slice(0, fronts);
  const count = Math.max(1, n < 4 && !seasons ? Math.ceil(pool.length / 4) : horde ? 2 : m < 8 ? 2 : 3);
  const bursts: RaidPlan['bursts'] = [];
  for (let i = 0, left = pool.length; i < count && left > 0; i++) {
    const c = Math.ceil(left / (count - i));
    const from = mix(sides);
    // the dead come as a crowd: from two sides at a time, the others next
    bursts.push({ n: c, sides: horde ? [sides[(i * 2) % fronts], sides[(i * 2 + 1) % fronts]] : from });
    left -= c;
  }
  const by = new Map<Unit, number>();
  for (const k of pool) by.set(k, (by.get(k) ?? 0) + 1);
  return { n, horde, kings, dragon: o.dragon, units: pool, bursts, sides, counts: [...by].map(([kind, c]) => ({ kind, n: c })).sort((a, b) => ORDER.indexOf(b.kind) - ORDER.indexOf(a.kind)), fresh };
}

/** Worst last. */
const ORDER: Unit[] = ['goblin', 'bandit', 'zombie', 'archer', 'torcher', 'shaman', 'ironclad', 'brute', 'boss'];
