/* global console, navigator, process, window */
// Measures the library search with made-up books, see docs/adr/0016-search-index.md.
// Usage: node scripts/search-measure.mjs [books] [pages per book] [slowdown of the processor]
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { serveSearchDemo } from '../apps/web/src/search/demo/serve.ts';

const [books = 50, pages = 280, slowdown = 1] = process.argv.slice(2).map(Number);
const folder = await mkdtemp(join(tmpdir(), 'reader-search-'));
const server = await serveSearchDemo(folder);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => 'searchDemo' in window);
  const added = Date.now();
  await page.evaluate(([count, length]) => window.searchDemo.addIndexed(count, length), [books, pages]);
  console.log(`${books} books of ${pages} pages indexed in ${((Date.now() - added) / 1000).toFixed(1)} s`);
  const { usage } = await page.evaluate(() => navigator.storage.estimate());
  console.log(`Storage in use: ${(usage / 1e6).toFixed(1)} MB`);
  // A new page has nothing in memory.
  await page.reload();
  await page.waitForFunction(() => 'searchDemo' in window);
  if (slowdown > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slowdown });
  for (const input of ['bacade', 'bacade', 'the', 'ba', 'mo the', '"of the"', '"in the" ba re', 'zzzz']) {
    const times = [];
    let last;
    for (let run = 0; run < (input === 'bacade' ? 1 : 15); run += 1) {
      last = await page.evaluate((text) => window.searchDemo.measure(text), input);
      times.push(last.ms);
    }
    times.sort((a, b) => a - b);
    const at = (share) => times[Math.min(times.length - 1, Math.floor(times.length * share))].toFixed(0);
    console.log(`${input.padEnd(18)} p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, ${last.total} results in ${last.books} books`);
  }
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true, force: true });
}
