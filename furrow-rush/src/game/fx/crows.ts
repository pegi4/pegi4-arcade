// Crow meshes: three instanced draws (body, left wing, right wing) for up to
// MAX_CROWS birds. The crows system sets each bird's pose every frame through
// scratch matrices (no allocation). Toy-sized so they read from the chase camera.
import * as THREE from 'three';
import { CROWS, SKY_PAL } from '../config/sky';
import { MAT } from '../render/materials';
import { merge, paint, pbox, T } from '../vehicles/meshes/parts';

export const MAX_CROWS = 12;

function bodyGeo(): THREE.BufferGeometry {
  return merge([
    // body: a plump chamfered box, belly a shade lighter
    pbox(0.2, 0.18, 0.36, SKY_PAL.crow, 0, 0.2, 0, 0, 0.05),
    pbox(0.16, 0.06, 0.26, SKY_PAL.crowBelly, 0, 0.12, 0.01, 0, 0.02),
    // head + beak + eyes
    pbox(0.15, 0.14, 0.15, SKY_PAL.crow, 0, 0.32, 0.19, 0, 0.04),
    T(paint(new THREE.ConeGeometry(0.035, 0.13, 4), SKY_PAL.beak), 0, 0.3, 0.32, Math.PI / 2, 0, 0),
    pbox(0.03, 0.04, 0.03, SKY_PAL.eye, 0.07, 0.35, 0.23, 0, 0.01),
    pbox(0.03, 0.04, 0.03, SKY_PAL.eye, -0.07, 0.35, 0.23, 0, 0.01),
    // tail fan
    T(paint(new THREE.BoxGeometry(0.16, 0.03, 0.16), SKY_PAL.crowWing), 0, 0.22, -0.24, 0.35, 0, 0),
    // legs
    pbox(0.025, 0.12, 0.025, SKY_PAL.beak, 0.05, 0.06, 0.02, 0, 0.005),
    pbox(0.025, 0.12, 0.025, SKY_PAL.beak, -0.05, 0.06, 0.02, 0, 0.005),
  ]);
}

/** One wing with its root at the origin, spreading toward +x. */
function wingGeo(side: number): THREE.BufferGeometry {
  return merge([T(paint(new THREE.BoxGeometry(0.3, 0.03, 0.2), SKY_PAL.crowWing), side * 0.15, 0, 0), T(paint(new THREE.BoxGeometry(0.14, 0.025, 0.14), SKY_PAL.crow), side * 0.35, 0, -0.02)]);
}

export class CrowFx {
  readonly body: THREE.InstancedMesh;
  readonly wingL: THREE.InstancedMesh;
  readonly wingR: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private used = 0;

  constructor(scene: THREE.Scene) {
    this.body = new THREE.InstancedMesh(bodyGeo(), MAT.std, MAX_CROWS);
    this.wingL = new THREE.InstancedMesh(wingGeo(1), MAT.std, MAX_CROWS);
    this.wingR = new THREE.InstancedMesh(wingGeo(-1), MAT.std, MAX_CROWS);
    for (const im of [this.body, this.wingL, this.wingR]) {
      im.frustumCulled = false;
      im.count = 0;
      im.visible = false;
      im.matrixAutoUpdate = false;
      scene.add(im);
    }
    this.body.castShadow = true;
  }

  /** Start a frame: every slot hidden until posed. */
  begin(): void {
    this.used = 0;
  }

  /** Pose crow slot i: position, heading (yaw), pitch (peck/dive), flap angle (rad), scale. */
  pose(i: number, x: number, y: number, z: number, yaw: number, pitch: number, flap: number, scale: number): void {
    const sc = scale * CROWS.scale;
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(pitch, yaw, 0, 'YXZ')), this.s.set(sc, sc, sc));
    this.body.setMatrixAt(i, this.m);
    // wings hinge at the shoulders
    this.w.makeRotationZ(flap).setPosition(0.09, 0.24, 0.02);
    this.w.premultiply(this.m);
    this.wingL.setMatrixAt(i, this.w);
    this.w.makeRotationZ(-flap).setPosition(-0.09, 0.24, 0.02);
    this.w.premultiply(this.m);
    this.wingR.setMatrixAt(i, this.w);
    if (i + 1 > this.used) this.used = i + 1;
  }

  hide(i: number): void {
    this.body.setMatrixAt(i, this.zero);
    this.wingL.setMatrixAt(i, this.zero);
    this.wingR.setMatrixAt(i, this.zero);
  }

  end(): void {
    const n = this.used;
    this.body.count = this.wingL.count = this.wingR.count = n;
    this.body.visible = this.wingL.visible = this.wingR.visible = n > 0;
    if (!n) return;
    this.body.instanceMatrix.needsUpdate = true;
    this.wingL.instanceMatrix.needsUpdate = true;
    this.wingR.instanceMatrix.needsUpdate = true;
  }
}
