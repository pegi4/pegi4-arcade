// Weed meshes and the rack glow (agronomy). One InstancedMesh per weedy field mirrors
// its WeedSet slot for slot (only dirty slots are rewritten); new weeds pop up in the
// vertex shader from their birth time. The glow marks the racks that will hand out
// the sprayer (and the Chem Shed pad when the hint says to buy there).
import * as THREE from 'three';
import { AG_PAL } from '../config/agronomy';
import type { Field } from '../field/Field';
import type { WeedSet } from '../field/agronomy';
import { GLOBAL } from '../render/materials';
import { hash3 } from '../util';
import { T, merge, paint } from '../vehicles/meshes/parts';

/** A spiky thistle with two purple puff heads (~22 tris). */
function weedGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    const g = new THREE.BufferGeometry();
    const c = Math.cos(a);
    const s = Math.sin(a);
    const len = 0.26 + (k % 2) * 0.08;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-s * 0.05, 0.02, c * 0.05, s * 0.05, 0.02, -c * 0.05, c * len, 0.2 + (k % 3) * 0.06, s * len], 3));
    p.push(paint(g, k % 2 ? AG_PAL.weedLeaf : AG_PAL.weedLeafDark, 0.08, k + 3));
  }
  p.push(T(paint(new THREE.BoxGeometry(0.035, 0.5, 0.035), AG_PAL.weedLeafDark, 0), 0, 0.25, 0));
  p.push(T(paint(new THREE.OctahedronGeometry(0.1, 0), AG_PAL.weedFlower, 0.1, 5), 0, 0.55, 0, 0, 0.4, 0, [1, 0.8, 1]));
  p.push(T(paint(new THREE.BoxGeometry(0.025, 0.2, 0.025), AG_PAL.weedLeafDark, 0), 0.07, 0.36, 0.02, 0, 0, -0.5));
  p.push(T(paint(new THREE.OctahedronGeometry(0.075, 0), AG_PAL.weedFlowerDeep, 0.1, 9), 0.12, 0.45, 0.03, 0, 0.9, 0, [1, 0.8, 1]));
  return merge(p);
}

const WEED_HEAD = `
attribute float aBorn;
uniform float uTime;
`;
// pop up with an overshoot from the birth time; sway a little in the wind
const WEED_VERT = `
  vec3 transformed = vec3(position);
  float t = clamp((uTime - aBorn) / 0.5, 0.0, 1.0);
  float s = t * (1.0 + 0.55 * sin(t * 3.14159));
  transformed *= s;
  float ph = instanceMatrix[3].x * 0.41 + instanceMatrix[3].z * 0.29;
  transformed.x += sin(uTime * 2.3 + ph) * 0.06 * position.y;
  transformed.z += cos(uTime * 1.9 + ph) * 0.04 * position.y;
`;

let sharedGeo: THREE.BufferGeometry | null = null;
let sharedMat: THREE.MeshLambertMaterial | null = null;

function weedMat(): THREE.MeshLambertMaterial {
  if (sharedMat) return sharedMat;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + WEED_HEAD).replace('#include <begin_vertex>', WEED_VERT);
  };
  m.customProgramCacheKey = () => 'weed';
  sharedMat = m;
  return m;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** The weeds of one field. */
export class WeedMesh {
  readonly mesh: THREE.InstancedMesh;
  private born: THREE.InstancedBufferAttribute;
  private f: Field;

  constructor(scene: THREE.Scene, f: Field) {
    this.f = f;
    sharedGeo ??= weedGeo();
    const g = sharedGeo.clone();
    this.born = new THREE.InstancedBufferAttribute(new Float32Array(f.cells), 1);
    this.born.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aBorn', this.born);
    this.mesh = new THREE.InstancedMesh(g, weedMat(), f.cells);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    // the field's footprint, so off-screen fields cull
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(f.cx, 0.4, f.cz), f.radius + 1);
    this.mesh.frustumCulled = true;
    scene.add(this.mesh);
  }

  /** Rewrite the dirty slots of the set, then the instance count. */
  sync(ws: WeedSet, hidden: boolean): void {
    const f = this.f;
    if (ws.dirtyMax >= ws.dirtyMin) {
      const lo = ws.dirtyMin;
      const hi = Math.min(ws.dirtyMax, ws.n - 1);
      const born = this.born.array as Float32Array;
      for (let k = lo; k <= hi; k++) {
        const i = ws.list[k];
        const cx = i % f.w;
        const cz = (i - cx) / f.w;
        const h1 = hash3(f.index, i, 71);
        const h2 = hash3(i, f.index, 13);
        const sc = 0.85 + h1 * 0.45;
        _m.compose(_p.set(f.x0 + cx + 0.2 + h2 * 0.6, 0.03, f.z0 + cz + 0.2 + h1 * 0.6), _q.setFromEuler(_e.set(0, h2 * Math.PI * 2, 0)), _s.set(sc, sc * (0.85 + h2 * 0.35), sc));
        this.mesh.setMatrixAt(k, _m);
        born[k] = ws.born[i];
      }
      if (hi >= lo) {
        this.mesh.instanceMatrix.clearUpdateRanges();
        this.mesh.instanceMatrix.addUpdateRange(lo * 16, (hi - lo + 1) * 16);
        this.mesh.instanceMatrix.needsUpdate = true;
        this.born.clearUpdateRanges();
        this.born.addUpdateRange(lo, hi - lo + 1);
        this.born.needsUpdate = true;
      }
      ws.dirtyMin = 1 << 30;
      ws.dirtyMax = -1;
    }
    this.mesh.count = ws.n;
    this.mesh.visible = ws.n > 0 && !hidden;
  }
}

const MAX_GLOW = 10;

/** Pulsing purple rings + light beams + a bobbing gem over the racks the sprayer waits at. */
export class RackGlow {
  private rings: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private xs = new Float32Array(MAX_GLOW);
  private zs = new Float32Array(MAX_GLOW);
  private n = 0;

  constructor(scene: THREE.Scene) {
    const ring = new THREE.RingGeometry(1.1, 1.55, 28, 1);
    ring.rotateX(-Math.PI / 2);
    const gem = new THREE.OctahedronGeometry(0.42, 0);
    gem.scale(1, 1.4, 1);
    gem.translate(0, 3.6, 0);
    const ringGeo = merge([paint(ring, AG_PAL.glow, 0), paint(gem, AG_PAL.weedFlower, 0.1)]);
    this.rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }), MAX_GLOW);
    const beam = new THREE.CylinderGeometry(0.75, 1.15, 4.2, 14, 1, true);
    beam.translate(0, 2.1, 0);
    this.beams = new THREE.InstancedMesh(beam, new THREE.MeshBasicMaterial({ color: AG_PAL.glow, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), MAX_GLOW);
    for (const m of [this.rings, this.beams]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 3;
      scene.add(m);
    }
  }

  begin(): void {
    this.n = 0;
  }

  add(x: number, z: number): void {
    if (this.n >= MAX_GLOW) return;
    this.xs[this.n] = x;
    this.zs[this.n] = z;
    this.n++;
  }

  end(time: number): void {
    for (let k = 0; k < this.n; k++) {
      const pulse = 1 + 0.12 * Math.sin(time * 5 + k);
      _m.compose(_p.set(this.xs[k], 0.12 + Math.sin(time * 2.4 + k) * 0.05, this.zs[k]), _q.setFromEuler(_e.set(0, time * 1.6 + k, 0)), _s.set(pulse, 1, pulse));
      this.rings.setMatrixAt(k, _m);
      _m.compose(_p.set(this.xs[k], 0, this.zs[k]), _q.identity(), _s.set(1, 0.9 + 0.1 * Math.sin(time * 3 + k), 1));
      this.beams.setMatrixAt(k, _m);
    }
    this.rings.count = this.n;
    this.beams.count = this.n;
    if (this.n) {
      this.rings.instanceMatrix.needsUpdate = true;
      this.beams.instanceMatrix.needsUpdate = true;
    }
  }
}
