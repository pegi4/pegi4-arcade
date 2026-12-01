// Renderer + post-processing: ACES tone mapping, studio environment
// reflections for glossy materials, MSAA, and bloom on anything bright
// (gate text, tracers, sparks). Quality steps down automatically on slow
// devices: bloom off → MSAA off → lower pixel ratio.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export class Gfx {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  private target: THREE.WebGLRenderTarget;
  private dpr: number;
  private maxDpr: number;
  private slowT = 0;
  private fastT = 0;
  private avg = 1 / 60;
  /** Best recent frame interval: tells a 30 Hz-capped display apart from a slow GPU. */
  private base = 1 / 60;
  private clock = 0;
  private upAt = -1e9;
  /** Highest level this device has shown it can hold. */
  private cap = 3;
  onResize?: () => void;
  /** 3 = everything, 2 = no bloom, 1 = no MSAA, 0 = low resolution. */
  level = 3;
  private w = 1;
  private h = 1;

  constructor(
    container: HTMLElement,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = this.maxDpr;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    // studio-style reflections make the plastic robots and gates look glossy
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, this.target);
    this.composer.addPass(new RenderPass(scene, camera));
    // only HDR emissives (gate numbers, tracers, sparks) cross the threshold
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.5, 2.3);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(w, h);
    // bloom at half resolution is plenty and much cheaper
    this.bloom.resolution.set((w * this.dpr) / 2, (h * this.dpr) / 2);
    this.onResize?.();
  }

  get pixelRatio(): number {
    return this.dpr;
  }

  render(dt: number): void {
    if (this.level >= 2) this.composer.render(dt);
    else {
      // cheapest path: straight to screen (tone mapping still applies)
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
    this.adapt(dt);
  }

  private adapt(dt: number): void {
    this.clock += dt;
    this.avg += (dt - this.avg) * 0.05;
    // rolling minimum that slowly relaxes: ~1/60 on normal displays, ~1/30 when the browser caps rAF
    if (dt < this.base) this.base = dt;
    else this.base += (dt - this.base) * 0.002;
    const slow = Math.max(1 / 42, this.base * 1.25);
    const fast = Math.min(1 / 50, this.base * 1.08);
    if (this.avg > slow) {
      this.slowT += dt;
      this.fastT = 0;
    } else if (this.avg < fast) {
      this.fastT += dt;
      this.slowT = 0;
    } else {
      this.slowT = 0;
      this.fastT = 0;
    }
    if (this.slowT > 2.5 && this.level > 0) {
      // a step up that didn't hold: never try that level again this session
      if (this.clock - this.upAt < 20) this.cap = this.level - 1;
      this.setLevel(this.level - 1);
    } else if (this.fastT > 12 && this.level < this.cap) {
      this.upAt = this.clock;
      this.setLevel(this.level + 1);
    }
  }

  private setLevel(l: number): void {
    this.level = l;
    this.avg = this.base;
    this.slowT = 0;
    this.fastT = 0;
    this.bloom.enabled = l >= 3;
    this.target.samples = l >= 2 ? 4 : 0;
    const want = l >= 1 ? this.maxDpr : Math.max(1, this.maxDpr * 0.7);
    if (want !== this.dpr) {
      this.dpr = want;
      this.resize(this.w, this.h);
    }
    // the composer is skipped below level 2, so tone mapping must happen on the canvas
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }

  dispose(): void {
    this.composer.dispose();
    this.target.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
