// Draws every raider that comes in numbers (kings and Treasure Goblins keep a rig of
// their own), and the lights they carry: torches, a shaman's orb, zombie eyes.
import * as THREE from 'three';
import type { HumanoidStyle } from '../entities/humanoid';
import { PeopleBatch, Pose } from './people';

const MAX = 64;
const MARGIN = 3;
const LIGHTS = 192;

/** What a raider does with its arms. */
export type Stance = 'none' | 'aim' | 'cast' | 'shamble' | 'guard';

/** A body in a batch: stands in for a Humanoid. */
export class RaiderRig {
  root = new THREE.Object3D();
  material = { color: new THREE.Color(0xffffff) };
  swing = -1;
  squash = 0;
  stance: Stance = 'none';
  /** 0 = up, 1 = flat on the ground. */
  down = 0;
  readonly pose = new Pose();
  private flashT = 0;

  constructor(readonly look: string, scale: number) {
    this.root.scale.setScalar(scale);
  }

  flash(): void {
    this.flashT = 1;
  }

  /** As good as new (from the pool). */
  reset(): void {
    this.down = 0;
    this.flashT = 0;
    this.swing = -1;
    this.stance = 'none';
    this.root.rotation.set(0, 0, 0);
  }

  animate(dt: number, speed01: number, time: number): void {
    const p = this.pose;
    p.swing = this.swing;
    if (this.squash > 0) {
      p.squash = this.squash;
      this.squash = 0;
    }
    p.animate(dt, speed01, time);
    if (this.swing < 0 || this.stance === 'aim' || this.stance === 'cast') {
      if (this.stance === 'aim') {
        p.armX = -1.5;
        p.armL = -1.35;
        p.body = -0.06;
      } else if (this.stance === 'cast') {
        // the staff stays upright
        p.armX = -0.3;
        p.armL = -2.5;
        p.body = -0.1;
      } else if (this.stance === 'shamble') {
        const s = Math.sin(time * 3 + this.root.id);
        p.armX = -1.35 + s * 0.16;
        p.armL = -1.2 - s * 0.2;
        p.body = 0.2;
        this.root.rotation.z = speed01 > 0.05 ? Math.sin(time * 4.4 + this.root.id) * 0.13 : 0;
      } else if (this.stance === 'guard') p.armL = -0.9;
    }
    if (this.down > 0) {
      const k = this.down;
      p.body += (-1.42 - p.body) * k;
      p.bob += (0.16 - p.bob) * k;
      p.armX += (-2.5 - p.armX) * k;
      p.armL += (-2.1 - p.armL) * k;
      p.leg *= 1 - k;
    }
    this.flashT = Math.max(0, this.flashT - dt * 7);
    p.flash = this.flashT;
  }
}

export class RaiderRenderer {
  private batches = new Map<string, PeopleBatch>();
  private lights: THREE.InstancedMesh;
  private nl = 0;
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  private ball = new THREE.Sphere(new THREE.Vector3(), MARGIN);

  constructor(private scene: THREE.Scene, private style: (look: string) => HumanoidStyle) {
    this.lights = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), LIGHTS);
    this.lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lights.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(LIGHTS * 3).fill(1), 3);
    this.lights.frustumCulled = false;
    this.lights.renderOrder = 8;
    this.lights.visible = false;
    scene.add(this.lights);
  }

  begin(cam: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const b of this.batches.values()) b.n = 0;
    this.nl = 0;
  }

  /** False when it is out of the picture. */
  push(rig: RaiderRig): boolean {
    const o = rig.root;
    this.ball.center.copy(o.position);
    if (!this.frustum.intersectsSphere(this.ball)) return false;
    let b = this.batches.get(rig.look);
    if (!b) this.batches.set(rig.look, (b = new PeopleBatch(this.scene, this.style(rig.look), MAX, true)));
    o.updateMatrix();
    b.add(o.matrix, rig.pose, rig.material.color);
    return true;
  }

  light(x: number, y: number, z: number, r: number, color: number): void {
    if (this.nl >= LIGHTS) return;
    this.m.makeScale(r, r, r).setPosition(x, y, z);
    this.lights.setMatrixAt(this.nl, this.m);
    this.lights.setColorAt(this.nl++, this.c.setHex(color));
  }

  end(): void {
    for (const b of this.batches.values()) b.flush();
    this.lights.count = this.nl;
    this.lights.visible = this.nl > 0;
    if (!this.nl) return;
    this.lights.instanceMatrix.needsUpdate = true;
    this.lights.instanceColor!.needsUpdate = true;
  }
}
