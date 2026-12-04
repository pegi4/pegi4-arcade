import type { PanelProps } from './panels';

export function Settings({ s, ctx }: PanelProps) {
  if (!s.settingsOpen) return null;
  const st = s.settings;
  const set = ctx.actions.setSettings;
  return (
    <div className="modal-bg" data-ui onClick={() => ctx.actions.toggleSettings(false)}>
      <div className="card settings" data-ui onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <label className="row">
          <span>🔊 Volume</span>
          <input type="range" min={0} max={1} step={0.05} value={st.volume} onChange={(e) => set({ volume: +e.target.value })} />
        </label>
        <label className="row">
          <span>🐦 Ambient</span>
          <input type="range" min={0} max={1} step={0.05} value={st.ambient} onChange={(e) => set({ ambient: +e.target.value })} />
        </label>
        <label className="row">
          <span>📳 Shake</span>
          <input type="range" min={0} max={1} step={0.05} value={st.shake} onChange={(e) => set({ shake: +e.target.value })} />
        </label>
        <div className="row toggles">
          <button className={`btn ${st.haptics ? 'primary' : ''}`} onClick={() => set({ haptics: !st.haptics })}>
            Haptics {st.haptics ? 'on' : 'off'}
          </button>
          <button className={`btn ${st.mute ? '' : 'primary'}`} onClick={() => set({ mute: !st.mute })}>
            Sound {st.mute ? 'off' : 'on'}
          </button>
        </div>
        <button className="btn big" onClick={() => ctx.actions.toggleSettings(false)}>
          Back to the farm
        </button>
      </div>
    </div>
  );
}
