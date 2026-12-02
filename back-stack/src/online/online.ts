// Online side of the game (game.online): who is signed in, leaderboards, cloud
// save. Nothing here ever runs inside a frame, and nothing is loaded or sent
// before the player opens a leaderboard (or is already signed in).
import type { Session } from '@supabase/supabase-js';
import type { HudStore, OnlineWindow, SaveData } from '../game/state';
import { BOARDS, BOARD_IDS, scoresOf, type BoardId } from './boards';
import { OnlineError, asError, call, client, currentSession, hasLogin, loadSession, onlineAvailable, rawRpc, rpc, watchSession, type RpcResult } from './client';
import { CloudSync, type CloudHost, type CloudView } from './cloud';
import { GAME_ID, LOGIN_DOMAIN } from './config';

const BOOT_DELAY_MS = 2000;
const TICK_MS = 60_000;
/** Scores go up at most this often (the server takes 40 an hour). */
const SCORE_GAP_MS = 120_000;
const SCORE_EVERY_MS = 300_000;
const BOARD_FRESH_MS = 30_000;
const TOP = 50;

export interface BoardRow {
  rank: number;
  nickname: string;
  value: number;
  me: boolean;
}

export interface BoardView {
  status: 'loading' | 'ready' | 'error';
  rows: BoardRow[];
  myRank: number | null;
  myValue: number | null;
  error: string | null;
}

export interface OnlineState {
  who: 'none' | 'guest' | 'account';
  nickname: string | null;
  username: string;
  /** An action is waiting for the server. */
  busy: boolean;
  /** Why the last action failed (a code). */
  error: string | null;
  /** The last action worked. */
  note: string | null;
  board: BoardId;
  boards: Array<{ id: BoardId; icon: string; label: string }>;
  view: BoardView;
  /** This player's score is held back by the server on the open board. */
  held: boolean;
  cloud: CloudView;
}

interface Host extends CloudHost {
  hud: HudStore;
  save: SaveData;
}

const LOADING: BoardView = { status: 'loading', rows: [], myRank: null, myValue: null, error: null };

interface BoardResult extends RpcResult {
  rows?: unknown;
  my_rank?: unknown;
  my_value?: unknown;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function rowsOf(v: unknown): BoardRow[] {
  const out: BoardRow[] = [];
  for (const r of Array.isArray(v) ? (v as unknown[]) : []) {
    const o = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
    const rank = num(o.rank);
    const value = num(o.value);
    if (rank !== null && value !== null && typeof o.nickname === 'string') out.push({ rank, nickname: o.nickname, value, me: o.me === true });
  }
  return out;
}

export class Online {
  readonly enabled = onlineAvailable();
  state: OnlineState;
  private cloud: CloudSync;
  private listeners = new Set<() => void>();
  private booted = false;
  private booting: Promise<void> | null = null;
  private bootTimer = 0;
  private timer = 0;
  private cache = new Map<BoardId, { at: number; view: BoardView }>();
  private boardReq = 0;
  private lastScores = '';
  private scoresAt = -Infinity;
  private heldBoards: BoardId[] = [];

  constructor(private g: Host) {
    this.cloud = new CloudSync(g, () => this.set({ cloud: this.cloud.view }), (open) => this.askChoice(open), g.save.lastSeen);
    this.state = { who: 'none', nickname: null, username: '', busy: false, error: null, note: null, board: 'lifetime_gold', boards: [], view: LOADING, held: false, cloud: this.cloud.view };
  }

  // ---- store

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): OnlineState => this.state;

  private set(p: Partial<OnlineState>): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }

  // ---- lifecycle

  start(): void {
    if (!this.enabled) return;
    watchSession((s) => this.identify(s));
    document.addEventListener('visibilitychange', this.onHide);
    // a moment after the start, so it never competes with loading the game
    if (hasLogin()) this.bootTimer = window.setTimeout(() => void this.boot(), BOOT_DELAY_MS);
  }

  dispose(): void {
    clearTimeout(this.bootTimer);
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onHide);
  }

  private onHide = () => {
    if (document.hidden) this.cloud.hide();
  };

  /** Pick up the stored login. Quiet: failures are tried again later. */
  private boot(): Promise<void> {
    this.booting ??= (async () => {
      this.arm();
      try {
        this.identify(await loadSession());
        this.booted = true;
        if (this.state.who !== 'none') await this.afterLogin();
      } catch (e) {
        this.lost(e);
      } finally {
        this.booting = null;
      }
    })();
    return this.booting;
  }

  private arm(): void {
    if (!this.timer) this.timer = window.setInterval(() => void this.tick(), TICK_MS);
  }

  private async tick(): Promise<void> {
    if (document.hidden) return;
    if (!this.booted) {
      if (hasLogin()) await this.boot();
      return;
    }
    if (this.state.who === 'none') return;
    try {
      if (this.state.nickname === null) await this.loadProfile();
      if (performance.now() - this.scoresAt >= SCORE_EVERY_MS) await this.submit();
      await this.cloud.sync();
    } catch (e) {
      this.lost(e);
    }
  }

  private identify(s: Session | null): void {
    const u = s?.user;
    const who = !u ? 'none' : u.is_anonymous ? 'guest' : 'account';
    const username = who === 'account' ? (u?.email ?? '').split('@')[0] : '';
    if (who !== this.state.who || username !== this.state.username) this.set({ who, username, ...(who === 'none' ? { nickname: null, held: false } : {}) });
    if (who === 'none') {
      this.lastScores = '';
      this.heldBoards = [];
    }
    if (who === 'account') this.cloud.start(u!.id);
    else if (this.cloud.view.status !== 'off') this.cloud.stop();
  }

  /** A background failure: only a login the server no longer knows matters. */
  private lost(e: unknown): void {
    if (asError(e).code === 'not_signed_in' && this.state.who !== 'none') void this.drop().then(() => this.set({ error: 'not_signed_in' }));
  }

  private async drop(): Promise<void> {
    try {
      await (await client()).auth.signOut({ scope: 'local' });
    } catch {
      /* the stored login is gone either way */
    }
    this.identify(null);
    this.cache.clear();
  }

  private async afterLogin(): Promise<void> {
    await this.loadProfile();
    await this.submit();
    await this.cloud.sync();
  }

  private async loadProfile(): Promise<void> {
    const r = await rpc<RpcResult & { nickname?: unknown }>('my_profile');
    this.set({ nickname: typeof r.nickname === 'string' ? r.nickname : null });
  }

  // ---- windows

  open(w: 'board' | 'account'): void {
    if (!this.enabled) return;
    this.set({ error: null, note: null });
    this.g.hud.set({ online: w });
    if (w === 'board') {
      const boards = BOARD_IDS.filter((id) => BOARDS[id].known(this.g.save)).map((id) => ({ id, icon: BOARDS[id].icon, label: BOARDS[id].label }));
      this.set({ boards });
      const keep = boards.some((b) => b.id === this.state.board) ? this.state.board : boards[0].id;
      void this.openBoard(keep);
      return;
    }
    if (!this.booted && hasLogin()) void this.boot();
  }

  close(): void {
    this.g.hud.set({ online: null });
    this.set({ error: null, note: null });
  }

  private askChoice(open: boolean): void {
    const w: OnlineWindow | null = open ? 'choice' : null;
    if (open || this.g.hud.state.online === 'choice') this.g.hud.set({ online: w });
  }

  // ---- leaderboards

  async openBoard(id: BoardId): Promise<void> {
    this.set({ note: null });
    if (!this.booted && hasLogin()) {
      this.set({ board: id, view: this.cache.get(id)?.view ?? LOADING });
      await this.boot();
    }
    if (this.state.who !== 'none' && performance.now() - this.scoresAt >= SCORE_GAP_MS) {
      // own score first, so the list already has it; the list doesn't wait long for it
      this.set({ board: id, view: this.cache.get(id)?.view ?? LOADING });
      await Promise.race([this.submit().catch((e) => this.lost(e)), new Promise((r) => setTimeout(r, 1500))]);
      if (this.state.board !== id) return;
    }
    await this.load(id);
  }

  async load(id: BoardId, force = false): Promise<void> {
    const req = ++this.boardReq;
    const hit = this.cache.get(id);
    const held = this.heldBoards.includes(id);
    if (hit && !force && performance.now() - hit.at < BOARD_FRESH_MS) {
      this.set({ board: id, view: hit.view, held });
      return;
    }
    this.set({ board: id, view: hit?.view ?? LOADING, held });
    let view: BoardView;
    try {
      const r = await rpc<BoardResult>('leaderboard', { p_game: GAME_ID, p_board: id, p_limit: TOP });
      if (!r.ok) throw new OnlineError(r.error ?? 'server');
      view = { status: 'ready', rows: rowsOf(r.rows), myRank: num(r.my_rank), myValue: num(r.my_value), error: null };
      this.cache.set(id, { at: performance.now(), view });
    } catch (e) {
      const err = asError(e);
      if (err.code === 'not_signed_in') {
        this.lost(e);
        err.code = 'network';
      }
      view = { ...LOADING, status: 'error', error: err.code };
    }
    if (req === this.boardReq) this.set({ view });
  }

  /** Send this save's scores when they changed. */
  private async submit(): Promise<void> {
    if (this.state.who === 'none' || !this.state.nickname) return;
    const scores = scoresOf(this.g.save);
    const sig = JSON.stringify(scores);
    this.scoresAt = performance.now();
    if (sig === this.lastScores || sig === '{}') return;
    const r = await rpc<RpcResult & { results?: Record<string, unknown> }>('submit_scores', { p_game: GAME_ID, p_scores: scores });
    if (!r.ok) return;
    this.lastScores = sig;
    const res = r.results ?? {};
    this.heldBoards = BOARD_IDS.filter((id) => res[id] === 'held');
    // held ones are tried again
    if (this.heldBoards.length) this.lastScores = '';
    this.cache.clear();
    this.set({ held: this.heldBoards.includes(this.state.board) });
  }

  // ---- account

  /** One action at a time; failures end up in `error`. */
  private async act(fn: () => Promise<string | null | void>): Promise<boolean> {
    if (this.state.busy) return false;
    this.set({ busy: true, error: null, note: null });
    try {
      const note = await fn();
      this.set({ busy: false, note: note ?? null });
      return true;
    } catch (e) {
      const err = asError(e);
      if (err.code === 'not_signed_in') await this.drop();
      this.set({ busy: false, error: err.code });
      return false;
    }
  }

  /** Choose a nickname; the first time this is what creates the (anonymous) login. */
  join(nickname: string): Promise<boolean> {
    return this.act(async () => {
      const name = nickname.trim().replace(/\s+/g, ' ');
      if (name.length < 3 || name.length > 16) throw new OnlineError('length');
      if (!/^[A-Za-z0-9ČŠŽĆĐčšžćđ]+([ ._-][A-Za-z0-9ČŠŽĆĐčšžćđ]+)*$/.test(name) || !/[A-Za-zČŠŽĆĐčšžćđ]/.test(name)) throw new OnlineError('charset');
      // a stored login is used, never doubled
      if (!this.booted && hasLogin()) this.identify(await loadSession());
      if (this.state.who === 'none') {
        const d = await call((c) => c.auth.signInAnonymously());
        this.identify(d.session);
      }
      this.booted = true;
      this.arm();
      const r = await rpc<RpcResult & { nickname?: unknown }>('set_nickname', { p_nickname: name });
      if (!r.ok) throw new OnlineError(r.error ?? 'server');
      this.set({ nickname: typeof r.nickname === 'string' ? r.nickname : name });
      this.cache.clear();
      await this.submit().catch(() => undefined);
      if (this.g.hud.state.online === 'board') void this.load(this.state.board, true);
      return 'Nickname saved.';
    });
  }

  private credentials(username: string, password: string): { email: string; password: string } {
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new OnlineError('username');
    if (password.length < 8) throw new OnlineError('password');
    return { email: `${u}@${LOGIN_DOMAIN}`, password };
  }

  /** Username + password: a guest keeps their nickname and scores. */
  register(username: string, password: string): Promise<boolean> {
    return this.act(async () => {
      const cred = this.credentials(username, password);
      if (!this.booted && hasLogin()) this.identify(await loadSession());
      if (this.state.who === 'account') return null;
      if (this.state.who === 'guest') {
        const d = await call((c) => c.auth.updateUser(cred));
        if (!d.user || d.user.is_anonymous) throw new OnlineError('email_provider_disabled');
        // the login still says "guest" until it's renewed
        const { session } = await call((c) => c.auth.refreshSession());
        this.identify(session);
      } else {
        const d = await call((c) => c.auth.signUp(cred));
        if (!d.session) throw new OnlineError('email_provider_disabled');
        this.identify(d.session);
      }
      this.booted = true;
      this.arm();
      await this.settle();
      return 'Account created. Keep the username and password safe!';
    });
  }

  signIn(username: string, password: string): Promise<boolean> {
    return this.act(async () => {
      const u = username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(u) || !password) throw new OnlineError('invalid_credentials');
      if (!this.booted && hasLogin()) this.identify(await loadSession());
      const guest = this.state.who === 'guest' ? currentSession()?.access_token : undefined;
      const d = await call((c) => c.auth.signInWithPassword({ email: `${u}@${LOGIN_DOMAIN}`, password }));
      this.identify(d.session);
      this.booted = true;
      this.arm();
      // nobody could ever get back to the guest login: don't leave its scores behind
      if (guest) void rawRpc('delete_my_account', {}, guest).catch(() => undefined);
      this.cache.clear();
      this.lastScores = '';
      await this.settle();
      return 'Signed in.';
    });
  }

  /** Right after signing in. What fails here is tried again by itself. */
  private async settle(): Promise<void> {
    try {
      await this.afterLogin();
    } catch (e) {
      if (asError(e).code === 'not_signed_in') throw e;
    }
  }

  signOut(): Promise<boolean> {
    return this.act(async () => {
      // best effort: what this device has goes up first
      await this.cloud.sync().catch(() => undefined);
      await this.drop();
      return 'Signed out. Your game stays on this device.';
    });
  }

  /** Login, nickname, scores and cloud save, for good. The game on this device stays. */
  deleteAccount(): Promise<boolean> {
    return this.act(async () => {
      const r = await rpc<RpcResult>('delete_my_account');
      if (!r.ok) throw new OnlineError(r.error ?? 'server');
      await this.drop();
      return 'Everything online was deleted. Your game stays on this device.';
    });
  }

  // ---- cloud save

  cloudNow(): Promise<boolean> {
    return this.act(() => this.cloud.sync());
  }
  chooseLater(): void {
    this.cloud.later();
  }
  chooseAgain(): Promise<boolean> {
    return this.act(() => this.cloud.askAgain());
  }
  useLocal(): Promise<boolean> {
    return this.act(() => this.cloud.useLocal());
  }
  useCloud(): void {
    this.cloud.useCloud();
  }
  restore(): void {
    this.cloud.restore();
  }
}
