// Goal chain: the story goals of a season, one at a time on the goal card, each
// with a gold reward. Once they are done Orders take the card (see orders.ts).
import type { SaveData } from './state';
import type { VowId } from './vows';

export interface GoalDef {
  text: string;
  need: number;
  reward: number;
  metric: (s: SaveData) => number;
  /** This vow makes it impossible: skipped. */
  vow?: VowId;
}

const done = (id: string) => (s: SaveData) => (s.unlocks[id]?.done ? 1 : 0);
const towers = (s: SaveData) => ['tower0', 'tower1', 'tower2', 'tower3'].filter((t) => s.unlocks[t]?.done).length;
const walls = (s: SaveData) => ['wallN', 'wallE', 'wallW', 'wallS'].filter((w) => s.unlocks[w]?.done).length;
const miners = (s: SaveData) => s.workers.filter((w) => w === 'miner').length;

const FIXED: GoalDef[] = [
  { text: 'Chop 15 trees', need: 15, reward: 30, metric: (s) => s.stats.felled },
  { text: 'Unlock the North Woods', need: 1, reward: 50, metric: done('north') },
  { text: 'Build an Arrow Tower', need: 1, reward: 60, metric: towers, vow: 'noTowers' },
  { text: 'Build the bridge to the Quarry', need: 1, reward: 100, metric: done('quarry') },
  { text: 'Build a camp wall', need: 1, reward: 120, metric: walls },
  { text: 'Hire 2 helpers', need: 2, reward: 150, metric: (s) => s.workers.length },
  { text: 'Survive wave 4', need: 4, reward: 250, metric: (s) => s.wave },
  { text: 'Unlock the West Grove', need: 1, reward: 300, metric: done('west') },
  { text: 'Unlock Pine Ridge', need: 1, reward: 400, metric: done('south') },
  { text: 'Build all 4 towers', need: 4, reward: 500, metric: towers, vow: 'noTowers' },
  { text: 'Build 2 camp walls', need: 2, reward: 500, metric: walls },
  { text: 'Build the Stonemason', need: 1, reward: 600, metric: done('mason') },
  { text: 'Sell 40 bricks', need: 40, reward: 900, metric: (s) => s.stats.bricks },
  { text: 'Earn 10,000 gold', need: 10000, reward: 1000, metric: (s) => s.stats.earned },
  { text: 'Hire 2 miners', need: 2, reward: 1200, metric: miners, vow: 'thin' },
  { text: 'Defeat the Goblin King', need: 1, reward: 1500, metric: (s) => s.stats.bosses },
  { text: 'Build the Golden Statue', need: 1, reward: 3000, metric: done('monument') },
  // Frontier update
  { text: 'Spin the Lucky Wheel', need: 1, reward: 500, metric: (s) => s.stats.spins },
  { text: 'Open the Crystal Caverns', need: 1, reward: 4000, metric: done('caverns') },
  { text: 'Build the Jeweler', need: 1, reward: 6000, metric: done('jeweler') },
  { text: 'Sell 30 gems', need: 30, reward: 8000, metric: (s) => s.stats.gems },
  { text: 'Slay a Dragon', need: 1, reward: 12000, metric: (s) => s.stats.dragons },
];

/** Story goals in a season; save.goal at or past this means all are done. */
export const GOALS = FIXED.length;

export function goalAt(i: number): GoalDef | null {
  return FIXED[i] ?? null;
}
