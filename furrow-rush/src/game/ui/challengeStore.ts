// HUD store of the late-game chase (par chip, bounty tag, festival card), kept apart
// from the shared HudState. The challenges/festival systems write `draft` and publish
// at most 10 times a second.
import { useSyncExternalStore } from 'react';

export interface ParChip {
  /** 'invite': not started (par + prize); 'run': timer under par; 'over': past par. */
  state: 'invite' | 'run' | 'over';
  icon: string;
  time: string;
  par: string;
  /** 0..1 of par used. */
  frac: number;
  prize: string;
  record: string;
  bounty: string;
}

export interface BountyTag {
  field: string;
  text: string;
}

export interface FestivalCard {
  held: number;
  next: number;
  cost: number;
}

export interface ChallengeView {
  chip: ParChip | null;
  bounty: BountyTag | null;
  festival: FestivalCard | null;
}

type Listener = () => void;

class ChallengeStore {
  draft: ChallengeView = { chip: null, bounty: null, festival: null };
  state: ChallengeView = { chip: null, bounty: null, festival: null };
  actions = { hold: () => {}, cancel: () => {} };
  private listeners = new Set<Listener>();
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): ChallengeView => this.state;
  publish(): void {
    const d = this.draft;
    this.state = { chip: d.chip ? { ...d.chip } : null, bounty: d.bounty ? { ...d.bounty } : null, festival: d.festival ? { ...d.festival } : null };
    for (const l of this.listeners) l();
  }
  reset(): void {
    this.draft.chip = null;
    this.draft.bounty = null;
    this.draft.festival = null;
  }
}

export const challengeStore = new ChallengeStore();
export const useChallenge = () => useSyncExternalStore(challengeStore.subscribe, challengeStore.getState);
