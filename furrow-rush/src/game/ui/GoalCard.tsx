import { fmt } from '../util';
import { Ico } from './icons';
import type { PanelProps } from './panels';

export function GoalCard({ s }: PanelProps) {
  const g = s.goal;
  if (!g) return null;
  const done = g.progress >= 1;
  return (
    <div key={g.index + g.text} data-goal className={`goal-card ${done ? 'done' : ''}`}>
      <Ico icon={done ? '✅' : g.icon} className="goal-ico" />
      <div className="goal-body">
        <div className="goal-text">{g.text}</div>
        <div className="goal-bar">
          <div className="goal-fill" style={{ transform: `scaleX(${Math.max(0.02, g.progress).toFixed(3)})` }} />
          {g.count && <span className="goal-count">{g.count}</span>}
        </div>
      </div>
      <div className="goal-reward">+${fmt(g.reward)}</div>
    </div>
  );
}
