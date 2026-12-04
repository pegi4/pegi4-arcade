// Tiny test harness shared by tools/sim/*.ts.
export class Suite {
  passed = 0;
  failed = 0;
  private cur = '';
  private fails: string[] = [];

  group(name: string): void {
    this.cur = name;
    console.log(`\n▸ ${name}`);
  }

  async test(name: string, fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn();
      this.passed++;
      console.log(`  ✓ ${name}`);
    } catch (e) {
      this.failed++;
      const msg = e instanceof Error ? e.message : String(e);
      this.fails.push(`${this.cur}: ${name}: ${msg}`);
      console.log(`  ✗ ${name}\n      ${msg}`);
    }
  }

  report(): void {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    for (const f of this.fails) console.log('  FAIL ' + f);
  }
}

export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

/** Within ±tol (fraction) of target. */
export function near(value: number, target: number, tol: number, what: string): void {
  const lo = target * (1 - tol);
  const hi = target * (1 + tol);
  if (!(value >= lo && value <= hi)) throw new Error(`${what}: ${value.toFixed(1)} not within ±${Math.round(tol * 100)}% of ${target} [${lo.toFixed(0)}..${hi.toFixed(0)}]`);
}
