// War tab (sieges and the War Forge), the siege bar and its result card.
// Presentation only: every result is already in the save.
import type { Game } from '../Game';
import type { HudSiege, HudSiegeEnd, WarView } from '../systems/siege';
import { fmt } from '../util';

const Mark = () => <span aria-label="marks">🏅</span>;

export function WarPanel({ view, game }: { view: WarView; game: Game }) {
  const r = view.reward;
  return (
    <>
      <div className="rel-bar">
        <span className="rel-dust">
          <Mark /> {fmt(view.marks)} marks
        </span>
        <span className="war-best">{view.best ? `Best rank ${view.best}` : 'No siege broken yet'}</span>
      </div>
      {view.active ? (
        <div className="siege-card on">
          <b>Siege rank {view.active.rank}</b>
          <p>{view.active.wave > view.active.waves ? 'The Warlord is here' : `Wave ${view.active.wave} of ${view.active.waves}`}</p>
          <button className="btn danger" onClick={() => game.siege.retreat()}>
            Retreat
          </button>
        </div>
      ) : (
        <div className="siege-card">
          <div className="siege-rank">
            <button className="btn" aria-label="Lower rank" disabled={view.rank <= 1} onClick={() => game.siege.select(view.rank - 1)}>
              −
            </button>
            <span>
              <small>Siege rank</small>
              <b>{view.rank}</b>
            </span>
            <button className="btn" aria-label="Higher rank" disabled={view.rank >= view.max} onClick={() => game.siege.select(view.rank + 1)}>
              +
            </button>
          </div>
          <p>
            Five waves and a Warlord. Wave-30 enemies with <b>{view.hp}</b> HP and <b>{view.dmg}</b> damage
            {view.elites > 0 && (
              <>
                , <b>{view.elites}</b> {view.elites > 1 ? 'elites' : 'elite'} per wave
              </>
            )}
            .
          </p>
          <div className={`siege-pay ${r.first ? 'first' : ''}`}>
            {r.first && <small>First clear</small>}
            <span>
              <Mark /> {fmt(r.marks)}
            </span>
            <span>✨ {fmt(r.dust)}</span>
            <span>
              {r.icon} {r.name}
            </span>
          </div>
          <button className={`btn big ${view.blocked ? 'poor' : 'primary'}`} disabled={!!view.blocked} onClick={() => game.siege.start(view.rank)}>
            📯 Blow the horn
          </button>
          <p className="hub-hint">{view.blocked ?? 'Three knockouts or 8 minutes end it. Nothing is stolen and losing is free.'}</p>
        </div>
      )}
      <h4>War Forge</h4>
      <div className="perks">
        {view.forge.map((f) => {
          const maxed = f.cost === null;
          const afford = f.cost !== null && view.marks >= f.cost;
          return (
            <button key={f.id} className={`perk ${maxed ? 'maxed' : afford ? 'afford' : 'poor'}`} disabled={!afford} onClick={() => game.war.buy(f.id)}>
              <span className="perk-ico">{f.icon}</span>
              <span className="perk-body">
                <b>
                  {f.label}
                  <i>
                    {f.level}/{f.max}
                  </i>
                </b>
                <small>{f.desc}</small>
              </span>
              <span className="perk-cost">
                {f.cost === null ? (
                  'MAX'
                ) : (
                  <>
                    <Mark /> {fmt(f.cost)}
                  </>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <p className="modal-foot">Marks and the War Forge are yours forever. Marks only come from sieges.</p>
    </>
  );
}

/** Under the top bar while a siege is on. */
export function SiegeBar({ s }: { s: HudSiege }) {
  const boss = s.boss;
  return (
    <div className="dragon-bar siege-bar">
      <span className="siege-line">
        <b>{boss ? '👹 WARLORD' : s.next ? (s.wave > s.waves ? 'Warlord next' : `Wave ${s.wave} of ${s.waves} next`) : `Wave ${s.wave} of ${s.waves}`}</b>
        <span aria-label={`${s.lives} lives`}>{'❤️'.repeat(Math.max(0, s.lives))}</span>
        <span className="siege-time">
          {Math.floor(s.secs / 60)}:{String(s.secs % 60).padStart(2, '0')}
        </span>
      </span>
      {boss && (
        <div className="dragon-track">
          <div className="dragon-fill" style={{ transform: `scaleX(${Math.max(0, boss.hp / boss.max)})` }} />
        </div>
      )}
    </div>
  );
}

export function SiegeEnd({ e, game }: { e: HudSiegeEnd; game: Game }) {
  return (
    <div className="modal-bg" data-ui onClick={() => game.siege.closeEnd(false)}>
      <div className="modal siege-end" onClick={(ev) => ev.stopPropagation()}>
        <div className="siege-crest">{e.won ? '🏆' : '🏳️'}</div>
        <h3>{e.won ? `Siege rank ${e.rank} broken!` : 'Siege over'}</h3>
        {!e.won && <p className="prestige-txt">{e.why}. Your camp kept everything.</p>}
        {e.first && <p className="siege-first">First clear: triple marks</p>}
        <div className="siege-pay">
          <span>
            <Mark /> {fmt(e.marks)}
          </span>
          {e.dust > 0 && <span>✨ {fmt(e.dust)}</span>}
          {e.chests && (
            <span>
              {e.chests.icon} {e.chests.n > 1 ? `${e.chests.n} ` : ''}
              {e.chests.name}
            </span>
          )}
        </div>
        <button className="btn primary big" onClick={() => game.siege.closeEnd(true)}>
          {e.won ? 'War Forge & next rank' : 'War Forge'}
        </button>
        <button className="btn" onClick={() => game.siege.closeEnd(false)}>
          Close
        </button>
      </div>
    </div>
  );
}
