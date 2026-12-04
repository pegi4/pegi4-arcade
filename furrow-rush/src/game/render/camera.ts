// Chase/iso rig with a fixed 45 deg yaw (DESIGN §12.3): look-ahead focus, speed-based
// distance, field framing, vehicle swap flights, Field Clear pull-back, short
// "peek" cuts to another point (upgrades, purchases) and trauma shake.
import * as THREE from 'three';
import { clamp, damp, easeInOut } from '../util';
import type { Juice } from '../fx/juice';

export const CAMERA_YAW = Math.PI / 4;
const PITCH = (50 * Math.PI) / 180;

/** Framing knobs (see DESIGN §12.3 + playtest tuning). */
export const CAM = {
  /** Extra distance per metre of work width. */
  perWidth: 0.8,
  /** Landscape phones and desktop sit this much further back. */
  wideMul: 1.3,
  /** While working a field: focus pulled this far toward its centre. */
  fieldBlend: 0.4,
  /** Field fit margin (m) and how far the fit may push past the chase distance. */
  fitMargin: 6,
  fitMaxMul: 1.45,
  /** Opening shot: focus this far from the machine toward the goal field. */
  introBlend: 0.42,
};

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly focus = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  private want = new THREE.Vector3();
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
  private frameOn = false;
  private frameX = 0;
  private frameZ = 0;
  private frameR = 0;
  private frameBlend: number = CAM.fieldBlend;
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
    this.dist = dist;
    this.swapT = 1;
  }

  /** Fly to the next vehicle over 0.6 s. */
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

  /** Short cut to another point (fly 0.3 s, hold, fly back 0.3 s). */
  peek(x: number, z: number, dist: number, hold: number): void {
    this.peekAt.set(x, 0, z);
    this.peekDist = dist;
    this.peekHold = hold;
    this.peekT = 0;
  }

  /** The field the active vehicle works in (or none): the camera keeps it in view. */
  frameField(on: boolean, cx = 0, cz = 0, radius = 0, blend: number = CAM.fieldBlend): void {
    this.frameOn = on;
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

  update(dt: number, tx: number, tz: number, vx: number, vz: number, baseDist: number, speed: number, workWidth = 4): void {
    this.time += dt;
    let fx = tx + vx * 0.45;
    let fz = tz + vz * 0.45;
    let wantDist = (baseDist + CAM.perWidth * workWidth) * (this.wide ? CAM.wideMul : 1) + this.portraitAdd + Math.min(5, 0.3 * speed);
    if (this.frameOn) {
      fx += (this.frameX - fx) * this.frameBlend;
      fz += (this.frameZ - fz) * this.frameBlend;
      const fit = this.fitDist(this.frameR + CAM.fitMargin);
      wantDist = clamp(fit, wantDist, wantDist * CAM.fitMaxMul);
    }
    this.want.set(fx, 0, fz);
    if (this.swapT < 1) {
      this.swapT = Math.min(1, this.swapT + dt / this.swapDur);
      const e = easeInOut(this.swapT);
      this.focus.lerpVectors(this.swapFrom, this.want, e);
      this.dist = this.swapDistFrom + (wantDist - this.swapDistFrom) * e;
    } else {
      this.focus.lerp(this.want, damp(5.5, dt));
      this.dist += (wantDist - this.dist) * damp(2.5, dt);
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
      cx += (this.pullAt.x - cx) * pk;
      cz += (this.pullAt.z - cz) * pk;
    }
    // peek: a quick cut to another point and back
    if (this.peekT >= 0) {
      this.peekT += dt;
      const t = this.peekT;
      const k = t < 0.3 ? easeInOut(t / 0.3) : t < 0.3 + this.peekHold ? 1 : 1 - easeInOut(Math.min(1, (t - 0.3 - this.peekHold) / 0.35));
      cx += (this.peekAt.x - cx) * k;
      cz += (this.peekAt.z - cz) * k;
      d += (this.peekDist - d) * k;
      if (t > 0.65 + this.peekHold) this.peekT = -1;
    }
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
