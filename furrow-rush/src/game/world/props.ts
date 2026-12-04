// Instanced trees (3 variants with wind sway) and fences, plus the static world
// batch and the World system that builds everything once.
import * as THREE from 'three';
import { PAL } from '../config/palette';
import type { GameCtx } from '../ctx';
import { MAT, GLOBAL } from '../render/materials';
import type { System } from '../registry';
import { mulberry32 } from '../util';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';
import { buildTrailer } from '../vehicles/meshes/trailer';
import { barnGeos, bladeGeo, bridgeGeos, pitGeos, windmillGeos, workshopGeos } from './buildings';
import { FIELDS, MAP, PLOTS, ROADS, WINDMILL, YARD, onRoad } from './layout';
import { buildCreek, buildTerrain, creekDist, roadGeos } from './terrain';

function treeRound(): THREE.BufferGeometry {
  return merge([
    cyl(0.18, 0.28, 1.6, 6, PAL.bark, 0, 0.8, 0),
    T(paint(new THREE.IcosahedronGeometry(1.3, 0), PAL.leaf, 0.12, 3), 0, 2.4, 0),
    T(paint(new THREE.IcosahedronGeometry(0.9, 0), PAL.leafLight, 0.12, 4), 0.5, 3.1, 0.2),
    T(paint(new THREE.IcosahedronGeometry(0.8, 0), PAL.leafDark, 0.12, 5), -0.6, 2.7, -0.3),
  ]);
}
function treePine(): THREE.BufferGeometry {
  return merge([
    cyl(0.15, 0.22, 1.2, 5, PAL.bark, 0, 0.6, 0),
    T(paint(new THREE.ConeGeometry(1.4, 1.8, 7), PAL.leafDark, 0.1, 6), 0, 1.8, 0),
    T(paint(new THREE.ConeGeometry(1.1, 1.6, 7), PAL.leafDark, 0.1, 7), 0, 2.7, 0),
    T(paint(new THREE.ConeGeometry(0.75, 1.4, 7), PAL.leaf, 0.1, 8), 0, 3.6, 0),
  ]);
}
function treePoplar(): THREE.BufferGeometry {
  return merge([cyl(0.14, 0.2, 1.4, 5, PAL.bark, 0, 0.7, 0), T(paint(new THREE.IcosahedronGeometry(1, 0), PAL.leafLight, 0.12, 9), 0, 3.0, 0, 0, 0, 0, [0.75, 2.1, 0.75])]);
}

function fenceGeo(): THREE.BufferGeometry {
  // one 3 m segment along +Z with a post at its start
  // plain boxes (36 tris): hundreds of these line the map border
  const box = (w: number, h: number, d: number, c: number, y: number, z: number) => T(paint(new THREE.BoxGeometry(w, h, d), c, 0), 0, y, z);
  return merge([box(0.16, 1.0, 0.16, PAL.woodDark, 0.5, 0), box(0.08, 0.14, 3.0, PAL.wood, 0.75, 1.5), box(0.08, 0.14, 3.0, PAL.wood, 0.4, 1.5)]);
}

function freeSpot(x: number, z: number): boolean {
  for (const f of FIELDS) if (x > f.x0 - 4 && x < f.x0 + f.w + 4 && z > f.z0 - 4 && z < f.z0 + f.h + 5) return false;
  if (x > YARD.x0 - 4 && x < YARD.x1 + 4 && z > YARD.z0 - 4 && z < YARD.z1 + 4) return false;
  for (const r of ROADS) {
    const dx = r.bx - r.ax;
    const dz = r.bz - r.az;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(r.ax + dx * t - x, r.az + dz * t - z) < r.w / 2 + 3) return false;
  }
  if (creekDist(x, z) < 6) return false;
  for (const p of Object.values(PLOTS)) if (Math.abs(x - p.x) < p.w / 2 + 3 && Math.abs(z - p.z) < p.d / 2 + 5) return false;
  if (Math.hypot(x - WINDMILL.x, z - WINDMILL.z) < 5) return false;
  return !onRoad(x, z);
}

export function worldSystem(): System {
  let ctx: GameCtx;
  let blades: THREE.Mesh;

  return {
    id: 'world',
    order: 10,
    init(c) {
      ctx = c;
      const scene = ctx.scene;
      const col = ctx.world.colliders;
      buildTerrain(scene);
      buildCreek(scene);
      const wm = windmillGeos(col);
      const statics = [...roadGeos(), ...barnGeos(col), ...pitGeos(col), ...workshopGeos(col), ...wm.geos, ...bridgeGeos()];
      // plots stay plain grass unless ?dev
      if (ctx.flags.dev) {
        for (const [name, p] of Object.entries(PLOTS)) {
          statics.push(pbox(p.w, 0.04, p.d, 0xb8e08a, p.x, 0.02, p.z, 0, 0.02));
          statics.push(pbox(0.12, 1.4, 0.12, PAL.woodDark, p.x - p.w / 2, 0.7, p.z - p.d / 2));
          statics.push(pbox(1.4, 0.6, 0.08, PAL.trim, p.x - p.w / 2, 1.4, p.z - p.d / 2 - 0.05));
          void name;
        }
      }
      // a parked tipper trailer (towed by the M2 hauler) adds life to the yard
      const tr = buildTrailer();
      tr.root.position.set(26, 0, 58);
      tr.root.rotation.y = -Math.PI / 2;
      tr.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      scene.add(tr.root);
      col.addBox(26, 58, 2.6, 1.3);
      const batch = new THREE.Mesh(merge(statics), MAT.occl);
      batch.castShadow = true;
      batch.receiveShadow = true;
      batch.matrixAutoUpdate = false;
      scene.add(batch);
      // blades dissolve with the tower when they come between the camera and a vehicle
      blades = new THREE.Mesh(bladeGeo(), MAT.occl);
      blades.position.copy(wm.hub);
      blades.rotation.y = Math.PI / 4;
      blades.castShadow = true;
      scene.add(blades);

      // trees
      const rnd = mulberry32(77);
      const kinds = [treeRound(), treePine(), treePoplar()];
      const spots: Array<[number, number, number, number]> = [];
      let tries = 0;
      while (spots.length < 230 && tries++ < 6000) {
        const x = (rnd() * 2 - 1) * (MAP.half + 18);
        const z = (rnd() * 2 - 1) * (MAP.half + 18);
        if (!freeSpot(x, z)) continue;
        let ok = true;
        for (const s of spots) if ((s[0] - x) ** 2 + (s[1] - z) ** 2 < 9) ok = false;
        if (!ok) continue;
        spots.push([x, z, (rnd() * 3) | 0, 0.8 + rnd() * 0.5]);
      }
      // a few close to the yard so the start screen has framing
      for (const [x, z] of [[-24, 34], [-23, 62], [36, 34], [35, 62], [-30, -4], [34, 4], [-4, 66], [20, 68]] as const) if (freeSpot(x, z)) spots.push([x, z, 0, 1.1]);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      kinds.forEach((g, k) => {
        const mine = spots.filter((t) => t[2] === k);
        const im = new THREE.InstancedMesh(g, MAT.tree, Math.max(1, mine.length));
        im.count = mine.length;
        mine.forEach((t, i) => {
          m.compose(p.set(t[0], 0, t[1]), q.setFromEuler(e.set(0, rnd() * 6.28, 0)), s.setScalar(t[3]));
          im.setMatrixAt(i, m);
          if (Math.abs(t[0]) < MAP.half && Math.abs(t[1]) < MAP.half) col.addCircle(t[0], t[1], 0.6 * t[3]);
        });
        im.castShadow = true;
        im.computeBoundingSphere();
        scene.add(im);
      });

      // fences: map border + yard sides
      const segs: Array<[number, number, number]> = [];
      const H = MAP.half;
      for (let t = -H; t < H; t += 3) {
        segs.push([t, -H, Math.PI / 2], [t, H, Math.PI / 2], [-H, t, 0], [H, t, 0]);
      }
      for (let zz = YARD.z0 + 3; zz < YARD.z1; zz += 3) segs.push([YARD.x0 - 1, zz, 0]);
      for (let xx = YARD.x0 - 1; xx < YARD.x1; xx += 3) if (xx < -4 || xx > 4) segs.push([xx, YARD.z1 + 1, Math.PI / 2]);
      const fm = new THREE.InstancedMesh(fenceGeo(), MAT.std, segs.length);
      segs.forEach(([x, z, r], i) => {
        m.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, r, 0)), s.set(1, 1, 1));
        fm.setMatrixAt(i, m);
      });
      fm.computeBoundingSphere();
      scene.add(fm);
      col.addWall(-H, -H, H, -H);
      col.addWall(-H, H, H, H);
      col.addWall(-H, -H, -H, H);
      col.addWall(H, -H, H, H);
      col.addWall(YARD.x0 - 1, YARD.z0 + 3, YARD.x0 - 1, YARD.z1);
      col.build();
    },
    update(dt) {
      blades.rotation.z += dt * 0.8;
      GLOBAL.uTime.value = ctx.clock.time;
    },
  };
}
