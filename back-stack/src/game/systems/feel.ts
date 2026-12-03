// Earned feedback: the reaction ladder, hitstop / slow motion and haptics.
// Everything that wants to feel big goes through react(), so fireworks stay
// reserved for real events.
import type * as THREE from 'three';
import { reducedMotion } from '../state';
import type { Game } from '../Game';

/** 1 tick, 2 pop, 3 burst, 4 show, 5 spectacle. */
export type Tier = 1 | 2 | 3 | 4 | 5;
export type HapticKind = 'item' | 'fell' | 'crit' | 'reveal' | 'boss' | 'hurt' | 'alarm';

/** The same cause within this many seconds drops one tier. */
const REPEAT = 60;
const SHAKE = [0, 0.08, 0.18, 0.32, 0.45, 0.75];
const CONFETTI = [0, 0, 14, 40, 50, 70];
const CONFETTI_COLORS = [0xffd23f, 0xffffff, 0x7ae582, 0x6ec6ff, 0xff6f61];

const HAPTICS: Record<HapticKind, { ms: number[]; prio: number; light: boolean }> = {
  item: { ms: [8], prio: 0, light: false },
  fell: { ms: [15], prio: 1, light: true },
  crit: { ms: [12, 30, 12], prio: 2, light: true },
  reveal: { ms: [10, 60, 20, 60, 35], prio: 3, light: true },
  boss: { ms: [180], prio: 4, light: true },
  hurt: { ms: [22], prio: 2, light: false },
  alarm: { ms: [60, 70, 60], prio: 3, light: true },
};
/** Item ticks per second at most. */
const ITEM_RATE = 12;

const HITSTOP = 0.045;
const SLOWMO = { secs: 0.4, scale: 0.3, cooldown: 10 };

export class Feel {
  /** Last reaction that played (after the repeat rule); for tests and debugging. */
  last: { tier: Tier; cause: string } | null = null;
  private causeAt = new Map<string, number>();
  private stopT = 0;
  private slowT = 0;
  private slowReadyAt = 0;
  private itemAt = 0;
  private busyUntil = 0;
  private busyPrio = 0;
  private overdriveAt = 0;
  readonly canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  private calm = reducedMotion();

  constructor(private g: Game) {}

  // ---- reactions

  /** Celebrate `cause` at one of five strengths; returns the tier that actually played. */
  react(tier: Tier, cause: string, pos: THREE.Vector3 = this.g.player.pos): Tier {
    const now = performance.now() / 1000;
    const prev = this.causeAt.get(cause);
    this.causeAt.set(cause, now);
    const t = (prev !== undefined && now - prev < REPEAT ? Math.max(1, tier - 1) : tier) as Tier;
    this.last = { tier: t, cause };
    const g = this.g;
    g.shakeTo(SHAKE[t]);
    if (CONFETTI[t]) g.particles.burst(pos.x, 1.5, pos.z, { count: CONFETTI[t], color: CONFETTI_COLORS, speed: 4 + t, up: 5 + t, size: 0.14, life: 1.2, gravity: 10 });
    // only shows and spectacles light up the sky
    const low = g.save.meta.settings.fx === 0;
    if (t === 4) g.celebrate(low ? 1 : 2);
    else if (t === 5) g.celebrate(low ? 2 : 4);
    if (t >= 4) this.haptic('reveal');
    return t;
  }

  /** Small "x2" pop where a building just doubled its output (throttled). */
  overdrive(at: THREE.Vector3): void {
    const g = this.g;
    if (g.time - this.overdriveAt < 0.6 || Math.hypot(at.x - g.player.pos.x, at.z - g.player.pos.z) > 16) return;
    this.overdriveAt = g.time;
    g.overlayText(at, 'x2!', 'gold', 0.6);
    g.particles.burst(at.x, at.y, at.z, { count: 8, color: [0xffd23f, 0xffffff], speed: 3, up: 4, size: 0.1, life: 0.5 });
  }

  // ---- time

  /** A king, warlord or dragon just fell. */
  bossDown(pos: THREE.Vector3, byPlayer: boolean, crit: boolean): void {
    const now = performance.now() / 1000;
    if (byPlayer && crit) this.stopT = HITSTOP;
    const near = Math.hypot(pos.x - this.g.player.pos.x, pos.z - this.g.player.pos.z) < 20;
    if (near && !this.calm && now >= this.slowReadyAt) {
      this.slowReadyAt = now + SLOWMO.cooldown;
      this.slowT = SLOWMO.secs;
    }
    if (near) this.haptic('boss');
  }

  /** Something terrible: a long second. */
  slow(): void {
    if (!this.calm) this.slowT = 0.9;
  }

  /** Advance by real seconds; returns the time scale for this frame (0 = frozen). */
  tick(dt: number): number {
    if (this.stopT > 0) {
      this.stopT -= dt;
      return 0;
    }
    if (this.slowT > 0) {
      this.slowT -= dt;
      return SLOWMO.scale;
    }
    return 1;
  }

  // ---- haptics

  haptic(kind: HapticKind): void {
    const level = this.g.save.meta.settings.haptics;
    if (!this.canVibrate || !level) return;
    const h = HAPTICS[kind];
    if (level === 1 && !h.light) return;
    // browsers refuse (and complain) before the first touch
    const ua = (navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    const now = performance.now();
    // vibrate() replaces what's playing: a weaker cue never cuts a stronger one short
    if (now < this.busyUntil && h.prio < this.busyPrio) return;
    if (kind === 'item') {
      if (now - this.itemAt < 1000 / ITEM_RATE) return;
      this.itemAt = now;
    }
    this.busyPrio = h.prio;
    this.busyUntil = now + h.ms.reduce((a, b) => a + b, 0);
    navigator.vibrate(h.ms);
  }

  // ---- settings

  applySettings(): void {
    this.g.particles.density = this.g.save.meta.settings.fx ? 1 : 0.4;
  }
}
