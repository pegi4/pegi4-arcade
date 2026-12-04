// Adaptive DPR (back-stack trackPerf): drop 0.25 when the average frame is over
// 1/52 s for 2 windows, recover under 1/75 s for 4 windows, floor 1.0.

export const isMobile = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
export const shadowSize = () => (isMobile() ? 1024 : 2048);

export class PerfTracker {
  fps = 60;
  pixelRatio: number;
  readonly maxPixelRatio: number;
  private acc = 0;
  private frames = 0;
  private winSum = 0;
  private winN = 0;
  private slow = 0;
  private fast = 0;
  onChange: (r: number) => void = () => {};
  /** Disabled for benches so numbers stay comparable. */
  adaptive = true;

  constructor() {
    const dpr = window.devicePixelRatio || 1;
    this.pixelRatio = Math.min(dpr, 2);
    this.maxPixelRatio = this.pixelRatio;
  }

  track(dt: number): void {
    this.acc += dt;
    this.frames++;
    if (this.acc >= 0.5) {
      this.fps = Math.round(this.frames / this.acc);
      this.acc = 0;
      this.frames = 0;
    }
    this.winSum += dt;
    if (++this.winN < 120) return;
    const avg = this.winSum / this.winN;
    this.winSum = 0;
    this.winN = 0;
    if (!this.adaptive) return;
    const floor = 1;
    if (avg > 1 / 52) {
      this.fast = 0;
      if (++this.slow >= 2 && this.pixelRatio > floor) {
        this.slow = 0;
        this.set(Math.max(floor, this.pixelRatio - 0.25));
      }
    } else if (avg < 1 / 75) {
      this.slow = 0;
      if (++this.fast >= 4 && this.pixelRatio < this.maxPixelRatio) {
        this.fast = 0;
        this.set(Math.min(this.maxPixelRatio, this.pixelRatio + 0.25));
      }
    } else {
      this.slow = 0;
      this.fast = 0;
    }
  }

  private set(r: number): void {
    this.pixelRatio = r;
    this.onChange(r);
  }
}
