// Every wheel of every vehicle in one InstancedMesh (one draw call + one shadow call).
import * as THREE from 'three';
import { PAL } from '../config/palette';
import { MAT } from '../render/materials';
import { unitWheel } from './meshes/parts';

export interface WheelSlot {
  parent: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  r: number;
  w: number;
  steer: number;
  spin: number;
  visible: boolean;
}

const _m = new THREE.Matrix4();
const _l = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Wheels {
  readonly mesh: THREE.InstancedMesh;
  private slots: WheelSlot[] = [];

  constructor(scene: THREE.Scene, max = 24) {
    this.mesh = new THREE.InstancedMesh(unitWheel(PAL.tyre, PAL.rim), MAT.std, max);
    this.mesh.castShadow = true;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  add(parent: THREE.Object3D, x: number, y: number, z: number, r: number, w: number): WheelSlot {
    const s: WheelSlot = { parent, x, y, z, r, w, steer: 0, spin: 0, visible: true };
    this.slots.push(s);
    this.mesh.count = this.slots.length;
    return s;
  }

  /** Parents' world matrices must be current. */
  update(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.visible || !s.parent.visible) {
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      _e.set(s.spin, s.steer, 0, 'YXZ');
      _l.compose(_p.set(s.x, s.y, s.z), _q.setFromEuler(_e), _s.set(s.w, s.r, s.r));
      _m.multiplyMatrices(s.parent.matrixWorld, _l);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
