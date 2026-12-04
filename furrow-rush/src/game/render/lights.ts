// Hemisphere fill + sun whose shadow frustum follows the camera focus, snapped to
// shadow texels so edges never shimmer (back-stack updateCamera pattern).
import * as THREE from 'three';

export class Lights {
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  private span = 26;

  constructor(scene: THREE.Scene, mapSize: number) {
    this.hemi = new THREE.HemisphereLight(0xdff4ff, 0x86b05a, 1.3);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(mapSize, mapSize);
    const sc = this.sun.shadow.camera;
    sc.left = -this.span;
    sc.right = this.span;
    sc.top = this.span;
    sc.bottom = -this.span;
    sc.near = 1;
    sc.far = 100;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
  }

  follow(x: number, z: number): void {
    const texel = (this.span * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(x / texel) * texel;
    const fz = Math.round(z / texel) * texel;
    this.sun.position.set(fx - 16, 34, fz + 12);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.target.updateMatrixWorld();
  }
}
