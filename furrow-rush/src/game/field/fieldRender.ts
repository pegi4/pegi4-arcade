// Field visuals (DESIGN §8.4-8.5): one RGBA8 DataTexture ground quad per field and
// one crop InstancedMesh whose vertex shader does all growth work on the GPU.
import * as THREE from 'three';
import { CROPS, ripeHoldSecs } from '../config/crops';
import { PAL } from '../config/palette';
import { FLAG, NO_PLANT, STAGE } from '../state';
import { mulberry32 } from '../util';
import { GLOBAL } from '../render/materials';
import { cropGeo, stalkGeo } from './cropGeo';
import type { Field } from './Field';

const STAGE_R = [0, 70, 200, 230, 70, 230];

const col = (hex: number) => new THREE.Color(hex);

const GROUND_VERT_HEAD = `
varying vec2 vLocal;
uniform vec2 uSize;
`;

const GROUND_FRAG_HEAD = `
varying vec2 vLocal;
uniform sampler2D uMap;
uniform vec2 uSize;
uniform float uAxis;
uniform float uReveal;
uniform float uGlow;
uniform float uGlowOp;
uniform float uTime;
uniform float uCropHidden;
uniform float uRainWet;
uniform vec3 uCropCol;
uniform vec3 uFloor;
uniform float uFloorAmt;
uniform vec3 uGrass, uMeadow, uStub, uTill, uWet, uStraw, uWeed;
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;

const GROUND_FRAG = `
  vec4 tx = texture2D(uMap, vLocal / uSize);
  float R = tx.r;
  float bb = tx.b * 255.0;
  float inField = smoothstep(10.0, 30.0, bb);
  float weed = smoothstep(140.0, 160.0, bb);
  float fert = smoothstep(80.0, 100.0, bb - weed * 120.0);
  float swath = step(0.49, tx.a);
  float track = clamp((tx.a - swath * 0.502) * 2.0, 0.0, 1.0);
  float across = uAxis > 0.5 ? vLocal.y : vLocal.x;
  float along = uAxis > 0.5 ? vLocal.x : vLocal.y;
  float mow = step(0.5, fract(across * 0.25));
  vec3 c = mix(uMeadow, uMeadow * 0.93, mow);
  c = mix(c, uStub, smoothstep(0.12, 0.25, R));
  float stubStripe = abs(fract(across * 3.0) - 0.5);
  c *= 1.0 - 0.1 * smoothstep(0.12, 0.25, R) * (1.0 - smoothstep(0.5, 0.6, R)) * step(stubStripe, 0.18);
  c = mix(c, uTill, smoothstep(0.5, 0.72, R));
  c = mix(c, uWet, smoothstep(0.84, 0.88, R) * 0.5);
  float furrow = smoothstep(0.18, 0.32, abs(fract(across * 2.0) - 0.5));
  c *= 1.0 - 0.17 * step(0.5, R) * (1.0 - furrow);
  float sown = smoothstep(0.84, 0.88, R);
  vec2 dp = vec2(fract(across * 2.0) - 0.5, fract(along * 3.0) - 0.5);
  float dot2 = 1.0 - smoothstep(0.07, 0.11, length(dp * vec2(1.0, 0.6)));
  c = mix(c, vec3(0.98, 0.95, 0.85), dot2 * sown * 0.7 * (1.0 - uFloorAmt));
  c = mix(c, uFloor * (0.92 + 0.16 * vnoise(vLocal * 2.3)), tx.g * uFloorAmt);
  float sw = 1.0 - smoothstep(0.08, 0.2, abs(fract(across * 0.25) - 0.5));
  float straw = sw * swath * (0.7 + 0.3 * vnoise(vec2(along * 6.0, across * 3.0)));
  c = mix(c, uStraw, straw * (1.0 - smoothstep(0.5, 0.7, R)));
  c *= 1.0 - 0.28 * track;
  c *= 1.0 - 0.22 * fert;
  c = mix(c, uWeed, weed * 0.55 * (0.6 + 0.4 * vnoise(vLocal * 1.3)));
  c *= 0.97 + 0.06 * (vnoise(vLocal * 1.7) * 0.6 + vnoise(vLocal * 5.3) * 0.4);
  c = mix(c, uCropCol, uCropHidden * tx.g);
  float edge = min(min(vLocal.x, uSize.x - vLocal.x), min(vLocal.y, uSize.y - vLocal.y));
  c *= 0.86 + 0.14 * smoothstep(0.0, 0.35, edge);
  c = mix(uGrass, c, inField);
  c *= 1.0 - uRainWet * mix(0.08, 0.2, inField);
  // the last unworked cells glow once a field is nearly done
  float need = uGlowOp < 1.5 ? 1.0 - step(0.5, R) : uGlowOp < 2.5 ? step(0.7, R) * (1.0 - step(0.86, R)) : 0.0;
  c = mix(c, vec3(1.0, 0.93, 0.5), need * inField * uGlow * (0.4 + 0.25 * sin(uTime * 7.0)));
  // locked fields: softened (half the colour kept) under a warm translucent haze, so a
  // golden field still reads as "waiting for you"; a gold front sweeps it away on purchase
  float diag = (vLocal.x / uSize.x + vLocal.y / uSize.y) * 0.5;
  float haze = step(uReveal, diag);
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 soft = mix(vec3(lum), c, 0.62) * 1.04 + 0.03;
  c = mix(c, mix(soft, vec3(1.0, 0.96, 0.86), 0.24 + 0.08 * vnoise(vLocal * 0.25)), haze * 0.8);
  float front = (1.0 - smoothstep(0.0, 0.07, abs(diag - uReveal))) * step(0.0, uReveal) * step(uReveal, 1.05);
  c = mix(c, vec3(1.0, 0.86, 0.3), front * 0.85);
  diffuseColor.rgb = c;
`;

const CROP_VERT_HEAD = `
attribute float aSow;
attribute float aFlag;
attribute vec2 part;
uniform float uNow;
uniform float uGrow;
uniform float uHold;
uniform float uTime;
uniform float uH;
uniform float uAccFrom;
uniform float uAccTo;
uniform vec3 uYoung;
uniform vec3 uRipe;
uniform vec3 uOver;
uniform vec3 uAcc;
uniform float uReveal;
uniform float uGlow;
uniform vec2 uOrigin;
uniform vec2 uFSize;
varying vec3 vCropCol;
`;

const CROP_VERT = `
  vec3 transformed = vec3(position);
  float g = (uNow - aSow) / uGrow;
  float s = g < 0.0 ? 0.0 : mix(0.15, 1.0, smoothstep(0.0, 0.85, g));
  s *= 1.0 + 0.25 * exp(-g * uGrow * 0.9) * step(0.0, g);
  float ripe = step(1.0, g);
  // aFlag: bumper 1 + crow-eaten 2 + storm-flattened 4 (M2 sky)
  float flatC = step(3.5, aFlag);
  float eaten = step(1.5, aFlag - flatC * 4.0);
  float bump = step(0.5, aFlag - flatC * 4.0 - eaten * 2.0) * ripe;
  s *= 1.0 + bump * (0.18 + 0.06 * sin(uTime * 6.0 + aSow));
  transformed.y *= s;
  // no plant: collapse to a point (a flattened tuft would still show on the ground)
  transformed.xz *= mix(0.5, 1.0, s) * step(0.0, g);
  vec3 c = mix(uYoung, uRipe, smoothstep(0.7, 1.0, g));
  c = mix(c, uOver, clamp((g - 1.0 - uHold) / uHold, 0.0, 1.0));
  float acc = part.y * step(uAccFrom, g) * step(g, uAccTo);
  c = mix(c * mix(1.0, 1.12, part.y), uAcc, acc);
  c *= mix(0.62, 1.0, clamp(position.y / uH, 0.0, 1.0)) * part.x;
  vec2 ip = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
  c *= 1.0 + ripe * 0.06 * sin(uTime * 12.566 + ip.x * 0.35 + ip.y * 0.2);
  c = mix(c, vec3(1.0, 0.92, 0.45), bump * (0.45 + 0.35 * sin(uTime * 9.0 + aSow * 3.0)));
  c = mix(c, vec3(1.0, 0.97, 0.72), ripe * uGlow * (0.3 + 0.2 * sin(uTime * 7.0)));
  vec2 fl = (ip - uOrigin) / uFSize;
  float diag = (fl.x + fl.y) * 0.5;
  float haze = step(uReveal, diag);
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 soft = mix(vec3(lum), c, 0.78);
  c = mix(c, mix(soft, vec3(1.0, 0.95, 0.8), 0.22), haze * 0.8);
  float front = (1.0 - smoothstep(0.0, 0.08, abs(diag - uReveal))) * step(0.0, uReveal) * step(uReveal, 1.05);
  c = mix(c, vec3(1.0, 0.84, 0.25), front);
  transformed.y *= 1.0 + front * 0.35;
  // crow-eaten: a thin, stunted patch; storm-flattened: the tuft lies over, bruised
  float gone = eaten * step(0.45, fract(sin(dot(ip, vec2(12.9898, 78.233))) * 43758.5453));
  transformed *= 1.0 - gone;
  transformed.y *= 1.0 - 0.3 * eaten;
  transformed.x += transformed.y * 1.25 * flatC;
  transformed.y *= 1.0 - 0.74 * flatC;
  c *= 1.0 - 0.2 * flatC;
  transformed.x += sin(uTime * 2.0 + ip.x * 0.3 + ip.y * 0.1) * 0.06 * position.y;
  transformed.z += cos(uTime * 1.7 + ip.y * 0.3) * 0.03 * position.y;
  vCropCol = c;
`;

/** Crop and ground uniforms per field. */
interface Uniforms {
  [k: string]: THREE.IUniform;
}

export class FieldRender {
  readonly field: Field;
  readonly ground: THREE.Mesh;
  readonly tex: THREE.DataTexture;
  readonly data: Uint8Array;
  crop: THREE.InstancedMesh;
  private aSow: THREE.InstancedBufferAttribute;
  private aFlag: THREE.InstancedBufferAttribute;
  private gU: Uniforms;
  private cU: Uniforms;
  private cropId = '';
  private cropMat: THREE.MeshLambertMaterial;
  /** Crop whose shader extension (CropDef.shader) the crop material is compiled with, or ''. */
  private shaderId = '';

  constructor(scene: THREE.Scene, field: Field) {
    this.field = field;
    const f = field;
    this.data = new Uint8Array(f.n * 4);
    this.tex = new THREE.DataTexture(this.data, f.w, f.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.colorSpace = THREE.NoColorSpace;
    for (let i = 0; i < f.n; i++) this.texel(i);
    this.tex.needsUpdate = true;

    this.gU = {
      uMap: { value: this.tex },
      uSize: { value: new THREE.Vector2(f.w, f.h) },
      uAxis: { value: f.axis === 'x' ? 1 : 0 },
      uReveal: { value: 1.2 },
      uGlow: { value: 0 },
      uGlowOp: { value: 0 },
      uTime: GLOBAL.uTime,
      uRainWet: GLOBAL.uRainWet,
      uCropHidden: { value: 0 },
      uCropCol: { value: col(PAL.wheatRipe) },
      uFloor: { value: col(PAL.wheatRipe) },
      uFloorAmt: { value: 0 },
      uGrass: { value: col(PAL.grass) },
      uMeadow: { value: col(PAL.grassLight) },
      uStub: { value: col(PAL.stubble) },
      uTill: { value: col(PAL.tilled) },
      uWet: { value: col(PAL.wet) },
      uStraw: { value: col(PAL.straw) },
      uWeed: { value: col(0x8a5bb0) },
    };
    const gm = new THREE.MeshLambertMaterial({ color: 0xffffff });
    gm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.gU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + GROUND_VERT_HEAD).replace('#include <uv_vertex>', '#include <uv_vertex>\nvLocal = vec2(position.x, -position.y) + uSize * 0.5;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + GROUND_FRAG_HEAD).replace('#include <color_fragment>', '#include <color_fragment>' + GROUND_FRAG);
    };
    gm.customProgramCacheKey = () => 'fieldGround';
    const geo = new THREE.PlaneGeometry(f.w, f.h, 1, 1);
    this.ground = new THREE.Mesh(geo, gm);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(f.x0 + f.w / 2, 0.03, f.z0 + f.h / 2);
    this.ground.receiveShadow = true;
    this.ground.matrixAutoUpdate = false;
    this.ground.updateMatrix();
    scene.add(this.ground);

    // crops
    this.cU = {
      uNow: { value: 0 },
      uGrow: { value: 45 },
      uHold: { value: 2 },
      uTime: GLOBAL.uTime,
      uH: { value: 0.85 },
      uAccFrom: { value: 2 },
      uAccTo: { value: 3 },
      uYoung: { value: col(PAL.wheatYoung) },
      uRipe: { value: col(PAL.wheatRipe) },
      uOver: { value: col(PAL.wheatOver) },
      uAcc: { value: col(PAL.wheatRipe) },
      uReveal: { value: 1.2 },
      uGlow: { value: 0 },
      uOrigin: { value: new THREE.Vector2(f.x0, f.z0) },
      uFSize: { value: new THREE.Vector2(f.w, f.h) },
    };
    const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.cropMat = cm;
    cm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.cU);
      const ext = this.shaderId ? CROPS[this.shaderId]?.shader : undefined;
      if (ext) Object.assign(sh.uniforms, ext.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + CROP_VERT_HEAD + (ext?.head ?? '')).replace('#include <begin_vertex>', CROP_VERT + (ext?.body ?? ''));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCropCol;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vCropCol;')
        // blades are cards: light both faces like the front, never from below
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    };
    cm.customProgramCacheKey = () => 'crop' + this.shaderId;
    this.crop = new THREE.InstancedMesh(cropGeo('wheat'), cm, f.cells);
    this.aSow = new THREE.InstancedBufferAttribute(new Float32Array(f.cells).fill(NO_PLANT), 1);
    this.aSow.setUsage(THREE.DynamicDrawUsage);
    this.aFlag = new THREE.InstancedBufferAttribute(new Float32Array(f.cells), 1);
    this.aFlag.setUsage(THREE.DynamicDrawUsage);
    const rnd = mulberry32(1000 + f.index);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let k = 0; k < f.cells; k++) {
      const i = f.cellOf[k];
      const cx = i % f.w;
      const cz = (i - cx) / f.w;
      const sc = 0.85 + rnd() * 0.3;
      m.compose(p.set(f.x0 + cx + 0.5 + (rnd() - 0.5) * 0.5, 0.03, f.z0 + cz + 0.5 + (rnd() - 0.5) * 0.5), q.setFromEuler(e.set(0, rnd() * Math.PI * 2, 0)), s.set(sc * 1.9, sc * (0.9 + rnd() * 0.2), sc * 1.9));
      this.crop.setMatrixAt(k, m);
    }
    // instance matrices never change: one bounding sphere lets off-screen fields cull
    this.crop.computeBoundingSphere();
    if (this.crop.boundingSphere) this.crop.boundingSphere.radius += 2;
    this.crop.castShadow = false;
    this.crop.receiveShadow = true;
    scene.add(this.crop);
    this.setCrop(f.crop ?? f.lastCrop);
  }

  private setCrop(id: string): void {
    if (id === this.cropId) return;
    this.cropId = id;
    const c = CROPS[id] ?? CROPS.wheat;
    const sid = c.shader ? c.id : '';
    if (sid !== this.shaderId) {
      this.shaderId = sid;
      this.cropMat.needsUpdate = true;
    }
    const g = cropGeo(c.id).clone();
    g.setAttribute('aSow', this.aSow);
    g.setAttribute('aFlag', this.aFlag);
    const old = this.crop.geometry;
    this.crop.geometry = g;
    if (old !== g) old.dispose();
    (this.cU.uYoung.value as THREE.Color).setHex(c.young);
    (this.cU.uRipe.value as THREE.Color).setHex(c.ripe);
    (this.cU.uOver.value as THREE.Color).setHex(c.over);
    (this.cU.uAcc.value as THREE.Color).setHex(c.accent);
    this.cU.uGrow.value = c.growSecs;
    this.cU.uHold.value = ripeHoldSecs(c) / c.growSecs;
    this.cU.uH.value = c.height;
    this.cU.uAccFrom.value = c.accentFrom;
    this.cU.uAccTo.value = c.accentTo;
    (this.gU.uCropCol.value as THREE.Color).setHex(c.ripe);
  }

  /** Write one cell's ground texel. */
  private texel(i: number): void {
    const f = this.field;
    const o = i * 4;
    if (!f.mask[i]) {
      this.data[o] = this.data[o + 1] = this.data[o + 2] = this.data[o + 3] = 0;
      return;
    }
    const st = f.stage[i];
    const fl = f.flags[i];
    this.data[o] = STAGE_R[st] ?? 0;
    this.data[o + 1] = st === STAGE.SOWN ? 255 : 0;
    this.data[o + 2] = 40 + (fl & FLAG.FERT ? 60 : 0) + (fl & FLAG.WEEDY ? 120 : 0);
    this.data[o + 3] = (fl & FLAG.SWATH ? 128 : 0) + Math.min(127, f.track[i] >> 1);
  }

  /**
   * Upload dirty texels/instances (at most once per frame) and set uniforms.
   * reveal: haze front (<0 fully locked, >1 open); glowOp: 0 none, 1 till, 2 seed, 3 harvest.
   */
  sync(reveal: number, hidden: boolean, glow: number, glowOp: number): void {
    const f = this.field;
    this.setCrop(f.crop ?? f.lastCrop);
    if (f.texMax >= f.texMin) {
      for (let i = f.texMin; i <= f.texMax; i++) this.texel(i);
      this.tex.needsUpdate = true;
      f.texMin = 0;
      f.texMax = -1;
    }
    if (f.instMax >= f.instMin) {
      const sow = this.aSow.array as Float32Array;
      const flag = this.aFlag.array as Float32Array;
      for (let k = f.instMin; k <= f.instMax; k++) {
        const i = f.cellOf[k];
        sow[k] = f.sow[i];
        const fl = f.flags[i];
        flag[k] = (fl & FLAG.BUMPER ? 1 : 0) + (fl & FLAG.EATEN ? 2 : 0) + (fl & FLAG.FLAT ? 4 : 0);
      }
      this.aSow.clearUpdateRanges();
      this.aSow.addUpdateRange(f.instMin, f.instMax - f.instMin + 1);
      this.aSow.needsUpdate = true;
      this.aFlag.clearUpdateRanges();
      this.aFlag.addUpdateRange(f.instMin, f.instMax - f.instMin + 1);
      this.aFlag.needsUpdate = true;
      f.instMin = 0;
      f.instMax = -1;
    }
    this.cU.uNow.value = f.clock;
    // the soil under a standing crop reads as a carpet of the crop colour
    const c = CROPS[this.cropId] ?? CROPS.wheat;
    const ripe = f.ripeCount > 0;
    const gp = ripe ? 1 : f.counts[STAGE.SOWN] > 0 ? Math.min(1, f.progress('grow')) : 0;
    (this.gU.uFloor.value as THREE.Color).setHex(ripe ? c.ripe : c.young).multiplyScalar(ripe ? 0.78 : 0.7);
    this.gU.uFloorAmt.value = 0.15 + 0.6 * gp;
    this.gU.uReveal.value = reveal;
    this.cU.uReveal.value = reveal;
    this.gU.uGlow.value = glow;
    this.gU.uGlowOp.value = glowOp;
    this.cU.uGlow.value = glowOp === 3 ? glow : 0;
    this.gU.uCropHidden.value = hidden ? 1 : 0;
    this.crop.visible = !hidden && f.counts[STAGE.SOWN] > 0;
  }
}

/** Pooled "cut stalks": cells cut this frame shrink away over 0.12 s. */
export class CutStalks {
  readonly mesh: THREE.InstancedMesh;
  private t = new Float32Array(64).fill(-1);
  private x = new Float32Array(64);
  private z = new Float32Array(64);
  private next = 0;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(stalkGeo(), mat, 64);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(64 * 3), 3);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < 64; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    scene.add(this.mesh);
  }

  spawn(x: number, z: number, color: number): void {
    const i = this.next;
    this.next = (this.next + 1) % 64;
    this.t[i] = 0;
    this.x[i] = x;
    this.z[i] = z;
    this.mesh.setColorAt(i, this.c.setHex(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < 64; i++) {
      if (this.t[i] < 0) continue;
      this.t[i] += dt;
      const k = this.t[i] / 0.12;
      any = true;
      if (k >= 1) {
        this.t[i] = -1;
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        continue;
      }
      const s = 1 - k;
      this.m.makeScale(1, s * 1.4, 1).setPosition(this.x[i], 0.03, this.z[i]);
      this.mesh.setMatrixAt(i, this.m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
