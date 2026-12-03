// Uncollected gold beside the market. It grows with the logarithm of the amount the
// whole way: loose coins, coin stacks, sacks, chests, bars, and at last a treasure
// mound almost four units high. Instanced; matrices are rebuilt only when it changes.
import * as THREE from 'three';
import { MAT, itemGeometry, merge, paint } from '../world/meshes';
import { clamp, damp, mulberry32 } from '../util';
import type { Game } from '../Game';

/** Height and radius at 1, 10, 100, 1k … gold. */
const HEIGHT = [0, 0.06, 0.2, 0.55, 1.0, 1.55, 2.1, 2.7, 3.25, 3.65, 3.85];
const RADIUS = [0.3, 0.45, 0.6, 0.85, 1.08, 1.3, 1.48, 1.64, 1.78, 1.88, 1.92];
const COINS = 170;
const STACKS = 10;
const SACKS = 8;
const CHESTS = 5;
const BARS = 72;
const GEMS = 26;
/** The heap itself shows from here on (log10). */
const HEAP_FROM = 2.3;

function at(table: readonly number[], l: number): number {
  const i = Math.min(table.length - 2, Math.max(0, Math.floor(l)));
  return table[i] + (table[i + 1] - table[i]) * clamp(l - i, 0, 1);
}

/** Height of the unit heap at `rho` (0 centre … 1 rim). */
const heap = (rho: number) => Math.max(0, 1 - Math.pow(rho, 1.35));

function move(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  return g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
}

function heapGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(5);
  const rings = 8;
  const segs = 20;
  const pos: number[] = [0, 1, 0];
  for (let r = 1; r <= rings; r++) {
    const rho = r / rings;
    for (let s = 0; s < segs; s++) {
      const a = ((s + (r % 2) * 0.5) / segs) * Math.PI * 2;
      const k = rho * (1 + (r < rings ? (rnd() - 0.5) * 0.1 : 0));
      pos.push(Math.cos(a) * k, heap(rho) + (r < rings ? (rnd() - 0.5) * 0.05 : -0.02), Math.sin(a) * k);
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs;
    const b0 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const n = (s + 1) % segs;
      // odd rings are turned half a step
      if (r % 2) idx.push(a0 + s, a0 + n, b0 + n, a0 + s, b0 + n, b0 + s);
      else idx.push(a0 + s, a0 + n, b0 + s, a0 + n, b0 + n, b0 + s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return paint(flat, 0xffb71c, 0.2, 9);
}

function stackGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(11);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) parts.push(paint(new THREE.CylinderGeometry(0.15, 0.15, 0.052, 9).translate((rnd() - 0.5) * 0.035, 0.03 + i * 0.056, (rnd() - 0.5) * 0.035), i % 2 ? 0xffc93c : 0xf2ae1e, 0.06, i));
  return merge(parts);
}

function sackGeometry(): THREE.BufferGeometry {
  return merge([
    paint(new THREE.SphereGeometry(0.34, 8, 6).scale(1, 0.86, 1).translate(0, 0.27, 0), 0xc9a26a, 0.1, 3),
    paint(new THREE.CylinderGeometry(0.16, 0.1, 0.16, 8).translate(0, 0.6, 0), 0xc9a26a, 0.1, 4),
    paint(new THREE.TorusGeometry(0.11, 0.035, 5, 9).rotateX(Math.PI / 2).translate(0, 0.53, 0), 0x7a4b2a, 0.05, 5),
    paint(new THREE.SphereGeometry(0.13, 7, 4).scale(1, 0.5, 1).translate(0, 0.68, 0), 0xffd23f, 0.12, 6),
  ]);
}

function chestGeometry(): THREE.BufferGeometry {
  const wood = 0x9a5f2e;
  const iron = 0xe0b04a;
  return merge([
    paint(new THREE.BoxGeometry(0.74, 0.4, 0.5).translate(0, 0.2, 0), wood, 0.12, 1),
    paint(new THREE.BoxGeometry(0.78, 0.07, 0.54).translate(0, 0.4, 0), iron, 0.06, 2),
    paint(new THREE.BoxGeometry(0.08, 0.42, 0.53).translate(-0.24, 0.2, 0), iron, 0.06, 3),
    paint(new THREE.BoxGeometry(0.08, 0.42, 0.53).translate(0.24, 0.2, 0), iron, 0.06, 4),
    // open lid
    paint(move(new THREE.BoxGeometry(0.76, 0.14, 0.5), 0, 0.62, -0.32, -1.15), wood, 0.12, 5),
    paint(new THREE.SphereGeometry(0.33, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 0.68).translate(0, 0.4, 0), 0xffc21a, 0.18, 6),
  ]);
}

function crownGeometry(): THREE.BufferGeometry {
  const parts = [paint(new THREE.CylinderGeometry(0.42, 0.36, 0.2, 10, 1, true), 0xffd23f, 0.06, 1)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(paint(new THREE.ConeGeometry(0.12, 0.32, 4).translate(Math.cos(a) * 0.38, 0.24, Math.sin(a) * 0.38), 0xffd23f, 0.06, 2 + i));
    parts.push(paint(new THREE.OctahedronGeometry(0.075, 0).translate(Math.cos(a) * 0.4, 0.43, Math.sin(a) * 0.4), i % 2 ? 0xff4f6e : 0x4fc3ff, 0.04, 8 + i));
  }
  return merge(parts);
}

interface Spot {
  a: number;
  rho: number;
  spin: number;
  k: number;
}

const GEM_COLORS = [0xff4f6e, 0x4fc3ff, 0x6ef08a, 0xd08bff].map((c) => new THREE.Color(c));

export class GoldPile {
  /** Nobody walks through it. */
  radius = 0;
  height = 0;
  private group = new THREE.Group();
  private heap: THREE.Mesh;
  private crown: THREE.Mesh;
  private coins: THREE.InstancedMesh;
  private stacks: THREE.InstancedMesh;
  private sacks: THREE.InstancedMesh;
  private chests: THREE.InstancedMesh;
  private bars: THREE.InstancedMesh;
  private gems: THREE.InstancedMesh;
  private spots: Record<'coins' | 'rim' | 'bars' | 'gems', Spot[]>;
  /** log10 of the amount, as shown. */
  private l = -1;
  private built = -9;
  private builtCoins = -1;
  private punch = 0;
  private sparkT = 0;
  private r = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private n = new THREE.Vector3();

  constructor(scene: THREE.Scene, private x: number, private z: number) {
    const gold = MAT.std.clone() as THREE.MeshLambertMaterial;
    gold.emissive = new THREE.Color(0x6a4a00);
    const gem = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x2a2a2a });
    this.group.position.set(x, 0, z);
    scene.add(this.group);
    this.heap = new THREE.Mesh(heapGeometry(), gold);
    this.heap.castShadow = this.heap.receiveShadow = true;
    this.crown = new THREE.Mesh(crownGeometry(), gold);
    this.crown.castShadow = true;
    this.group.add(this.heap, this.crown);
    this.heap.visible = this.crown.visible = false;
    const sphere = new THREE.Sphere(new THREE.Vector3(0, 1.8, 0), 4);
    const many = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) => {
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.castShadow = true;
      im.receiveShadow = true;
      im.count = 0;
      im.visible = false;
      im.boundingSphere = sphere;
      this.group.add(im);
      return im;
    };
    this.coins = many(itemGeometry('coin'), gold, COINS);
    this.coins.castShadow = false;
    this.stacks = many(stackGeometry(), gold, STACKS);
    this.sacks = many(sackGeometry(), MAT.std, SACKS);
    this.chests = many(chestGeometry(), gold, CHESTS);
    this.bars = many(itemGeometry('goldbar'), gold, BARS);
    this.gems = many(new THREE.OctahedronGeometry(0.13, 0), gem, GEMS);
    for (let i = 0; i < GEMS; i++) this.gems.setColorAt(i, GEM_COLORS[i % GEM_COLORS.length]);
    const rnd = mulberry32(77);
    const make = (n: number, lo: number, hi: number): Spot[] =>
      Array.from({ length: n }, (_, i) => ({ a: i * 2.39996 + rnd() * 0.3, rho: lo + (hi - lo) * Math.sqrt((i + 0.5) / n), spin: rnd() * 6.28, k: rnd() }));
    // the rim fills up on the camera side first (it looks from +x +z)
    const rim = [0, 1, -1, 2, -2, 3, -3, 4].map((i) => ({ a: Math.PI / 4 + i * 0.62, rho: 0.9, spin: rnd() * 0.6 - 0.3, k: rnd() }));
    this.spots = { coins: make(COINS, 0.02, 1.08), rim, bars: make(BARS, 0.1, 0.88), gems: make(GEMS, 0.12, 0.92) };
  }

  /** A spot on the pile, for coins to land on or leave from. */
  spot(out: THREE.Vector3): THREE.Vector3 {
    const a = Math.random() * 6.28;
    const rho = Math.random() * 0.7;
    return out.set(this.x + Math.cos(a) * rho * this.r, heap(rho) * this.height + 0.08, this.z + Math.sin(a) * rho * this.r);
  }

  /** Some of it was just picked up. */
  taken(): void {
    this.punch = 1;
  }

  update(dt: number, time: number, amount: number, g: Game): void {
    const want = amount >= 1 ? Math.min(HEIGHT.length - 1, Math.log10(amount)) : -1;
    if (this.l < -0.9 && want > 0 && this.built < -8) this.l = want;
    else this.l += (want - this.l) * damp(want < this.l ? 9 : 3.5, dt);
    if (Math.abs(want - this.l) < 0.004) this.l = want;
    const loose = Math.min(60, Math.ceil(amount / 3));
    if (Math.abs(this.l - this.built) > 0.01 || (this.l !== this.built && this.l === want) || loose !== this.builtCoins) this.build(loose);
    this.punch = Math.max(0, this.punch - dt * 6);
    const w = Math.sin(this.punch * Math.PI) * 0.035;
    this.group.scale.set(1 + w, 1 - w, 1 + w);
    if (this.crown.visible) {
      this.crown.rotation.y = time * 0.6;
      this.crown.position.y = this.height + 0.22 + Math.sin(time * 1.8) * 0.06;
    }
    // it glitters, more the richer it is
    this.sparkT -= dt;
    if (this.sparkT > 0 || this.l < 2) return;
    this.sparkT = 0.9 / (this.l - 1);
    const p = g.player.pos;
    if ((p.x - this.x) ** 2 + (p.z - this.z) ** 2 > 400) return;
    this.spot(this.p);
    g.particles.burst(this.p.x, this.p.y + 0.1, this.p.z, { count: 1, color: GLITTER, speed: 0.25, up: 0.7, size: 0.1, life: 0.55, gravity: 0.6 });
  }

  /** Put an instance on the heap's surface, leaning with the slope. */
  private lay(im: THREE.InstancedMesh, i: number, s: Spot, rho: number, lift: number, scale: number, lean: number): void {
    const c = Math.cos(s.a);
    const sn = Math.sin(s.a);
    const on = Math.min(1, rho);
    const slope = this.heap.visible && rho < 1 ? (1.35 * Math.pow(Math.max(0.05, on), 0.35) * this.height) / this.r : 0;
    this.n.set(c * slope * lean, 1, sn * slope * lean).normalize();
    this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.n);
    this.q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.spin);
    this.q.multiply(this.q2);
    this.p.set(c * rho * this.r, (this.heap.visible ? heap(on) * this.height : 0) + lift, sn * rho * this.r);
    this.s.setScalar(scale);
    this.m.compose(this.p, this.q, this.s);
    im.setMatrixAt(i, this.m);
  }

  private done(im: THREE.InstancedMesh, n: number): void {
    im.count = n;
    im.visible = n > 0;
    if (n) im.instanceMatrix.needsUpdate = true;
  }

  private build(loose: number): void {
    this.built = this.l;
    this.builtCoins = loose;
    const l = this.l;
    const h = (this.height = at(HEIGHT, l));
    const r = (this.r = at(RADIUS, l));
    this.radius = l > HEAP_FROM ? r * 0.82 : 0;
    this.heap.visible = l > HEAP_FROM;
    this.heap.scale.set(r, h, r);
    this.crown.visible = l > 7.7;
    const { coins, rim, bars, gems } = this.spots;
    // how far along something is that starts at `from` and is complete at `to`
    const part = (from: number, to: number, n: number) => Math.round(clamp((l - from) / (to - from), 0, 1) * n);

    const nc = Math.min(COINS, l < 2.3 ? loose : Math.round(50 + (l - 2.3) * 24));
    for (let i = 0; i < nc; i++) this.lay(this.coins, i, coins[i], coins[i].rho * (nc < 60 ? 0.55 + (0.5 * nc) / 60 : 1), 0.03 + (this.heap.visible ? 0 : (i % 5) * 0.02), 1, 1);
    this.done(this.coins, nc);

    // stacks at the foot, until sacks and chests take their place
    const ns = part(1.6, 3.4, STACKS) - part(4.2, 5.6, STACKS);
    for (let i = 0; i < ns; i++) {
      const s = rim[i % rim.length];
      this.lay(this.stacks, i, s, i < rim.length ? 1.08 : 0.8, i < rim.length ? 0 : -0.05, 0.8 + s.k * 0.5, 0);
    }
    this.done(this.stacks, ns);

    const nk = part(3.2, 5.4, SACKS);
    const nch = part(4.6, 7, CHESTS);
    for (let i = 0; i < nk; i++) {
      const s = rim[rim.length - 1 - i];
      this.lay(this.sacks, i, s, 0.97, -0.02, 0.85 + s.k * 0.3 + (l - 3) * 0.03, 0);
    }
    this.done(this.sacks, nk);
    for (let i = 0; i < nch; i++) {
      // chests stand in the heap, facing outwards
      const s = rim[i];
      const keep = s.spin;
      s.spin = Math.PI / 2 - s.a + keep * 0.5;
      this.lay(this.chests, i, s, 0.78, 0.02, 1 + (l - 4.6) * 0.06, 0.2);
      s.spin = keep;
    }
    this.done(this.chests, nch);

    const nb = part(5, 8.2, BARS);
    for (let i = 0; i < nb; i++) this.lay(this.bars, i, bars[i], bars[i].rho, 0.04 + (i % 3) * 0.07, 1.15, 0.85);
    this.done(this.bars, nb);
    const ng = part(6.2, 8.6, GEMS);
    for (let i = 0; i < ng; i++) this.lay(this.gems, i, gems[i], gems[i].rho, 0.1, 1 + gems[i].k * 0.5, 1);
    this.done(this.gems, ng);
  }
}

const GLITTER = [0xffffff, 0xfff1a0, 0xffd23f];
