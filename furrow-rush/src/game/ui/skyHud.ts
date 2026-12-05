// The sky module's own little HUD store (forecast pill, storm + crow markers, sky
// tint overlays, weather alerts). The sky/crows systems write `draft`; the sky
// system publishes a snapshot at most 10 times a second. Kept apart from the M1
// HudState so the module never edits a shared store.
import type { WeatherKind } from '../config/sky';
import { moment } from './moment';

export interface ForecastView {
  /** 'mud': fields still drying after the weather. */
  kind: WeatherKind | 'mud';
  icon: string;
  name: string;
  /** 'warn': forecast countdown; 'active': the weather is on. */
  phase: 'warn' | 'active';
  /** Whole seconds left in the phase. */
  secs: number;
  /** 0..1 of the phase left. */
  frac: number;
  effect: string;
  /** One-time explainer bubble ('' = none). */
  hint: string;
  /** The active vehicle is slowed by mud. */
  mud: boolean;
}

export interface MarkView {
  /** Anchor id (also the React key). */
  id: string;
  icon: string;
  text: string;
  sub: string;
  kind: 'storm' | 'hail' | 'crows';
  /** 0..1 of the countdown left. */
  frac: number;
  urgent: boolean;
}

export interface SkyAlertView {
  id: number;
  icon: string;
  /** `{t}` in the title or sub is the live countdown (SkyView.alertSecs). */
  title: string;
  sub: string;
  kind: WeatherKind | 'crows' | 'saved' | 'damage' | 'info';
  /** Weather phase the alert belongs to ('storm:1'); it is dropped once the phase changes. */
  key: string;
  /** SkyHud clock when it was queued (stale non-urgent alerts are dropped). */
  at: number;
  /** Seconds on screen (urgent warnings stay longer, their countdown ticking live). */
  secs: number;
}

export interface SkyView {
  forecast: ForecastView | null;
  storm: MarkView | null;
  crows: MarkView[];
  /** Screen tint strengths 0..1. */
  tint: { rain: number; heat: number; golden: number; storm: number };
  /** Rainbow / lightning flash ids (a new id replays the animation; 0 = none). */
  rainbow: number;
  flash: number;
  alert: SkyAlertView | null;
  /** Live countdown for `{t}` in the alert (whole seconds). */
  alertSecs: number;
}

/** Replace `{t}` with a m:ss countdown. */
export function liveText(s: string, secs: number): string {
  if (!s.includes('{t}')) return s;
  const n = Math.max(0, Math.ceil(secs));
  return s.replace('{t}', `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`);
}

type Listener = () => void;

const ALERT_SECS = 3.2;
const URGENT_SECS = 5.5;
/** A queued alert that could not show for this long is old news: dropped. */
const STALE_SECS = 10;

export class SkyHud {
  draft: SkyView = { forecast: null, storm: null, crows: [], tint: { rain: 0, heat: 0, golden: 0, storm: 0 }, rainbow: 0, flash: 0, alert: null, alertSecs: 0 };
  /** Current weather phase ('storm:1', '' when calm), set by the sky system every frame. */
  phaseKey = '';
  private clock = 0;
  state: SkyView = this.snapshot();
  private listeners = new Set<Listener>();
  private seq = 1;
  private queue: SkyAlertView[] = [];
  private alertT = 0;
  private urgent = new Set<number>();
  /** Set by the sky system: a tap on the forecast pill shows its hint again. */
  onPillTap: () => void = () => {};

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): SkyView => this.state;

  reset(): void {
    const d = this.draft;
    d.forecast = null;
    d.storm = null;
    d.crows.length = 0;
    d.tint.rain = d.tint.heat = d.tint.golden = d.tint.storm = 0;
    d.alert = null;
    this.queue.length = 0;
    this.urgent.clear();
    this.alertT = 0;
    this.phaseKey = '';
  }

  nextId(): number {
    return this.seq++;
  }

  /**
   * Queue a big weather announcement (one on screen at a time). `urgent` ones (danger
   * and short windows) jump the queue and never wait for the shared centre gate; a
   * `key`ed alert only lives while that weather phase does.
   */
  alert(icon: string, title: string, sub: string, kind: SkyAlertView['kind'], urgent = false, key = ''): void {
    const a: SkyAlertView = { id: this.nextId(), icon, title, sub, kind, key, at: this.clock, secs: urgent ? URGENT_SECS : ALERT_SECS };
    // a newer alert for the same phase replaces a queued one
    if (key) for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].key === key) this.queue.splice(i, 1);
    if (urgent) {
      this.urgent.add(a.id);
      this.queue.unshift(a);
      this.alertT = Math.min(this.alertT, 0.25);
    } else this.queue.push(a);
  }

  /** Release queued alerts; call every frame. */
  pump(dt: number): void {
    this.clock += dt;
    this.alertT -= dt;
    const shown = this.draft.alert;
    // the weather moved on: its warning is wrong now
    if (shown && shown.key && shown.key !== this.phaseKey) {
      this.draft.alert = null;
      this.alertT = Math.min(this.alertT, 0.2);
    }
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if ((q.key && q.key !== this.phaseKey) || (!this.urgent.has(q.id) && this.clock - q.at > STALE_SECS)) {
        this.urgent.delete(q.id);
        this.queue.splice(i, 1);
      }
    }
    if (this.alertT > 0) return;
    if (this.draft.alert) this.draft.alert = null;
    const a = this.queue[0];
    if (!a) return;
    // one big centre moment at a time (urgent weather goes first and does not wait)
    if (!moment.free() && !this.urgent.has(a.id)) return;
    this.queue.shift();
    this.urgent.delete(a.id);
    this.draft.alert = a;
    this.alertT = a.secs;
    moment.claim(a.secs);
  }

  private snapshot(): SkyView {
    const d = this.draft;
    return { ...d, forecast: d.forecast ? { ...d.forecast } : null, storm: d.storm ? { ...d.storm } : null, crows: d.crows.map((c) => ({ ...c })), tint: { ...d.tint } };
  }

  publish(): void {
    this.state = this.snapshot();
    for (const l of this.listeners) l();
  }
}

/** One store per page (the game is a single instance; systems reset it on init). */
export const skyHud = new SkyHud();
