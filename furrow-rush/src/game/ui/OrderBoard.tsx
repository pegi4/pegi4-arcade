// Order Board HUD: the 📋 button (badge + live tracker of the closest order), the
// bottom sheet with the three contract slots, and the world labels over the board
// and the contract truck.
import { useCallback } from 'react';
import type { GameCtx } from '../ctx';
import type { AnchorMode } from '../fx/anchors';
import { fmt, mmss } from '../util';
import { marketStore, useMarket, type MarketView, type OrderView } from './marketStore';
import type { PanelProps } from './panels';
import './market.css';

const R = 20;
const C = 2 * Math.PI * R;

/** Round 📋 button on the right edge; shows the closest active order as a ring + timer. */
export function OrdersButton({ ctx }: PanelProps) {
  const m = useMarket(ctx);
  if (!m.ordersOn) return null;
  const t = m.tracker;
  const k = t ? Math.min(1, t.got / Math.max(1, t.units)) : 0;
  const pulse = m.discover || (m.fresh > 0 && !m.open && !t) || m.deliverable;
  return (
    <div className="mk-btn-wrap">
      {t && (
        <div className={`mk-track ${t.urgent ? 'urgent' : ''} ${m.deliverable ? 'ready' : ''}`}>
          <span className="mk-track-crop">{t.cropIcon}</span>
          <span className="mk-track-num">
            {fmt(t.got)}/{fmt(t.units)}
          </span>
          <span className="mk-track-time">⏱{mmss(t.left)}</span>
        </div>
      )}
      <button data-ui className={`mk-btn ${pulse ? 'pulse' : ''} ${m.open ? 'on' : ''}`} aria-label="Order Board" onClick={() => marketStore(ctx).actions.toggle(!m.open)}>
        {t && (
          <svg viewBox="0 0 48 48" className="mk-btn-ring" aria-hidden="true">
            <circle cx="24" cy="24" r={R} className="mk-ring-bg" />
            <circle cx="24" cy="24" r={R} className="mk-ring-fg" strokeDasharray={`${(C * k).toFixed(1)} ${C.toFixed(1)}`} />
          </svg>
        )}
        <span className="mk-btn-ico">📋</span>
        {m.fresh > 0 && !m.open && <span className="badge badge-hint mk-badge">{m.fresh > 9 ? '9+' : m.fresh}</span>}
        {m.discover && !m.fresh && <span className="badge badge-hint mk-badge">NEW</span>}
      </button>
    </div>
  );
}

function Card({ o, m, ctx }: { o: OrderView; m: MarketView; ctx: GameCtx }) {
  const act = marketStore(ctx).actions;
  const cls = `mk-card mk-${o.kind} mk-${o.state}`;
  if (o.state === 'locked') {
    return (
      <div className={cls}>
        <div className="mk-kind">
          {o.kindIcon} {o.kindName}
        </div>
        <div className="mk-lock-txt">🔒 {o.lock}</div>
      </div>
    );
  }
  if (o.state === 'empty') {
    return (
      <div className={cls}>
        <div className="mk-kind">
          {o.kindIcon} {o.kindName}
        </div>
        <div className="mk-wait">
          <span className="mk-truck">🚚</span> next order {o.wait > 0 ? `in ${mmss(o.wait)}` : 'now'}
        </div>
      </div>
    );
  }
  const k = Math.min(1, o.got / Math.max(1, o.units));
  const active = o.state === 'active';
  const urgent = active && o.left < 60;
  return (
    <div key={o.id} className={cls}>
      <div className="mk-kind">
        {o.kindIcon} {o.kindName}
        <span className={`mk-time ${urgent ? 'urgent' : ''}`}>⏱ {mmss(active ? o.left : o.secs)}</span>
      </div>
      <div className="mk-main">
        <span className="mk-crop">{o.cropIcon}</span>
        <div className="mk-what">
          <div className="mk-units">
            {fmt(o.units)} {o.cropName.toLowerCase()}
          </div>
          {active ? (
            <div className="mk-bar">
              <div className="mk-fill" style={{ transform: `scaleX(${Math.max(0.02, k).toFixed(3)})` }} />
              <span className="mk-count">
                {fmt(o.got)} / {fmt(o.units)}
              </span>
            </div>
          ) : (
            <div className="mk-pay-line">
              pays <b>${fmt(o.pay)}</b>
              {o.extra === 'crate' && <span className="mk-extra">+🌱 crate</span>}
              {o.extra === 'ribbon' && <span className="mk-extra">+🎀 ribbon</span>}
            </div>
          )}
        </div>
      </div>
      {active ? (
        <div className="mk-hint">
          {m.deliverable ? '🚚 Unload at the truck!' : `Harvest ${o.cropIcon} and bring it to 🚚`} <b className="mk-pay-small">${fmt(o.pay)}</b>
        </div>
      ) : (
        <div className="mk-actions">
          <button data-ui className="btn primary mk-take" onClick={() => act.take(o.slot)}>
            TAKE
          </button>
          {o.rerollIn >= 0 && (
            <button data-ui className="btn mk-reroll" disabled={!o.canReroll} onClick={() => act.reroll(o.slot)} aria-label="New order">
              {o.canReroll ? '🔄' : mmss(o.rerollIn)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Bottom sheet: the three slots, streak, prizes. */
export function OrderSheet({ ctx }: PanelProps) {
  const m = useMarket(ctx);
  if (!m.ordersOn || !m.open) return null;
  return (
    <div className="mk-sheet" data-ui>
      <div className="mk-head">
        <span className="mk-title">📋 Order Board</span>
        {m.streakN > 0 && <span className="mk-chip mk-streak">🔥 {m.streakN} in a row · +{Math.round(m.streak * 100)}%</span>}
        {m.ribbons > 0 && <span className="mk-chip">🎀 {m.ribbons}</span>}
        {m.crate > 0 && <span className="mk-chip">🌱 {fmt(m.crate)} free</span>}
        <button data-ui className="icon-btn mk-close" aria-label="Close" onClick={() => marketStore(ctx).actions.toggle(false)}>
          ✕
        </button>
      </div>
      <div className="mk-cards">
        {m.orders.map((o) => (
          <Card key={o.slot} o={o} m={m} ctx={ctx} />
        ))}
      </div>
    </div>
  );
}

function useAnchor(ctx: GameCtx, id: string, mode: AnchorMode) {
  return useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(id, el, mode), [ctx, id, mode]);
}

function BoardLabel({ ctx, m }: { ctx: GameCtx; m: MarketView }) {
  // the HUD's Orders button (right edge) already finds the board: the label only
  // shows over the board itself, never as another pill on the screen edge
  const ref = useAnchor(ctx, 'mk:board', 'free');
  return (
    <div ref={ref} className="anchor">
      <div className={`mk-label ${m.discover || m.fresh ? 'hot' : ''}`}>
        <span>📋</span>
        <span className="mk-label-txt">Orders</span>
        {m.fresh > 0 && <span className="mk-label-badge">{m.fresh}</span>}
        <span className="ring-arrow" />
      </div>
    </div>
  );
}

function TruckLabel({ ctx, m }: { ctx: GameCtx; m: MarketView }) {
  const t = m.tracker;
  // the tank holds what an order wants: the truck pins to the screen edge
  const ref = useAnchor(ctx, 'mk:truck', m.deliverable ? 'edge' : 'free');
  if (!t || !m.truckHere || m.atTruck) return null;
  return (
    <div ref={ref} className="anchor">
      <div className={`mk-label truck ${m.deliverable ? 'ready' : ''}`}>
        <span>🚚</span>
        <span className="mk-label-txt">{m.deliverable ? 'Deliver!' : `${t.cropIcon} ${fmt(t.got)}/${fmt(t.units)}`}</span>
        <span className="ring-arrow" />
      </div>
    </div>
  );
}

export function MarketLabels({ ctx }: PanelProps) {
  const m = useMarket(ctx);
  if (!m.ordersOn) return null;
  return (
    <>
      <BoardLabel ctx={ctx} m={m} />
      <TruckLabel ctx={ctx} m={m} />
    </>
  );
}
