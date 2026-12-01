import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Game } from '../Game';
import type { HudState, HudStore } from '../state';

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : Math.floor(n).toLocaleString('en-US'));

/** Animated number that counts towards its target. */
function useCountUp(target: number, ms = 600, start = target): number {
  const [v, setV] = useState(start);
  const from = useRef(start);
  const cur = useRef(start);
  useEffect(() => {
    from.current = cur.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      cur.current = from.current + (target - from.current) * e;
      setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function Coins({ value }: { value: number }) {
  const v = useCountUp(value);
  return (
    <div className="coins">
      <span className="coin-ico" />
      {fmt(v)}
    </div>
  );
}

function Result({ s, game }: { s: HudState; game: Game }) {
  const r = s.result!;
  const shown = useCountUp(r.coins, 1300, 0);
  return (
    <div className="modal-wrap">
      <div className={`result ${r.won ? 'won' : 'lost'}`} data-ui>
        <h1>{r.won ? 'LEVEL COMPLETE!' : 'SQUAD WIPED!'}</h1>
        {r.won && <div className="mult">×{r.mult}</div>}
        {r.won && <p className="sub">{r.soldiers} soldiers reached the finish</p>}
        <div className="earn">
          <span className="coin-ico big" />+{fmt(shown)}
        </div>
        <button className="btn go" data-ui onClick={() => game.next()}>
          {r.won ? 'NEXT LEVEL' : 'TRY AGAIN'}
        </button>
      </div>
    </div>
  );
}

export function Hud({ game, store }: { game: Game; store: HudStore }) {
  const s = useSyncExternalStore(store.subscribe, store.get);
  const menu = s.phase === 'menu';
  return (
    <div className="hud">
      <div className="topbar">
        <div className="level-pill">LEVEL {s.level}</div>
        <Coins value={s.coins} />
        <button className="icon-btn" data-ui onClick={() => game.toggleMute()} aria-label="Sound">
          {s.muted ? '🔇' : '🔊'}
        </button>
      </div>
      {!menu && s.phase !== 'won' && s.phase !== 'lost' && (
        <div className="progress">
          <div className="progress-fill" style={{ transform: `scaleX(${s.progress})` }} />
          <span className="progress-boss">👹</span>
        </div>
      )}
      {s.boss && (
        <div className="bossbar">
          <span>BOSS</span>
          <div className="bossbar-track">
            <div className="bossbar-fill" style={{ transform: `scaleX(${Math.max(0, s.boss.hp / s.boss.max)})` }} />
          </div>
          <b>{fmt(Math.max(0, s.boss.hp))}</b>
        </div>
      )}
      {menu && (
        <>
          <div className="title">
            <h1>
              SWARM <em>SURGE</em>
            </h1>
            <div className="tap">
              <span className="hand">👆</span> HOLD &amp; DRAG TO PLAY
            </div>
          </div>
          <div className="shop" data-ui>
            {s.upgrades.map((u) => (
              <button key={u.id} className={`card ${u.afford && !u.maxed ? 'afford' : ''}`} data-ui disabled={u.maxed} onClick={() => game.buyUpgrade(u.id)}>
                <span className="card-ico">{u.icon}</span>
                <span className="card-label">{u.label}</span>
                <span className="card-val">{u.value}</span>
                <span className="card-cost">
                  {u.maxed ? (
                    'MAX'
                  ) : (
                    <>
                      <span className="coin-ico sm" />
                      {fmt(u.cost)}
                    </>
                  )}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {s.result && <Result key={`${s.level}-${s.result.won}`} s={s} game={game} />}
    </div>
  );
}
