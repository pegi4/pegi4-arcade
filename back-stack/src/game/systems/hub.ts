// The Kingdom hub: one button, one tabbed window for every long-term system.
// To add a tab: add its view type to KingdomViews, an entry to TABS (in
// display order) and a panel to PANELS in ui/Kingdom.tsx. Tabs whose `open`
// is false stay hidden, and the button itself only appears once a tab is open.
import { RECORD_KEYS, type SaveData, lifetime } from '../state';
import { fmt } from '../util';
import type { CrewView } from './crew';
import type { OrdersView } from './orders';
import { RECORD_LABEL } from './records';
import type { RelicsView } from './relics';
import type { RenownView } from './renown';
import type { WarView } from './siege';
import type { SpireView } from './spire';
import type { HudAchievement } from './trophies';
import type { Game } from '../Game';

export interface HubRow {
  icon: string;
  label: string;
  value: string;
}

export interface KingdomViews {
  relics: RelicsView;
  regions: RenownView;
  crew: CrewView;
  war: WarView;
  spire: SpireView;
  orders: OrdersView;
  records: { records: HubRow[]; life: HubRow[]; near: HudAchievement[]; trophies: { done: number; known: number } };
}
export type KingdomTab = keyof KingdomViews;

interface TabDef<K extends KingdomTab> {
  id: K;
  icon: string;
  label: string;
  /** Unlocked and has something to show. */
  open: (g: Game) => boolean;
  /** Things waiting for the player (shown on the tab). */
  badge?: (g: Game) => number;
  view: (g: Game) => KingdomViews[K];
}

const TABS: { [K in KingdomTab]: TabDef<K> } = {
  relics: {
    id: 'relics',
    icon: '🗝️',
    label: 'Relics',
    open: (g) => g.relics.unlocked,
    badge: (g) => unopened(g.save),
    view: (g) => g.relics.view(),
  },
  regions: {
    id: 'regions',
    icon: '🗺️',
    label: 'Regions',
    open: (g) => g.renown.unlocked,
    badge: (g) => g.renown.awake,
    view: (g) => g.renown.view(),
  },
  crew: {
    id: 'crew',
    icon: '👷',
    label: 'Crew',
    open: (g) => g.save.workers.length > 0 || g.save.meta.seasons > 0,
    view: (g) => g.workers.crew.view(),
  },
  war: {
    id: 'war',
    icon: '⚔️',
    label: 'War',
    open: (g) => g.siege.unlocked,
    view: (g) => g.siege.view(),
  },
  spire: {
    id: 'spire',
    icon: '🗼',
    label: 'Spire',
    open: (g) => g.spire.founded,
    view: (g) => g.spire.view(),
  },
  orders: {
    id: 'orders',
    icon: '📋',
    label: 'Orders',
    open: (g) => g.orders.open,
    badge: (g) => (g.orders.choosing ? 1 : 0),
    view: (g) => g.orders.view(),
  },
  records: {
    id: 'records',
    icon: '📜',
    label: 'Records',
    open: (g) => g.save.meta.seasons > 0 || !!g.save.unlocks.quarry?.done,
    view: (g) => recordsView(g),
  },
};
const ORDER = Object.keys(TABS) as KingdomTab[];

export interface HudKingdom {
  tab: KingdomTab;
  tabs: Array<{ id: KingdomTab; icon: string; label: string; badge: number }>;
  /** Only the open tab's data is built. */
  views: Partial<KingdomViews>;
}

export function unopened(s: SaveData): number {
  let n = 0;
  for (const c of s.meta.chests) n += c;
  return n;
}

function recordsView(g: Game): KingdomViews['records'] {
  const s = g.save;
  const row = (icon: string, label: string, n: number): HubRow => ({ icon, label, value: fmt(Math.floor(n)) });
  // anything still at zero stays hidden, so later systems don't spoil themselves
  const records = RECORD_KEYS.filter((k) => (s.meta.records[k] ?? 0) >= 1).map((k) => row(RECORD_LABEL[k].icon, RECORD_LABEL[k].label, s.meta.records[k]!));
  const life = [
    row('⭐', 'Stars', s.meta.stars),
    row('🌅', 'Seasons finished', s.meta.seasons),
    row('⚔️', 'Best wave', Math.max(s.meta.bestWave, s.wave)),
    row('📯', 'Best siege rank', s.meta.siege.best),
    row('💰', 'Gold earned', lifetime(s, 'earned')),
    row('🪓', 'Trees felled', lifetime(s, 'felled')),
    row('🏪', 'Items sold', lifetime(s, 'sold')),
    row('🧱', 'Bricks sold', lifetime(s, 'bricks')),
    row('💎', 'Gems sold', lifetime(s, 'gems')),
    row('🔥', 'Gold bars smelted', lifetime(s, 'bars')),
    row('🔷', 'Runes forged', lifetime(s, 'runes')),
    row('🦪', 'Pearls collected', lifetime(s, 'pearls')),
    row('🐟', 'Fish caught', lifetime(s, 'fish')),
    row('👺', 'Goblins defeated', lifetime(s, 'kills')),
    row('👑', 'Goblin Kings defeated', lifetime(s, 'bosses')),
    row('👹', 'Elites defeated', lifetime(s, 'elites')),
    row('📣', 'Waves called', lifetime(s, 'calls')),
    row('🏅', 'Sieges broken', lifetime(s, 'sieges')),
    row('🐉', 'Dragons slain', lifetime(s, 'dragons')),
    row('🌋', 'Elder Dragons slain', s.meta.elders),
    row('✨', 'Golden nodes', lifetime(s, 'golden')),
    row('🌟', 'Ancients felled', lifetime(s, 'ancients')),
    row('🌌', 'Star Atlas nodes', Object.keys(s.meta.atlas).length),
    row('🌟', 'North Star', s.meta.northStar),
    row('🔥', 'Best Elder tier', s.meta.elderTier),
    row('🎗️', 'Best vow points', s.meta.vowBest),
    row('👑', 'Best Mastery', s.meta.bestMastery),
    row('🗼', 'Great Spire stages', Math.max(0, s.meta.spire.stage)),
    row('🧱', 'Goods built into the Spire', lifetime(s, 'spireItems')),
    row('🏺', 'Goods offered', lifetime(s, 'offered')),
    row('🏺', 'Grand Offerings completed', lifetime(s, 'offerings')),
    row('🗝️', 'Chests opened', lifetime(s, 'chests')),
    row('💥', 'Critical hits', lifetime(s, 'crits')),
  ].filter((r) => r.value !== '0');
  return { records, life, near: g.trophies.near(3), trophies: g.trophies.tally() };
}

export class Hub {
  private tab: KingdomTab | null = null;

  constructor(private g: Game) {}

  private openTabs(): KingdomTab[] {
    return ORDER.filter((id) => TABS[id].open(this.g));
  }

  /** -1 while nothing is unlocked yet (the button stays hidden). */
  badge(): number {
    if (!ORDER.some((id) => TABS[id].open(this.g))) return -1;
    return unopened(this.g.save);
  }

  open(tab?: KingdomTab): void {
    const tabs = this.openTabs();
    if (!tabs.length) return;
    const want = tab ?? this.tab;
    this.tab = want && tabs.includes(want) ? want : tabs[0];
    this.refresh(true);
  }

  close(): void {
    this.g.hud.set({ kingdom: null });
  }

  /** Rebuild the open window (every second while open, and after any action in it). */
  refresh(force = false): void {
    if (!force && !this.g.hud.state.kingdom) return;
    const tabs = this.openTabs();
    if (!tabs.length) return this.close();
    const tab = this.tab && tabs.includes(this.tab) ? this.tab : tabs[0];
    this.tab = tab;
    this.g.hud.set({
      kingdom: {
        tab,
        tabs: tabs.map((id) => ({ id, icon: TABS[id].icon, label: TABS[id].label, badge: TABS[id].badge?.(this.g) ?? 0 })),
        views: { [tab]: TABS[tab].view(this.g) },
      },
    });
  }
}
