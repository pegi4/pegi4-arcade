// The goods on your back: compact chips in the top bar, and the full list with
// prices. Presentation only (see systems/carrylist.ts).
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudCarry, HudCarryList } from '../state';
import { fmt } from '../util';

/** Width of one entry: icon and gap, and every digit. Two rows of them while the bar is narrow. */
const CELL = 21;
const DIGIT = 8;
const WIDE = 560;

/** Fills the room the gold chip leaves; what doesn't fit is the +N. */
export const CarryChips = memo(function CarryChips({ list, full, onOpen }: { list: HudCarry[]; full: boolean; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const wide = window.innerWidth > WIDE;
  const rows = wide ? 1 : Math.min(2, Math.max(1, list.length));
  const digits = list.reduce((a, c) => Math.max(a, fmt(c.n).length), 1);
  const cell = wide ? 37 + DIGIT * 1.5 * digits : CELL + DIGIT * digits;
  const cols = Math.max(1, Math.floor((room - (wide ? 14 : 12)) / cell));
  const slots = cols * rows;
  const shown = list.length > slots ? Math.max(0, slots - 1) : list.length;
  const more = list.length - shown;
  return (
    <div className="carry-box" ref={box}>
      {list.length > 0 && room > 0 && (
        <button
          className={`carry ${wide ? 'wide' : ''} ${full ? 'full' : ''}`}
          data-ui
          onClick={onOpen}
          aria-label={`Carrying ${list.map((c) => `${c.n} ${c.t}`).join(', ')}`}
          style={{ gridTemplateColumns: `repeat(${Math.min(cols, Math.ceil((shown + (more ? 1 : 0)) / rows))}, auto)` }}
        >
          {list.slice(0, shown).map((c) => (
            <span key={c.t} className="carry-item">
              <img src={iconUrl(c.t, 48)} alt="" draggable={false} />
              {fmt(c.n)}
            </span>
          ))}
          {more > 0 && <span className="carry-more">+{more}</span>}
        </button>
      )}
    </div>
  );
});

const money = (n: number) => (n < 100 ? (Math.round(n * 10) / 10).toString() : fmt(Math.round(n)));

export function CarryList({ c, game }: { c: HudCarryList; game: Game }) {
  const close = () => game.carryHud.show(false);
  return (
    <div className="modal-bg" data-ui onClick={close}>
      <div className="modal carry-list" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="On your back">
        <h3>🎒 On your back</h3>
        <p className="carry-sum">
          {fmt(c.count)} / {fmt(c.capacity)} items
        </p>
        <div className="carry-rows">
          <div className="carry-row head">
            <span />
            <span>Goods</span>
            <span>Each</span>
            <span>Total</span>
          </div>
          {c.rows.map((r) => (
            <div key={r.t} className="carry-row">
              <img src={iconUrl(r.t, 48)} alt="" />
              <span className="carry-name">
                <b>{fmt(r.n)}</b> {r.name}
              </span>
              <span>{money(r.price)}</span>
              <b>{money(r.total)}</b>
            </div>
          ))}
        </div>
        <div className="carry-total">
          <span>Worth at the Market</span>
          <b>
            <img src={iconUrl('gold', 48)} alt="" />
            {fmt(Math.round(c.worth))}
          </b>
        </div>
        <button className="btn primary" onClick={close}>
          Close
        </button>
      </div>
    </div>
  );
}
