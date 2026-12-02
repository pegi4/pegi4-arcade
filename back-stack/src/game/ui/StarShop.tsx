// Star Shop: perks, and the Star Atlas. Presentation only (see systems/atlas.ts).
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Game } from '../Game';
import { iconUrl } from '../fx/icons';
import type { AtlasNode, AtlasView } from '../systems/atlas';
import type { HudPerk, HudState } from '../state';
import { fmt } from '../util';

type Shop = NonNullable<HudState['shop']>;

const Star = () => <img src={iconUrl('star', 32)} alt="stars" />;

function Perks({ perks, avail, game }: { perks: HudPerk[]; avail: number; game: Game }) {
  return (
    <>
      <p className="modal-foot">Perks last forever, through every New Season. Spending stars keeps their gold & speed bonus.</p>
      <div className="perks">
        {perks.map((p) => {
          const maxed = p.level >= p.max;
          const afford = avail >= p.cost;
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
                    <Star />
                    {p.cost}
                  </>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Sky({ view, sel, onPick }: { view: AtlasView; sel: string | null; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // the first tiers are at the bottom: start where the next stars wait
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const next = [...el.querySelectorAll('.at-node.can')].pop() ?? el.querySelector('.at-node.open');
    next?.scrollIntoView({ block: 'center' });
  }, []);
  const n = view.north;
  return (
    <div className="at-sky" ref={box}>
      <button className={`at-north ${n.open ? 'lit' : ''} ${sel === 'north' ? 'sel' : ''}`} onClick={() => onPick('north')} aria-label={`North Star${n.level ? `, level ${n.level}` : ''}`}>
        <span>🌟</span>
        <b>North Star{n.level > 0 && ` ${n.level}`}</b>
      </button>
      <div className="at-tree">
        {view.branches.map((b) => (
          <div key={b.id} className="at-branch" style={{ '--br': b.color } as CSSProperties}>
            <div className="at-name">
              {b.icon} {b.name}
            </div>
            {[...b.nodes].reverse().map((d) => (
              <button
                key={d.id}
                className={`at-node ${d.owned ? 'owned' : d.open ? 'open' : 'shut'} ${d.key ? 'key' : ''} ${!d.why && !d.owned ? 'can' : ''} ${sel === d.id ? 'sel' : ''}`}
                onClick={() => onPick(d.id)}
                aria-label={`${d.label}, ${d.owned ? 'owned' : `${d.cost} stars`}`}
              >
                <span className="at-dot">{d.icon}</span>
                <small>{d.owned || sel === d.id ? d.label : `${fmt(d.cost)}★`}</small>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function NodeCard({ d, game }: { d: AtlasNode; game: Game }) {
  return (
    <div className="at-card">
      <div className="at-card-txt">
        <b>
          {d.icon} {d.label}
          {d.key && <i> keystone</i>}
        </b>
        <p>{d.desc}</p>
      </div>
      {d.owned ? (
        <span className="at-own">Owned</span>
      ) : (
        <button className={`btn small ${d.why ? 'poor' : 'primary'}`} disabled={!!d.why} onClick={() => game.atlas.buy(d.id)}>
          {d.why || (
            <>
              <Star /> {fmt(d.cost)}
            </>
          )}
        </button>
      )}
    </div>
  );
}

function NorthCard({ view, avail, game }: { view: AtlasView; avail: number; game: Game }) {
  const n = view.north;
  const short = n.cost - avail;
  return (
    <div className="at-card">
      <div className="at-card-txt">
        <b>🌟 North Star{n.level > 0 && ` ${n.level}`}</b>
        <p>
          +2% on every price, again and again{n.level > 0 && ` (now +${n.pct}%)`}. {!n.open && `Rises once all ${view.all} nodes shine.`}
        </p>
      </div>
      <button className={`btn small ${n.open && short <= 0 ? 'primary' : 'poor'}`} disabled={!n.open || short > 0} onClick={() => game.atlas.buyNorth()}>
        {n.open && short > 0 ? (
          `${fmt(short)} more stars`
        ) : (
          <>
            <Star /> {fmt(n.cost)}
          </>
        )}
      </button>
    </div>
  );
}

function AtlasTab({ view, avail, game }: { view: AtlasView; avail: number; game: Game }) {
  const [sel, setSel] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const node = view.branches.flatMap((b) => b.nodes).find((d) => d.id === sel);
  const pick = (id: string) => {
    game.sfx.pop();
    setSure(false);
    setSel((cur) => (cur === id ? null : id));
  };
  const i = view.income;
  return (
    <>
      <Sky view={view} sel={sel} onPick={pick} />
      {node ? (
        <NodeCard d={node} game={game} />
      ) : sel === 'north' ? (
        <NorthCard view={view} avail={avail} game={game} />
      ) : (
        <div className="at-card">
          <div className="at-card-txt">
            <b>
              Stars +{fmt(i.stars)}% gold{i.north > 0 && `, North Star +${i.north}%`}
            </b>
            <p>
              {i.capped ? 'Every further star counts a little less. ' : ''}
              {i.mastery > 0 ? `Mastery memory (best ${i.mastery}): +${i.memory}% on every price. ` : ''}
              Tap a star to read it.
            </p>
          </div>
        </div>
      )}
      <div className="at-foot">
        <span>
          {view.owned}/{view.all} · next season +{fmt(view.next)} <Star />
        </span>
        {view.respec.refund > 0 &&
          (view.respec.why ? (
            <span className="at-dim">Refunded this season</span>
          ) : sure ? (
            <span className="at-sure">
              <button
                className="link"
                onClick={() => {
                  game.atlas.respec();
                  setSure(false);
                  setSel(null);
                }}
              >
                Yes, +{fmt(view.respec.refund)}★
              </button>
              <button className="link" onClick={() => setSure(false)}>
                No
              </button>
            </span>
          ) : (
            <button className="link" onClick={() => setSure(true)}>
              Refund all (1x a season)
            </button>
          ))}
      </div>
    </>
  );
}

export function StarShop({ shop, game }: { shop: Shop; game: Game }) {
  const [tab, setTab] = useState<'perks' | 'atlas'>(() => (shop.atlas && (shop.atlas.owned > 0 || shop.perks.every((p) => p.level >= p.max || p.cost > shop.avail)) ? 'atlas' : 'perks'));
  const atlas = tab === 'atlas' ? shop.atlas : null;
  return (
    <div className="modal-bg" data-ui onClick={() => game.closeShop()}>
      <div className={`modal shop ${atlas ? 'atlas' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="shop-head">
          <h3>Star Shop</h3>
          <p className="shop-avail">
            <img src={iconUrl('star', 48)} alt="" /> {fmt(shop.avail)}
            <small>to spend</small>
          </p>
        </div>
        {shop.atlas && (
          <div className="hub-tabs" role="tablist">
            {(
              [
                ['perks', '✨', 'Perks'],
                ['atlas', '🌌', 'Star Atlas'],
              ] as const
            ).map(([id, icon, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={`hub-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>
                <span>{icon}</span>
                {label}
              </button>
            ))}
          </div>
        )}
        {atlas ? <AtlasTab view={atlas} avail={shop.avail} game={game} /> : <Perks perks={shop.perks} avail={shop.avail} game={game} />}
        <button className="btn" onClick={() => game.closeShop()}>
          Close
        </button>
      </div>
    </div>
  );
}
