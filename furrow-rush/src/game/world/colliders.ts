// Static circle + oriented-box colliders in a uniform spatial hash, built once
// (DESIGN §4.4). Pure and allocation-free when resolving.
import { COLLIDE } from '../config/vehicles.ts';

/** Circles up to this radius are thin props a jammed machine may squeeze past. */
const SMALL = 1;

export interface Hit {
  x: number;
  z: number;
  nx: number;
  nz: number;
  depth: number;
}

export class Colliders {
  /** kind 0 circle (x, z, r) / 1 box (x, z, hw, hd, rot) */
  private kind: number[] = [];
  private data: number[] = [];
  private grid = new Map<number, number[]>();
  private stamp: Uint32Array = new Uint32Array(0);
  private tick = 0;
  private built = false;
  private readonly cell = COLLIDE.cell;

  get count(): number {
    return this.kind.length;
  }

  addCircle(x: number, z: number, r: number): void {
    this.kind.push(0);
    this.data.push(x, z, r, 0, 0);
    this.built = false;
  }

  addBox(x: number, z: number, hw: number, hd: number, rot = 0): void {
    this.kind.push(1);
    this.data.push(x, z, hw, hd, rot);
    this.built = false;
  }

  /** Thin wall from a to b. */
  addWall(ax: number, az: number, bx: number, bz: number, thick = 0.3): void {
    const len = Math.hypot(bx - ax, bz - az);
    this.addBox((ax + bx) / 2, (az + bz) / 2, thick / 2, len / 2, Math.atan2(bx - ax, bz - az));
  }

  private key(cx: number, cz: number): number {
    return (cx + 512) * 1024 + (cz + 512);
  }

  build(): void {
    this.grid.clear();
    const c = this.cell;
    for (let k = 0; k < this.kind.length; k++) {
      const o = k * 5;
      const x = this.data[o];
      const z = this.data[o + 1];
      const r = this.kind[k] === 0 ? this.data[o + 2] : Math.hypot(this.data[o + 2], this.data[o + 3]);
      for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++)
        for (let gz = Math.floor((z - r) / c); gz <= Math.floor((z + r) / c); gz++) {
          const key = this.key(gx, gz);
          let l = this.grid.get(key);
          if (!l) this.grid.set(key, (l = []));
          l.push(k);
        }
    }
    this.stamp = new Uint32Array(this.kind.length);
    this.built = true;
  }

  /**
   * Push a circle out of everything it overlaps. Returns true on contact; `out` holds the result.
   * `skipSmall`: ignore thin props (posts, trees: circles up to SMALL m), for a jammed machine.
   */
  resolve(x: number, z: number, r: number, out: Hit, skipSmall = false): boolean {
    if (!this.built) this.build();
    out.x = x;
    out.z = z;
    out.nx = 0;
    out.nz = 0;
    out.depth = 0;
    this.tick++;
    const c = this.cell;
    let hit = false;
    for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++)
      for (let gz = Math.floor((z - r) / c); gz <= Math.floor((z + r) / c); gz++) {
        const l = this.grid.get(this.key(gx, gz));
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const k = l[j];
          if (this.stamp[k] === this.tick) continue;
          this.stamp[k] = this.tick;
          if (skipSmall && this.kind[k] === 0 && this.data[k * 5 + 2] <= SMALL) continue;
          if (this.push(k, r, out)) hit = true;
        }
      }
    return hit;
  }

  private push(k: number, r: number, out: Hit): boolean {
    const o = k * 5;
    const d = this.data;
    let nx: number;
    let nz: number;
    let pen: number;
    if (this.kind[k] === 0) {
      const dx = out.x - d[o];
      const dz = out.z - d[o + 1];
      const dist = Math.hypot(dx, dz);
      pen = d[o + 2] + r - dist;
      if (pen <= 0) return false;
      nx = dist > 1e-6 ? dx / dist : 1;
      nz = dist > 1e-6 ? dz / dist : 0;
    } else {
      const cs = Math.cos(d[o + 4]);
      const sn = Math.sin(d[o + 4]);
      const dx = out.x - d[o];
      const dz = out.z - d[o + 1];
      // local frame: x' along (cos, -sin), z' along (sin, cos)
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      const hw = d[o + 2];
      const hd = d[o + 3];
      const qx = Math.max(-hw, Math.min(hw, lx));
      const qz = Math.max(-hd, Math.min(hd, lz));
      let ex = lx - qx;
      let ez = lz - qz;
      let dist = Math.hypot(ex, ez);
      if (dist < 1e-6) {
        // centre inside the box: leave by the nearest face
        const fx = hw - Math.abs(lx);
        const fz = hd - Math.abs(lz);
        if (fx < fz) {
          ex = Math.sign(lx) || 1;
          ez = 0;
          pen = fx + r;
        } else {
          ex = 0;
          ez = Math.sign(lz) || 1;
          pen = fz + r;
        }
        dist = 1;
      } else {
        pen = r - dist;
        if (pen <= 0) return false;
        ex /= dist;
        ez /= dist;
      }
      nx = ex * cs + ez * sn;
      nz = -ex * sn + ez * cs;
    }
    out.x += nx * pen;
    out.z += nz * pen;
    if (pen > out.depth) {
      out.depth = pen;
      out.nx = nx;
      out.nz = nz;
    }
    return true;
  }
}
