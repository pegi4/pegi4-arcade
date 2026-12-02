// Harvestable trees & rocks rendered through InstancedMeshes, with hit-flash,
// felling animation, stumps and pop-up regrowth.
import * as THREE from 'three';
import { CLAM, CRYSTAL, FISH, OBSIDIAN, ORE, ROCK, TREE, type CarryType } from '../config';
import { MAT, clamGeometry, crystalGeometry, fishspotGeometry, obsidianGeometry, oreGeometry, rockGeometry, stumpGeometry, treeGeometry, type TreeKind } from '../world/meshes';
import { BUILDINGS, SPIRE_CLEAR, ZONES, ZONE_BY_ID, buildGround, exclusionCircles, hidesPad, inRect, onPadGround, type ZoneId } from '../world/layout';
import { clamp, easeIn, easeOutBack, easeOutElastic, mulberry32 } from '../util';

export type NodeKind = TreeKind | 'rock' | 'crystal' | 'ore' | 'obsidian' | 'clam' | 'fishspot';

/** Rocks, crystals, gold veins and obsidian are mined; everything else is a tree. */
export const isMineral = (k: NodeKind) => k === 'rock' || k === 'crystal' || k === 'ore' || k === 'obsidian' || k === 'clam' || k === 'fishspot';

/** What a felled node drops. */
export function nodeItem(k: NodeKind): CarryType {
  return k === 'rock' ? 'stone' : k === 'crystal' ? 'crystal' : k === 'ore' ? 'ore' : k === 'obsidian' ? 'obsidian' : k === 'clam' ? 'pearl' : k === 'fishspot' ? 'fish' : 'log';
}

/** What a node is called, and what you do to it. */
export function nodeLabel(k: NodeKind): { name: string; verb: string } {
  switch (k) {
    case 'rock':
      return { name: 'rock', verb: 'Smash' };
    case 'crystal':
      return { name: 'crystal', verb: 'Smash' };
    case 'ore':
      return { name: 'ore vein', verb: 'Mine' };
    case 'obsidian':
      return { name: 'obsidian spire', verb: 'Mine' };
    case 'clam':
      return { name: 'oyster', verb: 'Open' };
    case 'fishspot':
      return { name: 'fishing spot', verb: 'Fish' };
    default:
      return { name: 'tree', verb: 'Chop' };
  }
}

/** Seconds until a felled node grows back. */
export function respawnOf(k: NodeKind): number {
  return !isMineral(k) ? TREE.respawn : k === 'crystal' ? CRYSTAL.respawn : k === 'ore' ? ORE.respawn : k === 'obsidian' ? OBSIDIAN.respawn : k === 'clam' ? CLAM.respawn : k === 'fishspot' ? FISH.respawn : ROCK.respawn;
}
/** A felled node grows back in `secs`; the shortest wait wins. */
export function quicken(n: ResNode, secs: number): void {
  n.quick = n.quick ? Math.min(n.quick, secs) : secs;
}
/** All respawn bonuses together never go below this. */
const RESPAWN_FLOOR = 0.5;
/** Chance that a node grows back golden. */
const GOLDEN_REGROW = 0.025;

export type NodeState = 'hidden' | 'alive' | 'falling' | 'stump' | 'growing';

export interface ResNode {
  id: number;
  kind: NodeKind;
  x: number;
  z: number;
  zone: ZoneId;
  hp: number;
  maxHp: number;
  state: NodeState;
  t: number;
  yaw: number;
  size: number;
  fallX: number;
  fallZ: number;
  flash: number;
  shake: number;
  index: number;
  claimedBy: number;
  radius: number;
  yields: number;
  lastHitter: unknown;
  dirty: boolean;
  delay: number;
  /** Rare jackpot node: tinted gold, sparkles, pays out big. */
  golden: boolean;
  /** This one regrows in so many seconds (0 = as usual). */
  quick: number;
  /** Share of the shortest usual wait it took to grow back (below 1: something made it quicker). */
  waited: number;
  /** Ancient Node (Region Renown): what it goes back to once it has been felled. */
  ancient: { hp: number; size: number; radius: number } | null;
  /** Seconds since it turned golden (it fades back after a while). */
  goldenAge: number;
  /** Something else stands here: never shown. */
  blocked: boolean;
}

const KINDS: NodeKind[] = ['round', 'roundBig', 'pine', 'pineBig', 'rock', 'crystal', 'ore', 'obsidian', 'clam', 'fishspot'];

const CRYSTAL_MAT = (() => {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.emissive = new THREE.Color(0x3a1a80);
  return m;
})();
const ORE_MAT = (() => {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.emissive = new THREE.Color(0x2a1c00);
  return m;
})();
const SHINE_MAT = (() => {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.emissive = new THREE.Color(0x1a2a3a);
  return m;
})();
const OBSIDIAN_MAT = (() => {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.emissive = new THREE.Color(0x3a0c00);
  return m;
})();

/** Height and radius of a standing node. */
function bulk(n: ResNode): [number, number] {
  const s = n.size;
  switch (n.kind) {
    case 'round':
      return [2.75 * s, 1.05 * s];
    case 'roundBig':
      return [3.6 * s, 1.4 * s];
    case 'pine':
      return [2.9 * s, 0.7 * s];
    case 'pineBig':
      return [3.8 * s, 0.95 * s];
    case 'crystal':
    case 'obsidian':
      return [1.9 * s, 0.6 * s];
    default:
      return [1.2 * s, 0.75 * s];
  }
}

/** Squares this wide: wider than any node is. */
const CELL = 5;
const cellOf = (v: number) => Math.floor(v / CELL);
const cellKey = (x: number, z: number) => x * 4096 + z;

export class Nodes {
  list: ResNode[] = [];
  /** Nodes by map square: they never move, and everyone who walks asks for those around. */
  private cells = new Map<number, ResNode[]>();
  private meshes = new Map<NodeKind, THREE.InstancedMesh>();
  private stumps: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private axis = new THREE.Vector3();
  private q2 = new THREE.Quaternion();
  onFelled: ((n: ResNode) => void) | null = null;
  /** Respawn time factor (bonuses) and golden chance factor. */
  respawnMul: (n: ResNode) => number = () => 1;
  goldenMul: (n: ResNode) => number = () => 1;

  constructor(scene: THREE.Scene) {
    const rnd = mulberry32(1337);
    const excl = exclusionCircles();
    let id = 0;
    const counts = new Map<NodeKind, number>();
    for (const z of ZONES) {
      if (z.trees + z.rocks === 0) continue;
      const placed: Array<[number, number]> = [];
      const tryPlace = (minGap: number): [number, number] | null => {
        for (let attempt = 0; attempt < 60; attempt++) {
          const x = z.rect.x0 + 1.4 + rnd() * (z.rect.x1 - z.rect.x0 - 2.8);
          const zz = z.rect.z0 + 1.4 + rnd() * (z.rect.z1 - z.rect.z0 - 2.8);
          if (excl.some(([ex, ez, er]) => (ex - x) ** 2 + (ez - zz) ** 2 < er * er)) continue;
          if (placed.some(([px, pz]) => (px - x) ** 2 + (pz - zz) ** 2 < minGap * minGap)) continue;
          // camp: keep trees towards the edges so the middle stays open
          if (z.id === 'camp' && Math.abs(x) < 7.5 && Math.abs(zz) < 7.5 && rnd() < 0.85) continue;
          return [x, zz];
        }
        return null;
      };
      for (let i = 0; i < z.rocks; i++) {
        const p = tryPlace(2.6);
        if (!p) continue;
        placed.push(p);
        this.list.push(this.make(id++, 'rock', p[0], p[1], z.id, rnd));
      }
      for (let i = 0; i < z.trees; i++) {
        const p = tryPlace(1.75);
        if (!p) continue;
        placed.push(p);
        const big = rnd() < z.bigTreeChance;
        const pine = z.pine ? rnd() < 0.75 : rnd() < 0.15;
        const kind: NodeKind = pine ? (big ? 'pineBig' : 'pine') : big ? 'roundBig' : 'round';
        this.list.push(this.make(id++, kind, p[0], p[1], z.id, rnd));
      }
      for (let i = 0; i < (z.crystals ?? 0); i++) {
        const p = tryPlace(2.4);
        if (!p) continue;
        placed.push(p);
        this.list.push(this.make(id++, 'crystal', p[0], p[1], z.id, rnd));
      }
      // fishing spots ring the lagoon, just inside the water's edge
      for (let i = 0; i < (z.fishspots ?? 0); i++) {
        const L = BUILDINGS.lagoon;
        const a = (i / (z.fishspots ?? 1)) * Math.PI * 2 + rnd() * 0.3;
        const r = L.r - 0.35;
        this.list.push(this.make(id++, 'fishspot', L.x + Math.cos(a) * r, L.z + Math.sin(a) * r, z.id, rnd));
      }
      for (const [kind, count] of [['ore', z.ores ?? 0], ['obsidian', z.obsidian ?? 0], ['clam', z.clams ?? 0]] as Array<[NodeKind, number]>) {
        for (let i = 0; i < count; i++) {
          const p = tryPlace(2.6);
          if (!p) continue;
          placed.push(p);
          this.list.push(this.make(id++, kind, p[0], p[1], z.id, rnd));
        }
      }
    }
    this.clearPads();
    for (const n of this.list) {
      const k = cellKey(cellOf(n.x), cellOf(n.z));
      const cell = this.cells.get(k);
      if (cell) cell.push(n);
      else this.cells.set(k, [n]);
    }
    for (const n of this.list) {
      n.index = counts.get(n.kind) ?? 0;
      counts.set(n.kind, n.index + 1);
    }
    for (const k of KINDS) {
      const geo = k === 'rock' ? rockGeometry(7) : k === 'crystal' ? crystalGeometry(11) : k === 'ore' ? oreGeometry(13) : k === 'obsidian' ? obsidianGeometry(17) : k === 'clam' ? clamGeometry(19) : k === 'fishspot' ? fishspotGeometry() : treeGeometry(k, k.length * 3);
      const mat = k === 'rock' ? MAT.std : k === 'crystal' ? CRYSTAL_MAT : k === 'ore' ? ORE_MAT : k === 'obsidian' ? OBSIDIAN_MAT : k === 'clam' || k === 'fishspot' ? SHINE_MAT : MAT.canopy;
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, counts.get(k) ?? 0));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(im.count * 3).fill(1), 3);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      scene.add(im);
      this.meshes.set(k, im);
    }
    this.stumps = new THREE.InstancedMesh(stumpGeometry(), MAT.std, this.list.length);
    this.stumps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stumps.castShadow = true;
    this.stumps.receiveShadow = true;
    this.stumps.frustumCulled = false;
    this.stumps.count = 0;
    scene.add(this.stumps);
    for (const n of this.list) n.dirty = true;
  }

  /** Nodes that stand on a pad or would hide one move to the nearest free spot of their region. */
  private clearPads(): void {
    const excl = buildGround();
    for (const n of this.list) {
      if (n.kind === 'fishspot') continue;
      const [h, r] = bulk(n);
      const bad = (x: number, z: number) => onPadGround(x, z) || hidesPad(x, z, h, r);
      if (!bad(n.x, n.z)) continue;
      const rect = ZONE_BY_ID[n.zone].rect;
      const free = (x: number, z: number, gap: number, margin: number, heart: number) =>
        inRect(rect, x, z, margin) &&
        !bad(x, z) &&
        // the heart of the camp and its ways stay open
        !(n.zone === 'camp' && (Math.min(Math.abs(x), Math.abs(z)) < 1.7 || Math.hypot(x, z) < heart)) &&
        !excl.some(([ex, ez, er]) => (ex - x) ** 2 + (ez - z) ** 2 < er * er) &&
        !SPIRE_CLEAR.some(([ex, ez, er]) => (ex - x) ** 2 + (ez - z) ** 2 < er * er) &&
        !this.list.some((o) => o !== n && o.zone === n.zone && (o.x - x) ** 2 + (o.z - z) ** 2 < gap * gap);
      // with the usual room around it, else squeezed in (the camp is crowded)
      for (const [gap, margin, heart] of [[isMineral(n.kind) ? 2.4 : 1.75, 1.4, 5], [1.3, 0.9, 5]]) {
        if (!bad(n.x, n.z)) break;
        search: for (let ring = 0.6; ring < 26; ring += 0.6) {
          const steps = Math.ceil(ring * 6);
          for (let i = 0; i < steps; i++) {
            const a = n.yaw + (i / steps) * Math.PI * 2;
            const x = n.x + Math.cos(a) * ring;
            const z = n.z + Math.sin(a) * ring;
            if (!free(x, z, gap, margin, heart)) continue;
            n.x = x;
            n.z = z;
            break search;
          }
        }
      }
      // no room left for it
      if (bad(n.x, n.z)) n.blocked = true;
    }
  }

  private make(id: number, kind: NodeKind, x: number, z: number, zone: ZoneId, rnd: () => number): ResNode {
    const isRock = isMineral(kind);
    const crystal = kind === 'crystal';
    const big = kind === 'roundBig' || kind === 'pineBig';
    const hp = crystal ? CRYSTAL.hp : kind === 'clam' ? CLAM.hp : kind === 'fishspot' ? FISH.hp : kind === 'ore' ? ORE.hp : kind === 'obsidian' ? OBSIDIAN.hp : isRock ? ROCK.hp : big ? TREE.bigHp : TREE.smallHp;
    return {
      id, kind, x, z, zone, hp, maxHp: hp,
      state: 'hidden', t: 0,
      yaw: rnd() * Math.PI * 2,
      size: isRock ? 0.85 + rnd() * 0.3 : 0.85 + rnd() * 0.3,
      fallX: 0, fallZ: 1, flash: 0, shake: 0, index: 0,
      claimedBy: -1,
      radius: kind === 'fishspot' ? 0.5 : kind === 'clam' ? 0.6 : crystal ? 0.75 : isRock ? 0.85 : big ? 0.42 : 0.34,
      yields: kind === 'clam' ? 1 : crystal ? 2 : isRock ? 2 : big ? 3 : 2,
      lastHitter: null, dirty: true, delay: 0, golden: false, goldenAge: 0, quick: 0, waited: 1, ancient: null, blocked: false,
    };
  }

  /** Nodes in this circle never appear (the seeded layout itself stays as it is). */
  blockArea(x: number, z: number, r: number): void {
    for (const n of this.list) if ((n.x - x) ** 2 + (n.z - z) ** 2 < r * r) n.blocked = true;
  }

  /** Reveal all nodes of a zone, optionally with a staggered pop-in. */
  revealZone(zone: ZoneId, animate: boolean, ox = 0, oz = 0): void {
    for (const n of this.list) {
      if (n.zone !== zone || n.state !== 'hidden' || n.blocked) continue;
      if (animate) {
        n.state = 'growing';
        n.t = 0;
        n.delay = 0.25 + Math.hypot(n.x - ox, n.z - oz) * 0.03;
      } else {
        n.state = 'alive';
        n.t = 1;
      }
      n.hp = n.maxHp;
      n.dirty = true;
    }
  }

  /** Turn a standing node or a stump into an Ancient Node (it grows back as one). */
  wakeAncient(n: ResNode, hp: number, size: number, radius: number): void {
    n.ancient = { hp: n.maxHp, size: n.size, radius: n.radius };
    n.maxHp = n.hp = hp;
    n.size *= size;
    n.radius *= radius;
    n.state = 'growing';
    n.t = 0;
    n.delay = 0;
    n.claimedBy = -1;
    n.golden = false;
    n.quick = 0;
    n.waited = 1;
    n.dirty = true;
  }

  isTree(n: ResNode): boolean {
    return !isMineral(n.kind);
  }

  /** Apply damage; returns true if this hit felled the node. */
  hit(n: ResNode, dmg: number, fromX: number, fromZ: number, hitter: unknown): boolean {
    if (n.state !== 'alive') return false;
    n.hp -= dmg;
    n.flash = 1;
    n.shake = 1;
    n.dirty = true;
    n.lastHitter = hitter;
    if (n.hp <= 0) {
      const dx = n.x - fromX;
      const dz = n.z - fromZ;
      const l = Math.hypot(dx, dz) || 1;
      n.fallX = dx / l;
      n.fallZ = dz / l;
      n.state = 'falling';
      n.t = 0;
      n.claimedBy = -1;
      this.onFelled?.(n);
      return true;
    }
    return false;
  }

  /** Nearest harvestable node within `range` of (x,z) measured to its surface. */
  nearest(x: number, z: number, range: number, filter?: (n: ResNode) => boolean): ResNode | null {
    let best: ResNode | null = null;
    let bd = Infinity;
    for (const n of this.list) {
      if (n.state !== 'alive') continue;
      if (filter && !filter(n)) continue;
      const d = Math.hypot(n.x - x, n.z - z) - n.radius;
      if (d < range && d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** Collision: push a circle out of alive nodes. */
  collide(p: THREE.Vector3, r: number): void {
    const cx = cellOf(p.x);
    const cz = cellOf(p.z);
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let z = cz - 1; z <= cz + 1; z++) {
        const cell = this.cells.get(cellKey(x, z));
        if (cell) this.pushOut(p, r, cell);
      }
    }
  }

  private pushOut(p: THREE.Vector3, r: number, list: ResNode[]): void {
    for (const n of list) {
      if (n.state !== 'alive' && n.state !== 'growing') continue;
      const dx = p.x - n.x;
      const dz = p.z - n.z;
      const rr = r + n.radius * 0.8;
      if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p.x = n.x + (dx / d) * rr;
        p.z = n.z + (dz / d) * rr;
      }
    }
  }

  private maxIdx = new Map<NodeKind, number>();

  update(dt: number): void {
    let stumpCount = 0;
    for (const k of KINDS) this.maxIdx.set(k, -1);
    for (const n of this.list) {
      // locked zones sit at the end of each kind's index range, so trimming
      // the draw count skips them entirely
      if (n.state !== 'hidden' && n.index > this.maxIdx.get(n.kind)!) this.maxIdx.set(n.kind, n.index);
      switch (n.state) {
        case 'falling':
          n.t += dt / (this.isTree(n) ? 0.75 : 0.35);
          n.dirty = true;
          if (n.t >= 1) {
            n.state = 'stump';
            n.t = 0;
            if (n.ancient) {
              n.maxHp = n.ancient.hp;
              n.size = n.ancient.size;
              n.radius = n.ancient.radius;
              n.ancient = null;
            }
          }
          break;
        case 'stump':
          n.t += dt;
          if (n.t >= (n.quick || respawnOf(n.kind) * Math.max(RESPAWN_FLOOR, this.respawnMul(n)))) {
            // quickened regrowth is extra wood, not extra Renown or golden finds
            n.waited = n.quick ? Math.min(1, n.quick / (respawnOf(n.kind) * RESPAWN_FLOOR)) : 1;
            n.golden = !n.quick && Math.random() < GOLDEN_REGROW * this.goldenMul(n);
            n.quick = 0;
            n.state = 'growing';
            n.goldenAge = 0;
            n.t = 0;
            n.delay = 0;
            n.hp = n.maxHp;
            n.dirty = true;
          }
          break;
        case 'growing':
          if (n.delay > 0) {
            n.delay -= dt;
            break;
          }
          n.t += dt / 0.7;
          n.dirty = true;
          if (n.t >= 1) {
            n.state = 'alive';
            n.t = 1;
          }
          break;
        case 'alive':
          if (n.flash > 0 || n.shake > 0) {
            n.flash = Math.max(0, n.flash - dt * 6);
            n.shake = Math.max(0, n.shake - dt * 5);
            n.dirty = true;
          }
          break;
      }
      if (this.isTree(n) && (n.state === 'stump' || (n.state === 'falling' && n.t > 0.5) || (n.state === 'growing' && n.t < 0.3))) {
        this.v.set(n.x, 0, n.z);
        this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, n.yaw);
        const sc = n.size * (n.kind.endsWith('Big') ? 1.3 : 1);
        this.s.set(sc, sc, sc);
        this.m.compose(this.v, this.q, this.s);
        this.stumps.setMatrixAt(stumpCount++, this.m);
      }
      if (!n.dirty) continue;
      n.dirty = false;
      const im = this.meshes.get(n.kind)!;
      let scale = n.size;
      let sy = 1;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, n.yaw);
      this.v.set(n.x, 0, n.z);
      if (n.state === 'hidden') scale = 0;
      else if (n.state === 'stump') scale = 0;
      else if (n.state === 'growing') {
        if (n.delay > 0) scale = 0;
        else scale *= easeOutElastic(clamp(n.t, 0, 1));
      } else if (n.state === 'falling') {
        if (this.isTree(n)) {
          const ft = clamp(n.t / 0.6, 0, 1);
          const ang = easeIn(ft) * (Math.PI / 2 - 0.1);
          this.axis.set(n.fallZ, 0, -n.fallX).normalize();
          this.q2.setFromAxisAngle(this.axis, ang);
          this.q.premultiply(this.q2);
          // sink & shrink after impact
          if (n.t > 0.6) scale *= 1 - easeIn((n.t - 0.6) / 0.4);
        } else {
          scale *= 1 - easeOutBack(clamp(n.t, 0, 1)) * 0.98;
        }
      } else if (n.state === 'alive') {
        if (n.shake > 0) {
          const w = Math.sin(n.shake * 30) * 0.06 * n.shake;
          this.e.set(w * n.fallZ, 0, w);
          this.q2.setFromEuler(this.e);
          this.q.premultiply(this.q2);
          sy = 1 - n.shake * 0.06;
        }
        // hp-based squish for rocks
        if (isMineral(n.kind)) scale *= 0.75 + 0.25 * (n.hp / n.maxHp);
      }
      this.s.set(scale, scale * sy, scale);
      this.m.compose(this.v, this.q, this.s);
      im.setMatrixAt(n.index, this.m);
      im.instanceMatrix.needsUpdate = true;
      const f = 1 + n.flash * 1.6;
      if (n.golden) this.c.setRGB(2.9 * f, 1.15 * f, 0.18 * f);
      else if (n.ancient) this.c.setRGB(0.75 * f, 1.35 * f, 1.9 * f);
      else this.c.setRGB(f, f, f);
      im.setColorAt(n.index, this.c);
      im.instanceColor!.needsUpdate = true;
    }
    for (const k of KINDS) this.meshes.get(k)!.count = this.maxIdx.get(k)! + 1;
    this.stumps.count = stumpCount;
    this.stumps.instanceMatrix.needsUpdate = true;
  }

  activeTrees(zoneOk: (z: ZoneId) => boolean): ResNode[] {
    return this.list.filter((n) => n.state === 'alive' && this.isTree(n) && zoneOk(n.zone));
  }

  inZoneRect(n: ResNode): boolean {
    const z = ZONES.find((zz) => zz.id === n.zone)!;
    return inRect(z.rect, n.x, n.z);
  }
}
