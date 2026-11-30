// Central tuning for the whole game. Everything gameplay-related lives here so
// balancing never requires hunting through systems.

/** Camera orbit angle around Y (isometric 45°). */
export const CAMERA_YAW = Math.PI / 4;

export type ItemType = 'log' | 'plank' | 'stone' | 'meat' | 'brick' | 'coin';
export type CarryType = Exclude<ItemType, 'coin'>;

export const ITEM_HEIGHT: Record<ItemType, number> = {
  log: 0.22,
  plank: 0.11,
  stone: 0.24,
  meat: 0.22,
  brick: 0.17,
  coin: 0.05,
};

/** Gold paid by market customers per item. Planks are 3x logs, bricks 5x stone. */
export const ITEM_VALUE: Record<CarryType, number> = {
  log: 2,
  plank: 6,
  stone: 3,
  meat: 4,
  brick: 16,
};

/** Every carryable type, most valuable first (used for selling / dropping). */
export const CARRY_TYPES: CarryType[] = ['brick', 'plank', 'meat', 'log', 'stone'];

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

export const MARKET = {
  stockCap: 40,
  serveTime: 0.55,
  maxQueue: 4,
};

export const WAVES = {
  firstDelay: 120,
  interval: 150,
};

export const UPGRADE_MAX = {
  speed: 18,
  power: 20,
  capacity: 24,
  workers: WORKER.max,
  tractor: 1,
  sawmill: 20,
  market: 20,
  towers: 16,
  value: 20,
  crew: 12,
  miners: 4,
  mason: 12,
  walls: 10,
};

/** Upgrades that only appear once a building exists. */
export const UPGRADE_REQUIRES: Partial<Record<keyof typeof UPGRADE_MAX, string>> = { miners: 'mason', mason: 'mason' };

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

export function upgradeCost(id: UpgradeId, level: number): number {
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
    queue: Math.min(10, MARKET.maxQueue + Math.ceil(u.market / 2)),
    masonIn: MASON.inputCap + u.mason * 20,
    masonOut: MASON.outputCap + u.mason * 20,
    masonTime: MASON.processTime * Math.pow(0.86, u.mason),
    ammoMul: 1 + u.towers * 0.5,
    fireMul: Math.pow(0.88, u.towers),
    dmgMul: 1 + u.towers * 0.15,
  };
}
export type BuildingCaps = ReturnType<typeof buildingCaps>;

export type WorkerKind = 'lumberjack' | 'carrier' | 'miner';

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

export function starsForSeason(earned: number): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, earned) / STARS.divisor)));
}

export const BOSS = { every: 5, baseHp: 70, hpPerWave: 14, speed: 1.55, dmg: 5, scale: 1.75 };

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
