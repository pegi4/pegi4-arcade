# Furrow Rush

A one-thumb farming game for phone and desktop. Drag anywhere to drive: the machine goes
where your thumb points (Back Stack feel: it turns fast, at any speed, and nothing ever
takes the wheel). Implements lower by themselves over work at any angle; drag the other
way at the end of a row to come back. Harvest with the combine, sell at the pit, till and
seed with the tractor, buy fields and upgrades on pay pads.

Three.js + React HUD, no backend. Saves live in `localStorage` (`furrowrush.save.v1`,
backup `furrowrush.save.bak`), versioned and sanitized.

## Scripts

```bash
npm install
npm run dev      # vite dev server
npm run build    # tsc -b && vite build (base './', deployable anywhere)
npm run lint     # oxlint
npm run sim      # headless checks: kinematics, sweep, ops, saves, pacing bot
```

`npm run sim <name>` runs one file from `tools/sim/` (for example `npm run sim pacing`).

## URL flags

| Flag | Effect |
|---|---|
| `?fps` | fps, DPR, draw calls, triangles and JS update ms |
| `?bench` | all 8 fields owned and ripe, autopilot combine for 30 s, then `window.__bench` |
| `?dev` | dev flag for systems |

`window.__farm` is a debug hook: `state()`, `step(sec)`, `grow(sec)`, `ripen()`,
`teleport(x, z, heading?)`, `give(money)`, `setActive(id)`, `auto(x, z, throttle)`,
`release()`, `fieldInfo(id)`, `cellsLeft(id, op)`.

## Architecture

- `src/game/Game.ts`: renderer, loop, camera, resize, adaptive DPR, autosave. No gameplay.
- `src/game/ctx.ts`: the registries systems talk through (fields, garage, pads, shop,
  economy, unlocks, goals, world, storage). Systems never import each other.
- `src/game/systems/index.ts`: the system list, sorted by `order`. A new module adds one line.
- `src/game/ui/panels.ts`: HUD panels by slot. A new module adds one line.
- `src/game/field/`: structure-of-arrays fields, allocation-free sweep, cell ops,
  DataTexture ground and one InstancedMesh of crops per field (growth runs in the shader).
- `src/game/world/layout.ts`: pure map data, including reserved `PLOTS` for later modules.
- `tools/sim/`: every `.ts` file there exports `suite(t)` and is picked up by `npm run sim`.

## Pacing (checked by `npm run sim pacing`, ±20%)

First sale ≈ $630 at 0:25 → L2 · Creek Strip at 0:35 · L5 at 10 min · L8 at 30 min · L10 at 60 min.
