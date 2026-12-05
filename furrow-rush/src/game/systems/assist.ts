// Field assists (order 320, presentation only): the last specks of a pass are easy to
// miss, and a trailed seeder cuts corners, so the strip it lays is not where the
// tractor drives. Two aids, both a single draw call:
//  * a bobbing gold beacon over the nearest unworked cell once a field is 85% done
//    (the cells themselves glow in the field shader; the magnet in fields.ts sweeps
//    stray cells within 3 m past 90%),
//  * the seeder's real path: dashed edges of the strip it will lay over the next few
//    metres, run through the same tractrix as the hitch.
import * as THREE from 'three';
import { ASSIST, TRACTOR } from '../config/vehicles';
import type { GameCtx } from '../ctx';
import type { Field } from '../field/Field';
import { OPS, type OpCtx } from '../field/ops';
import type { System } from '../registry';
import type { FieldPhase } from '../state';
import { stiffen, tractrix, type TrailerState } from '../vehicles/hitch';

/** Beacon shows above this progress of the op being worked. */
const BEACON_AT = 0.85;
/** No beacon when the nearest leftover is this close to the line centre (it is in reach). */
const BEACON_NEAR = 4;
/** Seeder path: dash spacing (m), number of steps, and dash size. */
const STEP = 0.7;
const STEPS = 14;
const DASH_W = 0.16;
const DASH_L = 0.42;

const PHASE_OF: Record<string, FieldPhase> = { cultivate: 'till', sow: 'seed', harvest: 'harvest' };

export function assistSystem(): System {
  let ctx: GameCtx;
  let beacon: THREE.Mesh;
  let beaconMat: THREE.MeshBasicMaterial;
  let dashes: THREE.InstancedMesh;
  let scanT = 0;
  let bx = 0;
  let bz = 0;
  let bOn = false;
  let bShow = 0;
  const probe: OpCtx = { room: 0, lock: null, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 };
  const ghost: TrailerState = { x: 0, z: 0, heading: 0 };
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);

  /** Nearest cell of `f` the op still accepts, from (x, z); false when none. */
  function nearestLeft(f: Field, op: string, room: number, x: number, z: number): boolean {
    const o = OPS.get(op);
    if (!o) return false;
    probe.room = room;
    let best = Infinity;
    for (let i = 0; i < f.n; i++) {
      if (!f.mask[i] || !o.accepts(f, i, probe)) continue;
      const cx = f.x0 + (i % f.w) + 0.5;
      const cz = f.z0 + Math.floor(i / f.w) + 0.5;
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < best) {
        best = d;
        bx = cx;
        bz = cz;
      }
    }
    return best < Infinity && best > BEACON_NEAR * BEACON_NEAR;
  }

  function scanBeacon(): void {
    bOn = false;
    const v = ctx.garage.active();
    const w = v.worker;
    const f = w.field;
    if (!f || !f.owned || !w.op || !f.contains(v.kin.x, v.kin.z, 6)) return;
    const ph = PHASE_OF[w.op];
    if (!ph || f.phase() !== ph) return;
    const p = f.progress(ph);
    if (p < BEACON_AT || p >= 1 || f.waveOp) return;
    bOn = nearestLeft(f, w.op, w.op === 'harvest' ? Math.max(1, w.room) : 1e9, (w.ax + w.bx) / 2, (w.az + w.bz) / 2);
  }

  /** Dashed strip edges where the trailed seeder will really run (current steering held). */
  function seederPath(): void {
    const t = ctx.garage.get('tractor');
    let n = 0;
    if (t && ctx.garage.activeId === 'tractor' && t.tool === 'seeder' && t.fieldId && t.kin.speed > 0.6) {
      const k = t.kin;
      const half = t.worker.width / 2;
      const tr = ctx.garage.trailer;
      ghost.x = tr.x;
      ghost.z = tr.z;
      ghost.heading = tr.heading;
      let x = k.x;
      let z = k.z;
      let h = k.heading;
      const turn = k.yawRate / Math.max(0.6, k.speed);
      const stepT = STEP / Math.max(0.6, k.speed);
      for (let s = 0; s < STEPS; s++) {
        h += turn * STEP;
        x += Math.sin(h) * STEP;
        z += Math.cos(h) * STEP;
        const hx = x - Math.sin(h) * TRACTOR.hitchBack;
        const hz = z - Math.cos(h) * TRACTOR.hitchBack;
        tractrix(ghost, hx, hz, TRACTOR.seederLen);
        stiffen(ghost, hx, hz, TRACTOR.seederLen, h, ASSIST.hitchStiff, stepT);
        const hs = Math.sin(ghost.heading);
        const hc = Math.cos(ghost.heading);
        const cx = ghost.x - hs * 0.4;
        const cz = ghost.z - hc * 0.4;
        // skip the dashes still under the seeder itself
        if (s < 3) continue;
        _q.setFromEuler(_e.set(0, ghost.heading, 0));
        for (let side = -1; side <= 1; side += 2) {
          _p.set(cx + hc * half * side, 0.09, cz - hs * half * side);
          _s.set(1, 1, 1 - (s / STEPS) * 0.5);
          _m.compose(_p, _q, _s);
          dashes.setMatrixAt(n++, _m);
        }
      }
    }
    dashes.count = n;
    if (n) dashes.instanceMatrix.needsUpdate = true;
  }

  return {
    id: 'assist',
    order: 320,
    init(c) {
      ctx = c;
      const cone = new THREE.ConeGeometry(0.45, 0.9, 4);
      cone.rotateX(Math.PI);
      cone.translate(0, 0.45, 0);
      beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.95, depthTest: false });
      beacon = new THREE.Mesh(cone, beaconMat);
      beacon.renderOrder = 6;
      beacon.visible = false;
      ctx.scene.add(beacon);
      const dash = new THREE.BoxGeometry(DASH_W, 0.03, DASH_L);
      dashes = new THREE.InstancedMesh(dash, new THREE.MeshBasicMaterial({ color: 0xfff6d8, transparent: true, opacity: 0.75, depthWrite: false }), STEPS * 2);
      dashes.count = 0;
      dashes.frustumCulled = false;
      dashes.renderOrder = 2;
      ctx.scene.add(dashes);
    },
    late(dt) {
      scanT -= dt;
      if (scanT <= 0) {
        scanT = 0.3;
        scanBeacon();
      }
      bShow += ((bOn ? 1 : 0) - bShow) * Math.min(1, dt * 6);
      beacon.visible = bShow > 0.03;
      if (beacon.visible) {
        const t = ctx.clock.time;
        beacon.position.set(bx, 0.6 + Math.abs(Math.sin(t * 5)) * 0.6, bz);
        beacon.rotation.y = t * 2.5;
        beacon.scale.setScalar(bShow);
        beaconMat.opacity = 0.95 * bShow;
      }
      seederPath();
    },
  };
}
