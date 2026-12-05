// Haul module (DESIGN §16 "haul"): Hauler truck + tipper trailer, Grain Silo and
// Rail Depot. Pure data + formulas; every number here is a tuning knob.
import type { MoveParams } from './vehicles.ts';

/** Module colours (kept here so the M1 palette stays untouched). */
export const HAUL_PAL = {
  truck: 0x8e7cc3,
  truckDark: 0x6f5ea6,
  truckLight: 0xb3a5e0,
  grille: 0x4a4458,
  silo: 0xc9d3dc,
  siloRib: 0xa9b5c1,
  siloRoof: 0x8f9cab,
  hazard: 0xffc93c,
  hazardDark: 0x3a3d45,
  rail: 0x7d848c,
  sleeper: 0x6b4a2e,
  ballast: 0xb3ab9c,
  loco: 0x2f8f83,
  locoDark: 0x236d64,
  wagon: 0xd98b4a,
  wagonDark: 0xb06c33,
  gravel: 0xd9c7a3,
  beacon: 0xffe27a,
  zone: 0xfff3a0,
  zoneHot: 0x9be15d,
} as const;

/** Farm levels that unlock each part. The pads show (locked) two levels before. */
export const HAUL_UNLOCK = { truck: 7, silo: 7, depot: 13, teaser: 2 };

export const TRUCK = {
  price: 15000,
  /** Road speed 14 m/s (DESIGN §4.3); `workSpeed` is unused (no implement). */
  move: { roadSpeed: 14, workSpeed: 6.5, turn: 11, maxYaw: 7.5, pivot: 1.8 } as MoveParams,
  /** Off the dirt roads (grass) and inside a field: the truck is a road machine. */
  grassSpeed: 10,
  fieldSpeed: 6.5,
  camDist: 23,
  /** Origin = middle of the rear tandem; front axle ahead of it. */
  frontAxle: 3.6,
  tandem: 0.62,
  frontWheelR: 0.62,
  rearWheelR: 0.62,
  track: 1.95,
  /** Hitch behind the rear tandem. */
  hitchBack: 1.55,
  colliders: [-0.4, 1.6, 3.6],
  colliderR: 1.25,
  /** Body span (back..front, m from the origin) that counts as "on a pad". */
  padSpan: [-1.6, 4.6] as const,
  /** Air-brake hiss when stopping from at least this speed. */
  brakeFrom: 4.5,
};

export const TRAILER = {
  /** Drawbar: hitch to the trailer axle centre (the M1 tipper mesh is built for 3.2). */
  drawbar: 3.2,
  /** Lateral grip 0.85: the trailer keeps 15% of its sideways slide per 0.1 s, so it drifts a little. */
  grip: 0.85,
  wheelR: 0.55,
  axleSpread: 0.62,
  /** Bed span along the trailer (m from its axle): back..front. */
  span: [-2.2, 2.2] as const,
  /** Combine unload target around the bed centre (the tank adds its 3.5 m reach). */
  sinkRadius: 1.4,
  /** Tipping: bed raise time, then a full trailer empties in `unloadSecs`. */
  tipSecs: 0.7,
  unloadSecs: 3,
  /** Max bed angle (rad). */
  tipAngle: 0.75,
  /** The truck must crawl slower than this (+0.3) to tip, like the combine's auger. */
  crawl: 2.7,
  /** Parked trucks receive grain only below this speed. */
  receiveSpeed: 0.6,
};

/** Trailer capacity per Tipper level: 2,400 x 1.5^L (about 2.5 combine tanks at L7). */
export const trailerCap = (level: number) => Math.round(2400 * Math.pow(1.5, level));

export const TIPPER = {
  id: 'tipper',
  name: 'Tipper',
  icon: '🚚',
  max: 5,
  costs: [14000, 32000, 70000, 150000, 320000],
};
export const tipperCost = (level: number) => TIPPER.costs[Math.min(level, TIPPER.costs.length - 1)];

export const SILO = {
  buildPrice: 12000,
  /** Upgrade levels after the build: capacity 2,000 x 2^L. */
  max: 4,
  costs: [20000, 45000, 100000, 220000],
  /** Farm level each upgrade needs (index = the level bought): the last two wait for L13/L15. */
  gate: [0, 0, 0, 13, 15],
  /** A full silo sells out in about this long (never slower than `minRate` units/s). */
  sellSecs: 60,
  minRate: 25,
  /** A selling run starts only while the market factor (demand x hot) is at least base (x this, for rounding)... */
  baseEps: 0.999,
  /** ...and keeps going until it drops below this (a real slump), so its own sales never stall it. */
  holdAt: 0.9,
  /** Silo sales move market demand at this weight (a full silo must not floor a crop for minutes). */
  demandWeight: 0.25,
  intakeRadius: 2.2,
  /** Bin height for level L: tall and getting taller. */
  binH: (level: number) => 7 + 2.4 * level,
  binR: 3.3,
};
export const siloCap = (level: number) => Math.round(2000 * Math.pow(2, level));
export const siloCost = (level: number) => SILO.costs[Math.min(level, SILO.costs.length - 1)];
/** Farm level needed to buy silo upgrade `level` (1..max). */
export const siloGate = (level: number) => SILO.gate[Math.max(0, Math.min(level, SILO.gate.length - 1))];

export const DEPOT = {
  buildPrice: 120000,
  /** A freight train holds this many units; a full train pays a freight bonus and departs. */
  trainUnits: 4000,
  bonus: 0.1,
  /** Train trip: roll out, away, roll back in. */
  departSecs: 5,
  awaySecs: 6,
  arriveSecs: 5,
  intakeRadius: 2.4,
};

/** Fixed spots in and around the reserved plots (truckGarage, silo, railDepot). */
export const HAUL_SITES = {
  garage: {
    truck: { x: 44, z: 55.5, heading: Math.PI },
    buyPad: { x: 44, z: 47.5 },
    tipperPad: { x: 50.5, z: 47.5 },
    lot: { x0: 38.5, x1: 50.5, z0: 50, z1: 62 },
  },
  silo: {
    bin: { x: 46.5, z: 41 },
    leg: { x: 42.2, z: 41.2 },
    grate: { x: 40.6, z: 36.6 },
    pad: { x: 51, z: 33.5 },
  },
  depot: {
    grate: { x: -35, z: -89.6 },
    pad: { x: -27, z: -85 },
    railZ: -95.5,
    railX0: -134,
    railX1: -23,
    /** Locomotive nose when the train stands at the platform. */
    stopX: -26,
    /** Dirt spur from the north road to the hopper. */
    spur: { ax: -1, az: -90, bx: -37, bz: -90, w: 4 },
    hut: { x: -46, z: -88.5 },
    spout: { x: -38.6, z: -95.5 },
  },
};

/** Value bookkeeping in "base" money: what the load is worth at base prices. */
export const priceRatio = (price: number, base: number) => (base > 0 ? price / base : 1);
