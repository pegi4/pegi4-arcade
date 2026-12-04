import { useEffect, useRef, useState } from 'react';
import type { PanelProps } from './panels';

/** Count-up in steps of ceil(delta / 6). */
function useStepCount(value: number): number {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    let raf = 0;
    const step = () => {
      const d = value - cur.current;
      if (Math.abs(d) < 0.5) {
        cur.current = value;
        setShown(value);
        return;
      }
      cur.current += Math.sign(d) * Math.ceil(Math.abs(d) / 6);
      setShown(cur.current);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

export function TankCapsule({ s }: PanelProps) {
  const units = useStepCount(Math.floor(s.tankUnits));
  const fill = Math.max(0, Math.min(1, s.tankUnits / s.tankCap));
  const [gain, setGain] = useState(0);
  const last = useRef(s.tankUnits);
  useEffect(() => {
    if (s.tankUnits > last.current + 0.5) setGain((g) => g + 1);
    last.current = s.tankUnits;
  }, [s.tankUnits]);
  const show = s.active === 'combine' || s.tankUnits > 0;
  if (!show) return null;
  const tone = fill >= 0.999 ? 'full' : fill >= 0.85 ? 'amber' : 'ok';
  return (
    <div className={`tank tank-${tone}`}>
      <div className="tank-ico">{s.tankCrop}</div>
      <div className="tank-tube">
        <div key={gain} className={`tank-fill ${gain ? 'squash' : ''}`} style={{ transform: `scaleY(${Math.min(1, fill * (gain ? 1 : 1)).toFixed(3)})` }}>
          <div className="tank-wave" />
        </div>
        {tone === 'full' && <div className="tank-full-tag">FULL</div>}
      </div>
      <div className="tank-num">
        {units}
        <small>/{Math.round(s.tankCap)}</small>
      </div>
    </div>
  );
}
