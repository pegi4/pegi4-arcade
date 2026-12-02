import { useState } from 'react';
import type { Online, OnlineState } from '../online';

/** Nickname field; the first one is what joins the leaderboards. */
export function Nickname({ s, online, button }: { s: OnlineState; online: Online; button: string }) {
  const [name, setName] = useState(s.nickname ?? '');
  return (
    <form
      className="on-row"
      onSubmit={(e) => {
        e.preventDefault();
        void online.join(name);
      }}
    >
      <input value={name} maxLength={16} placeholder="Nickname" aria-label="Nickname" autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
      <button className="btn primary small" disabled={s.busy || name.trim() === (s.nickname ?? '')}>
        {s.busy ? '…' : button}
      </button>
    </form>
  );
}
