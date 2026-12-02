// Goal chain: an always-visible "next thing to do" card with a gold reward.
// A fixed early/mid-game sequence, then an endless rotation that keeps
// scaling so there is always something to chase.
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
const miners = (s: SaveData) => s.workers.filter((w) => w === 'miner').length;

const FIXED: GoalDef[] = [
  { text: 'Chop 15 trees', need: 15, reward: 30, metric: (s) => s.stats.felled },
  { text: 'Unlock the North Woods', need: 1, reward: 50, metric: done('north') },
  { text: 'Defeat 10 goblins', need: 10, reward: 60, metric: (s) => s.stats.kills },
  { text: 'Build the bridge to the Quarry', need: 1, reward: 100, metric: done('quarry') },
  { text: 'Hire 2 helpers', need: 2, reward: 120, metric: (s) => s.workers.length },
  { text: 'Earn 1,000 gold', need: 1000, reward: 150, metric: (s) => s.stats.earned },
  { text: 'Survive wave 4', need: 4, reward: 250, metric: (s) => s.wave },
  { text: 'Unlock the West Grove', need: 1, reward: 300, metric: done('west') },
  { text: 'Unlock Pine Ridge', need: 1, reward: 400, metric: done('south') },
  { text: 'Build all 4 towers', need: 4, reward: 500, metric: towers, vow: 'noTowers' },
  { text: 'Build 2 camp walls', need: 2, reward: 500, metric: (s) => ['wallN', 'wallE', 'wallW', 'wallS'].filter((w) => s.unlocks[w]?.done).length },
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

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

export function goalAt(i: number): GoalDef {
  if (i < FIXED.length) return FIXED[i];
  const k = i - FIXED.length;
  const tier = Math.floor(k / 4);
  const reward = Math.round(1500 * Math.pow(1.45, tier));
  switch (k % 4) {
    case 0: {
      const w = 10 + tier * 5;
      return { text: `Survive wave ${w}`, need: w, reward, metric: (s) => s.wave };
    }
    case 1: {
      const e = 25000 * Math.pow(2, tier);
      return { text: `Earn ${fmt(e)} gold`, need: e, reward, metric: (s) => s.stats.earned };
    }
    case 2: {
      const b = 150 * (tier + 1);
      return { text: `Sell ${fmt(b)} bricks`, need: b, reward, metric: (s) => s.stats.bricks };
    }
    default: {
      const k2 = 3 * (tier + 1);
      return { text: `Defeat ${k2} Goblin Kings`, need: k2, reward, metric: (s) => s.stats.bosses };
    }
  }
}
