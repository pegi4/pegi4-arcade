// Night Horde: the sky goes dark and green, fog creeps over the ground.
import * as THREE from 'three';
import { damp, mulberry32 } from '../util';

const PUFFS = 26;
const RANGE = 15;

/** A soft white puff. */
function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Night {
  /** 0 = day, 1 = the dead of night. */
  level = 0;
  private mesh: THREE.InstancedMesh | null = null;
  private puffs: Array<{ x: number; z: number; s: number; vx: number; vz: number; r: number }> = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {}

  update(dt: number, dark: boolean, focus: THREE.Vector3): void {
    if (!dark && this.level === 0) return;
    this.level += ((dark ? 1 : 0) - this.level) * damp(dark ? 0.55 : 0.9, dt);
    if (!dark && this.level < 0.01) this.level = 0;
    const mesh = (this.mesh ??= this.build());
    mesh.visible = this.level > 0.02;
    if (!mesh.visible) return;
    (mesh.material as THREE.MeshBasicMaterial).opacity = 0.26 * this.level;
    for (let i = 0; i < PUFFS; i++) {
      const f = this.puffs[i];
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.r += dt * 0.05;
      // they stay around whoever looks
      const dx = f.x - focus.x;
      const dz = f.z - focus.z;
      if (dx > RANGE) f.x -= RANGE * 2;
      else if (dx < -RANGE) f.x += RANGE * 2;
      if (dz > RANGE) f.z -= RANGE * 2;
      else if (dz < -RANGE) f.z += RANGE * 2;
      // none pops in or out at the edge
      const edge = Math.max(Math.abs(f.x - focus.x), Math.abs(f.z - focus.z)) / RANGE;
      const k = f.s * Math.min(1, (1 - edge) * 4);
      this.p.set(f.x, 0.4, f.z);
      this.s.set(k, 1, k);
      mesh.setMatrixAt(i, this.m.compose(this.p, this.q.setFromAxisAngle(this.up, f.r), this.s));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private build(): THREE.InstancedMesh {
    const rnd = mulberry32(99);
    for (let i = 0; i < PUFFS; i++) this.puffs.push({ x: (rnd() - 0.5) * RANGE * 2, z: (rnd() - 0.5) * RANGE * 2, s: 4 + rnd() * 5, vx: 0.25 + rnd() * 0.5, vz: -0.15 + rnd() * 0.5, r: rnd() * 6 });
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: puffTexture(), color: 0xa8d8b8, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const mesh = new THREE.InstancedMesh(geo, mat, PUFFS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    return mesh;
  }
}
