// Spire tab and the progress card near the Great Spire. Presentation only
// (see systems/spire.ts).
import type { CSSProperties } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudSpire, SpireRow, SpireView } from '../systems/spire';
import { fmt } from '../util';

const cssVar = (color: string) => ({ '--spire': color }) as CSSProperties;

function Bars({ rows }: { rows: SpireRow[] }) {
  return (
    <div className="spire-bars">
      {rows.map((r) => {
        const done = r.have >= r.need;
        return (
          <div key={r.item} className={`spire-bar ${done ? 'done' : ''}`} role="progressbar" aria-valuenow={Math.floor((r.have / r.need) * 100)} aria-label={r.name}>
            <img src={iconUrl(r.item, 40)} alt="" />
            <div className="spire-track">
              {/* what is on your back, then what is built in */}
              <div className="spire-carry" style={{ transform: `scaleX(${Math.min(1, (r.have + r.carry) / r.need)})` }} />
              <div className="spire-fill" style={{ transform: `scaleX(${Math.min(1, r.have / r.need)})` }} />
              <span>{done ? '✓' : `${fmt(r.have)} / ${fmt(r.need)}`}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Shown at the bottom while you stand near the tower. */
export function SpireCard({ s }: { s: HudSpire }) {
  return (
    <div className={`spire-card ${s.done ? 'done' : ''}`} style={cssVar(s.color)} key={s.n}>
      <div className="spire-card-head">
        <b>
          {s.icon} {s.name} Stage{s.done && ' complete!'}
        </b>
        <span className="spire-n">{s.n}</span>
      </div>
      <Bars rows={s.rows} />
      {s.next && <p>{s.next}</p>}
    </div>
  );
}

export function SpirePanel({ view }: { view: SpireView; game: Game }) {
  return (
    <>
      <div className="spire-top">
        <span className="spire-big">
          <small>Stages</small>
          <b>{fmt(view.stage)}</b>
        </span>
        <span className="spire-big">
          <small>Sale prices</small>
          <b>+{fmt(view.price)}%</b>
        </span>
        <span className="spire-big">
          <small>Goods built in</small>
          <b>{fmt(view.built)}</b>
        </span>
      </div>
      <p className="hub-hint">Carry goods to the Great Spire in Pine Ridge. Every stage adds +2% to all sale prices, forever: it never resets.</p>
      <div className="spire-stage">
        <div className="spire-stage-head">
          <b>
            {view.icon} Stage {view.n}: {view.name}
          </b>
          <span>{view.pct}%</span>
        </div>
        <Bars rows={view.rows} />
        {!view.open && <p className="spire-closed">🔒 Open Pine Ridge to build on</p>}
      </div>
      <div className="spire-next">
        {view.upcoming.map((u) => (
          <span key={u.n}>
            {u.icon}
            <small>
              {u.n} {u.name}
            </small>
          </span>
        ))}
      </div>
      <p className="spire-chest">
        🧰 Next {view.chest} chest at stage <b>{view.chestAt}</b> (every 5th)
      </p>
      <h4>Blueprints</h4>
      <div className="spire-bps">
        {view.blueprints.map((b) => (
          <div key={b.at} className={`spire-bp ${b.done ? 'done' : b.next ? 'next' : ''}`}>
            <span className="spire-bp-at">{b.done ? '✓' : b.at}</span>
            <span className="spire-bp-ico">{b.icon}</span>
            <span>{b.text[0].toUpperCase() + b.text.slice(1)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
