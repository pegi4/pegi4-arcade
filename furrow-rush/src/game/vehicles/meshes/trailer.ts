// Tipper trailer (M1 builds the mesh; the M2 Haul module tows it). Origin = axle
// centre, facing +Z, drawbar reaching `len` forward.
import * as THREE from 'three';
import { PAL } from '../../config/palette';
import { MAT } from '../../render/materials';
import { merge, pbox } from './parts';

export interface TrailerRig {
  root: THREE.Group;
  bed: THREE.Group;
  load: THREE.Mesh;
}

export function buildTrailer(len = 3.2, color: number = PAL.trailer): TrailerRig {
  const root = new THREE.Group();
  const chassis = new THREE.Mesh(merge([pbox(1.6, 0.25, 4.2, PAL.metalDark, 0, 0.75, 0), pbox(0.14, 0.14, len - 1.4, PAL.metalDark, 0, 0.7, 2.1 + (len - 1.4) / 2 - 0.4), pbox(0.25, 0.16, 0.3, PAL.charcoal, 0, 0.65, len)]), MAT.std);
  chassis.castShadow = true;
  root.add(chassis);
  const bed = new THREE.Group();
  bed.position.set(0, 0.9, -2.0);
  root.add(bed);
  const walls = new THREE.Mesh(
    merge([
      pbox(2.2, 0.12, 4.4, color, 0, 0.06, 2.0),
      pbox(0.1, 1.0, 4.4, color, -1.1, 0.55, 2.0),
      pbox(0.1, 1.0, 4.4, color, 1.1, 0.55, 2.0),
      pbox(2.2, 1.0, 0.1, color, 0, 0.55, 4.15),
      pbox(2.2, 1.0, 0.1, color, 0, 0.55, -0.15),
      pbox(2.3, 0.08, 4.5, PAL.trim, 0, 1.06, 2.0, 0, 0.02),
    ]),
    MAT.std,
  );
  walls.castShadow = true;
  bed.add(walls);
  const load = new THREE.Mesh(merge([pbox(2.0, 0.8, 4.1, PAL.bead, 0, 0.4, 2.0, 0, 0.3)]), MAT.std);
  load.scale.y = 0.01;
  bed.add(load);
  return { root, bed, load };
}
