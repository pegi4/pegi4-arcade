// Stick -> absolute world heading (DESIGN §2.1). The camera yaw is fixed at 45 deg,
// so screen-up always means "away from the camera".
import { CAMERA_YAW } from '../render/camera';
import type { System } from '../registry';
import type { Joystick } from './joystick';

export class Steer {
  /** Unit world direction of the stick. */
  wx = 0;
  wz = -1;
  throttle = 0;
  /** Target heading (atan2 x, z). */
  heading = 0;
  /** Scripted input (bench autopilot, tests) overrides the stick when set. */
  auto: { x: number; z: number; throttle: number } | null = null;
  /** Seconds of real driving so far (tutorial ghost thumb). */
  driven = 0;
  touched = false;
  /** Seconds the stick has been (nearly) let go: below 0.3. Pads only take money then. */
  released = 99;
  readonly joy: Joystick;

  constructor(joy: Joystick) {
    this.joy = joy;
  }

  read(dt: number): void {
    if (this.auto) {
      const l = Math.hypot(this.auto.x, this.auto.z) || 1;
      this.wx = this.auto.x / l;
      this.wz = this.auto.z / l;
      this.throttle = this.auto.throttle;
    } else {
      const s = this.joy.read(dt);
      const mag = Math.min(1, Math.hypot(s.x, s.y));
      this.throttle = mag;
      if (mag > 0.001) {
        // screen right = (cos yaw, -sin yaw); screen up = (-sin yaw, -cos yaw)
        const c = Math.cos(CAMERA_YAW);
        const n = Math.sin(CAMERA_YAW);
        const wx = s.x * c + s.y * n;
        const wz = -s.x * n + s.y * c;
        const l = Math.hypot(wx, wz) || 1;
        this.wx = wx / l;
        this.wz = wz / l;
      }
    }
    this.released = this.throttle < 0.3 ? this.released + dt : 0;
    if (this.throttle > 0.2) {
      this.driven += dt;
      this.touched = true;
    }
    this.heading = Math.atan2(this.wx, this.wz);
  }
}

export function steerSystem(steer: Steer): System {
  return {
    id: 'steer',
    order: 100,
    init() {},
    update(dt) {
      steer.read(dt);
    },
  };
}
