import * as THREE from 'three';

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

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent exponential smoothing factor. */
export const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
export function easeOutElastic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeIn = (t: number) => t * t;
export const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

/** Quadratic bezier between a and b with control lifted by `arc`. */
export function bezier(a: THREE.Vector3, ctrl: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  out.x = u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x;
  out.y = u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y;
  out.z = u * u * a.z + 2 * u * t * ctrl.z + t * t * b.z;
  return out;
}

export function angleLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export const dist2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;

export const TMP = {
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  q1: new THREE.Quaternion(),
  m1: new THREE.Matrix4(),
  e1: new THREE.Euler(),
  s1: new THREE.Vector3(1, 1, 1),
};

const UNITS: Array<[number, string]> = [[1e15, 'Qa'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];

/** Short number for HUD and pad labels: 9999, 12.3k, 264.0M, 1.5B, 2.0T, 7.1Qa. */
export function fmt(n: number): string {
  if (n < 1e4) return String(n);
  if (n >= 1e18) return n.toExponential(1).replace('e+', 'e');
  for (let i = 0; i < UNITS.length; i++) {
    if (n < UNITS[i][0]) continue;
    const t = (n / UNITS[i][0]).toFixed(1);
    // 999,960 rounds up into the next unit
    return t === '1000.0' && i > 0 ? `1.0${UNITS[i - 1][1]}` : t + UNITS[i][1];
  }
  return String(n);
}

/** Every digit up to a billion (pads that show an exact amount). */
export const exact = (n: number) => (n < 1e9 ? Math.floor(n).toLocaleString('en-US') : fmt(Math.floor(n)));

/** Random id, for this device only. */
export function newId(): string {
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('');
}
