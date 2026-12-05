// Sky module HUD: the forecast pill (right edge), storm + crow markers over the
// world, full-screen weather tints (rain, heat, golden light, storm gloom, lightning
// flash, rainbow) and the big weather alerts. Reads the module's own skyHud store.
import { useCallback, useSyncExternalStore, type CSSProperties } from 'react';
import type { GameCtx } from '../ctx';
import { mmss } from '../util';
import type { PanelProps } from './panels';
import { liveText, skyHud, type MarkView } from './skyHud';
import './sky.css';

const useSky = () => useSyncExternalStore(skyHud.subscribe, skyHud.getState);

const R = 17;
const C = 2 * Math.PI * R;

/** The weather pill: what is coming (or on), how long, and what it does. */
export function Forecast() {
  const f = useSky().forecast;
  if (!f) return null;
  const warn = f.phase === 'warn';
  const bar = { transform: `scaleX(${Math.max(0, Math.min(1, f.frac)).toFixed(3)})` } as CSSProperties;
  return (
    <div className={`sky-pill sky-k-${f.kind} ${warn ? 'sky-warn' : 'sky-on'}`} data-ui onClick={() => skyHud.onPillTap()}>
      <div className="sky-pill-top">
        <span className="sky-pill-ico">{f.icon}</span>
        <span className="sky-pill-time">{warn ? `in ${mmss(f.secs)}` : mmss(f.secs)}</span>
      </div>
      <div className="sky-pill-name">{f.name}</div>
      <div className="sky-pill-fx">{f.effect}</div>
      {f.mud && <div className="sky-pill-mud">🟫 Mud −25%</div>}
      <div className="sky-pill-bar">
        <div className="sky-pill-fill" style={bar} />
      </div>
      {f.hint && <div className="sky-bubble">{f.hint}</div>}
    </div>
  );
}

function Mark({ m, ctx }: { m: MarkView; ctx: GameCtx }) {
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(m.id, el, 'edge'), [ctx, m.id]);
  if (m.kind === 'crows') {
    return (
      <div ref={ref} className="anchor">
        <div className={`sky-crow ${m.urgent ? 'urgent' : ''}`}>
          <svg viewBox="0 0 40 40" className="sky-crow-svg">
            <circle cx="20" cy="20" r={R} className="sky-crow-bg" />
            <circle cx="20" cy="20" r={R} className="sky-crow-fg" strokeDasharray={`${(C * m.frac).toFixed(1)} ${C.toFixed(1)}`} />
          </svg>
          <span className="sky-crow-ico">{m.icon}</span>
          <span className="sky-crow-txt">{m.text}</span>
          {m.sub && <span className="sky-crow-sub">{m.sub}</span>}
          <span className="sky-arrow" />
        </div>
      </div>
    );
  }
  return (
    <div ref={ref} className="anchor">
      <div className={`sky-smark sky-smark-${m.kind} ${m.urgent ? 'urgent' : ''}`}>
        <span className="sky-smark-ico">{m.icon}</span>
        <span className="sky-smark-body">
          <span className="sky-smark-txt">{m.text}</span>
          <span className="sky-smark-sub">{m.sub}</span>
        </span>
        <span className="sky-arrow" />
      </div>
    </div>
  );
}

/** Markers over the storm's target field and over each crow flock. */
export function SkyMarks({ ctx }: PanelProps) {
  const s = useSky();
  return (
    <>
      {s.storm && <Mark key={s.storm.id} m={s.storm} ctx={ctx} />}
      {s.crows.map((m) => (
        <Mark key={m.id} m={m} ctx={ctx} />
      ))}
    </>
  );
}

/** Screen-wide weather light: tints, lightning flash and the rainbow after rain. */
export function SkyTint() {
  const s = useSky();
  const t = s.tint;
  return (
    <div className="sky-tint">
      <div className="sky-t sky-t-golden" style={{ opacity: t.golden * 0.55 }} />
      <div className="sky-t sky-t-heat" style={{ opacity: t.heat * 0.6 }} />
      <div className="sky-t sky-t-rain" style={{ opacity: t.rain * 0.55 }} />
      <div className="sky-t sky-t-storm" style={{ opacity: t.storm * 0.8 }} />
      {s.flash > 0 && <div key={s.flash} className="sky-flash" />}
      {s.rainbow > 0 && <div key={s.rainbow} className="sky-rainbow" />}
    </div>
  );
}

/** Big weather announcement (forecasts, golden hour, hail, crop saved). */
export function SkyAlert() {
  const s = useSky();
  const a = s.alert;
  if (!a) return null;
  return (
    <div key={a.id} className={`sky-alert sky-alert-${a.kind}`} style={{ '--alert-out': `${a.secs - 0.35}s` } as CSSProperties}>
      <div className="sky-alert-ico">{a.icon}</div>
      <div className="sky-alert-body">
        <div className="sky-alert-title">{liveText(a.title, s.alertSecs)}</div>
        {a.sub && <div className="sky-alert-sub">{liveText(a.sub, s.alertSecs)}</div>}
      </div>
    </div>
  );
}
