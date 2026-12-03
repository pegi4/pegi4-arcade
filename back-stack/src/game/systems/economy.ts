// Sawmill (logs -> planks), market stall with queuing customers, coin pile.
import * as THREE from 'three';
import { type CarryType, type OverdriveId } from '../config';
import { BUILDINGS, CUSTOMER_PATH } from '../world/layout';
import { Humanoid } from '../entities/humanoid';
import type { Game } from '../Game';
import { damp } from '../util';
import { GoldPile } from '../fx/goldpile';
import { pileShown, pileSlot, pileTop, type Pile } from './piles';
import { runCraft, splitFlyers, withOverdrive } from './craft';

interface Customer {
  rig: Humanoid;
  pos: THREE.Vector3;
  yaw: number;
  state: 'enter' | 'queue' | 'leave';
  wants: number;
  got: number;
  serveT: number;
  slot: number;
  bought: CarryType[];
}

const SHIRTS = [0x4fa3e0, 0xf2a03d, 0xb36ad6, 0x5cc48a, 0xf07fa8, 0x8fd0f0, 0xffd34d];

export const SAW_IN_PILE = new THREE.Vector3(-3.1, 0, -7.6);
export const SAW_OUT_PILE = new THREE.Vector3(-9.6, 0, -3.6);
export const COIN_PILE = new THREE.Vector3(BUILDINGS.coinPile.x, 0, BUILDINGS.coinPile.z);
export const COUNTER = new THREE.Vector3(BUILDINGS.market.x, 1.14, BUILDINGS.market.z);
export const MASON_IN_PILE = new THREE.Vector3(BUILDINGS.masonIn.x - 0.4, 0, BUILDINGS.mason.z + 0.6);
export const MASON_OUT_PILE = new THREE.Vector3(BUILDINGS.masonOut.x + 0.5, 0, BUILDINGS.mason.z + 0.6);
const MASON_BENCH = new THREE.Vector3(BUILDINGS.mason.x + 0.9, 1.45, BUILDINGS.mason.z + 0.1);
export const JEWEL_IN_PILE = new THREE.Vector3(BUILDINGS.jewelerIn.x - 0.3, 0, BUILDINGS.jeweler.z + 0.8);
export const JEWEL_OUT_PILE = new THREE.Vector3(BUILDINGS.jewelerOut.x + 0.3, 0, BUILDINGS.jeweler.z + 0.8);
const JEWEL_BENCH = new THREE.Vector3(BUILDINGS.jeweler.x, 1.55, BUILDINGS.jeweler.z + 1.3);

// the piles (see piles.ts); none is taller than about two units
const LOGS: Pile = { x: SAW_IN_PILE.x, z: SAW_IN_PILE.z, cols: 3, rows: 5, dx: 0.82, dz: 0.27, y: 0.13, dy: 0.22, layers: 5, stagger: 0.08 };
const PLANKS: Pile = { x: SAW_OUT_PILE.x, z: SAW_OUT_PILE.z, cols: 4, rows: 2, dx: 0.35, dz: 0.92, y: 0.1, dy: 0.11, layers: 16 };
/** On the counter, under the awning. */
const STOCK: Pile = { x: COUNTER.x, z: COUNTER.z + 0.02, cols: 4, rows: 2, dx: 0.9, dz: 0.34, y: COUNTER.y + 0.07, dy: 0.14, layers: 8 };
const STONES: Pile = { x: MASON_IN_PILE.x, z: MASON_IN_PILE.z, cols: 4, rows: 3, dx: 0.42, dz: 0.42, y: 0.15, dy: 0.26, layers: 7, stagger: 0.08 };
const BRICKS: Pile = { x: MASON_OUT_PILE.x, z: MASON_OUT_PILE.z, cols: 5, rows: 2, dx: 0.3, dz: 0.56, y: 0.08, dy: 0.16, layers: 11 };
const CRYSTALS: Pile = { x: JEWEL_IN_PILE.x, z: JEWEL_IN_PILE.z, cols: 4, rows: 3, dx: 0.42, dz: 0.42, y: 0.2, dy: 0.3, layers: 6, stagger: 0.08 };
const GEMS: Pile = { x: JEWEL_OUT_PILE.x, z: JEWEL_OUT_PILE.z, cols: 4, rows: 3, dx: 0.4, dz: 0.4, y: 0.12, dy: 0.17, layers: 9 };

export class Economy {
  /** 0..1 progress of the log currently on the saw, -1 when idle. */
  sawT = -1;
  /** 0..1 progress of the stone being cut into a brick, -1 when idle. */
  masonT = -1;
  /** 0..1 progress of the crystal being cut into a gem, -1 when idle. */
  jewelT = -1;
  private bladeSpin = 0;
  customers: Customer[] = [];
  private spawnT = 0;
  private pool: Humanoid[] = [];
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  /** Uncollected gold. */
  readonly gold: GoldPile;

  constructor(private g: Game) {
    this.gold = new GoldPile(g.scene, COIN_PILE.x, COIN_PILE.z);
  }

  get sawIn(): number {
    return this.g.save.sawIn;
  }

  /** Where item number `i` of a pile lands. */
  logPileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(LOGS, i, this.g.caps.sawIn, out);
  }

  plankPileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(PLANKS, i, this.g.caps.sawOut, out);
  }

  stockSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(STOCK, i, this.g.caps.market, out);
  }

  stonePileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(STONES, i, this.g.caps.masonIn, out);
  }

  brickPileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(BRICKS, i, this.g.caps.masonOut, out);
  }

  crystalPileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(CRYSTALS, i, this.g.caps.jewelIn, out);
  }

  gemPileSlot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(GEMS, i, this.g.caps.jewelOut, out);
  }

  /** Finished items fly to their pile; Overdrive may send extra ones along. */
  private finish(id: OverdriveId, type: CarryType, key: 'sawOut' | 'masonOut' | 'jewelOut', done: number, from: THREE.Vector3, dur: number, arc: number): void {
    const g = this.g;
    const s = g.save;
    const n = withOverdrive(done, g.overdrive(id));
    splitFlyers(n, (share, i) => {
      const at = s[key] + g.pend[key] + share - 1;
      const dest = new THREE.Vector3();
      if (key === 'sawOut') this.plankPileSlot(at, dest);
      else if (key === 'masonOut') this.brickPileSlot(at, dest);
      else this.gemPileSlot(at, dest);
      g.pend[key] += share;
      g.flyers.launch(type, from, () => dest, () => {
        g.pend[key] -= share;
        s[key] += share;
        g.sfx.drop();
      }, dur + i * 0.12, arc + i * 0.5);
    });
    if (n > done) g.feel.overdrive(from);
  }

  update(dt: number, time: number): void {
    const s = this.g.save;
    // --- sawmill
    const D = this.g.danger;
    const saw = runCraft(this.sawT, D.isBroken('sawmill') ? 0 : dt / this.g.caps.sawTime, s.sawIn, this.g.caps.sawOut - s.sawOut - this.g.pend.sawOut);
    this.sawT = saw.t;
    s.sawIn -= saw.used;
    if ((saw.t >= 0 || saw.done) && !D.isBroken('sawmill')) {
      this.bladeSpin = Math.min(1, this.bladeSpin + dt * 4);
      if (this.sawT > 0.45 && this.sawT < 0.9 && Math.random() < dt * 30) {
        this.g.world.sawmill.blade.getWorldPosition(this.tmp);
        this.g.particles.burst(this.tmp.x, this.tmp.y, this.tmp.z, { count: 2, color: [0xf0c98e, 0xe8b877], speed: 2.5, up: 2.5, size: 0.07, life: 0.5 });
      }
      if (saw.done) {
        this.g.world.sawmill.blade.getWorldPosition(this.tmp2);
        this.finish('sawmill', 'plank', 'sawOut', saw.done, this.tmp2, 0.35, 0.8);
      }
    } else this.bladeSpin = Math.max(0, this.bladeSpin - dt * 1.5);
    this.g.world.sawmill.blade.rotation.z -= dt * 30 * this.bladeSpin;

    // --- stonemason
    if (this.g.world.mason) {
      const mason = runCraft(this.masonT, D.isBroken('mason') ? 0 : dt / this.g.caps.masonTime, s.masonIn, this.g.caps.masonOut - s.masonOut - this.g.pend.masonOut);
      this.masonT = mason.t;
      s.masonIn -= mason.used;
      if ((mason.t >= 0 || mason.done) && !D.isBroken('mason')) {
        this.g.world.masonWork = 1;
        if (Math.random() < dt * 14) {
          this.g.particles.burst(MASON_BENCH.x, MASON_BENCH.y, MASON_BENCH.z, { count: 2, color: [0xd6dde4, 0x9aa3ad, 0xffffff], speed: 2.2, up: 2.5, size: 0.07, life: 0.45 });
        }
        if (mason.done) this.finish('mason', 'brick', 'masonOut', mason.done, MASON_BENCH, 0.4, 0.9);
      } else this.g.world.masonWork = 0;
    }

    // --- jeweler
    if (this.g.world.jeweler) {
      const jewel = runCraft(this.jewelT, D.isBroken('jeweler') ? 0 : dt / this.g.caps.jewelTime, s.jewelIn, this.g.caps.jewelOut - s.jewelOut - this.g.pend.jewelOut);
      this.jewelT = jewel.t;
      s.jewelIn -= jewel.used;
      if ((jewel.t >= 0 || jewel.done) && !D.isBroken('jeweler')) {
        this.g.world.jewelWork = 1;
        if (Math.random() < dt * 10) {
          this.g.particles.burst(JEWEL_BENCH.x, JEWEL_BENCH.y, JEWEL_BENCH.z, { count: 2, color: [0xb388ff, 0xff4fd8, 0xffffff], speed: 2, up: 2.6, size: 0.07, life: 0.5 });
        }
        if (jewel.done) this.finish('jeweler', 'gem', 'jewelOut', jewel.done, JEWEL_BENCH, 0.45, 0.9);
      } else this.g.world.jewelWork = 0;
    }

    // --- customers
    this.spawnT -= dt;
    let queueing = 0;
    for (const c of this.customers) if (c.state !== 'leave') queueing++;
    const closed = D.isBroken('market');
    if (this.spawnT <= 0 && !closed && s.marketStock.length > 0 && queueing < this.g.caps.queue) {
      this.spawnT = this.g.caps.buyerGap;
      this.spawnCustomer();
    }
    // assign queue slots in order
    let slot = 0;
    for (const c of this.customers) if (c.state !== 'leave') c.slot = slot++;
    for (let i = this.customers.length - 1; i >= 0; i--) {
      const c = this.customers[i];
      let tx: number;
      let tz: number;
      if (c.state === 'leave') {
        tx = CUSTOMER_PATH.exit.x;
        tz = CUSTOMER_PATH.exit.z;
      } else {
        tx = CUSTOMER_PATH.queueStart.x;
        tz = CUSTOMER_PATH.queueStart.z - c.slot * CUSTOMER_PATH.queueStep;
      }
      const dx = tx - c.pos.x;
      const dz = tz - c.pos.z;
      const d = Math.hypot(dx, dz);
      let speed01 = 0;
      if (d > 0.08) {
        const sp = Math.min(d, 2.6 * dt);
        c.pos.x += (dx / d) * sp;
        c.pos.z += (dz / d) * sp;
        c.yaw = Math.atan2(dx, dz);
        speed01 = 0.6;
      } else if (c.state !== 'leave') {
        c.yaw += (0 - c.yaw) * damp(8, dt);
        if (c.state === 'enter') c.state = 'queue';
      }
      if (c.state === 'leave' && d < 0.3) {
        this.g.scene.remove(c.rig.root);
        this.pool.push(c.rig);
        this.customers.splice(i, 1);
        continue;
      }
      // front customer gets served
      if (c.state === 'queue' && c.slot === 0 && d < 0.3 && !closed) {
        c.serveT -= dt;
        // as many items as the time allows (never owed time while the shelves are empty)
        while (c.serveT <= 0 && s.marketStock.length > 0 && c.got < c.wants) {
          c.serveT += this.g.caps.serve;
          const t = s.marketStock.pop()!;
          this.stockSlot(s.marketStock.length, this.tmp);
          const from = this.tmp.clone();
          const cpos = c.pos;
          c.got++;
          c.bought.push(t);
          this.g.countSale(t);
          this.g.flyers.launch(t, from, () => this.tmp2.set(cpos.x, 1.0, cpos.z), () => {
            c.rig.squash = 1;
            this.payCoins(c.pos, this.g.priceOf(t));
          }, 0.3, 0.8);
        }
        if (c.got >= c.wants) c.state = 'leave';
        else if (c.serveT < 0) c.serveT = 0;
      }
      c.rig.root.position.copy(c.pos);
      c.rig.root.rotation.y = c.yaw;
      c.rig.animate(dt, speed01, time);
    }
  }

  private payCoins(from: THREE.Vector3, value: number): void {
    const s = this.g.save;
    const coins = Math.max(1, Math.min(5, Math.round(value / 3)));
    const per = value / coins;
    for (let i = 0; i < coins; i++) {
      const f = new THREE.Vector3(from.x, 1.2, from.z);
      const dest = this.gold.spot(new THREE.Vector3());
      this.g.pend.coinPile += per;
      this.g.flyers.launch('coin', f, () => dest, () => {
        this.g.pend.coinPile -= per;
        s.coinPile += per;
        this.g.sfx.coin();
      }, 0.45 + i * 0.06, 2.2);
    }
  }

  private spawnCustomer(): void {
    const rig =
      this.pool.pop() ??
      new Humanoid({
        skin: [0xffcc9a, 0xe0a878, 0xc08560, 0xffdcb8][(Math.random() * 4) | 0],
        shirt: SHIRTS[(Math.random() * SHIRTS.length) | 0],
        pants: [0x6b4a33, 0x3c5a99, 0x555555][(Math.random() * 3) | 0],
        hat: Math.random() < 0.5 ? 0xf3d39a : null,
        hatKind: Math.random() < 0.5 ? 'cap' : 'none',
        tool: 'sack',
        scale: 0.92,
      });
    rig.root.visible = true;
    this.g.scene.add(rig.root);
    this.customers.push({
      rig,
      pos: new THREE.Vector3(CUSTOMER_PATH.enter.x, 0, CUSTOMER_PATH.enter.z),
      yaw: 0,
      state: 'enter',
      // bigger market, bigger shopping lists
      wants: 1 + ((Math.random() * 3) | 0) + Math.floor(this.g.save.upgrades.market / 3),
      got: 0,
      // a moment to say hello; a quick counter skips it
      serveT: Math.min(0.3, this.g.caps.serve * 4),
      slot: 0,
      bought: [],
    });
  }

  render(): void {
    const s = this.g.save;
    const items = this.g.items;
    const p = this.tmp;
    const c = this.g.caps;
    this.draw(LOGS, 'log', s.sawIn, c.sawIn, 0);
    this.draw(PLANKS, 'plank', s.sawOut, c.sawOut, Math.PI / 2);
    // log on the saw table
    if (this.sawT >= 0) {
      const f = this.g.world.sawmill.feeder;
      f.getWorldPosition(p);
      const blade = this.g.world.sawmill.blade;
      blade.getWorldPosition(this.tmp2);
      const t = Math.min(1, this.sawT);
      const x = p.x + (this.tmp2.x - p.x) * t;
      const z = p.z + (this.tmp2.z - p.z) * t;
      items.push(t < 0.6 ? 'log' : 'plank', x, p.y + 0.05, z, 0, Math.PI / 2, 0, 1);
    }
    if (this.g.world.mason) {
      this.draw(STONES, 'stone', s.masonIn, c.masonIn, 0, 1.3);
      this.draw(BRICKS, 'brick', s.masonOut, c.masonOut, Math.PI / 2);
      if (this.masonT >= 0) items.push(this.masonT < 0.5 ? 'stone' : 'brick', MASON_BENCH.x, MASON_BENCH.y - 0.05, MASON_BENCH.z, 0, 0, 0, 1);
    }
    if (this.g.world.jeweler) {
      this.draw(CRYSTALS, 'crystal', s.jewelIn, c.jewelIn, 0, 1.1);
      this.draw(GEMS, 'gem', s.jewelOut, c.jewelOut, 0, 0.9);
      if (this.jewelT >= 0) items.push(this.jewelT < 0.5 ? 'crystal' : 'gem', JEWEL_BENCH.x, JEWEL_BENCH.y + 0.1, JEWEL_BENCH.z, 0, this.jewelT * 12, 0, 1.2);
    }
    const stock = s.marketStock;
    const shown = pileShown(STOCK, stock.length, c.market);
    for (let i = 0; i < shown; i++) {
      pileSlot(STOCK, i, p);
      items.push(stock[Math.floor((i * stock.length) / shown)], p.x, p.y, p.z, 0, 0, 0, 0.9);
    }
  }

  private draw(pile: Pile, type: CarryType, n: number, cap: number, ry: number, turn = 0): void {
    const p = this.tmp;
    const shown = pileShown(pile, Math.min(n, cap), cap);
    for (let i = 0; i < shown; i++) {
      pileSlot(pile, i, p);
      this.g.items.push(type, p.x, p.y, p.z, 0, ry + i * turn, 0, 1);
    }
  }
}
