// Paint shop: pick a machine, preview a swatch on its silhouette, buy it with
// trophy stars, apply it (the sheet closes so the fresh paint shows on the farm).
import { useState } from 'react';
import { FACTORY } from '../config/meta';
import { PAL } from '../config/palette';
import { metaHud, type MetaHud } from '../meta/store';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** Our own machine silhouettes (same shapes as the dock icons) in any paint. */
function MachineSvg({ kind, main, dark }: { kind: string; main: string; dark: string }) {
  if (kind === 'combine') {
    return (
      <svg viewBox="0 0 48 40" className="pt-svg" aria-hidden="true">
        <rect x="2" y="24" width="14" height="6" rx="1.5" fill={hex(PAL.header)} />
        <rect x="12" y="12" width="28" height="15" rx="3" fill={main} />
        <rect x="14" y="5" width="12" height="9" rx="2" fill={hex(PAL.cab)} stroke={dark} strokeWidth="2" />
        <rect x="17" y="7" width="7" height="5" rx="1" fill={hex(PAL.glass)} />
        <rect x="28" y="7" width="11" height="6" rx="1.5" fill={dark} />
        <rect x="30" y="4" width="7" height="4" rx="2" fill={hex(PAL.bead)} />
        <circle cx="20" cy="30" r="7.5" fill={hex(PAL.tyre)} />
        <circle cx="20" cy="30" r="3.4" fill={hex(PAL.rim)} />
        <circle cx="37" cy="32" r="5" fill={hex(PAL.tyre)} />
        <circle cx="37" cy="32" r="2.2" fill={hex(PAL.rim)} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 40" className="pt-svg" aria-hidden="true">
      <rect x="6" y="15" width="22" height="11" rx="3" fill={main} />
      <rect x="26" y="19" width="14" height="8" rx="2.5" fill={main} />
      <rect x="8" y="24" width="30" height="4" rx="1.5" fill={dark} />
      <rect x="10" y="4" width="13" height="12" rx="2" fill={hex(PAL.cab)} stroke={dark} strokeWidth="2" />
      <rect x="13" y="7" width="7" height="6" rx="1" fill={hex(PAL.glass)} />
      <rect x="35" y="11" width="2.6" height="9" rx="1" fill={hex(PAL.charcoal)} />
      <circle cx="13" cy="29" r="9" fill={hex(PAL.tyre)} />
      <circle cx="13" cy="29" r="4" fill={hex(PAL.rim)} />
      <circle cx="37" cy="32" r="5.5" fill={hex(PAL.tyre)} />
      <circle cx="37" cy="32" r="2.4" fill={hex(PAL.rim)} />
    </svg>
  );
}

export function PaintTab({ m }: { m: MetaHud }) {
  const p = m.paint;
  const [machine, setMachine] = useState<string>(() => (p.machines.some((x) => x.id === 'tractor') ? 'tractor' : (p.machines[0]?.id ?? 'tractor')));
  const mc = p.machines.find((x) => x.id === machine) ?? p.machines[0];
  const on = p.on[machine] ?? FACTORY;
  const [pick, setPick] = useState<string>(on);
  if (!mc) return <div className="ms-locked">No machines to paint yet.</div>;
  const factory = { id: FACTORY, name: 'Factory', main: mc.main, dark: mc.dark, cost: 0, owned: true };
  const list = [factory, ...p.swatches];
  const sel = list.find((s) => s.id === pick) ?? factory;
  const isOn = sel.id === on;
  const need = sel.owned ? 0 : sel.cost - m.stars;
  return (
    <div className="pt-tab">
      <div className="pt-machines">
        {p.machines.map((x) => (
          <button
            key={x.id}
            className={`pt-mc ${x.id === machine ? 'on' : ''}`}
            onClick={() => {
              setMachine(x.id);
              setPick(p.on[x.id] ?? FACTORY);
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
      <div className="pt-stage">
        <div key={sel.id + machine} className="pt-preview">
          <MachineSvg kind={machine} main={sel.main} dark={sel.dark} />
        </div>
        <div className="pt-info">
          <div className="pt-name">{sel.name}</div>
          {isOn ? (
            <div className="pt-state">✓ On your {mc.name.toLowerCase()}</div>
          ) : sel.owned ? (
            <button className="btn primary pt-go" onClick={() => metaHud.actions.apply(sel.id, machine)}>
              Paint it!
            </button>
          ) : (
            <button className={`btn pt-go ${need > 0 ? 'off' : 'primary'}`} disabled={need > 0} onClick={() => metaHud.actions.buy(sel.id, machine)}>
              {need > 0 ? `Need ★${need} more` : `Buy for ★${sel.cost}`}
            </button>
          )}
        </div>
      </div>
      <div className="pt-swatches">
        {list.map((s) => {
          // can buy it now: glow + a green BUY pill; can't yet: dimmed
          const can = !s.owned && s.cost <= m.stars;
          const lock = !s.owned && !can;
          return (
            <button key={s.id} className={`pt-sw ${s.id === pick ? 'sel' : ''} ${s.owned ? 'owned' : ''} ${s.id === on ? 'on' : ''} ${can ? 'afford' : ''} ${lock ? 'locked' : ''}`} onClick={() => setPick(s.id)} aria-label={s.name}>
              <span className="pt-chip" style={{ background: `linear-gradient(135deg, ${s.main} 0 58%, ${s.dark} 58%)` }} />
              <span className="pt-sw-name">{s.name}</span>
              <span className="pt-cost">{s.id === on ? '✓' : s.owned ? 'owned' : can ? `BUY ★${s.cost}` : `★${s.cost}`}</span>
            </button>
          );
        })}
      </div>
      <div className="ms-hint">Stars come from trophies and daily chests. Paint is just for looks: your machine, your colours.</div>
    </div>
  );
}
