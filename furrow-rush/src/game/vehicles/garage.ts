// Garage system (order 200): owned vehicles, steering + assists (row magnet,
// headland U-turn), collisions, tool racks with auto-hitch, implement lowering,
// the vehicle dock and the crop strip.
import * as THREE from 'three';
import { CROPS, cropValue } from '../config/crops';
import { PAL } from '../config/palette';
import { ASSIST, COLLIDE, COMBINE, TRACTOR, WIDTHS, engineMult, type MoveParams } from '../config/vehicles';
import { newPlan, newWorker, type GameCtx, type UturnPlan, type VehicleRec } from '../ctx';
import { TOOL_OP } from '../field/ops';
import type { Field } from '../field/Field';
import type { System } from '../registry';
import { clampNum, isObj, oneOf } from '../save/sanitize';
import { STAGE, type CropId, type FieldId, type ToolId, type VehicleId } from '../state';
import type { CropCard, DockChip } from '../ui/hudStore';
import { clamp, damp, fmt, wrapAngle } from '../util';
import { MAT } from '../render/materials';
import { merge, pbox } from './meshes/parts';
import { alignTrailer, tractrix, type TrailerState } from './hitch';
import { closestOnSpan, newKin, stepKin, type KinParams } from './kinematics';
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
  downAgo: number;
  magnet: boolean;
  magnetH: number;
  slid: number;
  uturnT: number;
  uturnDur: number;
  uturnCx: number;
  uturnCz: number;
  uturnR: number;
  uturnH0: number;
  uturnSide: number;
  /** Keyhole: straight run (m) and its duration before the half-circle. */
  uturnRun: number;
  uturnRunT: number;
  uturnX0: number;
  uturnZ0: number;
  /** Seconds since the last U-turn ended (cooldown). */
  uturnCool: number;
  /** Metres driven with the implement down since the last U-turn. */
  stripWork: number;
  /** In a field with work under the line, but crossing the rows too steeply to lower. */
  lineUp: boolean;
  /** Row heading closest to the travel direction while `lineUp`. */
  lineUpH: number;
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
  /** "Line up" chevrons: drawn along the rows ahead of a machine crossing them at an angle. */
  let chevron: THREE.Mesh;
  let chevronMat: THREE.MeshBasicMaterial;
  let chevronA = 0;
  let lineUpTextT = 0;

  const tractor = () => ctls[0];
  const combine = () => ctls[1];

  function makeCtl(rec: VehicleRec, move: MoveParams): Ctl {
    return { rec, move, params: { topSpeed: move.roadSpeed, turnRadius: move.turnRadius, maxYaw: move.maxYaw }, lift: 1, wasDown: false, downAgo: 9, magnet: false, magnetH: 0, slid: 0, uturnT: 0, uturnDur: ASSIST.uturnSecs, uturnCx: 0, uturnCz: 0, uturnR: 2, uturnH0: 0, uturnSide: 1, uturnRun: 0, uturnRunT: 0, uturnX0: 0, uturnZ0: 0, uturnCool: 9, stripWork: 0, lineUp: false, lineUpH: 0, jamT: 0, ghost: false, wheelPrev: new Float32Array(8), hasWheelPrev: false, puffT: 0, lastThrottle: 0 };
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

  function buildChevron(): void {
    // three flat ">" marks pointing along local +z
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const sh = new THREE.Shape();
      const z = i * 1.3;
      sh.moveTo(-1.1, z - 0.5);
      sh.lineTo(0, z + 0.45);
      sh.lineTo(1.1, z - 0.5);
      sh.lineTo(1.1, z - 0.05);
      sh.lineTo(0, z + 0.9);
      sh.lineTo(-1.1, z - 0.05);
      sh.closePath();
      const g = new THREE.ShapeGeometry(sh);
      // shape is in x/y: lay it flat with +y -> +z
      g.rotateX(Math.PI / 2);
      parts.push(g);
    }
    // drawn over the crop (no depth test) so a tall field never hides it
    chevronMat = new THREE.MeshBasicMaterial({ color: PAL.gold, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    chevron = new THREE.Mesh(merge(parts), chevronMat);
    chevron.scale.setScalar(1.3);
    chevron.visible = false;
    chevron.renderOrder = 5;
    ctx.scene.add(chevron);
  }

  function updateChevron(dt: number): void {
    const c = ctls.find((x) => x.rec.id === ctx.garage.activeId);
    const k = c?.rec.kin;
    const want = !!c && !!k && c.lineUp && k.speed > ASSIST.lowerSpeed && c.rec.uturn <= 0;
    chevronA += ((want ? 1 : 0) - chevronA) * damp(want ? 10 : 6, dt);
    lineUpTextT -= dt;
    chevron.visible = chevronA > 0.02;
    if (!c || !k || !chevron.visible) return;
    const h = c.lineUpH;
    const ahead = c.rec.id === 'combine' ? 4.5 : 3.5;
    chevron.position.set(k.x + Math.sin(k.heading) * ahead, 0.14, k.z + Math.cos(k.heading) * ahead);
    chevron.rotation.y = h;
    chevronMat.opacity = chevronA * (0.75 + 0.2 * Math.sin(ctx.clock.time * 9));
    if (want && lineUpTextT <= 0) {
      lineUpTextT = 6;
      ctx.fx.overlay.text(k.x, 3, k.z, 'Line up with the rows', 'info', 0.1);
    }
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

  function rowAxisHeading(f: Field, target: number): number {
    // rows along x: headings +-PI/2; along z: 0 / PI
    const a = f.axis === 'x' ? Math.PI / 2 : 0;
    const d1 = Math.abs(wrapAngle(target - a));
    const d2 = Math.abs(wrapAngle(target - a - Math.PI));
    return d1 <= d2 ? a : wrapAngle(a + Math.PI);
  }

  /** Lateral offset that lines the implement edge up with the worked/unworked boundary. */
  function boundaryOffset(c: Ctl, f: Field): number {
    const w = c.rec.worker;
    const op = w.op ? ctx.fields.ops().get(w.op) : null;
    if (!op) return 0;
    const k = c.rec.kin;
    const ax = Math.sin(k.heading);
    const az = Math.cos(k.heading);
    // right vector of the line (a -> b)
    const len = Math.hypot(w.bx - w.ax, w.bz - w.az) || 1;
    const rx = (w.bx - w.ax) / len;
    const rz = (w.bz - w.az) / len;
    const look = c.rec.id === 'combine' ? 1.5 : 3.5;
    let best = 0;
    let bestAbs = 9;
    for (const side of [-1, 1]) {
      // edge point a little ahead of the line
      const ex = (side < 0 ? w.ax : w.bx) + ax * look;
      const ez = (side < 0 ? w.az : w.bz) + az * look;
      // scan from inside (-0.8) to outside (+0.8) for the first worked cell
      let prevOk: boolean | null = null;
      for (let s = -0.9; s <= 0.9; s += 0.25) {
        const px = ex + rx * side * s;
        const pz = ez + rz * side * s;
        const i = f.cellAt(px, pz);
        const ok = i >= 0 && op.accepts(f, i, PROBE);
        if (prevOk !== null && ok !== prevOk) {
          const off = (s - 0.125) * side;
          // only slide when the implement overlaps worked cells or leaves a gap
          if (Math.abs(s) < bestAbs) {
            bestAbs = Math.abs(s);
            best = off;
          }
          break;
        }
        prevOk = ok;
      }
    }
    return bestAbs <= ASSIST.slideMax ? best : 0;
  }

  const PROBE = { room: 1e9, crop: 'wheat' as CropId, units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: () => 1 };

  /** Where the implement's working line sits along travel, relative to the pivot. */
  function implementFwd(c: Ctl): number {
    if (c.rec.id === 'combine') return COMBINE.headerFwd;
    const ext = ctx.garage.implement(c.rec.tool);
    if (ext) return ext.drawbar > 0 ? -(TRACTOR.hitchBack + ext.drawbar + ext.workBack) : -ext.workBack;
    return c.rec.tool === 'seeder' ? -(TRACTOR.hitchBack + TRACTOR.seederLen + 0.4) : -TRACTOR.cultivatorBack;
  }

  /**
   * Plan the assisted U-turn: turn toward the neighbouring strip the op can still
   * work (the flick only breaks ties), and for implements ahead of the pivot run
   * straight first (keyhole) so the line re-enters exactly at the field edge.
   */
  function planUturn(c: Ctl, f: Field, flick: number): UturnPlan {
    const p = c.rec.plan;
    p.ok = false;
    const w = c.rec.worker;
    const op = w.op ? ctx.fields.ops().get(w.op) : null;
    if (!op) return p;
    const k = c.rec.kin;
    const axis = rowAxisHeading(f, k.heading);
    // a U-turn only makes sense along the rows: crossing them diagonally, steer normally
    if (!c.magnet && Math.abs(wrapAngle(k.heading - axis)) > ASSIST.uturnAxis) return p;
    const h0 = c.magnet ? c.magnetH : axis;
    const fx = Math.sin(h0);
    const fz = Math.cos(h0);
    const rx = Math.cos(h0);
    const rz = -Math.sin(h0);
    const W = w.width;
    const mx = (w.ax + w.bx) / 2;
    const mz = (w.az + w.bz) / 2;
    // unworked cells on the neighbouring strips, just behind the working line; when
    // both next strips are done (overlapping passes), look one or two strips further
    // and swing wide enough to land on the nearest strip that still has work
    let nR = 0;
    let nL = 0;
    let lanes = 1;
    for (; lanes <= ASSIST.uturnMaxLanes; lanes++) {
      for (let d = 1; d <= 11; d += 2) {
        for (let q = lanes - 0.25; q <= lanes + 0.26; q += 0.25) {
          const iR = f.cellAt(mx + rx * W * q - fx * d, mz + rz * W * q - fz * d);
          if (iR >= 0 && op.accepts(f, iR, PROBE)) nR++;
          const iL = f.cellAt(mx - rx * W * q - fx * d, mz - rz * W * q - fz * d);
          if (iL >= 0 && op.accepts(f, iL, PROBE)) nL++;
        }
      }
      if (nR + nL > 0) break;
    }
    if (lanes > ASSIST.uturnMaxLanes) lanes = 1;
    let side: number;
    if (nR > 0 && nL === 0) side = 1;
    else if (nL > 0 && nR === 0) side = -1;
    else if (flick !== 0) side = flick > 0 ? 1 : -1;
    else side = nR >= nL ? 1 : -1;
    // far edge of the next strip (or of this one), measured along travel from the pivot
    const lat = (mx - k.x) * rx + (mz - k.z) * rz;
    const ifwd = implementFwd(c);
    let edge = -1e9;
    for (let pass = 0; pass < 2 && edge < -1e8; pass++) {
      const off = lat + (pass === 0 ? side * W * lanes : 0);
      const bx = k.x + rx * off;
      const bz = k.z + rz * off;
      for (let a = 16; a >= -16; a -= 0.25) {
        if (f.cellAt(bx + fx * a, bz + fz * a) >= 0) {
          edge = a + 0.125;
          break;
        }
      }
    }
    if (edge < -1e8) edge = ifwd;
    const R = Math.max(ASSIST.uturnMinR, (W * lanes) / 2);
    // the line must leave the field (tools behind) and come back in at the edge (header ahead)
    const run = Math.max(0, edge + ASSIST.reenter + Math.abs(ifwd));
    p.ok = true;
    p.side = side;
    p.heading = h0;
    p.run = run;
    p.radius = R;
    p.cx = k.x + fx * run + rx * side * R;
    p.cz = k.z + fz * run + rz * side * R;
    p.toEdge = edge - ifwd;
    return p;
  }

  /** The working line is at the field edge (just before it, or a little past it). */
  function atHeadland(c: Ctl, p: UturnPlan): boolean {
    return p.toEdge <= ASSIST.earlyFlick + 0.5 && p.toEdge >= -ASSIST.uturnLate && p.run <= Math.abs(implementFwd(c)) + ASSIST.uturnMaxRun;
  }

  function startUturn(c: Ctl, p: UturnPlan): void {
    const k = c.rec.kin;
    c.uturnT = 0;
    c.uturnR = p.radius;
    c.uturnDur = ASSIST.uturnSecs * Math.max(1, Math.sqrt(c.uturnR / 2));
    c.uturnH0 = p.heading;
    c.uturnSide = p.side;
    c.uturnRun = p.run;
    c.uturnRunT = p.run / Math.max(2.5, Math.min(k.speed, c.move.workSpeed * engineMult(ctx.shop.level('engine'))));
    c.uturnX0 = k.x;
    c.uturnZ0 = k.z;
    c.stripWork = 0;
    c.rec.uturn = c.uturnRunT + c.uturnDur;
    ctx.sfx.clunk(true);
  }

  function stepUturn(c: Ctl, dt: number): void {
    const k = c.rec.kin;
    c.uturnT += dt;
    const s = c.uturnSide;
    const fx = Math.sin(c.uturnH0);
    const fz = Math.cos(c.uturnH0);
    const rx = Math.cos(c.uturnH0) * s;
    const rz = -Math.sin(c.uturnH0) * s;
    let nx: number;
    let nz: number;
    let nh: number;
    let t = 0;
    if (c.uturnT < c.uturnRunT) {
      // keyhole: straight on until the implement can come back in at the edge
      const d = (c.uturnRun * c.uturnT) / c.uturnRunT;
      nx = c.uturnX0 + fx * d;
      nz = c.uturnZ0 + fz * d;
      nh = c.uturnH0;
    } else {
      t = Math.min(1, (c.uturnT - c.uturnRunT) / c.uturnDur);
      const th = t * Math.PI;
      const ax = c.uturnX0 + fx * c.uturnRun;
      const az = c.uturnZ0 + fz * c.uturnRun;
      // centre on the turn side; heading rotates toward it so the nose leads the path
      nx = ax + rx * c.uturnR * (1 - Math.cos(th)) + fx * c.uturnR * Math.sin(th);
      nz = az + rz * c.uturnR * (1 - Math.cos(th)) + fz * c.uturnR * Math.sin(th);
      nh = wrapAngle(c.uturnH0 + s * th);
    }
    const v = Math.hypot(nx - k.x, nz - k.z) / Math.max(dt, 1e-4);
    k.x = nx;
    k.z = nz;
    k.yawRate = wrapAngle(nh - k.heading) / Math.max(dt, 1e-4);
    k.heading = nh;
    k.speed = Math.min(12, v);
    k.accel = 0;
    c.rec.uturn = Math.max(0, c.uturnRunT + c.uturnDur - c.uturnT);
    if (t >= 1) {
      c.rec.uturn = 0;
      k.speed = c.move.workSpeed * 0.6;
      k.yawRate = 0;
      c.magnet = true;
      c.magnetH = wrapAngle(c.uturnH0 + Math.PI);
      c.slid = 0;
      c.uturnCool = 0;
      ctx.sfx.clunk(false);
    }
  }

  /** Low-speed soft pull onto a pay pad so the vehicle stops on it instead of orbiting. */
  function padPull(c: Ctl, dt: number): void {
    const k = c.rec.kin;
    // only while coasting to a stop: a held stick always wins
    if (k.speed > ASSIST.pullSpeed || ctx.input.throttle > 0.1 || c.rec.fieldId) return;
    const span = ASSIST.padSpan[c.rec.id];
    for (const p of ctx.pads.list) {
      // the part of the body nearest the pad slides onto its centre
      closestOnSpan(k, span, p.x, p.z, _near);
      const dx = p.x - _near.x;
      const dz = p.z - _near.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > ASSIST.pullReach * ASSIST.pullReach || d2 < 0.01 || !p.visible() || p.price() === null) continue;
      const a = Math.min(1, ASSIST.pullRate * dt);
      k.x += dx * a;
      k.z += dz * a;
      return;
    }
  }
  const _near = { x: 0, z: 0 };

  function steer(c: Ctl, dt: number): void {
    const k = c.rec.kin;
    const inp = ctx.input;
    const eng = engineMult(ctx.shop.level('engine'));
    const w = c.rec.worker;
    c.params.topSpeed = (w.down ? c.move.workSpeed : c.move.roadSpeed) * eng * ctx.garage.speedMult(c.rec);
    let target = inp.heading;
    const throttle = inp.throttle;
    const f = fieldUnder(k.x, k.z) ?? (w.field && w.field.contains(k.x, k.z, 6) ? w.field : null);
    // the plan also drives the ghost arc; it is only meaningful near a headland
    const plan = c.rec.plan;
    plan.ok = false;
    // armed: a real strip behind (not a few cells of an entry) and not straight out of the last turn
    const armed = c.uturnCool >= ASSIST.uturnCooldown && c.stripWork >= ASSIST.uturnMinWork;
    if (f && w.op && armed && (w.down || c.downAgo < ASSIST.flickWindow)) planUturn(c, f, 0);
    // headland U-turn: the line just left (or is about to leave) the field and the stick flicks back
    if (plan.ok && throttle > 0.4 && c.rec.uturn <= 0 && ((!w.down && c.downAgo < ASSIST.flickWindow) || plan.toEdge < ASSIST.earlyFlick)) {
      const d = wrapAngle(target - k.heading);
      if (Math.abs(d) > ASSIST.uturnAngle) {
        const p = planUturn(c, f!, d > 0 ? 1 : -1);
        // only at the edge itself: never a long scripted crawl across the field
        if (p.ok && atHeadland(c, p)) {
          startUturn(c, p);
          return;
        }
      }
    }
    // row magnet
    if (f && throttle > 0.2) {
      const axis = rowAxisHeading(f, target);
      const off = Math.abs(wrapAngle(target - axis));
      if (!c.magnet && off <= ASSIST.magnetIn && (w.down || c.downAgo < 0.6)) {
        c.magnet = true;
        c.magnetH = target;
        c.slid = 0;
      }
      if (c.magnet && off > ASSIST.magnetOut) c.magnet = false;
      if (c.magnet) {
        c.magnetH = wrapAngle(c.magnetH + wrapAngle(axis - c.magnetH) * damp(ASSIST.magnetRate, dt));
        target = c.magnetH;
        if (w.down && c.slid < ASSIST.slideMax) {
          const off2 = boundaryOffset(c, f);
          if (Math.abs(off2) > 0.05) {
            const step = Math.sign(off2) * Math.min(Math.abs(off2), ASSIST.slideSpeed * dt, ASSIST.slideMax - c.slid);
            const len = Math.hypot(w.bx - w.ax, w.bz - w.az) || 1;
            k.x += ((w.bx - w.ax) / len) * step;
            k.z += ((w.bz - w.az) / len) * step;
            c.slid += Math.abs(step);
          }
        }
      }
    } else if (throttle <= 0.2) c.magnet = false;
    stepKin(k, c.params, target, throttle, dt);
    padPull(c, dt);
  }

  function collide(c: Ctl): void {
    const k = c.rec.kin;
    const offs = c.rec.id === 'combine' ? COMBINE.colliders : TRACTOR.colliders;
    const r = c.rec.id === 'combine' ? COMBINE.colliderR : TRACTOR.colliderR;
    const sn = Math.sin(k.heading);
    const cs = Math.cos(k.heading);
    for (const o of offs) {
      const cx = k.x + sn * o;
      const cz = k.z + cs * o;
      if (!ctx.world.colliders.resolve(cx, cz, r, hit)) continue;
      k.x += hit.x - cx;
      k.z += hit.z - cz;
      const vn = sn * k.speed * hit.nx + cs * k.speed * hit.nz;
      if (vn < 0) {
        const vx = sn * k.speed - hit.nx * vn * (1 + COLLIDE.bounce);
        const vz = cs * k.speed - hit.nz * vn * (1 + COLLIDE.bounce);
        k.speed = Math.max(0, vx * sn + vz * cs);
        if (-vn > 2 && thonkT <= 0) {
          thonkT = 0.4;
          ctx.sfx.thonk();
          ctx.fx.juice.shake(COLLIDE.trauma);
          ctx.fx.particles.emit('dust', cx + hit.nx * -r, 0.5, cz + hit.nz * -r, 5);
        }
      }
    }
    const lim = MAP.half - 2;
    k.x = clamp(k.x, -lim, lim);
    k.z = clamp(k.z, -lim, lim);
  }

  /**
   * The driven machine bumps a parked one: the parked one is shoved aside (all of
   * the overlap during a scripted U-turn), the rest stops the driver.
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
    const share = a.rec.uturn > 0 ? 1 : COLLIDE.shove;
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
      if (pass === 0) collide(b);
    }
    b.jamT = pinned && ctx.input.throttle > 0.3 ? b.jamT + dt : Math.max(0, b.jamT - dt);
    if (b.jamT > ASSIST.jamSecs) {
      b.ghost = true;
      b.jamT = 0;
    }
    if (hitSpeed > 0) {
      // shoving a machine is slow work
      ka.speed = Math.min(ka.speed, COLLIDE.shoveSpeed);
      if (hitSpeed > 2 && thonkT <= 0) {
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

  function lowering(c: Ctl, dt: number, has: boolean): void {
    const w = c.rec.worker;
    const k = c.rec.kin;
    let down = false;
    c.lineUp = false;
    // the implement keeps working through the keyhole's straight run
    const turning = c.rec.uturn > 0 && c.uturnT >= c.uturnRunT;
    if (has && w.op && !turning && k.speed > ASSIST.lowerSpeed && !(c.rec.id === 'tractor' && swapT >= 0)) {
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
      // crossing the rows at an angle would paint blobs: lower only once lined up
      if (f && !c.magnet) {
        const axis = rowAxisHeading(f, k.heading);
        if (Math.abs(wrapAngle(k.heading - axis)) > (c.wasDown ? ASSIST.stayAngle : ASSIST.lowerAngle)) {
          c.lineUp = true;
          c.lineUpH = axis;
          f = null;
        }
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
    c.downAgo = down ? 0 : c.downAgo + dt;
    if (down) c.stripWork += k.speed * dt;
    else if (c.downAgo > 3) c.stripWork = 0;
    c.uturnCool += dt;
    c.lift += ((down ? 0 : 1) - c.lift) * damp(10, dt);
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
        return { id, name, icon, kin: newKin(s.x, s.z, s.heading), camDist, tool: s.tool, worker: newWorker(id), fieldId: null, uturn: 0, plan: newPlan(), harvests, ops: [], root };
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
      buildChevron();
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
        if (c.rec.uturn > 0) stepUturn(c, dt);
        else if (active) steer(c, dt);
        else stepKin(k, c.params, k.heading, 0, dt);
        collide(c);
        if (active) for (const o of ctls) if (o !== c) bumpParked(c, o, dt);
        if (c.rec.id === 'tractor') {
          const bar = drawbarOf(c.rec.tool ?? swapTo);
          if (bar > 0) tractrix(trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, bar);
        }
        const has = workLine(c);
        lowering(c, dt, has);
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
      updateChevron(dt);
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
