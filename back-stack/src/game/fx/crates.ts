// Unopened chests ride on top of the player's stack (up to five little boxes,
// best tier on top). Purely visual: the pile itself is meta.chests.
import * as THREE from 'three';
import { CHESTS } from '../config';
import { MAT, merge, paint } from '../world/meshes';
import type { Carrier } from '../systems/stack';

const SHOWN = 5;
const H = 0.36;

/** Painted light so the instance colour gives it its tier. */
function crateGeometry(): THREE.BufferGeometry {
  const band = new THREE.BoxGeometry(0.09, 0.33, 0.41);
  return merge([
    paint(new THREE.BoxGeometry(0.5, 0.32, 0.38), 0xffffff, 0.12, 3),
    paint(band.clone().translate(-0.15, 0, 0), 0x6a6a6a, 0.04),
    paint(band.translate(0.15, 0, 0), 0x6a6a6a, 0.04),
    paint(new THREE.BoxGeometry(0.12, 0.12, 0.05).translate(0, 0.02, 0.2), 0xfff0a0, 0.04),
  ]);
}

export class Crates {
  private mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private cols = CHESTS.map((c) => new THREE.Color(c.color));
  private popT = 0;
  /** Height the crates add on top of the stack. */
  height = 0;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(crateGeometry(), MAT.std, SHOWN);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SHOWN * 3).fill(1), 3);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Bounce: a chest just landed. */
  pop(): void {
    this.popT = 1;
  }

  update(dt: number, time: number, c: Carrier, chests: number[]): void {
    let total = 0;
    for (const n of chests) total += n;
    const k = Math.min(SHOWN, total);
    this.height = k * H;
    this.mesh.visible = k > 0;
    this.mesh.count = k;
    if (!k) return;
    this.popT = Math.max(0, this.popT - dt * 2);
    let tier = chests.length - 1;
    let left = chests[tier];
    // bottom to top: the best chests are placed last
    for (let i = k - 1; i >= 0; i--) {
      while (left <= 0 && tier > 0) left = chests[--tier];
      left--;
      c.slotWorld(c.stack.length + c.incoming, this.p);
      this.p.y += 0.12 + i * H;
      const wob = 0.12 * Math.sin(time * 2 + i * 1.7);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.yaw + wob);
      const sc = 1 + Math.sin(this.popT * Math.PI * 3) * 0.25 * this.popT;
      this.s.set(sc, sc, sc);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.cols[tier]);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
