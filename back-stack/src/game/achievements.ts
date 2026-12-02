// Achievements: kept forever (save.meta.achievements), checked every second.
// Most pay gold; the hardest pay permanent stars. Anything read from the season's
// stats or camp starts over with a New Season, and its description says so.
import { UPGRADE_MAX } from './config';
import type { SaveData } from './state';

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  goal: number;
  metric: (s: SaveData) => number;
  reward: { gold?: number; stars?: number };
}

const done = (s: SaveData, ...ids: string[]) => ids.filter((id) => s.unlocks[id]?.done).length;
const ZONE_IDS = ['north', 'quarry', 'west', 'south', 'caverns', 'meadow', 'frost', 'ember', 'lagoon'];

/** Tiered helper: same metric, rising goals. In `unit`, # is the goal and {one|many} picks by it. */
function tiers(base: string, name: string, icon: string, unit: string, metric: (s: SaveData) => number, steps: Array<[number, { gold?: number; stars?: number }]>): AchievementDef[] {
  const roman = ['I', 'II', 'III', 'IV'];
  return steps.map(([goal, reward], i) => ({
    id: `${base}${i + 1}`,
    name: `${name} ${roman[i]}`,
    desc: unit.replace('#', goal.toLocaleString('en-US')).replace(/\{(.*?)\|(.*?)\}/g, (_, one, many) => (goal === 1 ? one : many)),
    icon,
    goal,
    metric,
    reward,
  }));
}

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
  { id: 'elder1', name: 'Elder Slayer', desc: 'Slay the Elder Dragon at a season’s end', icon: '🌋', goal: 1, metric: (s) => s.meta.elders, reward: { stars: 3 } },
  ...tiers('crit', 'Sharp Edge', '💥', 'Land # critical hits in one season', (s) => s.stats.crits, [[100, { gold: 1000 }], [1000, { gold: 15000 }]]),
  ...tiers('frenzy', 'Berserker', '⚡', 'Trigger FRENZY # times in one season', (s) => s.stats.frenzies, [[10, { gold: 2000 }], [100, { gold: 25000 }]]),
  ...tiers('golden', 'Midas', '✨', 'Harvest # golden finds in one season', (s) => s.stats.golden, [[10, { gold: 5000 }], [50, { stars: 1 }]]),
  ...tiers('treasure', 'Treasure Hunter', '🪙', 'Catch # Treasure Goblins in one season', (s) => s.stats.treasures, [[5, { gold: 5000 }], [25, { stars: 1 }]]),
  ...tiers('spin', 'Lucky', '🎡', 'Spin the Lucky Wheel # times in one season', (s) => s.stats.spins, [[10, { gold: 3000 }], [100, { stars: 1 }]]),
  { id: 'jackpot1', name: 'JACKPOT!', desc: 'Hit the Lucky Wheel jackpot', icon: '🎰', goal: 1, metric: (s) => s.stats.jackpots, reward: { gold: 20000 } },
  ...tiers('explore', 'Explorer', '🗺️', 'Open # regions in one season', (s) => done(s, ...ZONE_IDS), [[4, { gold: 2000 }], [9, { stars: 2 }]]),
  { id: 'towers', name: 'Fortress', desc: 'Build all 4 towers and all 4 walls in one season', icon: '🏰', goal: 8, metric: (s) => done(s, 'tower0', 'tower1', 'tower2', 'tower3', 'wallN', 'wallE', 'wallW', 'wallS'), reward: { gold: 10000 } },
  { id: 'crew', name: 'Big Crew', desc: 'Have 20 helpers at once', icon: '👷', goal: 20, metric: (s) => s.workers.length, reward: { gold: 30000 } },
  { id: 'truck', name: 'Monster Trucker', desc: 'Own the Monster Truck', icon: '🛻', goal: 1, metric: (s) => s.upgrades.truck, reward: { gold: 20000 } },
  { id: 'fox', name: 'Best Friend', desc: 'Max out your pet fox', icon: '🦊', goal: UPGRADE_MAX.pet, metric: (s) => s.upgrades.pet, reward: { stars: 1 } },
  ...tiers('season', 'Seasoned', '🌅', 'Start # New {Season|Seasons} (all-time)', (s) => s.meta.seasons, [[1, { gold: 1000 }], [5, { stars: 2 }], [10, { stars: 4 }]]),
  ...tiers('star', 'Stargazer', '⭐', 'Earn # stars (all-time)', (s) => s.meta.stars, [[10, { gold: 5000 }], [50, { stars: 2 }], [150, { stars: 5 }]]),
  ...tiers('master', 'Grandmaster', '👑', 'Reach Mastery # in one season', (s) => s.upgrades.mastery, [[1, { gold: 50000 }], [25, { stars: 3 }]]),
  { id: 'million', name: 'Millionaire', desc: 'Hold 1,000,000 gold at once', icon: '🤑', goal: 1000000, metric: (s) => s.gold, reward: { stars: 1 } },
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a])) as Record<string, AchievementDef>;
