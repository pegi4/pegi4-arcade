// Pay pads (order 400, back-stack pattern): let go of the stick on a pad (and be
// below PAD.parkSpeed) and money drains into it over ~1.2 s, coins fly from the
// counter, the pad punches on completion. Flying past at full speed never buys.
import * as THREE from 'three';
import { PAD } from '../config/economy';
import { ASSIST } from '../config/vehicles';
import { PAL } from '../config/palette';
import type { GameCtx, PadHandle } from '../ctx';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { damp, fmt } from '../util';
import { closestOnSpan } from '../vehicles/kinematics';
import { merge, paint, T } from '../vehicles/meshes/parts';

/** Pads within this range (m) of the driven machine may show a full card. */
const CARD_RANGE = 22;
/** A machine this close to a pad it is not parked on covers its label: fade it. */
const FADE_R = 5.5;
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

export function padsSystem(): System {
  let ctx: GameCtx;
  let discs: THREE.InstancedMesh;
  let ring: THREE.Mesh;
  let ringMat: THREE.MeshBasicMaterial;
  let active: PadHandle | null = null;
  let paid = 0;
  /** "Need $" shows once per visit, and never right after buying on that pad. */
  let denied = false;
  let quiet: PadHandle | null = null;
  /** Short breather between chained buys on the same pad. */
  let coolT = 0;
  let coinT = 0;
  let hudT = 0;
  /** Seconds the vehicle has been parked (slow) on the current pad. */
  let settle = 0;
  const pos = { x: 0, z: 0 };

  function build(): void {
    const n = 32;
    const geo = merge([
      T(paint(new THREE.CylinderGeometry(1, 1.06, 0.12, 24), PAL.pad, 0), 0, 0.06, 0),
      T(paint(new THREE.TorusGeometry(0.92, 0.07, 4, 24), PAL.padRing, 0), 0, 0.13, 0, Math.PI / 2, 0, 0),
    ]);
    discs = new THREE.InstancedMesh(geo, MAT.std, n);
    discs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    discs.receiveShadow = true;
    discs.frustumCulled = false;
    ctx.scene.add(discs);
    ringMat = new THREE.MeshBasicMaterial({ color: PAL.gold, transparent: true, opacity: 0.9, depthWrite: false });
    ring = new THREE.Mesh(new THREE.RingGeometry(1.08, 1.32, 40, 1, Math.PI / 2, Math.PI * 2), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    ctx.scene.add(ring);
  }

  function updatePads(dt: number): void {
    const v = ctx.garage.active();
    const vp = v.kin;
    const span = ASSIST.padSpan[v.id];
    // the closest pad in reach wins (a buyable one over a locked/maxed one); the pad
    // being paid keeps it unless another is clearly closer
    let near: PadHandle | null = null;
    let best = Infinity;
    let activeD = Infinity;
    for (const p of ctx.pads.list) {
      p.near = false;
      if (!p.visible()) continue;
      // any part of the body over the pad counts (not one hidden reference point)
      closestOnSpan(vp, span, p.x, p.z, pos);
      const r = (p.radius ?? PAD.radius) + 0.6;
      const d2 = (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2) + (p.price() === null || p.locked() ? 3 : 0);
      if (p === active) activeD = d;
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (active && activeD < Infinity && near !== active && activeD - best < 1) near = active;
    if (near) near.near = true;
    if (active && active !== near) {
      // left early: the drained money comes back
      if (paid > 0) ctx.economy.s.money += paid;
      paid = 0;
      active.progress = 0;
      ctx.bus.emit('padLeave', { pad: active.id });
      active = null;
    }
    if (quiet && quiet !== near) quiet = null;
    if (near && near !== active) {
      active = near;
      paid = 0;
      settle = 0;
      denied = quiet === near;
      ctx.bus.emit('padEnter', { pad: near.id });
    }
    ctx.pads.held = paid;
    coolT -= dt;
    if (!active || coolT > 0) return;
    const price = active.price();
    if (price === null || active.locked()) return;
    if (ctx.economy.money + paid < price) {
      if (!denied && vp.speed < PAD.parkSpeed * 1.5) {
        denied = true;
        ctx.sfx.deny();
        ctx.fx.overlay.text(active.x, 2, active.z, `Need $${fmt(price - ctx.economy.money - paid)}`, 'bad');
      }
      return;
    }
    // parked on the pad (stick let go, so squeezing past one along a fence never buys)
    // and not rolling fast: money moves (a blink of settle filters one-frame grazes)
    settle = vp.speed < PAD.parkSpeed && ctx.input.released >= PAD.releaseSecs ? settle + dt : 0;
    if (settle < PAD.settleSecs) return;
    const step = Math.min(price - paid, (price / PAD.drainSecs) * dt);
    paid += ctx.economy.spendUpTo(step);
    active.progress = price > 0 ? paid / price : 1;
    coinT -= dt;
    if (coinT <= 0) {
      coinT = 0.09;
      ctx.fx.coins.toWorld(_p.set(active.x, 0.3, active.z), ctx.camera, 1, ctx.clock.real);
      ctx.sfx.pop();
    }
    ctx.pads.held = paid;
    if (paid >= price - 1e-6) {
      const p = active;
      paid = 0;
      ctx.pads.held = 0;
      quiet = p;
      coolT = 0.9;
      p.progress = 0;
      p.punch = 1;
      ctx.fx.particles.emit('sparkle', p.x, 0.5, p.z, 14);
      ctx.fx.juice.haptic(40);
      ctx.fx.waves.spawn(p.x, p.z, 6, 0.7, 0xffd23f, 1.2);
      p.onBuy();
      active = null;
    }
  }

  function render(dt: number): void {
    let i = 0;
    for (const p of ctx.pads.list) {
      if (!p.visible() || i >= discs.instanceMatrix.count) continue;
      p.punch = Math.max(0, p.punch - dt * 2.5);
      const locked = !!p.locked();
      const price = p.price();
      const pulse = p.near ? 1.06 + Math.sin(ctx.clock.time * 8) * 0.03 : 1;
      const s = ((p.radius ?? PAD.radius) / 1.06) * pulse * (1 + p.punch * 0.35 * Math.sin(p.punch * 12));
      _m.compose(_p.set(p.x, 0.02, p.z), _q.identity(), _s.set(s, 1 + p.punch, s));
      discs.setMatrixAt(i, _m);
      _c.setHex(locked ? PAL.padLocked : price === null ? 0xd8f0c8 : ctx.economy.money >= price ? 0xffffff : 0xffd8c8);
      discs.setColorAt(i, _c);
      // parked on it: the label rides above the machine instead of under it
      ctx.fx.anchors.set('pad:' + p.id, p.x, p.near ? 5.2 : 1.4, p.z);
      i++;
    }
    discs.count = i;
    discs.instanceMatrix.needsUpdate = true;
    if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
    if (active && active.progress > 0) {
      ring.visible = true;
      ring.position.set(active.x, 0.16, active.z);
      const r = (active.radius ?? PAD.radius) / 1.06;
      ring.scale.setScalar(r);
      ring.geometry.setDrawRange(0, 6 * Math.max(1, Math.round(active.progress * 40)));
      ringMat.opacity += (0.95 - ringMat.opacity) * damp(10, dt);
    } else ring.visible = false;
  }

  /** Squared distances of the visible pads to the driven machine (the 2 nearest get cards). */
  const padD: number[] = [];

  function publish(): void {
    const views = ctx.hud.draft.pads;
    views.length = 0;
    const k = ctx.garage.active().kin;
    padD.length = 0;
    for (const p of ctx.pads.list) if (p.visible()) padD.push((p.x - k.x) ** 2 + (p.z - k.z) ** 2);
    padD.sort((a, b) => a - b);
    // a card for the two nearest pads (within reach); every other pad shrinks to icon + price
    const cardMax = Math.min(padD.length > 1 ? padD[1] : padD[0] ?? 0, CARD_RANGE * CARD_RANGE);
    for (const p of ctx.pads.list) {
      if (!p.visible()) continue;
      const d2 = (p.x - k.x) ** 2 + (p.z - k.z) ** 2;
      const price = p.price();
      const lock = p.locked();
      views.push({
        id: p.id,
        icon: p.icon,
        title: p.title(),
        price: lock ? `🔒 ${lock}` : price === null ? 'MAX' : `$${fmt(price)}`,
        state: lock ? 'locked' : price === null ? 'max' : ctx.economy.money >= price ? 'ok' : 'poor',
        progress: p.progress,
        near: p.near,
        size: p.near || p.progress > 0 || d2 <= cardMax + 1e-6 ? 'card' : 'mini',
        // the machine is right on the label but not paying here: see-through
        fade: !p.near && d2 < FADE_R * FADE_R,
      });
    }
    ctx.hud.touch();
  }

  return {
    id: 'pads',
    order: 410,
    init(c) {
      ctx = c;
      build();
    },
    update(dt) {
      updatePads(dt);
    },
    late(dt) {
      render(dt);
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish();
      }
    },
  };
}
