// Static scenery: wild ground, river, zone platforms that rise when unlocked,
// the backdrop forest, fences, bridge and camp buildings.
import * as THREE from 'three';
import { COLORS } from '../config';
import { clamp, easeIn, easeOutBack, mulberry32 } from '../util';
import {
  MAT,
  bridgePlank,
  bridgeRail,
  buildCampfire,
  buildHut,
  buildMarket,
  buildMason,
  buildJeweler,
  buildSawmill,
  buildStatue,
  buildUpgradeStation,
  fenceSegment,
  flowerGeometry,
  grassPlane,
  paint,
  platformGeometry,
  rockGeometry,
  treeGeometry,
  tuftGeometry,
} from './meshes';
import { BUILDINGS, RIVER, ZONES, ZONE_BY_ID, hidesPad, inRect, onPadGround, type ZoneId } from './layout';

interface Anim {
  obj: THREE.Object3D;
  t: number;
  delay: number;
  dur: number;
  kind: 'rise' | 'sink' | 'pop' | 'shrink';
  fromY: number;
  toY: number;
  done?: () => void;
}

/** Depth and centre of the ground / river planes (z −112 … 88). */
const GROUND_D = 200;
const GROUND_Z = -12;

const inTheWay = (x: number, z: number, h: number, r: number) => onPadGround(x, z) || hidesPad(x, z, h, r);

export class World {
  group = new THREE.Group();
  platforms = new Map<ZoneId, THREE.Group>();
  wild = new Map<ZoneId, THREE.InstancedMesh[]>();
  fences = new Map<string, THREE.Object3D>();
  bridge = new THREE.Group();
  bridgePieces: THREE.Object3D[] = [];
  sawmill: ReturnType<typeof buildSawmill>;
  market: THREE.Group;
  campfire: ReturnType<typeof buildCampfire>;
  mason: ReturnType<typeof buildMason> | null = null;
  statue: ReturnType<typeof buildStatue> | null = null;
  jeweler: ReturnType<typeof buildJeweler> | null = null;
  /** 0..1 while a gem is being cut. */
  jewelWork = 0;
  /** 0..1 chisel swing driven by the economy while bricks are being cut. */
  masonWork = 0;
  water: THREE.Mesh;
  private anims: Anim[] = [];
  private waterMat: THREE.MeshLambertMaterial;
  private waterTime = { value: 0 };

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const rnd = mulberry32(99);

    // --- wild ground (both banks) -------------------------------------------
    // ground reaches well past the farthest regions (Frostpeak z -62, Ember x 74)
    const west = new THREE.Mesh(grassPlane(RIVER.x0 + 80, GROUND_D, 60, COLORS.wild, 0.12, 4), MAT.std);
    west.position.set((RIVER.x0 - 80) / 2, -0.3, GROUND_Z);
    west.receiveShadow = true;
    const eastW = 112 - RIVER.x1;
    const east = new THREE.Mesh(grassPlane(eastW, GROUND_D, 48, COLORS.wild, 0.12, 5), MAT.std);
    east.position.set(RIVER.x1 + eastW / 2, -0.3, GROUND_Z);
    east.receiveShadow = true;
    this.group.add(west, east);

    // --- river ------------------------------------------------------------------
    const bed = new THREE.Mesh(grassPlane(RIVER.x1 - RIVER.x0 + 0.4, GROUND_D, 4, 0x3d8f86, 0.1, 6), MAT.std);
    bed.position.set((RIVER.x0 + RIVER.x1) / 2, -1.0, GROUND_Z);
    this.group.add(bed);
    for (const [x, side] of [[RIVER.x0, 1], [RIVER.x1, -1]] as const) {
      const bank = new THREE.Mesh(paint(new THREE.BoxGeometry(0.6, 0.8, GROUND_D, 1, 1, 40), COLORS.dirt, 0.15, 7), MAT.std);
      bank.position.set(x - side * 0.3 + side * 0.3, -0.7, GROUND_Z);
      bank.receiveShadow = true;
      this.group.add(bank);
    }
    this.waterMat = new THREE.MeshLambertMaterial({ color: COLORS.water, transparent: true, opacity: 0.88, emissive: new THREE.Color(0x0a4a50) });
    const wt = this.waterTime;
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = wt;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nuniform float uT;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += sin(position.x*1.3+uT*1.5)*0.04 + cos(position.y*0.9+uT*1.2)*0.04 + sin(position.y*0.35-uT*2.0)*0.03;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nuniform float uT;')
        .replace(
          '#include <fog_fragment>',
          `float edge = min(vWp.x - ${RIVER.x0.toFixed(2)}, ${RIVER.x1.toFixed(2)} - vWp.x);
          float foam = smoothstep(0.7, 0.0, edge) * (0.55 + 0.45 * sin(vWp.z * 2.0 + uT * 2.5));
          float stripes = smoothstep(0.92, 1.0, sin(vWp.z * 0.9 - uT * 2.2 + sin(vWp.x * 1.7) * 1.5));
          float sparkle = step(0.985, fract(sin(dot(floor(vWp.xz * 3.0), vec2(12.9898, 78.233)) + floor(uT * 3.0)) * 43758.5453));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), clamp(foam * 0.8 + stripes * 0.25 + sparkle * 0.6, 0.0, 1.0));
          #include <fog_fragment>`,
        );
    };
    const wg = new THREE.PlaneGeometry(RIVER.x1 - RIVER.x0, GROUND_D, 12, 160);
    wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, this.waterMat);
    this.water.position.set((RIVER.x0 + RIVER.x1) / 2, -0.55, GROUND_Z);
    this.water.receiveShadow = true;
    this.group.add(this.water);

    // river decoration: stones & reeds along banks
    const bankRocks = new THREE.InstancedMesh(rockGeometry(21), MAT.std, 40);
    const m = new THREE.Matrix4();
    let ri = 0;
    for (let i = 0; i < 40; i++) {
      const side = i % 2 ? RIVER.x0 + 0.3 : RIVER.x1 - 0.3;
      const z = -70 + rnd() * 140;
      if (Math.abs(z) < 3) continue;
      const s = 0.25 + rnd() * 0.35;
      m.compose(new THREE.Vector3(side + (rnd() - 0.5) * 0.6, -0.55, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6, 0)), new THREE.Vector3(s, s, s));
      bankRocks.setMatrixAt(ri++, m);
    }
    bankRocks.count = ri;
    this.group.add(bankRocks);

    // --- zone platforms ----------------------------------------------------------
    for (const z of ZONES) {
      const w = z.rect.x1 - z.rect.x0;
      const d = z.rect.z1 - z.rect.z0;
      const g = new THREE.Group();
      g.position.set((z.rect.x0 + z.rect.x1) / 2, 0, (z.rect.z0 + z.rect.z1) / 2);
      if (z.id !== 'bridge') {
        const geo =
          z.id === 'caverns'
            ? platformGeometry(w, d, 77, 0x9188b3, 0x4a4262, 0x6a5f8c)
            : z.id === 'frost'
              ? platformGeometry(w, d, 91, 0xeef4fb, 0x8a9bb0, 0xcfdbe8)
              : z.id === 'ember'
                ? platformGeometry(w, d, 93, 0x4a3b3f, 0x2a2024, 0x5a3a32)
                : z.id === 'lagoon'
                  ? platformGeometry(w, d, 97, 0xf2dca6, 0xc8a46a, 0xe8cf94)
                : z.id === 'meadow'
                  ? platformGeometry(w, d, 95, 0x8ee05a, COLORS.dirt, 0x6cc548)
                  : platformGeometry(w, d, z.id.length * 17);
        const plat = new THREE.Mesh(geo, MAT.std);
        plat.receiveShadow = true;
        g.add(plat);
        this.decorate(g, w, d, z.id, rnd);
      }
      this.platforms.set(z.id, g);
      this.group.add(g);
      if (z.id !== 'camp') g.visible = false;
    }

    // --- backdrop wild forest -------------------------------------------------------
    this.buildWildForest(scene, rnd);

    // --- fences around the camp ---------------------------------------------------------
    const camp = ZONE_BY_ID.camp.rect;
    const fenceMesh = (len: number, x: number, z: number, ry: number) => {
      const fm = new THREE.Mesh(fenceSegment(len), MAT.std);
      fm.castShadow = true;
      fm.position.set(x, 0, z);
      fm.rotation.y = ry;
      return fm;
    };
    const mkEdge = (key: string, segs: Array<[number, number]>, fixed: number, horizontal: boolean) => {
      const g = new THREE.Group();
      for (const [a, b] of segs) {
        const len = b - a;
        const mid = (a + b) / 2;
        g.add(horizontal ? fenceMesh(len, mid, fixed, 0) : fenceMesh(len, fixed, mid, Math.PI / 2));
      }
      this.fences.set(key, g);
      this.group.add(g);
    };
    mkEdge('north', [[camp.x0 + 0.4, -2.2], [2.2, 4.3], [9.3, camp.x1 - 0.4]], camp.z0 + 0.3, true);
    mkEdge('south', [[camp.x0 + 0.4, -2.2], [2.2, camp.x1 - 0.4]], camp.z1 - 0.3, true);
    mkEdge('west', [[camp.z0 + 0.4, -2.2], [2.2, camp.z1 - 0.4]], camp.x0 + 0.3, false);
    mkEdge('east', [[camp.z0 + 0.4, -2.4], [2.4, camp.z1 - 0.4]], camp.x1 - 0.3, false);

    // --- bridge ------------------------------------------------------------------------
    const plankGeo = bridgePlank();
    for (let x = 11.6; x <= 23.2; x += 0.78) {
      const p = new THREE.Mesh(plankGeo, MAT.std);
      p.position.set(x, -0.06, (rnd() - 0.5) * 0.08);
      p.rotation.y = (rnd() - 0.5) * 0.05;
      p.castShadow = true;
      p.receiveShadow = true;
      this.bridge.add(p);
      this.bridgePieces.push(p);
    }
    for (const z of [-1.85, 1.85]) {
      const rail = new THREE.Mesh(bridgeRail(10.5), MAT.std);
      rail.position.set(17.3, -0.25, z);
      rail.castShadow = true;
      this.bridge.add(rail);
      this.bridgePieces.push(rail);
    }
    this.bridge.visible = false;
    this.group.add(this.bridge);

    // --- buildings ---------------------------------------------------------------------
    this.sawmill = buildSawmill();
    this.sawmill.group.position.set(BUILDINGS.sawmill.x, 0, BUILDINGS.sawmill.z);
    this.group.add(this.sawmill.group);
    this.market = buildMarket();
    this.market.position.set(BUILDINGS.market.x, 0, BUILDINGS.market.z);
    this.group.add(this.market);
    const upg = buildUpgradeStation();
    upg.position.set(BUILDINGS.upgrade.x, 0, BUILDINGS.upgrade.z);
    upg.rotation.y = Math.PI / 2;
    this.group.add(upg);
    const hut = buildHut();
    hut.position.set(BUILDINGS.hut.x, 0, BUILDINGS.hut.z);
    hut.rotation.y = -Math.PI / 2;
    hut.scale.setScalar(0.82);
    this.group.add(hut);
    this.campfire = buildCampfire();
    this.campfire.group.position.set(BUILDINGS.campfire.x, 0, BUILDINGS.campfire.z);
    this.group.add(this.campfire.group);
    // little log benches around the fire
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const b = new THREE.Mesh(paint(new THREE.CylinderGeometry(0.18, 0.18, 1.1, 7).rotateZ(Math.PI / 2), COLORS.bark, 0.1, i), MAT.std);
      b.position.set(Math.cos(a) * 1.7, 0.18, Math.sin(a) * 1.7);
      b.rotation.y = -a + Math.PI / 2;
      b.castShadow = true;
      this.group.add(b);
    }
  }

  private decorate(g: THREE.Group, w: number, d: number, id: ZoneId, rnd: () => number): void {
    if (id === 'caverns') return this.decorateCaverns(g, w, d, rnd);
    if (id === 'frost') return this.decorateFrost(g, w, d, rnd);
    if (id === 'ember') return this.decorateEmber(g, w, d, rnd);
    if (id === 'lagoon') return this.decorateLagoon(g, w, d, rnd);
    const flowerCols = [0xffffff, 0xffe14a, 0xff7eb6, 0xb18cff, 0xff6f61];
    const tufts = new THREE.InstancedMesh(tuftGeometry(), MAT.std, Math.round((w * d) / 6));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < tufts.count; i++) {
      v.set((rnd() - 0.5) * (w - 1), 0, (rnd() - 0.5) * (d - 1));
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * 6);
      const sc = 0.7 + rnd() * 0.8;
      s.set(sc, sc, sc);
      m.compose(v, q, s);
      tufts.setMatrixAt(i, m);
    }
    g.add(tufts);
    for (const c of flowerCols) {
      const n = Math.round((w * d) / (id === 'camp' ? 60 : 40));
      const f = new THREE.InstancedMesh(flowerGeometry(c), MAT.std, n);
      for (let i = 0; i < n; i++) {
        // cluster flowers
        const cx = (rnd() - 0.5) * (w - 2);
        const cz = (rnd() - 0.5) * (d - 2);
        v.set(cx + (rnd() - 0.5) * 1.2, 0, cz + (rnd() - 0.5) * 1.2);
        if (id === 'camp' && Math.hypot(v.x, v.z) < 3) v.multiplyScalar(2.2);
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * 6);
        const sc = 0.8 + rnd() * 0.6;
        s.set(sc, sc, sc);
        m.compose(v, q, s);
        f.setMatrixAt(i, m);
      }
      g.add(f);
    }
    // worn dirt paths in camp
    if (id === 'camp') {
      const pathMat = MAT.std;
      const paths: Array<[number, number, number, number]> = [
        [0, -6, 2.2, 12],
        [-6, 0, 12, 2.2],
        [6, 0, 12, 2.2],
        [0, 6, 2.2, 12],
      ];
      for (const [x, z, pw, pd] of paths) {
        const p = new THREE.Mesh(grassPlane(pw, pd, 6, 0xd9b77d, 0.12, x + z), pathMat);
        p.position.set(x, 0.012, z);
        p.receiveShadow = true;
        g.add(p);
      }
      const ring = new THREE.Mesh(paint(new THREE.CircleGeometry(3.4, 18).rotateX(-Math.PI / 2), 0xd9b77d, 0.12, 3), pathMat);
      ring.position.y = 0.014;
      ring.receiveShadow = true;
      g.add(ring);
    }
  }

  private buildWildForest(scene: THREE.Scene, rnd: () => number): void {
    const roundGeo = treeGeometry('round', 41, true);
    const pineGeo = treeGeometry('pine', 43, true);
    type P = { x: number; z: number; s: number; r: number; pine: boolean; tint: number };
    const buckets = new Map<string, P[]>();
    const add = (key: string, p: P) => {
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = []));
      b.push(p);
    };
    const step = 2.7;
    for (let x = -66; x <= 98; x += step) {
      for (let z = -88; z <= 64; z += step) {
        const px = x + (rnd() - 0.5) * step * 0.9;
        const pz = z + (rnd() - 0.5) * step * 0.9;
        if (px > RIVER.x0 - 0.8 && px < RIVER.x1 + 0.8) continue;
        let zone: ZoneId | null = null;
        for (const zn of ZONES) if (inRect(zn.rect, px, pz, -0.6)) zone = zn.id;
        if (zone === 'camp' || zone === 'bridge') continue;
        const p: P = { x: px, z: pz, s: 0.85 + rnd() * 0.7, r: rnd() * 6, pine: rnd() < (pz > 12 || px > 22 ? 0.6 : 0.3), tint: 0.72 + rnd() * 0.3 };
        // (drawn first, so the rest of the forest stays as it is)
        if (hidesPad(p.x, p.z, 2.9 * p.s, (p.pine ? 0.75 : 1.05) * p.s)) continue;
        add(zone ?? `outer:${Math.floor(px / 22)}:${Math.floor(pz / 22)}`, p);
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    for (const [key, list] of buckets) {
      const meshes: THREE.InstancedMesh[] = [];
      for (const pine of [false, true]) {
        const sub = list.filter((p) => p.pine === pine);
        if (!sub.length) continue;
        const im = new THREE.InstancedMesh(pine ? pineGeo : roundGeo, MAT.canopy, sub.length);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(sub.length * 3), 3);
        sub.forEach((p, i) => {
          v.set(p.x, -0.3, p.z);
          q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
          s.set(p.s, p.s * (0.9 + (p.tint - 0.72)), p.s);
          m.compose(v, q, s);
          im.setMatrixAt(i, m);
          c.setRGB(p.tint * 0.92, p.tint, p.tint * 0.9);
          im.setColorAt(i, c);
        });
        im.castShadow = true;
        im.receiveShadow = true;
        // chunked so frustum culling (incl. the tight shadow frustum) skips far trees
        im.computeBoundingSphere();
        if (im.boundingSphere) im.boundingSphere.radius += 3;
        scene.add(im);
        meshes.push(im);
      }
      if (!key.startsWith('outer')) this.wild.set(key as ZoneId, meshes);
    }
  }

  /** Instantly reflect an unlocked zone (on load). */
  showZone(id: ZoneId): void {
    const p = this.platforms.get(id);
    if (p) {
      p.visible = true;
      p.position.y = 0;
    }
    for (const im of this.wild.get(id) ?? []) im.visible = false;
    const fenceKey = id === 'quarry' ? null : id;
    if (fenceKey && this.fences.has(fenceKey)) this.fences.get(fenceKey)!.visible = false;
    if (id === 'quarry') {
      this.bridge.visible = true;
      this.showZone('bridge');
    }
  }

  /** Animated unlock: wild forest sinks, platform rises, bridge planks pop in. */
  revealZone(id: ZoneId): void {
    const p = this.platforms.get(id);
    if (p) {
      p.visible = true;
      p.position.y = -1.4;
      this.anims.push({ obj: p, t: 0, delay: 0.15, dur: 0.9, kind: 'rise', fromY: -1.4, toY: 0 });
    }
    for (const im of this.wild.get(id) ?? []) {
      this.anims.push({ obj: im, t: 0, delay: 0, dur: 0.6, kind: 'sink', fromY: 0, toY: -3.5, done: () => (im.visible = false) });
    }
    const fence = this.fences.get(id);
    if (fence) this.anims.push({ obj: fence, t: 0, delay: 0, dur: 0.4, kind: 'sink', fromY: 0, toY: -1.2, done: () => (fence.visible = false) });
    if (id === 'quarry') {
      this.bridge.visible = true;
      this.bridgePieces.forEach((pc, i) => {
        const y = pc.position.y;
        pc.scale.setScalar(0.001);
        this.anims.push({ obj: pc, t: 0, delay: 0.05 + i * 0.06, dur: 0.35, kind: 'pop', fromY: y + 1.2, toY: y });
      });
      this.revealZone('bridge');
    }
  }

  /** Build the Stonemason in the quarry (popping in when animated). */
  addMason(animate: boolean): void {
    if (this.mason) return;
    this.mason = buildMason();
    this.mason.group.position.set(BUILDINGS.mason.x, 0, BUILDINGS.mason.z);
    this.group.add(this.mason.group);
    if (animate) this.popIn(this.mason.group, 0.1);
  }

  /** Crystal Caverns: violet stone floor, stalagmites and glowing shards. */
  private decorateCaverns(g: THREE.Group, w: number, d: number, rnd: () => number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const stal = new THREE.InstancedMesh(new THREE.ConeGeometry(0.35, 1.6, 6).translate(0, 0.8, 0), new THREE.MeshLambertMaterial({ color: 0x8a80a8, flatShading: true }), Math.round((w * d) / 30));
    let tall = 0;
    const stals = stal.count;
    for (let i = 0; i < stals; i++) {
      // keep them near the edges so paths stay clear
      const edge = rnd() < 0.5;
      v.set(edge ? (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.8 - rnd() * 2) : (rnd() - 0.5) * (w - 2), 0, edge ? (rnd() - 0.5) * (d - 2) : (rnd() < 0.5 ? -1 : 1) * (d / 2 - 0.8 - rnd() * 2));
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * 6);
      const sc = 0.6 + rnd() * 1.1;
      s.set(sc, sc * (0.8 + rnd() * 0.8), sc);
      if (inTheWay(v.x + g.position.x, v.z + g.position.z, 1.6 * s.y, 0.35 * sc)) continue;
      m.compose(v, q, s);
      stal.setMatrixAt(tall++, m);
    }
    stal.count = tall;
    stal.castShadow = true;
    g.add(stal);
    const shardMat = new THREE.MeshLambertMaterial({ color: 0xb388ff, emissive: 0x4a1fa0, flatShading: true });
    const shards = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16, 0).scale(1, 2.2, 1).translate(0, 0.3, 0), shardMat, Math.round((w * d) / 14));
    for (let i = 0; i < shards.count; i++) {
      v.set((rnd() - 0.5) * (w - 1), 0, (rnd() - 0.5) * (d - 1));
      q.setFromAxisAngle(new THREE.Vector3(rnd() - 0.5, 1, rnd() - 0.5).normalize(), rnd() * 6);
      const sc = 0.5 + rnd() * 0.9;
      s.set(sc, sc, sc);
      m.compose(v, q, s);
      shards.setMatrixAt(i, m);
    }
    g.add(shards);
  }

  private scatter(g: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, n: number, w: number, d: number, rnd: () => number, minS: number, maxS: number, edgeBias = 0, shadow = true): void {
    const im = new THREE.InstancedMesh(geo, mat, n);
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    let shown = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const edge = rnd() < edgeBias;
      v.set(edge ? (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.8 - rnd() * 2.5) : (rnd() - 0.5) * (w - 1), 0, (rnd() - 0.5) * (d - 1));
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * 6.28);
      const sc = minS + rnd() * (maxS - minS);
      s.set(sc, sc * (0.8 + rnd() * 0.5), sc);
      // nothing lies on a pad or in front of one
      if (inTheWay(v.x + g.position.x, v.z + g.position.z, box.max.y * s.y, box.max.x * sc)) continue;
      m.compose(v, q, s);
      im.setMatrixAt(shown++, m);
    }
    im.count = shown;
    im.castShadow = shadow;
    im.receiveShadow = true;
    g.add(im);
  }

  /** Frostpeak: snow drifts, ice spikes, frosty boulders. */
  private decorateFrost(g: THREE.Group, w: number, d: number, rnd: () => number): void {
    const snow = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const ice = new THREE.MeshLambertMaterial({ color: 0xbfe6ff, emissive: 0x1a3a5a, flatShading: true, transparent: true, opacity: 0.9 });
    this.scatter(g, new THREE.SphereGeometry(0.7, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.6, 0.45, 1.1), snow, Math.round((w * d) / 18), w, d, rnd, 0.6, 1.8, 0.3, false);
    this.scatter(g, new THREE.ConeGeometry(0.22, 1.3, 5).translate(0, 0.65, 0), ice, Math.round((w * d) / 26), w, d, rnd, 0.6, 1.6, 0.6);
  }

  /** Ember Wastes: lava pools, basalt pillars, dead trees and smouldering vents. */
  private decorateEmber(g: THREE.Group, w: number, d: number, rnd: () => number): void {
    const lava = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
    const basalt = new THREE.MeshLambertMaterial({ color: 0x2c2428, flatShading: true });
    const dead = new THREE.MeshLambertMaterial({ color: 0x3a2a22, flatShading: true });
    this.scatter(g, new THREE.CircleGeometry(0.9, 9).rotateX(-Math.PI / 2).translate(0, 0.02, 0).scale(1.4, 1, 0.9), lava, Math.round((w * d) / 40), w, d, rnd, 0.6, 1.5, 0.5, false);
    this.scatter(g, new THREE.CylinderGeometry(0.35, 0.45, 2, 6).translate(0, 1, 0), basalt, Math.round((w * d) / 30), w, d, rnd, 0.5, 1.4, 0.75);
    const tree = new THREE.CylinderGeometry(0.06, 0.12, 1.6, 5).translate(0, 0.8, 0);
    this.scatter(g, tree, dead, Math.round((w * d) / 45), w, d, rnd, 0.8, 1.4, 0.7);
  }

  /** Lagoon water material: shimmers in update(). */
  private lagoonMat: THREE.MeshLambertMaterial | null = null;

  /** Coral Lagoon: turquoise water with coral, palms on the beach, a little pier. */
  private decorateLagoon(g: THREE.Group, w: number, d: number, rnd: () => number): void {
    const L = BUILDINGS.lagoon;
    const cx = L.x - g.position.x;
    const cz = L.z - g.position.z;
    // shallow rim + deep water
    const rim = new THREE.Mesh(new THREE.CircleGeometry(L.r + 0.6, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x9fe8e0 }));
    rim.position.set(cx, 0.015, cz);
    rim.receiveShadow = true;
    g.add(rim);
    this.lagoonMat = new THREE.MeshLambertMaterial({ color: 0x2fc6d6, emissive: 0x0a4a60, transparent: true, opacity: 0.92 });
    const water = new THREE.Mesh(new THREE.CircleGeometry(L.r - 0.2, 40).rotateX(-Math.PI / 2), this.lagoonMat);
    water.position.set(cx, 0.03, cz);
    g.add(water);
    // coral and lily pads in the water
    const coralCols = [0xff6f91, 0xffb86b, 0xb18cff, 0x6ef0c8];
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * (L.r - 1.4);
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.12 + rnd() * 0.1, 0.5 + rnd() * 0.5, 5), new THREE.MeshLambertMaterial({ color: coralCols[i % 4], flatShading: true }));
      c.position.set(cx + Math.cos(a) * r, 0.15, cz + Math.sin(a) * r);
      g.add(c);
    }
    // palms on the beach
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0xa8743e, flatShading: true });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x3fb54a, flatShading: true, side: THREE.DoubleSide });
    for (let i = 0; i < 12; i++) {
      let x = 0;
      let z = 0;
      for (let k = 0; k < 10; k++) {
        x = (rnd() - 0.5) * (w - 2);
        z = (rnd() - 0.5) * (d - 2);
        if (Math.hypot(x - cx, z - cz) > L.r + 2.2 && Math.hypot(x + g.position.x - 34, z + g.position.z - 14) > 4 && !inTheWay(x + g.position.x, z + g.position.z, 4, 1.4)) break;
      }
      const palm = new THREE.Group();
      const lean = (rnd() - 0.5) * 0.5;
      for (let s = 0; s < 5; s++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.62, 6), trunkMat);
        seg.position.set(lean * s * 0.35, 0.3 + s * 0.58, 0);
        seg.rotation.z = -lean * 0.4;
        seg.castShadow = true;
        palm.add(seg);
      }
      for (let k = 0; k < 6; k++) {
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.45), leafMat);
        leaf.position.set(lean * 1.75, 3.05, 0);
        leaf.rotation.set(0.5, (k / 6) * Math.PI * 2, 0.35);
        leaf.translateX(0.7);
        leaf.castShadow = true;
        palm.add(leaf);
      }
      palm.position.set(x, 0, z);
      palm.scale.setScalar(0.85 + rnd() * 0.35);
      g.add(palm);
    }
    // a little pier into the water (south shore)
    const plank = new THREE.MeshLambertMaterial({ color: 0xc58a4e, flatShading: true });
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.42), plank);
      p.position.set(cx, 0.22, cz + L.r + 0.9 - i * 0.48);
      p.castShadow = true;
      g.add(p);
    }
    for (const sx of [-0.65, 0.65]) for (let i = 0; i < 3; i++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.7, 5), plank);
      post.position.set(cx + sx, 0.05, cz + L.r + 0.8 - i * 1.3);
      g.add(post);
    }
    // shells and starfish on the sand
    const shellMat = new THREE.MeshLambertMaterial({ color: 0xffd1dc, flatShading: true });
    this.scatter(g, new THREE.ConeGeometry(0.12, 0.08, 5).translate(0, 0.04, 0), shellMat, Math.round((w * d) / 25), w, d, rnd, 0.7, 1.4, 0, false);
  }

  /** Build the Jeweler deep in the Crystal Caverns. */
  addJeweler(animate: boolean): void {
    if (this.jeweler) return;
    this.jeweler = buildJeweler();
    this.jeweler.group.position.set(BUILDINGS.jeweler.x, 0, BUILDINGS.jeweler.z);
    this.group.add(this.jeweler.group);
    if (animate) this.popIn(this.jeweler.group, 0.1);
  }

  /** Raise the Golden Statue in Pine Ridge. */
  addStatue(animate: boolean): void {
    if (this.statue) return;
    this.statue = buildStatue();
    this.statue.group.position.set(BUILDINGS.statue.x, 0, BUILDINGS.statue.z);
    this.statue.group.rotation.y = Math.PI / 4;
    this.group.add(this.statue.group);
    if (animate) this.popIn(this.statue.group, 0.1);
  }

  /** Generic pop-in for buildings (towers). */
  popIn(obj: THREE.Object3D, delay = 0): void {
    obj.scale.setScalar(0.001);
    this.anims.push({ obj, t: 0, delay, dur: 0.55, kind: 'pop', fromY: obj.position.y - 1, toY: obj.position.y });
  }

  update(dt: number, time: number): void {
    this.waterTime.value = time;
    // campfire flicker
    const f = this.campfire.flame;
    f.scale.set(1 + Math.sin(time * 17) * 0.08, 1 + Math.sin(time * 11.3) * 0.15 + Math.sin(time * 23) * 0.05, 1 + Math.cos(time * 15) * 0.08);
    f.rotation.y = time * 2;
    if (this.mason) {
      const w = this.masonWork;
      this.mason.hammer.rotation.x = w > 0 ? -0.9 + Math.abs(Math.sin(time * 9)) * 1.1 : -0.2;
      const gm = this.mason.glow.material as THREE.MeshBasicMaterial;
      gm.color.setRGB(1, 0.45 + Math.sin(time * 7) * 0.08 + w * 0.2, 0.1);
    }
    if (this.lagoonMat) this.lagoonMat.emissive.setRGB(0.02, 0.24 + Math.sin(time * 1.3) * 0.05, 0.32 + Math.sin(time * 0.9) * 0.05);
    if (this.jeweler) {
      const w = this.jewelWork;
      this.jeweler.gem.rotation.y = time * (0.8 + w * 5);
      this.jeweler.gem.position.y = 3.2 + Math.sin(time * 2) * 0.12;
      (this.jeweler.lamp.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.5 + w * 0.3 + Math.sin(time * 6) * 0.1, 0.95);
    }
    if (this.statue) {
      this.statue.figure.rotation.y = Math.sin(time * 0.6) * 0.25;
      this.statue.figure.position.y = 2.09 + Math.sin(time * 1.4) * 0.04;
    }
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      if (a.delay > 0) {
        a.delay -= dt;
        continue;
      }
      a.t += dt / a.dur;
      const t = clamp(a.t, 0, 1);
      switch (a.kind) {
        case 'rise':
          a.obj.position.y = a.fromY + (a.toY - a.fromY) * easeOutBack(t);
          break;
        case 'sink':
          a.obj.position.y = a.fromY + (a.toY - a.fromY) * easeIn(t);
          break;
        case 'pop': {
          const s = easeOutBack(t);
          a.obj.scale.setScalar(Math.max(0.001, s));
          a.obj.position.y = a.fromY + (a.toY - a.fromY) * Math.min(1, t * 1.4);
          break;
        }
        case 'shrink':
          a.obj.scale.setScalar(Math.max(0.001, 1 - easeIn(t)));
          break;
      }
      if (a.t >= 1) {
        this.anims.splice(i, 1);
        a.done?.();
      }
    }
  }
}
