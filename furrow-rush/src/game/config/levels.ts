// Farm Level: XP = lifetime coins earned + small bonuses (DESIGN §6.4).

// x1.15 from L5 on: tuned for the full M2 stack (market, orders, Almanac, agronomy,
// weather, daily chest all on) so it lands on the §6.5 targets (tools/sim pacingAll)
const TABLE = [0, 400, 1500, 4000, 10500, 20500, 40500, 75000, 132500, 230000, 391000, 644000, 1035000, 1610000, 2530000];
export const MAX_LEVEL = 30;

/** Cumulative XP needed to reach `level` (level 1 = 0). */
export function xpFor(level: number): number {
  if (level <= 1) return 0;
  if (level - 1 < TABLE.length) return TABLE[level - 1];
  return Math.round(TABLE[TABLE.length - 1] * Math.pow(1.55, level - TABLE.length));
}

export function levelFor(xp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && xp >= xpFor(l + 1)) l++;
  return l;
}

export interface UnlockDef {
  level: number;
  id: string;
  label: string;
}

/** M1 unlocks; M2 modules add theirs through ctx.unlocks.add. */
export const M1_UNLOCKS: UnlockDef[] = [
  { level: 2, id: 'field:F3', label: 'Mill Row for sale' },
  { level: 3, id: 'crop:canola', label: 'Canola seed 🌼' },
  { level: 4, id: 'field:F4', label: 'Long Acre for sale' },
  { level: 5, id: 'crop:corn', label: 'Corn seed 🌽' },
  { level: 6, id: 'field:F5', label: 'Hill Patch for sale' },
  { level: 8, id: 'field:F6', label: 'Windmill Rise for sale' },
  { level: 10, id: 'field:F7', label: 'Riverbend for sale' },
  { level: 12, id: 'field:F8', label: 'Big Sky for sale' },
];
