// Helpers: who they are and the numbers of the camp hands (the kinds that keep
// the camp going instead of making goods). No game objects in here.
import type { UpgradeId, WorkerKind } from './config';
import { strList } from './sanitize';

export const CAMP_KINDS = ['supplier', 'mender', 'banker', 'guard', 'gardener', 'porter'] as const satisfies readonly WorkerKind[];
/** Camp hands: each kind can be sent to rest. */
export type CampKind = (typeof CAMP_KINDS)[number];
const CAMP_SET: ReadonlySet<string> = new Set(CAMP_KINDS);

export const isCamp = (k: WorkerKind): k is CampKind => CAMP_SET.has(k);

export function cleanResting(raw: unknown): CampKind[] {
  return strList<CampKind>(raw, CAMP_SET, CAMP_KINDS.length, true);
}

export interface HelperDef {
  kind: WorkerKind;
  upg: UpgradeId;
  icon: string;
  name: string;
  many: string;
  job: string;
}

export const HELPERS: readonly HelperDef[] = [
  { kind: 'lumberjack', upg: 'workers', icon: '🪓', name: 'Lumberjack', many: 'Lumberjacks', job: 'Chops trees, brings logs to the Sawmill' },
  { kind: 'carrier', upg: 'workers', icon: '🧺', name: 'Carrier', many: 'Carriers', job: 'Takes finished goods to the Market' },
  { kind: 'miner', upg: 'miners', icon: '⛏️', name: 'Miner', many: 'Miners', job: 'Mines rocks for the Stonemason' },
  { kind: 'prospector', upg: 'prospectors', icon: '🔮', name: 'Prospector', many: 'Prospectors', job: 'Mines crystals for the Jeweler' },
  { kind: 'digger', upg: 'diggers', icon: '🌋', name: 'Digger', many: 'Diggers', job: 'Mines gold ore and obsidian for the factories' },
  { kind: 'fisher', upg: 'fishers', icon: '🎣', name: 'Fisher', many: 'Fishers', job: 'Sells fish and pearls from the lagoon' },
  { kind: 'supplier', upg: 'suppliers', icon: '🏹', name: 'Supplier', many: 'Suppliers', job: 'Keeps the towers loaded: spare goods first, else they gather' },
  { kind: 'mender', upg: 'menders', icon: '🔨', name: 'Mender', many: 'Menders', job: 'Repairs walls, buildings and towers, needs no goods' },
  { kind: 'banker', upg: 'bankers', icon: '🎩', name: 'Banker', many: 'Bankers', job: 'Brings the gold mound to your wallet' },
  { kind: 'guard', upg: 'guards', icon: '⚔️', name: 'Guard', many: 'Guards', job: 'Fights raiders at the gates and in camp' },
  { kind: 'gardener', upg: 'gardeners', icon: '🌱', name: 'Gardener', many: 'Gardeners', job: 'Everything within 6 m regrows 30% faster' },
  { kind: 'porter', upg: 'porters', icon: '🗼', name: 'Spire Porter', many: 'Spire Porters', job: 'Takes finished goods to the Great Spire' },
];

export const CAMP = {
  supplier: {
    /** Logs / stones a pile keeps for its building. */
    reserve: 20,
    /** A tower is worth a trip when this much is missing (items, share of its cap). */
    minItems: 4,
    minShare: 0.15,
  },
  mender: {
    /** Wall HP per blow: so much, plus a share of the maximum. */
    flat: 3,
    share: 0.002,
    perCrew: 0.05,
    /** Walls in better shape than this can wait. */
    below: 0.97,
  },
  banker: {
    /** Smallest mound worth a trip, smallest sack, share of the mound in one sack (Crew Training adds). */
    from: 30,
    sack: 80,
    share: 0.1,
    perCrew: 0.0025,
  },
  guard: { base: 1.5, perWave: 0.12, waves: 60, leash: 13, reach: 1.25, pace: 1.2 },
  gardener: { radius: 6, regrow: 0.7, secs: 4 },
  porter: { stage: 5 },
};
