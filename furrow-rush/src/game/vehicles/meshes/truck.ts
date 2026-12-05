// Lavender toy hauler truck (our own design: long rounded nose, tall cab, twin
// chrome stacks). Origin = middle of the rear tandem on the ground, facing +Z.
// It tows the M1 tipper trailer (meshes/trailer.ts) on a drawbar hitch.
import * as THREE from 'three';
import { HAUL_PAL as H } from '../../config/haul';
import { PAL } from '../../config/palette';
import { TRUCK } from '../../config/haul';
import { MAT } from '../../render/materials';
import { cyl, merge, pbox } from './parts';

export interface TruckRig {
  root: THREE.Group;
  /** Sprung body (pitch/roll/bounce). */
  body: THREE.Group;
  /** Max-tipper pinstripe. */
  stripe: THREE.Mesh;
  /** Amber roof beacon (glows while tipping). */
  beacon: THREE.Mesh;
  beaconMat: THREE.MeshLambertMaterial;
  /** Exhaust stack tips in body space. */
  tips: [THREE.Vector3, THREE.Vector3];
}

export function buildTruck(): TruckRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const t = H.truck;
  const td = H.truckDark;
  const fa = TRUCK.frontAxle;
  const g = merge([
    // chassis rails + front bumper + hitch
    pbox(1.15, 0.3, 6.6, PAL.charcoal, 0, 0.78, 1.45),
    pbox(2.35, 0.38, 0.32, H.grille, 0, 0.72, fa + 1.3),
    pbox(0.32, 0.22, 0.55, PAL.charcoal, 0, 0.72, -1.75),
    // long rounded nose with a cream grille frame and round-ish lamps
    pbox(1.95, 0.95, 1.6, t, 0, 1.5, fa + 0.42, 0, 0.22),
    pbox(1.62, 0.84, 0.1, PAL.trim, 0, 1.42, fa + 1.24),
    pbox(1.36, 0.66, 0.1, H.grille, 0, 1.42, fa + 1.27),
    pbox(1.3, 0.07, 0.12, PAL.chrome, 0, 1.6, fa + 1.3),
    pbox(1.3, 0.07, 0.12, PAL.chrome, 0, 1.42, fa + 1.3),
    pbox(1.3, 0.07, 0.12, PAL.chrome, 0, 1.24, fa + 1.3),
    pbox(0.34, 0.26, 0.1, 0xfff6c8, -0.84, 1.2, fa + 1.27, 0, 0.08),
    pbox(0.34, 0.26, 0.1, 0xfff6c8, 0.84, 1.2, fa + 1.27, 0, 0.08),
    // front fenders over the steer wheels
    pbox(0.52, 0.22, 1.5, td, -1.04, 1.32, fa, 0, 0.08),
    pbox(0.52, 0.22, 1.5, td, 1.04, 1.32, fa, 0, 0.08),
    // tall cab: lavender shell, glass all round, cream roof with a sun visor
    pbox(2.25, 1.35, 1.75, t, 0, 1.95, 2.35, 0, 0.16),
    pbox(2.1, 0.75, 1.5, PAL.glass, 0, 2.95, 2.35, 0, 0.08),
    pbox(0.1, 0.8, 0.1, t, -1.02, 2.95, 3.08),
    pbox(0.1, 0.8, 0.1, t, 1.02, 2.95, 3.08),
    pbox(0.1, 0.8, 0.1, t, -1.02, 2.95, 1.62),
    pbox(0.1, 0.8, 0.1, t, 1.02, 2.95, 1.62),
    pbox(2.35, 0.2, 1.85, PAL.cab, 0, 3.42, 2.35, 0, 0.08),
    pbox(2.0, 0.08, 0.35, PAL.cab, 0, 3.32, 3.3),
    // a light lavender band along the doors + door handles + steps
    pbox(2.3, 0.18, 1.6, H.truckLight, 0, 1.55, 2.35, 0, 0.04),
    pbox(0.04, 0.06, 0.24, PAL.chrome, -1.15, 2.2, 2.7),
    pbox(0.04, 0.06, 0.24, PAL.chrome, 1.15, 2.2, 2.7),
    pbox(0.4, 0.08, 0.5, PAL.metal, -1.25, 0.95, 2.4),
    pbox(0.4, 0.08, 0.5, PAL.metal, 1.25, 0.95, 2.4),
    // mirrors on arms
    pbox(0.32, 0.06, 0.06, PAL.charcoal, -1.28, 2.7, 3.0),
    pbox(0.32, 0.06, 0.06, PAL.charcoal, 1.28, 2.7, 3.0),
    pbox(0.1, 0.42, 0.22, PAL.charcoal, -1.46, 2.65, 3.0),
    pbox(0.1, 0.42, 0.22, PAL.charcoal, 1.46, 2.65, 3.0),
    // twin air horns on the roof
    cyl(0.07, 0.11, 0.55, 6, PAL.chrome, -0.35, 3.6, 2.7, Math.PI / 2, 0, 0),
    cyl(0.07, 0.11, 0.45, 6, PAL.chrome, 0.35, 3.6, 2.7, Math.PI / 2, 0, 0),
    // twin chrome stacks behind the cab
    cyl(0.12, 0.13, 2.6, 8, PAL.chrome, -1.0, 2.5, 1.32),
    cyl(0.12, 0.13, 2.6, 8, PAL.chrome, 1.0, 2.5, 1.32),
    cyl(0.15, 0.12, 0.2, 8, PAL.charcoal, -1.0, 3.82, 1.32),
    cyl(0.15, 0.12, 0.2, 8, PAL.charcoal, 1.0, 3.82, 1.32),
    // fuel tanks on both sides
    cyl(0.33, 0.33, 1.1, 10, PAL.chrome, -1.12, 0.95, 0.95, Math.PI / 2, 0, 0),
    cyl(0.33, 0.33, 1.1, 10, PAL.chrome, 1.12, 0.95, 0.95, Math.PI / 2, 0, 0),
    // rear deck over the tandem with a toolbox and a headboard
    pbox(2.15, 0.16, 2.6, td, 0, 1.16, -0.25),
    pbox(2.1, 0.75, 0.14, td, 0, 1.6, 1.0),
    pbox(0.9, 0.42, 0.55, H.truckLight, 0.55, 1.45, 0.45),
    pbox(0.5, 0.5, 0.5, PAL.charcoal, -0.6, 1.5, -0.3),
    // rear fenders + mud flaps + tail lights
    pbox(2.4, 0.1, 2.2, PAL.charcoal, 0, 1.34, -0.25),
    pbox(0.5, 0.62, 0.06, PAL.charcoal, -0.95, 0.62, -1.4),
    pbox(0.5, 0.62, 0.06, PAL.charcoal, 0.95, 0.62, -1.4),
    pbox(0.22, 0.14, 0.08, 0xff5a5a, -0.95, 1.12, -1.4),
    pbox(0.22, 0.14, 0.08, 0xff5a5a, 0.95, 1.12, -1.4),
  ]);
  const mesh = new THREE.Mesh(g, MAT.std);
  mesh.castShadow = true;
  body.add(mesh);
  const stripe = new THREE.Mesh(
    merge([
      pbox(0.04, 0.08, 1.55, PAL.pinstripe, -0.99, 1.75, fa + 0.42, 0, 0.01),
      pbox(0.04, 0.08, 1.55, PAL.pinstripe, 0.99, 1.75, fa + 0.42, 0, 0.01),
      pbox(0.04, 0.06, 1.65, PAL.pinstripe, -1.14, 1.72, 2.35, 0, 0.01),
      pbox(0.04, 0.06, 1.65, PAL.pinstripe, 1.14, 1.72, 2.35, 0, 0.01),
    ]),
    MAT.std,
  );
  stripe.visible = false;
  body.add(stripe);
  const beaconMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0xffa020, emissiveIntensity: 0 });
  const beacon = new THREE.Mesh(merge([pbox(0.26, 0.2, 0.26, 0xffb43a, 0, 0, 0, 0, 0.05)]), beaconMat);
  beacon.position.set(0, 3.62, 1.85);
  body.add(beacon);
  return { root, body, stripe, beacon, beaconMat, tips: [new THREE.Vector3(-1.0, 3.95, 1.32), new THREE.Vector3(1.0, 3.95, 1.32)] };
}

/** Extension boards on top of the tipper walls, one row per Tipper level (bed space). */
export function trailerExtGeo(level: number): THREE.BufferGeometry | null {
  if (level <= 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  for (let r = 0; r < level; r++) {
    const y = 1.16 + r * 0.24;
    const c = r % 2 ? PAL.trim : H.truckLight;
    parts.push(pbox(0.1, 0.22, 4.4, c, -1.1, y, 2.0, 0, 0.03));
    parts.push(pbox(0.1, 0.22, 4.4, c, 1.1, y, 2.0, 0, 0.03));
    parts.push(pbox(2.2, 0.22, 0.1, c, 0, y, 4.15, 0, 0.03));
    parts.push(pbox(2.2, 0.22, 0.1, c, 0, y, -0.15, 0, 0.03));
  }
  // corner posts tie the boards together
  const top = 1.06 + level * 0.24;
  for (const sx of [-1.1, 1.1]) for (const sz of [-0.15, 4.15]) parts.push(pbox(0.16, top - 0.9, 0.16, H.truckDark, sx, 0.9 + (top - 0.9) / 2, sz, 0, 0.03));
  return merge(parts);
}

/** Height multiplier of the load heap for a Tipper level (the heap fills the boards too). */
export const loadScaleMax = (level: number) => 1 + level * 0.3;
