import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import { Hud } from './game/ui/Hud';
import { HudStore } from './game/ui/hudStore';

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [store] = useState(() => new HudStore());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let g: Game | null = null;
    let cancelled = false;
    const boot = async () => {
      // the DOM overlay text uses the bundled font: wait briefly so it never flashes
      try {
        await Promise.race([
          Promise.all([document.fonts.load('800 48px "Baloo 2"'), document.fonts.load('600 20px "Baloo 2"')]),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
      } catch {
        /* ignore */
      }
      if (cancelled || !hostRef.current) return;
      try {
        g = new Game(hostRef.current, store);
        g.start();
        setGame(g);
      } catch (e) {
        console.error(e);
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    void boot();
    return () => {
      cancelled = true;
      g?.dispose();
    };
  }, [store]);

  return (
    <div className="app">
      <div className="game-host" ref={hostRef} />
      {game && <Hud ctx={game.ctx} store={store} />}
      {error && (
        <div className="fatal" data-ui>
          <h2>Couldn’t start the farm</h2>
          <p>{error}</p>
          <p>WebGL is required.</p>
        </div>
      )}
    </div>
  );
}
