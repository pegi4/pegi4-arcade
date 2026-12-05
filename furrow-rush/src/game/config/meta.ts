// Meta module config (DESIGN §16 "meta"): achievements, Crop Almanac mastery, daily
// tasks + streak chest, paint shop swatches. Pure data and pure helpers (node-safe:
// tools/sim/meta.ts imports this file).
import { genReward } from './goals.ts';
import { PAL } from './palette.ts';

// ---- stats ---------------------------------------------------------------------

/** Counters the meta system keeps from bus events (saved) plus live gauges (read from ctx). */
export type StatKey =
  | 'harvest' // units harvested (any crop)
  | 'fieldsCut' // whole-field harvests
  | 'fieldsWorked' // whole-field jobs (till, seed, harvest)
  | 'sGrades'
  | 'crown' // one field graded S on till, seed and harvest of the same cycle
  | 'perfectRows'
  | 'bumpers'
  | 'bestCombo'
  | 'sales' // loads sold
  | 'bestLoad' // $ of the best single load
  | 'tankFulls'
  | 'cropsSown' // distinct crops sown
  | 'mastery' // Almanac stars (all crops)
  | 'chests' // daily chests opened
  | 'bestStreak'
  | 'repaints'
  // M2 modules (bus events: baleMade, balesSold, orderDone, bought, feat, fieldDone)
  | 'bales'
  | 'balesSold'
  | 'orders'
  | 'orderStreak'
  | 'hands'
  | 'truck'
  | 'trains'
  | 'stormsSaved'
  | 'crows'
  | 'sprayed'
  // gauges
  | 'lifetime'
  | 'level'
  | 'fieldsOwned'
  | 'upgrades'
  | 'maxed';

/** Stats read live from ctx each check (never saved as counters). */
export const GAUGES: readonly StatKey[] = ['lifetime', 'level', 'fieldsOwned', 'upgrades', 'maxed'];

export const STAT_KEYS: readonly StatKey[] = [
  'harvest', 'fieldsCut', 'fieldsWorked', 'sGrades', 'crown', 'perfectRows', 'bumpers', 'bestCombo', 'sales', 'bestLoad',
  'tankFulls', 'cropsSown', 'mastery', 'chests', 'bestStreak', 'repaints',
  'bales', 'balesSold', 'orders', 'orderStreak', 'hands', 'truck', 'trains', 'stormsSaved', 'crows', 'sprayed', 'lifetime', 'level', 'fieldsOwned', 'upgrades', 'maxed',
];

// ---- achievements --------------------------------------------------------------

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** Trophy stars it pays (spent in the paint shop). */
  stars: 1 | 2 | 3;
  stat: StatKey;
  need: number;
  /** Money-style progress label ("$1.2k / $10k"). */
  money?: boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // first steps
  { id: 'first_cut', name: 'First Cut', desc: 'Harvest a whole field', icon: '🌾', stars: 1, stat: 'fieldsCut', need: 1 },
  { id: 'cash_crop', name: 'Cash Crop', desc: 'Sell a load at the pit', icon: '💰', stars: 1, stat: 'sales', need: 1 },
  { id: 'brimming', name: 'Brimming', desc: 'Fill the grain tank to the top', icon: '🛢️', stars: 1, stat: 'tankFulls', need: 1 },
  { id: 'landowner', name: 'Landowner', desc: 'Buy a field', icon: '🏷️', stars: 1, stat: 'fieldsOwned', need: 2 },
  { id: 'tinkerer', name: 'Tinkerer', desc: 'Buy an upgrade', icon: '🔧', stars: 1, stat: 'upgrades', need: 1 },
  // combo
  { id: 'heating_up', name: 'Heating Up', desc: 'Reach a HOT combo (60)', icon: '🔥', stars: 1, stat: 'bestCombo', need: 60 },
  { id: 'on_fire', name: 'On Fire', desc: 'Reach an ON FIRE combo (120)', icon: '☄️', stars: 1, stat: 'bestCombo', need: 120 },
  { id: 'harvest_god', name: 'Harvest God', desc: 'Reach a 250 combo', icon: '⚡', stars: 2, stat: 'bestCombo', need: 250 },
  { id: 'unbroken', name: 'Unbroken', desc: 'Keep one combo going for 600 cells', icon: '💫', stars: 3, stat: 'bestCombo', need: 600 },
  // skill
  { id: 'spotless', name: 'Spotless', desc: 'Get an S grade', icon: '⭐', stars: 1, stat: 'sGrades', need: 1 },
  { id: 'perfectionist', name: 'Perfectionist', desc: 'Get 20 S grades', icon: '🌟', stars: 2, stat: 'sGrades', need: 20 },
  { id: 'triple_crown', name: 'Triple Crown', desc: 'S on the till, seed and harvest of one field', icon: '👑', stars: 2, stat: 'crown', need: 1 },
  { id: 'ruler', name: 'Ruler Straight', desc: 'Drive a perfect row', icon: '📏', stars: 1, stat: 'perfectRows', need: 1 },
  { id: 'laser', name: 'Laser Lines', desc: 'Drive 150 perfect rows', icon: '✨', stars: 2, stat: 'perfectRows', need: 150 },
  { id: 'lucky', name: 'Lucky Patch', desc: 'Find 25 bumper cells', icon: '🍀', stars: 1, stat: 'bumpers', need: 25 },
  { id: 'clover', name: 'Clover Country', desc: 'Find 400 bumper cells', icon: '☘️', stars: 2, stat: 'bumpers', need: 400 },
  // volume
  { id: 'grain_heap', name: 'Grain Heap', desc: 'Harvest 1,000 grain', icon: '🌾', stars: 1, stat: 'harvest', need: 1000 },
  { id: 'grain_hill', name: 'Grain Hill', desc: 'Harvest 50,000 grain', icon: '⛰️', stars: 2, stat: 'harvest', need: 50000 },
  { id: 'grain_peak', name: 'Grain Peak', desc: 'Harvest 1,000,000 grain', icon: '🏔️', stars: 3, stat: 'harvest', need: 1e6 },
  { id: 'busy_hands', name: 'Busy Hands', desc: 'Finish 30 field jobs', icon: '🚜', stars: 1, stat: 'fieldsWorked', need: 30 },
  { id: 'veteran', name: 'Field Veteran', desc: 'Finish 300 field jobs', icon: '🎖️', stars: 2, stat: 'fieldsWorked', need: 300 },
  // money
  { id: 'big_load', name: 'Big Load', desc: 'Sell $1,000 in one load', icon: '💵', stars: 1, stat: 'bestLoad', need: 1000, money: true },
  { id: 'mega_load', name: 'Mega Load', desc: 'Sell $25,000 in one load', icon: '💎', stars: 2, stat: 'bestLoad', need: 25000, money: true },
  { id: 'pocket', name: 'Pocket Money', desc: 'Earn $10k in total', icon: '🪙', stars: 1, stat: 'lifetime', need: 10000, money: true },
  { id: 'fortune', name: 'Farm Fortune', desc: 'Earn $500k in total', icon: '💰', stars: 2, stat: 'lifetime', need: 500000, money: true },
  { id: 'tycoon', name: 'Grain Tycoon', desc: 'Earn $10M in total', icon: '🏦', stars: 3, stat: 'lifetime', need: 1e7, money: true },
  // farm
  { id: 'horizon', name: 'Horizon to Horizon', desc: 'Own all 8 fields', icon: '🌄', stars: 3, stat: 'fieldsOwned', need: 8 },
  { id: 'maxed', name: 'Maxed Out', desc: 'Max out an upgrade', icon: '🏁', stars: 2, stat: 'maxed', need: 1 },
  { id: 'full_shop', name: 'Full Workshop', desc: 'Max out all four upgrades', icon: '🏆', stars: 3, stat: 'maxed', need: 4 },
  { id: 'growing', name: 'Growing Farm', desc: 'Reach farm level 5', icon: '📈', stars: 1, stat: 'level', need: 5 },
  { id: 'big_farm', name: 'Big Farm', desc: 'Reach farm level 12', icon: '🏡', stars: 2, stat: 'level', need: 12 },
  { id: 'mixed', name: 'Mixed Farm', desc: 'Sow 3 different crops', icon: '🌈', stars: 1, stat: 'cropsSown', need: 3 },
  // meta
  { id: 'scholar', name: 'Student of the Soil', desc: 'Earn an Almanac star', icon: '📖', stars: 1, stat: 'mastery', need: 1 },
  { id: 'master', name: 'Master Grower', desc: 'Earn 9 Almanac stars', icon: '🎓', stars: 3, stat: 'mastery', need: 9 },
  { id: 'regular', name: 'Regular', desc: 'Open a daily chest', icon: '📅', stars: 1, stat: 'chests', need: 1 },
  { id: 'week', name: 'Week of Work', desc: 'Open daily chests 7 days in a row', icon: '🗓️', stars: 3, stat: 'bestStreak', need: 7 },
  { id: 'fresh_coat', name: 'Fresh Coat', desc: 'Repaint a machine', icon: '🎨', stars: 1, stat: 'repaints', need: 1 },
  // M2: the rest of the farm
  { id: 'contractor', name: 'Contractor', desc: 'Ship an order from the Order Board', icon: '📋', stars: 1, stat: 'orders', need: 1 },
  { id: 'reliable', name: 'Reliable Supplier', desc: 'Ship 5 orders in a row', icon: '🤝', stars: 2, stat: 'orderStreak', need: 5 },
  { id: 'scarecrow', name: 'Human Scarecrow', desc: 'Scare off 100 crows', icon: '🐦', stars: 1, stat: 'crows', need: 100 },
  { id: 'weed_free', name: 'Weed Free', desc: 'Spray a whole field clean', icon: '🧪', stars: 1, stat: 'sprayed', need: 1 },
  { id: 'roll_model', name: 'Roll Model', desc: 'Make a straw bale', icon: '🟨', stars: 1, stat: 'bales', need: 1 },
  { id: 'hay_tower', name: 'Hay Tower', desc: 'Sell 500 bales at the Bale Barn', icon: '🗼', stars: 2, stat: 'balesSold', need: 500 },
  { id: 'boss', name: 'The Boss', desc: 'Hire a farmhand', icon: '👷', stars: 1, stat: 'hands', need: 1 },
  { id: 'full_house', name: 'Full Bunkhouse', desc: 'Hire 8 farmhands', icon: '🏠', stars: 3, stat: 'hands', need: 8 },
  { id: 'storm_chaser', name: 'Storm Chaser', desc: 'Save a field from a hailstorm', icon: '⛈️', stars: 2, stat: 'stormsSaved', need: 1 },
  { id: 'fleet', name: 'Fleet Owner', desc: 'Buy the Hauler truck', icon: '🚚', stars: 1, stat: 'truck', need: 1 },
  { id: 'all_aboard', name: 'All Aboard', desc: 'Fill a freight train at the Rail Depot', icon: '🚂', stars: 2, stat: 'trains', need: 1 },
];

export const ACH_BY_ID: Record<string, AchievementDef> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
export const TOTAL_ACH_STARS = ACHIEVEMENTS.reduce((s, a) => s + a.stars, 0);

/** Seconds an unlock card stays up. */
export const POPUP_SECS = 2.9;

// ---- Crop Almanac --------------------------------------------------------------

export const ALMANAC = {
  level: 3,
  /** Mastery stars at these lifetime units per crop. */
  stars: [1e3, 1e4, 1e5, 1e6, 1e7],
  /** Price bonus per star on that crop. */
  bonus: 0.05,
  /** Pad radius and parked speed that opens the book. */
  padR: 2.4,
  parkSpeed: 1.2,
  parkSecs: 0.35,
};

export function masteryStars(units: number): number {
  let s = 0;
  for (let i = 0; i < ALMANAC.stars.length; i++) if (units >= ALMANAC.stars[i]) s = i + 1;
  return s;
}

export const masteryMult = (stars: number) => 1 + ALMANAC.bonus * stars;

// ---- daily tasks ----------------------------------------------------------------

export const DAILY = {
  level: 4,
  /** Streak bonus on the chest coins per day in a row (after the first), capped. */
  streakBonus: 0.1,
  streakCap: 6,
  chestMult: 2.5,
  chestStars: 2,
  /** Extra stars every 7th day in a row. */
  weekStars: 3,
};

export type DailyKind = 'harvest' | 'harvestCrop' | 'sell' | 'earn' | 'fields' | 'work' | 'bumper' | 'sGrade' | 'combo' | 'perfect' | 'bales' | 'order';

export interface DailyTask {
  k: DailyKind;
  n: number;
  /** Crop for harvestCrop, combo step for combo. */
  crop: string;
  step: number;
  have: number;
  hard: boolean;
}

export interface CropLite {
  id: string;
  name: string;
  icon: string;
  level: number;
}

const r50 = (n: number) => Math.max(50, Math.round(n / 50) * 50);
const r100 = (n: number) => Math.max(100, Math.round(n / 100) * 100);
/** Levels past the daily unlock. */
const lv = (level: number) => Math.max(0, level - DAILY.level);

export const COMBO_NAMES = ['', 'NICE', 'HOT', 'ON FIRE', 'HARVEST GOD'];

/** Target for a task kind at a farm level (each is roughly 2-5 minutes of play). */
export function dailyTarget(k: DailyKind, level: number): { n: number; step: number } {
  const L = lv(level);
  switch (k) {
    case 'harvest':
      return { n: r50(500 * Math.pow(1.38, L)), step: 0 };
    case 'harvestCrop':
      return { n: r50(300 * Math.pow(1.38, L)), step: 0 };
    case 'sell':
      return { n: Math.min(8, 3 + Math.floor(level / 4)), step: 0 };
    case 'earn':
      return { n: r100(2000 * Math.pow(1.45, L)), step: 0 };
    case 'fields':
      return { n: Math.min(10, 3 + Math.floor(level / 3)), step: 0 };
    case 'work':
      return { n: r50(400 * Math.pow(1.3, L)), step: 0 };
    case 'bumper':
      return { n: Math.min(30, 8 + level), step: 0 };
    case 'sGrade':
      return { n: level >= 8 ? 2 : 1, step: 0 };
    case 'combo':
      return level >= 9 ? { n: 1, step: 4 } : level >= 6 ? { n: 2, step: 3 } : { n: 3, step: 2 };
    case 'perfect':
      return { n: Math.min(15, 5 + Math.floor(level / 2)), step: 0 };
    case 'bales':
      return { n: Math.min(48, 8 + 2 * level), step: 0 };
    case 'order':
      return { n: level >= 10 ? 3 : 2, step: 0 };
  }
}

const EASY: DailyKind[] = ['harvest', 'harvestCrop', 'sell', 'earn', 'fields', 'work', 'bumper', 'bales', 'order'];
/** Farm level a task kind needs (its module's unlock: baler L5, Order Board L2). */
const KIND_LEVEL: Partial<Record<DailyKind, number>> = { bales: 5, order: 2 };
const HARD: DailyKind[] = ['sGrade', 'combo', 'perfect'];

/** The three tasks of a day: two everyday ones and one challenge. Deterministic per (day, level). */
export function makeDailyTasks(day: number, level: number, crops: readonly CropLite[], rnd: () => number): DailyTask[] {
  const extra = crops.filter((c) => c.level <= level && c.id !== 'wheat');
  const pool = EASY.filter((k) => (k !== 'harvestCrop' || extra.length > 0) && level >= (KIND_LEVEL[k] ?? 0));
  const out: DailyTask[] = [];
  for (let i = 0; i < 2; i++) {
    const k = pool.splice(Math.floor(rnd() * pool.length) % pool.length, 1)[0];
    const t = dailyTarget(k, level);
    const crop = k === 'harvestCrop' ? extra[Math.floor(rnd() * extra.length) % extra.length].id : '';
    out.push({ k, n: t.n, crop, step: t.step, have: 0, hard: false });
  }
  const hk = HARD[Math.floor(rnd() * HARD.length) % HARD.length];
  const ht = dailyTarget(hk, level);
  out.push({ k: hk, n: ht.n, crop: '', step: ht.step, have: 0, hard: true });
  void day;
  return out;
}

/** Task line for the card. */
export function dailyText(t: DailyTask, crops: Record<string, CropLite | undefined>): { icon: string; text: string } {
  const n = t.n.toLocaleString('en-US');
  switch (t.k) {
    case 'harvest':
      return { icon: '🌾', text: `Harvest ${n} grain` };
    case 'harvestCrop': {
      const c = crops[t.crop];
      return { icon: c?.icon ?? '🌾', text: `Harvest ${n} ${c ? c.name.toLowerCase() : t.crop}` };
    }
    case 'sell':
      return { icon: '💰', text: `Sell ${n} loads` };
    case 'earn':
      return { icon: '💵', text: `Earn $${n} from sales` };
    case 'fields':
      return { icon: '🚜', text: `Finish ${n} field jobs` };
    case 'work':
      return { icon: '🌱', text: `Till or seed ${n} cells` };
    case 'bumper':
      return { icon: '🍀', text: `Find ${n} bumper cells` };
    case 'sGrade':
      return { icon: '⭐', text: t.n > 1 ? `Get ${n} S grades` : 'Get an S grade' };
    case 'combo':
      return { icon: '🔥', text: `Reach ${COMBO_NAMES[t.step] ?? 'HOT'} ${t.n > 1 ? `${n} times` : 'once'}` };
    case 'perfect':
      return { icon: '📏', text: `Drive ${n} perfect rows` };
    case 'bales':
      return { icon: '🟨', text: `Make ${n} straw bales` };
    case 'order':
      return { icon: '📋', text: `Ship ${n} orders` };
  }
}

/** Chest coins for a claim at this level with this streak (streak counts today's claim). */
export function chestCoins(level: number, streak: number): number {
  const s = Math.min(DAILY.streakCap, Math.max(0, streak - 1));
  return Math.round(DAILY.chestMult * genReward(level) * (1 + DAILY.streakBonus * s));
}

export function chestStars(streak: number): number {
  return DAILY.chestStars + (streak > 0 && streak % 7 === 0 ? DAILY.weekStars : 0);
}

/** Local calendar day number (days since the epoch in the player's time zone). */
export function localDay(ms: number): number {
  const off = new Date(ms).getTimezoneOffset() * 60000;
  return Math.floor((ms - off) / 86400000);
}

/** Seconds until the next local midnight. */
export function secsToNextDay(ms: number): number {
  const off = new Date(ms).getTimezoneOffset() * 60000;
  const local = ms - off;
  return Math.max(0, (Math.floor(local / 86400000) + 1) * 86400000 - local) / 1000;
}

// ---- paint shop -----------------------------------------------------------------

export interface Swatch {
  id: string;
  name: string;
  /** Body colour and its darker trim (replace the factory main/dark pair). */
  main: number;
  dark: number;
  cost: number;
}

/** Factory paint: each machine's own colours (free). Swatches avoid real brand schemes. */
export const FACTORY = 'factory';

export const SWATCHES: Swatch[] = [
  { id: 'berry', name: 'Berry Crush', main: 0xd9508a, dark: 0xa83468, cost: 4 },
  { id: 'midnight', name: 'Midnight', main: 0x4556b0, dark: 0x2e3a7e, cost: 7 },
  { id: 'lilac', name: 'Lilac', main: 0xae92e6, dark: 0x8165c2, cost: 10 },
  { id: 'sky', name: 'Sky Blue', main: 0x62b8ee, dark: 0x3d8cc6, cost: 14 },
  { id: 'bubblegum', name: 'Bubblegum', main: 0xff9fcb, dark: 0xd8709f, cost: 18 },
  { id: 'pearl', name: 'Pearl', main: 0xf0ecf8, dark: 0xb9b0cf, cost: 24 },
];

export const SWATCH_BY_ID: Record<string, Swatch> = Object.fromEntries(SWATCHES.map((s) => [s.id, s]));

/** Machines the paint shop can repaint, with the factory colour pair it replaces. */
export const PAINT_TARGETS: Record<string, { name: string; main: number; dark: number }> = {
  tractor: { name: 'Tractor', main: PAL.tractor, dark: PAL.tractorDark },
  combine: { name: 'Combine', main: PAL.combine, dark: PAL.combineDark },
};

// ---- world (Almanac house) colours: the module's own palette --------------------

export const META_PAL = {
  wall: 0xfff3d6,
  timber: 0x8a5a2b,
  roof: 0x5a6cc0,
  roofDark: 0x44539c,
  stone: 0xb8b2a6,
  page: 0xfffaf0,
  cover: 0x6a4fb3,
  star: 0xffc93c,
  starDeep: 0xe8a920,
  glass: 0xbfe9ff,
  pad: 0xe9e2ff,
  padRing: 0x8c76e0,
  planter: 0xb5793f,
  leaf: 0x6fbf4a,
};

// ---- hints (bits in the meta slice) ---------------------------------------------

export const HINT = {
  button: 1,
  daily: 2,
  almanac: 4,
  paint: 8,
  retro: 16,
} as const;
