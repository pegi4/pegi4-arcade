// Central tuning for the whole game. Everything gameplay-related lives here so
// balancing never requires hunting through systems.

/** Camera orbit angle around Y (isometric 45°). */
export const CAMERA_YAW = Math.PI / 4;

export type ItemType = 'log' | 'plank' | 'stone' | 'meat' | 'coin';
export type CarryType = Exclude<ItemType, 'coin'>;

export const ITEM_HEIGHT: Record<ItemType, number> = {
  log: 0.22,
  plank: 0.11,
  stone: 0.24,
  meat: 0.22,
  coin: 0.05,
};

/** Gold paid by market customers per item. Planks are 3x logs. */
export const ITEM_VALUE: Record<CarryType, number> = {
  log: 2,
  plank: 6,
  stone: 3,
  meat: 4,
};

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
  max: 8,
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
  speed: 12,
  power: 12,
  capacity: 14,
  workers: WORKER.max,
  tractor: 1,
  sawmill: 10,
  market: 10,
  towers: 8,
};

export type UpgradeId = keyof typeof UPGRADE_MAX;

export function upgradeCost(id: UpgradeId, level: number): number {
  switch (id) {
    case 'speed':
      return Math.round(15 * Math.pow(1.55, level));
    case 'power':
      return Math.round(20 * Math.pow(1.6, level));
    case 'capacity':
      return Math.round(18 * Math.pow(1.5, level));
    case 'workers':
      return Math.round(40 * Math.pow(1.75, level));
    case 'tractor':
      return 900;
    case 'sawmill':
      return Math.round(45 * Math.pow(1.6, level));
    case 'market':
      return Math.round(40 * Math.pow(1.6, level));
    case 'towers':
      return Math.round(70 * Math.pow(1.7, level));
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
    queue: Math.min(8, MARKET.maxQueue + Math.ceil(u.market / 2)),
    ammoMul: 1 + u.towers * 0.5,
    fireMul: Math.pow(0.88, u.towers),
    dmgMul: 1 + u.towers * 0.15,
  };
}
export type BuildingCaps = ReturnType<typeof buildingCaps>;

/** Order in which "Hire" produces workers. Carriers haul planks sawmill→market. */
export const HIRE_ORDER: Array<'lumberjack' | 'carrier'> = [
  'lumberjack',
  'carrier',
  'lumberjack',
  'lumberjack',
  'carrier',
  'lumberjack',
  'carrier',
  'lumberjack',
];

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
