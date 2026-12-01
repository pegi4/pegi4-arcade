// Celebration fireworks: rockets with ember trails that burst into glowing
// shells (peony, ring, willow, crackle). Rendered as one Points draw call
// with soft round sprites. Bigger shows also ask the scene to dim to dusk so
// the colors really pop.
import * as THREE from 'three';
import type { Sfx } from '../audio';

const enum K {
  Spark,
  Rocket,
  Ember,
  Flash,
}

type Shell = 'peony' | 'ring' | 'willow' | 'crackle' | 'double';

interface Spark {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number;
  r: number; g: number; b: number;
  drag: number; grav: number;
  kind: K;
  trail: number;
  shell: Shell;
  pal: number[];
  crackle: boolean;
  twinkle: boolean;
}

const PALETTES: number[][] = [
  [0xff3b6b, 0xffd166],
  [0x3fd0ff, 0xffffff],
  [0x7dffcf, 0xb14dff],
  [0xffbe0b, 0xff5a1f],
  [0xff2fb3, 0xff8cd9, 0xffffff],
  [0xa8ff3e, 0xfff23f],
  [0x6c7bff, 0x3fd0ff, 0xffffff],
  [0xff4040, 0xffffff, 0x4d8bff],
];
const GOLD = [0xffc65a, 0xffe7a0, 0xff9f2a];

const VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 96.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = pow(1.0 - d, 1.6);
    vec3 c = mix(vColor, vec3(1.0), smoothstep(0.45, 0.0, d) * 0.5);
    gl_FragColor = vec4(c, a * vAlpha);
    #include <colorspace_fragment>
  }
`;

export class Fireworks {
  private live: Spark[] = [];
  private pool: Spark[] = [];
  private queue: { t: number; x: number; z: number; shell: Shell; h: number }[] = [];
  private readonly cap: number;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private c = new THREE.Color();
  /** How dark the scene should get right now (0..1). */
  dusk = 0;
  private duskHold = 0;
  private duskWant = 0;
  /** Short bright pulse when a shell bursts (0..1). */
  flash = 0;

  constructor(scene: THREE.Scene, private sfx: Sfx, cap = 1800) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.geo = new THREE.BufferGeometry();
    const attr = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', attr(this.pos, 3));
    this.geo.setAttribute('aColor', attr(this.col, 3));
    this.geo.setAttribute('aSize', attr(this.size, 1));
    this.geo.setAttribute('aAlpha', attr(this.alpha, 1));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const pts = new THREE.Points(this.geo, this.mat);
    pts.frustumCulled = false;
    pts.renderOrder = 8;
    scene.add(pts);
  }

  /** Pixels per world unit at distance 1 (drawing-buffer height / (2·tan(fov/2))). */
  setViewport(bufferHeight: number, fovDeg: number): void {
    this.mat.uniforms.uScale.value = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  get busy(): boolean {
    return this.live.length > 0 || this.queue.length > 0;
  }

  /**
   * A show of rockets around (cx, cz). `power` 1 = a few pops, 4 = grand finale.
   * The camera looks toward −(sin yaw, cos yaw), so shells go up "behind" the
   * focus point where they fill the top of the screen.
   */
  show(cx: number, cz: number, yaw: number, power: number): void {
    const n = [0, 3, 6, 10, 22][Math.max(1, Math.min(4, power))];
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const start = this.queue.length ? this.queue[this.queue.length - 1].t + 0.25 : 0;
    let t = start;
    for (let i = 0; i < n; i++) {
      const finale = power >= 4 && i >= n - 8;
      const ahead = 2.5 + Math.random() * 5;
      const side = (Math.random() - 0.5) * 11;
      const shells: Shell[] = power >= 3 ? ['peony', 'ring', 'willow', 'crackle', 'double'] : ['peony', 'ring', 'crackle', 'peony'];
      this.queue.push({
        t,
        x: cx + fx * ahead + rx * side,
        z: cz + fz * ahead + rz * side,
        shell: finale && Math.random() < 0.5 ? 'willow' : shells[(Math.random() * shells.length) | 0],
        h: 6.5 + Math.random() * 3.5,
      });
      t += finale ? 0.09 + Math.random() * 0.08 : 0.22 + Math.random() * 0.3;
    }
    if (this.queue.length > 40) this.queue.splice(0, this.queue.length - 40);
    const want = power >= 4 ? 1 : power === 3 ? 0.85 : power === 2 ? 0.6 : 0.3;
    this.duskWant = Math.max(this.duskWant, want);
    this.duskHold = Math.max(this.duskHold, t - start + 2.6);
  }

  private spawn(): Spark | null {
    if (this.live.length >= this.cap) return null;
    const p = this.pool.pop() ?? ({} as Spark);
    p.trail = 0;
    p.crackle = false;
    p.twinkle = false;
    p.shell = 'peony';
    p.pal = GOLD;
    this.live.push(p);
    return p;
  }

  private setColor(p: Spark, hex: number): void {
    this.c.set(hex);
    p.r = this.c.r;
    p.g = this.c.g;
    p.b = this.c.b;
  }

  private launch(x: number, z: number, shell: Shell, h: number): void {
    const p = this.spawn();
    if (!p) return;
    const flight = 1.0 + Math.random() * 0.25;
    const g = 5;
    p.kind = K.Rocket;
    p.x = x + (Math.random() - 0.5) * 0.6;
    p.y = 0.3;
    p.z = z + (Math.random() - 0.5) * 0.6;
    // reach height h at apex time = flight: vy = g·flight, h = vy²/2g
    const vy = Math.max(g * flight, Math.sqrt(2 * g * (h - 0.3)));
    p.vx = (Math.random() - 0.5) * 0.8;
    p.vz = (Math.random() - 0.5) * 0.8;
    p.vy = vy;
    p.grav = g;
    p.drag = 0;
    p.life = p.max = vy / g;
    p.size = 0.55;
    this.setColor(p, 0xfff1c4);
    p.shell = shell;
    p.pal = shell === 'willow' ? GOLD : PALETTES[(Math.random() * PALETTES.length) | 0];
    this.sfx.fwLaunch();
  }

  private explode(r: Spark): void {
    const { x, y, z, shell, pal } = r;
    const f = this.spawn();
    if (f) {
      f.kind = K.Flash;
      f.x = x; f.y = y; f.z = z;
      f.vx = f.vy = f.vz = 0;
      f.grav = 0; f.drag = 0;
      f.life = f.max = 0.16;
      f.size = 6;
      this.setColor(f, 0xffffff);
    }
    this.flash = Math.min(1, this.flash + 0.55);
    this.sfx.fwBoom(shell === 'crackle');
    const ring = shell === 'ring';
    const willow = shell === 'willow';
    const count = willow ? 80 : ring ? 64 : shell === 'double' ? 90 : 100;
    const speed = willow ? 8.5 : 11 + Math.random() * 2.5;
    // random plane for rings
    const ax = new THREE.Vector3(Math.random() - 0.5, 1.2, Math.random() - 0.5).normalize();
    const u = new THREE.Vector3(1, 0, 0).cross(ax).normalize();
    const v = ax.clone().cross(u);
    for (let i = 0; i < count; i++) {
      const p = this.spawn();
      if (!p) break;
      let dx: number, dy: number, dz: number;
      if (ring) {
        const a = (i / count) * Math.PI * 2;
        dx = u.x * Math.cos(a) + v.x * Math.sin(a);
        dy = u.y * Math.cos(a) + v.y * Math.sin(a);
        dz = u.z * Math.cos(a) + v.z * Math.sin(a);
      } else {
        // uniform on a sphere
        const zz = Math.random() * 2 - 1;
        const a = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - zz * zz);
        dx = s * Math.cos(a);
        dy = zz;
        dz = s * Math.sin(a);
      }
      const inner = shell === 'double' && i % 2 === 0;
      const sp = speed * (ring ? 1 : 0.85 + Math.random() * 0.25) * (inner ? 0.5 : 1);
      p.kind = K.Spark;
      p.x = x; p.y = y; p.z = z;
      p.vx = dx * sp;
      p.vy = dy * sp + 0.6;
      p.vz = dz * sp;
      p.drag = willow ? 2.1 : 1.7;
      p.grav = willow ? 2.4 : 3.2;
      p.life = p.max = (willow ? 2.6 : 1.4) * (0.8 + Math.random() * 0.4);
      p.size = willow ? 0.42 : 0.52;
      p.trail = willow ? Math.random() * 0.05 : -1;
      p.crackle = shell === 'crackle';
      p.twinkle = !willow && Math.random() < 0.5;
      p.pal = pal;
      this.setColor(p, inner ? pal[pal.length - 1] : pal[i % pal.length]);
    }
  }

  private ember(x: number, y: number, z: number, r: number, g: number, b: number, life = 0.45, size = 0.24): void {
    const e = this.spawn();
    if (!e) return;
    e.kind = K.Ember;
    e.x = x + (Math.random() - 0.5) * 0.06;
    e.y = y;
    e.z = z + (Math.random() - 0.5) * 0.06;
    e.vx = (Math.random() - 0.5) * 0.4;
    e.vy = -0.3 - Math.random() * 0.4;
    e.vz = (Math.random() - 0.5) * 0.4;
    e.drag = 1;
    e.grav = 1.2;
    e.life = e.max = life * (0.6 + Math.random() * 0.6);
    e.size = size;
    e.r = r; e.g = g; e.b = b;
  }

  update(dt: number): void {
    // launch queued rockets
    if (this.queue.length) {
      for (const q of this.queue) q.t -= dt;
      while (this.queue.length && this.queue[0].t <= 0) {
        const q = this.queue.shift()!;
        this.launch(q.x, q.z, q.shell, q.h);
      }
    }
    // dusk envelope
    this.duskHold -= dt;
    if (this.duskHold <= 0) this.duskWant = 0;
    const k = 1 - Math.exp(-(this.duskWant > this.dusk ? 3 : 1.2) * dt);
    this.dusk += (this.duskWant - this.dusk) * k;
    this.flash = Math.max(0, this.flash - dt * 4);

    const live = this.live;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.life -= dt;
      if (p.life <= 0) {
        live[i] = live[live.length - 1];
        live.pop();
        this.pool.push(p);
        if (p.kind === K.Rocket) this.explode(p);
        else if (p.kind === K.Spark && p.crackle && Math.random() < 0.55) {
          for (let j = 0; j < 2; j++) this.ember(p.x, p.y, p.z, 1, 1, 0.85, 0.14, 0.6);
          this.sfx.fwCrackle();
        }
        continue;
      }
      const d = p.drag ? Math.exp(-p.drag * dt) : 1;
      p.vx *= d;
      p.vy = p.vy * d - p.grav * dt;
      p.vz *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === K.Rocket) {
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.018;
          this.ember(p.x, p.y, p.z, 1, 0.75, 0.35, 0.5, 0.3);
        }
      } else if (p.kind === K.Spark && p.trail >= 0) {
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.06;
          this.ember(p.x, p.y, p.z, p.r, p.g * 0.85, p.b * 0.6, 0.8, 0.26);
        }
      }
    }

    let n = 0;
    for (const p of live) {
      const t = p.life / p.max;
      const age = p.max - p.life;
      let a: number;
      let s = p.size;
      let r = p.r, g = p.g, b = p.b;
      switch (p.kind) {
        case K.Flash:
          a = t * 0.55;
          s = p.size * (1.4 - t * 0.6);
          break;
        case K.Rocket:
          a = 1;
          break;
        case K.Ember:
          a = t * 0.8;
          s = p.size * (0.5 + t * 0.5);
          break;
        default: {
          a = Math.min(1, t * 2.2);
          if (p.twinkle && t < 0.45 && Math.random() < 0.45) a *= 0.15;
          // white-hot at birth, cooling to its color
          const hot = Math.max(0, 1 - age / 0.18);
          r += (1 - r) * hot;
          g += (1 - g) * hot;
          b += (1 - b) * hot;
          s = p.size * (0.6 + 0.4 * t + hot * 0.6);
        }
      }
      const o = n * 3;
      this.pos[o] = p.x;
      this.pos[o + 1] = p.y;
      this.pos[o + 2] = p.z;
      this.col[o] = r;
      this.col[o + 1] = g;
      this.col[o + 2] = b;
      this.size[n] = s;
      this.alpha[n] = a;
      n++;
    }
    this.geo.setDrawRange(0, n);
    if (n) {
      for (const name of ['position', 'aColor', 'aSize', 'aAlpha']) {
        const at = this.geo.getAttribute(name) as THREE.BufferAttribute;
        at.clearUpdateRanges();
        at.addUpdateRange(0, n * at.itemSize);
        at.needsUpdate = true;
      }
    }
  }
}
