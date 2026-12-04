// Offline catch-up (order 520): field clocks advance by the real time away (capped
// at 8 h) but never past the moment their last cell turns ripe: closing the app is
// never punished (DESIGN §11). Runs on load and whenever a hidden tab comes back,
// however short the absence; the 90 s threshold only gates the welcome toast.
import { FIELD_ECON } from '../config/economy';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';

export const OFFLINE = { minSecs: 90, capSecs: 8 * 3600 };

export function offlineSystem(): System {
  let ctx: GameCtx;
  let hiddenAt = 0;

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

  const onVis = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (!hiddenAt) return;
    const away = (Date.now() - hiddenAt) / 1000;
    hiddenAt = 0;
    if (away <= 0) return;
    const ripened = catchUp(away);
    if (away >= OFFLINE.minSecs) toast(ripened, away);
  };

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
        if (away > 0) {
          const ripened = catchUp(away);
          if (away >= OFFLINE.minSecs) setTimeout(() => toast(ripened, away), 1500);
        }
      }
      document.addEventListener('visibilitychange', onVis);
    },
    dispose() {
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
