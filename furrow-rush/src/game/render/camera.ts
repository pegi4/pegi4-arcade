// Chase/iso rig with a fixed 45 deg yaw (DESIGN §12.3): look-ahead focus, speed-based
// distance, field framing, vehicle swap flights, Field Clear pull-back, short
// "peek" cuts to another point (upgrades, purchases) and trauma shake.
// Like Back Stack, the view never leaves the machine while you drive: a peek asked
// for while the stick is held (or just after) waits until the machine has stood
// still for a moment (an edge marker shows where), and a touch cancels one at once.
import * as THREE from 'three';
import { clamp, damp, easeInOut } from '../util';
import type { Juice } from '../fx/juice';

export const CAMERA_YAW = Math.PI / 4;
const PITCH = (50 * Math.PI) / 180;

/** Framing knobs (see DESIGN §12.3 + playtest tuning). */
export const CAM = {
  /** Extra distance per metre of work width. */
  perWidth: 0.4,
  /** Landscape phones and desktop sit this much further back. */
  wideMul: 1.15,
  /** The chase distance never goes past this (m; Back Stack sits at a fixed 25 m). */
  maxDist: 30,
  /** While working a field: focus pulled this far toward its centre (small: the machine stays mid-screen). */
  fieldBlend: 0.08,
  /** Velocity look-ahead (s) like Back Stack's 0.32, itself eased so a fast pivot never lurches. */
  lookAhead: 0.32,
  lookRate: 4,
  /** The look-ahead point never moves faster than this (m/s): a full-speed U-turn does not whip the view. */
  lookMax: 3,
  /** Field framing fades in/out at this rate (no snap when entering or leaving a field). */
  frameRate: 2.5,
  /** Field fit margin (m) and how far the fit may push past the chase distance. */
  fitMargin: 6,
  fitMaxMul: 1.1,
  /** Speed zoom: extra metres per m/s, capped (the view stays close, like Back Stack's fixed rig). */
  speedZoom: 0.3,
  speedZoomMax: 1.5,
  /** A pull-back moment (Field Clear...) slides the view only this share toward its point (none while the stick is held). */
  pullBlend: 0.15,
  /** Opening shot: focus this far from the machine toward the goal field. */
  introBlend: 0.2,
  /** A peek only plays after this long with no input (s) and this long stood still (s); one waiting longer than peekWait is dropped. */
  peekQuiet: 1.5,
  peekStill: 1,
  peekWait: 20,
  /** Below this (m/s) the machine counts as stood still. */
  stillSpeed: 0.4,
};

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly focus = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  private want = new THREE.Vector3();
  /** The lerped follow point and distance (a swap glides onto them). */
  private follow = new THREE.Vector3();
  private followDist = 22;
  dist = 22;
  private portraitAdd = 0;
  private wide = false;
  private swapT = 1;
  private swapDur = 0.6;
  private swapFrom = new THREE.Vector3();
  private swapDistFrom = 22;
  private pullAmt = 0;
  private pullT = 0;
  private pullHold = 0;
  private pullCur = 0;
  private pullHasAt = false;
  private pullAt = new THREE.Vector3();
  private peekT = -1;
  private peekHold = 0;
  private peekAt = new THREE.Vector3();
  private peekDist = 20;
  /** Current peek weight, and set when a touch cut it short (it then fades out fast). */
  private peekK = 0;
  private peekCut = false;
  /** A peek asked for while driving: it waits (age in s) until the machine is left alone. */
  readonly pending = { on: false, x: 0, z: 0, dist: 20, hold: 0, age: 0 };
  /** Seconds since the last input and since the machine last moved. */
  private quietT = 99;
  private stillT = 99;
  /** Eased 1 while the stick is held (slides of pull-backs fade out). */
  private heldW = 0;
  private frameOn = false;
  private frameX = 0;
  private frameZ = 0;
  private frameR = 0;
  private frameBlend: number = CAM.fieldBlend;
  /** Eased framing weight 0..1 and eased look-ahead offset. */
  private frameW = 0;
  private lookX = 0;
  private lookZ = 0;
  private time = 0;
  private juice: Juice;

  constructor(camera: THREE.PerspectiveCamera, juice: Juice) {
    this.camera = camera;
    this.juice = juice;
  }

  resize(w: number, h: number): void {
    const aspect = w / h;
    this.camera.aspect = aspect;
    if (aspect < 1) {
      // portrait phones: widen the FOV so ~16 m stay visible across
      const hf = Math.atan(8.6 / 22);
      this.camera.fov = clamp((2 * Math.atan(Math.tan(hf) / aspect) * 180) / Math.PI, 38, 60);
      this.portraitAdd = 3;
      this.wide = false;
    } else {
      this.camera.fov = 38;
      this.portraitAdd = 0;
      this.wide = true;
    }
    this.camera.updateProjectionMatrix();
  }

  /** Jump straight to a point (load). */
  snap(x: number, z: number, dist: number): void {
    this.focus.set(x, 0, z);
    this.follow.set(x, 0, z);
    this.dist = this.followDist = dist;
    this.swapT = 1;
    this.lookX = this.lookZ = 0;
  }

  /** Glide to the next vehicle over 0.6 s (smootherstep, yaw never changes). */
  swap(): void {
    this.swapFrom.copy(this.focus);
    this.swapDistFrom = this.dist;
    this.swapT = 0;
  }

  /** Pull back `extra` metres for a moment (yaw never changes), optionally centred on a point. */
  pullBack(extra: number, hold: number, x?: number, z?: number): void {
    if (extra >= this.pullAmt || this.pullT > 0.6 + this.pullHold) {
      this.pullAmt = extra;
      this.pullHold = hold;
      this.pullT = 0;
      this.pullHasAt = x !== undefined && z !== undefined;
      if (this.pullHasAt) this.pullAt.set(x!, 0, z!);
    }
  }

  /**
   * Short cut to another point (fly 0.3 s, hold, fly back 0.3 s). Never while driving:
   * asked for then, it waits until the machine has been left alone (see CAM.peek*).
   */
  peek(x: number, z: number, dist: number, hold: number): void {
    const q = this.pending;
    q.on = true;
    q.x = x;
    q.z = z;
    q.dist = dist;
    q.hold = hold;
    q.age = 0;
    this.tryPeek();
  }

  /** Play the waiting peek now (its marker was tapped). */
  playPending(): void {
    const q = this.pending;
    if (!q.on) return;
    this.quietT = this.stillT = 99;
    this.tryPeek();
  }

  /** True while the machine is being driven (or was moments ago): no cuts. */
  private busy(): boolean {
    return this.quietT < CAM.peekQuiet || this.stillT < CAM.peekStill;
  }

  private tryPeek(): void {
    const q = this.pending;
    if (!q.on || this.busy()) return;
    q.on = false;
    this.peekAt.set(q.x, 0, q.z);
    this.peekDist = q.dist;
    this.peekHold = q.hold;
    this.peekT = 0;
    this.peekCut = false;
  }

  /** The field the active vehicle works in (or none): the camera keeps it in view. */
  frameField(on: boolean, cx = 0, cz = 0, radius = 0, blend: number = CAM.fieldBlend): void {
    this.frameOn = on;
    if (!on) return;
    // off: keep the last field and let the weight fade out
    this.frameBlend = blend;
    this.frameX = cx;
    this.frameZ = cz;
    this.frameR = radius;
  }

  /** Distance at which a ground circle of radius r fits the narrow screen axis. */
  private fitDist(r: number): number {
    const vf = (this.camera.fov * Math.PI) / 360;
    const hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    // the ground is foreshortened vertically by the pitch
    const half = Math.min(Math.tan(hf), Math.tan(vf) / Math.sin(PITCH));
    return r / half;
  }

  /** `held`: the stick (or a finger on the screen) is down this frame. */
  update(dt: number, tx: number, tz: number, vx: number, vz: number, baseDist: number, speed: number, workWidth = 4, held = false): void {
    this.time += dt;
    this.quietT = held ? 0 : this.quietT + dt;
    this.stillT = held || speed > CAM.stillSpeed ? 0 : this.stillT + dt;
    this.heldW += ((held ? 1 : 0) - this.heldW) * damp(6, dt);
    if (held && this.peekT >= 0 && !this.peekCut) this.peekCut = true;
    const q = this.pending;
    if (q.on) {
      q.age += dt;
      if (q.age > CAM.peekWait) q.on = false;
      else if (this.peekT < 0) this.tryPeek();
    }
    // Back Stack follow: a small velocity look-ahead (eased itself, and speed-capped so a
    // full-speed reversal glides instead of whipping), then a lerped focus
    const lk = damp(CAM.lookRate, dt);
    let ldx = (vx * CAM.lookAhead - this.lookX) * lk;
    let ldz = (vz * CAM.lookAhead - this.lookZ) * lk;
    const ll = Math.hypot(ldx, ldz);
    const lmax = CAM.lookMax * dt;
    if (ll > lmax) {
      ldx *= lmax / ll;
      ldz *= lmax / ll;
    }
    this.lookX += ldx;
    this.lookZ += ldz;
    let fx = tx + this.lookX;
    let fz = tz + this.lookZ;
    let wantDist = Math.min(CAM.maxDist, (baseDist + CAM.perWidth * workWidth) * (this.wide ? CAM.wideMul : 1) + this.portraitAdd + Math.min(CAM.speedZoomMax, CAM.speedZoom * speed));
    this.frameW += ((this.frameOn ? 1 : 0) - this.frameW) * damp(CAM.frameRate, dt);
    if (this.frameW > 0.001) {
      const b = this.frameBlend * this.frameW;
      fx += (this.frameX - fx) * b;
      fz += (this.frameZ - fz) * b;
      const fit = this.fitDist(this.frameR + CAM.fitMargin);
      wantDist += (clamp(fit, wantDist, Math.min(CAM.maxDist, wantDist * CAM.fitMaxMul)) - wantDist) * this.frameW;
    }
    this.want.set(fx, 0, fz);
    // the follow (Back Stack: lerped focus and distance) always runs...
    this.follow.lerp(this.want, damp(5.5, dt));
    this.followDist += (wantDist - this.followDist) * damp(2.5, dt);
    if (this.swapT < 1) {
      // ...and a swap glides from where the camera was onto it (smootherstep: no
      // velocity or acceleration step at either end, so no lurch when it hands over)
      this.swapT = Math.min(1, this.swapT + dt / this.swapDur);
      const u = this.swapT;
      const e = u * u * u * (u * (u * 6 - 15) + 10);
      this.focus.lerpVectors(this.swapFrom, this.follow, e);
      this.dist = this.swapDistFrom + (this.followDist - this.swapDistFrom) * e;
    } else {
      this.focus.copy(this.follow);
      this.dist = this.followDist;
    }
    // pull-back moment: rise 0.6 s, hold, ease back 0.8 s
    let pk = 0;
    if (this.pullAmt > 0) {
      this.pullT += dt;
      const t = this.pullT;
      if (t < 0.6) pk = easeInOut(t / 0.6);
      else if (t < 0.6 + this.pullHold) pk = 1;
      else pk = 1 - easeInOut(Math.min(1, (t - 0.6 - this.pullHold) / 0.8));
      this.pullCur = this.pullAmt * pk;
      if (t > 1.4 + this.pullHold) this.pullAmt = 0;
    } else this.pullCur = 0;
    let cx = this.focus.x;
    let cz = this.focus.z;
    let d = this.dist + this.pullCur;
    if (this.pullHasAt && pk > 0) {
      // zoom-out only while the stick is held: the machine stays where the thumb expects it
      const b = pk * CAM.pullBlend * (1 - this.heldW);
      cx += (this.pullAt.x - cx) * b;
      cz += (this.pullAt.z - cz) * b;
    }
    // peek: a quick cut to another point and back (a touch sends it home at once)
    if (this.peekT >= 0) {
      this.peekT += dt;
      const t = this.peekT;
      if (this.peekCut) {
        this.peekK *= Math.exp(-14 * dt);
        if (this.peekK < 0.01) this.peekT = -1;
      } else {
        this.peekK = t < 0.3 ? easeInOut(t / 0.3) : t < 0.3 + this.peekHold ? 1 : 1 - easeInOut(Math.min(1, (t - 0.3 - this.peekHold) / 0.35));
        if (t > 0.65 + this.peekHold) this.peekT = -1;
      }
      const k = this.peekT >= 0 ? this.peekK : 0;
      cx += (this.peekAt.x - cx) * k;
      cz += (this.peekAt.z - cz) * k;
      d += (this.peekDist - d) * k;
    } else this.peekK = 0;
    const ox = Math.sin(CAMERA_YAW) * Math.cos(PITCH) * d;
    const oy = Math.sin(PITCH) * d;
    const oz = Math.cos(CAMERA_YAW) * Math.cos(PITCH) * d;
    this.look.set(cx, 0.8, cz);
    this.camera.position.set(cx + ox, oy, cz + oz);
    const sh = this.juice.amount();
    if (sh > 0) {
      const t = this.time * 40;
      this.camera.position.x += Math.sin(t * 1.1) * sh * 0.5;
      this.camera.position.y += Math.sin(t * 1.7 + 2) * sh * 0.4;
      this.camera.position.z += Math.sin(t * 1.3 + 4) * sh * 0.5;
    }
    this.camera.lookAt(this.look);
  }
}
