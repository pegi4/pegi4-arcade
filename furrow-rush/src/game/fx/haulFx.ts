// Haul juice helpers: a "new!" light beam over a pad worth visiting, the dashed
// unload-zone ring around the trailer, and a tiny damped spring.
import * as THREE from 'three';
import { HAUL_PAL } from '../config/haul';

/** Tall soft gold beam + ground ring that marks a freshly unlocked pad. */
export class Beacon {
  readonly group = new THREE.Group();
  private beam: THREE.Mesh;
  private ring: THREE.Mesh;
  private beamMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private a = 0;

  constructor(scene: THREE.Scene) {
    this.beamMat = new THREE.MeshBasicMaterial({ color: HAUL_PAL.beacon, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const g = new THREE.CylinderGeometry(1.1, 1.5, 14, 12, 1, true);
    g.translate(0, 7, 0);
    // fade toward the top: darker vertex colours read as more transparent with additive blending
    const pos = g.getAttribute('position');
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = 1 - pos.getY(i) / 14;
      cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = k * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.beamMat.vertexColors = true;
    this.beam = new THREE.Mesh(g, this.beamMat);
    this.ringMat = new THREE.MeshBasicMaterial({ color: HAUL_PAL.beacon, transparent: true, opacity: 0, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 3.3, 32), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.12;
    this.group.add(this.beam, this.ring);
    this.group.visible = false;
    this.beam.renderOrder = 3;
    scene.add(this.group);
  }

  /** Fade toward `on` at (x, z); the beam breathes and the ring ripples out. */
  update(dt: number, on: boolean, x: number, z: number, time: number): void {
    this.a += ((on ? 1 : 0) - this.a) * Math.min(1, dt * 3);
    this.group.visible = this.a > 0.01;
    if (!this.group.visible) return;
    this.group.position.set(x, 0, z);
    this.beamMat.opacity = this.a * (0.45 + 0.15 * Math.sin(time * 3));
    const r = (time * 0.7) % 1;
    this.ring.scale.setScalar(0.6 + r * 0.9);
    this.ringMat.opacity = this.a * (1 - r) * 0.9;
  }
}

/** Dashed ground ring (unit radius) for the trailer's unload zone. */
export function zoneRingGeo(dashes = 18): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const step = (Math.PI * 2) / dashes;
  for (let i = 0; i < dashes; i++) {
    const g = new THREE.RingGeometry(0.92, 1, 2, 1, i * step, step * 0.6);
    g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  let n = 0;
  for (const p of parts) n += p.getAttribute('position').count;
  const pos = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    const a = p.getAttribute('position').array as Float32Array;
    pos.set(a, o);
    o += a.length;
    p.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.rotateX(-Math.PI / 2);
  return out;
}

/** Critically-ish damped spring for meshes (load heaps, bins popping up). */
export class Spring {
  x = 0;
  v = 0;
  step(target: number, k: number, c: number, dt: number): number {
    const a = (target - this.x) * k - this.v * c;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}
