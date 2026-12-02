// The 🏅 Leaderboard: one tab per board, the top 50 and your own place.
import { useEffect, useRef } from 'react';
import { fmt } from '../../game/util';
import { BOARDS } from '../boards';
import { message } from '../messages';
import type { BoardRow, Online } from '../online';
import { Nickname } from './Nickname';
import { Status, useOnline } from './common';

const MEDAL = ['🥇', '🥈', '🥉'];

function Row({ r }: { r: BoardRow }) {
  return (
    <div className={`lb-row ${r.me ? 'me' : ''}`}>
      <span className="lb-rank">{MEDAL[r.rank - 1] ?? r.rank}</span>
      <span className="lb-name">{r.nickname}</span>
      <b>{fmt(Math.floor(r.value))}</b>
    </div>
  );
}

export function Leaderboard({ online }: { online: Online }) {
  const s = useOnline(online);
  const v = s.view;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [s.board]);
  const listed = v.rows.some((r) => r.me);
  return (
    <div className="modal-bg" data-ui onClick={() => online.close()}>
      <div className="modal online" onClick={(e) => e.stopPropagation()}>
        <h3>🏅 Leaderboard</h3>
        <div className="hub-tabs" role="tablist">
          {s.boards.map((b) => (
            <button key={b.id} role="tab" aria-selected={b.id === s.board} className={`hub-tab ${b.id === s.board ? 'on' : ''}`} onClick={() => void online.openBoard(b.id)}>
              <span>{b.icon}</span>
              {b.label}
            </button>
          ))}
        </div>
        <p className="lb-title">{BOARDS[s.board].title}</p>
        <div className="lb-list" ref={list} role="tabpanel" aria-busy={v.status === 'loading'}>
          {v.status === 'loading' && <p className="lb-empty">Loading…</p>}
          {v.status === 'error' && (
            <div className="lb-empty">
              <p>{message(v.error ?? 'server')}</p>
              <button className="btn small" onClick={() => void online.load(s.board, true)}>
                Try again
              </button>
            </div>
          )}
          {v.status === 'ready' && !v.rows.length && <p className="lb-empty">Nobody is here yet. {s.nickname ? 'Keep stacking!' : 'Be the first!'}</p>}
          {v.status === 'ready' && v.rows.map((r) => <Row key={r.nickname} r={r} />)}
        </div>
        {v.status === 'ready' && !listed && v.myRank !== null && v.myValue !== null && s.nickname && <Row r={{ rank: v.myRank, nickname: s.nickname, value: v.myValue, me: true }} />}
        {s.held && <p className="on-fine">Your newest score grew too fast to be counted yet. It is sent again by itself.</p>}
        {!s.nickname ? (
          <div className="on-box">
            <b>Join the leaderboard</b>
            <Nickname s={s} online={online} button="Join" />
            <small>Saves your nickname and scores on our server as a guest. No email, no ads, no tracking. You can delete it all at any time in the Account window.</small>
            <Status s={s} />
          </div>
        ) : (
          <Status s={s} />
        )}
        <div className="on-btns">
          <button className="btn small" onClick={() => online.open('account')}>
            👤 {s.nickname ?? 'Account'}
          </button>
          <button className="btn small" onClick={() => online.close()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
