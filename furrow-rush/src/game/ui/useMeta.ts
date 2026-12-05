// Hook for the meta module's HUD store.
import { useSyncExternalStore } from 'react';
import { metaHud, type MetaHud } from '../meta/store';

export function useMeta(): MetaHud {
  return useSyncExternalStore(metaHud.subscribe, metaHud.getState);
}
