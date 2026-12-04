// ?bench: every field owned and ripe, the combine drives a serpentine for 30 s,
// then window.__bench = { avgMs, p95Ms, frameMs, calls, tris, heapDelta }.
import { STAGE } from '../state';
import type { Game } from '../Game';

export interface BenchResult {
  avgMs: number;
  p95Ms: number;
  frameMs: number;
  fps: number;
  calls: number;
  tris: number;
  heapDelta: number;
  frames: number;
}

const DURATION = 30;
const WARMUP = 2;

export function installBench(game: Game): void {
  const ctx = game.ctx;
  for (const f of ctx.fields.list) {
    f.owned = true;
    f.reset(STAGE.SOWN, 'wheat', true);
    f.recount();
    f.dirtyAll();
  }
  const F = ctx.fields.byId.F4;
  ctx.garage.setActive('combine');
  const k = ctx.garage.active().kin;
  k.x = F.x0 + 1.5;
  k.z = F.z0 + 3;
  k.heading = Math.PI / 2;
  ctx.cam.snap(k.x, k.z, ctx.garage.active().camDist);
  let dir = 1;
  const upd: number[] = [];
  const frames: number[] = [];
  let t = 0;
  let calls = 0;
  let tris = 0;
  const mem = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
  let heap0 = 0;
  let last = performance.now();
  game.onStep = (dt) => {
    t += dt;
    const v = ctx.garage.active();
    // serpentine: rows run along x; flip at the headlands, the U-turn does the rest
    if (dir > 0 && v.kin.x > F.x0 + F.w - 1) dir = -1;
    else if (dir < 0 && v.kin.x < F.x0 + 1) dir = 1;
    ctx.input.auto = { x: dir, z: 0, throttle: 1 };
    const tank = ctx.storage.tankOf('combine');
    if (tank && tank.units > tank.cap * 0.8) tank.units = 0;
    const now = performance.now();
    if (t > WARMUP) {
      if (heap0 === 0) heap0 = mem();
      upd.push(game.updateMs);
      frames.push(now - last);
      const r = game.renderer.info.render;
      calls = Math.max(calls, r.calls);
      tris = Math.max(tris, r.triangles);
    }
    last = now;
    if (t >= DURATION + WARMUP && !(window as unknown as { __bench?: BenchResult }).__bench) {
      const s = upd.slice().sort((a, b) => a - b);
      const avg = upd.reduce((a, b) => a + b, 0) / Math.max(1, upd.length);
      const fAvg = frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length);
      const res: BenchResult = {
        avgMs: +avg.toFixed(3),
        p95Ms: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(3),
        frameMs: +fAvg.toFixed(2),
        fps: Math.round(1000 / fAvg),
        calls,
        tris,
        heapDelta: mem() - heap0,
        frames: upd.length,
      };
      (window as unknown as { __bench: BenchResult }).__bench = res;
      console.log('[bench]', JSON.stringify(res));
      ctx.input.auto = null;
      game.onStep = null;
    }
  };
}
