// Load / write / .bak / migrations / newer-version guard (DESIGN §14). The storage
// is injected so tools/sim.ts can test it under node.
import { BAK_KEY, CORRUPT_KEY, SAVE_KEY, SAVE_VERSION, emptySave, type FieldSave, type SaveData } from './schema.ts';
import { clampNum, isObj } from './sanitize.ts';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem?(k: string): void;
}

/**
 * 'bak': the main save was damaged and the backup loaded; 'reset': neither could be
 * read (the damaged text is kept under CORRUPT_KEY); 'stuck': no migration path from
 * the stored version (read-only, never overwritten).
 */
export type LoadStatus = 'fresh' | 'ok' | 'bak' | 'newer' | 'reset' | 'stuck';

export interface Loaded {
  data: SaveData;
  status: LoadStatus;
  /** Never write: the stored save comes from a newer build. */
  readonly: boolean;
}

/** migrations[v] turns a v save into v+1. */
export const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // 1: (raw) => ({ ...raw, v: 2 }),
};

const MAX_MONEY = 1e15;

function sanitizeField(v: unknown): FieldSave | null {
  if (!isObj(v)) return null;
  return {
    crop: typeof v.crop === 'string' ? v.crop : null,
    sel: typeof v.sel === 'string' ? v.sel : 'wheat',
    last: typeof v.last === 'string' ? v.last : 'wheat',
    clock: clampNum(v.clock, 0, 1e7, false, 0),
    cycle: clampNum(v.cycle, 0, 1e9, true, 0),
    gt: clampNum(v.gt, 0, 3, true, 0),
    gs: clampNum(v.gs, 0, 3, true, 0),
    gb: clampNum(v.gb, 0, 1, false, 0),
    cells: typeof v.cells === 'string' ? v.cells : '',
  };
}

/** Top-level shape only; each slice and field is checked again by its owner. */
export function sanitizeSave(raw: unknown): SaveData | null {
  if (!isObj(raw)) return null;
  const out = emptySave();
  out.v = clampNum(raw.v, 1, 1e6, true, 1);
  out.savedAt = clampNum(raw.savedAt, 0, 1e14, false, Date.now());
  out.farm = clampNum(raw.farm, 0, 1e9, false, 0);
  out.slices = isObj(raw.slices) ? { ...raw.slices } : {};
  if (isObj(raw.fields))
    for (const [k, f] of Object.entries(raw.fields)) {
      if (k.length > 32) continue;
      const s = sanitizeField(f);
      if (s) out.fields[k] = s;
    }
  return out;
}

export { MAX_MONEY };

function parse(str: string | null): Record<string, unknown> | null {
  if (!str) return null;
  try {
    const v = JSON.parse(str);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** A save worth keeping: it has a farm in it (money and fields), not just an empty shell. */
export function plausible(d: SaveData | null): boolean {
  return !!d && isObj(d.slices.economy) && Object.keys(d.fields).length > 0;
}

function keepCorrupt(st: StorageLike, str: string | null): void {
  if (!str) return;
  try {
    if (st.getItem(CORRUPT_KEY) === null) st.setItem(CORRUPT_KEY, str);
  } catch {
    /* quota */
  }
}

function migrate(raw: Record<string, unknown>): Record<string, unknown> | null {
  let v = clampNum(raw.v, 1, 1e6, true, 1);
  let cur = raw;
  while (v < SAVE_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) return null;
    cur = m(cur);
    v++;
    cur.v = v;
  }
  return cur;
}

export function loadSave(st: StorageLike | null): Loaded {
  if (!st) return { data: emptySave(), status: 'fresh', readonly: false };
  let mainStr: string | null = null;
  try {
    mainStr = st.getItem(SAVE_KEY);
  } catch {
    return { data: emptySave(), status: 'fresh', readonly: false };
  }
  if (mainStr === null) return { data: emptySave(), status: 'fresh', readonly: false };
  const tryOne = (str: string | null): { data: SaveData | null; newer: boolean; stuck: boolean } => {
    const raw = parse(str);
    if (!raw) return { data: null, newer: false, stuck: false };
    const v = clampNum(raw.v, 1, 1e6, true, 1);
    if (v > SAVE_VERSION) return { data: null, newer: true, stuck: false };
    const m = migrate(raw);
    return { data: m ? sanitizeSave(m) : null, newer: false, stuck: !m };
  };
  const main = tryOne(mainStr);
  if (main.newer) return { data: emptySave(), status: 'newer', readonly: true };
  // a gap in the migration chain must never wipe a save: play without writing
  if (main.stuck) return { data: emptySave(), status: 'stuck', readonly: true };
  // the main save is fine unless it reads as an empty shell while the backup has a farm
  if (main.data && plausible(main.data)) return { data: main.data, status: 'ok', readonly: false };
  let bakStr: string | null = null;
  try {
    bakStr = st.getItem(BAK_KEY);
  } catch {
    /* ignore */
  }
  const bak = tryOne(bakStr);
  if (main.data && !(bak.data && plausible(bak.data))) return { data: main.data, status: 'ok', readonly: false };
  keepCorrupt(st, mainStr);
  if (bak.newer) return { data: emptySave(), status: 'newer', readonly: true };
  if (bak.data) return { data: bak.data, status: 'bak', readonly: false };
  return { data: emptySave(), status: 'reset', readonly: false };
}

export type WriteResult = 'ok' | 'newer' | 'fail';

/**
 * Writes unless a newer build owns the stored save. The save it replaces becomes
 * the backup when it holds a real farm (so .bak is always the previous good write).
 * Returns 'fail' on a storage error (quota): the caller tells the player.
 */
export function writeSave(st: StorageLike | null, data: SaveData, backup = true): WriteResult {
  if (!st) return 'fail';
  try {
    const curStr = st.getItem(SAVE_KEY);
    const cur = parse(curStr);
    if (cur && clampNum(cur.v, 1, 1e6, true, 1) > SAVE_VERSION) return 'newer';
    if (backup && curStr && cur && plausible(sanitizeSave(cur))) {
      try {
        st.setItem(BAK_KEY, curStr);
      } catch {
        /* no room for the backup: the main save still goes through */
      }
    }
    data.v = SAVE_VERSION;
    data.savedAt = Date.now();
    st.setItem(SAVE_KEY, JSON.stringify(data));
    return 'ok';
  } catch {
    return 'fail';
  }
}
