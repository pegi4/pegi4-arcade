// Agronomy module (DESIGN §16 M2 "agronomy"): weeds, the Sprayer, the Spreader, crop
// rotation and Sunflower. Pure data; systems/agronomy.ts and field/agronomy.ts use it.
import type { CropDef } from './crops.ts';
import type { UnlockDef } from './levels.ts';

/** Weeds (L4): blobs appear on an unsprayed growing field and spread until harvest. */
export const WEEDS = {
  level: 4,
  /** Field growth (oldest cell) at which the blobs appear. */
  onset: 0.3,
  /** Share of the field's cells that get weeds at onset. */
  start: 0.2,
  /** Share of the field's cells that turn weedy per real-time minute. */
  spreadPerMin: 0.05,
  /** Spreading stops at this share of the field. */
  max: 0.6,
  /** Yield of a weedy cell. */
  yield: 0.4,
  /** Value-noise blob size (m). */
  blob: 5.5,
  /** Chance a spreading step starts a new blob instead of growing one. */
  newBlob: 0.1,
};

/** Sprayer (L4, $3k): 12 m booms that unfold over 0.8 s; clears weeds and protects until harvest. */
export const SPRAYER = {
  level: 4,
  price: 3000,
  width: 12,
  /** Boom line behind the tractor's rear axle (m). */
  back: 2.5,
  unfoldSecs: 0.8,
};

/** Spreader (L9): fertilizer for x1.3 yield at $0.60 a cell; the soil darkens. */
export const SPREADER = {
  level: 9,
  price: 25000,
  width: 12,
  back: 2.1,
  costPerCell: 0.6,
  yield: 1.3,
  /** The rack offers it while less than this share of a growing field is fertilized. */
  offerBelow: 0.5,
};

/** Crop rotation (from L3, when there is a second crop to rotate to). */
export const ROTATION = {
  level: 3,
  /** A different crop than the last cycle's. */
  bonus: 0.1,
  /** The same crop this many cycles in a row tires the soil... */
  tiredAt: 3,
  tired: -0.2,
  // ...and fertilizer cancels it (cell by cell).
};

/** Colours of this module (kept here so palette.ts stays the M1 owner's file). */
export const AG_PAL = {
  weedLeaf: 0x5d8a3a,
  weedLeafDark: 0x48702c,
  weedFlower: 0xb45be0,
  weedFlowerDeep: 0x8a3fc0,
  weedMist: 0xc9a2ff,
  tank: 0xf3f7f8,
  tankBand: 0x7cc6d9,
  frame: 0x3a6aa3,
  frameDark: 0x2d5582,
  boom: 0x9aa7b4,
  nozzle: 0x3a3d45,
  mist: 0xe4f6ff,
  hopper: 0xf08ab0,
  hopperDark: 0xd0668f,
  granule: 0xfff4f8,
  disc: 0x5e6670,
  shedWall: 0xf6ecd4,
  shedRoof: 0x5f9ec7,
  shedRoofDark: 0x4a84ab,
  shedTrim: 0xfff3d6,
  drumA: 0x6cc4a1,
  drumB: 0xf3b54a,
  drumC: 0xb48ae0,
  glow: 0xc26bff,
  sunYoung: 0x6abf46,
  sunRipe: 0xf2b630,
  sunOver: 0x8d6a34,
  sunPetal: 0xffd52a,
};

/**
 * Sunflower (L9). Tuned on the M1 crop curve (slower crops pay more per cell, a little
 * less per second): 360 s, 1.2 units x $8, $3 seed -> $6.6 net a cell, about what corn
 * makes per second but the best per cell (fewest trips on a big farm).
 * Heads turn toward the sun: the crop shader rotates the tuft about its stem.
 */
export const SUN_DIR = { value: new Float32Array([-0.38, 0.84, 0.39]) };

export const SUNFLOWER: CropDef = {
  id: 'sunflower',
  name: 'Sunflower',
  icon: '🌻',
  level: 9,
  growSecs: 360,
  yield: 1.2,
  price: 8,
  seed: 3,
  young: AG_PAL.sunYoung,
  ripe: AG_PAL.sunRipe,
  over: AG_PAL.sunOver,
  accent: AG_PAL.sunPetal,
  accentFrom: 0.55,
  accentTo: 99,
  height: 1.9,
  shader: {
    head: `
uniform vec3 uSunDir;
`,
    // undo this instance's random yaw and turn the head (built facing +z) toward the
    // sun's azimuth, with a slow nod; normals turn with it
    body: `
{
  vec2 ix = instanceMatrix[0].xz;
  float yawI = atan(-ix.y, ix.x);
  float yawS = atan(uSunDir.x, uSunDir.z);
  float a = yawS - yawI + sin(uTime * 0.6 + aSow * 1.7) * 0.12;
  float ca = cos(a);
  float sa = sin(a);
  transformed.xz = vec2(transformed.x * ca + transformed.z * sa, -transformed.x * sa + transformed.z * ca);
  #ifndef FLAT_SHADED
  vec3 on = objectNormal;
  on.xz = vec2(on.x * ca + on.z * sa, -on.x * sa + on.z * ca);
  mat3 im = mat3(instanceMatrix);
  on /= vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
  vNormal = normalize(normalMatrix * (im * on));
  #endif
}
`,
    uniforms: { uSunDir: SUN_DIR },
  },
};

export const AG_UNLOCKS: UnlockDef[] = [
  { level: ROTATION.level, id: 'agro:rotation', label: `Crop rotation +${Math.round(ROTATION.bonus * 100)}% 🔄` },
  { level: SPRAYER.level, id: 'agro:sprayer', label: 'Sprayer 🧪 • weeds sprout!' },
  { level: SUNFLOWER.level, id: 'crop:sunflower', label: 'Sunflower seed 🌻' },
  { level: SPREADER.level, id: 'agro:spreader', label: `Spreader: x${SPREADER.yield} yield 🌱` },
];

/** One-time hint bits in the agronomy slice's `seen`. */
export const AG_HINT = {
  rotation: 1,
  weedsUnlocked: 2,
  firstWeeds: 4,
  sunflower: 8,
  tired: 16,
  sprayerBought: 32,
  spreaderBought: 64,
  firstSpray: 128,
};

/** How often the HUD hint and weed badges refresh (s). */
export const AG_HUD_SECS = 0.2;
