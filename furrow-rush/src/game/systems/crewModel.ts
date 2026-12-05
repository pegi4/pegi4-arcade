// Farmhand model (pure: no three.js, no DOM; the node sim drives the same code).
// A hand runs a whole field cycle on its own: till, sow, wait for the crop, cut,
// haul to the pit and sell. It works the real cells through the op registry in
// serpentine strips at 70% of your speed, so the field visibly changes, but it
// never combos, grades or raises FINISH waves: that's the player's job.
import { CREW } from '../config/crew.ts';
import { CROPS } from '../config/crops.ts';
import type { Field } from '../field/Field.ts';
import { OPS, type OpCtx } from '../field/ops.ts';
import { isObj, clampNum, oneOf } from '../save/sanitize.ts';
import type { CropId, FieldId, OpId } from '../state.ts';
import { FIELDS } from '../world/layout.ts';

/** Field ids in layout order (F1 small .. F8 big). */
export const FIELD_ORDER: FieldId[] = FIELDS.map((f) => f.id);

export type HandMode = 'rest' | 'swap' | 'work' | 'turn' | 'wait' | 'trip';

export interface Hand {
  field: FieldId | null;
  /** Op being worked (null: resting while the crop grows). */
  op: OpId | null;
  mode: HandMode;
  timer: number;
  /** Strip being worked, the one before it (U-turn arc), metres along it, next column. */
  strip: number;
  prev: number;
  pos: number;
  col: number;
  /** Travel direction along the rows (+1 / -1), flips at every turn. */
  dir: number;
  /** Implement width for the current op (read when the op starts). */
  w: number;
  /** The strip under the cursor has been checked for work. */
  checked: boolean;
  passCells: number;
  /** Grain on board. */
  tank: number;
  value: number;
  crop: CropId | null;
  /** The trip's sale has happened. */
  sold: boolean;
  /** Crop picked for the current sowing. */
  sowCrop: CropId;
  /** Lifetime $ this hand made (after wages). */
  earned: number;
  /** No field yet: takes the first one allowed (never a fresh buy). */
  auto: boolean;
}

export const newHand = (field: FieldId | null): Hand => ({
  field, op: null, mode: 'rest', timer: 0, strip: 0, prev: 0, pos: 0, col: 0, dir: 1, w: 4, checked: false, passCells: 0,
  tank: 0, value: 0, crop: null, sold: false, sowCrop: 'wheat', earned: 0, auto: false,
});

/** What the model needs from the game (all closures built once). */
export interface HandEnv {
  width(op: OpId): number;
  speed(op: OpId): number;
  cap(): number;
  tripSecs(f: Field): number;
  /** $ per unit for a crop right now (price modifiers applied). */
  price(crop: CropId): number;
  /** Crop to sow on this field (rotation between the last two crops sown there). */
  chooseCrop(f: Field): CropId;
  yieldMod(f: Field, i: number): number;
}

/** What one step did (reused, no allocation). */
export interface HandOut {
  cells: number;
  units: number;
  op: OpId | null;
  /** Units and gross value sold this step (the pit sale at mid-trip). */
  soldUnits: number;
  soldValue: number;
  soldCrop: CropId | null;
  seedCost: number;
  /** An op just began / the field's op just completed. */
  started: OpId | null;
  finished: OpId | null;
}

export const newOut = (): HandOut => ({ cells: 0, units: 0, op: null, soldUnits: 0, soldValue: 0, soldCrop: null, seedCost: 0, started: null, finished: null });

export function phaseOp(f: Field): OpId | null {
  const p = f.phase();
  return p === 'till' ? 'cultivate' : p === 'seed' ? 'sow' : p === 'harvest' ? 'harvest' : null;
}

/** Field-local size: cells along a row and rows across. */
export const alongLen = (f: Field) => (f.axis === 'x' ? f.w : f.h);
export const acrossLen = (f: Field) => (f.axis === 'x' ? f.h : f.w);
const cellIdx = (f: Field, a: number, r: number) => (f.axis === 'x' ? r * f.w + a : a * f.w + r);
const stripCount = (f: Field, w: number) => Math.max(1, Math.ceil(acrossLen(f) / w));

let envNow: HandEnv | null = null;
const opCtx: OpCtx = { room: 0, crop: 'wheat', units: 0, bumpers: 0, lost: 0, seedCost: 0, yieldMod: (f, i) => (envNow ? envNow.yieldMod(f, i) : 1) };

function stripHasWork(f: Field, op: OpId, s: number, w: number): boolean {
  const o = OPS.get(op);
  if (!o) return false;
  const a1 = alongLen(f);
  const r0 = s * w;
  const r1 = Math.min(acrossLen(f), r0 + w);
  for (let r = r0; r < r1; r++)
    for (let a = 0; a < a1; a++) {
      const i = cellIdx(f, a, r);
      if (f.mask[i] && o.accepts(f, i, opCtx)) return true;
    }
  return false;
}

function startTrip(h: Hand, f: Field, env: HandEnv): void {
  h.mode = 'trip';
  h.timer = env.tripSecs(f);
  h.sold = false;
}

function clearOut(out: HandOut): void {
  out.cells = 0;
  out.units = 0;
  out.op = null;
  out.soldUnits = 0;
  out.soldValue = 0;
  out.soldCrop = null;
  out.seedCost = 0;
  out.started = null;
  out.finished = null;
}

/** Advance one hand by dt seconds on its field. */
export function stepHand(h: Hand, f: Field, env: HandEnv, dt: number, out: HandOut): void {
  clearOut(out);
  envNow = env;
  if (h.mode === 'trip') {
    h.timer -= dt;
    // the grain is sold at the pit half way through the round trip
    if (!h.sold && h.timer <= env.tripSecs(f) * 0.5) {
      h.sold = true;
      out.soldUnits = h.tank;
      out.soldValue = h.value;
      out.soldCrop = h.crop;
      h.tank = 0;
      h.value = 0;
    }
    if (h.timer > 0) return;
    h.mode = 'wait';
    h.timer = 0;
  }
  const op = phaseOp(f);
  // grain on board and nothing (or no room) left to cut: off to the pit first
  if (h.tank > 0.01 && (op !== 'harvest' || h.tank >= env.cap() - 0.01)) {
    startTrip(h, f, env);
    return;
  }
  if (!op) {
    h.op = null;
    h.mode = 'rest';
    return;
  }
  if (op !== h.op) {
    h.op = op;
    h.strip = 0;
    h.prev = 0;
    h.pos = 0;
    h.col = 0;
    h.dir = 1;
    h.checked = false;
    h.passCells = 0;
    h.w = Math.max(1, env.width(op));
    h.mode = 'swap';
    h.timer = CREW.swapSecs;
    if (op === 'sow') h.sowCrop = env.chooseCrop(f);
    out.started = op;
    return;
  }
  if (h.mode === 'rest') {
    h.mode = 'swap';
    h.timer = CREW.swapSecs * 0.5;
  }
  if (h.mode !== 'work') {
    h.timer -= dt;
    if (h.timer > 0) return;
    h.mode = 'work';
  }
  const o = OPS.get(op);
  if (!o) return;
  const n = stripCount(f, h.w);
  if (!h.checked) {
    // strips with nothing to do are skipped (the player may have worked them)
    let s = h.strip;
    opCtx.room = env.cap() - h.tank;
    while (s < n && !stripHasWork(f, op, s, h.w)) s++;
    if (s >= n) {
      // a pass is over: start again from the first strip after a short look round
      h.strip = 0;
      h.prev = 0;
      h.pos = 0;
      h.col = 0;
      h.mode = 'wait';
      h.timer = h.passCells > 0 ? 0.4 : CREW.waitSecs;
      h.passCells = 0;
      return;
    }
    if (s !== h.strip) {
      h.prev = h.strip;
      h.strip = s;
    }
    h.checked = true;
  }
  const len = alongLen(f);
  const r0 = h.strip * h.w;
  const r1 = Math.min(acrossLen(f), r0 + h.w);
  const next = Math.min(len, h.pos + env.speed(op) * dt);
  opCtx.room = env.cap() - h.tank;
  opCtx.crop = h.sowCrop;
  opCtx.units = 0;
  opCtx.bumpers = 0;
  opCtx.lost = 0;
  opCtx.seedCost = 0;
  let cells = 0;
  while (h.col < next && h.col < len) {
    const a = h.dir > 0 ? h.col : len - 1 - h.col;
    for (let r = r0; r < r1; r++) {
      const i = cellIdx(f, a, r);
      if (!f.mask[i] || !o.accepts(f, i, opCtx)) continue;
      o.apply(f, i, opCtx);
      cells++;
    }
    h.col++;
  }
  h.pos = next;
  out.cells = cells;
  out.op = op;
  out.seedCost = opCtx.seedCost;
  h.passCells += cells;
  if (op === 'harvest' && opCtx.units > 0) {
    const crop = f.crop ?? f.lastCrop;
    out.units = opCtx.units;
    h.crop = crop;
    h.tank += opCtx.units;
    h.value += opCtx.units * env.price(crop) * CREW.combo * (1 + f.gradeBonus);
  }
  if (cells > 0 && f.remaining(op) === 0) out.finished = op;
  if (op === 'harvest' && h.tank >= env.cap() - 0.01) {
    startTrip(h, f, env);
    return;
  }
  if (h.pos >= len) {
    // headland U-turn onto the next strip
    h.prev = h.strip;
    h.strip++;
    h.pos = 0;
    h.col = 0;
    h.dir = -h.dir;
    h.checked = false;
    h.mode = h.strip < n ? 'turn' : 'wait';
    h.timer = h.strip < n ? CREW.turnSecs : 0.2;
    if (h.strip >= n) {
      h.strip = 0;
      h.prev = 0;
      h.passCells = 0;
    }
  }
}

/** Where the hand's machine is (field cursor, world space) for its ghost. */
export interface HandPose {
  visible: boolean;
  x: number;
  z: number;
  heading: number;
  /** Implement down (working a strip). */
  down: boolean;
}

export function handPose(h: Hand, f: Field, out: HandPose): void {
  out.visible = false;
  out.down = false;
  if (!h.op || h.mode === 'trip' || h.mode === 'rest') return;
  const len = alongLen(f);
  const across = acrossLen(f);
  const mid = (s: number) => Math.min(across - 0.5, s * h.w + h.w / 2);
  let a: number;
  let r: number;
  let da: number;
  let dr: number;
  if (h.mode === 'turn') {
    // half circle beyond the headland from the old strip onto the new one
    const k = 1 - Math.max(0, h.timer) / CREW.turnSecs;
    const th = k * Math.PI;
    const rs = mid(h.prev);
    const re = mid(h.strip);
    const R = Math.max(1, Math.abs(re - rs) / 2);
    const sg = re >= rs ? 1 : -1;
    // the old direction is the opposite of the new one
    const dPrev = -h.dir;
    const aEnd = dPrev > 0 ? len : 0;
    a = aEnd + dPrev * R * Math.sin(th);
    r = (rs + re) / 2 - sg * R * Math.cos(th);
    da = dPrev * Math.cos(th);
    dr = sg * Math.sin(th);
  } else {
    a = h.dir > 0 ? h.pos : len - h.pos;
    r = mid(h.strip);
    da = h.dir;
    dr = 0;
    out.down = h.mode === 'work';
  }
  if (f.axis === 'x') {
    out.x = f.x0 + a;
    out.z = f.z0 + r;
    out.heading = Math.atan2(da, dr);
  } else {
    out.x = f.x0 + r;
    out.z = f.z0 + a;
    out.heading = Math.atan2(dr, da);
  }
  out.visible = true;
}

/** Status line for the HUD: what the hand is doing now. `pct` is exactly the % in the text. */
export function handStatus(h: Hand, f: Field | null, tripTotal = 0): { icon: string; text: string; pct: number } {
  if (!f) return { icon: h.auto ? '⏳' : '🛏️', text: h.auto ? 'Waiting for a field' : 'Resting', pct: 0 };
  const pc = (p: number) => Math.max(0, Math.min(100, Math.floor(p * 100)));
  if (h.mode === 'trip') {
    // the round trip to the pit: there (selling) and back
    const p = tripTotal > 0 ? pc(1 - h.timer / tripTotal) : 100;
    return { icon: '🚚', text: h.sold ? `Coming back ${p}%` : `To the pit ${p}%`, pct: p / 100 };
  }
  const ph = f.phase();
  if (ph === 'grow') {
    const p = pc(f.progress('grow'));
    return { icon: f.cropDef.icon, text: `Growing ${p}%`, pct: p / 100 };
  }
  const p = pc(f.progress(ph));
  const verb = ph === 'till' ? 'Tilling' : ph === 'seed' ? 'Sowing' : 'Harvesting';
  const icon = ph === 'till' ? '🚜' : ph === 'seed' ? '🌱' : '🌾';
  return { icon, text: `${verb} ${p}%`, pct: p / 100 };
}

// ---- crop rotation and field choice -----------------------------------------

/** Rotate between the last two crops sown on a field (hist[0] = latest). */
export function nextCrop(hist: readonly CropId[], ok: (c: CropId) => boolean): CropId {
  const a = hist[0];
  const b = hist[1];
  if (b && b !== a && CROPS[b] && ok(b)) return b;
  if (a && CROPS[a] && ok(a)) return a;
  if (b && CROPS[b] && ok(b)) return b;
  return 'wheat';
}

/** Remember a sowing: the newest crop first, at most two, no repeats in a row. */
export function pushCrop(hist: CropId[], crop: CropId): void {
  if (hist[0] === crop) return;
  hist.unshift(crop);
  if (hist.length > 2) hist.length = 2;
}

export interface PickOpts {
  /** $ one cycle of the field makes (the hand gets the field worth least). */
  value: Readonly<Record<string, number>>;
  /** Farm clock when each field was bought (fields bought within `freshSecs` are never picked). */
  bought: Readonly<Record<string, number>>;
  now: number;
  freshSecs: number;
  /** Fields the player worked within this many seconds are skipped while another is free. */
  busySecs: number;
}

/**
 * A new hand takes the owned field worth the least per cycle: your big fields stay
 * yours. Never a field bought in the last few minutes; a field you are working right
 * now only when nothing else is free. Ties: the one you worked least recently.
 */
export function pickField(owned: readonly FieldId[], taken: ReadonlySet<string>, last: Readonly<Record<string, number>>, o: PickOpts): FieldId | null {
  const pick = (allowBusy: boolean): FieldId | null => {
    let best: FieldId | null = null;
    let bv = Infinity;
    let bt = Infinity;
    for (const id of owned) {
      if (taken.has(id)) continue;
      const b = o.bought[id];
      if (b !== undefined && o.now - b < o.freshSecs) continue;
      const t = last[id] ?? -1;
      if (!allowBusy && t >= 0 && o.now - t < o.busySecs) continue;
      const v = o.value[id] ?? 0;
      if (v < bv - 1e-6 || (Math.abs(v - bv) <= 1e-6 && t < bt)) {
        best = id;
        bv = v;
        bt = t;
      }
    }
    return best;
  };
  return pick(false) ?? pick(true);
}

// ---- save slice ---------------------------------------------------------------

export interface HandSave {
  field: FieldId | null;
  op: OpId | null;
  strip: number;
  pos: number;
  dir: number;
  w: number;
  tank: number;
  value: number;
  crop: CropId | null;
  sowCrop: CropId;
  earned: number;
  /** Waiting for a field it may take (hired while every field was fresh or taken). */
  auto?: boolean;
}

export interface CrewSlice {
  hands: HandSave[];
  /** Night Shift track level (offline hours). */
  night: number;
  /** Farm clock when you last worked each field yourself. */
  last: Record<string, number>;
  /** Last two crops sown per field (newest first). */
  hist: Record<string, CropId[]>;
  /** Offline coins not collected yet (the card shows them again). */
  pending: number;
  /** One-time hints shown (bits). */
  hints: number;
  /** Lifetime crew earnings. */
  earned: number;
  /** Farm clock when each field was bought (a fresh buy is never handed to a new hand). */
  bought: Record<string, number>;
}

export const crewDefault = (): CrewSlice => ({ hands: [], night: 0, last: {}, hist: {}, pending: 0, hints: 0, earned: 0, bought: {} });

const OPS_OK: OpId[] = ['cultivate', 'sow', 'harvest'];

export function sanitizeCrew(raw: unknown, maxHands: number): CrewSlice {
  const o = isObj(raw) ? raw : {};
  const out = crewDefault();
  const ids = new Set<string>(FIELD_ORDER);
  const cropOk = (v: unknown): v is CropId => typeof v === 'string' && !!CROPS[v];
  const used = new Set<string>();
  if (Array.isArray(o.hands)) {
    for (const x of o.hands.slice(0, maxHands)) {
      const v = isObj(x) ? x : {};
      let field = typeof v.field === 'string' && ids.has(v.field) ? (v.field as FieldId) : null;
      // two hands never share a field
      if (field && used.has(field)) field = null;
      if (field) used.add(field);
      out.hands.push({
        field,
        op: typeof v.op === 'string' && OPS_OK.includes(v.op) ? v.op : null,
        strip: clampNum(v.strip, 0, 64, true, 0),
        pos: clampNum(v.pos, 0, 128, false, 0),
        dir: oneOf<number>(v.dir, [1, -1], 1),
        w: clampNum(v.w, 1, 32, false, 4),
        tank: clampNum(v.tank, 0, 1e9, false, 0),
        value: clampNum(v.value, 0, 1e15, false, 0),
        crop: cropOk(v.crop) ? v.crop : null,
        sowCrop: cropOk(v.sowCrop) ? v.sowCrop : 'wheat',
        earned: clampNum(v.earned, 0, 1e15, false, 0),
        auto: !field && v.auto === true,
      });
    }
  }
  out.night = clampNum(o.night, 0, CREW.offline.maxLevel, true, 0);
  if (isObj(o.last)) for (const [k, v] of Object.entries(o.last)) if (ids.has(k)) out.last[k] = clampNum(v, -1, 1e12, false, -1);
  if (isObj(o.hist))
    for (const [k, v] of Object.entries(o.hist)) {
      if (!ids.has(k) || !Array.isArray(v)) continue;
      const list = v.filter(cropOk).slice(0, 2);
      if (list.length) out.hist[k] = list;
    }
  out.pending = clampNum(o.pending, 0, 1e15, false, 0);
  out.hints = clampNum(o.hints, 0, 1 << 20, true, 0);
  out.earned = clampNum(o.earned, 0, 1e15, false, 0);
  if (isObj(o.bought)) for (const [k, v] of Object.entries(o.bought)) if (ids.has(k)) out.bought[k] = clampNum(v, 0, 1e12, false, 0);
  return out;
}

export function handFromSave(s: HandSave): Hand {
  const h = newHand(s.field);
  h.op = s.op;
  h.strip = s.strip;
  h.prev = s.strip;
  h.pos = s.pos;
  h.col = Math.ceil(s.pos);
  h.dir = s.dir;
  h.w = s.w;
  h.tank = s.tank;
  h.value = s.value;
  h.crop = s.crop;
  h.sowCrop = s.sowCrop;
  h.earned = s.earned;
  h.auto = !!s.auto && !s.field;
  // a short "getting going" beat on load; grain on board goes to the pit first
  h.mode = 'swap';
  h.timer = 1;
  h.checked = false;
  return h;
}

export function handToSave(h: Hand): HandSave {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { field: h.field, op: h.op, strip: h.strip, pos: r2(h.pos), dir: h.dir, w: h.w, tank: r2(h.tank), value: r2(h.value), crop: h.crop, sowCrop: h.sowCrop, earned: r2(h.earned), ...(h.auto ? { auto: true } : {}) };
}
