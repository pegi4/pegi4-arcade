// window.__farm: debug / test hook (state, step, teleport, give money, ripen).
import { STAGE, type FieldId, type VehicleId } from '../state';
import type { Game } from '../Game';

export interface FarmHook {
  state(): Record<string, unknown>;
  /** Simulate `sec` seconds in 1/30 s frames (no rendering). */
  step(sec: number): void;
  /** Advance owned field clocks by `sec` (crops grow). */
  grow(sec: number): void;
  /** Make every owned, sown field ripe now. */
  ripen(): void;
  teleport(x: number, z: number, heading?: number): void;
  give(money: number): void;
  setActive(id: VehicleId): void;
  /** Scripted stick: world direction + throttle, or null to release. */
  auto(x: number, z: number, throttle?: number): void;
  release(): void;
  fieldInfo(id: FieldId): Record<string, unknown> | null;
  /** Up to `max` world centres of cells the op still needs (bots, tests). */
  cellsLeft(id: FieldId, op: 'cultivate' | 'sow' | 'harvest', max?: number): Array<[number, number]>;
  game: Game;
}

export function installHook(game: Game): void {
  const ctx = game.ctx;
  const hook: FarmHook = {
    game,
    state() {
      const v = ctx.garage.active();
      const tank = ctx.storage.tankOf('combine');
      return {
        money: ctx.economy.s.money,
        lifetime: ctx.economy.s.lifetime,
        level: ctx.unlocks.level,
        xp: ctx.unlocks.xp,
        active: v.id,
        x: v.kin.x,
        z: v.kin.z,
        heading: v.kin.heading,
        speed: v.kin.speed,
        tool: v.tool,
        tank: tank ? { units: tank.units, cap: tank.cap, value: tank.value, crop: tank.crop } : null,
        goal: ctx.hud.draft.goal ? { ...ctx.hud.draft.goal } : null,
        fields: ctx.fields.list.map((f) => ({ id: f.id, owned: f.owned, phase: f.phase(), progress: f.progress(), crop: f.crop, ripe: f.ripeCount })),
        farm: ctx.clock.farm,
        updateMs: game.updateMs,
      };
    },
    step(sec) {
      const n = Math.max(1, Math.round(sec * 30));
      for (let i = 0; i < n; i++) game.step(1 / 30);
    },
    grow(sec) {
      for (const f of ctx.fields.list) {
        if (!f.owned) continue;
        f.clock += sec;
        f.recount();
        f.dirtyAll();
      }
    },
    ripen() {
      for (const f of ctx.fields.list) {
        if (!f.owned || !f.crop || f.counts[STAGE.SOWN] === 0) continue;
        const need = f.latestRipeMoment() - f.clock;
        if (need > 0) f.clock += need + 0.05;
        f.recount();
        f.dirtyAll();
      }
    },
    teleport(x, z, heading) {
      const k = ctx.garage.active().kin;
      k.x = x;
      k.z = z;
      if (heading !== undefined) k.heading = heading;
      k.speed = 0;
      ctx.cam.snap(x, z, ctx.garage.active().camDist);
    },
    give(m) {
      ctx.economy.earn(m, 'debug');
    },
    setActive(id) {
      ctx.garage.setActive(id);
    },
    auto(x, z, throttle = 1) {
      ctx.input.auto = { x, z, throttle };
    },
    release() {
      ctx.input.auto = null;
    },
    fieldInfo(id) {
      const f = ctx.fields.byId[id];
      if (!f) return null;
      return { id, x0: f.x0, z0: f.z0, w: f.w, h: f.h, axis: f.axis, owned: f.owned, phase: f.phase(), progress: f.progress(), crop: f.crop, counts: Array.from(f.counts), gate: f.layout.gate, pad: f.layout.pad };
    },
    cellsLeft(id, op, max = 400) {
      const f = ctx.fields.byId[id];
      const out: Array<[number, number]> = [];
      if (!f) return out;
      for (let i = 0; i < f.n && out.length < max; i++) {
        if (!f.mask[i]) continue;
        const st = f.stage[i];
        const need = op === 'cultivate' ? st === STAGE.GRASS || st === STAGE.STUBBLE : op === 'sow' ? st === STAGE.TILLED : f.isRipe(i);
        if (need) out.push([f.x0 + (i % f.w) + 0.5, f.z0 + Math.floor(i / f.w) + 0.5]);
      }
      return out;
    },
  };
  (window as unknown as { __farm: FarmHook }).__farm = hook;
}
