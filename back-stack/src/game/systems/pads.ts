// Glowing ground pads with canvas-rendered labels and progress fills.
import * as THREE from 'three';
import { drawIcon, type IconKind } from '../fx/icons';
import { padRingGeometry } from '../world/meshes';
import { clamp, damp, easeOutBack } from '../util';
import { CAMERA_YAW } from '../config';

export type PadKind = 'sawIn' | 'sawOut' | 'market' | 'coins' | 'upgrade' | 'unlock' | 'ammo' | 'masonIn' | 'masonOut' | 'jewelIn' | 'jewelOut' | 'prestige' | 'repair' | 'wheel' | 'starShop' | 'relics' | 'horn' | 'facIn' | 'facOut' | 'spire' | 'offering';

/** Draw order of the x-ray labels; people are drawn later, so they cover them. */
const GHOST_ORDER = 3;
export const PEOPLE_ORDER = 6;

/** Someone who walks around: never painted over by an x-ray label. */
export function overLabels(o: THREE.Object3D): void {
  o.traverse((c) => (c.renderOrder = PEOPLE_ORDER));
}

/** Blended but in the opaque pass (so draw order counts), and only where hidden. */
function xray(opts: THREE.MeshBasicMaterialParameters, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    ...opts,
    opacity,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    fog: false,
  });
}

export interface PadLine {
  icon: IconKind;
  text: string;
  done?: boolean;
  /** Just the text, on the whole width (with the icon above). */
  wide?: boolean;
}

export class Pad {
  group = new THREE.Group();
  kind: PadKind;
  id: string;
  x: number;
  z: number;
  size: number;
  visible = true;
  occupied = false;
  /** It should be built now: pulses gold. */
  beckon = false;
  /** Seconds the player has been standing on it. */
  stay = 0;
  /** Transfer cadence accumulator. */
  acc = 0;
  progress = 0;
  private shownProgress = 0;
  private ring: THREE.Mesh;
  private fill: THREE.Mesh;
  private prog: THREE.Mesh | null = null;
  private label: THREE.Mesh;
  /** X-ray copy of the label, only drawn where something stands in front of it. */
  readonly ghost = new THREE.Group();
  private ghostMats: THREE.MeshBasicMaterial[];
  private tex: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private sig = '';
  private ringMat: THREE.MeshBasicMaterial;
  private fillMat: THREE.MeshBasicMaterial;
  private popT = 1;
  /** Brief scale punch when something lands on the pad. */
  punch = 0;
  private hideT = -1;
  private gold = false;
  color: number;

  constructor(kind: PadKind, id: string, x: number, z: number, size: number, color: number, withProgress = false) {
    this.kind = kind;
    this.id = id;
    this.x = x;
    this.z = z;
    this.size = size;
    this.color = color;
    this.group.position.set(x, 0.035, z);
    this.group.rotation.y = CAMERA_YAW;

    this.ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
    const outer = padRingGeometry(size);
    // ring = outer frame drawn as a slightly bigger shape behind the fill
    this.ring = new THREE.Mesh(outer, this.ringMat);
    this.ring.renderOrder = 1;
    this.group.add(this.ring);

    this.fillMat = new THREE.MeshBasicMaterial({ color: 0x2b4a2a, transparent: true, opacity: 0.35, depthWrite: false });
    this.fill = new THREE.Mesh(padRingGeometry(size * 0.86), this.fillMat);
    this.fill.position.y = 0.004;
    this.fill.renderOrder = 2;
    this.group.add(this.fill);

    if (withProgress) {
      const pg = new THREE.PlaneGeometry(size * 0.86, size * 0.86);
      pg.rotateX(-Math.PI / 2);
      pg.translate(0, 0, -size * 0.43);
      this.prog = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false }));
      this.prog.position.set(0, 0.006, size * 0.43);
      this.prog.scale.z = 0.0001;
      this.prog.renderOrder = 3;
      this.group.add(this.prog);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 320;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    const lg = new THREE.PlaneGeometry(size * 0.95, size * 0.95 * 1.25);
    lg.rotateX(-Math.PI / 2);
    this.label = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    this.label.position.set(0, 0.01, size * 0.12);
    this.label.renderOrder = 4;
    this.group.add(this.label);

    // Drawn after the world but before anyone who walks on it (see overLabels): goods,
    // buildings and trees in front never hide the label, people are never painted over.
    const back = xray({ color: 0x14301a }, 0.42);
    const text = xray({ map: this.tex }, 0.95);
    this.ghostMats = [back, text];
    const gb = new THREE.Mesh(this.fill.geometry, back);
    gb.position.y = 0.012;
    gb.renderOrder = GHOST_ORDER;
    const gt = new THREE.Mesh(lg, text);
    gt.position.copy(this.label.position);
    gt.renderOrder = GHOST_ORDER + 1;
    this.ghost.add(gb, gt);
    this.ghost.visible = false;
    this.group.add(this.ghost);
  }

  /** How strongly the label shows through what hides it (0: not at all). */
  setGhost(k: number): void {
    this.ghost.visible = k > 0.02;
    if (!this.ghost.visible) return;
    this.ghostMats[0].opacity = 0.42 * k;
    this.ghostMats[1].opacity = 0.95 * k;
  }

  /** Redraw label only when its content signature changes. */
  setLabel(title: string, lines: PadLine[], big?: IconKind, accepts?: IconKind[]): void {
    const sig = title + '|' + lines.map((l) => l.icon + l.text + (l.done ? '1' : '0')).join(',') + (big ?? '') + (accepts?.join('') ?? '');
    if (sig === this.sig) return;
    this.sig = sig;
    const ctx = this.canvas.getContext('2d')!;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const font = (px: number) => `800 ${px}px "Baloo 2", ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    // title on top (outside pad area)
    if (title) {
      let px = 44;
      ctx.font = font(px);
      while (px > 28 && ctx.measureText(title).width > W - 12) ctx.font = font((px -= 2));
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(30,50,25,0.85)';
      ctx.strokeText(title, W / 2, 36);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(title, W / 2, 36);
    }
    const top = 64;
    // three or more cost lines: shrink the icon and tighten spacing so all of them fit
    const tight = lines.length >= 3;
    const step = tight ? 56 : 62;
    if (big) {
      if (tight) drawIcon(ctx, big, W / 2, top + 34, 64);
      else drawIcon(ctx, big, W / 2, top + (lines.length ? 64 : 110), lines.length ? 96 : 150);
    }
    const startY = big ? top + (tight ? 98 : 150) : top + 110 - (lines.length - 1) * 30;
    lines.forEach((l, i) => {
      const y = startY + i * step;
      // long numbers shrink until they fit next to their icon
      let px = 48;
      ctx.font = font(px);
      while (px > 24 && ctx.measureText(l.text).width > (l.wide ? W - 14 : 180)) ctx.font = font((px -= 2));
      const tw = ctx.measureText(l.text).width;
      const total = l.wide ? tw : 52 + 10 + tw;
      // (the text is centred at x0 + 62 + half its width)
      const x0 = W / 2 - total / 2 - (l.wide ? 62 : 0);
      if (!l.wide) drawIcon(ctx, l.icon, x0 + 26, y, 56);
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(30,50,25,0.85)';
      ctx.strokeText(l.text, x0 + 62 + tw / 2, y + 2);
      ctx.fillStyle = l.done ? '#9dff8a' : '#ffffff';
      ctx.fillText(l.text, x0 + 62 + tw / 2, y + 2);
    });
    // row of small icons: what this pad accepts
    if (accepts?.length) {
      const y = startY + lines.length * step + 6;
      const gap = Math.min(54, (W - 72) / Math.max(1, accepts.length - 1));
      const x0 = W / 2 - ((accepts.length - 1) * gap) / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.roundRect(x0 - 32, y - 28, (accepts.length - 1) * gap + 64, 56, 28);
      ctx.fill();
      accepts.forEach((ic, i) => drawIcon(ctx, ic, x0 + i * gap, y, 46));
    }
    this.tex.needsUpdate = true;
  }

  contains(x: number, z: number): boolean {
    const h = this.size / 2;
    const dx = x - this.x;
    const dz = z - this.z;
    const c = Math.cos(CAMERA_YAW);
    const s = Math.sin(CAMERA_YAW);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    return this.visible && Math.abs(lx) < h && Math.abs(lz) < h;
  }

  show(animate: boolean): void {
    this.visible = true;
    this.group.visible = true;
    this.hideT = -1;
    this.popT = animate ? 0 : 1;
  }

  hide(animate: boolean): void {
    this.visible = false;
    if (!animate) this.group.visible = false;
    else this.hideT = 0;
  }

  update(dt: number, time: number): void {
    if (this.hideT >= 0) {
      this.hideT += dt / 0.3;
      const s = Math.max(0.001, 1 - this.hideT);
      this.group.scale.setScalar(s * (1 + Math.sin(this.hideT * Math.PI) * 0.3));
      if (this.hideT >= 1) {
        this.group.visible = false;
        this.hideT = -1;
      }
      return;
    }
    if (!this.visible) return;
    if (this.popT < 1) this.popT = Math.min(1, this.popT + dt / 0.5);
    const occ = this.occupied ? 1 : 0;
    this.punch = Math.max(0, this.punch - dt * 5);
    const pulse = 1 + Math.sin(time * 4 + this.x) * 0.03 + occ * 0.06 + this.punch * 0.12 + (this.beckon ? 0.05 + Math.sin(time * 6) * 0.05 : 0);
    this.group.scale.setScalar(easeOutBack(this.popT) * pulse);
    this.ringMat.opacity = 0.75 + Math.sin(time * 5 + this.z) * 0.2 + occ * 0.1;
    this.fillMat.opacity = 0.32 + occ * 0.15;
    if (this.beckon !== this.gold) {
      this.gold = this.beckon;
      this.ringMat.color.set(this.gold ? 0xffd23f : this.color);
    }
    if (this.prog) {
      this.shownProgress += (this.progress - this.shownProgress) * damp(12, dt);
      this.prog.scale.z = Math.max(0.0001, clamp(this.shownProgress, 0, 1));
    }
  }
}
