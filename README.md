# pegi4 Arcade

All of my games in one repo, published together at **https://pegi4.github.io/pegi4-arcade/**: open the page, pick a game, play. No install; it works on phones and desktops.

| Game | Play | What it is |
| --- | --- | --- |
| [Back Stack](back-stack/) | https://pegi4.github.io/pegi4-arcade/back-stack/ | Cozy 3D isometric idle stacker: chop, mine, stack loot on your back, grow a kingdom, fight goblins and dragons. Also on Android ([APK](https://github.com/pegi4/pegi4-arcade/releases/tag/back-stack-apk)). |
| [Swarm Surge](swarm-surge/) | https://pegi4.github.io/pegi4-arcade/swarm-surge/ | 3D crowd-runner: multiply your robot army through math gates, crush hordes, beat the boss. |
| [Furrow Rush](furrow-rush/) | https://pegi4.github.io/pegi4-arcade/furrow-rush/ | One-thumb 3D farming: drive tractors and combine harvesters, till, sow and harvest fields, chain combos and grow your farm. |

## Layout

- `hub/`: the game-picker landing page (plain static HTML).
- `back-stack/`, `swarm-surge/`, `furrow-rush/`: each game is its own Vite + React + Three.js project (`npm install`, `npm run dev`).
- `deploy/deploy-pages.sh`: builds every game, puts each under its own path next to the hub page, and force-pushes the result to the `gh-pages` branch, which GitHub Pages serves.

## Adding a game

1. Put the project in a new folder with `base: './'` in its Vite config, so it works under a sub-path.
2. Add the folder name to `GAMES` in `deploy/deploy-pages.sh`.
3. Add a card for it in `hub/index.html`.
4. Run `./deploy/deploy-pages.sh`.
