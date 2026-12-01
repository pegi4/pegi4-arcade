// Chunky extruded 3D numbers for gates, blocks, barricades and the ladder.
// Glyphs come from Baloo 2 ExtraBold (tools/font.mjs); each glyph is extruded
// once and cached, so changing a number only swaps child meshes.
import * as THREE from 'three';
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import typeface from './assets/baloo.typeface.json';

let FONT: Font | null = null;
const GLYPHS = new Map<string, { geo: THREE.BufferGeometry; adv: number }>();

function font(): Font {
  FONT ??= new FontLoader().parse(typeface as unknown as Parameters<FontLoader['parse']>[0]);
  return FONT;
}

function glyph(ch: string): { geo: THREE.BufferGeometry; adv: number } {
  let g = GLYPHS.get(ch);
  if (g) return g;
  const f = font();
  const data = (f.data as { glyphs: Record<string, { ha: number }>; resolution: number }).glyphs[ch];
  const adv = data ? data.ha / 1000 : 0.5;
  let geo: THREE.BufferGeometry;
  if (ch === ' ' || !data) geo = new THREE.BufferGeometry();
  else {
    geo = new TextGeometry(ch, { font: f, size: 1, depth: 0.22, curveSegments: 4, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.035, bevelSegments: 2 });
    geo.computeVertexNormals();
  }
  geo.userData.glyph = true;
  g = { geo, adv };
  GLYPHS.set(ch, g);
  return g;
}

/** Text glyphs that Baloo's subset lacks are mapped to ones it has. */
function norm(text: string): string {
  return text.replace(/x/g, '×');
}

export class Text3D extends THREE.Group {
  private text = '';
  private meshes: THREE.Mesh[] = [];
  width = 0;

  constructor(
    public material: THREE.Material,
    public size = 1,
    text = '',
  ) {
    super();
    if (text) this.set(text);
  }

  set(text: string): void {
    text = norm(text);
    if (text === this.text) return;
    this.text = text;
    const chars = [...text];
    while (this.meshes.length < chars.length) {
      const m = new THREE.Mesh(undefined, this.material);
      m.castShadow = true;
      this.meshes.push(m);
      this.add(m);
    }
    let x = 0;
    const tracking = -0.02;
    chars.forEach((ch, i) => {
      const g = glyph(ch);
      const m = this.meshes[i];
      m.geometry = g.geo;
      m.visible = true;
      m.position.set(x * this.size, -0.36 * this.size, 0);
      m.scale.setScalar(this.size);
      x += g.adv + tracking;
    });
    for (let i = chars.length; i < this.meshes.length; i++) this.meshes[i].visible = false;
    this.width = x * this.size;
    // centre horizontally
    for (let i = 0; i < chars.length; i++) this.meshes[i].position.x -= this.width / 2;
  }
}
