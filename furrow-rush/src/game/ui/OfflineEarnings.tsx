// "While you were away…" card (replaces the plain M1 OfflineCard): every module's
// offline report, a total that counts up, and one big Collect button that rains
// coins into the counter with a jackpot. Collect calls each report's `collect`.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fmt } from '../util';
import type { PanelProps } from './panels';
import './crew.css';

/** Counts up from 0 to `value` over `secs` whenever `value` changes. */
function useCountUp(value: number, secs: number): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, secs]);
  return shown;
}

const RAIN = Array.from({ length: 30 }, (_, i) => {
  const h = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return { left: `${(h(1) * 100).toFixed(1)}%`, delay: `${(h(2) * 0.5).toFixed(2)}s`, dur: `${(0.9 + h(3) * 0.6).toFixed(2)}s`, size: `${Math.round(22 + h(4) * 16)}px` };
});

export function OfflineEarnings({ s, ctx }: PanelProps) {
  const r = s.offline;
  const coins = r ? r.reduce((a, b) => a + b.coins, 0) : 0;
  const shown = useCountUp(coins, 1.3);
  const [raining, setRaining] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!r || !r.length) return null;

  const collect = () => {
    if (raining) return;
    setRaining(true);
    for (const x of r) x.collect?.();
    if (coins > 0) {
      ctx.sfx.jackpot();
      ctx.fx.coins.fromElement('.offl-total', 24, ctx.clock.real);
      ctx.fx.juice.shake(0.3);
      ctx.fx.juice.haptic([40, 30, 80]);
    } else ctx.sfx.pop();
    timer.current = window.setTimeout(() => {
      setRaining(false);
      ctx.actions.dismissOffline();
    }, 1150);
  };

  return (
    <div className="modal-bg offl-bg" data-ui>
      <div className={`card offl-card ${raining ? 'collected' : ''}`}>
        <div className="offl-moon">🌙</div>
        <h2>While you were away…</h2>
        <div className="offl-lines">
          {r.flatMap((x) => x.lines).map((l, i) => (
            <div key={i} className="offl-line" style={{ animationDelay: `${0.15 + i * 0.12}s` }}>
              <span className="offl-ico">{l.icon}</span>
              <span>{l.text}</span>
            </div>
          ))}
        </div>
        {coins > 0 && <div className="offl-total">+${fmt(shown)}</div>}
        <button className="btn primary big offl-collect" onClick={collect} disabled={raining}>
          {coins > 0 ? 'Collect 💰' : 'Nice!'}
        </button>
      </div>
      {raining && coins > 0 && (
        <div className="offl-rain" aria-hidden="true">
          {RAIN.map((c, i) => (
            <span key={i} className="offl-coin" style={{ left: c.left, animationDelay: c.delay, animationDuration: c.dur, fontSize: c.size } as CSSProperties}>
              🪙
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
