import * as THREE from 'three';
import { PLAYER } from '../config';
import { Humanoid, buildTractor } from './humanoid';
import { overLabels } from '../systems/pads';
import { Carrier } from '../systems/stack';

export class Player {
  rig: Humanoid;
  root = new THREE.Group();
  pos = new THREE.Vector3(0, 0, 2.5);
  vel = new THREE.Vector3();
  yaw = Math.PI * 1.25;
  carrier: Carrier;
  hp = PLAYER.maxHp;
  lastHurt = -99;
  dead = 0;
  invuln = 0;
  swingT = -1;
  swingHit = false;
  tractor: THREE.Group;
  hasTractor = false;
  /** Monster Truck kit: huge wheels + roll bar on the tractor. */
  private truck = new THREE.Group();
  hasTruck = false;
  speed01 = 0;
  /** Whirlwind: one turn, 1 to 0. */
  spin = 0;

  constructor(scene: THREE.Scene) {
    this.rig = new Humanoid({
      skin: 0xffcc9a,
      shirt: 0xe8483a,
      pants: 0x3c5a99,
      hat: 0x2f7d32,
      hatKind: 'cap',
      tool: 'axe',
      backpack: true,
    });
    this.root.add(this.rig.root);
    this.tractor = buildTractor();
    this.tractor.visible = false;
    this.root.add(this.tractor);
    const tyre = new THREE.MeshLambertMaterial({ color: 0x1d1d22, flatShading: true });
    const rim = new THREE.MeshLambertMaterial({ color: 0xffc21a, emissive: 0x3a2a00, flatShading: true });
    for (const [x, z] of [[-0.72, -0.35], [0.72, -0.35], [-0.72, 0.72], [0.72, 0.72]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.38, 12), tyre);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.58, z);
      w.castShadow = true;
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.4, 8), rim);
      r.rotation.z = Math.PI / 2;
      r.position.copy(w.position);
      this.truck.add(w, r);
    }
    const bar = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 12, Math.PI), rim);
    bar.position.set(0, 1.0, -0.15);
    this.truck.add(bar);
    this.truck.visible = false;
    this.tractor.add(this.truck);
    overLabels(this.root);
    scene.add(this.root);
    this.carrier = new Carrier(this.pos, PLAYER.baseCapacity, 1.08, 0.46);
    this.carrier.onCatch = () => {
      this.rig.squash = 1;
    };
  }

  setTractor(on: boolean): void {
    this.hasTractor = on;
    this.tractor.visible = on;
    this.rig.root.position.y = on ? 0.62 : 0;
    this.rig.legL.visible = this.rig.legR.visible = !on;
    this.carrier.anchorY = on ? 1.08 + 0.62 : 1.08;
    this.carrier.anchorBack = on ? 0.75 : 0.46;
  }

  setTruck(on: boolean): void {
    this.hasTruck = on;
    this.truck.visible = on;
    // ride higher on the big tyres
    this.tractor.scale.setScalar(on ? 1.15 : 1);
    if (on) {
      this.rig.root.position.y = 0.62 * 1.15 + 0.2;
      this.carrier.anchorY = 1.08 + 0.62 * 1.15 + 0.2;
      this.carrier.anchorBack = 0.85;
    } else this.setTractor(this.hasTractor);
  }

  update(dt: number, time: number): void {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.carrier.yaw = this.yaw;
    if (this.spin > 0) this.spin = Math.max(0, this.spin - dt / 0.35);
    this.rig.root.rotation.y = this.spin * Math.PI * 2;
    if (this.swingT >= 0) this.rig.swing = this.swingT;
    else this.rig.swing = -1;
    this.rig.animate(dt, this.hasTractor ? 0 : this.speed01, time);
    if (this.hasTractor) {
      // engine rumble
      this.tractor.position.y = (this.hasTruck ? 0.2 : 0) + Math.sin(time * 40) * 0.012 * (0.4 + this.speed01);
      this.tractor.rotation.z = Math.sin(time * 7) * 0.01 * this.speed01;
    }
    this.root.visible = this.dead <= 0 || Math.floor(time * 10) % 2 === 0;
  }
}
