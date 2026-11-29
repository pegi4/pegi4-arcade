import * as THREE from 'three';
import { PLAYER } from '../config';
import { Humanoid, buildTractor } from './humanoid';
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
  speed01 = 0;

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

  update(dt: number, time: number): void {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.carrier.yaw = this.yaw;
    if (this.swingT >= 0) this.rig.swing = this.swingT;
    else this.rig.swing = -1;
    this.rig.animate(dt, this.hasTractor ? 0 : this.speed01, time);
    if (this.hasTractor) {
      // engine rumble
      this.tractor.position.y = Math.sin(time * 40) * 0.012 * (0.4 + this.speed01);
      this.tractor.rotation.z = Math.sin(time * 7) * 0.01 * this.speed01;
    }
    this.root.visible = this.dead <= 0 || Math.floor(time * 10) % 2 === 0;
  }
}
