# Back Stack

A bright, low-poly **one-finger arcade idle stacker** for mobile. Chop trees and mine rocks, then carry the haul on a tall, wobbling stack on your back. Run logs through the sawmill, sell planks at the market, unlock new land, hire helpers, and defend the camp from goblin waves.

Built with **React + TypeScript + Vite + Three.js**, packaged for Android with **Capacitor**. Every mesh and sound effect is generated in code, so there are no 3D models or audio files.

## Play

- **Online:** **https://pegi4.github.io/back-stack/** — works on any phone or desktop, no install. Publish a new build with `./deploy/deploy-pages.sh` (pushes `dist/` to the `gh-pages` branch).
- **Local dev:** `npm install && npm run dev -- --host`, then open the printed URL on your phone.
- **Android APK:** grab `back-stack.apk` from the [latest release](../../releases/tag/latest). To build it yourself, run `npm run sync`, then `cd android && ./gradlew assembleDebug` (needs JDK 21 and the Android SDK).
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
6. A goblin wave arrives every 2½ minutes. Fight them yourself and refill your towers with logs (arrows) or stones (catapult rocks). Goblins that reach the campfire steal gold. Every 5th wave brings a **Goblin King** boss.

## Late game

- **Stonemason** (in the Quarry, after Pine Ridge) turns stones into **bricks**, which sell for 16 gold each. Hire **miners** to feed it. Carriers haul bricks to the market as well as planks.
- **More upgrades:** Better Prices, Crew Training (faster, stronger helpers that carry more), Stonemason speed and capacity, and higher level caps on everything else.
- **Goals:** a goal card under the top bar always shows the next goal and its gold reward. Once the story goals are done, endless goals keep scaling.
- **Golden Statue and New Season:** build the statue in Pine Ridge, then stand on the star pad to start a New Season. The camp resets, but you keep **stars**. Each star gives +25% gold from sales, +4% move speed (up to +40%) and +60 starting gold. The more gold you earn in a season, the more stars it awards.
- **Fireworks:** goals, unlocks, maxed upgrades, clean waves, Treasure Goblin jackpots, Goblin King kills and new seasons set off fireworks over the camp. Big moments dim the sky to night for the show, and building the Golden Statue fires a grand finale.

Progress auto-saves to `localStorage`.

## Tech notes

- Plain Three.js runs inside a React shell; React only renders the HUD.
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
