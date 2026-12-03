// Achievements: kept forever (save.meta.achievements), checked every second.
// Season ones pay gold, the hardest stars; anything read from the season's stats
// or camp starts over with a New Season, and its description says so. Lifetime
// and feature trophies pay dust and chests.
import { UPGRADE_MAX } from './config';
import { REGION_IDS, rankAt } from './renown';
import { lifetime, type SaveData, type StatKey } from './state';

export interface AchievementReward {
  gold?: number;
  stars?: number;
  dust?: number;
  /** Chest tier (CHESTS order). */
  chest?: number;
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  goal: number;
  metric: (s: SaveData) => number;
  reward: AchievementReward;
  /** Hidden in the list until the player can know about it. */
  show?: (s: SaveData) => boolean;
}

const done = (s: SaveData, ...ids: string[]) => ids.filter((id) => s.unlocks[id]?.done).length;
const ZONE_IDS = ['north', 'quarry', 'west', 'south', 'caverns', 'meadow', 'frost', 'ember', 'lagoon'];

/** Tiered helper: same metric, rising goals. In `unit`, # is the goal and {one|many} picks by it. */
function tiers(base: string, name: string, icon: string, unit: string, metric: (s: SaveData) => number, steps: Array<[number, AchievementReward]>, show?: (s: SaveData) => boolean): AchievementDef[] {
  const roman = ['I', 'II', 'III', 'IV'];
  return steps.map(([goal, reward], i) => ({
    id: `${base}${i + 1}`,
    name: steps.length > 1 ? `${name} ${roman[i]}` : name,
    desc: unit.replace('#', goal.toLocaleString('en-US')).replace(/\{(.*?)\|(.*?)\}/g, (_, one, many) => (goal === 1 ? one : many)),
    icon,
    goal,
    metric,
    reward,
    show,
  }));
}

/** What lifetime and feature trophies pay, by tier. */
const PRIZES: AchievementReward[] = [{ dust: 30, chest: 1 }, { dust: 80, chest: 1 }, { dust: 200, chest: 2 }, { dust: 500, chest: 3 }];
const prized = (goals: number[]): Array<[number, AchievementReward]> => goals.map((g, i) => [g, PRIZES[i]]);

/** The kingdom has begun: the bridge stands, or it isn't the first season. */
const known = (s: SaveData) => s.meta.seasons > 0 || !!s.unlocks.quarry?.done;

function lifeTiers(id: string, name: string, icon: string, unit: string, k: StatKey, goals: number[]): AchievementDef[] {
  return tiers(`l_${id}`, name, icon, `${unit} (all-time)`, (s) => lifetime(s, k), prized(goals), (s) => known(s) && lifetime(s, k) > 0);
}

function featTiers(id: string, name: string, icon: string, unit: string, metric: (s: SaveData) => number, goals: number[], show: (s: SaveData) => boolean): AchievementDef[] {
  return tiers(`f_${id}`, name, icon, unit, metric, prized(goals), show);
}

const owned = (o: Record<string, unknown>) => Object.keys(o).length;
const regionsAt = (s: SaveData, rank: number) => REGION_IDS.reduce((n, id) => n + (rankAt(s.meta.renown[id] ?? 0) >= rank ? 1 : 0), 0);

export const ACHIEVEMENTS: AchievementDef[] = [
  ...tiers('chop', 'Lumberjack', '🪓', 'Chop # trees in one season', (s) => s.stats.felled, [[100, { gold: 500 }], [1000, { gold: 5000 }], [5000, { stars: 1 }]]),
  ...tiers('slay', 'Goblin Slayer', '⚔️', 'Defeat # goblins in one season', (s) => s.stats.kills, [[100, { gold: 800 }], [1000, { gold: 8000 }], [5000, { stars: 1 }]]),
  ...tiers('rich', 'Tycoon', '💰', 'Earn # gold in one season', (s) => s.stats.earned, [[10000, { gold: 1000 }], [1000000, { gold: 50000 }], [100000000, { stars: 2 }]]),
  ...tiers('wave', 'Survivor', '🛡️', 'Survive wave # in one season', (s) => s.wave, [[10, { gold: 2000 }], [25, { gold: 20000 }], [50, { stars: 2 }]]),
  ...tiers('brick', 'Bricklayer', '🧱', 'Sell # bricks in one season', (s) => s.stats.bricks, [[100, { gold: 3000 }], [1000, { gold: 30000 }]]),
  ...tiers('gem', 'Jewel Thief', '💎', 'Sell # gems in one season', (s) => s.stats.gems, [[50, { gold: 8000 }], [500, { stars: 1 }]]),
  ...tiers('bar', 'Gold Rush', '🔥', 'Smelt # gold bars in one season', (s) => s.stats.bars, [[25, { gold: 15000 }], [250, { stars: 1 }]]),
  ...tiers('rune', 'Runemaster', '🔷', 'Forge # runes in one season', (s) => s.stats.runes, [[10, { gold: 25000 }], [100, { stars: 2 }]]),
  ...tiers('pearl', 'Pearl Diver', '🦪', 'Collect # pearls in one season', (s) => s.stats.pearls, [[25, { gold: 10000 }], [250, { stars: 1 }]]),
  ...tiers('fish', 'Angler', '🎣', 'Catch # fish in one season', (s) => s.stats.fish, [[50, { gold: 4000 }], [500, { gold: 40000 }]]),
  ...tiers('king', 'Kingslayer', '👑', 'Defeat # Goblin {King|Kings} in one season', (s) => s.stats.bosses, [[1, { gold: 3000 }], [10, { stars: 1 }]]),
  ...tiers('dragon', 'Dragonslayer', '🐉', 'Slay # {dragon|dragons} in one season', (s) => s.stats.dragons, [[1, { gold: 20000 }], [5, { stars: 2 }]]),
  { id: 'elder1', name: 'Elder Slayer', desc: 'Slay the Elder Dragon and ascend', icon: '🌋', goal: 1, metric: (s) => s.meta.elders, reward: { stars: 3 } },
  ...tiers('crit', 'Sharp Edge', '💥', 'Land # critical hits in one season', (s) => s.stats.crits, [[100, { gold: 1000 }], [1000, { gold: 15000 }]]),
  ...tiers('frenzy', 'Berserker', '⚡', 'Trigger FRENZY # times in one season', (s) => s.stats.frenzies, [[10, { gold: 2000 }], [100, { gold: 25000 }]]),
  ...tiers('golden', 'Midas', '✨', 'Harvest # golden finds in one season', (s) => s.stats.golden, [[10, { gold: 5000 }], [50, { stars: 1 }]]),
  ...tiers('treasure', 'Treasure Hunter', '🪙', 'Catch # Treasure Goblins in one season', (s) => s.stats.treasures, [[5, { gold: 5000 }], [25, { stars: 1 }]]),
  ...tiers('spin', 'Lucky', '🎡', 'Spin the Lucky Wheel # times in one season', (s) => s.stats.spins, [[10, { gold: 3000 }], [100, { stars: 1 }]]),
  { id: 'jackpot1', name: 'JACKPOT!', desc: 'Hit the Lucky Wheel jackpot', icon: '🎰', goal: 1, metric: (s) => s.stats.jackpots, reward: { gold: 20000 } },
  ...tiers('explore', 'Explorer', '🗺️', 'Open # regions in one season', (s) => done(s, ...ZONE_IDS), [[4, { gold: 2000 }], [9, { stars: 2 }]]),
  { id: 'towers', name: 'Fortress', desc: 'Build all 4 towers and all 4 walls in one season', icon: '🏰', goal: 8, metric: (s) => done(s, 'tower0', 'tower1', 'tower2', 'tower3', 'wallN', 'wallE', 'wallW', 'wallS'), reward: { gold: 10000 } },
  { id: 'crew', name: 'Big Crew', desc: 'Have 20 helpers of any kind at once', icon: '👷', goal: 20, metric: (s) => s.workers.length, reward: { gold: 30000 } },
  { id: 'truck', name: 'Monster Trucker', desc: 'Own the Monster Truck', icon: '🛻', goal: 1, metric: (s) => s.upgrades.truck, reward: { gold: 20000 } },
  { id: 'fox', name: 'Best Friend', desc: 'Max out your pet fox', icon: '🦊', goal: UPGRADE_MAX.pet, metric: (s) => s.upgrades.pet, reward: { stars: 1 } },
  ...tiers('season', 'Seasoned', '🌅', 'Start # New {Season|Seasons} (all-time)', (s) => s.meta.seasons, [[1, { gold: 1000 }], [5, { stars: 2 }], [10, { stars: 4 }]]),
  ...tiers('star', 'Stargazer', '⭐', 'Earn # stars (all-time)', (s) => s.meta.stars, [[10, { gold: 5000 }], [50, { stars: 2 }], [150, { stars: 5 }]]),
  ...tiers('master', 'Grandmaster', '👑', 'Reach Mastery # in one season', (s) => s.upgrades.mastery, [[1, { gold: 50000 }], [25, { stars: 3 }]]),
  { id: 'million', name: 'Millionaire', desc: 'Hold 1,000,000 gold at once', icon: '🤑', goal: 1000000, metric: (s) => s.gold, reward: { stars: 1 } },
  // The Long Reign: new ids only, so nothing earned earlier moves
  ...lifeTiers('chop', 'Forest Legend', '🌳', 'Chop # trees', 'felled', [10000, 50000, 250000, 1000000]),
  ...lifeTiers('slay', 'Goblin Bane', '⚔️', 'Defeat # goblins', 'kills', [10000, 50000, 250000, 1000000]),
  ...lifeTiers('gems', 'Gem Magnate', '💎', 'Sell # gems', 'gems', [5000, 25000, 100000, 400000]),
  ...lifeTiers('bars', 'Bullion Baron', '🏅', 'Smelt # gold bars', 'bars', [1000, 10000, 50000, 250000]),
  ...lifeTiers('runes', 'Rune Keeper', '🔷', 'Forge # runes', 'runes', [1000, 10000, 50000, 250000]),
  ...lifeTiers('pearls', 'Pearl Hoarder', '🦪', 'Collect # pearls', 'pearls', [500, 2500, 10000, 50000]),
  ...lifeTiers('fish', 'Sea Master', '🐟', 'Catch # fish', 'fish', [500, 2500, 10000, 50000]),
  ...lifeTiers('kings', 'King Breaker', '👑', 'Defeat # Goblin Kings', 'bosses', [50, 200, 800, 3000]),
  ...lifeTiers('dragons', 'Dragon Bane', '🐲', 'Slay # dragons', 'dragons', [25, 75, 250, 1000]),
  ...lifeTiers('golden', 'Golden Hand', '✨', 'Harvest # golden finds', 'golden', [200, 1000, 5000, 20000]),
  ...lifeTiers('treasures', 'Goblin Catcher', '🪙', 'Catch # Treasure Goblins', 'treasures', [100, 500, 2000, 8000]),
  ...lifeTiers('crits', 'Thousand Cuts', '💥', 'Land # critical hits', 'crits', [10000, 100000, 1000000, 10000000]),
  ...featTiers('siege', 'Siege Breaker', '📯', 'Break siege rank #', (s) => s.meta.siege.best, [5, 10, 20, 30], (s) => s.meta.siege.best > 0),
  ...featTiers('spire', 'Spire Builder', '🗼', 'Finish Great Spire stage #', (s) => Math.max(0, s.meta.spire.stage), [10, 25, 50, 100], (s) => s.meta.spire.stage >= 0),
  ...featTiers('relics', 'Relic Seeker', '🗝️', 'Find # different relics', (s) => owned(s.meta.relics), [10, 20, 28], (s) => owned(s.meta.relics) > 0),
  ...featTiers('atlas', 'Star Reader', '🌌', 'Light # Star Atlas nodes', (s) => owned(s.meta.atlas), [10, 28], (s) => owned(s.meta.atlas) > 0),
  ...featTiers('elder', 'Elder Bane', '🌋', 'Slay Elder tier #', (s) => s.meta.elderTier, [5, 10], (s) => s.meta.elders > 0),
  ...featTiers('offer', 'Devoted', '🏺', 'Complete the Grand Offering # {time|times}', (s) => lifetime(s, 'offerings'), [1, 5, 15, 40], (s) => s.meta.seasons > 0 || !!s.unlocks.monument?.done),
  ...featTiers('combo', 'Smooth Trader', '🔥', 'Sell # items in one combo', (s) => s.meta.records.combo ?? 0, [100, 300], known),
  ...featTiers('rush', 'Warmonger', '📣', 'Reach Rush #', (s) => s.meta.records.rush ?? 0, [10], (s) => (s.meta.records.rush ?? 0) > 0),
  ...featTiers('crew', 'Full House', '👷', 'Have # helpers of any kind at once', (s) => s.workers.length, [35, 45, 52], (s) => s.workers.length >= 20 || 'crew' in s.meta.achievements),
  ...featTiers('regions', 'Land Baron', '🗺️', 'Reach rank 10 in all # regions', (s) => regionsAt(s, 10), [REGION_IDS.length], (s) => REGION_IDS.some((id) => (s.meta.renown[id] ?? 0) > 0)),
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a])) as Record<string, AchievementDef>;
