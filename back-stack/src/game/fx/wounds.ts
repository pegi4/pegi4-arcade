// What damage looks like: the beating Camp Heart over the fire, cracks in walls,
// scorched ground and charred beams around what is broken. Three instanced meshes
// that are only rewritten when something changed.
import * as THREE from 'three';
import { BUILDINGS } from '../world/layout';
import { damp, mulberry32 } from '../util';
import type { Game } from '../Game';

const CRACKS = 96;
const SCORCH = 16;
const BEAMS = 120;
const FULL = new THREE.Color(0xff3b5c);
const LOW = new THREE.Color(0x6a1526);

function heartGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.15, -0.3, -0.55, -0.1, -0.55, 0.2);
  s.bezierCurveTo(-0.55, 0.48, -0.15, 0.55, 0, 0.26);
  s.bezierCurveTo(0.15, 0.55, 0.55, 0.48, 0.55, 0.2);
  s.bezierCurveTo(0.55, -0.1, 0.15, -0.3, 0, -0.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.09, bevelSegments: 1, curveSegments: 5 });
  g.translate(0, 0, -0.08);
  return g;
}

/** A jagged crack, about one unit long. */
function crackGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.05, 0.5);
  s.lineTo(0.1, 0.22);
  s.lineTo(-0.06, 0.06);
  s.lineTo(0.08, -0.16);
  s.lineTo(-0.02, -0.5);
  s.lineTo(-0.06, -0.2);
  s.lineTo(-0.2, 0.04);
  s.lineTo(-0.02, 0.2);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export class Wounds {
  private heart: THREE.Mesh;
  private heartMat: THREE.MeshLambertMaterial;
  private glow: THREE.Mesh;
  private cracks: THREE.InstancedMesh;
  private scorch: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private sig = '';
  private refreshT = 0;
  private t = 0;
  private hit = 0;
  /** Shattered: grows back from nothing. */
  private size = 1;
  private shown = 1;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const F = BUILDINGS.campfire;
    this.heartMat = new THREE.MeshLambertMaterial({ color: FULL.clone(), emissive: 0x7a0f22, flatShading: true });
    this.heart = new THREE.Mesh(heartGeometry(), this.heartMat);
    this.heart.position.set(F.x, 1.9, F.z);
    this.heart.castShadow = true;
    this.glow = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.16, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a78, transparent: true, opacity: 0.5, depthWrite: false }));
    this.glow.position.set(F.x, 0.05, F.z);
    this.glow.renderOrder = 2;
    const dark = new THREE.MeshBasicMaterial({ color: 0x241a18, side: THREE.DoubleSide });
    this.cracks = new THREE.InstancedMesh(crackGeometry(), dark, CRACKS);
    this.scorch = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1412, transparent: true, opacity: 0.42, depthWrite: false }), SCORCH);
    this.beams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.14, 0.18), new THREE.MeshLambertMaterial({ color: 0x3a2a22, flatShading: true }), BEAMS);
    this.beams.castShadow = true;
    for (const im of [this.cracks, this.scorch, this.beams]) {
      im.frustumCulled = false;
      im.count = 0;
      im.visible = false;
      scene.add(im);
    }
    scene.add(this.heart, this.glow);
  }

  beat(): void {
    this.hit = 1;
  }

  shatter(): void {
    this.size = 0;
  }

  update(dt: number, g: Game, frac: number, raid: boolean): void {
    this.hit = Math.max(0, this.hit - dt * 4);
    this.size += (1 - this.size) * damp(0.9, dt);
    this.shown += (frac - this.shown) * damp(6, dt);
    // the weaker, the faster
    this.t += dt * (raid ? 3 + (1 - frac) * 7 : 2);
    const beat = Math.max(0, Math.sin(this.t)) ** 6 * 0.14;
    const k = (0.62 + 0.38 * this.shown) * this.size * (1 + beat - this.hit * 0.16);
    this.heart.scale.setScalar(Math.max(0.01, k));
    this.heart.rotation.y = Math.PI / 4 + Math.sin(this.t * 0.35) * 0.5 + this.hit * Math.sin(g.time * 60) * 0.25;
    this.heart.position.y = 1.95 + Math.sin(g.time * 1.6) * 0.06;
    this.heartMat.color.copy(LOW).lerp(FULL, this.shown);
    this.heartMat.emissiveIntensity = 0.5 + beat * 4 + this.hit;
    (this.glow.material as THREE.MeshBasicMaterial).opacity = raid ? 0.35 + 0.45 * Math.max(0, Math.sin(this.t)) : 0.25 * this.shown;
    this.glow.scale.setScalar(1 + beat);
    this.refreshT -= dt;
    if (this.refreshT > 0) return;
    this.refreshT = 0.25;
    this.refresh(g);
  }

  private refresh(g: Game): void {
    const max = g.walls.maxHp();
    let sig = '';
    for (const w of g.walls.list) sig += w.down ? 'd' : w.hp >= max * 0.75 ? '-' : Math.ceil((w.hp / max) * 5);
    for (const s of g.danger.sites) sig += s.broken ? 'b' : s.frac < 0.45 ? 'h' : '-';
    if (sig === this.sig) return;
    this.sig = sig;
    // --- cracks on both faces of hurt walls
    let n = 0;
    for (const w of g.walls.list) {
      const f = w.hp / max;
      if (w.down || f >= 0.75) continue;
      const d = w.def;
      const rnd = mulberry32(d.id.charCodeAt(4) * 77);
      const count = Math.ceil((1 - f) * ((d.to - d.from) / 2));
      for (let i = 0; i < count * 2 && n < CRACKS; i++) {
        const u = d.from + 0.6 + rnd() * (d.to - d.from - 1.2);
        const y = 0.4 + rnd() * 0.7;
        const size = 0.55 + rnd() * 0.5;
        const roll = (rnd() - 0.5) * 1.2;
        // a gate swings: no cracks in the air
        if (d.to - d.from > 5 && d.gaps.some(([a, b]) => u > a - 0.4 && u < b + 0.4)) continue;
        const off = (i % 2 ? 1 : -1) * (w.stone ? 0.3 : 0.22);
        this.e.set(0, d.axis === 'z' ? 0 : Math.PI / 2, roll);
        this.q.setFromEuler(this.e);
        this.v.set(d.axis === 'z' ? u : d.line + off, y, d.axis === 'z' ? d.line + off : u);
        this.s.set(size, size, 1);
        this.cracks.setMatrixAt(n++, this.m.compose(this.v, this.q, this.s));
      }
    }
    this.put(this.cracks, n);
    // --- scorched ground and charred beams
    let c = 0;
    let b = 0;
    for (const s of g.danger.sites) {
      if (s.kind === 'heart' || !(s.broken || s.frac < 0.45)) continue;
      if (c < SCORCH) {
        const r = s.r + (s.broken ? 0.75 : 0.3);
        this.s.set(r, 1, r);
        this.scorch.setMatrixAt(c++, this.m.makeScale(r, 1, r).setPosition(s.x, 0.028, s.z));
      }
      if (!s.broken) continue;
      const rnd = mulberry32(Math.round(s.x * 31 + s.z * 7) + 9000);
      for (let i = 0; i < 11 && b < BEAMS; i++) {
        const a = rnd() * Math.PI * 2;
        const r = s.r * (0.75 + rnd() * 0.5);
        this.e.set((rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 1.1);
        this.q.setFromEuler(this.e);
        this.v.set(s.x + Math.cos(a) * r, 0.12 + rnd() * 0.25, s.z + Math.sin(a) * r);
        this.s.set(0.6 + rnd() * 0.7, 1, 1);
        // nothing lies on a pad, nor in front of one
        if (g.pads.some((p) => p.visible && Math.hypot(p.x - this.v.x, p.z - this.v.z) < 2 + this.s.x / 2)) continue;
        this.beams.setMatrixAt(b++, this.m.compose(this.v, this.q, this.s));
      }
    }
    this.put(this.scorch, c);
    this.put(this.beams, b);
  }

  private put(im: THREE.InstancedMesh, n: number): void {
    im.count = n;
    im.visible = n > 0;
    if (n) im.instanceMatrix.needsUpdate = true;
  }
}
