// The leaderboards, and what this save scores on them.
import { ACHIEVEMENT_BY_ID } from '../game/achievements';
import { lifetime, type SaveData } from '../game/state';

export const BOARD_IDS = ['lifetime_gold', 'best_wave', 'seasons', 'spire_stage', 'siege_rank', 'trophies'] as const;
export type BoardId = (typeof BOARD_IDS)[number];

export interface BoardDef {
  icon: string;
  label: string;
  title: string;
  score: (s: SaveData) => number;
  /** Not shown before the player can know about it. */
  known: (s: SaveData) => boolean;
}

const always = () => true;

export const BOARDS: Record<BoardId, BoardDef> = {
  lifetime_gold: { icon: '💰', label: 'Gold', title: 'Gold earned, all-time', score: (s) => lifetime(s, 'earned'), known: always },
  best_wave: { icon: '⚔️', label: 'Wave', title: 'Best wave', score: (s) => Math.max(s.meta.bestWave, s.wave), known: always },
  seasons: { icon: '🌅', label: 'Seasons', title: 'Seasons finished', score: (s) => s.meta.seasons, known: (s) => s.meta.seasons > 0 || !!s.unlocks.monument?.done },
  spire_stage: { icon: '🗼', label: 'Spire', title: 'Great Spire stages', score: (s) => s.meta.spire.stage, known: (s) => s.meta.spire.stage > 0 },
  siege_rank: { icon: '📯', label: 'Siege', title: 'Best siege rank', score: (s) => s.meta.siege.best, known: (s) => s.meta.siege.best > 0 },
  trophies: { icon: '🏆', label: 'Trophies', title: 'Trophies earned', score: (s) => Object.keys(s.meta.achievements).filter((id) => ACHIEVEMENT_BY_ID[id]).length, known: always },
};

/** Everything above zero, as whole numbers. */
export function scoresOf(s: SaveData): Partial<Record<BoardId, number>> {
  const out: Partial<Record<BoardId, number>> = {};
  for (const id of BOARD_IDS) {
    const v = Math.floor(BOARDS[id].score(s));
    if (Number.isFinite(v) && v > 0) out[id] = v;
  }
  return out;
}
