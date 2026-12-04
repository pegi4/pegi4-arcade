// Hitstop, trauma shake and haptics (shake model from back-stack: pow(trauma, 1.5),
// decay 2.2/s, scaled by the settings slider).
import type { SettingsState } from '../ui/hudStore';

export class Juice {
  trauma = 0;
  /** Loop flags for the engine voice (set by the tank / fields this frame). */
  pouring = false;
  private stop = 0;
  private settings: SettingsState;

  constructor(settings: SettingsState) {
    this.settings = settings;
  }

  setSettings(s: SettingsState): void {
    this.settings = s;
  }

  shake(t: number): void {
    this.trauma = Math.min(1, Math.max(this.trauma, t) + t * 0.25);
  }

  /** Freeze the simulation for `ms`. */
  hitstop(ms: number): void {
    this.stop = Math.max(this.stop, ms / 1000);
  }

  haptic(pattern: number | number[]): void {
    if (!this.settings.haptics) return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* unsupported */
    }
  }

  /** Simulation time scale for this frame (0 during hitstop). */
  tick(dt: number): number {
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    if (this.stop > 0) {
      this.stop -= dt;
      return 0;
    }
    return 1;
  }

  /** Shake amplitude after the settings slider. */
  amount(): number {
    return Math.pow(this.trauma, 1.5) * this.settings.shake;
  }
}
