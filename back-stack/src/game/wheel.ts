// Lucky Wheel odds: the spin, the size of every slice and the list under the
// wheel all come from this one table, so what you see is what you get.
import { WHEEL } from './config';

/** Slice weights; Lucky Charm moves weight from plain gold to the rare slices. */
export function wheelWeights(luck: number): number[] {
  return WHEEL.slices.map((sl) => sl.weight * (sl.kind === 'gold' ? Math.max(0.4, 1 - luck * 0.15) : sl.kind === 'star' || sl.kind === 'jackpot' ? 1 + luck * 0.3 : 1));
}

/** Chance of each slice (they add up to 1). */
export function wheelOdds(luck: number): number[] {
  const w = wheelWeights(luck);
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

/** Slice index for a roll in 0..1. */
export function wheelPick(luck: number, roll: number): number {
  const odds = wheelOdds(luck);
  let i = 0;
  while (i < odds.length - 1 && (roll -= odds[i]) > 0) i++;
  return i;
}
