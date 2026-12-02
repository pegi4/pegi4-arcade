// Two different games: this device's and the cloud's. One of them goes on.
import { useEffect } from 'react';
import { fmt } from '../../game/util';
import type { SaveInfo } from '../cloud';
import { message } from '../messages';
import type { Online } from '../online';
import { useOnline, when } from './common';

function Card({ title, info, newer, button, busy, onPick }: { title: string; info: SaveInfo; newer: boolean; button: string; busy: boolean; onPick: () => void }) {
  return (
    <div className={`sc-card ${newer ? 'newer' : ''}`}>
      <b>
        {title}
        {newer && <small>newer</small>}
      </b>
      <span>🌅 Season {info.season}</span>
      <span>💰 {fmt(info.gold)} gold</span>
      {info.spire > 0 && <span>🗼 Spire stage {info.spire}</span>}
      <span className="sc-when">{info.played > 0 ? `Played ${when(info.played)}` : 'Not played before'}</span>
      <button className={`btn small ${newer ? 'primary' : ''}`} disabled={busy} onClick={onPick}>
        {button}
      </button>
    </div>
  );
}

export function SaveChoice({ online }: { online: Online }) {
  const s = useOnline(online);
  const c = s.cloud.choice;
  // the question went away by itself: the game behind goes on
  useEffect(() => {
    if (!c) online.closeChoice();
  }, [c, online]);
  if (!c) return null;
  const cloudNewer = !!c.cloud && c.cloud.played > c.local.played;
  return (
    <div className="modal-bg" data-ui>
      <div className="modal online">
        <h3>☁️ Two saved games</h3>
        <p className="on-lead">This device and the cloud hold different games. Which one do you want to play?</p>
        <div className="sc-cards">
          <Card title="📱 This device" info={c.local} newer={!cloudNewer} button={c.problem === 'newer' ? 'Reload first' : 'Keep this'} busy={s.busy || c.problem === 'newer'} onPick={() => void online.useLocal()} />
          {c.cloud ? <Card title="☁️ Cloud" info={c.cloud} newer={cloudNewer} button="Load this" busy={s.busy} onPick={() => online.useCloud()} /> : <p className="on-msg bad">{message(c.problem ?? 'unreadable')}</p>}
        </div>
        {s.cloud.error && <p className="on-msg bad">{message(s.cloud.error)}</p>}
        <p className="on-fine">The other one is kept on this device as a backup: you can bring it back in the Account window.</p>
        <button className="btn small" disabled={s.busy} onClick={() => online.chooseLater()}>
          Decide later
        </button>
      </div>
    </div>
  );
}
