import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Game } from '../Game';
import type { HudState, HudStore, HudUpgrade } from '../state';
import { iconUrl, type IconKind } from '../fx/icons';

function useHud(store: HudStore): HudState {
  return useSyncExternalStore(store.subscribe, store.getState);
}

function fmtAway(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)} min`;
}

function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

/** Animates a displayed number towards its target (fast for big jumps). */
function useCountUp(value: number): number {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const diff = value - cur.current;
      if (Math.abs(diff) < 1) {
        cur.current = value;
        setShown(value);
        return;
      }
      cur.current += diff * Math.min(1, dt * 9) + Math.sign(diff) * Math.min(Math.abs(diff), dt * 30);
      setShown(Math.round(cur.current));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

/** Number that bumps when its value changes. */
function Chip({ icon, value: target, accent, count }: { icon: IconKind; value: number; accent?: string; count?: boolean }) {
  const counted = useCountUp(target);
  const value = count ? counted : target;
  const [bump, setBump] = useState(0);
  const prev = useRef(target);
  useEffect(() => {
    if (target !== prev.current) {
      setBump((b) => b + 1);
      prev.current = target;
    }
  }, [target]);
  return (
    <div className="chip" style={accent ? { ['--accent' as string]: accent } : undefined}>
      <img src={iconUrl(icon)} alt="" draggable={false} />
      <span key={bump} className="chip-val bump">
        {fmt(value)}
      </span>
    </div>
  );
}

function WallsPanel({ walls, wave }: { walls: HudState['walls']; wave: boolean }) {
  // only while there's something to know: a wave is on, or a wall is hurt
  if (!walls.length || (!wave && walls.every((w) => !w.down && w.frac >= 0.999))) return null;
  return (
    <div className="walls-panel">
      {walls.map((w) => {
        const low = !w.down && w.frac < 0.35;
        return (
          <div key={w.id} className={`wall-row${w.down ? ' down' : ''}${w.hit ? ' hit' : ''}${low ? ' low' : ''}`}>
            <img src={iconUrl('wall', 28)} alt="" />
            <span className="wall-name">{w.name}</span>
            {w.down ? (
              <b className="wall-down">DOWN</b>
            ) : (
              <span className="wall-bar">
                <span className="wall-bar-fill" style={{ transform: `scaleX(${w.frac})` }} />
              </span>
            )}
          </div>
        );
      })}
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

const UPG_ICON: Record<string, string> = {
  speed: '👟',
  power: '⚒️',
  capacity: '🎒',
  workers: '👷',
  tractor: '🚜',
  sawmill: '🪚',
  market: '🏪',
  towers: '🏹',
  value: '💰',
  crew: '🎓',
  miners: '⛏️',
  mason: '🧱',
  walls: '🛡️',
};

function GoalCard({ goal }: { goal: NonNullable<HudState['goal']> }) {
  const frac = goal.need ? Math.min(1, goal.have / goal.need) : 0;
  return (
    <div className="goal" key={goal.id}>
      <div className="goal-fill" style={{ transform: `scaleX(${frac})` }} />
      <span className="goal-txt">🎯 {goal.text}</span>
      {goal.need > 1 && (
        <span className="goal-num">
          {fmt(goal.have)}/{fmt(goal.need)}
        </span>
      )}
      <span className="goal-rew">
        <img src={iconUrl('gold', 32)} alt="" />
        {fmt(goal.reward)}
      </span>
    </div>
  );
}

const UpgradeCard = memo(function UpgradeCard({ u, gold, onBuy }: { u: HudUpgrade; gold: number; onBuy: (id: HudUpgrade['id']) => void }) {
  const maxed = u.level >= u.max;
  const afford = gold >= u.cost;
  if (u.locked) {
    return (
      <div className="upg locked">
        <div className="upg-ico">{UPG_ICON[u.id]}</div>
        <div className="upg-body">
          <div className="upg-title">{u.label}</div>
          <div className="upg-desc">🔒 {u.locked}</div>
        </div>
      </div>
    );
  }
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
            Array.from({ length: Math.min(u.max, 12) }, (_, i) => <i key={i} className={i < Math.round((u.level * Math.min(u.max, 12)) / u.max) ? 'on' : ''} />)}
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

  const prestige = s.prestige;
  const offline = s.offline;
  // the simulation only runs while nothing covers the screen
  useEffect(() => {
    game.setPaused(splash || menu || !!prestige || !!offline);
  }, [game, splash, menu, prestige, offline]);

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
          <Chip icon="gold" value={s.gold} accent="#ffc93c" count />
        </div>
        <div className="top-right">
          <WavePill s={s} interval={game.waveInterval} />
          <button className="icon-btn" data-ui onClick={() => setMenu(true)} aria-label="Menu">
            ☰
          </button>
        </div>
      </div>
      <div className="subbar">
        <div className={`stackbar ${s.carried >= s.capacity ? 'full' : ''}`}>
          <div className="stackbar-fill" style={{ transform: `scaleX(${s.capacity ? s.carried / s.capacity : 0})` }} />
          <span>
            {s.carried}/{s.capacity}
          </span>
        </div>
        {s.goal && !splash && <GoalCard goal={s.goal} />}
        {s.stars > 0 && (
          <div className="stars-pill" title="Stars: permanent bonuses">
            <img src={iconUrl('star', 40)} alt="" />
            {s.stars}
          </div>
        )}
      </div>
      {!splash && <WallsPanel walls={s.walls} wave={s.waveActive} />}
      {s.hint && !splash && <div className="hint">{s.hint}</div>}
      {s.frenzyT > 0 ? (
        <>
          <div className="frenzy-glow" />
          <div className="frenzy active" key="on">
            <span>⚡ FRENZY!</span>
            <b>{s.frenzyT}s</b>
          </div>
        </>
      ) : (
        s.frenzy > 0.04 &&
        !splash && (
          <div className={`frenzy ${s.frenzy > 0.75 ? 'hot' : ''}`}>
            <div className="frenzy-fill" style={{ transform: `scaleX(${s.frenzy})` }} />
            <span>⚡ FRENZY</span>
          </div>
        )
      )}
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
            <p className="modal-stats">
              Season {s.season}
              {s.stars > 0 && (
                <>
                  {' · '}
                  <img src={iconUrl('star', 40)} alt="" /> {s.stars} stars (+{s.stars * 25}% gold)
                </>
              )}
            </p>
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

      {prestige && !splash && !menu && (
        <div className="modal-bg" data-ui onClick={() => game.dismissPrestige()}>
          <div className="modal prestige" onClick={(e) => e.stopPropagation()}>
            <img className="prestige-star" src={iconUrl('star', 128)} alt="" />
            <h3>New Season</h3>
            <p className="prestige-gain">
              +{prestige.gain} <img src={iconUrl('star', 40)} alt="" /> → {prestige.total} stars
            </p>
            <p className="prestige-txt">
              You earned <b>{fmt(prestige.earned)}</b> gold this season. Your camp, upgrades and buildings reset, but stars are forever.
            </p>
            <ul className="prestige-perks">
              <li className="perk-head">Every star gives you</li>
              <li>+25% gold from every sale</li>
              <li>+4% move speed (up to +40%)</li>
              <li>+60 starting gold</li>
            </ul>
            <p className="modal-foot">Earn more gold before you start a new season to get more stars.</p>
            <button className="btn primary" onClick={() => game.prestige()}>
              Start New Season
            </button>
            <button className="btn" onClick={() => game.dismissPrestige()}>
              Not yet
            </button>
          </div>
        </div>
      )}

      {offline && !splash && !menu && (
        <div className="modal-bg" data-ui onClick={() => game.collectOffline()}>
          <div className="modal prestige offline" onClick={(e) => e.stopPropagation()}>
            <img className="prestige-star" src={iconUrl('gold', 128)} alt="" />
            <h3>Welcome back!</h3>
            <p className="prestige-txt">
              While you were away for <b>{fmtAway(offline.secs)}</b>, your crew earned
            </p>
            <p className="offline-gold">
              <img src={iconUrl('gold', 64)} alt="" />
              {offline.gold.toLocaleString('en-US')}
            </p>
            <button className="btn primary big" onClick={() => game.collectOffline()}>
              Collect!
            </button>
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
