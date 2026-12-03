import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Game } from '../Game';
import type { HudState, HudStore, HudUpgrade } from '../state';
import { iconUrl, type IconKind } from '../fx/icons';
import { fmt } from '../util';
import { OnlineWindows } from '../../online/ui/OnlineWindows';
import { CarryChips, CarryList } from './Carry';
import { Kingdom } from './Kingdom';
import { LuckyWheel } from './LuckyWheel';
import { NewSeason, OfferingCard } from './NewSeason';
import { GoalCard } from './Orders';
import { RegionLine } from './Regions';
import { ChestReveal } from './Relics';
import { SettingsRows } from './SettingsRows';
import { SpireCard } from './Spire';
import { StarShop } from './StarShop';
import { Trophies } from './Trophies';
import { SiegeBar, SiegeEnd } from './War';

function useHud(store: HudStore): HudState {
  return useSyncExternalStore(store.subscribe, store.getState);
}

function fmtAway(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)} min`;
}

/** Animates a displayed number towards its target (fast for big jumps). */
function useCountUp(value: number): number {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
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

function WallsPanel({ walls, wave, heart }: { walls: HudState['walls']; wave: boolean; heart: HudState['heart'] }) {
  // only while there's something to know: a wave is on, or a wall is hurt
  const showWalls = walls.length > 0 && (wave || walls.some((w) => w.down || w.frac < 0.999));
  if (!showWalls && !heart) return null;
  return (
    <div className="walls-panel">
      {heart && (
        <div className={`wall-row heart-row${heart.hit ? ' hit' : ''}${heart.pct < 35 ? ' low' : ''}`} role="meter" aria-label="Camp Heart" aria-valuenow={heart.pct}>
          <span className="heart-ico">❤️</span>
          <span className="wall-bar">
            <span className="wall-bar-fill" style={{ transform: `scaleX(${heart.pct / 100})` }} />
          </span>
          <b>{heart.pct}</b>
        </div>
      )}
      {heart?.fix.slice(0, 4).map((f) => (
        <div key={f.id} className={`wall-row fix-row${f.down ? ' down' : ''}${f.hit ? ' hit' : ''}`}>
          <span className="heart-ico">{f.down ? '🔨' : f.burn ? '🔥' : '🏚️'}</span>
          <span className="wall-name">{f.name}</span>
          <span className="wall-bar">
            <span className="wall-bar-fill" style={{ transform: `scaleX(${f.pct / 100})` }} />
          </span>
        </div>
      ))}
      {showWalls && walls.map((w) => {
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

/** Pill icon, with the Rush under it. */
const WaveIco = ({ icon, rush }: { icon: string; rush: number }) => (
  <span className="wave-ico">
    {icon}
    {rush > 0 && <small aria-label={`Rush ${rush}`}>x{rush}</small>}
  </span>
);

function WavePill({ s, interval, onCall }: { s: HudState; interval: number; onCall: () => void }) {
  if (s.siege) {
    return (
      <div className="wave-pill active">
        <WaveIco icon="⚔" rush={0} />
        <span className="wave-txt">
          <small>SIEGE {s.siege.rank}</small>
          {s.siege.next ? `in ${s.siege.next}s` : `${s.enemiesLeft} left`}
        </span>
      </div>
    );
  }
  if (s.waveActive) {
    return (
      <div className="wave-pill active">
        <WaveIco icon="⚔" rush={s.rush} />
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
  if (s.call) {
    return (
      <button className={`wave-pill call ${danger ? 'danger' : ''}`} data-ui disabled={s.call === 1} onClick={onCall} aria-label={`Call wave ${s.waveNumber + 1} now`}>
        <div className="wave-fill" style={{ transform: `scaleX(${frac})` }} />
        <WaveIco icon="⚔" rush={s.rush} />
        <span className="wave-txt">
          <small>
            W{s.waveNumber + 1} · {m}:{sec}
          </small>
          CALL
        </span>
      </button>
    );
  }
  return (
    <div className={`wave-pill ${danger ? 'danger' : ''}`}>
      <div className="wave-fill" style={{ transform: `scaleX(${frac})` }} />
      <WaveIco icon="⚔" rush={s.rush} />
      <span className="wave-txt">
        <small>WAVE {s.waveNumber + 1}</small>
        {m}:{sec}
      </span>
    </div>
  );
}

const UPG_ICON: Record<HudUpgrade['id'], string> = {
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
  jeweler: '💎',
  prospectors: '🔮',
  pet: '🦊',
  mastery: '👑',
  smelter: '🔥',
  runeforge: '🔷',
  diggers: '⛏️',
  truck: '🛻',
  fishers: '🎣',
  suppliers: '🏹',
  menders: '🔨',
  bankers: '🎩',
  guards: '⚔️',
  gardeners: '🌱',
  porters: '🗼',
};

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
    <button className={`upg ${maxed ? 'maxed' : afford ? 'afford' : 'poor'}${u.endless ? ' endless' : ''}`} disabled={maxed} onClick={() => onBuy(u.id)} data-ui>
      <div className="upg-ico">{UPG_ICON[u.id]}</div>
      <div className="upg-body">
        <div className="upg-title">
          {u.label}
          {u.max > 1 && !u.endless && <span className="upg-lvl">Lv {u.level}</span>}
        </div>
        <div className="upg-desc">{maxed ? u.desc : `${u.desc} → ${u.next}`}</div>
        <div className="upg-pips">
          {u.max > 1 &&
            !u.endless &&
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

function Advisor({ adv, game }: { adv: NonNullable<HudState['advisor']>; game: Game }) {
  const [q, setQ] = useState('');
  const [key, setKey] = useState('');
  return (
    <div className="modal-bg" data-ui onClick={() => game.openAdvisor(false)}>
      <div className="modal advisor" onClick={(e) => e.stopPropagation()}>
        <h3>💡 Advisor</h3>
        <ul className="tips">
          {adv.tips.map((t, i) => (
            <li key={i}>
              <span>{t.icon}</span> {t.text}
            </li>
          ))}
          {!adv.tips.length && <li>You're doing great: keep stacking!</li>}
        </ul>
        <div className="ask">
          <b className="ask-title">✨ Ask Claude</b>
          {adv.hasKey ? (
            <>
              <div className="ask-row">
                <input value={q} placeholder="What should I do next?" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && game.askAdvisor(q)} />
                <button className="btn primary" disabled={adv.busy} onClick={() => game.askAdvisor(q)}>
                  {adv.busy ? '…' : 'Ask'}
                </button>
              </div>
              {(adv.answer || adv.busy) && <div className="answer">{adv.answer || 'Thinking…'}</div>}
              {adv.error && <div className="ask-err">{adv.error}</div>}
              <button className="link" onClick={() => game.saveClaudeKey('')}>
                Remove API key
              </button>
            </>
          ) : (
            <>
              <small>
                Claude reads your game and gives personal advice. Paste your Anthropic API key (from console.anthropic.com). It stays on this device and is sent only to Anthropic.
              </small>
              <div className="ask-row">
                <input type="password" value={key} placeholder="sk-ant-…" onChange={(e) => setKey(e.target.value)} />
                <button className="btn primary" onClick={() => game.saveClaudeKey(key)}>
                  Save
                </button>
              </div>
            </>
          )}
        </div>
        <button className="btn" onClick={() => game.openAdvisor(false)}>
          Close
        </button>
      </div>
    </div>
  );
}

export function Hud({ game, store }: { game: Game; store: HudStore }) {
  const s = useHud(store);
  const [menu, setMenu] = useState(false);
  const [splash, setSplash] = useState(true);
  const [splashLeaving, setSplashLeaving] = useState(false);
  const [showFps] = useState(() => new URLSearchParams(location.search).has('fps'));

  const prestige = s.prestige;
  const offline = s.offline;
  const shop = s.shop;
  const wheel = s.wheel;
  const trophies = s.achievements;
  const advisor = s.advisor;
  const kingdom = s.kingdom;
  const reveal = s.reveal;
  const siegeEnd = s.siegeEnd;
  const online = s.online;
  const carryList = s.carryList;
  // the simulation only runs while nothing covers the screen
  useEffect(() => {
    game.setPaused(splash || menu || !!prestige || !!offline || !!shop || !!wheel || !!trophies || !!advisor || !!kingdom || !!reveal || !!siegeEnd || !!online || !!carryList || s.elsewhere);
  }, [game, splash, menu, prestige, offline, shop, wheel, trophies, advisor, kingdom, reveal, siegeEnd, online, carryList, s.elsewhere]);

  const buy = useCallback(
    (id: HudUpgrade['id']) => {
      game.sfx.unlock();
      game.buyUpgrade(id);
    },
    [game],
  );

  const call = useCallback(() => {
    game.sfx.unlock();
    game.war.call();
  }, [game]);

  const openCarry = useCallback(() => game.carryHud.show(true), [game]);

  return (
    <div className="hud">
      <div className="topbar">
        <div className="chips">
          <Chip icon="gold" value={s.gold} accent="#ffc93c" count />
          <CarryChips list={s.carry} full={s.carried >= s.capacity} onOpen={openCarry} />
        </div>
        <div className="top-right">
          <WavePill s={s} interval={game.waveInterval} onCall={call} />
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
        {s.goal && !splash && <GoalCard goal={s.goal} game={game} />}
        {s.stars > 0 && (
          <div className="stars-pill" title="Stars: permanent bonuses">
            <img src={iconUrl('star', 40)} alt="" />
            {fmt(s.stars)}
          </div>
        )}
        {s.region && !splash && <RegionLine r={s.region} />}
      </div>
      {!splash && !s.overrun && <WallsPanel walls={s.walls} wave={s.waveActive} heart={s.heart} />}
      {s.hint && !splash && <div className={`hint ${s.region ? 'low' : ''}`}>{s.hint}</div>}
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
      {s.heart && s.waveActive && s.heart.pct < 30 && !splash && <div className="heart-glow" />}
      {s.ko > 0 && !splash && !s.overrun && (
        <div className="ko">
          <span>💫 KNOCKED OUT</span>
          <b key={s.ko}>{s.ko}</b>
        </div>
      )}
      {s.overrun && !splash && (
        <div className="overrun" role="alert">
          <h2>🔥 CAMP OVERRUN</h2>
          <p>
            They took <b>{fmt(s.overrun.gold)}</b> gold{s.overrun.items > 0 && <> and <b>{s.overrun.items}</b> goods</>}
          </p>
          <p>
            Wave {s.overrun.wave} comes again, <b>{s.overrun.mercy}% weaker</b>
            {s.overrun.wait && ', when you move'}
          </p>
        </div>
      )}
      {s.intro && !splash && !s.overrun && (
        <div className="intro-card" role="status" key={s.intro.name}>
          <span className="intro-ico">{s.intro.icon}</span>
          <span className="intro-txt">
            <b>NEW: {s.intro.name}</b>
            {s.intro.tip}
          </span>
        </div>
      )}
      {s.toasts.length > 0 && !s.overrun && (
        <div className={`toasts${s.intro ? ' below' : ''}`}>
          {s.toasts.map((t) => (
            <div className="toast" key={`${t.id}x${t.n}`}>
              {t.text}
              {t.n > 1 && <small> x{t.n}</small>}
            </div>
          ))}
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

      {/* before every dialog, so none is covered by it */}
      {s.siege && !splash && <SiegeBar s={s.siege} />}
      {s.dragon && (
        <div className={`dragon-bar ${s.dragon.elder ? 'elder' : ''}`}>
          <span>{s.dragon.elder ? `🌋 ELDER${s.dragon.tier ? ` ${s.dragon.tier}` : ' DRAGON'} · ${s.dragon.secs ?? ''}s` : '🐉 DRAGON'}
            {!!s.dragon.roar && <b className="roar"> HIT x{s.dragon.roar}!</b>}</span>
          <div className="dragon-track">
            <div className="dragon-fill" style={{ transform: `scaleX(${Math.max(0, s.dragon.hp / s.dragon.max)})` }} />
          </div>
        </div>
      )}
      {s.offering && !splash ? <OfferingCard o={s.offering} /> : s.spire && !splash && <SpireCard s={s.spire} />}
      {!splash && (
        <div className="side-btns">
          <button className="icon-btn" data-ui onClick={() => game.trophies.show(true)} aria-label="Achievements">
            🏆<small>{s.achCount}</small>
          </button>
          <button className="icon-btn" data-ui onClick={() => game.openAdvisor(true)} aria-label="Advisor">
            💡
          </button>
          {s.hubBadge >= 0 && (
            <button className="icon-btn hub-btn" data-ui onClick={() => game.hub.open()} aria-label="Kingdom">
              🏰{s.hubBadge > 0 && <small>{s.hubBadge > 99 ? '99+' : s.hubBadge}</small>}
            </button>
          )}
        </div>
      )}

      {menu && (
        <div className="modal-bg" data-ui onClick={() => setMenu(false)}>
          <div className="modal menu" onClick={(e) => e.stopPropagation()}>
            <h3>Back Stack</h3>
            <p className="modal-stats">
              Season {s.season}
              {s.stars > 0 && (
                <>
                  {' · '}
                  <img src={iconUrl('star', 40)} alt="" /> {fmt(s.stars)} stars (+{fmt(s.starPct)}% gold)
                </>
              )}
            </p>
            {s.vows && (
              <p className="modal-stats">
                {s.vows.icons} {s.vows.labels}: stars x{s.vows.mul.toFixed(2)}
              </p>
            )}
            {(s.season > 1 || game.ascension.open) && (
              <button
                className="btn trials-btn"
                onClick={() => {
                  setMenu(false);
                  game.showTrials();
                }}
              >
                🌋 Ascension Trials
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                game.toggleMute();
              }}
            >
              {s.muted ? '🔇 Sound off' : '🔊 Sound on'}
            </button>
            <SettingsRows s={s.settings} game={game} />
            {game.online.enabled && (
              <div className="menu-row">
                <button
                  className="btn"
                  onClick={() => {
                    setMenu(false);
                    game.online.open('board');
                  }}
                >
                  🏅 Leaderboard
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setMenu(false);
                    game.online.open('account');
                  }}
                >
                  👤 Account
                </button>
              </div>
            )}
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

      {prestige && !splash && !menu && <NewSeason p={prestige} game={game} />}

      {trophies && !splash && !menu && <Trophies t={trophies} game={game} />}
      {advisor && !splash && !menu && <Advisor adv={advisor} game={game} />}
      {kingdom && !splash && !menu && <Kingdom k={kingdom} game={game} />}
      {carryList && !splash && !menu && <CarryList c={carryList} game={game} />}
      {reveal && !splash && !menu && <ChestReveal key={reveal.seq} r={reveal} game={game} />}


      {siegeEnd && !splash && !menu && <SiegeEnd e={siegeEnd} game={game} />}

      {shop && !splash && !menu && <StarShop shop={shop} game={game} />}
      {wheel && !splash && !menu && <LuckyWheel key={wheel.result === null ? 'idle' : 'spin'} wheel={wheel} game={game} />}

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

      {online && !splash && !menu && <OnlineWindows open={online} online={game.online} />}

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

      {s.elsewhere && (
        <div className="modal-bg elsewhere" data-ui role="alertdialog" aria-label="Playing in another tab">
          <div className="modal">
            <h3>🗂️ Open elsewhere</h3>
            <p>Back Stack is open somewhere else in this browser, and your game goes on there. Nothing is lost.</p>
            <button className="btn primary big" onClick={() => location.reload()}>
              Play here instead
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
