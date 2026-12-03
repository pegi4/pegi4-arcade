// The Dragon: raids every 10th wave. It circles the camp, dives to breathe
// fire on you and your walls, then lands for a few seconds — that's your
// window to hit it. Arrow towers can shoot it in the air; catapults only
// once it's on the ground. Kill it for a huge hoard; ignore it and it
// eventually flies off with its treasure.
import * as THREE from 'three';
import { BUILDINGS } from '../world/layout';
import { DRAGON, ELDER } from '../config';
import { elderLife } from '../vows';
import { ElderTricks } from './elder';
import { overLabels } from './pads';
import type { Game } from '../Game';

type DState = 'off' | 'arrive' | 'circle' | 'dive' | 'landed' | 'takeoff' | 'leave' | 'dying';

const LIFE = 110;

function m(color: number, emissive = 0): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, emissive, flatShading: true });
}

export class Dragon {
  group = new THREE.Group();
  state: DState = 'off';
  hp = 0;
  maxHp = 1;
  pos = new THREE.Vector3();
  alt = 0;
  private yaw = 0;
  private t = 0;
  private life = 0;
  private angle = 0;
  private flap = 0;
  private flash = 0;
  private fireT = 0;
  private biteT = 0;
  private drop = { x: 0, z: 0 };
  private wave = 0;
  private dive = { fx: 0, fz: 0, tx: 0, tz: 0 };
  private land = { x: 0, z: 0 };
  private wingL: THREE.Object3D;
  private wingR: THREE.Object3D;
  private neck: THREE.Object3D;
  private jaw: THREE.Object3D;
  private tail: THREE.Object3D[] = [];
  private mats: THREE.MeshLambertMaterial[] = [];
  /** Season-finale Elder Dragon: bigger, golden-black, burns the town. */
  elder = false;
  readonly tricks: ElderTricks;
  private onEnd: ((slain: boolean) => void) | null = null;
  private grew = false;
  private burnT = 0;
  private baseCols: number[] = [];
  private mouth = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private g: Game) {
    this.tricks = new ElderTricks(g, this);
    const body = m(0xc0202f);
    const belly = m(0xffc66a);
    const dark = m(0x6a0f1c);
    const horn = m(0xfff1d6);
    const eye = new THREE.MeshBasicMaterial({ color: 0xffe14a });
    this.mats.push(body, belly, dark);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const root = new THREE.Group();
    this.group.add(root);
    add(root, new THREE.CapsuleGeometry(0.75, 1.9, 6, 10), body, 0, 0, 0, Math.PI / 2, 0, 0);
    add(root, new THREE.CapsuleGeometry(0.55, 1.6, 6, 10), belly, 0, -0.32, 0.05, Math.PI / 2, 0, 0);
    // spikes along the back
    for (let i = 0; i < 5; i++) add(root, new THREE.ConeGeometry(0.16, 0.45, 4), dark, 0, 0.78, -0.9 + i * 0.45, -0.3, 0, 0);
    // neck + head
    const neck = new THREE.Group();
    neck.position.set(0, 0.35, 1.25);
    root.add(neck);
    add(neck, new THREE.CapsuleGeometry(0.35, 0.9, 4, 8), body, 0, 0.35, 0.35, 0.9, 0, 0);
    const head = new THREE.Group();
    head.position.set(0, 0.8, 0.95);
    neck.add(head);
    add(head, new THREE.BoxGeometry(0.75, 0.55, 0.95), body, 0, 0, 0);
    add(head, new THREE.BoxGeometry(0.55, 0.25, 0.7), body, 0, -0.05, 0.7);
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.25, 0.3);
    head.add(jaw);
    add(jaw, new THREE.BoxGeometry(0.5, 0.14, 0.9), dark, 0, 0, 0.35);
    this.jaw = jaw;
    for (const s of [-1, 1]) {
      add(head, new THREE.ConeGeometry(0.1, 0.65, 5), horn, s * 0.25, 0.45, -0.35, -0.9, 0, -s * 0.25);
      add(head, new THREE.SphereGeometry(0.09, 8, 6), eye, s * 0.3, 0.12, 0.35);
    }
    this.neck = neck;
    // tail
    let parent: THREE.Object3D = root;
    let z = -1.3;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, 0, z);
      parent.add(seg);
      add(seg, new THREE.CapsuleGeometry(0.4 - i * 0.07, 0.6, 4, 8), body, 0, 0, -0.35, Math.PI / 2, 0, 0);
      if (i === 4) add(seg, new THREE.ConeGeometry(0.3, 0.6, 4), dark, 0, 0, -0.9, -Math.PI / 2, 0, 0);
      this.tail.push(seg);
      parent = seg;
      z = -0.7;
    }
    // wings: a bony arm with a membrane (double-sided triangles)
    const wing = (side: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.55, 0.55, 0.3);
      root.add(pivot);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(side * 3.6, 0.6);
      shape.lineTo(side * 3.1, -0.9);
      shape.lineTo(side * 2.1, -1.4);
      shape.lineTo(side * 1.1, -1.8);
      shape.lineTo(0, -1.2);
      shape.closePath();
      const memMat = new THREE.MeshLambertMaterial({ color: 0x7a1020, side: THREE.DoubleSide, flatShading: true });
      this.mats.push(memMat);
      const mem = new THREE.Mesh(new THREE.ShapeGeometry(shape), memMat);
      mem.rotation.x = Math.PI / 2;
      mem.castShadow = true;
      pivot.add(mem);
      add(pivot, new THREE.CylinderGeometry(0.06, 0.09, 3.7, 5), dark, side * 1.8, 0.02, 0.3, 0, 0, Math.PI / 2 - side * 0.16);
      return pivot;
    };
    this.wingL = wing(1);
    this.wingR = wing(-1);
    // legs
    for (const [x, zz] of [
      [-0.5, 0.7],
      [0.5, 0.7],
      [-0.5, -0.7],
      [0.5, -0.7],
    ]) add(root, new THREE.CapsuleGeometry(0.18, 0.5, 4, 6), dark, x, -0.8, zz);
    this.group.scale.setScalar(1.25);
    this.group.visible = false;
    overLabels(this.group);
    g.scene.add(this.group);
  }

  get active(): boolean {
    return this.state !== 'off';
  }

  /** On the ground and hittable by the player / catapults. */
  get landed(): boolean {
    return this.state === 'landed';
  }

  /** Landed and standing still (catapult rocks can actually connect). */
  get settled(): boolean {
    return this.state === 'landed' && this.alt < 1 && Math.hypot(this.pos.x - this.land.x, this.pos.z - this.land.z) < 0.6;
  }

  /** Arrow towers can shoot it whenever it's alive and within range. */
  targetable(x: number, z: number, range: number): boolean {
    return this.active && this.state !== 'dying' && this.state !== 'arrive' && this.state !== 'leave' && Math.hypot(this.pos.x - x, this.pos.z - z) < range + 3;
  }

  /** World point to aim at. */
  aim(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.pos.x, this.alt + 1.4, this.pos.z);
  }

  spawn(wave: number): void {
    const g = this.g;
    if (this.active || g.siege.active) return;
    this.wave = wave;
    g.save.dragonWave = Math.max(g.save.dragonWave, wave);
    this.biteT = 0;
    this.maxHp = Math.round((DRAGON.baseHp + wave * DRAGON.hpPerWave) * (1 + g.save.upgrades.power * 0.08));
    this.hp = this.maxHp;
    this.state = 'arrive';
    this.t = 0;
    this.life = 0;
    this.angle = Math.PI * 1.5;
    this.pos.set(0, 0, -70);
    this.alt = 16;
    this.group.visible = true;
    g.sfx.horn();
    this.roar();
    g.toast(`🐉 Wave ${wave}: A DRAGON is attacking! Hit it when it lands!`);
    g.shake(0.6);
    g.hud.set({ dragon: { hp: this.hp, max: this.maxHp } });
  }

  /** The New Season finale: an Elder Dragon attacks the town (`onEnd` runs as soon as it falls). */
  spawnElder(wave: number, tier: number, onEnd: (slain: boolean) => void): void {
    if (this.active) this.reset();
    const g = this.g;
    this.elder = true;
    this.tricks.start(tier);
    this.onEnd = onEnd;
    this.wave = Math.max(10, wave);
    this.biteT = 0;
    this.burnT = 0;
    this.hp = this.maxHp = this.elderHp();
    this.grew = false;
    this.state = 'arrive';
    this.t = 0;
    this.life = 0;
    this.angle = Math.PI * 1.5;
    this.pos.set(0, 0, -70);
    this.alt = 18;
    // golden-black elder colours
    this.baseCols = this.mats.map((mt) => mt.color.getHex());
    const elderCols = [0x1c1620, 0xffc21a, 0x3a2a12];
    this.mats.forEach((mt, i) => mt.color.setHex(elderCols[i] ?? 0x5a3a12));
    this.group.scale.setScalar(2.0);
    this.group.visible = true;
    g.sfx.horn();
    this.roar();
    g.toast(`🌋 The ELDER DRAGON${tier ? ` (tier ${tier})` : ''} attacks! Slay it to ascend!`);
    g.shake(0.9);
    this.show();
  }

  /** ≈ 14 s of the player's own melee (~7.3 dmg/s per power level): two good landings + towers. */
  private elderHp(): number {
    const g = this.g;
    return Math.round(Math.max(800, g.power * 7.3 * ELDER.hpMul * 4.4 + this.wave * 20) * g.season.elderMul(this.tricks.tier));
  }

  /** Strength gained in the middle of the fight (upgrades, relics, forge) makes the Elder stronger too. */
  private keepUp(): void {
    if (!this.elder || this.state === 'dying' || this.state === 'leave') return;
    const want = this.elderHp();
    if (want <= this.maxHp) return;
    const k = want / this.maxHp;
    this.hp *= k;
    this.maxHp = want;
    this.tricks.grow(k);
    this.show();
    if (this.grew) return;
    this.grew = true;
    this.g.toast('🌋 The Elder Dragon grows with your strength!');
  }

  /** The bar at the top. */
  private show(): void {
    const t = this.tricks;
    this.g.hud.set({ dragon: this.elder ? { hp: Math.ceil(this.hp), max: this.maxHp, elder: true, secs: Math.max(0, Math.ceil(elderLife(t.tier) - this.life)), tier: t.tier, roar: t.left } : { hp: Math.ceil(this.hp), max: this.maxHp } });
  }

  heal(n: number): void {
    this.hp = Math.min(this.maxHp, this.hp + n);
    this.show();
  }

  private roar(): void {
    this.g.sfx.boom();
    this.g.sfx.horn();
  }

  damage(dmg: number, fromPlayer: boolean, crit = false): void {
    if (!this.active || this.state === 'dying' || this.state === 'leave') return;
    const g = this.g;
    if (this.elder) dmg = this.tricks.limit(dmg, fromPlayer);
    this.hp -= dmg;
    this.flash = 1;
    if (fromPlayer) g.shake(0.15);
    this.aim(this.tmp);
    g.particles.burst(this.tmp.x, this.tmp.y, this.tmp.z, { count: 8, color: [0xffe14a, 0xffffff, 0xc0202f], speed: 4, up: 3, size: 0.12, life: 0.5 });
    if (this.hp <= 0) this.die(fromPlayer, crit);
    else {
      if (this.elder) this.tricks.onHit(fromPlayer);
      this.show();
    }
  }

  private die(byPlayer: boolean, crit: boolean): void {
    const g = this.g;
    this.state = 'dying';
    this.t = 0;
    if (this.elder) {
      // counted, paid and saved here: a reload in the next seconds takes nothing away
      g.save.meta.elders++;
      const cb = this.onEnd;
      this.onEnd = null;
      cb?.(true);
    } else {
      g.save.stats.dragons++;
      // paid here, not with the hoard: that one only drops 1.6 s later
      g.relics.grant(1);
    }
    // drop the hoard somewhere the player can actually reach
    let x = this.pos.x;
    let z = this.pos.z;
    const p = g.player.pos;
    for (let i = 1; i <= 10 && !g.walkable(x, z, 2); i++) {
      x = this.pos.x + ((p.x - this.pos.x) * i) / 10;
      z = this.pos.z + ((p.z - this.pos.z) * i) / 10;
    }
    if (!g.walkable(x, z, 2)) {
      x = p.x;
      z = p.z;
    }
    this.drop = { x, z };
    g.hud.set({ dragon: null });
    g.sfx.boom();
    g.sfx.jackpot();
    g.sfx.unlock2();
    g.shake(0.9);
    g.toast(this.elder ? '🌋 ELDER DRAGON SLAIN! A New Season dawns!' : '🐉 DRAGON SLAIN! Grab its hoard!');
    g.react(5, this.elder ? 'elder' : 'dragon', this.pos);
    g.feel.bossDown(this.pos, byPlayer, crit);
  }

  /** Drop the hoard where it fell. */
  private hoard(): void {
    const g = this.g;
    const gold = Math.round((400 + this.wave * 80) * g.valueMul);
    const { x, z } = this.drop;
    for (let i = 0; i < 40; i++) g.pickups.spawn('coin', x, 1.5, z, gold / 40, 4);
    for (let i = 0; i < 4 + Math.floor(this.wave / 10); i++) g.pickups.spawn('gem', x, 1.4, z, 1, 3);
    g.particles.burst(x, 1.5, z, { count: 90, color: [0xffc93c, 0xffe27a, 0xffffff, 0xff4fd8, 0xc0202f], speed: 9, up: 11, size: 0.2, life: 1.6, gravity: 10 });
  }

  /** A walkable landing spot near the player (inside open zones). */
  private pickLanding(): void {
    const p = this.g.player.pos;
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * 3;
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      if (this.g.walkable(x, z, 1.5)) {
        this.land = { x, z };
        return;
      }
    }
    this.land = { x: p.x + 4, z: p.z };
  }

  update(dt: number, time: number): void {
    if (!this.active) return;
    const g = this.g;
    this.keepUp();
    this.t += dt;
    this.life += dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    const p = g.player.pos;
    let tx = this.pos.x;
    let tz = this.pos.z;
    let talt = DRAGON.flyAlt;
    let speed = DRAGON.speed;
    let breathing = false;
    // the camp centre it circles (follows the player a little; the elder goes for the town)
    const cx = this.elder ? 0 : p.x * 0.5;
    const cz = this.elder ? 0 : p.z * 0.5;
    if (this.elder) {
      this.updateBurning(dt);
      if (this.state !== 'dying' && this.state !== 'leave') {
        this.tricks.update(dt);
        if (Math.floor(this.life) !== Math.floor(this.life - dt)) this.show();
      }
      if (this.life > elderLife(this.tricks.tier) && this.state !== 'dying' && this.state !== 'leave') {
        // the town burns: a lost try
        this.state = 'leave';
        this.t = 0;
        g.toast('🔥 The Elder Dragon won and flew off…');
        g.shake(1);
        g.hud.set({ dragon: null });
        const cb = this.onEnd;
        this.onEnd = null;
        cb?.(false);
      }
    } else if (this.life > LIFE && this.state !== 'dying' && this.state !== 'leave') {
      this.state = 'leave';
      this.t = 0;
      g.toast('The dragon flew off with its hoard…');
      g.hud.set({ dragon: null });
    }
    switch (this.state) {
      case 'arrive':
        tx = cx;
        tz = cz - 14;
        talt = DRAGON.flyAlt + 2;
        speed = 14;
        if (Math.hypot(this.pos.x - tx, this.pos.z - tz) < 2) {
          this.state = 'circle';
          this.t = 0;
        }
        break;
      case 'circle':
        this.angle += dt * 0.55;
        tx = cx + Math.cos(this.angle) * 13;
        tz = cz + Math.sin(this.angle) * 13;
        if (this.t > 4.5) {
          this.state = 'dive';
          this.t = 0;
          this.dive = { fx: this.pos.x, fz: this.pos.z, tx: p.x, tz: p.z };
        }
        break;
      case 'dive': {
        // sweep across the player's position breathing fire
        const dx = this.dive.tx - this.dive.fx;
        const dz = this.dive.tz - this.dive.fz;
        const l = Math.hypot(dx, dz) || 1;
        tx = this.dive.tx + (dx / l) * 10;
        tz = this.dive.tz + (dz / l) * 10;
        talt = 3.2;
        speed = 10;
        breathing = Math.hypot(this.pos.x - this.dive.tx, this.pos.z - this.dive.tz) < 9;
        if (Math.hypot(this.pos.x - tx, this.pos.z - tz) < 1.5 || this.t > 5) {
          this.state = 'landed';
          this.t = 0;
          this.pickLanding();
          g.toast('🐉 The dragon landed: ATTACK IT!');
        }
        break;
      }
      case 'landed':
        tx = this.land.x;
        tz = this.land.z;
        talt = 0;
        speed = 9;
        // snap at the player when close
        this.biteT = Math.max(0, this.biteT - dt);
        if (this.biteT <= 0 && this.alt < 0.3 && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 3 && Math.sin(time * 3) > 0.96) {
          g.hurtPlayer(DRAGON.dmg, this.pos);
          this.biteT = 1.2;
        }
        if (this.t > 6.5) {
          this.state = 'takeoff';
          this.t = 0;
          this.roar();
        }
        break;
      case 'takeoff':
        talt = DRAGON.flyAlt;
        speed = 4;
        if (this.t > 1.4) {
          this.state = 'circle';
          this.t = 0;
          this.angle = Math.atan2(this.pos.z - cz, this.pos.x - cx);
        }
        break;
      case 'leave':
        tx = this.pos.x + 40;
        tz = this.pos.z - 60;
        talt = 18;
        speed = 12;
        if (this.t > 6) this.reset();
        break;
      case 'dying':
        // crash down onto the drop spot
        tx = this.drop.x;
        tz = this.drop.z;
        talt = 0;
        speed = 10;
        this.group.rotation.z = Math.min(1.4, this.t * 1.2);
        if (this.t > 1.6 && this.t - dt <= 1.6) {
          if (!this.elder) this.hoard();
        }
        if (this.t > 3.2) {
          const s = Math.max(0.01, (this.elder ? 2 : 1.25) * (1 - (this.t - 3.2) / 0.8));
          this.group.scale.setScalar(s);
        }
        if (this.t > 4) this.reset();
        break;
    }
    if (this.state === 'off') return;
    // fly towards target
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05 && speed > 0) {
      const step = Math.min(d, speed * dt);
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
      const want = Math.atan2(dx, dz);
      let diff = want - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 4);
    }
    this.alt += (talt - this.alt) * Math.min(1, dt * (this.state === 'dying' ? 2.5 : 1.8));
    // fire breath
    if (breathing) {
      this.fireT -= dt;
      this.neck.getWorldPosition(this.mouth);
      this.mouth.y -= 0.2;
      this.mouth.x += Math.sin(this.yaw) * 1.6;
      this.mouth.z += Math.cos(this.yaw) * 1.6;
      g.particles.burst(this.mouth.x, this.mouth.y, this.mouth.z, { count: 4, color: [0xff6a00, 0xffc93c, 0xff2a00, 0xfff1a0], speed: 3, up: -6, size: 0.22, life: 0.55, gravity: 6, drag: 1 });
      if (this.fireT <= 0) {
        this.fireT = 0.25;
        g.sfx.boom();
        // what's under the flames gets burned
        const fx = this.pos.x + Math.sin(this.yaw) * 2;
        const fz = this.pos.z + Math.cos(this.yaw) * 2;
        if (Math.hypot(p.x - fx, p.z - fz) < 2.8) g.hurtPlayer(DRAGON.fireDps * 0.25, this.tmp.set(fx, 0, fz));
        // (the Elder's fire takes nothing: only the try can be lost)
        for (const w of g.walls.list) {
          if (w.down || this.elder) continue;
          g.walls.nearestPoint(w, fx, fz, this.tmp);
          if (Math.hypot(this.tmp.x - fx, this.tmp.z - fz) < 3) g.walls.damage(w, 12, this.tmp);
        }
      }
    }
    // animate
    const flying = this.alt > 0.4;
    this.flap += dt * (flying ? (this.state === 'takeoff' ? 14 : 7) : 2);
    const wa = flying ? Math.sin(this.flap) * 0.75 : -0.9 + Math.sin(this.flap) * 0.05;
    this.wingL.rotation.z = wa;
    this.wingR.rotation.z = -wa;
    this.jaw.rotation.x = breathing ? 0.55 : this.state === 'landed' ? 0.15 + Math.max(0, Math.sin(time * 3)) * 0.3 : 0.05;
    this.neck.rotation.x = breathing ? 0.35 : Math.sin(time * 1.5) * 0.08;
    this.tail.forEach((seg, i) => (seg.rotation.y = Math.sin(time * 2.2 - i * 0.6) * 0.22));
    const bob = flying ? Math.sin(this.flap) * 0.25 : 0;
    this.group.position.set(this.pos.x, this.alt + 1.1 + bob, this.pos.z);
    this.group.rotation.y = this.yaw;
    if (this.state !== 'dying') this.group.rotation.x = flying && this.state === 'dive' ? 0.15 : 0;
    const f = this.flash;
    for (const mt of this.mats) mt.emissive.setRGB(f * 0.8, f * 0.6, f * 0.2);
  }

  reset(): void {
    this.state = 'off';
    this.group.visible = false;
    this.group.rotation.set(0, 0, 0);
    this.group.scale.setScalar(1.25);
    if (this.elder && this.baseCols.length) this.mats.forEach((mt, i) => mt.color.setHex(this.baseCols[i]));
    this.elder = false;
    this.onEnd = null;
    this.g.hud.set({ dragon: null });
  }

  /** While the elder rages, the camp's buildings catch fire (more and more). */
  private updateBurning(dt: number): void {
    const g = this.g;
    this.burnT -= dt;
    if (this.burnT > 0) return;
    const heat = Math.min(1, this.life / elderLife(this.tricks.tier));
    this.burnT = 0.35 - heat * 0.2;
    const spots = [BUILDINGS.sawmill, BUILDINGS.market, BUILDINGS.hut, BUILDINGS.upgrade, BUILDINGS.campfire];
    const n = 1 + Math.floor(heat * 3);
    for (let i = 0; i < n; i++) {
      const b = spots[Math.floor(Math.random() * spots.length)];
      const x = b.x + (Math.random() - 0.5) * 3;
      const z = b.z + (Math.random() - 0.5) * 3;
      g.particles.burst(x, 1.2 + Math.random() * 1.5, z, { count: 6, color: [0xff6a00, 0xffc93c, 0xff2a00, 0x4a4040], speed: 1.5, up: 4, size: 0.2, life: 0.9, gravity: -2, drag: 1.5 });
    }
    if (Math.random() < 0.15) g.shake(0.15 + heat * 0.2);
  }
}
