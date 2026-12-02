// The trophy room, and trophy rows for other windows.
import type { Game } from '../Game';
import type { HudAchievement, HudTrophies } from '../systems/trophies';
import { fmt } from '../util';

export function TrophyRow({ a }: { a: HudAchievement }) {
  const pay = [a.stars ? `+${a.stars}⭐` : '', a.dust ? `+${fmt(a.dust)}✨` : '', a.chest ? a.chest : '', a.gold ? `+${fmt(a.gold)}` : ''].filter(Boolean);
  return (
    <div className={`ach ${a.done ? 'done' : ''}`}>
      <span className="ach-ico">{a.icon}</span>
      <span className="ach-body">
        <b>{a.name}</b>
        <small>{a.desc}</small>
        {!a.done && (
          <span className="ach-bar">
            <span style={{ transform: `scaleX(${Math.min(1, a.have / a.goal)})` }} />
          </span>
        )}
      </span>
      <span className="ach-rew">{a.done ? '✅' : pay.join(' ')}</span>
    </div>
  );
}

export function Trophies({ t, game }: { t: HudTrophies; game: Game }) {
  const done = t.list.filter((a) => a.done).length;
  const near = new Set(t.near.map((a) => a.id));
  const sorted = t.list.filter((a) => !near.has(a.id)).sort((a, b) => Number(a.done) - Number(b.done) || b.have / b.goal - a.have / a.goal);
  return (
    <div className="modal-bg" data-ui onClick={() => game.trophies.show(false)}>
      <div className="modal trophies" onClick={(e) => e.stopPropagation()}>
        <h3>🏆 Achievements</h3>
        <p className="shop-avail">
          {done} / {t.list.length}
        </p>
        <p className="modal-foot">Yours forever once earned. “In one season” counts start over with each New Season.</p>
        {t.near.length > 0 && (
          <>
            <h4 className="ach-title">Almost there</h4>
            <div className="ach-list near">
              {t.near.map((a) => (
                <TrophyRow key={a.id} a={a} />
              ))}
            </div>
            <h4 className="ach-title">All trophies</h4>
          </>
        )}
        <div className="ach-list">
          {sorted.map((a) => (
            <TrophyRow key={a.id} a={a} />
          ))}
        </div>
        {t.hidden > 0 && <p className="modal-foot">{t.hidden} more to discover</p>}
        <button className="btn" onClick={() => game.trophies.show(false)}>
          Close
        </button>
      </div>
    </div>
  );
}
