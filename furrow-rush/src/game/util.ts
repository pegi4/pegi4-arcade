// Small pure helpers (copied from back-stack util.ts, minus the three.js bits so
// tools/sim.ts can import it under node).

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 0..1 hash of three ints (bumper cells, jitter). */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent exponential smoothing factor. */
export const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

/** Angle in (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export const dist2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;

/** Exponential cost that flattens to a gentler 1.22x per level past `knee` (back-stack config.ts). */
export function curve(base: number, growth: number, level: number, knee: number): number {
  const a = Math.min(level, knee);
  const b = Math.max(0, level - knee);
  return Math.round(base * Math.pow(growth, a) * Math.pow(1.22, b));
}

const UNITS: Array<[number, string]> = [[1e15, 'Qa'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];

/** Short number for HUD and pad labels: 9999, 12.3k, 264.0M, 1.5B. */
export function fmt(n: number): string {
  n = Math.floor(n);
  if (n < 1e4) return String(n);
  if (n >= 1e18) return n.toExponential(1).replace('e+', 'e');
  for (let i = 0; i < UNITS.length; i++) {
    if (n < UNITS[i][0]) continue;
    const t = (n / UNITS[i][0]).toFixed(1);
    return t === '1000.0' && i > 0 ? `1.0${UNITS[i - 1][1]}` : t + UNITS[i][1];
  }
  return String(n);
}

/** Money with every digit up to a million. */
export const money = (n: number) => '$' + (n < 1e6 ? Math.floor(n).toLocaleString('en-US') : fmt(n));

/** Random id, for this device only. */
export function newId(): string {
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('');
}

export function mmss(sec: number): string {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}
