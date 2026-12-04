import type { PanelProps } from './panels';

/** Compact crop pills under the goal card (off the thumb zone); only when there is a choice. */
export function CropStrip({ s, ctx }: PanelProps) {
  if (!s.crops || s.crops.length < 2) return null;
  return (
    <div className="crop-strip">
      {s.crops.map((c) => (
        <button key={c.id} data-ui className={`crop-card ${c.selected ? 'sel' : ''} ${c.disabled ? 'off' : ''}`} onClick={() => ctx.actions.selectCrop(c.id)} title={`${c.name}: ${c.seed ? `seed $${c.seed}/cell` : 'free seed'}`}>
          <span className="crop-ico">{c.icon}</span>
          <span className="crop-name">{c.name}</span>
          <span className="crop-net">${c.net % 1 ? c.net.toFixed(1) : c.net}</span>
        </button>
      ))}
    </div>
  );
}
