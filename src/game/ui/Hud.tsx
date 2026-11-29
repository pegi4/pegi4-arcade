import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Game } from '../Game';
import type { HudState, HudStore, HudUpgrade } from '../state';
import { iconUrl, type IconKind } from '../fx/icons';

function useHud(store: HudStore): HudState {
  return useSyncExternalStore(store.subscribe, store.getState);
}

function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

/** Number that bumps when its value changes. */
function Chip({ icon, value, accent }: { icon: IconKind; value: number; accent?: string }) {
  const [bump, setBump] = useState(0);
  const prev = useRef(value);
  useEffect(() => {
    if (value !== prev.current) {
      setBump((b) => b + 1);
      prev.current = value;
    }
  }, [value]);
  return (
    <div className="chip" style={accent ? { ['--accent' as string]: accent } : undefined}>
      <img src={iconUrl(icon)} alt="" draggable={false} />
      <span key={bump} className="chip-val bump">
        {fmt(value)}
      </span>
    </div>
  );
}

function WavePill({ s, interval }: { s: HudState; interval: number }) {
  if (s.waveActive) {
    return (
      <div className="wave-pill active">
        <span className="wave-ico">⚔</span>
        <span className="wave-txt">
          <small>WAVE {s.waveNumber}</small>
          {s.enemiesLeft} left
        </span>
      </div>
    );
  }
  const m = Math.floor(s.waveTimer / 60);
  const sec = String(s.waveTimer % 60).padStart(2, '0');
  const frac = Math.max(0, Math.min(1, 1 - s.waveTimer / interval));
  const danger = s.waveTimer <= 10;
  return (
    <div className={`wave-pill ${danger ? 'danger' : ''}`}>
      <div className="wave-fill" style={{ transform: `scaleX(${frac})` }} />
      <span className="wave-ico">⚔</span>
      <span className="wave-txt">
        <small>WAVE {s.waveNumber + 1}</small>
        {m}:{sec}
      </span>
    </div>
  );
}

const UPG_ICON: Record<string, string> = { speed: '👟', power: '⚒️', capacity: '🎒', workers: '👷', tractor: '🚜', sawmill: '🪚', market: '🏪', towers: '🏹' };

const UpgradeCard = memo(function UpgradeCard({ u, gold, onBuy }: { u: HudUpgrade; gold: number; onBuy: (id: HudUpgrade['id']) => void }) {
  const maxed = u.level >= u.max;
  const afford = gold >= u.cost;
  return (
    <button className={`upg ${maxed ? 'maxed' : afford ? 'afford' : 'poor'}`} disabled={maxed} onClick={() => onBuy(u.id)} data-ui>
      <div className="upg-ico">{UPG_ICON[u.id]}</div>
      <div className="upg-body">
        <div className="upg-title">
          {u.label}
          {u.max > 1 && <span className="upg-lvl">Lv {u.level}</span>}
        </div>
        <div className="upg-desc">{maxed ? u.desc : `${u.desc} → ${u.next}`}</div>
        <div className="upg-pips">
          {u.max > 1 &&
            Array.from({ length: Math.min(u.max, 14) }, (_, i) => <i key={i} className={i < u.level ? 'on' : ''} />)}
        </div>
      </div>
      <div className="upg-cost">
        {maxed ? (
          'MAX'
        ) : (
          <>
            <img src={iconUrl('gold', 48)} alt="" />
            {fmt(u.cost)}
          </>
        )}
      </div>
    </button>
  );
});

export function Hud({ game, store }: { game: Game; store: HudStore }) {
  const s = useHud(store);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [splash, setSplash] = useState(true);
  const [splashLeaving, setSplashLeaving] = useState(false);
  const [showFps] = useState(() => new URLSearchParams(location.search).has('fps'));

  // the simulation only runs while nothing covers the screen
  useEffect(() => {
    game.setPaused(splash || menu);
  }, [game, splash, menu]);

  useEffect(() => {
    if (!s.toast) return;
    setToast(s.toast);
    const t = setTimeout(() => setToast((cur) => (cur?.id === s.toast!.id ? null : cur)), 2600);
    return () => clearTimeout(t);
  }, [s.toast]);

  const buy = useCallback(
    (id: HudUpgrade['id']) => {
      game.sfx.unlock();
      game.buyUpgrade(id);
    },
    [game],
  );

  return (
    <div className="hud">
      <div className="topbar">
        <div className="chips">
          <Chip icon="log" value={s.wood} />
          <Chip icon="stone" value={s.stone} />
          <Chip icon="gold" value={s.gold} accent="#ffc93c" />
        </div>
        <div className="top-right">
          <WavePill s={s} interval={game.waveInterval} />
          <button className="icon-btn" data-ui onClick={() => setMenu(true)} aria-label="Menu">
            ☰
          </button>
        </div>
      </div>
      <div className={`stackbar ${s.carried >= s.capacity ? 'full' : ''}`}>
        <div className="stackbar-fill" style={{ transform: `scaleX(${s.capacity ? s.carried / s.capacity : 0})` }} />
        <span>
          {s.carried}/{s.capacity}
        </span>
      </div>
      {s.hint && !splash && <div className="hint">{s.hint}</div>}
      {toast && (
        <div className="toast" key={toast.id}>
          {toast.text}
        </div>
      )}
      {showFps && <div className="fps">{s.fps} fps</div>}

      <div className={`drawer ${s.drawerOpen && !splash && !menu ? 'open' : ''}`} data-ui={s.drawerOpen ? true : undefined}>
        <div className="drawer-handle" />
        <div className="drawer-title">
          Upgrades
          <span className="drawer-gold">
            <img src={iconUrl('gold', 48)} alt="" />
            {fmt(s.gold)}
          </span>
        </div>
        <div className="drawer-list">
          {s.upgrades.map((u) => (
            <UpgradeCard key={u.id} u={u} gold={s.gold} onBuy={buy} />
          ))}
        </div>
      </div>

      {menu && (
        <div className="modal-bg" data-ui onClick={() => setMenu(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Back Stack</h3>
            <button
              className="btn"
              onClick={() => {
                game.toggleMute();
              }}
            >
              {s.muted ? '🔇 Sound off' : '🔊 Sound on'}
            </button>
            <button
              className="btn danger"
              onClick={() => {
                if (confirm('Reset all progress?')) game.resetProgress();
              }}
            >
              Reset progress
            </button>
            <button className="btn primary" onClick={() => setMenu(false)}>
              Resume
            </button>
            <p className="modal-foot">Drag anywhere to move · step on pads to drop off</p>
          </div>
        </div>
      )}

      {splash && (
        <div
          className={`splash ${splashLeaving ? 'leaving' : ''}`}
          data-ui
          onClick={() => {
            // dismiss on click (not pointerdown) so the tap can't fall through
            game.sfx.unlock();
            if (splashLeaving) return;
            setSplashLeaving(true);
            setTimeout(() => setSplash(false), 280);
          }}
        >
          <div className="logo">
            <span className="logo-a">BACK</span>
            <span className="logo-b">STACK</span>
          </div>
          <div className="tap">Tap to play</div>
        </div>
      )}
    </div>
  );
}
