// Banners at the entrance of every region of rank 15 and up: one draw call,
// and the cloth sways (and dissolves in front of you) like the trees do.
import * as THREE from 'three';
import { MAT, merge, paint } from '../world/meshes';
import { REGIONS, REGION_IDS, TOP, type RegionId } from '../renown';

/** Painted light so the instance colour gives it its region's look. */
function bannerGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.08, 2.7, 6).translate(0, 1.35, 0);
  const bar = new THREE.CylinderGeometry(0.045, 0.045, 1, 5).rotateZ(Math.PI / 2).translate(0, 2.55, 0.06);
  const cloth = new THREE.BoxGeometry(0.84, 1.15, 0.05).translate(0, 1.94, 0.09);
  const tip = new THREE.ConeGeometry(0.42, 0.4, 4, 1).scale(1, 1, 0.08).rotateX(Math.PI).translate(0, 1.18, 0.09);
  const crest = new THREE.OctahedronGeometry(0.2).scale(1, 1.2, 0.3).translate(0, 2.02, 0.13);
  const knob = new THREE.OctahedronGeometry(0.15).translate(0, 2.82, 0);
  return merge([
    paint(pole, 0x7a6248, 0.1, 3),
    paint(bar, 0x7a6248, 0.1, 5),
    paint(cloth, 0xffffff, 0.06, 7),
    paint(tip, 0xf0f0f0, 0.06, 9),
    paint(crest, 0xfff6c8, 0.04, 11),
    paint(knob, 0xfff0a0, 0.04, 13),
  ].map((g) => (g.index ? g.toNonIndexed() : g)));
}

export class Banners {
  private mesh: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(bannerGeometry(), MAT.canopy, REGION_IDS.length);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(REGION_IDS.length * 3).fill(1), 3);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Place the banners (only when something changed). */
  set(list: Array<{ id: RegionId; rank: number }>): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI / 4);
    const c = new THREE.Color();
    list.forEach(({ id, rank }, i) => {
      const [x, z] = REGIONS[id].banner;
      const s = rank >= TOP ? 1.2 : 1;
      this.mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s)));
      this.mesh.setColorAt(i, c.setHex(REGIONS[id].color));
    });
    this.mesh.count = list.length;
    this.mesh.visible = list.length > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
