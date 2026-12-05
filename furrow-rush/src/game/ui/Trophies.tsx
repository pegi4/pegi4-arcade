// Meta HUD: the trophy button (stars + badge), its intro bubble, the unlock cards
// and the sheet with its four tabs (Daily, Trophies, Almanac, Paint).
import { useEffect, useRef, useState } from 'react';
import { fmt } from '../util';
import { metaHud, type MetaHud, type MetaTab, type TrophyView } from '../meta/store';
import { AlmanacTab } from './AlmanacSheet';
import { DailyTab } from './DailyCard';
import { PaintTab } from './PaintCard';
import { useMeta } from './useMeta';
import './meta.css';

/** Re-key a CSS animation whenever `n` changes. */
function useBump(n: number): number {
  const [k, setK] = useState(0);
  const last = useRef(n);
  useEffect(() => {
    if (n !== last.current) {
      last.current = n;
      setK((x) => x + 1);
    }
  }, [n]);
  return k;
}

export function TrophyButton() {
  const m = useMeta();
  const pop = useBump(m.starHits);
  if (!m.visible) return null;
  return (
    <div className="meta-dock">
      {m.intro && !m.open && (
        // a speech bubble only: drags pass through it to the joystick, the 🏆 takes taps
        <div className="meta-intro">{m.intro}</div>
      )}
      <button key={pop} data-ui data-meta-btn className={`meta-btn ${pop ? 'meta-btn-pop' : ''} ${m.badge ? 'meta-btn-new' : ''}`} aria-label="Trophies" onClick={() => metaHud.actions.open()}>
        <span className="meta-btn-ico">🏆</span>
        <span className="meta-btn-stars">★ {m.stars}</span>
        {m.badge > 0 && <span className="meta-badge">{m.badge > 9 ? '9+' : m.badge}</span>}
      </button>
    </div>
  );
}

export function UnlockCard() {
  const m = useMeta();
  const p = m.popup;
  if (!p) return null;
  return (
    <div key={p.id} className={`meta-pop meta-pop-${p.kind}`}>
      <div className="mp-medal">
        <span>{p.icon}</span>
      </div>
      <div className="mp-body">
        <div className="mp-title">{p.title}</div>
        <div className="mp-name">{p.name}</div>
        {p.desc && <div className="mp-desc">{p.desc}</div>}
      </div>
      {p.stars > 0 && (
        <div className="mp-stars">
          {Array.from({ length: p.stars }, (_, i) => (
            <span key={i} className="mp-star" style={{ animationDelay: `${0.35 + i * 0.14}s` }}>
              ★
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const TABS: Array<{ id: MetaTab; icon: string; name: string }> = [
  { id: 'daily', icon: '📅', name: 'Daily' },
  { id: 'trophies', icon: '🏆', name: 'Trophies' },
  { id: 'almanac', icon: '📖', name: 'Almanac' },
  { id: 'paint', icon: '🎨', name: 'Paint' },
];

function tabBadge(m: MetaHud, t: MetaTab): boolean {
  if (t === 'daily') return m.daily.unlocked && m.daily.done >= 3 && !m.daily.claimed;
  if (t === 'trophies') return m.trophies.some((x) => x.done && x.fresh);
  if (t === 'almanac') return m.almanacLabel.fresh;
  return false;
}

export function MetaSheet() {
  const m = useMeta();
  useEffect(() => {
    if (!m.open) return;
    // desktop: Escape closes the sheet
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') metaHud.actions.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [m.open]);
  if (!m.open) return null;
  const a = metaHud.actions;
  return (
    <div className="modal-bg meta-bg" data-ui onClick={() => a.close()}>
      <div className="card meta-sheet" data-ui onClick={(e) => e.stopPropagation()}>
        <div className="ms-head">
          <div className="ms-stars" title="Trophy stars: spend them in the paint shop">
            <span className="ms-star">★</span> {m.stars}
          </div>
          <div className="ms-title">{TABS.find((t) => t.id === m.tab)?.name}</div>
          <button className="ms-close" aria-label="Close" onClick={() => a.close()}>
            ✕
          </button>
        </div>
        <div className="ms-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={m.tab === t.id} className={`ms-tab ${m.tab === t.id ? 'on' : ''}`} onClick={() => a.tab(t.id)}>
              <span className="ms-tab-ico">{t.icon}</span>
              <span className="ms-tab-name">{t.name}</span>
              {tabBadge(m, t.id) && <span className="ms-dot" />}
            </button>
          ))}
        </div>
        <div className="ms-body">
          {m.tab === 'daily' && <DailyTab m={m} />}
          {m.tab === 'trophies' && <TrophiesTab m={m} />}
          {m.tab === 'almanac' && <AlmanacTab m={m} />}
          {m.tab === 'paint' && <PaintTab m={m} />}
        </div>
      </div>
    </div>
  );
}

function progressText(t: TrophyView): string {
  return t.money ? `$${fmt(t.have)} / $${fmt(t.need)}` : `${fmt(t.have)} / ${fmt(t.need)}`;
}

function TrophiesTab({ m }: { m: MetaHud }) {
  const next = m.trophies.filter((t) => !t.done).sort((a, b) => b.have / b.need - a.have / a.need);
  const done = m.trophies.filter((t) => t.done);
  // newest first
  done.sort((a, b) => Number(b.fresh) - Number(a.fresh));
  const earned = m.trophies.reduce((s, t) => s + (t.done ? t.stars : 0), 0);
  return (
    <div className="tr-tab">
      <div className="tr-sum">
        <b>
          {m.earned} / {m.total}
        </b>{' '}
        trophies • <span className="gold">★ {earned}</span> earned
      </div>
      {next.length > 0 && <div className="ms-sub">Next up</div>}
      {next.map((t) => (
        <div key={t.id} className="tr-row">
          <div className="tr-ico">{t.icon}</div>
          <div className="tr-body">
            <div className="tr-name">{t.name}</div>
            <div className="tr-desc">{t.desc}</div>
            <div className="tr-bar">
              <div className="tr-fill" style={{ transform: `scaleX(${Math.min(1, t.have / t.need).toFixed(3)})` }} />
              <span className="tr-count">{progressText(t)}</span>
            </div>
          </div>
          <div className="tr-reward">{'★'.repeat(t.stars)}</div>
        </div>
      ))}
      {done.length > 0 && <div className="ms-sub">Unlocked</div>}
      <div className="tr-grid">
        {done.map((t) => (
          <div key={t.id} className={`tr-tile ${t.fresh ? 'fresh' : ''}`} title={t.desc}>
            {t.fresh && <span className="tr-new">NEW</span>}
            <div className="tr-tile-ico">{t.icon}</div>
            <div className="tr-tile-name">{t.name}</div>
            <div className="tr-tile-stars">{'★'.repeat(t.stars)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
