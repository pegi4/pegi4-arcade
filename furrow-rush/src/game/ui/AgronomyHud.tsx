// Agronomy HUD: a one-line hint chip under the goal card (weeds to spray, rotation
// advice for the crop strip, a machine to buy) and purple weed badges over fields.
import { useCallback, useSyncExternalStore } from 'react';
import type { GameCtx } from '../ctx';
import { agroStore, type WeedBadgeView } from './agronomyStore';
import type { PanelProps } from './panels';

export function AgroHint() {
  const v = useSyncExternalStore(agroStore.subscribe, agroStore.get);
  const h = v.hint;
  if (!h) return null;
  return (
    <div key={h.kind + h.text} className={`agro-hint agro-${h.kind}`}>
      <span className="agro-ico">{h.icon}</span>
      <span className="agro-body">
        <span className="agro-text">{h.text}</span>
        {h.pct >= 0 && (
          <span className="agro-bar">
            <span className="agro-fill" style={{ transform: `scaleX(${Math.max(0.03, Math.min(1, h.pct)).toFixed(3)})` }} />
          </span>
        )}
      </span>
      {h.sub && <span className="agro-sub">{h.sub}</span>}
    </div>
  );
}

function Badge({ b, ctx }: { b: WeedBadgeView; ctx: GameCtx }) {
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind('agro:' + b.id, el, 'inside'), [ctx, b.id]);
  return (
    <div ref={ref} className="anchor">
      <div className={`weed-badge ${b.loss >= 0.15 ? 'bad' : ''}`}>
        <span className="weed-ico">🌿</span>
        <span className="weed-txt">-{Math.max(1, Math.round(b.loss * 100))}%</span>
      </div>
    </div>
  );
}

export function WeedBadges({ ctx }: PanelProps) {
  const v = useSyncExternalStore(agroStore.subscribe, agroStore.get);
  return (
    <>
      {v.badges.map((b) => (
        <Badge key={b.id} b={b} ctx={ctx} />
      ))}
    </>
  );
}
