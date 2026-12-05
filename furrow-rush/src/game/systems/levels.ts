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
        // several levels at once (a big sale, an offline return): ONE card for all of them
        const from = u.level;
        const lines: string[] = [];
        while (u.level < want) {
          u.level++;
          st.level = u.level;
          const at = u.at(u.level);
          for (const l of at) lines.push(l);
          ctx.bus.emit('levelUp', { level: u.level, unlocks: at });
        }
        const jump = u.level - from;
        const title = jump > 1 ? `LEVEL ${u.level}! (+${jump})` : `LEVEL ${u.level}!`;
        // two unlocks fit the subtitle; more become a list on the card
        const sub = lines.length === 0 ? 'Farm level up' : lines.length <= 2 ? lines.join(' • ') : `+${lines.length} unlocks`;
        ctx.hud.banner(title, sub, 'level', '', lines.length > 2 ? lines.slice(0, 8) : []);
        ctx.sfx.fanfare();
        ctx.fx.juice.haptic([40, 30, 80]);
        ctx.fx.juice.shake(0.25);
        const v = ctx.garage.active().kin;
        ctx.fx.particles.emit('confetti', v.x, 3, v.z, 50);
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
