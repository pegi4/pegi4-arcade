// What the Grand Offering looks like: the statue gets its gold from the feet up,
// and every good has its block in the ring around it.
import * as THREE from 'three';
import { ITEM_HEIGHT, type CarryType } from '../config';
import { OFFER } from '../trials';
import type { ItemRenderer } from './items';

/** The ring of blocks around the plinth. */
export const RING = { r: 2.5, top: 0.3 };
/** The statue is turned by this much (so its ring is too). */
const TURN = Math.PI / 4;

export const ringAngle = (i: number) => (i / OFFER.length) * Math.PI * 2;

/** At most this many items lie on one block. */
const MOST = 4;
const LYING = new Set<CarryType>(['log', 'plank', 'fish', 'goldbar', 'brick']);

/** Draws what has been delivered (`share`: 0 … 1 of a good). */
export function offeringRing(items: ItemRenderer, x: number, z: number, share: (t: CarryType) => number, time: number): void {
  for (let i = 0; i < OFFER.length; i++) {
    const t = OFFER[i].t;
    const k = share(t);
    if (k <= 0) continue;
    const a = ringAngle(i) - TURN;
    const n = k >= 1 ? MOST : 1 + Math.floor(k * (MOST - 1));
    const px = x + Math.cos(a) * RING.r;
    const pz = z + Math.sin(a) * RING.r;
    const done = k >= 1 ? Math.sin(time * 2 + i) * 0.03 + 0.03 : 0;
    let y = RING.top + done;
    for (let j = 0; j < n; j++) {
      y += ITEM_HEIGHT[t] * (j ? 0.5 : 0.42);
      items.push(t, px, y, pz, 0, -a + (LYING.has(t) ? Math.PI / 2 : 0) + j * 0.35 + (k >= 1 ? time * 0.4 : 0), 0, 0.82);
      y += ITEM_HEIGHT[t] * 0.42;
    }
  }
}

/** Gold up to a height; bare stone above it. `glow`: it shines by itself. */
export function gildedMaterial(): { material: THREE.MeshLambertMaterial; gild: { value: number }; glow: { value: number } } {
  const gild = { value: 1 };
  const glow = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: new THREE.Color(0x5a3a00) });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uGild = gild;
    sh.uniforms.uGlow = glow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHigh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHigh = position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;\nuniform float uGild;\nuniform float uGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float bare = smoothstep(uGild - 0.03, uGild + 0.03, vHigh);
        float lum = dot(diffuseColor.rgb, vec3(0.35, 0.5, 0.15));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.63, 0.68) * (0.55 + lum * 0.5), bare);
        totalEmissiveRadiance *= 1.0 - bare;
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.2) * ((1.0 - smoothstep(0.0, 0.09, abs(vHigh - uGild))) * 0.55 + uGlow * 0.35 * (1.0 - bare));`,
      );
  };
  return { material, gild, glow };
}
