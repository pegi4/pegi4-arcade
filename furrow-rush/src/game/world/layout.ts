// The whole map as pure data (DESIGN §12.2). Field sizes here are the source of
// truth (saves never carry dimensions). M2 modules build only inside their PLOTS.
import type { FieldId } from '../state.ts';

export type Shape = 'rect' | 'rounded' | 'L';

export interface FieldLayout {
  id: FieldId;
  x0: number;
  z0: number;
  w: number;
  h: number;
  /** Rows run along this world axis. */
  axis: 'x' | 'z';
  shape: Shape;
  gate: { x: number; z: number };
  rack: { x: number; z: number; rot: number };
  pad: { x: number; z: number };
}

export const FIELDS: FieldLayout[] = [
  { id: 'F1', x0: -22, z0: 6, w: 16, h: 12, axis: 'x', shape: 'rect', gate: { x: -14, z: 18 }, rack: { x: -20, z: 21.5, rot: 0 }, pad: { x: -14, z: 21.5 } },
  { id: 'F2', x0: 6, z0: 2, w: 20, h: 16, axis: 'x', shape: 'rect', gate: { x: 16, z: 18 }, rack: { x: 22, z: 21.5, rot: 0 }, pad: { x: 16, z: 21.5 } },
  { id: 'F3', x0: -62, z0: -2, w: 28, h: 20, axis: 'x', shape: 'rect', gate: { x: -48, z: 18 }, rack: { x: -54, z: 21.5, rot: 0 }, pad: { x: -48, z: 21.5 } },
  { id: 'F4', x0: 40, z0: -10, w: 32, h: 28, axis: 'x', shape: 'rect', gate: { x: 56, z: 18 }, rack: { x: 62, z: 21.5, rot: 0 }, pad: { x: 56, z: 21.5 } },
  { id: 'F5', x0: -50, z0: -50, w: 40, h: 32, axis: 'x', shape: 'rounded', gate: { x: -10, z: -34 }, rack: { x: -6.5, z: -41, rot: Math.PI / 2 }, pad: { x: -5.5, z: -34 } },
  { id: 'F6', x0: 10, z0: -56, w: 48, h: 36, axis: 'x', shape: 'L', gate: { x: 10, z: -38 }, rack: { x: 6.5, z: -45, rot: -Math.PI / 2 }, pad: { x: 5.5, z: -38 } },
  { id: 'F7', x0: -126, z0: -40, w: 56, h: 40, axis: 'x', shape: 'rect', gate: { x: -98, z: 0 }, rack: { x: -92, z: 3.5, rot: 0 }, pad: { x: -98, z: 4 } },
  { id: 'F8', x0: 16, z0: -124, w: 64, h: 48, axis: 'x', shape: 'rect', gate: { x: 16, z: -100 }, rack: { x: 12, z: -107, rot: -Math.PI / 2 }, pad: { x: 9, z: -100 } },
];

export const FIELD_BY_ID = Object.fromEntries(FIELDS.map((f) => [f.id, f])) as Record<FieldId, FieldLayout>;

/** 0 = no cell (rounded corners, L-shapes). */
export function buildMask(f: FieldLayout): Uint8Array {
  const m = new Uint8Array(f.w * f.h).fill(1);
  if (f.shape === 'rounded') {
    const r = 7;
    for (let z = 0; z < f.h; z++)
      for (let x = 0; x < f.w; x++) {
        const cx = x + 0.5 < r ? r : x + 0.5 > f.w - r ? f.w - r : x + 0.5;
        const cz = z + 0.5 < r ? r : z + 0.5 > f.h - r ? f.h - r : z + 0.5;
        if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > r * r) m[z * f.w + x] = 0;
      }
  } else if (f.shape === 'L') {
    for (let z = 0; z < f.h; z++) for (let x = 0; x < f.w; x++) if (x >= f.w / 2 && z < f.h / 2) m[z * f.w + x] = 0;
  }
  return m;
}

export interface RoadSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
}

export const ROADS: RoadSeg[] = [
  { ax: -100.5, az: 26, bx: 76, bz: 26, w: 5 },
  { ax: 0, az: 28, bx: 0, bz: -102.5, w: 5 },
  { ax: -14, az: 26, bx: -14, bz: 18.5, w: 4 },
  { ax: 16, az: 26, bx: 16, bz: 18.5, w: 4 },
  { ax: -48, az: 26, bx: -48, bz: 18.5, w: 4 },
  { ax: 56, az: 26, bx: 56, bz: 18.5, w: 4 },
  { ax: 0, az: -34, bx: -10, bz: -34, w: 4 },
  { ax: 0, az: -38, bx: 10, bz: -38, w: 4 },
  { ax: -98, az: 26, bx: -98, bz: 0.5, w: 4 },
  { ax: 0, az: -100, bx: 16, bz: -100, w: 4 },
];

/** Gravel yard. */
export const YARD = { x0: -20, z0: 29, x1: 37, z1: 62 };

export const PIT = { x: 8, z: 36, w: 7, d: 4 };
/** Painted "park alongside" lanes on both long sides of the pit. */
export const PIT_LANE = { gap: 1.2, w: 3.2 };
/** Market stall east of the pit: beside it on screen, never in front of it or on a route. */
export const STALL = { x: 17.5, z: 36 };
export const BARN = { x: -10, z: 47, w: 11, d: 9 };
/** Pads in an open row (reachable from the pit side); the shed stands at the east end. */
export const WORKSHOP = { pads: [{ x: 4, z: 48 }, { x: 11, z: 48 }, { x: 18, z: 48 }, { x: 25, z: 48 }], shed: { x0: 30, x1: 35.5, z0: 43, z1: 53 } };
/** North of Home Patch: 12 m clear of F1 and F5 headlands and behind F1 from the camera. */
export const WINDMILL = { x: -14, z: -6 };
export const SPAWN = {
  combine: { x: -3, z: 8, heading: -Math.PI / 2 },
  tractor: { x: -16.5, z: 22, heading: Math.PI },
};

export const MAP = { half: 128 };

export const CREEK: Array<[number, number]> = [
  [-140, 80], [-90, 74], [-50, 78], [-10, 72.5], [30, 77], [70, 71], [110, 76], [140, 73],
];
export const CREEK_W = 6;
export const BRIDGE = { x: -10, z: 72.5 };

/** Reserved for M2 modules. Each is a lot with a footprint and pad slots. */
export interface Plot {
  x: number;
  z: number;
  w: number;
  d: number;
  pads: Array<{ x: number; z: number }>;
}

const plot = (x: number, z: number, w: number, d: number): Plot => ({ x, z, w, d, pads: [{ x: x, z: z - d / 2 - 2.5 }, { x: x + 5, z: z - d / 2 - 2.5 }] });

export const PLOTS = {
  bunkhouse: plot(-30, 40, 10, 8),
  baleBarn: plot(-30, 55, 12, 9),
  silo: plot(44, 40, 10, 10),
  truckGarage: plot(44, 55, 12, 9),
  railDepot: plot(-40, -92, 20, 10),
  orderBoard: plot(-6, 33, 3, 2),
  contractGate: plot(27, 33, 6, 4),
  chemShed: plot(-60, 42, 10, 8),
  almanac: plot(-19, 67, 6, 5),
  weatherVane: plot(31, 67, 4, 4),
  spare1: plot(64, 42, 12, 12),
  spare2: plot(-78, 42, 12, 12),
} satisfies Record<string, Plot>;
export type PlotName = keyof typeof PLOTS;

/** Road graph for the dashed tutorial path. */
export const NODES: Array<[number, number]> = [
  [0, 32], // 0 yard entry
  [8, 36], // 1 pit
  [14, 45], // 2 workshop
  [0, 26], // 3 junction
  [-14, 26], [16, 26], [-48, 26], [56, 26], [-98, 26], // 4..8 main road
  [-14, 18], [16, 18], [-48, 18], [56, 18], [-98, 0], // 9..13 gates F1 F2 F3 F4 F7
  [0, -34], [0, -38], [0, -100], // 14..16 north road
  [-10, -34], [10, -38], [16, -100], // 17..19 gates F5 F6 F8
];
export const EDGES: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 2], [0, 3],
  [3, 4], [4, 6], [6, 8], [3, 5], [5, 7],
  [4, 9], [5, 10], [6, 11], [7, 12], [8, 13],
  [3, 14], [14, 15], [15, 16],
  [14, 17], [15, 18], [16, 19],
];

export function onRoad(x: number, z: number): boolean {
  if (x >= YARD.x0 && x <= YARD.x1 && z >= YARD.z0 && z <= YARD.z1) return true;
  for (const r of ROADS) {
    const dx = r.bx - r.ax;
    const dz = r.bz - r.az;
    const l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / l2));
    const px = r.ax + dx * t - x;
    const pz = r.az + dz * t - z;
    if (px * px + pz * pz < (r.w / 2 + 0.4) ** 2) return true;
  }
  return false;
}
