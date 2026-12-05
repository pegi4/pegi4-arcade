// PANEL registration list (DESIGN §13.4). M2 modules append ONE line each.
import type { ComponentType } from 'react';
import type { GameCtx } from '../ctx';
import type { HudState } from './hudStore';
import { Banner, Stamp } from './Banner';
import { ComboMeter } from './ComboMeter';
import { CropStrip } from './CropStrip';
import { Dock } from './Dock';
import { FieldRings, PadLabels } from './FieldRings';
import { GoalCard } from './GoalCard';
import { Hints } from './Hints';
import { OfflineCard } from './OfflineCard';
import { Settings } from './Settings';
import { TankCapsule } from './TankCapsule';
import { Toasts } from './Toasts';
import { LevelPill, MoneyRoller } from './TopBar';
import { AlmanacLabel } from './AlmanacSheet';
import { MetaSheet, TrophyButton, UnlockCard } from './Trophies';

export type Slot = 'topLeft' | 'topCenter' | 'topRight' | 'rightEdge' | 'bottomDock' | 'aboveDock' | 'center' | 'sheet' | 'modal' | 'worldOverlay';

export interface PanelProps {
  s: HudState;
  ctx: GameCtx;
}

export interface Panel {
  id: string;
  slot: Slot;
  Component: ComponentType<PanelProps>;
}

export const PANELS: Panel[] = [
  { id: 'rings', slot: 'worldOverlay', Component: FieldRings },
  { id: 'padLabels', slot: 'worldOverlay', Component: PadLabels },
  { id: 'money', slot: 'topLeft', Component: MoneyRoller },
  { id: 'goal', slot: 'topCenter', Component: GoalCard },
  { id: 'level', slot: 'topRight', Component: LevelPill },
  { id: 'tank', slot: 'rightEdge', Component: TankCapsule },
  { id: 'combo', slot: 'rightEdge', Component: ComboMeter },
  { id: 'crops', slot: 'topCenter', Component: CropStrip },
  { id: 'dock', slot: 'bottomDock', Component: Dock },
  { id: 'banner', slot: 'center', Component: Banner },
  { id: 'stamp', slot: 'center', Component: Stamp },
  { id: 'hints', slot: 'center', Component: Hints },
  { id: 'toasts', slot: 'center', Component: Toasts },
  { id: 'settings', slot: 'modal', Component: Settings },
  { id: 'offline', slot: 'modal', Component: OfflineCard },
  { id: 'almanacLabel', slot: 'worldOverlay', Component: AlmanacLabel },
  { id: 'metaCard', slot: 'center', Component: UnlockCard },
  { id: 'metaButton', slot: 'modal', Component: TrophyButton },
  { id: 'metaSheet', slot: 'modal', Component: MetaSheet },
];
