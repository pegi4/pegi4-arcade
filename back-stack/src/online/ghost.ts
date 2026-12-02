// A guest whose player signed in to an account: its nickname and scores are
// removed with its own token. That is kept until it worked, so a lost request
// can't leave an entry behind that nobody can ever reach again.
import { OnlineError, asError, rawRpc } from './client';

const KEY = 'backstack.guest';

interface Ghost {
  uid: string;
  token: string;
  nickname: string | null;
  /** The token is good until then (epoch ms). */
  until: number;
}

function load(): Ghost | null {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Ghost> | null;
    if (!g || typeof g.uid !== 'string' || typeof g.token !== 'string') return null;
    return { uid: g.uid, token: g.token, nickname: typeof g.nickname === 'string' ? g.nickname : null, until: typeof g.until === 'number' ? g.until : 0 };
  } catch {
    return null;
  }
}

let held = load();

function keep(g: Ghost | null): void {
  held = g;
  try {
    if (g) localStorage.setItem(KEY, JSON.stringify(g));
    else localStorage.removeItem(KEY);
  } catch {
    /* this visit only */
  }
}

export const hasGhost = (): boolean => held !== null;

/** The guest login `uid` was left for an account. */
export function leaveGuest(uid: string, token: string, nickname: string | null, until: number): void {
  keep({ uid, token, nickname, until });
}

/**
 * Remove the guest that was left behind. The nickname it set free, if any.
 * `me`: who is signed in now; nobody's own login is ever removed here (and the
 * server only lets guests go this way).
 */
export async function buryGuest(me: string | null): Promise<string | null> {
  const g = held;
  if (!g) return null;
  if (g.uid === me) {
    keep(null);
    return null;
  }
  for (let i = 0; i < 2; i++) {
    try {
      const r = await rawRpc('delete_guest', {}, g.token);
      if (!r.ok && r.error !== 'not_guest') throw new OnlineError('server');
      if (held === g) keep(null);
      return r.ok ? g.nickname : null;
    } catch (e) {
      // the guest no longer exists: an earlier try got through
      if (asError(e).code === 'gone') {
        if (held === g) keep(null);
        return g.nickname;
      }
    }
  }
  if (held === g && Date.now() > g.until) keep(null);
  return null;
}
