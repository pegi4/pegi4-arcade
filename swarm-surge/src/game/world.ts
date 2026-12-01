// Level scenery: a desert canyon road. Terraced sandstone cliffs on both
// sides, an asphalt road with painted lines, wooden fences, cacti, rocks and
// grass, a warm sky, plus the finish ladder. Rebuilt per level; everything
// lives in one group so it can be disposed in one go.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TRACK } from './config';
import { Text3D } from './text3d';
import type { LevelDef } from './level';

export const LADDER_STEP = 3;

/** Materials/geometries that outlive a level (never disposed per level). */
const SHARED = new Set<object>();
function shared<T extends object>(o: T): T {
  SHARED.add(o);
  return o;
}

function colored(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  let ng = g.index ? g.toNonIndexed() : g;
  if (rx || rz) ng = ng.rotateX(rx).rotateZ(rz);
  ng.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  ng.deleteAttribute('uv');
  return ng;
}

let PROPS: { cactus: THREE.BufferGeometry; rock: THREE.BufferGeometry; grass: THREE.BufferGeometry; post: THREE.BufferGeometry; bush: THREE.BufferGeometry } | null = null;
function props() {
  if (PROPS) return PROPS;
  const green = 0x3daa4a;
  const cactus = mergeGeometries([
    colored(new THREE.CapsuleGeometry(0.28, 1.6, 4, 10), green, 0, 1.05, 0),
    colored(new THREE.CapsuleGeometry(0.17, 0.55, 4, 8), green, 0.45, 1.25, 0),
    colored(new THREE.CapsuleGeometry(0.17, 0.5, 4, 8), green, 0.62, 1.6, 0),
    colored(new THREE.CapsuleGeometry(0.16, 0.45, 4, 8), green, -0.42, 1.0, 0),
    colored(new THREE.CapsuleGeometry(0.15, 0.4, 4, 8), green, -0.58, 1.3, 0),
  ])!;
  const rock = colored(new THREE.DodecahedronGeometry(0.8, 1), 0xd98b52, 0, 0.3, 0);
  {
    // squash + jitter the rock so it isn't a perfect ball
    const p = rock.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + Math.sin(x * 5.1 + z * 3.7) * 0.12 + Math.cos(y * 6.3) * 0.08;
      p.setXYZ(i, x * n * 1.2, y * 0.7 * n, z * n);
    }
    rock.computeVertexNormals();
  }
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    blades.push(colored(new THREE.ConeGeometry(0.06, 0.55, 4), i % 2 ? 0x7cc24a : 0x5aa63c, Math.cos(a) * 0.1, 0.27, Math.sin(a) * 0.1, Math.sin(a) * 0.35, -Math.cos(a) * 0.35));
  }
  const grass = mergeGeometries(blades)!;
  const post = mergeGeometries([
    colored(new THREE.BoxGeometry(0.16, 0.95, 0.16), 0x9a6237, 0, 0.47, 0),
    colored(new THREE.ConeGeometry(0.12, 0.14, 4), 0x8a552e, 0, 1.0, 0),
  ])!;
  const bush = mergeGeometries([
    colored(new THREE.IcosahedronGeometry(0.45, 1), 0x8fbf4a, 0, 0.3, 0),
    colored(new THREE.IcosahedronGeometry(0.32, 1), 0xa6cf5a, 0.3, 0.38, 0.1),
  ])!;
  for (const g of [cactus, grass, post, bush]) g.computeVertexNormals();
  PROPS = { cactus: shared(cactus), rock: shared(rock), grass: shared(grass), post: shared(post), bush: shared(bush) };
  return PROPS;
}

const PROP_MAT = shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }));
const TEXT_MAT = shared(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.12 }));
const CLIFF_MAT = shared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true }));

let ROAD_TEX: THREE.CanvasTexture | null = null;
function roadTexture(): THREE.CanvasTexture {
  if (ROAD_TEX) return ROAD_TEX;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#6b7079';
  x.fillRect(0, 0, 256, 512);
  // asphalt grain
  const img = x.getImageData(0, 0, 256, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 26;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n + 2;
  }
  x.putImageData(img, 0, 0);
  for (let i = 0; i < 40; i++) {
    x.fillStyle = `rgba(40,42,48,${0.03 + Math.random() * 0.05})`;
    x.beginPath();
    x.ellipse(Math.random() * 256, Math.random() * 512, 10 + Math.random() * 30, 6 + Math.random() * 20, Math.random() * 3, 0, Math.PI * 2);
    x.fill();
  }
  // edge lines + dashed centre
  x.fillStyle = '#f4f1e8';
  x.fillRect(10, 0, 7, 512);
  x.fillRect(239, 0, 7, 512);
  x.fillRect(124, 40, 8, 180);
  x.fillRect(124, 296, 8, 180);
  ROAD_TEX = new THREE.CanvasTexture(c);
  ROAD_TEX.colorSpace = THREE.SRGBColorSpace;
  ROAD_TEX.wrapS = ROAD_TEX.wrapT = THREE.RepeatWrapping;
  ROAD_TEX.anisotropy = 8;
  SHARED.add(ROAD_TEX);
  return ROAD_TEX;
}

let SKY_TEX: THREE.CanvasTexture | null = null;
export function skyTexture(): THREE.CanvasTexture {
  if (SKY_TEX) return SKY_TEX;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#5fb4ff');
  g.addColorStop(0.55, '#a9dcff');
  g.addColorStop(0.85, '#ffe6c2');
  g.addColorStop(1, '#ffd9a6');
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 256);
  SKY_TEX = new THREE.CanvasTexture(c);
  SKY_TEX.colorSpace = THREE.SRGBColorSpace;
  return SKY_TEX;
}

/** Sandstone strata by height. */
const STRATA = [0xf0c38a, 0xe8a56a, 0xd9844c, 0xeeb57a, 0xc8693a, 0xe39a5c, 0xf3c993];
function cliffColor(h: number, out: THREE.Color): THREE.Color {
  if (h < 0.15) return out.setHex(0xf2c690);
  const band = Math.floor(h / 1.15);
  return out.setHex(STRATA[band % STRATA.length]);
}

export class World {
  group = new THREE.Group();
  ladderMeshes: THREE.Mesh[] = [];

  constructor(
    private scene: THREE.Scene,
    lvl: LevelDef,
  ) {
    scene.add(this.group);
    const L = lvl.length + 60;
    const half = TRACK.halfW;
    const z0 = 30;
    const zMid = z0 - L / 2;
    const rnd = mulberry(lvl.seed);

    // road
    const tex = roadTexture();
    const roadMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0 });
    roadMat.map = tex.clone();
    roadMat.map.repeat.set(1, L / 9);
    roadMat.map.needsUpdate = true;
    const road = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.5, 0.3, L), roadMat);
    road.position.set(0, -0.15, zMid);
    road.receiveShadow = true;
    this.add(road);
    // curbs
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.7 });
    for (const sx of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, L), curbMat);
      curb.position.set(sx * (half + 0.36), 0.06, zMid);
      curb.receiveShadow = true;
      curb.castShadow = true;
      this.add(curb);
    }

    // canyon floor + terraced cliffs (one mesh per side)
    for (const side of [-1, 1]) {
      const W = 46;
      const segX = 46;
      const segZ = Math.max(20, Math.floor(L / 2.2));
      const g = new THREE.PlaneGeometry(W, L, segX, segZ);
      g.rotateX(-Math.PI / 2);
      const pos = g.getAttribute('position');
      const cliffAt = 3.5 + rnd() * 2;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i) + W / 2; // 0 at road edge … W far away
        const z = pos.getZ(i) + zMid;
        const d = lx - 0.6;
        const wob = Math.sin(z * 0.11 + side * 2) * 1.6 + Math.sin(z * 0.37) * 0.6;
        const t = THREE.MathUtils.smoothstep(d, cliffAt + wob, cliffAt + wob + 6);
        let h = t * (7 + Math.sin(z * 0.05 + side) * 2.5);
        // terraces
        if (h > 0.2) {
          const step = 1.15;
          const f = h / step;
          h = (Math.floor(f) + THREE.MathUtils.smoothstep(f - Math.floor(f), 0.75, 1)) * step;
          h += Math.sin(z * 1.3 + lx) * 0.06;
        }
        if (d < 0.2) h = -0.05;
        pos.setY(i, h);
        pos.setX(i, side * (half + 0.55 + lx));
        pos.setZ(i, z);
      }
      g.computeVertexNormals();
      const ng = g.toNonIndexed();
      g.dispose();
      const np = ng.getAttribute('position');
      const cols = new Float32Array(np.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < np.count; i += 3) {
        const hy = (np.getY(i) + np.getY(i + 1) + np.getY(i + 2)) / 3;
        cliffColor(hy, c);
        const j = 0.94 + rnd() * 0.08;
        for (let k = 0; k < 3; k++) cols.set([c.r * j, c.g * j, c.b * j], (i + k) * 3);
      }
      ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      ng.computeVertexNormals();
      // the winding flips on the mirrored side
      if (side < 0) {
        const idx = ng.getAttribute('position');
        for (let i = 0; i < idx.count; i += 3) {
          for (const attr of [ng.getAttribute('position'), ng.getAttribute('color')]) {
            const a = attr.array as Float32Array;
            for (let k = 0; k < 3; k++) {
              const t = a[(i + 1) * 3 + k];
              a[(i + 1) * 3 + k] = a[(i + 2) * 3 + k];
              a[(i + 2) * 3 + k] = t;
            }
          }
        }
        ng.computeVertexNormals();
      }
      const mesh = new THREE.Mesh(ng, CLIFF_MAT);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.add(mesh);
    }

    // props: fences along the road, then cacti / rocks / grass / bushes on the canyon floor
    const P = props();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const scatter = (geo: THREE.BufferGeometry, n: number, place: (i: number) => [number, number, number, number] | null, shadow = true) => {
      const im = new THREE.InstancedMesh(geo, PROP_MAT, n);
      let k = 0;
      for (let i = 0; i < n; i++) {
        const r = place(i);
        if (!r) continue;
        const [x, z, sc, rot] = r;
        q.setFromAxisAngle(up, rot);
        s.setScalar(sc);
        p.set(x, 0, z);
        m.compose(p, q, s);
        im.setMatrixAt(k++, m);
      }
      im.count = k;
      im.castShadow = shadow;
      im.receiveShadow = true;
      this.add(im);
    };
    const posts = Math.floor(L / 2.4);
    scatter(P.post, posts * 2, (i) => [(i % 2 ? 1 : -1) * (half + 0.95), z0 - Math.floor(i / 2) * 2.4, 1, 0]);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xa86b3c, roughness: 0.75 });
    for (const sx of [-1, 1]) for (const y of [0.45, 0.82]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, L), railMat);
      rail.position.set(sx * (half + 0.95), y, zMid);
      rail.castShadow = true;
      this.add(rail);
    }
    const floorX = () => (rnd() < 0.5 ? -1 : 1) * (half + 1.6 + rnd() * 3.2);
    const nz = () => z0 - rnd() * L;
    scatter(P.cactus, Math.floor(L / 7), () => [floorX(), nz(), 0.55 + rnd() * 0.5, rnd() * 6.28]);
    scatter(P.rock, Math.floor(L / 6), () => [floorX() * (1 + rnd() * 0.3), nz(), 0.35 + rnd() * 0.7, rnd() * 6.28]);
    scatter(P.grass, Math.floor(L / 1.6), () => [floorX(), nz(), 0.6 + rnd() * 0.8, rnd() * 6.28], false);
    scatter(P.bush, Math.floor(L / 8), () => [floorX(), nz(), 0.6 + rnd() * 0.6, rnd() * 6.28]);

    // finish ladder: glossy coloured steps with big multipliers
    const stepColors = [0x4cd964, 0x2ecf9a, 0x2bb8f0, 0x3b82f6, 0x6366f1, 0x9b5cff, 0xd946ef, 0xff4d8d, 0xff7a1a, 0xffc21a];
    const textMat = TEXT_MAT;
    for (let i = 0; i < lvl.steps.length; i++) {
      const z = lvl.ladderZ - i * LADDER_STEP - LADDER_STEP / 2;
      const hgt = 0.18 + i * 0.07;
      const stepMat = new THREE.MeshStandardMaterial({ color: stepColors[i % stepColors.length], roughness: 0.28, metalness: 0.05 });
      const step = new THREE.Mesh(new RoundedBoxGeometry(half * 2, hgt, LADDER_STEP - 0.15, 3, 0.08), stepMat);
      step.position.set(0, hgt / 2 - 0.02, z);
      step.receiveShadow = true;
      step.castShadow = true;
      this.add(step);
      this.ladderMeshes.push(step);
      const t = new Text3D(textMat, 1.05, `×${lvl.steps[i]}`);
      t.rotation.x = -Math.PI / 2;
      t.position.set(0, hgt + 0.01, z + 0.1);
      t.scale.z = 0.35;
      this.add(t);
    }
    // checkered finish strip
    const fc = document.createElement('canvas');
    fc.width = 256;
    fc.height = 32;
    const fx = fc.getContext('2d')!;
    for (let xx = 0; xx < 16; xx++) for (let yy = 0; yy < 2; yy++) {
      fx.fillStyle = (xx + yy) % 2 ? '#1d2230' : '#ffffff';
      fx.fillRect(xx * 16, yy * 16, 16, 16);
    }
    const ft = new THREE.CanvasTexture(fc);
    ft.colorSpace = THREE.SRGBColorSpace;
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 1), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.6 }));
    fin.rotation.x = -Math.PI / 2;
    fin.position.set(0, 0.012, lvl.ladderZ + 0.5);
    fin.receiveShadow = true;
    this.add(fin);

    // start arch
    const archMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3, metalness: 0.1 });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.5, 3.8, 0.5, 2, 0.12), archMat);
      post.position.set(sx * (half + 0.45), 1.9, -6);
      post.castShadow = true;
      this.add(post);
    }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(half * 2 + 1.4, 1.1, 0.55, 2, 0.15), archMat);
    beam.position.set(0, 3.7, -6);
    beam.castShadow = true;
    this.add(beam);
    const lt = new Text3D(textMat, 0.72, `LEVEL ${lvl.level}`);
    lt.position.set(0, 3.7, -5.62);
    lt.scale.z = 0.4;
    this.add(lt);
  }

  private add(o: THREE.Object3D): void {
    this.group.add(o);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (!SHARED.has(mesh.geometry) && !mesh.geometry.userData.glyph) mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!SHARED.has(mat)) {
        if (mat.map && !SHARED.has(mat.map)) mat.map.dispose();
        mat.dispose();
      }
    });
    this.scene.remove(this.group);
  }
}

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
