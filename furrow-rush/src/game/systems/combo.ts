// Work Combo (order 400): consecutive cells with no gap over 0.7 s. Assisted
// U-turns and tool swaps never break it. At the headland the clock restarts when
// the implement lifts and allows COMBO.grace s to get it back down; a U-turn
// restarts it again when it ends. Steps at 25/60/120/250. The step multiplies
// harvest value and the small cash every till/seed cell pays.
import { COMBO, comboMult, comboStep } from '../config/economy';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';

export function comboSystem(): System {
  let ctx: GameCtx;
  let count = 0;
  let gap = 0;
  let step = 0;
  /** Implement state last frame: a lift or a lowering restarts the gap clock. */
  let wasDown = false;
  const stepEvt = { step: 0, mult: 1, label: '', count: 0 };
  const breakEvt = { count: 0 };

  function publish(): void {
    const d = ctx.hud.draft;
    d.combo = count;
    d.comboStep = step;
    d.comboMult = comboMult(count);
    d.comboLabel = step ? COMBO.steps[step - 1].label : '';
    ctx.economy.comboMult = d.comboMult;
    ctx.hud.touch();
  }

  return {
    id: 'combo',
    order: 400,
    init(c) {
      ctx = c;
      ctx.bus.on('cellsChanged', (e) => {
        if (e.vehicle !== ctx.garage.activeId) return;
        count += e.cells;
        gap = 0;
        const s = comboStep(count);
        if (s > step) {
          step = s;
          const def = COMBO.steps[s - 1];
          stepEvt.step = s;
          stepEvt.mult = def.mult;
          stepEvt.label = def.label;
          stepEvt.count = count;
          ctx.sfx.combo(s * 2);
          ctx.hud.stamp(`${def.label} ×${def.mult} $`, 'combo');
          ctx.fx.juice.shake(0.08 + s * 0.03);
          ctx.bus.emit('comboStep', stepEvt);
        }
        publish();
      });
    },
    update(dt) {
      const v = ctx.garage.active();
      const w = v.worker;
      const down = w.down;
      const changed = down !== wasDown;
      wasDown = down;
      if (count === 0) return;
      // the assisted U-turn and tool swaps hold the clock at zero: it restarts when they end
      if (v.uturn > 0 || (v.id === 'tractor' && v.tool === null)) {
        gap = 0;
        ctx.hud.draft.comboDrain = 1;
        return;
      }
      // the implement just lifted (grace starts now) or just lowered (its first cell is a frame away)
      if (changed) gap = 0;
      // headland grace: just past the edge of the field being worked, the player is turning
      const k = v.kin;
      const limit = !down && w.field && w.field.contains(k.x, k.z, COMBO.graceReach) ? COMBO.grace : COMBO.gap;
      gap += dt;
      ctx.hud.draft.comboDrain = Math.max(0, 1 - gap / limit);
      ctx.hud.touch();
      if (gap > limit) {
        breakEvt.count = count;
        if (count >= COMBO.showFrom) ctx.sfx.comboBreak();
        ctx.bus.emit('comboBreak', breakEvt);
        count = 0;
        step = 0;
        gap = 0;
        publish();
      }
    },
  };
}
