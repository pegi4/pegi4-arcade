import { useEffect, useState, type CSSProperties } from 'react';
import type { PanelProps } from './panels';

export function Banner({ s }: PanelProps) {
  const b = s.banner;
  const [hidden, setHidden] = useState<number>(-1);
  useEffect(() => {
    if (!b) return;
    const t = setTimeout(() => setHidden(b.id), b.kind === 'level' ? 2800 : 2300);
    return () => clearTimeout(t);
  }, [b]);
  if (!b || hidden === b.id) return null;
  return (
    <div key={b.id} className={`banner banner-${b.kind}`}>
      <div className="banner-title">{b.title}</div>
      {b.sub && <div className="banner-sub">{b.sub}</div>}
      {b.grade && <div className={`grade grade-${b.grade}`}>{b.grade}</div>}
    </div>
  );
}

export function Stamp({ s }: PanelProps) {
  const st = s.stamp;
  const [hidden, setHidden] = useState<number>(-1);
  useEffect(() => {
    if (!st) return;
    const t = setTimeout(() => setHidden(st.id), 1400);
    return () => clearTimeout(t);
  }, [st]);
  if (!st || hidden === st.id) return null;
  return (
    <div key={st.id} className={`stamp stamp-${st.kind}`} style={{ '--stamp-len': [...st.text].length } as CSSProperties}>
      {st.text}
    </div>
  );
}
