import type { CSSProperties } from 'react';
import type { PanelProps } from './panels';

/** A mouse (or trackpad) is the main pointer: the keyboard works too, say so. */
const FINE = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

/** How far (px) the ghost hand drags. */
const DRAG = 46;

/** Ghost thumb: "drag anywhere" toward the goal for the first moments, then a one-time U-turn flick. */
export function Hints({ s }: PanelProps) {
  if (s.hint === 'uturn') {
    return (
      <div className="ghost-thumb ghost-flick">
        <div className="ghost-ring" />
        <div className="ghost-hand">👆</div>
        <div className="ghost-text">At the edge, swipe back ↩</div>
      </div>
    );
  }
  if (!s.thumb) return null;
  const style = { '--gx': `${(s.thumbDx * DRAG).toFixed(0)}px`, '--gy': `${(s.thumbDy * DRAG).toFixed(0)}px` } as CSSProperties;
  return (
    <div className={`ghost-thumb ${FINE ? 'ghost-fine' : ''}`} style={style}>
      <div className="ghost-ring" />
      <div className="ghost-hand">👆</div>
      <div className="ghost-text">{FINE ? 'Drag or WASD / ←↑→↓' : 'Drag anywhere to drive'}</div>
    </div>
  );
}
