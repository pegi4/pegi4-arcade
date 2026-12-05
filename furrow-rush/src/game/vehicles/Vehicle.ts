// Vehicle mesh rigs: spring suspension, wheel spin, steering visuals, implement
// lift, combine reel/heap/auger, upgrade-driven mesh changes (DESIGN §4).
import * as THREE from 'three';
import { COMBINE, TRACTOR } from '../config/vehicles';
import { MAT } from '../render/materials';
import { clamp, easeOutBack, hash3 } from '../util';
import type { KinState } from './kinematics';
import type { TrailerState } from './hitch';
import { buildCombine, headerGeo, reelGeo, tankWallsGeo, type CombineRig } from './meshes/combine';
import { cultivatorGeo } from './meshes/cultivator';
import { seederGeo } from './meshes/seeder';
import { buildTractor, type TractorRig } from './meshes/tractor';
import type { WheelSlot, Wheels } from './wheels';


/** Damped spring for body pitch/roll/bounce. */
class Spring {
  x = 0;
  v = 0;
  step(target: number, k: number, c: number, dt: number): number {
    const a = (target - this.x) * k - this.v * c;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Body roll for a turn: leans out of it with the lateral acceleration (speed x yaw rate). */
export function lean(k: KinState): number {
  return clamp(-k.yawRate * Math.max(1.5, k.speed) * 0.004, -0.09, 0.09);
}

export interface ViewInput {
  kin: KinState;
  lift: number;
  onField: boolean;
  active: boolean;
  time: number;
}

/** Shared bits: exhaust stack size, chrome tip, pinstripe. */
function engineLook(exhaust: THREE.Mesh, chrome: THREE.Mesh, level: number): void {
  const s = 1 + 0.06 * level;
  exhaust.scale.set(s, 1 + 0.08 * level, s);
  chrome.visible = level >= 5;
  chrome.scale.setScalar(level >= 10 ? 1.35 : 1);
}

export class TractorView {
  readonly rig: TractorRig;
  readonly cultivator: THREE.Mesh;
  readonly cultGroup: THREE.Group;
  readonly seeder: THREE.Group;
  readonly seederBody: THREE.Mesh;
  readonly flyer: THREE.Mesh;
  private wheels: WheelSlot[] = [];
  private seederWheels: WheelSlot[] = [];
  private pitch = new Spring();
  private roll = new Spring();
  private bounce = new Spring();
  private width = 4;
  private unfold = 1;
  private unfoldFrom = 1;
  private spinR = 0;
  private spinRr = 0;
  private spinF = 0;
  private spinFr = 0;
  private spinS = 0;
  private steer = 0;

  constructor(scene: THREE.Scene, wheels: Wheels) {
    this.rig = buildTractor();
    scene.add(this.rig.root);
    const r = this.rig.root;
    this.wheels.push(wheels.add(r, -0.98, TRACTOR.rearWheelR, 0, TRACTOR.rearWheelR, 0.55));
    this.wheels.push(wheels.add(r, 0.98, TRACTOR.rearWheelR, 0, TRACTOR.rearWheelR, 0.55));
    this.wheels.push(wheels.add(r, -0.82, TRACTOR.frontWheelR, TRACTOR.frontAxle, TRACTOR.frontWheelR, 0.38));
    this.wheels.push(wheels.add(r, 0.82, TRACTOR.frontWheelR, TRACTOR.frontAxle, TRACTOR.frontWheelR, 0.38));
    this.cultGroup = new THREE.Group();
    this.cultGroup.position.set(0, 0, -1.1);
    r.add(this.cultGroup);
    this.cultivator = new THREE.Mesh(cultivatorGeo(4), MAT.std);
    this.cultivator.castShadow = true;
    this.cultGroup.add(this.cultivator);
    this.seeder = new THREE.Group();
    scene.add(this.seeder);
    this.seederBody = new THREE.Mesh(seederGeo(4, TRACTOR.seederLen), MAT.std);
    this.seederBody.castShadow = true;
    this.seeder.add(this.seederBody);
    this.seederWheels.push(wheels.add(this.seeder, -1.4, 0.42, 0.1, 0.42, 0.3));
    this.seederWheels.push(wheels.add(this.seeder, 1.4, 0.42, 0.1, 0.42, 0.3));
    this.flyer = new THREE.Mesh(cultivatorGeo(4), MAT.std);
    this.flyer.visible = false;
    this.flyer.castShadow = true;
    scene.add(this.flyer);
  }

  setWidth(w: number, animate: boolean, delay = 0): void {
    if (w === this.width) return;
    this.unfoldFrom = this.width / w;
    this.width = w;
    // a negative start holds the old width for `delay` seconds (camera cut first)
    this.unfold = animate ? -delay / 0.6 : 1;
    this.cultivator.geometry.dispose();
    this.cultivator.geometry = cultivatorGeo(w);
    this.seederBody.geometry.dispose();
    this.seederBody.geometry = seederGeo(w, TRACTOR.seederLen);
    for (const s of this.seederWheels) s.x = Math.sign(s.x) * Math.min(w / 2 - 0.4, 1.4 + (w - 4) * 0.25);
  }

  setLook(engine: number, stripe: boolean): void {
    engineLook(this.rig.exhaust, this.rig.chrome, engine);
    this.rig.stripe.visible = stripe;
  }

  /** Show which tool sits on the hitch (null while it flies). */
  showTool(tool: string | null): void {
    this.cultGroup.visible = tool === 'cultivator';
    this.seeder.visible = tool === 'seeder';
    for (const s of this.seederWheels) s.visible = tool === 'seeder';
  }

  update(dt: number, s: ViewInput, trailer: TrailerState, tool: string | null): void {
    const k = s.kin;
    const root = this.rig.root;
    root.position.set(k.x, 0, k.z);
    root.rotation.y = k.heading;
    const n = s.onField ? (hash3(Math.floor(k.x * 2), Math.floor(k.z * 2), 7) - 0.5) * 0.03 : 0;
    const p = this.pitch.step(clamp(-k.accel * 0.012, -0.08, 0.08), TRACTOR.spring.k, TRACTOR.spring.c, dt);
    // leans out of the turn (centrifugal), more the faster it carves
    const rl = this.roll.step(n + lean(k), TRACTOR.spring.k, TRACTOR.spring.c, dt);
    const idle = s.active ? 0 : Math.sin(s.time * 31) * 0.004;
    const b = this.bounce.step(n * 0.6 + idle, TRACTOR.spring.k * 1.5, TRACTOR.spring.c, dt);
    this.rig.body.rotation.set(p, 0, rl);
    this.rig.body.position.y = b + Math.sin(s.time * 25) * 0.006 * (0.3 + k.speed / 9);
    const dist = k.speed * dt;
    // each side rolls its own distance: a pivot on the spot turns the wheels against each other
    const turn = k.yawRate * dt * (TRACTOR.track / 2);
    this.spinR += (dist + turn) / TRACTOR.rearWheelR;
    this.spinRr += (dist - turn) / TRACTOR.rearWheelR;
    this.spinF += (dist + turn) / TRACTOR.frontWheelR;
    this.spinFr += (dist - turn) / TRACTOR.frontWheelR;
    this.wheels[0].spin = this.spinR;
    this.wheels[1].spin = this.spinRr;
    this.wheels[2].spin = this.spinF;
    this.wheels[3].spin = this.spinFr;
    // front wheels point into the turn (eased, so a snap of the stick reads as a steer)
    this.steer += (clamp(k.yawRate * 0.12, -0.55, 0.55) - this.steer) * (1 - Math.exp(-18 * dt));
    this.wheels[2].steer = this.wheels[3].steer = this.steer;
    // unfold the wings after an upgrade
    if (this.unfold < 1) this.unfold = Math.min(1, this.unfold + dt / 0.6);
    const sx = this.unfoldFrom + (1 - this.unfoldFrom) * easeOutBack(Math.max(0, this.unfold));
    this.cultivator.scale.x = sx;
    this.seederBody.scale.x = sx;
    // implement lift
    this.cultGroup.position.y = s.lift * 0.45;
    this.cultGroup.rotation.x = -s.lift * 0.15;
    this.seeder.position.set(trailer.x, 0, trailer.z);
    this.seeder.rotation.y = trailer.heading;
    this.seederBody.position.y = s.lift * 0.18;
    if (tool === 'seeder') {
      this.spinS += dist / 0.42;
      for (const w of this.seederWheels) w.spin = this.spinS;
    }
  }

  exhaustWorld(out: THREE.Vector3): THREE.Vector3 {
    this.rig.body.updateWorldMatrix(true, false);
    return this.rig.body.localToWorld(out.copy(this.rig.tip));
  }
}

export class CombineView {
  readonly rig: CombineRig;
  private wheels: WheelSlot[] = [];
  private pitch = new Spring();
  private roll = new Spring();
  private heapS = new Spring();
  private width = 4;
  private unfold = 1;
  private unfoldFrom = 1;
  private spinF = 0;
  private spinFr = 0;
  private spinR = 0;
  private spinRr = 0;
  private steer = 0;
  private reelA = 0;
  readonly heapMat: THREE.MeshLambertMaterial;

  constructor(scene: THREE.Scene, wheels: Wheels) {
    this.rig = buildCombine();
    scene.add(this.rig.root);
    const r = this.rig.root;
    this.wheels.push(wheels.add(r, -1.35, COMBINE.frontWheelR, 0, COMBINE.frontWheelR, 0.75));
    this.wheels.push(wheels.add(r, 1.35, COMBINE.frontWheelR, 0, COMBINE.frontWheelR, 0.75));
    this.wheels.push(wheels.add(r, -1.15, COMBINE.rearWheelR, COMBINE.rearAxle, COMBINE.rearWheelR, 0.45));
    this.wheels.push(wheels.add(r, 1.15, COMBINE.rearWheelR, COMBINE.rearAxle, COMBINE.rearWheelR, 0.45));
    this.heapMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0xffc040, emissiveIntensity: 0 });
    this.rig.heap.material = this.heapMat;
    this.heapS.x = 0.01;
  }

  setWidth(w: number, animate: boolean, delay = 0): void {
    if (w === this.width) return;
    this.unfoldFrom = this.width / w;
    this.width = w;
    // a negative start holds the old width for `delay` seconds (camera cut first)
    this.unfold = animate ? -delay / 0.6 : 1;
    this.rig.headerMesh.geometry.dispose();
    this.rig.headerMesh.geometry = headerGeo(w);
    this.rig.reel.geometry.dispose();
    this.rig.reel.geometry = reelGeo(w);
  }

  setTank(level: number): void {
    this.rig.tankWalls.geometry.dispose();
    this.rig.tankWalls.geometry = tankWallsGeo(level);
    const rings = Math.min(4, Math.floor(level / 2));
    this.heapMax = 1.0 + rings * 0.22;
  }
  private heapMax = 1.0;

  setLook(engine: number, stripe: boolean): void {
    engineLook(this.rig.exhaust, this.rig.chrome, engine);
    this.rig.stripe.visible = stripe;
  }

  update(dt: number, s: ViewInput, fill: number, auger: number, side = 1): void {
    const k = s.kin;
    const root = this.rig.root;
    root.position.set(k.x, 0, k.z);
    root.rotation.y = k.heading;
    const p = this.pitch.step(clamp(-k.accel * 0.008, -0.05, 0.05), 40, 7, dt);
    const n = s.onField ? (hash3(Math.floor(k.x * 1.5), Math.floor(k.z * 1.5), 9) - 0.5) * 0.016 : 0;
    const rl = this.roll.step(n + lean(k) * 0.8, 40, 7, dt);
    this.rig.body.rotation.set(p, 0, rl);
    this.rig.body.position.y = Math.sin(s.time * 19) * 0.008 * (0.3 + k.speed / 6) + (s.active ? 0 : Math.sin(s.time * 27) * 0.004);
    const dist = k.speed * dt;
    const turn = k.yawRate * dt * (COMBINE.track / 2);
    this.spinF += (dist + turn) / COMBINE.frontWheelR;
    this.spinFr += (dist - turn) / COMBINE.frontWheelR;
    this.spinR += (dist + turn) / COMBINE.rearWheelR;
    this.spinRr += (dist - turn) / COMBINE.rearWheelR;
    this.wheels[0].spin = this.spinF;
    this.wheels[1].spin = this.spinFr;
    this.wheels[2].spin = this.spinR;
    this.wheels[3].spin = this.spinRr;
    // rear-wheel steering (look only: the combine turns about its centre)
    this.steer += (clamp(-k.yawRate * 0.12, -0.6, 0.6) - this.steer) * (1 - Math.exp(-18 * dt));
    this.wheels[2].steer = this.wheels[3].steer = this.steer;
    if (this.unfold < 1) this.unfold = Math.min(1, this.unfold + dt / 0.6);
    this.rig.header.scale.x = this.unfoldFrom + (1 - this.unfoldFrom) * easeOutBack(Math.max(0, this.unfold));
    this.rig.header.position.y = s.lift * 0.55;
    this.rig.header.rotation.x = -s.lift * 0.08;
    this.reelA -= dt * (1.2 + k.speed * 1.4) * (s.lift < 0.5 ? 1 : 0.4);
    this.rig.reel.rotation.x = this.reelA;
    const h = this.heapS.step(Math.max(0.01, fill * this.heapMax), 90, 9, dt);
    this.rig.heap.scale.set(0.6 + 0.4 * Math.min(1, fill * 2), Math.max(0.01, h), 0.6 + 0.4 * Math.min(1, fill * 2));
    this.heapMat.emissiveIntensity = fill >= 0.85 ? 0.25 + 0.2 * Math.sin(s.time * (fill >= 1 ? 10 : 4)) : 0;
    // the auger mounts on the side of the sink and swings out over it
    this.rig.auger.position.x = 1.15 * side;
    this.rig.auger.rotation.y = -side * (Math.PI / 2) * auger;
    this.rig.auger.rotation.z = side * auger * 0.12;
  }

  augerTip(out: THREE.Vector3): THREE.Vector3 {
    this.rig.augerTip.updateWorldMatrix(true, false);
    return this.rig.augerTip.getWorldPosition(out);
  }

  exhaustWorld(out: THREE.Vector3): THREE.Vector3 {
    this.rig.body.updateWorldMatrix(true, false);
    return this.rig.body.localToWorld(out.copy(this.rig.tip));
  }

  chaffWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.rig.body.localToWorld(out.copy(this.rig.chaff));
  }
}
