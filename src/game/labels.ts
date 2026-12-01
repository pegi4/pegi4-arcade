// Canvas-texture labels for in-world signs (gates, blocks, barricades, ladder).
import * as THREE from 'three';

export const FONT = '"Baloo 2", system-ui, sans-serif';

export class Sign {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  private key = '';

  constructor(
    public w: number,
    public h: number,
    px = 128,
    opts: { transparent?: boolean } = {},
  ) {
    this.canvas.width = Math.round(w * px);
    this.canvas.height = Math.round(h * px);
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: opts.transparent ?? true, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  }

  /** Redraw only when `key` changes. */
  draw(key: string, fn: (c: CanvasRenderingContext2D, W: number, H: number) => void): void {
    if (key === this.key) return;
    this.key = key;
    const c = this.ctx;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    fn(c, this.canvas.width, this.canvas.height);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Big chunky outlined text, centred at (x, y). */
export function bigText(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill = '#fff', stroke = 'rgba(0,0,0,0.45)'): void {
  c.font = `800 ${size}px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = size * 0.16;
  c.strokeStyle = stroke;
  c.strokeText(text, x, y + size * 0.06);
  c.fillStyle = fill;
  c.fillText(text, x, y + size * 0.06);
}
