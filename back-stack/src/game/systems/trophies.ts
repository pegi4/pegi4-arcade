// Trophies at work: checked every second, paid once, kept forever. A reward is
// in the save before it is shown; a whole pile at once (an old save meeting new
// trophies) becomes a single message.
import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID, type AchievementDef, type AchievementReward } from '../achievements';
import { CHESTS } from '../config';
import type { SaveData } from '../state';
import type { Game } from '../Game';

export interface HudAchievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
  have: number;
  goal: number;
  done: boolean;
  gold: number;
  stars: number;
  dust: number;
  /** Chest icon ('' without one). */
  chest: string;
}

export interface HudTrophies {
  list: HudAchievement[];
  /** Almost there: the unfinished ones closest to done. */
  near: HudAchievement[];
  /** Not shown yet. */
  hidden: number;
}

const GAP = 1.6;
/** This many at once are told in one go. */
const BULK = 4;

export class Trophies {
  open = false;
  private t = 2;
  private gap = 0;
  private queue: string[] = [];

  constructor(private g: Game) {}

  update(dt: number): void {
    const s = this.g.save;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 1;
      for (const a of ACHIEVEMENTS) {
        if (s.meta.achievements[a.id] || this.queue.includes(a.id)) continue;
        if (a.metric(s) >= a.goal) this.queue.push(a.id);
      }
      if (this.open) this.refresh();
    }
    this.gap -= dt;
    if (this.gap > 0 || !this.queue.length) return;
    this.gap = GAP;
    if (this.queue.length >= BULK) this.grantAll();
    else this.grant(this.queue.shift()!);
  }

  get count(): number {
    return Object.keys(this.g.save.meta.achievements).length;
  }

  private gold(r: AchievementReward): number {
    return r.gold ? Math.round(r.gold * (1 + this.g.save.meta.seasons * 0.25)) : 0;
  }

  /** Everything but the gold. */
  private payForever(a: AchievementDef): void {
    const m = this.g.save.meta;
    m.achievements[a.id] = Date.now();
    if (a.reward.stars) m.stars += a.reward.stars;
    if (a.reward.dust) m.dust = Math.min(1e9, m.dust + a.reward.dust);
    if (a.reward.chest !== undefined) this.g.relics.addChest(a.reward.chest);
  }

  private grant(id: string): void {
    const g = this.g;
    const a = ACHIEVEMENT_BY_ID[id];
    if (!a || g.save.meta.achievements[id]) return;
    const r = a.reward;
    const gold = this.gold(r);
    this.payForever(a);
    if (gold) g.addGold(gold, g.player.pos, true);
    g.persist();
    const parts: string[] = [];
    if (gold) parts.push(`+${gold.toLocaleString('en-US')} gold`);
    if (r.stars) parts.push(`+${r.stars} ⭐`);
    if (r.dust) parts.push(`+${r.dust} dust`);
    if (r.chest !== undefined) parts.push(`${CHESTS[r.chest].icon} ${CHESTS[r.chest].name} chest`);
    g.toast(`🏆 ${a.icon} ${a.name}! ${parts.join(', ')}`);
    g.sfx.jackpot();
    g.sfx.unlock2();
    if (r.chest !== undefined) g.crates.pop();
    g.react(r.stars || (r.chest ?? 0) >= 2 ? 3 : 2, 'trophy');
    g.hud.set({ achCount: this.count });
  }

  private grantAll(): void {
    const g = this.g;
    let n = 0;
    let gold = 0;
    let stars = 0;
    let dust = 0;
    let chests = 0;
    for (const id of this.queue) {
      const a = ACHIEVEMENT_BY_ID[id];
      if (!a || g.save.meta.achievements[id]) continue;
      n++;
      gold += this.gold(a.reward);
      stars += a.reward.stars ?? 0;
      dust += a.reward.dust ?? 0;
      if (a.reward.chest !== undefined) chests++;
      this.payForever(a);
    }
    this.queue.length = 0;
    if (!n) return;
    if (gold) g.addGold(gold, g.player.pos, true);
    g.persist();
    const parts: string[] = [];
    if (gold) parts.push(`+${gold.toLocaleString('en-US')} gold`);
    if (stars) parts.push(`+${stars} ⭐`);
    if (dust) parts.push(`+${dust} dust`);
    if (chests) parts.push(`${chests} ${chests > 1 ? 'chests' : 'chest'}`);
    g.toast(`🏆 ${n} trophies recognised! ${parts.join(', ')}`);
    g.sfx.jackpot();
    if (chests) g.crates.pop();
    g.react(2, 'trophy');
    g.hud.set({ achCount: this.count });
  }

  /** The season ends: whatever waits or was crossed this very second is paid (gold would end with it). */
  settle(): void {
    const s = this.g.save;
    for (const a of ACHIEVEMENTS) if (!s.meta.achievements[a.id] && (this.queue.includes(a.id) || a.metric(s) >= a.goal)) this.payForever(a);
    this.queue.length = 0;
  }

  // ---- views

  private shown(a: AchievementDef, s: SaveData): boolean {
    return !!s.meta.achievements[a.id] || !a.show || a.show(s);
  }

  private row(a: AchievementDef): HudAchievement {
    const s = this.g.save;
    const r = a.reward;
    return { id: a.id, name: a.name, desc: a.desc, icon: a.icon, have: Math.min(a.goal, Math.floor(a.metric(s))), goal: a.goal, done: !!s.meta.achievements[a.id], gold: this.gold(r), stars: r.stars ?? 0, dust: r.dust ?? 0, chest: r.chest !== undefined ? CHESTS[r.chest].icon : '' };
  }

  /** The unfinished trophies closest to done. */
  near(n: number): HudAchievement[] {
    const s = this.g.save;
    return ACHIEVEMENTS.filter((a) => !s.meta.achievements[a.id] && this.shown(a, s))
      .map((a) => ({ a, p: a.metric(s) / a.goal }))
      .filter((x) => x.p > 0 && x.p < 1)
      .sort((x, y) => y.p - x.p)
      .slice(0, n)
      .map((x) => this.row(x.a));
  }

  /** Earned, and known about. */
  tally(): { done: number; known: number } {
    const s = this.g.save;
    let done = 0;
    let known = 0;
    for (const a of ACHIEVEMENTS) {
      if (s.meta.achievements[a.id]) done++;
      if (this.shown(a, s)) known++;
    }
    return { done, known };
  }

  view(): HudTrophies {
    const s = this.g.save;
    const list = ACHIEVEMENTS.filter((a) => this.shown(a, s)).map((a) => this.row(a));
    return { list, near: this.near(3), hidden: ACHIEVEMENTS.length - list.length };
  }

  show(open: boolean): void {
    this.open = open;
    this.g.hud.set({ achievements: open ? this.view() : null });
  }

  private refresh(): void {
    this.g.hud.set({ achievements: this.view() });
  }
}
