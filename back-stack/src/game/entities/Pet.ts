// Pet fox: trots after the player and fetches coins and dropped items lying
// around (uses the same pickup bookkeeping as the player, so nothing is lost
// on save). Upgrading makes it faster and widens its search radius.
import * as THREE from 'three';
import { CARRY_TYPES, PET, type ItemType } from '../config';
import type { Game } from '../Game';

const ORANGE = new THREE.MeshLambertMaterial({ color: 0xff8a2a, flatShading: true });
const WHITE = new THREE.MeshLambertMaterial({ color: 0xfff4e6, flatShading: true });
const GOLD = new THREE.MeshLambertMaterial({ color: 0xffc93c, emissive: 0x4a3000, flatShading: true });
const DARK = new THREE.MeshLambertMaterial({ color: 0x2a1d16, flatShading: true });

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

export class Pet {
  group = new THREE.Group();
  pos = new THREE.Vector3();
  private body = new THREE.Group();
  private crown = new THREE.Group();
  private tail: THREE.Object3D;
  private legs: THREE.Object3D[] = [];
  private yaw = 0;
  private hop = 0;
  private target: { x: number; z: number; pk: object } | null = null;
  /** Pickups it couldn't reach (behind a tower, inside a regrown tree…). */
  private ignore = new WeakSet<object>();
  private chaseT = 0;
  private seekT = 0;
  private happy = 0;
  private level: number;

  constructor(
    private g: Game,
    level: number,
  ) {
    this.level = Math.max(1, level);
    const b = this.body;
    b.add(part(new THREE.CapsuleGeometry(0.17, 0.42, 4, 8), ORANGE, 0, 0.36, 0, Math.PI / 2, 0, 0));
    b.add(part(new THREE.CapsuleGeometry(0.13, 0.3, 4, 8), WHITE, 0, 0.29, 0.03, Math.PI / 2, 0, 0));
    // head
    const head = new THREE.Group();
    head.position.set(0, 0.52, 0.34);
    head.add(part(new THREE.IcosahedronGeometry(0.17, 1), ORANGE, 0, 0, 0));
    head.add(part(new THREE.ConeGeometry(0.09, 0.22, 6), WHITE, 0, -0.04, 0.17, Math.PI / 2, 0, 0));
    head.add(part(new THREE.SphereGeometry(0.035, 6, 4), DARK, 0, -0.03, 0.28));
    for (const s of [-1, 1]) {
      head.add(part(new THREE.ConeGeometry(0.07, 0.18, 4), ORANGE, s * 0.1, 0.17, -0.02, 0, 0, -s * 0.2));
      head.add(part(new THREE.SphereGeometry(0.03, 6, 4), DARK, s * 0.07, 0.04, 0.13));
    }
    // only worn once every relic has been found
    this.crown.position.set(0, 0.2, -0.02);
    this.crown.add(part(new THREE.CylinderGeometry(0.1, 0.085, 0.06, 8), GOLD, 0, 0, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.crown.add(part(new THREE.ConeGeometry(0.03, 0.09, 4), GOLD, Math.cos(a) * 0.085, 0.07, Math.sin(a) * 0.085));
    }
    head.add(this.crown);
    b.add(head);
    // fluffy tail
    const tail = new THREE.Group();
    tail.position.set(0, 0.42, -0.3);
    tail.add(part(new THREE.CapsuleGeometry(0.11, 0.32, 4, 8), ORANGE, 0, 0.08, -0.16, -0.9, 0, 0));
    tail.add(part(new THREE.SphereGeometry(0.1, 8, 6), WHITE, 0, 0.22, -0.34));
    b.add(tail);
    this.tail = tail;
    for (const [x, z] of [
      [-0.09, 0.17],
      [0.09, 0.17],
      [-0.09, -0.17],
      [0.09, -0.17],
    ]) {
      const leg = part(new THREE.CylinderGeometry(0.035, 0.03, 0.22, 5), DARK, x, 0.12, z);
      this.legs.push(leg);
      b.add(leg);
    }
    this.group.add(b);
  }

  setLevel(l: number): void {
    this.level = Math.max(1, l);
    this.happy = 1;
  }

  get radius(): number {
    return (PET.baseRadius + (this.level - 1) * PET.radiusPerLevel) * this.g.relics.fox();
  }

  update(dt: number, time: number): void {
    const g = this.g;
    const p = g.player.pos;
    const speed = Math.max(PET.baseSpeed + this.level * PET.speedPerLevel, g.speed * 1.12) * g.relics.fox();
    // grow in after adoption
    if (this.group.scale.x < 1) this.group.scale.setScalar(Math.min(1, this.group.scale.x + dt * 2.5));
    this.crown.visible = g.relics.complete;
    // look for something to fetch every so often
    this.seekT -= dt;
    if (this.seekT <= 0) {
      this.seekT = 0.25;
      const next = this.findTarget();
      if (next?.pk !== this.target?.pk) this.chaseT = 0;
      this.target = next;
    }
    if (this.target) {
      this.chaseT += dt;
      if (this.chaseT > 2.5) {
        this.ignore.add(this.target.pk);
        this.target = null;
        this.chaseT = 0;
      }
    }
    let tx: number;
    let tz: number;
    if (this.target) {
      tx = this.target.x;
      tz = this.target.z;
    } else {
      // heel: trot to a spot just behind the player
      const back = 1.3;
      tx = p.x - Math.sin(g.player.yaw) * back + 0.6;
      tz = p.z - Math.cos(g.player.yaw) * back;
    }
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    let moving = false;
    if (d > 0.25) {
      const step = Math.min(d, speed * dt * (this.target || d > 2 ? 1 : 0.6));
      g.moveAgent(this.pos, this.pos.x + (dx / d) * step, this.pos.z + (dz / d) * step, 0.22, null);
      this.yaw = Math.atan2(dx, dz);
      moving = true;
    }
    // stuck far away (other side of a wall, locked zone…): pop back to the player
    if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > 28 || !g.walkable(this.pos.x, this.pos.z)) this.placeNear();
    if (this.target && d < 1.0) {
      g.collectPickups(this.pos, g.player.carrier, 1.2, this.types());
      this.happy = 1;
      this.target = null;
      this.seekT = 0.1;
    }
    // animate
    this.hop += dt * (moving ? 14 : 3);
    const bounce = moving ? Math.abs(Math.sin(this.hop)) * 0.12 : Math.sin(this.hop) * 0.01;
    this.happy = Math.max(0, this.happy - dt * 2);
    this.group.position.set(this.pos.x, bounce + this.happy * Math.abs(Math.sin(time * 18)) * 0.25, this.pos.z);
    const cur = this.group.rotation.y;
    let diff = this.yaw - cur;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.group.rotation.y = cur + diff * Math.min(1, dt * 10);
    this.tail.rotation.y = Math.sin(time * (moving ? 12 : 4)) * (0.35 + this.happy * 0.4);
    this.legs.forEach((l, i) => (l.rotation.x = moving ? Math.sin(this.hop + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.7 : 0));
    this.body.rotation.x = moving ? Math.sin(this.hop * 2) * 0.05 : 0;
  }

  /** Hop to a walkable spot right next to the player. */
  placeNear(): void {
    const p = this.g.player.pos;
    for (const [dx, dz] of [
      [-1, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
    ]) {
      if (this.g.walkable(p.x + dx, p.z + dz)) {
        this.pos.set(p.x + dx, 0, p.z + dz);
        return;
      }
    }
    this.pos.set(p.x, 0, p.z);
  }

  private types(): readonly ItemType[] {
    return this.g.player.carrier.free > 0 ? [...CARRY_TYPES, 'coin'] : ['coin'];
  }

  /** Nearest resting, unclaimed pickup within reach of the player. */
  private findTarget(): { x: number; z: number; pk: object } | null {
    const g = this.g;
    const p = g.player.pos;
    const types = this.types();
    const r2 = this.radius * this.radius;
    let best: { x: number; z: number; pk: object } | null = null;
    let bd = Infinity;
    for (const pk of g.pickups.list) {
      if (pk.claimed || pk.vy !== 0 || !types.includes(pk.type) || this.ignore.has(pk)) continue;
      const dp = (pk.x - p.x) ** 2 + (pk.z - p.z) ** 2;
      if (dp > r2) continue;
      if (!g.walkable(pk.x, pk.z, 0.1)) continue;
      const d = (pk.x - this.pos.x) ** 2 + (pk.z - this.pos.z) ** 2;
      if (d < bd) {
        bd = d;
        best = { x: pk.x, z: pk.z, pk };
      }
    }
    return best;
  }
}
