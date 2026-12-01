// Level scenery: the road, its rails, grass, instanced trees/rocks along the
// sides, and the finish ladder. Rebuilt per level; everything lives in one
// group so it can be disposed in one go.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS, TRACK } from './config';
import { Sign, bigText, roundRect } from './labels';
import type { LevelDef } from './level';

const LAMBERT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function colored(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  ng.deleteAttribute('uv');
  return ng;
}

function treeGeo(): THREE.BufferGeometry {
  const g = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.16, 0.22, 1, 5), 0x8a5a2e, 0, 0.5, 0),
    colored(new THREE.IcosahedronGeometry(0.95, 0), 0x58c24a, 0, 1.6, 0),
    colored(new THREE.IcosahedronGeometry(0.6, 0), 0x8ee05a, 0.3, 2.2, 0.15),
  ])!;
  g.computeVertexNormals();
  return g;
}
function pineGeo(): THREE.BufferGeometry {
  const g = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.14, 0.18, 0.7, 5), 0x7a4a26, 0, 0.35, 0),
    colored(new THREE.ConeGeometry(0.9, 1.4, 6), 0x2f9a5a, 0, 1.2, 0),
    colored(new THREE.ConeGeometry(0.65, 1.1, 6), 0x3fb56a, 0, 1.9, 0),
  ])!;
  g.computeVertexNormals();
  return g;
}
function rockGeo(): THREE.BufferGeometry {
  const g = colored(new THREE.DodecahedronGeometry(0.7, 0), 0xa3acb8, 0, 0.35, 0);
  g.computeVertexNormals();
  return g;
}

export const LADDER_STEP = 3;

export class World {
  group = new THREE.Group();
  ladderSigns: Sign[] = [];
  ladderMeshes: THREE.Mesh[] = [];
  private disposables: { dispose(): void }[] = [];

  constructor(
    private scene: THREE.Scene,
    lvl: LevelDef,
  ) {
    scene.add(this.group);
    const L = lvl.length + 40;
    const half = TRACK.halfW;
    const zMid = -L / 2 + 20;

    // grass
    const grassG = new THREE.PlaneGeometry(90, L + 60, 1, 1);
    grassG.rotateX(-Math.PI / 2);
    const grass = new THREE.Mesh(grassG, new THREE.MeshLambertMaterial({ color: COLORS.grass }));
    grass.position.set(0, -0.02, zMid);
    grass.receiveShadow = true;
    this.add(grass);

    // road
    const roadG = new THREE.BoxGeometry(half * 2 + 0.4, 0.2, L);
    const road = new THREE.Mesh(roadG, new THREE.MeshLambertMaterial({ color: COLORS.road }));
    road.position.set(0, -0.09, zMid);
    road.receiveShadow = true;
    this.add(road);
    for (const sx of [-1, 1]) {
      const railG = new THREE.BoxGeometry(0.35, 0.45, L);
      const rail = new THREE.Mesh(railG, new THREE.MeshLambertMaterial({ color: COLORS.roadEdge }));
      rail.position.set(sx * (half + 0.35), 0.12, zMid);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.add(rail);
    }
    // dashed centre line
    const dashG = new THREE.PlaneGeometry(0.16, 1.4);
    dashG.rotateX(-Math.PI / 2);
    const dashes = Math.floor(L / 4);
    const dash = new THREE.InstancedMesh(dashG, new THREE.MeshBasicMaterial({ color: 0xe9eef5 }), dashes);
    const m = new THREE.Matrix4();
    for (let i = 0; i < dashes; i++) {
      m.makeTranslation(0, 0.015, 20 - i * 4);
      dash.setMatrixAt(i, m);
    }
    this.add(dash);

    // scenery
    const rnd = mulberry(lvl.seed);
    const kinds = [treeGeo(), pineGeo(), rockGeo()];
    const per = Math.floor(L / 2.2);
    for (let k = 0; k < kinds.length; k++) {
      const im = new THREE.InstancedMesh(kinds[k], LAMBERT, per);
      im.castShadow = true;
      let n = 0;
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      const p = new THREE.Vector3();
      for (let i = 0; i < per; i++) {
        if (rnd() > (k === 2 ? 0.35 : 0.55)) continue;
        const side = rnd() < 0.5 ? -1 : 1;
        const x = side * (half + 1.6 + rnd() * 14);
        const z = 25 - rnd() * (L + 20);
        const sc = 0.7 + rnd() * 0.8;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
        s.set(sc, sc * (0.85 + rnd() * 0.3), sc);
        p.set(x, 0, z);
        m.compose(p, q, s);
        im.setMatrixAt(n++, m);
      }
      im.count = n;
      this.add(im);
      this.disposables.push(kinds[k]);
    }

    // finish ladder: coloured steps with multipliers
    const stepColors = [0x7ae582, 0x5fd3a0, 0x4cc9f0, 0x4895ef, 0x7b6cff, 0xb14dff, 0xf72585, 0xff5a5f, 0xff9f1c, 0xffd23f];
    for (let i = 0; i < lvl.steps.length; i++) {
      const z = lvl.ladderZ - i * LADDER_STEP - LADDER_STEP / 2;
      const stepMat = new THREE.MeshLambertMaterial({ color: stepColors[i % stepColors.length] });
      const step = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.12 + i * 0.06, LADDER_STEP - 0.12), stepMat);
      step.position.set(0, (0.12 + i * 0.06) / 2 - 0.02, z);
      step.receiveShadow = true;
      this.add(step);
      this.ladderMeshes.push(step);
      const sign = new Sign(3.2, 1.2, 128);
      sign.draw(`x${lvl.steps[i]}`, (c, W, H) => bigText(c, `×${lvl.steps[i]}`, W / 2, H / 2, H * 0.78));
      sign.mesh.rotation.x = -Math.PI / 2;
      sign.mesh.position.set(0, 0.12 + i * 0.06 + 0.01, z);
      this.add(sign.mesh);
      this.ladderSigns.push(sign);
      this.disposables.push(sign);
    }
    // checkered finish banner
    const fin = new Sign(half * 2, 1, 64, { transparent: false });
    fin.draw('finish', (c, W, H) => {
      const sq = H / 2;
      for (let x = 0; x < W / sq; x++) for (let y = 0; y < 2; y++) {
        c.fillStyle = (x + y) % 2 ? '#222' : '#fff';
        c.fillRect(x * sq, y * sq, sq, sq);
      }
    });
    fin.mesh.rotation.x = -Math.PI / 2;
    fin.mesh.position.set(0, 0.02, lvl.ladderZ + 0.5);
    this.add(fin.mesh);
    this.disposables.push(fin);

    // start banner arch
    const arch = new Sign(half * 2 + 0.8, 1.1, 96);
    arch.draw(`lv${lvl.level}`, (c, W, H) => {
      c.fillStyle = '#2f7bff';
      roundRect(c, 4, 4, W - 8, H - 8, H * 0.3);
      c.fill();
      bigText(c, `LEVEL ${lvl.level}`, W / 2, H / 2, H * 0.62);
    });
    arch.mesh.position.set(0, 3.4, -6);
    arch.mesh.rotation.x = -0.35;
    this.add(arch.mesh);
    this.disposables.push(arch);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 0.3), new THREE.MeshLambertMaterial({ color: 0x1c4fb8 }));
      post.position.set(sx * (half + 0.3), 1.7, -6);
      post.castShadow = true;
      this.add(post);
    }
  }

  private add(o: THREE.Object3D): void {
    this.group.add(o);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        if (!this.disposables.includes(mesh.geometry)) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material;
        if (mat !== LAMBERT) mat.dispose();
      }
    });
    for (const d of this.disposables) d.dispose();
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
