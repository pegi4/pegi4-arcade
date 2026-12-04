import { useEffect, useRef, useState } from 'react';
import { fmt } from '../util';
import type { PanelProps } from './panels';

/** Ease-out roller over 0.8 s toward the target value. */
function useRoller(value: number, secs = 0.8): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const cur = useRef(value);
  useEffect(() => {
    from.current = cur.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      const e = 1 - Math.pow(1 - k, 3);
      cur.current = from.current + (value - from.current) * e;
      setShown(cur.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, secs]);
  return shown;
}

function moneyText(n: number): string {
  n = Math.floor(n);
  return n < 100000 ? n.toLocaleString('en-US') : fmt(n);
}

export function MoneyRoller({ s }: PanelProps) {
  const v = useRoller(s.money);
  const [bump, setBump] = useState(0);
  const last = useRef(s.coinHits);
  useEffect(() => {
    if (s.coinHits !== last.current) {
      last.current = s.coinHits;
      setBump((b) => b + 1);
    }
  }, [s.coinHits]);
  return (
    <div className="money" data-money>
      <span className="coin-ico">$</span>
      <span key={bump} className={`money-val ${bump ? 'bump' : ''}`}>
        {moneyText(v)}
      </span>
    </div>
  );
}

export function LevelPill({ s, ctx }: PanelProps) {
  const span = Math.max(1, s.xpNext - s.xpPrev);
  const frac = Math.max(0, Math.min(1, (s.xp - s.xpPrev) / span));
  return (
    <div className="top-right">
      <div className="level-pill">
        <span className="lv">Lv {s.level}</span>
        <div className="xp-bar">
          <div className="xp-fill" style={{ transform: `scaleX(${frac.toFixed(3)})` }} />
        </div>
      </div>
      <button className="icon-btn" data-ui aria-label="Settings" onClick={() => ctx.actions.toggleSettings(!s.settingsOpen)}>
        ⚙️
      </button>
    </div>
  );
}
