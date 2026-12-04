// FX + audio + HUD publish (order 900). Particles, grain beads, coins, floating
// text and world anchors update after the camera; the HUD snapshot goes out at
// most 10 times a second.
import type { GameCtx } from '../ctx';
import type { System } from '../registry';

export function fxSystem(): System {
  let ctx: GameCtx;
  let pubT = 0;

  return {
    id: 'fx',
    order: 900,
    init(c) {
      ctx = c;
    },
    update(dt) {
      ctx.fx.particles.update(dt);
      ctx.fx.grain.update(dt);
      ctx.fx.waves.update(dt);
    },
    late(dt) {
      const f = ctx.fx;
      f.overlay.update(dt, ctx.camera);
      f.coins.update(dt);
      f.anchors.update(ctx.camera);
      const v = ctx.garage.active();
      const w = v.worker;
      ctx.engine.update(dt, {
        active: v.id,
        rpm: Math.min(1, v.kin.speed / 8 + ctx.input.throttle * 0.25),
        load: w.down,
        turn: Math.min(1, Math.abs(v.kin.yawRate)),
        reel: v.id === 'combine' ? v.kin.speed / 4 + (w.down ? 0.5 : 0) : 0,
        pouring: f.juice.pouring,
        tilling: w.down && w.op === 'cultivate',
      });
      ctx.sfx.ambientTick(dt);
      ctx.hud.pump(dt);
      pubT += dt;
      if (pubT >= 0.1) {
        pubT = 0;
        ctx.hud.flush();
      }
    },
  };
}
