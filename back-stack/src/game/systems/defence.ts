// What the camp's defence needs next: told after a wave, by the advisor and (until
// the first tower and wall stand) by the hint arrow.
import { CARRY_TYPES, TOWER, UPGRADE_MAX, costText, itemName, upgradeCost, type UpgradeId } from '../config';
import { UNLOCKS, UNLOCK_BY_ID, BUILDINGS, type UnlockDef } from '../world/layout';
import { fmt } from '../util';
import { isMineral } from './nodes';
import type { Game } from '../Game';

const TOWERS = ['tower0', 'tower1', 'tower2', 'tower3'];
const WALLS = ['wallN', 'wallE', 'wallW', 'wallS'];

export interface Advice {
  icon: string;
  text: string;
  /** Pad to build or repair at. */
  pad?: string;
}

function built(g: Game, ids: readonly string[]): number {
  let n = 0;
  for (const id of ids) if (g.save.unlocks[id]?.done) n++;
  return n;
}

/** The next one of these that can be built now. */
function buildable(g: Game, ids: readonly string[]): UnlockDef | null {
  const s = g.save;
  for (const id of ids) {
    const u = UNLOCK_BY_ID[id];
    if (s.unlocks[id]?.done || (u.requires && !s.unlocks[u.requires]?.done)) continue;
    if (u.kind === 'tower' && g.season.vow('noTowers')) continue;
    return u;
  }
  return null;
}

const buildAdvice = (g: Game, u: UnlockDef): Advice => {
  const needs = costText(g.unlockRemaining(u), ', ', fmt);
  return { icon: u.kind === 'tower' ? '🏹' : '🛡️', text: `Build the ${u.label}${needs ? ` (${needs})` : ''}`, pad: u.id };
};

/** The one thing that helps the defence most right now (null: nothing left to do). */
export function defenceAdvice(g: Game): Advice | null {
  const s = g.save;
  const down = g.walls.list.find((w) => w.down);
  if (down) return { icon: '🔨', text: `Rebuild the ${g.wallLabel(down.def.id)} with planks, logs or bricks`, pad: `repair:${down.def.id}` };
  const broken = g.danger.brokenNames();
  if (broken.length) return { icon: '🔨', text: `Repair the ${broken[0]} at its pad with planks, logs or bricks` };
  const empty = g.combat.towers.find((t) => {
    const st = s.towers[t.slot];
    return st && st.ammo < g.ammoCap(st.kind) * 0.2;
  });
  if (empty) return { icon: empty.kind === 'arrow' ? '🏹' : '🪨', text: `Load the ${empty.kind === 'arrow' ? 'Arrow Tower' : 'Catapult'} with ${itemName(TOWER[empty.kind].ammoItem)}`, pad: `ammo${empty.slot}` };
  const t = buildable(g, TOWERS);
  const w = buildable(g, WALLS);
  const first = t && (!w || built(g, TOWERS) <= built(g, WALLS)) ? t : w;
  if (first) return buildAdvice(g, first);
  // everything that can stand, stands: make it stronger
  let best: { id: UpgradeId; cost: number; rank: number } | null = null;
  const u = s.upgrades;
  for (const id of ['towers', 'walls', 'guards', 'suppliers', 'menders'] as const) {
    if (u[id] >= UPGRADE_MAX[id] || g.upgradeLocked(id) || (id === 'towers' && g.season.vow('noTowers'))) continue;
    const cost = upgradeCost(id, u[id]);
    // what is furthest behind of what can be paid, else the cheapest
    const rank = cost <= s.gold ? u[id] / UPGRADE_MAX[id] : 1 + cost;
    if (!best || rank < best.rank) best = { id, cost, rank };
  }
  if (best) {
    const NAME: Partial<Record<UpgradeId, string>> = { towers: 'Upgrade the Towers', walls: 'Upgrade Wall Strength', guards: 'Hire a Guard', suppliers: 'Hire a Supplier', menders: 'Hire a Mender' };
    return { icon: '⬆️', text: `${NAME[best.id]} (${fmt(best.cost)} gold)` };
  }
  const zone = UNLOCKS.find((z) => z.kind === 'zone' && !s.unlocks[z.id]?.done && (!z.requires || s.unlocks[z.requires]?.done) && [...TOWERS, ...WALLS].some((id) => UNLOCK_BY_ID[id].requires === z.id));
  return zone ? { icon: '🗺️', text: `Open ${zone.label}: it brings a tower and a wall` } : null;
}

/** The first tower after the first raid, the first wall after the second one. */
export function firstDefence(g: Game): UnlockDef | null {
  const s = g.save;
  if (s.meta.seasons > 0 && s.danger.losses === 0) return null;
  if (s.wave >= 1 && built(g, TOWERS) === 0) {
    const t = buildable(g, TOWERS);
    if (t) return t;
  }
  return s.wave >= 2 && built(g, WALLS) === 0 ? buildable(g, WALLS) : null;
}

/** Hint for it: bring what is on the back, else fetch what is missing. */
export function defenceHint(g: Game): { x: number; z: number; hint: string } | null {
  const u = firstDefence(g);
  if (!u) return null;
  const s = g.save;
  const c = g.player.carrier;
  const rem = g.unlockRemaining(u);
  const icon = u.kind === 'tower' ? '🏹' : '🛡️';
  let has = 0;
  let lacks = 0;
  for (const k of CARRY_TYPES) {
    const need = rem[k] ?? 0;
    if (need <= 0) continue;
    const n = Math.min(need, c.countOf(k));
    has += n;
    lacks += need - n;
  }
  // a full load, or all it needs
  if (has > 0 && (lacks === 0 || has >= 6 || c.free === 0)) return { x: u.x, z: u.z, hint: `${icon} Build the ${u.label}: bring it here` };
  if (c.free === 0) return null;
  const lack = (k: 'log' | 'stone' | 'plank') => (rem[k] ?? 0) > c.countOf(k);
  if (lack('plank') && s.sawOut > 0) return { x: BUILDINGS.sawmillOut.x, z: BUILDINGS.sawmillOut.z, hint: `${icon} Planks for the ${u.label}` };
  if (lack('plank') && c.countOf('log') >= 6 + (rem.log ?? 0)) return { x: BUILDINGS.sawmillIn.x, z: BUILDINGS.sawmillIn.z, hint: `${icon} Logs → planks for the ${u.label}` };
  const p = g.player.pos;
  const wood = lack('log') || lack('plank');
  if (!wood && !lack('stone')) return null;
  const n = g.nodes.nearest(p.x, p.z, 40, (x) => (wood ? !isMineral(x.kind) : x.kind === 'rock'));
  return n ? { x: n.x, z: n.z, hint: `${icon} ${wood ? 'Chop' : 'Mine'} ${wood ? 'logs' : 'stone'} for the ${u.label}` } : null;
}
