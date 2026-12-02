// Keeps pads readable: the label of a pad near the player shows through whatever
// hides it, and buildings and trees in front of the nearest ones dissolve.
import { occludeUniforms } from '../world/meshes';
import { clamp, damp } from '../util';
import type { Pad } from './pads';

/** X-ray labels are full this close to the player, and gone from there on. */
const GHOST_NEAR = 15;
const GHOST_FAR = 22;
/** Standing on it: your own goods may cover it again, a little. */
const GHOST_ON = 0.75;
/** Things in front of pads this close dissolve. */
const FADE_NEAR = 6;
const FADE_FAR = 10;
const FADE = 0.94;

export class PadView {
  private slots: Array<Pad | null> = occludeUniforms.uPads.value.map(() => null);

  update(dt: number, pads: readonly Pad[], x: number, z: number): void {
    const u = occludeUniforms.uPads.value;
    // the nearest ones (a small list, kept sorted by hand: no allocation)
    const near = this.slots;
    for (let i = 0; i < near.length; i++) near[i] = null;
    for (const p of pads) {
      if (!p.visible) {
        p.setGhost(0);
        continue;
      }
      const d = Math.hypot(p.x - x, p.z - z);
      p.setGhost(clamp((GHOST_FAR - d) / (GHOST_FAR - GHOST_NEAR), 0, 1) * (p.occupied ? GHOST_ON : 1));
      if (d > FADE_FAR) continue;
      let cand: Pad | null = p;
      for (let i = 0; i < near.length && cand; i++) {
        const o: Pad | null = near[i];
        if (!o || Math.hypot(o.x - x, o.z - z) > Math.hypot(cand.x - x, cand.z - z)) {
          near[i] = cand;
          cand = o;
        }
      }
    }
    const k = damp(8, dt);
    for (let i = 0; i < u.length; i++) {
      const p = near[i];
      const v = u[i];
      const want = p ? FADE * clamp((FADE_FAR - Math.hypot(p.x - x, p.z - z)) / (FADE_FAR - FADE_NEAR), 0, 1) : 0;
      if (p && (v.x !== p.x || v.y !== p.z)) {
        // keep what it had faded to when pads only swapped slots
        let had = 0;
        for (let j = i + 1; j < u.length; j++) {
          if (u[j].x !== p.x || u[j].y !== p.z) continue;
          had = u[j].w;
          u[j].set(v.x, v.y, v.z, v.w);
          break;
        }
        v.set(p.x, p.z, p.size * 0.5 + 0.55, had);
      }
      v.w += (want - v.w) * k;
      if (v.w < 0.01 && want === 0) v.w = 0;
    }
  }
}
