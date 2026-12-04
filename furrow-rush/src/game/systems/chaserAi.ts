// Chaser cart AI (pure: no three.js, the node sim drives it too). A tractor with
// a tipper trailer: road routes over the layout's road graph, a pure-pursuit
// follower that holds the trailer beside the combine's auger, and plain driving
// to the Sell Pit lane and back to the Bunkhouse.
import { BUNK, CHASER } from '../config/crew.ts';
import { TRACTOR } from '../config/vehicles.ts';
import { clamp, wrapAngle } from '../util.ts';
import { alignTrailer, tractrix, type TrailerState } from '../vehicles/hitch.ts';
import { newKin, stepKin, type KinParams, type KinState } from '../vehicles/kinematics.ts';
import { EDGES, FIELDS, NODES, PIT, PIT_LANE, PLOTS, type FieldLayout } from '../world/layout.ts';

export type ChaserState = 'park' | 'go' | 'follow' | 'sell' | 'dump' | 'home';

export interface Chaser {
  kin: KinState;
  trailer: TrailerState;
  state: ChaserState;
  /** Waypoints (x, z)* and the one being driven to. */
  route: Float32Array;
  n: number;
  i: number;
  timer: number;
  /** Side of the combine the cart rides on (+1 right, -1 left). */
  side: number;
  /** Seconds the combine has not been harvesting. */
  idle: number;
  /** Bed tilt 0..1 at the pit. */
  tip: number;
  units: number;
  value: number;
  crop: string | null;
  docked: boolean;
  /** Seconds docked in a row (the pour waits a beat). */
  dockT: number;
}

export const newChaser = (x: number, z: number, heading: number): Chaser => {
  const c: Chaser = { kin: newKin(x, z, heading), trailer: { x: 0, z: 0, heading }, state: 'park', route: new Float32Array(96), n: 0, i: 0, timer: 0, side: 1, idle: 0, tip: 0, units: 0, value: 0, crop: null, docked: false, dockT: 0 };
  alignTrailer(c.trailer, x - Math.sin(heading) * TRACTOR.hitchBack, z - Math.cos(heading) * TRACTOR.hitchBack, heading, CHASER.drawbar);
  return c;
};

/** Centre of the south lane beside the pit. */
export const PIT_LANE_Z = PIT.z - PIT.d / 2 - PIT_LANE.gap - PIT_LANE.w / 2;
/** The tractor stops here so the trailer bed sits right beside the pit. */
export const PIT_STOP = { x: PIT.x + CHASER.reach, z: PIT_LANE_Z, heading: Math.PI / 2 };
const PIT_IN = { x: PIT.x - PIT.w / 2 - 6, z: PIT_LANE_Z };
const plot = PLOTS.bunkhouse;
export const PARK = { x: plot.x + BUNK.park.dx, z: plot.z + BUNK.park.dz, heading: BUNK.park.heading };
const PARK_IN = { x: PARK.x, z: 27 };

/** Node the pit lane is reached from (yard entry), the pit centre node (never driven through). */
const YARD_NODE = 0;
const PIT_NODE = 1;

function nodeAt(x: number, z: number): number {
  for (let i = 0; i < NODES.length; i++) if (Math.abs(NODES[i][0] - x) < 0.01 && Math.abs(NODES[i][1] - z) < 0.01) return i;
  return -1;
}

function nearestNode(x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < NODES.length; i++) {
    if (i === PIT_NODE) continue;
    const d = (NODES[i][0] - x) ** 2 + (NODES[i][1] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** Field whose rectangle (plus pad) holds a point. */
export function fieldLayoutAt(x: number, z: number, pad = 0): FieldLayout | null {
  for (const f of FIELDS) if (x >= f.x0 - pad && x < f.x0 + f.w + pad && z >= f.z0 - pad && z < f.z0 + f.h + pad) return f;
  return null;
}

const dist = new Float64Array(NODES.length);
const prev = new Int32Array(NODES.length);
const done = new Uint8Array(NODES.length);
const stack = new Int32Array(NODES.length);

/** Dijkstra over the road graph; writes the node path a..b into `stack`, returns its length. */
function nodePath(a: number, b: number): number {
  dist.fill(Infinity);
  prev.fill(-1);
  done.fill(0);
  dist[a] = 0;
  for (;;) {
    let u = -1;
    let ud = Infinity;
    for (let i = 0; i < NODES.length; i++)
      if (!done[i] && dist[i] < ud) {
        ud = dist[i];
        u = i;
      }
    if (u < 0 || u === b) break;
    done[u] = 1;
    for (const [p, q] of EDGES) {
      const v = p === u ? q : q === u ? p : -1;
      if (v < 0 || v === PIT_NODE) continue;
      const w = Math.hypot(NODES[u][0] - NODES[v][0], NODES[u][1] - NODES[v][1]);
      if (dist[u] + w < dist[v]) {
        dist[v] = dist[u] + w;
        prev[v] = u;
      }
    }
  }
  if (a !== b && prev[b] < 0) return 0;
  let n = 0;
  for (let v = b; v >= 0 && n < stack.length; v = v === a ? -1 : prev[v]) stack[n++] = v;
  // reverse in place: a .. b
  for (let i = 0; i < n / 2; i++) {
    const t = stack[i];
    stack[i] = stack[n - 1 - i];
    stack[n - 1 - i] = t;
  }
  return n;
}

/**
 * Waypoints from (fx, fz) to (tx, tz) over the road graph. Leaving a field goes out
 * by its gate; a target inside a field is reached through its gate; `toPit` ends in
 * the pit lane, beside the pit. Returns the number of points written to `out`.
 */
export function planRoute(fx: number, fz: number, from: FieldLayout | null, tx: number, tz: number, toPit: boolean, out: Float32Array): number {
  let n = 0;
  const push = (x: number, z: number) => {
    if (n * 2 + 1 >= out.length) return;
    if (n > 0 && Math.abs(out[n * 2 - 2] - x) < 0.05 && Math.abs(out[n * 2 - 1] - z) < 0.05) return;
    out[n * 2] = x;
    out[n * 2 + 1] = z;
    n++;
  };
  const fromF = from ?? fieldLayoutAt(fx, fz);
  const toF = toPit ? null : fieldLayoutAt(tx, tz);
  let a: number;
  if (fromF) {
    push(fromF.gate.x, fromF.gate.z);
    a = nodeAt(fromF.gate.x, fromF.gate.z);
    if (a < 0) a = nearestNode(fromF.gate.x, fromF.gate.z);
  } else a = nearestNode(fx, fz);
  // same field: drive straight there
  if (fromF && toF && fromF.id === toF.id) {
    n = 0;
    push(tx, tz);
    return n;
  }
  let b: number;
  if (toPit) b = YARD_NODE;
  else if (toF) {
    b = nodeAt(toF.gate.x, toF.gate.z);
    if (b < 0) b = nearestNode(toF.gate.x, toF.gate.z);
  } else b = nearestNode(tx, tz);
  const k = nodePath(a, b);
  for (let i = 0; i < k; i++) push(NODES[stack[i]][0], NODES[stack[i]][1]);
  if (toPit) {
    push(PIT_IN.x, PIT_IN.z);
    push(PIT_STOP.x, PIT_STOP.z);
  } else {
    if (Math.abs(tx - PARK.x) < 0.01 && Math.abs(tz - PARK.z) < 0.01) push(PARK_IN.x, PARK_IN.z);
    push(tx, tz);
  }
  return n;
}

/** Where the trailer axle should ride beside a combine (its auger side). */
export interface DockSpot {
  x: number;
  z: number;
  heading: number;
}

export function dockSpot(comb: KinState, side: number, lat: number, out: DockSpot): void {
  const fx = Math.sin(comb.heading);
  const fz = Math.cos(comb.heading);
  // right of the heading is (cos h, -sin h): the combine's auger side +1
  out.x = comb.x + Math.cos(comb.heading) * side * lat + fx * CHASER.along;
  out.z = comb.z - Math.sin(comb.heading) * side * lat + fz * CHASER.along;
  out.heading = comb.heading;
}

const params: KinParams = { topSpeed: 9, turnRadius: TRACTOR.move.turnRadius, maxYaw: TRACTOR.move.maxYaw };

/** Drag the trailer behind the tractor's hitch. */
export function syncTrailer(c: Chaser): void {
  const k = c.kin;
  tractrix(c.trailer, k.x - Math.sin(k.heading) * TRACTOR.hitchBack, k.z - Math.cos(k.heading) * TRACTOR.hitchBack, CHASER.drawbar);
}

/** Pure pursuit onto the dock spot, matching the combine's speed. Returns true while docked. */
export function followStep(c: Chaser, comb: KinState, spot: DockSpot, top: number, dt: number): boolean {
  const k = c.kin;
  const fx = Math.sin(spot.heading);
  const fz = Math.cos(spot.heading);
  // the tractor rides `reach` ahead of the trailer spot
  const px = spot.x + fx * CHASER.reach;
  const pz = spot.z + fz * CHASER.reach;
  const ex = px - k.x;
  const ez = pz - k.z;
  const along = ex * fx + ez * fz;
  const d = Math.hypot(ex, ez);
  const look = 3.5 + k.speed * 0.6;
  // far away: head for the spot itself; close: aim ahead along the combine's line
  const ax = d > 12 ? px : px + fx * look;
  const az = d > 12 ? pz : pz + fz * look;
  const target = Math.atan2(ax - k.x, az - k.z);
  let want = comb.speed + clamp(along * 0.9, -comb.speed - 1, top);
  if (d > 12) want = top;
  want = clamp(want, 0, top);
  params.topSpeed = top;
  stepKin(k, params, target, want / top, dt);
  syncTrailer(c);
  const td = Math.hypot(c.trailer.x - spot.x, c.trailer.z - spot.z);
  const ok = td < CHASER.dockDist && Math.abs(wrapAngle(c.trailer.heading - spot.heading)) < CHASER.dockAngle;
  c.docked = ok;
  return ok;
}

/** Follow the route; slows into the last waypoint. Returns true on arrival. */
export function routeStep(c: Chaser, top: number, dt: number, hold: boolean): boolean {
  const k = c.kin;
  params.topSpeed = top;
  if (c.i >= c.n) {
    stepKin(k, params, k.heading, 0, dt);
    syncTrailer(c);
    return true;
  }
  let tx = c.route[c.i * 2];
  let tz = c.route[c.i * 2 + 1];
  let d = Math.hypot(tx - k.x, tz - k.z);
  const last = c.i === c.n - 1;
  if (!last && d < CHASER.waypoint) {
    c.i++;
    tx = c.route[c.i * 2];
    tz = c.route[c.i * 2 + 1];
    d = Math.hypot(tx - k.x, tz - k.z);
  }
  if (c.i === c.n - 1 && d < 1.0) {
    c.i = c.n;
    stepKin(k, params, k.heading, 0, dt);
    syncTrailer(c);
    return true;
  }
  const thr = hold ? 0 : c.i === c.n - 1 ? clamp(d / 9, 0.18, 1) : 1;
  stepKin(k, params, Math.atan2(tx - k.x, tz - k.z), thr, dt);
  syncTrailer(c);
  return false;
}

/** Plan and start driving a new route. */
export function setRoute(c: Chaser, tx: number, tz: number, toPit: boolean): void {
  c.n = planRoute(c.kin.x, c.kin.z, null, tx, tz, toPit, c.route);
  c.i = 0;
}
