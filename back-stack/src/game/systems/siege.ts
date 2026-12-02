// Sieges: five waves and a Warlord, on demand. Runtime only: a reload simply
// ends it. Nothing is stolen and losing costs nothing.
import type * as THREE from 'three';
import { CHESTS } from '../config';
import { BUILDINGS } from '../world/layout';
import { MAX_RANK, SIEGE, siegeDmgMul, siegeElites, siegeHpMul, siegeReward, times, type SiegeReward } from '../war';
import type { HudForge } from './war';
import type { Game } from '../Game';

type Phase = 'break' | 'wave' | 'warlord' | 'over';

export interface HudSiege {
  rank: number;
  /** 1-5; 6 is the Warlord. */
  wave: number;
  waves: number;
  /** Seconds left in all. */
  secs: number;
  lives: number;
  /** Seconds until the next wave, 0 while one is on. */
  next: number;
  boss: { hp: number; max: number } | null;
}

export interface HudSiegeEnd {
  won: boolean;
  rank: number;
  first: boolean;
  marks: number;
  dust: number;
  chests: { icon: string; name: string; n: number } | null;
  why: string;
}

export interface WarView {
  marks: number;
  best: number;
  rank: number;
  max: number;
  hp: string;
  dmg: string;
  elites: number;
  reward: SiegeReward & { icon: string; name: string };
  /** Why it can't start right now. */
  blocked: string | null;
  /** The horn itself: built and usable this season. */
  ready: boolean;
  active: { rank: number; wave: number; waves: number } | null;
  forge: HudForge[];
}

export class Siege {
  active = false;
  rank = 0;
  wave = 0;
  kos = 0;
  /** Seconds since the horn. */
  t = 0;
  private phase: Phase = 'break';
  private breakT = 0;
  private sel = 0;
  private hudSig = '';
  private hudRow: HudSiege | null = null;

  constructor(private g: Game) {}

  /** Two arrow towers (nobody asks for them in a No Towers season). */
  private get towersOk(): boolean {
    const u = this.g.save.unlocks;
    return this.g.season.vow('noTowers') || (!!u.tower0?.done && !!u.tower1?.done);
  }

  /** The horn stands: two arrow towers, the North Wall, and waves survived. */
  get available(): boolean {
    const s = this.g.save;
    const u = s.unlocks;
    return this.towersOk && !!u.wallN?.done && (s.meta.siege.best > 0 || Math.max(s.wave, s.meta.bestWave) >= SIEGE.minWave);
  }

  /** The War tab: stays once there is something in it, season after season. */
  get unlocked(): boolean {
    const m = this.g.save.meta.siege;
    return m.best > 0 || m.marks > 0 || this.available;
  }

  get maxRank(): number {
    return Math.min(MAX_RANK, this.g.save.meta.siege.best + 1);
  }

  get selected(): number {
    const r = this.sel || this.maxRank;
    return Math.max(1, Math.min(this.maxRank, r));
  }

  select(rank: number): void {
    this.sel = Math.max(1, Math.min(this.maxRank, Math.floor(rank)));
    this.g.sfx.pop();
    this.g.hub.refresh();
  }

  blocked(): string | null {
    const g = this.g;
    if (!this.available) return g.save.unlocks.wallN?.done && this.towersOk ? `Survive wave ${SIEGE.minWave} first` : g.season.vow('noTowers') ? 'Build the North Wall' : 'Build two arrow towers and the North Wall';
    if (this.active) return 'A siege is on';
    if (g.finale) return 'Not during the Elder Dragon';
    if (g.dragon.active) return 'Not while a dragon is here';
    if (g.combat.waveActive) return 'Finish this wave first';
    if (g.player.dead > 0) return 'Catch your breath first';
    if (Math.hypot(g.player.pos.x, g.player.pos.z) > 16) return 'Go back to camp to blow the horn';
    return null;
  }

  start(rank = this.selected): boolean {
    const g = this.g;
    if (this.blocked() || rank < 1 || rank > this.maxRank) {
      g.sfx.deny();
      return false;
    }
    this.sel = rank === this.maxRank ? 0 : rank;
    this.active = true;
    this.rank = rank;
    this.wave = 0;
    this.kos = 0;
    this.t = 0;
    this.phase = 'break';
    this.breakT = SIEGE.firstBreak;
    g.combat.openSiege({ n: SIEGE.baseWave, hpMul: siegeHpMul(rank), dmgMul: siegeDmgMul(rank), siege: true });
    g.hub.close();
    g.player.hp = g.maxHp;
    g.sfx.horn();
    g.shake(0.4);
    const f = BUILDINGS.horn;
    g.particles.burst(f.x, 1, f.z, { count: 40, color: [0xff7a59, 0xffc93c, 0xffffff], speed: 6, up: 8, size: 0.16, life: 1.1 });
    g.toast(`📯 Siege rank ${rank} begins!`);
    g.persist();
    return true;
  }

  /** Give up: the attackers leave. */
  retreat(): void {
    if (!this.active || this.phase === 'over') return;
    this.g.hub.close();
    this.lose('You called it off');
  }

  update(dt: number): void {
    if (!this.active) return;
    const g = this.g;
    if (this.phase === 'over') {
      // outside every enemy loop: now it's safe to clear the field
      this.active = false;
      g.combat.closeSiege();
      g.war.lock();
      return;
    }
    this.t += dt;
    if (this.t >= SIEGE.limit) return this.lose('Out of time');
    if (this.phase !== 'break') return;
    const was = this.breakT;
    this.breakT -= dt;
    if (this.breakT <= 3 && this.breakT > 0 && Math.ceil(was) !== Math.ceil(this.breakT)) g.sfx.tick();
    if (this.breakT > 0) return;
    this.wave++;
    if (this.wave <= SIEGE.waves) {
      this.phase = 'wave';
      g.combat.siegeWave(siegeElites(this.rank));
      g.toast(`⚔️ Siege wave ${this.wave} of ${SIEGE.waves}`);
    } else {
      this.phase = 'warlord';
      g.combat.siegeWarlord();
      g.toast('👹 THE WARLORD! Step out of the red circles');
      g.shake(0.6);
    }
  }

  /** Every attacker of the wave is gone (asked every frame by Combat). */
  onFieldClear(): void {
    if (this.phase !== 'wave') return;
    this.phase = 'break';
    this.breakT = SIEGE.breakTime;
    const g = this.g;
    g.sfx.unlock2();
    if (this.wave < SIEGE.waves) g.toast(`Wave ${this.wave} of ${SIEGE.waves} beaten! Refill the towers`);
    g.react(2, 'siegeWave');
  }

  onKnockout(): void {
    if (!this.active || this.phase === 'over') return;
    this.kos++;
    if (this.kos >= SIEGE.knockouts) this.lose('Knocked out three times');
    else this.g.toast(`💫 Knocked out! ${SIEGE.knockouts - this.kos} ${SIEGE.knockouts - this.kos === 1 ? 'life' : 'lives'} left`);
  }

  /** Back on your feet in a siege: a shockwave clears some room. */
  onRespawn(): void {
    if (this.active && this.phase !== 'over') this.g.combat.repel(this.g.player.pos, 6);
  }

  onWarlordDown(pos: THREE.Vector3, byPlayer: boolean, crit: boolean): void {
    if (!this.active || this.phase === 'over') return;
    const g = this.g;
    const m = g.save.meta.siege;
    const r = siegeReward(this.rank, m.best);
    // everything goes into the save before any of it is shown
    this.over();
    m.best = Math.max(m.best, this.rank);
    m.marks += r.marks;
    g.save.meta.dust = Math.min(1e9, g.save.meta.dust + r.dust);
    g.save.stats.sieges++;
    const n = g.relics.warChests();
    g.relics.addChest(r.chest, n);
    this.sel = 0;
    g.persist();
    g.sfx.unlock2();
    g.sfx.jackpot();
    g.shake(0.8);
    g.feel.bossDown(pos, byPlayer, crit);
    g.react(r.first && this.rank % 5 === 0 ? 5 : 4, 'siege', pos);
    g.particles.burst(pos.x, 1.6, pos.z, { count: 80, color: [0xffc93c, 0xffe27a, 0xffffff, 0xc0202f], speed: 8, up: 10, size: 0.18, life: 1.5, gravity: 10 });
    g.toast(`🏅 Siege rank ${this.rank} broken! +${r.marks} marks`);
    g.relics.announce(r.chest, n);
    const c = CHESTS[r.chest];
    this.show({ won: true, rank: this.rank, first: r.first, marks: r.marks, dust: r.dust, chests: { icon: c.icon, name: c.name, n }, why: '' }, 2.2);
  }

  private lose(why: string): void {
    const g = this.g;
    const cleared = this.phase === 'warlord' ? SIEGE.waves : this.phase === 'wave' ? this.wave - 1 : this.wave;
    this.over();
    g.save.meta.siege.marks += cleared;
    g.persist();
    g.sfx.deny();
    this.show({ won: false, rank: this.rank, first: false, marks: cleared, dust: 0, chests: null, why }, 1.2);
  }

  private over(): void {
    this.phase = 'over';
    const s = this.g.save;
    s.waveTimer = Math.max(SIEGE.after, s.waveTimer);
  }

  private show(end: HudSiegeEnd, delay: number): void {
    this.g.addTimer(delay, () => this.g.hud.set({ siegeEnd: end }));
  }

  closeEnd(again: boolean): void {
    this.g.hud.set({ siegeEnd: null });
    if (again) this.g.hub.open('war');
  }

  /** Same object back while nothing changed. */
  hud(): HudSiege | null {
    if (!this.active || this.phase === 'over') return null;
    const boss = this.phase === 'warlord' ? this.g.combat.warlord() : null;
    const secs = Math.max(0, Math.ceil(SIEGE.limit - this.t));
    const next = this.phase === 'break' ? Math.max(0, Math.ceil(this.breakT)) : 0;
    const wave = this.phase === 'break' ? this.wave + 1 : this.wave;
    const hp = boss ? Math.ceil(boss.hp) : 0;
    const sig = `${this.rank}|${wave}|${secs}|${this.kos}|${next}|${hp}`;
    if (sig !== this.hudSig || !this.hudRow) {
      this.hudSig = sig;
      this.hudRow = { rank: this.rank, wave, waves: SIEGE.waves, secs, lives: SIEGE.knockouts - this.kos, next, boss: boss ? { hp, max: boss.maxHp } : null };
    }
    return this.hudRow;
  }

  view(): WarView {
    const m = this.g.save.meta.siege;
    const rank = this.selected;
    const reward = siegeReward(rank, m.best);
    const c = CHESTS[reward.chest];
    return {
      marks: m.marks,
      best: m.best,
      rank,
      max: this.maxRank,
      hp: times(siegeHpMul(rank)),
      dmg: times(siegeDmgMul(rank)),
      elites: siegeElites(rank),
      reward: { ...reward, icon: c.icon, name: c.name },
      blocked: this.blocked(),
      ready: this.available,
      active: this.active && this.phase !== 'over' ? { rank: this.rank, wave: Math.max(1, Math.min(SIEGE.waves + 1, this.wave)), waves: SIEGE.waves } : null,
      forge: this.g.war.forgeView(),
    };
  }
}
