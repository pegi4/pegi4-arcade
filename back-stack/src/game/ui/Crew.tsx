// Crew tab: every kind of helper, its job, how it is doing, hiring and resting.
// Presentation only (see systems/crew.ts).
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { CampKind } from '../crew';
import type { CrewView, HudHelper } from '../systems/crew';
import { fmt } from '../util';

const Cost = ({ n }: { n: number }) => (
  <>
    <img src={iconUrl('gold', 32)} alt="gold" />
    {fmt(n)}
  </>
);

function Row({ r, game }: { r: HudHelper; game: Game }) {
  const hire = r.hire;
  return (
    <div className={`helper ${r.n ? '' : 'none'}`}>
      <span className="helper-ico">{r.icon}</span>
      <div className="helper-body">
        <b>
          {r.name}
          <i>
            {r.n}/{r.max}
          </i>
        </b>
        <small>{r.job}</small>
        {r.status && <small className={`helper-status ${r.idle ? 'idle' : ''}`}>{r.status}</small>}
        {r.locked && <small className="helper-lock">🔒 {r.locked}</small>}
      </div>
      <div className="helper-acts">
        {r.n >= r.max ? (
          <span className="helper-max">MAX</span>
        ) : hire && !r.locked ? (
          <button className={`btn small ${hire.afford ? 'gold' : 'poor'}`} disabled={!hire.afford} onClick={() => game.buyFromHub(hire.id)} aria-label={`Hire ${r.name}`}>
            <Cost n={hire.cost} />
          </button>
        ) : !hire && !r.locked ? (
          <span className="helper-max">later</span>
        ) : null}
        {r.on !== null && (
          <button className={`switch ${r.on ? 'on' : ''}`} role="switch" aria-checked={r.on} aria-label={`${r.name} at work`} onClick={() => game.workers.crew.toggle(r.kind as CampKind)}>
            <i />
          </button>
        )}
      </div>
    </div>
  );
}

export function CrewPanel({ view, game }: { view: CrewView; game: Game }) {
  const t = view.training;
  const maxed = t.level >= t.max;
  return (
    <>
      <div className="rel-bar crew-bar">
        <span>
          👷 <b>{view.total}</b> of {view.limit ?? view.max} helpers · {view.working} at work
        </span>
        <span className="crew-gold">
          <Cost n={view.gold} />
        </span>
      </div>
      {view.limit !== null && <p className="hub-hint">Thin Crew vow: {view.limit} helpers at most this season.</p>}
      <button className={`perk ${maxed ? 'maxed' : t.afford ? 'afford' : 'poor'}`} disabled={maxed || !t.afford} onClick={() => game.buyFromHub('crew')}>
        <span className="perk-ico">🎓</span>
        <span className="perk-body">
          <b>
            Crew Training
            <i>
              {t.level}/{t.max}
            </i>
          </b>
          <small>{maxed ? t.desc : `${t.desc} → ${t.next}`}</small>
        </span>
        <span className="perk-cost">{maxed ? 'MAX' : <Cost n={t.cost} />}</span>
      </button>
      <div className="helpers">
        {view.rows.map((r) => (
          <Row key={r.kind} r={r} game={game} />
        ))}
      </div>
      <p className="modal-foot">Switch a kind off to send it to rest. Helpers leave with the season; only goods makers earn while you are away.</p>
    </>
  );
}
