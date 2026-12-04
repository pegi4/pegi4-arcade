// ?fps panel: fps, DPR, draw calls, triangles, JS update ms.
import type * as THREE from 'three';
import type { PerfTracker } from '../render/quality';

export class PerfPanel {
  private el: HTMLDivElement;
  private t = 0;
  private ms = 0;
  private n = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'perf-panel';
    parent.appendChild(this.el);
  }

  update(perf: PerfTracker, renderer: THREE.WebGLRenderer, updateMs: number): void {
    this.ms += updateMs;
    this.n++;
    const now = performance.now();
    if (now - this.t < 500) return;
    this.t = now;
    const info = renderer.info.render;
    this.el.textContent = `${perf.fps} fps · dpr ${perf.pixelRatio.toFixed(2)} · ${info.calls} calls · ${(info.triangles / 1000).toFixed(0)}k tris · upd ${(this.ms / this.n).toFixed(2)} ms`;
    this.ms = 0;
    this.n = 0;
  }
}
