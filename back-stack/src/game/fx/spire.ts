// The Great Spire itself: a plinth, one drum per stage (five kinds, one draw
// call each), golden galleries at the great stages, the half-built segment floating
// on top, a crystal and a beam of light. The drums' bulge, glow wave and
// rise-from-nothing all run in the shader, so nothing is uploaded per frame.
import * as THREE from 'three';
import { RECIPES, SPIRE, recipeOf, stageCost } from '../spire';
import { MAT, addOcclusion, merge, paint } from '../world/meshes';
import { clamp, damp, easeIn, easeInOut, easeOutBack, mulberry32 } from '../util';
import { CAMERA_YAW, type CarryType } from '../config';
import type { ItemRenderer } from './items';

const FULL = SPIRE.full;
const BASE = 0.64;
/** Height of the hundred drums together. */
const HEIGHT = 10.5;
/** How tall the floating segment is drawn, and how high it floats. */
const HOLO = 0.62;
const HOVER = 0.55;
const MAX_RINGS = 12;
/** Seconds from the last item to the slam, and the part of it spent rising. */
export const SLAM_AT = 1.15;
const RISE = 0.78;
/** Stages crowned by a golden gallery. */
const GALLERIES = [10, 25, 50, 75, 100];

/** Height of n stages: the first ones are chunky, the last ones thin. */
export function spireHeight(n: number): number {
  return HEIGHT * Math.pow(Math.min(FULL, Math.max(0, n)) / FULL, 0.6);
}

function radiusAt(h: number): number {
  return 1.5 - 0.8 * (h / HEIGHT);
}

// ---- geometry (every vertex knows how much it glows)

function glow(geo: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1));
  return geo;
}

const part = (geo: THREE.BufferGeometry, color: number, jitter = 0.1, seed = 1, k = 0) => glow(paint(geo, color, jitter, seed), k);

/** n copies of a part around the axis. */
function around(n: number, make: (a: number, i: number) => THREE.BufferGeometry): THREE.BufferGeometry[] {
  return Array.from({ length: n }, (_, i) => make((i / n) * Math.PI * 2, i));
}

const cyl = (r0: number, r1: number, h: number, seg: number, y: number, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open).translate(0, y, 0);
/** Smooth lid of a drum (only the top one is ever seen). */
const lid = (r: number, seg: number, color: number, k: number) => part(new THREE.CircleGeometry(r, seg).rotateX(-Math.PI / 2).translate(0, 1, 0), color, 0.03, 1, k);
const put = (geo: THREE.BufferGeometry, r: number, y: number, a: number) => geo.translate(r, y, 0).rotateY(-a);

/** Unit drums (radius 1, height 1, standing on 0), by recipe. They are squashed a lot, so details are bands and studs. */
function drumGeometry(kind: number): THREE.BufferGeometry {
  switch (kind) {
    case 0: // timber staves with an iron-brown hoop
      return merge([
        ...around(12, (a, i) => part(put(new THREE.BoxGeometry(0.16, 1, 0.5), 0.9 + (i % 2) * 0.035, 0.5, a), i % 3 ? 0xd9a45c : 0xc58a4e, 0.12, i)),
        part(cyl(0.9, 0.9, 1, 12, 0.5, true), 0x9a6a38, 0.08, 20),
        lid(0.98, 12, 0xe8b877, 0),
        part(cyl(1.03, 1.03, 0.2, 14, 0.5, true), 0xb5502e, 0.12, 21),
      ]);
    case 1: // gem facets
      return merge([
        part(cyl(0.93, 0.99, 0.5, 9, 0.75, true), 0xff7af0, 0.16, 3, 0.35),
        lid(0.93, 9, 0xff9af4, 0.3),
        part(cyl(0.99, 0.93, 0.5, 9, 0.25, true), 0xd030c0, 0.16, 4, 0.35),
        ...around(6, (a, i) => part(put(new THREE.OctahedronGeometry(0.17).scale(1, 2.2, 1), 0.95, 0.5, a), i % 2 ? 0xffc2f6 : 0xb388ff, 0.06, i, 0.9)),
      ]);
    case 2: // gold over brick
      return merge([
        part(cyl(0.95, 0.97, 1, 16, 0.5, true), 0xd2583c, 0.14, 5),
        lid(1, 16, 0xffd866, 0.25),
        part(cyl(1, 1, 0.3, 16, 0.85, true), 0xffc93c, 0.1, 6, 0.3),
        part(cyl(1.02, 1.02, 0.3, 16, 0.15, true), 0xffb31a, 0.1, 7, 0.3),
        ...around(8, (a, i) => part(put(new THREE.BoxGeometry(0.1, 0.4, 0.24), 0.97, 0.5, a), 0xfff1a0, 0.05, i, 0.45)),
      ]);
    case 3: // rune stone
      return merge([
        part(cyl(0.95, 0.99, 1, 8, 0.5, true), 0x2b2140, 0.16, 8),
        lid(0.99, 8, 0x3f9fc0, 0.5),
        ...around(8, (a, i) => part(put(new THREE.BoxGeometry(0.05, 0.72, 0.13), 0.96, 0.5, a + 0.39), 0x6ef0ff, 0.04, i, 1.5)),
        ...around(8, (a, i) => part(put(new THREE.BoxGeometry(0.05, 0.16, 0.36), 0.95, i % 2 ? 0.66 : 0.34, a + 0.39), 0x9ff6ff, 0.04, i, 1.5)),
        part(cyl(1.01, 1.01, 0.12, 8, 0.94, true), 0x4a3a6a, 0.1, 9),
      ]);
    default: // tide: turquoise, foam and pearls
      return merge([
        part(cyl(0.94, 0.99, 1, 14, 0.5, true), 0x2fb8b4, 0.18, 10, 0.12),
        lid(1.0, 14, 0x8ff0e4, 0.25),
        part(cyl(1.02, 0.98, 0.24, 14, 0.88, true), 0xe9fffb, 0.08, 11, 0.25),
        ...around(7, (a, i) => part(put(new THREE.SphereGeometry(0.15, 7, 5).scale(1, 1.6, 1), 0.95, 0.42, a), 0xfffaf4, 0.03, i, 0.7)),
        part(cyl(1.01, 1.01, 0.14, 14, 0.1, true), 0x1a8a96, 0.1, 12),
      ]);
  }
}

function galleryGeometry(): THREE.BufferGeometry {
  return merge([
    part(cyl(1.0, 0.82, 0.14, 16, 0.02), 0xe0a52a, 0.1, 1, 0.15),
    part(cyl(1.04, 1.04, 0.07, 16, 0.12), 0xffd866, 0.08, 2, 0.35),
    ...around(12, (a, i) => part(put(new THREE.BoxGeometry(0.13, 0.15, 0.2), 0.95, 0.22, a), 0xfff1a0, 0.06, i, 0.3)),
    ...around(6, (a, i) => part(put(new THREE.OctahedronGeometry(0.085).scale(1, 1.5, 1), 1.0, -0.14, a + 0.26), 0xffe27a, 0.04, i, 2.2)),
  ]);
}

function plinthGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(5);
  return merge([
    part(cyl(2.25, 2.45, 0.22, 16, 0.11), 0x8d97a3, 0.14, 1),
    part(cyl(1.98, 2.06, 0.22, 16, 0.31), 0xb3bcc6, 0.12, 2),
    part(cyl(1.7, 1.78, 0.22, 16, 0.53), 0xd6dde4, 0.1, 3),
    part(cyl(2.0, 2.0, 0.05, 16, 0.4), 0xffc93c, 0.08, 4, 0.35),
    ...around(16, (a, i) => part(put(new THREE.BoxGeometry(0.5, 0.14, 0.26).rotateY(Math.PI / 2), 2.2, 0.24, a + 0.2), i % 2 ? 0xd2583c : 0xb8452e, 0.16, i)),
    // braziers on the rim
    ...around(6, (a, i) => part(put(cyl(0.13, 0.17, 0.62, 6, 0.3), 2.08, 0.2, a + 0.26), 0x6f7884, 0.12, i)),
    ...around(6, (a, i) => part(put(new THREE.OctahedronGeometry(0.16).scale(1, 1.4 + rnd() * 0.2, 1), 2.08, 0.95, a + 0.26), 0xffe9a0, 0.05, i, 1.8)),
  ]);
}

function holoGeometry(): THREE.BufferGeometry {
  const c = (geo: THREE.BufferGeometry, k: number) => paint(geo, new THREE.Color(k, k, k));
  return merge([
    c(new THREE.CylinderGeometry(1.04, 1.04, 1, 16, 1, true).translate(0, 0.5, 0), 0.22),
    c(new THREE.TorusGeometry(1.05, 0.035, 5, 24).rotateX(Math.PI / 2), 1),
    c(new THREE.TorusGeometry(1.05, 0.035, 5, 24).rotateX(Math.PI / 2).translate(0, 1, 0), 1),
  ]);
}

/** Open cylinder that fades out towards its top (additive, so black = nothing). */
function beamGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.62, 0.4, 1, 14, 6, true).translate(0, 0.5, 0);
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = Math.pow(1 - clamp(p.getY(i), 0, 1), 1.6);
    col.fill(k, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Sunburst: bright in the middle, gone at the tips. */
function burstGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const rays = 14;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const w = i % 2 ? 0.09 : 0.14;
    const r = i % 2 ? 0.7 : 1;
    pos.push(0, 0, 0, Math.cos(a - w) * r, Math.sin(a - w) * r, 0, Math.cos(a + w) * r, Math.sin(a + w) * r, 0);
    col.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const additive = (opacity: number, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, ...extra });

/** Lit, dissolves in front of the player, glows where aGlow says so. */
function spireMaterial(u: Record<string, THREE.IUniform>): THREE.Material {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.onBeforeCompile = (sh) => {
    addOcclusion(sh);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;\nuniform float uWave;\nuniform float uReveal;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vGlow = aGlow;
      #ifdef USE_INSTANCING
      {
        float iy = instanceMatrix[3][1];
        float s = clamp((uReveal - iy) / 0.9, 0.0, 1.0);
        s = s * s * (3.0 - 2.0 * s) * (1.0 + 0.45 * s * (1.0 - s) * 4.0 * 0.5);
        transformed *= s;
        float d = (iy - uWave) / 0.75;
        transformed.xz *= 1.0 + 0.24 * exp(-d * d);
      }
      #endif`,
    );
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uWave;\nuniform float uFlash;\nuniform float uTime;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        float d = (vOccWp.y - uWave) / 0.6;
        totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.5 + 0.22 * sin(uTime * 2.4 - vOccWp.y * 1.6));
        totalEmissiveRadiance += (diffuseColor.rgb * 0.7 + vec3(0.3, 0.26, 0.16)) * (uFlash + 0.9 * exp(-d * d));
      }`,
    );
  };
  m.customProgramCacheKey = () => 'great-spire';
  return m;
}

const tmpC = new THREE.Color();
const WHITE = new THREE.Color(0xffffff);

export class SpireTower {
  group = new THREE.Group();
  /** Where items fly to: the floating segment. */
  readonly drop = new THREE.Vector3();
  /** Stages drawn. */
  stage = 0;
  private u = { uTime: { value: 0 }, uFlash: { value: 0 }, uWave: { value: -9 }, uReveal: { value: 99 } };
  private mat: THREE.Material;
  private geos: THREE.BufferGeometry[];
  private drums: THREE.InstancedMesh[];
  private galleries: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh;
  private solid: THREE.Mesh;
  private holo: THREE.Mesh;
  private crystal: THREE.Mesh;
  private beam: THREE.Mesh;
  private burst: THREE.Mesh;
  private plaque: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private fill = 0;
  private punch = 0;
  /** Seconds into the finishing move, -1 while building. */
  private slamT = -1;
  private grow = 1;
  private spin = 0;
  private flare = 0;
  private topY = BASE;
  private swirl: CarryType[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  /** The segment has landed / a drum pops up while the tower rises again. */
  onSlam: (() => void) | null = null;
  onRise: ((k: number) => void) | null = null;
  private riseTo = 0;
  private riseStep = 0;

  constructor(scene: THREE.Scene, readonly x: number, readonly z: number) {
    const g = this.group;
    g.position.set(x, 0, z);
    g.visible = false;
    this.mat = spireMaterial(this.u);
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 6, 0), 8);
    const inst = (geo: THREE.BufferGeometry, n: number) => {
      const im = new THREE.InstancedMesh(geo, this.mat, n);
      im.count = 0;
      im.castShadow = true;
      im.receiveShadow = true;
      // known size: cheap culling while you are elsewhere
      im.boundingSphere = bounds.clone();
      g.add(im);
      return im;
    };
    const plinth = new THREE.Mesh(plinthGeometry(), this.mat);
    plinth.castShadow = plinth.receiveShadow = true;
    g.add(plinth);
    this.geos = RECIPES.map((_, i) => drumGeometry(i));
    this.drums = this.geos.map((geo) => inst(geo, FULL / RECIPES.length));
    this.galleries = inst(galleryGeometry(), GALLERIES.length);
    this.rings = inst(glow(paint(new THREE.TorusGeometry(1, 0.07, 6, 28).rotateX(Math.PI / 2), 0xffffff, 0.25, 3), 1), MAX_RINGS);
    this.rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RINGS * 3).fill(1), 3);
    this.rings.castShadow = false;
    this.solid = new THREE.Mesh(this.geos[0], this.mat);
    this.solid.castShadow = true;
    this.holo = new THREE.Mesh(holoGeometry(), additive(0.6));
    this.crystal = new THREE.Mesh(glow(paint(new THREE.OctahedronGeometry(0.34).scale(1, 1.7, 1), 0xffffff, 0.2, 2), 0.8), this.mat);
    this.beam = new THREE.Mesh(beamGeometry(), additive(0.2));
    this.burst = new THREE.Mesh(burstGeometry(), additive(0));
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    this.ctx = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    this.plaque.position.set(Math.sin(CAMERA_YAW) * 2.3, 0.62, Math.cos(CAMERA_YAW) * 2.3);
    this.plaque.rotation.set(-0.5, CAMERA_YAW, 0, 'YXZ');
    this.plaque.renderOrder = 5;
    for (const o of [this.holo, this.beam, this.burst]) o.renderOrder = 6;
    g.add(this.solid, this.holo, this.crystal, this.beam, this.burst, this.plaque);
    scene.add(g);
  }

  get shown(): boolean {
    return this.group.visible;
  }

  /** Height of everything, crystal included. */
  get top(): number {
    return this.topY + HOVER + HOLO + 1.3;
  }

  /** Put the finished stages in place. */
  setStage(n: number): void {
    this.stage = n;
    const counts = RECIPES.map(() => 0);
    for (let i = 1; i <= Math.min(FULL, n); i++) {
      const k = (i - 1) % RECIPES.length;
      const h0 = spireHeight(i - 1);
      const h1 = spireHeight(i);
      const r = radiusAt(h0) * (i % 2 ? 1 : 0.985);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, i * 0.31);
      this.m.compose(this.p.set(0, BASE + h0, 0), this.q, this.s.set(r, h1 - h0 + 0.004, r));
      this.drums[k].setMatrixAt(counts[k]++, this.m);
    }
    this.drums.forEach((im, k) => {
      im.count = counts[k];
      im.visible = counts[k] > 0;
      im.instanceMatrix.needsUpdate = true;
    });
    const gal = GALLERIES.filter((at) => n >= at).length;
    for (let i = 0; i < gal; i++) {
      const h = spireHeight(GALLERIES[i]);
      const r = radiusAt(h) + 0.3;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, i * 0.4);
      this.m.compose(this.p.set(0, BASE + h - 0.1, 0), this.q, this.s.set(r, 0.9 + r * 0.25, r));
      this.galleries.setMatrixAt(i, this.m);
    }
    this.galleries.count = gal;
    this.galleries.visible = gal > 0;
    this.galleries.instanceMatrix.needsUpdate = true;
    const rings = Math.max(0, Math.min(MAX_RINGS, n - FULL));
    this.rings.count = rings;
    this.rings.visible = rings > 0;
    for (let i = 0; i < rings; i++) this.rings.setColorAt(i, tmpC.setHex(RECIPES[i % RECIPES.length].color));
    this.rings.instanceColor!.needsUpdate = true;
    this.topY = BASE + spireHeight(n);
    this.paintPlaque(n);
    this.dress();
  }

  /** The floating segment takes the look of the stage being built. */
  private dress(): void {
    const k = this.stage % RECIPES.length;
    const col = this.stage >= FULL ? 0xffd23f : RECIPES[k].color;
    this.solid.geometry = this.geos[k];
    (this.holo.material as THREE.MeshBasicMaterial).color.setHex(RECIPES[k].color);
    (this.beam.material as THREE.MeshBasicMaterial).color.setHex(col).lerp(WHITE, 0.3);
    (this.burst.material as THREE.MeshBasicMaterial).color.setHex(col);
  }

  private paintPlaque(n: number): void {
    const c = this.ctx;
    c.clearRect(0, 0, 256, 128);
    c.fillStyle = '#4a3418';
    c.strokeStyle = '#ffd866';
    c.lineWidth = 8;
    c.beginPath();
    c.roundRect(8, 10, 240, 108, 22);
    c.fill();
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 84px "Baloo 2", ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#ffe9a0';
    c.fillText(String(n), 128, 70, 216);
    this.tex.needsUpdate = true;
  }

  show(on: boolean): void {
    this.group.visible = on;
  }

  /** The whole tower rises out of its plinth again. */
  rise(): void {
    this.u.uReveal.value = BASE - 0.2;
    this.riseTo = BASE + spireHeight(this.stage) + 1;
    this.riseStep = 0;
    this.grow = 0;
  }

  /** An item arrived. */
  hit(): void {
    this.punch = 1;
  }

  /** Stage n is finished (already saved): wind up, slam, glow. */
  complete(n: number): void {
    // a finishing move still running is settled at once
    if (this.slamT >= 0) this.land();
    if (n - 1 !== this.stage) this.setStage(n - 1);
    this.slamT = 0;
    this.fill = 1;
    this.swirl.length = 0;
    const cost = stageCost(n);
    const types = Object.keys(cost) as CarryType[];
    let sum = 0;
    for (const t of types) sum += cost[t]!;
    for (const t of types) {
      const k = Math.max(5, Math.round((cost[t]! / sum) * 36));
      for (let i = 0; i < k; i++) this.swirl.push(t);
    }
  }

  private land(): void {
    this.slamT = -1;
    this.swirl.length = 0;
    this.setStage(this.stage + 1);
    this.fill = 0;
    this.grow = 0;
    this.u.uWave.value = this.topY + 0.4;
    this.u.uFlash.value = 0.55;
    this.flare = 1;
    this.onSlam?.();
  }

  update(dt: number, time: number, frac: number, cam: THREE.Camera): void {
    if (!this.group.visible) return;
    const u = this.u;
    u.uTime.value = time;
    u.uFlash.value = Math.max(0, u.uFlash.value - dt * 1.1);
    // the wave runs down the tower
    if (u.uWave.value > -3) u.uWave.value -= dt * (5 + this.topY * 0.9);
    this.flare = Math.max(0, this.flare - dt * 0.55);
    this.punch = Math.max(0, this.punch - dt * 6);
    if (this.riseTo > 0) {
      u.uReveal.value += dt * Math.max(2.2, this.riseTo / 2.6);
      const step = Math.floor(u.uReveal.value / 0.45);
      if (step !== this.riseStep) {
        this.riseStep = step;
        this.onRise?.(Math.min(1, u.uReveal.value / this.riseTo));
      }
      if (u.uReveal.value >= this.riseTo) {
        this.riseTo = 0;
        u.uReveal.value = 99;
        u.uWave.value = this.topY;
        u.uFlash.value = 0.5;
        this.flare = 1;
        this.onRise?.(2);
      }
    }
    const risen = this.riseTo > 0 ? 0 : 1;
    this.grow = Math.min(1, this.grow + risen * dt * 2.2);

    const bob = Math.sin(time * 1.7) * 0.07;
    const r = radiusAt(this.topY - BASE);
    let y = this.topY + HOVER + bob;
    let sr = Math.min(1.2, r * 1.02) * (1 + this.punch * 0.07);
    let sy = HOLO;
    let holoK = easeOutBack(this.grow);
    if (this.slamT >= 0) {
      this.slamT += dt;
      const k = this.slamT / SLAM_AT;
      if (k >= 1) {
        this.land();
        y = this.topY + HOVER;
        holoK = 0;
      } else {
        const up = clamp(k / RISE, 0, 1);
        const down = clamp((k - RISE) / (1 - RISE), 0, 1);
        this.spin += dt * (2 + easeIn(up) * 26) * (1 - down);
        y += easeInOut(up) * 1.5 - easeIn(down) * (1.5 + HOVER + bob);
        sr *= 1 + easeIn(up) * 0.18;
        // into its final shape on the way down
        const h = spireHeight(this.stage + 1) - spireHeight(this.stage);
        if (this.stage < FULL) sy += (h - HOLO) * easeIn(down);
        u.uFlash.value = Math.max(u.uFlash.value, easeIn(up) * 0.18);
        this.fill = 1;
        holoK *= 1 - up;
      }
    } else {
      this.spin += dt * 0.5;
      this.fill += (frac - this.fill) * damp(10, dt);
    }
    const on = risen > 0 && this.grow > 0.01;
    this.solid.visible = on && this.fill > 0.004;
    this.solid.position.y = y;
    this.solid.rotation.y = this.spin;
    const g = this.slamT >= 0 ? 1 : easeOutBack(this.grow);
    this.solid.scale.set(sr * g, Math.max(0.002, sy * this.fill) * g, sr * g);
    this.holo.visible = on && holoK > 0.01;
    this.holo.position.y = y;
    this.holo.rotation.y = -this.spin * 0.6;
    this.holo.scale.set(sr * holoK, HOLO * holoK, sr * holoK);
    (this.holo.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(time * 3) * 0.1 + this.punch * 0.4;

    const cy = y + sy + 0.75 + Math.sin(time * 2.1) * 0.06;
    this.crystal.position.y = cy;
    this.crystal.rotation.y = time * 0.9 + this.spin * 0.3;
    const cs = (0.75 + Math.min(1, this.stage / FULL) * 0.7) * (1 + this.punch * 0.12 + this.flare * 0.5) * risen;
    this.crystal.scale.setScalar(Math.max(0.001, cs));
    this.drop.set(this.x, y + sy * 0.6, this.z);

    const done = this.stage >= FULL;
    this.beam.visible = risen > 0;
    this.beam.position.y = cy - 0.2;
    const bw = (done ? 1.5 : 0.7 + this.stage * 0.004) + this.flare * 0.9;
    this.beam.scale.set(bw, 4.5 + Math.min(1, this.stage / FULL) * 2.5 + this.flare * 2, bw);
    (this.beam.material as THREE.MeshBasicMaterial).opacity = (done ? 0.36 : 0.2 + Math.min(1, this.stage / FULL) * 0.1) + this.flare * 0.5 + Math.sin(time * 1.3) * 0.03;
    const bo = (done ? 0.4 + Math.sin(time * 1.1) * 0.08 : 0) + this.flare * 0.65;
    this.burst.visible = bo > 0.01 && risen > 0;
    if (this.burst.visible) {
      this.burst.position.y = cy;
      this.burst.quaternion.copy(cam.quaternion).multiply(this.q.setFromAxisAngle(this.p.set(0, 0, 1), time * 0.25));
      this.burst.scale.setScalar((done ? 3.4 : 2) + this.flare * 2.2);
      (this.burst.material as THREE.MeshBasicMaterial).opacity = bo;
    }
    this.plaque.visible = risen > 0;
    if (this.rings.count) {
      for (let i = 0; i < this.rings.count; i++) {
        const h = 1.4 + (i / MAX_RINGS) * (HEIGHT - 1);
        const a = time * (0.35 + (i % 3) * 0.12) * (i % 2 ? -1 : 1) + i * 1.9;
        this.q.setFromEuler(this.e.set(0.3 * Math.sin(a), a, 0.3 * Math.cos(a)));
        const rr = (radiusAt(h) + 0.75 + (i % 3) * 0.16) * (1 + this.flare * 0.15);
        this.m.compose(this.p.set(0, BASE + h + Math.sin(time * 1.2 + i) * 0.15, 0), this.q, this.s.set(rr, rr, rr));
        this.rings.setMatrixAt(i, this.m);
      }
      this.rings.instanceMatrix.needsUpdate = true;
    }
  }

  /** The stage's goods whirl up the tower while the segment winds up. */
  render(items: ItemRenderer): void {
    if (this.slamT < 0 || !this.group.visible) return;
    const n = this.swirl.length;
    const t = this.slamT / (SLAM_AT * RISE);
    const r0 = radiusAt(0) + 1.1;
    for (let i = 0; i < n; i++) {
      const k = clamp(t * 1.45 - (i / n) * 0.45, 0, 1);
      if (k <= 0 || k >= 1) continue;
      const e = easeInOut(k);
      const a = i * 2.4 + k * 8;
      const r = r0 + (0.25 - r0) * e * e;
      items.push(this.swirl[i], this.x + Math.cos(a) * r, 0.5 + (this.topY + HOVER + 1.2 - 0.5) * e, this.z + Math.sin(a) * r, k * 7, -a, 0, 1.6 - e * 0.8);
    }
  }
}

/** Colours of the stage's sparks. */
export function spireSparks(n: number): number[] {
  return [recipeOf(n).color, 0xffffff, 0xffe27a];
}
