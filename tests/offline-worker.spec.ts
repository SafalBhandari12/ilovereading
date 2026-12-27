import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, firefox, test, webkit, type BrowserContext, type Page } from '@playwright/test';

// The real worker with a small made-up app, so that it runs in every browser in a few seconds.
// Browsers keep a profile here, because that is what a reader has. A private window keeps its caches in memory.

const engines = { chromium, firefox, webkit };
type Version = 'old' | 'next';
type Reply = { state: string; doneBytes?: number; totalBytes?: number; build?: string; isSaved?: boolean };
const filesPerKind = 15;

const random = () => Buffer.from(randomBytes(20_000).toString('hex'));
const pageOf = (version: Version) => Buffer.from(`<!doctype html><meta charset="utf-8"><title>${version}</title><p>${version}</p>`);

async function startSite() {
  const code = await readFile(new URL('../apps/web/build/offline-worker.js', import.meta.url), 'utf8');
  const shared = Array.from({ length: filesPerKind }, (_, index) => [`/shared/${index}.js`, random()] as const);
  const make = (version: Version) => {
    const files = new Map<string, Buffer>([...shared, ['/app', pageOf(version)]]);
    for (let index = 0; index < filesPerKind; index += 1) files.set(`/assets/${version}-${index}.js`, random());
    const list = [...files].map(([url, bytes]) => ({ url, bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('base64') }));
    return { files, worker: `self.__offlineFiles = ${JSON.stringify({ build: version, appPage: '/app', files: list })};\n${code}` };
  };
  const versions = { old: make('old'), next: make('next') };
  const site = { version: 'old' as Version, remaining: Infinity, served: [] as string[], url: '', stop: () => { server.close(); server.closeAllConnections(); } };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname === '/reader-lab-sw.js') {
      response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(versions[site.version].worker);
      return;
    }
    site.remaining -= 1;
    if (site.remaining < 0) {
      request.socket.destroy();
      return;
    }
    const bytes = versions[site.version].files.get(pathname);
    if (!bytes) {
      response.writeHead(404).end();
      return;
    }
    response.on('finish', () => site.served.push(pathname));
    response.writeHead(200, { 'content-type': pathname === '/app' ? 'text/html' : 'text/javascript', 'cache-control': 'no-store' }).end(bytes);
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/app`;
  return site;
}
type Site = Awaited<ReturnType<typeof startSite>>;

/** Opens the app after leaving it, and does what a page of the app does: it holds the lock of its version. */
async function open(page: Page, site: Site) {
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.evaluate(() => { void navigator.locks.request(`reader-version-${document.title}`, { mode: 'shared' }, () => new Promise(() => undefined)); });
}

/** Asks the newest worker, like `offline/worker-client.ts`. */
const ask = (page: Page, operation: string, build?: string) => page.evaluate(async ([type, asked]) => {
  const registration = await navigator.serviceWorker.getRegistration() ?? await navigator.serviceWorker.register('/reader-lab-sw.js', { updateViaCache: 'none' });
  const coming = registration.installing;
  if (coming) await new Promise<void>((resolve) => { coming.addEventListener('statechange', () => { if (coming.state !== 'installing') resolve(); }); });
  const worker = registration.waiting ?? registration.active;
  return new Promise<Reply>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }: MessageEvent<Reply>) => { if ('state' in data) resolve(data); };
    worker?.postMessage({ type, build: asked }, [channel.port2]);
  });
}, [`offline:${operation}`, build] as const);
const lookForUpdate = (page: Page) => page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });

test.describe.configure({ timeout: 120_000 });

for (const [name, engine] of Object.entries(engines)) {
  test.describe(name, () => {
    // This build of WebKit now and then loses a whole cache. The reason is not known. See ADR 0004.
    test.describe.configure({ retries: name === 'webkit' ? 2 : 0 });
    let site: Site;
    let folder = '';
    let context: BrowserContext;
    let page: Page;
    test.beforeEach(async () => {
      site = await startSite();
      folder = await mkdtemp(join(tmpdir(), 'reader-worker-'));
      context = await engine.launchPersistentContext(folder);
      page = context.pages()[0] ?? await context.newPage();
      await open(page, site);
      expect(await ask(page, 'save')).toMatchObject({ state: 'ready' });
    });
    test.afterEach(async () => {
      await context.close();
      site.stop();
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    });

    test('an update that is cut off twice downloads no file again', async () => {
      const arrived: string[] = [];
      site.version = 'next';
      for (const remaining of [5, 4]) {
        site.remaining = remaining;
        site.served = [];
        await lookForUpdate(page);
        expect(await ask(page, 'save')).toMatchObject({ state: 'failed' });
        arrived.push(...site.served);
        // Without a connection the old version starts, and all of it is there.
        site.remaining = 0;
        await open(page, site);
        expect(await page.title()).toBe('old');
        expect(await ask(page, 'check', 'old')).toMatchObject({ state: 'ready' });
      }
      expect(arrived.length).toBe(9);

      site.remaining = Infinity;
      site.served = [];
      expect(await ask(page, 'save')).toMatchObject({ state: 'ready' });
      const all = [...arrived, ...site.served];
      // Each new file once, and none of those that both versions have.
      expect(all.filter((path) => path !== '/app').sort()).toEqual(Array.from({ length: filesPerKind }, (_, index) => `/assets/next-${index}.js`).sort());

      // Leaving the page closed the last tab of the old version, so the complete new one starts.
      site.remaining = 0;
      await open(page, site);
      expect(await page.title()).toBe('next');
      expect(await ask(page, 'check')).toMatchObject({ state: 'ready' });
    });

    if (name === 'webkit') {
      // WebKit then accepts files without keeping them, until the cache is made anew.
      test('files that the browser lost can be saved again', async () => {
        await page.goto('about:blank');
        await rm(join(folder, 'CacheStorage'), { recursive: true, force: true, maxRetries: 5 });
        await open(page, site);
        expect(await ask(page, 'check')).toMatchObject({ state: 'empty' });
        expect(await ask(page, 'save')).toMatchObject({ state: 'ready' });
        site.remaining = 0;
        await open(page, site);
        expect(await ask(page, 'check')).toMatchObject({ state: 'ready' });
      });
    }
  });
}
