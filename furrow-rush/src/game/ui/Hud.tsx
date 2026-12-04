// HUD layout: renders every registered panel into its slot (DESIGN §13.4).
import { useSyncExternalStore } from 'react';
import type { GameCtx } from '../ctx';
import type { HudStore } from './hudStore';
import { PANELS, type Slot } from './panels';

const SLOTS: Slot[] = ['worldOverlay', 'topLeft', 'topCenter', 'topRight', 'rightEdge', 'aboveDock', 'bottomDock', 'center', 'sheet', 'modal'];

export function Hud({ store, ctx }: { store: HudStore; ctx: GameCtx }) {
  const s = useSyncExternalStore(store.subscribe, store.getState);
  return (
    <div className="hud">
      {SLOTS.map((slot) => (
        <div key={slot} className={`slot slot-${slot}`}>
          {PANELS.filter((p) => p.slot === slot).map((p) => (
            <p.Component key={p.id} s={s} ctx={ctx} />
          ))}
        </div>
      ))}
      {s.elsewhere && (
        <div className="elsewhere" data-ui>
          <div className="card">
            <h2>Playing in another tab</h2>
            <p>This farm is open somewhere else. Reload to play here.</p>
            <button className="btn primary" onClick={() => location.reload()}>
              Play here
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
