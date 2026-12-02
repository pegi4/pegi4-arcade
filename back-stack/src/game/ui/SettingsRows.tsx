// Feel settings inside the pause menu.
import type { Game } from '../Game';
import type { Settings } from '../state';

function Seg<T extends number>({ label, value, options, onPick }: { label: string; value: T; options: Array<[T, string]>; onPick: (v: T) => void }) {
  return (
    <div className="set-row">
      <span>{label}</span>
      <div className="seg">
        {options.map(([v, text]) => (
          <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onPick(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SettingsRows({ s, game }: { s: Settings; game: Game }) {
  return (
    <div className="settings">
      <Seg label="Shake" value={s.shake} options={[[0, 'Off'], [50, 'Half'], [100, 'Full']]} onPick={(v) => game.setSetting('shake', v)} />
      {game.feel.canVibrate && <Seg label="Haptics" value={s.haptics} options={[[0, 'Off'], [1, 'Light'], [2, 'Full']]} onPick={(v) => game.setSetting('haptics', v)} />}
      <Seg label="Effects" value={s.fx} options={[[0, 'Low'], [1, 'Full']]} onPick={(v) => game.setSetting('fx', v)} />
    </div>
  );
}
