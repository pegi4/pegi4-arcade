// Cloud save of account players: uploaded once a minute and when the page hides.
// The server only takes revision n+1 on top of revision n; whenever the cloud
// holds something this device doesn't continue from, nothing is overwritten and
// the player chooses. The save that loses is kept on this device.
import { checkSave, lifetime, rawSave, writeSave, type SaveData } from '../game/state';
import { isObj } from '../game/sanitize';
import { OnlineError, asError, call, currentSession, rawRpc, rpc, type RpcResult } from './client';
import { GAME_ID } from './config';

const STATE_KEY = 'backstack.cloud';
/** The save that was replaced last. */
const REPLACED_KEY = 'backstack.save.replaced';
const HIDE_GAP_MS = 15_000;
const FRESH_MS = 60_000;
/** The server refuses more (as JSON text); stay below it. */
const MAX_BYTES = 240_000;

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

function write(key: string, v: string): boolean {
  try {
    localStorage.setItem(key, v);
    return true;
  } catch {
    return false;
  }
}

function newId(): string {
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('');
}

function loadState(): SyncState {
  const out: SyncState = { device: '', uid: '', rev: 0, earned: 0, seasons: 0 };
  try {
    const raw: unknown = JSON.parse(read(STATE_KEY) ?? 'null');
    if (isObj(raw)) {
      if (typeof raw.device === 'string') out.device = raw.device.slice(0, 40);
      if (typeof raw.uid === 'string') out.uid = raw.uid;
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
  return stable({ ...s, lastSeen: 0, px: 0, pz: 0, waveTimer: 0, muted: false, meta: { ...s.meta, settings: 0 } });
}

function parseOr(raw: string | null): SaveData | null {
  if (!raw) return null;
  try {
    return checkSave(raw);
  } catch {
    return null;
  }
}

export class CloudSync {
  view: CloudView = { status: 'off', at: 0, error: null, choice: null, backup: null };
  private st = loadState();
  private uid: string | null = null;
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
    const b = parseOr(read(REPLACED_KEY));
    this.view.backup = b && infoOf(b);
  }

  private set(p: Partial<CloudView>): void {
    this.view = { ...this.view, ...p };
    this.changed();
  }

  /** An account is signed in. */
  start(uid: string): void {
    if (this.uid === uid) return;
    this.uid = uid;
    this.checked = false;
    this.pending = null;
    this.lastSig = '';
    this.set({ status: 'checking', choice: null, error: null });
  }

  /** Signed out: the save stays here, its link to the cloud goes. */
  stop(): void {
    this.uid = null;
    this.checked = false;
    this.pending = null;
    this.st.uid = '';
    this.st.rev = 0;
    if (read(STATE_KEY) !== null) this.keep();
    this.ask(false);
    this.set({ status: 'off', choice: null, error: null, at: 0 });
  }

  private keep(): void {
    write(STATE_KEY, JSON.stringify(this.st));
  }

  private agree(rev: number, s: Progress): void {
    this.st = { ...this.st, uid: this.uid ?? '', rev, earned: s.earned, seasons: s.seasons };
    this.keep();
    this.pending = null;
    this.checked = true;
    this.set({ status: rev ? 'saved' : 'saving', at: rev ? Date.now() : 0, choice: null, error: null });
  }

  private failed(e: unknown): void {
    const code = asError(e).code;
    const wait = code === 'network' || code === 'server' || code === 'rate_limited';
    this.set({ status: this.pending ? 'choice' : wait ? 'offline' : 'error', error: code });
    if (code === 'not_signed_in') throw asError(e);
  }

  /** Regular upload (also does the first comparison). Throws only when the login is gone. */
  async sync(): Promise<void> {
    if (!this.uid || this.busy || this.gone || this.host.leaving || this.pending) return;
    this.busy = true;
    try {
      if (!this.checked && !(await this.compare())) return;
      await this.push();
    } catch (e) {
      this.failed(e);
    } finally {
      this.busy = false;
    }
  }

  private payload(s: SaveData): Record<string, unknown> {
    return { v: 1, device: this.st.device, save: s };
  }

  private local(): SaveData | null {
    if (!this.host.leaving) this.host.persist();
    return parseOr(rawSave());
  }

  /** Just started: opening the game isn't playing it yet. */
  private localInfo(s: SaveData): SaveInfo {
    return performance.now() - this.bornAt < FRESH_MS ? { ...infoOf(s), played: this.playedBefore } : infoOf(s);
  }

  private async push(): Promise<void> {
    const s = this.local();
    if (!s) return;
    const sig = sameAs(s);
    if (sig === this.lastSig) return;
    // the save here was reset or lost: never on top of a better one without asking
    if (behind(progressOf(s), this.st)) {
      await this.compare();
      return;
    }
    const data = this.payload(s);
    if (JSON.stringify(data).length > MAX_BYTES) throw new OnlineError('too_large');
    this.set({ status: 'saving' });
    const r = await rpc<PutResult>('put_save', { p_game: GAME_ID, p_data: data, p_expected_rev: this.st.rev });
    await this.taken(r, s, sig);
  }

  private async taken(r: PutResult, s: SaveData, sig: string): Promise<void> {
    if (r.ok) {
      this.lastSig = sig;
      this.agree(r.rev ?? 1, progressOf(s));
    } else if (r.error === 'conflict') {
      // an upload whose answer got lost, or another device
      if (await this.compare()) this.lastSig = '';
    } else throw new OnlineError(r.error ?? 'server');
  }

  /**
   * Page is being hidden or closed: one quick upload, without the SDK. If its
   * answer never arrives, the next comparison recognises it by the device id.
   */
  hide(): void {
    const ses = currentSession();
    if (!this.uid || !this.checked || this.busy || this.pending || this.gone || !ses || ses.user.id !== this.uid) return;
    if ((ses.expires_at ?? 0) * 1000 < Date.now() + 2000 || Date.now() - this.lastHide < HIDE_GAP_MS) return;
    const s = this.local();
    if (!s || behind(progressOf(s), this.st)) return;
    const sig = sameAs(s);
    const data = this.payload(s);
    if (sig === this.lastSig || JSON.stringify(data).length > MAX_BYTES) return;
    this.lastHide = Date.now();
    this.busy = true;
    rawRpc('put_save', { p_game: GAME_ID, p_data: data, p_expected_rev: this.st.rev }, ses.access_token)
      .then((r) => this.taken(r, s, sig))
      .catch((e) => this.set({ status: this.pending ? 'choice' : 'offline', error: asError(e).code }))
      .finally(() => (this.busy = false));
  }

  private async download(): Promise<CloudSave | null> {
    const row: unknown = await call((c) => c.from('saves').select('rev,data').eq('game', GAME_ID).maybeSingle());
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

  /** Compare with the cloud. True: go on uploading. False: the player has to choose. */
  private async compare(): Promise<boolean> {
    const uid = this.uid;
    const cloud = await this.download();
    const s = this.local();
    // signed out meanwhile, or there's nothing to compare with
    if (!s || this.uid !== uid) return false;
    const mine = this.st.uid === uid;
    const now = progressOf(s);
    if (!cloud) {
      this.agree(0, now);
      return true;
    }
    if (cloud.save) {
      const theirs = progressOf(cloud.save);
      const same = sameAs(cloud.save) === sameAs(s);
      // nobody else wrote since this device did
      const own = mine && (cloud.rev === this.st.rev || cloud.device === this.st.device);
      if (same || (own && !behind(now, theirs) && !behind(now, this.st))) {
        this.agree(cloud.rev, now);
        return true;
      }
    }
    this.pending = cloud;
    this.set({ status: 'choice', choice: { local: this.localInfo(s), cloud: cloud.save && infoOf(cloud.save), problem: cloud.problem }, error: null });
    this.ask(true);
    return false;
  }

  /** "Decide later": no cloud save until then. */
  later(): void {
    this.ask(false);
  }

  /** Open the choice again (with fresh data). */
  async askAgain(): Promise<void> {
    this.pending = null;
    this.checked = false;
    await this.sync();
  }

  private keepReplaced(raw: string): boolean {
    if (write(REPLACED_KEY, raw)) return true;
    this.set({ error: 'storage' });
    return false;
  }

  /** Keep this device's save; the cloud's one becomes the backup. */
  async useLocal(): Promise<void> {
    const cloud = this.pending;
    if (!cloud || cloud.problem === 'newer' || this.busy) return;
    const s = this.local();
    if (!s || !this.keepReplaced(cloud.raw)) return;
    this.busy = true;
    try {
      const r = await rpc<PutResult>('put_save', { p_game: GAME_ID, p_data: this.payload(s), p_expected_rev: cloud.rev });
      if (r.ok) this.ask(false);
      await this.taken(r, s, sameAs(s));
      if (r.ok) this.set({ backup: cloud.save && infoOf(cloud.save) });
    } catch (e) {
      this.failed(e);
    } finally {
      this.busy = false;
    }
  }

  /** Play on with the cloud's save; this device's one becomes the backup. */
  useCloud(): void {
    const cloud = this.pending;
    if (!cloud?.save || this.busy) return;
    this.local();
    const raw = rawSave();
    if (raw !== null && !this.keepReplaced(raw)) return;
    const next = this.adopt(cloud.save, parseOr(raw));
    if (!writeSave(next)) {
      this.set({ error: 'storage' });
      return;
    }
    this.agree(cloud.rev, progressOf(cloud.save));
    this.gone = true;
    this.host.replaceSave(next);
  }

  /** Swap the running save with the one that was replaced. */
  restore(): void {
    const b = parseOr(read(REPLACED_KEY));
    if (!b || this.busy || this.gone) return;
    this.local();
    const raw = rawSave();
    if (raw !== null && !this.keepReplaced(raw)) return;
    const next = this.adopt(b, parseOr(raw));
    if (!writeSave(next)) {
      this.set({ error: 'storage' });
      return;
    }
    // another game than the cloud knows: it has to ask
    this.st.uid = '';
    this.keep();
    this.gone = true;
    this.host.replaceSave(next);
  }

  /** A save from elsewhere, with this device's settings. */
  private adopt(s: SaveData, here: SaveData | null): SaveData {
    return { ...s, muted: here?.muted ?? s.muted, lastSeen: Math.min(s.lastSeen, Date.now()), meta: { ...s.meta, settings: here?.meta.settings ?? s.meta.settings } };
  }
}

/** Reset progress: this device has nothing to do with the cloud any more (the next start asks). */
export function forgetCloud(): void {
  try {
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(REPLACED_KEY);
  } catch {
    /* ignore */
  }
}
