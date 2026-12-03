// What higher Elder tiers add to the season finale: a ring of fire while it
// stands on the ground, two Goblin Kings, and a healing roar you have to break.
import { TRICKS } from '../vows';
import type { Dragon } from './dragon';
import type { Game } from '../Game';

const { ring: RING, kings: KINGS, roar: ROAR, towers: TOWERS } = TRICKS;

export class ElderTricks {
  tier = 0;
  /** Seconds it has stood on the ground (this landing). */
  private ground = 0;
  private burnT = 0;
  private towerDealt = 0;
  private called = false;
  private roared = false;
  /** Seconds into the roar (-1 = none) and hits taken during it. */
  private roar = -1;
  private hits = 0;

  constructor(private g: Game, private d: Dragon) {}

  start(tier: number): void {
    this.tier = tier;
    this.ground = this.burnT = this.towerDealt = this.hits = 0;
    this.called = this.roared = false;
    this.roar = -1;
  }

  /** Its HP grew by this factor: so does the towers' share. */
  grow(k: number): void {
    this.towerDealt *= k;
  }

  /** Hits left to break the roar (0 = not roaring). */
  get left(): number {
    return this.roar >= 0 ? Math.max(1, ROAR.hits - this.hits) : 0;
  }

  /** Damage that gets through. */
  limit(dmg: number, byPlayer: boolean): number {
    if (byPlayer || this.tier < TOWERS.at) return dmg;
    const left = Math.max(0, this.d.maxHp * TOWERS.share - this.towerDealt);
    const n = Math.min(dmg, left);
    this.towerDealt += n;
    return n;
  }

  onHit(byPlayer: boolean): void {
    const { g, d } = this;
    if (!this.called && this.tier >= KINGS.at && d.hp <= d.maxHp * KINGS.below) {
      this.called = true;
      g.toast('👑 Two Goblin Kings come to its aid!');
      g.combat.elderKings(d.pos.x, d.pos.z, d.maxHp * KINGS.hp);
    }
    if (!byPlayer || this.roar < 0) return;
    this.hits++;
    if (this.hits < ROAR.hits) {
      g.overlayText(d.pos, `${ROAR.hits - this.hits}`, 'big', 4);
      return;
    }
    this.roar = -1;
    g.overlayText(d.pos, 'ROAR BROKEN!', 'big', 4);
    g.sfx.unlock2();
    g.shake(0.3);
    g.particles.burst(d.pos.x, 2, d.pos.z, { count: 30, color: [0xffffff, 0xffc21a], speed: 6, up: 6, size: 0.15, life: 0.8 });
  }

  update(dt: number): void {
    const { g, d } = this;
    if (!d.landed || d.alt > 0.5) {
      this.ground = 0;
      this.roared = false;
      this.roar = -1;
      return;
    }
    this.ground += dt;
    if (this.tier >= RING.at) this.fire(dt);
    if (this.tier < ROAR.at) return;
    if (this.roar < 0) {
      if (this.roared || this.ground < ROAR.after) return;
      this.roared = true;
      this.roar = 0;
      this.hits = 0;
      g.sfx.horn();
      g.toast(`💚 It heals itself: hit it ${ROAR.hits} times!`);
    }
    this.roar += dt;
    g.combat.rings.danger(d.pos.x, d.pos.z, 2.6, this.roar / ROAR.secs, 0x4dff88);
    if (Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2;
      g.particles.burst(d.pos.x + Math.cos(a) * 2, 0.4, d.pos.z + Math.sin(a) * 2, { count: 1, color: [0x4dff88, 0xd6ffe2], speed: 0.4, up: 4, size: 0.16, life: 0.9, gravity: -1 });
    }
    if (this.roar < ROAR.secs) return;
    this.roar = -1;
    d.heal(d.maxHp * ROAR.heal);
    g.overlayText(d.pos, 'HEALED!', 'bad', 4);
    g.sfx.deny();
  }

  /** A band of fire around it: stay close or well away. */
  private fire(dt: number): void {
    const { g, d } = this;
    const { x, z } = d.pos;
    const hot = this.ground >= RING.warn;
    const col = hot ? 0xff5a1f : 0xffc21a;
    g.combat.rings.ring(x, z, RING.inner, col);
    g.combat.rings.ring(x, z, RING.outer, col);
    if (!hot) return;
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = RING.inner + Math.random() * (RING.outer - RING.inner);
      g.particles.burst(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, { count: 2, color: [0xff6a00, 0xffc93c, 0xff2a00], speed: 0.7, up: 3.4, size: 0.2, life: 0.6, gravity: -1 });
    }
    this.burnT -= dt;
    if (this.burnT > 0) return;
    this.burnT = RING.tick;
    const r = Math.hypot(g.player.pos.x - x, g.player.pos.z - z);
    if (r > RING.inner && r < RING.outer) g.hurtPlayer(RING.dmg, d.pos);
  }
}
