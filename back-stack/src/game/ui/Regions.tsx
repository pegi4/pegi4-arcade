// Regions tab: renown of every region and what the next milestone brings.
// Presentation only (see systems/renown.ts).
import type { Game } from '../Game';
import type { HudRegion, RenownView } from '../systems/renown';

const num = (n: number) => (n < 100 ? (Math.floor(n * 10 + 1e-6) / 10).toString() : Math.floor(n).toString());

export function RegionsPanel({ view }: { view: RenownView; game: Game }) {
  return (
    <>
      <p className="hub-hint">A sweep is about felling a whole region once. Your fells count in full, your helpers’ a tenth. Every rank raises prices, forever.</p>
      {view.rows.map((r) => (
        <div key={r.id} className={`region ${r.open ? '' : 'locked'} ${r.rank >= 25 ? 'legend' : ''}`}>
          <div className="region-head">
            <span className="region-ico">{r.icon}</span>
            <b>{r.name}</b>
            {!r.open && <small>🔒 locked</small>}
            <span className="region-rank">Rank {r.rank}</span>
          </div>
          <div className="region-bar" role="progressbar" aria-valuenow={Math.floor((r.have / r.need) * 100)} aria-label={`${r.name} rank progress`}>
            <div style={{ transform: `scaleX(${Math.min(1, r.have / r.need)})` }} />
            <span>
              {num(r.have)} / {num(r.need)} sweeps
            </span>
          </div>
          {r.now.length > 0 && <p className="region-now">{r.now.join(' · ')}</p>}
          <p className="region-next">
            <b>Rank {r.nextRank}</b> {r.next}
          </p>
          {r.ancient && <p className={`region-anc ${r.ancient.awake ? 'on' : ''}`}>🌟 {r.ancient.text}</p>}
        </div>
      ))}
      {view.hidden > 0 && (
        <p className="modal-foot">
          {view.hidden} more {view.hidden > 1 ? 'regions' : 'region'} to discover
        </p>
      )}
      <p className="modal-foot">Renown is yours forever: a New Season keeps every rank.</p>
    </>
  );
}

/** Thin line under the goal card. */
export function RegionLine({ r }: { r: HudRegion }) {
  return (
    <div className="region-line" key={`${r.name}${r.rank}`}>
      <div className="region-line-fill" style={{ transform: `scaleX(${r.pct / 100})` }} />
      <span className="region-line-name">
        {r.ancient && '🌟 '}
        {r.name}
      </span>
      <span>
        r{r.rank} <b>{r.pct}%</b>
      </span>
    </div>
  );
}
