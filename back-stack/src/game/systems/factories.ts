// Generic production buildings for the Kingdom regions (Smelter, Runeforge):
// raw material in on the left pad, processed goods out on the right pad.
// Same bookkeeping as the sawmill/mason/jeweler: inputs in flight are counted
// in `incoming`, outputs in flight in `pendOut`, and persist() folds both in.
import * as THREE from 'three';
import type { CarryType, UpgradeId } from '../config';
import { BUILDINGS } from '../world/layout';
import { buildRuneforge, buildSmelter, type FactoryMesh } from '../world/meshes';
import type { Carrier } from './stack';
import type { Game } from '../Game';
import { pileShown, pileSlot, pileTop, type Pile } from './piles';
import { runCraft, splitFlyers, withOverdrive } from './craft';

export type FactoryId = 'smelter' | 'runeforge';

export interface FactoryDef {
  id: FactoryId;
  label: string;
  input: CarryType;
  output: CarryType;
  /** Node kind its diggers mine. */
  node: 'ore' | 'obsidian';
  b: { x: number; z: number };
  inPad: { x: number; z: number };
  outPad: { x: number; z: number };
  time: number;
  capIn: number;
  capOut: number;
  upg: UpgradeId;
  build: () => FactoryMesh;
  padColor: number;
  outColor: number;
  sparks: number[];
}

export const FACTORIES: FactoryDef[] = [
  {
    id: 'smelter',
    label: 'Smelter',
    input: 'ore',
    output: 'goldbar',
    node: 'ore',
    b: BUILDINGS.smelter,
    inPad: BUILDINGS.smelterIn,
    outPad: BUILDINGS.smelterOut,
    time: 2.6,
    capIn: 30,
    capOut: 30,
    upg: 'smelter',
    build: buildSmelter,
    padColor: 0xb8c0cc,
    outColor: 0xffc21a,
    sparks: [0xffb000, 0xffd23f, 0xffffff],
  },
  {
    id: 'runeforge',
    label: 'Runeforge',
    input: 'obsidian',
    output: 'rune',
    node: 'obsidian',
    b: BUILDINGS.runeforge,
    inPad: BUILDINGS.runeforgeIn,
    outPad: BUILDINGS.runeforgeOut,
    time: 3.4,
    capIn: 30,
    capOut: 30,
    upg: 'runeforge',
    build: buildRuneforge,
    padColor: 0x8a6f9a,
    outColor: 0x6ef0ff,
    sparks: [0x6ef0ff, 0xff5a1f, 0xffffff],
  },
];
export const FACTORY_BY_ID = Object.fromEntries(FACTORIES.map((f) => [f.id, f])) as Record<FactoryId, FactoryDef>;

/** Colliders for a built factory (main block + flanks). */
export function factoryColliders(d: FactoryDef): Array<[number, number, number]> {
  return [
    [d.b.x, d.b.z, 2.0],
    [d.b.x - 1.5, d.b.z, 1.5],
    [d.b.x + 1.5, d.b.z, 1.5],
  ];
}

interface Built {
  def: FactoryDef;
  mesh: FactoryMesh;
  /** 0..1 progress of the current item, -1 idle. */
  t: number;
  incoming: number;
  pendOut: number;
  inPile: Pile;
  outPile: Pile;
}

export class Factories {
  built = new Map<FactoryId, Built>();
  private tmp = new THREE.Vector3();

  constructor(private g: Game) {}

  caps(def: FactoryDef): { in: number; out: number; time: number } {
    const lvl = this.g.save.upgrades[def.upg] ?? 0;
    return { in: def.capIn + lvl * 12, out: def.capOut + lvl * 12, time: def.time * Math.pow(0.87, lvl) };
  }

  /** Save slot (created on first use). */
  slot(id: FactoryId): { in: number; out: number } {
    return (this.g.save.factories[id] ??= { in: 0, out: 0 });
  }

  build(id: FactoryId, animate: boolean): void {
    if (this.built.has(id)) return;
    const def = FACTORY_BY_ID[id];
    const mesh = def.build();
    mesh.group.position.set(def.b.x, 0, def.b.z);
    this.g.world.group.add(mesh.group);
    if (animate) this.g.world.popIn(mesh.group, 0.1);
    this.built.set(id, {
      def,
      mesh,
      t: -1,
      incoming: 0,
      pendOut: 0,
      inPile: { x: def.inPad.x - 0.2, z: def.b.z + 2.4, cols: 4, rows: 3, dx: 0.42, dz: 0.42, y: 0.18, dy: 0.28, layers: 6 },
      outPile: { x: def.outPad.x + 0.2, z: def.b.z + 2.4, cols: 4, rows: 3, dx: 0.42, dz: 0.42, y: 0.1, dy: 0.16, layers: 10 },
    });
    this.slot(id);
  }

  private benchWorld(b: Built, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(b.mesh.bench).add(b.mesh.group.position);
  }

  inSlot(b: Built, i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(b.inPile, i, this.caps(b.def).in, out);
  }

  outSlot(b: Built, i: number, out: THREE.Vector3): THREE.Vector3 {
    return pileTop(b.outPile, i, this.caps(b.def).out, out);
  }

  /** Room for one more input (counting the ones still flying in)? */
  canAccept(id: FactoryId): boolean {
    const b = this.built.get(id);
    if (!b) return false;
    return this.slot(id).in + b.incoming < this.caps(b.def).in;
  }

  deposit(id: FactoryId, from: THREE.Vector3): void {
    const b = this.built.get(id)!;
    const s = this.slot(id);
    b.incoming++;
    const dest = this.inSlot(b, Math.min(s.in + b.incoming - 1, this.caps(b.def).in - 1), new THREE.Vector3());
    this.g.flyers.launch(b.def.input, from, () => dest, () => {
      b.incoming--;
      s.in++;
      this.g.sfx.drop();
    }, 0.38, 1.4);
  }

  /** Move one finished item onto a carrier. */
  take(id: FactoryId, carrier: Carrier): boolean {
    const b = this.built.get(id);
    const s = this.slot(id);
    if (!b || s.out <= 0 || carrier.free <= 0) return false;
    s.out--;
    const from = this.outSlot(b, s.out, new THREE.Vector3());
    this.g.sendToCarrier(b.def.output, from, carrier, 0.34);
    return true;
  }

  /** Snapshot counts with everything in flight folded back in (for saving). */
  snapshot(): Record<string, { in: number; out: number }> {
    const out: Record<string, { in: number; out: number }> = {};
    for (const [id, st] of Object.entries(this.g.save.factories)) {
      const b = this.built.get(id as FactoryId);
      out[id] = { in: st.in + (b ? b.incoming + (b.t >= 0 ? 1 : 0) : 0), out: st.out + (b ? b.pendOut : 0) };
    }
    return out;
  }

  update(dt: number, time: number): void {
    for (const b of this.built.values()) {
      const s = this.slot(b.def.id);
      const caps = this.caps(b.def);
      const broken = this.g.danger.isBroken(b.def.id);
      const c = runCraft(b.t, broken ? 0 : dt / caps.time, s.in, caps.out - s.out - b.pendOut);
      const done = c.done;
      b.t = c.t;
      s.in -= c.used;
      let work = 0;
      if ((b.t >= 0 || done) && !broken) {
        work = 1;
        if (Math.random() < dt * 10) {
          this.benchWorld(b, this.tmp);
          this.g.particles.burst(this.tmp.x, this.tmp.y, this.tmp.z, { count: 2, color: b.def.sparks, speed: 2.2, up: 2.6, size: 0.07, life: 0.5 });
        }
        if (done) {
          const from = this.benchWorld(b, this.tmp);
          const n = withOverdrive(done, this.g.overdrive(b.def.id));
          splitFlyers(n, (share, i) => {
            const dest = this.outSlot(b, s.out + b.pendOut + share - 1, new THREE.Vector3());
            b.pendOut += share;
            this.g.flyers.launch(b.def.output, from, () => dest, () => {
              b.pendOut -= share;
              s.out += share;
              if (b.def.output === 'goldbar') this.g.save.stats.bars += share;
              else if (b.def.output === 'rune') this.g.save.stats.runes += share;
              this.g.sfx.drop();
            }, 0.45 + i * 0.12, 0.9 + i * 0.5);
          });
          if (n > done) this.g.feel.overdrive(from);
        }
      }
      b.mesh.update(work, time);
    }
  }

  render(): void {
    const items = this.g.items;
    const p = this.tmp;
    for (const b of this.built.values()) {
      const s = this.slot(b.def.id);
      const caps = this.caps(b.def);
      const nIn = pileShown(b.inPile, Math.min(s.in, caps.in), caps.in);
      for (let i = 0; i < nIn; i++) {
        pileSlot(b.inPile, i, p);
        items.push(b.def.input, p.x, p.y, p.z, 0, i * 1.1, 0, 1);
      }
      const nOut = pileShown(b.outPile, Math.min(s.out, caps.out), caps.out);
      for (let i = 0; i < nOut; i++) {
        pileSlot(b.outPile, i, p);
        items.push(b.def.output, p.x, p.y, p.z, 0, i * 0.7, 0, 1);
      }
      if (b.t >= 0) {
        this.benchWorld(b, p);
        items.push(b.t < 0.5 ? b.def.input : b.def.output, p.x, p.y + 0.1, p.z, 0, b.t * 10, 0, 1.2);
      }
    }
  }
}
