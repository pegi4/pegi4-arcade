// Swarm Surge: steer a squad down the road, grow it through math gates,
// shoot down blocks and barricades, clash with red hordes, beat the boss and
// climb the multiplier ladder.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BULLET, TRACK, UNIT, UPGRADES, bulletDmg, fireRate, incomeMul, meleeDmg, squadFireRate, startSquad, upgradeCost, type UpgradeId } from './config';
import { Sfx } from './audio';
import { Particles } from './fx/particles';
import { Fireworks } from './fx/fireworks';
import { HudStore, loadSave, writeSave, type HudUpgrade, type Phase, type SaveData } from './state';
import { applyOp, isGood, makeLevel, opText, type BlockDef, type BossDef, type GateDef, type GateSide, type HordeDef, type LevelDef, type WallDef } from './level';
import { Crowd } from './units';
import { RobotPool, TEAM_BLUE, TEAM_RED, loadRobots, type RobotData } from './robots';
import { Text3D } from './text3d';
import { Gfx } from './gfx';
import { LADDER_STEP, World, skyTexture } from './world';

interface GatePanel {
  panel: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  text: Text3D;
}
interface GateRt {
  def: GateDef;
  group: THREE.Group;
  panels: [GatePanel, GatePanel];
  sides: [GateSide, GateSide];
  hits: [number, number];
  used: boolean;
  flash: [number, number];
  pop: [number, number];
}
interface BlockRt {
  def: BlockDef;
  mesh: THREE.Group;
  label: Text3D;
  hpText: Text3D;
  hp: number;
  d: number;
  h: number;
  dead: boolean;
  passed: boolean;
  shake: number;
}
interface HordeRt {
  def: HordeDef;
  crowd: Crowd;
  active: boolean;
  dead: boolean;
  acc: number;
  clash: number;
  sized: boolean;
}
interface WallRt {
  def: WallDef;
  group: THREE.Group;
  hpText: Text3D;
  hp: number;
  dead: boolean;
  passed: boolean;
  shake: number;
  scaled: boolean;
}
interface BossRt {
  def: BossDef;
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  anim: string;
  mats: THREE.MeshStandardMaterial[];
  hp: number;
  max: number;
  kill: number;
  x: number;
  z: number;
  dead: boolean;
  active: boolean;
  acc: number;
  hit: number;
  t: number;
  deadT: number;
}
interface Bullet {
  x: number;
  z: number;
  life: number;
}

const DUSK_FOG = new THREE.Color(0x2b2558);
const FOG_DAY = new THREE.Color(0xffe1b8);
const HEMI_DAY = new THREE.Color(0xcfe8ff);
const HEMI_DUSK = new THREE.Color(0x8f86ff);

/** Materials and geometries shared by every level (never disposed per level). */
const SHARED = new Set<object>();
function keep<T extends object>(o: T): T {
  SHARED.add(o);
  return o;
}
const MAT = {
  textWhite: keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.12 })),
  textGold: keep(new THREE.MeshStandardMaterial({ color: 0xfff3c4, roughness: 0.22, emissive: 0xffb000, emissiveIntensity: 0.35 })),
  textDark: keep(new THREE.MeshStandardMaterial({ color: 0x14213d, roughness: 0.4 })),
  pillar: keep(new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.25, metalness: 0.05 })),
  tile: keep(new THREE.MeshStandardMaterial({ color: 0x2f7bff, roughness: 0.22, metalness: 0.05 })),
  crate: keep(new THREE.MeshStandardMaterial({ color: 0xffbf1f, roughness: 0.26, metalness: 0.35 })),
  strap: keep(new THREE.MeshStandardMaterial({ color: 0xb36b00, roughness: 0.4, metalness: 0.4 })),
  concrete: keep(new THREE.MeshStandardMaterial({ color: 0x8b929c, roughness: 0.85 })),
  plate: keep(new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.35, metalness: 0.2 })),
  hazardPost: keep(new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.35, metalness: 0.2 })),
  bullet: keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 0.8) })),
};
const GOOD = { color: new THREE.Color(0x1660ff), emissive: new THREE.Color(0x0b46e0) };
const BAD = { color: new THREE.Color(0xf0203f), emissive: new THREE.Color(0xd00a24) };

let HAZARD: THREE.CanvasTexture | null = null;
function hazardTexture(): THREE.CanvasTexture {
  if (HAZARD) return HAZARD;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const x = c.getContext('2d')!;
  x.fillStyle = '#1d1f24';
  x.fillRect(0, 0, 256, 32);
  x.fillStyle = '#ffc21a';
  for (let i = -32; i < 256 + 32; i += 32) {
    x.beginPath();
    x.moveTo(i, 32);
    x.lineTo(i + 16, 32);
    x.lineTo(i + 32, 0);
    x.lineTo(i + 16, 0);
    x.fill();
  }
  HAZARD = new THREE.CanvasTexture(c);
  HAZARD.colorSpace = THREE.SRGBColorSpace;
  HAZARD.wrapS = THREE.RepeatWrapping;
  HAZARD.repeat.set(4, 1);
  return keep(HAZARD);
}

interface Assets {
  robots: RobotData;
  boss: GLTF;
  bossH: number;
}

export class Game {
  gfx: Gfx;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(52, 1, 0.5, 260);
  sfx = new Sfx();
  particles: Particles;
  fireworks: Fireworks;
  save: SaveData;
  phase: Phase = 'menu';

  private container: HTMLElement;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private duskKey = -1;
  private raf = 0;
  private last = 0;
  private time = 0;
  private running = false;
  private blue: RobotPool;
  private red: RobotPool;

  private lvl!: LevelDef;
  private world: World | null = null;
  private squad!: Crowd;
  private gates: GateRt[] = [];
  private blocks: BlockRt[] = [];
  private hordes: HordeRt[] = [];
  private walls: WallRt[] = [];
  private boss: BossRt | null = null;
  private bullets: Bullet[] = [];
  private bulletMesh: THREE.InstancedMesh;
  private fireAcc = 0;
  private targetX = 0;
  private speedMul = 1;
  private ladderI = 0;
  private ladderN = 0;
  private stepCosts: number[] = [];
  private mult = 1;
  private shakeT = 0;
  private phaseT = 0;
  private camPos = new THREE.Vector3(0, 14, 12);
  private camLook = new THREE.Vector3(0, 0, -6);
  private tmp = new THREE.Vector3();
  private lookTmp = new THREE.Vector3();
  private m = new THREE.Matrix4();

  // DOM tags over crowds
  private tagLayer: HTMLDivElement;
  private tags = new Map<string, HTMLDivElement>();
  private tagSeen = new Set<string>();
  private lastSquadCount = -1;

  // input
  private dragging = false;
  private dragId = -1;
  private menuAt = 0;
  private dragX0 = 0;
  private dragBase = 0;

  /** Load models, then build the game. */
  static async create(container: HTMLElement, hud: HudStore): Promise<Game> {
    const base = import.meta.env.BASE_URL;
    const [robots, boss] = await Promise.all([loadRobots(`${base}models/robot.bin`), new GLTFLoader().loadAsync(`${base}models/robot.glb`)]);
    const box = new THREE.Box3().setFromObject(boss.scene);
    return new Game(container, hud, { robots, boss, bossH: box.max.y - box.min.y });
  }

  private constructor(
    container: HTMLElement,
    public hud: HudStore,
    private assets: Assets,
  ) {
    this.container = container;
    this.gfx = new Gfx(container, this.scene, this.camera);
    // keep firework sprite sizes right when adaptive quality changes the pixel ratio
    this.gfx.onResize = () => this.fireworks?.setViewport(this.gfx.renderer.domElement.height, this.camera.fov);

    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(FOG_DAY.getHex(), 42, 120);
    this.hemi = new THREE.HemisphereLight(HEMI_DAY.getHex(), 0xd09a6a, 0.85);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.5);
    this.sun.castShadow = true;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    this.sun.shadow.mapSize.set(mobile ? 1536 : 2048, mobile ? 1536 : 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -15;
    sc.right = 15;
    sc.top = 24;
    sc.bottom = -20;
    sc.near = 1;
    sc.far = 90;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target);

    this.blue = new RobotPool(this.scene, assets.robots, TEAM_BLUE, UNIT.squadVis + 40);
    this.red = new RobotPool(this.scene, assets.robots, TEAM_RED, UNIT.hordeVis * 3);

    this.particles = new Particles(this.scene, 900);
    this.fireworks = new Fireworks(this.scene, this.sfx);

    const bg = new THREE.CapsuleGeometry(0.055, 0.5, 2, 6);
    bg.rotateX(Math.PI / 2);
    this.bulletMesh = new THREE.InstancedMesh(bg, MAT.bullet, 240);
    this.bulletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bulletMesh.frustumCulled = false;
    this.bulletMesh.count = 0;
    this.scene.add(this.bulletMesh);

    this.tagLayer = document.createElement('div');
    this.tagLayer.className = 'tags';
    container.appendChild(this.tagLayer);

    this.save = loadSave();
    this.sfx.muted = this.save.muted;
    this.hud.set({ muted: this.save.muted });

    window.addEventListener('resize', this.resize);
    window.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVis);
    this.resize();
    (window as unknown as { __game: Game }).__game = this;
    this.buildLevel();
  }

  // ---------------------------------------------------------------- lifecycle

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVis);
    this.gfx.dispose();
    this.tagLayer.remove();
  }

  private onVis = () => {
    if (document.hidden) {
      this.sfx.suspend();
      this.stop();
    } else {
      this.sfx.resume();
      this.start();
    }
  };

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / h;
    this.camera.aspect = aspect;
    // portrait: keep the whole road width in view
    this.camera.fov = aspect < 1 ? Math.min(72, (52 / Math.max(0.62, aspect)) * 0.62 + 12) : 46;
    this.camera.updateProjectionMatrix();
    this.gfx.resize(w, h);
  };

  private frame = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt <= 0) dt = 1 / 60;
    this.update(dt);
    this.gfx.render(dt);
  };

  // ---------------------------------------------------------------- input

  private onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest?.('[data-ui]')) return;
    this.sfx.unlock();
    // newest finger takes over, re-based on its own position (no jump)
    this.dragging = true;
    this.dragId = e.pointerId;
    this.dragX0 = e.clientX;
    this.dragBase = this.targetX;
    // ignore the tail of a double-tap on NEXT / TRY AGAIN
    if (this.phase === 'menu' && performance.now() - this.menuAt > 400) this.begin();
  };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.dragId) return;
    const w = this.container.clientWidth || window.innerWidth;
    const span = TRACK.halfW * 2 * 1.35;
    this.targetX = this.dragBase + ((e.clientX - this.dragX0) / w) * span;
    this.clampTarget();
  };
  private onUp = (e: PointerEvent) => {
    if (e.pointerId === this.dragId) this.dragging = false;
  };
  private onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.('[data-ui], button')) return;
    if (e.key === 'ArrowLeft' || e.key === 'a') this.targetX -= 0.9;
    else if (e.key === 'ArrowRight' || e.key === 'd') this.targetX += 0.9;
    else if ((e.key === ' ' || e.key === 'Enter') && this.phase === 'menu') {
      e.preventDefault();
      this.begin();
    }
    this.clampTarget();
  };
  private clampTarget(): void {
    const lim = Math.max(0.2, TRACK.halfW - this.squad.radius * 0.75);
    this.targetX = Math.max(-lim, Math.min(lim, this.targetX));
  }

  // ---------------------------------------------------------------- level build

  private clearLevel(): void {
    this.world?.dispose();
    this.world = null;
    for (const g of this.gates) this.disposeGroup(g.group);
    for (const b of this.blocks) this.disposeGroup(b.mesh);
    for (const h of this.hordes) h.crowd.dispose();
    for (const w of this.walls) this.disposeGroup(w.group);
    if (this.boss) {
      this.boss.mixer.stopAllAction();
      this.boss.mats.forEach((m) => m.dispose());
      this.boss.group.removeFromParent();
    }
    this.squad?.dispose();
    this.gates = [];
    this.blocks = [];
    this.hordes = [];
    this.walls = [];
    this.boss = null;
    this.clearBullets();
    for (const t of this.tags.values()) t.remove();
    this.tags.clear();
  }

  private disposeGroup(o: THREE.Object3D): void {
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      if (!SHARED.has(m.geometry) && !m.geometry.userData.glyph) m.geometry.dispose();
      const mat = m.material as THREE.Material;
      if (!SHARED.has(mat)) mat.dispose();
    });
    o.removeFromParent();
  }

  buildLevel(): void {
    this.clearLevel();
    this.lvl = makeLevel(this.save);
    this.world = new World(this.scene, this.lvl);
    this.squad = new Crowd(this.blue, UNIT.squadVis, -1, (x, z) => this.deathPuff(x, z, 0x2f7bff));
    this.squad.x = 0;
    this.squad.z = 0;
    this.squad.setCount(startSquad(this.save.upgrades.squad));
    this.squad.running = false;
    this.targetX = 0;
    this.speedMul = 1;
    this.ladderI = 0;
    this.mult = 1;
    this.fireAcc = 0;
    this.phase = 'menu';
    this.phaseT = 0;
    for (const it of this.lvl.items) {
      if (it.kind === 'gate') this.addGate(it);
      else if (it.kind === 'block') this.addBlock(it);
      else if (it.kind === 'horde') this.addHorde(it);
      else if (it.kind === 'wall') this.addWall(it);
      else this.addBoss(it);
    }
    this.camPos.set(0, 14, 12);
    this.camLook.set(0, 0, -6);
    this.syncHud(true);
    this.hud.set({ phase: 'menu', result: null, boss: null, progress: 0 });
  }

  /** Recolour / relabel one gate panel. */
  private drawGate(g: GateRt, side: number): void {
    const s = g.sides[side];
    const p = g.panels[side];
    const pal = isGood(s) ? GOOD : BAD;
    p.mat.color.copy(pal.color);
    p.mat.emissive.copy(pal.emissive);
    p.text.set(opText(s));
  }

  private addGate(def: GateDef): void {
    const half = TRACK.halfW;
    const group = new THREE.Group();
    group.position.z = def.z;
    for (const x of [-half, 0, half]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.34, 2.9, 0.34, 2, 0.1), MAT.pillar);
      post.position.set(x, 1.45, 0);
      post.castShadow = true;
      group.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 10), MAT.pillar);
      cap.position.set(x, 2.98, 0);
      cap.castShadow = true;
      group.add(cap);
    }
    const sides: [GateSide, GateSide] = [{ ...def.left }, { ...def.right }];
    const panels = [0, 1].map((i) => {
      const mat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.8, roughness: 0.08, metalness: 0.1, emissiveIntensity: 0.45, depthWrite: false });
      const panel = new THREE.Mesh(new RoundedBoxGeometry(half - 0.36, 2.15, 0.12, 2, 0.06), mat);
      const cx = (i === 0 ? -1 : 1) * half * 0.5;
      panel.position.set(cx, 1.5, 0);
      panel.renderOrder = 2;
      group.add(panel);
      const text = new Text3D(MAT.textWhite, 1.4);
      text.position.set(cx, 1.5, 0.14);
      text.scale.z = 0.6;
      group.add(text);
      return { panel, mat, text } as GatePanel;
    }) as [GatePanel, GatePanel];
    this.scene.add(group);
    const g: GateRt = { def, group, panels, sides, hits: [0, 0], used: false, flash: [0, 0], pop: [0, 0] };
    this.drawGate(g, 0);
    this.drawGate(g, 1);
    this.gates.push(g);
  }

  private drawBlock(b: BlockRt): void {
    b.label.set(`+${b.def.reward}`);
    b.hpText.set(String(Math.max(0, Math.ceil(b.hp))));
  }

  private addBlock(def: BlockDef): void {
    const crate = def.style === 'crate';
    const h = crate ? 1.45 : 0.72;
    const d = crate ? 2 : 1.7;
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(def.w, h, d, 3, crate ? 0.14 : 0.12), crate ? MAT.crate : MAT.tile);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    mesh.add(body);
    if (crate) {
      for (const sx of [-0.32, 0.32]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.22, h + 0.04, d + 0.04), MAT.strap);
        strap.position.set(sx * def.w, h / 2, 0);
        mesh.add(strap);
      }
    }
    const label = new Text3D(crate ? MAT.textGold : MAT.textWhite, crate ? 0.95 : 0.72);
    label.position.set(0, h + (crate ? 0.62 : 0.45), d * 0.12);
    label.rotation.x = -0.32;
    label.scale.z = 0.7;
    mesh.add(label);
    const hpText = new Text3D(MAT.textDark, crate ? 0.42 : 0.34);
    hpText.rotation.x = -Math.PI / 2;
    hpText.position.set(0, h + 0.01, d * 0.3);
    hpText.scale.z = 0.3;
    mesh.add(hpText);
    mesh.position.set(def.x, 0, def.z);
    this.scene.add(mesh);
    const b: BlockRt = { def, mesh, label, hpText, hp: def.hp, d, h, dead: false, passed: false, shake: 0 };
    this.drawBlock(b);
    this.blocks.push(b);
  }

  private addHorde(def: HordeDef): void {
    const crowd = new Crowd(this.red, UNIT.hordeVis, 1, (x, z) => this.deathPuff(x, z, 0xff3b3b));
    crowd.x = def.x;
    crowd.z = def.z;
    crowd.running = false;
    crowd.setCount(def.count, def.x, def.z);
    // snap into formation
    for (const u of crowd.units) {
      u.x = def.x + (Math.random() - 0.5) * 0.01;
      u.z = def.z;
    }
    this.hordes.push({ def, crowd, active: false, dead: false, acc: 0, clash: 0, sized: false });
  }

  private drawWall(w: WallRt): void {
    w.hpText.set(String(Math.max(0, Math.ceil(w.hp))));
  }

  private addWall(def: WallDef): void {
    const half = TRACK.halfW;
    const group = new THREE.Group();
    group.position.set(0, 0, def.z);
    const box = new THREE.Mesh(new RoundedBoxGeometry(half * 2 - 0.2, 1.7, 0.8, 2, 0.08), MAT.concrete);
    box.position.y = 0.85;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
    const hz = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.5 });
    for (const y of [0.22, 1.5]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 - 0.4, 0.3), hz);
      band.position.set(0, y, 0.41);
      group.add(band);
    }
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.45, 2.1, 0.95, 2, 0.08), MAT.hazardPost);
      post.position.set(sx * (half - 0.15), 1.05, 0);
      post.castShadow = true;
      group.add(post);
    }
    const plate = new THREE.Mesh(new RoundedBoxGeometry(2.3, 0.95, 0.08, 2, 0.12), MAT.plate);
    plate.position.set(0, 0.86, 0.42);
    group.add(plate);
    const hpText = new Text3D(MAT.textWhite, 0.95);
    hpText.position.set(0, 0.88, 0.47);
    hpText.scale.z = 0.5;
    group.add(hpText);
    this.scene.add(group);
    const w: WallRt = { def, group, hpText, hp: def.hp, dead: false, passed: false, shake: 0, scaled: false };
    this.drawWall(w);
    this.walls.push(w);
  }

  private addBoss(def: BossDef): void {
    const src = this.assets.boss;
    const g = SkeletonUtils.clone(src.scene) as THREE.Group;
    const mats: THREE.MeshStandardMaterial[] = [];
    g.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const old = mesh.material as THREE.MeshStandardMaterial;
      const m = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.15 });
      if (old.name === 'Main') m.color.setHex(0xd8192a);
      else if (old.name === 'Black') {
        m.color.setHex(0x2a0a0e);
        m.emissive.setHex(0xffc21a);
        m.emissiveIntensity = 0.0;
      } else m.color.setHex(0x2a2c34);
      m.name = old.name;
      mesh.material = m;
      mats.push(m);
    });
    const scale = 3.4 / this.assets.bossH;
    g.scale.setScalar(scale);
    g.position.set(0, 0, def.z);
    this.scene.add(g);
    const mixer = new THREE.AnimationMixer(g);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const name of ['Idle', 'Walking', 'Punch', 'Death']) {
      const clip = THREE.AnimationClip.findByName(src.animations, name);
      if (clip) actions[name] = mixer.clipAction(clip);
    }
    if (actions.Death) {
      actions.Death.setLoop(THREE.LoopOnce, 1);
      actions.Death.clampWhenFinished = true;
    }
    actions.Idle?.play();
    this.boss = { def, group: g, mixer, actions, anim: 'Idle', mats, hp: def.hp, max: def.hp, kill: def.kill, x: 0, z: def.z, dead: false, active: false, acc: 0, hit: 0, t: 0, deadT: 0 };
  }

  private bossAnim(name: string): void {
    const bo = this.boss;
    if (!bo || bo.anim === name || !bo.actions[name]) return;
    const prev = bo.actions[bo.anim];
    const next = bo.actions[name];
    next.reset().play();
    if (prev) next.crossFadeFrom(prev, 0.25, false);
    bo.anim = name;
  }

  // ---------------------------------------------------------------- flow

  private begin(): void {
    if (this.phase !== 'menu') return;
    this.phase = 'run';
    this.squad.running = true;
    this.sfx.horn();
    this.hud.set({ phase: 'run' });
  }

  next(): void {
    this.buildLevel();
    this.menuAt = performance.now();
  }

  toggleMute(): void {
    this.save.muted = !this.save.muted;
    this.sfx.setMuted(this.save.muted);
    writeSave(this.save);
    this.hud.set({ muted: this.save.muted });
  }

  buyUpgrade(id: UpgradeId): void {
    if (this.phase !== 'menu') return;
    const def = UPGRADES.find((u) => u.id === id)!;
    const lv = this.save.upgrades[id];
    const cost = upgradeCost(def, lv);
    if (lv >= def.max || this.save.coins < cost) {
      this.sfx.deny();
      return;
    }
    this.save.coins -= cost;
    this.save.upgrades[id]++;
    writeSave(this.save);
    this.sfx.upgrade();
    if (id === 'squad') {
      this.squad.setCount(startSquad(this.save.upgrades.squad), this.squad.x, this.squad.z + 3);
      this.particles.burst(this.squad.x, 0.6, this.squad.z, { count: 26, color: [0x6ec6ff, 0xffffff, 0xffe14a], speed: 4, up: 6, size: 0.12 });
    } else this.particles.burst(this.squad.x, 0.8, this.squad.z, { count: 20, color: [0xffe14a, 0xffffff], speed: 3, up: 5, size: 0.11 });
    // the layout scales with your upgrades, so rebuild the (not yet started) level
    this.buildLevelKeepCamera();
    this.syncHud(true);
  }

  private buildLevelKeepCamera(): void {
    const cp = this.camPos.clone();
    const cl = this.camLook.clone();
    this.buildLevel();
    this.camPos.copy(cp);
    this.camLook.copy(cl);
  }

  private win(): void {
    if (this.phase === 'won' || this.phase === 'lost') return;
    this.phase = 'won';
    this.squad.running = false;
    this.clearBullets();
    const coins = Math.round((this.lvl.coins + this.ladderN * 0.5) * this.mult * incomeMul(this.save.upgrades.income));
    this.save.coins += coins;
    this.save.best = Math.max(this.save.best, this.save.level);
    this.save.level++;
    writeSave(this.save);
    this.sfx.jackpot();
    this.sfx.unlock2();
    this.shake(0.5);
    this.fireworks.show(this.squad.x, this.squad.z - 4, 0, this.mult >= 3 ? 4 : this.mult >= 2 ? 3 : 2);
    for (let i = 0; i < 4; i++) {
      setTimeout(() => this.particles.burst(this.squad.x, 1.5, this.squad.z, { count: 40, color: [0xffc93c, 0xffe27a, 0xffffff, 0x7ae582], speed: 7, up: 10, size: 0.16, life: 1.4, gravity: 12 }), i * 140);
    }
    this.hud.set({ phase: 'won', boss: null, result: { won: true, coins, mult: this.mult, soldiers: this.ladderN } });
    this.syncHud(false);
  }

  private lose(): void {
    if (this.phase === 'won' || this.phase === 'lost') return;
    const prog = this.progress();
    this.phase = 'lost';
    this.squad.running = false;
    this.clearBullets();
    const coins = Math.round(this.lvl.coins * 0.5 * prog * incomeMul(this.save.upgrades.income));
    this.save.coins += coins;
    writeSave(this.save);
    this.sfx.gateBad();
    this.shake(0.4);
    this.hud.set({ phase: 'lost', boss: null, result: { won: false, coins, mult: 1, soldiers: 0 } });
    this.syncHud(false);
  }

  /** True while a run is being played (shots and rewards count). */
  private live(): boolean {
    return this.phase === 'run' || this.phase === 'boss' || this.phase === 'ladder';
  }

  private clearBullets(): void {
    this.bullets.length = 0;
    this.bulletMesh.count = 0;
  }

  private progress(): number {
    return Math.max(0, Math.min(1, -this.squad.z / -this.lvl.ladderZ));
  }

  // ---------------------------------------------------------------- update

  private update(dt: number): void {
    this.time += dt;
    this.phaseT += dt;
    const sq = this.squad;
    const up = this.save.upgrades;

    if (this.phase === 'run' || this.phase === 'boss' || this.phase === 'ladder') {
      // steering
      this.clampTarget();
      sq.x += (this.targetX - sq.x) * (1 - Math.exp(-11 * dt));
      // forward motion (slows in clashes, stops at the boss)
      let speed = TRACK.speed * this.speedMul;
      if (this.phase === 'boss' && this.boss && !this.boss.dead) {
        const gap = sq.z - sq.radius - (this.boss.z + 2.4);
        if (gap <= 0) speed = 0;
      }
      sq.z -= speed * dt;
      this.speedMul += (1 - this.speedMul) * (1 - Math.exp(-2.5 * dt));
      if (this.phase !== 'ladder') this.shoot(dt, up.rate);
      this.updateGates();
      this.updateBlocks(meleeDmg(up.power));
      this.updateWalls(meleeDmg(up.power));
      this.updateHordes(dt);
      this.updateBoss(dt, meleeDmg(up.power));
      if (this.phase === 'ladder') this.updateLadder();
      if (sq.count <= 0 && this.phase !== 'ladder') this.lose();
      this.hud.set({ progress: Math.round(this.progress() * 100) / 100 });
    }
    if (this.live()) this.updateBullets(dt, bulletDmg(up.power));

    this.blue.begin();
    this.red.begin();
    sq.update(dt, this.time);
    // hordes deep in the fog are invisible: skip them (inactive hordes don't move)
    for (const h of this.hordes) if (!h.dead && (h.active || sq.z - h.crowd.z < 125)) h.crowd.update(dt, this.time);
    this.blue.end();
    this.red.end();
    this.boss?.mixer.update(dt);
    for (const b of this.blocks) {
      if (b.shake > 0) {
        b.shake = Math.max(0, b.shake - dt * 5);
        b.mesh.position.x = b.def.x + Math.sin(this.time * 60) * b.shake * 0.08;
      }
    }
    for (const w of this.walls) {
      if (w.shake > 0) {
        w.shake = Math.max(0, w.shake - dt * 5);
        w.group.position.x = Math.sin(this.time * 60) * w.shake * 0.06;
      }
    }
    for (const g of this.gates) {
      for (let i = 0; i < 2; i++) {
        const p = g.panels[i];
        if (g.flash[i] > 0) {
          g.flash[i] = Math.max(0, g.flash[i] - dt * 2.5);
          p.mat.emissiveIntensity = 0.45 + g.flash[i] * 2.5;
        }
        if (g.pop[i] > 0) {
          g.pop[i] = Math.max(0, g.pop[i] - dt * 5);
          const sc = 1 + g.pop[i] * 0.35;
          p.text.scale.set(sc, sc, 0.6 * sc);
        }
      }
    }
    this.particles.update(dt);
    this.fireworks.update(dt);
    this.applyDusk();
    this.sfx.ambient(dt);
    this.updateCamera(dt);
    this.updateTags();
  }

  private shoot(dt: number, rateLvl: number): void {
    const sq = this.squad;
    if (sq.count <= 0) return;
    this.fireAcc += squadFireRate(rateLvl, sq.count) * dt;
    let fired = false;
    while (this.fireAcc >= 1) {
      this.fireAcc -= 1;
      if (this.bullets.length >= 230) continue;
      const u = sq.units[Math.floor(Math.random() * Math.min(sq.units.length, 40))];
      const x = u ? u.x + 0.1 : sq.x;
      const z = u ? u.z - 0.3 : sq.z;
      this.bullets.push({ x, z, life: BULLET.range / BULLET.speed });
      fired = true;
    }
    if (fired) this.sfx.shoot();
  }

  private updateBullets(dt: number, dmg: number): void {
    const step = BULLET.speed * dt;
    const half = TRACK.halfW;
    let n = 0;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const z0 = b.z;
      b.z -= step;
      b.life -= dt;
      let hit = false;
      // gates: + and − panels soak up bullets and change value
      for (const g of this.gates) {
        if (g.used || !(g.def.z <= z0 + 0.1 && g.def.z >= b.z - 0.1)) continue;
        const side = b.x < 0 ? 0 : 1;
        const s = g.sides[side];
        if (s.op !== '+' && s.op !== '-') continue;
        hit = true;
        g.hits[side]++;
        if (g.hits[side] % 4 === 0) {
          if (s.op === '+') s.val++;
          else if (--s.val <= 0) {
            s.op = '+';
            s.val = 1;
          }
          g.flash[side] = 0.4;
          g.pop[side] = 1;
          this.drawGate(g, side);
        }
        this.particles.burst(b.x, 1.1, g.def.z + 0.1, { count: 2, color: [0xffffff, 0xbfe0ff], speed: 1.5, up: 1.5, size: 0.07, life: 0.25 });
        break;
      }
      if (!hit) {
        for (const w of this.walls) {
          if (w.dead || !(w.def.z + 0.35 >= b.z && w.def.z - 0.35 <= z0)) continue;
          if (Math.abs(b.x) > half) continue;
          hit = true;
          w.hp -= dmg;
          w.shake = 0.6;
          this.particles.burst(b.x, 0.9, w.def.z + 0.4, { count: 2, color: [0xc0c8d0, 0xffd23f], speed: 2, up: 2, size: 0.08, life: 0.3 });
          if (w.hp <= 0) this.breakWall(w);
          else this.drawWall(w);
          break;
        }
      }
      if (!hit) {
        for (const bl of this.blocks) {
          if (bl.dead || Math.abs(b.x - bl.def.x) > bl.def.w / 2) continue;
          if (!(bl.def.z + bl.d / 2 >= b.z && bl.def.z - bl.d / 2 <= z0)) continue;
          hit = true;
          bl.hp -= dmg;
          bl.shake = 0.7;
          this.particles.burst(b.x, bl.h, bl.def.z + bl.d / 2, { count: 2, color: bl.def.style === 'crate' ? [0xffe27a, 0xffffff] : [0x9fd0ff, 0xffffff], speed: 2, up: 2, size: 0.08, life: 0.3 });
          if (bl.hp <= 0) this.breakBlock(bl);
          else this.drawBlock(bl);
          break;
        }
      }
      if (!hit) {
        for (const h of this.hordes) {
          if (h.dead || h.crowd.count <= 0) continue;
          const r = h.crowd.radius + 0.2;
          if (Math.abs(b.x - h.crowd.x) > r || b.z > h.crowd.z + r || z0 < h.crowd.z - r) continue;
          hit = true;
          h.acc += dmg;
          const k = Math.floor(h.acc);
          if (k > 0) {
            h.acc -= k;
            h.crowd.setCount(h.crowd.count - k);
            if (Math.random() < 0.3) this.sfx.enemyDie();
            if (h.crowd.count <= 0) this.hordeCleared(h);
          }
          break;
        }
      }
      if (!hit && this.boss && !this.boss.dead) {
        const bo = this.boss;
        if (Math.abs(b.x - bo.x) < 1.5 && bo.z + 1 >= b.z && bo.z - 1 <= z0) {
          hit = true;
          this.damageBoss(dmg);
          this.particles.burst(b.x, 2.2, bo.z + 1, { count: 2, color: [0xff6f61, 0xffffff], speed: 2, up: 2, size: 0.09, life: 0.3 });
        }
      }
      if (hit || b.life <= 0) {
        this.bullets[i] = this.bullets[this.bullets.length - 1];
        this.bullets.pop();
        continue;
      }
    }
    for (const b of this.bullets) {
      this.m.makeTranslation(b.x, 0.42, b.z);
      this.bulletMesh.setMatrixAt(n++, this.m);
    }
    this.bulletMesh.count = n;
    if (n) this.bulletMesh.instanceMatrix.needsUpdate = true;
  }

  private updateGates(): void {
    const sq = this.squad;
    const front = sq.z - sq.radius * 0.6;
    for (const g of this.gates) {
      if (g.used || front > g.def.z) continue;
      g.used = true;
      const side = sq.x < 0 ? 0 : 1;
      const s = g.sides[side];
      const before = sq.count;
      const after = applyOp(before, s);
      const diff = after - before;
      g.flash[side] = 1;
      // fade the other panel
      g.panels[1 - side].mat.opacity = 0.25;
      g.panels[1 - side].text.visible = false;
      g.pop[side] = 1;
      if (diff >= 0) {
        sq.setCount(after, sq.x, g.def.z);
        this.sfx.gateGood(s.op === 'x' || diff >= 15);
        this.floatText(`+${diff}`, sq.x, 1.6, sq.z, 'good');
        this.particles.burst(sq.x, 1.0, g.def.z, { count: 30, color: [0x6ec6ff, 0xffffff, 0x2f7bff], speed: 5, up: 5, size: 0.12 });
        if (s.op === 'x') this.shake(0.25);
      } else {
        sq.setCount(after);
        this.sfx.gateBad();
        this.floatText(`${diff}`, sq.x, 1.6, sq.z, 'bad');
        this.shake(0.25);
      }
    }
  }

  private updateBlocks(melee: number): void {
    const sq = this.squad;
    const front = sq.z - sq.radius * 0.7;
    for (const b of this.blocks) {
      if (b.dead || b.passed) continue;
      if (front > b.def.z + b.d / 2) continue;
      b.passed = true;
      if (Math.abs(sq.x - b.def.x) > b.def.w / 2 + sq.radius * 0.55) continue;
      // ran into it: soldiers pile on to smash it
      const need = Math.ceil(b.hp / melee);
      const lost = Math.min(sq.count, need);
      b.hp -= lost * melee;
      sq.setCount(sq.count - lost);
      this.speedMul = 0.35;
      this.sfx.clash();
      this.shake(0.15);
      if (b.hp <= 0) this.breakBlock(b);
      else this.drawBlock(b);
    }
  }

  private breakBlock(b: BlockRt): void {
    if (!this.live()) return;
    b.dead = true;
    b.mesh.visible = false;
    const sq = this.squad;
    const crate = b.def.style === 'crate';
    sq.setCount(sq.count + b.def.reward, b.def.x, b.def.z);
    this.particles.burst(b.def.x, b.h / 2, b.def.z, { count: crate ? 50 : 18, color: crate ? [0xffc73a, 0xffe27a, 0xffffff, 0xff9f1c] : [0x3d8bff, 0x9fd0ff, 0xffffff], speed: crate ? 7 : 4, up: crate ? 8 : 5, size: crate ? 0.17 : 0.12, life: 1 });
    this.floatText(`+${b.def.reward}`, b.def.x, b.h + 0.8, b.def.z, crate ? 'gold' : 'good');
    if (crate) {
      this.sfx.jackpot();
      this.shake(0.3);
    } else this.sfx.pop();
  }

  private updateWalls(melee: number): void {
    const sq = this.squad;
    const front = sq.z - sq.radius * 0.7;
    for (const w of this.walls) {
      if (!w.dead && !w.scaled && sq.z - w.def.z < 32 && !this.gates.some((g) => !g.used && g.def.z > w.def.z)) {
        w.scaled = true;
        const est = squadFireRate(this.save.upgrades.rate, sq.count) * 2.2 * bulletDmg(this.save.upgrades.power) * 1.1 + sq.count * 0.2 * melee;
        w.hp = Math.round(Math.min(est * 1.3, Math.max(est * 0.5, w.hp)));
        this.drawWall(w);
      }
      if (w.dead || w.passed || front > w.def.z + 0.35) continue;
      w.passed = true;
      const need = Math.ceil(w.hp / melee);
      const lost = Math.min(sq.count, need);
      w.hp -= lost * melee;
      sq.setCount(sq.count - lost);
      this.speedMul = 0.2;
      this.sfx.boom();
      this.shake(0.35);
      if (lost > 0) this.floatText(`-${lost}`, sq.x, 1.6, sq.z, 'bad');
      if (w.hp <= 0) this.breakWall(w);
    }
  }

  private breakWall(w: WallRt): void {
    w.dead = true;
    w.group.visible = false;
    this.sfx.boom();
    this.shake(0.4);
    for (let x = -3; x <= 3; x += 1.5) {
      this.particles.burst(x, 0.8, w.def.z, { count: 10, color: [0x5b6472, 0x9aa3ad, 0xffd23f, 0x2a2e36], speed: 6, up: 7, size: 0.2, life: 1.1 });
    }
  }

  private updateHordes(dt: number): void {
    const sq = this.squad;
    let clashing = false;
    for (const h of this.hordes) {
      if (h.dead) continue;
      const c = h.crowd;
      if (!h.active && sq.z - c.z < 26) {
        h.active = true;
        c.running = true;
      }
      if (h.active && !h.sized && !this.gates.some((g) => !g.used && g.def.z > c.z)) {
        h.sized = true;
        // size the horde so a real crowd survives the gunfire and crashes into you:
        // tense but winnable, whatever the squad size
        const up = this.save.upgrades;
        const shotDown = squadFireRate(up.rate, sq.count) * bulletDmg(up.power) * 1.1;
        const target = sq.count * Math.min(0.9, 0.3 + (this.lvl.level - 1) * 0.03) + shotDown;
        const n = Math.round(Math.min(target * 1.15, Math.max(Math.max(3, target * 0.85), c.count)));
        if (n !== c.count) c.setCount(n, c.x, c.z);
      }
      if (!h.active) continue;
      const dz = sq.z - sq.radius * 0.5 - (c.z + c.radius * 0.5);
      if (dz > 0.3) {
        c.z += 6.5 * dt;
        c.x += (sq.x - c.x) * (1 - Math.exp(-1.6 * dt));
      } else {
        // clash: both sides lose soldiers fast
        clashing = true;
        h.clash += dt;
        const rate = 22 + (sq.count + c.count) * 1.4;
        h.acc += rate * dt;
        let k = Math.floor(h.acc);
        if (k > 0) {
          h.acc -= k;
          k = Math.min(k, sq.count, c.count);
          c.setCount(c.count - k);
          sq.setCount(sq.count - k);
          this.sfx.clash();
          const mx = (sq.x + c.x) / 2;
          this.particles.burst(mx + (Math.random() - 0.5) * 2, 0.5, sq.z - sq.radius * 0.6, { count: 4, color: [0xffffff, 0xff6f61, 0x6ec6ff], speed: 3, up: 3, size: 0.1, life: 0.4 });
        }
        if (c.count <= 0) this.hordeCleared(h);
      }
      // dodged / left behind
      if (!h.dead && c.z > sq.z + 6) {
        h.dead = true;
        c.setCount(0, undefined, undefined, true);
      }
    }
    if (clashing) this.speedMul = Math.min(this.speedMul, 0.15);
  }

  private hordeCleared(h: HordeRt): void {
    if (h.dead || !this.live()) return;
    h.dead = true;
    h.crowd.setCount(0);
    this.sfx.unlock2();
    this.floatText('CLEARED!', this.squad.x, 2, this.squad.z - 2, 'gold');
  }

  private updateBoss(dt: number, melee: number): void {
    const bo = this.boss;
    const sq = this.squad;
    if (!bo) return;
    if (bo.dead) {
      // death animation, then sink into the road
      bo.deadT += dt;
      if (bo.deadT > 1.4) bo.group.position.y = -(bo.deadT - 1.4) * 2.5;
      if (bo.deadT > 2.6) bo.group.visible = false;
      return;
    }
    bo.t += dt;
    if (!bo.active && sq.z - bo.z < 18 && this.phase === 'run') {
      bo.active = true;
      const up = this.save.upgrades;
      const d = this.lvl.level - 1;
      // a ~5 s slugfest that costs roughly half the squad
      const dps = Math.min(sq.count, 40) * melee * 0.45 + squadFireRate(up.rate, sq.count) * bulletDmg(up.power);
      const est = dps * 5 * (1 + d * 0.03);
      bo.max = Math.round(Math.min(est * 1.2, Math.max(est * 0.8, bo.def.hp)));
      bo.hp = bo.max;
      // the fight should cost ~45% of the squad (more on later levels), however long it lasts
      const fightT = bo.max / Math.max(1, dps);
      bo.kill = Math.max(0.5, (sq.count * Math.min(0.6, 0.42 + d * 0.005)) / fightT);
      this.phase = 'boss';
      this.hud.set({ phase: 'boss', boss: { hp: Math.ceil(bo.hp), max: bo.max } });
      this.sfx.horn();
      this.shake(0.3);
    }
    if (!bo.active) return;
    const gap = sq.z - sq.radius - (bo.z + 2.4);
    if (gap > 0.2) {
      bo.z += 1.6 * dt;
      bo.x += (sq.x - bo.x) * (1 - Math.exp(-0.8 * dt));
      this.bossAnim('Walking');
    } else {
      // melee
      this.bossAnim('Punch');
      bo.acc += bo.kill * dt;
      const k = Math.min(sq.count, Math.floor(bo.acc));
      if (k > 0) {
        bo.acc -= k;
        sq.setCount(sq.count - k);
        this.sfx.hit();
      }
      if (Math.sin(bo.t * 9) > 0.97) this.shake(0.12);
      this.damageBoss(Math.min(sq.count, 40) * melee * 0.45 * dt);
    }
    if (bo.hit > 0) bo.hit = Math.max(0, bo.hit - dt * 6);
    // hit flash on the eyes/visor
    for (const m of bo.mats) if (m.name === 'Main') m.emissive.setRGB(bo.hit * 0.6, bo.hit * 0.1, bo.hit * 0.1);
    bo.group.position.x = bo.x + Math.sin(this.time * 70) * bo.hit * 0.06;
    bo.group.position.z = bo.z;
    bo.group.rotation.y = 0;
  }

  private damageBoss(dmg: number): void {
    const bo = this.boss;
    if (!bo || bo.dead || (this.phase !== 'run' && this.phase !== 'boss')) return;
    bo.hp -= dmg;
    bo.hit = 1;
    if (bo.hp <= 0) {
      bo.dead = true;
      this.bossAnim('Death');
      this.sfx.boom();
      this.sfx.jackpot();
      this.shake(0.7);
      for (let i = 0; i < 3; i++) this.particles.burst(bo.x, 1.5 + i, bo.z, { count: 40, color: [0xd9283a, 0xffc9a0, 0xffffff, 0xffd23f], speed: 8, up: 9, size: 0.2, life: 1.3 });
      this.fireworks.show(this.squad.x, this.squad.z - 4, 0, 2);
      this.floatText('BOSS DOWN!', bo.x, 3, bo.z, 'gold');
      this.phase = 'ladder';
      this.ladderN = this.squad.count;
      // blend the planned step costs with the real squad: skill still shows, but no hopeless ladders
      const planned = this.lvl.stepCosts[0];
      const fair = Math.max(1, (this.ladderN * 0.85) / 7.4);
      const k = (planned * 0.5 + fair * 0.5) / planned;
      this.stepCosts = this.lvl.stepCosts.map((c) => Math.max(1, Math.round(c * k)));
      this.speedMul = 0.4;
      this.hud.set({ phase: 'ladder', boss: null });
      return;
    }
    if (this.hud.state.boss) this.hud.set({ boss: { hp: Math.ceil(bo.hp), max: bo.max } });
  }

  private updateLadder(): void {
    const sq = this.squad;
    const steps = this.lvl.steps;
    // keep centred on the ladder
    this.targetX += (0 - this.targetX) * 0.05;
    while (this.ladderI < steps.length) {
      const zStep = this.lvl.ladderZ - this.ladderI * LADDER_STEP;
      if (sq.z - sq.radius * 0.5 > zStep) return;
      const cost = this.stepCosts[this.ladderI];
      if (sq.count < cost) {
        this.win();
        return;
      }
      sq.setCount(sq.count - cost);
      this.mult = steps[this.ladderI];
      this.sfx.step(this.ladderI);
      const mesh = this.world?.ladderMeshes[this.ladderI];
      if (mesh) {
        (mesh.material as THREE.MeshLambertMaterial).emissive.setHex(0x444444);
        this.particles.burst(0, 0.5, zStep - LADDER_STEP / 2, { count: 26, color: [0xffffff, 0xffe14a, 0x7ae582], speed: 5, up: 6, size: 0.13 });
      }
      this.floatText(`×${this.mult}`, sq.x, 2, sq.z - 1, 'gold');
      this.ladderI++;
      if (sq.count <= 0) {
        this.win();
        return;
      }
    }
    if (this.ladderI >= steps.length) this.win();
  }

  // ---------------------------------------------------------------- fx

  private deathPuff(x: number, z: number, color: number): void {
    if (Math.random() < 0.55) this.particles.burst(x, 0.35, z, { count: 3, color: [color, 0xffffff], speed: 2.5, up: 3, size: 0.09, life: 0.4 });
  }

  shake(a: number): void {
    this.shakeT = Math.max(this.shakeT, a);
  }

  private applyDusk(): void {
    const d = this.fireworks.dusk;
    const fl = this.fireworks.flash;
    const key = d * 1000 + fl;
    if (key === this.duskKey) return;
    this.duskKey = key;
    this.hemi.intensity = 0.85 * (1 - 0.62 * d) + fl * 0.7 * d;
    this.hemi.color.copy(HEMI_DAY).lerp(HEMI_DUSK, d);
    this.sun.intensity = 2.5 * (1 - 0.88 * d);
    this.gfx.renderer.toneMappingExposure = 1 - 0.3 * d;
    this.scene.backgroundIntensity = 1 - 0.8 * d;
    this.scene.environmentIntensity = 0.45 * (1 - 0.6 * d);
    (this.scene.fog as THREE.Fog).color.copy(FOG_DAY).lerp(DUSK_FOG, d);
  }

  private updateCamera(dt: number): void {
    const sq = this.squad;
    const r = sq.radius;
    const pull = Math.min(6, r * 0.8);
    const boss = this.phase === 'boss' ? 3 : 0;
    const want = this.tmp.set(sq.x * 0.4, 9.8 + pull + boss, sq.z + 8.2 + pull * 0.8 + boss);
    this.camPos.lerp(want, 1 - Math.exp(-4 * dt));
    this.camLook.lerp(this.lookTmp.set(sq.x * 0.4, 0, sq.z - 6.5 - boss), 1 - Math.exp(-5 * dt));
    this.camera.position.copy(this.camPos);
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt * 2);
      const s = this.shakeT * this.shakeT;
      this.camera.position.x += Math.sin(this.time * 47) * s * 0.6;
      this.camera.position.y += Math.sin(this.time * 61 + 1) * s * 0.4;
    }
    this.camera.lookAt(this.camLook);
    this.sun.position.set(sq.x + 8, 20, sq.z + 6);
    this.sun.target.position.set(sq.x, 0, sq.z - 8);
  }

  // ---------------------------------------------------------------- DOM tags

  private tag(key: string, cls: string, text: string, x: number, y: number, z: number): void {
    let el = this.tags.get(key);
    if (!el) {
      el = document.createElement('div');
      el.className = `tag ${cls}`;
      this.tagLayer.appendChild(el);
      this.tags.set(key, el);
    }
    this.tagSeen.add(key);
    if (el.textContent !== text) {
      el.textContent = text;
      if (key === 'squad') {
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    }
    const p = this.tmp.set(x, y, z).project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const vis = p.z < 1 && p.x > -1.2 && p.x < 1.2 && p.y > -1.2 && p.y < 1.2;
    el.style.display = vis ? '' : 'none';
    el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -100%)`;
  }

  private updateTags(): void {
    this.tagSeen.clear();
    const sq = this.squad;
    if (sq.count > 0 && this.phase !== 'won' && this.phase !== 'lost') this.tag('squad', 'blue', String(sq.count), sq.x, 1.1, sq.z - sq.radius * 0.2);
    if (sq.count !== this.lastSquadCount) this.lastSquadCount = sq.count;
    this.hordes.forEach((h, i) => {
      if (!h.dead && h.crowd.count > 0 && sq.z - h.crowd.z < 45) this.tag(`h${i}`, 'red', String(h.crowd.count), h.crowd.x, 1.1, h.crowd.z);
    });
    for (const [k, el] of this.tags) {
      if (!this.tagSeen.has(k)) {
        el.remove();
        this.tags.delete(k);
      }
    }
  }

  private floatText(text: string, x: number, y: number, z: number, kind: 'good' | 'bad' | 'gold'): void {
    const p = this.tmp.set(x, y, z).project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const el = document.createElement('div');
    el.className = `float ${kind}`;
    el.textContent = text;
    el.style.left = `${((p.x + 1) / 2) * w}px`;
    el.style.top = `${((1 - p.y) / 2) * h}px`;
    this.tagLayer.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  // ---------------------------------------------------------------- HUD

  syncHud(withUpgrades: boolean): void {
    const s = this.save;
    const patch: Partial<import('./state').HudState> = { coins: Math.floor(s.coins), level: s.level };
    if (withUpgrades || this.phase === 'menu') patch.upgrades = this.upgradeList();
    this.hud.set(patch);
  }

  private upgradeList(): HudUpgrade[] {
    const s = this.save;
    return UPGRADES.map((def) => {
      const lv = s.upgrades[def.id];
      const cost = upgradeCost(def, lv);
      const value =
        def.id === 'squad'
          ? `${startSquad(lv)} soldiers`
          : def.id === 'rate'
            ? `${fireRate(lv).toFixed(1)}/s`
            : def.id === 'power'
              ? `${bulletDmg(lv).toFixed(2)} dmg`
              : `×${incomeMul(lv).toFixed(2)}`;
      return { id: def.id, label: def.label, icon: def.icon, level: lv, cost, value, maxed: lv >= def.max, afford: s.coins >= cost };
    });
  }

  debug = {
    win: () => {
      this.ladderN = this.squad.count;
      this.mult = 3;
      this.win();
    },
    coins: (n: number) => {
      this.save.coins += n;
      writeSave(this.save);
      this.syncHud(true);
    },
    level: (n: number) => {
      this.save.level = n;
      this.buildLevel();
    },
    count: (n: number) => this.squad.setCount(n),
    teleport: (z: number) => (this.squad.z = z),
    state: () => ({ phase: this.phase, n: this.squad.count, z: this.squad.z, x: this.squad.x, boss: this.boss?.hp, mult: this.mult }),
  };
}
