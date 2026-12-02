// Records tab: trophies almost earned, personal bests and all-time totals.
import type { Game } from '../Game';
import type { HubRow, KingdomViews } from '../systems/hub';
import { TrophyRow } from './Trophies';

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

export function RecordsPanel({ view, game }: { view: KingdomViews['records']; game: Game }) {
  return (
    <>
      {view.near.length > 0 && (
        <>
          <h4>Almost there</h4>
          <div className="ach-list near">
            {view.near.map((a) => (
              <TrophyRow key={a.id} a={a} />
            ))}
          </div>
        </>
      )}
      <button
        className="btn small"
        onClick={() => {
          game.hub.close();
          game.trophies.show(true);
        }}
      >
        🏆 All trophies ({view.trophies.done} / {view.trophies.known})
      </button>
      {game.online.enabled && (
        <button
          className="btn small"
          onClick={() => {
            game.hub.close();
            game.online.open('board');
          }}
        >
          🏅 Leaderboard
        </button>
      )}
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
}
