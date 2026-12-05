// Farm Level (order 500): XP = lifetime coins + small bonuses; level-ups fire a
// banner listing the unlocks registered for that level (M2 adds its own).
import { xpFor, levelFor } from '../config/levels';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';

interface LevelSlice {
  bonusXp: number;
  level: number;
}

export function levelsSystem(): System<LevelSlice> {
  let ctx: GameCtx;
  let st: LevelSlice;

  const sanitize = (raw: unknown): LevelSlice => {
    const o = isObj(raw) ? raw : {};
    return { bonusXp: clampNum(o.bonusXp, 0, 1e15, false, 0), level: clampNum(o.level, 1, 30, true, 1) };
  };

  return {
    id: 'levels',
    order: 500,
    slice: { def: () => ({ bonusXp: 0, level: 1 }), sanitize },
    // systems before order 500 (market, silo, depot, orders...) read the level in
    // their init and offline hooks: give them the saved one, not level 1
    boot(c, slices) {
      const s = sanitize(slices.levels);
      const eco = slices.economy;
      const life = isObj(eco) ? clampNum(eco.lifetime, 0, 1e15, false, 0) : 0;
      c.unlocks.bonusXp = s.bonusXp;
      c.unlocks.xp = life + s.bonusXp;
      c.unlocks.level = Math.max(s.level, levelFor(c.unlocks.xp));
    },
    init(c, s) {
      ctx = c;
      st = s;
      ctx.unlocks.bonusXp = st.bonusXp;
      ctx.unlocks.xp = ctx.economy.s.lifetime + st.bonusXp;
      // never go down a level, never skip the banner on load
      ctx.unlocks.level = Math.max(st.level, levelFor(ctx.unlocks.xp));
      st.level = ctx.unlocks.level;
    },
    update() {
      const u = ctx.unlocks;
      u.xp = ctx.economy.s.lifetime + u.bonusXp;
      st.bonusXp = u.bonusXp;
      const want = levelFor(u.xp);
      if (want > u.level) {
        u.level++;
        st.level = u.level;
        const lines = u.at(u.level);
        // M2 levels can unlock 4-5 things: the banner names two, the modules toast the rest
        const more = lines.length > 2 ? ` • +${lines.length - 2} more` : '';
        ctx.hud.banner(`LEVEL ${u.level}!`, lines.slice(0, 2).join(' • ') + more || 'Farm level up', 'level');
        ctx.sfx.fanfare();
        ctx.fx.juice.haptic([40, 30, 80]);
        ctx.fx.juice.shake(0.25);
        const v = ctx.garage.active().kin;
        ctx.fx.particles.emit('confetti', v.x, 3, v.z, 50);
        ctx.bus.emit('levelUp', { level: u.level, unlocks: lines });
        ctx.saveNow();
      }
      const d = ctx.hud.draft;
      d.level = u.level;
      d.xp = u.xp;
      d.xpPrev = xpFor(u.level);
      d.xpNext = xpFor(u.level + 1);
    },
    save: () => st,
  };
}
