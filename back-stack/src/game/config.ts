// Central tuning for the whole game. Everything gameplay-related lives here so
// balancing never requires hunting through systems.

/** Camera orbit angle around Y (isometric 45°). */
export const CAMERA_YAW = Math.PI / 4;

export type ItemType = 'log' | 'plank' | 'stone' | 'meat' | 'brick' | 'crystal' | 'gem' | 'ore' | 'goldbar' | 'obsidian' | 'rune' | 'pearl' | 'fish' | 'coin';
export type CarryType = Exclude<ItemType, 'coin'>;

export const ITEM_HEIGHT: Record<ItemType, number> = {
  log: 0.22,
  plank: 0.11,
  stone: 0.24,
  meat: 0.22,
  brick: 0.17,
  crystal: 0.26,
  gem: 0.16,
  ore: 0.24,
  goldbar: 0.14,
  obsidian: 0.24,
  rune: 0.12,
  pearl: 0.14,
  fish: 0.16,
  coin: 0.05,
};

/** Gold paid by market customers per item. Planks are 3x logs, bricks 5x stone. */
export const ITEM_VALUE: Record<CarryType, number> = {
  log: 2,
  plank: 6,
  stone: 3,
  meat: 4,
  brick: 16,
  crystal: 10,
  gem: 60,
  ore: 18,
  goldbar: 150,
  obsidian: 30,
  rune: 400,
  pearl: 120,
  fish: 20,
};

/** Every carryable type, most valuable first (used for selling / dropping). */
export const CARRY_TYPES: CarryType[] = ['rune', 'goldbar', 'pearl', 'gem', 'obsidian', 'fish', 'brick', 'ore', 'plank', 'crystal', 'meat', 'log', 'stone'];

/** What things are called in hints and messages: one, many. */
const ITEM_NAME: Record<CarryType, [string, string]> = {
  log: ['log', 'logs'],
  plank: ['plank', 'planks'],
  stone: ['stone', 'stones'],
  meat: ['meat', 'meat'],
  brick: ['brick', 'bricks'],
  crystal: ['crystal', 'crystals'],
  gem: ['gem', 'gems'],
  ore: ['gold ore', 'gold ore'],
  goldbar: ['gold bar', 'gold bars'],
  obsidian: ['obsidian', 'obsidian'],
  rune: ['rune', 'runes'],
  pearl: ['pearl', 'pearls'],
  fish: ['fish', 'fish'],
};

export function itemName(t: CarryType | 'gold', n = 2): string {
  return t === 'gold' ? 'gold' : ITEM_NAME[t][n === 1 ? 0 : 1];
}

/** "40 gold + 12 gold bars": what a cost still needs. */
export function costText(rem: Record<string, number>, sep = ' + ', num: (n: number) => string = String): string {
  return (['gold', ...CARRY_TYPES] as const)
    .filter((k) => (rem[k] ?? 0) > 0)
    .map((k) => `${num(Math.ceil(rem[k]))} ${itemName(k, Math.ceil(rem[k]))}`)
    .join(sep);
}

export const PLAYER = {
  baseSpeed: 4.6,
  speedPerLevel: 0.45,
  accel: 22,
  turnRate: 14,
  radius: 0.45,
  maxHp: 20,
  regenDelay: 3,
  regenRate: 3,
  baseCapacity: 12,
  capacityPerLevel: 6,
  basePower: 1,
  powerPerLevel: 1,
  baseReach: 1.25,
  reachPerLevel: 0.14,
  swingTime: 0.42,
};

export const WORKER = {
  speed: 3.1,
  capacity: 5,
  power: 1,
  swingTime: 0.75,
  max: 12,
};

export const TREE = {
  respawn: 22,
  smallHp: 3,
  bigHp: 6,
};

export const ROCK = { hp: 5, respawn: 30 };

/** Crystal clusters in the Crystal Caverns: tough, slow to regrow, worth it. */
export const CRYSTAL = { hp: 12, respawn: 45 };
/** Gold veins (Frostpeak) and obsidian spires (Ember Wastes). */
export const ORE = { hp: 18, respawn: 50 };
export const OBSIDIAN = { hp: 26, respawn: 60 };
/** Coral Lagoon: pearl oysters on the shore, fishing spots at the water's edge. */
export const CLAM = { hp: 14, respawn: 55 };
export const FISH = { hp: 6, respawn: 20 };

/** The Elder Dragon that has to fall before a New Season. `strong`: how much of permanent damage its HP follows. */
export const ELDER = { life: 50, hpMul: 3.2, bonusStarFrac: 0.5, strong: 0.75 };

export const SAWMILL = {
  processTime: 0.9,
  inputCap: 60,
  outputCap: 60,
};

export const MASON = {
  processTime: 1.5,
  inputCap: 40,
  outputCap: 40,
};

/** Jeweler: cuts crystals into gems. */
export const JEWELER = {
  processTime: 2.2,
  inputCap: 30,
  outputCap: 30,
};

export const MARKET = {
  stockCap: 40,
  serveTime: 0.55,
  maxQueue: 4,
};

export const WAVES = {
  firstDelay: 120,
  /** The first raids are short and come closer together. */
  early: 150,
  earlyUntil: 5,
  interval: 180,
};

export const UPGRADE_MAX = {
  speed: 26,
  power: 32,
  capacity: 36,
  workers: WORKER.max,
  tractor: 1,
  truck: 1,
  sawmill: 28,
  market: 30,
  towers: 24,
  value: 32,
  crew: 20,
  miners: 4,
  mason: 18,
  walls: 16,
  jeweler: 18,
  prospectors: 4,
  pet: 12,
  smelter: 16,
  runeforge: 16,
  diggers: 6,
  fishers: 4,
  suppliers: 4,
  menders: 2,
  bankers: 2,
  guards: 6,
  gardeners: 4,
  porters: 4,
  /** Endless: appears once everything else is maxed. */
  mastery: 100000,
};

/** Upgrades that only appear once a building exists. */
export const UPGRADE_REQUIRES: Partial<Record<keyof typeof UPGRADE_MAX, string>> = { miners: 'mason', mason: 'mason', jeweler: 'jeweler', prospectors: 'jeweler', smelter: 'smelter', runeforge: 'runeforge', diggers: 'smelter', fishers: 'lagoon', truck: 'frost' };

/** Speed gained per level: full rate for the first 12, then a gentler slope. */
export function speedBonus(level: number): number {
  return Math.min(level, 12) * 0.45 + Math.max(0, level - 12) * 0.22;
}

export type UpgradeId = keyof typeof UPGRADE_MAX;

/** Exponential cost that flattens to a gentler 1.22x per level past `knee`
 *  so the late game stays reachable (early prices are unchanged). */
function curve(base: number, growth: number, level: number, knee: number): number {
  const a = Math.min(level, knee);
  const b = Math.max(0, level - knee);
  return Math.round(base * Math.pow(growth, a) * Math.pow(1.22, b));
}

/** Caps before the Kingdom update: levels past these cost a steeper "tier 2" price. */
const OLD_MAX: Partial<Record<UpgradeId, number>> = { speed: 18, power: 20, capacity: 24, sawmill: 20, market: 20, towers: 16, value: 20, crew: 12, mason: 12, walls: 10, jeweler: 12, pet: 8 };

export function upgradeCost(id: UpgradeId, level: number): number {
  const base = baseUpgradeCost(id, level);
  const old = OLD_MAX[id];
  return old !== undefined && level >= old ? Math.round(base * 4 * Math.pow(1.3, level - old + 1)) : base;
}

function baseUpgradeCost(id: UpgradeId, level: number): number {
  switch (id) {
    case 'speed':
      return curve(15, 1.55, level, 11);
    case 'power':
      return curve(20, 1.6, level, 11);
    case 'capacity':
      return curve(18, 1.5, level, 13);
    case 'workers':
      return curve(40, 1.75, level, 7);
    case 'tractor':
      return 900;
    case 'sawmill':
      return curve(45, 1.6, level, 9);
    case 'market':
      return curve(40, 1.6, level, 9);
    case 'towers':
      return curve(70, 1.7, level, 7);
    case 'value':
      return curve(150, 1.42, level, 10);
    case 'crew':
      return curve(120, 1.5, level, 8);
    case 'miners':
      return curve(400, 1.8, level, 4);
    case 'mason':
      return curve(250, 1.55, level, 8);
    case 'walls':
      return curve(180, 1.55, level, 8);
    case 'jeweler':
      return curve(1200, 1.5, level, 8);
    case 'prospectors':
      return curve(2500, 1.7, level, 4);
    case 'pet':
      return level === 0 ? 1500 : curve(900, 1.6, level, 6);
    case 'truck':
      return 60000;
    case 'smelter':
      return curve(6000, 1.45, level, 8);
    case 'runeforge':
      return curve(15000, 1.45, level, 8);
    case 'diggers':
      return curve(12000, 1.6, level, 4);
    case 'fishers':
      return curve(9000, 1.7, level, 4);
    case 'suppliers':
      return curve(350, 2.1, level, 4);
    case 'menders':
      return curve(500, 2.4, level, 4);
    case 'bankers':
      return curve(1500, 2.5, level, 4);
    case 'guards':
      return curve(900, 2.6, level, 6);
    case 'gardeners':
      return curve(2500, 1.9, level, 4);
    case 'porters':
      return curve(15000, 1.8, level, 4);
    case 'mastery':
      return curve(20000, 1.18, level, 1000);
  }
}

/** Building stats derived from upgrade levels. */
export function buildingCaps(u: Record<UpgradeId, number>) {
  return {
    sawIn: SAWMILL.inputCap + u.sawmill * 30,
    sawOut: SAWMILL.outputCap + u.sawmill * 30,
    sawTime: SAWMILL.processTime * Math.pow(0.84, u.sawmill),
    market: MARKET.stockCap + u.market * 25,
    serve: MARKET.serveTime * Math.pow(0.85, u.market),
    /** Seconds between two customers: shorter once serving is faster than they can walk up. */
    buyerGap: 0.75 * Math.pow(0.93, Math.max(0, u.market - 20)),
    queue: Math.min(10, MARKET.maxQueue + Math.ceil(u.market / 2)),
    masonIn: MASON.inputCap + u.mason * 20,
    masonOut: MASON.outputCap + u.mason * 20,
    masonTime: MASON.processTime * Math.pow(0.86, u.mason),
    jewelIn: JEWELER.inputCap + u.jeweler * 12,
    jewelOut: JEWELER.outputCap + u.jeweler * 12,
    jewelTime: JEWELER.processTime * Math.pow(0.87, u.jeweler),
    ammoMul: 1 + u.towers * 0.5,
    fireMul: Math.pow(0.88, u.towers),
    dmgMul: 1 + u.towers * 0.15,
  };
}
/** Overdrive: levels past a building's useful speed give a chance of double output. */
export const OVERDRIVE = { perLevel: 0.025, max: 0.25, start: { sawmill: 18, mason: 8, jeweler: 6, smelter: 6, runeforge: 6 } };
export type OverdriveId = keyof typeof OVERDRIVE.start;

/** `k` stretches the whole ramp, its top included. */
export function overdriveChance(id: OverdriveId, level: number, k = 1): number {
  return k * Math.min(OVERDRIVE.max, OVERDRIVE.perLevel * Math.max(0, level - OVERDRIVE.start[id]));
}

/** Chest tiers, in meta.chests order. */
export const CHESTS = [
  { name: 'Wooden', icon: '📦', color: '#c58a4e' },
  { name: 'Iron', icon: '🧰', color: '#9aa7b5' },
  { name: 'Royal', icon: '👑', color: '#e0a92b' },
  { name: 'Elder', icon: '🌋', color: '#b14fe0' },
] as const;

/** Coins a kill drops at most (each worth its share), so the pickup cap never eats gold. */
export const KILL_COINS = 8;

/** Wave chest before the price multiplier. */
export function waveChest(wave: number): number {
  return 14 + 10 * Math.min(wave, 50);
}

export type BuildingCaps = ReturnType<typeof buildingCaps>;

export const WORKER_KINDS = ['lumberjack', 'carrier', 'miner', 'prospector', 'digger', 'fisher', 'supplier', 'mender', 'banker', 'guard', 'gardener', 'porter'] as const;
export type WorkerKind = (typeof WORKER_KINDS)[number];

/** Base gold per second each helper makes while the player is away (camp hands sell nothing). */
export const OFFLINE_RATE: Record<WorkerKind, number> = { lumberjack: 0.6, carrier: 0.5, miner: 0.9, prospector: 2.2, digger: 4.5, fisher: 1.6, supplier: 0, mender: 0, banker: 0, guard: 0, gardener: 0, porter: 0 };

/** Who an upgrade hires ("workers" goes by HIRE_ORDER). */
export const HIRE_KIND = { miners: 'miner', prospectors: 'prospector', diggers: 'digger', fishers: 'fisher', suppliers: 'supplier', menders: 'mender', bankers: 'banker', guards: 'guard', gardeners: 'gardener', porters: 'porter' } as const satisfies Partial<Record<UpgradeId, WorkerKind>>;
export type HireId = keyof typeof HIRE_KIND;

/** Upgrades added after Mastery came out: it opens without them. */
export const MASTERY_FREE: ReadonlySet<UpgradeId> = new Set<UpgradeId>(['mastery', 'fishers', 'suppliers', 'menders', 'bankers', 'guards', 'gardeners', 'porters']);

/** Order in which "Hire" produces workers. Carriers haul planks/bricks to the market. */
export const HIRE_ORDER: Array<'lumberjack' | 'carrier'> = [
  'lumberjack',
  'carrier',
  'lumberjack',
  'lumberjack',
  'carrier',
  'lumberjack',
  'carrier',
  'lumberjack',
  'carrier',
  'lumberjack',
  'carrier',
  'lumberjack',
];

/** Prestige: stars earned for a season and the permanent perks they give. */
export const STARS = {
  /** Stars for finishing a season: sqrt(earned / divisor), at least 1. */
  divisor: 8000,
  valuePerStar: 0.25,
  speedPerStar: 0.04,
  maxSpeedBonus: 0.4,
  startGoldPerStar: 60,
};

export function starsForSeason(earned: number, mul = 1): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, earned) / STARS.divisor) * mul));
}

export const BOSS = { every: 5, baseHp: 70, hpPerWave: 14, speed: 1.55, dmg: 5, scale: 1.75 };

/** The dragon raids every 10th wave: flies, breathes fire, lands to fight. */
export const DRAGON = { every: 10, baseHp: 260, hpPerWave: 30, dmg: 6, fireDps: 9, flyAlt: 6.5, speed: 6.5 };

/** Mastery: endless upgrade after everything is maxed. */
export const MASTERY = { valuePerLevel: 0.05, speedPerLevel: 0.01, maxSpeed: 0.25 };

/** Pet fox: fetches coins and dropped items for you. */
export const PET = { baseSpeed: 6.5, speedPerLevel: 0.6, baseRadius: 9, radiusPerLevel: 1.5 };

/** Star Shop perks, bought with prestige stars and kept forever. */
export type PerkId = 'golden' | 'headstart' | 'frenzy' | 'offline' | 'luck' | 'jackpot';
export interface PerkDef {
  id: PerkId;
  label: string;
  desc: string;
  icon: string;
  max: number;
  cost: (level: number) => number;
}
export const PERKS: PerkDef[] = [
  { id: 'golden', label: 'Golden Touch', desc: '+35% golden tree/rock chance and payout', icon: '✨', max: 5, cost: (l) => 2 + l * 2 },
  { id: 'headstart', label: 'Head Start', desc: 'Start each season with +1 helper and +400 gold', icon: '🚀', max: 5, cost: (l) => 3 + l * 3 },
  { id: 'frenzy', label: 'Frenzy Master', desc: 'FRENZY lasts +2 s and charges faster', icon: '⚡', max: 5, cost: (l) => 2 + l * 2 },
  { id: 'offline', label: 'Night Shift', desc: '+25% offline earnings, +2 h max', icon: '🌙', max: 4, cost: (l) => 2 + l * 3 },
  { id: 'luck', label: 'Lucky Charm', desc: 'Lucky Wheel recharges 20% faster, better prizes', icon: '🍀', max: 4, cost: (l) => 3 + l * 3 },
  { id: 'jackpot', label: 'Treasure Hunter', desc: 'Treasure Goblins appear more often and drop +50%', icon: '💰', max: 4, cost: (l) => 3 + l * 2 },
];

/** Lucky Wheel: one free spin per cooldown (wall clock). */
export type WheelPrize = 'gold' | 'bigGold' | 'frenzy' | 'golden' | 'gems' | 'treasure' | 'star' | 'jackpot';
export const WHEEL = {
  cooldownMs: 4 * 60 * 1000,
  slices: [
    { kind: 'gold' as WheelPrize, label: 'Gold', icon: '🪙', color: '#ffc93c', weight: 26 },
    { kind: 'frenzy' as WheelPrize, label: 'FRENZY', icon: '⚡', color: '#ff7a59', weight: 16 },
    { kind: 'golden' as WheelPrize, label: '3 Golden', icon: '✨', color: '#ffe27a', weight: 14 },
    { kind: 'bigGold' as WheelPrize, label: 'Big Gold', icon: '💰', color: '#f59e0b', weight: 14 },
    { kind: 'gems' as WheelPrize, label: '6 Gems', icon: '💎', color: '#b14dff', weight: 12 },
    { kind: 'treasure' as WheelPrize, label: 'Treasure', icon: '👺', color: '#7ae582', weight: 10 },
    { kind: 'jackpot' as WheelPrize, label: 'JACKPOT', icon: '🎰', color: '#ff3b6b', weight: 5 },
    { kind: 'star' as WheelPrize, label: '+1 Star', icon: '⭐', color: '#6ec6ff', weight: 3 },
  ],
};

export const TOWER = {
  arrow: {
    range: 10,
    fireInterval: 0.7,
    damage: 2,
    ammoPerItem: 4,
    ammoCap: 48,
    ammoItem: 'log' as CarryType,
  },
  catapult: {
    range: 13,
    fireInterval: 2.2,
    damage: 5,
    splash: 2.4,
    ammoPerItem: 2,
    ammoCap: 30,
    ammoItem: 'stone' as CarryType,
  },
};

export type TowerKind = keyof typeof TOWER;

export const COLORS = {
  sky: 0x9fdcff,
  fog: 0xbfe8ff,
  grass: 0x7fd65a,
  grassDark: 0x5fb548,
  wild: 0x4e9e3e,
  dirt: 0xc89a62,
  dirtDark: 0x9a6f42,
  water: 0x3fd0d4,
  wood: 0xc58a4e,
  woodDark: 0x8a5a2e,
  plank: 0xe8b877,
  bark: 0x7a4b2a,
  leaf: 0x58c24a,
  leafLight: 0x8ee05a,
  pine: 0x2f9a58,
  stone: 0x9aa3ad,
  stoneDark: 0x6f7884,
  gold: 0xffc93c,
  goblin: 0x7bc043,
  padGlow: 0xfff6b0,
};
