// Live crop prices above the dock: price per unit with a ▲/▼ against base, a 🔥
// tag with the countdown on the hot crop, and SHORT! on a crop in shortage.
import { useEffect, useRef, useState } from 'react';
import { mmss } from '../util';
import { useMarket, type PriceView } from './marketStore';
import type { PanelProps } from './panels';

const money = (n: number) => (n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString());

function Pill({ p, hotLeft }: { p: PriceView; hotLeft: number }) {
  // the pill pops when the price direction flips
  const [pop, setPop] = useState(0);
  const last = useRef(p.trend * 10 + (p.hot ? 1 : 0));
  useEffect(() => {
    const key = p.trend * 10 + (p.hot ? 1 : 0);
    if (key !== last.current) {
      last.current = key;
      setPop((n) => n + 1);
    }
  }, [p.trend, p.hot]);
  const dir = p.trend > 0 ? 'up' : p.trend < 0 ? 'down' : 'flat';
  return (
    <div key={pop} className={`mk-price mk-${dir} ${p.hot ? 'mk-hot' : ''} ${p.short ? 'mk-short' : ''} ${pop ? 'pop' : ''}`} title={`${p.name}: $${money(p.price)} per unit (base $${p.base})`}>
      <span className="mk-price-ico">{p.icon}</span>
      <span className="mk-price-val">${money(p.price)}</span>
      <span className="mk-arrow">{p.trend > 0 ? '▲' : p.trend < 0 ? '▼' : '•'}</span>
      {p.hot && <span className="mk-tag hot">🔥{mmss(hotLeft)}</span>}
      {!p.hot && p.short && <span className="mk-tag short">SHORT!</span>}
    </div>
  );
}

export function PriceArrows({ ctx }: PanelProps) {
  const m = useMarket(ctx);
  if (!m.pricesOn || m.open) return null;
  return (
    <div className="mk-prices">
      {m.prices.map((p) => (
        <Pill key={p.id} p={p} hotLeft={m.hotLeft} />
      ))}
    </div>
  );
}
