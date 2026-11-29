// Goblin/bandit waves, refillable arrow & catapult towers, projectiles.
import * as THREE from 'three';
import { TOWER, WAVES, type TowerKind } from '../config';
import { Humanoid } from '../entities/humanoid';
import { BUILDINGS, ZONES, findPath } from '../world/layout';
import { buildTower } from '../world/meshes';
import type { Game } from '../Game';
import { angleLerp, bezier, damp } from '../util';

export interface Enemy {
  id: number;
  kind: 'goblin' | 'bandit';
  rig: Humanoid;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  state: 'march' | 'chase' | 'flee' | 'dying';
  path: Array<{ x: number; z: number }>;
  repath: number;
  attackT: number;
  swingT: number;
  kx: number;
  kz: number;
  stolen: number;
  dieT: number;
  home: { x: number; z: number };
  spawnT: number;
  lastX: number;
  lastZ: number;
  stuckT: number;
  gone: boolean;
}

export interface Tower {
  slot: number;
  kind: TowerKind;
  group: THREE.Group;
  head: THREE.Object3D;
  arm?: THREE.Object3D;
  x: number;
  z: number;
  cooldown: number;
  fireAnim: number;
  padX: number;
  padZ: number;
}

interface Projectile {
  kind: 'arrow' | 'rock';
  from: THREE.Vector3;
  to: THREE.Vector3;
  target: Enemy | null;
  t: number;
  dur: number;
  dmg: number;
  splash: number;
  pos: THREE.Vector3;
  prev: THREE.Vector3;
}

export class Combat {
  enemies: Enemy[] = [];
  towers: Tower[] = [];
  private projectiles: Projectile[] = [];
  private spawnQueue: Array<'goblin' | 'bandit'> = [];
  private spawnT = 0;
  waveActive = false;
  private nextId = 1;
  private pool: { goblin: Humanoid[]; bandit: Humanoid[] } = { goblin: [], bandit: [] };
  private tmp = new THREE.Vector3();
  private ctrl = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private warned = false;
  private waveKills = 0;
  private waveEscaped = 0;
  private waveStolen = 0;
  private static UNIT_Z = new THREE.Vector3(0, 0, 1);
  private static ONE = new THREE.Vector3(1, 1, 1);

  constructor(private g: Game) {}

  get enemiesLeft(): number {
    return this.enemies.filter((e) => e.state !== 'dying').length + this.spawnQueue.length;
  }

  addTower(slot: number, kind: TowerKind, x: number, z: number, animate: boolean): Tower {
    const built = buildTower(kind);
    built.group.position.set(x, 0, z);
    built.group.rotation.y = Math.atan2(-x, -z);
    this.g.scene.add(built.group);
    // ammo pad sits towards the camp centre
    const l = Math.hypot(x, z) || 1;
    const padX = x - (x / l) * 2.3;
    const padZ = z - (z / l) * 2.3;
    const t: Tower = { slot, kind, group: built.group, head: built.head, arm: built.arm, x, z, cooldown: 0, fireAnim: 0, padX, padZ };
    this.towers.push(t);
    this.g.addCollider(x, z, kind === 'arrow' ? 1.0 : 1.1);
    if (animate) this.g.world.popIn(built.group);
    return t;
  }

  startWave(): void {
    const s = this.g.save;
    const n = s.wave + 1;
    const goblins = Math.min(26, 2 + n * 2);
    const bandits = n >= 3 ? Math.min(10, Math.floor((n - 1) / 2)) : 0;
    this.spawnQueue = [];
    for (let i = 0; i < goblins; i++) this.spawnQueue.push('goblin');
    for (let i = 0; i < bandits; i++) this.spawnQueue.splice(Math.floor(Math.random() * this.spawnQueue.length), 0, 'bandit');
    this.spawnT = 0.5;
    this.waveActive = true;
    this.warned = false;
    this.waveKills = 0;
    this.waveEscaped = 0;
    this.waveStolen = 0;
    this.g.sfx.horn();
    this.g.toast(`Wave ${n}! Goblins incoming!`);
    this.g.shake(0.25);
  }

  private spawnPoint(): { x: number; z: number } {
    // choose an outer edge of an open zone, preferring far ones
    const open = ZONES.filter((z) => this.g.zoneOpen(z.id) && z.spawnEdges.length);
    const cands: Array<{ x: number; z: number; w: number }> = [];
    for (const z of open) {
      for (const e of z.spawnEdges) {
        // skip edges that touch another open zone
        for (let i = 0; i < 6; i++) {
          const f = (i + 0.5) / 6;
          let x = 0;
          let zz = 0;
          const r = z.rect;
          if (e === 'n') { x = r.x0 + (r.x1 - r.x0) * f; zz = r.z0 + 0.6; }
          if (e === 's') { x = r.x0 + (r.x1 - r.x0) * f; zz = r.z1 - 0.6; }
          if (e === 'w') { x = r.x0 + 0.6; zz = r.z0 + (r.z1 - r.z0) * f; }
          if (e === 'e') { x = r.x1 - 0.6; zz = r.z0 + (r.z1 - r.z0) * f; }
          // must not lie inside another open zone (shared edges)
          let shared = false;
          for (const o of open) {
            if (o.id === z.id || o.id === 'bridge') continue;
            const rr = o.rect;
            if (x >= rr.x0 - 1 && x <= rr.x1 + 1 && zz >= rr.z0 - 1 && zz <= rr.z1 + 1) shared = true;
          }
          if (shared) continue;
          if (z.id === 'camp' && e === 'e' && Math.abs(zz) < 3) continue;
          const dist = Math.hypot(x, zz);
          cands.push({ x, z: zz, w: dist * dist });
        }
      }
    }
    if (!cands.length) return { x: 0, z: -11 };
    const total = cands.reduce((a, c) => a + c.w, 0);
    let r = Math.random() * total;
    for (const c of cands) {
      r -= c.w;
      if (r <= 0) return c;
    }
    return cands[cands.length - 1];
  }

  private spawn(kind: 'goblin' | 'bandit'): void {
    const n = this.g.save.wave + 1;
    const sp = this.spawnPoint();
    const rig =
      this.pool[kind].pop() ??
      new Humanoid(
        kind === 'goblin'
          ? { skin: 0x7bc043, shirt: 0x8a5a2e, pants: 0x5b4636, ears: true, tool: 'club', scale: 0.82, hat: 0x6b4226, hatKind: 'none' }
          : { skin: 0x6aa83a, shirt: 0x4a4a5a, pants: 0x2b2b35, ears: true, tool: 'club', scale: 1.12, hat: 0x8b1e1e, hatKind: 'hood', belly: true },
      );
    rig.root.visible = true;
    rig.root.scale.setScalar(kind === 'goblin' ? 0.82 : 1.12);
    this.g.scene.add(rig.root);
    const hp = kind === 'goblin' ? 3 + n * 1.3 : 10 + n * 3;
    const e: Enemy = {
      id: this.nextId++,
      kind,
      rig,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      yaw: Math.atan2(-sp.x, -sp.z),
      hp,
      maxHp: hp,
      speed: kind === 'goblin' ? 2.5 + Math.random() * 0.5 : 1.8,
      dmg: kind === 'goblin' ? 1 : 3,
      state: 'march',
      path: findPath(sp.x, sp.z, BUILDINGS.campfire.x, BUILDINGS.campfire.z),
      repath: 0,
      attackT: 0.6,
      swingT: -1,
      kx: 0,
      kz: 0,
      stolen: 0,
      dieT: 0,
      home: sp,
      spawnT: 0,
      lastX: sp.x,
      lastZ: sp.z,
      stuckT: 0,
      gone: false,
    };
    this.enemies.push(e);
    this.g.particles.burst(sp.x, 0.6, sp.z, { count: 14, color: [0x5a8a3a, 0x3d6b2a, 0x8a5a2e], speed: 3, up: 4, size: 0.14 });
  }

  /** Damage an enemy (from player, tower or splash). */
  damage(e: Enemy, dmg: number, fromX: number, fromZ: number, byPlayer: boolean): void {
    if (e.state === 'dying') return;
    e.hp -= dmg;
    e.rig.flash();
    const dx = e.pos.x - fromX;
    const dz = e.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    const kb = e.kind === 'bandit' ? 3 : 6;
    e.kx += (dx / l) * kb;
    e.kz += (dz / l) * kb;
    this.g.particles.burst(e.pos.x, 0.9, e.pos.z, { count: 6, color: [0xffffff, 0xffe14a], speed: 3, up: 3, size: 0.09, life: 0.35 });
    this.g.overlayText(e.pos, `-${Math.round(dmg)}`, 'bad', 1.6);
    if (byPlayer) this.g.shake(0.12);
    this.g.sfx.hit();
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy): void {
    e.state = 'dying';
    e.dieT = 0;
    const g = this.g;
    g.sfx.enemyDie();
    g.save.stats.kills++;
    this.waveKills++;
    g.particles.burst(e.pos.x, 0.7, e.pos.z, { count: 26, color: [0x7bc043, 0xffffff, 0x5a8a3a, 0xffe14a], speed: 5, up: 6, size: 0.15 });
    const n = g.save.wave + 1;
    const coins = (e.kind === 'goblin' ? 2 : 5) + Math.floor(n / 2);
    for (let i = 0; i < coins; i++) g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, 2 + Math.floor(n / 3), 2.6);
    if (e.stolen > 0) {
      const chunks = Math.min(10, e.stolen);
      for (let i = 0; i < chunks; i++) g.pickups.spawn('coin', e.pos.x, 0.8, e.pos.z, e.stolen / chunks, 3);
      e.stolen = 0;
    }
    if (Math.random() < (e.kind === 'bandit' ? 1 : 0.5)) g.pickups.spawn('meat', e.pos.x, 0.8, e.pos.z, 1, 1.5);
  }

  /** Nearest living enemy to (x,z) within range. */
  nearest(x: number, z: number, range: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (e.state === 'dying' || e.spawnT < 0.4) continue;
      const d = (e.pos.x - x) ** 2 + (e.pos.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  update(dt: number, time: number): void {
    const g = this.g;
    const s = g.save;
    const pl = g.player;

    // --- wave timer
    if (!this.waveActive) {
      s.waveTimer -= dt;
      if (s.waveTimer <= 10 && !this.warned) {
        this.warned = true;
        g.toast('Goblins approach in 10s — get ready!');
      }
      if (s.waveTimer <= 5 && s.waveTimer > 0) g.sfx.tick();
      if (s.waveTimer <= 0) this.startWave();
    } else {
      if (this.spawnQueue.length) {
        this.spawnT -= dt;
        if (this.spawnT <= 0) {
          this.spawnT = 0.55;
          this.spawn(this.spawnQueue.shift()!);
        }
      } else if (this.enemies.length === 0) {
        this.waveActive = false;
        s.wave++;
        s.waveTimer = WAVES.interval;
        const total = this.waveKills + this.waveEscaped;
        const bonus = Math.round((10 + s.wave * 8) * (total ? this.waveKills / total : 1));
        if (bonus > 0) g.addGold(bonus, pl.pos, true);
        if (this.waveEscaped > 0) {
          g.toast(this.waveStolen > 0 ? `Wave ${s.wave} over: goblins escaped with ${Math.round(this.waveStolen)} gold` : `Wave ${s.wave} over: +${bonus} gold`);
          g.sfx.deny();
        } else {
          g.toast(`Wave ${s.wave} cleared! +${bonus} gold`);
          g.sfx.unlock2();
        }
      }
    }

    // --- enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.spawnT += dt;
      // backstop: nobody lingers forever (prevents a wave from hanging)
      if (e.state !== 'dying' && e.spawnT > 110) {
        this.despawn(e, i);
        continue;
      }
      if (e.state === 'dying') {
        e.dieT += dt;
        const t = e.dieT / 0.45;
        e.rig.root.position.set(e.pos.x, Math.sin(Math.min(1, t) * Math.PI) * 0.9, e.pos.z);
        e.rig.root.rotation.z = t * 4;
        e.rig.root.scale.setScalar((e.kind === 'goblin' ? 0.82 : 1.12) * Math.max(0.01, 1 - t * t));
        if (t >= 1) {
          g.scene.remove(e.rig.root);
          e.rig.root.rotation.z = 0;
          this.pool[e.kind].push(e.rig);
          this.enemies.splice(i, 1);
        }
        continue;
      }
      let speed01 = 0;
      // knockback
      if (Math.abs(e.kx) + Math.abs(e.kz) > 0.01) {
        g.moveAgent(e.pos, e.pos.x + e.kx * dt, e.pos.z + e.kz * dt, 0.35, null);
        const k = Math.exp(-10 * dt);
        e.kx *= k;
        e.kz *= k;
      }
      const pdx = pl.pos.x - e.pos.x;
      const pdz = pl.pos.z - e.pos.z;
      const pd = Math.hypot(pdx, pdz);
      const playerOk = pl.dead <= 0;
      if (e.state !== 'flee') {
        if (playerOk && pd < 6.5) e.state = 'chase';
        else if (e.state === 'chase' && (pd > 9 || !playerOk)) {
          e.state = 'march';
          e.path = findPath(e.pos.x, e.pos.z, BUILDINGS.campfire.x, BUILDINGS.campfire.z);
        }
      }
      if (e.state === 'chase') {
        e.repath -= dt;
        if (e.repath <= 0) {
          e.repath = 0.4;
          e.path = findPath(e.pos.x, e.pos.z, pl.pos.x, pl.pos.z);
        }
        if (pd < 1.15) {
          // attack
          e.yaw = angleLerp(e.yaw, Math.atan2(pdx, pdz), damp(12, dt));
          if (e.swingT < 0) {
            e.attackT -= dt;
            if (e.attackT <= 0) {
              e.swingT = 0;
            }
          } else {
            e.swingT += dt / 0.5;
            if (e.swingT >= 0.55 && e.attackT <= 0) {
              e.attackT = 1.0;
              if (pd < 1.5) g.hurtPlayer(e.dmg, e.pos);
            }
            if (e.swingT >= 1) e.swingT = -1;
          }
        } else {
          e.swingT = -1;
          this.walk(e, dt);
          speed01 = 0.8;
        }
      } else if (e.state === 'march') {
        if (!e.path.length) e.path = findPath(e.pos.x, e.pos.z, BUILDINGS.campfire.x, BUILDINGS.campfire.z);
        this.walk(e, dt);
        speed01 = 0.8;
        if (Math.hypot(e.pos.x - BUILDINGS.campfire.x, e.pos.z - BUILDINGS.campfire.z) < 2.0) {
          // raid the camp: steal gold and run
          const steal = Math.min(s.gold, 4 + (s.wave + 1) * 2);
          if (steal > 0) {
            s.gold -= steal;
            e.stolen = steal;
            g.overlayText(e.pos, `-${steal}`, 'bad', 2.2);
            g.sfx.hurt();
          }
          e.state = 'flee';
          e.path = findPath(e.pos.x, e.pos.z, e.home.x, e.home.z);
        }
      } else if (e.state === 'flee') {
        const done = this.walk(e, dt);
        speed01 = 1;
        if (done) {
          // escaped
          this.despawn(e, i);
          continue;
        }
      }
      e.rig.root.position.copy(e.pos);
      e.rig.root.rotation.y = e.yaw;
      e.rig.swing = e.swingT;
      e.rig.animate(dt, speed01, time);
    }

    // separation
    const E = this.enemies;
    for (let a = 0; a < E.length; a++) {
      for (let b = a + 1; b < E.length; b++) {
        const A = E[a].pos;
        const B = E[b].pos;
        const dx = B.x - A.x;
        const dz = B.z - A.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.64 && d2 > 1e-5) {
          const d = Math.sqrt(d2);
          const push = (0.8 - d) * 0.5;
          A.x -= (dx / d) * push;
          A.z -= (dz / d) * push;
          B.x += (dx / d) * push;
          B.z += (dz / d) * push;
        }
      }
    }

    // --- towers
    for (const t of this.towers) {
      const cfg = TOWER[t.kind];
      const st = s.towers[t.slot];
      t.cooldown -= dt;
      t.fireAnim = Math.max(0, t.fireAnim - dt * 3);
      const target = this.nearest(t.x, t.z, cfg.range);
      if (target) {
        const want = Math.atan2(target.pos.x - t.x, target.pos.z - t.z);
        if (t.kind === 'arrow') t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y, damp(10, dt));
        else t.head.rotation.y = angleLerp(t.head.rotation.y, want - t.group.rotation.y + Math.PI, damp(5, dt));
        if (t.cooldown <= 0 && st && st.ammo > 0) {
          t.cooldown = cfg.fireInterval * this.g.caps.fireMul;
          st.ammo--;
          t.fireAnim = 1;
          this.fire(t, target);
        }
      }
      if (t.arm) t.arm.rotation.x = -0.5 + (t.fireAnim > 0 ? Math.sin(t.fireAnim * Math.PI) * -1.6 : 0);
      if (t.kind === 'arrow') t.head.position.y = 3.65 - t.fireAnim * 0.05;
    }

    // --- projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt / p.dur;
      if (p.target && p.target.state !== 'dying' && !p.target.gone && p.kind === 'arrow') p.to.set(p.target.pos.x, 0.8, p.target.pos.z);
      p.prev.copy(p.pos);
      const arc = p.kind === 'arrow' ? 1.2 : 5;
      this.ctrl.set((p.from.x + p.to.x) / 2, Math.max(p.from.y, p.to.y) + arc, (p.from.z + p.to.z) / 2);
      bezier(p.from, this.ctrl, p.to, Math.min(1, p.t), p.pos);
      if (p.t >= 1) {
        if (p.kind === 'arrow') {
          if (p.target && p.target.state !== 'dying' && !p.target.gone) this.damage(p.target, p.dmg, p.from.x, p.from.z, false);
        } else {
          g.sfx.boom();
          g.shake(0.18);
          g.particles.burst(p.to.x, 0.3, p.to.z, { count: 22, color: [0x9aa3ad, 0xc89a62, 0x6f7884], speed: 6, up: 5, size: 0.16 });
          for (const e of this.enemies) {
            if (e.state === 'dying') continue;
            if (Math.hypot(e.pos.x - p.to.x, e.pos.z - p.to.z) < p.splash) this.damage(e, p.dmg, p.to.x, p.to.z, false);
          }
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  /** Enemy leaves the map alive (escaped with loot, or timed out). */
  private despawn(e: Enemy, i: number): void {
    const g = this.g;
    g.particles.burst(e.pos.x, 0.6, e.pos.z, { count: 10, color: [0x5a8a3a, 0x3d6b2a], speed: 2, up: 3, size: 0.12 });
    this.waveEscaped++;
    this.waveStolen += e.stolen;
    e.stolen = 0;
    e.gone = true;
    e.state = 'dying';
    for (const p of this.projectiles) if (p.target === e) p.target = null;
    g.scene.remove(e.rig.root);
    this.pool[e.kind].push(e.rig);
    this.enemies.splice(i, 1);
  }

  private walk(e: Enemy, dt: number): boolean {
    // stuck detection: wedged between colliders -> sidestep and re-plan
    const moved = Math.hypot(e.pos.x - e.lastX, e.pos.z - e.lastZ);
    e.lastX = e.pos.x;
    e.lastZ = e.pos.z;
    if (moved < 0.3 * e.speed * dt) {
      e.stuckT += dt;
      if (e.stuckT > 0.7) {
        e.stuckT = 0;
        const wp0 = e.path[0];
        const gx = wp0 ? wp0.x - e.pos.x : 0;
        const gz = wp0 ? wp0.z - e.pos.z : 1;
        const gl = Math.hypot(gx, gz) || 1;
        const side = Math.random() < 0.5 ? 1 : -1;
        this.g.moveAgent(e.pos, e.pos.x + (-gz / gl) * side * 1.0, e.pos.z + (gx / gl) * side * 1.0, 0.35, null);
        const dest = e.path[e.path.length - 1];
        if (dest) e.path = findPath(e.pos.x, e.pos.z, dest.x, dest.z);
      }
    } else e.stuckT = 0;
    if (!e.path.length) return true;
    const wp = e.path[0];
    const dx = wp.x - e.pos.x;
    const dz = wp.z - e.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < (e.path.length === 1 ? 0.5 : 0.8)) {
      e.path.shift();
      return e.path.length === 0;
    }
    const sp = Math.min(d, e.speed * dt);
    this.g.moveAgent(e.pos, e.pos.x + (dx / d) * sp, e.pos.z + (dz / d) * sp, 0.35, null);
    e.yaw = angleLerp(e.yaw, Math.atan2(dx, dz), damp(10, dt));
    return false;
  }

  private fire(t: Tower, target: Enemy): void {
    const cfg = TOWER[t.kind];
    const from = new THREE.Vector3(t.x, t.kind === 'arrow' ? 3.8 : 2.2, t.z);
    if (t.kind === 'arrow') {
      const d = Math.hypot(target.pos.x - t.x, target.pos.z - t.z);
      this.projectiles.push({ kind: 'arrow', from, to: new THREE.Vector3(target.pos.x, 0.8, target.pos.z), target, t: 0, dur: 0.12 + d * 0.035, dmg: cfg.damage * this.g.caps.dmgMul, splash: 0, pos: from.clone(), prev: from.clone() });
      this.g.sfx.arrow();
    } else {
      // lead the target a little
      const lead = 0.9;
      const tx = target.pos.x + (target.path[0] ? Math.sign(target.path[0].x - target.pos.x) * target.speed * lead * 0.5 : 0);
      const tz = target.pos.z + (target.path[0] ? Math.sign(target.path[0].z - target.pos.z) * target.speed * lead * 0.5 : 0);
      this.projectiles.push({ kind: 'rock', from, to: new THREE.Vector3(tx, 0.2, tz), target: null, t: 0, dur: 0.95, dmg: cfg.damage * this.g.caps.dmgMul, splash: TOWER.catapult.splash, pos: from.clone(), prev: from.clone() });
      this.g.sfx.catapult();
    }
  }

  render(): void {
    const items = this.g.items;
    for (const p of this.projectiles) {
      if (p.kind === 'arrow') {
        this.tmp.copy(p.pos).sub(p.prev);
        if (this.tmp.lengthSq() < 1e-8) this.tmp.set(0, 0, 1);
        this.tmp.normalize();
        this.q.setFromUnitVectors(Combat.UNIT_Z, this.tmp);
        this.m.compose(p.pos, this.q, Combat.ONE);
        items.pushMatrix('arrow', this.m);
      } else {
        items.push('stone', p.pos.x, p.pos.y, p.pos.z, p.t * 8, p.t * 5, 0, 2.2);
      }
    }
  }

  clearAll(): void {
    for (const e of this.enemies) this.g.scene.remove(e.rig.root);
    this.enemies = [];
    this.spawnQueue = [];
    this.projectiles = [];
    this.waveActive = false;
  }
}
