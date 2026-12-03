// Camp walls: palisades (stone once upgraded) along the camp edges with gates
// that swing open for friendlies. Enemies can't cross a standing wall: they
// stop and bash it until it breaks. Repaired with planks / logs / bricks.
import * as THREE from 'three';
import { COLORS, type CarryType } from '../config';
import { WALL_BY_ID, type WallDef } from '../world/layout';
import { MAT, merge, paint } from '../world/meshes';
import { SPIKES, wallHp } from '../danger';
import type { Game } from '../Game';
import { clamp, damp, easeOutBack } from '../util';

export const WALL_REPAIR: Partial<Record<CarryType, number>> = { plank: 15, log: 6, brick: 45 };
/** Wall Strength level at which walls are rebuilt in stone. */
const STONE_LEVEL = SPIKES.from;
/** How far from the wall line enemies are held. */
const HOLD = 0.5;

function T(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz)), new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(m);
}

interface Door {
  pivot: THREE.Group;
  closed: number;
  open: number;
  cur: number;
  cx: number;
  cz: number;
}

export interface Wall {
  def: WallDef;
  hp: number;
  down: boolean;
  group: THREE.Group;
  doors: Door[];
  stone: boolean;
  /** 0 = standing, 1 = fully collapsed (animated). */
  fall: number;
  shake: number;
  /** Game time of the last hit, for the HUD "under attack" flash. */
  lastHit: number;
  /** … and where it was. */
  hitX: number;
  hitZ: number;
  colliders: Array<[number, number, number]>;
  /** World centre used for HP bars / effects. */
  cx: number;
  cz: number;
}

export class Walls {
  list: Wall[] = [];
  private byId = new Map<string, Wall>();
  constructor(private g: Game) {}

  get(id: string | null): Wall | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  maxHp(): number {
    return wallHp(this.g.save.upgrades.walls);
  }

  /** World point for coordinate `u` along the wall at height y. */
  private at(d: WallDef, u: number, off = 0): [number, number] {
    return d.axis === 'z' ? [u, d.line + off] : [d.line + off, u];
  }

  build(id: string, animate: boolean): void {
    if (this.byId.has(id)) return;
    const def = WALL_BY_ID[id];
    if (!def) return;
    const saved = this.g.save.walls[id];
    const hp = typeof saved === 'number' && Number.isFinite(saved) ? clamp(saved, 0, this.maxHp()) : this.maxHp();
    const [cx, cz] = this.at(def, (def.gaps[0][0] + def.gaps[0][1]) / 2);
    const wasDown = hp <= 0 || !!this.g.save.wallsDown[id];
    const w: Wall = { def, hp, down: false, group: new THREE.Group(), doors: [], stone: false, fall: 0, shake: 0, lastHit: -99, hitX: cx, hitZ: cz, colliders: [], cx, cz };
    this.list.push(w);
    this.byId.set(id, w);
    this.g.save.walls[id] = hp;
    this.g.scene.add(w.group);
    this.rebuild(w);
    if (wasDown) {
      w.down = true;
      w.fall = 1;
      w.group.visible = false;
    } else this.setColliders(w, true);
    if (animate) {
      w.group.scale.setScalar(0.001);
      w.fall = -1; // pop-in marker
    }
  }

  /** (Re)create meshes, e.g. when walls are upgraded to stone. */
  rebuild(w: Wall): void {
    const stone = this.g.save.upgrades.walls >= STONE_LEVEL;
    w.stone = stone;
    for (const c of [...w.group.children]) {
      w.group.remove(c);
      c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    w.doors = [];
    const d = w.def;
    const parts: THREE.BufferGeometry[] = [];
    const ry = d.axis === 'z' ? 0 : Math.PI / 2;
    // solid stretches between gaps
    const gaps = [...d.gaps].sort((a, b) => a[0] - b[0]);
    const solids: Array<[number, number]> = [];
    let u = d.from;
    for (const [g0, g1] of gaps) {
      if (g0 > u) solids.push([u, g0]);
      u = Math.max(u, g1);
    }
    if (u < d.to) solids.push([u, d.to]);
    let seed = 1;
    for (const [a, b] of solids) {
      if (stone) {
        const len = b - a;
        const [mx, mz] = this.at(d, (a + b) / 2);
        parts.push(paint(T(new THREE.BoxGeometry(len, 1.5, 0.55), mx, 0.75, mz, ry), COLORS.stone, 0.14, seed++));
        parts.push(paint(T(new THREE.BoxGeometry(len + 0.1, 0.16, 0.7), mx, 1.55, mz, ry), 0xb3bcc6, 0.1, seed++));
        for (let k = a + 0.3; k < b - 0.2; k += 0.9) {
          const [x, z] = this.at(d, k);
          parts.push(paint(T(new THREE.BoxGeometry(0.45, 0.38, 0.6), x, 1.8, z, ry), 0xc7ced6, 0.12, seed++));
        }
        // spikes point out of the camp
        for (let k = a + 0.35; k < b - 0.2; k += 0.7) {
          const [x, z] = this.at(d, k, d.out * 0.42);
          const spike = new THREE.ConeGeometry(0.1, 0.55, 5).rotateX((d.out * Math.PI) / 2.6);
          parts.push(paint(T(spike, x, 0.85 + (Math.round(k * 10) % 2) * 0.35, z, ry), 0x5a4636, 0.1, seed++));
        }
      } else {
        for (let k = a + 0.17; k < b; k += 0.36) {
          const h = 1.55 + ((seed * 37) % 7) * 0.05;
          const [x, z] = this.at(d, k, (((seed * 13) % 5) - 2) * 0.02);
          parts.push(paint(T(new THREE.CylinderGeometry(0.17, 0.18, h, 6), x, h / 2, z), seed % 2 ? COLORS.wood : 0xb57a45, 0.12, seed));
          parts.push(paint(T(new THREE.ConeGeometry(0.17, 0.32, 6), x, h + 0.16, z), COLORS.woodDark, 0.1, seed));
          seed++;
        }
        for (const y of [0.55, 1.2]) {
          const [mx, mz] = this.at(d, (a + b) / 2, d.out * -0.2);
          parts.push(paint(T(new THREE.BoxGeometry(b - a, 0.12, 0.1), mx, y, mz, ry), COLORS.woodDark, 0.08, seed++));
        }
      }
    }
    // gate posts + lintel per gap
    for (const [g0, g1] of gaps) {
      for (const k of [g0, g1]) {
        const [x, z] = this.at(d, k);
        if (stone) parts.push(paint(T(new THREE.BoxGeometry(0.75, 2.5, 0.75), x, 1.25, z, ry), 0xa3acb6, 0.12, seed++));
        else parts.push(paint(T(new THREE.CylinderGeometry(0.26, 0.28, 2.5, 7), x, 1.25, z), COLORS.woodDark, 0.1, seed++));
        const [tx, tz] = this.at(d, k);
        parts.push(paint(T(new THREE.ConeGeometry(stone ? 0.5 : 0.32, 0.45, stone ? 4 : 7), tx, 2.72, tz, stone ? Math.PI / 4 : 0), stone ? 0x5a6a85 : 0xd2583c, 0.08, seed++));
      }
      const [mx, mz] = this.at(d, (g0 + g1) / 2);
      parts.push(paint(T(new THREE.BoxGeometry(g1 - g0 + 0.5, 0.26, 0.32), mx, 2.3, mz, ry), stone ? 0xb3bcc6 : COLORS.wood, 0.08, seed++));
      // doors: one leaf per side, pivoting at the posts
      const leaf = (g1 - g0) / 2 - 0.08;
      for (const side of [0, 1] as const) {
        const k = side ? g1 : g0;
        const [px, pz] = this.at(d, k);
        const pivot = new THREE.Group();
        pivot.position.set(px, 0, pz);
        const lp: THREE.BufferGeometry[] = [];
        for (let i = 0; i < 4; i++) lp.push(paint(T(new THREE.BoxGeometry(leaf / 4 - 0.03, 1.7, 0.14), 0.12 + (i + 0.5) * (leaf / 4), 0.95), i % 2 ? COLORS.wood : 0xb57a45, 0.1, seed++));
        lp.push(paint(T(new THREE.BoxGeometry(leaf, 0.14, 0.18), 0.12 + leaf / 2, 0.5), COLORS.woodDark, 0.05, seed));
        lp.push(paint(T(new THREE.BoxGeometry(leaf, 0.14, 0.18), 0.12 + leaf / 2, 1.45), COLORS.woodDark, 0.05, seed));
        if (stone) lp.push(paint(T(new THREE.BoxGeometry(leaf, 0.08, 0.2), 0.12 + leaf / 2, 0.98), 0x5a6270, 0.05, seed));
        const m = new THREE.Mesh(merge(lp), MAT.fade);
        m.castShadow = true;
        pivot.add(m);
        // closed: leaf points along the wall towards the gap centre
        const dir = side ? -1 : 1;
        const [ax, az] = d.axis === 'z' ? [dir, 0] : [0, dir];
        const closed = Math.atan2(-az, ax);
        // open: swing into camp
        const [ix, iz] = d.axis === 'z' ? [0, -d.out] : [-d.out, 0];
        const open = Math.atan2(-iz, ix);
        pivot.rotation.y = closed;
        w.group.add(pivot);
        const [cx, cz] = this.at(d, (g0 + g1) / 2);
        w.doors.push({ pivot, closed, open, cur: 0, cx, cz });
      }
    }
    const mesh = new THREE.Mesh(merge(parts), MAT.fade);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    w.group.add(mesh);
  }

  private setColliders(w: Wall, on: boolean): void {
    if (!on) {
      w.colliders = [];
      return;
    }
    const d = w.def;
    const out: Array<[number, number, number]> = [];
    for (let u = d.from + 0.3; u <= d.to - 0.3; u += 0.55) {
      if (d.gaps.some(([a, b]) => u > a - 0.25 && u < b + 0.25)) continue;
      const [x, z] = this.at(d, u);
      out.push([x, z, 0.32]);
    }
    w.colliders = out;
  }

  /** Colliders of every standing wall (players and workers can't walk through). */
  *colliders(): Generator<[number, number, number]> {
    for (const w of this.list) if (!w.down) yield* w.colliders;
  }

  /**
   * Keep an enemy from crossing a standing wall. Called after it moved from
   * (px,pz); returns the wall that stopped it.
   */
  block(pos: THREE.Vector3, px: number, pz: number): Wall | null {
    for (const w of this.list) {
      if (w.down) continue;
      const d = w.def;
      const along = d.axis === 'z' ? pos.x : pos.z;
      if (along < d.from - 0.6 || along > d.to + 0.6) continue;
      const before = ((d.axis === 'z' ? pz : px) - d.line) * d.out;
      const now = ((d.axis === 'z' ? pos.z : pos.x) - d.line) * d.out;
      let fix: number | null = null;
      // decide by the side it started on, so anything nudged into the band is still pushed back
      if (before > 0 && now < HOLD) fix = d.line + d.out * HOLD; // coming in
      else if (before < 0 && now > -HOLD) fix = d.line - d.out * HOLD; // breaking out
      if (fix === null) continue;
      if (d.axis === 'z') pos.z = fix;
      else pos.x = fix;
      return w;
    }
    return null;
  }

  /** Nearest point on the wall line to (x,z), for facing / effects. */
  nearestPoint(w: Wall, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const d = w.def;
    const u = clamp(d.axis === 'z' ? x : z, d.from, d.to);
    const [px, pz] = this.at(d, u);
    return out.set(px, 1, pz);
  }

  /** Signed side of (x,z): >0 outside camp. */
  side(w: Wall, x: number, z: number): number {
    return ((w.def.axis === 'z' ? z : x) - w.def.line) * w.def.out;
  }

  damage(w: Wall, dmg: number, at: THREE.Vector3): void {
    if (w.down) return;
    w.hp = Math.max(0, w.hp - dmg);
    this.g.save.walls[w.def.id] = w.hp;
    w.shake = 1;
    w.lastHit = this.g.time;
    w.hitX = at.x;
    w.hitZ = at.z;
    const near = Math.hypot(at.x - this.g.player.pos.x, at.z - this.g.player.pos.z) < 16;
    if (near) this.g.sfx.chop();
    this.g.particles.burst(at.x, 1.1, at.z, { count: 5, color: w.stone ? [0x9aa3ad, 0xd6dde4] : [0xc58a4e, 0xf0c98e, 0x8a5a2e], speed: 3, up: 3, size: 0.1, life: 0.5 });
    if (w.hp <= 0) this.collapse(w);
  }

  private collapse(w: Wall): void {
    w.down = true;
    this.g.save.wallsDown[w.def.id] = true;
    w.fall = 0.001;
    this.setColliders(w, false);
    const g = this.g;
    g.sfx.fell();
    if (Math.hypot(w.cx - g.player.pos.x, w.cz - g.player.pos.z) < 22) g.shake(0.45);
    const d = w.def;
    for (let u = d.from; u <= d.to; u += 2) {
      const [x, z] = this.at(d, u);
      g.particles.burst(x, 1, z, { count: 6, color: w.stone ? [0x9aa3ad, 0xd6dde4, 0x6f7884] : [0xc58a4e, 0xf0c98e, 0x8a5a2e], speed: 4, up: 5, size: 0.16, life: 0.9 });
    }
    g.toast(`The ${g.wallLabel(d.id)} was smashed! Repair it with planks`);
  }

  /** Add repair HP; brings a collapsed wall back once it's 30% repaired. */
  repair(w: Wall, amount: number): void {
    const max = this.maxHp();
    w.hp = Math.min(max, w.hp + amount);
    this.g.save.walls[w.def.id] = w.hp;
    w.shake = 0.4;
    if (w.down && w.hp >= max * 0.3) {
      w.down = false;
      delete this.g.save.wallsDown[w.def.id];
      w.fall = -1;
      w.group.visible = true;
      w.group.position.y = 0;
      w.group.scale.setScalar(0.001);
      this.setColliders(w, true);
      this.g.sfx.unlock2();
      this.g.toast(`${this.g.wallLabel(w.def.id)} rebuilt!`);
    }
  }

  /** Re-apply max HP (upgrade bought) and switch to stone when it's time. */
  onUpgrade(prevMax: number): void {
    const max = this.maxHp();
    for (const w of this.list) {
      // upgrades add the new headroom to every standing wall
      if (!w.down) w.hp = Math.min(max, w.hp + (max - prevMax));
      this.g.save.walls[w.def.id] = w.hp;
      const stone = this.g.save.upgrades.walls >= STONE_LEVEL;
      if (stone !== w.stone) {
        this.rebuild(w);
        if (!w.down) {
          w.group.scale.setScalar(0.001);
          w.fall = -1;
        }
      }
    }
  }

  update(dt: number, friendlies: Array<{ x: number; z: number }>): void {
    for (const w of this.list) {
      // pop in / collapse animation
      if (w.fall < 0) {
        w.fall = Math.min(0, w.fall + dt / 0.55);
        const t = 1 + w.fall;
        w.group.scale.setScalar(Math.max(0.001, easeOutBack(t)));
        if (w.fall === 0) w.group.scale.setScalar(1);
      } else if (w.fall > 0 && w.fall < 1) {
        w.fall = Math.min(1, w.fall + dt / 0.6);
        w.group.position.y = -w.fall * w.fall * 2.6;
        w.group.rotation.x = 0;
        if (w.fall >= 1) w.group.visible = false;
      }
      if (w.shake > 0) {
        w.shake = Math.max(0, w.shake - dt * 4);
        const s = Math.sin(performance.now() * 0.06) * w.shake * 0.06;
        if (w.def.axis === 'z') w.group.position.z = s;
        else w.group.position.x = s;
      }
      // doors open for anyone friendly close to the gate
      for (const door of w.doors) {
        let want = 0;
        if (!w.down) for (const f of friendlies) if ((f.x - door.cx) ** 2 + (f.z - door.cz) ** 2 < 10) want = 1;
        door.cur += (want - door.cur) * damp(want ? 7 : 4, dt);
        // interpolate the shortest way between closed and open
        let delta = door.open - door.closed;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        door.pivot.rotation.y = door.closed + delta * door.cur;
      }
    }
  }

  dispose(): void {
    for (const w of this.list) this.g.scene.remove(w.group);
  }
}

