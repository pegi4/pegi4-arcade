// The goods on your back: compact chips in the top bar, and the full list with
// prices. Presentation only (see systems/carrylist.ts).
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { HudCarry, HudCarryList } from '../state';
import { fmt } from '../util';

/** One entry in px (see .carry): icon with its gap, a character, the gap between columns, the padding. */
const SMALL = { icon: 18, char: 8, gap: 3, pad: 12 };
const BIG = { icon: 29, char: 12, gap: 8, pad: 20 };
/** Two rows of them while the bar is narrow. */
const WIDE = 560;

/** The most columns that fit; every column is as wide as its widest entry. */
function columns(list: HudCarry[], rows: number, room: number, w: typeof SMALL): number {
  const len = list.map((c) => fmt(c.n).length);
  for (let cols = Math.ceil(list.length / rows); cols > 1; cols--) {
    const slots = cols * rows;
    const shown = list.length > slots ? slots - 1 : list.length;
    let need = w.pad + w.gap * (cols - 1);
    for (let c = 0; c < cols; c++) {
      let widest = 0;
      for (let i = c; i < shown; i += cols) widest = Math.max(widest, w.icon + w.char * len[i]);
      // the +N
      if (shown < list.length && shown % cols === c) widest = Math.max(widest, w.char * (1 + `${list.length - shown}`.length));
      need += widest;
    }
    if (need <= room) return cols;
  }
  return 1;
}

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
  const cols = columns(list, rows, room, wide ? BIG : SMALL);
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
