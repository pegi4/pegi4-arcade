// People drawn by the dozen: one instanced mesh per look. The limbs are posed in the
// vertex shader, so a crowd costs a draw call per look, not seven per person.
import * as THREE from 'three';
import { JOINT, humanoidParts, type HumanoidStyle } from '../entities/humanoid';
import { PEOPLE_ORDER } from '../systems/pads';
import { MAT, merge } from '../world/meshes';

/** Same movement as Humanoid.animate, as numbers for the shader. */
export class Pose {
  /** 0..1 swing progress, <0 when idle. */
  swing = -1;
  squash = 0;
  leg = 0;
  armX = 0;
  armZ = 0;
  /** Left arm. */
  armL = 0;
  body = 0;
  bob = 0;
  fat = 0;
  /** 0..1: white. */
  flash = 0;
  private phase = Math.random() * 6;

  /** Flat on the back. */
  lie(): void {
    this.leg = 0.35;
    this.armX = -2.4;
    this.armZ = -0.5;
    this.armL = -0.28;
    this.body = -1.35;
    this.bob = 0.14;
    this.fat = 0;
  }

  animate(dt: number, speed01: number, time: number): void {
    const k = Math.min(1, speed01 * 1.4);
    if (speed01 > 0.05) this.phase += dt * (4 + speed01 * 9);
    this.leg = Math.sin(this.phase) * 0.8 * k;
    this.armL = -0.8 * this.leg;
    this.bob = Math.abs(Math.cos(this.phase)) * 0.06 * Math.min(1, speed01 * 1.5) + Math.sin(time * 2.2) * 0.012;
    if (this.swing >= 0) {
      const t = this.swing;
      this.armX = t < 0.35 ? -2.6 * (t / 0.35) : -2.6 + 3.6 * Math.min(1, (t - 0.35) / 0.25);
      this.armZ = -0.15;
      this.body = t < 0.35 ? -0.08 : 0.12 * (1 - (t - 0.35) / 0.65);
    } else {
      this.armX = this.leg * 0.8;
      this.armZ = 0;
      this.body = speed01 * 0.12;
    }
    if (this.squash > 0) this.squash = Math.max(0, this.squash - dt * 6);
    this.fat = this.squash > 0 ? Math.sin(this.squash * Math.PI) * 0.12 : 0;
  }
}

const num = (n: number) => n.toFixed(3);

/** Moves every vertex with the joint it hangs on. */
function posed(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.vertexShader = sh.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute float part;
      attribute vec4 poseA;
      attribute vec4 poseB;
      vec3 turnX(vec3 p, float a) { float c = cos(a); float s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
      vec3 crewPose(vec3 p) {
        if (part > 3.5) {
          float side = part > 4.5 ? 1.0 : -1.0;
          p = turnX(p, -side * poseA.x) + vec3(side * ${num(JOINT.legX)}, ${num(JOINT.legY)}, 0.0);
        } else if (part > 2.5) {
          float c = cos(poseA.z); float s = sin(poseA.z);
          p = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
          p = turnX(p, poseA.y) + vec3(${num(JOINT.armX)}, ${num(JOINT.armY)}, 0.0);
        } else if (part > 1.5) {
          p = turnX(p, poseB.w) + vec3(-${num(JOINT.armX)}, ${num(JOINT.armY)}, 0.0);
        }
        p *= vec3(1.0 + poseB.y, 1.0 - poseB.y, 1.0 + poseB.y);
        p = turnX(p, poseA.w);
        p.y += poseB.x;
        return p;
      }`,
    )
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crewPose(transformed);')
    .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, vec3(1.7), poseB.z);');
}

const PEOPLE_MAT = (() => {
  const m = MAT.std.clone() as THREE.MeshLambertMaterial;
  m.onBeforeCompile = posed;
  m.customProgramCacheKey = () => 'people';
  return m;
})();
/** Shadows move along. */
const PEOPLE_DEPTH = (() => {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = posed;
  m.customProgramCacheKey = () => 'people-depth';
  return m;
})();

/** All parts in one geometry; `part` says which joint a vertex hangs on. */
function peopleGeometry(style: HumanoidStyle): THREE.BufferGeometry {
  const p = humanoidParts(style);
  const tag = (g: THREE.BufferGeometry, part: number) => g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(part), 1));
  const list = [tag(p.torso, 0), tag(p.head.translate(0, JOINT.head, 0), 0), tag(p.armL, 2), tag(p.armR, 3), tag(p.leg.clone(), 4), tag(p.leg, 5)];
  if (p.tool) list.push(tag(p.tool, 3));
  return merge(list);
}

interface UpdateRange {
  start: number;
  count: number;
}

/** Everyone who looks alike. */
export class PeopleBatch {
  private mesh: THREE.InstancedMesh;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  n = 0;
  private rangeM: UpdateRange = { start: 0, count: 0 };
  private rangeA: UpdateRange = { start: 0, count: 0 };
  private rangeB: UpdateRange = { start: 0, count: 0 };
  private rangeC: UpdateRange = { start: 0, count: 0 };

  /** `tinted`: every one has a colour of its own. */
  constructor(scene: THREE.Scene, style: HumanoidStyle, private max: number, tinted = false) {
    const geo = peopleGeometry(style);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    for (const at of [this.a, this.b]) at.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('poseA', this.a);
    geo.setAttribute('poseB', this.b);
    this.mesh = new THREE.InstancedMesh(geo, PEOPLE_MAT, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tinted) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.mesh.customDepthMaterial = PEOPLE_DEPTH;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = PEOPLE_ORDER;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  add(m: THREE.Matrix4, p: Pose, tint?: THREE.Color): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, m);
    this.a.setXYZW(i, p.leg, p.armX, p.armZ, p.body);
    this.b.setXYZW(i, p.bob, p.fat, p.flash, p.armL);
    if (tint && this.mesh.instanceColor) this.mesh.setColorAt(i, tint);
  }

  flush(): void {
    const n = this.n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    this.upload(this.mesh.instanceMatrix, this.rangeM, n * 16);
    this.upload(this.a, this.rangeA, n * 4);
    this.upload(this.b, this.rangeB, n * 4);
    if (this.mesh.instanceColor) this.upload(this.mesh.instanceColor as THREE.InstancedBufferAttribute, this.rangeC, n * 3);
  }

  /** Only what is used goes to the GPU (three forgets the range after every upload: the same object goes in again). */
  private upload(at: THREE.InstancedBufferAttribute, range: UpdateRange, count: number): void {
    range.count = count;
    at.updateRanges.length = 0;
    at.updateRanges.push(range);
    at.needsUpdate = true;
  }
}
