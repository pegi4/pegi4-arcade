// HUD state of the agronomy module (its own tiny store, so the M1 HudState stays
// untouched): the hint chip under the goal card and the weed badges over fields.
import type { FieldId } from '../state';

export interface AgroHintView {
  icon: string;
  text: string;
  sub: string;
  /** 0..1 bar (spray progress, money toward a price); < 0 hides the bar. */
  pct: number;
  kind: 'weed' | 'buy' | 'rot' | 'tired' | 'fert';
}

export interface WeedBadgeView {
  id: FieldId;
  /** Share of the field that is weedy (0..1). */
  pct: number;
  /** Yield the weeds cost right now (0..1). */
  loss: number;
}

export interface AgroView {
  hint: AgroHintView | null;
  badges: WeedBadgeView[];
}

type Listener = () => void;

class AgroStore {
  private state: AgroView = { hint: null, badges: [] };
  private sig = '';
  private listeners = new Set<Listener>();

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  get = (): AgroView => this.state;

  /** Publish when something visible changed (called a few times a second). */
  set(hint: AgroHintView | null, badges: WeedBadgeView[]): void {
    let sig = hint ? `${hint.kind}|${hint.icon}|${hint.text}|${hint.sub}|${Math.round(hint.pct * 50)}` : '-';
    for (const b of badges) sig += `|${b.id}:${Math.round(b.pct * 100)}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.state = { hint, badges };
    for (const l of this.listeners) l();
  }
}

export const agroStore = new AgroStore();
