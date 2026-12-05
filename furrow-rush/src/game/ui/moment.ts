// One shared gate for the big centre-screen moments (banners, weather alerts,
// trophy cards): one on screen at a time with a short breather between them, so
// a busy second (level up + hot crop + storm + trophy) plays as a sequence instead
// of a pile in the middle of a phone screen. Stamps (instant feedback) and toasts
// (their own lane under the banner) do not wait. Ticked by HudStore.pump.

/** Breather between two big moments (s). */
export const MOMENT_GAP = 1.2;

export const moment = {
  /** Seconds the current big moment (plus the breather) still holds the centre. */
  busy: 0,
  /** The machine is being driven (stick held or rolling): tips and trophy cards wait for a stop. */
  driving: false,
  free(): boolean {
    return this.busy <= 0;
  },
  /** A big moment takes the centre for `secs`. */
  claim(secs: number): void {
    this.busy = Math.max(this.busy, secs + MOMENT_GAP);
  },
  tick(dt: number): void {
    if (this.busy > 0) this.busy -= dt;
  },
  reset(): void {
    this.busy = 0;
    this.driving = false;
  },
};
