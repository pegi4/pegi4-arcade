// Dynamic prices (order 405, M2 "market"): per-crop demand that dips when you sell
// a lot of one crop and climbs into a "Shortage!" when a crop goes unsold, plus a
// hot crop that pays x1.5 for 4 minutes. Applied to every crop through
// economy.addPriceMod (the price a harvest is valued at), shown by PriceArrows.
import { MarketSfx } from '../audio/marketSfx';
import { CROPS } from '../config/crops';
import { DEMAND, HOT, MARKET_UNLOCKS } from '../config/market';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';
import { marketStore, type MarketStore, type PriceView } from '../ui/marketStore';
import { mmss } from '../util';
import { Demand, sanitizeDemand, type DemandState } from './marketModel';

const UNLOCK = 'market:prices';
/** Hint bit kept in the slice (prices introduced). */
const INTRO = 'intro';

export function marketSystem(): System<DemandState & { seen?: string }> {
  let ctx: GameCtx;
  let st: DemandState & { seen?: string };
  let demand: Demand;
  let store: MarketStore;
  let msfx: MarketSfx;
  let on = false;
  const crops: string[] = [];
  const views: PriceView[] = [];
  let cropsT = 0;
  let hudT = 0;
  /** Demand of the crop at the start of the current pit sale (the "▼" float). */
  let saleD = -1;

  function refresh(): void {
    crops.length = 0;
    const list = Object.values(CROPS)
      .filter((c) => ctx.unlocks.has('crop:' + c.id) && c.level <= ctx.unlocks.level)
      .sort((a, b) => b.yield * b.price - b.seed - (a.yield * a.price - a.seed));
    for (const c of list) crops.push(c.id);
    on = ctx.unlocks.has(UNLOCK);
  }

  /** The biggest owned field's expected yield of a crop. */
  function expected(crop: string): number {
    let big = 0;
    for (const f of ctx.fields.list) if (f.owned && f.cells > big) big = f.cells;
    return Math.max(1, big) * (CROPS[crop]?.yield ?? 1);
  }

  function publish(): void {
    const d = store.draft;
    d.pricesOn = on && crops.length > 0;
    while (views.length < crops.length) views.push({ id: '', icon: '', name: '', price: 0, base: 0, trend: 0, hot: false, short: false });
    views.length = crops.length;
    for (let i = 0; i < crops.length; i++) {
      const c = CROPS[crops[i]];
      const v = views[i];
      v.id = c.id;
      v.icon = c.icon;
      v.name = c.name;
      v.base = c.price;
      v.price = ctx.economy.price(c.id);
      const k = v.price / c.price;
      v.trend = k > 1 + DEMAND.arrowAt ? 1 : k < 1 - DEMAND.arrowAt ? -1 : 0;
      v.hot = st.hot === c.id;
      v.short = demand.shortage(c.id);
    }
    d.prices = views;
    const hc = st.hot ? CROPS[st.hot] : null;
    d.hotIcon = hc?.icon ?? '';
    d.hotName = hc?.name ?? '';
    d.hotLeft = st.hot ? st.hotLeft : 0;
    store.touch();
  }

  function intro(): void {
    if (st.seen === INTRO) return;
    st.seen = INTRO;
    ctx.hud.toast('📈', 'Market prices move now: a crop you sell a lot gets cheaper, one nobody sells gets dear. Watch for 🔥 hot crops!');
  }

  return {
    id: 'market',
    order: 405,
    slice: {
      def: () => sanitizeDemand(undefined),
      sanitize: (raw) => ({ ...sanitizeDemand(raw), seen: (raw as { seen?: unknown } | null)?.seen === INTRO ? INTRO : '' }),
    },
    init(c, s) {
      ctx = c;
      st = s;
      demand = new Demand(st);
      store = marketStore(ctx);
      msfx = new MarketSfx(ctx.sfx);
      for (const u of MARKET_UNLOCKS) if (u.id === UNLOCK) ctx.unlocks.add(u);
      refresh();
      if (on) st.seen = INTRO;
      ctx.economy.addPriceMod((crop) => (on ? demand.mult(crop) : 1));
      // straw (bales module, sold as crop 'straw') follows the grain market: the
      // average demand of the crops you can grow
      ctx.economy.addSaleMod((_v, crop) => {
        if (!on || crop !== 'straw') return 1;
        let sum = 0;
        let n = 0;
        for (const id in CROPS) {
          if (!ctx.unlocks.has('crop:' + id)) continue;
          sum += demand.d(id);
          n++;
        }
        return n > 0 ? sum / n : 1;
      });
      demand.onHot = (crop, start) => {
        const cd = CROPS[crop];
        if (!cd) return;
        if (start) {
          ctx.hud.banner(`🔥 HOT CROP: ${cd.name.toUpperCase()}!`, `${cd.icon} pays ×${HOT.mult} for ${mmss(HOT.secs)}: harvest it now`, 'goal');
          msfx.sizzle();
          ctx.fx.juice.shake(0.12);
          const k = ctx.garage.active().kin;
          ctx.fx.particles.emit('flame', k.x, 2.5, k.z, 14);
        } else ctx.hud.toast('🔥', `${cd.name} is back to normal prices`);
        publish();
      };
      demand.onShortage = (crop) => {
        const cd = CROPS[crop];
        if (!cd) return;
        ctx.hud.toast('📈', `${cd.name} shortage! Its price is climbing ▲`);
        msfx.ding();
      };
      ctx.bus.on('levelUp', () => {
        const was = on;
        refresh();
        if (on && !was) intro();
      });
      // a pit sale lowers that crop's demand (contract deliveries do not)
      ctx.bus.on('sold', (e) => {
        if (!on || !e.crop || e.units <= 0) return;
        if (saleD < 0) saleD = demand.d(e.crop);
        demand.sold(e.crop, e.units, expected(e.crop));
        if (e.done) {
          const now = demand.d(e.crop);
          // say it when a load moved the price noticeably
          if (saleD - now >= 0.02) {
            const cd = CROPS[e.crop];
            ctx.fx.overlay.text(e.x, 4.6, e.z, `${cd?.icon ?? ''} price ▼ $${ctx.economy.price(e.crop).toFixed(2)}`, 'info', 0.5);
          }
          saleD = -1;
        }
      });
      publish();
    },
    update(dt) {
      cropsT -= dt;
      if (cropsT <= 0) {
        cropsT = 5;
        refresh();
      }
      if (on) demand.tick(dt, crops, crops.length >= 2, ctx.rng);
    },
    late(dt) {
      hudT += dt;
      if (hudT >= 0.25) {
        hudT = 0;
        publish();
      }
    },
    offline(seconds) {
      demand.rest(seconds);
      return null;
    },
    save: () => st,
  };
}
