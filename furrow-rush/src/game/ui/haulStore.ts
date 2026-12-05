// Small external store for the haul HUD (trailer capsule, silo + train gauges), so
// the shared HudState stays untouched. Systems write `draft`; `publish()` (<= 10 Hz)
// hands React a fresh snapshot when something changed.

export interface HaulView {
  truckOwned: boolean;
  truckActive: boolean;
  /** The trailer gauge shows (truck driven, or grain coming in). */
  trailerShow: boolean;
  units: number;
  cap: number;
  value: number;
  icon: string;
  tipping: boolean;
  receiving: boolean;
  siloBuilt: boolean;
  siloLevel: number;
  siloUnits: number;
  siloCap: number;
  /** 'sell' while it sells, 'hold' while the price is below base, 'empty', 'full'. */
  siloState: 'sell' | 'hold' | 'empty' | 'full';
  siloIcon: string;
  siloNear: boolean;
  depotBuilt: boolean;
  train: number;
  trainCap: number;
  /** 'here', 'leaving', 'away', 'arriving'. */
  trainState: 'here' | 'leaving' | 'away' | 'arriving';
  trains: number;
  depotNear: boolean;
}

type Listener = () => void;

class HaulStore {
  draft: HaulView = {
    truckOwned: false,
    truckActive: false,
    trailerShow: false,
    units: 0,
    cap: 1,
    value: 0,
    icon: '🌾',
    tipping: false,
    receiving: false,
    siloBuilt: false,
    siloLevel: 0,
    siloUnits: 0,
    siloCap: 1,
    siloState: 'empty',
    siloIcon: '🌾',
    siloNear: false,
    depotBuilt: false,
    train: 0,
    trainCap: 1,
    trainState: 'here',
    trains: 0,
    depotNear: false,
  };
  private state: HaulView = { ...this.draft };
  private listeners = new Set<Listener>();
  private dirty = true;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  get = (): HaulView => this.state;

  touch(): void {
    this.dirty = true;
  }

  publish(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.state = { ...this.draft };
    for (const l of this.listeners) l();
  }
}

export const haulHud = new HaulStore();
