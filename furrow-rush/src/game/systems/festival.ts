// Harvest Festival (order 530): the prestige. From L15, with Big Sky owned, host a
// festival on the fairground (plot `spare1`): the farm starts over (fields, machines,
// money, levels) but every crop sells for +50% per festival held, for good. Kept:
// settings, trophies (meta), the Almanac, hints already seen and the festival count.
// The pad shows (locked) from L12 so the goal is visible early.
import * as THREE from 'three';
import { FESTIVAL, festivalCost, festivalMult } from '../config/challenges';
import { PAL } from '../config/palette';
import type { GameCtx } from '../ctx';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';
import { challengeStore } from '../ui/challengeStore';
import { fmt } from '../util';
import { cyl, merge, paint, pbox, T } from '../vehicles/meshes/parts';

interface FestivalSlice {
  /** Festivals held. */
  level: number;
  /** 1 on the first load of a new farm (welcome banner). */
  fresh: number;
  /** Paid into the pad while the card was open: a reload before choosing gives it back. */
  refund: number;
}

const UNLOCK_ID = 'festival';
const STRIPES = [0xe8453c, 0xfff3d6];
const FLAGS = [0xe8453c, 0xffc93c, 0x4aa3df, 0x58b84a, 0xb366d9];

/** Striped big top, centred on (x, z), with a pennant and bunting to two poles. */
function fairground(x: number, z: number): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  const R = 3.6;
  const H = 2.2;
  // wall: alternating panels
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const w = 2 * R * Math.sin(Math.PI / n) + 0.05;
    g.push(pbox(w, H, 0.12, STRIPES[i % 2], x + Math.sin(a) * R, H / 2, z + Math.cos(a) * R, a, 0.02));
  }
  // roof: striped cone in 12 slices
  for (let i = 0; i < n; i++) {
    const c = new THREE.ConeGeometry(R + 0.5, 2.4, n, 1, true, (i / n) * Math.PI * 2, (Math.PI * 2) / n);
    g.push(T(paint(c, STRIPES[i % 2], 0.04, i + 3), x, H + 1.2, z));
  }
  g.push(cyl(0.08, 0.08, 1.6, 5, PAL.woodDark, x, H + 2.4 + 0.6, z));
  g.push(pbox(0.9, 0.5, 0.05, PAL.gold, x + 0.48, H + 3.6, z));
  // door awning facing the yard (-z)
  g.push(pbox(1.8, 1.7, 0.16, PAL.charcoal, x, 0.85, z - R - 0.02));
  g.push(pbox(2.4, 0.12, 1.1, STRIPES[0], x, 2.05, z - R - 0.5, 0, 0.02));
  // bunting poles and flags
  const poles: Array<[number, number]> = [
    [x - 5.2, z - 4.6],
    [x + 5.2, z - 4.6],
  ];
  for (const [px, pz] of poles) {
    g.push(cyl(0.09, 0.11, 3.6, 6, PAL.wood, px, 1.8, pz));
    g.push(cyl(0.16, 0.16, 0.2, 6, PAL.gold, px, 3.65, pz));
  }
  for (const [px, pz] of poles) {
    const tx = x;
    const tz = z - R - 0.1;
    const k = 7;
    for (let i = 1; i < k; i++) {
      const t = i / k;
      const fx = px + (tx - px) * t;
      const fz = pz + (tz - pz) * t;
      const fy = 3.5 + (H + 1.3 - 3.5) * t - Math.sin(t * Math.PI) * 0.45;
      const tri = new THREE.ConeGeometry(0.22, 0.42, 3);
      tri.rotateX(Math.PI);
      g.push(T(paint(tri, FLAGS[(i + (px < x ? 0 : 2)) % FLAGS.length], 0.05, i), fx, fy - 0.2, fz, 0, Math.atan2(tx - px, tz - pz), 0, [1, 1, 0.25]));
    }
  }
  // hay bales and a pumpkin pile by the door
  for (const s of [-1, 1]) {
    g.push(pbox(1.1, 0.6, 0.7, PAL.straw, x + s * 2.0, 0.3, z - R - 1.0, 0.15 * s, 0.08));
    g.push(T(paint(new THREE.SphereGeometry(0.32, 7, 5), 0xf08a24, 0.06, 7), x + s * 2.0, 0.85, z - R - 1.0, 0, 0, 0, [1, 0.8, 1]));
  }
  return merge(g);
}

export function festivalSystem(): System<FestivalSlice> {
  let ctx: GameCtx;
  let st: FestivalSlice;
  let welcomeT = -1;
  let open = false;

  const bigSky = () => !!ctx.fields.byId.F8?.owned;

  function publish(): void {
    challengeStore.draft.festival = open ? { held: st.level, next: st.level + 1, cost: st.refund } : null;
    challengeStore.publish();
  }

  function hold(): void {
    if (!open) return;
    open = false;
    st.refund = 0;
    publish();
    const next = st.level + 1;
    ctx.sfx.jackpot();
    ctx.restart((cur) => {
      const pick = (id: string, keys: string[]): Record<string, unknown> => {
        const o = isObj(cur[id]) ? cur[id] : {};
        const out: Record<string, unknown> = {};
        for (const k of keys) if (k in o) out[k] = o[k];
        return out;
      };
      const keep: Record<string, unknown> = {};
      for (const id of ['settings', 'meta', 'almanac']) if (cur[id] !== undefined) keep[id] = cur[id];
      keep.festival = { level: next, fresh: 1, refund: 0 };
      keep.sky = pick('sky', ['seen']);
      keep.crows = pick('crows', ['seen']);
      keep.goals = pick('goals', ['hintsSeen']);
      keep.fields = { owned: ['F1'], tutorialArcs: 0 };
      keep.economy = { money: FESTIVAL.startMoney * next, lifetime: 0, harvested: 0, sold: {} };
      return keep;
    });
  }

  function cancel(): void {
    if (!open) return;
    open = false;
    // the money comes back (not earned: lifetime stays)
    ctx.economy.s.money = Math.min(1e15, ctx.economy.s.money + st.refund);
    st.refund = 0;
    ctx.sfx.pop();
    publish();
  }

  return {
    id: 'festival',
    order: 530,
    slice: {
      def: () => ({ level: 0, fresh: 0, refund: 0 }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        return { level: clampNum(o.level, 0, 1000, true, 0), fresh: clampNum(o.fresh, 0, 1, true, 0), refund: clampNum(o.refund, 0, 1e15, false, 0) };
      },
    },
    init(c, s) {
      ctx = c;
      st = s;
      challengeStore.actions.hold = hold;
      challengeStore.actions.cancel = cancel;
      ctx.economy.addPriceMod(() => festivalMult(st.level));
      ctx.unlocks.add({ level: FESTIVAL.level, id: UNLOCK_ID, label: 'Harvest Festival 🎪 (own Big Sky)' });
      const plot = ctx.world.plot('spare1');
      const m = new THREE.Mesh(fairground(plot.x, plot.z), MAT.occl);
      m.castShadow = true;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.visible = false;
      ctx.scene.add(m);
      let built = false;
      const show = () => st.level > 0 || ctx.unlocks.level >= FESTIVAL.showAt;
      const build = () => {
        if (built || !show()) return;
        built = true;
        m.visible = true;
        ctx.world.colliders.addCircle(plot.x, plot.z, 3.8);
      };
      build();
      ctx.bus.on('levelUp', () => build());
      const pad = plot.pads[0];
      ctx.pads.add({
        id: 'festival',
        x: pad.x,
        z: pad.z,
        icon: '🎪',
        title: () => `Harvest Festival ${st.level + 1}: all crops +${Math.round(FESTIVAL.bonus * 100 * (st.level + 1))}%`,
        price: () => festivalCost(st.level),
        locked: () => (ctx.unlocks.level < FESTIVAL.level ? `L${FESTIVAL.level}` : !bigSky() ? 'own Big Sky' : null),
        visible: show,
        onBuy: () => {
          st.refund = festivalCost(st.level);
          open = true;
          ctx.sfx.pop();
          publish();
        },
      });
      if (st.fresh) welcomeT = 1.6;
      if (st.refund > 0) {
        ctx.economy.s.money = Math.min(1e15, ctx.economy.s.money + st.refund);
        st.refund = 0;
      }
    },
    update(dt) {
      if (welcomeT > 0) {
        welcomeT -= dt;
        if (welcomeT <= 0) {
          st.fresh = 0;
          const pct = Math.round(FESTIVAL.bonus * 100 * st.level);
          ctx.hud.banner(`HARVEST FESTIVAL ${st.level}!`, `A new farm: every crop sells +${pct}% for good`, 'level', '', [
            `🎪 Festivals held: ${st.level}`,
            `💰 Seed money $${fmt(FESTIVAL.startMoney * st.level)}`,
            '🏆 Trophies and the Almanac carry over',
          ]);
          ctx.fx.juice.haptic([30, 40, 60]);
          ctx.sfx.jackpot();
        }
      }
    },
    save: () => st,
  };
}
