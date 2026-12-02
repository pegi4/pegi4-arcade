// New Season window: what it pays, the Elder's tier, vows for the next season.
// Presentation only (see systems/season.ts).
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudPrestige } from '../systems/season';
import { fmt } from '../util';

const x = (n: number) => `x${n.toFixed(2)}`;

function Elder({ e, game }: { e: NonNullable<HudPrestige['elder']>; game: Game }) {
  return (
    <div className="siege-card ns-elder">
      <div className="siege-rank">
        <button className="btn" aria-label="Lower Elder tier" disabled={e.tier <= 0} onClick={() => game.season.setTier(e.tier - 1)}>
          −
        </button>
        <span>
          <small>🌋 Elder tier</small>
          <b>{e.tier}</b>
        </span>
        <button className="btn" aria-label="Higher Elder tier" disabled={e.tier >= e.max} onClick={() => game.season.setTier(e.tier + 1)}>
          +
        </button>
      </div>
      <p>
        {e.hp} HP, {e.secs} s{e.traits.map((t) => `, ${t.icon} ${t.label}`)}
      </p>
      <p>
        Slay it: <b>+{fmt(e.bonus)}</b> <img src={iconUrl('star', 32)} alt="stars" /> (+{e.pct}%), {e.chests}
        {e.first && ', +1% damage for good'}
      </p>
    </div>
  );
}

function Vows({ n, game }: { n: NonNullable<HudPrestige['next']>; game: Game }) {
  return (
    <div className="ns-vows">
      <div className="ns-vows-head">
        <b>Vows for the next season</b>
        <span className={n.points ? 'on' : ''}>
          {n.points} {n.points === 1 ? 'point' : 'points'}: stars {x(n.mul)}
        </span>
      </div>
      <div className="ns-grid">
        {n.vows.map((v) => (
          <button key={v.id} className={`ns-vow ${v.on ? 'on' : ''}`} aria-pressed={v.on} onClick={() => game.season.toggleVow(v.id)}>
            <span>{v.icon}</span>
            <span className="ns-vow-txt">
              <b>{v.label}</b>
              <small>{v.desc}</small>
            </span>
            <i>{v.points}</i>
          </button>
        ))}
      </div>
      <small className="ns-note">Locked in until the season ends. Wave 20 and a slain Elder make a vow record (best {n.best}): 1 Wooden chest per new point.</small>
    </div>
  );
}

export function NewSeason({ p, game }: { p: HudPrestige; game: Game }) {
  return (
    <div className="modal-bg" data-ui onClick={() => game.dismissPrestige()}>
      <div className={`modal prestige ${p.next ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <img className="prestige-star" src={iconUrl('star', 128)} alt="" />
        <div className="ns-body">
          <h3>New Season</h3>
          <p className="prestige-gain">
            +{fmt(p.gain)} <img src={iconUrl('star', 40)} alt="" /> → {fmt(p.total)} stars
          </p>
          <p className="prestige-txt">
            You earned <b>{fmt(p.earned)}</b> gold this season{p.away > 0 && ` (${fmt(p.away)} of it while away, which counts half)`}. Your camp, upgrades and buildings reset, but stars are forever.
          </p>
          {p.vows && (
            <p className="ns-line">
              {p.vows.icons} Vows kept: stars {x(p.vows.mul)}
            </p>
          )}
          {p.next ? (
            <p className="ns-line">
              Star bonus <b>+{fmt(p.starPct)}%</b> → <b>+{fmt(p.nextPct)}%</b> gold{p.capped && ' (each further star counts a little less)'}
            </p>
          ) : (
            <ul className="prestige-perks">
              <li className="perk-head">Every star gives you</li>
              <li>+25% gold from every sale</li>
              <li>+4% move speed (up to +40%)</li>
              <li>+60 starting gold</li>
            </ul>
          )}
          {p.elder ? <Elder e={p.elder} game={game} /> : <p className="modal-foot">🌋 Starting a season unleashes the ELDER DRAGON on your town. Slay it for bonus stars!</p>}
          {p.next && <Vows n={p.next} game={game} />}
        </div>
        <button className="btn primary" onClick={() => game.prestige()}>
          Start New Season
        </button>
        <button className="btn" onClick={() => game.dismissPrestige()}>
          Not yet
        </button>
      </div>
    </div>
  );
}
