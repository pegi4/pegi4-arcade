import { useCallback } from 'react';
import type { GameCtx } from '../ctx';
import type { AnchorMode } from '../fx/anchors';
import { Ico } from './icons';
import type { PadView, RingView } from './hudStore';
import type { PanelProps } from './panels';

const R = 17;
const C = 2 * Math.PI * R;

/** Stable ref so the anchor is bound once, not on every HUD publish. */
function useAnchor(ctx: GameCtx, id: string, mode: AnchorMode) {
  return useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(id, el, mode), [ctx, id, mode]);
}

function Ring({ r, ctx }: { r: RingView; ctx: GameCtx }) {
  // owned fields stay findable: off screen they become small pills on the screen edge;
  // sale signs stay whole on screen; crew-run fields need nothing from the player and hide
  const ref = useAnchor(ctx, 'ring:' + r.id, r.kind === 'sale' ? 'inside' : r.kind === 'crew' ? 'free' : 'edge');
  if (r.kind === 'sale') {
    return (
      <div ref={ref} className="anchor">
        <div className={`sale-sign ${r.pct ? '' : 'sale-locked'}`}>
          <Ico icon={r.icon} className="sale-ico" />
          <span className="sale-txt">{r.text}</span>
        </div>
      </div>
    );
  }
  // the anchor wrapper only moves; the ring inside may pulse/scale without shifting it
  return (
    <div ref={ref} className="anchor" data-field={r.id}>
      <div className={`ring ring-${r.kind}`}>
        <svg viewBox="0 0 40 40" className="ring-svg">
          <circle cx="20" cy="20" r={R} className="ring-bg" />
          <circle cx="20" cy="20" r={R} className="ring-fg" strokeDasharray={`${(C * Math.min(1, r.pct)).toFixed(1)} ${C.toFixed(1)}`} />
        </svg>
        <Ico icon={r.icon} className="ring-ico" />
        <span className="ring-txt">{r.text}</span>
        <span className="ring-arrow" />
      </div>
    </div>
  );
}

export function FieldRings({ s, ctx }: PanelProps) {
  return (
    <>
      {s.rings.map((r) => (
        <Ring key={r.id} r={r} ctx={ctx} />
      ))}
    </>
  );
}

function PadLabel({ p, ctx }: { p: PadView; ctx: GameCtx }) {
  const ref = useAnchor(ctx, 'pad:' + p.id, 'free');
  return (
    <div ref={ref} className="anchor">
      <div className={`pad-label pad-${p.state} pad-${p.size} ${p.near ? 'near' : ''} ${p.fade ? 'fade' : ''}`}>
        <Ico icon={p.icon} className="pad-ico" />
        {p.size === 'card' && <span className="pad-title">{p.title}</span>}
        <span className="pad-price">{p.price}</span>
      </div>
    </div>
  );
}

export function PadLabels({ s, ctx }: PanelProps) {
  return (
    <>
      {s.pads.map((p) => (
        <PadLabel key={p.id} p={p} ctx={ctx} />
      ))}
    </>
  );
}
