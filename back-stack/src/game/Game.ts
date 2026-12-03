// Game orchestrator: renderer, loop, camera, player actions, pad transfers,
// unlocks, upgrades, persistence and HUD sync.
import * as THREE from 'three';
import {
  CAMERA_YAW,
  CARRY_TYPES,
  COLORS,
  HIRE_KIND,
  HIRE_ORDER,
  MASTERY,
  PERKS,
  PET,
  WHEEL,
  WORKER_KINDS,
  MASTERY_FREE,
  OFFLINE_RATE,
  STARS,
  UPGRADE_REQUIRES,
  speedBonus,
  ITEM_HEIGHT,
  ITEM_VALUE,
  costText,
  itemName,
  PLAYER,
  TOWER,
  UPGRADE_MAX,
  WAVES,
  upgradeCost,
  type CarryType,
  type ItemType,
  type UpgradeId,
  type PerkId,
  type WorkerKind,
  type TowerKind,
  type BuildingCaps,
  type HireId,
  type OverdriveId,
  buildingCaps,
  overdriveChance,
} from './config';
import { Sfx } from './audio';
import { Joystick } from './input';
import { ItemRenderer } from './fx/items';
import { Particles } from './fx/particles';
import { Fireworks } from './fx/fireworks';
import { Alerts } from './fx/alerts';
import { Overlay, type FloatKind } from './fx/overlay';
import { World } from './world/World';
import { Nodes, isMineral, nodeItem, nodeLabel, type ResNode } from './systems/nodes';
import { Player } from './entities/Player';
import { Pet } from './entities/Pet';
import { Carrier, Flyers, Pickups } from './systems/stack';
import { Pad, overLabels, type PadKind, type PadLine } from './systems/pads';
import { PadView } from './systems/padview';
import { COIN_PILE, Economy, SAW_IN_PILE, SAW_OUT_PILE } from './systems/economy';
import { Worker, Workers } from './systems/workers';
import { HELPERS, isCamp } from './crew';
import { Combat, type Enemy, type EnemyKind } from './systems/combat';
import { WALL_REPAIR, Walls } from './systems/walls';
import { Danger } from './systems/danger';
import { Night } from './fx/night';
import { Dragon } from './systems/dragon';
import { REGEN, wallHp } from './danger';
import { INTRO, SPECIALS, type Fresh, type Unit } from './raids';
import { defenceHint, firstDefence } from './systems/defence';
import { FACTORIES, FACTORY_BY_ID, Factories, factoryColliders, type FactoryId } from './systems/factories';
import { BUILDINGS, JEWELER_COLLIDERS, MASON_COLLIDERS, STATIC_COLLIDERS, STATUE_COLLIDERS, SPIRE_CLEAR, UNLOCKS, UNLOCK_BY_ID, ZONES, ZONE_BY_ID, inRect, type UnlockDef, type ZoneId } from './world/layout';
import { Online } from '../online/online';
import { forgetCloud } from '../online/cloud';
import { SaveOwner } from './owner';
import { HudStore, type HudUpgrade, type HudWall, type RecordKey, type SaveData, type Settings, clearSave, defaultUpgrades, lifetime, loadInfo, loadSave, migrate, writeSave } from './state';
import { Feel, type Tier } from './systems/feel';
import { CarryHud } from './systems/carrylist';
import { Hub, unopened } from './systems/hub';
import { Relics } from './systems/relics';
import { Renown } from './systems/renown';
import { Spire } from './systems/spire';
import { Atlas } from './systems/atlas';
import { Ascension } from './systems/ascension';
import { Season } from './systems/season';
import { War } from './systems/war';
import { Siege } from './systems/siege';
import { Crates } from './fx/crates';
import { Toasts } from './toasts';
import { FX, type AtlasId } from './atlas';
import type { VowId } from './vows';
import { RELICS } from './relics';
import type { RegionId } from './renown';
import { AFFIX, SIEGE, type Affix } from './war';
import { goalAt } from './goals';
import { Orders } from './systems/orders';
import { Records } from './systems/records';
import { Trophies } from './systems/trophies';
import { wheelOdds, wheelPick } from './wheel';
import { askClaude, getClaudeKey, localTips, setClaudeKey } from './advisor';
import { occludeUniforms, windUniform } from './world/meshes';
import { angleLerp, clamp, damp, exact, fmt, newId } from './util';
import type { IconKind } from './fx/icons';

const ICON: Record<string, IconKind> = { log: 'log', plank: 'plank', stone: 'stone', meat: 'meat', brick: 'brick', crystal: 'crystal', gem: 'gem', ore: 'ore', goldbar: 'goldbar', obsidian: 'obsidian', rune: 'rune', pearl: 'pearl', fish: 'fish', gold: 'gold' };

const DUSK_SKY = new THREE.Color(0x1b1745);
const DUSK_FOG = new THREE.Color(0x2b2558);
const WALL_SHORT: Record<string, string> = { wallN: 'North', wallE: 'Gate', wallW: 'West', wallS: 'South' };
const NIGHT_SKY = new THREE.Color(0x0f1f24);
const NIGHT_FOG = new THREE.Color(0x1d3a36);
const HEMI_NIGHT = new THREE.Color(0x86d8c0);
const SUN_DAY = new THREE.Color(0xfff0d0);
const MOON = new THREE.Color(0xa8d0ff);
const HEMI_DAY = new THREE.Color(0xdff4ff);
const HEMI_DUSK = new THREE.Color(0x8f86ff);
/** Told apart from afar. */
const RAIDER_MARK: Partial<Record<EnemyKind, string>> = { archer: INTRO.archer.icon, ironclad: INTRO.ironclad.icon, brute: INTRO.brute.icon, torcher: INTRO.torcher.icon, shaman: INTRO.shaman.icon };

/** Golden events happen this close to the player. */
/** The MAX badge and floating numbers stay this close to the player, however tall the stack. */
const BADGE_H = 7;
const GOLDEN_RANGE = 26;
const WINDOW_PADS: ReadonlySet<PadKind> = new Set<PadKind>(['prestige', 'starShop', 'relics', 'horn', 'wheel']);
const COIN_ONLY: readonly ItemType[] = ['coin'];
/** Late-game builds in the order the hints suggest them. */
const BUILD_ORDER = ['mason', 'monument', 'caverns', 'jeweler', 'meadow', 'frost', 'smelter', 'lagoon', 'ember', 'runeforge'];
/** Upgrades whose card is not called like the upgrade itself. */
const UPG_NAME: Partial<Record<UpgradeId, string>> = { workers: 'Your crew', miners: 'The miners', prospectors: 'The prospectors', diggers: 'The diggers', fishers: 'The fishers', suppliers: 'The suppliers', menders: 'The menders', bankers: 'The bankers', guards: 'The guards', gardeners: 'The gardeners', porters: 'The porters' };
/** What is said when somebody joins. */
const JOINED: Record<HireId, string> = {
  miners: 'A miner joined your camp!',
  prospectors: 'A prospector joined your camp!',
  diggers: 'A digger joined: mines gold ore & obsidian!',
  fishers: 'A fisher joined: brings fish & pearls to the market!',
  suppliers: 'A supplier joined: keeps your towers loaded!',
  menders: 'A mender joined: repairs your walls!',
  bankers: 'A banker joined: brings the gold to your wallet!',
  guards: 'A guard joined: fights at the gates!',
  gardeners: 'A gardener joined: things regrow faster near them!',
  porters: 'A porter joined: carries goods to the Great Spire!',
};
/** All bonus yields together add at most this per node. */
const MAX_EXTRA_YIELD = 2;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fireworks: Fireworks;
  private skyCol = new THREE.Color(COLORS.sky);
  private fogCol = new THREE.Color(COLORS.fog);
  private duskApplied = -1;
  save: SaveData;
  private owner: SaveOwner;
  sfx = new Sfx();
  joystick: Joystick;
  items: ItemRenderer;
  flyers = new Flyers();
  pickups = new Pickups();
  particles: Particles;
  overlay: Overlay;
  private alerts: Alerts;
  world: World;
  nodes: Nodes;
  player: Player;
  economy: Economy;
  workers: Workers;
  combat: Combat;
  walls: Walls;
  dragon: Dragon;
  danger: Danger;
  night: Night;
  factories: Factories;
  feel: Feel;
  hub: Hub;
  relics: Relics;
  renown: Renown;
  spire: Spire;
  atlas: Atlas;
  season: Season;
  ascension: Ascension;
  war: War;
  siege: Siege;
  orders: Orders;
  records: Records;
  trophies: Trophies;
  carryHud: CarryHud;
  online: Online;
  crates: Crates;
  private toasts: Toasts;
  pads: Pad[] = [];
  private padView = new PadView();
  private repairPads = new Map<string, Pad>();
  /** Repair HP still flying towards each wall. */
  private repairIncoming = new Map<string, number>();
  private friendlies: Array<{ x: number; z: number }> = [];
  private padById = new Map<string, Pad>();
  private ammoPads = new Map<number, Pad>();
  private colliders: Array<[number, number, number]> = STATIC_COLLIDERS.map((c) => [...c] as [number, number, number]);
  sawInIncoming = 0;
  masonInIncoming = 0;
  jewelInIncoming = 0;
  marketIncoming = 0;
  private unlockPending = new Map<string, number>();
  private ammoPending = new Map<number, number>();
  time = 0;
  private raf = 0;
  private last = 0;
  private running = false;
  private focus = new THREE.Vector3();
  private look = new THREE.Vector3();
  private trauma = 0;
  private camDist = 24;
  private baseDist = 23;
  private swingTarget: { node?: ResNode; enemy?: Enemy; dragon?: true } | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private hudT = 0;
  private saveT = 0;
  private tally = new Map<string, { n: number; t: number; kind: 'gold' | 'wood' | 'stone' | 'info' }>();
  private guide: THREE.Mesh;
  private frameTimes: number[] = [];
  private pixelRatio: number;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 60;
  private container: HTMLElement;
  private moved = false;
  private drawerWasOpen = false;
  /** Values in flight (debited at source, credited on arrival) so saves never lose them. */
  pend = { gold: 0, coinPile: 0, sawOut: 0, masonOut: 0, jewelOut: 0, player: [] as CarryType[], market: [] as CarryType[] };
  paused = true;
  caps: BuildingCaps = buildingCaps(defaultUpgrades());
  /** Player stepped off the New Season pad since dismissing the dialog. */
  private prestigeDismissed = false;
  /** The statue was just built: its offering pad waits until the player has stepped off. */
  private offeringWait = false;
  private shopDismissed = false;
  private wheelDismissed = false;
  /** Starts true: a save made on the pad doesn't open the window by itself. */
  private relicsDismissed = true;
  private hornDismissed = true;
  /** Wheel prize waiting for the spin animation to finish. */
  private wheelPrize: number | null = null;
  pet: Pet | null = null;
  /** The page is about to reload: the save on disk is final. */
  leaving = false;
  private showFps = new URLSearchParams(location.search).has('fps');
  private drawerShift = 0;
  private slowWindows = 0;
  private fastWindows = 0;
  private maxPixelRatio: number;

  constructor(container: HTMLElement, public hud: HudStore) {
    this.container = container;
    const dpr = window.devicePixelRatio || 1;
    this.pixelRatio = Math.min(dpr, 2);
    this.maxPixelRatio = this.pixelRatio;
    this.renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(COLORS.sky);
    this.scene.fog = new THREE.Fog(COLORS.fog, 34, 80);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 200);

    this.hemi = new THREE.HemisphereLight(0xdff4ff, 0x7fb24f, 1.35);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.7);
    this.sun.castShadow = true;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    const sm = mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 90;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun, this.sun.target);

    this.owner = new SaveOwner(() => this.lose());
    this.save = loadSave();
    this.save.meta.line ||= newId();
    this.sfx.muted = this.save.muted;

    this.items = new ItemRenderer(this.scene);
    this.particles = new Particles(this.scene);
    this.fireworks = new Fireworks(this.scene, this.sfx);
    this.overlay = new Overlay(container);
    this.alerts = new Alerts(this.overlay.root);
    this.world = new World(this.scene);
    this.nodes = new Nodes(this.scene);
    for (const c of SPIRE_CLEAR) this.nodes.blockArea(...c);
    this.nodes.onFelled = (n) => this.onFelled(n);
    this.nodes.respawnMul = (n) => this.relics.regrow(n) * this.renown.regrow(n) * this.workers.crew.regrow(n) * this.spire.regrow * this.atlas.regrow * this.season.regrow;
    this.nodes.goldenMul = (n) => this.relics.goldenOften() * this.renown.golden(n);
    this.crates = new Crates(this.scene);
    this.atlas = new Atlas(this);
    this.season = new Season(this);
    this.season.remember();
    this.ascension = new Ascension(this);
    this.player = new Player(this.scene);
    this.economy = new Economy(this);
    this.workers = new Workers(this);
    this.combat = new Combat(this);
    this.walls = new Walls(this);
    this.dragon = new Dragon(this);
    this.danger = new Danger(this);
    this.night = new Night(this.scene);
    this.factories = new Factories(this);
    this.toasts = new Toasts(hud);
    this.feel = new Feel(this);
    this.hub = new Hub(this);
    this.relics = new Relics(this);
    this.renown = new Renown(this);
    this.spire = new Spire(this);
    this.war = new War(this);
    this.siege = new Siege(this);
    this.orders = new Orders(this);
    this.records = new Records(this);
    this.trophies = new Trophies(this);
    this.carryHud = new CarryHud(this);
    this.online = new Online(this);
    this.ascension.settle();
    this.economy.gold.update(0, 0, this.save.coinPile, this);
    this.feel.applySettings();
    hud.set({ settings: this.save.meta.settings });

    // guide arrow
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.55);
    shape.lineTo(0.42, 0);
    shape.lineTo(0.16, 0);
    shape.lineTo(0.16, -0.45);
    shape.lineTo(-0.16, -0.45);
    shape.lineTo(-0.16, 0);
    shape.lineTo(-0.42, 0);
    shape.closePath();
    const ag = new THREE.ShapeGeometry(shape);
    ag.rotateX(-Math.PI / 2);
    this.guide = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    this.guide.renderOrder = 5;
    this.scene.add(this.guide);

    this.buildPads();
    this.applySave();
    // opened in a background tab: the hours until it is looked at count as away
    if (document.hidden) this.hiddenAt = Date.now();
    try {
      if (sessionStorage.getItem('bs-new-season')) {
        sessionStorage.removeItem('bs-new-season');
        this.addTimer(1.2, () => {
          this.toast(`Season ${this.save.meta.seasons + 1} begins! ⭐ x${this.save.meta.stars}`);
          const vows = this.season.vows;
          if (vows) this.toast(`${vows.icons} Vows: season stars x${vows.mul.toFixed(2)}`);
          this.react(5, 'season');
        });
      }
    } catch {
      /* ignore */
    }
    this.greet();

    this.joystick = new Joystick(container);
    this.joystick.onFirstInput = () => this.sfx.unlock();
    window.addEventListener('pointerdown', this.onTouch, true);
    window.addEventListener('keydown', this.onTouch, true);

    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.persist);
    // after the listeners above: what it uploads has just been saved
    this.online.start();
    this.resize();
    (window as unknown as { __game: Game }).__game = this;
  }

  /** What loading the save found out. */
  private greet(): void {
    const { gift, restored } = loadInfo;
    loadInfo.gift = 0;
    loadInfo.restored = false;
    let w = { gift, restored };
    try {
      const raw = sessionStorage.getItem('bs-greet');
      sessionStorage.removeItem('bs-greet');
      if (raw) {
        const o = JSON.parse(raw) as { gift?: unknown; restored?: unknown };
        w = { gift: w.gift || (typeof o.gift === 'number' ? o.gift : 0), restored: w.restored || o.restored === true };
      }
      // the season ends right away and the page reloads: the next one tells it
      if (this.pendingFinale !== null && (w.gift || w.restored)) {
        sessionStorage.setItem('bs-greet', JSON.stringify(w));
        return;
      }
    } catch {
      /* ignore */
    }
    if (w.gift)
      this.addTimer(1.6, () => {
        this.toast(`🎁 Thank you for playing! ${w.gift} Wooden chests and a Royal chest`);
        this.sfx.jackpot();
        this.react(3, 'gift');
      });
    if (w.restored) this.addTimer(1.2, () => this.toast('Your save was damaged: restored the last backup'));
  }

  // ---------------------------------------------------------------------------
  // setup

  private buildPads(): void {
    const B = BUILDINGS;
    const add = (p: Pad) => {
      this.pads.push(p);
      this.padById.set(p.id, p);
      this.scene.add(p.group);
      return p;
    };
    add(new Pad('sawIn', 'sawIn', B.sawmillIn.x, B.sawmillIn.z, 2.2, 0xffd166)).setLabel('Sawmill', [], 'log');
    add(new Pad('sawOut', 'sawOut', B.sawmillOut.x, B.sawmillOut.z, 2.2, 0xffd166)).setLabel('Planks', [], 'plank');
    add(new Pad('market', 'market', B.marketIn.x, B.marketIn.z, 2.2, 0x7ae582)).setLabel('Market', [], 'plank');
    add(new Pad('coins', 'coins', B.coins.x, B.coins.z, 2.0, 0xffc93c)).setLabel('Gold', [], 'gold');
    add(new Pad('upgrade', 'upgrade', B.upgradePad.x, B.upgradePad.z, 2.2, 0x6ec6ff)).setLabel('Upgrades', [], 'up');
    for (const u of UNLOCKS) {
      const big = u.kind === 'monument' ? 3.0 : u.kind === 'tower' ? 2.4 : 2.6;
      const col = u.kind === 'tower' ? 0xff9f6e : u.kind === 'monument' ? 0xffd23f : u.kind === 'building' ? 0xffb38a : u.kind === 'jeweler' || u.id === 'caverns' ? 0xc9a8ff : u.kind === 'factory' || u.id === 'frost' || u.id === 'ember' ? 0xffd27a : 0xffffff;
      const p = add(new Pad('unlock', u.id, u.x, u.z, big, col, true));
      p.hide(false);
    }
    // late-game pads, shown once their building exists
    add(new Pad('masonIn', 'masonIn', B.masonIn.x, B.masonIn.z, 2.2, 0xc0c8d0)).setLabel('Stonemason', [], 'stone');
    add(new Pad('masonOut', 'masonOut', B.masonOut.x, B.masonOut.z, 2.2, 0xff8a6a)).setLabel('Bricks', [], 'brick');
    add(new Pad('offering', 'offering', B.offering.x, B.offering.z, 2.5, 0xffd23f, true)).setLabel('Grand Offering', [], 'statue');
    add(new Pad('prestige', 'prestige', B.prestige.x, B.prestige.z, 2.6, 0xffd23f)).setLabel('New Season', [], 'star');
    add(new Pad('jewelIn', 'jewelIn', B.jewelerIn.x, B.jewelerIn.z, 2.2, 0xb388ff)).setLabel('Jeweler', [], 'crystal');
    add(new Pad('jewelOut', 'jewelOut', B.jewelerOut.x, B.jewelerOut.z, 2.2, 0xff4fd8)).setLabel('Gems', [], 'gem');
    for (const id of ['masonIn', 'masonOut', 'offering', 'prestige', 'jewelIn', 'jewelOut']) this.padById.get(id)!.hide(false);
    for (const f of FACTORIES) {
      const pi = add(new Pad('facIn', `${f.id}:in`, f.inPad.x, f.inPad.z, 2.2, f.padColor));
      pi.setLabel(f.label, [], f.input as IconKind);
      pi.hide(false);
      const po = add(new Pad('facOut', `${f.id}:out`, f.outPad.x, f.outPad.z, 2.2, f.outColor));
      po.setLabel(f.label, [], f.output as IconKind);
      po.hide(false);
    }
    add(new Pad('spire', 'spire', B.spirePad.x, B.spirePad.z, 2.6, 0xffd23f, true)).hide(false);
    // fun corner by the campfire: always there
    add(new Pad('wheel', 'wheel', B.wheel.x, B.wheel.z, 2.0, 0xff7ab6)).setLabel('Lucky Wheel', [], 'wheel');
    add(new Pad('starShop', 'starShop', B.starShop.x, B.starShop.z, 2.0, 0x6ec6ff)).setLabel('Star Shop', [], 'star');
    add(new Pad('relics', 'relics', B.relics.x, B.relics.z, 2.0, 0xc9a8ff)).setLabel('Relics', [], 'chest');
    if (!this.relics.unlocked) this.padById.get('relics')!.hide(false);
    add(new Pad('horn', 'horn', B.horn.x, B.horn.z, 2.0, 0xff7a59)).setLabel('War Horn', [], 'horn');
    if (!this.siege.available) this.padById.get('horn')!.hide(false);
  }

  private applySave(): void {
    const s = this.save;
    // unlocks
    for (const u of UNLOCKS) {
      const st = s.unlocks[u.id];
      if (st?.done) this.completeUnlock(u, false);
    }
    // unlocks fully paid while the last item was still in the air
    for (const u of UNLOCKS) {
      const st = s.unlocks[u.id];
      if (st && !st.done && (!u.requires || s.unlocks[u.requires]?.done) && Object.values(this.unlockRemaining(u)).every((v) => v <= 0)) this.completeUnlock(u, false);
    }
    this.refreshUnlockPads(false);
    this.spire.settle();
    this.spire.refresh(false);
    // workers
    s.workers.forEach((k, i) => {
      const w = this.workers.hire(WORKER_KINDS.includes(k) ? k : 'lumberjack', false);
      const st = (s.workerStacks[i] ?? []).filter((t) => t in ITEM_HEIGHT).slice(0, w.carrier.capacity);
      w.carrier.setStack(st);
    });
    s.workerStacks = [];
    for (const id of Object.keys(HIRE_KIND) as HireId[]) if (isCamp(HIRE_KIND[id])) s.upgrades[id] = Math.min(UPGRADE_MAX[id], this.workers.countOf(HIRE_KIND[id]));
    for (const t of s.dropped) if (t in ITEM_HEIGHT) this.pickups.spawn(t, BUILDINGS.campfire.x + (Math.random() - 0.5) * 3, 0.6, BUILDINGS.campfire.z + 2 + Math.random() * 2, 1, 2);
    s.dropped = [];
    // player
    if (this.walkable(s.px, s.pz)) this.player.pos.set(s.px, 0, s.pz);
    // capacity first (truck + tractor + levels), then the stack; anything beyond it drops nearby, never vanishes
    this.applyUpgrades();
    const stk = s.stack.filter((t) => t in ITEM_HEIGHT);
    const cap = this.player.carrier.capacity;
    this.player.carrier.setStack(stk.slice(0, cap));
    for (const t of stk.slice(cap)) this.pickups.spawn(t, this.player.pos.x + (Math.random() - 0.5) * 2, 0.6, this.player.pos.z + (Math.random() - 0.5) * 2, 1, 2);
    this.player.hp = this.maxHp;
    this.player.setTractor(s.upgrades.tractor > 0);
    if (s.upgrades.truck > 0) this.player.setTruck(true);
    if (s.upgrades.pet > 0) this.spawnPet(false);
    // a won season ends now; one whose Elder was still raging was decided only in older versions
    if (s.meta.finaleState === 2 || (s.meta.finaleState === 1 && this.ascension.fresh)) this.pendingFinale = s.meta.finaleState === 2 ? s.meta.finaleBonus : 0;
    else if (s.meta.finaleState === 1) {
      this.ascension.lost();
      this.addTimer(1.5, () => this.toast('🌋 You left the fight: the Elder Dragon won this try'));
    } else s.meta.finaleState = 0;
    this.hud.set({ achCount: this.trophies.count });
    // a spin that was still turning when the page closed: replay it and pay out
    if (s.meta.wheelPending >= 0) this.wheelPrize = s.meta.wheelPending;
    if (s.goal < 0) {
      // save from before goals existed: skip the ones already achieved, pay them out once
      s.goal = 0;
      let paid = 0;
      let n = 0;
      for (let g = goalAt(0); g && g.metric(s) >= g.need; g = goalAt(s.goal)) {
        paid += g.reward;
        s.goal++;
        n++;
      }
      if (n > 0) {
        this.addGold(paid, null);
        this.addTimer(1.2, () => this.toast(`Welcome back! ${n} goals already done: +${paid} gold`));
      }
    }
    if (this.siege.available && !this.padById.get('horn')!.visible) this.padById.get('horn')!.show(false);
    for (const z of ZONES) if (this.zoneOpen(z.id)) this.nodes.revealZone(z.id, false);
    this.focus.copy(this.player.pos);
    if (s.lastSeen > 0) this.grantOffline((Date.now() - s.lastSeen) / 1000);
    s.lastSeen = Math.max(s.lastSeen, Date.now());
  }

  applyUpgrades(): void {
    const u = this.save.upgrades;
    this.player.carrier.capacity = this.capacityAt(u.capacity);
    this.caps = buildingCaps(u);
    for (const w of this.workers.list) w.carrier.capacity = Worker.baseCapacity(w.kind) + this.crewCap;
  }

  private capacityAt(level: number): number {
    const u = this.save.upgrades;
    return Math.floor((PLAYER.baseCapacity + level * PLAYER.capacityPerLevel + (u.tractor ? 20 : 0) + (u.truck ? 40 : 0) + this.relics.capacity() + this.spire.capacity) * this.season.back);
  }

  /** Sale price multiplier: Better Prices upgrade x stars x everything permanent. */
  get valueMul(): number {
    return (1 + this.save.upgrades.value * 0.1) * this.season.price * (1 + this.save.upgrades.mastery * MASTERY.valuePerLevel) * this.relics.priceMul * this.spire.price;
  }
  /** What the market pays for one item right now. */
  priceOf(t: CarryType): number {
    return ITEM_VALUE[t] * this.valueMul * this.relics.goods(t) * this.renown.price(t);
  }
  /** A pad that always exists. */
  padOf(id: 'spire' | 'offering' | 'prestige'): Pad {
    return this.padById.get(id)!;
  }
  get maxHp(): number {
    return PLAYER.maxHp + this.relics.maxHp() + this.war.armor() + this.atlas.hp;
  }
  /** Star Shop perk level. */
  perk(id: PerkId): number {
    return this.save.meta.perks[id] ?? 0;
  }
  get crewSpeed(): number {
    return (1 + this.save.upgrades.crew * 0.08) * this.relics.helpers();
  }
  get crewCap(): number {
    return this.save.upgrades.crew + this.spire.helperCap;
  }
  get crewPower(): number {
    return 1 + this.save.upgrades.crew * 0.15;
  }
  private get starSpeed(): number {
    return (1 + Math.min(STARS.maxSpeedBonus, this.save.meta.stars * STARS.speedPerStar)) * (1 + Math.min(MASTERY.maxSpeed, this.save.upgrades.mastery * MASTERY.speedPerLevel));
  }

  /** Chance that a building's craft comes out double. */
  overdrive(id: OverdriveId): number {
    return this.overdriveAt(id, this.save.upgrades[id]);
  }

  private overdriveAt(id: OverdriveId, level: number): number {
    return overdriveChance(id, level, this.atlas.overdrive) + this.relics.double();
  }

  ammoCap(kind: TowerKind): number {
    return Math.round(TOWER[kind].ammoCap * this.caps.ammoMul);
  }

  get speed(): number {
    const u = this.save.upgrades;
    return (PLAYER.baseSpeed + speedBonus(u.speed)) * (u.tractor ? 1.22 : 1) * (u.truck ? 1.15 : 1) * this.starSpeed * this.relics.speed() * (this.frenzyT > 0 ? 1.4 : 1);
  }
  /** Things of a kind one swing hits (one more when they are enemies). */
  get cleave(): number {
    return 1 + Math.floor(this.save.upgrades.power / 4);
  }
  get power(): number {
    return PLAYER.basePower + this.save.upgrades.power * PLAYER.powerPerLevel;
  }
  get reach(): number {
    return PLAYER.baseReach + this.save.upgrades.power * PLAYER.reachPerLevel + (this.save.upgrades.tractor ? 0.35 : 0) + this.atlas.reach;
  }

  // ---------------------------------------------------------------------------
  // lifecycle

  /** The season was won before a reload: finish it as soon as the game starts. */
  private pendingFinale: number | null = null;

  start(): void {
    if (this.pendingFinale !== null) {
      const b = this.pendingFinale;
      this.pendingFinale = null;
      this.finishSeason(b);
      return;
    }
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
    this.persist();
    this.owner.dispose();
    this.online.dispose();
    this.toasts.dispose();
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.persist);
    window.removeEventListener('pointerdown', this.onTouch, true);
    window.removeEventListener('keydown', this.onTouch, true);
    this.joystick.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.overlay.root.remove();
  }

  private onTouch = () => this.danger.awake();

  private onVisibility = () => {
    if (document.hidden) {
      this.hiddenAt ||= Date.now();
      this.persist();
      this.sfx.suspend();
      this.stop();
    } else {
      if (!this.owner.mine) this.lose();
      if (this.leaving) return;
      this.sfx.resume();
      if (this.hiddenAt) {
        // hours that were paid once are never paid again, whatever the clock does
        const s = this.save;
        this.grantOffline((Date.now() - Math.max(this.hiddenAt, s.lastSeen)) / 1000);
        s.lastSeen = Math.max(s.lastSeen, Date.now());
      }
      this.hiddenAt = 0;
      this.start();
    }
  };

  /** The save belongs to another tab now: this one stops for good. */
  private lose(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.stop();
    this.sfx.suspend();
    this.online.halt();
    this.hud.set({ elsewhere: true });
  }

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    const aspect = w / h;
    this.camera.aspect = aspect;
    if (aspect < 1) {
      // portrait phones: keep ~15 world units visible horizontally
      const hf = Math.atan(6.9 / 25);
      this.camera.fov = clamp((2 * Math.atan(Math.tan(hf) / aspect) * 180) / Math.PI, 38, 60);
      this.baseDist = 25;
    } else {
      this.camera.fov = 38;
      this.baseDist = 23;
    }
    this.camera.updateProjectionMatrix();
    this.fireworks.setViewport(h * this.renderer.getPixelRatio(), this.camera.fov);
    this.overlay.resize(w, h);
    this.alerts.resize(w, h);
  };

  persist = () => {
    if (this.leaving) return;
    if (!this.owner.mine) {
      this.lose();
      return;
    }
    const s = this.save;
    s.meta.bestWave = Math.max(s.meta.bestWave, s.wave);
    s.px = this.player.pos.x;
    s.pz = this.player.pos.z;
    // Build a snapshot that folds in everything currently in flight so a
    // reload never loses (or duplicates) items, coins or stolen gold.
    const sacks = this.workers.crew.cash;
    let gold = s.gold + this.pend.gold + sacks;
    const dropped: CarryType[] = [];
    const stolen: CarryType[] = [];
    for (const e of this.combat.enemies) {
      gold += e.stolen;
      stolen.push(...e.loot);
    }
    for (const pk of this.pickups.list) {
      if (pk.claimed) continue;
      if (pk.type === 'coin') gold += pk.value;
      else dropped.push(pk.type as CarryType);
    }
    const towers: SaveData['towers'] = {};
    for (const [k, t] of Object.entries(s.towers)) {
      const cfg = TOWER[t.kind];
      towers[Number(k)] = { kind: t.kind, ammo: Math.min(this.ammoCap(t.kind), t.ammo + (this.ammoPending.get(Number(k)) ?? 0) * cfg.ammoPerItem) };
    }
    const snap: SaveData = {
      ...s,
      gold,
      // gold in a Banker's sack is earned as soon as it is paid in: here already
      stats: sacks ? { ...s.stats, earned: s.stats.earned + sacks } : s.stats,
      coinPile: s.coinPile + this.pend.coinPile,
      stack: [...this.player.carrier.stack, ...this.pend.player],
      sawIn: Math.min(this.caps.sawIn, s.sawIn + this.sawInIncoming + (this.economy.sawT >= 0 ? 1 : 0)),
      sawOut: s.sawOut + this.pend.sawOut,
      masonIn: s.masonIn + this.masonInIncoming + (this.economy.masonT >= 0 ? 1 : 0),
      masonOut: s.masonOut + this.pend.masonOut,
      jewelIn: s.jewelIn + this.jewelInIncoming + (this.economy.jewelT >= 0 ? 1 : 0),
      jewelOut: s.jewelOut + this.pend.jewelOut,
      factories: this.factories.snapshot(),
      // what thieves carry is back on the shelves
      marketStock: [...s.marketStock, ...this.pend.market, ...stolen],
      towers,
      workerStacks: this.workers.list.map((w) => [...w.carrier.stack, ...w.carrier.inFlight]),
      walls: Object.fromEntries(Object.entries(s.walls).map(([id, hp]) => [id, Math.min(this.walls.maxHp(), hp + (this.repairIncoming.get(id) ?? 0))])),
      dropped: dropped.slice(0, 300),
      meta: { ...s.meta, spire: this.spire.snapshot() },
      // never move backwards (a rewound clock can't re-earn the same hours); a
      // hidden game isn't played: that time is paid when it is seen again
      lastSeen: Math.max(s.lastSeen, this.hiddenAt || Date.now()),
      waveTimer: this.siege.active ? Math.max(s.waveTimer, SIEGE.after) : this.combat.waveActive ? Math.max(s.waveTimer, 20) : s.waveTimer,
    };
    writeSave(snap);
  };

  setPaused(p: boolean): void {
    this.paused = p;
    if (p) this.joystick.cancel();
  }

  resetProgress(): void {
    if (!this.owner.mine) return this.lose();
    this.leaving = true;
    this.stop();
    clearSave();
    forgetCloud();
    this.reload();
  }

  private reload(): void {
    window.removeEventListener('pagehide', this.persist);
    document.removeEventListener('visibilitychange', this.onVisibility);
    location.reload();
  }

  /** Go on with another save (it passed checkSave). */
  replaceSave(next: SaveData): void {
    if (!this.owner.mine) return this.lose();
    this.leaving = true;
    this.stop();
    writeSave(next);
    this.reload();
  }

  /** Stars a New Season would award right now. */
  prestigeGain(): number {
    return this.season.gain();
  }

  /** The Elder Dragon is here (the season ends when it falls). */
  finale = false;

  /** "Challenge the Elder Dragon" (see systems/season.ts). */
  prestige(): void {
    this.season.begin();
    if (!this.finale) return;
    this.prestigeDismissed = true;
    this.hud.set({ prestige: null });
  }

  /** Prestige: wipe the season, keep (and grow) the stars, start fresh. */
  finishSeason(bonus: number): void {
    if (!this.owner.mine) return this.lose();
    this.workers.crew.settle();
    this.trophies.settle();
    const next = this.season.next(bonus);
    this.leaving = true;
    this.stop();
    writeSave(next);
    try {
      sessionStorage.setItem('bs-new-season', '1');
    } catch {
      /* ignore */
    }
    this.reload();
  }

  /** Look at the trials from anywhere. */
  showTrials(): void {
    this.sfx.pop();
    this.hud.set({ prestige: this.season.view(true) });
  }

  dismissPrestige(): void {
    this.prestigeDismissed = true;
    this.hud.set({ prestige: null });
  }

  private frame = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) dt = 1 / 60;
    this.trackPerf(dt);
    // hitstop and boss slow motion scale the simulation only; perf tracking and UI stay on real time
    const scale = this.paused ? 0 : this.feel.tick(dt);
    if (scale === 0) this.updateCamera(dt);
    else this.update(dt * scale);
    this.renderer.render(this.scene, this.camera);
  };

  private trackPerf(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    this.frameTimes.push(dt);
    if (this.frameTimes.length >= 120) {
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.frameTimes.length = 0;
      // adaptive resolution with hysteresis: drop when we can't hold ~52 fps,
      // recover when there's plenty of headroom.
      const floor = (window.devicePixelRatio || 1) >= 2.5 ? 1.25 : 1;
      if (avg > 1 / 52) {
        this.fastWindows = 0;
        if (++this.slowWindows >= 2 && this.pixelRatio > floor) {
          this.slowWindows = 0;
          this.setPixelRatio(Math.max(floor, this.pixelRatio - 0.25));
        }
      } else if (avg < 1 / 75) {
        this.slowWindows = 0;
        if (++this.fastWindows >= 4 && this.pixelRatio < this.maxPixelRatio) {
          this.fastWindows = 0;
          this.setPixelRatio(Math.min(this.maxPixelRatio, this.pixelRatio + 0.25));
        }
      } else {
        this.slowWindows = 0;
        this.fastWindows = 0;
      }
    }
  }

  private setPixelRatio(r: number): void {
    this.pixelRatio = r;
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // world queries used by systems

  zoneOpen(id: ZoneId): boolean {
    const z = ZONE_BY_ID[id];
    if (!z.unlock) return true;
    return !!this.save.unlocks[z.unlock]?.done;
  }

  private inOpen(x: number, z: number): boolean {
    for (const zn of ZONES) if (this.zoneOpen(zn.id) && inRect(zn.rect, x, z)) return true;
    return false;
  }

  walkable(x: number, z: number, m = 0.35): boolean {
    // the lagoon's water is never ground (landings, hoards, pets, treasure goblins)
    const L = BUILDINGS.lagoon;
    if ((x - L.x) ** 2 + (z - L.z) ** 2 < (L.r + m) ** 2) return false;
    return this.inOpen(x + m, z) && this.inOpen(x - m, z) && this.inOpen(x, z + m) && this.inOpen(x, z - m);
  }

  addCollider(x: number, z: number, r: number): void {
    this.colliders.push([x, z, r]);
  }

  /** Move an agent to (nx,nz) resolving collisions and walkable bounds. */
  moveAgent(p: THREE.Vector3, nx: number, nz: number, r: number, _ignore: ResNode | null): void {
    const ox = p.x;
    const oz = p.z;
    p.x = nx;
    p.z = nz;
    pushAll(p, r, this.colliders);
    pushOut(p, r, COIN_PILE.x, COIN_PILE.z, this.economy.gold.radius);
    const walls = this.walls.list;
    for (let i = 0; i < walls.length; i++) if (!walls[i].down) pushAll(p, r, walls[i].colliders);
    this.nodes.collide(p, r);
    if (!this.walkable(p.x, p.z)) {
      if (this.walkable(p.x, oz)) p.z = oz;
      else if (this.walkable(ox, p.z)) p.x = ox;
      else {
        p.x = ox;
        p.z = oz;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // effects helpers

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + (amount * this.save.meta.settings.shake) / 100);
  }

  /** Raise the shake to at least this much (never piles up on what's already shaking). */
  shakeTo(amount: number): void {
    this.trauma = Math.max(this.trauma, (amount * this.save.meta.settings.shake) / 100);
  }

  toast(text: string): void {
    this.toasts.push(text);
  }

  /** Good news that can wait until a raid is over. */
  news(text: string): void {
    if (!this.danger.raidOn) this.toast(text);
    else if (this.later.length < 4) this.later.push(text);
  }
  private later: string[] = [];

  /** Earned celebration, 1 tick … 5 spectacle (see systems/feel.ts). */
  react(tier: Tier, cause: string, pos?: THREE.Vector3): Tier {
    return this.feel.react(tier, cause, pos);
  }

  setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.save.meta.settings = { ...this.save.meta.settings, [k]: v };
    this.feel.applySettings();
    this.hud.set({ settings: this.save.meta.settings });
    if (k === 'haptics') this.feel.haptic('reveal');
    if (k === 'shake') this.trauma = 0;
    this.persist();
  }

  /** Keep a personal best. */
  record(k: RecordKey, v: number): void {
    this.records.note(k, v);
    this.orders.peak(k, v);
  }

  /** Count a sold item (customer or trader). */
  countSale(t: CarryType): void {
    const st = this.save.stats;
    st.sold++;
    if (t === 'brick') st.bricks++;
    else if (t === 'gem') st.gems++;
    else if (t === 'rune') st.soldRunes++;
    else if (t === 'goldbar') st.soldBars++;
    else if (t === 'pearl') st.soldPearls++;
    else if (t === 'fish') st.soldFish++;
  }

  /** Put unopened chests on the pile (tier 0 Wooden … 3 Elder). Persist before showing anything. */
  addChest(tier: number, n = 1): void {
    this.relics.addChest(tier, n);
  }

  overlayText(pos: THREE.Vector3, text: string, kind: FloatKind, yOff = 2): void {
    this.tmp2.set(pos.x, pos.y + yOff, pos.z);
    this.overlay.text(this.tmp2, text, kind);
  }

  private addTally(key: string, n: number, kind: 'gold' | 'wood' | 'stone' | 'info'): void {
    const t = this.tally.get(key) ?? { n: 0, t: 0.25, kind };
    t.n += n;
    this.tally.set(key, t);
  }

  private flushTally(dt: number): void {
    for (const [k, t] of this.tally) {
      t.t -= dt;
      if (t.t <= 0) {
        if (t.n > 0) {
          const pos = this.player.pos;
          this.overlayText(pos, `+${Math.round(t.n)}`, t.kind, 2.4 + Math.min(BADGE_H / 2, this.player.carrier.totalHeight() * 0.5));
        }
        this.tally.delete(k);
      }
    }
  }

  /** `back`: so much of it was earned before. */
  addGold(n: number, pos: THREE.Vector3 | null, fx = false, back = 0): void {
    this.save.gold += n;
    this.save.stats.earned += n - back;
    if (fx && pos) {
      this.overlayText(pos, `+${Math.round(n)}`, 'big', 2.6);
      this.particles.burst(pos.x, 1.4, pos.z, { count: 18, color: [0xffc93c, 0xffe27a, 0xffffff], speed: 4, up: 5, size: 0.11 });
    }
  }

  // ---------------------------------------------------------------------------
  // harvesting & item flow

  /** Shared hit logic for player and workers (`soft`: one of many at once, without the shake). */
  hitNode(n: ResNode, dmg: number, from: THREE.Vector3, hitter: Player | Worker, soft = false): void {
    const isTree = !isMineral(n.kind);
    const crystal = n.kind === 'crystal';
    const near = Math.hypot(n.x - this.player.pos.x, n.z - this.player.pos.z) < 14;
    if (near) {
      if (isTree) this.sfx.chop();
      else this.sfx.mine();
    }
    const h = isTree ? 1.0 : crystal ? 1.0 : 0.6;
    this.particles.burst(n.x, h, n.z, {
      count: soft ? 4 : isTree ? 8 : 9,
      color: isTree ? [0xc58a4e, 0xf0c98e, 0x8a5a2e] : crystal ? [0xb388ff, 0xd7c2ff, 0xffffff] : n.kind === 'fishspot' ? [0x9fe8ff, 0xffffff, 0x3fd0d4] : [0x9aa3ad, 0x6f7884, 0xd6dde4],
      speed: 3.5,
      up: 3.5,
      size: 0.1,
      life: 0.6,
    });
    if (isTree && !soft) this.particles.burst(n.x, 2.2, n.z, { count: 5, color: [0x58c24a, 0x8ee05a, 0x3f9a3a], speed: 2, up: 1, size: 0.13, life: 1.1, gravity: 3, drag: 2.5 });
    if (hitter === this.player && !soft) this.shake(0.15);
    this.nodes.hit(n, dmg, from.x, from.z, hitter);
  }

  private onFelled(n: ResNode): void {
    const isTree = !isMineral(n.kind);
    const crystal = n.kind === 'crystal';
    const near = Math.hypot(n.x - this.player.pos.x, n.z - this.player.pos.z) < 16;
    if (near) {
      if (isTree) this.sfx.fell();
      if (n.lastHitter === this.player) {
        this.shake(isTree ? 0.4 : 0.3);
        this.feel.haptic('fell');
      }
    }
    if (isTree) this.save.stats.felled++;
    this.particles.burst(n.x, isTree ? 1.8 : 0.6, n.z, {
      count: isTree ? 22 : 16,
      color: isTree ? [0x58c24a, 0x8ee05a, 0xf0c98e, 0xffffff] : crystal ? [0xb388ff, 0x8f5bff, 0xffffff, 0xff4fd8] : n.kind === 'ore' ? [0x9aa3ad, 0xffd23f, 0xffb000, 0xffffff] : n.kind === 'obsidian' ? [0x2a2230, 0xff5a1f, 0xffb000] : [0x9aa3ad, 0xd6dde4, 0x9fe8ff],
      speed: 5,
      up: 5,
      size: 0.14,
    });
    const hitter = n.lastHitter as Player | Worker | null;
    const carrier = hitter instanceof Player ? hitter.carrier : (hitter as Worker | null)?.carrier;
    const type: CarryType = nodeItem(n.kind);
    const delay = isTree ? 0.45 : 0.1;
    const byPlayer = carrier === this.player.carrier;
    const golden = n.golden;
    // felling something gives the FRENZY meter an extra kick
    if (byPlayer) {
      this.save.stats.nodes++;
      this.chargeFrenzy();
      this.relics.onFelled(n);
    }
    this.atlas.onFelled(n, byPlayer);
    const extra = Math.min(MAX_EXTRA_YIELD, (byPlayer ? this.relics.extraYield(n) : 0) + this.renown.extraYield(n, byPlayer));
    // an Ancient pays its own amount: nothing multiplies it
    const ancient = !!n.ancient;
    const yields = ancient ? this.renown.ancientItems(n) : (n.yields + extra) * (golden ? 4 : 1) * (byPlayer && this.frenzyT > 0 ? 2 : 1);
    if (type === 'pearl') this.save.stats.pearls += yields;
    else if (type === 'fish') this.save.stats.fish += yields;
    if (golden) {
      this.save.stats.golden++;
      n.golden = false;
      n.dirty = true;
      const gold = Math.round((30 + this.save.wave * 12) * this.valueMul * (1 + this.perk('golden') * 0.35) * this.relics.goldenPay());
      for (let i = 0; i < 18; i++) this.pickups.spawn('coin', n.x, 1.2, n.z, gold / 18, 4.5);
      this.overlay.text(this.tmp.set(n.x, 3.2, n.z), `GOLDEN! +${gold}`, 'big');
      this.sfx.jackpot();
      if (near) this.shake(0.55);
      if (near) this.react(2, 'golden', this.tmp.set(n.x, 0, n.z));
      this.particles.burst(n.x, 1.6, n.z, { count: 60, color: [0xffc93c, 0xffe27a, 0xffffff, 0xff9f1c], speed: 7, up: 10, size: 0.17, life: 1.4, gravity: 10 });
    }
    if (byPlayer && !ancient) for (let i = 0; i < yields && this.ascension.open && this.player.carrier.free < yields; i++) if (!this.ascension.freeOne(type)) break;
    // reserve stack space right away so the chopper doesn't over-commit
    const k = carrier ? Math.min(yields, Math.max(0, carrier.free)) : 0;
    for (let i = 0; i < k; i++) this.reserve(type, carrier!);
    if (ancient) this.renown.onAncient(n, type, yields, yields - k);
    else this.renown.onFelled(n, byPlayer, golden);
    const drops = ancient ? k : yields;
    for (let i = 0; i < drops; i++) {
      const fromX = n.x + (isTree ? n.fallX * (0.6 + (i % 4) * 0.6) : 0);
      const fromZ = n.z + (isTree ? n.fallZ * (0.6 + (i % 4) * 0.6) : 0);
      setTimeoutGame(this, delay + i * (drops > 6 ? 0.04 : 0.08), () => {
        const from = new THREE.Vector3(fromX, 0.4, fromZ);
        if (carrier && i < k) {
          this.launchReserved(type, from, carrier);
          if (carrier === this.player.carrier) this.addTally(crystal ? 'crystal' : 'harvest', 1, isTree ? 'wood' : crystal ? 'info' : 'stone');
        } else this.pickups.spawn(type, fromX, 0.4, fromZ, 1, 1.5);
      });
    }
  }

  /** Fly an item into a carrier's stack (reserves capacity immediately). */
  sendToCarrier(type: CarryType, from: THREE.Vector3, carrier: Carrier, dur = 0.42): void {
    this.reserve(type, carrier);
    this.launchReserved(type, from, carrier, dur);
  }

  /** Claim a stack slot for an item that will arrive later. */
  private reserve(type: CarryType, carrier: Carrier): void {
    carrier.incoming++;
    if (carrier === this.player.carrier) this.pend.player.push(type);
    else carrier.inFlight.push(type);
  }

  private launchReserved(type: CarryType, from: THREE.Vector3, carrier: Carrier, dur = 0.42): void {
    const slot = carrier.stack.length + carrier.incoming - 1;
    const out = new THREE.Vector3();
    this.flyers.launch(type, from, () => carrier.slotWorld(Math.min(slot, carrier.stack.length + carrier.incoming - 1), out), () => {
      carrier.incoming--;
      carrier.push(type);
      if (carrier === this.player.carrier) {
        removeOne(this.pend.player, type);
        this.sfx.pop();
        this.feel.haptic('item');
      } else removeOne(carrier.inFlight, type);
    }, dur, 1.4 + Math.random() * 0.4);
  }

  collectPickups(pos: THREE.Vector3, carrier: Carrier, radius: number, types: readonly ItemType[]): void {
    const r2 = radius * radius;
    for (const p of this.pickups.list) {
      if (p.claimed || p.vy !== 0 || !types.includes(p.type)) continue;
      if ((p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 > r2) continue;
      const from = new THREE.Vector3(p.x, p.y, p.z);
      if (p.type === 'coin') {
        p.claimed = true;
        const v = p.value;
        const back = p.back;
        this.pend.gold += v;
        this.flyers.launch('coin', from, () => this.tmp.set(this.player.pos.x, 1.2, this.player.pos.z), () => {
          this.pend.gold -= v;
          this.addGold(v, null, false, back);
          this.addTally('coins', v, 'gold');
          this.sfx.coin();
        }, 0.3, 1);
      } else if (carrier.free > 0 || (carrier === this.player.carrier && this.ascension.open && this.ascension.canRoom(p.type as CarryType) && this.ascension.freeOne(p.type as CarryType))) {
        p.claimed = true;
        this.sendToCarrier(p.type as CarryType, from, carrier, 0.32);
      }
    }
  }

  depositToSaw(from: THREE.Vector3): void {
    this.sawInIncoming++;
    const slot = this.save.sawIn + this.sawInIncoming - 1;
    const dest = this.economy.logPileSlot(Math.min(slot, this.caps.sawIn - 1), new THREE.Vector3());
    this.flyers.launch('log', from, () => dest, () => {
      this.sawInIncoming--;
      this.save.sawIn++;
      this.sfx.drop();
    }, 0.38, 1.4);
  }

  depositToMarket(type: CarryType, from: THREE.Vector3): void {
    this.marketIncoming++;
    this.pend.market.push(type);
    const slot = this.save.marketStock.length + this.marketIncoming - 1;
    const dest = this.economy.stockSlot(Math.min(slot, this.caps.market - 1), new THREE.Vector3());
    this.flyers.launch(type, from, () => dest, () => {
      this.marketIncoming--;
      removeOne(this.pend.market, type);
      this.save.marketStock.push(type);
      this.sfx.drop();
    }, 0.38, 1.4);
  }

  depositToMason(from: THREE.Vector3): void {
    this.masonInIncoming++;
    const slot = this.save.masonIn + this.masonInIncoming - 1;
    const dest = this.economy.stonePileSlot(Math.min(slot, this.caps.masonIn - 1), new THREE.Vector3());
    this.flyers.launch('stone', from, () => dest, () => {
      this.masonInIncoming--;
      this.save.masonIn++;
      this.sfx.drop();
    }, 0.38, 1.4);
  }

  depositToJeweler(from: THREE.Vector3): void {
    this.jewelInIncoming++;
    const slot = this.save.jewelIn + this.jewelInIncoming - 1;
    const dest = this.economy.crystalPileSlot(Math.min(slot, this.caps.jewelIn - 1), new THREE.Vector3());
    this.flyers.launch('crystal', from, () => dest, () => {
      this.jewelInIncoming--;
      this.save.jewelIn++;
      this.sfx.drop();
    }, 0.38, 1.4);
  }

  takeGemFromJeweler(carrier: Carrier): void {
    if (this.save.jewelOut <= 0) return;
    this.save.jewelOut--;
    const from = this.economy.gemPileSlot(this.save.jewelOut, new THREE.Vector3());
    this.sendToCarrier('gem', from, carrier, 0.34);
  }

  takeBrickFromMason(carrier: Carrier): void {
    if (this.save.masonOut <= 0) return;
    this.save.masonOut--;
    const from = this.economy.brickPileSlot(this.save.masonOut, new THREE.Vector3());
    this.sendToCarrier('brick', from, carrier, 0.34);
  }

  takePlankFromSaw(carrier: Carrier): void {
    if (this.save.sawOut <= 0) return;
    this.save.sawOut--;
    const from = this.economy.plankPileSlot(this.save.sawOut, new THREE.Vector3());
    this.sendToCarrier('plank', from, carrier, 0.34);
  }

  hurtPlayer(dmg: number, from: THREE.Vector3): void {
    const p = this.player;
    if (p.dead > 0 || p.invuln > 0) return;
    dmg *= this.war.plate();
    p.hp -= dmg;
    p.lastHurt = this.time;
    p.rig.flash();
    this.sfx.hurt();
    this.feel.haptic('hurt');
    this.shake(0.22);
    const dx = p.pos.x - from.x;
    const dz = p.pos.z - from.z;
    const l = Math.hypot(dx, dz) || 1;
    this.moveAgent(p.pos, p.pos.x + (dx / l) * 0.35, p.pos.z + (dz / l) * 0.35, PLAYER.radius, null);
    this.overlayText(p.pos, `-${Math.round(dmg)}`, 'bad', 2.2);
    if (p.hp > 0 && p.hp < this.maxHp * 0.3 && p.hp + dmg >= this.maxHp * 0.3) {
      this.overlayText(p.pos, '❗ LOW HP', 'big', 3);
      this.sfx.alarm();
      this.feel.haptic('alarm');
    }
    if (p.hp <= 0 && this.relics.revive()) return;
    if (p.hp <= 0) {
      p.hp = 0;
      this.feel.haptic('boss');
      p.dead = this.danger.raidOn ? REGEN.down : 2.2;
      // drop half of the stack, in a raid a quarter (a siege and the Elder take nothing)
      const drop = this.siege.active || this.finale ? 0 : Math.ceil(p.carrier.count / (this.danger.raidOn ? 4 : 2));
      for (let i = 0; i < drop; i++) {
        const t = p.carrier.take(CARRY_TYPES, this.tmp);
        if (t) this.pickups.spawn(t, this.tmp.x, this.tmp.y, this.tmp.z, 1, 3.5);
      }
      this.particles.burst(p.pos.x, 1, p.pos.z, { count: 30, color: [0xffffff, 0xe8483a, 0xffd166], speed: 5, up: 6, size: 0.15 });
      if (this.finale) this.toast('You were knocked out! Get back and hit it!');
      else if (!this.siege.active) this.toast(this.danger.raidOn ? '💫 You dropped some items. The raid goes on!' : 'You were knocked out! Dropped some items.');
      this.shake(0.5);
      this.siege.onKnockout();
    }
  }

  // ---------------------------------------------------------------------------
  // unlocks

  unlockRemaining(u: UnlockDef): Record<string, number> {
    const paid = this.save.unlocks[u.id]?.paid ?? {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(u.cost)) out[k] = Math.max(0, (v ?? 0) - (paid[k] ?? 0));
    return out;
  }

  private refreshUnlockPads(animate: boolean): void {
    for (const u of UNLOCKS) {
      const pad = this.padById.get(u.id)!;
      const done = this.save.unlocks[u.id]?.done;
      const ready = !u.requires || this.save.unlocks[u.requires]?.done;
      if (done || (u.kind === 'tower' && this.season.vow('noTowers'))) {
        if (pad.visible) pad.hide(animate);
        continue;
      }
      if (ready && !pad.visible) pad.show(animate);
      this.updateUnlockLabel(u, pad);
    }
  }

  private updateUnlockLabel(u: UnlockDef, pad: Pad): void {
    const rem = this.unlockRemaining(u);
    const lines: PadLine[] = Object.entries(rem).map(([k, v]) => ({ icon: ICON[k], text: fmt(Math.ceil(v)), done: v <= 0 }));
    pad.setLabel(u.label, lines, u.kind === 'tower' ? (u.tower === 'arrow' ? 'bow' : 'cata') : u.kind === 'monument' ? 'statue' : u.kind === 'building' ? 'brick' : u.kind === 'jeweler' ? 'gem' : u.id === 'caverns' ? 'crystal' : u.id === 'lagoon' ? 'pearl' : u.id === 'smelter' || u.id === 'frost' ? 'goldbar' : u.id === 'runeforge' || u.id === 'ember' ? 'rune' : u.kind === 'wall' ? 'wall' : 'lock');
    let total = 0;
    let paid = 0;
    for (const [k, v] of Object.entries(u.cost)) {
      total += v ?? 0;
      paid += (v ?? 0) - rem[k];
    }
    pad.progress = total ? paid / total : 1;
  }

  private completeUnlock(u: UnlockDef, animate: boolean): void {
    const st = (this.save.unlocks[u.id] ??= { paid: {}, done: false });
    st.done = true;
    const pad = this.padById.get(u.id)!;
    if (u.kind === 'zone') {
      for (const z of ZONES) {
        if (z.unlock !== u.id) continue;
        if (animate) {
          this.world.revealZone(z.id);
          this.nodes.revealZone(z.id, true, u.x, u.z);
        } else {
          this.world.showZone(z.id);
        }
      }
      if (animate && u.id === 'lagoon') this.addTimer(1.2, () => this.toast('Fish at the shore, open oysters for pearls, or hire Fishers!'));
    } else if (u.tower && u.towerSlot !== undefined) {
      const slot = u.towerSlot;
      if (!this.save.towers[slot]) this.save.towers[slot] = { kind: u.tower, ammo: Math.round(this.ammoCap(u.tower) * 0.4) };
      const t = this.combat.addTower(slot, u.tower, u.x, u.z, animate);
      const ap = new Pad('ammo', `ammo${slot}`, t.padX, t.padZ, 1.9, u.tower === 'arrow' ? 0xffb38a : 0xc0c8d0, true);
      ap.setLabel('Ammo', [], TOWER[u.tower].ammoItem === 'log' ? 'log' : 'stone');
      this.pads.push(ap);
      this.padById.set(ap.id, ap);
      this.ammoPads.set(slot, ap);
      this.scene.add(ap.group);
      if (animate) ap.show(true);
    } else if (u.kind === 'wall') {
      this.walls.build(u.id, animate);
      if (!this.repairPads.has(u.id)) {
        const rp = new Pad('repair', `repair:${u.id}`, u.x, u.z, 2.2, 0xd9a066, true);
        rp.setLabel('Repair', [], 'wall');
        this.pads.push(rp);
        this.padById.set(rp.id, rp);
        this.repairPads.set(u.id, rp);
        this.scene.add(rp.group);
        if (animate) rp.show(true);
      }
    } else if (u.kind === 'building') {
      this.world.addMason(animate);
      for (const c of MASON_COLLIDERS) this.addCollider(...c);
      for (const id of ['masonIn', 'masonOut']) this.padById.get(id)!.show(animate);
      this.applyUpgrades();
    } else if (u.kind === 'factory') {
      const id = u.id as FactoryId;
      this.factories.build(id, animate);
      for (const c of factoryColliders(FACTORY_BY_ID[id])) this.addCollider(...c);
      for (const k of ['in', 'out']) this.padById.get(`${id}:${k}`)!.show(animate);
      this.applyUpgrades();
      const d = FACTORY_BY_ID[id];
      if (animate) this.addTimer(1.2, () => this.toast(`Bring ${itemName(d.input)} to the ${d.label}: it makes ${itemName(d.output)}!`));
    } else if (u.kind === 'jeweler') {
      this.world.addJeweler(animate);
      for (const c of JEWELER_COLLIDERS) this.addCollider(...c);
      for (const id of ['jewelIn', 'jewelOut']) this.padById.get(id)!.show(animate);
      this.applyUpgrades();
      if (animate) this.addTimer(1.2, () => this.toast('Bring crystals to the Jeweler, sell the gems at the market!'));
    } else if (u.kind === 'monument') {
      this.world.addStatue(animate);
      for (const c of STATUE_COLLIDERS) this.addCollider(...c);
      this.padById.get('prestige')!.show(animate);
      this.padById.get('offering')!.show(animate);
      // what is on the back right now was not brought for it
      this.offeringWait = animate;
      this.ascension.relabel();
      // never pop the dialog on someone who was just paying for the statue
      this.prestigeDismissed = true;
      if (animate) this.addTimer(1.2, () => this.toast('🏺 Ascension Trials: the star pad shows what a New Season asks for'));
    }
    if (animate) {
      pad.hide(true);
      this.sfx.unlock2();
      this.shake(0.45);
      this.particles.burst(u.x, 1, u.z, { count: 60, color: [0xff6f61, 0xffe14a, 0x7ae582, 0x6ec6ff, 0xffffff, 0xb18cff], speed: 7, up: 9, size: 0.16, life: 1.4, gravity: 10 });
      this.toast(`${u.label} unlocked!`);
      // regions and buildings are milestones; towers and walls just pop
      this.react(u.kind === 'tower' || u.kind === 'wall' ? 3 : 4, u.kind === 'monument' ? 'monument' : 'unlock', this.tmp.set(u.x, 0, u.z));
      this.refreshUnlockPads(true);
      this.spire.refresh(true);
      this.persist();
    }
  }

  /** Nearest pad that currently wants stone (unlock or catapult ammo). */
  private stoneSink(includeMason = true): { x: number; z: number; hint: string } | null {
    const p = this.player.pos;
    let best: { x: number; z: number; hint: string } | null = null;
    let bd = Infinity;
    const consider = (x: number, z: number, hint: string) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bd) {
        bd = d;
        best = { x, z, hint };
      }
    };
    for (const u of UNLOCKS) {
      const pad = this.padById.get(u.id);
      if (!pad?.visible || this.save.unlocks[u.id]?.done) continue;
      if ((this.unlockRemaining(u).stone ?? 0) > 0) consider(u.x, u.z, `Bring stones to ${u.label}`);
    }
    for (const t of this.combat.towers) {
      const st = this.save.towers[t.slot];
      if (st?.kind === 'catapult' && !this.danger.towerBroken(t.slot) && st.ammo < this.ammoCap('catapult') - TOWER.catapult.ammoPerItem) consider(t.padX, t.padZ, 'Load stones into the catapult');
    }
    if (includeMason && this.world.mason && !this.danger.isBroken('mason') && this.save.masonIn + this.masonInIncoming < this.caps.masonIn) consider(BUILDINGS.masonIn.x, BUILDINGS.masonIn.z, 'Turn stones into bricks at the Stonemason');
    return best;
  }

  /** True while a visible unlock pad or catapult still wants stone. */
  private stoneNeeded(): boolean {
    for (const u of UNLOCKS) {
      const pad = this.padById.get(u.id);
      if (!pad?.visible || this.save.unlocks[u.id]?.done) continue;
      if ((this.unlockRemaining(u).stone ?? 0) > 0) return true;
    }
    for (const t of Object.values(this.save.towers)) if (t.kind === 'catapult' && t.ammo < this.ammoCap('catapult')) return true;
    if (this.world.mason && this.save.masonIn + this.masonInIncoming < this.caps.masonIn) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // upgrades

  upgradeList(): HudUpgrade[] {
    const u = this.save.upgrades;
    const num = (n: number) => (Math.round(n * 10) / 10).toString();
    const list: HudUpgrade[] = [];
    const mk = (id: UpgradeId, label: string, desc: string, next: string) => {
      const lvl = u[id];
      const locked = this.upgradeLocked(id);
      list.push({ id, level: lvl, max: UPGRADE_MAX[id], cost: upgradeCost(id, lvl), label, desc, next, locked, endless: id === 'mastery' });
    };
    // endless Mastery: shows up (first) once everything else is maxed, and stays
    if (this.masteryOpen) {
      const m = u.mastery;
      mk('mastery', `Mastery ${m + 1}`, `+${Math.round(m * MASTERY.valuePerLevel * 100)}% gold · +${Math.round(Math.min(MASTERY.maxSpeed, m * MASTERY.speedPerLevel) * 100)}% speed`, `+${Math.round((m + 1) * MASTERY.valuePerLevel * 100)}% gold`);
    }
    const petLvl = u.pet;
    mk('pet', petLvl ? 'Pet Fox' : 'Adopt a Fox', petLvl ? `fetches within ${Math.round(PET.baseRadius + (petLvl - 1) * PET.radiusPerLevel)}m` : 'fetches coins & loot for you', petLvl ? `${Math.round(PET.baseRadius + petLvl * PET.radiusPerLevel)}m · faster` : 'a loyal fluffy helper');
    const sp = PLAYER.baseSpeed + speedBonus(u.speed);
    mk('speed', 'Move Speed', `${num(sp)} m/s`, `${num(PLAYER.baseSpeed + speedBonus(u.speed + 1))} m/s`);
    const pw = this.power;
    mk('power', 'Chop Power', `${pw} dmg · ${num(this.reach)}m`, `${pw + PLAYER.powerPerLevel} dmg · ${num(this.reach + PLAYER.reachPerLevel)}m`);
    const cap = this.player.carrier.capacity;
    mk('capacity', 'Back Capacity', `${cap} items`, `${this.capacityAt(u.capacity + 1)} items`);
    const nextHire = HIRE_ORDER[u.workers] ?? 'lumberjack';
    mk('workers', nextHire === 'carrier' ? 'Hire Carrier' : 'Hire Lumberjack', `${u.workers} helpers`, nextHire === 'carrier' ? 'hauls planks → market' : 'chops trees → sawmill');
    const c = this.caps;
    const od = (id: OverdriveId, lvl = u[id]) => {
      const p = this.overdriveAt(id, lvl);
      return p > 0 ? ` · x2 ${Math.round(p * 1000) / 10}%` : '';
    };
    const nc = buildingCaps({ ...u, sawmill: u.sawmill + 1, market: u.market + 1, towers: u.towers + 1, mason: u.mason + 1 });
    const vm = (1 + u.value * 0.1) * 100;
    mk('value', 'Better Prices', `+${Math.round(vm - 100)}% gold per sale`, `+${Math.round(vm - 90)}%`);
    mk('sawmill', 'Sawmill', `${c.sawIn} logs · ${num(c.sawTime)}s${od('sawmill')}`, `${nc.sawIn} logs · ${num(nc.sawTime)}s${od('sawmill', u.sawmill + 1)}`);
    mk('market', 'Market', `${c.market} stock · ${c.queue} buyers`, `${nc.market} stock · ${nc.queue} buyers`);
    mk('towers', 'Towers', `ammo x${num(c.ammoMul)} · dmg x${num(c.dmgMul)}`, `ammo x${num(nc.ammoMul)} · dmg x${num(nc.dmgMul)}`);
    const wl = u.walls;
    mk('walls', 'Wall Strength', `${this.walls.maxHp()} HP${wl >= 4 ? ' · spikes' : ''}`, `${wallHp(wl + 1)} HP${wl + 1 === 4 ? ' · stone and spikes!' : ''}`);
    mk('crew', 'Crew Training', `helpers +${u.crew * 8}% speed · +${u.crew} cap`, `+${(u.crew + 1) * 8}% · +${u.crew + 1}`);
    const miners = this.workers.countOf('miner');
    mk('miners', 'Hire Miner', `${miners} miners`, 'mines rocks → stonemason');
    mk('mason', 'Stonemason', `${c.masonIn} stones · ${num(c.masonTime)}s${od('mason')}`, `${nc.masonIn} stones · ${num(nc.masonTime)}s${od('mason', u.mason + 1)}`);
    const nj = buildingCaps({ ...u, jeweler: u.jeweler + 1 });
    mk('jeweler', 'Jeweler', `${c.jewelIn} crystals · ${num(c.jewelTime)}s${od('jeweler')}`, `${nj.jewelIn} crystals · ${num(nj.jewelTime)}s${od('jeweler', u.jeweler + 1)}`);
    for (const f of FACTORIES) {
      const cur = this.factories.caps(f);
      const nxt = { in: f.capIn + (u[f.upg] + 1) * 12, time: f.time * Math.pow(0.87, u[f.upg] + 1) };
      mk(f.upg, f.label, `${cur.in} ${f.input} · ${num(cur.time)}s${od(f.id)}`, `${nxt.in} · ${num(nxt.time)}s${od(f.id, u[f.upg] + 1)}`);
    }
    const dig = this.workers.countOf('digger');
    mk('diggers', 'Hire Digger', `${dig} diggers`, 'mines gold ore & obsidian');
    const fishers = this.workers.countOf('fisher');
    mk('fishers', 'Hire Fisher', `${fishers} fishers`, 'fish & pearls → market');
    // the Crew tab shows the ones still to come
    for (const d of HELPERS) if (isCamp(d.kind) && !this.workers.crew.locked(d.upg)) mk(d.upg, `Hire ${d.name}`, `${this.workers.countOf(d.kind)} ${d.many.toLowerCase()}`, d.job.split(':')[0].split(',')[0].toLowerCase());
    mk('truck', 'Monster Truck', u.truck ? 'Owned' : 'Needs the Mini Tractor', '+40 cap · +15% speed');
    const pros = this.workers.countOf('prospector');
    mk('prospectors', 'Hire Prospector', `${pros} prospectors`, 'mines crystals → jeweler');
    mk('tractor', 'Mini Tractor', u.tractor ? 'Owned' : 'Ride in style', '+22% speed · +20 cap');
    return list;
  }

  /** Why an upgrade can't be bought right now. */
  upgradeLocked(id: UpgradeId): string | undefined {
    const req = UPGRADE_REQUIRES[id];
    if (req && !this.save.unlocks[req]?.done) return `Build the ${UNLOCK_BY_ID[req].label}`;
    if (id === 'walls' && !this.walls.list.length) return 'Build a camp wall first';
    if (this.save.upgrades[id] >= UPGRADE_MAX[id]) return undefined;
    return this.workers.crew.locked(id) ?? this.season.locked(id);
  }

  buyUpgrade(id: UpgradeId): boolean {
    const u = this.save.upgrades;
    if (u[id] >= UPGRADE_MAX[id]) return false;
    if (this.upgradeLocked(id) || (id === 'mastery' && !this.masteryOpen) || (id === 'truck' && !u.tractor)) {
      this.sfx.deny();
      return false;
    }
    const prevWallHp = this.walls.maxHp();
    const hadMastery = this.masteryOpen;
    const cost = upgradeCost(id, u[id]);
    if (this.save.gold < cost) {
      this.sfx.deny();
      return false;
    }
    this.save.gold -= cost;
    if (id === 'workers') {
      const kind = HIRE_ORDER[u.workers] ?? 'lumberjack';
      this.save.workers.push(kind);
      this.workers.hire(kind, true);
      this.toast(kind === 'carrier' ? 'A carrier joined your camp!' : 'A lumberjack joined your camp!');
    } else if (id in HIRE_KIND) {
      const kind = HIRE_KIND[id as HireId];
      this.save.workers.push(kind);
      this.workers.hire(kind, true);
      this.toast(JOINED[id as HireId]);
    }
    u[id]++;
    if (id === 'pet') {
      if (u.pet === 1) {
        this.spawnPet(true);
        this.toast('🦊 A fox joined you! It fetches coins and loot.');
      } else this.pet?.setLevel(u.pet);
    }
    if (id === 'mastery') {
      this.season.remember();
      this.toast(`👑 Mastery ${u.mastery}! +${Math.round(u.mastery * MASTERY.valuePerLevel * 100)}% gold`);
      this.react(3, 'mastery');
    }
    if (id === 'tractor') {
      this.player.setTractor(true);
      this.toast('Vroom! Mini Tractor unlocked!');
    }
    if (id === 'truck') {
      this.player.setTruck(true);
      this.toast('🛻 MONSTER TRUCK! +40 capacity, +15% speed');
      this.react(4, 'truck');
    }
    this.applyUpgrades();
    if (id === 'walls') this.walls.onUpgrade(prevWallHp);
    this.sfx.upgrade();
    if (!hadMastery && this.masteryOpen) {
      this.addTimer(0.8, () => this.toast('👑 Everything maxed! MASTERY unlocked: endless upgrades'));
      this.react(4, 'allmaxed');
    } else if (UPGRADE_MAX[id] > 1 && u[id] >= UPGRADE_MAX[id] && id !== 'mastery') {
      // one-off purchases have their own message
      const crew = UPG_NAME[id];
      this.toast(crew ? `MAXED OUT! ${crew} ${id === 'workers' ? 'is' : 'are'} complete` : `MAXED OUT! ${this.upgradeList().find((x) => x.id === id)?.label ?? id} is fully upgraded`);
      this.react(3, 'maxed');
    }
    const p = this.player.pos;
    this.particles.burst(p.x, 1.2, p.z, { count: 30, color: [0x6ec6ff, 0xffffff, 0xffe14a], speed: 4, up: 7, size: 0.13 });
    this.player.rig.squash = 1;
    this.syncHud(true);
    this.persist();
    return true;
  }

  /** Bought in the Kingdom window (Crew tab). */
  buyFromHub(id: UpgradeId): void {
    this.sfx.unlock();
    this.buyUpgrade(id);
    this.hub.refresh();
  }

  /** Every finite upgrade is at its cap (Mastery takes over). Later additions don't count. */
  allMaxed(): boolean {
    const u = this.save.upgrades;
    return (Object.keys(UPGRADE_MAX) as UpgradeId[]).every((k) => MASTERY_FREE.has(k) || u[k] >= UPGRADE_MAX[k] || this.season.excused(k));
  }

  /** Mastery can be bought; once owned it never hides again. */
  get masteryOpen(): boolean {
    return this.save.upgrades.mastery > 0 || this.allMaxed();
  }

  private spawnPet(animate: boolean): void {
    if (this.pet) return;
    this.pet = new Pet(this, this.save.upgrades.pet);
    this.pet.placeNear();
    overLabels(this.pet.group);
    this.scene.add(this.pet.group);
    if (animate) {
      this.pet.group.scale.setScalar(0.01);
      this.particles.burst(this.pet.pos.x, 0.6, this.pet.pos.z, { count: 30, color: [0xff9a3c, 0xffffff, 0xffe14a], speed: 4, up: 6, size: 0.12 });
    }
  }

  toggleMute(): void {
    this.save.muted = !this.save.muted;
    this.sfx.setMuted(this.save.muted);
    this.syncHud(true);
  }

  // ---------------------------------------------------------------------------
  // per-frame

  private update(dt: number): void {
    this.time += dt;
    windUniform.value = this.time;
    this.items.begin();
    this.overlay.beginBars();

    this.updatePlayer(dt);
    this.updatePads(dt);
    this.economy.update(dt, this.time);
    this.factories.update(dt, this.time);
    this.workers.update(dt, this.time);
    this.war.update(dt);
    this.siege.update(dt);
    this.danger.update(dt);
    this.combat.update(dt, this.time);
    this.dragon.update(dt, this.time);
    this.trophies.update(dt);
    this.records.update(dt);
    this.pet?.update(dt, this.time);
    const fr = this.friendlies;
    fr.length = 0;
    if (this.player.dead <= 0) fr.push(this.player.pos);
    // sentries outside don't hold the gates open
    for (const w of this.workers.list) if (w.kind !== 'guard' || w.state !== 'idle') fr.push(w.pos);
    if (this.pet) fr.push(this.pet.pos);
    for (const c of this.economy.customers) fr.push(c.pos);
    this.walls.update(dt, fr);
    this.nodes.update(dt);
    this.renown.update(dt);
    this.spire.update(dt);
    this.atlas.update(dt);
    this.world.update(dt, this.time);
    this.ascension.update(dt);

    // pickups: player auto-collects nearby items & coins
    if (this.player.dead <= 0) {
      const pull = this.relics.v('magnet') + this.atlas.magnet;
      this.collectPickups(this.player.pos, this.player.carrier, 1.7 + pull, CARRY_TYPES);
      this.collectPickups(this.player.pos, this.player.carrier, 3.6 + pull, COIN_ONLY);
    }

    // render dynamic items
    this.player.carrier.render(this.items, this.time, this.tmp);
    this.crates.update(dt, this.time, this.player.carrier, this.save.meta.chests);
    this.workers.render(this.time);
    this.economy.render();
    this.economy.gold.update(dt, this.time, this.save.coinPile, this);
    // it grows: whoever stands at its foot steps back
    const pp = this.player.pos;
    if ((pp.x - COIN_PILE.x) ** 2 + (pp.z - COIN_PILE.z) ** 2 < this.economy.gold.radius ** 2) this.moveAgent(pp, pp.x + 1e-3, pp.z, PLAYER.radius, null);
    this.factories.render();
    this.combat.render();
    this.flyers.update(dt, this.items);
    this.pickups.update(dt, this.items, this.time);
    this.items.end();
    this.particles.update(dt);
    this.fireworks.update(dt);
    this.night.update(dt, this.combat.darkening, this.focus);
    this.applyDusk();
    this.updateTimers(dt);
    this.flushTally(dt);

    this.updateCamera(dt);
    this.padView.update(dt, this.pads, this.player.pos.x, this.player.pos.z);
    this.updateOverlay(dt);
    this.updateGuide(dt);
    this.orders.update(dt);
    this.updateFrenzy(dt);
    this.updateGolden(dt);
    if (this.night.level > 0.4) this.sfx.night(dt);
    else this.sfx.ambient(dt);

    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.1;
      this.syncHud(false);
    }
    if (this.later.length && !this.danger.raidOn) for (const t of this.later.splice(0)) this.toast(t);
    this.saveT += dt;
    if (this.saveT > 4) {
      this.saveT = 0;
      this.persist();
    }
  }

  private timers: Array<{ t: number; fn: () => void }> = [];
  addTimer(t: number, fn: () => void): void {
    this.timers.push({ t, fn });
  }
  private updateTimers(dt: number): void {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    if (p.dead > 0) {
      p.dead -= dt;
      p.vel.set(0, 0, 0);
      p.speed01 = 0;
      p.swingT = -1;
      if (p.dead <= 0) {
        p.pos.set(BUILDINGS.campfire.x, 0, BUILDINGS.campfire.z + 2.5);
        p.hp = this.maxHp;
        p.invuln = 2.5;
        this.particles.burst(p.pos.x, 1, p.pos.z, { count: 20, color: [0xffffff, 0x9dff8a], speed: 3, up: 5, size: 0.12 });
        this.siege.onRespawn();
      }
      p.carrier.update(dt, 0, 0);
      p.update(dt, this.time);
      return;
    }
    if (p.invuln > 0) p.invuln -= dt;
    if (p.hp < this.maxHp) {
      if (this.danger.raidOn) {
        // in a raid only a break from the fight heals, best by the fire
        const fire = Math.hypot(p.pos.x - BUILDINGS.campfire.x, p.pos.z - BUILDINGS.campfire.z) < REGEN.fireRange ? REGEN.fire : 1;
        if (this.time - p.lastHurt > REGEN.delay) p.hp = Math.min(this.maxHp, p.hp + this.maxHp * REGEN.rate * fire * dt);
      } else if (this.time - p.lastHurt > PLAYER.regenDelay) p.hp = Math.min(this.maxHp, p.hp + Math.max(PLAYER.regenRate, this.siege.active || this.finale ? 0 : this.maxHp * 0.08) * dt);
    }

    // input -> world direction (screen up = away from camera)
    const inp = this.joystick.read();
    const c = Math.cos(CAMERA_YAW);
    const s = Math.sin(CAMERA_YAW);
    // right = (c, -s), forward(up) = (-s, -c)
    const wx = inp.x * c + -inp.y * -s;
    const wz = inp.x * -s + -inp.y * -c;
    const mag = Math.min(1, Math.hypot(wx, wz));
    if (mag > 0.01 && !this.moved) this.moved = true;
    if (mag > 0.01) this.danger.touched();
    else if (this.joystick.active) this.danger.awake();
    const swingSlow = p.swingT >= 0 ? 0.82 : 1;
    const tx = wx * this.speed * swingSlow;
    const tz = wz * this.speed * swingSlow;
    const k = damp(mag > 0.01 ? PLAYER.accel / 2.2 : PLAYER.accel / 1.4, dt);
    p.vel.x += (tx - p.vel.x) * k;
    p.vel.z += (tz - p.vel.z) * k;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (sp > 0.02) this.moveAgent(p.pos, p.pos.x + p.vel.x * dt, p.pos.z + p.vel.z * dt, PLAYER.radius, null);
    p.speed01 = clamp(sp / this.speed, 0, 1);

    // auto-action: enemies first, then trees/rocks
    const reach = this.reach;
    if (p.swingT < 0) {
      // a raid is not fought by a phone that lies on the table
      const enemy = this.danger.dozing ? null : this.combat.nearest(p.pos.x, p.pos.z, reach + 0.7);
      if (enemy) this.swingTarget = { enemy };
      else if (this.dragon.landed && this.dragon.alt < 1 && Math.hypot(this.dragon.pos.x - p.pos.x, this.dragon.pos.z - p.pos.z) < reach + 2.2) this.swingTarget = { dragon: true };
      else {
        const stoneOk = this.wantsStone();
        // an Ancient is worth a swing even with a full back (the rest is paid in gold)
        const node = p.carrier.free > 0 ? this.nodes.nearest(p.pos.x, p.pos.z, reach, stoneOk ? undefined : (n) => n.kind !== 'rock' || n.golden || !!n.ancient) : this.nodes.nearest(p.pos.x, p.pos.z, reach, this.ascension.open ? this.roomFor : isAncient);
        this.swingTarget = node ? { node } : null;
      }
      if (this.swingTarget) {
        p.swingT = 0;
        p.swingHit = false;
      }
    }
    let faceYaw: number | null = null;
    if (p.swingT >= 0) {
      const tgt = this.swingTarget;
      const tp = tgt?.enemy ? tgt.enemy.pos : tgt?.dragon ? this.dragon.pos : tgt?.node ? this.tmp.set(tgt.node.x, 0, tgt.node.z) : null;
      if (tp) faceYaw = Math.atan2(tp.x - p.pos.x, tp.z - p.pos.z);
      p.swingT += dt / (PLAYER.swingTime * (p.hasTractor ? 0.85 : 1) * (this.frenzyT > 0 ? 0.55 : 1));
      if (!p.swingHit && p.swingT >= 0.55) {
        p.swingHit = true;
        this.swing(reach);
      }
      if (p.swingT >= 1) p.swingT = -1;
    }
    if (faceYaw !== null) p.yaw = angleLerp(p.yaw, faceYaw, damp(PLAYER.turnRate * 1.3, dt));
    else if (sp > 0.3) p.yaw = angleLerp(p.yaw, Math.atan2(p.vel.x, p.vel.z), damp(PLAYER.turnRate, dt));

    p.carrier.yaw = p.yaw;
    p.carrier.update(dt, p.vel.x, p.vel.z);
    p.update(dt, this.time);

    // dust when running
    if (sp > this.speed * 0.7 && Math.random() < dt * 9) {
      this.particles.burst(p.pos.x - p.vel.x * 0.08, 0.08, p.pos.z - p.vel.z * 0.08, { count: 1, color: 0xe9dcc0, speed: 0.6, up: 1, size: 0.14, life: 0.45, gravity: 1 });
    }
  }

  /** One swing lands; the Echo Axe may repeat it a moment later (the echo never echoes). */
  private swing(reach: number): void {
    const echo = this.relics.onSwing();
    this.playerStrike(reach, false, this.atlas.onSwing());
    this.relics.afterStrike();
    if (!echo) return;
    this.addTimer(0.11, () => {
      if (this.player.dead > 0) return;
      this.overlayText(this.player.pos, 'ECHO!', 'info', 2.6);
      this.playerStrike(reach, true);
      this.relics.afterStrike();
    });
  }

  /** A stone is worth taking along. */
  wantsStone(): boolean {
    const n = this.player.carrier.countOf('stone');
    return this.stoneNeeded() || n < 10 || (this.ascension.open && this.ascension.missing('stone') > n);
  }

  /** Worth a swing with a full back: an Ancient, or something the Grand Offering needs (spare goods make room). */
  private roomFor = (n: ResNode): boolean => !!n.ancient || this.ascension.canRoom(nodeItem(n.kind));

  /** Damage factor of the player's hits on a dragon. */
  dragonHit(): number {
    return 2 * this.relics.bane() * this.war.blade() * (this.frenzyT > 0 ? this.atlas.rage(1.5) : 1);
  }

  private playerStrike(reach: number, echo = false, whirl = false): void {
    const p = this.player;
    // a Whirlwind hits everything around you, whatever it is
    if (whirl) {
      reach += FX.whirl.reach;
      this.atlas.whirlFx(reach);
    }
    const cleave = this.cleave;
    const asleep = this.danger.dozing;
    // enemies in reach
    const enemies = this.combat.enemies
      .filter((e) => !asleep && e.state !== 'dying' && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < reach + 0.9)
      .sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))
      .slice(0, whirl ? Infinity : cleave + 1);
    if (enemies.length) {
      const rage = this.frenzyT > 0 ? this.atlas.rage(1) : 1;
      for (const e of enemies) {
        const crit = this.critRoll(e.pos, true);
        this.combat.damage(e, this.power * crit * rage * (e.kind === 'boss' ? this.relics.bane() : 1), p.pos.x, p.pos.z, true, crit > 1);
      }
      if (!echo) this.chargeFrenzy();
      if (!whirl) return;
    }
    const dr = this.dragon;
    if (dr.landed && dr.alt < 1 && Math.hypot(dr.pos.x - p.pos.x, dr.pos.z - p.pos.z) < reach + 2.4) {
      const crit = this.critRoll(dr.pos, true);
      dr.damage(this.power * crit * this.dragonHit(), true, crit > 1);
      if (!echo) this.chargeFrenzy();
      if (!whirl) return;
    }
    const nodes = this.nodes.list
      .filter((n) => n.state === 'alive' && (p.carrier.free > 0 || n.ancient || (this.ascension.open && this.roomFor(n))) && Math.hypot(n.x - p.pos.x, n.z - p.pos.z) - n.radius < reach + 0.15)
      .sort((a, b) => Math.hypot(a.x - p.pos.x, a.z - p.pos.z) - Math.hypot(b.x - p.pos.x, b.z - p.pos.z))
      .slice(0, whirl ? Infinity : cleave);
    this.atlas.strikeStart();
    nodes.forEach((n, i) => this.hitNode(n, this.power * this.critRoll(this.tmp2.set(n.x, 0.4, n.z)), p.pos, p, i >= cleave));
    this.atlas.strikeEnd();
    if (nodes.length && !echo) this.chargeFrenzy();
  }

  private critT = -9;

  /** 15% chance (30% in FRENZY) of a 3x critical strike, with fanfare. */
  private critRoll(at: THREE.Vector3, foe = false): number {
    if (Math.random() >= (this.frenzyT > 0 ? 0.3 : 0.15) + this.atlas.crit) return 1;
    this.save.stats.crits++;
    this.sfx.crit();
    this.shake(0.28);
    this.feel.haptic('crit');
    // one word for a whole swing
    if (this.time - this.critT > (foe ? 1.2 : 0.3)) {
      this.critT = this.time;
      this.overlay.text(this.tmp.set(at.x, 2.4, at.z), 'CRIT!', foe ? 'crit' : 'big');
    }
    this.particles.burst(at.x, 1.2, at.z, { count: 14, color: [0xffffff, 0xffe14a, 0xff9f1c], speed: 6, up: 4, size: 0.12, life: 0.5 });
    return foe ? this.relics.critFoe() : 3;
  }

  // ---------------------------------------------------------------------------
  // advisor

  private advisorReq = 0;
  private advisorAbort: AbortController | null = null;

  openAdvisor(open: boolean): void {
    // closing (or reopening) cancels any answer still streaming: no hidden, billed requests
    this.advisorAbort?.abort();
    this.advisorAbort = null;
    this.advisorReq++;
    if (!open) {
      this.hud.set({ advisor: null });
      return;
    }
    this.hud.set({ advisor: { tips: localTips(this), hasKey: !!getClaudeKey(), answer: '', busy: false, error: null } });
  }

  saveClaudeKey(k: string): void {
    setClaudeKey(k);
    const a = this.hud.state.advisor;
    if (a) this.hud.set({ advisor: { ...a, hasKey: !!getClaudeKey(), error: null } });
  }

  async askAdvisor(question: string): Promise<void> {
    const a = this.hud.state.advisor;
    if (!a || a.busy) return;
    let text = '';
    const id = ++this.advisorReq;
    const ac = (this.advisorAbort = new AbortController());
    this.hud.set({ advisor: { ...a, answer: '', busy: true, error: null } });
    try {
      await askClaude(
        this,
        question,
        (t) => {
          if (id !== this.advisorReq) return;
          text += t;
          const cur = this.hud.state.advisor;
          if (cur) this.hud.set({ advisor: { ...cur, answer: text } });
        },
        ac.signal,
      );
      const cur = this.hud.state.advisor;
      if (id === this.advisorReq && cur) this.hud.set({ advisor: { ...cur, busy: false } });
    } catch (e) {
      if (id !== this.advisorReq || (e instanceof DOMException && e.name === 'AbortError')) return;
      const cur = this.hud.state.advisor;
      if (cur) this.hud.set({ advisor: { ...cur, busy: false, error: e instanceof Error ? e.message : String(e) } });
    } finally {
      if (this.advisorAbort === ac) this.advisorAbort = null;
    }
  }

  /** Fireworks over the camp. power 1 = a few pops … 4 = grand finale. */
  celebrate(power: number): void {
    const f = this.focus;
    this.fireworks.show(f.x, f.z, CAMERA_YAW, power);
  }

  /** Big shows dim the sky so the fireworks glow; each burst flashes the scene. */
  private applyDusk(): void {
    const d = this.fireworks.dusk;
    const fl = this.fireworks.flash;
    const nt = this.night.level;
    const key = d * 1000 + fl + nt * 1e5;
    if (key === this.duskApplied) return;
    this.duskApplied = key;
    this.hemi.intensity = 1.35 * (1 - 0.62 * d) * (1 - 0.42 * nt) + fl * 0.7 * d;
    this.hemi.color.copy(HEMI_DAY).lerp(HEMI_NIGHT, nt).lerp(HEMI_DUSK, d);
    this.sun.color.copy(SUN_DAY).lerp(MOON, nt);
    this.sun.intensity = 2.7 * (1 - 0.88 * d) * (1 - 0.62 * nt);
    this.renderer.toneMappingExposure = 1.05 * (1 - 0.3 * d) * (1 - 0.08 * nt);
    (this.scene.background as THREE.Color).copy(this.skyCol).lerp(NIGHT_SKY, nt).lerp(DUSK_SKY, d);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.fogCol).lerp(NIGHT_FOG, nt).lerp(DUSK_FOG, d);
    // closer in, but never over what the camera looks at
    fog.near = 34 - 6 * nt;
    fog.far = 80 - 22 * nt;
  }

  private chargeFrenzy(): void {
    this.lastStrikeT = this.time;
    if (this.frenzyT > 0) {
      this.record('frenzy', ++this.frenzyHits);
      return;
    }
    this.frenzyMeter = Math.min(1, this.frenzyMeter + 1 / Math.max(10, 18 - this.perk('frenzy') * 1.6));
    if (this.frenzyMeter >= 1) {
      this.frenzyMeter = 0;
      this.frenzyHits = 0;
      this.frenzyT = 10 + this.perk('frenzy') * 2 + this.relics.v('aurora');
      this.save.stats.frenzies++;
      this.sfx.frenzy();
      this.shake(0.4);
      const p = this.player.pos;
      this.overlayText(p, 'FRENZY!', 'big', 3.4);
      this.particles.burst(p.x, 1.2, p.z, { count: 50, color: [0xffd23f, 0xffffff, 0xff9f1c, 0xff6f61], speed: 7, up: 8, size: 0.15, life: 1.1, gravity: 8 });
      this.react(2, 'frenzy');
    }
  }

  private updateFrenzy(dt: number): void {
    const p = this.player.pos;
    if (this.frenzyT > 0) {
      this.frenzyT = Math.max(0, this.frenzyT - dt);
      if (Math.random() < dt * 40) {
        const a = Math.random() * Math.PI * 2;
        this.particles.burst(p.x + Math.cos(a) * 0.6, 0.3 + Math.random() * 1.4, p.z + Math.sin(a) * 0.6, { count: 1, color: [0xffd23f, 0xffffff, 0xff9f1c], speed: 0.8, up: 2.5, size: 0.11, life: 0.6, gravity: -1 });
      }
    } else if (this.time - this.lastStrikeT > 3) this.frenzyMeter = Math.max(0, this.frenzyMeter - dt * 0.06);
  }

  /** Every so often a tree or rock near you turns golden. */
  private updateGolden(dt: number): void {
    this.goldenT -= dt;
    // only those you can see count: regrown ones far off don't hold the next back
    let goldens = 0;
    const p = this.player.pos;
    for (const n of this.nodes.list) {
      if (!n.golden || n.state !== 'alive') continue;
      // unclaimed gold fades after a while so a new one can show up somewhere better
      n.goldenAge += dt;
      if (n.goldenAge > 75) {
        n.golden = false;
        n.dirty = true;
        continue;
      }
      if ((n.x - p.x) ** 2 + (n.z - p.z) ** 2 < GOLDEN_RANGE * GOLDEN_RANGE) goldens++;
      if (Math.random() < dt * 7) {
        const h = isMineral(n.kind) ? 0.4 + Math.random() * 0.8 : 0.8 + Math.random() * 2.4;
        this.particles.burst(n.x + (Math.random() - 0.5) * 1.4, h, n.z + (Math.random() - 0.5) * 1.4, { count: 1, color: [0xffe14a, 0xffffff], speed: 0.4, up: 1.4, size: 0.12, life: 0.9, gravity: -0.6 });
      }
    }
    // not now: a raid is on
    if (this.goldenT > 0 || this.danger.raidOn) return;
    this.goldenT = ((45 + Math.random() * 40) / (1 + this.perk('golden') * 0.35) / this.relics.goldenOften()) * this.atlas.goldenWait;
    if (goldens >= this.atlas.goldens) return;
    const cands = this.nodes.list.filter((n) => n.state === 'alive' && !n.golden && !n.ancient && this.zoneOpen(n.zone) && Math.hypot(n.x - p.x, n.z - p.z) > 5 && Math.hypot(n.x - p.x, n.z - p.z) < GOLDEN_RANGE);
    if (!cands.length) return;
    const n = cands[(Math.random() * cands.length) | 0];
    n.golden = true;
    n.goldenAge = 0;
    n.dirty = true;
    this.particles.burst(n.x, 1.5, n.z, { count: 30, color: [0xffe14a, 0xffffff, 0xffc93c], speed: 4, up: 6, size: 0.14, life: 1 });
    const label = nodeLabel(n.kind);
    this.toast(`✨ A golden ${label.name} appeared! ${label.verb} it!`);
  }

  /** Back-to-back sales build a combo that pays bonus gold on the spot. */
  private saleCombo(t: CarryType, priceFactor = 1): void {
    const running = this.time - this.lastSaleT < 0.9 + this.relics.v('longCombo') + this.spire.combo + this.atlas.window;
    this.comboN = (running ? this.comboN : this.atlas.kept(this.comboN)) + 1;
    this.lastSaleT = this.time;
    this.record('combo', this.comboN);
    const level = Math.floor(this.comboN / 8);
    const price = this.priceOf(t) * priceFactor;
    const mult = Math.min(3 + this.relics.v('goldScale') + this.atlas.combo, 1 + level * 0.25);
    const bell = this.relics.bellBonus();
    this.record('bestSale', price * (mult + bell));
    if (bell) {
      this.addGold(price * bell, null);
      this.addTally('combo', price * bell, 'gold');
      this.sfx.combo(8);
    }
    if (level <= 0) return;
    const bonus = price * (mult - 1);
    this.addGold(bonus, null);
    this.addTally('combo', bonus, 'gold');
    if (this.comboN % 8 === 0) {
      const p = this.player.pos;
      this.overlayText(p, `COMBO x${mult}!`, 'big', 3.4 + Math.min(BADGE_H / 2, this.player.carrier.totalHeight() * 0.4));
      this.sfx.combo(level);
      this.react(2, 'combo');
      this.particles.burst(p.x, 1.6, p.z, { count: 16, color: [0xffd23f, 0xffffff, 0x7ae582], speed: 4, up: 5, size: 0.12, life: 0.7 });
    }
  }

  /** Helpers keep working while you're away (at half pace, up to 8 hours). */
  private grantOffline(awaySec: number): void {
    const s = this.save;
    if (awaySec < 90 || !s.workers.length) return;
    const secs = Math.min(awaySec, (8 + this.perk('offline') * 2) * 3600);
    const perSec = s.workers.reduce((a, k) => a + (OFFLINE_RATE[k] ?? OFFLINE_RATE.lumberjack), 0);
    const rate = perSec * this.valueMul * (1 + s.upgrades.market * 0.05) * this.crewSpeed * (1 + this.perk('offline') * 0.25) * this.atlas.away;
    const gold = Math.round(rate * secs * 0.4);
    if (gold <= 0) return;
    this.addGold(gold, null);
    s.stats.offlineEarned += gold;
    const prev = this.hud.state.offline;
    this.hud.set({ offline: { gold: (prev?.gold ?? 0) + gold, secs: (prev?.secs ?? 0) + Math.round(secs) } });
  }

  collectOffline(): void {
    const o = this.hud.state.offline;
    this.hud.set({ offline: null });
    if (!o) return;
    const p = this.player.pos;
    this.sfx.unlock();
    this.sfx.jackpot();
    this.shake(0.5);
    this.overlayText(p, `+${Math.round(o.gold).toLocaleString('en-US')}`, 'big', 3.2);
    this.react(o.secs >= 3600 ? 4 : 3, 'offline');
    for (let i = 0; i < 4; i++) {
      this.addTimer(i * 0.15, () => this.particles.burst(p.x, 2, p.z, { count: 30, color: [0xffc93c, 0xffe27a, 0xffffff], speed: 6, up: 10, size: 0.16, life: 1.4, gravity: 12 }));
    }
  }

  private updatePads(dt: number): void {
    const p = this.player;
    let onUpgrade = false;
    let onPrestige = false;
    let onShop = false;
    let onWheel = false;
    let onRelics = false;
    let onHorn = false;
    for (const pad of this.pads) {
      const occ = p.dead <= 0 && pad.contains(p.pos.x, p.pos.z);
      pad.occupied = occ;
      pad.update(dt, this.time);
      if (!occ) {
        pad.stay = 0;
        pad.acc = 0;
        continue;
      }
      pad.stay += dt;
      if (pad.kind === 'upgrade') {
        // in a raid only a deliberate stop with nobody close by opens it
        onUpgrade = !this.danger.raidOn || (!this.combat.nearest(p.pos.x, p.pos.z, 6) && (this.hud.state.drawerOpen || (pad.stay > 0.5 && p.speed01 < 0.25)));
        continue;
      }
      // no window pops up in the middle of a fight, nor right after it (the result
      // comes first): only stepping off and on again opens it
      if ((this.siege.active || this.danger.raidOn) && WINDOW_PADS.has(pad.kind)) {
        if (pad.kind === 'prestige') onPrestige = this.prestigeDismissed = true;
        else if (pad.kind === 'starShop') onShop = this.shopDismissed = true;
        else if (pad.kind === 'relics') onRelics = this.relicsDismissed = true;
        else if (pad.kind === 'horn') onHorn = this.hornDismissed = true;
        else onWheel = this.wheelDismissed = true;
        continue;
      }
      if (pad.kind === 'prestige') {
        // the offering pad is next to it: only a deliberate stop opens it
        onPrestige = this.prestigeDismissed || (pad.stay > 0.45 && p.speed01 < 0.25);
        continue;
      }
      if (pad.kind === 'starShop') {
        onShop = pad.stay > 0.35;
        continue;
      }
      if (pad.kind === 'relics') {
        // it lies on the way to the west gate: only a deliberate stop opens it
        onRelics = this.relicsDismissed || (pad.stay > 0.45 && p.speed01 < 0.25);
        continue;
      }
      if (pad.kind === 'horn') {
        onHorn = this.hornDismissed || (pad.stay > 0.45 && p.speed01 < 0.25);
        continue;
      }
      if (pad.kind === 'wheel') {
        onWheel = pad.stay > 0.35;
        continue;
      }
      // so does the Spire: running past it never spends a rune
      if ((pad.kind === 'spire' || pad.kind === 'offering') && p.speed01 > 0.4) pad.stay = 0;
      if (pad.kind === 'offering' && this.offeringWait) continue;
      // repair pads need a deliberate stop, so just walking through a gate doesn't spend items
      if (pad.stay < (pad.kind === 'repair' || this.danger.siteOf(pad) ? 0.5 : pad.kind === 'spire' || pad.kind === 'offering' ? 0.3 : 0.18)) continue;
      pad.acc += dt;
      const interval = Math.max(0.03, 0.11 - pad.stay * 0.025);
      const most = pad.kind === 'spire' ? this.spire.ticks : 4;
      const hands = pad.kind === 'spire' ? this.spire.hands(this.atlas.hands(pad.stay)) : this.atlas.hands(pad.stay);
      let n = 0;
      while (pad.acc >= interval && n < most) {
        pad.acc -= interval;
        n++;
        for (let k = 0; k < hands; k++) {
          if (this.transfer(pad)) continue;
          // nothing left to move
          pad.acc = 0;
          n = most;
          break;
        }
      }
    }
    // labels with live counters (throttled: each change re-uploads a canvas texture)
    this.labelT -= dt;
    if (this.labelT <= 0) {
      this.labelT = 0.15;
      this.refreshPadLabels();
    }
    if (!this.padById.get('offering')!.occupied) this.offeringWait = false;
    if (!onPrestige) this.prestigeDismissed = false;
    const offer = onPrestige && !this.prestigeDismissed && !this.finale && !this.siege.active;
    if (offer && !this.hud.state.prestige) {
      this.sfx.pop();
      this.hud.set({ prestige: this.season.view() });
    } else if (!offer && this.hud.state.prestige) this.hud.set({ prestige: null });
    // Star Shop
    if (!onShop) this.shopDismissed = false;
    const shop = onShop && !this.shopDismissed;
    if (shop && !this.hud.state.shop) {
      this.sfx.pop();
      this.hud.set({ shop: this.shopState() });
    } else if (!shop && this.hud.state.shop) this.hud.set({ shop: null });
    // Relics: opens the Kingdom window once per visit
    if (!onRelics) this.relicsDismissed = false;
    else if (!this.relicsDismissed) {
      this.relicsDismissed = true;
      if (!this.hud.state.kingdom) {
        this.sfx.pop();
        this.hub.open('relics');
      }
    }
    // War Horn: the same, on its tab
    if (!onHorn) this.hornDismissed = false;
    else if (!this.hornDismissed) {
      this.hornDismissed = true;
      if (!this.hud.state.kingdom) {
        this.sfx.pop();
        this.hub.open('war');
      }
    }
    // Lucky Wheel (a spin in progress keeps the dialog open until it lands)
    if (!onWheel) this.wheelDismissed = false;
    const wheel = (onWheel && !this.wheelDismissed) || this.wheelPrize !== null;
    if (wheel && !this.hud.state.wheel) {
      this.sfx.pop();
      this.hud.set({ wheel: this.wheelState(this.wheelPrize) });
    } else if (!wheel && this.hud.state.wheel) this.hud.set({ wheel: null });
    if (onUpgrade !== this.drawerWasOpen) {
      this.drawerWasOpen = onUpgrade;
      if (onUpgrade) this.sfx.pop();
      this.hud.set({ drawerOpen: onUpgrade, upgrades: this.upgradeList() });
    }
  }

  // ---------------------------------------------------------------------------
  // Star Shop & Lucky Wheel

  private shopState() {
    const m = this.save.meta;
    return {
      avail: m.stars - m.starsSpent,
      perks: PERKS.map((d) => ({ id: d.id, label: d.label, desc: d.desc, icon: d.icon, level: m.perks[d.id] ?? 0, max: d.max, cost: d.cost(m.perks[d.id] ?? 0) })),
      atlas: this.atlas.unlocked ? this.atlas.view() : null,
    };
  }

  /** Rebuild the Star Shop while it is open. */
  refreshShop(): void {
    if (this.hud.state.shop) this.hud.set({ shop: this.shopState() });
  }

  buyPerk(id: PerkId): void {
    const m = this.save.meta;
    const d = PERKS.find((p) => p.id === id);
    if (!d) return;
    const lvl = m.perks[id] ?? 0;
    const cost = d.cost(lvl);
    if (lvl >= d.max || m.stars - m.starsSpent < cost) {
      this.sfx.deny();
      return;
    }
    m.starsSpent += cost;
    m.perks[id] = lvl + 1;
    this.sfx.upgrade();
    this.sfx.jackpot();
    this.hud.set({ shop: this.shopState() });
    this.toast(`${d.icon} ${d.label} ${lvl + 1}!`);
    this.persist();
  }

  closeShop(): void {
    this.shopDismissed = true;
    this.hud.set({ shop: null });
  }

  /** Seconds until the next free spin. */
  wheelReadyIn(): number {
    const now = Date.now();
    // a clock rewound past a whole cooldown can't stretch the wait forever
    const cd = this.wheelCooldown();
    if (this.save.meta.wheelAt > now + cd) this.save.meta.wheelAt = now + cd;
    return Math.max(0, (this.save.meta.wheelAt - now) / 1000);
  }

  private wheelCooldown(): number {
    return WHEEL.cooldownMs * Math.pow(0.8, this.perk('luck'));
  }

  private wheelState(result: number | null) {
    const luck = this.perk('luck');
    const odds = wheelOdds(luck);
    return {
      slices: WHEEL.slices.map((sl, i) => ({ label: sl.kind === 'gems' ? `${this.wheelGems()} Gems` : sl.label, icon: sl.icon, color: sl.color, odds: odds[i] })),
      luck,
      result,
      readyIn: Math.ceil(this.wheelReadyIn()),
      prize: result === null ? '' : this.wheelPrizeText(result),
    };
  }

  private wheelGold(big: boolean): number {
    const base = (120 + this.save.wave * 40 + Math.sqrt(Math.max(0, this.save.stats.earned)) * 6) * this.valueMul;
    return Math.round(base * (big ? 4 : 1) * (1 + this.perk('luck') * 0.25) * this.atlas.wheel);
  }

  private wheelGems(): number {
    return 6 + this.perk('luck') * 2;
  }

  private wheelPrizeText(i: number): string {
    const sl = WHEEL.slices[i];
    switch (sl.kind) {
      case 'gold':
        return `+${this.wheelGold(false).toLocaleString('en-US')} gold`;
      case 'bigGold':
        return `+${this.wheelGold(true).toLocaleString('en-US')} gold!`;
      case 'jackpot':
        return `JACKPOT! +${(this.wheelGold(true) * 4).toLocaleString('en-US')} gold`;
      case 'frenzy':
        return 'FRENZY right now!';
      case 'golden':
        return '3 golden finds near you!';
      case 'gems':
        return `${this.wheelGems()} gems drop at your feet`;
      case 'treasure':
        return 'A Treasure Goblin appears!';
      case 'star':
        return '+1 permanent star!';
    }
  }

  /** Spin: the prize is decided (and saved) now, paid when the wheel stops. */
  spinWheel(): void {
    if (this.wheelPrize !== null || this.wheelReadyIn() > 0) {
      this.sfx.deny();
      return;
    }
    const i = wheelPick(this.perk('luck'), Math.random());
    this.wheelPrize = i;
    this.save.meta.wheelPending = i;
    this.save.meta.wheelAt = Date.now() + this.wheelCooldown();
    this.save.stats.spins++;
    this.persist();
    this.hud.set({ wheel: this.wheelState(i) });
  }

  /** Called by the HUD once the spin animation has landed. */
  claimWheel(): void {
    const i = this.wheelPrize;
    if (i === null) return;
    this.wheelPrize = null;
    this.save.meta.wheelPending = -1;
    this.wheelDismissed = true;
    this.hud.set({ wheel: null });
    const sl = WHEEL.slices[i];
    let text = this.wheelPrizeText(i);
    const p = this.player.pos;
    switch (sl.kind) {
      case 'gold':
      case 'bigGold':
      case 'jackpot': {
        if (sl.kind === 'jackpot') this.save.stats.jackpots++;
        const g = sl.kind === 'jackpot' ? this.wheelGold(true) * 4 : this.wheelGold(sl.kind === 'bigGold');
        const n = sl.kind === 'gold' ? 14 : 30;
        for (let k = 0; k < n; k++) this.pickups.spawn('coin', p.x, 1.4, p.z, g / n, 4.5);
        this.overlayText(p, `+${g.toLocaleString('en-US')}`, 'big', 3.2);
        break;
      }
      case 'frenzy':
        this.frenzyMeter = 0.999;
        this.chargeFrenzy();
        break;
      case 'golden': {
        let k = 0;
        for (const n of this.nodes.list) {
          if (k >= 3) break;
          if (n.state !== 'alive' || n.golden || n.ancient || !this.zoneOpen(n.zone)) continue;
          const d = Math.hypot(n.x - p.x, n.z - p.z);
          if (d < 4 || d > 30) continue;
          n.golden = true;
          n.goldenAge = 0;
          n.dirty = true;
          k++;
        }
        if (k > 0) text = k === 1 ? 'A golden find near you!' : `${k} golden finds near you!`;
        else {
          // nothing around to turn golden: pay the gold instead
          const g = this.wheelGold(true);
          for (let j = 0; j < 24; j++) this.pickups.spawn('coin', p.x, 1.4, p.z, g / 24, 4.5);
          text = `Golden! +${g.toLocaleString('en-US')} gold`;
        }
        break;
      }
      case 'gems':
        for (let k = 0; k < this.wheelGems(); k++) this.pickups.spawn('gem', p.x, 1.2, p.z, 1, 3.5);
        break;
      case 'treasure':
        // one's already running around (or a wave is about to wipe it): pay the hoard instead
        if (this.combat.waveActive || this.siege.active || this.save.waveTimer < 35 || !this.combat.spawnTreasure()) {
          const g = this.wheelGold(true);
          for (let k = 0; k < 24; k++) this.pickups.spawn('coin', p.x, 1.4, p.z, g / 24, 4.5);
          text = `Treasure! +${g.toLocaleString('en-US')} gold`;
        }
        break;
      case 'star':
        this.save.meta.stars++;
        break;
    }
    this.toast(`🎡 ${text}`);
    this.sfx.jackpot();
    this.shake(0.4);
    this.react(sl.kind === 'jackpot' ? 4 : sl.kind === 'star' ? 3 : 2, 'wheel');
    this.persist();
  }

  closeWheel(): void {
    if (this.wheelPrize !== null) return;
    this.wheelDismissed = true;
    this.hud.set({ wheel: null });
  }

  private labelT = 0;
  private quickSellTold = false;
  // --- dopamine systems
  private frenzyMeter = 0;
  private frenzyHits = 0;
  frenzyT = 0;
  private lastStrikeT = -9;
  private goldenT = 25;
  private comboN = 0;
  private lastSaleT = -9;
  private hiddenAt = 0;
  private refreshPadLabels(): void {
    const s = this.save;
    if (!this.danger.relabel(this.padById.get('sawIn')!)) this.padById.get('sawIn')!.setLabel('Sawmill', [{ icon: 'log', text: `${s.sawIn + this.sawInIncoming}/${this.caps.sawIn}` }]);
    this.padById.get('sawOut')!.setLabel('Planks', [{ icon: 'plank', text: `${s.sawOut}` }]);
    if (!this.danger.relabel(this.padById.get('market')!)) this.padById.get('market')!.setLabel('Sell', [{ icon: 'gold', text: `${s.marketStock.length + this.marketIncoming}/${this.caps.market}` }], undefined, this.factories.built.size ? ['rune', 'goldbar', 'pearl', 'gem', 'fish'] : this.world.jeweler ? ['gem', 'brick', 'plank', 'crystal', 'log'] : this.world.mason ? ['brick', 'plank', 'log', 'stone', 'meat'] : ['plank', 'log', 'stone', 'meat']);
    this.padById.get('coins')!.setLabel('Gold', [{ icon: 'gold', text: exact(s.coinPile), wide: true }], 'gold');
    for (const f of FACTORIES) {
      if (!this.factories.built.has(f.id)) continue;
      const st = this.factories.slot(f.id);
      const caps = this.factories.caps(f);
      if (!this.danger.relabel(this.padById.get(`${f.id}:in`)!)) this.padById.get(`${f.id}:in`)!.setLabel(f.label, [{ icon: f.input as IconKind, text: `${st.in}/${caps.in}` }]);
      this.padById.get(`${f.id}:out`)!.setLabel(title(itemName(f.output)), [{ icon: f.output as IconKind, text: `${st.out}` }]);
    }
    if (this.world.jeweler) {
      if (!this.danger.relabel(this.padById.get('jewelIn')!)) this.padById.get('jewelIn')!.setLabel('Jeweler', [{ icon: 'crystal', text: `${s.jewelIn + this.jewelInIncoming}/${this.caps.jewelIn}` }]);
      this.padById.get('jewelOut')!.setLabel('Gems', [{ icon: 'gem', text: `${s.jewelOut}` }]);
    }
    {
      const left = this.wheelReadyIn();
      const wp = this.padById.get('wheel')!;
      wp.setLabel('Lucky Wheel', [{ icon: 'wheel', text: left <= 0 ? 'FREE SPIN!' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, done: left <= 0 }]);
      const avail = s.meta.stars - s.meta.starsSpent;
      this.padById.get('starShop')!.setLabel('Star Shop', [{ icon: 'star', text: `${avail}` }]);
      const rp = this.padById.get('relics')!;
      if (this.relics.unlocked) {
        if (!rp.visible) rp.show(true);
        const n = unopened(s);
        rp.setLabel('Relics', [{ icon: 'chest', text: `${n}`, done: n > 0 }]);
      }
      const hp = this.padById.get('horn')!;
      if (this.siege.available) {
        if (!hp.visible) {
          hp.show(true);
          this.toast('📯 The War Horn stands by the campfire: call a Siege!');
        }
        hp.setLabel('War Horn', [{ icon: 'horn', text: this.siege.active ? 'SIEGE!' : `Rank ${this.siege.maxRank}`, done: this.siege.active }]);
      }
    }
    this.spire.relabel();
    if (this.world.mason) {
      if (!this.danger.relabel(this.padById.get('masonIn')!)) this.padById.get('masonIn')!.setLabel('Stonemason', [{ icon: 'stone', text: `${s.masonIn + this.masonInIncoming}/${this.caps.masonIn}` }]);
      this.padById.get('masonOut')!.setLabel('Bricks', [{ icon: 'brick', text: `${s.masonOut}` }]);
    }
    const wallMax = this.walls.maxHp();
    for (const [id, pad] of this.repairPads) {
      const w = this.walls.get(id);
      if (!w) continue;
      pad.progress = w.hp / wallMax;
      pad.setLabel(w.down ? 'Rebuild' : 'Repair', [{ icon: 'wall', text: `${Math.ceil(w.hp)}/${wallMax}`, done: w.hp >= wallMax }], undefined, ['plank', 'log', 'brick']);
    }
    const first = firstDefence(this);
    for (const u of UNLOCKS) if (u.kind === 'tower' || u.kind === 'wall') this.padById.get(u.id)!.beckon = u === first;
    this.ascension.relabel();
    for (const [slot, pad] of this.ammoPads) {
      const st = s.towers[slot];
      if (!st || this.danger.relabel(pad)) continue;
      const cfg = TOWER[st.kind];
      const cap = this.ammoCap(st.kind);
      pad.progress = st.ammo / cap;
      pad.setLabel('Ammo', [{ icon: cfg.ammoItem === 'log' ? 'log' : 'stone', text: `${Math.ceil(st.ammo / cfg.ammoPerItem)}/${Math.floor(cap / cfg.ammoPerItem)}` }]);
    }
  }

  /** One transfer tick for a pad; returns false when nothing could move. */
  private transfer(pad: Pad): boolean {
    const p = this.player;
    const c = p.carrier;
    const s = this.save;
    const from = this.tmp;
    const broken = this.danger.siteOf(pad);
    if (broken) return this.danger.repairWith(broken, pad);
    switch (pad.kind) {
      case 'sawIn': {
        if (s.sawIn + this.sawInIncoming >= this.caps.sawIn) return false;
        const t = c.take(['log'], from);
        if (!t) return false;
        this.depositToSaw(from.clone());
        return true;
      }
      case 'sawOut': {
        if (s.sawOut <= 0 || !this.ascension.makeRoom('plank')) return false;
        this.takePlankFromSaw(c);
        return true;
      }
      case 'repair': {
        const id = pad.id.slice(7);
        const w = this.walls.get(id);
        const inc = this.repairIncoming.get(id) ?? 0;
        if (!w || w.hp + inc >= this.walls.maxHp()) return false;
        // cheapest material first (by priority, not stack position); bricks patch the most
        const t = c.take(['plank'], from) ?? c.take(['log'], from) ?? c.take(['brick'], from);
        if (!t) return false;
        const amount = WALL_REPAIR[t] ?? 5;
        this.repairIncoming.set(id, inc + amount);
        const dest = this.walls.nearestPoint(w, from.x, from.z, new THREE.Vector3());
        this.flyers.launch(t, from.clone(), () => dest, () => {
          this.repairIncoming.set(id, (this.repairIncoming.get(id) ?? amount) - amount);
          this.walls.repair(w, amount);
          this.sfx.drop();
          pad.punch = 1;
        }, 0.4, 1.6);
        return true;
      }
      case 'masonIn': {
        if (s.masonIn + this.masonInIncoming >= this.caps.masonIn) return false;
        const t = c.take(['stone'], from);
        if (!t) return false;
        this.depositToMason(from.clone());
        return true;
      }
      case 'masonOut': {
        if (s.masonOut <= 0 || !this.ascension.makeRoom('brick')) return false;
        this.takeBrickFromMason(c);
        return true;
      }
      case 'facIn': {
        const id = pad.id.split(':')[0] as FactoryId;
        if (!this.factories.canAccept(id)) return false;
        const t = c.take([FACTORY_BY_ID[id].input], from);
        if (!t) return false;
        this.factories.deposit(id, from.clone());
        return true;
      }
      case 'facOut': {
        const id = pad.id.split(':')[0] as FactoryId;
        if (this.factories.slot(id).out <= 0 || !this.ascension.makeRoom(FACTORY_BY_ID[id].output)) return false;
        return this.factories.take(id, c);
      }
      case 'jewelIn': {
        if (s.jewelIn + this.jewelInIncoming >= this.caps.jewelIn) return false;
        const t = c.take(['crystal'], from);
        if (!t) return false;
        this.depositToJeweler(from.clone());
        return true;
      }
      case 'jewelOut': {
        if (s.jewelOut <= 0 || !this.ascension.makeRoom('gem')) return false;
        this.takeGemFromJeweler(c);
        return true;
      }
      case 'spire':
        return this.spire.transfer();
      case 'offering':
        return this.ascension.transfer();
      case 'market': {
        if (s.marketStock.length + this.marketIncoming >= this.caps.market) {
          // stock is full: a trader buys the rest on the spot at 70% (Merchant's Seal, Haggler: more)
          const seal = this.atlas.trader(this.relics.traderPays());
          const t = c.take(['meat', 'stone', 'log', 'fish', 'plank', 'crystal', 'ore', 'brick', 'obsidian', 'gem', 'pearl', 'goldbar', 'rune'], from);
          if (!t) return false;
          this.traderBuys(t, from, new THREE.Vector3(BUILDINGS.market.x, 1.3, BUILDINGS.market.z + 0.6));
          this.saleCombo(t, seal);
          if (!this.quickSellTold) {
            this.quickSellTold = true;
            this.toast(`Market full: a trader buys the rest now at ${Math.round(seal * 100)}% price`);
          }
          return true;
        }
        // most valuable first, stones last; the market always buys everything
        const t = c.take(['rune', 'goldbar', 'pearl', 'gem', 'obsidian', 'brick', 'fish', 'ore', 'plank', 'crystal', 'meat', 'log'], from) ?? c.take(['stone'], from);
        if (!t) return false;
        this.depositToMarket(t, from.clone());
        this.saleCombo(t);
        return true;
      }
      case 'coins': {
        if (s.coinPile < 1) return false;
        const chunk = Math.max(1, Math.min(Math.floor(s.coinPile), Math.ceil(s.coinPile / 14)));
        s.coinPile -= chunk;
        this.pend.gold += chunk;
        const f = this.economy.gold.spot(new THREE.Vector3());
        this.economy.gold.taken();
        this.flyers.launch('coin', f, () => this.tmp2.set(p.pos.x, 1.3, p.pos.z), () => {
          this.pend.gold -= chunk;
          this.addGold(chunk, null);
          this.addTally('coins', chunk, 'gold');
          this.sfx.coin();
        }, 0.32, 1.5);
        return true;
      }
      case 'unlock': {
        const u = UNLOCK_BY_ID[pad.id];
        if (!u) return false;
        const st = (s.unlocks[u.id] ??= { paid: {}, done: false });
        if (st.done) return false;
        const rem = this.unlockRemaining(u);
        const dest = new THREE.Vector3(u.x, 0.3, u.z);
        let moved = false;
        if ((rem.gold ?? 0) > 0 && s.gold >= 1) {
          const chunk = Math.max(1, Math.min(Math.floor(s.gold), rem.gold, Math.ceil((u.cost.gold ?? 0) / 22)));
          s.gold -= chunk;
          st.paid.gold = (st.paid.gold ?? 0) + chunk;
          this.unlockPending.set(u.id, (this.unlockPending.get(u.id) ?? 0) + 1);
          this.flyers.launch('coin', new THREE.Vector3(p.pos.x, 1.4, p.pos.z), () => dest, () => this.unlockArrive(u), 0.35, 1.6);
          this.sfx.coin();
          moved = true;
        } else {
          const need = CARRY_TYPES.filter((k) => (rem[k] ?? 0) > 0);
          if (need.length) {
            const t = c.take(need, from);
            if (t) {
              st.paid[t] = (st.paid[t] ?? 0) + 1;
              this.unlockPending.set(u.id, (this.unlockPending.get(u.id) ?? 0) + 1);
              this.flyers.launch(t, from.clone(), () => dest, () => this.unlockArrive(u), 0.36, 1.5);
              moved = true;
            }
          }
        }
        if (moved) this.updateUnlockLabel(u, pad);
        if (!moved) this.maybeComplete(u);
        return moved;
      }
      case 'ammo': {
        const slot = Number(pad.id.slice(4));
        const st = s.towers[slot];
        if (!st || this.ammoRoom(slot) <= 0) return false;
        const t = c.take([TOWER[st.kind].ammoItem], from);
        if (!t) return false;
        this.loadAmmo(slot, from);
        return true;
      }
    }
    return false;
  }

  /** A trader takes one item off the back (into the air beside the player when no place is given). */
  traderBuys(t: CarryType, from: THREE.Vector3, to?: THREE.Vector3): void {
    const v = this.priceOf(t) * this.atlas.trader(this.relics.traderPays());
    this.pend.gold += v;
    const dest = to ?? new THREE.Vector3(from.x + (Math.random() - 0.5) * 2, 5.5, from.z + (Math.random() - 0.5) * 2);
    this.flyers.launch(t, from.clone(), () => dest, () => {
      this.pend.gold -= v;
      this.addGold(v, null);
      this.addTally('quick', v, 'gold');
      this.countSale(t);
      this.sfx.coin();
    }, 0.32, 1.3);
  }

  /** Items a tower still has room for (what is flying there counts as in). */
  ammoRoom(slot: number): number {
    const st = this.save.towers[slot];
    if (!st) return 0;
    return Math.floor((this.ammoCap(st.kind) - st.ammo) / TOWER[st.kind].ammoPerItem + 1e-6) - (this.ammoPending.get(slot) ?? 0);
  }

  /** Fly one item of ammo into a tower (check ammoRoom first). */
  loadAmmo(slot: number, from: THREE.Vector3): void {
    const st = this.save.towers[slot];
    const tower = this.combat.towers.find((t) => t.slot === slot);
    if (!st || !tower) return;
    const cfg = TOWER[st.kind];
    this.ammoPending.set(slot, (this.ammoPending.get(slot) ?? 0) + 1);
    const dest = new THREE.Vector3(tower.x, st.kind === 'arrow' ? 3.4 : 1.2, tower.z);
    this.flyers.launch(cfg.ammoItem, from, () => dest, () => {
      this.ammoPending.set(slot, (this.ammoPending.get(slot) ?? 1) - 1);
      st.ammo = Math.min(this.ammoCap(st.kind), st.ammo + cfg.ammoPerItem);
      this.sfx.drop();
    }, 0.4, 1.8);
  }

  private unlockArrive(u: UnlockDef): void {
    this.unlockPending.set(u.id, (this.unlockPending.get(u.id) ?? 1) - 1);
    this.sfx.drop();
    const pad = this.padById.get(u.id);
    if (pad) pad.punch = 1;
    this.maybeComplete(u);
  }

  private maybeComplete(u: UnlockDef): void {
    const st = this.save.unlocks[u.id];
    if (!st || st.done) return;
    if ((this.unlockPending.get(u.id) ?? 0) > 0) return;
    const rem = this.unlockRemaining(u);
    if (Object.values(rem).every((v) => v <= 0)) this.completeUnlock(u, true);
  }

  private updateCamera(dt: number): void {
    const p = this.player;
    this.drawerShift += ((this.hud.state.drawerOpen ? 4.5 : 0) - this.drawerShift) * damp(6, dt);
    const look = this.tmp.set(
      p.pos.x + p.vel.x * 0.32 + Math.sin(CAMERA_YAW) * this.drawerShift,
      0,
      p.pos.z + p.vel.z * 0.32 + Math.cos(CAMERA_YAW) * this.drawerShift,
    );
    this.focus.lerp(look, damp(5.5, dt));
    const stackH = p.carrier.totalHeight();
    const want = this.baseDist + Math.max(Math.min(10, Math.max(0, stackH - 2) * 0.55), this.spire.pull);
    this.camDist += (want - this.camDist) * damp(2.5, dt);
    const pitch = (52 * Math.PI) / 180;
    const d = this.camDist;
    const ox = Math.sin(CAMERA_YAW) * Math.cos(pitch) * d;
    const oy = Math.sin(pitch) * d;
    const oz = Math.cos(CAMERA_YAW) * Math.cos(pitch) * d;
    this.look.set(this.focus.x, 0.8 + Math.max(Math.min(2.5, stackH * 0.15), this.spire.lift), this.focus.z);
    this.camera.position.set(this.focus.x + ox, oy, this.focus.z + oz);
    // trauma-based shake
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.2);
      const sh = Math.pow(this.trauma, 1.5);
      const t = this.time * 40;
      this.camera.position.x += Math.sin(t * 1.1) * sh * 0.45;
      this.camera.position.y += Math.sin(t * 1.7 + 2) * sh * 0.35;
      this.camera.position.z += Math.sin(t * 1.3 + 4) * sh * 0.45;
    }
    this.camera.lookAt(this.look);
    occludeUniforms.uPlayer.value.set(p.pos.x, 1.0 + Math.min(2.4, stackH * 0.5), p.pos.z);
    occludeUniforms.uCam.value.copy(this.camera.position);
    // shadows follow focus, snapped to texels to avoid shimmering
    const texel = 44 / this.sun.shadow.mapSize.x;
    const fx = Math.round(this.focus.x / texel) * texel;
    const fz = Math.round(this.focus.z / texel) * texel;
    this.sun.position.set(fx - 14, 30, fz + 10);
    this.sun.target.position.set(fx, 0, fz);
  }

  private updateOverlay(dt: number): void {
    const p = this.player;
    const cam = this.camera;
    // MAX badge
    if (p.carrier.count >= p.carrier.capacity && p.dead <= 0) {
      // on top of the stack, or beside it when the top is far above the screen
      const top = p.carrier.totalHeight() + 0.1 + (0.35 + this.crates.height) / p.carrier.scale;
      p.carrier.localToWorld(Math.min(top, BADGE_H), this.tmp);
      this.overlay.setMax(this.tmp, cam, this.time);
    } else this.overlay.setMax(null, cam, this.time);
    for (const e of this.combat.enemies) {
      const mark = e.elite ? AFFIX[e.elite].icon : RAIDER_MARK[e.kind];
      // a horde has no time for bars
      if (e.state === 'dying' || e.kind === 'zombie' || (e.hp >= e.maxHp && !mark)) continue;
      this.overlay.bar(this.tmp.set(e.pos.x, 1.9 * e.scale, e.pos.z), e.hp / e.maxHp, cam, e.elite ? 'elite' : mark ? 'raider' : 'enemy', mark ?? '');
    }
    const wallMax = this.walls.maxHp();
    for (const w of this.walls.list) {
      if (w.down || (w.hp >= wallMax && !this.combat.waveActive)) continue;
      this.walls.nearestPoint(w, this.focus.x, this.focus.z, this.tmp);
      this.tmp.y = 3.1;
      this.overlay.bar(this.tmp, w.hp / wallMax, cam, 'hp');
    }
    this.renown.bars(cam);
    this.danger.bars(cam);
    // you: over everything else
    const life = p.hp / this.maxHp;
    if (p.dead <= 0 && (life < 1 || this.combat.waveActive)) this.overlay.bar(this.tmp.set(p.pos.x, p.pos.y + 1.95, p.pos.z), life, cam, life > 0.6 ? 'me' : life > 0.3 ? 'me mid' : 'me low');
    for (const t of this.combat.towers) {
      const st = this.save.towers[t.slot];
      if (!st || this.danger.towerBroken(t.slot)) continue;
      this.overlay.bar(this.tmp.set(t.x, t.kind === 'arrow' ? 5.4 : 2.8, t.z), st.ammo / this.ammoCap(st.kind), cam, 'ammo');
    }
    this.overlay.update(dt, cam);
    this.alerts.update(dt, this);
  }

  /** Tutorial objective + ground arrow pointing at it. */
  private objective(): { x: number; z: number; hint: string } | null {
    const s = this.save;
    const c = this.player.carrier;
    if (!this.moved && s.stats.felled === 0) return { x: this.player.pos.x, z: this.player.pos.z, hint: 'Drag anywhere to move' };
    if (this.finale && this.dragon.active) return { x: this.dragon.pos.x, z: this.dragon.pos.z, hint: this.dragon.landed ? '🌋 It landed: HIT IT!' : '🌋 Dodge its fire, hit it when it lands' };
    if (s.danger.wait) return { x: this.player.pos.x, z: this.player.pos.z, hint: 'The next wave waits for you: move when you are ready' };
    const alarm = this.danger.heartHint();
    if (alarm) return alarm;
    const fire = this.danger.fireHint();
    if (fire) return fire;
    const tg = this.combat.enemies.find((e) => e.kind === 'treasure' && e.state !== 'dying');
    if (tg) return { x: tg.pos.x, z: tg.pos.z, hint: '💰 Catch the Treasure Goblin!' };
    if (c.free > 0 && !this.danger.raidOn) {
      for (const n of this.nodes.list) {
        if (n.golden && n.state === 'alive' && Math.hypot(n.x - this.player.pos.x, n.z - this.player.pos.z) < 30) return { x: n.x, z: n.z, hint: `✨ ${nodeLabel(n.kind).verb} the golden ${nodeLabel(n.kind).name}!` };
      }
    }
    const first = this.danger.raidOn ? null : defenceHint(this);
    // standing on a build pad you can't pay into: say exactly what's missing
    for (const u of UNLOCKS) {
      const pad = this.padById.get(u.id);
      if (pad?.beckon || !pad?.visible || !pad.occupied || s.unlocks[u.id]?.done) continue;
      const rem = this.unlockRemaining(u);
      const canPay = ((rem.gold ?? 0) > 0 && s.gold >= 1) || CARRY_TYPES.some((k) => (rem[k] ?? 0) > 0 && c.countOf(k) > 0);
      if (canPay) break;
      const parts = costText(rem);
      if (!parts) break;
      const tip = (rem.plank ?? 0) > 0 && c.countOf('log') > 0 ? ' (logs → planks at the Sawmill)' : (rem.brick ?? 0) > 0 && c.countOf('stone') > 0 ? ' (stones → bricks at the Stonemason)' : '';
      return { x: u.x, z: u.z, hint: `${u.label} needs ${parts}${tip}` };
    }
    // in a raid: the raid
    if (this.danger.raidOn) return this.danger.raidHint();
    if (first) return first;
    // what is broken comes before every chore
    const broken = this.danger.repairHint() ?? this.wallHint();
    if (broken) return broken;
    const stones = c.countOf('stone');
    if (stones > 0) {
      // the always-hungry stonemason only takes over the hint for a real load or when close by
      const nearMason = Math.hypot(this.player.pos.x - BUILDINGS.masonIn.x, this.player.pos.z - BUILDINGS.masonIn.z) < 15;
      const sink = this.stoneSink(stones >= 6 || c.full || nearMason);
      if (sink) return sink;
      if (stones >= 6 || c.full) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: 'Sell spare stones at the Market' };
    }
    const spire = this.spire.hint();
    if (spire) return spire;
    const build = this.nextBuild();
    const offer = this.ascension.hint(BUILD_ORDER.some((id) => !s.unlocks[id]?.done));
    if (offer) return offer;
    const bricks = c.countOf('brick');
    const statueWantsBricks = s.unlocks.mason?.done && !s.unlocks.monument?.done && (this.unlockRemaining(UNLOCK_BY_ID.monument).brick ?? 0) > 0;
    if (!statueWantsBricks && (bricks >= 6 || (bricks > 0 && c.full))) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: `Sell bricks at the Market (${fmt(Math.round(this.priceOf('brick')))} gold each!)` };
    if (this.world.mason && s.masonOut >= 8 && c.free >= 4 && c.count === 0 && Math.hypot(this.player.pos.x - BUILDINGS.masonOut.x, this.player.pos.z - BUILDINGS.masonOut.z) < 16)
      return { x: BUILDINGS.masonOut.x, z: BUILDINGS.masonOut.z, hint: 'Pick up the fresh bricks' };
    // late game: point at the next big build when hands are free (or carrying what it needs)
    // crystals on your back: the Jeweler (or its build pad) wants them
    if (c.countOf('crystal') > 0 && s.unlocks.jeweler?.done) return { x: BUILDINGS.jewelerIn.x, z: BUILDINGS.jewelerIn.z, hint: 'Bring crystals to the Jeweler' };
    // goods the next builds still need are kept for them (see nextBuild)
    if (c.countOf('gem') > 0 && !this.buildWants('gem')) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: '💎 Sell gems at the market!' };
    const pearls = c.countOf('pearl');
    const sea = pearls + c.countOf('fish');
    // while in the lagoon: fill up first
    if (sea > 0 && (sea >= 10 || c.full || !inRect(ZONE_BY_ID.lagoon.rect, this.player.pos.x, this.player.pos.z))) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: pearls ? '🦪 Sell pearls at the market!' : '🐟 Sell fish at the market!' };
    if (this.world.jeweler && s.jewelOut >= 6 && c.free > 0) return { x: BUILDINGS.jewelerOut.x, z: BUILDINGS.jewelerOut.z, hint: 'Gems are ready: grab them' };
    if (c.count === 0 && unopened(s) > 0 && lifetime(s, 'chests') === 0) return { x: BUILDINGS.relics.x, z: BUILDINGS.relics.z, hint: '🗝️ Open your first chest!' };
    if (this.wheelReadyIn() <= 0 && s.stats.spins === 0 && s.unlocks.north?.done) return { x: BUILDINGS.wheel.x, z: BUILDINGS.wheel.z, hint: '🎡 Free spin on the Lucky Wheel!' };
    for (const f of FACTORIES) {
      if (!this.factories.built.has(f.id)) continue;
      if (c.countOf(f.input) > 0) return { x: f.inPad.x, z: f.inPad.z, hint: `Bring ${itemName(f.input)} to the ${f.label}` };
      if (this.factories.slot(f.id).out >= 6 && c.free > 0) return { x: f.outPad.x, z: f.outPad.z, hint: `${title(itemName(f.output))} are ready: grab them` };
    }
    const loot = c.countOf('rune') + (this.buildWants('goldbar') ? 0 : c.countOf('goldbar'));
    if (loot > 0) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: '💰 Sell them at the market!' };
    if (build) return build;
    // nothing else to do here: the region's Ancient
    const ancient = this.renown.hint();
    if (ancient) return ancient;
    if (s.unlocks.quarry?.done) return null;
    const logs = c.countOf('log');
    if (s.stats.felled === 0 || (c.count === 0 && s.sawIn === 0 && s.sawOut === 0 && s.marketStock.length === 0 && s.coinPile < 1 && s.gold < 5)) {
      const n = this.nodes.nearest(this.player.pos.x, this.player.pos.z, 60, (nn) => !isMineral(nn.kind));
      return n ? { x: n.x, z: n.z, hint: 'Walk up to trees to chop them' } : null;
    }
    if (logs >= Math.min(6, c.capacity) || (logs > 0 && c.full)) return { x: BUILDINGS.sawmillIn.x, z: BUILDINGS.sawmillIn.z, hint: 'Drop logs at the Sawmill' };
    if (s.sawOut > 0 && c.free > 0 && c.countOf('plank') < 4) return { x: BUILDINGS.sawmillOut.x, z: BUILDINGS.sawmillOut.z, hint: 'Grab the fresh planks' };
    if (c.countOf('plank') + c.countOf('meat') > 0 && !s.unlocks.north?.done) return { x: BUILDINGS.marketIn.x, z: BUILDINGS.marketIn.z, hint: 'Sell planks at the Market' };
    if (s.coinPile >= 5) return { x: BUILDINGS.coins.x, z: BUILDINGS.coins.z, hint: 'Collect your gold' };
    if (!s.unlocks.north?.done && s.gold >= 10) return { x: UNLOCK_BY_ID.north.x, z: UNLOCK_BY_ID.north.z, hint: 'Unlock the North Woods' };
    if (s.unlocks.north?.done && !s.unlocks.quarry?.done && c.countOf('plank') >= 4) return { x: UNLOCK_BY_ID.quarry.x, z: UNLOCK_BY_ID.quarry.z, hint: 'Build the bridge with planks & stone' };
    if (logs > 0) return { x: BUILDINGS.sawmillIn.x, z: BUILDINGS.sawmillIn.z, hint: 'Drop logs at the Sawmill' };
    return null;
  }

  /** Damaged walls: where to take the repair goods on the back (`down`: only smashed ones). */
  wallHint(down = false): { x: number; z: number; hint: string } | null {
    const c = this.player.carrier;
    if (c.countOf('plank') + c.countOf('log') + c.countOf('brick') === 0) return null;
    const p = this.player.pos;
    let best: UnlockDef | null = null;
    let smashed = false;
    let bd = Infinity;
    for (const w of this.walls.list) {
      if (w.down ? false : down || w.hp >= this.walls.maxHp() * 0.6) continue;
      const u = UNLOCK_BY_ID[w.def.id];
      // smashed ones first
      const d = Math.hypot(u.x - p.x, u.z - p.z) + (w.down ? 0 : 100);
      if (d >= bd) continue;
      bd = d;
      best = u;
      smashed = w.down;
    }
    return best && { x: best.x, z: best.z, hint: smashed ? `🔨 Rebuild the ${best.label}` : `Repair the ${best.label}` };
  }

  /** An unlock that can be worked on now still needs this. */
  buildWants(t: CarryType): boolean {
    return this.buildNeeds(t) > 0;
  }

  /** How many of these all builds that can be worked on still need (`land`: regions and buildings only). */
  buildNeeds(t: CarryType, land = false): number {
    let n = 0;
    const noTowers = land || this.season.vow('noTowers');
    for (const u of UNLOCKS) if (u.cost[t] && !(u.kind === 'tower' && noTowers) && !(u.kind === 'wall' && land) && !this.save.unlocks[u.id]?.done && (!u.requires || this.save.unlocks[u.requires]?.done)) n += this.unlockRemaining(u)[t] ?? 0;
    return n;
  }

  /** Late game: the build that wants what you carry, else (hands free) the next one. */
  private nextBuild(): { x: number; z: number; hint: string } | null {
    const s = this.save;
    const c = this.player.carrier;
    let next: UnlockDef | null = null;
    for (const id of BUILD_ORDER) {
      const u = UNLOCK_BY_ID[id];
      if (s.unlocks[id]?.done || !(u.requires && s.unlocks[u.requires]?.done)) continue;
      next ??= u;
      if (c.count === 0) break;
      const rem = this.unlockRemaining(u);
      if (CARRY_TYPES.some((k) => (rem[k] ?? 0) > 0 && c.countOf(k) > 0)) return { x: u.x, z: u.z, hint: `Bring it to ${the(u)}` };
    }
    return next && c.count === 0 ? { x: next.x, z: next.z, hint: `Next: ${next.kind === 'zone' ? 'open' : 'build'} ${the(next)}` } : null;
  }

  private updateGuide(dt: number): void {
    const obj = this.objective();
    const p = this.player.pos;
    let show = false;
    if (obj) {
      const dx = obj.x - p.x;
      const dz = obj.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 3) {
        show = true;
        const a = Math.atan2(dx, dz);
        const bob = Math.sin(this.time * 6) * 0.15;
        this.guide.position.set(p.x + (dx / d) * (1.8 + bob), 0.06, p.z + (dz / d) * (1.8 + bob));
        this.guide.rotation.y = a + Math.PI;
      }
    }
    const mat = this.guide.material as THREE.MeshBasicMaterial;
    mat.opacity += ((show ? 0.9 : 0) - mat.opacity) * damp(8, dt);
    this.guide.visible = mat.opacity > 0.02;
    this.guideHint = obj?.hint ?? null;
  }
  private guideHint: string | null = null;

  private wallSig = '';
  private wallHud: HudWall[] = [];
  /** Wall-health rows for the HUD; same array back while nothing changed. */
  private hudWalls(): HudWall[] {
    const max = this.walls.maxHp();
    const order = ['wallN', 'wallE', 'wallW', 'wallS'];
    const list = [...this.walls.list].sort((a, b) => order.indexOf(a.def.id) - order.indexOf(b.def.id));
    const rows = list.map((w) => ({
      id: w.def.id,
      name: WALL_SHORT[w.def.id] ?? w.def.id,
      hp: Math.ceil(w.hp),
      frac: w.down ? 0 : Math.max(0, Math.min(1, w.hp / max)),
      down: w.down,
      hit: !w.down && this.time - w.lastHit < 1.5,
    }));
    const sig = rows.map((r) => `${r.id}${r.hp}${r.down ? 'd' : ''}${r.hit ? 'h' : ''}`).join('|') + max;
    if (sig !== this.wallSig) {
      this.wallSig = sig;
      this.wallHud = rows;
    }
    return this.wallHud;
  }

  syncHud(force: boolean): void {
    const s = this.save;
    const c = this.player.carrier;
    const patch = {
      gold: Math.floor(s.gold),
      carry: this.carryHud.list(),
      carried: c.count,
      capacity: c.capacity,
      waveActive: this.combat.waveActive,
      waveNumber: s.wave + (this.combat.waveActive ? 1 : 0),
      waveTimer: Math.max(0, Math.ceil(s.waveTimer)),
      enemiesLeft: this.combat.enemiesLeft,
      muted: s.muted,
      hint: this.guideHint,
      hp: Math.ceil(this.player.hp),
      maxHp: this.maxHp,
      fps: this.showFps ? this.fps : 0,
      stars: s.meta.stars,
      starPct: this.season.starPct,
      vows: this.season.vows,
      season: s.meta.seasons + 1,
      frenzy: Math.round(this.frenzyMeter * 40) / 40,
      frenzyT: Math.ceil(this.frenzyT),
      walls: this.hudWalls(),
      hubBadge: this.hub.badge(),
      call: (this.war.canCall ? 2 : this.war.callable ? 1 : 0) as 0 | 1 | 2,
      rush: s.rush,
      region: this.renown.hud(),
      siege: this.siege.hud(),
      heart: this.danger.hud(),
      preview: this.combat.preview(),
      weaker: Math.round((1 - this.danger.mercy) * 100),
      ko: this.player.dead > 0 ? Math.ceil(this.player.dead) : 0,
      waiting: s.danger.wait,
      spire: this.spire.hud(),
      offering: this.ascension.hud(),
    };
    this.record('stack', c.count);
    if (force || (this.hud.state.drawerOpen && this.hud.state.gold !== patch.gold)) {
      this.hud.set({ ...patch, upgrades: this.upgradeList() });
    } else this.hud.set(patch);
  }

  wallLabel(id: string): string {
    return UNLOCK_BY_ID[id]?.label ?? 'wall';
  }

  /** Waves interval exported for HUD progress. */
  get waveInterval(): number {
    return this.save.wave === 0 ? WAVES.firstDelay : (this.save.wave < WAVES.earlyUntil ? WAVES.early : WAVES.interval) * this.season.interval;
  }

  // debug helpers for automated tests
  debug = {
    /** Uncollected gold beside the market. */
    coins: (n: number) => (this.save.coinPile = n),
    give: (t: CarryType, n: number) => {
      for (let i = 0; i < n; i++) if (this.player.carrier.free > 0) this.player.carrier.push(t);
    },
    gold: (n: number) => (this.save.gold += n),
    teleport: (x: number, z: number) => this.player.pos.set(x, 0, z),
    wave: () => (this.save.waveTimer = 0.1),
    unlock: (id: string) => {
      const u = UNLOCK_BY_ID[id];
      if (u && !this.save.unlocks[id]?.done) this.completeUnlock(u, true);
    },
    pilePos: () => ({ sawIn: SAW_IN_PILE, sawOut: SAW_OUT_PILE, coins: COIN_PILE }),
    maxUpgrades: () => {
      for (const k of Object.keys(UPGRADE_MAX) as UpgradeId[]) if (k !== 'workers' && !(k in HIRE_KIND) && k !== 'mastery' && k !== 'pet' && k !== 'truck') this.save.upgrades[k] = UPGRADE_MAX[k];
      this.applyUpgrades();
      this.player.setTractor(true);
      this.syncHud(true);
    },
    /** Hire for free. */
    hire: (kind: WorkerKind, n = 1) => {
      for (let i = 0; i < n; i++) {
        this.save.workers.push(kind);
        this.workers.hire(kind, true);
      }
      const id = (Object.keys(HIRE_KIND) as HireId[]).find((k) => HIRE_KIND[k] === kind) ?? 'workers';
      this.save.upgrades[id] = Math.min(UPGRADE_MAX[id], this.save.upgrades[id] + n);
      this.applyUpgrades();
    },
    earn: (n: number) => (this.save.stats.earned += n),
    frenzy: () => {
      this.frenzyMeter = 0.99;
      this.chargeFrenzy();
    },
    golden: () => (this.goldenT = 0),
    dragon: (w = 10) => this.dragon.spawn(w),
    wheelReady: () => (this.save.meta.wheelAt = 0),
    treasure: () => this.combat.spawnTreasure(),
    offline: (sec: number) => this.grantOffline(sec),
    chest: (tier = 0, n = 1) => {
      this.addChest(tier, n);
      this.persist();
    },
    /** Own a relic (all of them without an id); worn ones update at once. */
    relic: (id?: string, level = 1, wear = false) => {
      for (const d of RELICS) if (!id || d.id === id) this.save.meta.relics[d.id] = level;
      if (id && wear && !this.save.meta.worn.includes(id)) this.save.meta.worn.push(id);
      this.relics.refresh();
    },
    /** Set a region's renown rank (its chests are paid as usual). */
    renown: (id: RegionId, rank: number) => this.renown.debugRank(id, rank),
    /** Put the Great Spire at a stage (founds it). */
    spire: (n: number) => this.spire.debugStage(n),
    /** The Ancient is due now. */
    ancient: (id: RegionId, secs = 0) => (this.save.meta.ancientT[id] = secs),
    stars: (n: number) => (this.save.meta.stars = Math.max(0, this.save.meta.stars + n)),
    /** Own these Atlas nodes (a number: the first tiers of every branch). */
    atlas: (ids: AtlasId[] | number) => this.atlas.debugOwn(typeof ids === 'number' ? Atlas.upTo(ids) : ids),
    vows: (list: VowId[]) => this.season.debugVows(list),
    /** Ascension: offer everything (or these goods); all trials but the Elder. */
    offer: (share?: number, types?: CarryType[]) => this.ascension.debugOffer(share, types),
    trials: () => this.ascension.debugReady(),
    /** Highest Elder tier slain. */
    elderTier: (n: number) => {
      this.save.meta.elders = Math.max(1, this.save.meta.elders);
      this.save.meta.elderTier = n;
    },
    dust: (n: number) => (this.save.meta.dust = Math.max(0, this.save.meta.dust + n)),
    migrate: () => {
      this.save.meta.gifted = 0;
      migrate(this.save);
      loadInfo.gift = 0;
    },
    /** Put this order in its slot. */
    order: (id: string) => this.orders.debugSet(id),
    marks: (n: number) => (this.save.meta.siege.marks = Math.max(0, this.save.meta.siege.marks + n)),
    siege: (rank?: number) => this.siege.start(rank),
    elite: (a: Affix, kind: 'goblin' | 'bandit' = 'goblin') => this.combat.debugElite(a, kind),
    danger: () => this.danger.debug(),
    /** Raiders beside the player. */
    raider: (kind: Unit, n = 1, dx = 4, dz = 0) => this.combat.debugRaider(kind, n, dx, dz),
    raidPlan: () => this.combat.planNext(),
    /** Nobody has to introduce themselves. */
    met: (list: Fresh[] = [...SPECIALS, 'zombie']) => (this.save.meta.seen = [...list]),
    /** Damage a building, tower or the Heart by a share of its maximum (1 breaks it). */
    hurt: (id: string, share = 1) => this.danger.debugHurt(id, share),
    react: (tier: Tier, cause = 'debug') => this.react(tier, cause),
    toast: (text: string) => this.toast(text),
    fireworks: (power = 3) => this.celebrate(power),
    hurtWalls: (n: number) => {
      for (const w of this.walls.list) this.walls.damage(w, n, new THREE.Vector3(w.cx, 1, w.cz));
    },
  };
}

/** Out of a round obstacle. */
function pushOut(p: THREE.Vector3, r: number, cx: number, cz: number, cr: number): void {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const rr = cr + r;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr) return;
  const d = Math.sqrt(d2) || 1e-3;
  p.x = cx + (dx / d) * rr;
  p.z = cz + (dz / d) * rr;
}

function pushAll(p: THREE.Vector3, r: number, list: Array<[number, number, number]>): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    pushOut(p, r, c[0], c[1], c[2]);
  }
}

const isAncient = (n: ResNode) => n.ancient !== null;
const the = (u: UnlockDef) => (u.id === 'frost' ? u.label : `the ${u.label}`);
const title = (t: string) => t[0].toUpperCase() + t.slice(1);

function removeOne<T>(arr: T[], v: T): void {
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
}

function setTimeoutGame(g: Game, t: number, fn: () => void): void {
  g.addTimer(t, fn);
}
