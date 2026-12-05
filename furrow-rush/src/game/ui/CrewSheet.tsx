// Crew HUD: the crew pill under the money (tap: the crew sheet), the bottom sheet
// (who runs which field, Move chips, Night Shift, Chaser), the world tags over
// crewed fields and ghost machines, and the long-press charge ring.
import { useCallback, useSyncExternalStore, type CSSProperties } from 'react';
import type { GameCtx } from '../ctx';
import type { AnchorMode } from '../fx/anchors';
import { CREW } from '../config/crew';
import { fmt } from '../util';
import { crewStore, type CrewState, type HandView } from './crewStore';
import type { PanelProps } from './panels';
import './crew.css';

const useCrew = (): CrewState => useSyncExternalStore(crewStore.subscribe, crewStore.getState);

function useAnchor(ctx: GameCtx, id: string, mode: AnchorMode) {
  return useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind(id, el, mode), [ctx, id, mode]);
}

const col = (c: string) => ({ '--c': c }) as CSSProperties;

/** Top-left pill: crew size and pay; pulses "HIRE!" until the first hand. */
export function CrewPill() {
  const c = useCrew();
  if (!c.unlocked) return null;
  return (
    <button data-ui className={`crew-pill ${c.nudge ? 'nudge' : ''}`} onClick={() => crewStore.actions.open()} aria-label="Your crew">
      <span className="crew-pill-ico">👷</span>
      <span className="crew-pill-n">
        {c.hands.length}
        <small>/{c.cap}</small>
      </span>
      <span className="crew-pill-rate">{c.nudge ? 'HIRE!' : `+$${fmt(c.rate)}/m`}</span>
      {c.chaser.owned && (
        <span className="crew-pill-chaser" title={c.chaser.state}>
          🚜<i style={{ width: `${Math.round(c.chaser.fill * 100)}%` }} />
        </span>
      )}
      {c.pop && (
        <span key={c.pop.id} className="crew-pop">
          {c.pop.text}
        </span>
      )}
    </button>
  );
}

function HandRow({ h, c }: { h: HandView; c: CrewState }) {
  const A = crewStore.actions;
  const open = c.sheet?.pick === h.idx;
  return (
    <>
      <div className={`crew-row ${h.paused ? 'paused' : ''}`}>
        <span className="crew-ava" style={col(h.color)}>
          {h.avatar}
        </span>
        <div className="crew-info">
          <div className="crew-name">
            <b>{h.name}</b> <span>{h.field ? h.fieldName : 'resting'}</span>
          </div>
          <div className="crew-bar">
            <i style={{ width: `${Math.round(h.pct * 100)}%`, background: h.color }} />
          </div>
          <div className="crew-status">
            {h.icon} {h.status}
          </div>
        </div>
        <div className="crew-earn">
          <b>+${fmt(h.rate)}</b>
          <small>/min</small>
          <small>${fmt(h.earned)} made</small>
        </div>
        <button className={`crew-move ${open ? 'on' : ''}`} onClick={() => A.pick(h.idx)}>
          Move
        </button>
      </div>
      {open && (
        <div className="crew-chips">
          {c.fields.map((f) => (
            <button key={f.id} className={`crew-chip ${f.hand === h.idx ? 'on' : ''}`} onClick={() => A.assign(h.idx, f.id)}>
              {f.name}
              {f.hand >= 0 && f.hand !== h.idx && <span className="crew-chip-ava">{c.hands[f.hand]?.avatar}</span>}
            </button>
          ))}
          <button className={`crew-chip ${h.field ? '' : 'on'}`} onClick={() => A.assign(h.idx, null)}>
            🛏️ Rest
          </button>
        </div>
      )}
    </>
  );
}

function FieldMode({ c }: { c: CrewState }) {
  const A = crewStore.actions;
  const id = c.sheet!.field!;
  const chip = c.fields.find((f) => f.id === id);
  const here = chip ? chip.hand : -1;
  if (!c.hands.length) return <Empty c={c} />;
  return (
    <div className="crew-chips crew-chips-big">
      {c.hands.map((h) => (
        <button key={h.idx} className={`crew-chip ${h.idx === here ? 'on' : ''}`} onClick={() => A.assign(h.idx, id)} style={col(h.color)}>
          <span className="crew-chip-ava">{h.avatar}</span> {h.name}
          <small>{h.idx === here ? 'runs it' : h.field ? h.fieldName : 'resting'}</small>
        </button>
      ))}
      {here >= 0 && (
        <button className="crew-chip mine" onClick={() => A.assign(here, null)}>
          🙋 I'll farm it
          <small>{c.hands[here]?.name} rests</small>
        </button>
      )}
    </div>
  );
}

function Empty({ c }: { c: CrewState }) {
  return (
    <div className="crew-empty">
      <p>Farmhands run a whole field on their own: till, sow, harvest and sell. They keep working while you're away.</p>
      <button className="btn primary" onClick={() => crewStore.actions.showBunkhouse()}>
        👷 Hire at the Bunkhouse{c.nextCost ? ` · $${fmt(c.nextCost)}` : ''}
      </button>
    </div>
  );
}

/** You vs crew: real $/min over the last 5 minutes (hands earn at most ~60% of you on a field). */
function YouVsCrew({ c }: { c: CrewState }) {
  const total = c.you + c.crewReal;
  const youW = total > 0 ? Math.round((c.you / total) * 100) : 50;
  return (
    <div className="crew-vs">
      <span className="you-t">🙋 You ${fmt(c.you)}/min</span>
      <span className="crew-vs-bar">
        <i className="you" style={{ width: `${youW}%` }} />
        <i className="crew" style={{ width: `${100 - youW}%` }} />
      </span>
      <span className="crew-t">👷 ${fmt(c.crewReal)}/min</span>
    </div>
  );
}

/** Bottom sheet: the whole crew, or "who runs this field?" after holding a ring. */
export function CrewSheet() {
  const c = useCrew();
  const sh = c.sheet;
  if (!sh) return null;
  const fieldName = sh.field ? c.fields.find((f) => f.id === sh.field)?.name ?? sh.field : '';
  return (
    <div className="crew-sheet" data-ui>
      <div className="crew-grip" />
      <div className="crew-head">
        <span className="crew-title">{sh.mode === 'field' ? `Who runs ${fieldName}?` : '👷 Your crew'}</span>
        <span className="crew-sub">
          {c.hands.length}/{c.cap} hands{c.rate > 0 ? ` · +$${fmt(c.rate)}/min` : ''}
        </span>
        <button className="crew-x" onClick={() => crewStore.actions.close()} aria-label="Close">
          ✕
        </button>
      </div>
      {sh.mode === 'list' && c.hands.length > 0 && <YouVsCrew c={c} />}
      {sh.mode === 'field' ? (
        <FieldMode c={c} />
      ) : c.hands.length ? (
        <div className="crew-list">
          {c.hands.map((h) => (
            <HandRow key={h.idx} h={h} c={c} />
          ))}
        </div>
      ) : (
        <Empty c={c} />
      )}
      <div className="crew-foot">
        <span>
          🌙 {c.hours} h away · {Math.round(CREW.offline.share * 100)}% pay{c.night < c.nightMax ? ' · ⬆ at 🏠' : ' · MAX'}
        </span>
        {c.chaser.owned && (
          <span>
            🚜 Chaser {c.chaser.icon} {c.chaser.state} {Math.round(c.chaser.fill * 100)}%
          </span>
        )}
        {sh.mode === 'list' && c.hands.length > 0 && (
          <span>{c.nextCost === null ? '👷 Crew complete!' : c.hands.length >= c.cap ? '👷 Buy a field to hire more' : `👷 Next hand $${fmt(c.nextCost)} at 🏠`}</span>
        )}
        {c.hands.length > 0 && <span className="crew-tip">Tip: hands earn most on fast crops (wheat) · hold a field ring to choose who runs it</span>}
      </div>
    </div>
  );
}

function Tag({ id, ctx, children, cls, style }: { id: string; ctx: GameCtx; children: React.ReactNode; cls: string; style?: CSSProperties }) {
  const ref = useAnchor(ctx, id, 'free');
  return (
    <div ref={ref} className="anchor">
      <div className={cls} style={style}>
        {children}
      </div>
    </div>
  );
}

/** World tags: crewed fields, ghost machines, the Chaser; plus the long-press charge. */
export function CrewTags({ ctx }: PanelProps) {
  const c = useCrew();
  return (
    <>
      {c.tags.map((t) => (
        <Tag key={t.id} id={'crew:' + t.id} ctx={ctx} cls={`crew-tag ${t.paused ? 'paused' : ''}`} style={col(t.color)}>
          <span className="crew-tag-ava">{t.avatar}</span>
          {t.text}
        </Tag>
      ))}
      {c.ghosts.map((g) => (
        <Tag key={g.key} id={g.key} ctx={ctx} cls="crew-plate" style={col(g.color)}>
          {g.avatar} {g.name}
        </Tag>
      ))}
      {c.chaser.owned && (
        <Tag id="crew:chaser" ctx={ctx} cls="crew-plate crew-plate-chaser">
          🚜 {c.chaser.icon} {Math.round(c.chaser.fill * 100)}%
        </Tag>
      )}
      {c.hold && <div key={c.hold.id} className="crew-hold" style={{ left: c.hold.x, top: c.hold.y }} />}
    </>
  );
}
