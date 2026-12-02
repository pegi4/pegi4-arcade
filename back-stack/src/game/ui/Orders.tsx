// The goal card and the Orders tab. Presentation only (see systems/orders.ts).
import { useState } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudGoal, OrderView, OrdersView } from '../systems/orders';
import { fmt } from '../util';

/** Story goal or NOW order; with Orders open it opens their tab and carries SOON and BIG as thin bars. */
export function GoalCard({ goal, game }: { goal: HudGoal; game: Game }) {
  const o = goal.orders;
  const body = (
    <>
      <div className="goal-fill" style={{ transform: `scaleX(${goal.need ? Math.min(1, goal.have / goal.need) : 0})` }} />
      <span className="goal-txt">
        {goal.icon} {goal.text}
      </span>
      {(goal.need > 1 || !goal.reward) && (
        <span className="goal-num">
          {fmt(goal.have)}/{fmt(goal.need)}
        </span>
      )}
      {goal.reward > 0 && (
        <span className="goal-rew">
          <img src={iconUrl('gold', 32)} alt="" />
          {fmt(goal.reward)}
        </span>
      )}
      {o && (
        <span className="goal-bars">
          <i className="soon">
            <b style={{ transform: `scaleX(${o.soon})` }} />
          </i>
          <i className={`big ${o.choose ? 'choose' : ''}`}>
            <b style={{ transform: `scaleX(${o.big})` }} />
          </i>
        </span>
      )}
    </>
  );
  if (!o)
    return (
      <div className="goal" key={goal.id}>
        {body}
      </div>
    );
  return (
    <button className="goal live" key={goal.id} data-ui onClick={() => game.orders.openTab()} aria-label={`Orders: ${goal.text}, ${goal.have} of ${goal.need}`}>
      {body}
    </button>
  );
}

const TITLE = { now: 'Now', soon: 'Soon', big: 'Big' } as const;

function wait(secs: number): string {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

function OrderCard({ r, game }: { r: OrderView; game: Game }) {
  // a big one takes sessions: one tap must not throw it away
  const [sure, setSure] = useState(false);
  const ready = r.swapIn <= 0;
  return (
    <div className={`order ${r.h} ${r.blocked ? 'blocked' : ''}`}>
      <div className="order-head">
        <span className="order-tag">{TITLE[r.h]}</span>
        <span className="order-pay">{r.pay}</span>
      </div>
      <div className="order-main">
        <span className="order-ico">{r.icon}</span>
        <span className="order-txt">
          <b>{r.text}</b>
          {(r.blocked || r.note) && <small>{r.blocked ? '🔒 Not possible right now' : r.note}</small>}
        </span>
        {!sure && (
          <button className={`btn small order-swap ${ready ? '' : 'poor'}`} disabled={!ready} onClick={() => (r.h === 'big' ? setSure(true) : game.orders.swap(r.h))}>
            {ready ? 'Swap' : wait(r.swapIn)}
          </button>
        )}
      </div>
      {sure ? (
        <div className="order-sure">
          <span>Give up this order and its progress?</span>
          <button className="btn small" onClick={() => setSure(false)}>
            Keep
          </button>
          <button
            className="btn small danger"
            onClick={() => {
              setSure(false);
              game.orders.swap('big');
            }}
          >
            Give up
          </button>
        </div>
      ) : (
        <div className="order-bar" role="progressbar" aria-valuenow={r.have} aria-valuemax={r.need}>
          <div style={{ transform: `scaleX(${Math.min(1, r.have / r.need)})` }} />
          <span>
            {fmt(r.have)} / {fmt(r.need)}
          </span>
        </div>
      )}
    </div>
  );
}

export function OrdersPanel({ view, game }: { view: OrdersView; game: Game }) {
  return (
    <>
      <p className="hub-hint">Three orders at once, and none of them runs out. A New Season keeps their progress.</p>
      {view.rows.map((r) => (
        <OrderCard key={r.h + r.id} r={r} game={game} />
      ))}
      {view.offers.length > 0 && (
        <div className="order big">
          <div className="order-head">
            <span className="order-tag">Big</span>
            <span className="order-pay">{view.bigPay}</span>
          </div>
          <b className="order-pick">Choose one</b>
          {view.offers.map((o) => (
            <button key={o.id} className="order-offer" onClick={() => game.orders.choose(o.id)}>
              <span className="order-ico">{o.icon}</span>
              <span className="order-txt">
                <b>{o.text}</b>
                {(o.note || o.have > 0) && <small>{o.have > 0 ? `${o.have} of ${o.need} already` : o.note}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
      <p className="modal-foot">Orders finished: {view.done.toLocaleString('en-US')}</p>
    </>
  );
}
