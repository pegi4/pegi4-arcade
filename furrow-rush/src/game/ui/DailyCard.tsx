// Daily tab: three tasks, the streak flame and the chest (locked → ready → opening → claimed).
import type { CSSProperties } from 'react';
import { metaHud, type MetaHud } from '../meta/store';
import { fmt } from '../util';

export function DailyTab({ m }: { m: MetaHud }) {
  const d = m.daily;
  if (!d.unlocked) {
    return (
      <div className="ms-locked">
        <div className="ms-locked-ico">📅</div>
        <div>
          Daily tasks open at <b>farm level {d.level}</b>
        </div>
        <div className="ms-hint">Three small jobs a day, a chest for finishing them, and a streak for coming back.</div>
      </div>
    );
  }
  const ready = d.done >= 3 && !d.claimed;
  const opening = m.chest.id > 0;
  const state = opening ? 'opening' : d.claimed ? 'claimed' : ready ? 'ready' : 'locked';
  return (
    <div className="dl-tab">
      <div className="dl-top">
        <div className={`dl-streak ${d.streak > 0 ? 'hot' : ''}`}>
          <span className="dl-flame">🔥</span>
          <b>{d.streak}</b> day{d.streak === 1 ? '' : 's'} in a row
          {d.best > 1 && <span className="dl-best"> • best {d.best}</span>}
        </div>
        <div className="dl-reset">New tasks in {d.resetIn}</div>
      </div>
      {d.tasks.map((t, i) => (
        <div key={i} className={`dl-task ${t.done ? 'done' : ''} ${t.hard ? 'hard' : ''}`}>
          <div className="dl-ico">{t.done ? '✅' : t.icon}</div>
          <div className="dl-body">
            <div className="dl-text">
              {t.text}
              {t.hard && <span className="dl-hard">CHALLENGE</span>}
            </div>
            <div className="tr-bar">
              <div className="tr-fill" style={{ transform: `scaleX(${Math.min(1, t.have / t.n).toFixed(3)})` }} />
              <span className="tr-count">
                {fmt(t.have)} / {fmt(t.n)}
              </span>
            </div>
          </div>
        </div>
      ))}
      <div className={`dl-chest-row dl-${state}`}>
        <div key={m.chest.id} className={`chest chest-${state}`}>
          <div className="chest-lid" />
          <div className="chest-box">
            <div className="chest-lock" />
          </div>
          {opening && (
            <div className="chest-burst">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className="chest-coin" style={{ '--a': `${i * 36}deg`, animationDelay: `${0.35 + (i % 5) * 0.04}s` } as CSSProperties} />
              ))}
            </div>
          )}
        </div>
        <div className="dl-chest-info">
          {state === 'opening' && (
            <div className="dl-paid">
              +${fmt(m.chest.coins)} <span className="gold">+★{m.chest.stars}</span>
            </div>
          )}
          {state === 'ready' && (
            <button className="btn primary big dl-open" onClick={() => metaHud.actions.claim()}>
              Open chest!
            </button>
          )}
          {state !== 'opening' && (
            <div className="dl-prize">
              {state === 'claimed' ? 'Opened! Come back tomorrow for a new chest.' : `Chest: $${fmt(d.coins)} + ★${d.stars}`}
              {state === 'locked' && <div className="ms-hint">Finish all 3 tasks to open it ({d.done}/3).</div>}
              {state !== 'claimed' && d.streak > 0 && <div className="ms-hint">Streak bonus +{Math.min(60, d.streak * 10)}% coins</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
