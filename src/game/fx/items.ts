// Every visible item (stacked on backs, flying through the air, piled at
// buildings, lying on the ground) is drawn through one InstancedMesh per
// item type. Systems push matrices each frame; one draw call per type.
import * as THREE from 'three';
import type { ItemType } from '../config';
import { MAT, itemGeometry } from '../world/meshes';

const TYPES: Array<ItemType | 'arrow'> = ['log', 'plank', 'stone', 'meat', 'brick', 'coin', 'arrow'];

export class ItemRenderer {
  meshes = new Map<string, THREE.InstancedMesh>();
  private counts = new Map<string, number>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(scene: THREE.Scene, capacity = 2048) {
    for (const t of TYPES) {
      const mat = t === 'coin' ? (MAT.std.clone() as THREE.MeshLambertMaterial) : MAT.std;
      if (t === 'coin') (mat as THREE.MeshLambertMaterial).emissive = new THREE.Color(0x6a4a00);
      const im = new THREE.InstancedMesh(itemGeometry(t), mat, capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true;
      im.receiveShadow = false;
      im.frustumCulled = false;
      im.count = 0;
      scene.add(im);
      this.meshes.set(t, im);
      this.counts.set(t, 0);
    }
  }

  begin(): void {
    for (const t of TYPES) this.counts.set(t, 0);
  }

  push(type: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, scale = 1): void {
    const im = this.meshes.get(type);
    if (!im) return;
    const i = this.counts.get(type)!;
    if (i >= im.instanceMatrix.count) return;
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.s.set(scale, scale, scale);
    this.p.set(x, y, z);
    this.m.compose(this.p, this.q, this.s);
    im.setMatrixAt(i, this.m);
    this.counts.set(type, i + 1);
  }

  pushMatrix(type: string, mat: THREE.Matrix4): void {
    const im = this.meshes.get(type);
    if (!im) return;
    const i = this.counts.get(type)!;
    if (i >= im.instanceMatrix.count) return;
    im.setMatrixAt(i, mat);
    this.counts.set(type, i + 1);
  }

  end(): void {
    for (const t of TYPES) {
      const im = this.meshes.get(t)!;
      const c = this.counts.get(t)!;
      im.count = c;
      if (c > 0) {
        // upload only the live part of the buffer
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, c * 16);
        im.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
