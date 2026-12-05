// Meta (order 520, DESIGN §16 meta): achievements from bus events, daily tasks with
// a streak chest, and the paint shop (swatches bought with trophy stars). Owns the
// trophy button + sheet through its own HUD store (meta/store.ts).
import { CROPS } from '../config/crops';
import { TRACKS } from '../config/economy';
import {
  ACHIEVEMENTS, ALMANAC, DAILY, FACTORY, HINT, PAINT_TARGETS, POPUP_SECS, SWATCHES, SWATCH_BY_ID,
  chestCoins, chestStars, dailyText, localDay, secsToNextDay, type CropLite, type DailyKind,
} from '../config/meta';
import type { GameCtx } from '../ctx';
import { addStat, bumpDaily, claimDaily, dailyDone, defMeta, liveStreak, maxStat, nextUnlock, rollDaily, sanitizeMeta, stat, type MetaSlice } from '../meta/model';
import { Painter } from '../meta/repaint';
import { MetaSfx } from '../meta/sfx';
import { metaHud, type MetaTab, type Popup, type TrophyView } from '../meta/store';
import type { System } from '../registry';
import type { CropId } from '../state';
import { moment } from '../ui/moment';

const DAILY_ID = 'meta:daily';
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function metaSystem(): System<MetaSlice> {
  let ctx: GameCtx;
  let st: MetaSlice;
  let sfx: MetaSfx;
  const painters = new Map<string, Painter>();
  const queue: Popup[] = [];
  let popT = 0;
  let checkT = 0;
  let dayT = 0;
  let paintT = 0;
  let pubT = 0;
  let introT = 0;
  let closeT = -1;
  let viewDirty = true;
  /** Money of the load being sold right now. */
  /** Running sale per seller: [pit and trucks, silo, depot]. */
  const loadMoney = [0, 0, 0];
  /** Trophies looked at in the sheet this time (marked seen on leaving the tab). */
  let lookedAt = false;
  let dailyWas = false;
  /** Intro bubbles already shown this session. */
  let introsShown = 0;
  /** Sheet views refresh while open (progress, reset timer). */
  let openT = 0;
  let lastSig = '';
  /** Best combo step of the running combo (daily combo tasks count a combo once). */
  let runStep = 0;
  /** An older save's first check is quiet (the Almanac grants its stars on frame one). */
  let quiet = false;

  const cropsLite = (): CropLite[] => Object.values(CROPS).map((c) => ({ id: c.id, name: c.name, icon: c.icon, level: c.level }));
  const dailyOpen = () => ctx.unlocks.has(DAILY_ID);
  const cheapest = () => {
    let c = Infinity;
    for (const s of SWATCHES) if (!st.paint.owned.includes(s.id)) c = Math.min(c, s.cost);
    return c;
  };

  // ---- achievements --------------------------------------------------------------

  function gauges(): void {
    const s = st.stats;
    s.lifetime = ctx.economy.s.lifetime;
    s.level = ctx.unlocks.level;
    let owned = 0;
    for (const f of ctx.fields.list) if (f.owned) owned++;
    s.fieldsOwned = owned;
    let ups = 0;
    let maxed = 0;
    for (const t of TRACKS) {
      const l = ctx.shop.level(t.id);
      ups += l;
      if (l >= t.max) maxed++;
    }
    s.upgrades = ups;
    s.maxed = maxed;
    maxStat(st, 'bestCombo', ctx.hud.draft.combo);
    s.cropsSown = st.sown.length;
  }

  function unlock(i: number, quiet: boolean): void {
    const a = ACHIEVEMENTS[i];
    st.got.push(a.id);
    st.stars += a.stars;
    if (quiet) return;
    queue.push({ id: metaHud.nextId(), kind: 'trophy', icon: a.icon, title: 'TROPHY UNLOCKED', name: a.name, desc: a.desc, stars: a.stars });
    viewDirty = true;
    ctx.saveNow();
  }

  function check(): void {
    gauges();
    if (quiet) {
      // first check after an older save loaded: what it had already earned comes quietly
      quiet = false;
      let n = 0;
      for (let i = nextUnlock(st); i >= 0 && n < 64; i = nextUnlock(st), n++) unlock(i, true);
      if (n > 0) {
        st.hints |= HINT.retro;
        ctx.hud.toast('🏆', `${n} trophies earned on this farm already: tap 🏆`);
      }
      viewDirty = true;
      return;
    }
    const i = nextUnlock(st);
    if (i >= 0) unlock(i, false);
    // not during the first steps of the tutorial (the bubble sits in the thumb's drive zone)
    if (ctx.unlocks.level >= 3 && st.stars >= cheapest() && !(st.hints & HINT.paint) && !metaHud.draft.intro && !metaHud.draft.popup) intro('You can afford a paint job! 🎨', HINT.paint, false);
  }

  // ---- popups + intro bubbles ------------------------------------------------------

  function showPopup(p: Popup): void {
    metaHud.draft.popup = p;
    popT = p.kind === 'task' ? 2.0 : POPUP_SECS;
    const v = ctx.garage.active().kin;
    if (p.kind === 'trophy' || p.kind === 'chest') {
      sfx.trophy();
      ctx.fx.particles.emit('confetti', v.x, 2.6, v.z, 40);
      ctx.fx.particles.emit('sparkle', v.x, 2.2, v.z, 14);
      ctx.fx.juice.shake(0.12);
      ctx.fx.juice.haptic([20, 30, 40]);
      if (p.kind === 'trophy') {
        metaHud.draft.starHits++;
        for (let i = 0; i < p.stars; i++) setTimeout(() => sfx.star(i), 380 + i * 140);
      }
      if (p.kind === 'trophy' && !metaHud.draft.visible) metaHud.draft.visible = true;
      if (p.kind === 'trophy' && !(st.hints & HINT.button)) intro('Trophies and ★ stars live here: tap!', HINT.button, true);
    } else if (p.kind === 'task') {
      sfx.task();
      ctx.fx.particles.emit('sparkle', v.x, 2.4, v.z, 10);
    }
    metaHud.touch();
  }

  function pumpPopups(dt: number): void {
    if (popT > 0) {
      popT -= dt;
      if (popT <= 0) {
        metaHud.draft.popup = null;
        popT = -0.35;
        metaHud.touch();
      }
      return;
    }
    if (popT < 0) {
      popT = Math.min(0, popT + dt);
      return;
    }
    // never over an open sheet: they wait; a trophy or chest card also waits its turn
    // for the centre of the screen (banners and weather alerts go first)
    if (!queue.length || metaHud.draft.open) return;
    const big = queue[0].kind === 'trophy' || queue[0].kind === 'chest';
    if (big && (!moment.free() || moment.driving || ctx.hud.tipShowing())) return;
    // a fresh farm's first field is all about learning to drive: the cards (and the
    // trophy-button tip that comes with the first one) wait until it is done
    if (big && !(st.stats.fieldsWorked ?? 0) && ctx.unlocks.level < 2) return;
    const p = queue.shift()!;
    showPopup(p);
    if (big) moment.claim(popT);
  }

  /** One-time bubble beside the button; `bit` marks it seen once shown (or when its tab opens). */
  function intro(text: string, bit: number, markNow: boolean): void {
    if (introsShown & bit) return;
    introsShown |= bit;
    metaHud.draft.intro = text;
    introT = 7;
    if (markNow) st.hints |= bit;
    metaHud.touch();
  }

  // ---- daily ------------------------------------------------------------------------

  function dailyTick(): void {
    const open = dailyOpen();
    if (!open) return;
    if (!dailyWas) {
      dailyWas = true;
      if (!(st.hints & HINT.daily)) intro('New: 3 daily tasks → a chest! 📅', HINT.daily, false);
    }
    const today = localDay(Date.now());
    const r = rollDaily(st.daily, today, ctx.unlocks.level, cropsLite());
    if (!r) return;
    if (r.unclaimed) {
      // the last day's finished chest was never opened: it is paid, not lost
      const res = claimDaily(st.daily, r.oldDay, r.oldLevel);
      st.daily.claimed = false;
      pay(res.coins, res.stars, res.streak);
      ctx.hud.toast('🎁', `Unopened daily chest: +$${res.coins.toLocaleString('en-US')} and ${res.stars} ★`);
    }
    viewDirty = true;
    ctx.saveNow();
  }

  function pay(coins: number, stars: number, streak: number): void {
    addStat(st, 'chests', 1);
    maxStat(st, 'bestStreak', streak);
    st.stars += stars;
    ctx.economy.earn(coins, 'daily');
    metaHud.draft.starHits++;
  }

  function progress(k: DailyKind, n: number, crop = '', step = 0, from = 0): void {
    if (!dailyOpen() || !st.daily.day) return;
    const done = bumpDaily(st.daily, k, n, crop, step, from);
    if (!done) return;
    viewDirty = true;
    let have = 0;
    for (const t of st.daily.tasks) if (t.have >= t.n) have++;
    const all = have >= 3;
    queue.push({
      id: metaHud.nextId(),
      kind: all ? 'chest' : 'task',
      icon: all ? '🎁' : '✅',
      title: all ? 'DAILY CHEST READY' : 'DAILY TASK DONE',
      name: all ? 'All 3 done!' : `${have} / 3 done`,
      desc: all ? 'Tap 🏆 to open it' : '',
      stars: 0,
    });
    ctx.saveNow();
  }

  function claim(): void {
    const d = st.daily;
    if (d.claimed || !dailyDone(d)) return;
    const res = claimDaily(d, d.day, ctx.unlocks.level);
    pay(res.coins, res.stars, res.streak);
    metaHud.draft.chest = { id: metaHud.nextId(), coins: res.coins, stars: res.stars };
    sfx.chest();
    ctx.sfx.jackpot();
    ctx.fx.juice.haptic([30, 40, 30, 40, 90]);
    ctx.fx.juice.shake(0.2);
    closeT = 2.1;
    viewDirty = true;
    ctx.saveNow();
  }

  // ---- paint ------------------------------------------------------------------------

  function painter(id: string): Painter | null {
    let p = painters.get(id);
    if (p) return p;
    const t = PAINT_TARGETS[id];
    if (!t) return null;
    p = new Painter(t.main, t.dark);
    painters.set(id, p);
    return p;
  }

  function setPaint(machine: string): void {
    const p = painter(machine);
    const v = ctx.garage.get(machine);
    if (!p || !v) return;
    const id = st.paint.on[machine] ?? FACTORY;
    const sw = SWATCH_BY_ID[id];
    const t = PAINT_TARGETS[machine];
    if (sw) p.set(sw.id, sw.main, sw.dark);
    else p.set(FACTORY, t.main, t.dark);
    p.sync(v.root);
  }

  function syncPaint(): void {
    for (const id in PAINT_TARGETS) {
      const v = ctx.garage.get(id);
      const p = painters.get(id);
      if (v && p) p.sync(v.root);
    }
  }

  function apply(swatch: string, machine: string): void {
    if (!PAINT_TARGETS[machine] || !ctx.garage.get(machine)) return;
    if (swatch !== FACTORY && !st.paint.owned.includes(swatch)) return;
    if ((st.paint.on[machine] ?? FACTORY) === swatch) return;
    st.paint.on[machine] = swatch;
    setPaint(machine);
    addStat(st, 'repaints', 1);
    const sw = SWATCH_BY_ID[swatch];
    const col = sw ? sw.main : PAINT_TARGETS[machine].main;
    const k = ctx.garage.get(machine)!.kin;
    sfx.spray();
    ctx.fx.particles.emit('dust', k.x, 1.2, k.z, 18, 0, 0, col, 1.6);
    ctx.fx.particles.emit('sparkle', k.x, 2.4, k.z, 22);
    ctx.fx.particles.emit('confetti', k.x, 2.4, k.z, 16, 0, 0, col);
    ctx.fx.waves.spawn(k.x, k.z, 5.5, 0.6, col, 1);
    ctx.fx.juice.haptic(25);
    ctx.hud.stamp(sw ? `${sw.name.toUpperCase()}!` : 'FACTORY PAINT', 'upgrade');
    // show the fresh paint: the sheet gets out of the way
    closeT = 0.35;
    viewDirty = true;
    ctx.saveNow();
  }

  function buy(swatch: string, machine: string): void {
    const sw = SWATCH_BY_ID[swatch];
    if (!sw) return;
    if (!st.paint.owned.includes(swatch)) {
      if (st.stars < sw.cost) {
        ctx.sfx.deny();
        return;
      }
      st.stars -= sw.cost;
      st.paint.owned.push(swatch);
      st.hints |= HINT.paint;
    }
    apply(swatch, machine);
  }

  // ---- views ------------------------------------------------------------------------

  function views(dt: number): void {
    const d = metaHud.draft;
    const fresh = st.got.length - st.seen;
    const dailyReady = dailyOpen() && st.daily.day > 0 && !st.daily.claimed && dailyDone(st.daily);
    const almanacNew = d.almanacLabel.fresh ? 1 : 0;
    const paintNew = st.stars >= cheapest() && !(st.hints & HINT.paint) ? 1 : 0;
    const visible = d.visible || st.got.length > 0 || ctx.unlocks.level >= 2;
    const badge = fresh + (dailyReady ? 1 : 0) + almanacNew + paintNew + (dailyOpen() && !(st.hints & HINT.daily) ? 1 : 0);
    if (visible !== d.visible || badge !== d.badge || st.stars !== d.stars || st.got.length !== d.earned) {
      d.visible = visible;
      d.badge = badge;
      d.stars = st.stars;
      d.earned = st.got.length;
      d.total = ACHIEVEMENTS.length;
      metaHud.touch();
    }
    openT -= dt;
    if (d.open && openT <= 0) {
      openT = 0.5;
      viewDirty = true;
    }
    if (!viewDirty) return;
    viewDirty = false;
    const trophies: TrophyView[] = ACHIEVEMENTS.map((a) => {
      const at = st.got.indexOf(a.id);
      return { id: a.id, name: a.name, desc: a.desc, icon: a.icon, stars: a.stars, have: Math.min(stat(st, a.stat), a.need), need: a.need, done: at >= 0, fresh: at >= st.seen, money: !!a.money };
    });
    const byId: Record<string, CropLite> = {};
    for (const c of cropsLite()) byId[c.id] = c;
    const today = localDay(Date.now());
    const dd = st.daily;
    let done = 0;
    const tasks = dd.tasks.map((t) => {
      const tx = dailyText(t, byId);
      if (t.have >= t.n) done++;
      return { icon: tx.icon, text: tx.text, have: Math.floor(t.have), n: t.n, done: t.have >= t.n, hard: t.hard };
    });
    const streakNext = dd.last === dd.day - 1 ? dd.streak + 1 : dd.last === dd.day ? dd.streak : 1;
    const secs = secsToNextDay(Date.now());
    const daily = {
      unlocked: dailyOpen(),
      level: DAILY.level,
      tasks,
      done,
      claimed: dd.claimed,
      streak: liveStreak(dd, today),
      best: dd.best,
      resetIn: secs >= 3600 ? `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m` : `${Math.max(1, Math.floor(secs / 60))}m`,
      coins: chestCoins(ctx.unlocks.level, streakNext),
      stars: chestStars(streakNext),
    };
    const paint = {
      swatches: SWATCHES.map((s) => ({ id: s.id, name: s.name, main: hex(s.main), dark: hex(s.dark), cost: s.cost, owned: st.paint.owned.includes(s.id) })),
      on: { ...st.paint.on },
      machines: Object.keys(PAINT_TARGETS)
        .filter((id) => ctx.garage.get(id))
        .map((id) => ({ id, name: PAINT_TARGETS[id].name, main: hex(PAINT_TARGETS[id].main), dark: hex(PAINT_TARGETS[id].dark) })),
    };
    // publish only what changed (React re-renders the sheet on new objects)
    const sig = JSON.stringify([trophies, daily, paint]);
    if (sig === lastSig) return;
    lastSig = sig;
    d.trophies = trophies;
    d.daily = daily;
    d.paint = paint;
    metaHud.touch();
  }

  function markSeen(): void {
    if (lookedAt && st.seen !== st.got.length) {
      st.seen = st.got.length;
      viewDirty = true;
    }
    lookedAt = false;
  }

  // ---- actions ----------------------------------------------------------------------

  function open(tab?: MetaTab): void {
    const d = metaHud.draft;
    const dailyReady = dailyOpen() && !st.daily.claimed && dailyDone(st.daily);
    const pick: MetaTab = tab ?? (dailyReady ? 'daily' : st.got.length > st.seen ? 'trophies' : dailyOpen() && !(st.hints & HINT.daily) ? 'daily' : !(st.hints & HINT.paint) && st.stars >= cheapest() ? 'paint' : d.tab);
    d.open = true;
    d.intro = '';
    d.chest = { id: 0, coins: 0, stars: 0 };
    setTab(pick, false);
    sfx.page();
    viewDirty = true;
    views(0);
    metaHud.flush(true);
  }

  function setTab(tab: MetaTab, sound = true): void {
    const d = metaHud.draft;
    if (d.tab === 'trophies' && tab !== 'trophies') markSeen();
    d.tab = tab;
    if (tab === 'trophies') lookedAt = true;
    if (tab === 'daily' && dailyOpen()) st.hints |= HINT.daily;
    if (tab === 'paint') st.hints |= HINT.paint;
    if (sound) sfx.tap();
    viewDirty = true;
    metaHud.touch();
  }

  function close(): void {
    const d = metaHud.draft;
    if (!d.open) return;
    markSeen();
    d.open = false;
    closeT = -1;
    viewDirty = true;
    views(0);
    metaHud.flush(true);
  }

  // ---- system -----------------------------------------------------------------------

  return {
    id: 'meta',
    order: 520,
    slice: { def: defMeta, sanitize: sanitizeMeta },
    init(c, s) {
      ctx = c;
      st = s;
      metaHud.reset();
      sfx = new MetaSfx(ctx.sfx);
      ctx.unlocks.add({ level: DAILY.level, id: DAILY_ID, label: 'Daily tasks 📅' });
      if (st.fresh) {
        // first run of this module on a save: trophies already earned come quietly
        st.fresh = false;
        quiet = ctx.economy.s.lifetime > 0;
        st.stats.harvest = Math.max(stat(st, 'harvest'), ctx.economy.s.harvested);
        for (const f of ctx.fields.list) if (f.owned && f.crop && !st.sown.includes(f.crop)) st.sown.push(f.crop);
        gauges();
      }
      dailyWas = dailyOpen();
      for (const id in PAINT_TARGETS) if (ctx.garage.get(id)) setPaint(id);
      metaHud.actions = {
        open,
        close,
        tab: (t) => setTab(t),
        claim,
        buy,
        apply,
        dismissIntro: () => {
          metaHud.draft.intro = '';
          metaHud.touch();
        },
      };

      ctx.bus.on('cellsChanged', (e) => {
        if (e.op === 'harvest') {
          if (e.units > 0) {
            addStat(st, 'harvest', e.units);
            const f = ctx.fields.byId[e.field];
            const crop: CropId = f.crop ?? f.lastCrop;
            progress('harvest', e.units);
            progress('harvestCrop', e.units, crop);
          }
          if (e.bumpers > 0) {
            addStat(st, 'bumpers', e.bumpers);
            progress('bumper', e.bumpers);
          }
        } else if (e.op === 'cultivate' || e.op === 'sow') {
          progress('work', e.cells);
          if (e.op === 'sow') {
            const crop = ctx.fields.byId[e.field].crop;
            if (crop && !st.sown.includes(crop)) st.sown.push(crop);
          }
        }
      });
      ctx.bus.on('fieldDone', (e) => {
        if (e.op === 'spray') addStat(st, 'sprayed', 1);
        addStat(st, 'fieldsWorked', 1);
        progress('fields', 1);
        const S = e.grade === 'S';
        if (S) {
          addStat(st, 'sGrades', 1);
          progress('sGrade', 1);
        }
        // Triple Crown: S on the till, the seeding and the harvest of one crop cycle
        const bits = st.crown[e.field] ?? 0;
        if (e.op === 'cultivate') st.crown[e.field] = S ? 1 : 0;
        else if (e.op === 'sow') st.crown[e.field] = S && bits & 1 ? 3 : 0;
        else if (e.op === 'harvest') {
          if (S && bits === 3) addStat(st, 'crown', 1);
          st.crown[e.field] = 0;
          addStat(st, 'fieldsCut', 1);
        }
      });
      ctx.bus.on('comboStep', (e) => {
        progress('combo', 1, '', e.step, runStep);
        runStep = Math.max(runStep, e.step);
      });
      ctx.bus.on('comboBreak', () => {
        runStep = 0;
      });
      // upgrades rebuild the header and tank walls in factory colours: paint them now
      ctx.bus.on('upgraded', () => syncPaint());
      ctx.bus.on('sold', (e) => {
        // farmhand sales pay the farm, not the player's dailies and trophies
        if (e.src === 'crew') return;
        // each seller keeps its own running load (a silo trickle never joins a pit load)
        const k = e.src === 'silo' ? 1 : e.src === 'depot' ? 2 : 0;
        loadMoney[k] += e.money;
        progress('earn', e.money);
        if (!e.done) return;
        addStat(st, 'sales', 1);
        maxStat(st, 'bestLoad', loadMoney[k]);
        loadMoney[k] = 0;
        progress('sell', 1);
      });
      ctx.bus.on('tankFull', () => addStat(st, 'tankFulls', 1));
      // crews harvest without cellsChanged: they still count toward the grain trophies
      ctx.bus.on('harvested', (e) => addStat(st, 'harvest', e.units));
      // M2 modules
      ctx.bus.on('baleMade', (e) => {
        maxStat(st, 'bales', e.total);
        progress('bales', 1);
      });
      ctx.bus.on('balesSold', (e) => addStat(st, 'balesSold', e.bales));
      ctx.bus.on('orderDone', (e) => {
        addStat(st, 'orders', 1);
        maxStat(st, 'orderStreak', e.streak);
        progress('order', 1);
      });
      ctx.bus.on('bought', (e) => {
        if (e.kind === 'hand') addStat(st, 'hands', 1);
        else if (e.kind === 'truck') addStat(st, 'truck', 1);
      });
      ctx.bus.on('feat', (e) => {
        if (e.kind === 'stormSaved') addStat(st, 'stormsSaved', e.n);
        else if (e.kind === 'crows') addStat(st, 'crows', e.n);
        else if (e.kind === 'train') addStat(st, 'trains', e.n);
      });
      ctx.bus.on('perfectRow', () => {
        addStat(st, 'perfectRows', 1);
        progress('perfect', 1);
      });
      ctx.bus.on('mastery', (e) => maxStat(st, 'mastery', e.total));
      ctx.bus.on('levelUp', (e) => {
        if (e.level === ALMANAC.level) viewDirty = true;
      });
      dailyTick();
      views(0);
      metaHud.flush(true);
    },
    update(dt) {
      checkT += dt;
      if (checkT >= 0.25) {
        checkT = 0;
        check();
      }
      dayT -= dt;
      if (dayT <= 0) {
        dayT = 2;
        dailyTick();
      }
      paintT -= dt;
      if (paintT <= 0) {
        // upgrades rebuild header and tank meshes with factory colours: repaint those
        paintT = 0.5;
        syncPaint();
      }
    },
    late(dt) {
      pumpPopups(dt);
      if (introT > 0) {
        introT -= dt;
        if (introT <= 0 && metaHud.draft.intro) {
          metaHud.draft.intro = '';
          metaHud.touch();
        }
      }
      if (closeT >= 0) {
        closeT -= dt;
        if (closeT < 0) {
          const chest = metaHud.draft.chest.id > 0;
          close();
          if (chest) {
            ctx.fx.coins.fromElement('[data-meta-btn]', 14, ctx.clock.real);
            metaHud.draft.chest = { id: 0, coins: 0, stars: 0 };
          }
        }
      }
      pubT -= dt;
      if (pubT <= 0) {
        views(0.12 - pubT);
        pubT = 0.12;
        metaHud.flush();
      }
    },
    save: () => st,
    dispose() {
      metaHud.reset();
    },
  };
}
