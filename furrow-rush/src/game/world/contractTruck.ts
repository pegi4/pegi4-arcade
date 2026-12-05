// The contract truck at the `contractGate` plot: a chunky toy grain truck whose bed
// heap rises with the order it is filling. When an order ships it honks, pulls
// away down the road and the next truck backs in (beeping). Also the Order Board:
// a little roofed notice board with one paper slip per order slot.
import * as THREE from 'three';
import { PAL } from '../config/palette';
import { TRUCK } from '../config/market';
import { MAT } from '../render/materials';
import { cyl, merge, paint, pbox, T, unitWheel } from '../vehicles/meshes/parts';

const CAB = 0x5aa9e6;
const CAB_DARK = 0x3f86c2;
const SLIP = [0x8fd3ff, 0x9be15d, 0xffd23f];
const WHEEL_R = 0.52;
const WHEELS: Array<[number, number]> = [
  [-1.0, 2.25],
  [1.0, 2.25],
  [-1.0, -1.75],
  [1.0, -1.75],
];

function truckGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // chassis + bumper
  p.push(pbox(1.7, 0.35, 6.3, PAL.charcoal, 0, 0.78, 0));
  p.push(pbox(2.3, 0.26, 0.24, PAL.charcoal, 0, 0.8, 3.2));
  // cab: chunky box, cream roof cap, big windows
  p.push(pbox(2.2, 1.55, 1.75, CAB, 0, 1.75, 2.35, 0, 0.12));
  p.push(pbox(2.1, 0.75, 0.9, CAB, 0, 1.3, 3.0, 0, 0.1));
  p.push(pbox(2.28, 0.14, 1.85, PAL.trim, 0, 2.58, 2.35));
  p.push(pbox(1.86, 0.62, 0.06, PAL.glass, 0, 2.05, 3.24, 0, 0.02));
  for (const s of [-1, 1]) p.push(pbox(0.06, 0.55, 0.95, PAL.glass, s * 1.11, 2.05, 2.4, 0, 0.02));
  p.push(pbox(1.5, 0.42, 0.06, PAL.charcoal, 0, 1.25, 3.47, 0, 0.02));
  for (const s of [-1, 1]) p.push(pbox(0.34, 0.22, 0.06, PAL.gold, s * 0.82, 1.3, 3.48, 0, 0.02));
  // fenders over the front wheels
  for (const s of [-1, 1]) p.push(pbox(0.5, 0.18, 1.3, CAB_DARK, s * 1.0, 1.42, 2.25));
  // exhaust stack with a chrome tip
  p.push(cyl(0.09, 0.09, 1.5, 6, PAL.metalDark, 0.95, 2.25, 1.35));
  p.push(cyl(0.11, 0.11, 0.25, 6, PAL.chrome, 0.95, 3.05, 1.35));
  // grain box: wooden slats with a blue band and cream trim
  p.push(pbox(2.35, 0.16, 4.5, PAL.woodDark, 0, 1.05, -0.95));
  for (const s of [-1, 1]) {
    p.push(pbox(0.12, 0.95, 4.5, PAL.wood, s * 1.12, 1.58, -0.95));
    p.push(pbox(0.14, 0.22, 4.52, CAB, s * 1.13, 1.45, -0.95));
    p.push(pbox(0.16, 0.08, 4.56, PAL.trim, s * 1.12, 2.08, -0.95));
    for (let i = 0; i < 4; i++) p.push(pbox(0.16, 0.95, 0.1, PAL.woodDark, s * 1.13, 1.58, -2.9 + i * 1.3));
  }
  p.push(pbox(2.35, 0.95, 0.12, PAL.wood, 0, 1.58, 1.28));
  p.push(pbox(2.35, 0.95, 0.12, PAL.wood, 0, 1.58, -3.18));
  p.push(pbox(2.4, 0.08, 0.16, PAL.trim, 0, 2.08, -3.18));
  // tail lights
  for (const s of [-1, 1]) p.push(pbox(0.3, 0.16, 0.06, 0xe9554d, s * 0.85, 0.95, -3.18));
  return merge(p);
}

/** A low grain heap (unit height) that fits the bed. */
function heapGeo(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(2.1, 0.55, 4.2, 1, 1, 1);
  box.translate(0, 0.275, 0);
  const top = new THREE.CylinderGeometry(0.45, 1.05, 0.45, 4, 1);
  top.rotateY(Math.PI / 4);
  top.scale(1, 1, 2.0);
  top.translate(0, 0.55 + 0.225, 0);
  return merge([paint(box, 0xffffff, 0.08, 3), paint(top, 0xffffff, 0.1, 4)]);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();

export type TruckState = 'parked' | 'leaving' | 'away' | 'arriving';

export class ContractTruck {
  readonly group = new THREE.Group();
  private body: THREE.Mesh;
  private heap: THREE.Mesh;
  private wheels: THREE.InstancedMesh;
  readonly x: number;
  readonly z: number;
  /** Parked heading (facing +x). */
  private h0 = Math.PI / 2;
  state: TruckState = 'parked';
  /** Distance along the drive-off path. */
  private s = 0;
  private len = 0;
  private pts: Float32Array;
  private cum: Float32Array;
  private spin = 0;
  private bounce = 0;
  private bounceV = 0;
  private fill = 0;
  private fillShown = 0;
  private heapCrop = '';
  private awayT = 0;
  /** World position of the bed centre (sink + effects). */
  readonly bed = new THREE.Vector3();
  /** Fired when the leaving truck is out of sight and when the new one is parked. */
  onGone: () => void = () => {};
  onParked: () => void = () => {};
  onBeep: () => void = () => {};
  private beepT = 0;

  constructor(scene: THREE.Scene, x: number, z: number) {
    this.x = x;
    this.z = z;
    this.body = new THREE.Mesh(truckGeo(), MAT.std);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.group.add(this.body);
    this.heap = new THREE.Mesh(heapGeo(), MAT.std);
    this.heap.position.set(0, 1.12, -0.95);
    this.heap.scale.set(1, 0.01, 1);
    this.heap.visible = false;
    this.group.add(this.heap);
    this.wheels = new THREE.InstancedMesh(unitWheel(PAL.tyre, PAL.rim), MAT.std, 4);
    this.wheels.castShadow = true;
    this.group.add(this.wheels);
    scene.add(this.group);
    // the path is relative to the parked spot (world axes)
    const n = TRUCK.path.length / 2;
    this.pts = new Float32Array(TRUCK.path.length);
    this.cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.pts[i * 2] = x + TRUCK.path[i * 2];
      this.pts[i * 2 + 1] = z + TRUCK.path[i * 2 + 1];
      if (i) this.cum[i] = this.cum[i - 1] + Math.hypot(this.pts[i * 2] - this.pts[i * 2 - 2], this.pts[i * 2 + 1] - this.pts[i * 2 - 1]);
    }
    this.len = this.cum[n - 1];
    this.place(0);
    this.writeWheels();
  }

  get parked(): boolean {
    return this.state === 'parked';
  }

  /** Heap fill 0..1 and its crop colour (ripe tint). */
  setFill(k: number, crop: string, color: number): void {
    this.fill = Math.max(0, Math.min(1, k));
    if (crop !== this.heapCrop) {
      this.heapCrop = crop;
      const col = this.heap.geometry.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < col.count; i += 3) {
        _c.setHex(color).multiplyScalar(0.92 + ((i * 7919) % 17) / 100);
        for (let j = 0; j < 3 && i + j < col.count; j++) col.setXYZ(i + j, _c.r, _c.g, _c.b);
      }
      col.needsUpdate = true;
    }
  }

  /** A little hop (grain landing, order shipped). */
  kick(v: number): void {
    this.bounceV += v;
  }

  leave(): void {
    if (this.state !== 'parked') return;
    this.state = 'leaving';
    this.s = 0;
  }

  /** Point along the path at distance s; heading follows the path. */
  private place(s: number): void {
    const n = this.cum.length;
    let i = 1;
    while (i < n - 1 && this.cum[i] < s) i++;
    const a = this.cum[i - 1];
    const k = Math.max(0, Math.min(1, (s - a) / Math.max(1e-6, this.cum[i] - a)));
    const ax = this.pts[i * 2 - 2];
    const az = this.pts[i * 2 - 1];
    const bx = this.pts[i * 2];
    const bz = this.pts[i * 2 + 1];
    // heading blends toward the next segment near corners
    let h = Math.atan2(bx - ax, bz - az);
    if (i < n - 1 && k > 0.6) {
      const h2 = Math.atan2(this.pts[i * 2 + 2] - bx, this.pts[i * 2 + 3] - bz);
      let d = h2 - h;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      h += d * ((k - 0.6) / 0.4) * 0.5;
    }
    if (s <= 0) h = this.h0;
    this.group.position.set(ax + (bx - ax) * k, 0, az + (bz - az) * k);
    this.group.rotation.y = h;
  }

  private writeWheels(): void {
    for (let i = 0; i < 4; i++) {
      const [wx, wz] = WHEELS[i];
      _e.set(this.spin, 0, 0);
      _m.compose(_p.set(wx, WHEEL_R, wz), _q.setFromEuler(_e), _s.set(0.36, WHEEL_R, WHEEL_R));
      this.wheels.setMatrixAt(i, _m);
    }
    this.wheels.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, time: number): void {
    // springy body hop
    this.bounceV += (-this.bounce * 140 - this.bounceV * 9) * dt;
    this.bounce += this.bounceV * dt;
    let moved = 0;
    if (this.state === 'leaving') {
      const v = Math.min(TRUCK.driveSpeed, 2 + this.s * 1.4);
      moved = v * dt;
      this.s += moved;
      if (this.s >= this.len) {
        this.state = 'away';
        this.awayT = 0.6;
        this.group.visible = false;
        this.fill = 0;
        this.fillShown = 0;
        this.onGone();
      }
    } else if (this.state === 'away') {
      this.awayT -= dt;
      if (this.awayT <= 0) {
        this.state = 'arriving';
        this.s = this.len;
        this.group.visible = true;
        this.beepT = 0;
      }
    } else if (this.state === 'arriving') {
      // backs in, slowing down for the last metres
      const v = Math.max(1.2, Math.min(TRUCK.backSpeed, this.s * 0.9));
      moved = -v * dt;
      this.s = Math.max(0, this.s + moved);
      this.beepT -= dt;
      if (this.beepT <= 0) {
        this.beepT = 0.55;
        this.onBeep();
      }
      if (this.s <= 0) {
        this.state = 'parked';
        this.kick(-1.2);
        this.onParked();
      }
    }
    if (this.state !== 'parked' && this.state !== 'away') {
      this.place(this.s);
      // shrink in/out at the far end of the road
      const sc = Math.min(1, (this.len - this.s) / 3 + 0.05);
      this.group.scale.setScalar(sc);
    } else if (this.state === 'parked') {
      this.group.scale.setScalar(1);
      this.place(0);
    }
    if (moved !== 0) {
      this.spin += moved / WHEEL_R;
      this.writeWheels();
    }
    // engine idle shiver + hop
    this.body.position.y = this.bounce * 0.12 + Math.sin(time * 31) * 0.008;
    this.body.rotation.x = -moved * 0.02;
    this.fillShown += (this.fill - this.fillShown) * Math.min(1, dt * 6);
    this.heap.visible = this.fillShown > 0.01;
    this.heap.scale.y = Math.max(0.01, this.fillShown);
    this.heap.position.y = 1.12 + this.bounce * 0.12;
    const g = this.group;
    const sn = Math.sin(g.rotation.y);
    const cs = Math.cos(g.rotation.y);
    this.bed.set(g.position.x - sn * 0.95, 1.6 + this.fillShown * 0.8, g.position.z - cs * 0.95);
  }
}

/** Static roofed notice board (merged), facing the camera (+x +z). */
export function boardGeo(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) p.push(pbox(0.2, 2.9, 0.2, PAL.woodDark, s * 1.45, 1.45, 0));
  p.push(pbox(3.3, 2.0, 0.14, PAL.wood, 0, 1.9, 0));
  p.push(pbox(3.1, 1.8, 0.04, 0xf4e3bf, 0, 1.9, 0.08, 0, 0.01));
  p.push(pbox(3.5, 0.14, 0.24, PAL.trim, 0, 2.95, 0.04));
  // little gable roof
  const roof = new THREE.CylinderGeometry(0.62, 0.62, 3.8, 3, 1);
  roof.rotateY(Math.PI / 2);
  roof.rotateZ(Math.PI / 2);
  p.push(T(paint(roof, PAL.barnRoof, 0.04), 0, 3.25, 0.02, 0, 0, 0, [1, 0.65, 1]));
  // header plaque (gold) with a clipboard badge
  p.push(pbox(1.5, 0.36, 0.06, PAL.gold, 0, 2.62, 0.1, 0, 0.02));
  p.push(pbox(0.26, 0.3, 0.05, PAL.trim, 0, 2.62, 0.14, 0, 0.01));
  // a crate of produce at the foot
  p.push(pbox(0.8, 0.5, 0.6, PAL.woodDark, -1.9, 0.25, 0.3));
  p.push(pbox(0.7, 0.18, 0.5, PAL.wheatRipe, -1.9, 0.55, 0.3, 0, 0.06));
  return merge(p);
}

/** Order slips: one paper per slot, instanced (colour per kind). */
export class BoardSlips {
  readonly mesh: THREE.InstancedMesh;
  private flap = new Float32Array(3);
  private shown = new Float32Array(3);

  constructor(parent: THREE.Object3D) {
    const g = merge([pbox(0.82, 1.0, 0.03, 0xffffff, 0, -0.5, 0, 0, 0.01), pbox(0.5, 0.08, 0.035, 0x6b5238, 0, -0.32, 0.005, 0, 0.005), pbox(0.6, 0.06, 0.035, 0x9a8670, 0, -0.52, 0.005, 0, 0.005), pbox(0.14, 0.14, 0.06, 0xe9554d, 0, -0.06, 0.02, 0, 0.02)]);
    this.mesh = new THREE.InstancedMesh(g, MAT.std, 3);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(9).fill(1), 3);
    for (let i = 0; i < 3; i++) this.mesh.setColorAt(i, _c.setHex(SLIP[i]));
    parent.add(this.mesh);
  }

  /** A slip flutters (new offer). */
  flutter(i: number): void {
    this.flap[i] = 1;
  }

  /** visible[i]: slot shows a slip; active: pinned straight. */
  update(dt: number, time: number, visible: ArrayLike<number>): void {
    for (let i = 0; i < 3; i++) {
      this.shown[i] += ((visible[i] ? 1 : 0) - this.shown[i]) * Math.min(1, dt * 8);
      this.flap[i] = Math.max(0, this.flap[i] - dt * 0.9);
      const sc = this.shown[i];
      const wob = this.flap[i] * Math.sin(time * 16 + i) * 0.35 + (visible[i] === 2 ? 0 : Math.sin(time * 2 + i * 1.7) * 0.03);
      _e.set(wob * 0.6, 0, wob * 0.4);
      _m.compose(_p.set(-1.0 + i * 1.0, 2.35, 0.12), _q.setFromEuler(_e), _s.set(sc, sc, 1));
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
