// The "tap to open" bubble over a place you parked at (see parkPrompt.ts).
import { useCallback, useSyncExternalStore } from 'react';
import type { PanelProps } from './panels';
import { parkPrompt } from './parkPrompt';

export function ParkBubble({ ctx }: PanelProps) {
  const p = useSyncExternalStore(parkPrompt.subscribe, parkPrompt.get);
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind('park', el, 'inside'), [ctx]);
  if (!p) return null;
  return (
    <div ref={ref} className="anchor">
      <button key={p.id} className="park-bubble" data-ui onClick={() => parkPrompt.tap()}>
        <span className="park-ico">{p.icon}</span>
        <span className="park-txt">{p.text}</span>
        <span className="park-tap">Tap to open</span>
      </button>
    </div>
  );
}
