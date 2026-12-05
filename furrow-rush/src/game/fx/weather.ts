// Weather visuals (DESIGN §16 sky): GPU-animated rain streaks, ground splashes and
// hail (one instanced draw each, positions computed in the vertex shader, zero CPU
// per drop), the storm cloud, cloud shadows (shadow-only casters), lightning bolts
// and the weather vane on its plot. Everything hides itself when inactive.
import * as THREE from 'three';
import { SKY_PAL, STORM } from '../config/sky';
import { MAT } from '../render/materials';
import { mulberry32 } from '../util';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';

interface GpuUniforms {
  [k: string]: THREE.IUniform;
  uCenter: { value: THREE.Vector3 };
  uBox: { value: THREE.Vector3 };
  uTime: { value: number };
  uAmount: { value: number };
}

const newUniforms = (): GpuUniforms => ({ uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(40, 22, 40) }, uTime: { value: 0 }, uAmount: { value: 0 } });

/** Instance a base geometry with a random vec4 per instance (aSeed). */
function seeded(base: THREE.BufferGeometry, n: number, seed: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.getAttribute(k));
  const a = new Float32Array(n * 4);
  const rnd = mulberry32(seed);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  return g;
}

/** Patch a material: `head` before main(), `body` replaces begin_vertex (must declare `transformed` and set vA). */
function patch(mat: THREE.Material, u: GpuUniforms, key: string, head: string, body: string): void {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aSeed;\nuniform vec3 uCenter;\nuniform vec3 uBox;\nuniform float uTime;\nuniform float uAmount;\nvarying float vA;\n${head}`)
      .replace('#include <begin_vertex>', body);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vA;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vA;');
  };
  mat.customProgramCacheKey = () => key;
}

const RAIN_BODY = `
  vec3 transformed = vec3(position);
  float alive = step(aSeed.w, uAmount);
  float h = uBox.y;
  float y = mod(aSeed.y * h - uTime * 24.0, h);
  float x = uCenter.x + mod(aSeed.x * uBox.x - uCenter.x, uBox.x) - uBox.x * 0.5;
  float z = uCenter.z + mod(aSeed.z * uBox.z - uCenter.z, uBox.z) - uBox.z * 0.5;
  transformed.y *= 0.7 + aSeed.w * 0.6;
  transformed.x += transformed.y * 0.14;
  transformed *= alive;
  transformed += vec3(x + y * 0.14, y, z);
  vA = alive * clamp(position.y / 0.55 + 0.5, 0.0, 1.0) * smoothstep(0.0, 1.5, y);
`;

const SPLASH_BODY = `
  vec3 transformed = vec3(position);
  float alive = step(aSeed.w, uAmount);
  float ph = uTime * 1.7 + aSeed.y;
  float cyc = floor(ph);
  float p = ph - cyc;
  float rx = fract(aSeed.x + cyc * 0.6180339);
  float rz = fract(aSeed.z + cyc * 0.4142135);
  float x = uCenter.x + mod(rx * uBox.x - uCenter.x, uBox.x) - uBox.x * 0.5;
  float z = uCenter.z + mod(rz * uBox.z - uCenter.z, uBox.z) - uBox.z * 0.5;
  transformed *= alive * (0.3 + 1.6 * p);
  transformed += vec3(x, 0.09, z);
  vA = alive * (1.0 - p) * (1.0 - p);
`;

const HAIL_BODY = `
  vec3 transformed = vec3(position);
  float alive = step(aSeed.w, uAmount);
  float ph = uTime * 0.85 + aSeed.y;
  float cyc = floor(ph);
  float p = ph - cyc;
  float rx = fract(aSeed.x + cyc * 0.6180339) - 0.5;
  float rz = fract(aSeed.z + cyc * 0.4142135) - 0.5;
  float y = p < 0.78 ? uBox.y * (1.0 - p / 0.78) : 0.55 * sin(3.14159 * (p - 0.78) / 0.22);
  float bounce = step(0.78, p);
  transformed *= alive * (0.8 + aSeed.w * 0.5);
  transformed += vec3(uCenter.x + rx * uBox.x + bounce * (aSeed.x - 0.5) * (p - 0.78) * 4.0, y + 0.06, uCenter.z + rz * uBox.z + bounce * (aSeed.z - 0.5) * (p - 0.78) * 4.0);
  vA = alive;
`;

/** One GPU-animated drop layer. */
class Drops {
  readonly mesh: THREE.Mesh;
  readonly u = newUniforms();
  private t = 0;
  private wrap: number;

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, n: number, mat: THREE.Material, key: string, body: string, seed: number, wrap: number) {
    patch(mat, this.u, key, '', body);
    this.mesh = new THREE.Mesh(seeded(geo, n, seed), mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    this.mesh.matrixAutoUpdate = false;
    this.wrap = wrap;
    scene.add(this.mesh);
  }

  /** amount 0..1 thins the layer by instance; 0 hides the draw entirely. */
  update(dt: number, amount: number, cx: number, cz: number): void {
    this.mesh.visible = amount > 0.01;
    if (!this.mesh.visible) return;
    this.t += dt;
    // wrap the clock on a whole number of cycles so the drops never jump
    if (this.t > this.wrap) this.t -= this.wrap;
    this.u.uTime.value = this.t;
    this.u.uAmount.value = amount;
    this.u.uCenter.value.set(cx, 0, cz);
  }
}

/** Storm cloud: a cluster of dark puffs (cast a real shadow on the field below). */
function cloudGeo(): THREE.BufferGeometry {
  const rnd = mulberry32(911);
  const parts: THREE.BufferGeometry[] = [];
  const puff = (x: number, y: number, z: number, r: number) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.getAttribute('position');
    // squash the underside flat, the classic storm-cloud base
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -r * 0.35) p.setY(i, -r * 0.35);
    const ng = g.index ? g.toNonIndexed() : g.clone();
    g.dispose();
    ng.deleteAttribute('uv');
    ng.deleteAttribute('normal');
    ng.computeVertexNormals();
    const pos = ng.getAttribute('position');
    const cols = new Float32Array(pos.count * 3);
    const top = new THREE.Color(SKY_PAL.cloudTop);
    const bot = new THREE.Color(SKY_PAL.cloudBottom);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 3) {
      const yy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      c.copy(bot).lerp(top, Math.min(1, Math.max(0, (yy / r + 0.35) / 1.2))).multiplyScalar(0.94 + rnd() * 0.12);
      for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (i + k) * 3);
    }
    ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(T(ng, x, y, z));
  };
  puff(0, 0, 0, 4.2);
  puff(4.6, -0.4, 1.2, 3.4);
  puff(-4.4, -0.3, -0.8, 3.6);
  puff(1.6, 1.4, -2.6, 3.2);
  puff(-1.8, 0.9, 2.8, 3.0);
  puff(7.4, -0.9, -1.6, 2.4);
  puff(-7.2, -1, 1.8, 2.3);
  puff(0.4, -0.6, 4.4, 2.6);
  return merge(parts);
}

/** Zig-zag lightning bolt from (0, h, 0) down to the ground, as quads facing the camera. */
function boltGeo(seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const pts: Array<[number, number]> = [];
  let x = 0;
  const n = 9;
  for (let i = 0; i <= n; i++) {
    pts.push([x, 1 - i / n]);
    x += (rnd() - 0.5) * 0.35;
  }
  const pos: number[] = [];
  const w = 0.05;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const wa = w * (1 - i / n) + 0.015;
    const wb = w * (1 - (i + 1) / n) + 0.015;
    pos.push(x0 - wa, y0, 0, x0 + wa, y0, 0, x1 + wb, y1, 0, x0 - wa, y0, 0, x1 + wb, y1, 0, x1 - wb, y1, 0);
    // a fork halfway down
    if (i === 4) pos.push(x1, y1, 0, x1 + 0.02, y1, 0, x1 + 0.3, y1 - 0.2, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export class WeatherFx {
  readonly rain: Drops;
  readonly splash: Drops;
  readonly hail: Drops;
  readonly cloud: THREE.Mesh;
  private cloudMat: THREE.MeshLambertMaterial;
  private shadows: THREE.InstancedMesh;
  private shadowX = new Float32Array(6);
  private shadowZ = new Float32Array(6);
  private shadowS = new Float32Array(6);
  private bolts: THREE.Mesh[] = [];
  private boltT = 0;
  private boltI = 0;
  private boltMat: THREE.MeshBasicMaterial;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private wind = 0;

  constructor(scene: THREE.Scene, phone: boolean) {
    const streak = new THREE.PlaneGeometry(0.045, 1.1);
    streak.rotateY(Math.PI / 4);
    const rainMat = new THREE.MeshBasicMaterial({ color: SKY_PAL.rain, transparent: true, opacity: 0.55, depthWrite: false, fog: false });
    this.rain = new Drops(scene, streak, phone ? 700 : 1400, rainMat, 'skyRain', RAIN_BODY, 41, (22 / 24) * 200);
    this.rain.u.uBox.value.set(46, 22, 46);
    const ring = new THREE.RingGeometry(0.12, 0.2, 10);
    ring.rotateX(-Math.PI / 2);
    const splashMat = new THREE.MeshBasicMaterial({ color: SKY_PAL.splash, transparent: true, opacity: 0.7, depthWrite: false, fog: false });
    this.splash = new Drops(scene, ring, phone ? 160 : 320, splashMat, 'skySplash', SPLASH_BODY, 42, 1000 / 1.7);
    this.splash.u.uBox.value.set(34, 1, 34);
    const ice = new THREE.IcosahedronGeometry(0.085, 0);
    const hailMat = new THREE.MeshLambertMaterial({ color: SKY_PAL.hail, emissive: 0x404850, transparent: true });
    this.hail = new Drops(scene, ice, phone ? 420 : 800, hailMat, 'skyHail', HAIL_BODY, 43, 1000 / 0.85);
    this.hail.u.uBox.value.set(20, 14, 20);

    this.cloudMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0, depthWrite: false });
    this.cloud = new THREE.Mesh(cloudGeo(), this.cloudMat);
    this.cloud.castShadow = true;
    this.cloud.visible = false;
    this.cloud.renderOrder = 6;
    scene.add(this.cloud);

    // cloud shadows: flattened blobs that only darken the ground through the sun's shadow map
    const blob = new THREE.IcosahedronGeometry(1, 1);
    const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.shadows = new THREE.InstancedMesh(blob, shadowMat, 6);
    this.shadows.castShadow = true;
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    this.shadows.visible = false;
    scene.add(this.shadows);
    const rnd = mulberry32(5);
    for (let i = 0; i < 6; i++) {
      this.shadowX[i] = rnd() * 90;
      this.shadowZ[i] = rnd() * 90;
      this.shadowS[i] = 6 + rnd() * 6;
    }

    this.boltMat = new THREE.MeshBasicMaterial({ color: SKY_PAL.bolt, side: THREE.DoubleSide, fog: false, transparent: true });
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(boltGeo(100 + k), this.boltMat);
      b.visible = false;
      b.frustumCulled = false;
      b.renderOrder = 7;
      scene.add(b);
      this.bolts.push(b);
    }
  }

  /** Strike at a world point (the bolt flickers for ~0.2 s). */
  strike(x: number, z: number): void {
    const b = this.bolts[this.boltI];
    this.boltI = (this.boltI + 1) % this.bolts.length;
    for (const o of this.bolts) o.visible = false;
    b.position.set(x, 0, z);
    b.rotation.y = Math.PI / 4;
    b.scale.set(STORM.cloudY + 1, STORM.cloudY + 1, 1);
    b.visible = true;
    this.boltT = 0.22;
  }

  /**
   * rain/splash: 0..1 around the camera focus; hail: 0..1 over the box (hx, hz, hw, hd);
   * cloud: opacity 0..1 at (cx, cz); shadowCover: 0..6 cloud-shadow blobs.
   */
  update(dt: number, fx: number, fz: number, rain: number, hail: number, hx: number, hz: number, hw: number, hd: number, cloud: number, cx: number, cz: number, shadowCover: number, wind: number): void {
    this.rain.update(dt, rain, fx, fz);
    this.splash.update(dt, rain * 0.9, fx, fz);
    this.hail.u.uBox.value.set(hw, 14, hd);
    this.hail.update(dt, hail, hx, hz);
    this.wind = wind;
    // storm cloud
    this.cloud.visible = cloud > 0.01;
    if (this.cloud.visible) {
      this.cloudMat.opacity = Math.min(0.92, cloud);
      this.cloud.position.set(cx, STORM.cloudY + Math.sin(performance.now() * 0.0007) * 0.3, cz);
      this.cloud.rotation.y += dt * 0.03;
    }
    // cloud shadows drift with the wind, wrapped around the camera focus
    const n = Math.min(6, Math.round(shadowCover));
    this.shadows.count = n;
    this.shadows.visible = n > 0;
    if (n > 0) {
      const span = 90;
      for (let i = 0; i < n; i++) {
        this.shadowX[i] += dt * (2.2 + this.wind * 3);
        this.shadowZ[i] += dt * (0.8 + this.wind * 1.2);
        const x = fx + ((((this.shadowX[i] - fx) % span) + span) % span) - span / 2;
        const z = fz + ((((this.shadowZ[i] - fz) % span) + span) % span) - span / 2;
        const sc = this.shadowS[i];
        this.m.compose(this.p.set(x, 24, z), this.q.identity(), this.s.set(sc, 1, sc * 0.7));
        this.shadows.setMatrixAt(i, this.m);
      }
      this.shadows.instanceMatrix.needsUpdate = true;
    }
    // lightning flicker
    if (this.boltT > 0) {
      this.boltT -= dt;
      const b = this.bolts[(this.boltI + this.bolts.length - 1) % this.bolts.length];
      this.boltMat.opacity = this.boltT > 0.14 ? 1 : this.boltT > 0.09 ? 0.25 : this.boltT > 0.05 ? 0.9 : 0.4;
      if (this.boltT <= 0) b.visible = false;
    }
  }
}

/** The weather vane on its plot: a stone plinth, a post, compass arms, a turning wheat-ear arrow and spinning cups. */
export function buildVane(scene: THREE.Scene, x: number, z: number): { head: THREE.Object3D; cups: THREE.Object3D } {
  const base = merge([
    pbox(1.6, 0.5, 1.6, SKY_PAL.stone, 0, 0.25, 0),
    pbox(1.1, 0.25, 1.1, SKY_PAL.stone, 0, 0.62, 0),
    cyl(0.09, 0.12, 4.0, 8, 0xfff3d6, 0, 2.7, 0),
    pbox(2.2, 0.08, 0.08, SKY_PAL.vaneMetal, 0, 3.7, 0),
    pbox(0.08, 0.08, 2.2, SKY_PAL.vaneMetal, 0, 3.7, 0),
    T(paint(new THREE.IcosahedronGeometry(0.13, 0), SKY_PAL.vaneGold), 1.12, 3.7, 0),
    T(paint(new THREE.IcosahedronGeometry(0.13, 0), SKY_PAL.vaneGold), -1.12, 3.7, 0),
    T(paint(new THREE.IcosahedronGeometry(0.13, 0), SKY_PAL.vaneGold), 0, 3.7, 1.12),
    T(paint(new THREE.IcosahedronGeometry(0.13, 0), SKY_PAL.vaneGold), 0, 3.7, -1.12),
    // a little rain gauge on the plinth
    cyl(0.12, 0.12, 0.5, 8, 0xbfe9ff, 0.5, 1.0, 0.5),
    cyl(0.14, 0.14, 0.06, 8, SKY_PAL.vaneMetal, 0.5, 1.26, 0.5),
  ]);
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const bm = new THREE.Mesh(base, MAT.std);
  bm.castShadow = true;
  bm.matrixAutoUpdate = false;
  root.add(bm);
  const head = new THREE.Group();
  head.position.y = 4.55;
  const arrow = new THREE.Mesh(
    merge([
      pbox(2.0, 0.07, 0.07, SKY_PAL.vaneMetal, 0, 0, 0),
      T(paint(new THREE.ConeGeometry(0.16, 0.42, 6), SKY_PAL.vaneGold), 1.18, 0, 0, 0, 0, -Math.PI / 2),
      // tail: a flat golden wheat ear
      T(paint(new THREE.IcosahedronGeometry(0.42, 0), SKY_PAL.vaneGold), -1.0, 0.18, 0, 0, 0, 0, [0.9, 0.85, 0.12]),
      T(paint(new THREE.IcosahedronGeometry(0.24, 0), 0xffd86a), -0.72, 0.42, 0, 0, 0, 0, [0.8, 0.9, 0.12]),
      cyl(0.11, 0.11, 0.3, 8, SKY_PAL.vaneMetal, 0, 0, 0),
    ]),
    MAT.std,
  );
  arrow.castShadow = true;
  head.add(arrow);
  root.add(head);
  const cups = new THREE.Group();
  cups.position.y = 5.05;
  const cupParts: THREE.BufferGeometry[] = [cyl(0.04, 0.04, 0.5, 6, SKY_PAL.vaneMetal, 0, -0.25, 0)];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    cupParts.push(T(paint(new THREE.BoxGeometry(0.5, 0.04, 0.04), SKY_PAL.vaneMetal), Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25, 0, -a, 0));
    cupParts.push(T(paint(new THREE.SphereGeometry(0.1, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xff7a59), Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, Math.PI / 2, -a, 0));
  }
  cups.add(new THREE.Mesh(merge(cupParts), MAT.std));
  root.add(cups);
  scene.add(root);
  return { head, cups };
}
