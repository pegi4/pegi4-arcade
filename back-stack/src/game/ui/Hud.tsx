import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Game } from '../Game';
import type { HudState, HudStore, HudUpgrade } from '../state';
import { iconUrl, type IconKind } from '../fx/icons';
import { fmt } from '../util';
import { Kingdom } from './Kingdom';
import { ChestReveal } from './Relics';
import { SettingsRows } from './SettingsRows';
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

function Trophies({ list, game }: { list: NonNullable<HudState['achievements']>; game: Game }) {
  const done = list.filter((a) => a.done).length;
  const sorted = [...list].sort((a, b) => Number(a.done) - Number(b.done) || b.have / b.goal - a.have / a.goal);
  return (
    <div className="modal-bg" data-ui onClick={() => game.openAchievements(false)}>
      <div className="modal trophies" onClick={(e) => e.stopPropagation()}>
        <h3>🏆 Achievements</h3>
        <p className="shop-avail">
          {done} / {list.length}
        </p>
        <div className="ach-list">
          {sorted.map((a) => (
            <div key={a.id} className={`ach ${a.done ? 'done' : ''}`}>
              <span className="ach-ico">{a.icon}</span>
              <span className="ach-body">
                <b>{a.name}</b>
                <small>{a.desc}</small>
                {!a.done && (
                  <span className="ach-bar">
                    <span style={{ transform: `scaleX(${Math.min(1, a.have / a.goal)})` }} />
                  </span>
                )}
              </span>
              <span className="ach-rew">
                {a.done ? '✅' : a.stars ? `+${a.stars}⭐` : `+${fmt(a.gold)}`}
              </span>
            </div>
          ))}
        </div>
        <button className="btn" onClick={() => game.openAchievements(false)}>
          Close
        </button>
      </div>
    </div>
  );
}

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

function StarShop({ shop, game }: { shop: NonNullable<HudState['shop']>; game: Game }) {
  return (
    <div className="modal-bg" data-ui onClick={() => game.closeShop()}>
      <div className="modal shop" onClick={(e) => e.stopPropagation()}>
        <h3>Star Shop</h3>
        <p className="shop-avail">
          <img src={iconUrl('star', 48)} alt="" /> {shop.avail} to spend
        </p>
        <p className="modal-foot">Perks last forever, through every New Season. Spending stars keeps their gold & speed bonus.</p>
        <div className="perks">
          {shop.perks.map((p) => {
            const maxed = p.level >= p.max;
            const afford = shop.avail >= p.cost;
            return (
              <button key={p.id} className={`perk ${maxed ? 'maxed' : afford ? 'afford' : 'poor'}`} disabled={maxed} onClick={() => game.buyPerk(p.id)}>
                <span className="perk-ico">{p.icon}</span>
                <span className="perk-body">
                  <b>
                    {p.label} <i>
                      {p.level}/{p.max}
                    </i>
                  </b>
                  <small>{p.desc}</small>
                </span>
                <span className="perk-cost">
                  {maxed ? (
                    'MAX'
                  ) : (
                    <>
                      <img src={iconUrl('star', 32)} alt="" />
                      {p.cost}
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <button className="btn" onClick={() => game.closeShop()}>
          Close
        </button>
      </div>
    </div>
  );
}

function LuckyWheel({ wheel, game }: { wheel: NonNullable<HudState['wheel']>; game: Game }) {
  const n = wheel.labels.length;
  const slice = 360 / n;
  const [angle, setAngle] = useState(0);
  const spinning = wheel.result !== null;
  const [left, setLeft] = useState(wheel.readyIn);
  useEffect(() => setLeft(wheel.readyIn), [wheel.readyIn]);
  useEffect(() => {
    if (spinning || left <= 0) return;
    const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [spinning, left]);
  useEffect(() => {
    if (wheel.result === null) return;
    // land the winning slice under the pointer (top), after 6 full turns
    const target = 360 * 6 + (360 - (wheel.result + 0.5) * slice) + (Math.random() - 0.5) * slice * 0.6;
    const kick = window.setTimeout(() => setAngle(target), 40);
    // ticks that slow down with the wheel
    const timers: number[] = [];
    let t = 0;
    for (let k = 0; k < 34; k++) {
      t += 40 + k * k * 2.6;
      if (t > 4300) break;
      timers.push(window.setTimeout(() => game.sfx.combo(1 + (k % 6)), t));
    }
    const done = window.setTimeout(() => game.claimWheel(), 4700);
    return () => {
      timers.forEach((x) => clearTimeout(x));
      clearTimeout(done);
      clearTimeout(kick);
    };
  }, [wheel.result, slice, game]);
  const grad = wheel.colors.map((c, i) => `${c} ${i * slice}deg ${(i + 1) * slice}deg`).join(', ');
  const ready = left <= 0;
  return (
    <div className="modal-bg" data-ui onClick={() => game.closeWheel()}>
      <div className="modal wheel" onClick={(e) => e.stopPropagation()}>
        <h3>Lucky Wheel</h3>
        <div className="wheel-box">
          <div className="wheel-pointer" />
          <div className="wheel-disc" style={{ background: `conic-gradient(${grad})`, transform: `rotate(${angle}deg)`, transition: spinning ? 'transform 4.4s cubic-bezier(0.12, 0.85, 0.18, 1)' : 'none' }}>
            {wheel.labels.map((l, i) => (
              <span key={i} className="wheel-label" style={{ transform: `translate(-50%, -50%) rotate(${(i + 0.5) * slice}deg) translateY(-31cqw)` }}>
                {l}
              </span>
            ))}
          </div>
          <div className="wheel-hub" />
        </div>
        {spinning ? (
          <p className="wheel-msg">Spinning…</p>
        ) : ready ? (
          <button className="btn primary big" onClick={() => game.spinWheel()}>
            SPIN! (free)
          </button>
        ) : (
          <p className="wheel-msg">
            Next free spin in {Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, '0')}
          </p>
        )}
        {!spinning && (
          <button className="btn" onClick={() => game.closeWheel()}>
            Close
          </button>
        )}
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
  // the simulation only runs while nothing covers the screen
  useEffect(() => {
    game.setPaused(splash || menu || !!prestige || !!offline || !!shop || !!wheel || !!trophies || !!advisor || !!kingdom || !!reveal || !!siegeEnd);
  }, [game, splash, menu, prestige, offline, shop, wheel, trophies, advisor, kingdom, reveal, siegeEnd]);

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

  return (
    <div className="hud">
      <div className="topbar">
        <div className="chips">
          <Chip icon="log" value={s.wood} />
          <Chip icon="stone" value={s.stone} />
          <Chip icon="gold" value={s.gold} accent="#ffc93c" count />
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
      {s.toasts.length > 0 && (
        <div className="toasts">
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
      {!splash && (
        <div className="side-btns">
          <button className="icon-btn" data-ui onClick={() => game.openAchievements(true)} aria-label="Achievements">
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
            <SettingsRows s={s.settings} game={game} />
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
            <p className="modal-foot">🌋 Starting a season unleashes the ELDER DRAGON on your town. Slay it for bonus stars!</p>
            <button className="btn primary" onClick={() => game.prestige()}>
              Start New Season
            </button>
            <button className="btn" onClick={() => game.dismissPrestige()}>
              Not yet
            </button>
          </div>
        </div>
      )}

      {trophies && !splash && !menu && <Trophies list={trophies} game={game} />}
      {advisor && !splash && !menu && <Advisor adv={advisor} game={game} />}
      {kingdom && !splash && !menu && <Kingdom k={kingdom} game={game} />}
      {reveal && !splash && !menu && <ChestReveal key={reveal.seq} r={reveal} game={game} />}

      {s.dragon && (
        <div className={`dragon-bar ${s.dragon.elder ? 'elder' : ''}`}>
          <span>{s.dragon.elder ? `🌋 ELDER DRAGON ${s.dragon.secs ?? ''}s` : '🐉 DRAGON'}</span>
          <div className="dragon-track">
            <div className="dragon-fill" style={{ transform: `scaleX(${Math.max(0, s.dragon.hp / s.dragon.max)})` }} />
          </div>
        </div>
      )}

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
