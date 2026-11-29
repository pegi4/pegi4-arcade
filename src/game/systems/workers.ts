// Autonomous helpers: lumberjacks chop & deliver logs to the sawmill,
// carriers haul planks from the sawmill to the market.
import * as THREE from 'three';
import { MARKET, SAWMILL, WORKER } from '../config';
import { Humanoid } from '../entities/humanoid';
import { BUILDINGS, findPath } from '../world/layout';
import type { Game } from '../Game';
import type { ResNode } from './nodes';
import { Carrier } from './stack';
import { angleLerp, damp } from '../util';
import { SAW_IN_PILE, SAW_OUT_PILE } from './economy';

type WState = 'seek' | 'walk' | 'chop' | 'deliver' | 'unload' | 'toSaw' | 'load' | 'toMarket' | 'sell' | 'idle';

export class Worker {
  rig: Humanoid;
  pos: THREE.Vector3;
  yaw = 0;
  carrier: Carrier;
  state: WState;
  target: ResNode | null = null;
  path: Array<{ x: number; z: number }> = [];
  timer = 0;
  swingT = -1;
  swingHit = false;
  speed01 = 0;
  stuckT = 0;
  lastX = 0;
  lastZ = 0;
  constructor(public id: number, public kind: 'lumberjack' | 'carrier', scene: THREE.Scene, x: number, z: number) {
    this.rig = new Humanoid({
      skin: 0xffd2a8,
      shirt: kind === 'lumberjack' ? 0xff9f1c : 0x2ec4b6,
      pants: 0x5b4636,
      hat: kind === 'lumberjack' ? 0xffd23f : 0xffffff,
      hatKind: kind === 'lumberjack' ? 'helmet' : 'cap',
      tool: kind === 'lumberjack' ? 'axe' : 'none',
      backpack: true,
      scale: 0.86,
    });
    scene.add(this.rig.root);
    this.pos = new THREE.Vector3(x, 0, z);
    this.carrier = new Carrier(this.pos, WORKER.capacity + (kind === 'carrier' ? 3 : 0), 1.08, 0.46, 0.86);
    this.carrier.onCatch = () => (this.rig.squash = 1);
    this.state = kind === 'lumberjack' ? 'seek' : 'toSaw';
    this.lastX = x;
    this.lastZ = z;
  }
}

export class Workers {
  list: Worker[] = [];
  private nextId = 1;
  private tmp = new THREE.Vector3();
  constructor(private g: Game) {}

  hire(kind: 'lumberjack' | 'carrier', animate: boolean): Worker {
    const w = new Worker(this.nextId++, kind, this.g.scene, BUILDINGS.hut.x - 1.5 + Math.random(), BUILDINGS.hut.z - 2.2);
    this.list.push(w);
    if (animate) {
      this.g.particles.burst(w.pos.x, 1, w.pos.z, { count: 24, color: [0xffffff, 0xffe14a, 0x9dff8a], speed: 4, up: 5, size: 0.12 });
      w.rig.squash = 1;
    }
    return w;
  }

  private go(w: Worker, x: number, z: number): void {
    w.path = findPath(w.pos.x, w.pos.z, x, z);
  }

  /** Follows the path; returns true once at the final waypoint. */
  private follow(w: Worker, dt: number, arrive = 0.35): boolean {
    if (!w.path.length) return true;
    const wp = w.path[0];
    const dx = wp.x - w.pos.x;
    const dz = wp.z - w.pos.z;
    const d = Math.hypot(dx, dz);
    const last = w.path.length === 1;
    if (d < (last ? arrive : 0.6)) {
      w.path.shift();
      return w.path.length === 0;
    }
    const sp = WORKER.speed * dt;
    const nx = w.pos.x + (dx / d) * Math.min(sp, d);
    const nz = w.pos.z + (dz / d) * Math.min(sp, d);
    this.g.moveAgent(w.pos, nx, nz, 0.32, w.target);
    w.yaw = angleLerp(w.yaw, Math.atan2(dx, dz), damp(10, dt));
    w.speed01 = 0.75;
    return false;
  }

  update(dt: number, time: number): void {
    const g = this.g;
    const s = g.save;
    for (const w of this.list) {
      w.speed01 = 0;
      switch (w.state) {
        case 'idle':
          w.timer -= dt;
          if (w.timer <= 0) w.state = w.kind === 'lumberjack' ? 'seek' : 'toSaw';
          break;
        case 'seek': {
          // a tree yields at least 2 logs: deliver when there's no room for them
          if (w.carrier.free < 2 && w.carrier.count > 0) {
            if (w.carrier.incoming > 0) break; // let in-flight logs land first
            w.state = 'deliver';
            this.go(w, SAW_IN_PILE.x + 0.9, SAW_IN_PILE.z + 1.2);
            break;
          }
          let best: ResNode | null = null;
          let bd = Infinity;
          for (const n of g.nodes.list) {
            if (n.state !== 'alive' || n.kind === 'rock' || n.claimedBy >= 0) continue;
            if (!g.zoneOpen(n.zone)) continue;
            // prefer trees near camp so helpers don't wander forever
            const d = Math.hypot(n.x - w.pos.x, n.z - w.pos.z) + Math.hypot(n.x, n.z) * 0.35;
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
          if (!best) {
            if (w.carrier.count > 0) {
              w.state = 'deliver';
              this.go(w, SAW_IN_PILE.x + 0.9, SAW_IN_PILE.z + 1.2);
            } else {
              w.state = 'idle';
              w.timer = 1.5;
            }
            break;
          }
          best.claimedBy = w.id;
          w.target = best;
          const a = Math.atan2(w.pos.z - best.z, w.pos.x - best.x);
          this.go(w, best.x + Math.cos(a) * (best.radius + 0.6), best.z + Math.sin(a) * (best.radius + 0.6));
          w.state = 'walk';
          break;
        }
        case 'walk': {
          const t = w.target;
          if (!t || t.state !== 'alive') {
            if (t && t.claimedBy === w.id) t.claimedBy = -1;
            w.target = null;
            w.state = 'seek';
            break;
          }
          const dd = Math.hypot(t.x - w.pos.x, t.z - w.pos.z) - t.radius;
          if (dd < 0.95 || this.follow(w, dt, 0.3)) {
            w.state = 'chop';
            w.timer = 0.15;
          }
          break;
        }
        case 'chop': {
          const t = w.target;
          if (!t || t.state !== 'alive') {
            w.swingT = -1;
            w.target = null;
            w.state = 'seek';
            break;
          }
          w.yaw = angleLerp(w.yaw, Math.atan2(t.x - w.pos.x, t.z - w.pos.z), damp(12, dt));
          if (w.swingT < 0) {
            w.timer -= dt;
            if (w.timer <= 0) {
              w.swingT = 0;
              w.swingHit = false;
            }
          } else {
            w.swingT += dt / WORKER.swingTime;
            if (!w.swingHit && w.swingT >= 0.55) {
              w.swingHit = true;
              g.hitNode(t, WORKER.power, w.pos, w);
            }
            if (w.swingT >= 1) {
              w.swingT = -1;
              w.timer = 0.12;
            }
          }
          break;
        }
        case 'deliver':
          if (this.follow(w, dt)) {
            w.state = 'unload';
            w.timer = 0.1;
          }
          break;
        case 'unload': {
          w.yaw = angleLerp(w.yaw, Math.atan2(SAW_IN_PILE.x - w.pos.x, SAW_IN_PILE.z - w.pos.z), damp(10, dt));
          w.timer -= dt;
          if (w.timer > 0) break;
          w.timer = 0.13;
          if (w.carrier.count === 0) {
            w.state = 'seek';
            break;
          }
          if (s.sawIn + g.sawInIncoming >= SAWMILL.inputCap) break;
          const item = w.carrier.take(['log'], this.tmp);
          if (!item) {
            // non-log junk: just drop it on the ground
            const other = w.carrier.take(['plank', 'stone', 'meat'], this.tmp);
            if (other) g.pickups.spawn(other, this.tmp.x, this.tmp.y, this.tmp.z);
            break;
          }
          g.depositToSaw(this.tmp);
          break;
        }
        case 'toSaw':
          if (w.path.length === 0) this.go(w, SAW_OUT_PILE.x + 0.4, SAW_OUT_PILE.z + 1.3);
          if (this.follow(w, dt)) {
            w.state = 'load';
            w.timer = 0.2;
            w.stuckT = 0;
          }
          break;
        case 'load': {
          w.yaw = angleLerp(w.yaw, Math.atan2(SAW_OUT_PILE.x - w.pos.x, SAW_OUT_PILE.z - w.pos.z), damp(10, dt));
          w.timer -= dt;
          w.stuckT += dt;
          if (w.timer > 0) break;
          w.timer = 0.15;
          if (w.carrier.free > 0 && s.sawOut > 0) {
            g.takePlankFromSaw(w.carrier);
            w.stuckT = 0;
          } else if (w.carrier.free <= 0 || (w.carrier.count > 0 && w.stuckT > 2.5)) {
            if (w.carrier.incoming === 0) {
              w.state = 'toMarket';
              this.go(w, BUILDINGS.marketIn.x - 1.3, BUILDINGS.marketIn.z + 0.4);
            }
          }
          break;
        }
        case 'toMarket':
          if (this.follow(w, dt)) {
            w.state = 'sell';
            w.timer = 0.1;
          }
          break;
        case 'sell': {
          w.yaw = angleLerp(w.yaw, Math.PI, damp(10, dt));
          w.timer -= dt;
          if (w.timer > 0) break;
          w.timer = 0.12;
          if (w.carrier.count === 0) {
            w.state = 'toSaw';
            w.path = [];
            break;
          }
          if (s.marketStock.length + g.marketIncoming >= MARKET.stockCap) break;
          const item = w.carrier.take(['plank', 'log', 'meat'], this.tmp);
          if (item) g.depositToMarket(item, this.tmp);
          break;
        }
      }
      // lumberjacks vacuum up loose logs nearby
      if (w.kind === 'lumberjack' && w.carrier.free > 0) g.collectPickups(w.pos, w.carrier, 1.4, ['log']);

      // stuck detection while walking: re-path
      if (w.speed01 > 0) {
        const moved = Math.hypot(w.pos.x - w.lastX, w.pos.z - w.lastZ);
        if (moved < 0.4 * dt) {
          w.stuckT += dt;
          if (w.stuckT > 1.2) {
            w.stuckT = 0;
            // sidestep then re-plan
            const a = Math.random() * Math.PI * 2;
            g.moveAgent(w.pos, w.pos.x + Math.cos(a) * 0.5, w.pos.z + Math.sin(a) * 0.5, 0.32, null);
            if (w.target && w.target.claimedBy === w.id) w.target.claimedBy = -1;
            w.target = null;
            w.path = [];
            w.state = w.kind === 'lumberjack' ? (w.carrier.count >= w.carrier.capacity ? 'seek' : 'seek') : w.carrier.count > 0 ? 'toMarket' : 'toSaw';
            if (w.state === 'toMarket') this.go(w, BUILDINGS.marketIn.x - 1.3, BUILDINGS.marketIn.z + 0.4);
          }
        } else if (w.state !== 'load') w.stuckT = 0;
      }
      w.lastX = w.pos.x;
      w.lastZ = w.pos.z;

      w.rig.root.position.copy(w.pos);
      w.rig.root.rotation.y = w.yaw;
      w.rig.swing = w.swingT;
      w.carrier.yaw = w.yaw;
      const vx = (Math.sin(w.yaw) * w.speed01 * WORKER.speed);
      const vz = (Math.cos(w.yaw) * w.speed01 * WORKER.speed);
      w.carrier.update(dt, vx, vz);
      w.rig.animate(dt, w.speed01, time);
    }
  }

  render(time: number): void {
    for (const w of this.list) w.carrier.render(this.g.items, time, this.tmp);
  }
}
