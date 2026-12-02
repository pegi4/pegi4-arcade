// Cloud save of account players: uploaded once a minute and when the page hides.
// The server only takes revision n+1 on top of revision n; whenever the cloud
// holds something this device doesn't continue from, nothing is overwritten and
// the player chooses. The save that loses is kept on this device.
import { checkSave, lifetime, rawSave, writeSave, type SaveData } from '../game/state';
import { isObj } from '../game/sanitize';
import { newId } from '../game/util';
import { OnlineError, asError, call, currentSession, rawRpc, rpc, signed, type RpcResult } from './client';
import { GAME_ID } from './config';

const STATE_KEY = 'backstack.cloud';
/** The save that was replaced last. */
const REPLACED_KEY = 'backstack.save.replaced';
/** A cloud save that is being replaced: the backup once that's certain. */
const REPLACING_KEY = 'backstack.save.replacing';
const HIDE_GAP_MS = 15_000;
const FRESH_MS = 60_000;
/** The server refuses more (as JSON text); stay below it. */
const MAX_BYTES = 240_000;
/** Failures that pass by themselves. */
const TEMPORARY = new Set(['network', 'server', 'rate_limited', 'refused', 'gone', 'switched']);

export interface SaveInfo {
  season: number;
  gold: number;
  spire: number;
  /** Epoch ms. */
  played: number;
}

export interface SaveChoice {
  local: SaveInfo;
  /** Null when it can't be used; `problem` says why. */
  cloud: SaveInfo | null;
  problem: 'newer' | 'unreadable' | null;
}

export type CloudStatus = 'off' | 'checking' | 'saving' | 'saved' | 'offline' | 'choice' | 'error';

export interface CloudView {
  status: CloudStatus;
  /** Epoch ms of the last save both sides agreed on. */
  at: number;
  error: string | null;
  choice: SaveChoice | null;
  backup: SaveInfo | null;
}

/** What the cloud needs from the game. */
export interface CloudHost {
  persist: () => void;
  readonly leaving: boolean;
  replaceSave: (s: SaveData) => void;
}

/** What this device last agreed on with the cloud. */
interface SyncState {
  /** Random id of this browser, to recognise its own uploads. */
  device: string;
  /** Whose save it is ('' = nobody's). */
  uid: string;
  rev: number;
  earned: number;
  seasons: number;
  /** The game (meta.line) they agreed on. */
  line: string;
}

interface CloudSave {
  rev: number;
  device: string;
  /** Sanitised; null when it can't be used. */
  save: SaveData | null;
  problem: SaveChoice['problem'];
  /** As downloaded. */
  raw: string;
}

interface PutResult extends RpcResult {
  rev?: number;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function write(key: string, v: string): boolean {
  try {
    localStorage.setItem(key, v);
    return true;
  } catch {
    return false;
  }
}

function loadState(): SyncState {
  const out: SyncState = { device: '', uid: '', rev: 0, earned: 0, seasons: 0, line: '' };
  try {
    const raw: unknown = JSON.parse(read(STATE_KEY) ?? 'null');
    if (isObj(raw)) {
      if (typeof raw.device === 'string') out.device = raw.device.slice(0, 40);
      if (typeof raw.uid === 'string') out.uid = raw.uid;
      if (typeof raw.line === 'string') out.line = raw.line;
      for (const k of ['rev', 'earned', 'seasons'] as const) if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) out[k] = Math.max(0, raw[k]);
    }
  } catch {
    /* start over: the next check asks */
  }
  out.device ||= newId();
  return out;
}

const infoOf = (s: SaveData): SaveInfo => ({ season: s.meta.seasons + 1, gold: Math.floor(s.gold), spire: Math.max(0, s.meta.spire.stage), played: s.lastSeen });

interface Progress {
  earned: number;
  seasons: number;
}
const progressOf = (s: SaveData): Progress => ({ earned: lifetime(s, 'earned'), seasons: s.meta.seasons });
/** Both only ever grow, so less of either means it isn't a later version of the same game. */
const behind = (a: Progress, b: Progress) => a.seasons < b.seasons || a.earned < b.earned * (1 - 1e-9) - 1;

/** JSON with sorted keys (the database doesn't keep their order). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObj(v)) {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined);
    return `{${keys.sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Two saves that only differ in this are the same. */
function sameAs(s: SaveData): string {
  return stable({ ...s, lastSeen: 0, px: 0, pz: 0, waveTimer: 0, muted: false, meta: { ...s.meta, settings: 0, line: 0 } });
}

function parseOr(raw: string | null): SaveData | null {
  if (!raw) return null;
  try {
    return checkSave(raw);
  } catch {
    return null;
  }
}

/** The cloud save of `uid` that "Keep this" was replacing when its answer got lost. */
function replacing(uid: string | null): { raw: string; save: SaveData } | null {
  try {
    const o: unknown = JSON.parse(read(REPLACING_KEY) ?? 'null');
    if (!isObj(o) || o.uid !== uid || typeof o.raw !== 'string') return null;
    const save = parseOr(o.raw);
    return save && { raw: o.raw, save };
  } catch {
    return null;
  }
}

function backup(): SaveInfo | null {
  const b = parseOr(read(REPLACED_KEY));
  return b && infoOf(b);
}

export class CloudSync {
  view: CloudView = { status: 'off', at: 0, error: null, choice: null, backup: null };
  private st = loadState();
  private uid: string | null = null;
  /** Counts logins: an answer that belongs to an earlier one changes nothing. */
  private gen = 0;
  /** The cloud was compared with this device since signing in. */
  private checked = false;
  /** Waiting for the player to choose: nothing is uploaded. */
  private pending: CloudSave | null = null;
  private busy = false;
  private lastSig = '';
  private lastHide = 0;
  /** The page is about to reload with another save. */
  private gone = false;
  private bornAt = performance.now();

  constructor(
    private host: CloudHost,
    private changed: () => void,
    private ask: (open: boolean) => void,
    /** When the save was last played before this start. */
    private playedBefore: number,
  ) {
    this.view.backup = backup();
  }

  private set(p: Partial<CloudView>): void {
    this.view = { ...this.view, ...p };
    this.changed();
  }

  /** Forget everything that is going on. */
  private restart(uid: string | null): void {
    this.gen++;
    this.uid = uid;
    this.checked = false;
    this.pending = null;
    this.busy = false;
    this.lastSig = '';
    this.ask(false);
  }

  /** An account is signed in. */
  start(uid: string): void {
    if (this.uid === uid || this.gone) return;
    this.restart(uid);
    this.set({ status: 'checking', choice: null, error: null });
  }

  /** Signed out: the save stays here, its link to the cloud goes. */
  stop(): void {
    if (this.gone) return;
    this.restart(null);
    this.st.uid = '';
    this.st.rev = 0;
    if (read(STATE_KEY) !== null) this.keep();
    this.set({ status: 'off', choice: null, error: null, at: 0 });
  }

  /** The game goes on in another tab. */
  halt(): void {
    this.gone = true;
    this.restart(this.uid);
  }

  private keep(): void {
    write(STATE_KEY, JSON.stringify(this.st));
  }

  private agree(rev: number, s: SaveData): void {
    this.st = { ...this.st, uid: this.uid ?? '', rev, ...progressOf(s), line: s.meta.line };
    this.keep();
    this.pending = null;
    this.checked = true;
    this.ask(false);
    this.set({ status: rev ? 'saved' : 'saving', at: rev ? Date.now() : 0, choice: null, error: null });
  }

  private failed(e: unknown): void {
    const code = asError(e).code;
    const wait = TEMPORARY.has(code);
    this.set({ status: this.pending ? 'choice' : wait ? 'offline' : 'error', error: code });
    if (code === 'not_signed_in') throw asError(e);
  }

  /**
   * One thing at a time, for the login it started under. What it finds out later
   * than that counts for nothing. Throws only when the login is gone.
   */
  private async alone(fn: (now: () => boolean) => Promise<void>): Promise<void> {
    const gen = this.gen;
    const now = () => gen === this.gen && !this.gone;
    this.busy = true;
    try {
      await fn(now);
    } catch (e) {
      if (now()) this.failed(e);
    } finally {
      if (gen === this.gen) this.busy = false;
    }
  }

  private get idle(): boolean {
    return !!this.uid && !this.busy && !this.gone && !this.host.leaving;
  }

  /** Regular upload (also does the first comparison). */
  async sync(): Promise<void> {
    if (!this.idle || this.pending) return;
    await this.alone(async (now) => {
      if (!this.checked && !(await this.compare(now))) return;
      await this.push(now);
    });
  }

  private payload(s: SaveData): Record<string, unknown> {
    return { v: 1, device: this.st.device, save: s };
  }

  /** The save as it is now (null: it isn't this tab's to speak for any more). */
  private local(): SaveData | null {
    if (this.host.leaving) return null;
    this.host.persist();
    return this.host.leaving ? null : parseOr(rawSave());
  }

  /** The save here isn't a later version of what was agreed on (reset, lost, or another game). */
  private strange(s: SaveData): boolean {
    return s.meta.line !== this.st.line || behind(progressOf(s), this.st);
  }

  /** Just started: opening the game isn't playing it yet. */
  private localInfo(s: SaveData): SaveInfo {
    return performance.now() - this.bornAt < FRESH_MS ? { ...infoOf(s), played: this.playedBefore } : infoOf(s);
  }

  private async push(now: () => boolean): Promise<void> {
    const s = this.local();
    if (!s) return;
    const sig = sameAs(s);
    if (sig === this.lastSig) return;
    // never on top of a better one without asking
    if (this.strange(s)) {
      await this.compare(now);
      return;
    }
    const data = this.payload(s);
    if (JSON.stringify(data).length > MAX_BYTES) throw new OnlineError('too_large');
    this.set({ status: 'saving' });
    const r = await this.put(data, this.st.rev);
    if (now()) await this.taken(r, s, sig, now);
  }

  private put(data: Record<string, unknown>, rev: number): Promise<PutResult> {
    // the device id has to outlive the page, or its upload isn't recognised later
    if (read(STATE_KEY) === null) this.keep();
    return rpc<PutResult>('put_save', { p_game: GAME_ID, p_data: data, p_expected_rev: rev }, this.uid ?? undefined);
  }

  private async taken(r: PutResult, s: SaveData, sig: string, now: () => boolean): Promise<void> {
    if (r.ok) {
      this.lastSig = sig;
      this.agree(r.rev ?? 1, s);
    } else if (r.error === 'conflict') {
      // an upload whose answer got lost, or another device
      if (await this.compare(now)) this.lastSig = '';
    } else throw new OnlineError(r.error ?? 'server');
  }

  /**
   * Page is being hidden or closed: one quick upload, without the SDK. If its
   * answer never arrives, the next comparison recognises it by the device id.
   */
  hide(): void {
    const ses = currentSession();
    if (!this.idle || !this.checked || this.pending || !ses || ses.user.id !== this.uid) return;
    if ((ses.expires_at ?? 0) * 1000 < Date.now() + 2000 || Date.now() - this.lastHide < HIDE_GAP_MS) return;
    const s = this.local();
    if (!s || this.strange(s)) return;
    const sig = sameAs(s);
    const data = this.payload(s);
    if (sig === this.lastSig || JSON.stringify(data).length > MAX_BYTES) return;
    this.lastHide = Date.now();
    void this.alone(async (now) => {
      const r = await rawRpc('put_save', { p_game: GAME_ID, p_data: data, p_expected_rev: this.st.rev }, ses.access_token);
      if (now()) await this.taken(r, s, sig, now);
    }).catch(() => undefined);
  }

  private async download(): Promise<CloudSave | null> {
    const row: unknown = await signed((token) => call((c) => c.from('saves').select('rev,data').eq('game', GAME_ID).maybeSingle().setHeader('Authorization', `Bearer ${token}`)), this.uid ?? undefined);
    if (!isObj(row) || typeof row.rev !== 'number') return null;
    const data = isObj(row.data) ? row.data : {};
    const raw = JSON.stringify(data.save ?? null);
    const out: CloudSave = { rev: row.rev, device: typeof data.device === 'string' ? data.device : '', save: null, problem: null, raw };
    try {
      out.save = checkSave(raw);
    } catch (e) {
      out.problem = e instanceof Error && e.message === 'newer' ? 'newer' : 'unreadable';
    }
    return out;
  }

  /** Compare with the cloud. True: go on uploading. False: the player has to choose (or it's no longer their turn). */
  private async compare(now: () => boolean): Promise<boolean> {
    const uid = this.uid;
    const cloud = await this.download();
    if (!now()) return false;
    const s = this.local();
    // closing, or there's nothing to compare with
    if (!s) return false;
    const mine = this.st.uid === uid && this.st.line === s.meta.line;
    if (!cloud) {
      this.agree(0, s);
      return true;
    }
    this.settle(cloud);
    if (cloud.save) {
      const theirs = progressOf(cloud.save);
      const same = sameAs(cloud.save) === sameAs(s);
      // nobody else wrote since this device did
      const own = mine && (cloud.rev === this.st.rev || cloud.device === this.st.device);
      if (same || (own && !behind(progressOf(s), theirs) && !behind(progressOf(s), this.st))) {
        this.agree(cloud.rev, s);
        return true;
      }
    }
    this.pending = cloud;
    this.set({ status: 'choice', choice: { local: this.localInfo(s), cloud: cloud.save && infoOf(cloud.save), problem: cloud.problem }, error: null });
    this.ask(true);
    return false;
  }

  /** A "Keep this" whose answer got lost: did it replace the cloud save? Then that one is the backup. */
  private settle(cloud: CloudSave): void {
    const r = replacing(this.uid);
    if (!r) return;
    if (cloud.device === this.st.device && cloud.save && sameAs(cloud.save) !== sameAs(r.save)) this.replaced(r.raw);
    else remove(REPLACING_KEY);
  }

  /** The save in `raw` was replaced for good: it is the backup now. */
  private replaced(raw: string): boolean {
    remove(REPLACING_KEY);
    const done = write(REPLACED_KEY, raw);
    this.set({ backup: backup(), ...(done ? {} : { error: 'storage' }) });
    return done;
  }

  /** "Decide later": no cloud save until then. */
  later(): void {
    this.ask(false);
  }

  /** Open the choice again (with fresh data). */
  async askAgain(): Promise<void> {
    if (!this.idle) return;
    this.pending = null;
    this.checked = false;
    await this.sync();
  }

  /** Keep this device's save; the cloud's one becomes the backup (if it's of any use). */
  async useLocal(): Promise<void> {
    const cloud = this.pending;
    if (!cloud || cloud.problem === 'newer' || !this.idle) return;
    const s = this.local();
    if (!s) return;
    // the backup there is stays until the cloud really took this save
    if (cloud.save && !write(REPLACING_KEY, JSON.stringify({ uid: this.uid, raw: cloud.raw }))) {
      this.set({ error: 'storage' });
      return;
    }
    await this.alone(async (now) => {
      const r = await this.put(this.payload(s), cloud.rev);
      if (!now()) return;
      if (r.ok && cloud.save) this.replaced(cloud.raw);
      const full = this.view.error === 'storage';
      await this.taken(r, s, sameAs(s), now);
      if (r.ok && full) this.set({ error: 'storage' });
    });
  }

  /** Play on with the cloud's save; this device's one becomes the backup. */
  useCloud(): void {
    const cloud = this.pending;
    if (!cloud?.save || !this.idle) return;
    this.swap(cloud.save, (next) => this.agree(cloud.rev, next));
  }

  /** Swap the running save with the one that was replaced. */
  restore(): void {
    const b = parseOr(read(REPLACED_KEY));
    if (!b || this.busy || this.gone) return;
    this.swap(b, () => {
      // another game than the cloud knows: it has to ask
      this.st.uid = '';
      this.keep();
    });
  }

  /** Play on with `save`; the running game becomes the backup. */
  private swap(save: SaveData, then: (next: SaveData) => void): void {
    const here = this.local();
    if (this.host.leaving) return;
    const before = read(REPLACED_KEY);
    const raw = rawSave();
    if (raw !== null && !this.replaced(raw)) return;
    const next = this.adopt(save, here);
    if (!writeSave(next)) {
      if (before === null) remove(REPLACED_KEY);
      else write(REPLACED_KEY, before);
      this.set({ error: 'storage', backup: backup() });
      return;
    }
    then(next);
    this.gone = true;
    this.host.replaceSave(next);
  }

  /** A save from elsewhere, with this device's settings (and a line of its own from here on). */
  private adopt(s: SaveData, here: SaveData | null): SaveData {
    return { ...s, muted: here?.muted ?? s.muted, lastSeen: Math.min(s.lastSeen, Date.now()), meta: { ...s.meta, line: newId(), settings: here?.meta.settings ?? s.meta.settings } };
  }
}

/** Reset progress: this device has nothing to do with the cloud any more (the next start asks). */
export function forgetCloud(): void {
  for (const k of [STATE_KEY, REPLACED_KEY, REPLACING_KEY]) remove(k);
}
