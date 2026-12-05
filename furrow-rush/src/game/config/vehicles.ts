// Speeds, turning, camera and implement geometry (DESIGN §2.2, §4).

export interface MoveParams {
  roadSpeed: number;
  workSpeed: number;
  /** Heading approach rate (1/s) and max angular speed (rad/s): see kinematics.ts. */
  turn: number;
  maxYaw: number;
  /** Turn pivot, metres along the heading from the vehicle origin (its body centre). */
  pivot: number;
}

/** Back Stack-style driving (DESIGN §2.2): the machine goes where the thumb points. */
export const MOVE = {
  /** Speed approach rate while the stick asks for more (90% of top speed in ~0.23 s). */
  accel: 10,
  /** Easing down while still steering (lighter stick, hard turn). */
  slow: 8,
  /** Releasing the stick: exponential rate plus a linear floor (m/s²): stopped in ~0.2 s. */
  release: 16,
  stopLinear: 4,
  /** A hard turn (heading error between these) takes at most `turnSlow` off the speed. */
  turnSlow: 0.3,
  slowFrom: (80 * Math.PI) / 180,
  slowTo: (130 * Math.PI) / 180,
  /** A near-reversal (between these) takes a further `flipSlow` off: a full-speed U-turn stays tight. */
  flipSlow: 0.45,
  flipFrom: (140 * Math.PI) / 180,
  flipTo: (170 * Math.PI) / 180,
  /** ...and swings round up to this share faster (never past pivotYaw). */
  flipYaw: 0.35,
  /** Below pivotFrom m/s (fading out by pivotTo) the machine pivots first: speed asked x cos(error), turn up to pivotYaw rad/s. */
  pivotFrom: 1,
  pivotTo: 2.5,
  pivotYaw: 14,
  /** Stick magnitude below this is "no input". */
  steerFrom: 0.02,
  /** A reversal this close to 180° keeps turning the way it already turns. */
  flipHold: (165 * Math.PI) / 180,
  dtMax: 0.1,
  /** The top speed (work, road, terrain) eases to a new cap at this rate (1/s): ~0.8 s, never a yank. */
  capRate: 3,
} as const;

export const TRACTOR = {
  move: { roadSpeed: 9, workSpeed: 5, turn: 12, maxYaw: 8.5, pivot: 1.1 } as MoveParams,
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
  move: { roadSpeed: 6.5, workSpeed: 4.2, turn: 11, maxYaw: 8, pivot: -1.5 } as MoveParams,
  camDist: 25,
  /** Vehicle origin is the front axle; it turns about its body centre (`move.pivot`). */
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

/** Invisible helpers only: nothing here ever steers for the player or refuses to work. */
export const ASSIST = {
  /** Tool racks still swap within this of the field just worked. */
  rackReach: 8,
  /** Body span along the heading (m from the pivot, back..front) that counts as "on a pad". */
  padSpan: { combine: [-3.4, 1.4], tractor: [-1.8, 1.4] } as Record<string, readonly [number, number]>,
  /** Implements stay down while work lies this far ahead of the line (m). */
  lookAhead: 0.9,
  /** Working line is forgiving by this much on each end. */
  inflate: 0.35,
  lowerSpeed: 0.5,
  /** Grading: sweeps while turning faster than this (rad/s) count less, nothing past from+span. */
  gradeTurnFrom: 1.2,
  gradeTurnSpan: 2.5,
  /** Stuck this long shoving a pinned parked machine: drive through it until clear. */
  jamSecs: 0.6,
  swapSecs: 0.45,
  /** Pause after a field is done before the rack swaps the tool (the banner, then straight on). */
  swapDelay: 0.3,
  camSwapSecs: 0.6,
  /** Work speed holds anywhere within this of a field that still has work for the machine (m). */
  workNear: 6,
  /** The implement only lifts (clunk, shake) after this long with no work ahead (s). */
  liftHold: 0.15,
  /** A trailed tool or trailer never folds further than this against the machine pulling it (rad). */
  maxFold: (75 * Math.PI) / 180,
  /** Towed tools ease toward the tractor's heading at this rate (1/s) on top of the tractrix: lined up ~1 m after a turn. */
  hitchStiff: 5,
};

export const COLLIDE = {
  cell: 8,
  /** Bumping the parked machine shoves it this share of the overlap (the rest slides the driver round it). */
  shove: 0.5,
  /** A hit going into the collider faster than this (m/s) thonks and keeps `hitKeep` of the speed. */
  hardHit: 3,
  hitKeep: 0.6,
  trauma: 0.15,
  /** Pinned this long between thin props with the stick held: pass through them for `slipSecs`. */
  wedgeSecs: 0.4,
  slipSecs: 0.8,
};
