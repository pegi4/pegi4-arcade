// Save shape (DESIGN §14). Systems own their slices; fields are stored RLE-encoded.
export const SAVE_VERSION = 1;
export const SAVE_KEY = 'furrowrush.save.v1';
export const BAK_KEY = 'furrowrush.save.bak';
/** The first main save that could not be read (kept for recovery, never overwritten). */
export const CORRUPT_KEY = 'furrowrush.save.corrupt';

export interface FieldSave {
  crop: string | null;
  sel: string;
  last: string;
  clock: number;
  cycle: number;
  /** Grades this cycle: 0 none, 1 B, 2 A, 3 S. */
  gt: number;
  gs: number;
  gb: number;
  cells: string;
}

export interface SaveData {
  v: number;
  savedAt: number;
  /** Farm clock seconds. */
  farm: number;
  slices: Record<string, unknown>;
  fields: Record<string, FieldSave>;
}

export const emptySave = (): SaveData => ({ v: SAVE_VERSION, savedAt: Date.now(), farm: 0, slices: {}, fields: {} });
