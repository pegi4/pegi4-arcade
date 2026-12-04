import { fmt } from '../util';
import type { PanelProps } from './panels';

/** Shown when M2 systems return offline reports (the M1 return message is a toast). */
export function OfflineCard({ s, ctx }: PanelProps) {
  const r = s.offline;
  if (!r || !r.length) return null;
  const coins = r.reduce((a, b) => a + b.coins, 0);
  return (
    <div className="modal-bg" data-ui>
      <div className="card offline">
        <h2>While you were away…</h2>
        {r.flatMap((x) => x.lines).map((l, i) => (
          <div key={i} className="row">
            <span>{l.icon}</span> {l.text}
          </div>
        ))}
        {coins > 0 && <div className="offline-coins">+${fmt(coins)}</div>}
        <button className="btn primary big" onClick={() => ctx.actions.dismissOffline()}>
          Collect
        </button>
      </div>
    </div>
  );
}
