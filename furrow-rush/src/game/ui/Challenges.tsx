// Late-game chase HUD: the par chip under the goal card (a timer racing par on the
// field you are in), the S-grade bounty tag over its field, and the Harvest
// Festival confirm card. All read challengeStore (10 Hz).
import { useCallback, type CSSProperties } from 'react';
import { FESTIVAL } from '../config/challenges';
import { fmt } from '../util';
import { challengeStore, useChallenge } from './challengeStore';
import type { PanelProps } from './panels';
import './challenges.css';

export function ParChip() {
  const c = useChallenge().chip;
  if (!c) return null;
  return (
    <div className={`chal-chip ${c.state}`} style={{ '--par': c.frac } as CSSProperties}>
      <span className="chal-ico">{c.icon}</span>
      {c.state === 'invite' ? (
        <span className="chal-txt">
          🏁 Par <b>{c.par}</b>
        </span>
      ) : (
        <span className="chal-txt">
          <b className="chal-time">{c.time}</b> / {c.par}
        </span>
      )}
      <span className="chal-prize">{c.prize}</span>
      {c.bounty && <span className="chal-bounty">{c.bounty}</span>}
      {!c.bounty && c.record && <span className="chal-rec">{c.record}</span>}
      {c.state !== 'invite' && <span className="chal-bar" />}
    </div>
  );
}

export function BountyTag({ ctx }: PanelProps) {
  const b = useChallenge().bounty;
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind('chal:bounty', el, 'free'), [ctx]);
  if (!b) return null;
  return (
    <div ref={ref} className="anchor">
      <div className="chal-tag">{b.text}</div>
    </div>
  );
}

export function FestivalCard() {
  const f = useChallenge().festival;
  if (!f) return null;
  const pct = Math.round(FESTIVAL.bonus * 100 * f.next);
  return (
    <div className="modal-bg fest-bg" data-ui>
      <div className="card fest-card">
        <div className="fest-top">🎪</div>
        <h2>Host Harvest Festival {f.next}?</h2>
        <ul className="fest-list">
          <li>
            <span>🌾</span>Every crop sells <b>+{pct}%</b> for good
          </li>
          <li>
            <span>🔄</span>The farm starts over: fields, machines, money and levels
          </li>
          <li>
            <span>🏆</span>Trophies, the Almanac and settings carry over
          </li>
          <li>
            <span>💰</span>Seed money ${fmt(FESTIVAL.startMoney * f.next)}
          </li>
        </ul>
        <div className="fest-btns">
          <button className="btn" onClick={() => challengeStore.actions.cancel()}>
            Not yet (refund ${fmt(f.cost)})
          </button>
          <button className="btn primary big" onClick={() => challengeStore.actions.hold()}>
            Start the festival! 🎉
          </button>
        </div>
      </div>
    </div>
  );
}
