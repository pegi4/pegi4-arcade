// Headless checks: `npm run sim`. Loads every tools/sim/*.ts (M2 modules add their
// own file there) and runs its exported `suite(t)`. Exits non-zero on any failure.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Suite } from './sim/harness.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'sim');
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && f !== 'harness.ts')
  .sort();
const only = process.argv[2];
const t = new Suite();
for (const f of files) {
  if (only && !f.includes(only)) continue;
  const mod = (await import(pathToFileURL(join(dir, f)).href)) as { suite?: (t: Suite) => void | Promise<void> };
  if (!mod.suite) continue;
  t.group(f.replace(/\.ts$/, ''));
  await mod.suite(t);
}
t.report();
process.exit(t.failed ? 1 : 0);
