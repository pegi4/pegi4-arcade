import { COMBO } from '../config/economy';
import type { PanelProps } from './panels';

const R = 30;
const C = 2 * Math.PI * R;

export function ComboMeter({ s }: PanelProps) {
  if (s.combo < COMBO.showFrom) return null;
  const next = COMBO.steps[s.comboStep];
  const prevAt = s.comboStep ? COMBO.steps[s.comboStep - 1].at : 0;
  const frac = next ? (s.combo - prevAt) / (next.at - prevAt) : 1;
  const drain = Math.max(0, Math.min(1, s.comboDrain));
  return (
    <div className={`combo combo-${s.comboStep} ${drain < 0.35 ? 'combo-low' : ''}`}>
      <div className="combo-dial">
        {/* the gap timer drains around the number: keep working before it empties */}
        <svg viewBox="0 0 72 72" className="combo-ring">
          <circle cx="36" cy="36" r={R} className="combo-ring-bg" />
          <circle cx="36" cy="36" r={R} className="combo-ring-fg" strokeDasharray={`${(C * drain).toFixed(1)} ${C.toFixed(1)}`} />
        </svg>
        <div key={s.combo} className="combo-num pump">
          {s.combo}
        </div>
      </div>
      <div className="combo-label">{s.comboLabel || 'COMBO'}</div>
      {s.comboMult > 1 && <div className="combo-mult">×{s.comboMult} $</div>}
      <div className="combo-bar">
        <div className="combo-fill" style={{ transform: `scaleX(${Math.min(1, frac).toFixed(3)})` }} />
      </div>
    </div>
  );
}
