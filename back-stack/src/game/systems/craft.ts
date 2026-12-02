// Shared crafting step for every building: as many items as the elapsed time
// allows, so short craft times are never capped at one item per frame.

/** Items drawn in the air per building and frame; the rest ride along with them. */
const MAX_FLYERS = 2;

/** Result of the last runCraft() (reused: nothing is allocated per frame). */
export const craft = {
  /** Progress of the item in work, -1 idle. */
  t: -1,
  /** Inputs taken from the pile. */
  used: 0,
  /** Items finished. */
  done: 0,
};

/**
 * Advance a building by `step` craft times. Starts on the next input right away
 * (keeping the leftover time) while there is input left and room for the output.
 */
export function runCraft(t: number, step: number, input: number, room: number): typeof craft {
  let used = 0;
  let done = 0;
  if (t < 0 && input > 0 && room > 0) {
    t = 0;
    used = 1;
  }
  if (t >= 0) {
    t += step;
    while (t >= 1) {
      done++;
      if (used < input && done < room) {
        used++;
        t -= 1;
      } else t = -1;
    }
  }
  craft.t = t;
  craft.used = used;
  craft.done = done;
  return craft;
}

/** Finished items including Overdrive doubles (rolled per craft). */
export function withOverdrive(done: number, chance: number): number {
  let n = done;
  if (chance > 0) for (let i = 0; i < done; i++) if (Math.random() < chance) n++;
  return n;
}

/** Calls `fly(share, i)` for each flyer that carries part of `n` items. */
export function splitFlyers(n: number, fly: (share: number, i: number) => void): void {
  const k = Math.min(MAX_FLYERS, n);
  for (let i = 0; i < k; i++) fly(Math.floor((n + i) / k), i);
}
