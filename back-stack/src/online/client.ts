// The Supabase client: loaded on first use as its own chunk, every request with
// a timeout, every failure turned into a short code (see messages.ts).
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** Where the SDK keeps the login (every game of the arcade shares it). */
const AUTH_KEY = 'pegi4arcade.auth';
const TIMEOUT_MS = 10_000;

export class OnlineError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** Set up, and not inside the Android app (it has no online features). */
export function onlineAvailable(): boolean {
  if (!SUPABASE_URL || !SUPABASE_KEY) return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return !cap?.isNativePlatform?.();
}

/** Somebody is signed in on this device (tells without loading anything). */
export function hasLogin(): boolean {
  try {
    return localStorage.getItem(AUTH_KEY) !== null;
  } catch {
    return false;
  }
}

const timedFetch: typeof fetch = (input, init) => {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  const outer = init?.signal;
  if (outer?.aborted) ac.abort();
  else outer?.addEventListener('abort', () => ac.abort(), { once: true });
  return fetch(input, { ...init, signal: ac.signal }).finally(() => clearTimeout(t));
};

/** Gives up after a while, whatever the SDK is waiting for. */
function within<T>(p: PromiseLike<T>, ms = TIMEOUT_MS + 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new OnlineError('network')), ms);
    p.then(resolve, reject).then(() => clearTimeout(t));
  });
}

/** The login is missing, expired for good, or its player no longer exists. */
const SIGNED_OUT = new Set(['28000', '42501', 'PGRST301', 'PGRST303', 'session_not_found', 'user_not_found', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt']);

/** Any failure as an OnlineError. */
export function asError(e: unknown): OnlineError {
  if (e instanceof OnlineError) return e;
  const o = (typeof e === 'object' && e !== null ? e : {}) as { code?: unknown; status?: unknown; name?: unknown };
  const status = typeof o.status === 'number' ? o.status : 0;
  const code = typeof o.code === 'string' ? o.code : '';
  if (status === 429 || code.startsWith('over_')) return new OnlineError('rate_limited');
  if (SIGNED_OUT.has(code) || o.name === 'AuthSessionMissingError') return new OnlineError('not_signed_in');
  if (/^[a-z_]+$/.test(code)) return new OnlineError(code);
  if (o.name === 'AuthRetryableFetchError' || status === 0 || status >= 500) return new OnlineError('network');
  return new OnlineError('server');
}

let loading: Promise<SupabaseClient> | null = null;
let session: Session | null = null;
let onSession: ((s: Session | null) => void) | null = null;

/** The session as last seen (kept fresh by the SDK). */
export const currentSession = (): Session | null => session;

/** Called whenever the login changes. */
export function watchSession(fn: (s: Session | null) => void): void {
  onSession = fn;
}

export function client(): Promise<SupabaseClient> {
  loading ??= (async () => {
    let sdk: typeof import('@supabase/supabase-js');
    try {
      sdk = await within(import('@supabase/supabase-js'), 20_000);
    } catch {
      throw new OnlineError('network');
    }
    const c = sdk.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { fetch: timedFetch },
    });
    c.auth.onAuthStateChange((_event, s) => {
      session = s;
      onSession?.(s);
    });
    return c;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** The stored login, refreshed if it has to be. */
export async function loadSession(): Promise<Session | null> {
  const c = await client();
  const { data, error } = await within(c.auth.getSession());
  if (error) throw asError(error);
  session = data.session;
  return session;
}

interface Answer {
  data: unknown;
  error: unknown;
  status?: number;
}
/** The data of a call that worked. */
type Data<R> = R extends { error: null } ? (R extends { data: infer D } ? D : never) : never;

/** Any SDK call: one timeout, one kind of error. */
export async function call<R extends Answer>(fn: (c: SupabaseClient) => PromiseLike<R>): Promise<Data<R>> {
  const c = await client();
  let res: R;
  try {
    res = await within(fn(c));
  } catch (e) {
    throw asError(e);
  }
  const err = res.error;
  if (err) {
    const { code, name, status } = err as { code?: unknown; name?: unknown; status?: unknown };
    throw asError({ code, name, status: status ?? res.status });
  }
  return res.data as Data<R>;
}

export interface RpcResult {
  ok: boolean;
  error?: string;
}

/** A database function. They answer {ok: false, error} for expected failures. */
export async function rpc<T extends RpcResult>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r: unknown = await call((c) => c.rpc(name, args));
  if (typeof r !== 'object' || r === null || typeof (r as RpcResult).ok !== 'boolean') throw new OnlineError('server');
  return r as T;
}

/**
 * A database function without the SDK: sent in the same tick, so it still leaves
 * while the page is closing, and it can speak for a login that isn't the current one.
 */
export function rawRpc(name: string, args: unknown, token: string): Promise<RpcResult> {
  const body = JSON.stringify(args);
  return timedFetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    // browsers refuse keepalive bodies over 64 kB
    keepalive: body.length < 60_000,
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    body,
  }).then((r) => {
    if (!r.ok) throw new OnlineError(r.status === 429 ? 'rate_limited' : r.status === 401 || r.status === 403 ? 'not_signed_in' : 'server');
    return r.json() as Promise<RpcResult>;
  });
}
