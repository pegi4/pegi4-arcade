// Chibi low-poly character rig shared by the player, customers and goblins
// (helpers are drawn from the same parts, see fx/crew.ts). Each rig is ~7 draw calls; limbs pivot at the joints.
import * as THREE from 'three';
import { MAT, merge, paint } from '../world/meshes';
import { COLORS } from '../config';
import { overLabels } from '../systems/pads';

export interface HumanoidStyle {
  skin: number;
  shirt: number;
  pants: number;
  hat?: number | null;
  hatKind?: 'cap' | 'helmet' | 'hood' | 'crown' | 'straw' | 'tophat' | 'knight' | 'skull' | 'bandana' | 'none';
  ears?: boolean;
  tool?: 'axe' | 'club' | 'pick' | 'rod' | 'hammer' | 'sword' | 'can' | 'none' | 'sack' | 'bow' | 'maul' | 'staff' | 'torch';
  /** What raiders wear: quiver, a shield as tall as themselves, robe and bones, barrel of pitch, rags and ribs. */
  gear?: 'quiver' | 'tower' | 'robe' | 'barrel' | 'rags';
  shield?: boolean;
  backpack?: boolean;
  scale?: number;
  belly?: boolean;
}

function T(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) {
  const m = new THREE.Matrix4();
  const sc = Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s);
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), sc);
  return g.applyMatrix4(m);
}

/** Geometry of every part, each around its own joint. */
export interface HumanoidParts {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  armL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  /** Held in the right hand (around the same joint as the arm). */
  tool: THREE.BufferGeometry | null;
}

/** Where the joints are. */
export const JOINT = { head: 1.25, armX: 0.32, armY: 0.96, legX: 0.13, legY: 0.44 };

export function humanoidParts(style: HumanoidStyle): HumanoidParts {
  // torso (+ optional backpack frame)
  const torso: THREE.BufferGeometry[] = [
    paint(T(new THREE.BoxGeometry(0.5, 0.55, 0.34), 0, 0.72, 0), style.shirt, 0.08, 1),
    paint(T(new THREE.BoxGeometry(0.52, 0.1, 0.36), 0, 0.47, 0), style.pants, 0.05, 2),
  ];
  if (style.belly) torso.push(paint(T(new THREE.SphereGeometry(0.24, 7, 5), 0, 0.66, 0.1, 0, 0, 0, [1, 0.9, 0.8]), style.shirt, 0.06));
  if (style.backpack) {
    torso.push(paint(T(new THREE.BoxGeometry(0.08, 0.8, 0.08), -0.2, 0.85, -0.28), COLORS.woodDark));
    torso.push(paint(T(new THREE.BoxGeometry(0.08, 0.8, 0.08), 0.2, 0.85, -0.28), COLORS.woodDark));
    torso.push(paint(T(new THREE.BoxGeometry(0.62, 0.07, 0.42), 0, 1.02, -0.38), COLORS.wood, 0.05));
    torso.push(paint(T(new THREE.BoxGeometry(0.5, 0.06, 0.06), 0, 0.6, -0.28), COLORS.wood));
    torso.push(paint(T(new THREE.BoxGeometry(0.06, 0.55, 0.06), -0.16, 0.75, 0.18, 0.2, 0, 0), 0x6b4226));
    torso.push(paint(T(new THREE.BoxGeometry(0.06, 0.55, 0.06), 0.16, 0.75, 0.18, 0.2, 0, 0), 0x6b4226));
  }
  switch (style.gear) {
    case 'quiver':
      torso.push(paint(T(new THREE.CylinderGeometry(0.13, 0.11, 0.6, 7), 0.08, 0.86, -0.26, 0, 0, -0.45), 0x7a4b2a, 0.06));
      for (const [x, z] of [[0.17, -0.2], [0.24, -0.28], [0.3, -0.22]] as const) torso.push(paint(T(new THREE.BoxGeometry(0.05, 0.3, 0.05), x, 1.2, z, 0, 0, -0.45), 0xffffff));
      torso.push(paint(T(new THREE.BoxGeometry(0.1, 0.6, 0.38), 0, 0.74, 0, 0, 0, -0.5), 0xe8b877, 0.05));
      break;
    case 'tower':
      // carried in front, as wide as the bearer
      torso.push(paint(T(new THREE.BoxGeometry(0.84, 0.98, 0.1), -0.06, 0.64, 0.42, -0.08), 0x8b95a1, 0.08));
      torso.push(paint(T(new THREE.BoxGeometry(0.94, 0.1, 0.14), -0.06, 1.14, 0.4, -0.08), 0x4a5260));
      torso.push(paint(T(new THREE.BoxGeometry(0.94, 0.1, 0.14), -0.06, 0.16, 0.46, -0.08), 0x4a5260));
      torso.push(paint(T(new THREE.BoxGeometry(0.12, 0.98, 0.13), -0.06, 0.64, 0.43, -0.08), 0xc0392b, 0.05));
      torso.push(paint(T(new THREE.BoxGeometry(0.84, 0.14, 0.13), -0.06, 0.7, 0.43, -0.08), 0xc0392b, 0.05));
      torso.push(paint(T(new THREE.ConeGeometry(0.11, 0.22, 5), -0.06, 0.66, 0.56, Math.PI / 2), 0xe8eef4));
      for (const x of [-0.34, 0.34]) torso.push(paint(T(new THREE.ConeGeometry(0.14, 0.26, 5), x, 1.06, -0.02, 0, 0, x < 0 ? 0.5 : -0.5), 0xb3bcc6));
      break;
    case 'robe':
      torso.push(paint(T(new THREE.CylinderGeometry(0.27, 0.46, 0.62, 8), 0, 0.36, 0), style.shirt, 0.1, 5));
      torso.push(paint(T(new THREE.CylinderGeometry(0.46, 0.47, 0.06, 8), 0, 0.08, 0), 0xffc93c, 0.05));
      for (let i = 0; i < 5; i++) torso.push(paint(T(new THREE.SphereGeometry(0.06, 5, 4), Math.sin((i - 2) * 0.45) * 0.28, 0.9 - Math.abs(i - 2) * -0.03, Math.cos((i - 2) * 0.45) * 0.24), 0xf3ead2));
      break;
    case 'barrel':
      torso.push(paint(T(new THREE.CylinderGeometry(0.27, 0.27, 0.56, 9), 0, 0.82, -0.38), 0x7a4b2a, 0.1));
      for (const y of [0.64, 1.0]) torso.push(paint(T(new THREE.CylinderGeometry(0.285, 0.285, 0.06, 9), 0, y, -0.38), 0x2b2b2b));
      torso.push(paint(T(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 8), 0, 1.11, -0.38), 0xff6a00));
      break;
    case 'rags':
      for (const y of [0.62, 0.74, 0.86]) torso.push(paint(T(new THREE.BoxGeometry(0.34, 0.045, 0.04), 0, y, 0.175), 0xe8e6d0));
      torso.push(paint(T(new THREE.BoxGeometry(0.06, 0.34, 0.04), 0, 0.74, 0.18), 0xe8e6d0));
      for (const x of [-0.18, 0, 0.18]) torso.push(paint(T(new THREE.ConeGeometry(0.1, 0.2, 3), x, 0.36, 0.1, Math.PI), style.shirt, 0.1));
      break;
  }
  if (style.tool === 'sack') torso.push(paint(T(new THREE.SphereGeometry(0.22, 6, 5), 0, 0.78, -0.3), 0xd8c08f, 0.1));

  // head
  const headParts: THREE.BufferGeometry[] = [paint(new THREE.IcosahedronGeometry(0.27, 1), style.skin, 0.04, 3)];
  headParts.push(paint(T(new THREE.SphereGeometry(0.045, 5, 4), -0.1, 0.03, 0.24), 0x2b2b2b));
  headParts.push(paint(T(new THREE.SphereGeometry(0.045, 5, 4), 0.1, 0.03, 0.24), 0x2b2b2b));
  if (style.ears) {
    headParts.push(paint(T(new THREE.ConeGeometry(0.09, 0.32, 4), -0.32, 0.05, 0, 0, 0, Math.PI / 2.4), style.skin, 0.05));
    headParts.push(paint(T(new THREE.ConeGeometry(0.09, 0.32, 4), 0.32, 0.05, 0, 0, 0, -Math.PI / 2.4), style.skin, 0.05));
    headParts.push(paint(T(new THREE.ConeGeometry(0.05, 0.1, 4), 0, -0.02, 0.3, Math.PI / 2, 0, 0), style.skin));
  } else {
    headParts.push(paint(T(new THREE.SphereGeometry(0.05, 5, 4), 0, -0.04, 0.27), 0xffb08a));
  }
  const hk = style.hatKind ?? 'none';
  if (hk === 'cap' && style.hat != null) {
    headParts.push(paint(T(new THREE.SphereGeometry(0.29, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.06, 0), style.hat, 0.05));
    headParts.push(paint(T(new THREE.BoxGeometry(0.36, 0.04, 0.22), 0, 0.08, 0.25), style.hat, 0.05));
  } else if (hk === 'helmet' && style.hat != null) {
    headParts.push(paint(T(new THREE.SphereGeometry(0.3, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.05, 0), style.hat, 0.05));
    headParts.push(paint(T(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 10), 0, 0.06, 0), style.hat, 0.05));
  } else if (hk === 'hood' && style.hat != null) {
    headParts.push(paint(T(new THREE.ConeGeometry(0.3, 0.5, 6), 0, 0.28, -0.04, -0.25, 0, 0), style.hat, 0.08));
  } else if (hk === 'straw' && style.hat != null) {
    headParts.push(paint(T(new THREE.CylinderGeometry(0.2, 0.52, 0.12, 12), 0, 0.15, 0), style.hat, 0.07));
    headParts.push(paint(T(new THREE.ConeGeometry(0.27, 0.24, 10), 0, 0.32, 0), style.hat, 0.07));
    headParts.push(paint(T(new THREE.CylinderGeometry(0.245, 0.27, 0.06, 10), 0, 0.22, 0), 0xe8483a));
  } else if (hk === 'tophat' && style.hat != null) {
    headParts.push(paint(T(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 10), 0, 0.17, 0), style.hat, 0.05));
    headParts.push(paint(T(new THREE.CylinderGeometry(0.23, 0.21, 0.36, 10), 0, 0.36, 0), style.hat, 0.05));
    headParts.push(paint(T(new THREE.CylinderGeometry(0.235, 0.235, 0.08, 10), 0, 0.23, 0), 0xffc93c));
  } else if (hk === 'knight' && style.hat != null) {
    headParts.push(paint(T(new THREE.SphereGeometry(0.31, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.03, -0.01), style.hat, 0.06));
    headParts.push(paint(T(new THREE.BoxGeometry(0.06, 0.26, 0.05), 0, 0.02, 0.3), style.hat, 0.06));
    headParts.push(paint(T(new THREE.BoxGeometry(0.07, 0.22, 0.4), 0, 0.38, -0.06, 0.2, 0, 0), 0xe8483a, 0.08));
  } else if (hk === 'skull' && style.hat != null) {
    // a horned skull pulled over the face
    headParts.push(paint(T(new THREE.IcosahedronGeometry(0.3, 1), 0, 0.1, -0.01, 0, 0, 0, [1, 0.85, 1]), style.hat, 0.06));
    headParts.push(paint(T(new THREE.BoxGeometry(0.24, 0.16, 0.16), 0, -0.1, 0.24), style.hat, 0.05));
    for (const x of [-1, 1]) {
      headParts.push(paint(T(new THREE.SphereGeometry(0.075, 6, 5), x * 0.11, 0.06, 0.25), 0x1a2a12));
      headParts.push(paint(T(new THREE.ConeGeometry(0.09, 0.34, 5), x * 0.32, 0.26, 0, 0, 0, -x * 0.9), 0xd8c8a0, 0.06));
      headParts.push(paint(T(new THREE.ConeGeometry(0.06, 0.3, 5), x * 0.45, 0.5, 0, 0, 0, x * 0.1), 0xd8c8a0, 0.06));
    }
  } else if (hk === 'bandana' && style.hat != null) {
    headParts.push(paint(T(new THREE.SphereGeometry(0.29, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.42), 0, 0.03, 0), style.hat, 0.05));
    headParts.push(paint(T(new THREE.BoxGeometry(0.4, 0.14, 0.12), 0, -0.1, 0.22), style.hat, 0.05));
    headParts.push(paint(T(new THREE.ConeGeometry(0.1, 0.34, 4), 0.06, 0.02, -0.38, -1.9), style.hat, 0.05));
  } else if (hk === 'crown' && style.hat != null) {
    headParts.push(paint(T(new THREE.CylinderGeometry(0.24, 0.26, 0.12, 8), 0, 0.27, 0), style.hat, 0.05));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      headParts.push(paint(T(new THREE.ConeGeometry(0.06, 0.18, 4), Math.cos(a) * 0.2, 0.41, Math.sin(a) * 0.2), style.hat, 0.05));
    }
    headParts.push(paint(T(new THREE.OctahedronGeometry(0.06, 0), 0, 0.29, 0.25), 0xe8483a));
  }
  // limbs
  const arm = () => [paint(T(new THREE.BoxGeometry(0.14, 0.42, 0.14), 0, -0.2, 0), style.shirt, 0.06), paint(T(new THREE.SphereGeometry(0.085, 5, 4), 0, -0.44, 0), style.skin)];
  const armL = arm();
  if (style.shield) {
    armL.push(paint(T(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 8), -0.1, -0.36, 0.1, 0, 0, Math.PI / 2), 0xb3bcc6, 0.05));
    armL.push(paint(T(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8), -0.11, -0.36, 0.1, 0, 0, Math.PI / 2), style.shirt, 0.05));
    armL.push(paint(T(new THREE.SphereGeometry(0.06, 5, 4), -0.16, -0.36, 0.1), 0xffc93c));
  }
  const leg = merge([paint(T(new THREE.BoxGeometry(0.17, 0.42, 0.18), 0, -0.21, 0), style.pants, 0.06), paint(T(new THREE.BoxGeometry(0.19, 0.08, 0.26), 0, -0.42, 0.04), 0x5a3a22)]);

  let tool: THREE.BufferGeometry | null = null;
  if (style.tool && style.tool !== 'none' && style.tool !== 'sack') {
    const parts =
      style.tool === 'pick'
        ? [
            paint(T(new THREE.BoxGeometry(0.06, 0.7, 0.06), 0, -0.1, 0), COLORS.woodDark),
            paint(T(new THREE.BoxGeometry(0.06, 0.08, 0.5), 0, 0.22, 0.04, 0.25, 0, 0), 0xb3bcc6, 0.05),
          ]
        : style.tool === 'rod'
        ? [
            // thin pole, reel, and a line with a red float hanging from the tip
            paint(T(new THREE.CylinderGeometry(0.018, 0.04, 1.7, 5), 0, 0.5, 0), 0x8a5a2e, 0.05),
            paint(T(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 8), 0, -0.02, 0.07, 0, 0, Math.PI / 2), 0xdfe6ee),
            paint(T(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 3), 0, 1.33, 0.3, Math.PI / 2, 0, 0), 0xffffff),
            paint(T(new THREE.SphereGeometry(0.07, 6, 5), 0, 1.33, 0.62), 0xff4a3c),
          ]
        : style.tool === 'hammer'
        ? [
            paint(T(new THREE.BoxGeometry(0.06, 0.62, 0.06), 0, -0.08, 0), COLORS.woodDark),
            paint(T(new THREE.BoxGeometry(0.16, 0.16, 0.34), 0, 0.22, 0.02), 0x8b95a1, 0.06),
          ]
        : style.tool === 'sword'
        ? [
            paint(T(new THREE.BoxGeometry(0.06, 0.2, 0.06), 0, -0.1, 0), 0x6b4226),
            paint(T(new THREE.BoxGeometry(0.08, 0.06, 0.28), 0, 0.02, 0), 0xffc93c),
            paint(T(new THREE.BoxGeometry(0.04, 0.62, 0.12), 0, 0.34, 0), 0xe8eef4, 0.05),
            paint(T(new THREE.ConeGeometry(0.06, 0.14, 4), 0, 0.72, 0, 0, Math.PI / 4, 0), 0xffffff),
          ]
        : style.tool === 'bow'
        ? [
            // held upright: its back points forward
            paint(T(new THREE.TorusGeometry(0.5, 0.045, 4, 9, Math.PI), 0, -0.12, 0, 0, Math.PI / 2, 0), 0x6b4226, 0.05),
            paint(T(new THREE.BoxGeometry(0.025, 0.025, 1), 0, -0.12, 0), 0xffffff),
            paint(T(new THREE.BoxGeometry(0.04, 0.6, 0.04), 0, 0.1, 0), 0xe8b877),
            paint(T(new THREE.ConeGeometry(0.08, 0.18, 4), 0, 0.46, 0), 0xe8eef4),
          ]
        : style.tool === 'maul'
        ? [
            paint(T(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), 0, 0.1, 0), COLORS.woodDark, 0.06),
            paint(T(new THREE.BoxGeometry(0.4, 0.34, 0.56), 0, 0.6, 0), 0x5a626e, 0.1),
            ...[-0.3, 0.3].map((z) => paint(T(new THREE.BoxGeometry(0.44, 0.38, 0.06), 0, 0.6, z), 0x2f353d)),
          ]
        : style.tool === 'staff'
        ? [
            // upright
            paint(T(new THREE.CylinderGeometry(0.045, 0.055, 1.7, 5), 0, -0.02, -0.3, Math.PI / 2), 0x4a3320, 0.08),
            ...[-1, 1].map((x) => paint(T(new THREE.ConeGeometry(0.05, 0.34, 4), x * 0.15, -0.02, -1.18, -Math.PI / 2, 0, x * -0.3), 0xd8c8a0)),
            paint(T(new THREE.IcosahedronGeometry(0.17, 0), 0, -0.02, -1.26), 0x7dff6a),
          ]
        : style.tool === 'torch'
        ? [
            // upright
            paint(T(new THREE.CylinderGeometry(0.06, 0.04, 0.8, 5), 0, 0, -0.22, -Math.PI / 2), COLORS.woodDark, 0.06),
            paint(T(new THREE.CylinderGeometry(0.11, 0.08, 0.18, 6), 0, 0, -0.64, -Math.PI / 2), 0x2b2b2b),
            paint(T(new THREE.ConeGeometry(0.14, 0.42, 6), 0, 0, -0.9, -Math.PI / 2), 0xff8a1f, 0.1),
          ]
        : style.tool === 'can'
        ? [
            paint(T(new THREE.CylinderGeometry(0.15, 0.17, 0.28, 8), 0, -0.04, 0.06, -Math.PI / 2, 0, 0), 0x3fb0c8, 0.06),
            paint(T(new THREE.CylinderGeometry(0.03, 0.05, 0.36, 5), 0, 0.2, -0.02, 0.5, 0, 0), 0x2f93aa),
            paint(T(new THREE.CylinderGeometry(0.09, 0.05, 0.06, 7), 0, 0.37, 0.07, 0.5, 0, 0), 0xdfe6ee),
          ]
        : style.tool === 'axe'
        ? [
            paint(T(new THREE.BoxGeometry(0.06, 0.7, 0.06), 0, -0.1, 0), COLORS.woodDark),
            paint(T(new THREE.BoxGeometry(0.06, 0.2, 0.26), 0, 0.2, 0.13), 0xdfe6ee, 0.05),
            paint(T(new THREE.BoxGeometry(0.07, 0.22, 0.05), 0, 0.2, 0.27), 0xffffff),
          ]
        : [paint(T(new THREE.CylinderGeometry(0.1, 0.05, 0.75, 6), 0, 0.05, 0), 0x8a5a2e, 0.1), paint(T(new THREE.DodecahedronGeometry(0.13, 0), 0, 0.38, 0), 0x6b4226)];
    tool = merge(parts).rotateX(Math.PI / 2).translate(0, -0.42, 0.08);
  }
  return { torso: merge(torso), head: merge(headParts), armL: merge(armL), armR: merge(arm()), leg, tool };
}

/** Rigs that look alike share their geometry. */
const SHARED = new Map<string, HumanoidParts>();
function sharedParts(style: HumanoidStyle): HumanoidParts {
  const key = JSON.stringify(style);
  let p = SHARED.get(key);
  if (!p) SHARED.set(key, (p = humanoidParts(style)));
  return p;
}

export class Humanoid {
  root = new THREE.Group();
  body = new THREE.Group();
  armL = new THREE.Group();
  armR = new THREE.Group();
  legL = new THREE.Group();
  legR = new THREE.Group();
  head: THREE.Mesh;
  tool: THREE.Object3D | null = null;
  material: THREE.MeshLambertMaterial;
  private flashT = 0;
  walkPhase = 0;
  /** 0..1 swing progress, <0 when idle. */
  swing = -1;
  squash = 0;

  constructor(style: HumanoidStyle) {
    const mat = MAT.std.clone();
    mat.emissive = new THREE.Color(0x000000);
    this.material = mat;
    const s = style.scale ?? 1;
    this.root.scale.setScalar(s);
    this.root.add(this.body);

    const parts = sharedParts(style);
    const torsoMesh = new THREE.Mesh(parts.torso, mat);
    torsoMesh.castShadow = true;
    this.body.add(torsoMesh);
    this.head = new THREE.Mesh(parts.head, mat);
    this.head.position.set(0, JOINT.head, 0);
    this.head.castShadow = true;
    this.body.add(this.head);
    const limb = (g: THREE.Group, x: number, y: number, geo: THREE.BufferGeometry) => {
      g.position.set(x, y, 0);
      g.add(new THREE.Mesh(geo, mat));
      this.body.add(g);
    };
    limb(this.armL, -JOINT.armX, JOINT.armY, parts.armL);
    limb(this.armR, JOINT.armX, JOINT.armY, parts.armR);
    limb(this.legL, -JOINT.legX, JOINT.legY, parts.leg);
    limb(this.legR, JOINT.legX, JOINT.legY, parts.leg);
    if (parts.tool) {
      this.tool = new THREE.Mesh(parts.tool, mat);
      this.armR.add(this.tool);
    }
    overLabels(this.root);
  }

  flash(): void {
    this.flashT = 1;
  }

  /** Animate limbs. speed01: 0 idle .. 1 full run. */
  animate(dt: number, speed01: number, time: number): void {
    this.walkPhase += dt * (4 + speed01 * 9) * (speed01 > 0.05 ? 1 : 0);
    const sw = Math.sin(this.walkPhase) * 0.8 * Math.min(1, speed01 * 1.4);
    this.legL.rotation.x = sw;
    this.legR.rotation.x = -sw;
    this.armL.rotation.x = -sw * 0.8;
    const bob = Math.abs(Math.cos(this.walkPhase)) * 0.06 * Math.min(1, speed01 * 1.5);
    const breathe = Math.sin(time * 2.2) * 0.012;
    this.body.position.y = bob + breathe;

    if (this.swing >= 0) {
      // wind-up then strike
      const t = this.swing;
      const ang = t < 0.35 ? -2.6 * (t / 0.35) : -2.6 + 3.6 * Math.min(1, (t - 0.35) / 0.25);
      this.armR.rotation.x = ang;
      this.armR.rotation.z = -0.15;
      this.body.rotation.x = t < 0.35 ? -0.08 : 0.12 * (1 - (t - 0.35) / 0.65);
    } else {
      this.armR.rotation.x = sw * 0.8;
      this.armR.rotation.z = 0;
      this.body.rotation.x = speed01 * 0.12;
    }
    // squash & stretch on item catch
    if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 6);
      const q = Math.sin(this.squash * Math.PI) * 0.12;
      this.body.scale.set(1 + q, 1 - q, 1 + q);
    } else this.body.scale.set(1, 1, 1);

    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt * 7);
      this.material.emissive.setRGB(this.flashT, this.flashT * 0.95, this.flashT * 0.9);
    } else if (this.material.emissive.r !== 0) this.material.emissive.setRGB(0, 0, 0);
  }

  dispose(): void {
    this.material.dispose();
  }
}

export function buildTractor(): THREE.Group {
  const g = new THREE.Group();
  const p: THREE.BufferGeometry[] = [
    paint(T(new THREE.BoxGeometry(1.0, 0.45, 1.5), 0, 0.55, 0.15), 0xe84a3c, 0.06, 1),
    paint(T(new THREE.BoxGeometry(0.8, 0.35, 0.6), 0, 0.88, 0.55), 0xe84a3c, 0.06, 2),
    paint(T(new THREE.BoxGeometry(0.5, 0.08, 0.5), 0, 0.82, -0.2), 0x333333),
    paint(T(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 6), 0.25, 1.2, 0.7), 0x444444),
    paint(T(new THREE.BoxGeometry(0.7, 0.06, 0.05), 0, 0.98, 0.86), 0xbfeaff),
  ];
  for (const [x, z, r] of [[-0.55, -0.35, 0.42], [0.55, -0.35, 0.42], [-0.5, 0.7, 0.26], [0.5, 0.7, 0.26]]) {
    p.push(paint(T(new THREE.CylinderGeometry(r, r, 0.25, 10), x, r, z, 0, 0, Math.PI / 2), 0x2b2b2b, 0.05));
    p.push(paint(T(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.27, 8), x, r, z, 0, 0, Math.PI / 2), 0xffc93c, 0.05));
  }
  const m = new THREE.Mesh(merge(p), MAT.std);
  m.castShadow = true;
  g.add(m);
  return g;
}
