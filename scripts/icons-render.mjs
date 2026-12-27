/* global URL */
// Draws the PNG icons from apps/web/public/icons/icon.svg, the only source of the icon.
// Usage: node scripts/icons-render.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const folder = fileURLToPath(new URL('../apps/web/public/icons/', import.meta.url));
const svg = await readFile(`${folder}icon.svg`, 'utf8');
// Systems cut their own shape out of these, so the ground fills the square. A maskable icon may lose
// everything outside of a circle with 80% of its width.
const square = svg.replace(' rx="14"', '');
const shrunk = square.replace('viewBox="0 0 64 64"', 'viewBox="-8 -8 80 80"').replace('<rect ', '<rect x="-8" y="-8" ').replace('width="64" height="64"', 'width="80" height="80"');
const icons = [
  { name: 'icon-192.png', size: 192, source: svg },
  { name: 'icon-512.png', size: 512, source: svg },
  { name: 'maskable-512.png', size: 512, source: shrunk },
  { name: 'apple-touch-icon.png', size: 180, source: square },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { name, size, source } of icons) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  await page.screenshot({ path: folder + name, omitBackground: true });
}
await browser.close();
