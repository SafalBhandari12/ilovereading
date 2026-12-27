import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { build } from 'vite';
import { waitForDetails } from './library-page';
import { fixture, records, shardOf, showBook } from './reader-page';

// The offline setup, repair and updates of the finished app. It is a part of the settings.
const address = '/app#settings/offline';
const section = (page: Page) => page.getByRole('region', { name: 'Offline use' });
const ready = (page: Page) => section(page).getByRole('status').filter({ hasText: /^Ready to use offline\./ });
const problem = (page: Page) => section(page).getByRole('alert');
const button = (page: Page, name: string) => section(page).getByRole('button', { name });
const saving = 90_000;

test.describe.configure({ mode: 'parallel' });

async function saveForOffline(page: Page, url = address) {
  await page.goto(url);
  await button(page, 'Save for offline use').click();
  await expect(ready(page)).toBeVisible({ timeout: saving });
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
    return { size: bytes.length, sha256: Array.from(digest).join() };
  }, { path, action });
}

/** The browser's own copies could repair a file without a connection. That is fine, but not what these tests are about. */
async function forgetBrowserCopies(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.clearBrowserCache');
  await session.detach();
}

const savedPaths = (page: Page) => page.evaluate(async () => {
  const [name = ''] = (await caches.keys()).filter((key) => key.startsWith('reader-lab-'));
  return (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname).filter((path) => !path.startsWith('/__'));
});

test('every file of the build is saved, except for those of the web host', async ({ page }) => {
  test.setTimeout(120_000);
  await saveForOffline(page);
  const folder = join(fileURLToPath(new URL('../apps/web', import.meta.url)), process.env.READER_OUT_DIR ?? 'dist');
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length).replaceAll('\\', '/'))
    .filter((path) => !['/404.html', '/_headers', '/_redirects', '/robots.txt', '/sitemap.xml', '/reader-lab-sw.js'].includes(path) && !path.startsWith('/social-'))
    .map((path) => path.replace(/(\/)index\.html$|\.html$/, '$1'));
  expect((await savedPaths(page)).sort()).toEqual(files.sort());
  for (const part of ['.webp', 'eng.traineddata', '/dictionary/en/shards/', 'pdf.worker', 'THIRD-PARTY.txt']) {
    expect(files.some((path) => path.includes(part)), part).toBe(true);
  }
});

test('starts without a connection after a restart of the browser, and prepares a new digital and a new scanned PDF', async ({
  playwright, baseURL,
}, testInfo) => {
  test.setTimeout(240_000);
  if (!baseURL) throw new Error('The offline test needs an address.');
  // Cache Storage nests deeply. A profile under the checkout can exceed the
  // Windows path limit, which makes every cache write fail.
  const profile = await mkdtemp(join(tmpdir(), 'reader-'));
  const launch = () => playwright.chromium.launchPersistentContext(profile, { ...(testInfo.project.use.launchOptions ?? {}), baseURL });
  const online = await launch();
  try {
    await saveForOffline(await online.newPage());
  } finally {
    await online.close();
  }

  const offline = await launch();
  try {
    await offline.setOffline(true);
    const page = await offline.newPage();
    const failed: string[] = [];
    page.on('requestfailed', (request) => failed.push(new URL(request.url()).pathname));
    await page.goto(address);
    await expect(ready(page)).toBeVisible({ timeout: 40_000 });
    // Checking needs no connection as long as every file is intact.
    await button(page, 'Check and repair').click();
    await expect(ready(page)).toHaveText('Ready to use offline. Every file was checked and none is damaged.', { timeout: 40_000 });
    expect(await page.evaluate(() => fetch('/offline-network-probe', { cache: 'no-store' }).then(() => 'online', () => 'offline'))).toBe('offline');
    failed.length = 0;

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
    await page.getByRole('searchbox').or(page.getByRole('textbox')).first().fill('rivers');
    await page.keyboard.press('Enter');
    await expect(page.locator('.dictionary')).toContainText('stream');
    expect(failed).toEqual([]);
  } finally {
    await offline.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
  }
});

test.describe('the setup', () => {
  test('says what it saves, and keeps the focus from start to finish', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(address);
    await expect(section(page).getByText('English text recognition')).toBeVisible();
    await button(page, 'Save for offline use').focus();
    await page.keyboard.press('Enter');
    await expect(button(page, 'Saving…')).toBeFocused();
    await expect(section(page).getByRole('progressbar', { name: 'Offline download' })).toBeVisible();
    await expect(ready(page)).toBeVisible({ timeout: saving });
    await expect(button(page, 'Check and repair')).toBeFocused();
  });

  test('can be paused, survives a reload and goes on where it stopped', async ({ page, context }) => {
    test.setTimeout(180_000);
    const session = await context.newCDPSession(page);
    await page.goto(address);
    const requested: string[] = [];
    // The app stays usable, because only the worker waits for these.
    await context.route((url) => url.pathname.startsWith('/dictionary/'), async (route) => {
      requested.push(new URL(route.request().url()).pathname);
      await new Promise((resolve) => { setTimeout(resolve, 200); });
      await route.continue();
    });
    await button(page, 'Save for offline use').click();
    await expect.poll(() => requested.length, { timeout: 60_000 }).toBeGreaterThan(12);
    await button(page, 'Pause').click();
    const paused = section(page).getByRole('status').filter({ hasText: /^Paused\. .* are saved and stay saved\./ });
    await expect(paused).toBeVisible({ timeout: 30_000 });
    const saved = await savedPaths(page);
    expect(saved.length).toBeGreaterThan(12);
    await page.waitForTimeout(500);
    expect((await savedPaths(page)).length).toBe(saved.length);

    await page.reload();
    await expect(paused).toBeVisible({ timeout: 30_000 });
    requested.length = 0;
    await button(page, 'Continue saving').click();
    await expect(ready(page)).toBeVisible({ timeout: saving });
    expect(requested.filter((path) => saved.includes(path))).toEqual([]);
    await session.detach();
  });

  test('goes on by itself when the connection comes back', async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.goto(address);
    await context.route((url) => url.pathname.startsWith('/dictionary/'), async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      await route.continue().catch(() => undefined);
    });
    await button(page, 'Save for offline use').click();
    await expect.poll(() => savedPaths(page).then(({ length }) => length).catch(() => 0), { timeout: 60_000 }).toBeGreaterThan(5);
    await context.setOffline(true);
    await expect(problem(page)).toContainText('The connection was lost.', { timeout: 60_000 });
    await context.setOffline(false);
    await expect(ready(page)).toBeVisible({ timeout: saving });
  });

  test('says when there is not enough space, before it downloads', async ({ page, context, baseURL }) => {
    const session = await context.newCDPSession(page);
    await page.goto(address);
    await session.send('Storage.overrideQuotaForOrigin', { origin: baseURL!, quotaSize: 5_000_000 });
    await button(page, 'Save for offline use').click();
    await expect(problem(page)).toContainText('There is not enough space in this browser.');
    await expect(button(page, 'Try again')).toBeVisible();
  });
});

test.describe('damage', () => {
  test('a missing file is found at the next start and repaired', async ({ page }) => {
    test.setTimeout(120_000);
    await saveForOffline(page);
    await changeCachedFile(page, 'eng.traineddata', 'delete');
    await page.reload();
    await expect(problem(page)).toContainText('missing or damaged', { timeout: 20_000 });
    await expect(ready(page)).toHaveCount(0);
    await button(page, 'Repair saved files').click();
    await expect(ready(page)).toBeVisible({ timeout: saving });
  });

  for (const path of ['eng.traineddata', '/dictionary/en/shards/']) {
    test(`one damaged file is found and replaced, ${path}`, async ({ page, context }) => {
      test.setTimeout(150_000);
      await saveForOffline(page);
      const intact = await changeCachedFile(page, path, 'read');
      await changeCachedFile(page, path, 'damage');
      const damaged = await changeCachedFile(page, path, 'read');
      expect(damaged.size).toBe(intact.size);
      expect(damaged.sha256).not.toBe(intact.sha256);
      await page.reload();
      await expect(problem(page)).toContainText('missing or damaged', { timeout: 20_000 });
      await expect(ready(page)).toHaveCount(0);

      // Without a connection the repair fails, and must not claim otherwise now or after a reload.
      await forgetBrowserCopies(page);
      await context.setOffline(true);
      await button(page, 'Repair saved files').click();
      await expect(problem(page)).toContainText('The connection was lost.', { timeout: 40_000 });
      await page.reload();
      await expect(problem(page)).toContainText('missing or damaged', { timeout: 20_000 });

      await context.setOffline(false);
      await button(page, 'Repair saved files').click();
      await expect(ready(page)).toBeVisible({ timeout: saving });
      expect(await changeCachedFile(page, path, 'read')).toEqual(intact);
      await page.reload();
      await expect(ready(page)).toBeVisible({ timeout: 20_000 });
    });
  }

  test('checks again on request and says what it replaced', async ({ page }) => {
    test.setTimeout(120_000);
    await saveForOffline(page);
    await changeCachedFile(page, 'eng.traineddata', 'damage');
    await button(page, 'Check and repair').click();
    await expect(ready(page)).toHaveText('Ready to use offline. One damaged file was replaced.', { timeout: saving });
    await button(page, 'Check and repair').click();
    await expect(ready(page)).toHaveText('Ready to use offline. Every file was checked and none is damaged.', { timeout: 40_000 });
  });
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
  test.setTimeout(120_000);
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
  test.setTimeout(120_000);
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

test.describe('a new version', () => {
  // One after the other, so that the two builds are made once.
  test.describe.configure({ mode: 'default' });
  const names = { old: 'Offline Reader', next: 'Offline Reader, next version' };
  type Version = keyof typeof names;
  let folder = '';
  const builds: Record<Version, string> = { old: '', next: '' };

  /** Two real builds that differ in one source file. */
  test.beforeAll(async () => {
    test.setTimeout(400_000);
    folder = await mkdtemp(join(tmpdir(), 'reader-versions-'));
    const root = fileURLToPath(new URL('../apps/web', import.meta.url));
    for (const version of ['old', 'next'] as const) {
      builds[version] = join(folder, version);
      await build({
        root, logLevel: 'error', build: { outDir: builds[version], emptyOutDir: true },
        plugins: [{
          name: 'version-name',
          enforce: 'pre',
          transform: (code: string, id: string) => (id.replaceAll('\\', '/').endsWith('/src/app-name.ts') ? code.replace(names.old, names[version]) : undefined),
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
    const worker = '/reader-lab-sw.js';
    const site = {
      version: 'old' as Version,
      /** Answers this many more requests. */
      remaining: Infinity,
      served: [] as string[],
      url: '',
      stop: () => new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
    };
    const read = async (path: string) => {
      const candidates = path === '/' ? ['/index.html'] : path === '/app' ? ['/app.html', '/index.html'] : [path, `${path}.html`];
      for (const candidate of candidates) {
        const bytes = await readFile(join(builds[site.version], candidate)).catch(() => null);
        if (bytes) return { bytes, type: types[extname(candidate)] ?? 'application/octet-stream' };
      }
      return null;
    };
    const server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      // The browser may ask for the worker at any time, so it does not count.
      if (pathname !== worker && --site.remaining < 0) {
        request.socket.destroy();
        return;
      }
      void read(pathname).then((file) => {
        if (!file) return response.writeHead(404).end();
        if (pathname !== worker) response.on('finish', () => site.served.push(pathname));
        return response.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-store' }).end(file.bytes);
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${address}`;
    return site;
  }

  const title = (page: Page, version: Version) => page.getByRole('heading', { name: names[version], level: 1, exact: true });
  const updateReady = (page: Page) => section(page).getByRole('status').filter({ hasText: /^Update ready\./ });
  /** Opening a cache that is deleted at the same moment would bring it back, so waiting only looks at names. */
  const countVersions = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('reader-lab-')).length);
  const savedVersions = (page: Page) => page.evaluate(async () => {
    const found = (await caches.keys()).filter((name) => name.startsWith('reader-lab-'));
    return Promise.all(found.map(async (name) => (await (await caches.open(name)).keys()).filter(({ url }) => !url.includes('/__')).length));
  });
  const scripts = async (version: Version) => new Set((await readdir(join(builds[version], 'assets'))).map((name) => `/assets/${name}`));

  /** Every file that a version saves, with its fingerprint. */
  const listed = async (version: Version) => {
    const [, list = ''] = /__offlineFiles = (.*);/.exec(await readFile(join(builds[version], 'reader-lab-sw.js'), 'utf8')) ?? [];
    return new Map((JSON.parse(list) as { files: { url: string; hash: string }[] }).files.map(({ url, hash }) => [url, hash]));
  };

  /** Older versions stay while an open tab has not said which one it needs. Every part that shows the offline state says it. */
  async function saysItsVersion(page: Page) {
    await page.evaluate((hash) => { location.hash = hash; }, address.slice(address.indexOf('#')));
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });
  }

  /** A site with the old version saved in the browser and the new one on the server. */
  async function withUpdate(page: Page) {
    const site = await startSite();
    await saveForOffline(page, site.url);
    site.version = 'next';
    site.served = [];
    return site;
  }

  test('is saved beside the running one, and starts in all tabs when the reader wants it', async ({ context, page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      // The sources can change between the two builds while people work on them.
      const [files, nextFiles] = [(await listed('old')).size, (await listed('next')).size];
      expect(await savedVersions(page)).toEqual([files]);
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      await expect(title(page, 'old')).toBeVisible();
      expect(await savedVersions(page)).toEqual([files, nextFiles]);
      // Only what the update changed was downloaded.
      const [before, after] = [await listed('old'), await listed('next')];
      expect(site.served.filter((path) => before.get(path) === after.get(path)).filter((path) => path !== '/app')).toEqual([]);
      expect(site.served.length).toBeGreaterThan(0);

      // Parts loaded later belong to the old version too, although the server no longer has them.
      const second = await context.newPage();
      await second.goto(site.url);
      await expect(title(second, 'old')).toBeVisible();
      await expect(updateReady(second)).toBeVisible({ timeout: 30_000 });
      site.served = [];
      await second.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dictionary' }).click();
      await expect(second.getByRole('heading', { name: 'Dictionary', level: 2 })).toBeVisible();
      expect(site.served).toEqual([]);

      await site.stop();
      await page.bringToFront();
      await button(page, 'Restart and update').click();
      await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(title(second, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(ready(page)).toHaveText('Ready to use offline.', { timeout: 30_000 });
      await saysItsVersion(second);
      await page.reload();
      await expect(ready(page)).toBeVisible({ timeout: 30_000 });
      await expect.poll(() => countVersions(page), { timeout: 30_000 }).toBe(1);
      expect(await savedVersions(page)).toEqual([nextFiles]);
    } finally {
      await site.stop();
    }
  });

  test('starts by itself after all tabs were closed', async ({ context, page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      await site.stop();
      const next = await context.newPage();
      await page.close();
      // The browser takes a moment to notice that the last tab is gone. A tab opened before that keeps the old version.
      await expect(async () => {
        await next.goto('about:blank');
        await next.waitForTimeout(500);
        await next.goto(site.url);
        await expect(title(next, 'next')).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 40_000 });
      await expect(ready(next)).toHaveText('Ready to use offline.', { timeout: 30_000 });
    } finally {
      await site.stop();
    }
  });

  test('waits for running work, and says what it is', async ({ context, page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      const second = await context.newPage();
      await second.goto(site.url);
      const work = (name: string) => second.evaluate((lock) => {
        const scope = window as unknown as { endWork?: () => void };
        scope.endWork?.();
        if (lock) void navigator.locks.request(lock, () => new Promise<void>((resolve) => { scope.endWork = resolve; }));
      }, name);
      await work('reader-backup');
      await button(page, 'Restart and update').click();
      await expect(problem(page)).toHaveText('A backup or a restore is running. Wait until it is finished.');
      await expect(button(page, 'Restart anyway')).toHaveCount(0);
      await work('reader-import-x');
      await button(page, 'Restart and update').click();
      await expect(problem(page)).toHaveText('A PDF is being added. Wait until it is finished.');
      await expect(title(page, 'old')).toBeVisible();
      await work('reader-process-x');
      await button(page, 'Restart and update').click();
      await expect(problem(page)).toContainText('The text of a book is being prepared.');
      await button(page, 'Restart anyway').click();
      await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(title(second, 'next')).toBeVisible({ timeout: 30_000 });
    } finally {
      await site.stop();
    }
  });

  test('a tab with unsaved words keeps its version, whole, until they are gone', async ({ context, page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      const second = await context.newPage();
      await second.goto(site.url);
      await expect(updateReady(second)).toBeVisible({ timeout: 30_000 });
      await second.evaluate(() => { document.body.append(Object.assign(document.createElement('textarea'), { value: 'half a note' })); });
      await button(page, 'Restart and update').click();
      await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(ready(page)).toBeVisible({ timeout: 30_000 });

      // The first tab runs the new version now. This one still gets all parts of its own.
      expect(await countVersions(second)).toBe(2);
      const own = await scripts('old');
      const next = await scripts('next');
      const loaded: string[] = [];
      second.on('response', (response) => loaded.push(new URL(response.url()).pathname));
      await site.stop();
      await second.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Statistics' }).click();
      await expect(second.getByRole('heading', { name: 'Statistics', level: 2, exact: true })).toBeVisible();
      expect(loaded.length).toBeGreaterThan(0);
      expect(loaded.filter((path) => next.has(path) && !own.has(path))).toEqual([]);
      await expect(title(second, 'old')).toBeVisible();

      await second.evaluate(() => document.querySelector('body > textarea')?.remove());
      await expect(title(second, 'next')).toBeVisible({ timeout: 30_000 });
      await saysItsVersion(second);
      await page.reload();
      await expect.poll(() => countVersions(page), { timeout: 30_000 }).toBe(1);
    } finally {
      await site.stop();
    }
  });

  for (const [what, name, write, finish] of [
    ['title', 'single-column.pdf', async (tab: Page) => {
      await tab.getByRole('link', { name: 'Details of single-column' }).click();
      await tab.getByRole('textbox', { name: 'Title' }).fill('Half a ti');
      return tab.getByRole('textbox', { name: 'Title' });
    }, 'Save'],
    ['password', 'password.pdf', async (tab: Page) => {
      await tab.getByRole('link', { name: 'Open password.pdf' }).click();
      await tab.getByLabel('Password of this PDF').fill('half a pass');
      return tab.getByLabel('Password of this PDF');
    }, 'Cancel'],
  ] as const) {
    test(`a tab with a half typed ${what} keeps its version until it is saved or given up`, async ({ context, page }) => {
      test.setTimeout(180_000);
      const site = await withUpdate(page);
      try {
        await page.reload();
        await expect(updateReady(page)).toBeVisible({ timeout: saving });
        const second = await context.newPage();
        await second.goto(site.url.replace(/#.*/, '#library'));
        await second.getByLabel('Add PDFs').setInputFiles(fixture(name));
        await expect(second.getByRole('link', { name: `Open ${name}` })).toBeVisible({ timeout: 30_000 });
        // The first look at a new PDF shows both forms anew.
        await waitForDetails(second);
        await expect.poll(async () => (await records<{ problem: string | null; text: { nextPage: number } }>(second, 'books')).every(({ problem, text }) => problem !== null || text.nextPage > 0), { timeout: 30_000 }).toBe(true);
        const field = await write(second);
        const typed = await field.inputValue();
        expect(typed).toContain('alf a');
        await expect(updateReady(page)).toBeVisible();
        await expect(field).toHaveValue(typed);
        await button(page, 'Restart and update').click();
        await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
        await expect(ready(page)).toBeVisible({ timeout: 30_000 });
        // An open book hides the heading, so the name of the tab has to tell.
        await expect(second).toHaveTitle(new RegExp(`${names.old}$`));
        await expect(field).toHaveValue(typed);

        await second.getByRole('button', { name: finish, exact: true }).click();
        await expect(second).toHaveTitle(new RegExp(`${names.next}$`), { timeout: 30_000 });
      } finally {
        await site.stop();
      }
    });
  }

  test('a book that is not stored keeps its version, with its notes, until it is closed', async ({ context, page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      const second = await context.newPage();
      await second.goto(site.url.replace(/#.*/, '#library'));
      const session = await context.newCDPSession(second);
      const { origin } = new URL(site.url);
      await session.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1000 });
      await second.getByLabel('Add PDFs').setInputFiles(fixture('single-column.pdf'));
      await second.getByRole('button', { name: 'Read it once without storing it' }).click();
      await session.send('Storage.overrideQuotaForOrigin', { origin });
      await expect(second.getByRole('note').filter({ hasText: 'This book is not stored.' })).toBeVisible();
      await showBook(second);
      await second.getByRole('button', { name: 'Bookmark this place' }).click();
      const bookmarked = second.getByRole('button', { name: 'Remove bookmark' });
      await expect(bookmarked).toBeVisible();

      // In the tab itself the reader hears what a restart would end.
      await second.evaluate((hash) => { location.hash = hash; }, address.slice(address.indexOf('#')));
      await button(second, 'Restart and update').click();
      await expect(problem(second)).toHaveText('The open book is not stored on this device. A restart closes it, and its notes are lost.');
      await expect(button(second, 'Restart anyway')).toBeVisible();

      await button(page, 'Restart and update').click();
      await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(ready(page)).toBeVisible({ timeout: 30_000 });
      // Longer than the pause between two looks, so a reload would have come.
      await second.waitForTimeout(3000);
      await second.goBack();
      await expect(bookmarked).toBeVisible();

      await second.evaluate(() => { location.hash = '#library'; });
      await expect(second).toHaveTitle(new RegExp(`${names.next}$`), { timeout: 30_000 });
    } finally {
      await site.stop();
    }
  });

  test('that is cut off leaves the old version whole and continues later', async ({ page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      site.remaining = 3;
      await button(page, 'Look for an update').click();
      await expect(section(page).getByText('A new version could not be saved completely.')).toBeVisible({ timeout: 60_000 });
      const arrived = [...site.served];
      expect(arrived.length).toBeGreaterThan(0);

      // Still without a connection, the old version starts and tells the truth.
      await page.reload();
      await expect(title(page, 'old')).toBeVisible();
      await expect(ready(page)).toHaveText('Ready to use offline.', { timeout: 30_000 });

      site.remaining = Infinity;
      site.served = [];
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      expect(site.served.filter((path) => arrived.includes(path))).toEqual([]);
      await site.stop();
      await button(page, 'Restart and update').click();
      await expect(title(page, 'next')).toBeVisible({ timeout: 30_000 });
      await expect(ready(page)).toBeVisible({ timeout: 30_000 });
    } finally {
      await site.stop();
    }
  });

  test('that is taken back leaves the running one, without an update to start', async ({ page }) => {
    test.setTimeout(180_000);
    const site = await withUpdate(page);
    try {
      await page.reload();
      await expect(updateReady(page)).toBeVisible({ timeout: saving });
      site.version = 'old';
      await page.reload();
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await expect(async () => {
        await page.reload();
        await expect(ready(page)).toHaveText('Ready to use offline.', { timeout: 5000 });
        await expect(button(page, 'Look for an update')).toBeVisible();
      }).toPass({ timeout: 40_000 });
      await expect(title(page, 'old')).toBeVisible();
    } finally {
      await site.stop();
    }
  });

  test('downloads nothing for somebody who saved nothing, and never mixes with a setup that is not finished', async ({ page }) => {
    test.setTimeout(180_000);
    const site = await startSite();
    try {
      await page.goto(site.url);
      await expect(title(page, 'old')).toBeVisible();
      // The connection goes in the middle of the first setup.
      site.remaining = 20;
      await button(page, 'Save for offline use').click();
      await expect(problem(page)).toBeVisible({ timeout: 60_000 });
      site.version = 'next';
      site.remaining = Infinity;
      site.served = [];
      await page.goto('about:blank');
      await page.goto(site.url);
      await expect(title(page, 'next')).toBeVisible();
      await expect(button(page, 'Continue saving').or(button(page, 'Save for offline use'))).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      expect(site.served.filter((path) => path.startsWith('/dictionary/en/shards'))).toEqual([]);
      await button(page, 'Continue saving').or(button(page, 'Save for offline use')).click();
      await expect(ready(page)).toBeVisible({ timeout: saving });
      await expect.poll(() => countVersions(page)).toBe(1);
    } finally {
      await site.stop();
    }
  });
});
