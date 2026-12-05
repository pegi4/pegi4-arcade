// Offline catch-up (order 520): field clocks advance by the real time away (capped
// at 8 h) but never past the moment their last cell turns ripe: closing the app is
// never punished (DESIGN §11). Runs on load and whenever a hidden tab comes back
// (Game emits 'resumed'), however short the absence; the 90 s threshold gates the
// welcome toast and the module reports (Game runs registry.offline on a resume).
import { FIELD_ECON } from '../config/economy';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';

export const OFFLINE = { minSecs: 90, capSecs: 8 * 3600 };

export function offlineSystem(): System {
  let ctx: GameCtx;

  /** Advance owned field clocks; returns the crops that ripened. */
  function catchUp(away: number): string[] {
    const ripened: string[] = [];
    const secs = Math.min(OFFLINE.capSecs, away);
    for (const f of ctx.fields.list) {
      if (!f.owned) continue;
      const wasRipe = f.ripeCount;
      const limit = Math.max(f.clock, f.latestRipeMoment());
      f.clock = Math.min(f.clock + secs, limit);
      f.recount();
      f.dirtyAll();
      if (f.ripeCount > wasRipe && f.crop) ripened.push(f.cropDef.name.toLowerCase());
    }
    ctx.clock.farm += secs;
    return ripened;
  }

  function toast(ripened: string[], away: number): void {
    if (ripened.length) {
      const names = [...new Set(ripened)];
      ctx.hud.toast('🌾', `Your ${names.join(' and ')} ripened while you were away!`);
    } else if (away >= OFFLINE.minSecs) ctx.hud.toast('👋', 'Welcome back, farmer!');
  }

  /** A hidden tab came back (Game emits 'resumed'): catch the fields up, then tell the modules. */
  function resumed(away: number): void {
    if (away <= 0) return;
    const ripened = catchUp(away);
    ctx.bus.emit('caughtUp', { secs: away });
    if (away >= OFFLINE.minSecs) toast(ripened, away);
  }

  return {
    id: 'offline',
    order: 520,
    init(c) {
      ctx = c;
      void FIELD_ECON;
      if (!ctx.flags.fresh && !ctx.flags.bench) {
        const away = Math.max(0, (Date.now() - ctx.save.savedAt) / 1000);
        // module reports (M2 offline earnings) only for real absences
        ctx.clock.away = away >= OFFLINE.minSecs ? Math.min(OFFLINE.capSecs, away) : 0;
        ctx.clock.awayRaw = away;
        if (away > 0) {
          const ripened = catchUp(away);
          if (away >= OFFLINE.minSecs) setTimeout(() => toast(ripened, away), 1500);
        }
      }
      ctx.bus.on('resumed', (e) => resumed(e.secs));
    },
  };
}
