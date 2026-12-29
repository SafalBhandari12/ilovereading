// Measures the finished app in Chromium against the targets of docs/TESTING.md, and prints a table.
// Usage: node scripts/measure-app.mjs [folder of the build] [landing|open|turns|words|marks|offline|large ...]
// Without names everything but "large" is measured. "large" writes and copies about 500 MB and removes it again.
// The numbers are for this machine only. The load of the machine stands beside each of them.
/* global process, console, URL, window, document, performance, navigator, requestAnimationFrame, setTimeout, setInterval, MutationObserver, PerformanceObserver, indexedDB */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm, statfs } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { generate, largePdfDirectory } from './large-pdf.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [folder = 'dist', ...wanted] = process.argv.slice(2);
const port = Number(process.env.MEASURE_PORT ?? 4338);
const origin = `http://127.0.0.1:${port}`;
const novel = join(root, 'apps/web/public/fixtures/novel.pdf');
/** Each line is printed when it is known, so that a run that is stopped was not for nothing. */
const print = (row) => console.log(`| ${row.join(' | ')} |`);
/** More than this share of the processor in use before a measurement makes its numbers doubtful. */
const quiet = 0.25;

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The share of the processor that was busy during half a second in which this script does nothing. */
async function load() {
  const total = () => cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, all: sum.all + Object.values(times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
  const before = total();
  await pause(500);
  const after = total();
  return 1 - (after.idle - before.idle) / (after.all - before.all);
}

function add(what, target, times, { unit = 'ms', under, busy, note = '' }) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  const isMet = under === undefined ? '' : at(0.95) < under ? 'yes' : at(0.5) < under ? 'not always' : 'no';
  print([what, target, `${Math.round(at(0.5))} ${unit}`, `${Math.round(at(0.95))} ${unit}`, String(times.length), isMet, `${Math.round(busy * 100)}%${busy > quiet ? ' (under load)' : ''}`, note]);
}

async function repeat(count, run) {
  const times = [];
  for (let round = 0; round < count; round += 1) times.push(await run(round));
  return times;
}

/** Runs in the page: resolves with the time until `selector` is there and shows `text`. */
async function untilShown({ selector, text, action }) {
  const isThere = () => [...document.querySelectorAll(selector)].some((element) => element.checkVisibility() && (!text || element.textContent.includes(text)));
  const started = performance.now();
  if (action) document.querySelector(action).click();
  while (!isThere()) await new Promise((next) => { requestAnimationFrame(next); });
  return performance.now() - started;
}

async function newPage(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: origin, ...options });
  return { context, page: await context.newPage() };
}

const bookText = '.reflow-page:not([inert]) [data-block-id]';

async function addNovel(page) {
  await page.goto('/app#library');
  await page.getByLabel('Add PDFs').setInputFiles(novel);
  await page.getByRole('list', { name: 'All books' }).getByRole('listitem').first().waitFor();
  await page.waitForFunction(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((done) => { open.onsuccess = done; });
    const books = open.result.transaction('books').objectStore('books').getAll();
    await new Promise((done) => { books.onsuccess = done; });
    open.result.close();
    return books.result.length > 0 && books.result.every(({ pageCount, text }) => pageCount && text.savedPages === pageCount);
  }, undefined, { polling: 500, timeout: 60_000 });
}

async function openNovel(page) {
  await page.getByRole('list', { name: 'All books' }).getByRole('heading').getByRole('link').first().click();
  const read = page.getByRole('button', { name: /^Read as a book/ });
  await page.locator(bookText).first().or(read).first().waitFor();
  if (await read.isVisible()) await read.click();
  await page.locator(bookText).first().waitFor();
}

const sections = {
  /** A cold visit. "Slow 4G" and a processor four times slower are what Lighthouse uses for a phone. */
  async landing(browser, busy) {
    const visit = (isSlow) => async () => {
      const { context, page } = await newPage(browser, isSlow ? { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true } : {});
      if (isSlow) {
        const session = await context.newCDPSession(page);
        await session.send('Network.enable');
        await session.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
        await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      }
      await page.addInitScript(() => { new PerformanceObserver((list) => { window.largest = list.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); });
      await page.goto('/', { waitUntil: 'networkidle' });
      await pause(300);
      const time = await page.evaluate(() => window.largest);
      await context.close();
      return time;
    };
    add('Landing page, largest part shown', '< 2.5 s', await repeat(5, visit(false)), { under: 2500, busy, note: 'no limits, nothing saved' });
    add('Landing page on a slow phone', '< 2.5 s', await repeat(3, visit(true)), { under: 2500, busy, note: '1.6 Mbit/s, 150 ms, processor 4x slower' });
  },

  async open(browser, busy) {
    const first = await repeat(4, async () => {
      const { context, page } = await newPage(browser);
      await page.goto('/app#library');
      const input = page.getByLabel('Add PDFs');
      await input.waitFor({ state: 'attached' });
      const started = performance.now();
      await input.setInputFiles(novel);
      await page.getByRole('link', { name: /^Open / }).click();
      await page.locator('canvas[data-drawn], .reflow-page:not([inert]) [data-block-id]').first().waitFor();
      const time = performance.now() - started;
      await context.close();
      return time;
    });
    add('New PDF of 13 pages, first page', '< 3 s', first, { under: 3000, busy, note: 'with copy and check, opened from the library' });

    const { context, page } = await newPage(browser);
    await addNovel(page);
    await openNovel(page);
    const address = page.url();
    const again = await repeat(5, async () => {
      await page.goto('about:blank');
      const started = performance.now();
      await page.goto(address, { waitUntil: 'commit' });
      await page.locator(bookText).first().waitFor();
      return performance.now() - started;
    });
    add('Start of the app into a known book', '< 2 s', again, { under: 2000, busy, note: 'files from the browser cache' });
    await context.close();
  },

  async turns(browser, busy) {
    const { context, page } = await newPage(browser);
    await addNovel(page);
    await openNovel(page);
    await pause(1000);
    const frames = [];
    for (let turn = 0; turn < 8; turn += 1) {
      frames.push(...await page.evaluate(async (label) => {
        const button = [...document.querySelectorAll('button')].find((element) => element.checkVisibility() && (element.getAttribute('aria-label') ?? element.textContent).trim() === label);
        const times = [];
        let last = await new Promise((next) => { requestAnimationFrame(next); });
        button.click();
        const end = performance.now() + 2000;
        let wasTurning = false;
        while (performance.now() < end) {
          const now = await new Promise((next) => { requestAnimationFrame(next); });
          const isTurning = document.querySelector('.reflow-book[data-turning]') !== null;
          if (wasTurning || isTurning) times.push(now - last);
          if (wasTurning && !isTurning) break;
          wasTurning = isTurning;
          last = now;
        }
        return times;
      }, turn < 4 ? 'Next' : 'Previous'));
      await pause(300);
    }
    const late = frames.filter((time) => time > 25).length;
    add('Page turn, time of a frame', '16.7 ms (60 a second)', frames, { under: 20, busy, note: `${late} of ${frames.length} frames late, without a graphics card` });
    await context.close();
  },

  async words(browser, busy) {
    const { context, page } = await newPage(browser);
    await page.goto('/app#settings/packs');
    const save = page.getByRole('button', { name: 'Save on this device' }).first();
    await save.click();
    await page.getByText('On this device', { exact: true }).first().waitFor({ timeout: 60_000 });
    await page.goto('/app#dictionary');
    const field = page.getByLabel('Word', { exact: true });
    const lookups = [];
    for (const word of ['river', 'lamp', 'bridge', 'winter', 'station', 'harbour', 'letter', 'garden', 'window', 'evening']) {
      await field.fill(word);
      lookups.push(await page.evaluate(untilShown, { selector: 'h3', text: word, action: 'form button[type=submit], form button' }));
    }
    add('Dictionary, first lookup of a word', '< 200 ms', lookups, { under: 200, busy, note: 'dictionary saved' });

    await addNovel(page);
    await openNovel(page);
    await page.getByRole('navigation', { name: 'Reading tools' }).getByRole('button', { name: /^Search/ }).click();
    const search = page.getByRole('searchbox').last();
    await search.waitFor();
    const searches = [];
    for (const word of ['harbour', 'lamp', 'night', 'water', 'street', 'morning']) {
      await search.fill('');
      await pause(400);
      const shown = page.evaluate(untilShown, { selector: 'mark', text: '', action: undefined });
      const started = performance.now();
      await search.fill(word);
      await Promise.race([shown, page.getByText('No results').first().waitFor()]);
      searches.push(performance.now() - started);
    }
    add('Search in the open book', '< 500 ms', searches, { under: 500, busy, note: '13 pages. For libraries see scripts/search-measure.mjs' });
    await context.close();
  },

  async marks(browser, busy) {
    const { context, page } = await newPage(browser);
    await addNovel(page);
    await openNovel(page);
    await pause(800);
    const [shown, saved] = [[], []];
    for (let round = 0; round < 6; round += 1) {
      const result = await page.evaluate(async (at) => {
        const nodes = [...document.querySelectorAll('.reflow-page:not([inert]) [data-block-id]')].flatMap((block) => [...block.childNodes]).filter((node) => node.nodeType === 3 && node.data.length > 60);
        const node = nodes[at % nodes.length];
        const from = 2 + Math.floor(at / nodes.length) * 14;
        window.getSelection().setBaseAndExtent(node, from, node, from + 10);
        document.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true }));
        const button = () => [...document.querySelectorAll('[role=toolbar] button')].find((element) => element.textContent.trim() === 'Highlight');
        for (let wait = 0; !button() && wait < 120; wait += 1) await new Promise((next) => { requestAnimationFrame(next); });
        if (!button()) return null;
        const open = indexedDB.open('reader-library');
        await new Promise((done) => { open.onsuccess = done; });
        const count = async () => {
          const request = open.result.transaction('annotations').objectStore('annotations').count();
          await new Promise((done) => { request.onsuccess = done; });
          return request.result;
        };
        const [records, marks] = [await count(), document.querySelectorAll('mark').length];
        const started = performance.now();
        button().click();
        let shownAt;
        const seen = new MutationObserver(() => { if (document.querySelectorAll('mark').length > marks) shownAt ??= performance.now() - started; });
        seen.observe(document.body, { subtree: true, childList: true });
        while (await count() === records) { /* The count itself waits for the transaction. */ }
        const savedAt = performance.now() - started;
        while (shownAt === undefined && performance.now() - started < 3000) await new Promise((next) => { requestAnimationFrame(next); });
        open.result.close();
        return { shownAt: shownAt ?? 3000, savedAt };
      }, round);
      if (result) { shown.push(result.shownAt); saved.push(result.savedAt); }
      await page.keyboard.press('Escape');
      await pause(300);
    }
    if (shown.length === 0) throw new Error('No text could be selected.');
    add('Highlight, shown', 'immediate', shown, { under: 100, busy, note: '"immediate" read as 100 ms' });
    add('Highlight, stored on disk', 'immediate', saved, { busy, note: 'strict transaction' });
    await context.close();
  },

  async offline(browser, busy) {
    const { context, page } = await newPage(browser);
    await addNovel(page);
    await openNovel(page);
    const address = page.url();
    await page.goto('/app#settings/offline');
    await page.getByRole('button', { name: 'Save for offline use' }).click();
    await page.getByText(/^Ready to use offline\./).first().waitFor({ timeout: 90_000 });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    const start = (to, selector) => async () => {
      await page.goto('about:blank');
      const started = performance.now();
      await page.goto(to, { waitUntil: 'commit' });
      await page.locator(selector).first().waitFor();
      return performance.now() - started;
    };
    add('Offline, start of the library', '< 2 s', await repeat(5, start('/app#library', 'ul h3, li h3, li h4')), { under: 2000, busy, note: 'new page, files from the offline store' });
    add('Offline, start into a known book', '< 2 s', await repeat(5, start(address, bookText)), { under: 2000, busy, note: 'new page, files from the offline store' });
    await context.close();
  },

  async large(browser, busy) {
    const { bavail, bsize } = await statfs(root);
    if (bavail * bsize < 3e9) throw new Error('Less than 3 GB are free. The large files are not written.');
    for (const [name, what] of [['size', '250 MB, 50 pages'], ['pages', '1,000 pages, 3 MB']]) {
      const path = join(largePdfDirectory, `${name}.pdf`);
      const wasThere = existsSync(path);
      if (!wasThere) await generate(name);
      const { context, page } = await newPage(browser);
      try {
        await page.goto('/app#library');
        const input = page.getByLabel('Add PDFs');
        await input.waitFor({ state: 'attached' });
        await page.evaluate(() => {
          window.longest = 0;
          let last = performance.now();
          setInterval(() => { const now = performance.now(); window.longest = Math.max(window.longest, now - last - 50); last = now; }, 50);
        });
        const started = performance.now();
        await input.setInputFiles(path);
        await page.getByRole('link', { name: /^Open / }).click({ timeout: 300_000 });
        await page.locator('canvas[data-drawn], .reflow-page:not([inert]) [data-block-id]').first().waitFor({ timeout: 300_000 });
        add(`${what}, first page`, 'no freeze', [performance.now() - started], { busy, note: 'with copy and check' });
        await pause(5000);
        const session = await context.newCDPSession(page);
        const { usedSize } = await session.send('Runtime.getHeapUsage');
        add(`${what}, longest time without an answer`, 'no freeze', [await page.evaluate(() => window.longest)], { busy, under: 500, note: `memory of scripts ${Math.round(usedSize / 1e6)} MB, while text is prepared` });
      } finally {
        await context.close();
        if (!wasThere) await rm(path, { force: true });
      }
    }
  },
};

const names = wanted.length > 0 ? wanted : Object.keys(sections).filter((name) => name !== 'large');
for (const name of names) if (!sections[name]) throw new Error(`There is no measurement "${name}". Known: ${Object.keys(sections).join(', ')}.`);

const server = spawn(process.execPath, [join(root, 'scripts/serve.mjs'), String(port), resolve(root, 'apps/web', folder)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ready, failed) => { server.stdout.once('data', ready); server.once('exit', () => failed(new Error('The build could not be served.'))); });
const browser = await chromium.launch();
try {
  console.log(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, ${platform()} ${release()}, ${cpus()[0]?.model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB memory`);
  console.log(`Chromium ${browser.version()} without a window, build in ${folder}, served on this machine without compression\n`);
  const head = ['What', 'Target', 'p50', 'p95', 'Runs', 'Met', 'Processor busy before', 'Conditions'];
  print(head);
  print(head.map(() => '---'));
  for (const name of names) {
    const busy = await load();
    await sections[name](browser, busy).catch((error) => print([name, '', 'failed', '', '', 'no', `${Math.round(busy * 100)}%`, String(error.message).split('\n')[0]]));
  }
} finally {
  await browser.close();
  server.kill();
}
