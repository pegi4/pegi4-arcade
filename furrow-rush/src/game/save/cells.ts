// RLE + base64 field cells (DESIGN §14). Each cell is (stage, flags, g8) where
// g8 = 255 means no plant, else round(clamp(g, 0, 2.5) / 2.5 * 254).
import { NO_PLANT } from '../state.ts';
import type { Field } from '../field/Field.ts';

const G_MAX = 2.5;

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(s);
}

function fromB64(str: string): Uint8Array | null {
  try {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function encodeCells(f: Field): string {
  const grow = f.cropDef.growSecs;
  const out: number[] = [];
  let prev = -1;
  let run = 0;
  const flush = () => {
    if (run === 0) return;
    let r = run;
    while (r >= 0x80) {
      out.push((r & 0x7f) | 0x80);
      r >>>= 7;
    }
    out.push(r);
    out.push((prev >> 16) & 255, (prev >> 8) & 255, prev & 255);
  };
  for (let i = 0; i < f.n; i++) {
    const s = f.sow[i];
    const g8 = s >= NO_PLANT ? 255 : Math.round((Math.max(0, Math.min(G_MAX, (f.clock - s) / grow)) / G_MAX) * 254);
    const t = (f.stage[i] << 16) | (f.flags[i] << 8) | g8;
    if (t === prev) run++;
    else {
      flush();
      prev = t;
      run = 1;
    }
  }
  flush();
  return toB64(Uint8Array.from(out));
}

export interface DecodedCells {
  stage: Uint8Array;
  flags: Uint8Array;
  g8: Uint8Array;
}

/** Null when the data is damaged or its length does not match the layout. */
export function decodeCells(str: unknown, n: number): DecodedCells | null {
  if (typeof str !== 'string' || str.length > 200000) return null;
  const b = fromB64(str);
  if (!b) return null;
  const stage = new Uint8Array(n);
  const flags = new Uint8Array(n);
  const g8 = new Uint8Array(n);
  let p = 0;
  let i = 0;
  while (p < b.length) {
    let run = 0;
    let shift = 0;
    for (;;) {
      if (p >= b.length || shift > 28) return null;
      const v = b[p++];
      run |= (v & 0x7f) << shift;
      if (!(v & 0x80)) break;
      shift += 7;
    }
    if (p + 3 > b.length || run <= 0 || i + run > n) return null;
    const s = b[p], fl = b[p + 1], g = b[p + 2];
    p += 3;
    stage.fill(s, i, i + run);
    flags.fill(fl, i, i + run);
    g8.fill(g, i, i + run);
    i += run;
  }
  return i === n ? { stage, flags, g8 } : null;
}

/** sow = clock - (g8/254 * 2.5) * grow. */
export const sowFromG8 = (g8: number, clock: number, grow: number) => (g8 === 255 ? NO_PLANT : clock - (g8 / 254) * G_MAX * grow);
