// Machine silhouettes added by M2 modules: `svg:<id>` icons that icons.tsx looks up
// after its own (registered at module load, before the HUD renders).
import type { JSX } from 'react';

export const EXTRA_ICONS: Record<string, () => JSX.Element> = {};

export function registerIcon(id: string, C: () => JSX.Element): void {
  EXTRA_ICONS[id] = C;
}
