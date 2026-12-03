// The Great Spire at work: goods carried to its pad become stages that stand
// forever. A finished stage is in the save (with its chest) before it is shown.
import * as THREE from 'three';
import { CHESTS, itemName, type CarryType } from '../config';
import { SpireTower, SLAM_AT, spireSparks } from '../fx/spire';
import { RECIPES, SPIRE, BLUEPRINTS, blueprintAt, nextBlueprint, padRate, recipeOf, spireCapacity, spireHelpers, spirePrice, stageCost, type Goods, type SpireMeta } from '../spire';
import { lifetime } from '../state';
import { damp, fmt } from '../util';
import { BUILDINGS, SPIRE_COLLIDER, ZONE_BY_ID, inRect } from '../world/layout';
import type { PadLine } from './pads';
import type { IconKind } from '../fx/icons';
import type { Game } from '../Game';

export interface SpireRow {
  item: IconKind;
  name: string;
  have: number;
  need: number;
  /** On your back right now. */
  carry: number;
}

/** Progress card while you stand near the Spire. */
export interface HudSpire {
  /** Stage being built. */
  n: number;
  name: string;
  icon: string;
  color: string;
  rows: SpireRow[];
  /** What comes next. */
  next: string;
  /** Just finished: the segment is about to slam down. */
  done: boolean;
}

export interface SpireView {
  stage: number;
  n: number;
  name: string;
  icon: string;
  rows: SpireRow[];
  pct: number;
  price: number;
  open: boolean;
  /** Stage of the next chest, and what is in it. */
  chestAt: number;
  chest: string;
  built: number;
  upcoming: Array<{ n: number; icon: string; name: string }>;
  blueprints: Array<{ at: number; icon: string; text: string; done: boolean; next: boolean }>;
}

const { spire: AT, spirePad: PAD } = BUILDINGS;
/** The progress card shows up within this distance of the pad. */
const CARD = 8;
/** Goods on the back before the hint points here. */
const HINT_MIN = 30;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export class Spire {
  readonly tower: SpireTower;
  private cost: Goods = {};
  private types: CarryType[] = [];
  /** Goods on their way to the tower. */
  private incoming: Goods = {};
  private need: CarryType[] = [];
  private to: () => THREE.Vector3;
  private arrive: Partial<Record<CarryType, () => void>> = {};
  private from = new THREE.Vector3();
  private at = new THREE.Vector3(AT.x, 0, AT.z);
  private flight = 0.6;
  private open = false;
  private hudRow: HudSpire | null = null;
  private hudSig = '';
  /** The finished stage stays on the card until it has landed. */
  private hold: HudSpire | null = null;
  private shock = -1;
  private shockCol = 0xffffff;
  private nearK = 0;
  private sparkT = 0;
  private slammed: { n: number; chest: boolean } | null = null;
  /** Camera: how far to pull back and how much higher to look, near the tower. */
  pull = 0;
  lift = 0;

  constructor(private g: Game) {
    this.tower = new SpireTower(g.scene, AT.x, AT.z);
    this.tower.onSlam = () => this.onSlam();
    this.tower.onRise = (k) => this.onRise(k);
    this.to = () => this.tower.drop;
    this.restage();
  }

  private get m(): SpireMeta {
    return this.g.save.meta.spire;
  }

  // ---- numbers the rest of the game reads

  /** Finished stages (0 before it is founded). */
  get stage(): number {
    return Math.max(0, this.m.stage);
  }
  get founded(): boolean {
    return this.m.stage >= 0;
  }
  get price(): number {
    return spirePrice(this.m.stage);
  }
  get capacity(): number {
    return spireCapacity(this.m.stage);
  }
  get helperCap(): number {
    return spireHelpers(this.m.stage);
  }
  get combo(): number {
    return this.m.stage >= 15 ? 0.2 : 0;
  }
  get regrow(): number {
    return this.m.stage >= 75 ? 0.9 : 1;
  }
  /** Pad ticks' worth of items (Fast Hands) that still fit its own limit. */
  hands(n: number): number {
    return Math.max(1, Math.floor(n / padRate(this.m.stage).items));
  }
  get ticks(): number {
    return padRate(this.m.stage).ticks;
  }

  /** Save form: everything in the air counts as delivered. */
  snapshot(): SpireMeta {
    const m = this.m;
    const all: Goods = {};
    for (const t of this.types) {
      const n = this.have(t);
      if (n > 0) all[t] = n;
    }
    return { ...m, in: all };
  }

  private restage(): void {
    this.cost = this.founded ? stageCost(this.m.stage + 1) : {};
    this.types = Object.keys(this.cost) as CarryType[];
    this.incoming = {};
  }

  /** Delivered, counting what is still flying. */
  private have(t: CarryType): number {
    return (this.m.in[t] ?? 0) + (this.incoming[t] ?? 0);
  }

  missing(t: CarryType): number {
    return Math.max(0, (this.cost[t] ?? 0) - this.have(t));
  }

  /** Goods the running stage still wants. The same array every time. */
  wants(): CarryType[] {
    this.need.length = 0;
    for (const t of this.types) if (this.missing(t) > 0) this.need.push(t);
    return this.need;
  }

  private frac(): number {
    let have = 0;
    let all = 0;
    for (const t of this.types) {
      all += this.cost[t]!;
      have += this.m.in[t] ?? 0;
    }
    return all ? have / all : 0;
  }

  // ---- founding and showing

  /** On load: a stage whose last goods were in the air when the page closed is finished now. */
  settle(): void {
    let paid = 0;
    const from = this.m.stage;
    while (this.full()) if (this.finish()) paid++;
    if (this.m.stage > from) this.g.addTimer(2.2, () => this.g.toast(`🗼 Spire stage ${this.m.stage} is finished!${paid ? ` +${paid} Iron chest` : ''}`));
  }

  /** Something was unlocked (or the save was just loaded): found it, show it. */
  refresh(animate: boolean): void {
    const g = this.g;
    if (!this.founded && g.save.unlocks.jeweler?.done) {
      this.m.stage = 0;
      this.restage();
      g.addTimer(animate ? 3.2 : 4, () => {
        g.toast('🗼 A foundation stands in Pine Ridge: carry goods there to raise the Great Spire!');
        g.sfx.jackpot();
      });
      if (animate) g.persist();
    }
    if (this.open || !this.founded || !g.zoneOpen('south')) return;
    this.open = true;
    this.tower.setStage(this.stage);
    this.tower.show(true);
    g.addCollider(...SPIRE_COLLIDER);
    g.padOf('spire').show(animate);
    this.relabel();
    if (animate && this.stage > 0) {
      // a new season: it never fell
      this.tower.show(false);
      g.addTimer(1.4, () => {
        this.tower.show(true);
        this.tower.rise();
        g.toast(`🗼 Your Great Spire still stands: ${this.stage} stage${this.stage > 1 ? 's' : ''}!`);
      });
    }
  }

  private onRise(k: number): void {
    const g = this.g;
    if (k <= 1) {
      g.sfx.spireItem(k);
      return;
    }
    g.sfx.spireSlam(true);
    this.wave(0xffe27a);
    g.react(4, 'spireRise', this.at);
  }

  // ---- building

  /** One pad tick: goods fly from the back to the tower. False when nothing fits. */
  transfer(): boolean {
    let moved = 0;
    const c = this.g.player.carrier;
    for (let i = padRate(this.m.stage).items; i > 0; i--) {
      const t = c.take(this.wants(), this.from);
      if (!t) break;
      this.deliver(t, this.from);
      moved++;
    }
    return moved > 0;
  }

  /** Fly one wanted item from anywhere into the running stage (check missing() first). */
  deliver(t: CarryType, from: THREE.Vector3): void {
    this.incoming[t] = (this.incoming[t] ?? 0) + 1;
    const arrive = (this.arrive[t] ??= () => this.land(t));
    this.g.flyers.launch(t, from, this.to, arrive, this.flight + Math.random() * 0.12, 1.6 + Math.random() * 1.6, 1.1);
  }

  private land(t: CarryType): void {
    const g = this.g;
    const m = this.m;
    this.incoming[t] = Math.max(0, (this.incoming[t] ?? 0) - 1);
    m.in[t] = Math.min(this.cost[t] ?? 0, (m.in[t] ?? 0) + 1);
    g.save.stats.spireItems++;
    this.tower.hit();
    g.padOf('spire').punch = 1;
    const p = this.tower.drop;
    if (this.sparkT <= 0) {
      this.sparkT = 0.05;
      g.particles.burst(p.x, p.y, p.z, { count: 3, color: spireSparks(m.stage + 1), speed: 2.4, up: 2.4, size: 0.1, life: 0.5, gravity: 7 });
    }
    if (Math.hypot(g.player.pos.x - AT.x, g.player.pos.z - AT.z) < 22) {
      g.sfx.spireItem(this.frac());
      g.feel.haptic('item');
    }
    if (this.full()) this.complete();
  }

  /** Every last item has landed. */
  private full(): boolean {
    if (!this.founded) return false;
    for (const t of this.types) if ((this.m.in[t] ?? 0) < this.cost[t]!) return false;
    return true;
  }

  /** The running stage is done: counted and its chest on the pile. True when it paid a chest. */
  private finish(): boolean {
    const m = this.m;
    m.stage++;
    m.in = {};
    if (m.stage === 25) m.hour = SPIRE.hour.secs;
    const chest = m.stage % SPIRE.chestEvery === 0;
    if (chest) this.g.relics.addChest(SPIRE.chestTier);
    this.restage();
    return chest;
  }

  private complete(): void {
    const g = this.g;
    const row = this.row();
    const chest = this.finish();
    g.applyUpgrades();
    g.persist();
    // all of it is saved; now the show
    const n = this.m.stage;
    if (this.slammed) this.flushSlam();
    this.slammed = { n, chest };
    if (this.tower.shown) {
      this.hold = { ...row, rows: row.rows.map((r) => ({ ...r, have: r.need, carry: 0 })), next: `+${SPIRE.pricePerStage * 100}% sale prices`, done: true };
      this.tower.complete(n);
      g.sfx.spireRise();
      g.feel.haptic('reveal');
    } else this.flushSlam();
    this.relabel();
    g.syncHud(true);
  }

  private onSlam(): void {
    const g = this.g;
    const p = this.at;
    const s = this.slammed;
    if (!s) return;
    const far = Math.hypot(g.player.pos.x - p.x, g.player.pos.z - p.z);
    if (far < 24) {
      g.shake(0.55);
      g.sfx.spireSlam(!!blueprintAt(s.n));
      g.feel.haptic('boss');
    }
    this.wave(recipeOf(s.n).color);
    const y = this.tower.top - 2.4;
    for (let i = 0; i < 3; i++) g.particles.burst(p.x, Math.max(0.8, y * (1 - i * 0.3)), p.z, { count: 26, color: spireSparks(s.n), speed: 6.5, up: 4 + i * 2, size: 0.16, life: 1.2, gravity: 9 });
    // dust around the foot
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.particles.burst(p.x + Math.cos(a) * 2.4, 0.15, p.z + Math.sin(a) * 2.4, { count: 2, color: [0xe9dcc0, 0xffffff], speed: 2.2, up: 1.4, size: 0.2, life: 0.7, gravity: 3 });
    }
    this.flushSlam();
  }

  /** Say what the finished stage brought. */
  private flushSlam(): void {
    const s = this.slammed;
    if (!s) return;
    this.slammed = null;
    this.hold = null;
    const g = this.g;
    const bp = blueprintAt(s.n);
    g.overlay.text(this.from.set(AT.x, Math.min(6.5, this.tower.top - 1.6), AT.z), `STAGE ${s.n}!`, 'big');
    // the words wait until the dust has settled
    g.addTimer(0.9, () => {
      g.toast(`${recipeOf(s.n).icon} Spire stage ${s.n}! Sale prices +${Math.round(SPIRE.pricePerStage * 100 * s.n)}%`);
      if (bp) g.toast(`${bp.icon} Spire blueprint: ${bp.text}`);
      if (s.chest) g.relics.announce(SPIRE.chestTier);
    });
    g.react(bp ? 5 : 4, bp ? `spire${s.n}` : 'spire', this.at);
  }

  private wave(color: number): void {
    this.shock = 0;
    this.shockCol = color;
  }

  // ---- every frame

  update(dt: number): void {
    const g = this.g;
    const m = this.m;
    if (!this.founded) return;
    this.sparkT -= dt;
    if (m.stage >= 40) this.mendWalls(dt);
    if (m.stage >= 25) this.goldenHour(dt);
    const p = g.player.pos;
    const d = this.open ? Math.hypot(p.x - (AT.x + PAD.x) / 2, p.z - (AT.z + PAD.z) / 2) : 99;
    // near it, the camera steps back to show all of it
    const want = d < 17 && !g.finale ? Math.min(1, (17 - d) / 9) : 0;
    this.nearK += (want * want * (3 - 2 * want) - this.nearK) * damp(2.2, dt);
    const top = this.tower.top;
    const wide = g.camera.aspect > 1;
    this.pull = this.nearK * Math.min(wide ? 12 : 9, 1 + top * (wide ? 0.75 : 0.55));
    this.lift = this.nearK * top * (wide ? 0.34 : 0.2);
    if (!this.open) return;
    this.flight = 0.5 + top * 0.022;
    this.tower.update(dt, g.time, this.frac(), g.camera);
    this.tower.render(g.items);
    if (this.shock >= 0) {
      this.shock += dt / 0.75;
      if (this.shock >= 1) this.shock = -1;
      else {
        const k = 1 - (1 - this.shock) * (1 - this.shock);
        for (let i = 0; i < 3; i++) g.combat.rings.ring(AT.x, AT.z, 2.2 + k * (7 - i * 1.6), i === 1 ? 0xffffff : this.shockCol);
      }
    }
    if (d < 26 && Math.random() < dt * 5) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.5 + Math.random() * 1.2;
      g.particles.burst(AT.x + Math.cos(a) * r, 0.4 + Math.random() * top * 0.7, AT.z + Math.sin(a) * r, { count: 1, color: spireSparks(m.stage + 1), speed: 0.3, up: 1.5, size: 0.1, life: 1.3, gravity: -0.7 });
    }
  }

  /** Seconds from the last item to the slam (for tests). */
  static readonly slamAt = SLAM_AT;

  private mendWalls(dt: number): void {
    const g = this.g;
    const max = g.walls.maxHp();
    for (const w of g.walls.list) {
      if (w.down || w.hp >= max) continue;
      w.hp = Math.min(max, w.hp + max * SPIRE.wallRegen * dt);
      g.save.walls[w.def.id] = w.hp;
    }
  }

  private goldenHour(dt: number): void {
    const g = this.g;
    const m = this.m;
    m.hour = Math.max(0, m.hour - dt);
    if (m.hour > 0 || g.siege.active || g.finale) return;
    const H = SPIRE.hour;
    const p = g.player.pos;
    const near = g.nodes.list.filter((n) => {
      if (n.state !== 'alive' || n.golden || n.ancient || !g.zoneOpen(n.zone)) return false;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      return d > H.min && d < H.range;
    });
    if (near.length < H.nodes) {
      m.hour = 5; // nothing grows here: look again in a moment
      return;
    }
    m.hour = H.secs;
    for (let i = 0; i < H.nodes; i++) {
      const [n] = near.splice((Math.random() * near.length) | 0, 1);
      n.golden = true;
      n.goldenAge = 0;
      n.dirty = true;
      g.particles.burst(n.x, 1.5, n.z, { count: 20, color: [0xffe14a, 0xffffff, 0xffc93c], speed: 4, up: 6, size: 0.14, life: 1 });
    }
    g.persist();
    g.toast(`✨ GOLDEN HOUR! ${H.nodes} golden finds around you`);
    g.sfx.jackpot();
    g.react(2, 'goldenHour');
  }

  /** "Build the Spire" while you walk past it with a load it wants. */
  hint(): { x: number; z: number; hint: string } | null {
    const g = this.g;
    if (!this.open || !inRect(ZONE_BY_ID.south.rect, g.player.pos.x, g.player.pos.z)) return null;
    let n = 0;
    for (const t of this.wants()) n += Math.min(this.missing(t), g.player.carrier.countOf(t));
    return n >= HINT_MIN ? { x: PAD.x, z: PAD.z, hint: '🗼 Build the Great Spire' } : null;
  }

  // ---- views

  private rows(): SpireRow[] {
    const c = this.g.player.carrier;
    return this.types.map((t) => ({ item: t, name: itemName(t), have: this.m.in[t] ?? 0, need: this.cost[t]!, carry: Math.min(c.countOf(t), this.missing(t)) }));
  }

  /** Pad label and fill. */
  relabel(): void {
    if (!this.open) return;
    const pad = this.g.padOf('spire');
    const lines: PadLine[] = this.types.map((t) => {
      const left = this.cost[t]! - (this.m.in[t] ?? 0);
      return { icon: t, text: fmt(left), done: left <= 0 };
    });
    pad.setLabel(`Great Spire ${this.m.stage + 1}`, lines);
    pad.progress = this.frac();
  }

  private nextText(): string {
    const st = this.m.stage;
    const bp = nextBlueprint(st);
    const chest = this.chestAt();
    if (bp && bp.at <= chest) return `${bp.icon} Stage ${bp.at}: ${bp.text}`;
    return `${CHESTS[SPIRE.chestTier].icon} Stage ${chest}: ${CHESTS[SPIRE.chestTier].name} chest`;
  }

  private chestAt(): number {
    return (Math.floor(this.m.stage / SPIRE.chestEvery) + 1) * SPIRE.chestEvery;
  }

  /** Same object back while nothing changed. */
  hud(): HudSpire | null {
    const p = this.g.player.pos;
    if (!this.open || Math.hypot(p.x - PAD.x, p.z - PAD.z) > CARD) return null;
    if (this.hold) return this.hold;
    if (this.g.finale) return null;
    const rows = this.rows();
    const n = this.m.stage + 1;
    let sig = `${n}`;
    for (const r of rows) sig += `|${r.have},${r.carry}`;
    if (sig !== this.hudSig) {
      this.hudSig = sig;
      this.hudRow = this.row(rows);
    }
    return this.hudRow;
  }

  private row(rows = this.rows()): HudSpire {
    const n = this.m.stage + 1;
    const r = recipeOf(n);
    return { n, name: r.name, icon: r.icon, color: hex(r.color), rows, next: this.nextText(), done: false };
  }

  view(): SpireView {
    const st = this.m.stage;
    const next = nextBlueprint(st);
    const rec = recipeOf(st + 1);
    return {
      stage: st,
      n: st + 1,
      name: rec.name,
      icon: rec.icon,
      rows: this.rows(),
      pct: Math.floor(this.frac() * 100),
      price: Math.round((this.price - 1) * 100),
      open: this.open,
      chestAt: this.chestAt(),
      chest: CHESTS[SPIRE.chestTier].name,
      built: lifetime(this.g.save, 'spireItems'),
      upcoming: RECIPES.slice(0, 4).map((_, i) => ({ n: st + 2 + i, icon: recipeOf(st + 2 + i).icon, name: recipeOf(st + 2 + i).name })),
      blueprints: BLUEPRINTS.map((b) => ({ ...b, done: st >= b.at, next: b === next })),
    };
  }

  /** What the running stage still needs, for the advisor. */
  needs(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const t of this.types) out[t] = this.missing(t);
    return out;
  }

  debugStage(n: number): void {
    this.m.stage = Math.floor(n);
    this.m.in = {};
    this.restage();
    this.refresh(false);
    this.tower.setStage(this.stage);
    this.g.relics.refresh();
    this.relabel();
  }
}
