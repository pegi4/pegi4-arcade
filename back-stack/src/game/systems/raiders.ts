// Raiders with a trade: Archers, Torchers and Shamans (Brutes and zombies fight like
// the others, see combat.ts), what they shoot and throw, and the looks of everyone.
import * as THREE from 'three';
import type { HumanoidStyle } from '../entities/humanoid';
import { ARCHER, FIRE, RAIDER, SHAMAN, WALL_BLOW, type RaiderDef } from '../danger';
import { RaiderRenderer, type RaiderRig } from '../fx/raiders';
import { angleLerp, bezier, damp } from '../util';
import type { Site } from './danger';
import type { Wall } from './walls';
import type { Worker } from './workers';
import { styleOf, type Combat, type Enemy } from './combat';
import type { Game } from '../Game';

interface Shot {
  kind: 'arrow' | 'fire';
  from: THREE.Vector3;
  to: THREE.Vector3;
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  t: number;
  dur: number;
  r: number;
  dmg: number;
  smash: number;
  bash: number;
  victim: Worker | null;
  mark: Site | Wall | null;
}

const isSite = (m: Site | Wall): m is Site => 'kind' in m;

export class Raiders {
  private shots: Shot[] = [];
  private renderer: RaiderRenderer;
  private ctrl = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private static UNIT_Z = new THREE.Vector3(0, 0, 1);
  private static ONE = new THREE.Vector3(1, 1, 1);

  constructor(private g: Game, private c: Combat) {
    this.renderer = new RaiderRenderer(g.scene, (look) => styleOf(look) as HumanoidStyle);
  }

  clear(): void {
    this.shots.length = 0;
  }

  /** Arrows and fire on their way to the player's feet (read by tests). */
  threats(out: Array<{ id: number; x: number; z: number; r: number; t: number }>): void {
    for (const s of this.shots) if (!s.victim && !s.mark) out.push({ id: -Math.round(s.to.x * 100 + s.to.z * 7), x: s.to.x, z: s.to.z, r: s.r, t: (1 - s.t) * s.dur });
  }

  /** Its turn, when it has one of its own (null: it fights like everyone else). */
  turn(e: Enemy, R: RaiderDef, dt: number, pdx: number, pdz: number, pd: number, playerOk: boolean): number | null {
    switch (e.kind) {
      case 'archer':
        return this.archer(e, R, dt, pdx, pdz, pd, playerOk);
      case 'torcher':
        return this.torcher(e, R, dt, pd, playerOk);
      case 'shaman':
        return this.shaman(e, R, dt, pdx, pdz, pd);
      default:
        return null;
    }
  }

  /** Walks there (a wall in the way stops it: combat.hold). */
  private walkTo(e: Enemy, x: number, z: number, dt: number, k = 1): number {
    e.repath -= dt;
    if (e.repath <= 0 || !e.path.length) {
      e.repath = 0.7;
      this.c.route(e, x, z);
    }
    const v = e.speed;
    e.speed = v * k;
    this.c.walk(e, dt);
    e.speed = v;
    return Math.min(1, 0.8 * k);
  }

  /** Straight away from the player. */
  private backOff(e: Enemy, pdx: number, pdz: number, pd: number, k: number, dt: number): number {
    const l = pd || 1;
    const sp = e.speed * k * dt;
    // sideways when cornered
    const x = e.pos.x;
    const z = e.pos.z;
    this.g.moveAgent(e.pos, x - (pdx / l) * sp, z - (pdz / l) * sp, 0.35, null);
    if (Math.abs(e.pos.x - x) + Math.abs(e.pos.z - z) < sp * 0.3) {
      const side = e.id % 2 ? 1 : -1;
      this.g.moveAgent(e.pos, x - (pdz / l) * sp * side, z + (pdx / l) * sp * side, 0.35, null);
    }
    e.yaw = angleLerp(e.yaw, Math.atan2(-pdx, -pdz), damp(10, dt));
    e.path.length = 0;
    return 1;
  }

  private face(e: Enemy, x: number, z: number, dt: number): void {
    e.yaw = angleLerp(e.yaw, Math.atan2(x - e.pos.x, z - e.pos.z), damp(11, dt));
  }

  // ---- Archer

  private archer(e: Enemy, R: RaiderDef, dt: number, pdx: number, pdz: number, pd: number, playerOk: boolean): number | null {
    const g = this.g;
    const p = g.player;
    if (e.wind > 0) {
      e.wind += dt;
      if (e.victim) {
        e.aimX = e.victim.pos.x;
        e.aimZ = e.victim.pos.z;
      } else if (!e.mark && e.wind < R.wind * 0.75 && playerOk) {
        // leads you a little: a change of direction is enough
        const air = 0.25 + pd / ARCHER.speed;
        e.aimX = p.pos.x + Math.max(-2.5, Math.min(2.5, p.vel.x * air * 0.6));
        e.aimZ = p.pos.z + Math.max(-2.5, Math.min(2.5, p.vel.z * air * 0.6));
      }
      this.face(e, e.aimX, e.aimZ, dt);
      if (e.wind >= R.wind) this.loose(e, R);
      return 0;
    }
    // runs from whoever comes close, but not for ever
    if (playerOk && pd < ARCHER.near && e.kite < ARCHER.flee) {
      e.kite += dt;
      if (e.kite >= ARCHER.flee) e.kite = ARCHER.flee + ARCHER.stand;
      if (e.state !== 'bash') return this.backOff(e, pdx, pdz, pd, R.rush, dt);
    } else if (e.kite > 0) {
      e.kite -= dt * (e.kite > ARCHER.flee ? 1 : 0.5);
      if (e.kite <= ARCHER.flee && e.kite > ARCHER.flee - 0.1) e.kite = 0;
    }
    const site = e.site && !e.site.broken ? e.site : g.danger.heart;
    const sd = Math.hypot(site.x - e.pos.x, site.z - e.pos.z) - site.r;
    if (e.cool <= 0) {
      e.look -= dt;
      if (e.look <= 0) {
        e.look = 0.25;
        e.victim = null;
        e.mark = null;
        if (playerOk && pd < ARCHER.range && this.drawing() < ARCHER.draws) {
          e.aimX = p.pos.x;
          e.aimZ = p.pos.z;
          e.wind = 0.001;
        } else if ((e.victim = this.helper(e, ARCHER.range - 1))) e.wind = 0.001;
        else if (sd < ARCHER.range - 2.5) {
          e.mark = site;
          e.aimX = site.x;
          e.aimZ = site.z;
          e.wind = 0.001;
        }
        if (e.wind > 0) {
          e.swingT = -1;
          return 0;
        }
      }
    } else if ((playerOk && pd < ARCHER.range - 1) || sd < ARCHER.range - 3) {
      if (e.state === 'smash') e.state = 'march';
      this.face(e, playerOk && pd < ARCHER.range ? p.pos.x : site.x, playerOk && pd < ARCHER.range ? p.pos.z : site.z, dt);
      return 0;
    }
    // behind a wall with nothing to shoot at
    if (e.state === 'bash') return null;
    return this.walkTo(e, site.x, site.z, dt);
  }

  private drawing(): number {
    let n = 0;
    for (const e of this.c.enemies) if (e.kind === 'archer' && e.wind > 0 && !e.victim && !e.mark && e.state !== 'dying') n++;
    return n;
  }

  private helper(e: Enemy, range: number): Worker | null {
    const g = this.g;
    let best: Worker | null = null;
    let bd = range * range;
    for (const w of g.workers.list) {
      if (w.dazed > 0 || g.time < w.safeUntil) continue;
      const d = (w.pos.x - e.pos.x) ** 2 + (w.pos.z - e.pos.z) ** 2;
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    return best;
  }

  private loose(e: Enemy, R: RaiderDef): void {
    const g = this.g;
    e.wind = 0;
    e.cool = R.cool * (0.85 + Math.random() * 0.4);
    const d = Math.hypot(e.aimX - e.pos.x, e.aimZ - e.pos.z);
    const from = new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 0.6, 1.0 * e.scale, e.pos.z + Math.cos(e.yaw) * 0.6);
    this.shots.push({ kind: 'arrow', from, to: new THREE.Vector3(e.aimX, e.mark ? 1.2 : 0.5, e.aimZ), pos: from.clone(), prev: from.clone(), t: 0, dur: 0.25 + d / ARCHER.speed, r: R.r + 0.3, dmg: e.dmg, smash: R.smash, bash: R.bash, victim: e.victim, mark: e.mark });
    e.victim = null;
    e.mark = null;
    if (Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) < 18) g.sfx.arrow();
  }

  // ---- Torcher

  private torcher(e: Enemy, R: RaiderDef, dt: number, pd: number, playerOk: boolean): number | null {
    const g = this.g;
    if (e.wind > 0) {
      e.wind += dt;
      this.face(e, e.aimX, e.aimZ, dt);
      if (e.wind >= R.wind) this.hurl(e, R);
      return 0;
    }
    let site = e.site;
    if (!site || site.broken || site.burn > 0) {
      e.look -= dt;
      if (e.look <= 0) {
        e.look = 0.4;
        site = e.site = this.tinder(e);
        e.path.length = 0;
      }
    }
    const goal = site && !site.broken ? site : g.danger.heart;
    const sd = Math.hypot(goal.x - e.pos.x, goal.z - e.pos.z) - goal.r;
    if (e.cool <= 0) {
      if (playerOk && pd < FIRE.atPlayer && Math.random() < dt * 1.5) return this.wind(e, null, g.player.pos.x, g.player.pos.z);
      if (sd < FIRE.range && goal.burn <= 0) return this.wind(e, goal, goal.x, goal.z);
      const w = e.state === 'bash' ? g.walls.get(e.wall) : undefined;
      if (w && !w.down) {
        const at = g.walls.nearestPoint(w, e.pos.x, e.pos.z, this.tmp);
        return this.wind(e, w, at.x, at.z);
      }
    }
    if (e.state === 'bash') {
      if (g.walls.get(e.wall)?.down !== false) return null;
      return 0;
    }
    if (sd < FIRE.range - 1) {
      this.face(e, goal.x, goal.z, dt);
      return 0;
    }
    return this.walkTo(e, goal.x, goal.z, dt);
  }

  private wind(e: Enemy, mark: Site | Wall | null, x: number, z: number): number {
    e.wind = 0.001;
    e.victim = null;
    e.mark = mark;
    e.aimX = x;
    e.aimZ = z;
    e.swingT = -1;
    return 0;
  }

  /** Something of the camp that does not burn yet, close by first. */
  private tinder(e: Enemy): Site {
    let best = this.g.danger.heart;
    let bs = Infinity;
    for (const s of this.g.danger.sites) {
      if (!s.camp || s.broken || s.burn > 0 || s.kind === 'heart') continue;
      const score = Math.hypot(s.x - e.pos.x, s.z - e.pos.z) * (0.7 + Math.random() * 0.6);
      if (score < bs) {
        bs = score;
        best = s;
      }
    }
    return best;
  }

  private hurl(e: Enemy, R: RaiderDef): void {
    const g = this.g;
    e.wind = 0;
    e.cool = R.cool * (0.85 + Math.random() * 0.4);
    const from = new THREE.Vector3(e.pos.x, 1.7 * e.scale, e.pos.z);
    const y = !e.mark ? 0.2 : isSite(e.mark) ? e.mark.h * 0.45 : 1.2;
    this.shots.push({ kind: 'fire', from, to: new THREE.Vector3(e.aimX, y, e.aimZ), pos: from.clone(), prev: from.clone(), t: 0, dur: FIRE.air, r: R.r + 0.3, dmg: e.dmg, smash: R.smash, bash: 0, victim: null, mark: e.mark });
    e.mark = null;
    if (Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) < 18) g.sfx.hurl();
  }

  // ---- Shaman

  private shaman(e: Enemy, R: RaiderDef, dt: number, pdx: number, pdz: number, pd: number): number | null {
    if (e.wind > 0) {
      e.wind += dt;
      if (e.wind >= R.wind) this.chant(e, R);
      return 0;
    }
    // the nearest fighter to stay with, and whether anyone close by needs help
    let mate: Enemy | null = null;
    let md = 45 * 45;
    let near = false;
    let hurt = false;
    for (const o of this.c.enemies) {
      if (o === e || !o.raid || o.state === 'dying' || o.kind === 'shaman') continue;
      const d = (o.pos.x - e.pos.x) ** 2 + (o.pos.z - e.pos.z) ** 2;
      if (d < md) {
        md = d;
        mate = o;
      }
      if (d < SHAMAN.range ** 2) {
        near = true;
        if (o.hp < o.maxHp * 0.95) hurt = true;
      }
    }
    // alone: one of the crowd
    if (!mate) return null;
    if (e.cool <= 0 && near && (hurt || e.look <= 0)) {
      e.wind = 0.001;
      e.look = 2;
      e.swingT = -1;
      return 0;
    }
    e.look -= dt;
    if (e.state === 'bash') {
      const w = this.g.walls.get(e.wall);
      if (!w || w.down || md > 9) {
        e.wall = null;
        e.state = 'march';
        e.path.length = 0;
      }
      return 0;
    }
    e.state = 'march';
    if (pd < SHAMAN.near) return this.backOff(e, pdx, pdz, pd, R.rush, dt);
    if (md > 3 * 3) return this.walkTo(e, mate.pos.x, mate.pos.z, dt, 1.1);
    this.face(e, mate.pos.x, mate.pos.z, dt);
    return 0;
  }

  private chant(e: Enemy, R: RaiderDef): void {
    const g = this.g;
    e.wind = 0;
    e.cool = R.cool;
    for (const o of this.c.enemies) {
      if (o === e || !o.raid || o.state === 'dying' || (o.pos.x - e.pos.x) ** 2 + (o.pos.z - e.pos.z) ** 2 > SHAMAN.range ** 2) continue;
      o.haste = SHAMAN.haste;
      if (o.hp >= o.maxHp) continue;
      o.hp = Math.min(o.maxHp, o.hp + o.maxHp * SHAMAN.heal);
      g.particles.burst(o.pos.x, 1, o.pos.z, { count: 4, color: [0x4dff88, 0xd6ffe2], speed: 0.6, up: 3, size: 0.12, life: 0.7, gravity: -1 });
    }
    g.particles.burst(e.pos.x, 1.8 * e.scale, e.pos.z, { count: 14, color: [0x4dff88, 0xd6ffe2, 0xffffff], speed: 4, up: 2, size: 0.12, life: 0.6, gravity: 0 });
    if (Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) < 18) g.sfx.chime();
  }

  // ---- shots

  update(dt: number): void {
    const g = this.g;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.t += dt / s.dur;
      if (s.victim) s.to.set(s.victim.pos.x, 0.8, s.victim.pos.z);
      s.prev.copy(s.pos);
      this.ctrl.set((s.from.x + s.to.x) / 2, Math.max(s.from.y, s.to.y) + (s.kind === 'arrow' ? 1.1 : 4.5), (s.from.z + s.to.z) / 2);
      bezier(s.from, this.ctrl, s.to, Math.min(1, s.t), s.pos);
      if (s.kind === 'fire' && Math.random() < dt * 40) g.particles.burst(s.pos.x, s.pos.y, s.pos.z, { count: 1, color: [0xff6a00, 0xffc93c], speed: 0.4, up: 0.6, size: 0.16, life: 0.4, gravity: -1 });
      if (s.t < 1) continue;
      this.shots.splice(i, 1);
      this.land(s);
    }
  }

  private land(s: Shot): void {
    const g = this.g;
    const { x, z } = s.to;
    if (s.kind === 'fire') {
      g.particles.burst(x, s.to.y + 0.1, z, { count: 20, color: [0xff6a00, 0xffc93c, 0xff2a00], speed: 4, up: 4, size: 0.17, life: 0.7, gravity: 2 });
      if (Math.hypot(x - g.player.pos.x, z - g.player.pos.z) < 18) g.sfx.fire();
    } else g.particles.burst(x, s.to.y, z, { count: 3, color: [0xffffff, 0xc58a4e], speed: 1.5, up: 1.5, size: 0.07, life: 0.3 });
    if (s.victim) {
      g.danger.strike(s.victim, s.bash);
      return;
    }
    if (s.mark) {
      const smash = s.smash * this.c.smashing;
      if (isSite(s.mark)) {
        g.danger.hurt(s.mark, smash, s.from.x, s.from.z);
        if (s.kind === 'fire' && s.mark.kind !== 'heart') g.danger.ignite(s.mark);
      } else g.walls.damage(s.mark, smash * WALL_BLOW, this.tmp.copy(s.to));
      return;
    }
    const p = g.player;
    if (p.dead <= 0 && Math.hypot(p.pos.x - x, p.pos.z - z) < s.r) g.hurtPlayer(s.dmg, s.from);
  }

  // ---- drawing

  render(): void {
    const g = this.g;
    const r = this.renderer;
    r.begin(g.camera);
    const rings = this.c.rings;
    // they catch the moonlight
    const pale = 1 + g.night.level * 1.1;
    for (const e of this.c.enemies) {
      if (!e.body) continue;
      if (e.kind === 'zombie') e.body.material.color.setRGB(pale * 0.92, pale, pale * 0.95);
      if (e.state === 'dying' && e.rise <= 0 && e.dieT > 0.45) continue;
      if (!r.push(e.body)) continue;
      if (e.state !== 'dying') {
        if (e.haste > 0) rings.ring(e.pos.x, e.pos.z, 0.55 * e.scale, 0x4dff88);
        this.lights(e, e.body);
      } else if (e.rise > 0) this.eyes(e, 0.4);
    }
    for (const s of this.shots) {
      if (s.kind === 'arrow') {
        this.tmp.copy(s.pos).sub(s.prev);
        if (this.tmp.lengthSq() < 1e-8) this.tmp.copy(s.to).sub(s.from);
        this.q.setFromUnitVectors(Raiders.UNIT_Z, this.tmp.normalize());
        g.items.pushMatrix('arrow', this.m.compose(s.pos, this.q, Raiders.ONE));
      } else {
        r.light(s.pos.x, s.pos.y, s.pos.z, 0.24, 0xff8a1f);
        r.light(s.pos.x, s.pos.y, s.pos.z, 0.12, 0xfff0a0);
      }
      if (!s.victim && !s.mark) rings.danger(s.to.x, s.to.z, s.r, Math.min(1, s.t), s.kind === 'fire' ? 0xff7a1f : 0xff2a1f);
    }
    r.end();
  }

  private lights(e: Enemy, b: RaiderRig): void {
    const r = this.renderer;
    const k = e.scale;
    const s = Math.sin(e.yaw);
    const c = Math.cos(e.yaw);
    const t = this.g.time;
    switch (e.kind) {
      case 'torcher': {
        // the hand swings with the arm
        const a = b.pose.armX;
        const y = 0.96 - Math.cos(a) * 0.42 + 0.98 * Math.cos(a);
        const f = -Math.sin(a) * -0.42 + 0.08 - Math.sin(a) * -0.9;
        const x = e.pos.x + (c * 0.32 + s * f) * k;
        const z = e.pos.z + (-s * 0.32 + c * f) * k;
        const fl = 1 + Math.sin(t * 17 + e.id) * 0.2;
        r.light(x, y * k + 0.06, z, 0.2 * k * fl, 0xff7a1f);
        r.light(x, y * k, z, 0.1 * k, 0xffe27a);
        break;
      }
      case 'shaman': {
        const cast = e.wind > 0 ? Math.min(1, e.wind / RAIDER.shaman.wind) : 0;
        const x = e.pos.x + (c * 0.34 + s * (0.1 + cast * 0.2)) * k;
        const z = e.pos.z + (-s * 0.34 + c * (0.1 + cast * 0.2)) * k;
        r.light(x, (1.82 + cast * 0.5) * k, z, (0.2 + cast * 0.22 + Math.sin(t * 5) * 0.03) * k, 0x4dff66);
        break;
      }
      case 'zombie':
        this.eyes(e, 1);
        break;
      case 'archer':
        if (e.wind > 0) r.light(e.pos.x + s * 0.75 * k, 0.98 * k, e.pos.z + c * 0.75 * k, 0.1 * k, 0xff5a3c);
        break;
    }
  }

  private eyes(e: Enemy, dim: number): void {
    const b = e.body!;
    const k = e.scale;
    const s = Math.sin(e.yaw);
    const c = Math.cos(e.yaw);
    // the head leans with the body
    const a = b.pose.body;
    const y = (1.28 * Math.cos(a) - 0.24 * Math.sin(a) + b.pose.bob) * k + b.root.position.y;
    const f = (1.28 * Math.sin(a) + 0.24 * Math.cos(a)) * k;
    for (const sx of [-0.1, 0.1]) this.renderer.light(b.root.position.x + s * f + c * sx * k, y, b.root.position.z + c * f - s * sx * k, 0.07 * k, dim < 1 ? 0x2a5a1a : 0xb6ff3a);
  }
}
