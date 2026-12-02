// The Kingdom hub window: tab bar + one panel per system (see systems/hub.ts).
import { useEffect, type FC } from 'react';
import type { Game } from '../Game';
import type { HudKingdom, KingdomTab, KingdomViews } from '../systems/hub';
import { CrewPanel } from './Crew';
import { OrdersPanel } from './Orders';
import { RecordsPanel } from './Records';
import { RegionsPanel } from './Regions';
import { RelicsPanel } from './Relics';
import { SpirePanel } from './Spire';
import { WarPanel } from './War';

type Panel<K extends KingdomTab> = FC<{ view: KingdomViews[K]; game: Game }>;

const PANELS: { [K in KingdomTab]: Panel<K> } = { relics: RelicsPanel, regions: RegionsPanel, crew: CrewPanel, war: WarPanel, spire: SpirePanel, orders: OrdersPanel, records: RecordsPanel };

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
