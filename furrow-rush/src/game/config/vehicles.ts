// Speeds, turning, camera and implement geometry (DESIGN §2.2, §4).

export interface MoveParams {
  roadSpeed: number;
  workSpeed: number;
  turnRadius: number;
  maxYaw: number;
}

export const MOVE = {
  accel: 7,
  brake: 12,
  coast: 6,
  /** Releasing the stick stops in ~0.4-0.6 s. */
  release: 16,
  minTurn: 0.8,
  dtMax: 0.1,
  /** Beyond this the vehicle swings round in a tight arc at 40% speed. */
  swingAngle: (110 * Math.PI) / 180,
  swingSpeed: 0.4,
  /** ...but never faster than this, so a swing stays tight. */
  swingMax: 1.8,
  /** Below `tightBelow` m/s the turn radius shrinks toward `tightRadius` (no orbiting pads). */
  tightRadius: 1.5,
  tightBelow: 2,
  tightBlend: 3.5,
} as const;

export const TRACTOR = {
  move: { roadSpeed: 9, workSpeed: 5, turnRadius: 3.5, maxYaw: 1.9 } as MoveParams,
  camDist: 21,
  /** Vehicle origin is the rear axle. */
  frontAxle: 2.3,
  rearWheelR: 0.95,
  frontWheelR: 0.6,
  track: 1.7,
  /** Mounted cultivator working line behind the rear axle. */
  cultivatorBack: 2.0,
  /** Trailed seeder: hitch point behind the rear axle and drawbar length. */
  hitchBack: 1.3,
  seederLen: 2.6,
  colliders: [0, 1.6, 3.0],
  colliderR: 1.2,
  spring: { k: 60, c: 8 },
};

export const COMBINE = {
  move: { roadSpeed: 6.5, workSpeed: 4.2, turnRadius: 5, maxYaw: 1.4 } as MoveParams,
  camDist: 25,
  /** Vehicle origin is the front axle (the pivot): the tail swings out. */
  rearAxle: -3.4,
  frontWheelR: 1.0,
  rearWheelR: 0.65,
  track: 2.2,
  /** Header cutting line ahead of the front axle. */
  headerFwd: 2.4,
  colliders: [0.6, -1.4, -3.4],
  colliderR: 1.5,
};

/** Implement and header width per upgrade tier. M2 may extend these arrays. */
/** Implement widths per Header/Toolbar level; 14 and 16 m are the late-game tiers (L14/L16). */
export const WIDTHS = [4, 6, 8, 10, 12, 14, 16];

/** Engine: +6% work and road speed per level. */
export const engineMult = (level: number) => 1 + 0.06 * level;

export const ASSIST = {
  /** Row magnet engages within this of the row axis and lets go past `release`. */
  magnetIn: (14 * Math.PI) / 180,
  magnetOut: (25 * Math.PI) / 180,
  magnetRate: 4,
  slideMax: 0.8,
  slideSpeed: 1.2,
  /** Headland U-turn: stick flicked this far from travel. */
  uturnAngle: (120 * Math.PI) / 180,
  uturnSecs: 0.9,
  uturnMinR: 1.5,
  /** When the next strips are already worked, swing up to this many strip widths over. */
  uturnMaxLanes: 3,
  /** Keyhole: the line comes back in this far outside the edge. */
  reenter: 0.3,
  /** A flick this close (m) before the edge already counts. */
  earlyFlick: 1.5,
  /** The line may be at most this far past the edge (m), and lifted at most this long (s), for a flick to still turn. */
  uturnLate: 9,
  flickWindow: 2,
  /** Straight run before the arc may exceed the implement offset by at most this (m). */
  uturnMaxRun: 3,
  /** The travel heading must be this close to the row axis to plan a U-turn. */
  uturnAxis: (30 * Math.PI) / 180,
  /** No new U-turn for this long after one ends, nor before this much work (m) on the strip. */
  uturnCooldown: 1,
  uturnMinWork: 4,
  /** Inside a field the implement only lowers within this of the row axis (or with the magnet on)... */
  lowerAngle: (30 * Math.PI) / 180,
  /** ...and once down stays down within this. */
  stayAngle: (60 * Math.PI) / 180,
  /** Tool racks still swap within this of the field just worked. */
  rackReach: 8,
  /** Soft pull onto a pay pad: below this speed, within this reach. */
  pullSpeed: 2,
  pullReach: 2.5,
  pullRate: 3,
  /** Body span along the heading (m from the pivot, back..front) that counts as "on a pad". */
  padSpan: { combine: [-3.4, 1.4], tractor: [-1.8, 1.4] } as Record<string, readonly [number, number]>,
  /** Implements stay down while work lies this far ahead of the line (m). */
  lookAhead: 0.9,
  /** Working line is forgiving by this much on each end. */
  inflate: 0.35,
  lowerSpeed: 0.5,
  /** Stuck this long shoving a pinned parked machine: drive through it until clear. */
  jamSecs: 0.6,
  swapSecs: 0.45,
  camSwapSecs: 0.6,
};

export const COLLIDE = {
  cell: 8,
  /** Bumping the parked machine shoves it this share of the overlap (the rest stops the driver). */
  shove: 0.65,
  /** The driver crawls at most this fast while shoving. */
  shoveSpeed: 2.2,
  bounce: 0.3,
  trauma: 0.15,
};
