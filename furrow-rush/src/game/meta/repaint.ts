// Paint shop repaint: machines are one vertex-coloured material, so a new paint job
// rewrites only the vertex colours that carry the factory body colours. Each
// geometry is analysed once (which vertices are "main" or "dark" paint and their
// hand-painted jitter); a repaint then touches just those vertices (well under 1 ms).
// Geometries rebuilt later (header width, tank walls) are found by `sync` and
// painted again. Node-safe (only three.js core).
import * as THREE from 'three';

export interface PaintAnalysis {
  /** Vertex indices with factory paint. */
  idx: Uint32Array;
  /** Per matched vertex: brightness jitter of the hand-painted triangle. */
  jit: Float32Array;
  /** Per matched vertex: 0 main colour, 1 dark colour. */
  tone: Uint8Array;
}

const TOL = 0.012;
const _a = new THREE.Color();
const _b = new THREE.Color();

/** Find the vertices painted in `main` or `dark` (linear colours times a 0.85..1.15 jitter). */
export function analyzePaint(geo: THREE.BufferGeometry, main: number, dark: number): PaintAnalysis | null {
  const col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col || col.itemSize < 3) return null;
  _a.setHex(main);
  _b.setHex(dark);
  const sa = _a.r + _a.g + _a.b;
  const sb = _b.r + _b.g + _b.b;
  const arr = col.array as ArrayLike<number>;
  const n = col.count;
  const st = col.itemSize;
  const idx: number[] = [];
  const jit: number[] = [];
  const tone: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = arr[i * st];
    const g = arr[i * st + 1];
    const b = arr[i * st + 2];
    const s = r + g + b;
    for (let t = 0; t < 2; t++) {
      const c = t ? _b : _a;
      const j = s / (t ? sb : sa);
      if (j < 0.85 || j > 1.15) continue;
      if (Math.abs(r - c.r * j) < TOL && Math.abs(g - c.g * j) < TOL && Math.abs(b - c.b * j) < TOL) {
        idx.push(i);
        jit.push(j);
        tone.push(t);
        break;
      }
    }
  }
  if (!idx.length) return null;
  return { idx: Uint32Array.from(idx), jit: Float32Array.from(jit), tone: Uint8Array.from(tone) };
}

/** Write a paint pair into the analysed vertices. */
export function applyPaint(geo: THREE.BufferGeometry, a: PaintAnalysis, main: number, dark: number): void {
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  _a.setHex(main);
  _b.setHex(dark);
  const arr = col.array as Float32Array;
  const st = col.itemSize;
  for (let k = 0; k < a.idx.length; k++) {
    const c = a.tone[k] ? _b : _a;
    const j = a.jit[k];
    const o = a.idx[k] * st;
    arr[o] = c.r * j;
    arr[o + 1] = c.g * j;
    arr[o + 2] = c.b * j;
  }
  col.needsUpdate = true;
}

/**
 * Keeps one machine's meshes in a paint job. `sync` walks the machine (no
 * allocation once every geometry is known) and repaints geometries that are new or
 * carry another paint.
 */
export class Painter {
  private factoryMain: number;
  private factoryDark: number;
  private main: number;
  private dark: number;
  private key = '';
  private info = new WeakMap<THREE.BufferGeometry, PaintAnalysis | null>();
  private painted = new WeakMap<THREE.BufferGeometry, string>();
  /** Vertices rewritten by the last sync (tests). */
  touched = 0;

  constructor(factoryMain: number, factoryDark: number) {
    this.factoryMain = this.main = factoryMain;
    this.factoryDark = this.dark = factoryDark;
    this.key = 'factory';
  }

  set(key: string, main: number, dark: number): void {
    this.key = key;
    this.main = main;
    this.dark = dark;
  }

  /** Repaint every mesh under `root` that is not in the current paint yet. */
  sync(root: THREE.Object3D): void {
    this.touched = 0;
    this.walk(root);
  }

  private walk(o: THREE.Object3D): void {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && !(m as THREE.InstancedMesh).isInstancedMesh) this.paintGeo(m.geometry);
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) this.walk(ch[i]);
  }

  private paintGeo(geo: THREE.BufferGeometry): void {
    let a = this.info.get(geo);
    if (a === undefined) {
      // a fresh geometry still has the factory colours: analyse it now
      a = analyzePaint(geo, this.factoryMain, this.factoryDark);
      this.info.set(geo, a);
      this.painted.set(geo, 'factory');
    }
    if (!a || this.painted.get(geo) === this.key) return;
    applyPaint(geo, a, this.main, this.dark);
    this.painted.set(geo, this.key);
    this.touched += a.idx.length;
  }
}
