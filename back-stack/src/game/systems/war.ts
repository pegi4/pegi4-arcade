// Called waves (Rush), elite dust and the War Forge's permanent bonuses.
import { lifetime } from '../state';
import { AFFIX, AFFIXES, CALL, FORGE, FORGE_BY_ID, type Affix, type ForgeId, WAVE_DUST_MAX, eliteDust, forgeCost, rushDust } from '../war';
import type { Game } from '../Game';

/** Elites explain themselves with a message until this many have fallen. */
const TAUGHT = 25;

export interface HudForge {
  id: ForgeId;
  icon: string;
  label: string;
  level: number;
  max: number;
  desc: string;
  /** Marks for the next level (null at the top). */
  cost: number | null;
}

export class War {
  /** CALL stays locked this long (so a tap meant for something else can't call). */
  private lockT = CALL.lockout;
  private seen = new Set<Affix>();

  constructor(private g: Game) {}

  // ---- calling waves

  update(dt: number): void {
    if (this.lockT > 0) this.lockT -= dt;
  }

  lock(): void {
    this.lockT = CALL.lockout;
  }

  /** Waves can be called from here on (the button exists). */
  get callable(): boolean {
    const g = this.g;
    return g.save.wave + 1 >= CALL.from && !g.combat.waveActive && !g.siege.active && !g.finale && !g.dragon.active;
  }

  get canCall(): boolean {
    return this.callable && this.lockT <= 0;
  }

  get maxRush(): number {
    return CALL.maxRush + this.g.atlas.rush;
  }

  /** CALL: the next wave comes now; calling early builds Rush. */
  call(): boolean {
    const g = this.g;
    const s = g.save;
    if (!this.canCall) {
      g.sfx.deny();
      return false;
    }
    const early = s.waveTimer >= CALL.early;
    if (early) s.rush = Math.max(s.rush, Math.min(this.maxRush, s.rush + 1));
    s.stats.calls++;
    g.record('rush', s.rush);
    // no early credit left over for a reload
    s.waveTimer = 0;
    g.combat.startWave(true);
    g.persist();
    if (early) {
      g.toast(`📯 Rush ${s.rush}: wave chest +${Math.round(s.rush * CALL.chestPerRush * 100)}%, more elites`);
      g.sfx.combo(s.rush);
    }
    return true;
  }

  /** The timer ran out: the Rush is over. */
  timedOut(): void {
    this.g.save.rush = 0;
  }

  /** A wave ended: what it pays (dust goes into the save here) and what it does to the Rush. */
  settleWave(clean: boolean, elites: number): { chestMul: number; dust: number } {
    const s = this.g.save;
    const chestMul = (1 + s.rush * CALL.chestPerRush) * this.g.atlas.chest;
    if (!clean) s.rush = Math.floor(s.rush / 2);
    const dust = Math.min(WAVE_DUST_MAX, eliteDust(elites) * this.g.atlas.eliteDust + rushDust(s.rush));
    s.meta.dust = Math.min(1e9, s.meta.dust + dust);
    this.lock();
    return { chestMul, dust };
  }

  // ---- elites

  randomAffix(): Affix {
    return AFFIXES[Math.floor(Math.random() * AFFIXES.length)];
  }

  /** An elite shows up: tell what it does, once per session and only while they're new. */
  introduce(a: Affix): void {
    if (this.seen.has(a) || lifetime(this.g.save, 'elites') >= TAUGHT) return;
    this.seen.add(a);
    const d = AFFIX[a];
    this.g.toast(`${d.icon} Elite ${d.name}: ${d.tip}`);
  }

  // ---- War Forge

  private val(id: ForgeId): number {
    return FORGE_BY_ID[id].at(this.g.save.meta.siege.forge[id]);
  }
  /** Player damage to enemies, bosses and dragons (never nodes), Elder tiers included. */
  blade(): number {
    return this.val('blade') * this.g.season.damage;
  }
  armor(): number {
    return this.val('armor');
  }
  /** Damage the player takes. */
  plate(): number {
    return 1 - this.val('plate') / 100;
  }
  towers(): number {
    return this.val('arrow');
  }
  /** Ammo per shot. */
  ammo(): number {
    return 1 - this.val('quarter') / 100;
  }

  buy(id: ForgeId): boolean {
    const g = this.g;
    const m = g.save.meta.siege;
    const cost = forgeCost(FORGE_BY_ID[id], m.forge[id]);
    if (cost === null || m.marks < cost) {
      g.sfx.deny();
      return false;
    }
    m.marks -= cost;
    m.forge[id]++;
    if (id === 'armor' && g.player.dead <= 0) g.player.hp = Math.min(g.maxHp, g.player.hp + FORGE_BY_ID.armor.at(1));
    g.persist();
    g.sfx.upgrade();
    g.feel.haptic('reveal');
    g.hub.refresh();
    g.syncHud(true);
    return true;
  }

  /** Something in the forge can be bought right now. */
  affordable(): boolean {
    const m = this.g.save.meta.siege;
    return FORGE.some((d) => (forgeCost(d, m.forge[d.id]) ?? Infinity) <= m.marks);
  }

  forgeView(): HudForge[] {
    const m = this.g.save.meta.siege;
    return FORGE.map((d) => {
      const l = m.forge[d.id];
      const cost = forgeCost(d, l);
      return { id: d.id, icon: d.icon, label: d.label, level: l, max: d.max, desc: `${[l ? d.show(d.at(l)) : '', cost === null ? '' : d.show(d.at(l + 1))].filter(Boolean).join(' → ')} ${d.what}`, cost };
    });
  }
}
