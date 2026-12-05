// Goal card (order 500): the 20-goal tutorial chain, then generated goals. Shows a
// world arrow + target marker, a dashed road path for the first goals, the ghost
// thumb and the ghost U-turn arc (first 3 fields).
import * as THREE from 'three';
import { CROPS } from '../config/crops';
import { FIELD_ECON, TRACKS, comboStep } from '../config/economy';
import { GOAL_CHAIN, HINT_UTURN, PATH_GOALS, genReward, type GoalDef, type GoalKind } from '../config/goals';
import { PAL } from '../config/palette';
import type { GameCtx } from '../ctx';
import { MAT } from '../render/materials';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';
import { STAGE, type FieldId } from '../state';
import type { Field } from '../field/Field';
import type { GoalView } from '../ui/hudStore';
import { fmt, mmss } from '../util';
import { merge, paint, T } from '../vehicles/meshes/parts';
import { EDGES, FIELD_BY_ID, NODES, WORKSHOP } from '../world/layout';

interface GoalSlice {
  idx: number;
  /** Event-driven flag for the current goal (sell, grade, combo, sow crop...). */
  hit: number;
  hintsSeen: number;
  /** Generated goal parameters. */
  genK: number;
  genBase: number;
  /** Bit per field index: harvested to the end at least once since the chain started. */
  cut: number;
}

const MAX_DASH = 90;

export function goalsSystem(): System<GoalSlice> {
  let ctx: GameCtx;
  let st: GoalSlice;
  let def: GoalDef;
  let arrow: THREE.Mesh;
  let marker: THREE.Mesh;
  let dashes: THREE.InstancedMesh;
  let arc: THREE.Mesh;
  let pathT = 0;
  let pathN = 0;
  let doneT = -1;
  let hudT = 0;
  /** Units poured into the pit so far for the "sell" goal (its bar fills as the tank empties). */
  let poured = 0;
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const pathX = new Float32Array(32);
  const pathZ = new Float32Array(32);

  function generated(k: number): GoalDef {
    const lvl = ctx.unlocks.level;
    const kind = k % 3;
    if (kind === 0) {
      const crops = Object.values(CROPS).filter((c) => c.level <= lvl);
      const c = crops[k % crops.length];
      const n = Math.round(400 * Math.pow(1.35, Math.min(k, 30)) / 50) * 50;
      return { text: `Harvest ${fmt(n)} ${c.name.toLowerCase()}`, icon: c.icon, goal: { k: 'harvestUnits', n, crop: c.id }, reward: genReward(lvl), vehicle: 'combine' };
    }
    if (kind === 1) return { text: 'Get an S grade', icon: '⭐', goal: { k: 'grade', grade: 'S' }, reward: genReward(lvl) };
    return { text: 'Buy any upgrade', icon: '🔧', goal: { k: 'anyUpgrade' }, reward: genReward(lvl) };
  }

  function goalDef(): GoalDef {
    return st.idx < GOAL_CHAIN.length ? GOAL_CHAIN[st.idx] : generated(st.genK);
  }

  function upgradesTotal(): number {
    let n = 0;
    for (const t of TRACKS) n += ctx.shop.level(t.id);
    return n;
  }

  /** The field was already harvested since the chain began (goal 6 can land with Creek Strip as stubble). */
  function cutBefore(id: FieldId): boolean {
    const f = ctx.fields.byId[id];
    return !!f && f.owned && (((st.cut >> f.index) & 1) === 1 || (FIELD_ECON[f.index].startsRipe && (f.cycle > 0 || f.counts[STAGE.SOWN] === 0)));
  }

  function begin(): void {
    def = goalDef();
    st.hit = 0;
    poured = 0;
    const g = def.goal;
    if (g.k === 'harvestUnits') st.genBase = ctx.economy.s.harvested;
    if (g.k === 'anyUpgrade') st.genBase = upgradesTotal();
    pathT = 0;
  }

  /** 0..1 progress and the "a / b" label. */
  function progress(g: GoalKind): [number, string] {
    switch (g.k) {
      case 'harvestField': {
        const f = ctx.fields.byId[g.field];
        if (!f.owned) return [0, ''];
        if (st.hit || (g.field !== 'F1' && cutBefore(g.field))) return [1, ''];
        const ph = f.phase();
        // not sown: the way to a harvest is till + seed first, with real progress
        if (ph === 'till') return [f.progress('till') * 0.5, `Till ${Math.floor(f.progress('till') * 100)}%`];
        if (ph === 'seed') return [0.5 + f.progress('seed') * 0.5, `Seed ${Math.floor(f.progress('seed') * 100)}%`];
        if (ph === 'grow') return [0, `Ripe in ${mmss(f.ripeIn())}`];
        const p = f.progress('harvest');
        return [p, `${Math.floor(p * 100)}%`];
      }
      case 'sell': {
        if (st.hit) return [1, ''];
        // the bar fills with the grain poured against the whole load
        const tank = ctx.storage.tankOf('combine');
        const left = tank ? tank.units : 0;
        const p = poured > 0 ? Math.min(0.99, poured / (poured + left)) : 0;
        return [p, p > 0 ? `${Math.floor(p * 100)}%` : ''];
      }
      case 'buyField': {
        const f = ctx.fields.byId[g.field];
        const e = FIELD_ECON.find((x) => x.id === g.field)!;
        if (f.owned) return [1, ''];
        if (ctx.unlocks.level < e.level) return [Math.min(0.99, ctx.economy.money / e.price), `Opens at L${e.level}`];
        // enough saved: the bar stops at the price and says where to go
        if (ctx.economy.money >= e.price) return [0.99, 'Drive to the pad!'];
        return [Math.min(0.99, ctx.economy.money / e.price), `$${fmt(ctx.economy.money)} / $${fmt(e.price)}`];
      }
      case 'tillField':
      case 'seedField': {
        const f = ctx.fields.byId[g.field];
        const ph = f.phase();
        if (st.hit) return [1, ''];
        if (g.k === 'tillField') {
          if (ph === 'seed' || ph === 'grow' || ph === 'harvest') return [1, ''];
          const p = f.progress('till');
          return [p, `${Math.floor(p * 100)}%`];
        }
        if (ph === 'grow' || ph === 'harvest') return [1, ''];
        const p = ph === 'seed' ? f.progress('seed') : 0;
        return [p, `${Math.floor(p * 100)}%`];
      }
      case 'upgrade': {
        const l = ctx.shop.level(g.track);
        if (l >= g.level) return [1, ''];
        const t = TRACKS.find((x) => x.id === g.track)!;
        const cost = t.cost(l);
        return [Math.min(0.99, (l + Math.min(1, ctx.economy.money / cost)) / g.level), `Lv ${l} / ${g.level}`];
      }
      case 'grade':
      case 'sowCrop':
        return [st.hit ? 1 : 0, ''];
      case 'combo':
        return [st.hit || ctx.hud.draft.comboStep >= g.step ? 1 : Math.min(0.99, ctx.hud.draft.combo / [0, 25, 60, 120, 250][g.step]), ''];
      case 'harvestUnits': {
        const base = g.crop ? st.genBase : 0;
        const have = ctx.economy.s.harvested - base;
        return [Math.min(1, have / g.n), `${fmt(have)} / ${fmt(g.n)}`];
      }
      case 'earn':
        return [Math.min(1, ctx.economy.s.lifetime / g.n), `$${fmt(ctx.economy.s.lifetime)} / $${fmt(g.n)}`];
      case 'maxWidth': {
        const l = Math.max(ctx.shop.level('header'), ctx.shop.level('toolbar'));
        return [Math.min(1, l / 4), `Lv ${l} / 4`];
      }
      case 'anyUpgrade':
        return [upgradesTotal() > st.genBase ? 1 : 0, ''];
    }
  }

  function nearestField(pred: (id: FieldId) => boolean): { x: number; z: number } | null {
    const v = ctx.garage.active().kin;
    let best: { x: number; z: number } | null = null;
    let bd = 1e9;
    for (const f of ctx.fields.list) {
      if (!f.owned || !pred(f.id)) continue;
      const d = Math.hypot(f.cx - v.x, f.cz - v.z);
      if (d < bd) {
        bd = d;
        best = { x: f.cx, z: f.cz };
      }
    }
    return best;
  }

  /** Field the goal is about (the arrow hides once the vehicle is in it). */
  function targetField(g: GoalKind): Field | null {
    switch (g.k) {
      case 'harvestField':
      case 'tillField':
      case 'seedField':
        return ctx.fields.byId[g.field];
      case 'sowCrop':
      case 'harvestUnits': {
        const t = target(g);
        return t ? ctx.fields.at(t.x, t.z) : null;
      }
      default:
        return null;
    }
  }

  /** World target of the goal, or null. */
  function target(g: GoalKind): { x: number; z: number } | null {
    const tank = ctx.storage.tankOf('combine');
    const pit = ctx.world.pit;
    const full = tank && tank.units >= tank.cap - 0.01;
    switch (g.k) {
      case 'harvestField': {
        const f = ctx.fields.byId[g.field];
        if (full) return { x: pit.x, z: pit.z };
        return f.owned ? { x: f.cx, z: f.cz } : null;
      }
      case 'sell':
        return { x: pit.x, z: pit.z };
      case 'buyField': {
        const L = FIELD_BY_ID[g.field];
        return { x: L.pad.x, z: L.pad.z };
      }
      case 'tillField':
      case 'seedField': {
        const f = ctx.fields.byId[g.field];
        return { x: f.cx, z: f.cz };
      }
      case 'upgrade':
      case 'maxWidth': {
        const id = g.k === 'upgrade' ? g.track : 'header';
        const i = TRACKS.findIndex((t) => t.id === id);
        return { x: WORKSHOP.pads[i].x, z: WORKSHOP.pads[i].z };
      }
      case 'sowCrop':
        return nearestField((id) => ctx.fields.byId[id].phase() === 'seed') ?? nearestField((id) => ctx.fields.byId[id].phase() === 'till');
      case 'harvestUnits':
        if (full) return { x: pit.x, z: pit.z };
        return nearestField((id) => ctx.fields.byId[id].ripeCount > 0);
      default:
        return null;
    }
  }

  function complete(): void {
    const reward = def.reward;
    ctx.economy.earn(reward, 'goal');
    // the card itself celebrates (✅ + its reward pops) and coins fly from it to the counter
    ctx.sfx.combo(8);
    ctx.fx.coins.fromElement('[data-goal]', Math.min(12, 4 + Math.round(reward / 25)), ctx.clock.real);
    ctx.bus.emit('goalDone', { index: st.idx, reward, text: def.text });
    if (st.idx >= GOAL_CHAIN.length) st.genK++;
    st.idx++;
    begin();
    ctx.saveNow();
  }

  function buildMeshes(): void {
    const ag = merge([T(paint(new THREE.ConeGeometry(0.55, 1.1, 4), PAL.arrow, 0), 0, 0, 0.55, Math.PI / 2, Math.PI / 4, 0), T(paint(new THREE.BoxGeometry(0.4, 0.18, 0.9), PAL.arrow, 0), 0, 0, -0.35)]);
    arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.95 }));
    arrow.renderOrder = 5;
    ctx.scene.add(arrow);
    const mg = merge([T(paint(new THREE.ConeGeometry(0.6, 1.2, 4), PAL.arrow, 0.1), 0, 0, 0, Math.PI, Math.PI / 4, 0)]);
    marker = new THREE.Mesh(mg, MAT.std);
    marker.castShadow = true;
    ctx.scene.add(marker);
    dashes = new THREE.InstancedMesh(paint(new THREE.BoxGeometry(0.32, 0.04, 0.9), PAL.dash, 0), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }), MAX_DASH);
    dashes.count = 0;
    dashes.frustumCulled = false;
    ctx.scene.add(dashes);
    // ghost U-turn arc: a half ring with an arrow head
    const arcGeo = new THREE.RingGeometry(0.85, 1.15, 24, 1, 0, Math.PI * 0.92);
    // arrow head at the landing end (local -x), pointing along the path (+z there)
    const head = new THREE.ConeGeometry(0.32, 0.6, 3);
    head.rotateX(Math.PI / 2);
    head.scale(1, 0.15, 1);
    head.translate(-1.0, 0, 0.05);
    const flat = merge([paint(arcGeo.rotateX(-Math.PI / 2), 0xffffff, 0), paint(head, 0xffffff, 0)]);
    arc = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    arc.matrixAutoUpdate = false;
    arc.visible = false;
    ctx.scene.add(arc);
  }

  function nearestNode(x: number, z: number): number {
    let b = 0;
    let bd = 1e9;
    for (let i = 0; i < NODES.length; i++) {
      const d = (NODES[i][0] - x) ** 2 + (NODES[i][1] - z) ** 2;
      if (d < bd) {
        bd = d;
        b = i;
      }
    }
    return b;
  }

  /** Dijkstra over the tiny road graph; fills pathX/Z. Returns the point count. */
  function roadPath(fx: number, fz: number, tx: number, tz: number): number {
    const a = nearestNode(fx, fz);
    const b = nearestNode(tx, tz);
    const n = NODES.length;
    const dist = new Float32Array(n).fill(1e9);
    const prev = new Int16Array(n).fill(-1);
    const done = new Uint8Array(n);
    dist[a] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] >= 1e9 || u === b) break;
      done[u] = 1;
      for (const [p, q] of EDGES) {
        const v = p === u ? q : q === u ? p : -1;
        if (v < 0) continue;
        const d = dist[u] + Math.hypot(NODES[u][0] - NODES[v][0], NODES[u][1] - NODES[v][1]);
        if (d < dist[v]) {
          dist[v] = d;
          prev[v] = u;
        }
      }
    }
    let k = 0;
    pathX[k] = fx;
    pathZ[k++] = fz;
    const chain: number[] = [];
    for (let v = b; v >= 0 && chain.length < 28; v = prev[v]) {
      chain.push(v);
      if (v === a) break;
    }
    // skip the first node when the vehicle is already past it toward the next
    for (let i = chain.length - 1; i >= 0; i--) {
      pathX[k] = NODES[chain[i]][0];
      pathZ[k++] = NODES[chain[i]][1];
    }
    pathX[k] = tx;
    pathZ[k++] = tz;
    return k;
  }

  function layDashes(count: number, t: number): void {
    let i = 0;
    let carry = (t * 1.6) % 1.6;
    for (let s = 0; s < count - 1 && i < MAX_DASH; s++) {
      const ax = pathX[s], az = pathZ[s], bx = pathX[s + 1], bz = pathZ[s + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const h = Math.atan2(bx - ax, bz - az);
      for (let d = carry; d < len && i < MAX_DASH; d += 1.6) {
        const k = d / len;
        _m.compose(_p.set(ax + (bx - ax) * k, 0.08, az + (bz - az) * k), _q.setFromEuler(_e.set(0, h, 0)), _s);
        dashes.setMatrixAt(i++, _m);
      }
      carry = 0;
    }
    dashes.count = i;
    dashes.instanceMatrix.needsUpdate = true;
  }

  /** Ghost U-turn arc (first fields): drawn exactly where the assist will turn. */
  function showArc(): boolean {
    arc.visible = false;
    if (ctx.fields.tutorialArcs <= 0) return false;
    const v = ctx.garage.active();
    const p = v.plan;
    if (!p.ok || v.uturn > 0 || p.toEdge > 8 || p.toEdge < -3) return false;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const rx = Math.cos(p.heading) * p.side;
    const rz = -Math.sin(p.heading) * p.side;
    // ring geometry runs local +x -> -z -> -x (arrow at -x): map it onto start -> apex -> landing
    _bx.set(-rx, 0, -rz);
    _bz.set(-fx, 0, -fz);
    arc.matrix.makeBasis(_bx, _up, _bz);
    arc.matrix.scale(_p.set(p.radius, 1, p.radius));
    arc.matrix.setPosition(p.cx, 0.12, p.cz);
    arc.matrixWorldNeedsUpdate = true;
    arc.visible = true;
    (arc.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.25 * Math.sin(ctx.clock.time * 6);
    return true;
  }
  const _bx = new THREE.Vector3();
  const _bz = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  /** The ghost thumb drags the way the goal lies (screen space; camera yaw is fixed at 45°). */
  function thumbToward(): void {
    const d = ctx.hud.draft;
    const tg = target(def.goal);
    const k = ctx.garage.active().kin;
    if (!tg) {
      d.thumbDx = 0;
      d.thumbDy = -1;
      return;
    }
    const dx = tg.x - k.x;
    const dz = tg.z - k.z;
    // screen right = (cos, -sin) of the yaw, screen down = (sin, cos)
    const sx = (dx - dz) * Math.SQRT1_2;
    const sy = (dx + dz) * Math.SQRT1_2;
    const l = Math.hypot(sx, sy) || 1;
    d.thumbDx = sx / l;
    d.thumbDy = sy / l;
  }

  function view(p: number, count: string): GoalView {
    let text = def.text;
    let icon = def.icon;
    let vehicle = def.vehicle ?? null;
    const g = def.goal;
    if (g.k === 'harvestField' && p < 1) {
      // an unsown field says what really comes first
      const f = ctx.fields.byId[g.field];
      const ph = f.owned ? f.phase() : 'harvest';
      const name = FIELD_ECON[f.index].name;
      if (ph === 'till' || ph === 'seed') {
        text = `Till & seed ${name}`;
        icon = ph === 'till' ? 'svg:tractor' : '🌱';
        vehicle = 'tractor';
      } else if (ph === 'grow') {
        text = `Let ${name} ripen`;
        icon = f.cropDef.icon;
        vehicle = null;
      }
    }
    return { index: st.idx, text, icon, progress: p, count, reward: def.reward, vehicle };
  }

  /** The chain goal is a field buy the player can't make soon (L gate, or < half the price saved). */
  function farOff(): boolean {
    const g = def.goal;
    if (g.k !== 'buyField' || ctx.fields.byId[g.field]?.owned) return false;
    const e = FIELD_ECON.find((x) => x.id === g.field);
    return !!e && (ctx.unlocks.level < e.level || ctx.economy.money * 2 < e.price);
  }

  return {
    id: 'goals',
    order: 510,
    slice: {
      def: () => ({ idx: 0, hit: 0, hintsSeen: 0, genK: 0, genBase: 0, cut: 0 }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        return { idx: clampNum(o.idx, 0, 10000, true, 0), hit: clampNum(o.hit, 0, 1, true, 0), hintsSeen: clampNum(o.hintsSeen, 0, 1e6, true, 0), genK: clampNum(o.genK, 0, 1e6, true, 0), genBase: clampNum(o.genBase, 0, 1e15, false, 0), cut: clampNum(o.cut, 0, 0xffff, true, 0) };
      },
    },
    init(c, s) {
      ctx = c;
      st = s;
      const hit = st.hit;
      const base = st.genBase;
      begin();
      st.hit = hit;
      if (base) st.genBase = base;
      buildMeshes();
      ctx.bus.on('sold', (e) => {
        // the tutorial's sale is the player's own (not a farmhand, the silo or the depot)
        if (def.goal.k !== 'sell' || e.src) return;
        poured += e.units;
        if (e.done) st.hit = 1;
      });
      ctx.bus.on('fieldDone', (e) => {
        const g = def.goal;
        if (e.op === 'harvest') st.cut |= 1 << ctx.fields.byId[e.field].index;
        if (g.k === 'grade' && (e.grade === 'S' || (g.grade === 'A' && e.grade === 'A'))) st.hit = 1;
        if (g.k === 'harvestField' && e.op === 'harvest' && e.field === g.field) st.hit = 1;
        if (g.k === 'tillField' && e.op === 'cultivate' && e.field === g.field) st.hit = 1;
        if (g.k === 'seedField' && e.op === 'sow' && e.field === g.field) st.hit = 1;
        if (ctx.fields.tutorialArcs > 0 && e.op !== 'harvest') ctx.fields.tutorialArcs--;
      });
      ctx.bus.on('comboStep', (e) => {
        const g = def.goal;
        if (g.k === 'combo' && e.step >= g.step) st.hit = 1;
      });
      ctx.bus.on('cellsChanged', (e) => {
        const g = def.goal;
        if (g.k === 'sowCrop' && e.op === 'sow' && ctx.fields.byId[e.field].crop === g.crop) st.hit = 1;
      });
      void comboStep;
    },
    update(dt) {
      const [p, count] = st.idx < GOAL_CHAIN.length ? progress(def.goal) : [0, ''];
      // past the chain, or a field buy that is still far off (level-locked, or under half
      // its price saved): the Order Board / generated goals drive the card meanwhile
      if (ctx.goals.provider && (st.idx >= GOAL_CHAIN.length || (p < 1 && doneT < 0 && farOff()))) {
        ctx.goals.current = ctx.goals.provider();
        return;
      }
      if (p >= 1 && doneT < 0) doneT = 0.6;
      if (doneT >= 0) {
        doneT -= dt;
        if (doneT < 0) complete();
      }
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        ctx.goals.current = view(Math.min(1, p), count);
        ctx.hud.draft.goal = ctx.goals.current;
        const thumb = !ctx.input.touched && ctx.clock.real > 1.2 && st.idx < 2;
        ctx.hud.draft.thumb = thumb;
        if (thumb) thumbToward();
        ctx.hud.touch();
      }
    },
    late(dt) {
      const v = ctx.garage.active();
      const k = v.kin;
      const tg = !ctx.goals.provider || (st.idx < GOAL_CHAIN.length && !farOff()) ? target(def.goal) : null;
      const t = ctx.clock.time;
      // the goal wants another machine: the dock chip pulses instead
      const want = ctx.goals.current ? ctx.goals.current.vehicle : def.vehicle ?? null;
      const wrongVehicle = want && want !== v.id;
      ctx.goals.target.has = !!tg;
      if (tg) {
        ctx.goals.target.x = tg.x;
        ctx.goals.target.z = tg.z;
      }
      // inside the target field the arrow and dashes would only cross the crop
      const tf = tg ? targetField(def.goal) : null;
      const arrived = !!tf && tf.contains(k.x, k.z, 4);
      if (tg && !wrongVehicle && !arrived) {
        const d = Math.hypot(tg.x - k.x, tg.z - k.z);
        marker.visible = true;
        marker.position.set(tg.x, 3.2 + Math.sin(t * 4) * 0.35, tg.z);
        marker.rotation.y = t * 2;
        arrow.visible = d > 9;
        if (arrow.visible) {
          const h = Math.atan2(tg.x - k.x, tg.z - k.z);
          const r = 4.2;
          arrow.position.set(k.x + Math.sin(h) * r, 0.6 + Math.sin(t * 6) * 0.1, k.z + Math.cos(h) * r);
          arrow.rotation.set(0, h, 0);
        }
        const showPath = st.idx < PATH_GOALS && d > 12;
        if (showPath) {
          pathT -= dt;
          if (pathT <= 0) {
            pathT = 0.4;
            pathN = roadPath(k.x, k.z, tg.x, tg.z);
          }
          layDashes(pathN, t);
        } else dashes.count = 0;
      } else {
        marker.visible = false;
        arrow.visible = false;
        dashes.count = 0;
      }
      // one-time: teach the flick while the ghost arc shows
      const arcOn = showArc();
      if (v.uturn > 0 && !(st.hintsSeen & HINT_UTURN)) st.hintsSeen |= HINT_UTURN;
      const hint = arcOn && !(st.hintsSeen & HINT_UTURN) ? 'uturn' : '';
      if (hint !== ctx.hud.draft.hint) {
        ctx.hud.draft.hint = hint;
        ctx.hud.touch();
      }
    },
    save: () => st,
  };
}
