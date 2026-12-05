// Crop Almanac: one page per crop with its mastery stars, the road to the next
// star and what the crop pays now. Plus the world label over the Almanac house.
import { useCallback } from 'react';
import { ALMANAC } from '../config/meta';
import type { CropMastery, MetaHud } from '../meta/store';
import { fmt, mmss } from '../util';
import type { PanelProps } from './panels';
import { useMeta } from './useMeta';

function Stars({ n, max = 5 }: { n: number; max?: number }) {
  return (
    <span className="al-stars" aria-label={`${n} of ${max} stars`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < n ? 'on' : ''}>
          ★
        </span>
      ))}
    </span>
  );
}

function CropPage({ c }: { c: CropMastery }) {
  if (c.locked) {
    return (
      <div className="al-crop locked">
        <div className="al-ico">{c.icon}</div>
        <div className="al-body">
          <div className="al-name">{c.name}</div>
          <div className="ms-hint">Seed unlocks at farm level {c.lockLevel}</div>
        </div>
      </div>
    );
  }
  const span = c.next ? c.next - c.prev : 1;
  const frac = c.next ? Math.min(1, (c.units - c.prev) / span) : 1;
  return (
    <div className={`al-crop ${c.stars >= 5 ? 'mastered' : ''}`}>
      <div className="al-ico">{c.icon}</div>
      <div className="al-body">
        <div className="al-line">
          <span className="al-name">{c.name}</span>
          <Stars n={c.stars} />
        </div>
        <div className="tr-bar al-bar">
          <div className="tr-fill al-fill" style={{ transform: `scaleX(${frac.toFixed(3)})` }} />
          <span className="tr-count">{c.next ? `${fmt(c.units)} / ${fmt(c.next)} → ★${c.stars + 1}` : `${fmt(c.units)} • MASTERED`}</span>
        </div>
        <div className="al-facts">
          <span title="Price now">
            💰 ${c.price.toFixed(c.price < 10 ? 2 : 0)}
            {c.bonus > 0 && <b className="al-bonus"> +{c.bonus}%</b>}
          </span>
          <span title="Grow time">⏱ {mmss(c.grow)}</span>
          <span title="Grain per cell">🌾 ×{c.yield}</span>
          <span title="Seed per cell">🌱 {c.seed ? `$${c.seed}` : 'free'}</span>
          <span title="Fields harvested">🚜 {fmt(c.fields)}</span>
        </div>
      </div>
    </div>
  );
}

export function AlmanacTab({ m }: { m: MetaHud }) {
  const a = m.almanac;
  if (!a.unlocked) {
    return (
      <div className="ms-locked">
        <div className="ms-locked-ico">📖</div>
        <div>
          The Crop Almanac opens at <b>farm level {a.level}</b>
        </div>
        <div className="ms-hint">Master each crop: every star makes it sell for 10% more, forever.</div>
      </div>
    );
  }
  return (
    <div className="al-tab">
      <div className="al-intro">
        <b>
          ★ {a.stars} / {a.maxStars}
        </b>{' '}
        mastery • stars at 1k, 10k, 100k, 1M and 10M harvested • each is <b>+{Math.round(ALMANAC.bonus * 100)}% price</b> on that crop
      </div>
      {a.crops.map((c) => (
        <CropPage key={c.id} c={c} />
      ))}
    </div>
  );
}

/** "📖 Almanac" over the house; pinned to the screen edge while it is new. */
export function AlmanacLabel({ ctx }: PanelProps) {
  const m = useMeta();
  const l = m.almanacLabel;
  // the trophy button's badge + Almanac tab already say NEW: no edge pill on top
  const ref = useCallback((el: HTMLElement | null) => ctx.fx.anchors.bind('almanac', el, 'free'), [ctx]);
  if (!l.show) return null;
  return (
    <div ref={ref} className="anchor">
      <div className={`al-label ${l.locked ? 'locked' : ''} ${l.fresh ? 'fresh' : ''}`}>
        <span className="al-label-ico">📖</span>
        <span className="al-label-txt">Almanac</span>
        <span className="al-label-sub">{l.locked ? `🔒 L${l.level}` : l.fresh ? 'NEW!' : `★ ${l.stars}`}</span>
        <span className="ring-arrow" />
      </div>
    </div>
  );
}
