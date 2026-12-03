// Static map layout: zones, building placement, unlock pads, tower slots and
// the tiny portal graph used for NPC navigation.
import type { CarryType, TowerKind } from '../config';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type ZoneId = 'camp' | 'north' | 'quarry' | 'bridge' | 'west' | 'south' | 'caverns' | 'meadow' | 'frost' | 'ember' | 'lagoon';

export interface ZoneDef {
  id: ZoneId;
  name: string;
  rect: Rect;
  /** Unlock that reveals this zone; camp is always open. */
  unlock: string | null;
  trees: number;
  rocks: number;
  /** Crystal clusters (Crystal Caverns only). */
  crystals?: number;
  /** Gold veins (Frostpeak) and obsidian spires (Ember Wastes). */
  ores?: number;
  obsidian?: number;
  clams?: number;
  fishspots?: number;
  bigTreeChance: number;
  pine: boolean;
  /** Where enemies may emerge from (outer edges only). */
  spawnEdges: Array<'n' | 's' | 'e' | 'w'>;
}

export const RIVER = { x0: 14, x1: 20.5 };

export const ZONES: ZoneDef[] = [
  { id: 'camp', name: 'Camp', rect: { x0: -12, z0: -12, x1: 12, z1: 12 }, unlock: null, trees: 26, rocks: 3, bigTreeChance: 0.1, pine: false, spawnEdges: ['n', 'w', 's', 'e'] },
  { id: 'north', name: 'North Woods', rect: { x0: -12, z0: -36, x1: 12, z1: -12 }, unlock: 'north', trees: 46, rocks: 3, bigTreeChance: 0.3, pine: false, spawnEdges: ['n', 'w', 'e'] },
  { id: 'bridge', name: 'Bridge', rect: { x0: 11, z0: -1.9, x1: 23.5, z1: 1.9 }, unlock: 'quarry', trees: 0, rocks: 0, bigTreeChance: 0, pine: false, spawnEdges: [] },
  { id: 'quarry', name: 'Stone Quarry', rect: { x0: 22.5, z0: -14, x1: 46, z1: 14 }, unlock: 'quarry', trees: 18, rocks: 22, bigTreeChance: 0.2, pine: true, spawnEdges: ['n', 's', 'e'] },
  { id: 'west', name: 'West Grove', rect: { x0: -38, z0: -12, x1: -12, z1: 12 }, unlock: 'west', trees: 55, rocks: 5, bigTreeChance: 0.55, pine: false, spawnEdges: ['n', 's', 'w'] },
  { id: 'south', name: 'Pine Ridge', rect: { x0: -12, z0: 12, x1: 12, z1: 38 }, unlock: 'south', trees: 55, rocks: 8, bigTreeChance: 0.7, pine: true, spawnEdges: ['s', 'w', 'e'] },
  // appended last so the seeded node layout of every older zone stays put
  { id: 'caverns', name: 'Crystal Caverns', rect: { x0: 22.5, z0: -44, x1: 50, z1: -14 }, unlock: 'caverns', trees: 6, rocks: 10, crystals: 18, bigTreeChance: 0.5, pine: true, spawnEdges: [] },
  // Kingdom update (appended last for the same reason)
  { id: 'meadow', name: 'Grand Meadow', rect: { x0: -38, z0: 12, x1: -12, z1: 40 }, unlock: 'meadow', trees: 72, rocks: 12, bigTreeChance: 0.8, pine: false, spawnEdges: ['s', 'w'] },
  { id: 'frost', name: 'Frostpeak', rect: { x0: -12, z0: -62, x1: 12, z1: -36 }, unlock: 'frost', trees: 24, rocks: 6, ores: 16, bigTreeChance: 0.5, pine: true, spawnEdges: ['n'] },
  { id: 'ember', name: 'Ember Wastes', rect: { x0: 46, z0: -14, x1: 74, z1: 14 }, unlock: 'ember', trees: 0, rocks: 8, obsidian: 16, bigTreeChance: 0, pine: false, spawnEdges: ['e'] },
  // Water update (last again, so older regions keep their layout)
  { id: 'lagoon', name: 'Coral Lagoon', rect: { x0: 22.5, z0: 14, x1: 46, z1: 42 }, unlock: 'lagoon', trees: 10, rocks: 4, clams: 14, fishspots: 9, bigTreeChance: 0.6, pine: false, spawnEdges: ['s', 'e'] },
];

export const ZONE_BY_ID = Object.fromEntries(ZONES.map((z) => [z.id, z])) as Record<ZoneId, ZoneDef>;

export type Cost = Partial<Record<CarryType | 'gold', number>>;

export interface UnlockDef {
  id: string;
  label: string;
  x: number;
  z: number;
  cost: Cost;
  /** Unlock that must be completed before this pad appears. */
  requires?: string;
  kind: 'zone' | 'tower' | 'building' | 'monument' | 'wall' | 'jeweler' | 'factory';
  tower?: TowerKind;
  towerSlot?: number;
}

// Build pads stand where nothing between them and the camera (it looks from +x +z)
// can hide them: see `hidesPad` below. A wall's repair pad is on its build pad.
export const UNLOCKS: UnlockDef[] = [
  { id: 'north', label: 'North Woods', x: 0, z: -10.2, cost: { gold: 25 }, kind: 'zone' },
  { id: 'tower0', label: 'Arrow Tower', x: -5.2, z: -10.2, cost: { log: 10, stone: 4 }, kind: 'tower', tower: 'arrow', towerSlot: 0, requires: 'north' },
  { id: 'quarry', label: 'Bridge & Quarry', x: 10.2, z: 0, cost: { plank: 16, stone: 6 }, kind: 'zone', requires: 'north' },
  { id: 'tower1', label: 'Arrow Tower', x: 9.5, z: 3.2, cost: { log: 16, stone: 10 }, kind: 'tower', tower: 'arrow', towerSlot: 1, requires: 'quarry' },
  { id: 'west', label: 'West Grove', x: -10.2, z: 0, cost: { gold: 160 }, kind: 'zone', requires: 'quarry' },
  { id: 'tower2', label: 'Catapult', x: -9.4, z: 3.2, cost: { plank: 24, stone: 20 }, kind: 'tower', tower: 'catapult', towerSlot: 2, requires: 'west' },
  { id: 'south', label: 'Pine Ridge', x: 0, z: 10.2, cost: { gold: 450 }, kind: 'zone', requires: 'west' },
  { id: 'tower3', label: 'Catapult', x: 3.1, z: 9.3, cost: { plank: 36, stone: 30 }, kind: 'tower', tower: 'catapult', towerSlot: 3, requires: 'south' },
  { id: 'wallN', label: 'North Wall', x: 1.9, z: -9.7, cost: { plank: 20, log: 15 }, kind: 'wall', requires: 'north' },
  { id: 'wallE', label: 'Bridge Gate', x: 8.9, z: -0.3, cost: { plank: 16, log: 10 }, kind: 'wall', requires: 'quarry' },
  { id: 'wallW', label: 'West Wall', x: -9.2, z: -0.7, cost: { plank: 24, log: 15 }, kind: 'wall', requires: 'west' },
  { id: 'wallS', label: 'South Wall', x: -3.4, z: 9.7, cost: { plank: 28, log: 20 }, kind: 'wall', requires: 'south' },
  { id: 'mason', label: 'Stonemason', x: 29.5, z: -4.7, cost: { gold: 500, plank: 30, stone: 20 }, kind: 'building', requires: 'south' },
  { id: 'monument', label: 'Golden Statue', x: 0, z: 21.6, cost: { gold: 5000, brick: 60, plank: 80 }, kind: 'monument', requires: 'mason' },
  { id: 'caverns', label: 'Crystal Caverns', x: 38, z: -12, cost: { gold: 6000, brick: 40 }, kind: 'zone', requires: 'mason' },
  { id: 'meadow', label: 'Grand Meadow', x: -25, z: 10.2, cost: { gold: 15000, plank: 120 }, kind: 'zone', requires: 'south' },
  { id: 'frost', label: 'Frostpeak', x: 0, z: -34.2, cost: { gold: 25000, gem: 25 }, kind: 'zone', requires: 'jeweler' },
  { id: 'smelter', label: 'Smelter', x: 0, z: -51, cost: { gold: 40000, ore: 30, brick: 80 }, kind: 'factory', requires: 'frost' },
  { id: 'lagoon', label: 'Coral Lagoon', x: 34, z: 12.2, cost: { gold: 30000, gem: 15, plank: 60 }, kind: 'zone', requires: 'jeweler' },
  { id: 'ember', label: 'Ember Wastes', x: 44, z: 0, cost: { gold: 80000, goldbar: 30 }, kind: 'zone', requires: 'smelter' },
  { id: 'runeforge', label: 'Runeforge', x: 60, z: 2.5, cost: { gold: 120000, obsidian: 30, goldbar: 30 }, kind: 'factory', requires: 'ember' },
  { id: 'jeweler', label: 'Jeweler', x: 36, z: -31, cost: { gold: 8000, crystal: 24, brick: 40 }, kind: 'jeweler', requires: 'caverns' },
];

/**
 * Camp walls. Each runs along one camp edge (or across the bridge). `axis` is
 * the coordinate that is constant along the wall ('z' = runs along x), `out`
 * is the sign pointing away from camp, `gaps` are gate openings along it.
 */
export interface WallDef {
  id: string;
  axis: 'x' | 'z';
  line: number;
  out: 1 | -1;
  from: number;
  to: number;
  gaps: Array<[number, number]>;
}

export const WALLS: WallDef[] = [
  { id: 'wallN', axis: 'z', line: -12, out: -1, from: -12, to: 12, gaps: [[-1.6, 1.6], [4.9, 9.6]] },
  { id: 'wallE', axis: 'x', line: 12.6, out: 1, from: -1.9, to: 1.9, gaps: [[-1.9, 1.9]] },
  { id: 'wallW', axis: 'x', line: -12, out: -1, from: -12, to: 12, gaps: [[-1.6, 1.6]] },
  { id: 'wallS', axis: 'z', line: 12, out: 1, from: -12, to: 12, gaps: [[-1.6, 1.6]] },
];
export const WALL_BY_ID = Object.fromEntries(WALLS.map((w) => [w.id, w])) as Record<string, WallDef>;

export const UNLOCK_BY_ID = Object.fromEntries(UNLOCKS.map((u) => [u.id, u])) as Record<string, UnlockDef>;

/** Fixed building placements inside the camp. */
export const BUILDINGS = {
  campfire: { x: 0, z: 0 },
  sawmill: { x: -6.5, z: -5.5 },
  sawmillIn: { x: -2.5, z: -5.1 },
  sawmillOut: { x: -6.5, z: -2.5 },
  market: { x: 6, z: -6.2 },
  marketIn: { x: 6, z: -3.6 },
  coins: { x: 9.1, z: -3.6 },
  /** The gold mound: beside the market, up-screen and to the right of its pad, with nothing behind it. */
  coinPile: { x: 10, z: -7.4 },
  upgrade: { x: -6.2, z: 6.3 },
  upgradePad: { x: -3.7, z: 6.3 },
  hut: { x: 6.3, z: 6.6 },
  /** Stonemason in the quarry: stones in on the left, bricks out on the right. */
  mason: { x: 29.5, z: -8.2 },
  masonIn: { x: 26.4, z: -4.7 },
  masonOut: { x: 32.6, z: -4.7 },
  statue: { x: 0, z: 25.4 },
  /** Golden Statue: the Grand Offering, and the New Season pad beside it. */
  offering: { x: 0, z: 21.2 },
  prestige: { x: 1.4, z: 18.7 },
  /** Jeweler deep in the Crystal Caverns: crystals in on the left, gems out on the right. */
  jeweler: { x: 36, z: -35 },
  jewelerIn: { x: 32.5, z: -31 },
  jewelerOut: { x: 39.5, z: -31 },
  /** Smelter in Frostpeak, Runeforge in the Ember Wastes (in pad left, out pad right). */
  smelter: { x: 0, z: -55.5 },
  smelterIn: { x: -3.6, z: -51 },
  smelterOut: { x: 3.6, z: -51 },
  runeforge: { x: 60, z: -1.5 },
  runeforgeIn: { x: 56.4, z: 2.5 },
  runeforgeOut: { x: 63.6, z: 2.5 },
  /** The lagoon's water (not walkable) and its pier. */
  lagoon: { x: 34, z: 29, r: 6.2 },
  /** Fun corner by the campfire. */
  wheel: { x: 3.9, z: 2.7 },
  starShop: { x: -3.9, z: 2.7 },
  /** Relics & chests. */
  relics: { x: -3.9, z: -0.6 },
  /** War Horn: sieges and the War Forge. */
  horn: { x: 3.9, z: -0.6 },
  /** The Great Spire in Pine Ridge: up-screen of most of the region, so it is seen from all over it. */
  spire: { x: -9, z: 17.7 },
  spirePad: { x: -5.4, z: 18.7 },
};

/** Ground the Great Spire clears: nodes in here never show up (x, z, r). */
export const SPIRE_CLEAR: ReadonlyArray<readonly [number, number, number]> = [
  [BUILDINGS.spire.x, BUILDINGS.spire.z, 3.1],
  [BUILDINGS.spirePad.x, BUILDINGS.spirePad.z, 2.2],
];
export const SPIRE_COLLIDER: [number, number, number] = [BUILDINGS.spire.x, BUILDINGS.spire.z, 2.1];

/** Colliders that only exist once their building has been built. */
export const MASON_COLLIDERS: Array<[number, number, number]> = [
  [BUILDINGS.mason.x, BUILDINGS.mason.z, 1.9],
  [BUILDINGS.mason.x - 1.3, BUILDINGS.mason.z, 1.6],
  [BUILDINGS.mason.x + 1.3, BUILDINGS.mason.z, 1.6],
];
export const STATUE_COLLIDERS: Array<[number, number, number]> = [[BUILDINGS.statue.x, BUILDINGS.statue.z, 2.55]];
export const JEWELER_COLLIDERS: Array<[number, number, number]> = [
  [BUILDINGS.jeweler.x, BUILDINGS.jeweler.z, 2],
  [BUILDINGS.jeweler.x - 1.4, BUILDINGS.jeweler.z, 1.5],
  [BUILDINGS.jeweler.x + 1.4, BUILDINGS.jeweler.z, 1.5],
];

/** Customers enter/leave the market from the north edge of camp. */
export const CUSTOMER_PATH = {
  enter: { x: 6, z: -13.5 },
  queueStart: { x: 6, z: -8.2 },
  queueStep: 1.2,
  exit: { x: 8.5, z: -13.5 },
};

/** Static collision circles (x, z, r). Towers are appended at runtime. */
export const STATIC_COLLIDERS: Array<[number, number, number]> = [
  [BUILDINGS.sawmill.x, BUILDINGS.sawmill.z, 2.1],
  [BUILDINGS.sawmill.x - 1.2, BUILDINGS.sawmill.z, 1.8],
  [BUILDINGS.market.x, BUILDINGS.market.z, 1.9],
  [BUILDINGS.market.x + 1.2, BUILDINGS.market.z, 1.5],
  [BUILDINGS.market.x - 1.2, BUILDINGS.market.z, 1.5],
  [BUILDINGS.upgrade.x, BUILDINGS.upgrade.z, 1.6],
  [BUILDINGS.hut.x, BUILDINGS.hut.z, 1.9],
  [BUILDINGS.campfire.x, BUILDINGS.campfire.z, 0.9],
  // the lagoon itself (only reachable once the zone is open)
  [BUILDINGS.lagoon.x, BUILDINGS.lagoon.z, BUILDINGS.lagoon.r],
];

/** Ammo pads that can't sit 2.3 m towards the camp centre (something would hide them there). */
export const AMMO_PADS: Record<number, { x: number; z: number }> = {
  0: { x: -2.2, z: -10.3 },
  1: { x: 9.4, z: 5.9 },
};

/** Ammo pad of a tower: towards the camp centre unless it has its own spot. */
export function ammoPad(slot: number, x: number, z: number): { x: number; z: number } {
  const own = AMMO_PADS[slot];
  if (own) return own;
  const l = Math.hypot(x, z) || 1;
  return { x: x - (x / l) * 2.3, z: z - (z / l) * 2.3 };
}

/**
 * Where pads used to be. The seeded node layout was drawn around these spots, so
 * they stay what it is drawn around: every tree that does not have to move (see
 * `hidesPad`) is where it always was.
 */
const SEEDED: Record<string, { x: number; z: number }> = {
  sawmillIn: { x: -3.6, z: -5.5 },
  tower0: { x: -3, z: -9.2 },
  wallN: { x: 2.6, z: -8.6 },
  wallW: { x: -9.4, z: -3.3 },
};

/** Points where trees / rocks must never spawn (x, z, r). */
export function exclusionCircles(): Array<[number, number, number]> {
  const out = buildGround();
  for (const u of UNLOCKS) {
    const at = SEEDED[u.id] ?? u;
    out.push([at.x, at.z, u.kind === 'tower' ? 2.8 : 2.2]);
  }
  return out;
}

/** The part of it that is buildings, ways and gates. */
export function buildGround(): Array<[number, number, number]> {
  return [
    [0, 0, 5],
    [BUILDINGS.sawmill.x, BUILDINGS.sawmill.z, 4.6],
    [SEEDED.sawmillIn.x, SEEDED.sawmillIn.z, 2],
    [BUILDINGS.sawmillOut.x, BUILDINGS.sawmillOut.z, 2],
    [BUILDINGS.market.x, BUILDINGS.market.z, 4],
    [BUILDINGS.marketIn.x, BUILDINGS.marketIn.z, 2],
    [BUILDINGS.coins.x, BUILDINGS.coins.z, 2],
    [BUILDINGS.upgrade.x, BUILDINGS.upgrade.z, 3.2],
    [BUILDINGS.upgradePad.x, BUILDINGS.upgradePad.z, 2],
    [BUILDINGS.hut.x, BUILDINGS.hut.z, 3.4],
    // customer lane
    [6, -10, 2.4],
    [7, -12.5, 2.4],
    // bridge approach
    [11, 0, 3],
    [24, 0, 3.5],
    // zone portals
    [0, -12, 3],
    [-12, 0, 3],
    [0, 12, 3],
    // stonemason yard and statue plaza
    [BUILDINGS.mason.x, BUILDINGS.mason.z + 1.5, 5.4],
    [BUILDINGS.statue.x, BUILDINGS.statue.z - 1.5, 5.2],
    // caverns mouth + jeweler yard, wheel + star shop
    [38, -14, 3.2],
    [BUILDINGS.jeweler.x, BUILDINGS.jeweler.z + 2, 5.8],
    [BUILDINGS.wheel.x, BUILDINGS.wheel.z, 1.8],
    // Kingdom portals + factory yards
    [0, -36, 3],
    [46, 0, 3.2],
    [-25, 12, 3],
    [-12, 25, 3],
    [34, 14, 3],
    [BUILDINGS.lagoon.x, BUILDINGS.lagoon.z, BUILDINGS.lagoon.r + 0.6],
    [BUILDINGS.smelter.x, BUILDINGS.smelter.z + 2, 6],
    [BUILDINGS.runeforge.x, BUILDINGS.runeforge.z + 2, 6],
    [BUILDINGS.starShop.x, BUILDINGS.starShop.z, 1.8],
  ];
}

// ---- Clear view ------------------------------------------------------------

/** Every spot a pad can be at. */
export const PAD_SPOTS: ReadonlyArray<{ x: number; z: number }> = (() => {
  const B = BUILDINGS;
  return [
    B.sawmillIn, B.sawmillOut, B.marketIn, B.coins, B.upgradePad, B.masonIn, B.masonOut, B.offering, B.prestige, B.jewelerIn, B.jewelerOut, B.smelterIn, B.smelterOut,
    B.runeforgeIn, B.runeforgeOut, B.wheel, B.starShop, B.relics, B.horn, B.spirePad,
    ...UNLOCKS,
    ...UNLOCKS.filter((u) => u.kind === 'tower').map((u) => ammoPad(u.towerSlot!, u.x, u.z)),
  ].map(({ x, z }) => ({ x, z }));
})();

/** Spots nothing may grow on: pads, piles and the gold mound with elbow room (x, z, r). */
const NO_GROW: ReadonlyArray<readonly [number, number, number]> = [
  ...PAD_SPOTS.map((p) => [p.x, p.z, 1.9] as const),
  ...UNLOCKS.filter((u) => u.kind === 'tower').map((u) => [u.x, u.z, 2.5] as const),
  [-3.1, -7.6, 2],
  [-9.6, -3.6, 2],
  [BUILDINGS.coinPile.x, BUILDINGS.coinPile.z, 2.8],
];

/**
 * Something `height` tall and `radius` wide at (x, z) would hide a pad: the camera
 * looks down at 52 degrees from +x +z, so it covers the ground up to 0.78 x height
 * behind it.
 */
export function hidesPad(x: number, z: number, height: number, radius: number): boolean {
  for (const p of PAD_SPOTS) {
    const dx = x - p.x;
    const dz = z - p.z;
    const along = (dx + dz) * Math.SQRT1_2;
    if (along < -0.5 || along > 0.8 + height * 0.78 + radius) continue;
    if (Math.abs(dx - dz) * Math.SQRT1_2 < 1.15 + radius) return true;
  }
  return false;
}

/** On a pad, a pile or the gold mound. */
export function onPadGround(x: number, z: number): boolean {
  for (const [px, pz, r] of NO_GROW) if ((x - px) ** 2 + (z - pz) ** 2 < r * r) return true;
  return false;
}

// ---- Navigation -----------------------------------------------------------

interface Portal {
  a: ZoneId;
  b: ZoneId;
  x: number;
  z: number;
}

export const PORTALS: Portal[] = [
  { a: 'camp', b: 'north', x: 0, z: -12 },
  { a: 'camp', b: 'west', x: -12, z: 0 },
  { a: 'camp', b: 'south', x: 0, z: 12 },
  { a: 'camp', b: 'bridge', x: 11.5, z: 0 },
  { a: 'bridge', b: 'quarry', x: 23, z: 0 },
  { a: 'quarry', b: 'caverns', x: 38, z: -14 },
  { a: 'north', b: 'frost', x: 0, z: -36 },
  { a: 'quarry', b: 'ember', x: 46, z: 0 },
  { a: 'west', b: 'meadow', x: -25, z: 12 },
  { a: 'south', b: 'meadow', x: -12, z: 25 },
  { a: 'quarry', b: 'lagoon', x: 34, z: 14 },
];

export function inRect(r: Rect, x: number, z: number, margin = 0): boolean {
  return x >= r.x0 + margin && x <= r.x1 - margin && z >= r.z0 + margin && z <= r.z1 - margin;
}

export function zoneAt(x: number, z: number): ZoneId | null {
  // Bridge first: it overlaps the camp edge slightly.
  if (inRect(ZONE_BY_ID.bridge.rect, x, z) && x > 12) return 'bridge';
  for (const zn of ZONES) if (inRect(zn.rect, x, z)) return zn.id;
  return null;
}

function nearestZone(x: number, z: number): ZoneId {
  let best: ZoneId = 'camp';
  let bd = Infinity;
  for (const zn of ZONES) {
    const cx = Math.max(zn.rect.x0, Math.min(zn.rect.x1, x));
    const cz = Math.max(zn.rect.z0, Math.min(zn.rect.z1, z));
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < bd) {
      bd = d;
      best = zn.id;
    }
  }
  return best;
}

/** Waypoints (excluding the start) from (fx,fz) to (tx,tz) through portals. */
export function findPath(fx: number, fz: number, tx: number, tz: number): Array<{ x: number; z: number }> {
  const a = zoneAt(fx, fz) ?? nearestZone(fx, fz);
  const b = zoneAt(tx, tz) ?? nearestZone(tx, tz);
  const out: Array<{ x: number; z: number }> = [];
  if (a !== b) {
    // BFS over zone graph
    const prev = new Map<ZoneId, { from: ZoneId; p: Portal }>();
    const q: ZoneId[] = [a];
    const seen = new Set<ZoneId>([a]);
    while (q.length) {
      const cur = q.shift()!;
      if (cur === b) break;
      for (const p of PORTALS) {
        const nxt = p.a === cur ? p.b : p.b === cur ? p.a : null;
        if (!nxt || seen.has(nxt)) continue;
        seen.add(nxt);
        prev.set(nxt, { from: cur, p });
        q.push(nxt);
      }
    }
    const chain: Portal[] = [];
    let cur: ZoneId = b;
    while (cur !== a && prev.has(cur)) {
      const e = prev.get(cur)!;
      chain.unshift(e.p);
      cur = e.from;
    }
    for (const p of chain) out.push({ x: p.x, z: p.z });
  }
  out.push({ x: tx, z: tz });
  return out;
}
