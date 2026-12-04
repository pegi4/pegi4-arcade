// Helpers that turn untrusted JSON (a loaded save) into safe values (copied from back-stack).

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Finite number inside [min, max], or `fallback` for anything else. */
export function clampNum(v: unknown, min: number, max: number, int: boolean, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const c = Math.max(min, Math.min(max, v));
  return int ? Math.floor(c) : c;
}

/** Only the listed values are allowed. */
export function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

/** Record of clamped finite numbers; unknown keys (when `allowed` is given) and bad values are dropped. */
export function numMap(v: unknown, allowed: readonly string[] | null, min: number, max: number, int: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, n] of Object.entries(v)) {
    if (allowed && !allowed.includes(k)) continue;
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    out[k] = clampNum(n, min, max, int, min);
  }
  return out;
}

/** Fixed-length array of clamped numbers. */
export function numList(v: unknown, len: number, min: number, max: number, int: boolean): number[] {
  return Array.from({ length: len }, (_, i) => clampNum(Array.isArray(v) ? v[i] : undefined, min, max, int, min));
}

/** Array of known strings. */
export function strList<T extends string>(v: unknown, allowed: ReadonlySet<string>, maxLen = Infinity, unique = false): T[] {
  if (!Array.isArray(v)) return [];
  let out = v.filter((x): x is T => typeof x === 'string' && allowed.has(x));
  if (unique) out = [...new Set(out)];
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

export const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
