import type { CSSProperties } from 'react';
import type { PanelProps } from './panels';

/** A mouse (or trackpad) is the main pointer: the keyboard works too, say so. */
const FINE = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

/** How far (px) the ghost hand drags. */
const DRAG = 46;

/** Ghost thumb: "drag anywhere" toward the goal for the first moments. That is the whole tutorial. */
export function Hints({ s }: PanelProps) {
  if (!s.thumb) return null;
  const style = { '--gx': `${(s.thumbDx * DRAG).toFixed(0)}px`, '--gy': `${(s.thumbDy * DRAG).toFixed(0)}px` } as CSSProperties;
  return (
    <div className={`ghost-thumb ${FINE ? 'ghost-fine' : ''}`} style={style}>
      <div className="ghost-ring" />
      <div className="ghost-hand">👆</div>
      <div className="ghost-text">{FINE ? 'Drag or WASD' : 'Drag anywhere to drive'}</div>
    </div>
  );
}
