// A camera peek asked for while you drive never takes the view (Back Stack: the camera
// stays on the player). It waits for the machine to stand still; until then this small
// marker points at the spot from the screen edge. Tapping it looks right away.
import { useCallback } from 'react';
import type { PanelProps } from './panels';

export function PeekMark({ ctx }: PanelProps) {
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind('peek', el, 'edge'), [ctx]);
  if (!ctx.cam.pending.on) return null;
  return (
    <div ref={ref} className="anchor">
      <button className="peek-mark" data-ui aria-label="Look there" onClick={() => ctx.cam.playPending()}>
        <span className="peek-ico">👀</span>
        <span className="peek-arrow" />
      </button>
    </div>
  );
}
