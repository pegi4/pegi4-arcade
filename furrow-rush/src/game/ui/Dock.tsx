import { Ico } from './icons';
import type { PanelProps } from './panels';

export function Dock({ s, ctx }: PanelProps) {
  return (
    <div className="dock">
      {s.dock.map((c) => (
        <button key={c.id} data-ui className={`chip-btn ${c.active ? 'active' : ''} ${c.pulse ? 'pulse' : ''}`} onClick={() => ctx.actions.selectVehicle(c.id)}>
          <Ico icon={c.icon} className="chip-ico" />
          <span className="chip-name">{c.name}</span>
          {c.badge && <span className={`badge badge-${c.badgeKind}`}>{c.badge}</span>}
        </button>
      ))}
    </div>
  );
}
