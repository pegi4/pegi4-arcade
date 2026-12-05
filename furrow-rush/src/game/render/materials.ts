// Shared materials: one vertex-coloured flat Lambert for everything, an occlusion
// dissolve (copied from back-stack addOcclusion) and a wind sway for trees.
import * as THREE from 'three';

export const GLOBAL = {
  uTime: { value: 0 },
  uWind: { value: 1 },
  /** 0..1 rain wetness of the field soil (M2 sky). */
  uRainWet: { value: 0 },
};

/** Vehicle + camera so buildings and trees between them dissolve. */
export const occludeUniforms = {
  uPlayer: { value: new THREE.Vector3() },
  uCam: { value: new THREE.Vector3() },
};

export function addOcclusion(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.uniforms.uPlayer = occludeUniforms.uPlayer;
  sh.uniforms.uCam = occludeUniforms.uCam;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vOccWp;')
    .replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n#ifdef USE_INSTANCING\nvOccWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvOccWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif',
    );
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uPlayer;\nuniform vec3 uCam;\nvarying vec3 vOccWp;')
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      {
        vec3 seg = uCam - uPlayer;
        float segL = length(seg);
        vec3 dir = seg / segL;
        float t = dot(vOccWp - uPlayer, dir);
        if (t > 1.2 && t < segL && vOccWp.y > 0.6) {
          float d = length(vOccWp - (uPlayer + dir * t));
          float r = 2.6 + t * 0.08;
          float gone = smoothstep(r, r * 0.55, d) * 0.85;
          vec2 g = floor(gl_FragCoord.xy);
          float dither = fract(dot(g, vec2(0.5, 0.25)) + fract(g.y * 0.5) * 0.5);
          if (dither < gone) discard;
        }
      }`,
    );
}

function lambert(opts: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts });
}

/** Trees sway with the wind; the trunk base stays put. */
function addSway(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.uniforms.uTime = GLOBAL.uTime;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    #ifdef USE_INSTANCING
    float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
    float sw = max(0.0, transformed.y - 1.2) * 0.035;
    transformed.x += sin(uTime * 1.6 + ph) * sw;
    transformed.z += cos(uTime * 1.3 + ph) * sw * 0.6;
    #endif`,
  );
}

const std = lambert();
const occl = lambert();
occl.onBeforeCompile = addOcclusion;
occl.customProgramCacheKey = () => 'occl';
const tree = lambert();
tree.onBeforeCompile = (sh) => {
  addSway(sh);
  addOcclusion(sh);
};
tree.customProgramCacheKey = () => 'tree';

/**
 * The occlusion material plus a whole-mesh fade: `fade.value` 0..1 dithers away
 * everything above `above` m (the footing stays solid). For big buildings that sit
 * beside the camera line rather than on it (the tall Grain Silo at its pad).
 */
export function occlFade(above: number): { mat: THREE.MeshLambertMaterial; fade: { value: number } } {
  const fade = { value: 0 };
  const m = lambert();
  m.onBeforeCompile = (sh) => {
    addOcclusion(sh);
    sh.uniforms.uFade = fade;
    sh.fragmentShader = sh.fragmentShader.replace('uniform vec3 uCam;', 'uniform vec3 uCam;\nuniform float uFade;').replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      if (uFade > 0.0 && vOccWp.y > ${above.toFixed(2)}) {
        vec2 g2 = floor(gl_FragCoord.xy);
        float dz = fract(dot(g2, vec2(0.5, 0.25)) + fract(g2.y * 0.5) * 0.5);
        if (dz < uFade * 0.8) discard;
      }`,
    );
  };
  m.customProgramCacheKey = () => 'occlFade' + above;
  return { mat: m, fade };
}

export const MAT = {
  /** Vehicles, props, particles. */
  std,
  /** Buildings and static world batch (dissolve between camera and vehicle). */
  occl,
  tree,
  water: new THREE.MeshLambertMaterial({ color: 0x5cc4e8, transparent: true, opacity: 0.85 }),
};
