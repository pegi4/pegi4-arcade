// Ground waves: a few pooled flat rings that sweep outward over the ground (FINISH,
// purchases, upgrades). Each ring is one mesh with its own fading material.
import * as THREE from 'three';

const MAX = 6;

interface Wave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  secs: number;
  r0: number;
  r1: number;
}

export class Waves {
  private pool: Wave[] = [];
  private next = 0;

  constructor(scene: THREE.Scene) {
    // a thick soft band: inner edge fades in, outer edge is crisp
    const geo = new THREE.RingGeometry(0.82, 1, 48, 1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.pool.push({ mesh, mat, t: -1, secs: 1, r0: 0.5, r1: 10 });
    }
  }

  /** Ring from r0 to r1 metres over `secs`, at ground height. */
  spawn(x: number, z: number, r1: number, secs: number, color = 0xffd23f, r0 = 0.5): void {
    const w = this.pool[this.next];
    this.next = (this.next + 1) % MAX;
    w.t = 0;
    w.secs = secs;
    w.r0 = r0;
    w.r1 = r1;
    w.mat.color.setHex(color);
    w.mesh.position.set(x, 0.18, z);
    w.mesh.visible = true;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      const w = this.pool[i];
      if (w.t < 0) continue;
      w.t += dt;
      const k = w.t / w.secs;
      if (k >= 1) {
        w.t = -1;
        w.mesh.visible = false;
        continue;
      }
      const e = 1 - (1 - k) * (1 - k);
      const r = w.r0 + (w.r1 - w.r0) * e;
      w.mesh.scale.set(r, 1, r);
      w.mat.opacity = 0.85 * (1 - k) * Math.min(1, k * 8);
    }
  }
}
