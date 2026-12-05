// ORDERED system registration list (DESIGN §13). M2 modules append ONE line each;
// the run order comes from each system's `order`, not from this list.
import { fieldsSystem } from '../field/fields';
import { garageSystem } from '../vehicles/garage';
import { worldSystem } from '../world/props';
import type { SystemFactory } from '../registry';
import { chaserSystem } from './chaser';
import { agronomySystem } from './agronomy';
import { assistSystem } from './assist';
import { comboSystem } from './combo';
import { crewSystem } from './crew';
import { depotSystem } from './depot';
import { economySystem } from './economy';
import { fxSystem } from './fx';
import { goalsSystem } from './goals';
import { haulSystem } from './haul';
import { levelsSystem } from './levels';
import { offlineSystem } from './offline';
import { padsSystem } from './pads';
import { settingsSystem } from './settings';
import { shopSystem } from './shop';
import { siloSystem } from './silo';
import { tankSystem } from './tank';
import { balesSystem } from './bales';
import { marketSystem } from './market';
import { ordersSystem } from './orders';
import { skySystem } from './sky';
import { crowsSystem } from './crows';
import { almanacSystem } from './almanac';
import { metaSystem } from './meta';
import { challengesSystem } from './challenges';
import { festivalSystem } from './festival';

export const SYSTEMS: SystemFactory[] = [
  worldSystem,
  settingsSystem,
  garageSystem,
  fieldsSystem,
  assistSystem,
  tankSystem,
  economySystem,
  comboSystem,
  shopSystem,
  padsSystem,
  levelsSystem,
  goalsSystem,
  offlineSystem,
  fxSystem,
  crewSystem,
  chaserSystem,
  balesSystem,
  agronomySystem,
  haulSystem,
  siloSystem,
  depotSystem,
  marketSystem,
  ordersSystem,
  skySystem,
  crowsSystem,
  almanacSystem,
  metaSystem,
  challengesSystem,
  festivalSystem,
];
