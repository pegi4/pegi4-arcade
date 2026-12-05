// Combine grain tank (order 350): fills from harvested cells (value-tagged with the
// combo and grade), TANK FULL, and pours into sinks (the Sell Pit) with a grain arc.
import { COMBINE } from '../config/vehicles';
import { CROPS } from '../config/crops';
import { UNLOAD, tankCap } from '../config/economy';
import type { GameCtx, Tank } from '../ctx';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';
import type { CropId } from '../state';
import { damp } from '../util';

interface TankSlice {
  units: number;
  value: number;
  /** Value with the market factor taken out (M2; old saves: = value). */
  neutral?: number;
  crop: CropId | null;
}

export function tankSystem(): System<TankSlice> {
  let ctx: GameCtx;
  let tank: Tank;
  let wasFull = false;
  let pouring = false;
  let mixT = 0;

  return {
    id: 'tank',
    order: 350,
    slice: {
      def: () => ({ units: 0, value: 0, neutral: 0, crop: null }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const crop = typeof o.crop === 'string' && CROPS[o.crop] ? o.crop : null;
        const value = clampNum(o.value, 0, 1e15, false, 0);
        return { units: clampNum(o.units, 0, 1e9, false, 0), value, neutral: clampNum(o.neutral, 0, 1e15, false, value), crop };
      },
    },
    init(c, st) {
      ctx = c;
      tank = { units: st.units, value: st.value, neutral: st.neutral ?? st.value, cap: tankCap(ctx.shop.level('tank')), crop: st.crop, unloading: false, auger: 0, side: 1, tip: { x: 0, y: 3, z: 0 } };
      tank.units = Math.min(tank.units, tank.cap);
      wasFull = tank.units >= tank.cap - 0.01;
      ctx.storage.addTank('combine', tank);
      ctx.bus.on('upgraded', (e) => {
        if (e.track !== 'tank') return;
        tank.cap = tankCap(e.level);
        wasFull = false;
      });
      ctx.bus.on('cellsChanged', (e) => {
        if (e.op !== 'harvest' || e.vehicle !== 'combine' || e.units <= 0) return;
        const f = ctx.fields.byId[e.field];
        const crop = f.crop ?? f.lastCrop;
        // a tank holds one crop (the header stays up over another crop until it is empty)
        if (tank.units <= 0.01 || !tank.crop) tank.crop = crop;
        const value = e.units * ctx.economy.price(crop) * ctx.economy.comboMult * (1 + f.gradeBonus);
        tank.units = Math.min(tank.cap, tank.units + e.units);
        tank.value += value;
        tank.neutral += value / Math.max(0.05, ctx.economy.marketMult(crop));
        f.cycleValue += value;
        ctx.economy.s.harvested += e.units;
        if (!wasFull && tank.units >= tank.cap - 0.01) {
          wasFull = true;
          ctx.bus.emit('tankFull', { vehicle: 'combine' });
          ctx.sfx.horn();
          ctx.hud.stamp('TANK FULL', 'full');
          ctx.fx.juice.shake(0.3);
          ctx.fx.juice.haptic([60, 40, 60]);
        }
      });
    },
    update(dt) {
      const v = ctx.garage.get('combine');
      if (!v) return;
      const k = v.kin;
      // drained by anything (chaser, a partial pour): the next fill calls TANK FULL again
      if (wasFull && tank.units < tank.cap * 0.95) wasFull = false;
      if (tank.units <= 0.01) tank.neutral = 0;
      // a ripe field of another crop under a part-full tank: say why the header stays up
      mixT -= dt;
      if (mixT <= 0 && tank.units > 0.01 && tank.crop && v.fieldId && ctx.garage.activeId === 'combine') {
        const f = ctx.fields.byId[v.fieldId];
        if (f && f.owned && f.crop && f.crop !== tank.crop && f.ripeCount > 0) {
          mixT = 25;
          const have = CROPS[tank.crop];
          const cut = CROPS[f.crop];
          ctx.hud.toast(have?.icon ?? '🌾', `Tank holds ${have?.name.toLowerCase() ?? 'grain'}: unload it before cutting ${cut?.name.toLowerCase() ?? 'this field'}`);
        }
      }
      // anywhere along the body (header tip to tail) counts as "at" the sink
      const fx = Math.sin(k.heading);
      const fz = Math.cos(k.heading);
      // the nearest sink in reach wins (pit, silo, contract truck, haul trailer, chaser...)
      let sink = null;
      let best = Infinity;
      if (k.speed < UNLOAD.crawl + 0.3) {
        for (const s of ctx.storage.sinks) {
          if (!s.active() || (s.room && s.room(tank.crop) <= 0.01)) continue;
          const along = Math.max(COMBINE.rearAxle - 1, Math.min(COMBINE.headerFwd, (s.x - k.x) * fx + (s.z - k.z) * fz));
          const d = Math.hypot(k.x + fx * along - s.x, k.z + fz * along - s.z);
          if (d <= s.radius + UNLOAD.radius && d - s.radius < best) {
            best = d - s.radius;
            sink = s;
          }
        }
      }
      const want = sink && tank.units > 0.01;
      // while folded, the auger picks the side the sink is on
      if (sink && tank.auger < 0.05) tank.side = (sink.x - k.x) * Math.cos(k.heading) - (sink.z - k.z) * Math.sin(k.heading) >= 0 ? 1 : -1;
      tank.auger += ((want ? 1 : 0) - tank.auger) * damp(want ? 1 / UNLOAD.augerSecs * 2.5 : 4, dt);
      tank.unloading = !!want;
      pouring = false;
      if (want && sink && tank.auger > 0.9) {
        pouring = true;
        const rate = tank.cap / UNLOAD.secs;
        const out = Math.min(tank.units, rate * dt, sink.room ? sink.room(tank.crop) : Infinity);
        const frac = tank.units > 0 ? out / tank.units : 1;
        const val = tank.value * frac;
        const nv = tank.neutral * frac;
        tank.units -= out;
        tank.value -= val;
        tank.neutral -= nv;
        const done = tank.units <= 0.01;
        if (done) {
          tank.units = 0;
          // bonus value with no grain rides along with the last pour
          sink.accept(out, val + tank.value, tank.crop, 'combine', true, nv + tank.neutral);
          tank.value = 0;
          tank.neutral = 0;
          ctx.bus.emit('unloaded', { vehicle: 'combine', sink: sink.id, units: out, value: val, crop: tank.crop });
          wasFull = false;
        } else sink.accept(out, val, tank.crop, 'combine', false, nv);
        // grain lands where the pipe points, kept inside the sink
        let tx = tank.tip.x - sink.x;
        let tz = tank.tip.z - sink.z;
        const l = Math.hypot(tx, tz);
        const lim = sink.radius * 0.6;
        if (l > lim) {
          tx *= lim / l;
          tz *= lim / l;
        }
        ctx.fx.grain.pour(dt, tank.tip.x, tank.tip.y, tank.tip.z, sink.x + tx, sink.z + tz);
      }
      ctx.hud.draft.tankUnits = tank.units;
      ctx.hud.draft.tankCap = tank.cap;
      ctx.hud.draft.tankCrop = tank.crop ? CROPS[tank.crop]?.icon ?? '🌾' : '🌾';
    },
    late() {
      ctx.fx.juice.pouring = pouring;
    },
    save: () => ({ units: Math.round(tank.units * 100) / 100, value: Math.round(tank.value * 100) / 100, neutral: Math.round(tank.neutral * 100) / 100, crop: tank.crop }),
  };
}
