// Field challenges (order 515, from L6): something to chase on every pass.
//  * Par times: every till, seed or harvest pass of a field (from its first cells) is
//    timed while the machine is in the field (unloading trips do not count). Beat par:
//    a cash prize and a stamp; beat your record: NEW RECORD. Records are kept per
//    field and op.
//  * S-grade bounty: one field at a time carries a bounty for an S grade on any pass.
//  (Storm-beat bonuses live in the sky system: each storm beaten in a row pays more.)
// Crew-run fields never carry a challenge.
import { CROPS } from '../config/crops';
import { CHALLENGE, parSecs } from '../config/challenges';
import { FIELD_ECON } from '../config/economy';
import type { GameCtx } from '../ctx';
import type { Field } from '../field/Field';
import type { System } from '../registry';
import { clampNum, isObj } from '../save/sanitize';
import type { FieldId, FieldPhase, OpId } from '../state';
import { challengeStore, type ParChip } from '../ui/challengeStore';
import { fmt, mmss } from '../util';
import { acrossLen, alongLen } from './crewModel';

interface ChallengeSlice {
  /** Best seconds per "F3:harvest". */
  best: Record<string, number>;
  bounty: FieldId | '';
  bountyPay: number;
  /** Seconds until the next bounty is posted. */
  cool: number;
  pars: number;
  records: number;
  bounties: number;
}

const OP_IDX: Record<string, number> = { cultivate: 0, sow: 1, harvest: 2 };
const OP_LIST: OpId[] = ['cultivate', 'sow', 'harvest'];
const PHASE_OF: Record<string, FieldPhase> = { cultivate: 'till', sow: 'seed', harvest: 'harvest' };
const OP_OF: Record<string, OpId | null> = { till: 'cultivate', seed: 'sow', harvest: 'harvest', grow: null };
const OP_NAME: Record<string, string> = { cultivate: 'TILL', sow: 'SEED', harvest: 'HARVEST' };
const IDS = new Set<string>(FIELD_ECON.map((e) => e.id));

export function challengesSystem(): System<ChallengeSlice> {
  let ctx: GameCtx;
  let st: ChallengeSlice;
  /** Per field: op index of the running pass (-1: none), its timer, the value it harvested. */
  const runOp = new Int8Array(8).fill(-1);
  const runT = new Float32Array(8);
  const runVal = new Float32Array(8);
  let hudT = 0;
  const chip: ParChip = { state: 'invite', icon: '🏁', time: '', par: '', frac: 0, prize: '', record: '', bounty: '' };

  const on = () => ctx.unlocks.level >= CHALLENGE.level;
  const name = (f: Field) => FIELD_ECON[f.index]?.name ?? f.id;
  const crewRun = (f: Field) => ctx.fields.claimed.has(f.id);

  function par(f: Field, op: OpId): number {
    return parSecs(op, alongLen(f), acrossLen(f), ctx.shop.level('header'), ctx.shop.level('toolbar'), ctx.shop.level('engine'));
  }

  /** $ a full crop of the field is worth now (the crop on it, else the last one). */
  function cropValue(f: Field): number {
    const c = CROPS[f.crop ?? f.lastCrop] ?? CROPS.wheat;
    return f.cells * c.yield * ctx.economy.steadyPrice(c.id);
  }

  function prize(f: Field, op: OpId, i: number): number {
    const share = CHALLENGE.parShare[op] ?? 0.05;
    return Math.round(share * (op === 'harvest' ? Math.max(runVal[i], cropValue(f) * 0.5) : cropValue(f)));
  }

  function finishRun(f: Field, op: OpId): void {
    const i = f.index;
    const t = runT[i];
    runOp[i] = -1;
    const p = par(f, op);
    const key = `${f.id}:${op}`;
    const best = st.best[key];
    const record = best === undefined || t < best;
    if (record) st.best[key] = Math.round(t * 10) / 10;
    if (t <= p) {
      const cash = prize(f, op, i);
      st.pars++;
      ctx.economy.earn(cash, 'challenge');
      ctx.hud.stamp(record && best !== undefined ? `NEW RECORD ${mmss(t)}!` : `PAR BEATEN ${mmss(t)}!`, 'perfect');
      ctx.fx.overlay.text(f.cx, 4, f.cz, `🏁 ${mmss(t)} / ${mmss(p)}  +$${fmt(cash)}`, 'tier4', 0.6);
      ctx.fx.particles.emit('confetti', f.cx, 3, f.cz, 30);
      ctx.sfx.combo(6);
      ctx.fx.juice.haptic([20, 30, 40]);
      if (record && best !== undefined) st.records++;
    } else {
      ctx.hud.toast('🏁', `${name(f)} ${OP_NAME[op].toLowerCase()} in ${mmss(t)} (par ${mmss(p)}${best !== undefined ? ` · best ${mmss(Math.min(best, t))}` : ''})`);
    }
  }

  function postBounty(): void {
    const list: Field[] = [];
    for (const f of ctx.fields.list) if (f.owned && !crewRun(f) && f.cells >= CHALLENGE.minCells && f.id !== st.bounty) list.push(f);
    if (!list.length) {
      st.cool = 20;
      return;
    }
    const f = list[Math.floor(Math.random() * list.length)];
    st.bounty = f.id;
    st.bountyPay = Math.round((CHALLENGE.bountyShare * cropValue(f)) / 10) * 10;
    ctx.hud.toast('⭐', `S-grade bounty on ${name(f)}: +$${fmt(st.bountyPay)} for an S on any pass`);
  }

  function publish(): void {
    const d = challengeStore.draft;
    d.chip = null;
    d.bounty = null;
    if (!on()) {
      challengeStore.publish();
      return;
    }
    if (st.bounty) {
      const bf = ctx.fields.byId[st.bounty];
      if (bf) {
        d.bounty = { field: bf.id, text: `⭐ S = +$${fmt(st.bountyPay)}` };
        ctx.fx.anchors.set('chal:bounty', bf.cx, 3.6, bf.cz);
      }
    }
    const v = ctx.garage.active();
    const f = v.fieldId ? ctx.fields.byId[v.fieldId] : null;
    if (f && f.owned && !crewRun(f) && f.cells >= CHALLENGE.minCells) {
      const i = f.index;
      const ph = f.phase();
      const op = runOp[i] >= 0 ? OP_LIST[runOp[i]] : OP_OF[ph];
      if (op && v.ops.includes(op)) {
        const p = par(f, op);
        const best = st.best[`${f.id}:${op}`];
        chip.record = best !== undefined ? `best ${mmss(best)}` : '';
        chip.bounty = st.bounty === f.id ? `⭐ S +$${fmt(st.bountyPay)}` : '';
        chip.par = mmss(p);
        if (runOp[i] >= 0) {
          chip.state = runT[i] <= p ? 'run' : 'over';
          chip.time = mmss(runT[i]);
          chip.frac = Math.min(1, runT[i] / p);
          chip.prize = chip.state === 'run' ? `+$${fmt(prize(f, op, i))}` : 'par missed';
          d.chip = chip;
        } else if (f.progress(PHASE_OF[op]) < CHALLENGE.startBelow) {
          chip.state = 'invite';
          chip.time = '';
          chip.frac = 0;
          chip.prize = `+$${fmt(prize(f, op, i))}`;
          d.chip = chip;
        }
        if (d.chip) chip.icon = op === 'harvest' ? f.cropDef.icon : op === 'sow' ? '🌱' : '🚜';
      }
    }
    challengeStore.publish();
  }

  return {
    id: 'challenges',
    order: 515,
    slice: {
      def: () => ({ best: {}, bounty: '', bountyPay: 0, cool: 60, pars: 0, records: 0, bounties: 0 }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        const best: Record<string, number> = {};
        if (isObj(o.best))
          for (const [k, v] of Object.entries(o.best)) {
            const [id, op] = k.split(':');
            if (IDS.has(id) && op in OP_IDX) best[k] = clampNum(v, 0.1, 1e6, false, 1e6);
          }
        const bounty = typeof o.bounty === 'string' && IDS.has(o.bounty) ? (o.bounty as FieldId) : '';
        return {
          best,
          bounty,
          bountyPay: bounty ? clampNum(o.bountyPay, 0, 1e12, false, 0) : 0,
          cool: clampNum(o.cool, 0, 600, false, 60),
          pars: clampNum(o.pars, 0, 1e9, true, 0),
          records: clampNum(o.records, 0, 1e9, true, 0),
          bounties: clampNum(o.bounties, 0, 1e9, true, 0),
        };
      },
    },
    init(c, s) {
      ctx = c;
      st = s;
      challengeStore.reset();
      ctx.unlocks.add({ level: CHALLENGE.level, id: 'chal:par', label: 'Par times 🏁 + S-grade bounties ⭐' });
      ctx.bus.on('levelUp', (e) => {
        if (e.level === CHALLENGE.level) ctx.hud.toast('🏁', 'Every field now has a par time: beat it for a cash prize!');
      });
      ctx.bus.on('cellsChanged', (e) => {
        if (!on() || e.finish) return;
        const f = ctx.fields.byId[e.field];
        if (!f || crewRun(f) || f.cells < CHALLENGE.minCells) return;
        const k = OP_IDX[e.op];
        if (k === undefined) return;
        const i = f.index;
        if (runOp[i] !== k) {
          // a fresh pass starts the clock (a half-done field never does)
          if (f.progress(PHASE_OF[e.op]) > CHALLENGE.startBelow) {
            runOp[i] = -1;
            return;
          }
          runOp[i] = k;
          runT[i] = 0;
          runVal[i] = 0;
        }
        if (e.op === 'harvest' && e.units > 0) runVal[i] += e.units * ctx.economy.price(f.crop ?? f.lastCrop) * ctx.economy.comboMult;
      });
      ctx.bus.on('fieldDone', (e) => {
        const f = ctx.fields.byId[e.field];
        if (!f) return;
        if (on() && runOp[f.index] === OP_IDX[e.op]) finishRun(f, e.op);
        if (on() && e.grade === 'S' && st.bounty === e.field && !crewRun(f)) {
          const pay = st.bountyPay;
          st.bounty = '';
          st.bountyPay = 0;
          st.cool = CHALLENGE.bountyGap;
          st.bounties++;
          ctx.economy.earn(pay, 'challenge');
          ctx.hud.stamp(`S BOUNTY +$${fmt(pay)}!`, 'perfect');
          ctx.fx.overlay.text(f.cx, 4.6, f.cz, `⭐ +$${fmt(pay)}`, 'tier4', 0.9);
          ctx.fx.particles.emit('sparkle', f.cx, 3, f.cz, 30);
          ctx.sfx.jackpot();
        }
      });
    },
    update(dt) {
      if (!on()) return;
      const v = ctx.garage.active();
      const tank = ctx.storage.tankOf(v.id);
      const full = !!tank && tank.units >= tank.cap - 0.01;
      for (let i = 0; i < runOp.length; i++) {
        if (runOp[i] < 0) continue;
        const f = ctx.fields.list[i];
        if (!f || !f.owned || crewRun(f)) {
          runOp[i] = -1;
          continue;
        }
        // the clock runs while the right machine is in the field (not while it unloads)
        const op = OP_LIST[runOp[i]];
        if (v.fieldId === f.id && v.ops.includes(op) && !(op === 'harvest' && full)) runT[i] += dt;
      }
      // the bounty: one at a time, never on a crew field
      if (st.bounty) {
        const bf = ctx.fields.byId[st.bounty];
        if (!bf || !bf.owned || crewRun(bf)) {
          st.bounty = '';
          st.cool = 10;
        }
      } else {
        st.cool -= dt;
        if (st.cool <= 0) {
          st.cool = CHALLENGE.bountyGap;
          postBounty();
        }
      }
    },
    late(dt) {
      hudT += dt;
      if (hudT >= 0.1) {
        hudT = 0;
        publish();
      }
    },
    save: () => st,
  };
}
