// Draws every helper (one instanced mesh per kind).
import * as THREE from 'three';
import type { WorkerKind } from '../config';
import type { HumanoidStyle } from '../entities/humanoid';
import { PeopleBatch, Pose } from './people';

const MAX = 48;
/** Helpers this far outside the picture are still drawn (their shadow may be in it). */
const MARGIN = 4;
const SCALE = 0.86;

export { Pose as CrewPose };

export class CrewRenderer {
  private batches = new Map<WorkerKind, PeopleBatch>();
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere(new THREE.Vector3(), MARGIN);

  constructor(private scene: THREE.Scene, private look: Record<WorkerKind, Omit<HumanoidStyle, 'skin'>>) {}

  begin(cam: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const b of this.batches.values()) b.n = 0;
  }

  push(kind: WorkerKind, pos: THREE.Vector3, yaw: number, p: Pose): void {
    let b = this.batches.get(kind);
    if (!b) this.batches.set(kind, (b = new PeopleBatch(this.scene, { skin: 0xffd2a8, ...this.look[kind] }, MAX)));
    this.ball.center.copy(pos);
    if (!this.frustum.intersectsSphere(this.ball)) return;
    b.add(this.m.makeRotationY(yaw).scale(S).setPosition(pos), p);
  }

  end(): void {
    for (const b of this.batches.values()) b.flush();
  }
}

const S = new THREE.Vector3(SCALE, SCALE, SCALE);
