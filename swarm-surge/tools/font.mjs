// Convert the bundled Baloo 2 ExtraBold (OFL) into a three.js typeface JSON
// holding only the glyphs the in-world signs need.
import fs from 'node:fs';
import opentype from 'opentype.js';
const buf = fs.readFileSync('node_modules/@fontsource/baloo-2/files/baloo-2-latin-800-normal.woff');
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const chars = '0123456789+-−×÷xX%.,LEVBOSFINH ';
const scale = 1000 / font.unitsPerEm;
const glyphs = {};
for (const ch of chars) {
  const g = font.charToGlyph(ch);
  if (!g || g.index === 0) { console.warn('missing', ch); continue; }
  const p = g.getPath(0, 0, 1000);
  // opentype path y is down (screen); typeface wants y up
  const o = [];
  for (const c of p.commands) {
    if (c.type === 'M') o.push('m', r(c.x), r(-c.y));
    else if (c.type === 'L') o.push('l', r(c.x), r(-c.y));
    else if (c.type === 'Q') o.push('q', r(c.x), r(-c.y), r(c.x1), r(-c.y1));
    else if (c.type === 'C') o.push('b', r(c.x), r(-c.y), r(c.x1), r(-c.y1), r(c.x2), r(-c.y2));
  }
  const bb = g.getBoundingBox();
  glyphs[ch] = { ha: Math.round(g.advanceWidth * scale), x_min: Math.round(bb.x1 * scale), x_max: Math.round(bb.x2 * scale), o: o.join(' ') };
}
function r(v) { return Math.round(v * 10) / 10; }
const out = {
  glyphs,
  familyName: 'Baloo 2',
  ascender: Math.round(font.ascender * scale),
  descender: Math.round(font.descender * scale),
  underlinePosition: -100,
  underlineThickness: 50,
  boundingBox: { yMin: Math.round(font.tables.head.yMin * scale), xMin: Math.round(font.tables.head.xMin * scale), yMax: Math.round(font.tables.head.yMax * scale), xMax: Math.round(font.tables.head.xMax * scale) },
  resolution: 1000,
  original_font_information: { format: 0, copyright: 'Baloo 2 (SIL OFL 1.1)' },
};
fs.writeFileSync('src/game/assets/baloo.typeface.json', JSON.stringify(out));
console.log('glyphs', Object.keys(glyphs).join(''), 'bytes', JSON.stringify(out).length);
