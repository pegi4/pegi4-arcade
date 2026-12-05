// Headless checks: `npm run sim`. Loads every tools/sim/*.ts (M2 modules add their
// own file there) and runs its exported `suite(t)`. Exits non-zero on any failure.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CROPS } from '../src/game/config/crops.ts';
import { Suite } from './sim/harness.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'sim');
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && f !== 'harness.ts')
  .sort();
const only = process.argv[2];
const t = new Suite();
// suites that boot the real systems register module crops (Sunflower) into the shared
// CROPS table: put it back after each suite so results never depend on suite order
const baseCrops = { ...CROPS };
const resetCrops = () => {
  for (const k of Object.keys(CROPS)) if (!(k in baseCrops)) delete CROPS[k];
  Object.assign(CROPS, baseCrops);
};
for (const f of files) {
  if (only && !f.includes(only)) continue;
  const mod = (await import(pathToFileURL(join(dir, f)).href)) as { suite?: (t: Suite) => void | Promise<void> };
  if (!mod.suite) continue;
  t.group(f.replace(/\.ts$/, ''));
  await mod.suite(t);
  resetCrops();
}
t.report();
process.exit(t.failed ? 1 : 0);
