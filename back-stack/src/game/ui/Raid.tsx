// Everything a raid says on screen: what comes next, the camp's health, who is new
// and how it ended.
import type { HudState } from '../state';
import type { IntroDef, RaidPlan, Side, Unit } from '../raids';
import { INTRO, SIDE_NAME } from '../raids';
import type { HudResult } from '../systems/danger';
import { iconUrl } from '../fx/icons';
import { fmt } from '../util';

const UNIT: Record<Unit, { icon: string; name: string }> = {
  goblin: { icon: '👺', name: 'goblins' },
  bandit: { icon: '🗡️', name: 'bandits' },
  boss: { icon: '👑', name: 'Goblin King' },
  zombie: INTRO.zombie,
  archer: INTRO.archer,
  ironclad: INTRO.ironclad,
  brute: INTRO.brute,
  torcher: INTRO.torcher,
  shaman: INTRO.shaman,
};

const WALL_OF: Record<Side, string> = { n: 'wallN', e: 'wallE', s: 'wallS', w: 'wallW' };
/** The camp as the camera sees it: a square on its corner. */
const EDGE: Record<Side, [number, number, number, number]> = { n: [25, 8, 42, 25], e: [42, 25, 25, 42], s: [25, 42, 8, 25], w: [8, 25, 25, 8] };
/** Arrow outside each edge, and which way it points (degrees). */
const ARROW: Record<Side, [number, number, number]> = { n: [40, 10, 135], e: [40, 40, 225], s: [10, 40, 315], w: [10, 10, 45] };
const SIDES: Side[] = ['n', 'e', 's', 'w'];

function Compass({ sides, walls }: { sides: Side[]; walls: HudState['walls'] }) {
  return (
    <svg className="compass" viewBox="0 0 50 50" role="img" aria-label={`From ${sides.map((s) => SIDE_NAME[s]).join(', ')}`}>
      <rect x="13" y="13" width="24" height="24" transform="rotate(45 25 25)" className="cp-camp" />
      {SIDES.map((s) => {
        const [x1, y1, x2, y2] = EDGE[s];
        const wall = walls.find((w) => w.id === WALL_OF[s]);
        return <line key={s} x1={x1} y1={y1} x2={x2} y2={y2} className={wall && !wall.down ? 'cp-wall' : 'cp-open'} />;
      })}
      <text x="25" y="29.5" textAnchor="middle" className="cp-heart">
        ❤️
      </text>
      {sides.map((s) => {
        const [x, y, a] = ARROW[s];
        return <path key={s} d="M0 -8 L7 5 L0 2 L-7 5 Z" transform={`translate(${x} ${y}) rotate(${a})`} className="cp-arrow" />;
      })}
    </svg>
  );
}

function RaidPreview({ p, walls, weaker }: { p: RaidPlan; walls: HudState['walls']; weaker: number }) {
  return (
    <div className={`raid-preview${p.horde ? ' horde' : ''}`} role="status">
      <div className="rp-head">
        <Compass sides={p.sides} walls={walls} />
        <span>
          <b>{p.horde ? 'NIGHT HORDE' : p.kings ? 'KING RAID' : 'RAID'}</b>
          {p.sides.length > 3 ? 'all sides' : p.sides.map((s) => SIDE_NAME[s]).join(', ')}
        </span>
      </div>
      <div className="rp-units">
        {p.dragon && <span title="dragon">🐉</span>}
        {[...p.counts].reverse().map((c) => (
          <span key={c.kind} className={p.fresh === c.kind ? 'fresh' : ''} title={UNIT[c.kind].name}>
            {UNIT[c.kind].icon}
            {p.fresh === c.kind ? <em>NEW</em> : c.n}
          </span>
        ))}
      </div>
      {weaker > 0 && <div className="rp-weak">{weaker}% weaker</div>}
    </div>
  );
}

/** Rows of things that need repair shown at most. */
const FIX_ROWS = 4;

/** Right column: the raid to come, the Heart, what is broken, the walls. */
export function RaidColumn({ s }: { s: HudState }) {
  const { walls, heart, preview } = s;
  const life = s.maxHp ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 1;
  // only while there's something to know: a wave is on, or a wall is hurt
  const showWalls = walls.length > 0 && (s.waveActive || walls.some((w) => w.down || w.frac < 0.999));
  if (!showWalls && !heart && !preview) return null;
  const fix = heart?.fix ?? [];
  return (
    <div className="walls-panel">
      {preview && <RaidPreview p={preview} walls={walls} weaker={s.weaker} />}
      {heart && (
        <div className={`wall-row heart-row${heart.hit ? ' hit' : ''}${heart.pct < 35 ? ' low' : ''}`} role="meter" aria-label="Camp Heart" aria-valuenow={heart.pct}>
          <span className="heart-ico">❤️</span>
          <span className="wall-bar">
            <span className="wall-bar-fill" style={{ transform: `scaleX(${heart.pct / 100})` }} />
          </span>
          <b>{heart.pct}</b>
        </div>
      )}
      {heart && s.waveActive && (
        <div className={`wall-row heart-row me-row${life < 0.3 ? ' low' : life < 0.6 ? ' mid' : ''}`} role="meter" aria-label="Your health" aria-valuenow={Math.round(life * 100)}>
          <span className="heart-ico">{s.ko > 0 ? '💫' : '🙂'}</span>
          <span className="wall-bar">
            <span className="wall-bar-fill" style={{ transform: `scaleX(${life})` }} />
          </span>
          <b>{s.ko > 0 ? 0 : s.hp}</b>
        </div>
      )}
      {fix.slice(0, FIX_ROWS).map((f) => (
        <div key={f.id} className={`wall-row fix-row${f.down ? ' down' : ''}${f.hit ? ' hit' : ''}`}>
          <span className="heart-ico">{f.down ? '🔨' : f.burn ? '🔥' : '🏚️'}</span>
          <span className="wall-name">{f.name}</span>
          <span className="wall-bar">
            <span className="wall-bar-fill" style={{ transform: `scaleX(${f.pct / 100})` }} />
          </span>
        </div>
      ))}
      {fix.length > FIX_ROWS && <div className="wall-row fix-row more">🔨 +{fix.length - FIX_ROWS} more</div>}
      {showWalls &&
        walls.map((w) => {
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

/** Somebody new joins the raid. */
export function IntroCard({ i }: { i: IntroDef }) {
  return (
    <div className="raid-card intro-card" role="status">
      <span className="intro-ico">{i.icon}</span>
      <span className="intro-txt">
        <b>NEW: {i.name}</b>
        {i.tip}
      </span>
    </div>
  );
}

const TITLE = ['over', 'held!', ''];

/** How a raid ended. */
export function ResultCard({ r }: { r: HudResult }) {
  const lost = [r.gold > 0 ? `${fmt(r.gold)} gold` : '', r.items > 0 ? `${fmt(r.items)} ${r.items === 1 ? 'item' : 'items'}` : ''].filter(Boolean).join(' and ');
  const broken = r.broken.length > 2 ? `${r.broken.slice(0, 2).join(', ')} +${r.broken.length - 2}` : r.broken.join(', ');
  return (
    <div className={`raid-card result-card rank${r.rank}`} role="status">
      <b className="rc-title">{r.rank === 2 ? '🛡️ PERFECT DEFENCE!' : `Wave ${r.wave} ${TITLE[r.rank]}`}</b>
      <span className="rc-row">
        <span>❤️ {r.heart}%</span>
        {r.chest > 0 && (
          <span>
            <img src={iconUrl('gold', 40)} alt="" />+{fmt(r.chest)}
            {r.mul > 1 && <small>x{r.mul}</small>}
          </span>
        )}
        {r.dust > 0 && <span>✨ +{r.dust}</span>}
      </span>
      {lost && <span className="rc-lost">They got away with {lost}</span>}
      {r.note && <span className="rc-lost">{r.note}</span>}
      {broken && <span className="rc-lost">🔨 To repair: {broken}</span>}
      {r.tip && (
        <span className="rc-tip">
          <b>Next</b> {r.tip}
        </span>
      )}
    </div>
  );
}
