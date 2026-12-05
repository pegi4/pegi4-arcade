// Haul HUD: the trailer capsule (right edge, like the tank), world-anchored gauges
// over the Grain Silo and the Rail Depot train, and the truck's dock icon.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEPOT, HAUL_PAL } from '../config/haul';
import { PAL } from '../config/palette';
import type { GameCtx } from '../ctx';
import { fmt } from '../util';
import { haulHud } from './haulStore';
import { registerIcon } from './iconRegistry';
import type { PanelProps } from './panels';
import './haul.css';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** Our lavender hauler + tipper, matching the 3D truck. */
function TruckIcon() {
  return (
    <svg viewBox="0 0 48 40" className="ico-svg" aria-hidden="true">
      <rect x="1" y="12" width="20" height="13" rx="2" fill={hex(HAUL_PAL.truckLight)} stroke={hex(HAUL_PAL.truckDark)} strokeWidth="2" />
      <rect x="3" y="9" width="16" height="4" rx="2" fill={hex(PAL.bead)} />
      <rect x="20" y="22" width="5" height="2.4" fill={hex(PAL.charcoal)} />
      <rect x="25" y="8" width="11" height="17" rx="2.5" fill={hex(HAUL_PAL.truck)} />
      <rect x="27.5" y="10.5" width="7" height="6" rx="1" fill={hex(PAL.glass)} />
      <rect x="35" y="15" width="11" height="10" rx="3" fill={hex(HAUL_PAL.truck)} />
      <rect x="43.5" y="17" width="2.5" height="6" rx="1" fill={hex(PAL.trim)} />
      <rect x="25" y="3" width="2.2" height="8" rx="1" fill={hex(PAL.chrome)} />
      <circle cx="8" cy="30" r="5" fill={hex(PAL.tyre)} />
      <circle cx="8" cy="30" r="2.2" fill={hex(PAL.rim)} />
      <circle cx="16" cy="30" r="5" fill={hex(PAL.tyre)} />
      <circle cx="16" cy="30" r="2.2" fill={hex(PAL.rim)} />
      <circle cx="29" cy="30" r="5" fill={hex(PAL.tyre)} />
      <circle cx="29" cy="30" r="2.2" fill={hex(PAL.rim)} />
      <circle cx="41" cy="30" r="5" fill={hex(PAL.tyre)} />
      <circle cx="41" cy="30" r="2.2" fill={hex(PAL.rim)} />
    </svg>
  );
}
registerIcon('truck', TruckIcon);

/** Count-up in steps of ceil(delta / 6) (same feel as the tank). */
function useStepCount(value: number): number {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    let raf = 0;
    const step = () => {
      const d = value - cur.current;
      if (Math.abs(d) < 0.5) {
        cur.current = value;
        setShown(value);
        return;
      }
      cur.current += Math.sign(d) * Math.ceil(Math.abs(d) / 6);
      setShown(cur.current);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

/** Trailer capsule: lavender tube, gold grain, amber at 85%, red FULL. */
export function TrailerGauge(_p: PanelProps) {
  const h = useSyncExternalStore(haulHud.subscribe, haulHud.get);
  const units = useStepCount(Math.floor(h.units));
  const [gain, setGain] = useState(0);
  const last = useRef(h.units);
  useEffect(() => {
    if (h.units > last.current + 0.5) setGain((g) => g + 1);
    last.current = h.units;
  }, [h.units]);
  if (!h.truckOwned || !h.trailerShow) return null;
  const fill = Math.max(0, Math.min(1, h.units / h.cap));
  const tone = fill >= 0.999 ? 'full' : fill >= 0.85 ? 'amber' : 'ok';
  return (
    <div className={`tank haul-trailer tank-${tone} ${h.receiving ? 'haul-in' : ''} ${h.tipping ? 'haul-tip' : ''}`}>
      <div className="tank-ico">🚚</div>
      <div className="tank-tube">
        <div key={gain} className={`tank-fill ${gain ? 'squash' : ''}`} style={{ transform: `scaleY(${fill.toFixed(3)})` }}>
          <div className="tank-wave" />
        </div>
        {tone === 'full' && <div className="tank-full-tag">FULL</div>}
      </div>
      <div className="tank-num">
        {units}
        <small>/{fmt(h.cap)}</small>
      </div>
      {h.units >= 1 && <div className="haul-val">${fmt(h.value)}</div>}
    </div>
  );
}

function useAnchor(ctx: GameCtx, id: string) {
  return useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(id, el, 'free'), [ctx, id]);
}

const SILO_TXT = { sell: 'SELLING', hold: 'HOLDING: price low', empty: 'EMPTY', full: 'FULL' } as const;
const TRAIN_TXT = { here: 'FREIGHT TRAIN', leaving: 'DEPARTING!', away: 'TRAIN AWAY', arriving: 'ARRIVING' } as const;

function SiloLabel({ ctx }: { ctx: GameCtx }) {
  const h = useSyncExternalStore(haulHud.subscribe, haulHud.get);
  const ref = useAnchor(ctx, 'haul:silo');
  const fill = Math.max(0, Math.min(1, h.siloUnits / h.siloCap));
  return (
    <div ref={ref} className="anchor">
      {h.siloBuilt && (
        <div className={`haul-gauge silo-${h.siloState} ${h.siloNear ? 'near' : ''}`}>
          <div className="haul-gauge-head">
            <span className="haul-gauge-ico">{h.siloIcon}</span>
            <span className="haul-gauge-title">SILO</span>
            <span className="haul-gauge-num">
              {fmt(h.siloUnits)}
              <small>/{fmt(h.siloCap)}</small>
            </span>
          </div>
          <div className="haul-bar">
            <div className="haul-bar-fill" style={{ transform: `scaleX(${fill.toFixed(3)})` }} />
          </div>
          <div className="haul-gauge-state">{SILO_TXT[h.siloState]}</div>
        </div>
      )}
    </div>
  );
}

function DepotLabel({ ctx }: { ctx: GameCtx }) {
  const h = useSyncExternalStore(haulHud.subscribe, haulHud.get);
  const ref = useAnchor(ctx, 'haul:depot');
  const fill = Math.max(0, Math.min(1, h.train / h.trainCap));
  return (
    <div ref={ref} className="anchor">
      {h.depotBuilt && (
        <div className={`haul-gauge train-${h.trainState} ${h.depotNear ? 'near' : ''}`}>
          <div className="haul-gauge-head">
            <span className="haul-gauge-ico">🚂</span>
            <span className="haul-gauge-title">{TRAIN_TXT[h.trainState]}</span>
          </div>
          <div className="haul-bar">
            <div className="haul-bar-fill" style={{ transform: `scaleX(${fill.toFixed(3)})` }} />
          </div>
          <div className="haul-gauge-state">
            {fmt(h.train)} / {fmt(h.trainCap)} • +{Math.round(DEPOT.bonus * 100)}% when full
          </div>
        </div>
      )}
    </div>
  );
}

/** World gauges over the silo and the depot (shown once each is built). */
export function SiloGauge({ ctx }: PanelProps) {
  return (
    <>
      <SiloLabel ctx={ctx} />
      <DepotLabel ctx={ctx} />
    </>
  );
}
