// useSyncExternalStore store. Systems write into `draft`; the HUD system publishes
// a fresh snapshot at most 10 times a second. Banners, stamps and toasts go through
// one queue released ~0.4 s apart, so big moments never pile up on one spot.
import type { OfflineReport } from '../registry';
import { moment } from './moment';
import type { CropId, FieldId, VehicleId } from '../state';

export interface GoalView {
  index: number;
  text: string;
  icon: string;
  progress: number;
  /** Short progress label like "120 / 192". */
  count: string;
  reward: number;
  vehicle: VehicleId | null;
}

export interface DockChip {
  id: VehicleId;
  icon: string;
  name: string;
  badge: string;
  badgeKind: 'ripe' | 'over' | 'sell' | 'full' | 'idle' | 'pct' | 'hint' | '';
  active: boolean;
  pulse: boolean;
}

export interface CropCard {
  id: CropId;
  icon: string;
  name: string;
  price: number;
  seed: number;
  /** Grow time (s) and net $ per cell (yield x price - seed). */
  grow: number;
  net: number;
  selected: boolean;
  disabled: boolean;
}

export interface RingView {
  id: FieldId;
  icon: string;
  text: string;
  /** 'sale': a locked field's FOR SALE sign. */
  kind: 'work' | 'grow' | 'ripe' | 'over' | 'idle' | 'sale' | 'crew';
  pct: number;
}

export interface PadView {
  id: string;
  icon: string;
  title: string;
  price: string;
  state: 'ok' | 'poor' | 'locked' | 'max';
  progress: number;
  near: boolean;
  /** 'card': one of the 2 nearest pads (title + price); 'mini': icon + price only. */
  size: 'card' | 'mini';
  /** The driven machine stands over this pad's label: it fades. */
  fade: boolean;
}

export interface BannerView {
  id: number;
  title: string;
  sub: string;
  kind: 'field' | 'level' | 'goal' | 'finish' | 'buy';
  grade: string;
  /** Unlock list (a level-up card); empty for plain banners. */
  list: string[];
  /** Seconds on screen. */
  secs: number;
}

export interface ToastView {
  id: number;
  icon: string;
  text: string;
}

export interface StampView {
  id: number;
  text: string;
  kind: 'full' | 'grade' | 'combo' | 'perfect' | 'finish' | 'upgrade';
}

export interface SettingsState {
  volume: number;
  ambient: number;
  shake: number;
  haptics: boolean;
  mute: boolean;
}

export interface HudState {
  money: number;
  level: number;
  xp: number;
  xpPrev: number;
  xpNext: number;
  goal: GoalView | null;
  tankUnits: number;
  tankCap: number;
  tankCrop: string;
  tankShow: boolean;
  combo: number;
  comboStep: number;
  comboLabel: string;
  comboMult: number;
  /** 0..1 of the gap timer left before the combo breaks. */
  comboDrain: number;
  dock: DockChip[];
  active: VehicleId;
  crops: CropCard[] | null;
  rings: RingView[];
  pads: PadView[];
  banner: BannerView | null;
  toasts: ToastView[];
  stamp: StampView | null;
  settings: SettingsState;
  settingsOpen: boolean;
  thumb: boolean;
  /** Unit screen direction the ghost thumb drags (toward the goal). */
  thumbDx: number;
  thumbDy: number;
  /** One-time tutorial hint key (none in use: driving needs no lesson). */
  hint: string;
  offline: OfflineReport[] | null;
  elsewhere: boolean;
  newer: boolean;
  coinHits: number;
}

type Listener = () => void;

export const defaultSettings = (): SettingsState => ({ volume: 0.8, ambient: 0.6, shake: 1, haptics: true, mute: false });

export class HudStore {
  draft: HudState = {
    money: 0,
    level: 1,
    xp: 0,
    xpPrev: 0,
    xpNext: 400,
    goal: null,
    tankUnits: 0,
    tankCap: 220,
    tankCrop: '🌾',
    tankShow: true,
    combo: 0,
    comboStep: 0,
    comboLabel: '',
    comboMult: 1,
    comboDrain: 1,
    dock: [],
    active: 'combine',
    crops: null,
    rings: [],
    pads: [],
    banner: null,
    toasts: [],
    stamp: null,
    settings: defaultSettings(),
    settingsOpen: false,
    thumb: false,
    thumbDx: 0,
    thumbDy: -1,
    hint: '',
    offline: null,
    elsewhere: false,
    newer: false,
    coinHits: 0,
  };
  state: HudState = { ...this.draft };
  private listeners = new Set<Listener>();
  private dirty = false;
  private seq = 1;
  private queue: Array<{ lane: 'banner' | 'stamp' | 'toast'; run: () => void; at: number }> = [];
  /** A tip is on screen (big cards wait for it). */
  tipShowing(): boolean {
    return this.draft.toasts.length > 0;
  }
  /** Seconds since start (queue ages). */
  private clock = 0;
  private gapT = 0;
  private bannerT = 0;
  private stampT = 0;
  /** Queue clock when the last tip left the screen. */
  private toastEnd = -99;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): HudState => this.state;

  /** Mark the draft changed (published on the next 10 Hz tick). */
  touch(): void {
    this.dirty = true;
  }

  /** Publish a snapshot now if anything changed (or `force`). */
  flush(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    const d = this.draft;
    this.state = { ...d, dock: d.dock.map((c) => ({ ...c })), rings: d.rings.map((r) => ({ ...r })), pads: d.pads.map((p) => ({ ...p })), crops: d.crops ? d.crops.map((c) => ({ ...c })) : null, goal: d.goal ? { ...d.goal } : null, toasts: d.toasts.slice(), settings: { ...d.settings } };
    for (const l of this.listeners) l();
  }

  nextId(): number {
    return this.seq++;
  }

  banner(title: string, sub: string, kind: BannerView['kind'], grade = '', list: string[] = []): void {
    this.queue.push({
      lane: 'banner',
      at: this.clock,
      run: () => {
        const secs = kind === 'level' ? Math.min(5, 2.8 + 0.35 * Math.max(0, list.length - 2)) : 2.3;
        this.draft.banner = { id: this.nextId(), title, sub, kind, grade, list, secs };
        this.bannerT = secs;
        moment.claim(this.bannerT);
        this.flush(true);
      },
    });
  }

  toast(icon: string, text: string): void {
    this.queue.push({
      lane: 'toast',
      at: this.clock,
      run: () => {
        const t = { id: this.nextId(), icon, text };
        // one tip on screen at a time: M2 levels unlock several things at once, the rest wait
        this.draft.toasts = [t];
        this.flush(true);
        setTimeout(() => {
          const n = this.draft.toasts.length;
          this.draft.toasts = this.draft.toasts.filter((x) => x.id !== t.id);
          if (this.draft.toasts.length !== n) this.toastEnd = this.clock;
          this.flush(true);
        }, 3200);
      },
    });
  }

  stamp(text: string, kind: StampView['kind']): void {
    this.queue.push({
      lane: 'stamp',
      at: this.clock,
      run: () => {
        this.draft.stamp = { id: this.nextId(), text, kind };
        this.stampT = 1.15;
        this.flush(true);
      },
    });
  }

  /**
   * A tip may show: none on screen and no big moment (banner, trophy card) on, and while
   * the machine is driven a few seconds since the last one (the rest wait for a stop, or the gap).
   */
  private tipFree(): boolean {
    if (this.draft.toasts.length || !moment.free()) return false;
    return !moment.driving || this.clock - this.toastEnd > TIP_DRIVE_GAP;
  }

  /** Release queued banners/stamps/toasts: one every QUEUE_GAP s, one banner and one stamp on screen at a time. */
  pump(dt: number): void {
    moment.tick(dt);
    this.clock += dt;
    // a busy minute (a multi-level jump, an offline return) must not replay old news for
    // a minute after: banners that waited ~10 s and toasts that waited ~15 s are dropped
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const it = this.queue[i];
      const age = this.clock - it.at;
      if ((it.lane === 'banner' && age > BANNER_STALE) || (it.lane === 'toast' && age > TOAST_STALE) || (it.lane === 'stamp' && age > 4)) this.queue.splice(i, 1);
    }
    this.gapT -= dt;
    this.bannerT -= dt;
    this.stampT -= dt;
    if (this.gapT > 0 || !this.queue.length) return;
    for (let i = 0; i < this.queue.length; i++) {
      const it = this.queue[i];
      if ((it.lane === 'banner' && (this.bannerT > 0 || !moment.free())) || (it.lane === 'stamp' && this.stampT > 0) || (it.lane === 'toast' && !this.tipFree())) continue;
      this.queue.splice(i, 1);
      this.gapT = QUEUE_GAP;
      it.run();
      return;
    }
  }
}

/** Seconds between two queued HUD moments. */
export const QUEUE_GAP = 0.4;
/** A queued banner older than this is dropped (s). */
const BANNER_STALE = 10;
const TOAST_STALE = 30;
/** While driving, tips are this far apart (s): never a stack over where you are heading. */
const TIP_DRIVE_GAP = 5;
