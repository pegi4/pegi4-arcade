import { useSyncExternalStore } from 'react';
import type { Online, OnlineState } from '../online';
import { message } from '../messages';

export function useOnline(o: Online): OnlineState {
  return useSyncExternalStore(o.subscribe, o.getState);
}

export function Status({ s }: { s: OnlineState }) {
  if (s.error) return <p className="on-msg bad" role="alert">{message(s.error)}</p>;
  return s.note ? <p className="on-msg good">{s.note}</p> : null;
}

export function when(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
