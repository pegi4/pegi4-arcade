// Bales HUD: the stack gauge (right edge), the "skip straw" chip (above the dock)
// and the world tags (Bale Barn sign, sell ring, fields with straw or bales).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { BALER_PAL } from '../vehicles/meshes/baler';
import { baleStore, type BaleTag } from './baleStore';
import type { PanelProps } from './panels';
import './bales.css';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

function BaleIcon() {
  return (
    <svg viewBox="0 0 48 40" className="ico-svg" aria-hidden="true">
      <rect x="6" y="9" width="30" height="24" rx="11" fill="#f0d27a" />
      <rect x="13" y="9" width="3" height="24" fill="#fff3d6" />
      <rect x="26" y="9" width="3" height="24" fill="#fff3d6" />
      <ellipse cx="36" cy="21" rx="7" ry="12" fill="#e9c15c" />
      <ellipse cx="36" cy="21" rx="3.6" ry="6.4" fill="#d9a940" />
      <path d="M33 16 q4 5 0 10" stroke="#c48f2c" strokeWidth="1.6" fill="none" />
    </svg>
  );
}

function useBales() {
  return useSyncExternalStore(baleStore.subscribe, baleStore.getState);
}

/** The stack as a column of bale pips (cap/4 rows of 4), wobbling with the real stack. */
export function BaleGauge() {
  const b = useBales();
  const [pop, setPop] = useState(0);
  const last = useRef(b.made);
  useEffect(() => {
    if (b.made > last.current) setPop((p) => p + 1);
    last.current = b.made;
  }, [b.made]);
  const [gain, setGain] = useState(0);
  const lastStack = useRef(b.stack);
  useEffect(() => {
    if (b.stack > lastStack.current) setGain((g) => g + 1);
    lastStack.current = b.stack;
  }, [b.stack]);
  if (!b.gauge) return null;
  const rows = Math.ceil(b.cap / 4);
  const full = b.stack >= b.cap;
  const tilt = (b.wobble * 9).toFixed(1);
  const C = 2 * Math.PI * 15;
  return (
    <div className={`bales ${b.warn ? 'bales-warn' : ''} ${full ? 'bales-full' : ''} ${b.selling ? 'bales-selling' : ''}`}>
      <div key={pop} className={`bales-ico ${pop ? 'bales-pop' : ''}`}>
        {b.baler && (
          <svg viewBox="0 0 40 40" className="bales-ring">
            <circle cx="20" cy="20" r="15" className="bales-ring-bg" />
            <circle cx="20" cy="20" r="15" className="bales-ring-fg" strokeDasharray={`${(C * b.chamber).toFixed(1)} ${C.toFixed(1)}`} />
          </svg>
        )}
        <BaleIcon />
      </div>
      <div className="bales-col" style={{ '--tilt': `${tilt}deg` } as CSSProperties}>
        {Array.from({ length: rows }, (_, r) => {
          const row = rows - 1 - r;
          return (
            <div key={row} className="bales-row">
              {[0, 1, 2, 3].map((j) => {
                const i = row * 4 + j;
                if (i >= b.cap) return <span key={j} className="bales-pip none" />;
                const on = i < b.stack;
                return <span key={j} className={`bales-pip ${on ? 'on' : ''} ${on && i === b.stack - 1 ? `top g${gain % 2}` : ''}`} />;
              })}
            </div>
          );
        })}
      </div>
      <div className="bales-num">
        {b.stack}
        <small>/{b.cap}</small>
      </div>
      {b.warn && <div className="bales-tag bales-tag-warn">STEADY!</div>}
      {!b.warn && full && <div className="bales-tag">FULL</div>}
    </div>
  );
}

/** "Skip straw" chip: the one tap target the bales module adds. */
export function BaleSkip() {
  const b = useBales();
  if (!b.skip) return null;
  return (
    <button data-ui className="bales-skip" onClick={() => baleStore.onSkip()}>
      {b.skip}
    </button>
  );
}

function Tag({ id, ctx, children }: { id: string; ctx: PanelProps['ctx']; children: ReactNode }) {
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(id, el, 'free'), [ctx, id]);
  return (
    <div ref={ref} className="anchor">
      {children}
    </div>
  );
}

function FieldTag({ t, ctx }: { t: BaleTag; ctx: PanelProps['ctx'] }) {
  return (
    <Tag id={'bale:tag:' + t.id} ctx={ctx}>
      <div className={`bale-tag bale-tag-${t.kind}`}>
        <span className="bale-tag-ico">
          <BaleIcon />
        </span>
        <span>{t.kind === 'bale' ? t.text : `×${t.text}`}</span>
      </div>
    </Tag>
  );
}

/** World labels: barn sign, the sell ring prompt and per-field straw/bale tags. */
export function BaleTags({ ctx }: PanelProps) {
  const b = useBales();
  return (
    <>
      <Tag id="bale:barn" ctx={ctx}>
        <div className={`bale-barn ${b.barnLocked ? 'locked' : ''} ${b.selling ? 'selling' : ''}`} style={{ '--pink': hex(BALER_PAL.body) } as CSSProperties}>
          <span className="bale-tag-ico">{b.barnLocked ? '🔒' : <BaleIcon />}</span>
          <span>{b.barn}</span>
        </div>
      </Tag>
      {b.zone && (
        <Tag id="bale:zone" ctx={ctx}>
          <div className="bale-zone">Park here to sell</div>
        </Tag>
      )}
      {b.tags.map((t) => (
        <FieldTag key={t.id} t={t} ctx={ctx} />
      ))}
    </>
  );
}
