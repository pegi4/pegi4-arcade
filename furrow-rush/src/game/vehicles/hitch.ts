// Pure tractrix for trailed tools and trailers: the axle is dragged behind the
// hitch point at a fixed drawbar length, so it cuts corners like the real thing.

export interface TrailerState {
  x: number;
  z: number;
  heading: number;
}

export function tractrix(t: TrailerState, hx: number, hz: number, len: number): void {
  const dx = t.x - hx;
  const dz = t.z - hz;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) {
    t.x = hx - Math.sin(t.heading) * len;
    t.z = hz - Math.cos(t.heading) * len;
    return;
  }
  t.x = hx + (dx / d) * len;
  t.z = hz + (dz / d) * len;
  t.heading = Math.atan2(hx - t.x, hz - t.z);
}

/** Place a trailer straight behind a hitch. */
export function alignTrailer(t: TrailerState, hx: number, hz: number, heading: number, len: number): void {
  t.heading = heading;
  t.x = hx - Math.sin(heading) * len;
  t.z = hz - Math.cos(heading) * len;
}
