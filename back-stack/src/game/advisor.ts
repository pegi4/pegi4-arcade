// Advisor: instant local tips from the game state, plus "Ask Claude" for
// personalised advice. Claude is called straight from the browser with the
// player's own API key (kept only in this device's localStorage and sent only
// to api.anthropic.com).
import type { Game } from './Game';
import { ACHIEVEMENTS } from './achievements';
import { PERKS, UPGRADE_MAX, type UpgradeId } from './config';
import { UNLOCKS } from './world/layout';
import { FACTORIES } from './systems/factories';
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

/** Up to 6 concrete suggestions, most useful first. */
export function localTips(g: Game): Array<{ icon: string; text: string }> {
  const s = g.save;
  const tips: Array<{ icon: string; text: string }> = [];
  // 1. the next region / building you can work towards
  for (const u of UNLOCKS) {
    if (s.unlocks[u.id]?.done || (u.requires && !s.unlocks[u.requires]?.done)) continue;
    if (u.kind === 'tower' || u.kind === 'wall') continue;
    const rem = g.unlockRemaining(u);
    const parts = Object.entries(rem)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${fmt(v)} ${k}`);
    if (parts.length) tips.push({ icon: '🗺️', text: `Next unlock: ${u.label}. Still needs ${parts.join(', ')}.` });
    break;
  }
  // 2. the best-value affordable upgrade
  const ups = g.upgradeList().filter((u) => !u.locked && u.level < u.max && u.cost <= s.gold);
  if (ups.length) {
    const best = ups.sort((a, b) => a.cost - b.cost)[0];
    tips.push({ icon: '⬆️', text: `You can afford ${best.label} (${fmt(best.cost)} gold) at the Upgrades pad: ${best.desc} → ${best.next}.` });
  } else {
    const next = g.upgradeList().filter((u) => !u.locked && u.level < u.max).sort((a, b) => a.cost - b.cost)[0];
    if (next) tips.push({ icon: '💰', text: `Save up ${fmt(next.cost - s.gold)} more gold for ${next.label}.` });
  }
  // 3. goods waiting to be collected
  for (const f of FACTORIES) {
    const st = s.factories[f.id];
    if (st && st.out >= 5) tips.push({ icon: '📦', text: `${st.out} ${f.output === 'goldbar' ? 'gold bars' : 'runes'} are waiting at the ${f.label}: grab and sell them.` });
  }
  if (s.jewelOut >= 5) tips.push({ icon: '💎', text: `${s.jewelOut} gems are ready at the Jeweler.` });
  // 4. free stuff
  if (g.wheelReadyIn() <= 0) tips.push({ icon: '🎡', text: 'Your free Lucky Wheel spin is ready (by the campfire).' });
  const avail = s.meta.stars - s.meta.starsSpent;
  const cheapest = PERKS.filter((p) => (s.meta.perks[p.id] ?? 0) < p.max).map((p) => p.cost(s.meta.perks[p.id] ?? 0)).sort((a, b) => a - b)[0];
  if (cheapest !== undefined && avail >= cheapest) tips.push({ icon: '⭐', text: `You have ${avail} stars to spend in the Star Shop.` });
  const chests = unopened(s);
  if (chests > 0) tips.push({ icon: '🗝️', text: `${chests} chest${chests > 1 ? 's' : ''} waiting: open ${chests > 1 ? 'them' : 'it'} in the Kingdom window (🏰).` });
  else {
    const up = s.meta.worn.map((id) => RELIC_BY_ID[id]!).find((d) => (levelCost(d, s.meta.relics[d.id]) ?? Infinity) <= s.meta.dust);
    if (up) tips.push({ icon: up.icon, text: `You have enough dust to level up ${up.name}.` });
    else if (s.meta.worn.length < g.relics.slots() && Object.keys(s.meta.relics).length > s.meta.worn.length) tips.push({ icon: '🗝️', text: 'You have a free relic slot: wear another relic.' });
  }
  if (g.siege.unlocked) {
    const m = s.meta.siege;
    if (g.war.affordable()) tips.push({ icon: '⚒️', text: `You have ${fmt(m.marks)} marks: forge something at the War Horn (⚔️ tab).` });
    else if (g.siege.available) {
      const r = siegeReward(g.siege.maxRank, m.best);
      tips.push({ icon: '📯', text: `Siege rank ${g.siege.maxRank} pays ${r.marks} marks the first time (enemies have ${times(siegeHpMul(g.siege.maxRank))} HP). Losing is free.` });
    }
  }
  // 5. closest achievement
  const near = ACHIEVEMENTS.filter((a) => !s.meta.achievements[a.id])
    .map((a) => ({ a, p: Math.min(1, a.metric(s) / a.goal) }))
    .filter((x) => x.p < 1)
    .sort((x, y) => y.p - x.p)[0];
  if (near) tips.push({ icon: '🏆', text: `Closest trophy: ${near.a.name}: ${near.a.desc} (${Math.round(near.p * 100)}%).` });
  // 6. season end
  if (s.unlocks.monument?.done && g.prestigeGain() >= 3) tips.push({ icon: '🌋', text: `A New Season would give +${g.prestigeGain()} stars, and slaying the Elder Dragon adds bonus stars.` });
  return tips.slice(0, 6);
}

/** Compact, model-friendly snapshot of the player's progress. */
function snapshot(g: Game): Record<string, unknown> {
  const s = g.save;
  const ups: Record<string, string> = {};
  for (const k of Object.keys(UPGRADE_MAX) as UpgradeId[]) if (k !== 'mastery' || s.upgrades.mastery) ups[k] = `${s.upgrades[k]}/${k === 'mastery' ? '∞' : UPGRADE_MAX[k]}`;
  const unlocks = UNLOCKS.map((u) => ({ id: u.label, done: !!s.unlocks[u.id]?.done, available: !u.requires || !!s.unlocks[u.requires]?.done, cost: u.cost }));
  const workers: Record<string, number> = {};
  for (const w of s.workers) workers[w] = (workers[w] ?? 0) + 1;
  return {
    gold: Math.round(s.gold),
    wave: s.wave,
    carrying: g.player.carrier.count + '/' + g.player.carrier.capacity,
    upgrades: ups,
    unlocks,
    workers,
    factories: s.factories,
    jeweler: { crystalsIn: s.jewelIn, gemsReady: s.jewelOut },
    stats: s.stats,
    stars: { total: s.meta.stars, spendable: s.meta.stars - s.meta.starsSpent, perks: s.meta.perks, seasons: s.meta.seasons },
    achievements: `${Object.keys(s.meta.achievements).length}/${ACHIEVEMENTS.length}`,
    relics: { found: `${Object.keys(s.meta.relics).length}/${RELICS.length}`, worn: s.meta.worn.map((id) => `${RELIC_BY_ID[id]?.name} ${s.meta.relics[id]}`), slots: g.relics.slots(), dust: s.meta.dust, unopenedChests: s.meta.chests },
    war: g.siege.unlocked ? { bestSiegeRank: s.meta.siege.best, marks: s.meta.siege.marks, forge: s.meta.siege.forge, rush: s.rush } : { rush: s.rush },
    newSeasonStarGain: s.unlocks.monument?.done ? g.prestigeGain() : null,
  };
}

const SYSTEM = `You are the friendly in-game advisor for "Back Stack", a cozy isometric idle stacker game.

How the game works:
- The player walks around, auto-chops trees and mines rocks, and carries items stacked on their back. Glowing pads move items: Sawmill (logs→planks), Market (sells anything; full market = trader buys at 70%), Stonemason (stone→bricks), Jeweler (crystal→gems), Smelter (gold ore→gold bars), Runeforge (obsidian→runes). Item values: log 2, stone 3, plank 6, brick 16, crystal 10, gem 60, ore 18, gold bar 150, obsidian 30, rune 400, pearl 120, fish 20.
- Regions unlock in a chain via build pads: North Woods → Bridge & Quarry → West Grove → Pine Ridge → (Stonemason) → Crystal Caverns → Jeweler → Coral Lagoon / Frostpeak → Smelter → Ember Wastes → Runeforge; Grand Meadow after Pine Ridge.
- Upgrades (Upgrades pad): speed, chop power, back capacity, helpers (lumberjacks, carriers, miners, prospectors, diggers), building upgrades, towers, walls, pet fox, Mini Tractor then Monster Truck, Better Prices. When everything is maxed, endless Mastery appears.
- Goblin waves attack every ~2.5 min; Goblin King every 5th wave, a Dragon every 10th (hit it when it lands). Towers need ammo (logs/stones), walls need repairs. From wave 5 the wave pill is a CALL button: calling with 20 s or more left builds Rush (max 10): +10% wave chest, +1% elites, and dust. Letting the timer run out resets it, escaped thieves halve it. From wave 6 elites appear (1 dust for every two): Swift, Stone (towers deal half), Splitter, Banner (shields others within 5 m, kill it first), Bomber (blows up, step away), Gilded (towers ignore it, 5x coins). Past wave 20 enemies get stronger without end.
- War Horn (two arrow towers, the North Wall and wave 10): Sieges of rising rank, five waves and a Warlord who slams the ground (leave the red circle). They pay marks, dust and chests; marks buy permanent War Forge levels (Blade, Armor, Plate, Arrowsmith, Quartermaster). Nothing is stolen and losing is free.
- Golden Statue unlocks New Seasons: everything resets but the player earns permanent stars (+25% gold each, speed, start gold). Starting a season triggers an Elder Dragon attack; slaying it gives bonus stars. Stars buy permanent perks in the Star Shop. Chests (Goblin Kings, dragons, Elder Dragons, every 6th Treasure Goblin) hold relics: wear 3-6 of them for bonuses, duplicates become dust that levels relics to 5, and full sets give a permanent bonus. Relics survive every season. There's a free Lucky Wheel spin every few minutes and achievements that pay gold or stars.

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
