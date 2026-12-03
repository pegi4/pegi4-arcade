// Seasons: the vows you play under, what the stars are worth, and the New
// Season itself (the Elder Dragon to defeat, rewards, the next season's save).
// What has to be done before it: systems/ascension.ts.
import { CHESTS, ELDER, HIRE_ORDER, STARS, WORKER, starsForSeason, type UpgradeId } from '../config';
import { AWAY_SHARE, FX, MEMORY, NORTH, effStars, starPct } from '../atlas';
import { HIRES, MAX_TIER, VOW, VOWS, elderBonus, elderChests, elderDamage, elderHpMul, elderLife, elderTraits, vowMul, vowPoints, type VowId } from '../vows';
import { TRY, defaultAscend } from '../trials';
import { STAT_KEYS, defaultSave, type HudVows, type SaveData } from '../state';
import { times } from '../war';
import type { HudTrials } from './ascension';
import type { Game } from '../Game';

export interface HudPrestige {
  gain: number;
  total: number;
  earned: number;
  /** Away gold in it that counts half (0 = none). */
  away: number;
  /** Price bonus of the stars, percent, now and then. */
  starPct: number;
  nextPct: number;
  /** Past the softcap. */
  capped: boolean;
  vows: HudVows | null;
  trials: HudTrials;
  /** Looking from the menu: the pad is where the fight starts. */
  far: boolean;
  elder: {
    tier: number;
    min: number;
    max: number;
    best: number;
    hp: string;
    secs: number;
    /** Bonus stars for slaying it. */
    bonus: number;
    pct: number;
    traits: Array<{ icon: string; label: string }>;
    /** First kill of this tier. */
    first: boolean;
    chests: string;
    /** One has been slain before: the tier can be chosen. */
    known: boolean;
  };
  /** Vows for the next season (null before the first one is over). */
  next: { vows: Array<{ id: VowId; icon: string; label: string; desc: string; points: number; on: boolean }>; points: number; mul: number; best: number } | null;
}

export class Season {
  private on = {} as Record<VowId, boolean>;
  private hudRow: HudVows | null = null;
  /** Points of the vows this season is played under. */
  points = 0;
  private tierSel = -1;
  private chosen: VowId[] = [];

  constructor(private g: Game) {
    this.rebuild();
  }

  private rebuild(): void {
    const list = this.g.save.vows;
    for (const v of VOWS) this.on[v.id] = list.includes(v.id);
    this.points = vowPoints(list);
    const mine = VOWS.filter((v) => this.on[v.id]);
    this.hudRow = mine.length ? { icons: mine.map((v) => v.icon).join(''), labels: mine.map((v) => v.label).join(', '), points: this.points, mul: vowMul(this.points) } : null;
  }

  // ---- vows

  vow(id: VowId): boolean {
    return this.on[id];
  }
  /** Same object while nothing changed. */
  get vows(): HudVows | null {
    return this.hudRow;
  }
  get interval(): number {
    return this.on.swift ? VOW.interval : 1;
  }
  get regrow(): number {
    return this.on.scarce ? VOW.regrow : 1;
  }
  get back(): number {
    return this.on.heavy ? VOW.back : 1;
  }

  /** Why an upgrade can't be bought this season. */
  locked(id: UpgradeId): string | undefined {
    if ((id === 'towers' || id === 'suppliers') && this.on.noTowers) return 'No Towers vow';
    if (id === 'guards' && this.on.noTowers && this.g.save.upgrades.guards >= VOW.guards) return `No Towers vow: ${VOW.guards} guards`;
    if (this.on.thin && HIRES.has(id) && this.g.save.workers.length >= VOW.hires) return `Thin Crew vow: ${VOW.hires} helpers`;
    return undefined;
  }

  /** Upgrades a vow keeps from being maxed: Mastery doesn't wait for them. */
  excused(id: UpgradeId): boolean {
    return (id === 'towers' && this.on.noTowers) || (this.on.thin && HIRES.has(id));
  }

  // ---- what the stars are worth

  /** Everything on prices that outlives a season. */
  get lasting(): number {
    const m = this.g.save.meta;
    return (1 + effStars(m.stars, m.starK) * STARS.valuePerStar) * (1 + m.bestMastery * MEMORY.price) * (1 + m.northStar * NORTH.price);
  }

  /** The same under this season's vows (Iron Purse). */
  get price(): number {
    return this.lasting * (this.on.purse ? VOW.price : 1);
  }

  get starPct(): number {
    const m = this.g.save.meta;
    return Math.round(starPct(m.stars, m.starK));
  }

  /** Player damage to enemies and dragons from Elder tiers slain. */
  get damage(): number {
    return elderDamage(this.g.save.meta.elderTier);
  }

  /** Away gold that doesn't count towards stars. */
  private get discount(): number {
    return this.g.atlas.has('f7') ? 0 : this.g.save.stats.offlineEarned * (1 - AWAY_SHARE);
  }

  /** Stars a New Season would award right now. */
  gain(): number {
    return starsForSeason(this.g.save.stats.earned - this.discount, this.g.relics.stars() * vowMul(this.points));
  }

  /** Keep the best Mastery ever. */
  remember(): void {
    const s = this.g.save;
    s.meta.bestMastery = Math.max(s.meta.bestMastery, Math.min(MEMORY.max, s.upgrades.mastery));
  }

  // ---- the New Season window

  get maxTier(): number {
    const m = this.g.save.meta;
    return m.elders > 0 ? Math.min(MAX_TIER, m.elderTier + 1) : 0;
  }

  /** The first Elder is a gentle one; from then on tier 1 is the least. */
  get minTier(): number {
    return Math.min(1, this.maxTier);
  }

  get tier(): number {
    const t = this.tierSel >= 0 ? this.tierSel : this.g.save.meta.finaleTier;
    return Math.max(this.minTier, Math.min(this.maxTier, t));
  }

  /**
   * HP factor of the Elder. Permanent damage is mostly asked back, whatever tier is
   * picked: for strong players the low tiers are as tough as the one that fits them.
   */
  elderMul(tier: number): number {
    const g = this.g;
    const strong = Math.pow(Math.max(1, g.relics.bane() * g.war.blade()), ELDER.strong) * elderHpMul(this.minTier);
    return Math.max(elderHpMul(tier), strong) * this.mercy(tier);
  }

  /** Lost tries only soften the lowest tier: they are there so that nobody gets stuck. */
  private mercy(tier: number): number {
    return tier <= this.minTier ? this.g.ascension.mercy : 1;
  }

  /** Bonus stars for slaying the Elder at a tier. */
  bonus(tier: number): number {
    return Math.max(1, Math.round(this.gain() * elderBonus(tier)));
  }

  setTier(t: number): void {
    this.tierSel = Math.max(this.minTier, Math.min(this.maxTier, Math.floor(t)));
    this.refresh();
  }

  /** Vows can be taken from the second season on. */
  private get vowsOpen(): boolean {
    return this.g.save.meta.seasons > 0;
  }

  toggleVow(id: VowId): void {
    if (!this.vowsOpen) return;
    this.chosen = this.chosen.includes(id) ? this.chosen.filter((v) => v !== id) : VOWS.filter((v) => v.id === id || this.chosen.includes(v.id)).map((v) => v.id);
    this.refresh();
  }

  private refresh(): void {
    this.g.sfx.pop();
    const open = this.g.hud.state.prestige;
    if (open) this.g.hud.set({ prestige: this.view(open.far) });
  }

  /** `far`: not on the star pad, only looking. */
  view(far = false): HudPrestige {
    const g = this.g;
    const s = g.save;
    const m = s.meta;
    const gain = this.gain();
    const tier = this.tier;
    const points = vowPoints(this.chosen);
    const chests = elderChests(tier, m.elderTier);
    const royal = CHESTS[2];
    return {
      gain,
      total: m.stars + gain,
      earned: Math.floor(s.stats.earned),
      away: Math.floor(this.discount > 0 ? s.stats.offlineEarned : 0),
      starPct: Math.round(starPct(m.stars, m.starK)),
      nextPct: Math.round(starPct(m.stars + gain, m.starK)),
      capped: m.stars + gain > m.starK,
      vows: this.hudRow,
      trials: g.ascension.view(),
      far,
      elder: { known: m.elders > 0, tier, min: this.minTier, max: this.maxTier, best: m.elderTier, hp: times(this.elderMul(tier)), secs: elderLife(tier), bonus: this.bonus(tier), pct: Math.round(elderBonus(tier) * 100), traits: elderTraits(tier), first: tier > m.elderTier, chests: `${royal.icon} ${chests > 1 ? `${chests} Royal chests` : 'Royal chest'}` },
      next: this.vowsOpen ? { vows: VOWS.map((v) => ({ id: v.id, icon: v.icon, label: v.label, desc: v.desc, points: v.points, on: this.chosen.includes(v.id) })), points, mul: vowMul(points), best: m.vowBest } : null,
    };
  }

  // ---- the finale

  /** "Challenge the Elder Dragon": only defeating it starts the New Season. */
  begin(): void {
    const g = this.g;
    const s = g.save;
    if (g.ascension.blocked()) {
      g.sfx.deny();
      return;
    }
    const tier = this.tier;
    g.finale = true;
    // committed: leaving the page from here on is a lost try
    s.meta.finaleState = 1;
    s.meta.finaleBonus = 0;
    s.meta.finaleTier = tier;
    s.nextVows = this.vowsOpen ? [...this.chosen] : [];
    g.persist();
    g.dragon.spawnElder(s.wave, tier, (slain) => this.ended(tier, slain));
  }

  /** The Elder fell (or burned the town down: the season goes on). */
  private ended(tier: number, slain: boolean): void {
    const g = this.g;
    const s = g.save;
    const m = s.meta;
    if (m.finaleState !== 1) return;
    if (!slain) {
      g.ascension.lost();
      g.finale = false;
      g.combat.dismissKings();
      s.waveTimer = Math.max(s.waveTimer, 30);
      g.persist();
      const mercy = this.mercy(tier);
      const note = mercy < 1 ? `. Its HP drops to ${Math.round(mercy * 100)}%` : `, or pick tier ${this.minTier}: it gets weaker`;
      g.addTimer(1.5, () => g.toast(`🌋 Nothing is lost: try again in ${Math.round(TRY.cool / 60)} minutes${note}`));
      return;
    }
    const bonus = this.bonus(tier);
    m.finaleState = 2;
    m.finaleBonus = bonus;
    // everything is in the save before any of it is shown
    const first = tier > m.elderTier;
    const royal = elderChests(tier, m.elderTier);
    m.elderTier = Math.max(m.elderTier, tier);
    g.relics.addChest(2, royal);
    const vow = s.wave >= VOW.minWave ? Math.max(0, this.points - m.vowBest) : 0;
    if (vow) {
      m.vowBest = this.points;
      g.relics.addChest(0, vow);
    }
    g.persist();
    g.addTimer(1.6, () => {
      g.toast(`🌅 ASCENSION! +${bonus} bonus stars for the Elder Dragon`);
      g.relics.announce(2, royal);
      if (first) g.toast(`🗡️ Elder tier ${tier} slain: +1% damage for good`);
      if (vow) {
        g.toast(`🎗️ Vow record: ${this.points} points!`);
        g.relics.announce(0, vow);
      }
    });
    // let the moment land, then roll over into the new season
    g.addTimer(6.1, () => g.finishSeason(bonus));
  }

  /** The save the next season starts from. */
  next(bonus: number): SaveData {
    const g = this.g;
    const s = g.save;
    this.remember();
    const gain = this.gain() + bonus;
    const next = defaultSave();
    next.meta = {
      ...s.meta,
      finaleState: 0,
      finaleBonus: 0,
      // set for the new season when it loads
      ascend: defaultAscend(),
      stars: s.meta.stars + gain,
      seasons: s.meta.seasons + 1,
      lifetimeEarned: s.meta.lifetimeEarned + s.stats.earned,
      bestWave: Math.max(s.meta.bestWave, s.wave),
      perks: { ...s.meta.perks },
      life: { ...s.meta.life },
      // goods still flying to the Spire arrive in the new season
      spire: g.spire.snapshot(),
    };
    // the season's counters live on in the all-time totals
    for (const k of STAT_KEYS) next.meta.life[k] = (next.meta.life[k] ?? 0) + s.stats[k];
    next.muted = s.muted;
    next.vows = [...s.nextVows];
    next.gold = next.meta.stars * STARS.startGoldPerStar + g.perk('headstart') * 400;
    // Head Start: the season opens with helpers already hired
    const helpers = Math.min(WORKER.max, g.perk('headstart'), next.vows.includes('thin') ? VOW.hires : WORKER.max);
    next.workers = HIRE_ORDER.slice(0, helpers);
    next.upgrades.workers = helpers;
    if (g.atlas.has('f2')) for (const id of FX.roads) next.unlocks[id] = { paid: {}, done: true };
    if (g.atlas.has('f6')) Object.assign(next.upgrades, FX.oldGuard);
    return next;
  }

  debugVows(list: VowId[]): void {
    this.g.save.vows = list;
    this.rebuild();
    this.g.relics.refresh();
  }
}
