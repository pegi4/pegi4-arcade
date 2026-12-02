// Relics tab (chests, wear slots, collection, odds) and the chest reveal.
// Presentation only: every result is already in the save.
import { useEffect, useState, type CSSProperties } from 'react';
import type { Game } from '../Game';
import { CHESTS } from '../config';
import { BULK_AFTER, MAX_LEVEL, RARITIES, PITY_EPIC, PITY_LEGENDARY, SLOT_AT } from '../relics';
import type { HudRelic, HudReveal, RelicsView } from '../systems/relics';
import { fmt } from '../util';

const tint = (rarity: number) => ({ ['--rar']: RARITIES[rarity].color }) as CSSProperties;

function Pips({ level }: { level: number }) {
  return (
    <span className="rel-pips" aria-label={`Level ${level}`}>
      {Array.from({ length: MAX_LEVEL }, (_, i) => (
        <i key={i} className={i < level ? 'on' : ''} />
      ))}
    </span>
  );
}

function Tile({ r, on, onPick }: { r: HudRelic; on: boolean; onPick: () => void }) {
  return (
    <button className={`rel-tile ${r.level ? '' : 'missing'} ${r.worn ? 'worn' : ''} ${on ? 'on' : ''}`} style={tint(r.rarity)} onClick={onPick} aria-label={`${r.name}, ${RARITIES[r.rarity].name}${r.level ? `, level ${r.level}` : ', not found'}`}>
      <span className="rel-ico">{r.icon}</span>
      {r.level > 0 && <Pips level={r.level} />}
    </button>
  );
}

function Detail({ r, view, game }: { r: HudRelic; view: RelicsView; game: Game }) {
  const full = view.worn.length >= view.slots;
  const poor = r.cost !== null && view.dust < r.cost;
  return (
    <div className="rel-detail" style={tint(r.rarity)}>
      <div className="rel-head">
        <span className={`rel-big ${r.level ? '' : 'missing'}`}>{r.icon}</span>
        <div>
          <b>{r.name}</b>
          <small className="rel-rar">
            {RARITIES[r.rarity].name}
            {r.level ? ` · level ${r.level}` : ' · not found yet'}
          </small>
        </div>
      </div>
      <p>{r.desc}</p>
      {r.next && (
        <p className="rel-next">
          Level {r.level + 1}: {r.next}
        </p>
      )}
      {r.level > 0 && (
        <div className="rel-acts">
          {(r.worn || !full) && (
            <button className={`btn ${r.worn ? '' : 'primary'}`} onClick={() => game.relics.wear(r.id)}>
              {r.worn ? 'Take off' : 'Wear'}
            </button>
          )}
          {r.cost !== null ? (
            <button className={`btn ${poor ? 'poor' : 'gold'}`} disabled={poor} onClick={() => game.relics.level(r.id)}>
              Level up ✨{fmt(r.cost)}
            </button>
          ) : (
            <span className="rel-max">Max level</span>
          )}
        </div>
      )}
      {r.level > 0 && !r.worn && full && (
        <div className="rel-swap">
          <small>Swap with</small>
          {view.worn.map((w) => (
            <button key={w.id} className="rel-tile mini" style={tint(w.rarity)} onClick={() => game.relics.wear(r.id, w.id)} aria-label={`Swap with ${w.name}`}>
              <span className="rel-ico">{w.icon}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Odds({ view, onBack }: { view: RelicsView; onBack: () => void }) {
  return (
    <>
      <h4>Chest odds</h4>
      <table className="odds">
        <thead>
          <tr>
            <th />
            {CHESTS.map((c) => (
              <th key={c.name}>
                <span>{c.icon}</span>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RARITIES.map((r, i) => (
            <tr key={r.name} style={tint(i)}>
              <th scope="row">{r.name}</th>
              {view.odds.map((o, k) => (
                <td key={k} className={o[i] ? '' : 'zero'}>
                  {o[i] ? `${Math.round(o[i] * 100) / 100}%` : '-'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="odds-notes">
        <li>
          Epic or better at the latest every {PITY_EPIC} chests: <b>{view.epicIn === 1 ? 'your next one' : `within ${view.epicIn}`}</b>
        </li>
        <li>
          Legendary at the latest every {PITY_LEGENDARY} chests: <b>{view.legIn === 1 ? 'your next one' : `within ${view.legIn}`}</b>
        </li>
        <li>No duplicates in a rarity until you own all of it.</li>
        <li>Duplicates turn into dust: {RARITIES.map((r) => r.dust).join(' / ')}.</li>
        <li>Chests are only ever earned by playing.</li>
      </ul>
      <button className="btn" onClick={onBack}>
        Back to relics
      </button>
    </>
  );
}

export function RelicsPanel({ view, game }: { view: RelicsView; game: Game }) {
  const [odds, setOdds] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const pick = (id: string) => setSel((cur) => (cur === id ? null : id));
  if (odds) return <Odds view={view} onBack={() => setOdds(false)} />;
  const open = (tier: number) => {
    game.sfx.unlock();
    game.relics.openChest(tier);
  };
  const selWorn = view.worn.find((r) => r.id === sel);
  return (
    <>
      <div className="chest-row">
        {view.chests.map((c, i) => (
          <button key={c.name} className={`chest ${c.n ? 'ready' : 'none'}`} style={{ ['--chest' as string]: c.color }} disabled={!c.n} onClick={() => open(i)}>
            <span className="chest-ico">{c.icon}</span>
            <b>{c.n}</b>
            <small>{c.name}</small>
          </button>
        ))}
      </div>
      <div className="rel-bar">
        <span className="rel-dust">✨ {fmt(view.dust)} dust</span>
        {view.bulk && view.total > 1 && (
          <button className="btn gold small" onClick={() => game.relics.openAll()}>
            Open all {view.total}
          </button>
        )}
        <button className="btn small" onClick={() => setOdds(true)}>
          Odds
        </button>
      </div>
      {view.total > 0 ? <p className="hub-hint">Tap a chest to open it</p> : <p className="hub-hint">Goblin Kings, dragons and Treasure Goblins carry chests</p>}
      {view.owned > 0 && (
        <>
          <h4>
            Worn {view.worn.length}/{view.slots}
          </h4>
          <div className="rel-slots">
            {Array.from({ length: view.slots }, (_, i) => {
              const r = view.worn[i];
              return r ? <Tile key={r.id} r={r} on={sel === r.id} onPick={() => pick(r.id)} /> : <span key={`e${i}`} className="rel-tile empty" />;
            })}
            {view.slotAt.map((n) => (
              <span key={n} className="rel-tile locked" title={`Opens at ${n} relics`}>
                🔒<small>{n}</small>
              </span>
            ))}
          </div>
          {selWorn && <Detail r={selWorn} view={view} game={game} />}
          {view.slotAt.length > 0 && !selWorn && <p className="hub-hint">More slots at {SLOT_AT.join(', ')} different relics</p>}
          <h4>
            Collection {view.owned}/{view.all}
          </h4>
          {view.sets.map((s) => {
            const r = s.relics.find((x) => x.id === sel);
            return (
              <div key={s.id} className={`rel-set ${s.done ? 'done' : ''}`}>
                <div className="rel-set-head">
                  <b>
                    {s.icon} {s.name} {s.have}/{s.relics.length}
                  </b>
                  <small>
                    {s.done ? '✅ ' : ''}
                    {s.bonus}
                  </small>
                </div>
                <div className="rel-grid">
                  {s.relics.map((x) => (
                    <Tile key={x.id} r={x} on={sel === x.id} onPick={() => pick(x.id)} />
                  ))}
                </div>
                {r && !selWorn && <Detail r={r} view={view} game={game} />}
              </div>
            );
          })}
        </>
      )}
      {view.bulk && (
        <button className={`btn small fast ${view.fast ? 'on' : ''}`} aria-pressed={view.fast} onClick={() => game.relics.setFast(!view.fast)}>
          {view.fast ? '☑' : '☐'} Skip the chest animation
        </button>
      )}
      <p className="modal-foot">
        Chests, relics and dust are yours forever.
        {!view.bulk && view.total > 1 && ` "Open all" unlocks after ${BULK_AFTER} chests.`}
      </p>
    </>
  );
}

/** 0 shaking, 1 light through the lid, 2 silhouette, 3 the find. */
type Phase = 0 | 1 | 2 | 3;

export function ChestReveal({ r, game }: { r: HudReveal; game: Game }) {
  const bulk = r.opened > 1;
  const [phase, setPhase] = useState<Phase>(r.skip ? 3 : 0);
  const best = r.items.reduce((a, b) => Math.max(a, b.relic.rarity), 0);
  useEffect(() => {
    if (r.skip) {
      game.sfx.unlock2();
      return;
    }
    const at = (ms: number, fn: () => void) => window.setTimeout(fn, ms);
    const t = [
      at(80, () => game.sfx.combo(2)),
      at(330, () => game.sfx.combo(4)),
      at(580, () => game.sfx.combo(6)),
      at(800, () => setPhase((p) => (p < 1 ? 1 : p))),
      at(1300, () => setPhase((p) => (p < 2 ? 2 : p))),
      at(1800, () => setPhase(3)),
    ];
    return () => t.forEach((x) => clearTimeout(x));
  }, [r.skip, game]);
  useEffect(() => {
    if (phase !== 3 || r.skip) return;
    if (best >= 3) game.sfx.jackpot();
    game.sfx.unlock2();
    game.feel.haptic('reveal');
  }, [phase, r.skip, best, game]);
  const shown = phase === 3;
  const left = game.save.meta.chests[r.tier];
  const one = bulk ? null : r.items[0];
  const worn = one ? game.save.meta.worn.includes(one.relic.id) : false;
  const canWear = !!one && one.isNew && !worn && game.save.meta.worn.length < game.relics.slots();
  const close = () => (shown ? game.relics.closeReveal() : setPhase(3));
  return (
    <div className="modal-bg reveal-bg" data-ui onClick={close}>
      <div className={`reveal p${phase}`} style={{ ...tint(best), ['--chest' as string]: CHESTS[r.tier].color }} onClick={shown ? (e) => e.stopPropagation() : undefined}>
        {!shown && (
          <div className="rv-chest">
            <div className="rv-rays" />
            <div className="rv-lid" />
            <div className="rv-seam" />
            <div className="rv-body">
              <i />
            </div>
            {one && phase === 2 && <span className="rv-shape">{one.relic.icon}</span>}
          </div>
        )}
        {shown && one && (
          <div className="rv-card">
            <div className="rv-rays" />
            <span className="rv-ico">{one.relic.icon}</span>
            <small className="rel-rar">
              {RARITIES[one.relic.rarity].name}
              {one.isNew ? ' · NEW!' : ' · duplicate'}
            </small>
            <h3>{one.relic.name}</h3>
            <p>{one.relic.desc}</p>
            {one.dust > 0 && <p className="rv-dust">✨ +{one.dust} dust</p>}
          </div>
        )}
        {shown && bulk && (
          <div className="rv-card">
            <h3>{r.opened} chests opened</h3>
            {r.items.length > 0 && (
              <div className="rv-list">
                {r.items.map((it, i) => (
                  <div key={it.relic.id} className="rv-item" style={{ ...tint(it.relic.rarity), animationDelay: `${Math.min(i, 10) * 70}ms` }}>
                    <span>{it.relic.icon}</span>
                    <b>{it.relic.name}</b>
                    <small>NEW!</small>
                  </div>
                ))}
              </div>
            )}
            {r.dupes > 0 && (
              <p className="rv-dust">
                {r.dupes} duplicate{r.dupes > 1 ? 's' : ''}: ✨ +{fmt(r.dust)} dust
              </p>
            )}
          </div>
        )}
        {shown ? (
          <div className="rv-acts">
            {canWear && (
              <button className="btn primary" onClick={() => game.relics.wear(one.relic.id) && game.relics.closeReveal()}>
                Wear it
              </button>
            )}
            {!bulk && left > 0 && (
              <button className="btn gold" onClick={() => game.relics.openChest(r.tier)}>
                Open next ({left})
              </button>
            )}
            <button className="btn" onClick={() => game.relics.closeReveal()}>
              OK
            </button>
          </div>
        ) : (
          <p className="rv-tap">Tap to skip</p>
        )}
      </div>
    </div>
  );
}
