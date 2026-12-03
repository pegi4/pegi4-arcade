// Procedural low-poly geometry. Everything is merged into vertex-coloured
// BufferGeometries so each prop is one draw call and items/trees can be
// rendered through InstancedMesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from '../config';
import { mulberry32 } from '../util';
import { RING, gildedMaterial, ringAngle } from '../fx/offering';
import { OFFER } from '../trials';

// ---- helpers ----------------------------------------------------------------

const _c = new THREE.Color();

export function paint(geo: THREE.BufferGeometry, color: number | THREE.Color, jitter = 0, seed = 1): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  if (g.getAttribute('uv1')) g.deleteAttribute('uv1');
  g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  const base = color instanceof THREE.Color ? color : new THREE.Color(color);
  const rnd = mulberry32(seed);
  // jitter per triangle for a faceted hand-painted look
  for (let i = 0; i < n; i += 3) {
    const j = jitter ? 1 + (rnd() - 0.5) * jitter : 1;
    _c.copy(base).multiplyScalar(j);
    for (let k = 0; k < 3 && i + k < n; k++) {
      cols[(i + k) * 3] = _c.r;
      cols[(i + k) * 3 + 1] = _c.g;
      cols[(i + k) * 3 + 2] = _c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (g !== geo) geo.dispose();
  return g;
}

export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!m) throw new Error('merge failed');
  m.computeBoundingSphere();
  m.computeBoundingBox();
  return m;
}

function T(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const sc = Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s);
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), sc);
  g.applyMatrix4(m);
  return g;
}

function jitterVerts(g: THREE.BufferGeometry, amt: number, seed: number): THREE.BufferGeometry {
  // jitter shared vertices consistently (keyed by position) so faces stay closed
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const rnd = mulberry32(seed);
  const map = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let d = map.get(key);
    if (!d) {
      d = [(rnd() - 0.5) * amt, (rnd() - 0.5) * amt, (rnd() - 0.5) * amt];
      map.set(key, d);
    }
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  pos.needsUpdate = true;
  return g;
}

// ---- materials ----------------------------------------------------------------

export const windUniform = { value: 0 };
/** Player + camera positions so canopies between them dissolve (no hidden player). */
export const occludeUniforms = {
  uPlayer: { value: new THREE.Vector3() },
  uCam: { value: new THREE.Vector3() },
  /** Pads near the player (x, z, radius, strength): whatever stands in front of them dissolves too. */
  uPads: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
};

/**
 * Makes a lit material dissolve where it stands between the camera and the player or a
 * pad (and adds the varying vOccWp: world position). Screen-door, so it stays cheap and
 * sort-free.
 */
export function addOcclusion(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.uniforms.uPlayer = occludeUniforms.uPlayer;
  sh.uniforms.uCam = occludeUniforms.uCam;
  sh.uniforms.uPads = occludeUniforms.uPads;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vOccWp;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_INSTANCING\nvOccWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvOccWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uPlayer;\nuniform vec3 uCam;\nuniform vec4 uPads[4];\nvarying vec3 vOccWp;')
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      {
        float gone = 0.0;
        vec3 seg = uCam - uPlayer;
        float segL = length(seg);
        vec3 dir = seg / segL;
        float t = dot(vOccWp - uPlayer, dir);
        if (t > 0.6 && t < segL) {
          float d = length(vOccWp - (uPlayer + dir * t));
          float r = 1.5 + t * 0.06;
          if (d < r) gone = smoothstep(r, r * 0.55, d) * 0.8;
        }
        if (vOccWp.y > 0.45) {
          // every line of sight to a pad is close to parallel to this one
          for (int i = 0; i < 4; i++) {
            vec4 pad = uPads[i];
            if (pad.w <= 0.0) continue;
            vec3 to = vOccWp - vec3(pad.x, 0.0, pad.y);
            vec3 sight = normalize(uCam - vec3(pad.x, 0.0, pad.y));
            float along = dot(to, sight);
            if (along < 0.5) continue;
            float off = length(to - sight * along);
            gone = max(gone, smoothstep(pad.z, pad.z * 0.8, off) * pad.w);
          }
        }
        if (gone > 0.0) {
          vec2 g = floor(gl_FragCoord.xy);
          float dither = fract(dot(g, vec2(0.5, 0.25)) + fract(g.y * 0.5) * 0.5);
          if (dither < gone) discard;
        }
      }`,
    );
}

function makeLambert(opts: THREE.MeshLambertMaterialParameters = {}) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts });
}

export const MAT = {
  std: makeLambert(),
  canopy: (() => {
    const m = makeLambert();
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = windUniform;
      addOcclusion(sh);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWind;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec2 wp = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          #else
            vec2 wp = vec2(0.0);
          #endif
          float sway = max(0.0, position.y - 0.9);
          float ph = uWind * 1.7 + wp.x * 0.37 + wp.y * 0.23;
          transformed.x += sin(ph) * 0.045 * sway;
          transformed.z += cos(ph * 0.8 + 1.3) * 0.035 * sway;`,
        );
    };
    m.customProgramCacheKey = () => 'canopy-sway';
    return m;
  })(),
  /** Buildings, walls, towers: like std, but they dissolve in front of the player and pads. */
  fade: (() => {
    const m = makeLambert();
    m.onBeforeCompile = addOcclusion;
    m.customProgramCacheKey = () => 'fade';
    return m;
  })(),
  basic: new THREE.MeshBasicMaterial({ vertexColors: true }),
};

// ---- trees & rocks ------------------------------------------------------------

export type TreeKind = 'round' | 'roundBig' | 'pine' | 'pineBig';

export function treeGeometry(kind: TreeKind, seed = 3, lowPoly = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const big = kind === 'roundBig' || kind === 'pineBig';
  const s = big ? 1.3 : 1;
  const trunkH = (kind.startsWith('pine') ? 0.9 : 1.0) * s;
  parts.push(paint(T(new THREE.CylinderGeometry(0.16 * s, 0.24 * s, trunkH, 6), 0, trunkH / 2, 0), COLORS.bark, 0.15, seed));
  if (kind.startsWith('pine')) {
    const tiers = 3;
    for (let i = 0; i < tiers; i++) {
      const r = (1.0 - i * 0.24) * s;
      const h = 1.05 * s;
      const y = trunkH + i * 0.62 * s + h / 2 - 0.2;
      const cone = new THREE.ConeGeometry(r, h, lowPoly ? 6 : 7, 1);
      jitterVerts(cone, 0.08, seed + i);
      const col = new THREE.Color(COLORS.pine).offsetHSL(0, 0, i * 0.035);
      parts.push(paint(T(cone, 0, y, 0, 0, i * 0.5, 0), col, 0.12, seed + i * 7));
    }
  } else {
    const rnd = mulberry32(seed);
    const blobs = big ? 4 : 3;
    for (let i = 0; i < blobs; i++) {
      const r = (i === 0 ? 0.95 : 0.62 + rnd() * 0.2) * s;
      const ico = new THREE.IcosahedronGeometry(r, lowPoly ? 0 : 1);
      jitterVerts(ico, 0.14 * s, seed * 13 + i);
      const a = (i / blobs) * Math.PI * 2 + rnd();
      const off = i === 0 ? 0 : 0.55 * s;
      const col = new THREE.Color(i % 2 ? COLORS.leafLight : COLORS.leaf).offsetHSL((rnd() - 0.5) * 0.02, 0, 0);
      parts.push(
        paint(T(ico, Math.cos(a) * off, trunkH + 0.55 * s + (i === 0 ? 0.25 * s : rnd() * 0.35 * s), Math.sin(a) * off), col, 0.14, seed + i * 11),
      );
    }
  }
  return merge(parts);
}

export function stumpGeometry(): THREE.BufferGeometry {
  return merge([
    paint(T(new THREE.CylinderGeometry(0.22, 0.27, 0.26, 7), 0, 0.13, 0), COLORS.bark, 0.1),
    paint(T(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 7), 0, 0.27, 0), 0xe7c28a, 0.05),
  ]);
}

/** Glowing crystal cluster for the Crystal Caverns. */
export function crystalGeometry(seed = 7): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(T(new THREE.DodecahedronGeometry(0.55, 0), 0, 0.18, 0, 0, 0, 0, [1.3, 0.5, 1.2]), 0x5b5470, 0.12, seed));
  const cols = [0xb388ff, 0x8f5bff, 0xd7c2ff, 0x7c4dff];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rnd() * 0.5;
    const r = i === 0 ? 0 : 0.28 + rnd() * 0.18;
    const h = i === 0 ? 1.5 : 0.7 + rnd() * 0.6;
    const g = new THREE.CylinderGeometry(0, 0.16 + rnd() * 0.06, h, 6);
    const tilt = i === 0 ? 0 : 0.35 + rnd() * 0.25;
    parts.push(paint(T(g, Math.cos(a) * r, 0.25 + h / 2 - 0.1, Math.sin(a) * r, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt), cols[i % cols.length], 0.06, seed + i));
  }
  return merge(parts);
}

/** Open oyster on a little sand mound with a glowing pearl (Coral Lagoon). */
export function clamGeometry(seed = 19): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(T(new THREE.SphereGeometry(0.62, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0, 0, 0, 0, [1.1, 0.35, 1]), 0xf2dca6, 0.06, seed));
  parts.push(paint(T(new THREE.SphereGeometry(0.42, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.16, 0, Math.PI, 0, 0, [1, 0.4, 0.9]), 0x8a7a9a, 0.1, seed + 1));
  parts.push(paint(T(new THREE.SphereGeometry(0.42, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.2, -0.12, -0.9, 0, 0, [1, 0.4, 0.9]), 0xb8a8c8, 0.1, seed + 2));
  parts.push(paint(T(new THREE.SphereGeometry(0.36, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.17, 0, 0, 0, 0, [1, 0.2, 0.85]), 0xffe1ec, 0.05, seed + 3));
  parts.push(paint(T(new THREE.SphereGeometry(0.13, 10, 8), 0, 0.26, 0.04), 0xfffaf4, 0.02, seed + 4));
  return merge(parts);
}

/** Fishing spot: ripple rings on the water with a fish leaping out. */
export function fishspotGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [r, y] of [[0.55, 0.03], [0.32, 0.05]] as const) parts.push(paint(T(new THREE.TorusGeometry(r, 0.035, 4, 18), 0, y, 0, Math.PI / 2, 0, 0), 0xe6fbff, 0.02));
  parts.push(paint(T(new THREE.SphereGeometry(0.16, 8, 6), 0, 0.55, 0, 0, 0, 0.9, [1.6, 0.8, 0.7]), 0xff8a3c, 0.05, 3));
  parts.push(paint(T(new THREE.ConeGeometry(0.12, 0.22, 4), -0.22, 0.4, 0, 0, 0, -0.5), 0xff6a1a, 0.04, 4));
  parts.push(paint(T(new THREE.SphereGeometry(0.06, 6, 4), 0.12, 0.82, 0), 0xbfefff, 0.02));
  parts.push(paint(T(new THREE.SphereGeometry(0.04, 6, 4), 0.2, 0.95, 0.05), 0xbfefff, 0.02));
  return merge(parts);
}

/** Grey boulder laced with gold veins (Frostpeak). */
export function oreGeometry(seed = 13): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.DodecahedronGeometry(0.78, 0);
  jitterVerts(main, 0.22, seed);
  parts.push(paint(T(main, 0, 0.46, 0, 0, 0, 0, [1.15, 0.85, 1.05]), 0x8d95a3, 0.15, seed));
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2;
    const y = 0.25 + rnd() * 0.6;
    const r = 0.62 + rnd() * 0.12;
    parts.push(paint(T(new THREE.OctahedronGeometry(0.12 + rnd() * 0.08, 0), Math.cos(a) * r, y, Math.sin(a) * r, rnd(), rnd(), rnd()), i % 2 ? 0xffd23f : 0xffb000, 0.06, seed + i));
  }
  parts.push(paint(T(new THREE.BoxGeometry(0.5, 0.18, 0.4), 0, 1.0, 0, 0.2, 0.4, 0), 0xfff1f6, 0.05, seed + 20));
  return merge(parts);
}

/** Jagged black obsidian spires with molten cracks (Ember Wastes). */
export function obsidianGeometry(seed = 17): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(T(new THREE.DodecahedronGeometry(0.6, 0), 0, 0.2, 0, 0, 0, 0, [1.3, 0.5, 1.2]), 0x3a2f36, 0.1, seed));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rnd() * 0.4;
    const r = i === 0 ? 0 : 0.32 + rnd() * 0.15;
    const h = i === 0 ? 1.7 : 0.8 + rnd() * 0.6;
    const tilt = i === 0 ? 0 : 0.3 + rnd() * 0.2;
    parts.push(paint(T(new THREE.ConeGeometry(0.22, h, 5), Math.cos(a) * r, 0.2 + h / 2, Math.sin(a) * r, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt), i % 2 ? 0x1c1620 : 0x2a2230, 0.08, seed + i));
  }
  for (let i = 0; i < 4; i++) {
    const a = rnd() * Math.PI * 2;
    parts.push(paint(T(new THREE.BoxGeometry(0.06, 0.5, 0.06), Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3, rnd() * 0.5, a, 0), 0xff5a1f, 0.05, seed + 10 + i));
  }
  return merge(parts);
}

export function rockGeometry(seed = 5): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(seed);
  const main = new THREE.DodecahedronGeometry(0.75, 0);
  jitterVerts(main, 0.25, seed);
  parts.push(paint(T(main, 0, 0.45, 0, 0, 0, 0, [1.1, 0.8, 1]), COLORS.stone, 0.18, seed));
  for (let i = 0; i < 2; i++) {
    const g = new THREE.DodecahedronGeometry(0.38 + rnd() * 0.12, 0);
    jitterVerts(g, 0.14, seed + 9 + i);
    const a = rnd() * Math.PI * 2;
    parts.push(paint(T(g, Math.cos(a) * 0.65, 0.22, Math.sin(a) * 0.65), i ? COLORS.stoneDark : COLORS.stone, 0.18, seed + i));
  }
  // little mineral glint
  parts.push(paint(T(new THREE.OctahedronGeometry(0.14, 0), 0.2, 0.95, 0.2), 0x9fe8ff, 0.1));
  return merge(parts);
}

// ---- carried items --------------------------------------------------------------

export function itemGeometry(type: string): THREE.BufferGeometry {
  switch (type) {
    case 'log':
      return merge([
        paint(T(new THREE.CylinderGeometry(0.12, 0.12, 0.78, 7), 0, 0, 0, 0, 0, Math.PI / 2), COLORS.bark, 0.18, 2),
        paint(T(new THREE.CylinderGeometry(0.1, 0.1, 0.8, 7), 0, 0, 0, 0, 0, Math.PI / 2), 0xf0c98e, 0.05, 3),
      ]);
    case 'plank':
      return merge([
        paint(new THREE.BoxGeometry(0.86, 0.09, 0.32), COLORS.plank, 0.08, 4),
        paint(T(new THREE.BoxGeometry(0.87, 0.02, 0.05), 0, 0.04, 0.06), 0xd09a5a, 0.05, 5),
      ]);
    case 'stone': {
      const g = new THREE.DodecahedronGeometry(0.17, 0);
      jitterVerts(g, 0.06, 8);
      return merge([paint(T(g, 0, 0, 0, 0, 0, 0, [1.25, 0.85, 1.1]), COLORS.stone, 0.2, 8)]);
    }
    case 'meat':
      return merge([
        paint(T(new THREE.SphereGeometry(0.16, 7, 5), -0.06, 0, 0, 0, 0, 0, [1.25, 0.9, 0.9]), 0xc8553d, 0.12, 10),
        paint(T(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 5), 0.17, 0, 0, 0, 0, Math.PI / 2), 0xfff3e0, 0.04),
        paint(T(new THREE.SphereGeometry(0.055, 5, 4), 0.3, 0, 0), 0xfff3e0, 0.04),
      ]);
    case 'brick':
      return merge([
        paint(new THREE.BoxGeometry(0.5, 0.15, 0.26), 0xd2583c, 0.14, 13),
        paint(T(new THREE.BoxGeometry(0.51, 0.025, 0.27), 0, 0.02, 0), 0xb8452e, 0.06, 14),
        paint(T(new THREE.BoxGeometry(0.06, 0.155, 0.265), 0.08, 0, 0), 0xe7a07c, 0.05, 15),
      ]);
    case 'crystal':
      return merge([
        paint(T(new THREE.OctahedronGeometry(0.17, 0), 0, 0.02, 0, 0, 0, 0, [0.8, 1.6, 0.8]), 0xb388ff, 0.08, 21),
        paint(T(new THREE.OctahedronGeometry(0.1, 0), 0.13, -0.05, 0.03, 0, 0, 0.5, [0.8, 1.5, 0.8]), 0x8f5bff, 0.06, 22),
        paint(T(new THREE.OctahedronGeometry(0.08, 0), -0.12, -0.06, -0.02, 0, 0, -0.5, [0.8, 1.4, 0.8]), 0xd7c2ff, 0.06, 23),
      ]);
    case 'gem':
      return merge([
        paint(T(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 8), 0, 0.03, 0), 0xff4fd8, 0.06, 24),
        paint(T(new THREE.ConeGeometry(0.2, 0.18, 8), 0, -0.09, 0, Math.PI, 0, 0), 0xd21fb0, 0.06, 25),
        paint(T(new THREE.CylinderGeometry(0.12, 0.2, 0.06, 8), 0, 0.09, 0), 0xffa8ef, 0.05, 26),
      ]);
    case 'ore': {
      const g = new THREE.DodecahedronGeometry(0.17, 0);
      jitterVerts(g, 0.05, 31);
      return merge([
        paint(T(g, 0, 0, 0, 0, 0, 0, [1.2, 0.85, 1.1]), 0x8d95a3, 0.15, 31),
        paint(T(new THREE.OctahedronGeometry(0.07, 0), 0.1, 0.08, 0.05), 0xffd23f, 0.05),
        paint(T(new THREE.OctahedronGeometry(0.06, 0), -0.09, 0.05, -0.06), 0xffb000, 0.05),
      ]);
    }
    case 'goldbar':
      return merge([
        paint(T(new THREE.CylinderGeometry(0.17, 0.24, 0.13, 4), 0, 0, 0, 0, Math.PI / 4, 0, [1.6, 1, 0.8]), 0xffc21a, 0.05, 32),
        paint(T(new THREE.BoxGeometry(0.36, 0.01, 0.12), 0, 0.07, 0), 0xfff1a0, 0.03),
      ]);
    case 'obsidian':
      return merge([
        paint(T(new THREE.ConeGeometry(0.13, 0.42, 5), 0, 0.02, 0, 0, 0, Math.PI / 2), 0x241c28, 0.08, 33),
        paint(T(new THREE.ConeGeometry(0.09, 0.3, 5), 0.02, -0.05, 0.12, 0, 0, Math.PI / 2 + 0.3), 0x3a2f36, 0.06, 34),
        paint(T(new THREE.BoxGeometry(0.3, 0.025, 0.025), 0, 0.04, 0), 0xff5a1f, 0.04),
      ]);
    case 'rune':
      return merge([
        paint(T(new THREE.BoxGeometry(0.4, 0.09, 0.3), 0, 0, 0), 0x2b2140, 0.06, 35),
        paint(T(new THREE.BoxGeometry(0.28, 0.1, 0.05), 0, 0.01, 0), 0x6ef0ff, 0.03),
        paint(T(new THREE.BoxGeometry(0.05, 0.1, 0.2), 0, 0.01, 0), 0x6ef0ff, 0.03),
      ]);
    case 'pearl':
      return merge([paint(new THREE.SphereGeometry(0.12, 12, 10), 0xfffaf4, 0.02, 41), paint(T(new THREE.SphereGeometry(0.05, 6, 4), 0.05, 0.06, 0.06), 0xffffff, 0.01)]);
    case 'fish':
      return merge([
        paint(T(new THREE.SphereGeometry(0.15, 8, 6), 0, 0, 0, 0, 0, 0, [1.8, 0.75, 0.6]), 0x6ec6ff, 0.06, 42),
        paint(T(new THREE.ConeGeometry(0.12, 0.2, 4), -0.32, 0, 0, 0, 0, Math.PI / 2), 0x3a8ad0, 0.05, 43),
        paint(T(new THREE.SphereGeometry(0.03, 5, 4), 0.18, 0.04, 0.07), 0x111111, 0.01),
      ]);
    case 'coin':
      return merge([
        paint(new THREE.CylinderGeometry(0.15, 0.15, 0.045, 10), COLORS.gold, 0.06, 12),
        paint(T(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), 0, 0.002, 0), 0xffe27a, 0.04),
      ]);
    case 'arrow':
      return merge([
        paint(T(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 4), 0, 0, 0, Math.PI / 2, 0, 0), COLORS.woodDark),
        paint(T(new THREE.ConeGeometry(0.06, 0.16, 4), 0, 0, 0.46, Math.PI / 2, 0, 0), 0xdfe6ee),
        paint(T(new THREE.BoxGeometry(0.12, 0.02, 0.14), 0, 0, -0.36), 0xffffff),
      ]);
    default:
      return paint(new THREE.BoxGeometry(0.3, 0.3, 0.3), 0xff00ff);
  }
}

// ---- terrain pieces ---------------------------------------------------------------

export function grassPlane(w: number, d: number, seg: number, color: number, jitter: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d, seg, Math.max(1, Math.round((seg * d) / w)));
  g.rotateX(-Math.PI / 2);
  return paint(g, color, jitter, seed);
}

/** Raised zone platform: grass top with dirt sides. Top surface at y=0. */
export function platformGeometry(w: number, d: number, seed: number, top: number = COLORS.grass, side: number = COLORS.dirt, lip: number = COLORS.grassDark): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(T(grassPlane(w, d, Math.ceil(w / 1.2), top, 0.07, seed), 0, 0, 0));
  const h = 0.7;
  parts.push(paint(T(new THREE.BoxGeometry(w + 0.04, h, d + 0.04), 0, -h / 2 - 0.02, 0), side, 0.1, seed + 1));
  // grassy lip
  parts.push(paint(T(new THREE.BoxGeometry(w + 0.18, 0.12, d + 0.18), 0, -0.07, 0), lip, 0.08, seed + 2));
  return merge(parts);
}

export function flowerGeometry(color: number): THREE.BufferGeometry {
  return merge([
    paint(T(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 3), 0, 0.11, 0), 0x3f9a3a),
    paint(T(new THREE.OctahedronGeometry(0.07, 0), 0, 0.24, 0), color, 0.1),
  ]);
}

export function tuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    parts.push(paint(T(new THREE.ConeGeometry(0.05, 0.32, 3), (i - 1) * 0.06, 0.15, (i % 2) * 0.04, 0, 0, (i - 1) * 0.35), i === 1 ? 0x6cc24a : 0x58ae3e, 0.1));
  }
  return merge(parts);
}

export function fenceSegment(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const posts = Math.max(2, Math.round(len / 1.6) + 1);
  for (let i = 0; i < posts; i++) {
    const x = -len / 2 + (i / (posts - 1)) * len;
    parts.push(paint(T(new THREE.BoxGeometry(0.16, 0.85, 0.16), x, 0.42, 0), COLORS.woodDark, 0.12, i));
    parts.push(paint(T(new THREE.ConeGeometry(0.12, 0.16, 4), x, 0.92, 0, 0, Math.PI / 4, 0), COLORS.woodDark, 0.1, i));
  }
  parts.push(paint(T(new THREE.BoxGeometry(len, 0.1, 0.06), 0, 0.55, 0.06), COLORS.wood, 0.1, 3));
  parts.push(paint(T(new THREE.BoxGeometry(len, 0.1, 0.06), 0, 0.28, 0.06), COLORS.wood, 0.1, 4));
  return merge(parts);
}

// ---- buildings ------------------------------------------------------------------

function mesh(g: THREE.BufferGeometry, mat: THREE.Material = MAT.fade, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(g, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export function buildSawmill(): { group: THREE.Group; blade: THREE.Object3D; feeder: THREE.Object3D } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  // platform
  p.push(paint(T(new THREE.BoxGeometry(4.4, 0.3, 3.2), 0, 0.15, 0), COLORS.woodDark, 0.1, 1));
  // posts
  for (const [x, z] of [[-2, -1.4], [2, -1.4], [-2, 1.4], [2, 1.4]]) p.push(paint(T(new THREE.BoxGeometry(0.25, 2.4, 0.25), x, 1.5, z), COLORS.wood, 0.1, x + z));
  // roof
  p.push(paint(T(new THREE.BoxGeometry(4.9, 0.18, 2.1), 0, 2.95, -0.75, -0.42, 0, 0), 0xd2583c, 0.1, 5));
  p.push(paint(T(new THREE.BoxGeometry(4.9, 0.18, 2.1), 0, 2.95, 0.75, 0.42, 0, 0), 0xc04c33, 0.1, 6));
  // back wall
  p.push(paint(T(new THREE.BoxGeometry(4.2, 1.6, 0.18), 0, 1.1, -1.45), COLORS.wood, 0.12, 7));
  // table
  p.push(paint(T(new THREE.BoxGeometry(3.4, 0.2, 1.0), 0.2, 1.0, 0), 0xb57a45, 0.08, 8));
  p.push(paint(T(new THREE.BoxGeometry(0.2, 0.7, 0.8), -1.3, 0.6, 0), COLORS.woodDark, 0.08, 9));
  p.push(paint(T(new THREE.BoxGeometry(0.2, 0.7, 0.8), 1.6, 0.6, 0), COLORS.woodDark, 0.08, 9));
  // input chute (east side)
  p.push(paint(T(new THREE.BoxGeometry(1.2, 0.15, 1.1), 2.6, 0.62, 0, 0, 0, -0.25), 0xb57a45, 0.08, 10));
  // sign
  p.push(paint(T(new THREE.BoxGeometry(1.6, 0.5, 0.08), 0, 2.25, 1.5), 0xf3d39a, 0.05, 11));
  group.add(mesh(merge(p)));
  const blade = mesh(
    merge([
      paint(T(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 14), 0, 0, 0, Math.PI / 2, 0, 0), 0xd7dee6, 0.05),
      paint(T(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 8), 0, 0, 0, Math.PI / 2, 0, 0), 0x555b66),
    ]),
  );
  blade.position.set(0.2, 1.35, 0);
  blade.rotation.y = Math.PI / 2;
  group.add(blade);
  const feeder = new THREE.Object3D();
  feeder.position.set(2.2, 1.18, 0);
  group.add(feeder);
  return { group, blade, feeder };
}

export function buildMarket(): THREE.Group {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.BoxGeometry(3.6, 1.0, 1.1), 0, 0.5, 0), COLORS.wood, 0.1, 1));
  p.push(paint(T(new THREE.BoxGeometry(3.8, 0.12, 1.3), 0, 1.06, 0), 0xf3d39a, 0.05, 2));
  for (const x of [-1.75, 1.75]) for (const z of [-0.55, 0.55]) p.push(paint(T(new THREE.BoxGeometry(0.16, 2.6, 0.16), x, 1.3, z), COLORS.woodDark, 0.1, 3));
  // striped awning
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const x = -1.95 + (i + 0.5) * (3.9 / stripes);
    p.push(paint(T(new THREE.BoxGeometry(3.9 / stripes, 0.1, 1.9), x, 2.72, 0, 0.16, 0, 0), i % 2 ? 0xffffff : 0xff6f61, 0.03, i));
    p.push(paint(T(new THREE.ConeGeometry(3.9 / stripes / 2, 0.3, 3), x, 2.45, 0.98, Math.PI, 0, 0), i % 2 ? 0xffffff : 0xff6f61, 0.03, i));
  }
  // crates
  p.push(paint(T(new THREE.BoxGeometry(0.7, 0.6, 0.7), 2.4, 0.3, -0.6, 0, 0.3, 0), 0xb57a45, 0.12, 20));
  p.push(paint(T(new THREE.BoxGeometry(0.5, 0.45, 0.5), 2.5, 0.83, -0.6, 0, -0.2, 0), 0xc58a4e, 0.12, 21));
  // apples basket
  p.push(paint(T(new THREE.CylinderGeometry(0.35, 0.25, 0.3, 8), -2.4, 0.15, -0.5), 0x9a6f42, 0.1, 22));
  for (let i = 0; i < 5; i++) p.push(paint(T(new THREE.SphereGeometry(0.11, 6, 4), -2.4 + Math.cos(i * 1.3) * 0.17, 0.34, -0.5 + Math.sin(i * 1.3) * 0.17), 0xe8433a, 0.1, i));
  group.add(mesh(merge(p)));
  return group;
}

export function buildUpgradeStation(): THREE.Group {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  // workbench
  p.push(paint(T(new THREE.BoxGeometry(2.4, 0.2, 1.2), 0, 0.95, 0), 0xb57a45, 0.08, 1));
  for (const x of [-1.05, 1.05]) for (const z of [-0.45, 0.45]) p.push(paint(T(new THREE.BoxGeometry(0.16, 0.9, 0.16), x, 0.45, z), COLORS.woodDark, 0.1, 2));
  // anvil
  p.push(paint(T(new THREE.BoxGeometry(0.5, 0.25, 0.35), 0.5, 1.2, 0), 0x5a6270, 0.08, 3));
  p.push(paint(T(new THREE.ConeGeometry(0.16, 0.35, 4), 0.85, 1.25, 0, 0, 0, -Math.PI / 2), 0x5a6270, 0.08, 4));
  // tools on wall
  p.push(paint(T(new THREE.BoxGeometry(2.6, 1.8, 0.14), 0, 1.4, -0.7), COLORS.wood, 0.12, 5));
  p.push(paint(T(new THREE.BoxGeometry(0.08, 0.9, 0.08), -0.7, 1.55, -0.6, 0, 0, 0.3), COLORS.woodDark));
  p.push(paint(T(new THREE.BoxGeometry(0.35, 0.22, 0.08), -0.83, 1.95, -0.6, 0, 0, 0.3), 0xcfd6de));
  p.push(paint(T(new THREE.BoxGeometry(0.08, 0.9, 0.08), 0.6, 1.55, -0.6, 0, 0, -0.25), COLORS.woodDark));
  p.push(paint(T(new THREE.BoxGeometry(0.4, 0.14, 0.1), 0.72, 1.97, -0.6, 0, 0, -0.25), 0xcfd6de));
  // roof sign with star
  p.push(paint(T(new THREE.BoxGeometry(2.9, 0.16, 1.6), 0, 2.45, -0.15, 0.2, 0, 0), 0x3d8fd6, 0.08, 6));
  p.push(paint(T(new THREE.OctahedronGeometry(0.32, 0), 0, 2.95, -0.2), 0xffd84a, 0.05));
  group.add(mesh(merge(p)));
  return group;
}

export function buildHut(): THREE.Group {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.BoxGeometry(3, 1.8, 2.6), 0, 0.9, 0), 0xc58a4e, 0.1, 1));
  for (let i = 0; i < 5; i++) p.push(paint(T(new THREE.BoxGeometry(3.06, 0.08, 2.66), 0, 0.2 + i * 0.36, 0), COLORS.woodDark, 0.1, i));
  const roof = new THREE.ConeGeometry(2.4, 1.5, 4, 1);
  p.push(paint(T(roof, 0, 2.55, 0, 0, Math.PI / 4, 0, [1.05, 1, 0.92]), 0x5aa0d8, 0.1, 7));
  p.push(paint(T(new THREE.BoxGeometry(0.8, 1.2, 0.1), 0, 0.6, 1.32), 0x7a4b2a, 0.05, 8));
  p.push(paint(T(new THREE.BoxGeometry(0.6, 0.5, 0.1), -0.9, 1.1, 1.31), 0xbfeaff, 0.03, 9));
  p.push(paint(T(new THREE.BoxGeometry(0.4, 0.9, 0.4), 0.9, 2.9, -0.4), 0x8f8f8f, 0.1, 10));
  group.add(mesh(merge(p)));
  return group;
}

export function buildCampfire(): { group: THREE.Group; flame: THREE.Mesh } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = new THREE.DodecahedronGeometry(0.2, 0);
    p.push(paint(T(g, Math.cos(a) * 0.62, 0.1, Math.sin(a) * 0.62), i % 2 ? COLORS.stone : COLORS.stoneDark, 0.15, i));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    p.push(paint(T(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 6), 0, 0.16, 0, 0, a, Math.PI / 2), COLORS.bark, 0.1, i));
  }
  group.add(mesh(merge(p)));
  const flame = new THREE.Mesh(
    merge([
      paint(T(new THREE.ConeGeometry(0.32, 0.8, 5), 0, 0.5, 0), 0xff8a1f),
      paint(T(new THREE.ConeGeometry(0.2, 0.6, 5), 0.02, 0.48, 0.02), 0xffe14a),
    ]),
    MAT.basic,
  );
  group.add(flame);
  return { group, flame };
}

export function buildTower(kind: 'arrow' | 'catapult'): { group: THREE.Group; head: THREE.Object3D; arm?: THREE.Object3D } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  if (kind === 'arrow') {
    for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) p.push(paint(T(new THREE.BoxGeometry(0.22, 3.2, 0.22), x, 1.6, z, x * 0.04, 0, -z * 0.04), COLORS.woodDark, 0.1, x + z));
    for (const y of [0.9, 2.0]) {
      p.push(paint(T(new THREE.BoxGeometry(1.6, 0.1, 0.1), 0, y, 0.72, 0, 0, 0.5), COLORS.wood, 0.1));
      p.push(paint(T(new THREE.BoxGeometry(0.1, 0.1, 1.6), 0.72, y, 0, 0.5, 0, 0), COLORS.wood, 0.1));
    }
    p.push(paint(T(new THREE.BoxGeometry(2.0, 0.2, 2.0), 0, 3.25, 0), 0xb57a45, 0.08, 4));
    for (const [x, z, w, d] of [[0, 0.95, 2, 0.1], [0, -0.95, 2, 0.1], [0.95, 0, 0.1, 2], [-0.95, 0, 0.1, 2]]) p.push(paint(T(new THREE.BoxGeometry(w, 0.5, d), x, 3.55, z), COLORS.wood, 0.1));
    p.push(paint(T(new THREE.ConeGeometry(1.5, 1.0, 4), 0, 4.6, 0, 0, Math.PI / 4, 0), 0xd2583c, 0.1, 5));
    for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) p.push(paint(T(new THREE.BoxGeometry(0.1, 0.8, 0.1), x, 3.9, z), COLORS.woodDark));
    group.add(mesh(merge(p)));
    const head = new THREE.Group();
    head.position.set(0, 3.65, 0);
    const bow = mesh(
      merge([
        paint(T(new THREE.BoxGeometry(0.14, 0.14, 0.9), 0, 0, 0.1), COLORS.woodDark),
        paint(T(new THREE.TorusGeometry(0.42, 0.04, 4, 10, Math.PI), 0, 0, 0.45, Math.PI / 2, 0, 0), 0x7a4b2a),
      ]),
    );
    head.add(bow);
    group.add(head);
    return { group, head };
  }
  // catapult
  p.push(paint(T(new THREE.BoxGeometry(2.2, 0.35, 2.2), 0, 0.17, 0), COLORS.stoneDark, 0.15, 1));
  p.push(paint(T(new THREE.BoxGeometry(1.8, 0.25, 1.4), 0, 0.5, 0), COLORS.woodDark, 0.1, 2));
  for (const x of [-0.55, 0.55]) {
    p.push(paint(T(new THREE.BoxGeometry(0.16, 1.4, 0.16), x, 1.2, 0.2, 0, 0, 0), COLORS.wood, 0.1));
    p.push(paint(T(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 8), x * 1.65, 0.4, 0.55, 0, 0, Math.PI / 2), COLORS.woodDark, 0.1));
    p.push(paint(T(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 8), x * 1.65, 0.4, -0.55, 0, 0, Math.PI / 2), COLORS.woodDark, 0.1));
  }
  p.push(paint(T(new THREE.BoxGeometry(1.3, 0.14, 0.14), 0, 1.85, 0.2), COLORS.woodDark));
  group.add(mesh(merge(p)));
  const head = new THREE.Group();
  group.add(head);
  const arm = new THREE.Group();
  arm.position.set(0, 0.9, 0.2);
  arm.add(
    mesh(
      merge([
        paint(T(new THREE.BoxGeometry(0.16, 0.16, 2.0), 0, 0, -0.6), COLORS.wood),
        paint(T(new THREE.CylinderGeometry(0.28, 0.2, 0.18, 8), 0, 0.08, -1.55), COLORS.woodDark),
      ]),
    ),
  );
  arm.rotation.x = -0.5;
  head.add(arm);
  return { group, head, arm };
}

export function bridgePlank(): THREE.BufferGeometry {
  return merge([paint(new THREE.BoxGeometry(0.75, 0.16, 3.6), COLORS.plank, 0.12, 2)]);
}

export function bridgeRail(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const posts = Math.round(len / 1.5) + 1;
  for (let i = 0; i < posts; i++) {
    const x = -len / 2 + (i / (posts - 1)) * len;
    parts.push(paint(T(new THREE.BoxGeometry(0.18, 1.6, 0.18), x, 0.25, 0), COLORS.woodDark, 0.1, i));
  }
  parts.push(paint(T(new THREE.BoxGeometry(len, 0.12, 0.12), 0, 0.95, 0), COLORS.wood, 0.1));
  return merge(parts);
}

export function padRingGeometry(size: number): THREE.BufferGeometry {
  // rounded-square frame for pads
  const shape = new THREE.Shape();
  const r = size * 0.18;
  const s = size / 2;
  shape.moveTo(-s + r, -s);
  shape.lineTo(s - r, -s);
  shape.quadraticCurveTo(s, -s, s, -s + r);
  shape.lineTo(s, s - r);
  shape.quadraticCurveTo(s, s, s - r, s);
  shape.lineTo(-s + r, s);
  shape.quadraticCurveTo(-s, s, -s, s - r);
  shape.lineTo(-s, -s + r);
  shape.quadraticCurveTo(-s, -s, -s + r, -s);
  const g = new THREE.ShapeGeometry(shape, 6);
  g.rotateX(-Math.PI / 2);
  return g;
}

// ---- late-game buildings ----------------------------------------------------------

/** Stone workshop with a kiln; `hammer` pivots for the chisel animation. */
export function buildMason(): { group: THREE.Group; hammer: THREE.Object3D; glow: THREE.Mesh } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.BoxGeometry(4.6, 0.3, 3.2), 0, 0.15, 0), COLORS.stoneDark, 0.12, 1));
  // stone back wall made of blocks
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 6; i++) {
      const off = row % 2 ? 0.35 : 0;
      const x = -1.9 + i * 0.72 + off;
      if (x > 2.1) continue;
      p.push(paint(T(new THREE.BoxGeometry(0.68, 0.4, 0.4), x, 0.52 + row * 0.42, -1.3), row % 2 ? COLORS.stone : 0xb3bcc6, 0.18, row * 7 + i));
    }
  }
  // side walls
  for (const x of [-2.1, 2.1]) p.push(paint(T(new THREE.BoxGeometry(0.36, 1.7, 2.2), x, 1.1, -0.35), COLORS.stone, 0.15, x * 3));
  // slate roof
  p.push(paint(T(new THREE.BoxGeometry(5.0, 0.18, 2.0), 0, 2.45, -0.7, -0.38, 0, 0), 0x5a6a85, 0.1, 5));
  p.push(paint(T(new THREE.BoxGeometry(5.0, 0.18, 2.0), 0, 2.45, 0.6, 0.38, 0, 0), 0x4c5b75, 0.1, 6));
  // kiln + chimney
  p.push(paint(T(new THREE.CylinderGeometry(0.75, 0.9, 1.3, 8), -1.2, 0.95, -0.3), 0xb8452e, 0.15, 8));
  p.push(paint(T(new THREE.BoxGeometry(0.5, 0.5, 0.2), -1.2, 0.75, 0.42), 0x2b1a12, 0.05, 9));
  p.push(paint(T(new THREE.BoxGeometry(0.55, 1.8, 0.55), -1.6, 2.8, -0.9), 0x8a8f99, 0.15, 10));
  // workbench with a block on it
  p.push(paint(T(new THREE.BoxGeometry(1.9, 0.18, 1.0), 0.9, 0.95, 0.1), 0xb57a45, 0.08, 11));
  for (const x of [0.1, 1.7]) p.push(paint(T(new THREE.BoxGeometry(0.16, 0.7, 0.8), x, 0.55, 0.1), COLORS.woodDark, 0.08, 12));
  p.push(paint(T(new THREE.BoxGeometry(0.6, 0.35, 0.45), 0.9, 1.22, 0.1), 0xc7ced6, 0.12, 13));
  // sign with a brick
  p.push(paint(T(new THREE.BoxGeometry(1.6, 0.5, 0.08), 0.4, 2.05, 1.45), 0xf3d39a, 0.05, 14));
  p.push(paint(T(new THREE.BoxGeometry(0.6, 0.22, 0.06), 0.4, 2.05, 1.5), 0xd2583c, 0.08, 15));
  group.add(mesh(merge(p)));
  const glow = new THREE.Mesh(paint(T(new THREE.BoxGeometry(0.38, 0.34, 0.05), -1.2, 0.75, 0.53), 0xff8a1f), MAT.basic.clone());
  group.add(glow);
  const hammer = new THREE.Group();
  hammer.position.set(1.35, 1.5, 0.1);
  hammer.add(
    mesh(
      merge([
        paint(T(new THREE.BoxGeometry(0.07, 0.07, 0.6), 0, 0, -0.3), COLORS.woodDark),
        paint(T(new THREE.BoxGeometry(0.2, 0.16, 0.16), 0, 0, -0.62), 0x5a6270, 0.05),
      ]),
    ),
  );
  hammer.rotation.y = Math.PI / 2;
  group.add(hammer);
  return { group, hammer, glow };
}

/** Jeweler: a violet stone workshop with a floating, spinning gem. */
export function buildJeweler(): { group: THREE.Group; gem: THREE.Object3D; lamp: THREE.Mesh } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.CylinderGeometry(3.0, 3.2, 0.35, 10), 0, 0.17, 0), 0x4a4560, 0.12, 1));
  // back wall + pillars
  p.push(paint(T(new THREE.BoxGeometry(4.6, 2.4, 0.5), 0, 1.5, -1.4), 0x6b5f8f, 0.14, 2));
  for (const x of [-2.2, 2.2]) {
    p.push(paint(T(new THREE.BoxGeometry(0.55, 3.0, 0.55), x, 1.8, -0.9), 0x8a7fb5, 0.12, x * 4));
    p.push(paint(T(new THREE.OctahedronGeometry(0.35, 0), x, 3.55, -0.9, 0, 0, 0, [1, 1.6, 1]), 0xb388ff, 0.08, x * 5));
  }
  // domed roof
  p.push(paint(T(new THREE.SphereGeometry(2.4, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 3.05, -0.9, 0, 0, 0, [1, 0.55, 0.65]), 0x5a3fa0, 0.1, 6));
  p.push(paint(T(new THREE.ConeGeometry(0.25, 0.8, 6), 0, 4.65, -0.9), 0xffd34d, 0.06, 7));
  // cutting table
  p.push(paint(T(new THREE.BoxGeometry(2.0, 0.2, 1.1), 0, 1.05, 0.9), 0xd7c2ff, 0.06, 8));
  for (const x of [-0.8, 0.8]) p.push(paint(T(new THREE.BoxGeometry(0.18, 0.95, 0.9), x, 0.55, 0.9), 0x4a4560, 0.08, 9));
  // crystal clusters around the yard
  for (let i = 0; i < 5; i++) {
    const a = 2.4 + i * 0.35;
    p.push(paint(T(new THREE.CylinderGeometry(0, 0.18, 0.9 + (i % 2) * 0.4, 6), Math.cos(a) * 2.6, 0.6, -Math.abs(Math.sin(a)) * 1.6 - 0.2, 0.2, 0, 0.3), i % 2 ? 0xb388ff : 0x8f5bff, 0.06, 20 + i));
  }
  // sign with a gem
  p.push(paint(T(new THREE.BoxGeometry(1.5, 0.5, 0.08), 0, 2.55, -1.1), 0xf3d39a, 0.05, 14));
  p.push(paint(T(new THREE.OctahedronGeometry(0.17, 0), 0, 2.55, -1.04), 0xff4fd8, 0.05, 15));
  group.add(mesh(merge(p)));
  const lamp = new THREE.Mesh(paint(T(new THREE.SphereGeometry(0.18, 8, 6), 0, 1.75, 0.9), 0xff8af0), MAT.basic.clone());
  group.add(lamp);
  const gem = mesh(
    merge([
      paint(T(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 8), 0, 0.05, 0), 0xff4fd8, 0.05),
      paint(T(new THREE.ConeGeometry(0.32, 0.32, 8), 0, -0.16, 0, Math.PI, 0, 0), 0xd21fb0, 0.05),
    ]),
  );
  gem.position.set(0, 3.2, 0.6);
  group.add(gem);
  return { group, gem, lamp };
}

/** Animated production building returned by the factory builders. */
export interface FactoryMesh {
  group: THREE.Group;
  update(work: number, time: number): void;
  /** World point items pop out of. */
  bench: THREE.Vector3;
}

/** Smelter: a stone furnace with a roaring mouth, chimney and a gold mould. */
export function buildSmelter(): FactoryMesh {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.BoxGeometry(5.2, 0.3, 3.6), 0, 0.15, 0), 0x6c7480, 0.12, 1));
  // furnace body
  p.push(paint(T(new THREE.CylinderGeometry(1.25, 1.55, 2.4, 8), -0.9, 1.5, -0.4), 0x9aa3ad, 0.16, 2));
  p.push(paint(T(new THREE.CylinderGeometry(1.0, 1.25, 0.5, 8), -0.9, 2.95, -0.4), 0x7d8794, 0.14, 3));
  p.push(paint(T(new THREE.BoxGeometry(0.7, 2.6, 0.7), -1.6, 3.6, -1.0), 0x6c7480, 0.14, 4));
  p.push(paint(T(new THREE.BoxGeometry(0.9, 0.25, 0.9), -1.6, 4.95, -1.0), 0x4c5260, 0.1, 5));
  p.push(paint(T(new THREE.BoxGeometry(0.85, 0.75, 0.2), -0.9, 1.05, 0.9), 0x2b1a12, 0.05, 6));
  // anvil + mould bench
  p.push(paint(T(new THREE.BoxGeometry(1.6, 0.18, 1.0), 1.3, 0.95, 0.4), 0x8a5a2e, 0.08, 7));
  for (const x of [0.6, 2.0]) p.push(paint(T(new THREE.BoxGeometry(0.16, 0.7, 0.8), x, 0.55, 0.4), 0x5a3a1e, 0.08, 8));
  p.push(paint(T(new THREE.BoxGeometry(0.9, 0.12, 0.4), 1.3, 1.1, 0.4), 0x3a3f4a, 0.06, 9));
  // snowy caps
  p.push(paint(T(new THREE.CylinderGeometry(1.05, 1.0, 0.18, 8), -0.9, 3.25, -0.4), 0xf2f7ff, 0.04, 10));
  p.push(paint(T(new THREE.BoxGeometry(0.95, 0.15, 0.95), -1.6, 5.15, -1.0), 0xf2f7ff, 0.04, 11));
  // sign with a gold bar
  p.push(paint(T(new THREE.BoxGeometry(1.4, 0.5, 0.08), 1.3, 2.0, -0.6), 0xf3d39a, 0.05, 12));
  p.push(paint(T(new THREE.BoxGeometry(0.6, 0.18, 0.06), 1.3, 2.0, -0.55), 0xffc21a, 0.05, 13));
  group.add(mesh(merge(p)));
  const fire = new THREE.Mesh(paint(T(new THREE.BoxGeometry(0.7, 0.6, 0.06), -0.9, 1.05, 1.0), 0xff7a1a), MAT.basic.clone());
  group.add(fire);
  const smoke: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), new THREE.MeshLambertMaterial({ color: 0xd8dde6, transparent: true, opacity: 0.7, flatShading: true }));
    group.add(s);
    smoke.push(s);
  }
  return {
    group,
    bench: new THREE.Vector3(1.3, 1.35, 0.4),
    update(work, time) {
      (fire.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.35 + work * 0.35 + Math.sin(time * 9) * 0.08, 0.05 + work * 0.1);
      smoke.forEach((s, i) => {
        const t = (time * (0.35 + work * 0.4) + i / 3) % 1;
        s.position.set(-1.6 + Math.sin(time + i) * 0.2, 5.3 + t * 2.4, -1.0);
        s.scale.setScalar(0.6 + t * 1.2);
        (s.material as THREE.MeshLambertMaterial).opacity = 0.7 * (1 - t);
      });
    },
  };
}

/** Runeforge: an obsidian altar over a lava basin with a floating glowing rune. */
export function buildRuneforge(): FactoryMesh {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.CylinderGeometry(3.2, 3.4, 0.35, 10), 0, 0.17, 0), 0x2a2230, 0.1, 1));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    p.push(paint(T(new THREE.ConeGeometry(0.35, 2.6 + (i % 2) * 0.8, 5), Math.cos(a) * 2.5, 1.5, Math.sin(a) * 2.5 - 0.3), 0x1c1620, 0.08, 2 + i));
  }
  p.push(paint(T(new THREE.BoxGeometry(2.2, 1.0, 1.4), 0, 0.85, -0.2), 0x3a2f36, 0.1, 10));
  p.push(paint(T(new THREE.BoxGeometry(2.5, 0.2, 1.7), 0, 1.45, -0.2), 0x241c28, 0.08, 11));
  group.add(mesh(merge(p)));
  const lava = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.06, 16), MAT.basic.clone());
  lava.position.set(0, 0.38, 1.5);
  group.add(lava);
  const rune = mesh(
    merge([
      paint(new THREE.BoxGeometry(0.8, 1.1, 0.14), 0x2b2140, 0.05),
      paint(T(new THREE.BoxGeometry(0.12, 0.8, 0.16), 0, 0, 0), 0x6ef0ff, 0.02),
      paint(T(new THREE.BoxGeometry(0.4, 0.1, 0.16), 0.12, 0.15, 0, 0, 0, 0.6), 0x6ef0ff, 0.02),
    ]),
  );
  rune.position.set(0, 3.0, -0.2);
  const runeMat = (rune.material as THREE.Material).clone() as THREE.MeshLambertMaterial;
  runeMat.emissive = new THREE.Color(0x0a6080);
  rune.material = runeMat;
  group.add(rune);
  return {
    group,
    bench: new THREE.Vector3(0, 1.75, -0.2),
    update(work, time) {
      (lava.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.3 + Math.sin(time * 2) * 0.08 + work * 0.15, 0.05);
      rune.rotation.y = time * (0.6 + work * 4);
      rune.position.y = 3.0 + Math.sin(time * 1.8) * 0.15;
      runeMat.emissive.setRGB(0.04, 0.3 + work * 0.4 + Math.sin(time * 5) * 0.05, 0.4 + work * 0.4);
    },
  };
}

/** The end-game monument: a golden hero on a stone plinth. */
export function buildStatue(): { group: THREE.Group; figure: THREE.Object3D; gild: { value: number }; glow: { value: number } } {
  const group = new THREE.Group();
  const p: THREE.BufferGeometry[] = [];
  p.push(paint(T(new THREE.CylinderGeometry(2.0, 2.3, 0.35, 10), 0, 0.17, 0), COLORS.stone, 0.12, 1));
  p.push(paint(T(new THREE.CylinderGeometry(1.45, 1.6, 0.4, 8), 0, 0.55, 0), 0xb3bcc6, 0.12, 2));
  p.push(paint(T(new THREE.BoxGeometry(1.6, 1.2, 1.6), 0, 1.35, 0), 0xd6dde4, 0.1, 3));
  p.push(paint(T(new THREE.BoxGeometry(1.8, 0.18, 1.8), 0, 2.0, 0), 0xb3bcc6, 0.1, 4));
  // brick trim
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    p.push(paint(T(new THREE.BoxGeometry(0.5, 0.16, 0.26), Math.cos(a) * 1.85, 0.42, Math.sin(a) * 1.85, 0, -a, 0), 0xd2583c, 0.12, i));
  }
  // a block for every good of the Grand Offering
  p.push(paint(T(new THREE.CylinderGeometry(2.8, 2.95, 0.12, 26), 0, 0.06, 0), 0x9aa3ad, 0.1, 5));
  for (let i = 0; i < OFFER.length; i++) {
    const a = ringAngle(i);
    p.push(paint(T(new THREE.BoxGeometry(0.46, RING.top, 0.62), Math.cos(a) * RING.r, RING.top / 2, Math.sin(a) * RING.r, 0, -a, 0), i % 2 ? 0xd6dde4 : 0xc2cbd4, 0.08, 20 + i));
  }
  group.add(mesh(merge(p)));
  const { material: gold, gild, glow } = gildedMaterial();
  const g: THREE.BufferGeometry[] = [];
  const C = 0xffc93c;
  g.push(paint(T(new THREE.BoxGeometry(0.22, 0.7, 0.26), -0.16, 0.35, 0), C, 0.1, 1));
  g.push(paint(T(new THREE.BoxGeometry(0.22, 0.7, 0.26), 0.16, 0.35, 0), C, 0.1, 2));
  g.push(paint(T(new THREE.BoxGeometry(0.62, 0.72, 0.4), 0, 1.05, 0), C, 0.1, 3));
  g.push(paint(T(new THREE.BoxGeometry(0.6, 0.55, 0.55), 0, 1.72, 0), 0xffd866, 0.08, 4));
  g.push(paint(T(new THREE.BoxGeometry(0.18, 0.62, 0.18), -0.42, 1.55, 0, 0, 0, -0.5), C, 0.1, 5));
  g.push(paint(T(new THREE.BoxGeometry(0.18, 0.62, 0.18), 0.42, 1.7, 0, 0, 0, 2.6), C, 0.1, 6));
  // axe raised high
  g.push(paint(T(new THREE.BoxGeometry(0.08, 1.1, 0.08), 0.62, 2.25, 0, 0, 0, 0.25), 0xe0a52a, 0.1, 7));
  g.push(paint(T(new THREE.BoxGeometry(0.42, 0.3, 0.06), 0.82, 2.72, 0, 0, 0, 0.25), 0xfff2b0, 0.05, 8));
  // crown
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.push(paint(T(new THREE.ConeGeometry(0.09, 0.26, 4), Math.cos(a) * 0.24, 2.12, Math.sin(a) * 0.24), 0xfff2b0, 0.05, i));
  }
  const figure = new THREE.Mesh(merge(g), gold);
  figure.castShadow = true;
  figure.position.y = 2.09;
  group.add(figure);
  return { group, figure, gild, glow };
}
