// Sky module numbers (DESIGN §16 "sky"): the 8-minute day tint, weather events,
// storms with hail, and crows. Pure data (no three.js) so tools/sim reads it too.

export type WeatherKind = 'rain' | 'heat' | 'golden' | 'storm';
export const WEATHER_KINDS: readonly WeatherKind[] = ['rain', 'heat', 'golden', 'storm'];

/** Gentle day tint: noon light to golden hour and back, never night. */
export const DAY = {
  secs: 480,
  /** Day phase (0..1) of the golden-hour peak and its half width. */
  goldenAt: 0.78,
  goldenWidth: 0.15,
  sunNoon: 0xfff0d0,
  sunGolden: 0xffd9a8,
  hemiNoon: 0xdff4ff,
  hemiGolden: 0xffe6c8,
  sunIntensity: 2.6,
  hemiIntensity: 1.3,
  /** Golden hour is a touch warmer and lower: the sun dims this much at the peak. */
  goldenDim: 0.08,
};

export interface WeatherDef {
  kind: WeatherKind;
  name: string;
  icon: string;
  /** Share of events (storms only from STORM.level). */
  weight: number;
  /** Seconds the event lasts once it hits. */
  secs: number;
  /** Short effect line on the forecast pill. */
  effect: string;
  /** One-time explainer the first time this weather is forecast. */
  hint: string;
  /** Light at full strength. */
  sun: number;
  sunI: number;
  hemi: number;
  hemiI: number;
  /** Scene background / fog tint. */
  sky: number;
}

export const WEATHER = {
  level: 5,
  /** 6 to 10 minutes between events. */
  gapMin: 360,
  gapMax: 600,
  /** The first event after weather unlocks comes quickly, so the player meets it. */
  firstGap: 75,
  /** After storms unlock (L7) the next event is a storm, this soon. */
  firstStormGap: 120,
  /** Forecast lead time (pill + sky tint). */
  warn: 60,
  rainGrowth: 1.5,
  heatGrowth: 0.7,
  goldenMult: 2,
  /** Mud: top speed loss inside fields when fully wet; wetting and drying times. */
  mud: 0.25,
  wetSecs: 8,
  drySecs: 30,
  /** A field counts as fertilized (heat-proof) from this share of FERT cells. */
  fertShare: 0.5,
  rainbowSecs: 11,
};

export const WEATHER_DEFS: Record<WeatherKind, WeatherDef> = {
  rain: {
    kind: 'rain',
    name: 'Rain',
    icon: '🌧️',
    weight: 0.35,
    secs: 90,
    effect: 'Growth ×1.5',
    hint: 'Crops grow ×1.5 in the rain. Fields get muddy: −25% speed.',
    sun: 0xc9d6e6,
    sunI: 1.45,
    hemi: 0xc4d4e4,
    hemiI: 1.15,
    sky: 0x8ea6b8,
  },
  heat: {
    kind: 'heat',
    name: 'Heatwave',
    icon: '🌡️',
    weight: 0.2,
    secs: 120,
    effect: 'Growth ×0.7',
    hint: 'Heat slows growing crops to ×0.7. Fertilized fields shrug it off.',
    sun: 0xfff3c4,
    sunI: 3.15,
    hemi: 0xfff1d2,
    hemiI: 1.42,
    sky: 0xf3e2a8,
  },
  golden: {
    kind: 'golden',
    name: 'Golden Hour',
    icon: '🌅',
    weight: 0.2,
    secs: 45,
    effect: 'Harvest ×2',
    hint: 'Every crop you harvest in the golden hour is worth double. Have a ripe field ready!',
    sun: 0xffc27a,
    sunI: 2.95,
    hemi: 0xffd9ae,
    hemiI: 1.22,
    sky: 0xffc995,
  },
  storm: {
    kind: 'storm',
    name: 'Storm',
    icon: '⛈️',
    weight: 0.25,
    secs: 12,
    effect: 'Hail: ripe −50%',
    hint: 'Hail flattens ripe crop and cuts its yield. Harvest the field under the cloud first!',
    sun: 0x9aa4c4,
    sunI: 1.0,
    hemi: 0x949fbd,
    hemiI: 0.98,
    sky: 0x5f6a80,
  },
};

export const STORM = {
  level: 7,
  /** The cloud locks onto the ripest field this long before impact. */
  lockAt: 45,
  /** Hail sweeps across the field for this long; light rain lingers after. */
  hailSecs: 6,
  flatYield: 0.5,
  /** From this farm level hail hits harder: flattened cells keep only hardYield (balance review). */
  hardLevel: 10,
  hardYield: 0.35,
  /** Cells at risk needed for "CROP SAVED!" when nothing gets flattened. */
  minRisk: 12,
  /** Saved bonus: share of the value that was at risk (with a floor). */
  savedShare: 0.15,
  savedMin: 50,
  /** Lightning strikes every this many seconds while the cloud hangs there. */
  boltGap: [2.2, 5.5] as const,
  cloudY: 11,
};

export const CROWS = {
  level: 2,
  min: 2,
  max: 6,
  /** Seconds a flock pecks before it eats (plus up to `farBonus` when you are far). */
  eatSecs: [24, 34] as const,
  farBonus: 16,
  /** Vehicle within this many metres scares a crow; it startles neighbours within `cascade`. */
  scare: 3.4,
  cascade: 2.4,
  cash: 2,
  /** Every crow of a flock scared before it ate: bonus per crow. */
  sweepBonus: 5,
  /** Each crow that eats takes this share of the field's cells to `eatenYield` (−5% yield). */
  patchShare: 0.1,
  eatenYield: 0.5,
  /** Sown cells below this growth count as "fresh" seed. */
  fresh: 0.35,
  minFresh: 20,
  /** Flock radius around its landing cell (m). */
  spread: 4,
  /** Seconds between flocks, and the periodic landing check. */
  cooldown: [40, 80] as const,
  checkEvery: 18,
  chanceAfterSeed: 0.7,
  chancePeriodic: 0.35,
  /** Crow mesh scale (toy-sized so it reads from the chase camera). */
  scale: 1.7,
};

/** Colours the sky module owns. */
export const SKY_PAL = {
  crow: 0x2c2838,
  crowWing: 0x3a3450,
  crowBelly: 0x4a4462,
  beak: 0xffb52e,
  eye: 0xffffff,
  feather: 0x2c2838,
  rain: 0xd8ecff,
  splash: 0xe6f4ff,
  hail: 0xf4fbff,
  cloudTop: 0x8d95a8,
  cloudBottom: 0x4c5468,
  bolt: 0xf2f6ff,
  vaneMetal: 0x3a3d45,
  vaneGold: 0xffc93c,
  stone: 0xb8b2a6,
  mud: 0x6b4029,
};

/** Yield a flattened cell keeps at a farm level. */
export const flatYieldAt = (level: number): number => (level >= STORM.hardLevel ? STORM.hardYield : STORM.flatYield);
/** Forecast effect text of a weather kind at a farm level (storm loss grows from STORM.hardLevel). */
export const effectAt = (kind: WeatherKind, level: number): string =>
  kind === 'storm' ? `Hail: ripe −${Math.round((1 - flatYieldAt(level)) * 100)}%` : WEATHER_DEFS[kind].effect;
