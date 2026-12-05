// Garage system (order 200): owned vehicles, Back Stack-style steering (the
// machine goes where the thumb points; nothing ever takes the wheel), sliding
// collisions, tool racks with auto-hitch, implement lowering at any angle, the
// vehicle dock and the crop strip.
import * as THREE from 'three';
import { CROPS, cropValue } from '../config/crops';
import { PAL } from '../config/palette';
import { ASSIST, COLLIDE, COMBINE, TRACTOR, WIDTHS, engineMult, type MoveParams } from '../config/vehicles';
import { newWorker, type GameCtx, type VehicleRec } from '../ctx';
import { TOOL_OP } from '../field/ops';
import type { Field } from '../field/Field';
import type { System } from '../registry';
import { clampNum, isObj, oneOf } from '../save/sanitize';
import { STAGE, type FieldId, type ToolId, type VehicleId } from '../state';
import type { CropCard, DockChip } from '../ui/hudStore';
import { clamp, damp, fmt } from '../util';
import { MAT } from '../render/materials';
import { merge, pbox } from './meshes/parts';
import { alignTrailer, tractrix, type TrailerState } from './hitch';
import { kinParams, newKin, stepKin, type KinParams } from './kinematics';
import { CombineView, TractorView } from './Vehicle';
import { Wheels } from './wheels';
import { FIELDS, MAP, SPAWN } from '../world/layout';
import type { Hit } from '../world/colliders';

interface VehSave {
  x: number;
  z: number;
  heading: number;
  tool: ToolId | null;
}
interface GarageSlice {
  active: VehicleId;
  vehicles: Record<string, VehSave>;
}

interface Ctl {
  rec: VehicleRec;
  move: MoveParams;
  params: KinParams;
  lift: number;
  wasDown: boolean;
  /** Turn-dust cooldown. */
  dustT: number;
  /** Touching a static collider last frame (thonk only on the first contact). */
  touching: boolean;
  /** Seconds pinned between props with the stick held, and the squeeze-past time left. */
  wedgeT: number;
  slipT: number;
  /** As the parked machine: seconds the driver has been stuck shoving it, and whether it now lets the driver through. */
  jamT: number;
  ghost: boolean;
  wheelPrev: Float32Array;
  hasWheelPrev: boolean;
  puffT: number;
  lastThrottle: number;
}

const TOOL_NAMES: Record<string, string> = { cultivator: 'Cultivator', seeder: 'Seeder' };

export function garageSystem(): System<GarageSlice> {
  let ctx: GameCtx;
  let st: GarageSlice;
  let wheels: Wheels;
  let tv: TractorView;
  let cv: CombineView;
  const ctls: Ctl[] = [];
  /** Shared with M2 implements through ctx.garage.trailer (set in init). */
  let trailer: TrailerState = { x: 0, z: 0, heading: 0 };
  const hit: Hit = { x: 0, z: 0, nx: 0, nz: 0, depth: 0 };
  const tmp = new THREE.Vector3();
  let swapT = -1;
  let swapFrom: ToolId | null = null;
  let swapTo: ToolId | null = null;
  let swapRack = { x: 0, z: 0 };
  let swapDelay = 0;
  let hudT = 0;
  let thonkT = 0;
  let headerW = 4;
  let toolbarW = 4;
  const tractor = () => ctls[0];
  const combine = () => ctls[1];

  function makeCtl(rec: VehicleRec, move: MoveParams): Ctl {
    return { rec, move, params: kinParams(move, move.roadSpeed), lift: 1, wasDown: false, jamT: 0, ghost: false, wheelPrev: new Float32Array(8), hasWheelPrev: false, puffT: 0, lastThrottle: 0, dustT: 0, touching: false, wedgeT: 0, slipT: 0 };
  }

  function buildRacks(): void {
    const parts: THREE.BufferGeometry[] = [];
    for (const f of FIELDS) {
      const r = f.rack;
      const c = Math.cos(r.rot);
      const s = Math.sin(r.rot);
      const at = (lx: number, lz: number) => ({ x: r.x + lx * c + lz * s, z: r.z - lx * s + lz * c });
      for (const lx of [-1.4, 1.4]) {
        const p = at(lx, 0);
        parts.push(pbox(0.16, 1.2, 0.16, PAL.woodDark, p.x, 0.6, p.z, r.rot));
      }
      const p0 = at(0, 0);
      parts.push(pbox(3.1, 0.14, 0.18, PAL.wood, p0.x, 1.1, p0.z, r.rot));
      parts.push(pbox(3.1, 0.1, 0.14, PAL.wood, p0.x, 0.5, p0.z, r.rot));
      const sg = at(1.9, 0.2);
      parts.push(pbox(0.1, 1.3, 0.1, PAL.woodDark, sg.x, 0.65, sg.z, r.rot));
      parts.push(pbox(0.7, 0.45, 0.06, PAL.trim, sg.x, 1.35, sg.z, r.rot));
      parts.push(pbox(0.5, 0.2, 0.07, PAL.implement, sg.x, 1.38, sg.z, r.rot));
      ctx.world.colliders.addCircle(p0.x, p0.z, 0.9);
    }
    const m = new THREE.Mesh(merge(parts), MAT.occl);
    m.castShadow = true;
    m.matrixAutoUpdate = false;
    ctx.scene.add(m);
  }

  function fieldUnder(x: number, z: number): Field | null {
    for (const f of ctx.fields.list) if (f.owned && f.cellAt(x, z) >= 0) return f;
    return null;
  }

  /** Drawbar of a trailed tool (seeder or M2 implement), 0 when mounted or none. */
  function drawbarOf(tool: ToolId | null): number {
    if (tool === 'seeder') return TRACTOR.seederLen;
    return ctx.garage.implement(tool)?.drawbar ?? 0;
  }

  function neededTool(f: Field): ToolId | null {
    const ph = f.phase();
    // sowing always wins (a weedy part-sown field still gets its seeder first)
    if (ph === 'seed') return 'seeder';
    // M2 implements: the hitched one keeps working while it is still wanted, then
    // any that claims the field (the baler on straw before the cultivator, the sprayer...)
    const list = ctx.garage.implements;
    const cur = ctx.garage.implement(tractor().rec.tool);
    if (cur && cur.wants(f)) return cur.id;
    for (let i = 0; i < list.length; i++) if (list[i].wants(f)) return list[i].id;
    return ph === 'till' ? 'cultivator' : null;
  }

  function startSwap(to: ToolId, f: Field): void {
    const c = tractor();
    swapFrom = c.rec.tool;
    swapTo = to;
    swapT = 0;
    swapRack = f.layout.rack;
    c.rec.tool = null;
    tv.showTool(null);
    tv.flyer.visible = true;
  }

  function finishSwap(): void {
    const c = tractor();
    c.rec.tool = swapTo;
    swapT = -1;
    tv.flyer.visible = false;
    tv.showTool(swapTo);
    const bar = drawbarOf(swapTo);
    if (bar > 0) {
      const k = c.rec.kin;
      alignTrailer(trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, k.heading, bar);
    }
    ctx.sfx.clang();
    ctx.fx.juice.shake(0.12);
    const k = c.rec.kin;
    ctx.fx.particles.emit('dust', k.x - Math.sin(k.heading) * 2, 0.4, k.z - Math.cos(k.heading) * 2, 6);
    ctx.fx.overlay.text(k.x, 2.6, k.z, TOOL_NAMES[swapTo ?? ''] ?? ctx.garage.implement(swapTo)?.name ?? '', 'info');
    ctx.bus.emit('toolSwapped', { vehicle: 'tractor', tool: swapTo });
  }

  function updateSwap(dt: number): void {
    if (swapT < 0) return;
    swapT += dt;
    const k = tractor().rec.kin;
    const t = Math.min(1, swapT / ASSIST.swapSecs);
    // phase 1 (first half): the old tool hops back to the rack; phase 2: the new one flies in
    const flying = t < 0.5 && swapFrom ? swapFrom : swapTo;
    const u = t < 0.5 && swapFrom ? t * 2 : swapFrom ? (t - 0.5) * 2 : t;
    const hx = k.x - Math.sin(k.heading) * 2.2;
    const hz = k.z - Math.cos(k.heading) * 2.2;
    const fromX = t < 0.5 && swapFrom ? hx : swapRack.x;
    const fromZ = t < 0.5 && swapFrom ? hz : swapRack.z;
    const toX = t < 0.5 && swapFrom ? swapRack.x : hx;
    const toZ = t < 0.5 && swapFrom ? swapRack.z : hz;
    const fl = tv.flyer;
    if (fl.userData.tool !== flying) {
      fl.userData.tool = flying;
      fl.geometry = flying === 'seeder' ? tv.seederBody.geometry : (ctx.garage.implement(flying)?.flyer ?? tv.cultivator.geometry);
    }
    fl.position.set(fromX + (toX - fromX) * u, Math.sin(u * Math.PI) * 4 + 0.2, fromZ + (toZ - fromZ) * u);
    fl.rotation.set(Math.sin(u * Math.PI) * 0.4, k.heading + (1 - u) * 1.2, 0);
    fl.scale.setScalar(t < 0.5 && swapFrom ? 1 - u * 0.4 : 0.6 + u * 0.4);
    if (t >= 1) finishSwap();
  }

  /** Rack logic: on an owned field, hitch what its next step needs. */
  function rackLogic(dt: number): void {
    const c = tractor();
    if (swapT >= 0) return;
    if (swapDelay > 0) {
      swapDelay -= dt;
      return;
    }
    const k = c.rec.kin;
    // the last row usually ends just outside the field: the field just worked still counts
    const wf = c.rec.worker.field;
    const f = fieldUnder(k.x, k.z) ?? (wf && wf.owned && wf.contains(k.x, k.z, ASSIST.rackReach) ? wf : null);
    if (!f) return;
    const need = neededTool(f);
    const cur = ctx.garage.implement(c.rec.tool);
    if (cur?.canDetach && !cur.canDetach()) return;
    if (need && need !== c.rec.tool && !c.rec.worker.down) startSwap(need, f);
  }

  /** Working line for a vehicle; returns false when it has no implement. */
  function workLine(c: Ctl): boolean {
    const w = c.rec.worker;
    const k = c.rec.kin;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    if (c.rec.id === 'combine') {
      w.width = headerW;
      w.op = 'harvest';
      const cx = k.x + sn * COMBINE.headerFwd;
      const cz = k.z + cs * COMBINE.headerFwd;
      const hw = headerW / 2;
      w.ax = cx - cs * hw;
      w.az = cz + sn * hw;
      w.bx = cx + cs * hw;
      w.bz = cz - sn * hw;
      return true;
    }
    const tool = c.rec.tool;
    const ext = ctx.garage.implement(tool);
    w.width = ext?.width || toolbarW;
    w.op = ext ? ext.op : tool ? TOOL_OP[tool] ?? null : null;
    if (!tool || (ext && !ext.op)) return false;
    let cx: number;
    let cz: number;
    let hs = sn;
    let hc = cs;
    if (ext) {
      if (ext.drawbar > 0) {
        hs = Math.sin(trailer.heading);
        hc = Math.cos(trailer.heading);
        cx = trailer.x - hs * ext.workBack;
        cz = trailer.z - hc * ext.workBack;
      } else {
        cx = k.x - sn * ext.workBack;
        cz = k.z - cs * ext.workBack;
      }
    } else if (tool === 'seeder') {
      hs = Math.sin(trailer.heading);
      hc = Math.cos(trailer.heading);
      cx = trailer.x - hs * 0.4;
      cz = trailer.z - hc * 0.4;
    } else {
      cx = k.x - sn * TRACTOR.cultivatorBack;
      cz = k.z - cs * TRACTOR.cultivatorBack;
    }
    const hw = w.width / 2;
    w.ax = cx - hc * hw;
    w.az = cz + hs * hw;
    w.bx = cx + hc * hw;
    w.bz = cz - hs * hw;
    return true;
  }

  /**
   * Back Stack driving: the heading chases the stick direction, the speed eases to
   * top speed x |stick|. No row magnet, no scripted turns, no lockouts.
   */
  function steer(c: Ctl, dt: number): void {
    const k = c.rec.kin;
    const inp = ctx.input;
    const eng = engineMult(ctx.shop.level('engine'));
    const w = c.rec.worker;
    c.params.topSpeed = (w.down ? c.move.workSpeed : c.move.roadSpeed) * eng * ctx.garage.speedMult(c.rec);
    stepKin(k, c.params, inp.heading, inp.throttle, dt);
  }

  /**
   * Static colliders: push the body out along the normal and keep the speed, so the
   * machine slides along walls and round corners (Back Stack's moveAgent) instead of
   * stopping dead. Only a hard, head-on hit takes some speed off (with a thonk).
   */
  function collide(c: Ctl, dt: number, px: number, pz: number): void {
    const k = c.rec.kin;
    const offs = c.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const r = c.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    const was = c.touching;
    c.touching = false;
    const slip = c.slipT > 0;
    for (const o of offs) {
      const cx = k.x + sn * o;
      const cz = k.z + cs * o;
      if (!ctx.world.colliders.resolve(cx, cz, r, hit, slip)) continue;
      c.touching = true;
      k.x += hit.x - cx;
      k.z += hit.z - cz;
      const vn = -(sn * hit.nx + cs * hit.nz) * k.speed;
      if (!was && vn > COLLIDE.hardHit && thonkT <= 0) {
        thonkT = 0.4;
        k.speed *= COLLIDE.hitKeep;
        ctx.sfx.thonk();
        ctx.fx.juice.shake(COLLIDE.trauma);
        ctx.fx.particles.emit('dust', cx + hit.nx * -r, 0.5, cz + hit.nz * -r, 5);
      }
    }
    // wedged between thin props (posts, trees) with the stick held: squeeze past them
    const moved = Math.hypot(k.x - px, k.z - pz);
    const wedged = c.touching && ctx.input.throttle > 0.3 && moved < k.speed * dt * 0.15;
    c.wedgeT = wedged ? c.wedgeT + dt : 0;
    c.slipT = Math.max(0, c.slipT - dt);
    if (c.wedgeT > COLLIDE.wedgeSecs) {
      c.wedgeT = 0;
      c.slipT = COLLIDE.slipSecs;
    }
    const lim = MAP.half - 2;
    k.x = clamp(k.x, -lim, lim);
    k.z = clamp(k.z, -lim, lim);
  }

  /**
   * The driven machine bumps a parked one: the parked one is nudged aside, the rest
   * pushes the driver round it (it slides past, never jams).
   */
  function bumpParked(a: Ctl, b: Ctl, dt: number): void {
    const ka = a.rec.kin;
    const kb = b.rec.kin;
    // cheap reject: bodies are under ~6 m long
    if ((ka.x - kb.x) ** 2 + (ka.z - kb.z) ** 2 > 100) {
      b.jamT = 0;
      b.ghost = false;
      return;
    }
    // pinned against a wall or rack: after a moment the driver slips past instead of jamming
    if (b.ghost) {
      if (!bodiesOverlap(a, b)) b.ghost = false;
      return;
    }
    const offA = a.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const offB = b.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const ra = a.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR;
    const rb = b.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR;
    const sa = Math.sin(ka.heading);
    const ca = Math.cos(ka.heading);
    const sb = Math.sin(kb.heading);
    const cb = Math.cos(kb.heading);
    const share = COLLIDE.shove;
    let hitSpeed = 0;
    /** Overlap left after the shove: the parked machine is pinned (by a wall, a rack). */
    let pinned = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const oa of offA) {
        for (const ob of offB) {
          const ax = ka.x + sa * oa;
          const az = ka.z + ca * oa;
          const dx = kb.x + sb * ob - ax;
          const dz = kb.z + cb * ob - az;
          const d = Math.hypot(dx, dz);
          const min = ra + rb;
          if (d >= min || d < 1e-4) continue;
          const nx = dx / d;
          const nz = dz / d;
          const push = min - d;
          if (pass === 1 && push > 0.02) pinned = true;
          // first pass shoves the parked machine aside (biased sideways off the driver's
          // path, so it is nudged out of the way instead of bulldozed ahead); what it
          // cannot take (walls) stops the driver
          const sb2 = pass === 0 ? share : 0;
          const lat = (kb.x - ka.x) * ca - (kb.z - ka.z) * sa >= 0 ? 1 : -1;
          let px = nx + ca * lat * 0.8;
          let pz = nz - sa * lat * 0.8;
          const pl = Math.hypot(px, pz) || 1;
          px /= pl;
          pz /= pl;
          kb.x += px * push * sb2;
          kb.z += pz * push * sb2;
          ka.x -= nx * push * (1 - sb2);
          ka.z -= nz * push * (1 - sb2);
          const vn = (sa * nx + ca * nz) * ka.speed;
          if (vn > hitSpeed) hitSpeed = vn;
        }
      }
      if (pass === 0) collide(b, 0, kb.x, kb.z);
    }
    b.jamT = pinned && ctx.input.throttle > 0.3 ? b.jamT + dt : Math.max(0, b.jamT - dt);
    if (b.jamT > ASSIST.jamSecs) {
      b.ghost = true;
      b.jamT = 0;
    }
    if (hitSpeed > 0) {
      if (hitSpeed > COLLIDE.hardHit && thonkT <= 0) {
        thonkT = 0.4;
        ctx.sfx.thonk();
        ctx.fx.juice.shake(COLLIDE.trauma);
        ctx.fx.particles.emit('dust', (ka.x + kb.x) / 2, 0.5, (ka.z + kb.z) / 2, 5);
      }
    }
  }

  function bodiesOverlap(a: Ctl, b: Ctl): boolean {
    const ka = a.rec.kin;
    const kb = b.rec.kin;
    const offA = a.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const offB = b.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const min = (a.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR) + (b.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR);
    for (const oa of offA) {
      for (const ob of offB) {
        const dx = kb.x + Math.sin(kb.heading) * ob - ka.x - Math.sin(ka.heading) * oa;
        const dz = kb.z + Math.cos(kb.heading) * ob - ka.z - Math.cos(ka.heading) * oa;
        if (dx * dx + dz * dz < min * min) return true;
      }
    }
    return false;
  }

  /** The implement lowers wherever its line is over work, at any angle and in any direction. */
  function lowering(c: Ctl, dt: number, has: boolean): void {
    const w = c.rec.worker;
    const k = c.rec.kin;
    let down = false;
    if (has && w.op && k.speed > ASSIST.lowerSpeed && !(c.rec.id === 'tractor' && swapT >= 0)) {
      const room = w.op === 'harvest' ? w.room : 1e9;
      const lock = w.op === 'harvest' ? w.lock : null;
      let f = ctx.fields.probe(w.op, w.ax, w.az, w.bx, w.bz, room, lock);
      if (!f) {
        // the line works a cell the moment it enters it: also look just ahead, or the
        // implement flickers up/down once per cell on a strip with no neighbours left
        const lx = Math.sin(k.heading) * ASSIST.lookAhead;
        const lz = Math.cos(k.heading) * ASSIST.lookAhead;
        f = ctx.fields.probe(w.op, w.ax + lx, w.az + lz, w.bx + lx, w.bz + lz, room, lock);
      }
      down = f !== null;
      if (f && w.op === 'sow') w.crop = f.selCrop;
    }
    if (down !== c.wasDown) {
      ctx.sfx.clunk(!down);
      c.wasDown = down;
      if (down) ctx.fx.juice.shake(0.05);
    }
    w.down = down;
    // hard turns on the field are free (their overlap does not count against the grade)
    w.gradeW = clamp(1 - (Math.abs(k.yawRate) - ASSIST.gradeTurnFrom) / ASSIST.gradeTurnSpan, 0, 1);
    c.lift += ((down ? 0 : 1) - c.lift) * damp(10, dt);
  }

  /** Dust kicked up by a sharp turn (sells the grip of a fast pivot). */
  function turnDust(c: Ctl, dt: number): void {
    const k = c.rec.kin;
    c.dustT -= dt;
    if (c.dustT > 0 || Math.abs(k.yawRate) < 3 || k.speed < 1.5) return;
    c.dustT = 0.06;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    const side = k.yawRate > 0 ? -1 : 1;
    const half = c.rec.id === 'combine' ? 1.4 : 1.0;
    const back = c.rec.id === 'combine' ? -3.2 : -0.2;
    const x = k.x + sn * back + cs * half * side;
    const z = k.z + cs * back - sn * half * side;
    ctx.fx.particles.emit('dust', x, 0.25, z, 1, cs * side * 2, -sn * side * 2);
  }

  function tracks(c: Ctl): void {
    const k = c.rec.kin;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    const half = c.rec.id === 'combine' ? 1.35 : 0.98;
    const xs = [k.x - cs * half, k.x + cs * half];
    const zs = [k.z + sn * half, k.z - sn * half];
    if (c.hasWheelPrev && k.speed > 0.3 && ctx.fields.at(k.x, k.z)) {
      for (let i = 0; i < 2; i++) ctx.fields.addTrack(c.wheelPrev[i * 2], c.wheelPrev[i * 2 + 1], xs[i], zs[i]);
    }
    for (let i = 0; i < 2; i++) {
      c.wheelPrev[i * 2] = xs[i];
      c.wheelPrev[i * 2 + 1] = zs[i];
    }
    c.hasWheelPrev = true;
  }

  function exhaust(c: Ctl, dt: number): void {
    const inp = ctx.input;
    const active = c.rec.id === ctx.garage.activeId;
    const thr = active ? inp.throttle : 0;
    c.puffT -= dt;
    const burst = thr - c.lastThrottle > 0.25;
    c.lastThrottle = c.lastThrottle + (thr - c.lastThrottle) * damp(4, dt);
    if (c.puffT > 0 && !burst) return;
    c.puffT = active ? 0.34 - c.rec.kin.speed * 0.012 : 1.6;
    const p = c.rec.id === 'combine' ? cv.exhaustWorld(tmp) : tv.exhaustWorld(tmp);
    const fire = ctx.hud.draft.comboStep >= 3 && active;
    ctx.fx.particles.emit(fire ? 'flame' : 'exhaust', p.x, p.y, p.z, burst ? 2 : 1);
  }

  function dockAndStrip(): void {
    const d = ctx.hud.draft;
    const goalVeh = ctx.goals.current?.vehicle ?? null;
    const chips: DockChip[] = [];
    let anyRipe = false;
    /** Worst yield loss on a spoiling field (0 when nothing spoils). */
    let spoil = 0;
    let tractorWork: string | null = null;
    for (const f of ctx.fields.list) {
      if (!f.owned || ctx.fields.claimed.has(f.id)) continue;
      if (f.ripeCount > 0) anyRipe = true;
      if (f.overCount > 0 && f.ripeCount > 0) spoil = Math.max(spoil, f.spoilLoss());
      const ph = f.phase();
      const ext = ctx.garage.implements;
      for (let i = 0; i < ext.length && !tractorWork; i++) if (ext[i].badge && ext[i].wants(f)) tractorWork = ext[i].badge!;
      if (!tractorWork && (ph === 'till' || ph === 'seed')) tractorWork = ph === 'till' ? 'TILL!' : 'SEED!';
    }
    for (const c of ctls) {
      const r = c.rec;
      const active = r.id === ctx.garage.activeId;
      let badge = 'IDLE';
      let kind: DockChip['badgeKind'] = 'idle';
      const k = r.kin;
      const wf = r.worker.field;
      // a % only for work this machine does, while it is at that field
      const ph = wf ? wf.phase() : null;
      const op = ph === 'till' ? 'cultivate' : ph === 'seed' ? 'sow' : ph === 'harvest' ? 'harvest' : null;
      const ext = r.id === 'tractor' ? ctx.garage.implement(r.tool) : undefined;
      const extPct = !!wf && !!ext?.progress && (r.worker.down || wf.contains(k.x, k.z, 6)) && ext.wants(wf);
      const working = !extPct && !!wf && !!op && r.ops.includes(op) && (r.worker.down || wf.contains(k.x, k.z, 6));
      const tank = ctx.storage.tankOf(r.id);
      if (tank && tank.units >= tank.cap - 0.01) {
        badge = 'FULL';
        kind = 'full';
      } else if (extPct && wf && ext?.progress) {
        badge = `${Math.floor(ext.progress(wf) * 100)}%`;
        kind = 'pct';
      } else if (working && wf && ph) {
        badge = `${Math.floor(wf.progress(ph) * 100)}%`;
        kind = 'pct';
      } else if (tank && tank.units >= 1) {
        // grain on board: the pit is the next stop
        badge = `SELL $${fmt(tank.value)}`;
        kind = 'sell';
      } else if (r.harvests && spoil > 0) {
        badge = `HURRY -${Math.max(1, Math.round(spoil * 100))}%`;
        kind = 'over';
      } else if (r.harvests && anyRipe) {
        badge = 'RIPE!';
        kind = 'ripe';
      } else if (r.id === 'tractor' && tractorWork) {
        badge = tractorWork;
        kind = 'hint';
      }
      const pulse = !active && (goalVeh === r.id || ((kind === 'ripe' || kind === 'over') && ctx.garage.activeId !== 'combine' && !tractorWork) || kind === 'full' || kind === 'over');
      chips.push({ id: r.id, icon: r.icon, name: r.name, badge, badgeKind: kind, active, pulse });
    }
    d.dock = chips;
    d.active = ctx.garage.activeId;
    // crop strip: seeder hitched on the active tractor
    const t = tractor();
    let strip: CropCard[] | null = null;
    if (ctx.garage.activeId === 'tractor' && t.rec.tool === 'seeder') {
      const k = t.rec.kin;
      let f = fieldUnder(k.x, k.z);
      if (!f || f.phase() !== 'seed') f = nearestSeedField(k.x, k.z);
      if (f) {
        const locked = f.counts[STAGE.SOWN] > 0 && f.crop;
        const all = Object.values(CROPS).filter((c) => ctx.unlocks.has('crop:' + c.id) && c.level <= ctx.unlocks.level).sort((a, b) => cropValue(b) - cropValue(a));
        // at most 3 pills, but the field's chosen crop and the free crop always stay on
        // the strip (a broke farm can still sow once a 4th crop exists)
        const sel = locked ? f.crop : f.selCrop;
        const crops = all.filter((c, i) => i < 3 || c.id === sel || c.seed === 0);
        while (crops.length > 3) crops.splice(crops.findLastIndex((c) => c.id !== sel && c.seed > 0), 1);
        // one crop is no choice: no strip until a second one unlocks
        if (crops.length >= 2) strip = crops.map((c) => ({ id: c.id, icon: c.icon, name: c.name, price: c.price, seed: c.seed, grow: c.growSecs, net: cropValue(c), selected: (locked ? f!.crop : f!.selCrop) === c.id, disabled: locked ? f!.crop !== c.id : ctx.economy.money < c.seed }));
        stripField = f.id;
      }
    }
    d.crops = strip;
  }
  let stripField: FieldId | null = null;

  function nearestSeedField(x: number, z: number): Field | null {
    let best: Field | null = null;
    let bd = 1e9;
    for (const f of ctx.fields.list) {
      if (!f.owned || f.phase() !== 'seed') continue;
      const d = Math.hypot(f.cx - x, f.cz - z);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  function applyUpgrades(animate: boolean, delay = 0): void {
    const hl = ctx.shop.level('header');
    const tl = ctx.shop.level('toolbar');
    headerW = WIDTHS[Math.min(hl, WIDTHS.length - 1)];
    toolbarW = WIDTHS[Math.min(tl, WIDTHS.length - 1)];
    cv.setWidth(headerW, animate, delay);
    tv.setWidth(toolbarW, animate, delay);
    cv.setTank(ctx.shop.level('tank'));
    const eng = ctx.shop.level('engine');
    const max = (id: string) => {
      const t = ctx.shop.tracks.find((x) => x.id === id);
      return !!t && ctx.shop.level(id) >= t.max;
    };
    tv.setLook(eng, max('toolbar') || max('engine'));
    cv.setLook(eng, max('header') || max('tank') || max('engine'));
  }

  return {
    id: 'garage',
    order: 200,
    slice: {
      def: () => ({
        active: 'combine',
        vehicles: {
          combine: { x: SPAWN.combine.x, z: SPAWN.combine.z, heading: SPAWN.combine.heading, tool: null },
          tractor: { x: SPAWN.tractor.x, z: SPAWN.tractor.z, heading: SPAWN.tractor.heading, tool: 'cultivator' },
        },
      }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const vs = isObj(o.vehicles) ? o.vehicles : {};
        const one = (id: 'combine' | 'tractor'): VehSave => {
          const v = isObj(vs[id]) ? vs[id] : {};
          const sp = SPAWN[id];
          return {
            x: clampNum(v.x, -MAP.half, MAP.half, false, sp.x),
            z: clampNum(v.z, -MAP.half, MAP.half, false, sp.z),
            heading: clampNum(v.heading, -Math.PI, Math.PI, false, sp.heading),
            // M2 implement ids are kept (an unknown one is swapped off at the next rack)
            tool: id === 'tractor' ? (typeof v.tool === 'string' && /^[a-zA-Z]{1,24}$/.test(v.tool) ? v.tool : 'cultivator') : null,
          };
        };
        return { active: oneOf<string>(o.active, ['combine', 'tractor'], 'combine'), vehicles: { combine: one('combine'), tractor: one('tractor') } };
      },
    },
    init(c, state) {
      ctx = c;
      st = state;
      trailer = ctx.garage.trailer;
      wheels = new Wheels(ctx.scene);
      tv = new TractorView(ctx.scene, wheels);
      cv = new CombineView(ctx.scene, wheels);
      const mk = (id: VehicleId, name: string, icon: string, camDist: number, harvests: boolean, root: THREE.Object3D): VehicleRec => {
        const s = st.vehicles[id];
        return { id, name, icon, kin: newKin(s.x, s.z, s.heading), camDist, tool: s.tool, worker: newWorker(id), fieldId: null, harvests, ops: [], root };
      };
      const tr = mk('tractor', 'Tractor', 'svg:tractor', TRACTOR.camDist, false, tv.rig.root);
      tr.ops = ['cultivate', 'sow'];
      const co = mk('combine', 'Combine', 'svg:combine', COMBINE.camDist, true, cv.rig.root);
      co.ops = ['harvest'];
      ctls.push(makeCtl(tr, TRACTOR.move), makeCtl(co, COMBINE.move));
      for (const ct of ctls) {
        ctx.garage.registerVehicle(ct.rec);
        ctx.fields.addWorker(ct.rec.worker);
      }
      ctx.garage.activeId = st.active;
      tv.showTool(tr.tool);
      const tk = tr.kin;
      alignTrailer(trailer, tk.x - Math.sin(tk.heading) * TRACTOR.hitchBack, tk.z - Math.cos(tk.heading) * TRACTOR.hitchBack, tk.heading, drawbarOf(tr.tool) || TRACTOR.seederLen);
      buildRacks();
      ctx.garage.setActive = (id) => {
        if (id === ctx.garage.activeId || !ctx.garage.get(id)) return;
        ctx.garage.activeId = id;
        ctx.cam.swap();
        ctx.sfx.pop();
        ctx.bus.emit('vehicleActive', { vehicle: id });
        ctx.hud.touch();
      };
      ctx.actions.selectVehicle = (id) => ctx.garage.setActive(id);
      ctx.actions.selectCrop = (id) => {
        const f = stripField ? ctx.fields.byId[stripField] : null;
        if (!f || (f.crop && f.counts[STAGE.SOWN] > 0)) return;
        const def = CROPS[id];
        if (!def || ctx.economy.money < def.seed) {
          ctx.sfx.deny();
          return;
        }
        f.selCrop = id;
        ctx.sfx.pop();
        dockAndStrip();
        ctx.hud.flush(true);
      };
      ctx.bus.on('upgraded', (e) => {
        // a quick camera cut to the machine that changed, so the unfold is seen
        const id = e.track === 'toolbar' ? 'tractor' : e.track === 'header' || e.track === 'tank' ? 'combine' : null;
        const v = id ? ctx.garage.get(id) : null;
        let delay = 0;
        if (v && v.id !== ctx.garage.activeId) {
          ctx.cam.peek(v.kin.x, v.kin.z, v.camDist * 0.7, 0.9);
          delay = 0.3;
        }
        applyUpgrades(true, delay);
        if (v) ctx.fx.waves.spawn(v.kin.x, v.kin.z, 7, 0.8, 0xffd23f, 1.5);
      });
      ctx.bus.on('fieldDone', (e) => {
        if (e.op !== 'harvest') swapDelay = 1.0;
      });
      applyUpgrades(false);
      const a = ctx.garage.active();
      ctx.cam.snap(a.kin.x, a.kin.z, a.camDist);
    },
    update(dt) {
      thonkT -= dt;
      const activeId = ctx.garage.activeId;
      for (const c of ctls) {
        const k = c.rec.kin;
        const active = c.rec.id === activeId;
        const tank = ctx.storage.tankOf(c.rec.id);
        c.rec.worker.room = tank ? tank.cap - tank.units : 1e9;
        c.rec.worker.lock = tank && tank.units > 0.01 ? tank.crop : null;
        const px = k.x;
        const pz = k.z;
        if (active) steer(c, dt);
        else stepKin(k, c.params, k.heading, 0, dt);
        collide(c, dt, px, pz);
        if (active) for (const o of ctls) if (o !== c) bumpParked(c, o, dt);
        if (c.rec.id === 'tractor') {
          const bar = drawbarOf(c.rec.tool ?? swapTo);
          if (bar > 0) tractrix(trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, bar);
        }
        const has = workLine(c);
        lowering(c, dt, has);
        turnDust(c, dt);
        tracks(c);
        const f = fieldUnder(k.x, k.z);
        const fid = f ? f.id : null;
        if (fid !== c.rec.fieldId) {
          c.rec.fieldId = fid;
          ctx.bus.emit('vehicleEntered', { vehicle: c.rec.id, field: fid });
        }
      }
      rackLogic(dt);
      updateSwap(dt);
    },
    late(dt) {
      const time = ctx.clock.time;
      const t = tractor();
      const cb = combine();
      tv.update(dt, { kin: t.rec.kin, lift: t.lift, onField: !!t.rec.fieldId, active: ctx.garage.activeId === 'tractor', time }, trailer, t.rec.tool);
      const tank = ctx.storage.tankOf('combine');
      cv.update(dt, { kin: cb.rec.kin, lift: cb.lift, onField: !!cb.rec.fieldId, active: ctx.garage.activeId === 'combine', time }, tank ? tank.units / tank.cap : 0, tank ? tank.auger : 0, tank ? tank.side : 1);
      tv.rig.root.updateMatrixWorld();
      tv.seeder.updateMatrixWorld();
      cv.rig.root.updateMatrixWorld();
      wheels.update();
      for (const c of ctls) exhaust(c, dt);
      // combine chaff while cutting; HARVEST GOD gold wheel trails
      if (cb.rec.worker.down && Math.random() < 0.5) {
        const p = cv.chaffWorld(tmp);
        ctx.fx.particles.emit('chaff', p.x, p.y, p.z, 2, -Math.sin(cb.rec.kin.heading) * 2, -Math.cos(cb.rec.kin.heading) * 2);
      }
      if (ctx.hud.draft.comboStep >= 4) {
        const a = ctx.garage.active().kin;
        if (a.speed > 1 && Math.random() < 0.5) ctx.fx.particles.emit('sparkle', a.x, 0.3, a.z, 1, 0, 0, PAL.gold);
      }
      if (tank) {
        const p = cv.augerTip(tmp);
        tank.tip.x = p.x;
        tank.tip.y = p.y;
        tank.tip.z = p.z;
      }
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        dockAndStrip();
        ctx.hud.touch();
      }
    },
    save() {
      const out: GarageSlice = { active: ctx.garage.activeId, vehicles: {} };
      for (const c of ctls) {
        const k = c.rec.kin;
        out.vehicles[c.rec.id] = { x: Math.round(k.x * 100) / 100, z: Math.round(k.z * 100) / 100, heading: Math.round(k.heading * 1000) / 1000, tool: c.rec.id === 'tractor' ? (c.rec.tool ?? swapTo ?? 'cultivator') : null };
      }
      return out;
    },
  };
}
