// Ground markers: glowing rings under elites and the red danger circles of
// slams and bombs. Two instanced meshes, redrawn from scratch every frame.
import * as THREE from 'three';

const CAP = 24;
const Y = 0.07;

class Marks {
  private mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  private n = 0;

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, opacity: number, order: number) {
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false }), CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  add(x: number, z: number, r: number, color: number): void {
    if (this.n >= CAP || r <= 0) return;
    this.m.makeScale(r, 1, r).setPosition(x, Y, z);
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n, this.c.setHex(color));
    this.n++;
  }

  flush(): void {
    this.mesh.visible = this.n > 0;
    this.mesh.count = this.n;
    if (this.n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
    this.n = 0;
  }
}

export class Rings {
  private rings: Marks;
  private discs: Marks;

  constructor(scene: THREE.Scene) {
    this.discs = new Marks(scene, new THREE.CircleGeometry(1, 36), 0.3, 3);
    this.rings = new Marks(scene, new THREE.RingGeometry(0.88, 1, 36), 0.9, 4);
  }

  ring(x: number, z: number, r: number, color: number): void {
    this.rings.add(x, z, r, color);
  }

  /** Faint area on the ground. */
  area(x: number, z: number, r: number, color: number): void {
    this.discs.add(x, z, r, color);
  }

  /** A circle that fills up (k 0..1) until it goes off. */
  danger(x: number, z: number, r: number, k: number, color = 0xff2a1f): void {
    this.rings.add(x, z, r, color);
    this.discs.add(x, z, r, color);
    this.discs.add(x, z, r * k, color);
  }

  flush(): void {
    this.rings.flush();
    this.discs.flush();
  }
}
