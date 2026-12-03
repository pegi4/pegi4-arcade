// Advisor: instant local tips from the game state, plus "Ask Claude" for
// personalised advice. Claude is called straight from the browser with the
// player's own API key (kept only in this device's localStorage and sent only
// to api.anthropic.com).
import type { Game } from './Game';
import { OVERDRIVE, PERKS, TOWER, UPGRADE_MAX, WHEEL, costText, upgradeCost, itemName, type CarryType, type OverdriveId, type UpgradeId } from './config';
import { goalAt } from './goals';
import { lifetime } from './state';
import { wheelOdds } from './wheel';
import { UNLOCKS } from './world/layout';
import { defenceAdvice, firstDefence } from './systems/defence';
import { FACTORIES } from './systems/factories';
import { HORDE, SIDE_NAME, isHorde } from './raids';
import { unopened } from './systems/hub';
import { RELICS, RELIC_BY_ID, levelCost } from './relics';
import { siegeHpMul, siegeReward, times } from './war';

const KEY = 'backstack.claudeKey';

export function getClaudeKey(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function setClaudeKey(k: string): void {
  try {
    if (k) localStorage.setItem(KEY, k.trim());
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

interface Tip {
  icon: string;
  text: string;
}

/** "12 gold bars at the Smelter", for every pile worth fetching. */
function readyGoods(g: Game): string[] {
  const s = g.save;
  const out: string[] = [];
  const add = (n: number, min: number, t: CarryType, where: string) => {
    if (n >= min) out.push(`${fmt(n)} ${itemName(t, n)} at the ${where}`);
  };
  for (const f of FACTORIES) add(s.factories[f.id]?.out ?? 0, 5, f.output, f.label);
  if (g.world.jeweler) add(s.jewelOut, 5, 'gem', 'Jeweler');
  if (g.world.mason) add(s.masonOut, 12, 'brick', 'Stonemason');
  return out;
}

/** What is broken or empty right now: fallen walls and towers out of ammo. */
function defenceTip(g: Game): Tip | null {
  const down = g.walls.list.filter((w) => w.down);
  if (down.length) return { icon: '🛡️', text: `The ${down.map((w) => g.wallLabel(w.def.id)).join(' and the ')} ${down.length > 1 ? 'are' : 'is'} down: rebuild with planks, logs or bricks.` };
  const broken = g.danger.brokenNames();
  if (broken.length) return { icon: '🔥', text: `Broken: ${broken.join(', ')}. Stand on its pad (towers: the Ammo pad) with planks, logs or bricks, or let Menders do it.` };
  const low = Object.values(g.save.towers).filter((t) => t.ammo < g.ammoCap(t.kind) * 0.25);
  if (low.length) return { icon: '🏹', text: `${low.length === 1 ? 'A tower is' : `${low.length} towers are`} almost out of ammo: bring ${[...new Set(low.map((t) => itemName(TOWER[t.kind].ammoItem)))].join(' and ')}.` };
  return null;
}

/** What the next raid asks for: a first tower, more after a bad wave, or the right answer to it. */
function raidTip(g: Game): Tip | null {
  const s = g.save;
  const n = s.wave + 1;
  const first = firstDefence(g);
  const help = defenceAdvice(g);
  if (first && help) return { icon: help.icon, text: `${help.text}: raids keep getting stronger and one day they reach the Camp Heart.` };
  if (s.danger.losses > 0) return { icon: '❤️', text: `Wave ${n} overran the camp: it comes again ${Math.round((1 - g.danger.mercy) * 100)}% weaker. ${help ? `${help.text}.` : 'Stay near the campfire.'}` };
  if (g.danger.lastLow < 0.5 && help) return { icon: '❤️', text: `The Camp Heart fell to ${Math.ceil(g.danger.lastLow * 100)}% in the last raid. ${help.text}.` };
  if (isHorde(n)) return { icon: '🧟', text: `Wave ${n} is a Night Horde: load the catapults, charge FRENZY and stay by the campfire. Zombies felled by towers stay down.` };
  return null;
}

/** A camp hand that would help right now and can be hired. */
function crewTip(g: Game): Tip | null {
  const s = g.save;
  const u = s.upgrades;
  const want = (id: UpgradeId, when: boolean, icon: string, what: string): Tip | null => {
    if (!when || u[id] > 0 || g.upgradeLocked(id)) return null;
    const cost = upgradeCost(id, u[id]);
    return cost <= s.gold ? { icon, text: `Hire a ${what} (${fmt(cost)} gold, Crew tab in the Kingdom window).` } : null;
  };
  return (
    want('suppliers', true, '🏹', 'Supplier: they keep the towers loaded') ??
    want('menders', true, '🔨', 'Mender: they repair and rebuild the walls') ??
    want('guards', s.wave >= 5, '⚔️', 'Guard: they fight raiders at the gates') ??
    want('bankers', s.coinPile > 500, '🎩', 'Banker: they bring the gold mound to your wallet') ??
    want('gardeners', true, '🌱', 'Gardener: everything near them regrows 30% faster') ??
    want('porters', true, '🗼', 'Spire Porter: they carry finished goods to the Great Spire')
  );
}

/** The first unlock of this sort that can be worked on now. */
function nextUnlock(g: Game, defence: boolean): { label: string; needs: string } | null {
  const s = g.save;
  for (const u of UNLOCKS) {
    if (s.unlocks[u.id]?.done || (u.requires && !s.unlocks[u.requires]?.done)) continue;
    if ((u.kind === 'tower' || u.kind === 'wall') !== defence) continue;
    if (u.kind === 'tower' && g.season.vow('noTowers')) continue;
    const needs = costText(g.unlockRemaining(u), ', ', fmt);
    if (needs) return { label: u.label, needs };
  }
  return null;
}

/** Up to 6 concrete suggestions, most useful first. */
export function localTips(g: Game): Tip[] {
  const s = g.save;
  const m = s.meta;
  const tips: Tip[] = [];
  const add = (icon: string, text: string) => tips.push({ icon, text });
  // 1. something is broken
  const alarm = defenceTip(g);
  if (alarm) tips.push(alarm);
  const raid = raidTip(g);
  if (raid) tips.push(raid);
  // 2. free stuff
  const chests = unopened(s);
  if (chests > 0) add('🗝️', `${chests} chest${chests > 1 ? 's' : ''} waiting: open ${chests > 1 ? 'them' : 'it'} in the Kingdom window (🏰).`);
  if (g.wheelReadyIn() <= 0) add('🎡', 'Your free Lucky Wheel spin is ready (by the campfire).');
  if (g.orders.choosing) add('📋', 'Choose your next big order: tap the goal card.');
  // what is on your back right now
  const spireOpen = g.spire.founded && g.zoneOpen('south');
  if (spireOpen) {
    const ready = costText(Object.fromEntries(g.spire.wants().map((t) => [t, Math.min(g.spire.missing(t), g.player.carrier.countOf(t))])), ', ', fmt);
    if (ready) add('🗼', `You carry ${ready} the Great Spire wants: bring it to Pine Ridge.`);
  }
  // 3. the next region / building, the best affordable upgrade
  const next = nextUnlock(g, false);
  if (next) add('🗺️', `Next unlock: ${next.label}. Still needs ${next.needs}.`);
  // everything is open: the trials are what a season is about now
  const trial = g.ascension.tip();
  if (!next && trial) tips.push(trial);
  const open = g.upgradeList().filter((u) => !u.locked && u.level < u.max).sort((a, b) => a.cost - b.cost);
  const best = open[0];
  // the sea pays off at once: say it before any other upgrade
  const fisher = s.upgrades.fishers === 0 ? open.find((u) => u.id === 'fishers') : undefined;
  if (fisher) add('🎣', `Hire a Fisher (${fmt(fisher.cost)} gold) at the Upgrades pad: they bring fish and pearls to the market for you.`);
  else if (best && best.cost <= s.gold) add('⬆️', `You can afford ${best.label} (${fmt(best.cost)} gold) at the Upgrades pad: ${best.desc} → ${best.next}.`);
  else if (best) add('💰', `Save up ${fmt(best.cost - s.gold)} more gold for ${best.label}.`);
  const hand = crewTip(g);
  if (hand) tips.push(hand);
  // 4. goods waiting to be collected
  const goods = readyGoods(g);
  if (goods.length) add('📦', `Ready to sell: ${goods.slice(0, 3).join(', ')}.`);
  // an order within reach
  const order = g.orders.nearest();
  if (order && order.have >= order.need * 0.6) add(order.icon, `Almost done: ${order.text} (${fmt(order.have)}/${fmt(order.need)}). Pays ${order.pay.replace('✨ ', '')}.`);
  // 5. permanent power
  const avail = m.stars - m.starsSpent;
  const cheapest = Math.min(...PERKS.filter((p) => (m.perks[p.id] ?? 0) < p.max).map((p) => p.cost(m.perks[p.id] ?? 0)));
  if (avail >= cheapest) add('⭐', `You have ${fmt(avail)} stars to spend in the Star Shop.`);
  const star = g.atlas.affordable();
  if (star) add('🌌', star === 'north' ? 'You can raise the North Star in the Star Shop: +2% on every price.' : `You can light ${star.label} in the Star Atlas (Star Shop): ${star.desc}.`);
  if (g.siege.unlocked && g.war.affordable()) add('⚒️', `You have ${fmt(m.siege.marks)} marks: forge something at the War Horn (⚔️ tab).`);
  const up = m.worn.map((id) => RELIC_BY_ID[id]!).find((d) => (levelCost(d, m.relics[d.id]) ?? Infinity) <= m.dust);
  if (up) add(up.icon, `You have enough dust to level up ${up.name}.`);
  else if (m.worn.length < g.relics.slots() && Object.keys(m.relics).length > m.worn.length) add('🗝️', 'You have a free relic slot: wear another relic.');
  if (next && trial) tips.push(trial);
  const ancient = g.renown.awakeName();
  if (ancient) add('🌟', `The ${ancient.name} is awake in ${ancient.region}: fell it for ${ancient.items} and dust.`);
  // 6. fights to pick
  if (g.siege.available && !g.war.affordable()) {
    const r = siegeReward(g.siege.maxRank, m.siege.best);
    add('📯', `Siege rank ${g.siege.maxRank} pays ${r.marks} marks the first time (enemies have ${times(siegeHpMul(g.siege.maxRank))} HP). Losing is free.`);
  }
  if (g.war.callable && s.rush < 3) add('📣', `Tap CALL on the wave pill with 20 s or more left: each call in a row adds Rush (now ${s.rush}) for +10% wave chest and dust.`);
  const guard = nextUnlock(g, true);
  if (guard && !raid) add('🏰', `Better defence: build the ${guard.label}. Still needs ${guard.needs}.`);
  if (spireOpen) add('🗼', `Great Spire stage ${g.spire.stage + 1} still needs ${costText(g.spire.needs(), ', ', fmt)}: every stage is +2% sale prices forever.`);
  // 7. closest achievement
  const [near] = g.trophies.near(1);
  if (near) add('🏆', `Closest trophy: ${near.name}: ${near.desc} (${Math.round((near.have / near.goal) * 100)}%).`);
  return tips.slice(0, 6);
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Compact, model-friendly snapshot of the player's progress. */
export function snapshot(g: Game): Record<string, unknown> {
  const s = g.save;
  const m = s.meta;
  const ups: Record<string, string> = {};
  for (const k of Object.keys(UPGRADE_MAX) as UpgradeId[]) if (k !== 'mastery' || s.upgrades.mastery) ups[k] = `${s.upgrades[k]}/${k === 'mastery' ? '∞' : UPGRADE_MAX[k]}`;
  const unlocks = UNLOCKS.map((u) => {
    const done = !!s.unlocks[u.id]?.done;
    return done ? { id: u.label, done } : { id: u.label, done, available: !u.requires || !!s.unlocks[u.requires]?.done, stillNeeds: costText(g.unlockRemaining(u), ', ', fmt) };
  });
  const workers: Record<string, number> = {};
  for (const w of s.workers) workers[w] = (workers[w] ?? 0) + 1;
  const x2: Record<string, string> = {};
  for (const id of Object.keys(OVERDRIVE.start) as OverdriveId[]) if (g.overdrive(id) > 0) x2[id] = pct(g.overdrive(id));
  const odds = wheelOdds(g.perk('luck'));
  const plan = g.combat.planNext();
  return {
    gold: Math.round(s.gold),
    salePriceMultiplier: Math.round(g.valueMul * 100) / 100,
    wave: { last: s.wave, nextInSeconds: g.combat.waveActive ? 0 : Math.ceil(s.waveTimer), raging: g.combat.waveActive },
    carrying: g.player.carrier.count + '/' + g.player.carrier.capacity,
    upgrades: ups,
    masteryAvailable: g.masteryOpen,
    overdriveChance: x2,
    unlocks,
    helpers: workers,
    crew: g.workers.crew.summary(),
    market: { stock: `${s.marketStock.length}/${g.caps.market}`, uncollectedGold: Math.round(s.coinPile) },
    readyToSell: readyGoods(g),
    factories: s.factories,
    jeweler: { crystalsIn: s.jewelIn, gemsReady: s.jewelOut },
    camp: {
      heartPercent: Math.ceil(g.danger.heart.frac * 100),
      heartLowestInLastRaid: pct(g.danger.lastLow),
      broken: g.danger.brokenNames(),
      lostInARow: s.danger.losses,
      nextRaid: { wave: s.wave + 1, from: plan.sides.map((x) => SIDE_NAME[x]), nightHorde: plan.horde, kings: plan.kings, dragon: plan.dragon, raiders: Object.fromEntries(plan.counts.map((c) => [c.kind, c.n])) },
      bestNextDefence: defenceAdvice(g)?.text ?? 'all built',
    },
    walls: Object.fromEntries(g.walls.list.map((w) => [g.wallLabel(w.def.id), w.down ? 'DOWN' : pct(w.hp / g.walls.maxHp())])),
    towerAmmo: Object.values(s.towers).map((t) => `${t.kind} ${pct(t.ammo / g.ammoCap(t.kind))}`),
    seasonStats: s.stats,
    allTime: { seasons: m.seasons, bestWave: Math.max(m.bestWave, s.wave), earned: Math.round(lifetime(s, 'earned')), elderDragons: m.elders, records: m.records },
    stars: { total: m.stars, spendable: m.stars - m.starsSpent, priceBonusPercent: g.season.starPct, fullValueUpTo: m.starK, perks: m.perks, seasons: m.seasons },
    starAtlas: g.atlas.unlocked ? g.atlas.summary() : null,
    vows: g.season.vows ? { active: g.season.vows.labels, starFactor: g.season.vows.mul } : null,
    ascensionTrials: g.ascension.summary(),
    elder: { bestTier: m.elderTier, bestVowPoints: m.vowBest, bestMastery: m.bestMastery },
    wheel: { readyInSeconds: Math.ceil(g.wheelReadyIn()), odds: Object.fromEntries(WHEEL.slices.map((sl, i) => [sl.label, pct(odds[i])])) },
    trophies: { earned: g.trophies.count, known: g.trophies.tally().known, closest: g.trophies.near(3).map((a) => `${a.name}: ${a.desc}, ${fmt(a.have)}/${fmt(a.goal)}`) },
    orders: g.orders.open ? g.orders.summary() : null,
    storyGoal: goalAt(s.goal)?.text ?? 'all done',
    relics: { found: `${Object.keys(m.relics).length}/${RELICS.length}`, worn: m.worn.map((id) => `${RELIC_BY_ID[id]?.name} ${m.relics[id]}`), slots: g.relics.slots(), dust: m.dust, unopenedChests: m.chests },
    war: g.siege.unlocked ? { bestSiegeRank: m.siege.best, marks: m.siege.marks, forge: m.siege.forge, rush: s.rush, nextRank: g.siege.maxRank, canSiegeNow: g.siege.blocked() ?? 'yes' } : { rush: s.rush },
    regionRenown: g.renown.unlocked ? g.renown.summary() : null,
    greatSpire: g.spire.founded ? { finishedStages: g.spire.stage, salePriceFactor: Math.round(g.spire.price * 100) / 100, nextStageStillNeeds: costText(g.spire.needs(), ', ', fmt), canBuildNow: g.zoneOpen('south') } : null,
    newSeasonStarGain: s.unlocks.monument?.done ? g.prestigeGain() : null,
  };
}

const SYSTEM = `You are the friendly in-game advisor for "Back Stack", a cozy isometric idle stacker game.

How the game works:
- The player walks around, auto-chops trees and mines rocks, and carries items stacked on their back. Glowing pads move items: Sawmill (logs→planks), Market (sells anything; full market = trader buys at 70%, 80% with Haggler), Stonemason (stone→bricks), Jeweler (crystal→gems), Smelter (gold ore→gold bars), Runeforge (obsidian→runes). Item values: log 2, stone 3, plank 6, brick 16, crystal 10, gem 60, ore 18, gold bar 150, obsidian 30, rune 400, pearl 120, fish 20.
- Regions unlock in a chain via build pads: North Woods → Bridge & Quarry → West Grove → Pine Ridge → (Stonemason) → Crystal Caverns → Jeweler → Coral Lagoon / Frostpeak → Smelter → Ember Wastes → Runeforge; Grand Meadow after Pine Ridge.
- Upgrades (Upgrades pad): speed, chop power, back capacity, helpers (lumberjacks and carriers; miners once the Stonemason stands, prospectors with the Jeweler, diggers with the Smelter, up to 4 fishers with the Coral Lagoon, who sell their fish and pearls themselves), Crew Training for all of them, building upgrades, towers, walls, pet fox, Mini Tractor then Monster Truck, Better Prices. When everything is maxed, endless Mastery appears (fishers and camp hands are not needed for it). The carried goods are listed in the top bar; tapping them shows every price.
- Camp hands (Crew tab of the Kingdom window, which also hires every other helper and says why someone is idle; each kind can be switched off there): Supplier (a tower; up to 4, keeps towers loaded with spare logs and stones or gathers its own), Mender (a wall; 2, repairs and rebuilds walls without goods), Guard (a wall; 6, fights raiders at the gates, never dragons, Treasure Goblins or Gilded elites), Banker (Pine Ridge; 2, gold mound to wallet), Gardener (Pine Ridge; 4, everything within 6 m regrows 30% faster, never below half the usual time), Spire Porter (Spire stage 5; 4, takes planks, bricks, gems, bars and runes from the buildings to the Spire unless a build still needs them; crystals, pearls and fish are up to the player). They sell nothing, so they earn nothing while away. The Thin Crew vow counts them. High building levels add Overdrive: a chance that a craft comes out double.
- Hitting things charges FRENZY (faster swings and movement, double harvest). Golden trees, rocks, oysters and so on pay 4x goods plus gold. Selling items back to back builds a sale combo (up to 3x price). Critical hits do 3x. Treasure Goblins drop gold when caught.
- Raids come every ~3 min in squads, from one side at first, from two in wave 4 and later from three and four at once. A card tells the sides and the raiders 15 s before. Their HP and damage follow the player's own strength (chop power, HP, stars) at the start of the wave but NOT towers, walls and guards, so those are the better answer; Armor and power still help a little. Thieves steal from piles, wreckers smash buildings and towers, slayers hunt the player. Red circles announce every blow: step out. Knocked out means 5 s on the ground and a quarter of the back dropped while the raid goes on; after 45 s without any touch the hero dozes, does not swing at raiders and is left alone by them; HP comes back after 5 s without a hit, faster by the campfire.
- The campfire is the Camp Heart. At 0 the camp is overrun: the wave is lost and comes again 9% weaker per loss in a row (down to 60%, then 5% per loss down to 30%), raiders take some gold and goods (a few minutes of income at most), never stars, upgrades or what is on the back. A Heart that stays at 75% or more pays a wave chest x1.5, a perfect defence (nothing touched, broken or stolen) x2.5. Broken buildings and towers stop working until repaired at their own pad (towers: the Ammo pad) with planks, logs or bricks, by Menders, or slowly by themselves between waves. Dazed helpers get up after 15 s.
- Raiders: goblins, bandits; Archer (shoots from afar, dodge the red circle or use towers); Ironclad (towers and guards do almost nothing to it, nothing turns it away from the Heart: hit it yourself, first); Brute (shield: 25% damage from the front, hit it from behind or right after its blow, towers x1.5); Torcher (sets buildings on fire, walk up to put it out); Shaman (heals and hastes others, kill it first); Night Horde every ${HORDE.every}th wave unless a king or dragon comes: many zombies heading for the Heart (some hunt the player) with one or two Ironclads, they get up once unless a tower, guard, crit or FRENZY fells them. Goblin King every 5th wave (towers and guards hardly hurt him), a Dragon every 10th (hit it when it lands). Towers need ammo (logs/stones), walls need repairs; from Wall Strength 4 on walls have spikes. From wave 5 the wave pill is a CALL button: calling with 20 s or more left builds Rush (max 10, 15 with the Atlas): +10% wave chest, +1% elites, and dust. Letting the timer run out resets it, escaped thieves halve it, and so does a wave past 20 where you and your towers fell fewer than half (it isn't clean then). From wave 6 elites appear (1 dust for every two; a wave pays 8 dust at most): Swift, Stone (towers deal half), Splitter, Banner (shields others within 5 m, kill it first), Bomber (blows up, step away), Gilded (towers ignore it, 5x coins). Past wave 20 enemies get stronger without end.
- War Horn (two arrow towers, the North Wall and wave 10): Sieges of rising rank, five waves and a Warlord who slams the ground (leave the red circle). They pay marks, dust and chests; marks buy permanent War Forge levels (Blade, Armor, Plate, Arrowsmith, Quartermaster). Nothing is stolen and losing is free.
- Region Renown (after the Bridge & Quarry): felling nodes ranks up the region they stand in, forever. A sweep is felling a whole region once; helpers' fells count a tenth, golden ones five times, so touring regions yourself ranks fastest. Every rank raises the price of that region's goods by 2% (1% past rank 25; logs and planks follow the average of the five forests). Rank 3/8/15/25 regrow 8/16/25/33% faster, 5 = +1 item for the player, 10 = golden finds x2 and an Ancient Node (tough, player only; 30+rank items, dust and 3 sweeps, every 8 min of play, 5 min from rank 20), 12 = +1 item for helpers. Chests at 10, 15, 20, 25 and every 5 after. All in the Regions tab.
- Great Spire (Pine Ridge, founded with the first Jeweler, never resets): carry goods to its pad to build stages. Five kinds repeat: Timber (300 planks, 120 bricks), Gem (100 gems, 60 crystals), Gilded (100 gold bars, 100 bricks), Rune (80 runes, 40 gems), Tide (40 pearls, 50 fish, 150 planks); every stage costs 4% more. Each gives +2% sale prices forever, every 5th an Iron chest. Blueprints: 5 back +20, 10 pad takes 2 at a time, 15 combos last 0.2 s longer, 20 helpers carry +3, 25 five golden finds every 6 min, 30 pad takes 4, 40 walls regain 1% HP/s, 50 back +40, 75 everything regrows 10% faster, 100 all prices x1.25. Carriers take finished goods to the market, so fetch them from the buildings yourself or hire Spire Porters.
- A New Season resets everything but gives permanent stars (+25% gold each, speed, start gold). Past a personal limit each further star adds less to prices; gold earned while away counts half towards stars. It has to be earned with the Ascension Trials (star pad beside the Golden Statue in Pine Ridge, or the menu): (a) earn the season's gold (set when the season starts by everything permanent on sale prices, smaller with every vow point; away gold fills a quarter of it at most), (b) reach a wave, (c) the Grand Offering: all 13 goods, each with its own amount, carried to the pad in front of the Golden Statue over as many trips as needed (so every region and factory must be open), (d) defeat the Elder Dragon. Amounts grow with every season and with the stars owned. Carriers leave up to 40% of a building's output for goods the offering still asks for, and a trader takes spare cheap goods off a full back when the player picks up something it asks for, never what a build, tower, wall or the Great Spire still needs. The Elder has to fall within its time (50 s and more; its HP follows the player's chop power and most of their permanent damage, also when they grow during the fight): hit it when it lands, with FRENZY charged and towers loaded. Losing costs nothing: the season goes on, the next try is 5 minutes of play later and at the lowest tier its HP is 8% lower per lost try (60% at least). Leaving the page during the fight is a lost try. Slaying it pays +50% bonus stars and a Royal chest. From the second one on the tier is 1 or more and can be raised: HP x1.22, +2 s and +10% bonus stars per tier (up to +200%), towers deal at most 35% of its HP, from tier 3 a ring of fire (stay close or far), from 6 two Goblin Kings, from 9 a healing roar (hit it 5 times); the first kill of a tier pays 2 Royal chests and +1% damage for good. Stars buy permanent perks in the Star Shop.
- Star Atlas (Star Shop, from season 2): 28 permanent nodes in four branches (Harvest, Craft, War, Fortune) of 7 tiers costing 10/30/80/200/500/1,500/4,000 stars; the four keystones need Great Spire stages 10/20/30/40. Spent stars keep their price bonus; everything can be refunded once a season. After all 28, the North Star: +2% prices per level, endless. The best Mastery ever (up to 100) adds +0.5% prices per level in every later season.
- Vows (New Season window, from season 2, for the whole next season; of the trials only the gold gets smaller): No Towers (also at most 2 guards) 3, Swift Raids 2, Scarce Roots 3, Heavy Back 3, Thin Crew 4, Iron Purse 3 points; season stars x(1 + 0.08 per point). Clearing wave 20 and the Elder with more points than ever pays 1 Wooden chest per new point.
- Chests (Goblin Kings, dragons, Elder Dragons, every 6th Treasure Goblin, sieges, regions, the Spire, orders, trophies) hold relics: wear 3-6 of them for bonuses, duplicates become dust that levels relics to 5, and full sets give a permanent bonus. Relics survive every season. There's a free Lucky Wheel spin every few minutes (its real odds are in the state). The Kingdom window (🏰) holds the Relics, Regions, Crew, War, Spire, Orders and Records tabs. Goods-making helpers keep earning while the player is away (8 h, more with Night Shift).
- Orders (after the 22 story goals, and from season 2 on; tap the goal card): three at once, none expires, a New Season keeps the progress. NOW (a few minutes) pays 4 dust and every 5th a Wooden chest, SOON (15-30 min) 30 dust and a Wooden chest, BIG (choose 1 of 3) 120 dust and a Royal chest. One free swap per minute (NOW) or 10 minutes (SOON); one that can't be done this season swaps at once. Beating a personal best by 5% pays 10 dust.
- Trophies: season ones pay gold or stars and count within one season; lifetime ones (chopping, goblins, gems, bars, runes, pearls, fish, kings, dragons, golden finds, Treasure Goblins, crits) and feature ones (siege rank, Spire, relics, Atlas, Elder tier, combo, Rush, regions) pay dust 30/80/200/500 and an Iron/Iron/Royal/Elder chest. Dust levels relics.

Answer the player's question using their game state. Give 3-5 concrete, prioritised next steps with numbers from the state. Be brief, upbeat and specific; no long explanations. Reply in the language the player writes in (e.g. Slovenian if they write Slovenian).`;

/**
 * Ask Claude for advice; streams text into onText. Uses the player's own key
 * from the browser (dangerouslyAllowBrowser is required for that, and the key
 * never leaves this device except to go to Anthropic).
 */
export async function askClaude(g: Game, question: string, onText: (t: string) => void, signal?: AbortSignal): Promise<void> {
  const key = getClaudeKey();
  if (!key) throw new Error('Add your Anthropic API key first.');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const q = question.trim() || 'What should I do next to progress fastest?';
  try {
    const stream = client.beta.messages.stream({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `My game state:\n\`\`\`json\n${JSON.stringify(snapshot(g))}\n\`\`\`\n\n${q}` }],
    }, { signal });
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') onText(event.delta.text);
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') onText('\n\n(Claude declined to answer that one. Try asking differently.)');
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError || signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (e instanceof Anthropic.AuthenticationError) throw new Error('That API key was rejected. Check it at console.anthropic.com.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Rate limited: try again in a moment.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Could not reach Claude (check your connection).');
    if (e instanceof Anthropic.APIError) throw new Error(`Claude error ${e.status ?? ''}: ${e.message}`);
    throw e;
  }
}
