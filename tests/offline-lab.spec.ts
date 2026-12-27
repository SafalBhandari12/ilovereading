import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { build } from 'vite';
import { openAdded, records, shardOf, showBook } from './reader-page';

// The offline setup, repair and updates of the finished app. It is a part of the settings.
const address = '/app#settings/offline';
const section = (page: Page) => page.getByRole('region', { name: 'Offline use' });
const ready = (page: Page) => section(page).getByRole('status').filter({ hasText: /^Ready to use offline\./ });
const problem = (page: Page) => section(page).getByText('Some files saved for offline use are missing or damaged.');

async function saveForOffline(page: Page, url = address) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Save for offline use' }).click();
  await expect(ready(page)).toBeVisible({ timeout: 40_000 });
}

/** Changes one cached file, and only that one. Damage keeps the length, so no size check can find it. */
function changeCachedFile(page: Page, path: string, action: 'damage' | 'delete' | 'read') {
  return page.evaluate(async ({ path, action }) => {
    const name = (await caches.keys()).find((key) => key.startsWith('reader-lab-'));
    if (!name) throw new Error('Nothing is saved for offline use.');
    const cache = await caches.open(name);
    // Writing a file moves it to the end, so the first match has to be picked by name.
    const [url] = (await cache.keys()).map((request) => request.url).filter((url) => url.includes(path)).sort();
    const stored = url && await cache.match(url);
    if (!url || !stored) throw new Error(`${path} is not saved.`);
    const bytes = new Uint8Array(await stored.arrayBuffer());
    const middle = Math.floor(bytes.length / 2);
    if (action === 'delete') await cache.delete(url);
    if (action === 'damage') {
      bytes[middle] = (bytes[middle] ?? 0) ^ 0xff;
      await cache.put(url, new Response(bytes, { headers: stored.headers }));
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return { files: (await cache.keys()).length, size: bytes.length, sha256: Array.from(digest).join() };
  }, { path, action });
}

test('starts without a connection after a restart of the browser, and prepares a new digital and a new scanned PDF', async ({
  playwright, baseURL,
}, testInfo) => {
  test.setTimeout(180_000);
  if (!baseURL) throw new Error("The offline test requires a preview URL.");
  // Cache Storage nests deeply. A profile under the checkout can exceed the
  // Windows path limit, which makes every cache write fail.
  const profile = await mkdtemp(join(tmpdir(), 'reader-'));
  const launch = () => playwright.chromium.launchPersistentContext(profile, {
    ...(testInfo.project.use.launchOptions ?? {}),
    baseURL,
  });

  const online = await launch();
  try {
    const page = await online.newPage();
    await saveForOffline(page);
  } finally {
    await online.close();
  }

  const offline = await launch();
  try {
    await offline.setOffline(true);
    const page = await offline.newPage();
    await page.goto(address);
    await expect(ready(page)).toBeVisible({ timeout: 40_000 });
    // Checking needs no connection as long as every file is intact.
    await page.getByRole('button', { name: 'Check and repair' }).click();
    await expect(ready(page)).toBeVisible({ timeout: 40_000 });
    await expect(page.evaluate(async () => {
      try {
        await fetch('/offline-network-probe', { cache: 'no-store' });
        return false;
      } catch {
        return true;
      }
    })).resolves.toBe(true);

    // Bytes that no earlier visit has seen.
    const fresh = async (name: string) => Buffer.concat([
      await readFile(new URL(`../apps/web/public/fixtures/${name}`, import.meta.url)), Buffer.from('% Offline test copy\n'),
    ]);
    await page.goto('/app#library');
    await page.locator('input[type="file"]').first().setInputFiles([
      { name: 'private digital.pdf', mimeType: 'application/pdf', buffer: await fresh('single-column.pdf') },
      { name: 'private scan.pdf', mimeType: 'application/pdf', buffer: await fresh('clean-scan.pdf') },
    ]);
    const textOf = async (name: string) => {
      const book = (await records<{ id: string; name: string }>(page, 'books')).find((stored) => stored.name === name);
      const pages = await records<{ bookId: string; page: { runs: { text: string }[] } }>(page, 'pages');
      return pages.filter(({ bookId }) => bookId === book?.id).flatMap(({ page: { runs } }) => runs.map(({ text }) => text)).join(' ');
    };
    await expect.poll(() => textOf('private digital.pdf'), { timeout: 60_000 }).toContain('Rain softened the path');
    await expect.poll(() => textOf('private scan.pdf'), { timeout: 90_000 }).toMatch(/THE RIVER IS CALM/);

    await page.goto('/app#dictionary');
    await page.getByRole('searchbox').or(page.getByRole('textbox')).fill('rivers');
    await page.keyboard.press('Enter');
    await expect(page.locator('.dictionary')).toContainText('stream');
  } finally {
    await offline.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
  }
});

test('keeps focus on the setup button from start to finish', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(address);
  await page.getByRole('button', { name: 'Save for offline use' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeFocused();
  await expect(ready(page)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: 'Check and repair' })).toBeFocused();
});

test('detects a missing cached model and repairs it online', async ({ page }) => {
  test.setTimeout(60_000);
  await saveForOffline(page);
  await changeCachedFile(page, 'eng.traineddata', 'delete');
  await page.reload();
  await expect(problem(page)).toBeVisible();
  await expect(ready(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Repair saved files' }).click();
  await expect(ready(page)).toBeVisible({ timeout: 40_000 });
});

for (const path of ['eng.traineddata', '/dictionary/en/shards/']) {
  test(`detects one damaged file and replaces it, ${path}`, async ({ page, context }) => {
    test.setTimeout(60_000);
    await saveForOffline(page);
    const intact = await changeCachedFile(page, path, 'read');
    await changeCachedFile(page, path, 'damage');
    const damaged = await changeCachedFile(page, path, 'read');
    expect(damaged).toMatchObject({ files: intact.files, size: intact.size });
    expect(damaged.sha256).not.toBe(intact.sha256);

    await page.reload();
    await expect(problem(page)).toBeVisible();
    await expect(ready(page)).toHaveCount(0);

    // Without a connection the repair fails, and must not claim otherwise now or after a reload.
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Repair saved files' }).click();
    await expect(page.getByText('Not all files could be saved.')).toBeVisible();
    await page.reload();
    await expect(problem(page)).toBeVisible();

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Repair saved files' }).click();
    await expect(ready(page)).toBeVisible({ timeout: 40_000 });
    expect(await changeCachedFile(page, path, 'read')).toEqual(intact);
    await page.reload();
    await expect(ready(page)).toBeVisible();
  });
}

test('checks again on request and says what it replaced', async ({ page }) => {
  test.setTimeout(60_000);
  await saveForOffline(page);
  await changeCachedFile(page, 'eng.traineddata', 'damage');
  await page.getByRole('button', { name: 'Check and repair' }).click();
  await expect(ready(page)).toHaveText('Ready to use offline. One damaged file was replaced.', { timeout: 40_000 });
  await page.getByRole('button', { name: 'Check and repair' }).click();
  await expect(ready(page)).toHaveText('Ready to use offline. Every file was checked and none is damaged.', { timeout: 40_000 });
});

/** Everything that was asked for from the dictionary since then. */
function dictionaryRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/dictionary/en/')) requests.push(new URL(request.url()).pathname); });
  return requests;
}

async function lookUp(page: Page, word: string) {
  await page.getByLabel('Word', { exact: true }).fill(word);
  await page.keyboard.press('Enter');
}

const headword = (page: Page, word: string) => page.getByRole('heading', { name: word, level: 3, exact: true });

test('the saved dictionary needs no request, also when a hard reload goes past the worker', async ({ page, context }) => {
  test.setTimeout(60_000);
  await saveForOffline(page);
  await page.goto('/app#dictionary');
  const requests = dictionaryRequests(page);
  const browser = await context.newCDPSession(page);
  const isLoaded = page.waitForEvent('load');
  await browser.send('Page.reload', { ignoreCache: true });
  await isLoaded;
  await expect(page.getByLabel('Word', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await lookUp(page, 'river');
  await expect(headword(page, 'river')).toBeVisible();
  await context.setOffline(true);
  await lookUp(page, 'mountain');
  await expect(headword(page, 'mountain')).toBeVisible();
  expect(requests).toEqual([]);
});

test('saving the dictionary again asks the server for every file, whatever is saved for offline use', async ({ page }) => {
  test.setTimeout(120_000);
  await saveForOffline(page);
  const all = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith('reader-lab-'));
    const files = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => url)));
    return files.flat().filter((url) => url.includes('/shards/')).length;
  });
  expect(all).toBeGreaterThan(10);
  await changeCachedFile(page, shardOf('river'), 'damage');
  await page.goto('/app#dictionary');
  const fromServer = new Set<string>();
  page.on('response', (response) => {
    if (response.url().includes('/shards/') && !response.fromServiceWorker()) fromServer.add(new URL(response.url()).pathname);
  });
  await lookUp(page, 'river');
  await page.getByRole('button', { name: /^Save the dictionary again/ }).click();
  await expect(headword(page, 'river')).toBeVisible({ timeout: 60_000 });
  // The damaged one alone would hint at the word.
  expect(fromServer.size).toBe(all);
});

test('a lookup never uses a damaged cached file, and gets a new copy only after a yes', async ({ page, context }) => {
  test.setTimeout(60_000);
  await saveForOffline(page);
  const shard = shardOf('river');
  const intact = await changeCachedFile(page, shard, 'read');
  await changeCachedFile(page, shard, 'damage');
  await page.goto('/app#dictionary');
  const requests = dictionaryRequests(page);
  await lookUp(page, 'river');
  await expect(headword(page, 'The dictionary files are damaged')).toBeVisible();
  await expect(headword(page, 'river')).toHaveCount(0);
  expect(requests).toEqual([]);

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Look up online from now on' }).click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(headword(page, 'river')).toHaveCount(0);

  await context.setOffline(false);
  await retry.click();
  await expect(headword(page, 'river')).toBeVisible();
  await expect.poll(() => changeCachedFile(page, shard, 'read')).toEqual(intact);
});

test('addresses: the app at /app, a page of its own at the root, and nothing else', async ({ page, request, context }) => {
  test.setTimeout(120_000);
  for (const path of ['/', '/app', '/app/', '/app/anything']) expect((await request.get(path)).status(), path).toBe(200);
  for (const path of ['/nothing', '/app/missing.js', '/assets/missing.js', '/dictionary/en/missing.json']) expect((await request.get(path)).status(), path).toBe(404);
  await saveForOffline(page);
  expect((await page.goto('/nothing'))?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'There is no page here' })).toBeVisible();
  for (const [name, target] of [['Open the reader', '/app'], ['start page', '/']] as const) {
    await expect(page.getByRole('main').getByRole('link', { name })).toHaveAttribute('href', target);
  }
  await context.setOffline(true);
  for (const path of ['/app', '/app/', '/app/anything', '/']) expect((await page.goto(path))?.status(), path).toBe(200);
  await expect(page.goto('/nothing')).rejects.toThrow();
});

test.describe('after the app was updated', () => {
  const titles = { old: 'Offline Reader', next: 'Offline Reader, next version' };
  const updateNote = 'A new version of this app is saved too.';
  let folder = '';
  const builds = { old: '', next: '' };

  /** Two real builds that differ in one source file. */
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    folder = await mkdtemp(join(tmpdir(), 'reader-versions-'));
    const root = fileURLToPath(new URL('../apps/web', import.meta.url));
    for (const version of ['old', 'next'] as const) {
      builds[version] = join(folder, version);
      await build({
        root, logLevel: 'error',
        build: { outDir: builds[version], emptyOutDir: true },
        plugins: [{
          name: 'version-name',
          enforce: 'pre',
          transform: (code: string, id: string) => (
            id.replaceAll('\\', '/').endsWith('/src/app-name.ts') ? code.replace(titles.old, titles[version]) : undefined
          ),
        }],
      });
    }
  });

  test.afterAll(async () => { await rm(folder, { recursive: true, force: true, maxRetries: 5 }); });

  /** A web server whose content can be replaced and whose connection can be cut. */
  async function startSite() {
    const types: Record<string, string> = {
      '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.pdf': 'application/pdf',
    };
    const site = {
      version: 'old' as 'old' | 'next',
      /** Answers this many more requests. */
      remaining: Infinity,
      served: [] as string[],
      url: '',
      stop: () => new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
    };
    const server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      // The browser may ask for the worker at any time, so it does not count.
      if (pathname !== '/reader-lab-sw.js' && --site.remaining < 0) {
        request.socket.destroy();
        return;
      }
      const path = pathname === '/' ? '/index.html' : extname(pathname) ? pathname : `${pathname}.html`;
      readFile(join(builds[site.version], path)).then((bytes) => {
        if (pathname !== '/reader-lab-sw.js') site.served.push(pathname);
        response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(bytes);
      }, () => response.writeHead(404).end());
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${address}`;
    return site;
  }

  const title = (page: Page, version: keyof typeof titles) => page.getByRole('heading', { name: titles[version], level: 1, exact: true });
  const savedVersions = (page: Page) => page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith('reader-lab-'));
    return Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).length));
  });
  const scripts = async (version: keyof typeof titles) => (await readdir(join(builds[version], 'assets'))).map((name) => `/assets/${name}`);

  /** The browser takes a moment to notice that the last tab is gone. A tab opened before that keeps the old version. */
  async function openNext(page: Page, url: string) {
    await expect(async () => {
      await page.goto('about:blank');
      await page.waitForTimeout(500);
      await page.goto(url);
      await expect(title(page, 'next')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
  }

  test('each version keeps to its own files until every tab of the old one is closed', async ({ context, page }) => {
    test.setTimeout(120_000);
    const site = await startSite();
    try {
      await saveForOffline(page, site.url);
      const [files] = await savedVersions(page);

      site.version = 'next';
      site.served = [];
      await page.reload();
      await expect(ready(page)).toContainText(updateNote, { timeout: 40_000 });
      await expect(title(page, 'old')).toBeVisible();
      expect(await savedVersions(page)).toEqual([files, files]);
      // Only what the update changed was downloaded.
      const unchanged = new Set(await scripts('old'));
      expect(site.served.filter((path) => !path.startsWith('/assets/') || unchanged.has(path))).toEqual(['/app']);

      // Parts loaded later belong to the old version too, although the server no longer has them.
      const second = await context.newPage();
      await second.goto(site.url);
      await expect(title(second, 'old')).toBeVisible();
      await page.close();
      await second.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dictionary' }).click();
      await expect(second.getByRole('heading', { name: 'Dictionary', level: 2 })).toBeVisible();
      expect(site.served.filter((path) => path.includes('dictionary-panel') && unchanged.has(path))).toEqual([]);
      expect(await savedVersions(second)).toEqual([files, files]);

      await site.stop();
      const third = await context.newPage();
      await second.close();
      await openNext(third, site.url);
      await expect(ready(third)).toHaveText('Ready to use offline.');
      await expect.poll(() => savedVersions(third)).toEqual([files]);
      await third.goto(site.url.replace('settings/offline', 'library'));
      await third.getByRole('button', { name: 'A short novel' }).click();
      await openAdded(third).click();
      await showBook(third);
      await expect(third.getByRole('group', { name: 'Book text' })).toContainText('Lamplighter');
    } finally {
      await site.stop();
    }
  });

  test('an update that is cut off leaves the old version whole and continues later', async ({ page, context }) => {
    test.setTimeout(120_000);
    const site = await startSite();
    try {
      await saveForOffline(page, site.url);
      site.version = 'next';
      site.served = [];
      site.remaining = 2;
      const failed = page.evaluate(async () => {
        const registration = (await navigator.serviceWorker.getRegistration())!;
        const worker = new Promise<ServiceWorker>((resolve) => {
          registration.addEventListener('updatefound', () => resolve(registration.installing!), { once: true });
        });
        await registration.update();
        const installing = await worker;
        return new Promise<string>((resolve) => {
          const look = () => { if (installing.state !== 'installing') resolve(installing.state); };
          installing.addEventListener('statechange', look);
          look();
        });
      });
      expect(await failed).toBe('redundant');
      const arrived = [...site.served];
      expect(arrived).toHaveLength(2);

      // Still without a connection, the old version starts and tells the truth.
      await page.reload();
      await expect(title(page, 'old')).toBeVisible();
      await expect(ready(page)).toHaveText('Ready to use offline.', { timeout: 40_000 });
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dictionary' }).click();
      await expect(page.getByRole('heading', { name: 'Dictionary', level: 2 })).toBeVisible();

      site.remaining = Infinity;
      site.served = [];
      await page.goto(site.url);
      await page.reload();
      await expect(ready(page)).toContainText(updateNote, { timeout: 40_000 });
      expect(site.served.filter((path) => arrived.includes(path))).toEqual([]);

      await site.stop();
      const next = await context.newPage();
      await page.close();
      await openNext(next, site.url);
      await expect(ready(next)).toHaveText('Ready to use offline.', { timeout: 40_000 });
    } finally {
      await site.stop();
    }
  });

  test('an update downloads nothing for somebody who saved nothing', async ({ page }) => {
    test.setTimeout(60_000);
    const site = await startSite();
    try {
      await page.goto(site.url);
      // A setup that lost its connection at once leaves a worker without any file.
      await page.evaluate(async () => {
        await navigator.serviceWorker.register('/reader-lab-sw.js', { updateViaCache: 'none' });
        await navigator.serviceWorker.ready;
      });
      expect(await savedVersions(page)).toEqual([]);
      site.version = 'next';
      site.served = [];
      expect(await page.evaluate(async () => {
        const registration = (await navigator.serviceWorker.getRegistration())!;
        await registration.update();
        const worker = registration.installing ?? registration.waiting;
        await new Promise<void>((resolve) => {
          const look = () => { if (!worker || worker.state !== 'installing') resolve(); };
          worker?.addEventListener('statechange', look);
          look();
        });
        return Boolean(worker);
      })).toBe(true);
      expect(site.served).toEqual([]);
    } finally {
      await site.stop();
    }
  });
});
