# Swarm Surge

A bright, low-poly **crowd-runner** for mobile browsers. Drag left and right to steer your squad down the road, pick the right **math gates** (+N, −N, ×N, ÷N), shoot down **+N blocks** and **gold crates** for reinforcements, blast through **barricades**, crush the **red hordes**, beat the **boss**, then climb the **×5 ladder** for coins. Spend coins on upgrades between levels.

Built with **React + TypeScript + Vite + Three.js**: physically based glossy materials with environment reflections, ACES tone mapping, bloom, soft shadows, MSAA, and automatic quality scaling on slower phones.

## Art pipeline

- **Robots:** the CC0 *RobotExpressive* model by [Quaternius](https://quaternius.com) (glTF via the three.js examples). `tools/bake.ts` samples its Run, Idle and Punch animations into vertex-animation frames, welds and simplifies the mesh (~1,000 triangles) and writes `public/models/robot.bin`. Hundreds of robots then render as a few instanced draw calls. The boss uses the full skinned model.
  - Re-bake: `npx vite`, then `node tools/run-bake.mjs <port> <targetTris>` (needs `playwright-core` + Chrome).
- **3D numbers:** `tools/font.mjs` converts Baloo 2 ExtraBold (SIL OFL) into a three.js typeface; glyphs are extruded once and cached.
- **Canyon:** terraced sandstone cliffs, road, fences, cacti and rocks are generated procedurally per level.
- **Sound:** all synthesized with Web Audio.

## Play

- **Local dev:** `npm install && npm run dev -- --host`, then open the printed URL on your phone.
- **Deploy to the tailnet:** `./deploy/deploy-local.sh` (nginx container on port 8091).
- **Deploy to GitHub Pages:** run `../deploy/deploy-pages.sh` from the repo root (builds every game and the hub, then pushes to `gh-pages`). Live at https://pegi4.github.io/pegi4-arcade/swarm-surge/.

## How it plays

- **Gates:** blue gates help, red gates hurt. Shooting a `+` gate raises it by 1 every 4 hits; shooting a `−` gate shrinks it and can flip it to `+`.
- **Blocks:** blue `+1` tiles and gold `+N` crates. Shoot them to break them and gain soldiers, or run into them and pay in soldiers.
- **Barricades:** the hazard-striped wall shows its HP. Whatever you don't shoot away costs soldiers on contact.
- **Hordes and boss:** enemies are sized to your squad when they wake up, so fights stay tense but fair at any size. Good gate choices pay off on the ladder.
- **Ladder:** each step costs soldiers and raises the coin multiplier, up to ×5.
- **Upgrades:** Start Squad, Fire Rate, Firepower and Income.

Progress auto-saves to `localStorage`.
