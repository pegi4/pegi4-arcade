// New Season window: what it pays, the Ascension Trials, the Elder Dragon, vows
// for the next season; and the card beside the Grand Offering. Presentation
// only (see systems/season.ts and systems/ascension.ts).
import { useState } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudOffer, HudOffering, HudTrial, HudTrials } from '../systems/ascension';
import type { HudPrestige } from '../systems/season';
import { clock } from '../trials';
import { fmt } from '../util';

const x = (n: number) => `x${n.toFixed(2)}`;

function Trial({ icon, title, t, note }: { icon: string; title: string; t: HudTrial; note?: string }) {
  return (
    <div className={`tr-row ${t.done ? 'done' : ''}`}>
      <span className="tr-icon">{icon}</span>
      <div className="tr-main">
        <div className="tr-head">
          <b>{title}</b>
          <span>
            {fmt(Math.min(t.have, t.need))} / {fmt(t.need)}
          </span>
        </div>
        <div className="tr-track" role="progressbar" aria-label={title} aria-valuenow={Math.floor(Math.min(1, t.have / t.need) * 100)}>
          <div style={{ transform: `scaleX(${Math.min(1, t.have / t.need)})` }} />
        </div>
        {note && !t.done && <small>{note}</small>}
      </div>
      <i className="tr-check">{t.done ? '✓' : ''}</i>
    </div>
  );
}

/** `pick`: a button that shows where to get it; without it, what is left. */
function Good({ r, on, pick }: { r: HudOffer; on?: boolean; pick?: () => void }) {
  const done = r.have >= r.need;
  const body = (
    <>
      <img src={iconUrl(r.t, 48)} alt={r.name} draggable={false} />
      <span>{done ? '✓' : !pick ? fmt(r.need - r.have) : r.locked ? `🔒 ${fmt(r.need)}` : `${fmt(r.have)}/${fmt(r.need)}`}</span>
      <div className="of-carry" style={{ transform: `scaleX(${Math.min(1, (r.have + r.carry) / r.need)})` }} />
      <div className="of-fill" style={{ transform: `scaleX(${Math.min(1, r.have / r.need)})` }} />
    </>
  );
  const cls = `of-good ${done ? 'done' : ''} ${r.locked && !done ? 'locked' : ''} ${on ? 'on' : ''}`;
  return pick ? (
    <button className={cls} onClick={pick} aria-pressed={on} aria-label={`${r.name}: ${r.have} of ${r.need}`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Offering({ t }: { t: HudTrials }) {
  const [sel, setSel] = useState<string | null>(null);
  const row = t.rows.find((r) => r.t === sel) ?? t.rows.find((r) => r.have < r.need);
  const all = t.goods >= t.rows.length;
  return (
    <div className={`tr-row offering ${all ? 'done' : ''}`}>
      <span className="tr-icon">🏺</span>
      <div className="tr-main">
        <div className="tr-head">
          <b>Grand Offering</b>
          <span>
            {t.goods} / {t.rows.length} goods
          </span>
        </div>
        <i className="tr-check">{all ? '✓' : ''}</i>
        {!all && (
          <>
            <div className="of-grid">
              {t.rows.map((r) => (
                <Good key={r.t} r={r} on={r === row} pick={() => setSel(r.t)} />
              ))}
            </div>
            {row && (
              <p className="of-tip">
                <b>{row.name}</b>{' '}
                {row.have >= row.need ? 'complete!' : `${fmt(row.have)} / ${fmt(row.need)}${row.carry ? ` (${fmt(row.carry)} on your back)` : ''}. ${row.locked ? `${row.locked}: ${row.from.charAt(0).toLowerCase()}${row.from.slice(1)}` : row.from}.`}
              </p>
            )}
            <small>Carry goods to the pad in front of the Golden Statue, over as many trips as you like.</small>
          </>
        )}
      </div>
    </div>
  );
}

function Elder({ p, game }: { p: HudPrestige; game: Game }) {
  const { elder: e, trials: t } = p;
  return (
    <div className={`siege-card ns-elder ${t.ready ? 'ready' : ''}`}>
      <div className="ns-elder-head">
        <b>🐉 Defeat the Elder Dragon</b>
        {t.losses > 0 && (
          <span className="ns-hp">
            {t.losses} {t.losses > 1 ? 'tries' : 'try'} lost: {e.tier > e.min ? `tier ${e.min} has ` : ''}HP {t.hp}%
          </span>
        )}
      </div>
      {e.known && e.max > e.min ? (
        <div className="siege-rank">
          <button className="btn" aria-label="Lower Elder tier" disabled={e.tier <= e.min} onClick={() => game.season.setTier(e.tier - 1)}>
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
      ) : (
        e.known && <p>🌋 Elder tier {e.tier}</p>
      )}
      <p>
        {e.known ? `${e.hp} HP, ` : ''}
        {e.secs} s to slay it{e.traits.map((tr) => `, ${tr.icon} ${tr.label}`)}
      </p>
      <p>
        Victory: <b>+{fmt(e.bonus)}</b> <img src={iconUrl('star', 32)} alt="stars" /> (+{e.pct}%), {e.chests}
        {e.known && e.first && ', +1% damage for good'}
      </p>
      <small>Defeat costs nothing: the season goes on and the Elder comes back after 5 minutes of play{e.tier > e.min ? ` (only tier ${e.min} gets weaker)` : ', 8% weaker'}.</small>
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
      <small className="ns-note">Locked in until that season ends; only the gold trial gets easier. Ascending at wave 20 or later with more points than ever (best {n.best}) pays 1 Wooden chest per new point.</small>
    </div>
  );
}

/** Why the button can't be pressed. */
function waiting(p: HudPrestige): string {
  const t = p.trials;
  if (!t.ready) return `Trials ${t.done}/3`;
  if (t.cool > 0) return `The Elder rests: ${clock(t.cool)}`;
  return t.blocked ?? 'Stand on the star pad in Pine Ridge';
}

export function NewSeason({ p, game }: { p: HudPrestige; game: Game }) {
  const t = p.trials;
  const go = !t.blocked && !p.far;
  return (
    <div className="modal-bg" data-ui onClick={() => game.dismissPrestige()}>
      <div className="modal prestige wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New Season">
        <img className="prestige-star" src={iconUrl('star', 128)} alt="" />
        <h3>New Season</h3>
        <p className="prestige-gain">
          +{fmt(p.gain)} <img src={iconUrl('star', 40)} alt="" /> → {fmt(p.total)} stars
        </p>
        <div className="ns-body">
          <div className="ns-trials">
            <div className="ns-vows-head">
              <b>Ascension Trials</b>
              <span className={t.ready ? 'on' : ''}>{t.ready ? 'All done!' : `${t.done} of 3 done`}</span>
            </div>
            <Trial icon="💰" title="Earn gold this season" t={t.gold} note={t.gold.away > 0 ? 'Gold earned while away fills a quarter of it at most.' : undefined} />
            <Trial icon="⚔️" title="Survive waves" t={t.wave} note="Tap the wave pill to CALL waves early." />
            <Offering t={t} />
          </div>
          <Elder p={p} game={game} />
          <p className="prestige-txt">
            You earned <b>{fmt(p.earned)}</b> gold{p.away > 0 && ` (${fmt(p.away)} of it while away, which counts half for stars)`}. Your camp, upgrades and buildings reset, but stars are forever.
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
          {p.next && <Vows n={p.next} game={game} />}
        </div>
        <div className="ns-foot">
          <button className={`btn primary ${go ? 'fight' : ''}`} disabled={!go} onClick={() => game.prestige()}>
            {go ? '🌋 Challenge the Elder Dragon' : waiting(p)}
          </button>
          <button className="btn" onClick={() => game.dismissPrestige()}>
            {go ? 'Not yet' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shown at the bottom while you stand by the Grand Offering. */
export function OfferingCard({ o }: { o: HudOffering }) {
  return (
    <div className="spire-card offer-card">
      <div className="spire-card-head">
        <b>🏺 Grand Offering</b>
        <span className="spire-n">
          {o.goods}/{o.rows.length}
        </span>
      </div>
      <div className="of-grid">
        {o.rows.map((r) => (
          <Good key={r.t} r={r} />
        ))}
      </div>
    </div>
  );
}
