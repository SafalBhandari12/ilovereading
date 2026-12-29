/* global Buffer, btoa, console, document, performance, URL */
// Paints the scene pictures of the reader. All artwork is made by the code in scripts/scenes-art.
// Usage: node scripts/scenes-render.mjs [scene ...] [--draft folder]
// A draft is a PNG of half the size, for looking at while changing the code.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { chromium } from '@playwright/test';

const shapes = { wide: [1920, 1200], tall: [900, 1620] };
const scenes = ['rain', 'library', 'forest', 'midnight'];
/** Largest file in bytes. A scene with both shapes and its preview stays below 150 kB. */
const budget = { wide: 93_000, tall: 49_000 };
const { values: { draft }, positionals } = parseArgs({ allowPositionals: true, options: { draft: { type: 'string' } } });
const names = positionals.length > 0 ? positionals : scenes;
const output = draft ?? fileURLToPath(new URL('../apps/web/src/scenes/art', import.meta.url));
await mkdir(output, { recursive: true });

/** Traces the library in bands of rows, on half of the processor's threads. */
async function traceLibrary(width, height, isTall) {
  const pixels = Buffer.alloc(width * height * 4);
  const workerData = { width, height, isTall, samples: draft ? 4 : 16 };
  const rows = 16;
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scenes-art/library-trace.js', import.meta.url), { workerData });
    const send = () => {
      if (next >= height) { resolve(worker.terminate()); return; }
      worker.postMessage({ from: next, to: Math.min(height, next + rows) });
      next += rows;
    };
    worker.on('error', reject);
    worker.on('message', (band) => { pixels.set(band.pixels, band.from * width * 4); send(); });
    send();
  })));
  return pixels;
}

const browser = await chromium.launch({ args: ['--disable-gpu'] });
const page = await browser.newPage();
page.setDefaultTimeout(0);
page.on('console', (message) => console.log(message.text()));
page.on('pageerror', (error) => console.error(error));
await page.route('http://art.local/**', async (route) => {
  const { pathname, searchParams } = new URL(route.request().url());
  if (pathname === '/library-pixels') {
    const pixels = await traceLibrary(Number(searchParams.get('width')), Number(searchParams.get('height')), searchParams.get('tall') === 'true');
    return route.fulfill({ contentType: 'application/octet-stream', body: pixels });
  }
  if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Scenes</title>' });
  const body = await readFile(new URL(`./scenes-art/${pathname.slice(1)}`, import.meta.url), 'utf8');
  return route.fulfill({ contentType: 'text/javascript', body });
});
await page.goto('http://art.local/');

for (const name of names) {
  for (const [shape, size] of Object.entries(shapes)) {
    const started = performance.now();
    const [width, height] = draft ? size.map((side) => side / 2) : size;
    const files = await page.evaluate(async ([name, width, height, isTall, budget, isDraft]) => {
      const { paint } = await import(`/${name}.js`);
      const canvas = await paint(width, height, isTall);
      const encode = async (source, type, quality) => {
        const blob = await new Promise((resolve) => { source.toBlob(resolve, type, quality); });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let text = '';
        for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
        return btoa(text);
      };
      if (isDraft) return { picture: await encode(canvas, 'image/png') };
      const small = document.createElement('canvas');
      small.width = 320; small.height = 200;
      const context = small.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(canvas, 0, 0, 320, 200);
      let quality = 0.86;
      let picture = await encode(canvas, 'image/webp', quality);
      while (picture.length * 0.75 > budget) picture = await encode(canvas, 'image/webp', quality -= 0.03);
      return { quality, picture, small: isTall ? null : await encode(small, 'image/webp', 0.72) };
    }, [name, width, height, shape === 'tall', budget[shape], Boolean(draft)]);
    const write = async (file, data) => {
      const bytes = Buffer.from(data, 'base64');
      await writeFile(`${output}/${file}`, bytes);
      console.log(`${file}: ${(bytes.length / 1000).toFixed(1)} kB, ${((performance.now() - started) / 1000).toFixed(1)} s`);
    };
    if (files.quality) console.log(`${name} ${shape}: quality ${files.quality.toFixed(2)}`);
    await write(`${name}-${shape}.${draft ? 'png' : 'webp'}`, files.picture);
    if (files.small) await write(`${name}-small.webp`, files.small);
  }
}
await browser.close();
