// Shop (order 400): upgrade tracks become pay pads in the Workshop row and every
// locked field gets a FOR SALE pad at its gate (DESIGN §6.2-6.3).
import { FIELD_ECON, TRACKS, WIDTH_GATES } from '../config/economy';
import { WIDTHS } from '../config/vehicles';
import type { GameCtx, ShopTrack } from '../ctx';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';
import { money } from '../util';
import { FIELD_BY_ID, WORKSHOP } from '../world/layout';

interface ShopSlice {
  tracks: Record<string, number>;
}

export function shopSystem(): System<ShopSlice> {
  let ctx: GameCtx;

  function trackPad(t: ShopTrack): void {
    ctx.pads.add({
      id: 'up:' + t.id,
      x: t.x,
      z: t.z,
      icon: t.icon,
      title: () => {
        const l = ctx.shop.level(t.id);
        return l >= t.max ? t.name : `${t.name} Lv${l + 1}`;
      },
      price: () => {
        const l = ctx.shop.level(t.id);
        return l >= t.max ? null : t.cost(l);
      },
      locked: () => {
        const l = ctx.shop.level(t.id);
        const g = l < t.max && t.gate ? t.gate(l) : 0;
        return g > ctx.unlocks.level ? `L${g}` : null;
      },
      visible: () => true,
      onBuy: () => {
        const l = Math.min(t.max, ctx.shop.level(t.id) + 1);
        ctx.shop.levels[t.id] = l;
        ctx.sfx.upgrade();
        ctx.fx.juice.shake(0.15);
        ctx.fx.particles.emit('confetti', t.x, 1, t.z, 24);
        ctx.fx.particles.emit('ring', t.x, 0.2, t.z, 8);
        // a big stamp says what changed; the garage cuts the camera to the machine
        ctx.hud.stamp(l >= t.max ? `${t.effect(l)} MAX` : t.effect(l), 'upgrade');
        ctx.bus.emit('upgraded', { track: t.id, level: l, max: l >= t.max });
        ctx.saveNow();
      },
    });
  }

  return {
    id: 'shop',
    // inits before the garage/tank so upgrade levels are known when meshes are built
    order: 150,
    slice: {
      def: () => ({ tracks: {} }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const t = isObj(o.tracks) ? o.tracks : {};
        const tracks: Record<string, number> = {};
        // unknown track ids (M2 modules) are kept untouched
        for (const [k, v] of Object.entries(t)) if (k.length < 40) tracks[k] = clampNum(v, 0, 100, true, 0);
        for (const d of TRACKS) tracks[d.id] = Math.min(d.max, tracks[d.id] ?? 0);
        return { tracks };
      },
    },
    init(c, st) {
      ctx = c;
      ctx.shop.levels = st.tracks;
      ctx.shop.onAdd = trackPad;
      for (const p of ctx.shop.tracks) trackPad(p);
      TRACKS.forEach((t, i) => ctx.shop.addTrack({ ...t, x: WORKSHOP.pads[i].x, z: WORKSHOP.pads[i].z }));
      // the late width tiers are level unlocks (the LEVEL card lists them)
      for (let l = 0; l < WIDTH_GATES.length; l++) {
        if (WIDTH_GATES[l] > 1) ctx.unlocks.add({ level: WIDTH_GATES[l], id: `shop:width${l + 1}`, label: `Header + Toolbar ${WIDTHS[l + 1]} m 📏` });
      }
      for (const e of FIELD_ECON) {
        if (e.price <= 0) continue;
        const L = FIELD_BY_ID[e.id];
        const f = ctx.fields.byId[e.id];
        ctx.pads.add({
          id: 'field:' + e.id,
          x: L.pad.x,
          z: L.pad.z,
          radius: 2.8,
          icon: '🏷️',
          title: () => e.name,
          price: () => (f.owned ? null : e.price),
          locked: () => (ctx.unlocks.level >= e.level ? null : `L${e.level}`),
          visible: () => !f.owned,
          onBuy: () => {
            ctx.sfx.jackpot();
            ctx.fx.juice.shake(0.25);
            ctx.fx.particles.emit('confetti', f.cx, 2, f.cz, 50);
            ctx.hud.banner('NEW FIELD!', `${e.name} • ${f.cells} cells`, 'buy');
            ctx.bus.emit('bought', { kind: 'field', id: e.id, price: e.price });
            ctx.saveNow();
          },
        });
      }
      void money;
    },
    save: () => ({ tracks: ctx.shop.levels }),
  };
}
