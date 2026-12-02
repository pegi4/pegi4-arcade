// The Kingdom hub window: tab bar + one panel per system (see systems/hub.ts).
import { useEffect, type FC } from 'react';
import type { Game } from '../Game';
import type { HubRow, HudKingdom, KingdomTab, KingdomViews } from '../systems/hub';
import { fmt } from '../util';

type Panel<K extends KingdomTab> = FC<{ view: KingdomViews[K]; game: Game }>;

const Relics: Panel<'relics'> = ({ view }) => (
  <>
    <p className="hub-lead">{view.total ? `${view.total} unopened chest${view.total > 1 ? 's' : ''}` : 'No unopened chests'}</p>
    <div className="chest-row">
      {view.chests.map((c) => (
        <div key={c.name} className={`chest ${c.n ? '' : 'none'}`} style={{ ['--chest' as string]: c.color }}>
          <span className="chest-ico">{c.icon}</span>
          <b>{c.n}</b>
          <small>{c.name}</small>
        </div>
      ))}
    </div>
    {view.dust > 0 && <p className="hub-lead">✨ {fmt(view.dust)} dust</p>}
    <p className="modal-foot">Chests are yours forever, through every New Season.</p>
  </>
);

const Rows = ({ rows }: { rows: HubRow[] }) => (
  <div className="hub-rows">
    {rows.map((r) => (
      <div key={r.label} className="hub-row">
        <span>{r.icon}</span>
        <span className="hub-row-label">{r.label}</span>
        <b>{r.value}</b>
      </div>
    ))}
  </div>
);

const Records: Panel<'records'> = ({ view }) => (
  <>
    {view.records.length > 0 && (
      <>
        <h4>Personal bests</h4>
        <Rows rows={view.records} />
      </>
    )}
    <h4>All time</h4>
    <Rows rows={view.life} />
  </>
);

const PANELS: { [K in KingdomTab]: Panel<K> } = { relics: Relics, records: Records };

export function Kingdom({ k, game }: { k: HudKingdom; game: Game }) {
  // the game is paused behind the window, so it refreshes itself
  useEffect(() => {
    const t = setInterval(() => game.hub.refresh(), 1000);
    return () => clearInterval(t);
  }, [game]);
  const view = k.views[k.tab];
  const P = PANELS[k.tab] as FC<{ view: unknown; game: Game }>;
  return (
    <div className="modal-bg" data-ui onClick={() => game.hub.close()}>
      <div className="modal kingdom" onClick={(e) => e.stopPropagation()}>
        <h3>🏰 Kingdom</h3>
        {k.tabs.length > 1 && (
          <div className="hub-tabs" role="tablist">
            {k.tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={t.id === k.tab} className={`hub-tab ${t.id === k.tab ? 'on' : ''}`} onClick={() => game.hub.open(t.id)}>
                <span>{t.icon}</span>
                {t.label}
                {t.badge > 0 && <small>{t.badge > 99 ? '99+' : t.badge}</small>}
              </button>
            ))}
          </div>
        )}
        <div className="hub-body" key={k.tab}>
          {view && <P view={view} game={game} />}
        </div>
        <button className="btn" onClick={() => game.hub.close()}>
          Close
        </button>
      </div>
    </div>
  );
}
