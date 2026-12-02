// Account window: nickname, optional username + password for the cloud save,
// sign out and delete.
import { useEffect, useRef, useState } from 'react';
import { fmt } from '../../game/util';
import type { CloudView } from '../cloud';
import { message } from '../messages';
import type { Online, OnlineState } from '../online';
import { Nickname } from './Nickname';
import { Status, useOnline, when } from './common';

function cloudText(c: CloudView): string {
  switch (c.status) {
    case 'saved':
      return `Saved ${when(c.at)}`;
    case 'saving':
      return 'Saving…';
    case 'checking':
      return 'Checking…';
    case 'choice':
      return 'Off until you choose which game to keep';
    default:
      return message(c.error ?? 'network');
  }
}

function Login({ s, online }: { s: OnlineState; online: Online }) {
  const [tab, setTab] = useState<'new' | 'in'>('new');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [show, setShow] = useState(false);
  const fresh = tab === 'new';
  return (
    <div className="on-box">
      <div className="seg on-seg">
        <button className={fresh ? 'on' : ''} aria-pressed={fresh} onClick={() => setTab('new')}>
          Create account
        </button>
        <button className={fresh ? '' : 'on'} aria-pressed={!fresh} onClick={() => setTab('in')}>
          Sign in
        </button>
      </div>
      <small>{fresh ? 'For the cloud save: your game on any device. Just a username and a password, no email.' : 'Then choose which game to keep, if they differ.'}</small>
      <form
        className="on-form"
        onSubmit={(e) => {
          e.preventDefault();
          void (fresh ? online.register(user, pass) : online.signIn(user, pass));
        }}
      >
        <input value={user} maxLength={20} placeholder="Username" aria-label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={(e) => setUser(e.target.value)} />
        <div className="on-row">
          <input
            type={show ? 'text' : 'password'}
            value={pass}
            maxLength={72}
            placeholder={fresh ? 'Password (8 or more)' : 'Password'}
            aria-label="Password"
            name="password"
            autoComplete={fresh ? 'new-password' : 'current-password'}
            onChange={(e) => setPass(e.target.value)}
          />
          <button type="button" className="btn small" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
            {show ? '🙈' : '👁️'}
          </button>
        </div>
        {fresh ? (
          <p className="on-warn">⚠️ Write the password down. Without an email there is no way to get it back if you forget it.</p>
        ) : (
          s.who === 'guest' && <p className="on-warn">Your guest entry moves to the account; one that already has a nickname keeps its own.</p>
        )}
        <button className="btn primary small" disabled={s.busy || !user || !pass}>
          {s.busy ? '…' : fresh ? 'Create account' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export function Account({ online }: { online: Online }) {
  const s = useOnline(online);
  const [sure, setSure] = useState<'delete' | 'restore' | null>(null);
  const c = s.cloud;
  // what went wrong (or right) is told at the top
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current && (s.error || s.note)) body.current.scrollTop = 0;
  }, [s.error, s.note]);
  return (
    <div className="modal-bg" data-ui onClick={() => online.close()}>
      <div className="modal online" onClick={(e) => e.stopPropagation()}>
        <h3>👤 Account</h3>
        <div className="on-body" ref={body}>
          {s.who !== 'none' && (
            <p className="on-who">
              {s.who === 'account' ? (
                <>
                  Signed in as <b>{s.username}</b>
                </>
              ) : (
                <>
                  Guest <b>{s.nickname ?? ''}</b>
                </>
              )}
            </p>
          )}
          <Status s={s} />

          <div className="on-box">
            <b>Nickname on the leaderboards</b>
            <Nickname key={s.nickname ?? ''} s={s} online={online} button={s.nickname ? 'Change' : 'Join'} />
          </div>

          {s.who === 'account' && (
            <div className="on-box">
              <b>☁️ Cloud save</b>
              <small>{cloudText(c)}</small>
              {c.status === 'choice' ? (
                <button className="btn small gold" disabled={s.busy} onClick={() => void online.chooseAgain()}>
                  Choose now
                </button>
              ) : (
                <button className="btn small" disabled={s.busy || c.status === 'saving'} onClick={() => void online.cloudNow()}>
                  Save now
                </button>
              )}
            </div>
          )}

          {c.backup && (
            <div className="on-box">
              <b>Replaced game</b>
              <small>
                Season {c.backup.season}, {fmt(c.backup.gold)} gold, played {when(c.backup.played)}. Kept on this device.
              </small>
              {sure === 'restore' ? (
                <div className="on-btns">
                  <button className="btn small danger" onClick={() => online.restore()}>
                    Swap the games
                  </button>
                  <button className="btn small" onClick={() => setSure(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button className="btn small" onClick={() => setSure('restore')}>
                  Bring it back
                </button>
              )}
            </div>
          )}

          {s.who !== 'account' && <Login s={s} online={online} />}

          {s.who !== 'none' &&
            (sure === 'delete' ? (
              <div className="on-box">
                <small>Deletes your {s.who === 'account' ? 'login, nickname, scores and cloud save' : 'nickname and scores'} in every game of the arcade, for good. The game on this device stays.</small>
                <div className="on-btns">
                  <button
                    className="btn small danger"
                    disabled={s.busy}
                    onClick={() => {
                      setSure(null);
                      void online.deleteAccount();
                    }}
                  >
                    Delete for good
                  </button>
                  <button className="btn small" onClick={() => setSure(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="on-btns">
                {s.who === 'account' && (
                  <button className="btn small" disabled={s.busy} onClick={() => void online.signOut()}>
                    Sign out
                  </button>
                )}
                <button className="btn small danger" disabled={s.busy} onClick={() => setSure('delete')}>
                  Delete {s.who === 'account' ? 'account' : 'my data'}
                </button>
              </div>
            ))}
          <p className="on-fine">
            Stored online: nickname and scores; with an account also the username, a scrambled password and your save. No email, no real name. Like any website, the server sees your IP address.
          </p>
        </div>
        <div className="on-btns">
          <button className="btn small" onClick={() => online.open('board')}>
            🏅 Leaderboard
          </button>
          <button className="btn small" onClick={() => online.close()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
