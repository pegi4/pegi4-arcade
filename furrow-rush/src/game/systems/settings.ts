// Settings slice (volume, ambient, shake, haptics, mute) and the HUD actions for it.
import type { GameCtx } from '../ctx';
import type { System } from '../registry';
import { bool, clampNum, isObj } from '../save/sanitize';
import { defaultSettings, type SettingsState } from '../ui/hudStore';

export function settingsSystem(): System<SettingsState> {
  let ctx: GameCtx;
  let st: SettingsState;

  const apply = () => {
    ctx.sfx.setVolumes(st.volume, st.ambient, st.mute);
    ctx.fx.juice.setSettings(st);
    ctx.settings = st;
    ctx.hud.draft.settings = st;
  };

  return {
    id: 'settings',
    order: 90,
    slice: {
      def: defaultSettings,
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const d = defaultSettings();
        return {
          volume: clampNum(o.volume, 0, 1, false, d.volume),
          ambient: clampNum(o.ambient, 0, 1, false, d.ambient),
          shake: clampNum(o.shake, 0, 1, false, d.shake),
          haptics: bool(o.haptics, d.haptics),
          mute: bool(o.mute, d.mute),
        };
      },
    },
    init(c, s) {
      ctx = c;
      st = s;
      apply();
      ctx.sfx.onUnlock = apply;
      ctx.actions.setSettings = (p) => {
        Object.assign(st, p);
        apply();
        ctx.hud.flush(true);
        ctx.saveNow();
      };
      ctx.actions.toggleSettings = (open) => {
        ctx.hud.draft.settingsOpen = open;
        ctx.sfx.pop();
        ctx.hud.flush(true);
      };
    },
    save: () => st,
  };
}
