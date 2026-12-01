// Vertex-animated robot crowds. tools/bake.ts samples the CC0 RobotExpressive
// (Quaternius) run / idle / punch cycles into frames that share one simplified
// topology. Each team owns one InstancedMesh per frame; every crowd of that
// team pushes its soldiers into the pool each frame, so hundreds of animated
// robots cost a few dozen draw calls.
import * as THREE from 'three';

export type Clip = 'Running' | 'Idle' | 'Punch';

export interface RobotData {
  V: number;
  index: Uint16Array;
  classes: Uint8Array;
  frames: Record<Clip, THREE.BufferGeometry[]>;
}

let DATA: RobotData | null = null;

export async function loadRobots(url: string): Promise<RobotData> {
  if (DATA) return DATA;
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as { V: number; I: number; clips: Record<Clip, number> };
  const pad4 = (n: number) => (n + 3) & ~3;
  let off = 4 + pad4(hl);
  const classes = new Uint8Array(buf.slice(off, off + header.V));
  off += pad4(header.V);
  const index = new Uint16Array(buf.slice(off, off + header.I * 2));
  off += pad4(header.I * 2);
  const frames = {} as Record<Clip, THREE.BufferGeometry[]>;
  const idx = new THREE.BufferAttribute(index, 1);
  for (const clip of ['Running', 'Idle', 'Punch'] as Clip[]) {
    frames[clip] = [];
    for (let f = 0; f < header.clips[clip]; f++) {
      const pos = new Float32Array(buf.slice(off, off + header.V * 12));
      off += header.V * 12;
      const g = new THREE.BufferGeometry();
      g.setIndex(idx);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      frames[clip].push(g);
    }
  }
  DATA = { V: header.V, index, classes, frames };
  return DATA;
}

export interface TeamStyle {
  main: number;
  trim: number;
  face: number;
}

export const TEAM_BLUE: TeamStyle = { main: 0x1f63ff, trim: 0x7fb0ff, face: 0x0f1a33 };
export const TEAM_RED: TeamStyle = { main: 0xf01a2c, trim: 0xff8a8a, face: 0x2a0d10 };

/** One team's set of instanced frame meshes. */
export class RobotPool {
  private meshes: Record<Clip, THREE.InstancedMesh[]>;
  private counts: Record<Clip, number[]>;
  private mat: THREE.MeshStandardMaterial;
  private m = new THREE.Matrix4();

  constructor(
    scene: THREE.Scene,
    data: RobotData,
    style: TeamStyle,
    cap: number,
  ) {
    const colors = new Float32Array(data.V * 3);
    const pal = [new THREE.Color(style.main), new THREE.Color(style.trim), new THREE.Color(style.face)];
    for (let i = 0; i < data.V; i++) {
      const c = pal[data.classes[i]] ?? pal[1];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const colorAttr = new THREE.BufferAttribute(colors, 3);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05 });
    this.meshes = {} as Record<Clip, THREE.InstancedMesh[]>;
    this.counts = {} as Record<Clip, number[]>;
    for (const clip of Object.keys(data.frames) as Clip[]) {
      this.meshes[clip] = data.frames[clip].map((src) => {
        // share index + position with the frame, add this team's colours
        const g = new THREE.BufferGeometry();
        g.setIndex(src.index);
        g.setAttribute('position', src.getAttribute('position'));
        g.setAttribute('normal', src.getAttribute('normal'));
        g.setAttribute('color', colorAttr);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
        const im = new THREE.InstancedMesh(g, this.mat, cap);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.castShadow = true;
        im.frustumCulled = false;
        im.count = 0;
        im.visible = false;
        scene.add(im);
        return im;
      });
      this.counts[clip] = this.meshes[clip].map(() => 0);
    }
  }

  frames(clip: Clip): number {
    return this.meshes[clip].length;
  }

  begin(): void {
    for (const clip of Object.keys(this.counts) as Clip[]) this.counts[clip].fill(0);
  }

  add(clip: Clip, frame: number, m: THREE.Matrix4): void {
    const im = this.meshes[clip][frame];
    const n = this.counts[clip][frame];
    if (n >= im.instanceMatrix.count) return;
    im.setMatrixAt(n, m);
    this.counts[clip][frame] = n + 1;
  }

  end(): void {
    for (const clip of Object.keys(this.meshes) as Clip[]) {
      this.meshes[clip].forEach((im, f) => {
        const n = this.counts[clip][f];
        im.count = n;
        im.visible = n > 0;
        if (n) {
          im.instanceMatrix.clearUpdateRanges();
          im.instanceMatrix.addUpdateRange(0, n * 16);
          im.instanceMatrix.needsUpdate = true;
        }
      });
    }
  }

  /** Scratch matrix for callers. */
  get matrix(): THREE.Matrix4 {
    return this.m;
  }
}
