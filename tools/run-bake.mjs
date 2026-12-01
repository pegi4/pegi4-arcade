// node tools/run-bake.mjs <port> <targetTris>
import fs from 'node:fs';
import { chromium } from 'playwright-core';
const [port = '5199', tris = '900'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => console.log('[page]', m.text()));
await page.goto(`http://127.0.0.1:${port}/tools/bake.html`);
await page.waitForFunction(() => window.bake, null, { timeout: 30000 });
const r = await page.evaluate((t) => window.bake(t), +tris);
fs.writeFileSync('public/models/robot.bin', Buffer.from(r.b64, 'base64'));
console.log(JSON.stringify(r.info));
await browser.close();
