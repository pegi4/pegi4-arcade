// Crows (order 610, unlocked at L2): a flock of 2 to 6 lands on freshly sown cells.
// Driving through scatters them (feathers, a caw, +$2 each, startled neighbours
// take off too); a flock still pecking at its deadline eats a patch of seed
// (EATEN cells yield half: about −5% of the field per crow) and flies off fat.
import { CROWS } from '../config/sky';
import type { GameCtx } from '../ctx';
import { CrowFx, MAX_CROWS } from '../fx/crows';
import { SkySfx } from '../audio/skySfx';
import type { Field } from '../field/Field';
import type { System } from '../registry';
import { STAGE } from '../state';
import { FIELD_ECON } from '../config/economy';
import { skyHud, type MarkView } from '../ui/skyHud';
import { crowsDefault, eatPatch, flockSize, freshCells, patchSize, pickFreshCell, sanitizeCrows, SEEN, type CrowsSlice } from './skyModel';

const NONE = 0;
const FLY_IN = 1;
const GROUND = 2;
const SCARED = 3;
const LEAVE = 4;

/** Feathers: dark confetti flakes, a few white. */
const FEATHER_DARK = 0x2c2838;
const FEATHER_LIGHT = 0xeeeef4;

interface Flock {
  active: boolean;
  field: Field | null;
  x: number;
  z: number;
  /** Seconds of pecking left (counts once the first crow lands). */
  t: number;
  total: number;
  /** Crows still on the field (flying in or pecking). */
  left: number;
  scared: number;
  ate: number;
  cells: number;
  landed: boolean;
  mark: MarkView;
}

export function crowsSystem(): System<CrowsSlice> {
  let ctx: GameCtx;
  let st: CrowsSlice;
  const featEvt = { kind: 'crows', n: 1 };
  let fx: CrowFx;
  let snd: SkySfx;
  const state = new Uint8Array(MAX_CROWS);
  const x = new Float32Array(MAX_CROWS);
  const y = new Float32Array(MAX_CROWS);
  const z = new Float32Array(MAX_CROWS);
  const vx = new Float32Array(MAX_CROWS);
  const vy = new Float32Array(MAX_CROWS);
  const vz = new Float32Array(MAX_CROWS);
  const yaw = new Float32Array(MAX_CROWS);
  const t = new Float32Array(MAX_CROWS);
  /** Fly-in path: start and landing point. */
  const sx = new Float32Array(MAX_CROWS);
  const sz = new Float32Array(MAX_CROWS);
  const tx = new Float32Array(MAX_CROWS);
  const tz = new Float32Array(MAX_CROWS);
  const dur = new Float32Array(MAX_CROWS);
  /** Ground: hop timer, hop progress, peck phase; startle delay (>0 counts down to a scare). */
  const hopT = new Float32Array(MAX_CROWS);
  const hopP = new Float32Array(MAX_CROWS);
  const peck = new Float32Array(MAX_CROWS);
  const startle = new Float32Array(MAX_CROWS).fill(-1);
  const flap = new Float32Array(MAX_CROWS);
  const flock: Flock = { active: false, field: null, x: 0, z: 0, t: 0, total: 0, left: 0, scared: 0, ate: 0, cells: 0, landed: false, mark: { id: 'crows:0', icon: '🐦', text: '', sub: '', kind: 'crows', frac: 1, urgent: false } };
  let cool = 25;
  let checkT = CROWS.checkEvery;
  let pending = -1;
  let pendingField: Field | null = null;
  let scareStep = 0;
  let markSeq = 0;
  let hudT = 0;
  const rnd = Math.random;

  const unlocked = () => ctx.unlocks.level >= CROWS.level;

  function startFlock(f: Field): boolean {
    if (flock.active) return false;
    const c = pickFreshCell(f, rnd);
    if (c < 0) return false;
    const n = flockSize(rnd, ctx.unlocks.level);
    flock.active = true;
    flock.field = f;
    flock.x = f.x0 + (c % f.w) + 0.5;
    flock.z = f.z0 + Math.floor(c / f.w) + 0.5;
    const v = ctx.garage.active().kin;
    const far = Math.hypot(v.x - flock.x, v.z - flock.z);
    flock.t = CROWS.eatSecs[0] + rnd() * (CROWS.eatSecs[1] - CROWS.eatSecs[0]) + Math.min(CROWS.farBonus, far / 5);
    flock.total = n;
    flock.left = n;
    flock.scared = 0;
    flock.ate = 0;
    flock.cells = 0;
    flock.landed = false;
    flock.mark.id = 'crows:' + ++markSeq;
    scareStep = 0;
    // all from one direction, staggered, landing in a loose cluster
    const dir = rnd() * Math.PI * 2;
    let k = 0;
    for (let i = 0; i < MAX_CROWS && k < n; i++) {
      if (state[i] !== NONE) continue;
      k++;
      let lx = flock.x;
      let lz = flock.z;
      for (let tries = 0; tries < 12; tries++) {
        const ax = flock.x + (rnd() * 2 - 1) * CROWS.spread;
        const az = flock.z + (rnd() * 2 - 1) * CROWS.spread;
        const ci = f.cellAt(ax, az);
        if (ci >= 0 && f.stage[ci] === STAGE.SOWN) {
          lx = ax;
          lz = az;
          break;
        }
      }
      tx[i] = lx;
      tz[i] = lz;
      const d = 34 + rnd() * 8;
      sx[i] = lx + Math.sin(dir + (rnd() - 0.5) * 0.5) * d;
      sz[i] = lz + Math.cos(dir + (rnd() - 0.5) * 0.5) * d;
      state[i] = FLY_IN;
      t[i] = -k * 0.25 - rnd() * 0.3;
      dur[i] = 2.4 + rnd() * 0.6;
      x[i] = sx[i];
      z[i] = sz[i];
      y[i] = 12;
      startle[i] = -1;
      flap[i] = rnd() * 6;
    }
    st.flocks++;
    snd.caw(1, 3);
    if (!(st.seen & SEEN.crows)) {
      st.seen |= SEEN.crows;
      skyHud.alert('🐦', 'CROWS!', 'They are after your seed. Drive through them to scare them off: +$2 each!', 'crows', true);
    } else skyHud.alert('🐦', `${n} CROWS!`, `Landing on ${fieldName(f)}: scare them before they eat`, 'crows');
    return true;
  }

  const fieldName = (f: Field) => FIELD_ECON[f.index]?.name ?? f.id;

  function scare(i: number, fromX: number, fromZ: number): void {
    if (state[i] !== GROUND && state[i] !== FLY_IN) return;
    const wasLanded = state[i] === GROUND;
    state[i] = SCARED;
    t[i] = 0;
    startle[i] = -1;
    let dx = x[i] - fromX;
    let dz = z[i] - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    vx[i] = dx * 7 + (rnd() - 0.5) * 2;
    vz[i] = dz * 7 + (rnd() - 0.5) * 2;
    vy[i] = 6 + rnd() * 2;
    yaw[i] = Math.atan2(vx[i], vz[i]);
    flock.left--;
    flock.scared++;
    st.scared++;
    ctx.economy.earn(CROWS.cash, 'crows');
    featEvt.n = 1;
    ctx.bus.emit('feat', featEvt);
    const o = ctx.fx.overlay;
    o.text(x[i], 1.6, z[i], `+$${CROWS.cash}`, 'cash');
    const p = ctx.fx.particles;
    p.emit('confetti', x[i], 0.6, z[i], 6, vx[i] * 0.2, vz[i] * 0.2, FEATHER_DARK, 0.28);
    p.emit('confetti', x[i], 0.6, z[i], 2, 0, 0, FEATHER_LIGHT, 0.25);
    if (wasLanded) p.emit('dust', x[i], 0.2, z[i], 1);
    snd.scatter(scareStep++);
    if (scareStep === 1) snd.caw(1.1, 2);
    ctx.fx.juice.haptic(12);
    // neighbours on the ground startle a beat later
    for (let j = 0; j < MAX_CROWS; j++) {
      if (j === i || state[j] !== GROUND || startle[j] >= 0) continue;
      if ((x[j] - x[i]) ** 2 + (z[j] - z[i]) ** 2 < CROWS.cascade * CROWS.cascade) startle[j] = 0.12 + rnd() * 0.15;
    }
    if (flock.left <= 0) endFlock();
  }

  function eat(i: number): void {
    const f = flock.field;
    state[i] = LEAVE;
    t[i] = 0;
    vx[i] = (rnd() - 0.5) * 4;
    vz[i] = (rnd() - 0.5) * 4;
    vy[i] = 3.5;
    yaw[i] = Math.atan2(vx[i], vz[i]);
    flock.left--;
    flock.ate++;
    if (!f) return;
    const n = eatPatch(f, x[i], z[i], patchSize(f));
    flock.cells += n;
    st.eaten += n;
    if (n > 0) ctx.fx.overlay.text(x[i], 1.8, z[i], '−5% 🌱', 'bad', flock.ate * 0.15);
    ctx.fx.particles.emit('seed', x[i], 0.3, z[i], 3);
  }

  function endFlock(): void {
    if (!flock.active) return;
    flock.active = false;
    cool = CROWS.cooldown[0] + rnd() * (CROWS.cooldown[1] - CROWS.cooldown[0]);
    const f = flock.field;
    if (flock.ate === 0 && flock.scared === flock.total) {
      // a clean sweep: every crow chased off before it ate
      const bonus = CROWS.sweepBonus * flock.total;
      ctx.economy.earn(bonus, 'crows');
      ctx.fx.overlay.text(flock.x, 2.8, flock.z, `SCARED OFF! +$${bonus}`, 'perfect', 0.2);
      ctx.sfx.combo(4);
      ctx.fx.particles.emit('sparkle', flock.x, 1, flock.z, 12);
    } else if (flock.ate > 0 && f) {
      snd.munch();
      skyHud.alert('🐦', 'CROWS ATE SEED', `${fieldName(f)}: −${flock.ate * 5}% yield on that crop`, 'damage');
    }
  }

  /** Crew-run fields are not the player's to defend: crows never pick them. */
  const crewRun = (f: Field) => ctx.fields.claimed.has(f.id);

  function trySpawnOn(f: Field | null): void {
    if (!f || !f.owned || crewRun(f) || flock.active || cool > 0) return;
    if (freshCells(f) < CROWS.minFresh) return;
    startFlock(f);
  }

  function updateBird(i: number, dt: number): void {
    const s = state[i];
    if (s === NONE) return;
    t[i] += dt;
    if (s === FLY_IN) {
      if (t[i] < 0) {
        x[i] = sx[i];
        z[i] = sz[i];
        y[i] = 14;
        return;
      }
      const k = Math.min(1, t[i] / dur[i]);
      const e = 1 - (1 - k) * (1 - k);
      x[i] = sx[i] + (tx[i] - sx[i]) * e;
      z[i] = sz[i] + (tz[i] - sz[i]) * e;
      y[i] = 12 * (1 - e) * (1 - e) + Math.sin(k * Math.PI) * 1.2;
      yaw[i] = Math.atan2(tx[i] - sx[i], tz[i] - sz[i]);
      flap[i] += dt * (k > 0.8 ? 10 : 16);
      if (k >= 1) {
        state[i] = GROUND;
        y[i] = 0;
        hopT[i] = 0.4 + rnd() * 0.8;
        hopP[i] = -1;
        peck[i] = rnd() * 6;
        if (!flock.landed) {
          flock.landed = true;
          snd.caw(0.95, 2);
        }
        ctx.fx.particles.emit('dust', x[i], 0.15, z[i], 1);
      }
      return;
    }
    if (s === GROUND) {
      if (startle[i] >= 0) {
        startle[i] -= dt;
        if (startle[i] < 0) scare(i, x[i] - Math.sin(yaw[i]), z[i] - Math.cos(yaw[i]));
        return;
      }
      peck[i] += dt;
      if (hopP[i] >= 0) {
        // short hop toward the hop target
        hopP[i] += dt / 0.28;
        const k = Math.min(1, hopP[i]);
        x[i] += (tx[i] - x[i]) * Math.min(1, dt * 9);
        z[i] += (tz[i] - z[i]) * Math.min(1, dt * 9);
        y[i] = Math.sin(k * Math.PI) * 0.35;
        if (k >= 1) {
          hopP[i] = -1;
          y[i] = 0;
        }
      } else {
        hopT[i] -= dt;
        if (hopT[i] <= 0) {
          hopT[i] = 0.6 + rnd() * 1.4;
          const f = flock.field;
          const a = rnd() * Math.PI * 2;
          const hx = x[i] + Math.sin(a) * (0.6 + rnd() * 0.8);
          const hz = z[i] + Math.cos(a) * (0.6 + rnd() * 0.8);
          if (f && f.cellAt(hx, hz) >= 0) {
            tx[i] = hx;
            tz[i] = hz;
            yaw[i] = a;
            hopP[i] = 0;
          }
        }
      }
      return;
    }
    // scared / leaving: fly up and away, then vanish
    vy[i] = Math.max(1.5, vy[i] - dt * 4);
    x[i] += vx[i] * dt;
    y[i] += vy[i] * dt;
    z[i] += vz[i] * dt;
    flap[i] += dt * 20;
    if (t[i] > 3.2 || y[i] > 18) state[i] = NONE;
  }

  return {
    id: 'crows',
    order: 610,
    slice: { def: crowsDefault, sanitize: sanitizeCrows },
    init(c, s) {
      ctx = c;
      st = s;
      fx = new CrowFx(ctx.scene);
      snd = new SkySfx(ctx.sfx);
      ctx.unlocks.add({ level: CROWS.level, id: 'sky:crows', label: 'Crows 🐦 chase them off your seed' });
      // (no toast at the unlock: the first flock explains itself when it lands on real seed)
      ctx.bus.on('fieldDone', (e) => {
        if (e.op !== 'sow' || !unlocked()) return;
        // the first flock comes for sure; later ones most of the time
        const first = !(st.seen & SEEN.crows);
        if (flock.active || pending >= 0 || (!first && (cool > 0 || rnd() > CROWS.chanceAfterSeed))) return;
        pending = 2 + rnd() * 2.5;
        pendingField = ctx.fields.byId[e.field];
      });
      (window as unknown as { __crows?: unknown }).__crows = {
        spawn: (id?: string) => {
          const f = id ? ctx.fields.byId[id as Field['id']] : ctx.fields.list.find((q) => q.owned && freshCells(q) > 0);
          cool = 0;
          return f ? startFlock(f) : false;
        },
        state: () => ({ active: flock.active, left: flock.left, t: flock.t, scared: flock.scared, ate: flock.ate, crows: Array.from(state).filter((q) => q !== NONE).length, pos: Array.from(state).flatMap((q, i) => (q === GROUND || q === FLY_IN ? [[x[i], z[i]]] : [])) }),
      };
    },
    update(dt) {
      if (cool > 0) cool -= dt;
      if (pending >= 0) {
        pending -= dt;
        if (pending < 0) {
          const f = pendingField;
          pendingField = null;
          pending = -1;
          if (f && f.owned && !crewRun(f) && !flock.active && freshCells(f) >= CROWS.minFresh) startFlock(f);
        }
      }
      if (unlocked() && !flock.active) {
        checkT -= dt;
        if (checkT <= 0) {
          checkT = CROWS.checkEvery;
          if (cool <= 0 && rnd() < CROWS.chancePeriodic) {
            // the field with the most fresh seed
            let best: Field | null = null;
            let bestN = CROWS.minFresh - 1;
            for (let k = 0; k < ctx.fields.list.length; k++) {
              const f = ctx.fields.list[k];
              if (crewRun(f)) continue;
              const n = freshCells(f);
              if (n > bestN) {
                bestN = n;
                best = f;
              }
            }
            trySpawnOn(best);
          }
        }
      }
      // vehicles scare crows they drive close to
      if (flock.active) {
        const vs = ctx.garage.vehicles;
        const r2 = CROWS.scare * CROWS.scare;
        for (let i = 0; i < MAX_CROWS; i++) {
          if (state[i] !== GROUND && !(state[i] === FLY_IN && y[i] < 2.5 && t[i] > 0)) continue;
          for (let k = 0; k < vs.length; k++) {
            const kin = vs[k].kin;
            // a rolling machine scares them; a parked one is just furniture to a crow
            if (kin.speed > 0.4 && (kin.x - x[i]) ** 2 + (kin.z - z[i]) ** 2 < r2) {
              scare(i, kin.x, kin.z);
              break;
            }
          }
        }
        if (flock.landed && flock.active) {
          flock.t -= dt;
          if (flock.t <= 0) {
            for (let i = 0; i < MAX_CROWS; i++) if (state[i] === GROUND) eat(i);
            for (let i = 0; i < MAX_CROWS; i++) if (state[i] === FLY_IN) state[i] = LEAVE;
            flock.left = 0;
            endFlock();
          }
        }
        // a flock whose seed got ploughed under or harvested gives up
        const f = flock.field;
        // ...or whose field a farmhand took over (never a loss the player could not stop)
        if (flock.active && f && (!f.owned || f.counts[STAGE.SOWN] === 0 || (crewRun(f) && flock.ate === 0))) {
          for (let i = 0; i < MAX_CROWS; i++) if (state[i] === GROUND || state[i] === FLY_IN) state[i] = LEAVE;
          flock.left = 0;
          flock.active = false;
          cool = CROWS.cooldown[0];
        }
      }
      for (let i = 0; i < MAX_CROWS; i++) updateBird(i, dt);
    },
    late(dt) {
      // pose: pecking dips the body; flying birds flap and tilt into the climb
      const time = ctx.clock.time;
      fx.begin();
      for (let i = 0; i < MAX_CROWS; i++) {
        const s = state[i];
        if (s === NONE || (s === FLY_IN && t[i] < 0)) {
          fx.hide(i);
          continue;
        }
        if (s === GROUND) {
          const pk = Math.max(0, Math.sin(peck[i] * 7)) ** 6;
          const fl = startle[i] >= 0 ? 0.9 : hopP[i] >= 0 ? 0.6 : 0.1 + 0.05 * Math.sin(time * 3 + i);
          fx.pose(i, x[i], y[i], z[i], yaw[i], pk * 0.7, fl, 1);
        } else {
          const fl = 0.25 + Math.sin(flap[i]) * 0.85;
          const pitch = s === FLY_IN ? 0.15 : -0.35;
          fx.pose(i, x[i], y[i], z[i], yaw[i], pitch, fl, 1);
        }
      }
      fx.end();
      // marker over the flock: count + countdown
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        const list = skyHud.draft.crows;
        list.length = 0;
        if (flock.active) {
          let cx = 0;
          let cz = 0;
          let n = 0;
          for (let i = 0; i < MAX_CROWS; i++) {
            if (state[i] !== GROUND && state[i] !== FLY_IN) continue;
            cx += state[i] === GROUND ? x[i] : tx[i];
            cz += state[i] === GROUND ? z[i] : tz[i];
            n++;
          }
          if (n > 0) {
            flock.x = cx / n;
            flock.z = cz / n;
          }
          const m = flock.mark;
          const left = Math.max(0, flock.t);
          m.text = `×${flock.left}`;
          m.sub = flock.landed ? `${Math.ceil(left)}s` : '';
          m.frac = flock.landed ? Math.min(1, left / CROWS.eatSecs[1]) : 1;
          m.urgent = flock.landed && left < 8;
          list.push(m);
          ctx.fx.anchors.set(m.id, flock.x, 2.2, flock.z);
        }
      }
    },
    save: () => st,
  };
}
