# Back Stack

A bright, low-poly **one-finger arcade idle stacker** for mobile. Chop trees and mine rocks, then carry the haul on a tall, wobbling stack on your back. Run logs through the sawmill, sell planks at the market, unlock new land, hire helpers, and defend the camp from goblin waves.

Built with **React + TypeScript + Vite + Three.js**, packaged for Android with **Capacitor**. Every mesh and sound effect is generated in code, so there are no 3D models or audio files.

## Play

- **Online:** **https://pegi4.github.io/pegi4-arcade/back-stack/** (all games: https://pegi4.github.io/pegi4-arcade/). Works on any phone or desktop, no install. Publish with `../deploy/deploy-pages.sh` from the repo root, which builds every game and the hub page.
- **Local dev:** `npm install && npm run dev -- --host`, then open the printed URL on your phone.
- **Android APK:** grab `back-stack.apk` from the [back-stack-apk release](https://github.com/pegi4/pegi4-arcade/releases/tag/back-stack-apk). To build it yourself, run `npm run sync`, then `cd android && ./gradlew assembleDebug` (needs JDK 21 and the Android SDK).
- **CI:** `ci/android-apk.yml` is a ready-made GitHub Actions workflow that builds the APK on every push. Move it to `.github/workflows/` to turn it on. Pushing workflow files needs a token with the `workflow` scope.

## Controls

- **Touch and drag anywhere** to move (floating joystick). Mouse drag and WASD/arrow keys also work on desktop.
- Walk near trees, rocks or goblins and you **swing automatically**.
- **Step on glowing pads** to drop off or pick up items: Sawmill, Planks, Market, Gold, Upgrades, unlocks and tower ammo.

## Gameplay loop

1. Chop trees → logs fly onto your back (capacity shown under the top bar, **MAX** badge when full).
2. Drop logs at the **Sawmill**. Each log becomes a plank.
3. Pick up planks and sell them at the **Market**. Customers line up and pay 3× the log price.
4. Collect the **Gold** pile, then spend it at the **Upgrade** station on speed, chop power and reach, back capacity, helpers, and a mini tractor.
5. Unlock **North Woods → Bridge & Quarry → West Grove → Pine Ridge**, plus arrow towers and catapults.
6. A raid arrives every 3 minutes and wants the **Camp Heart**, the fire in the middle. Fight, build towers and walls, and refill the towers with logs (arrows) or stones (catapult rocks). Every 5th wave brings a **Goblin King**. See Raids below.

## Raids

- **They keep up with you.** Raider HP and damage follow your own strength when the wave begins (hit strength, HP, stars), with an exponent below 1, so every Power and Blade level means fewer blows per raider. They do not follow the towers, walls and guards you build: those are the better answer, worth building from about wave 3. They are not the whole answer: Ironclads and kings shrug off towers, and after 45 seconds without a touch your hero dozes off: no more swings at raiders, and they walk past to the Heart. The first waves of a first season are gentle.
- **A card 15 s before** shows who comes and from which sides (a map of the camp with your walls on it). From wave 4 raids come from two sides, later from three and four, in squads that arrive together. **Arrows at the screen's edge** point at whatever is attacked out of sight.
- **Roles:** thieves go for your piles, wreckers for buildings, towers and the Heart, slayers for you. Every blow is announced by a red circle. Knocked out, you lie there for 5 seconds and drop a quarter of your back while the raid goes on. Helpers can be dazed for 15 seconds.
- **New raiders,** introduced one at a time: **Archers** (keep their distance), **Ironclads** (arrows, rocks and guards bounce off and nothing turns them from the Heart: your towers need you), **Brutes** (a shield in front, towers hit them harder), **Torchers** (set buildings on fire; walk up to put it out), **Shamans** (heal and speed up the others), and every 6th wave the **Night Horde**: the sky goes dark and dozens of zombies (and an Ironclad or two) walk to the Heart, some of them after you. They get up once, unless a tower, a guard, a crit or FRENZY fells them.
- **The camp can fall.** Buildings and towers have HP; broken ones stop working until they are repaired at their own pad (towers: the Ammo pad) with planks, logs or bricks, by Menders, or slowly by themselves between waves. When the Heart reaches 0 the camp is **overrun**: raiders take some gold and goods (a few minutes of income at most), the wave is lost and comes again, 9% weaker for every loss in a row (down to 60%, then slowly further, so nobody is ever stuck). If nobody touched the screen for two minutes, the next wave waits. An overrun never takes anything permanent or anything on your back, and nothing happens while you are away. Closing the game in the middle of a raid doesn't save the camp: the raid starts again with the Heart as it was (unless you were gone for more than ten minutes).
- **Holding pays:** a card after the wave shows the Heart at its lowest, the chest, what was lost and what to build next. A Heart above 75% makes the wave chest x1.5, a **perfect defence** x2.5.
- **Walls** hold raiders outside, and from Wall Strength 4 their spikes hurt whoever bashes them. In a first season a hint, a golden pad and two goals lead to the first tower and wall before wave 4.

## Late game

- **Stonemason** (in the Quarry, after Pine Ridge) turns stones into **bricks**, which sell for 16 gold each. Hire **miners** to feed it. Carriers haul bricks to the market as well as planks.
- **More upgrades:** Better Prices, Crew Training (faster, stronger helpers that carry more), Stonemason speed and capacity, and higher level caps on everything else.
- **Goals:** a goal card under the top bar always shows the next goal and its gold reward. Once the 22 story goals are done, **Orders** take over the card (see The Long Reign).
- **Golden Statue and New Season:** build the statue in Pine Ridge, then pass the **Ascension Trials** (see The Long Reign) to start a New Season. The camp resets, but you keep **stars**. Each star gives +25% gold from sales, +4% move speed (up to +40%) and +60 starting gold. The more gold you earn in a season, the more stars it awards.
- **Frontier update:**
  - **Crystal Caverns:** a big new region north of the quarry, unlocked after the Stonemason. Mine glowing crystal clusters, and build the **Jeweler** to cut crystals into **gems** worth 60 gold each. **Prospectors** mine crystals for you, and carriers haul gems to the market.
  - **Dragon raids:** every 10th wave a dragon circles the camp, dives to breathe fire on you and your walls, then lands. Hit it while it's on the ground. Arrow towers shoot it in the air; catapults only hit it once it lands. Slay it for a huge hoard of gold and gems.
  - **Pet fox:** adopt a fox from the upgrades. It fetches coins and dropped loot for you, and upgrades make it faster with a wider range.
  - **Lucky Wheel** (by the campfire): one free spin every few minutes. Prizes include gold, big gold, FRENZY, golden trees, gems, a Treasure Goblin, a JACKPOT, or a permanent star. Slices are drawn as big as their real odds, which are listed below the wheel.
  - **Star Shop** (by the campfire): spend New Season stars on permanent perks: Golden Touch, Head Start, Frenzy Master, Night Shift, Lucky Charm and Treasure Hunter. Spent stars still give their gold and speed bonus.
  - **Mastery:** once every upgrade is maxed, an endless Mastery upgrade appears (+5% gold and +1% speed per level).
- **Kingdom update:** three more regions, about 50% more land.
  - **Grand Meadow** (south-west): a huge old-growth forest.
  - **Frostpeak** (north of the North Woods): snowy pines and **gold veins**. The **Smelter** turns gold ore into **gold bars** (150 gold each).
  - **Ember Wastes** (east of the Quarry): lava fields and **obsidian** spires. The **Runeforge** turns obsidian into glowing **runes** (400 gold each).
  - **Diggers** mine ore and obsidian, and carriers haul bars and runes to the market first.
  - The **Monster Truck** gives +40 capacity and +15% speed.
  - Higher caps on the classic upgrades, with a steeper "tier 2" price past the old caps.
- **Achievements (🏆):** 129 trophies, kept forever. Season trophies (chopping, fighting, earning, crafting, exploring, seasons) pay gold, the hardest permanent stars; counts marked "in one season" start over each season. Lifetime and feature trophies pay dust and chests. Trophies of systems you haven't met stay hidden, and **Almost there** lists the three closest.
- **Advisor (💡):** instant tips from your current game state. **Ask Claude** sends a compact summary of your save to Claude (`claude-opus-5-5`, low effort, streamed) and returns personal advice in your language. It uses your own Anthropic API key, which stays in this browser's localStorage and is sent only to api.anthropic.com. Server-side refusal fallbacks are enabled.
- **Elder Dragon:** the last trial of every season. A giant golden-black dragon sets the camp on fire for 50 seconds; slay it to ascend with +50% bonus stars, or watch the town burn and try again later.
- **Coral Lagoon** (south of the Quarry): a water region with a turquoise lagoon, coral, palms and a pier. Fish at the water's edge (fish, 20 gold) and crack open oysters for **pearls** (120 gold). Up to four **Fishers** (Upgrades pad) do it for you and carry the catch to the market.
- **Camp hands and the Crew tab (🏰 Kingdom):** six more kinds of helper keep the camp going. The tab lists every helper's job, count, hire price and why it is waiting, and each kind of camp hand has a switch that sends it to rest. Mastery does not wait for them, they reset with the season, and they earn nothing while you are away.
  - **Suppliers** (up to 4, once a tower stands) keep towers loaded. They take only spare logs and stones (a pile keeps 20), otherwise they gather their own.
  - **Menders** (2, once a wall stands) repair and rebuild walls without any goods.
  - **Guards** (6, once a wall stands; 2 under the No Towers vow) stand watch at the gates and fight raiders there and in camp.
  - **Bankers** (2, after Pine Ridge) carry the gold mound to your wallet.
  - **Gardeners** (4, after Pine Ridge) work near you: everything within 6 m regrows 30% faster, never faster than half the usual time.
  - **Spire Porters** (4, from Great Spire stage 5) take finished goods to the Spire, except those a build still needs.
- **Carry list:** the top bar shows every kind of item on your back with its count, most valuable first. Tap it for the full list with prices and the total worth.
- **Nothing hides a pad:** piles are at most about two units tall (the exact count is on the pad), a full back gets denser instead of endless, trees keep out of the sight lines, buildings dissolve in front of nearby pads, and labels show through whatever stands in front of them.
- **Treasure mound:** uncollected gold grows from loose coins to stacks, sacks, chests, bars and a crowned mound.
- **Fireworks:** goals, unlocks, maxed upgrades, clean waves, Treasure Goblin jackpots, Goblin King kills and new seasons set off fireworks over the camp. Big moments dim the sky to night for the show, and building the Golden Statue fires a grand finale.

### The Long Reign

Long-term systems that survive every New Season. Each one appears when you reach it, all of them live in the **🏰 Kingdom** window or the Star Shop, and every ladder is paid in something gold can't buy: sweeps, dust, marks, carried goods or stars.

- **Relics and chests (🏰 Kingdom, or the Relics pad by the campfire):** Goblin Kings, dragons, Elder Dragons and every 6th Treasure Goblin carry chests. They hold 28 relics in six sets plus four Legendaries; wear 3 to 6 of them, level them with dust from duplicates, and complete sets for permanent bonuses. The odds and guarantees are shown in the game.
- **Region Renown (🏰 Kingdom, Regions tab):** from the Bridge & Quarry on, felling a region's trees and rocks ranks it up forever (helpers count a tenth, golden finds five times). Every rank raises the price of its goods; milestones make it regrow faster, give +1 item to you (rank 5) and your helpers (rank 12), raise a banner, and pay chests. A thin line under the goal card shows the region you stand in. From rank 10 an **Ancient Node** wakes in it every 8 minutes of play (5 from rank 20): too tough for helpers, it pays 30 + rank items, dust and renown, and what your back can't hold is sold on the spot.
- **War Horn:**
  - **Call waves:** from wave 5 the wave pill is a **CALL** button. Calling with 20 seconds or more left builds **Rush** (up to 10): +10% wave chest, more elites and dust. Letting the timer run out ends it; thieves that get away halve it.
  - **Elites** (from wave 6): Swift, Stone, Splitter, Banner, Bomber and Gilded, each with its own answer. Every two pay 1 dust.
  - **Endless scaling:** past wave 20 (or the wave an older save was on) raiders keep getting stronger.
  - **Sieges:** stand on the War Horn (two arrow towers, the North Wall and wave 10), pick a rank, and break five waves and a Warlord within 8 minutes and 3 knockouts. Nothing is stolen and losing is free. Sieges pay marks, dust and chests.
  - **War Forge:** marks buy permanent damage, HP, armour, tower damage and ammo savings.
- **The Great Spire (Pine Ridge, 🏰 Kingdom, Spire tab):** once the Jeweler has been built, carry goods to the pad by the foundation to raise an endless tower that no New Season resets. Five kinds of stage repeat (Timber, Gem, Gilded, Rune, Tide), each 4% dearer than the last. Every stage adds +2% to all sale prices for good, every 5th pays an Iron chest, and blueprints at 5, 10, 15, 20, 25, 30, 40, 50, 75 and 100 give back capacity, a faster pad, longer combos, stronger helpers, a Golden Hour, self-mending walls and finally the Golden Beacon (x1.25 prices). Stages past 100 orbit the tower.
- **Star Atlas (Star Shop, from the second season):** 28 permanent nodes in four branches of seven tiers (10 to 4,000 stars each), from longer reach, chain felling and a ploughing Monster Truck to whirlwind swings, carrier tips and open roads at season start. The four keystones also need the Great Spire at stages 10, 20, 30 and 40. Everything can be refunded once a season. With all 28 lit, the **North Star** adds +2% to prices per level, endlessly.
- **Star softcap:** up to 500 stars (or as many as an older save owned when it updated) every star adds +25% gold; past that each further one counts a little less. Gold earned while away counts half towards a season's stars. The best **Mastery** ever reached adds +0.5% prices per level (up to 100) in every later season.
- **Ascension Trials (star pad beside the Golden Statue, or the menu):** a New Season has to be earned.
  - **Gold and waves:** earn the season's gold (gold from being away fills a quarter of it at most) and reach its wave. The gold is set when the season starts: it follows everything permanent on sale prices (stars, Spire, relics, Renown, Mastery memory) and shrinks with every vow point.
  - **The Grand Offering:** every one of the 13 goods, each with its own amount, carried to the pad in front of the statue over as many trips as you like. The window shows what is missing and where it comes from, the statue gets its gold from the feet up, and every good gets a block in the ring around it. Carriers and Porters leave up to 40% of a building's output for it, and when your back is full of cheap goods nobody asks for, a trader takes some to make room for what is asked. Goods that a region, building, tower, wall or the Great Spire still needs stay on your back.
  - **The Elder Dragon:** defeat it to ascend. Its HP follows your chop power and most of your permanent damage, also when they grow in the middle of the fight. Losing costs nothing but the try: five minutes of play later it can be challenged again, 8% weaker at the lowest tier for every loss in a row (60% at least). Leaving the page mid-fight counts as a loss.
  - Trials grow with every finished season as far as your stars show the strength for it (rank 12 is the last), and no vow makes one impossible. Measured with a bot that plays the real game without a break: 70 to 75 minutes for a first season, 39 to 50 for the second and third, 45 to 65 for strong veterans (60 to 70 with all six vows at once), and 35 to 49 with everything in the game maxed.
- **Vows:** from the second season on, the New Season window offers six handicaps for the whole next season (No Towers, Swift Raids, Scarce Roots, Heavy Back, Thin Crew, Iron Purse). Each point raises its stars by 8%, and a new points record (wave 20 and a slain Elder) pays Wooden chests.
- **Elder tiers:** once an Elder Dragon has been slain, its tier starts at 1 and can be raised: more HP, more time, more bonus stars, and new tricks (a ring of fire, two Goblin Kings, a healing roar). The first kill of every tier pays two Royal chests and +1% damage for good.
- **Orders (tap the goal card, or 🏰 Kingdom, Orders tab):** after the story goals, and from the second season on, three goals run at once, forever. **Now** takes a few minutes (4 dust, every 5th a Wooden chest), **Soon** about half an hour (30 dust and a Wooden chest), and **Big** is one of three you choose (120 dust and a Royal chest). They are drawn from shuffle bags out of every system you have opened, none runs out, and a New Season keeps their progress. One free swap a minute for Now, every 10 minutes for Soon, any time for Big; an order that can't be done this season changes for free.
- **Records (🏰 Kingdom, Records tab):** personal bests and all-time totals. Beating a best by 5% is announced and pays 10 dust, at most once every 10 minutes each.

### Online (web version)

- **Leaderboards (🏅, in the menu and the Records tab):** gold earned, best wave, seasons, Great Spire, siege rank and trophies. Anyone can look; picking a nickname joins as a guest (an anonymous login, no email).
- **Account (👤):** an optional username and password add a **cloud save**, uploaded once a minute and when the page hides. If this device and the cloud hold different games, the player chooses, and the other one is kept on the device as a backup. There is no password recovery. Everything online can be deleted from the Account window.
- It runs on Supabase (`supabase/migrations`, setup in `supabase/README.md`) and is off until `src/online/config.ts` holds the project's URL and publishable key: no UI, no requests, and the SDK (its own chunk) is never loaded. The Android app has no online features.

Progress auto-saves to `localStorage`.

## Tech notes

- Plain Three.js runs inside a React shell; React only renders the HUD.
- Helpers and raiders are one instanced draw call per kind; their limbs are posed in the vertex shader.
- `InstancedMesh` draws trees, rocks, every carried, flying or piled item, particles and the backdrop forest. The forest is chunked so frustum culling also trims the shadow pass.
- Spring physics bend the back stack, and items fly in quadratic Bezier arcs.
- Canopies between the camera and the player dissolve with a screen-door pattern, so trees never hide you.
- Pixel ratio drops automatically if the frame rate falls below about 52 fps.
- Web Audio synthesizes every sound, including a pitch-escalating "pop" for each stacked item.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (LAN-exposed) |
| `npm run build` | Type-check and build to `dist/` |
| `npm run android` | Build, sync and open Android Studio |
