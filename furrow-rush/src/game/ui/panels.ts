// PANEL registration list (DESIGN §13.4). M2 modules append ONE line each.
import type { ComponentType } from 'react';
import type { GameCtx } from '../ctx';
import type { HudState } from './hudStore';
import { AgroHint, WeedBadges } from './AgronomyHud';
import { Banner, Stamp } from './Banner';
import { BaleGauge, BaleSkip, BaleTags } from './BaleGauge';
import { ComboMeter } from './ComboMeter';
import { CropStrip } from './CropStrip';
import { Dock } from './Dock';
import { FieldRings, PadLabels } from './FieldRings';
import { GoalCard } from './GoalCard';
import { Hints } from './Hints';
import { PeekMark } from './PeekMark';
import { ParkBubble } from './ParkBubble';
import { CrewPill, CrewSheet, CrewTags } from './CrewSheet';
import { OfflineEarnings } from './OfflineEarnings';
import { Settings } from './Settings';
import { SiloGauge, TrailerGauge } from './SiloGauge';
import { TankCapsule } from './TankCapsule';
import { Toasts } from './Toasts';
import { LevelPill, MoneyRoller } from './TopBar';
import { MarketLabels, OrderSheet, OrdersButton } from './OrderBoard';
import { PriceArrows } from './PriceArrows';
import { Forecast, SkyAlert, SkyMarks, SkyTint } from './Forecast';
import { AlmanacLabel } from './AlmanacSheet';
import { MetaSheet, TrophyButton, UnlockCard } from './Trophies';
import { BountyTag, FestivalCard, ParChip } from './Challenges';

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
  { id: 'weedBadges', slot: 'worldOverlay', Component: WeedBadges },
  { id: 'peekMark', slot: 'worldOverlay', Component: PeekMark },
  { id: 'parkBubble', slot: 'worldOverlay', Component: ParkBubble },
  { id: 'money', slot: 'topLeft', Component: MoneyRoller },
  { id: 'goal', slot: 'topCenter', Component: GoalCard },
  { id: 'agroHint', slot: 'topCenter', Component: AgroHint },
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
  { id: 'offline', slot: 'modal', Component: OfflineEarnings },
  { id: 'crewTags', slot: 'worldOverlay', Component: CrewTags },
  { id: 'crewPill', slot: 'topLeft', Component: CrewPill },
  { id: 'crewSheet', slot: 'sheet', Component: CrewSheet },
  { id: 'bales', slot: 'rightEdge', Component: BaleGauge },
  { id: 'baleSkip', slot: 'aboveDock', Component: BaleSkip },
  { id: 'baleTags', slot: 'worldOverlay', Component: BaleTags },
  { id: 'haulGauges', slot: 'worldOverlay', Component: SiloGauge },
  { id: 'trailer', slot: 'rightEdge', Component: TrailerGauge },
  { id: 'marketLabels', slot: 'worldOverlay', Component: MarketLabels },
  { id: 'orders', slot: 'rightEdge', Component: OrdersButton },
  { id: 'orderSheet', slot: 'sheet', Component: OrderSheet },
  { id: 'prices', slot: 'aboveDock', Component: PriceArrows },
  { id: 'skyTint', slot: 'worldOverlay', Component: SkyTint },
  { id: 'skyMarks', slot: 'worldOverlay', Component: SkyMarks },
  { id: 'forecast', slot: 'rightEdge', Component: Forecast },
  { id: 'skyAlert', slot: 'center', Component: SkyAlert },
  { id: 'almanacLabel', slot: 'worldOverlay', Component: AlmanacLabel },
  { id: 'metaCard', slot: 'center', Component: UnlockCard },
  { id: 'metaButton', slot: 'modal', Component: TrophyButton },
  { id: 'metaSheet', slot: 'modal', Component: MetaSheet },
  { id: 'parChip', slot: 'topCenter', Component: ParChip },
  { id: 'bountyTag', slot: 'worldOverlay', Component: BountyTag },
  { id: 'festival', slot: 'modal', Component: FestivalCard },
];
