import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { bookCalled, chooser, openDetails, openLibrary, queue, shelf, waitForDetails } from './library-page';
import { activePdf, hostileNames, hostileWords, markup, nestedPdf, nestedPicturePdf, outsideHost, plainPdf, strangeFiles } from './hostile-pdfs';
import { fixture, openPanel, openPdf, original, pageStatus, records, showBook, showOriginal, stage } from './reader-page';

test.describe.configure({ timeout: 60_000 });

const pdf = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });

/** Notes everything that must never happen, from before the first script of the app until the end of the test. */
async function guard(page: Page) {
  const seen = { outside: [] as string[], violations: [] as string[], dialogs: [] as string[], crashes: 0 };
  const own = test.info().project.use.baseURL!;
  await page.exposeBinding('__violated', (_source, what: string) => { seen.violations.push(what); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI }) => {
      void (window as unknown as { __violated: (what: string) => void }).__violated(`${effectiveDirective} ${blockedURI}`);
    });
  });
  page.context().on('request', (request) => { if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(own)) seen.outside.push(request.url()); });
  page.context().on('page', (other) => { if (other !== page) seen.outside.push(`window ${other.url()}`); });
  // Workers report what was blocked only here.
  page.on('console', (message) => { if (/content security policy/i.test(message.text())) seen.violations.push(message.text()); });
  page.on('dialog', (dialog) => { seen.dialogs.push(dialog.message()); void dialog.dismiss(); });
  page.on('crash', () => { seen.crashes += 1; });
  page.on('download', (download) => { seen.outside.push(`download ${download.url()}`); });
  return {
    async check() {
      expect(await page.evaluate(() => '__ran' in window)).toBe(false);
      expect(seen).toEqual({ outside: [], violations: [], dialogs: [], crashes: 0 });
    },
  };
}

/** Overrides and isolates that are left open. */
const turning = /[\u202a-\u202e]/u;

/** Elements that only markup from a file could have made. */
const injected = (page: Page) => page.locator('img[src="x"], main script, a[href^="javascript:"]');

async function open(page: Page, name: string, buffer: Buffer) {
  await openLibrary(page);
  await chooser(page).setInputFiles(pdf(name, buffer));
  await waitForDetails(page);
  await shelf(page).getByRole('heading').getByRole('link').first().click();
}

test.describe('a PDF with active contents', () => {
  test('runs no script, starts no program and asks for no address, in both views', async ({ page }) => {
    const guarded = await guard(page);
    await open(page, 'active.pdf', activePdf());
    await showBook(page);
    await expect(page.locator('.reflow-page:not([inert])').getByText('Active contents').first()).toBeVisible();
    await expect(page.locator('.reflow-page:not([inert])')).not.toHaveCount(0);

    await showOriginal(page);
    await expect(original(page).locator('canvas').first()).toBeVisible();
    // Of ten actions only the web address is offered, and it only opens after a second click.
    const links = original(page).getByRole('link');
    await expect(links).toHaveCount(1);
    await links.click();
    await expect(page.getByRole('dialog', { name: 'This link leaves the app' })).toContainText(`https://${outsideHost}/visit`);
    await page.keyboard.press('Escape');
    // Fields are drawn as they are. They are no controls of the app, so their scripts have nothing to react to.
    await expect(original(page).locator('.original-scroll :is(input, select, textarea, iframe, object, embed)')).toHaveCount(0);
    await expect(injected(page)).toHaveCount(0);
    await guarded.check();
  });

  test('markup in titles, chapters and text stays text', async ({ page }) => {
    const guarded = await guard(page);
    await open(page, 'words.pdf', hostileWords());
    await showBook(page);
    await expect(await openPanel(page, 'Contents')).toContainText('<img src=x onerror=');
    await expect(injected(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await openLibrary(page);
    await expect(injected(page)).toHaveCount(0);
    await expect(page).toHaveTitle('Library – Offline Reader');
    await guarded.check();
  });

  // Signs that turn the direction could make one word look like another.
  test('the title of a file cannot turn the direction of text in the library', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles(pdf('words.pdf', hostileWords()));
    await waitForDetails(page);
    await expect(shelf(page).first()).toContainText('tale');
    expect(await page.locator('main').innerText()).not.toMatch(turning);
  });

  test('the chapters of a file cannot turn the direction of text in the contents', async ({ page }) => {
    await open(page, 'words.pdf', hostileWords());
    await showBook(page);
    const contents = await openPanel(page, 'Contents');
    await expect(contents).toContainText('Chapter two');
    expect(await contents.innerText()).not.toMatch(turning);
  });
});

test('names of files cannot mislead, break out or lead out of the storage', async ({ page }) => {
  const guarded = await guard(page);
  await openLibrary(page);
  await chooser(page).setInputFiles(hostileNames.map((name, index) => pdf(name, plainPdf(`Book number ${index}`))));
  await expect(shelf(page)).toHaveCount(hostileNames.length, { timeout: 40_000 });
  await waitForDetails(page);
  const shown = await page.locator('main').innerText();
  // eslint-disable-next-line no-control-regex
  expect(shown).not.toMatch(/[\u0000\u0007\u202a-\u202e]/u);
  await expect(injected(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // The files are stored under names that the app has made.
  const stored = await page.evaluate(async () => {
    const names: string[] = [];
    const read = async (folder: FileSystemDirectoryHandle) => {
      for await (const handle of (folder as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        names.push(handle.name);
        if (handle.kind === 'directory') await read(handle as FileSystemDirectoryHandle);
      }
    };
    await read(await navigator.storage.getDirectory());
    return names;
  });
  expect(stored.length).toBeGreaterThanOrEqual(hostileNames.length);
  for (const name of stored) expect(name).toMatch(/^[\w.-]+$/);
  await guarded.check();
});

test.describe('a strange structure', () => {
  // The app gives up on a cover after 30 seconds, and this one keeps the page itself busy for most of them.
  const slow = { 'deep-content': 75_000 } as Record<string, number>;
  for (const [name, make] of Object.entries(strangeFiles)) {
    test(`${name}: ends in a book or a refusal, and the app goes on`, async ({ page }) => {
      const guarded = await guard(page);
      await openLibrary(page);
      await chooser(page).setInputFiles(pdf(`${name}.pdf`, make()));
      // Copied or refused. Both are fine, waiting for ever is not.
      await expect(shelf(page).or(queue(page).getByText(/is not a PDF|is damaged|could not|not added/)).first()).toBeVisible({ timeout: 20_000 });
      if (await shelf(page).count() > 0) {
        if (slow[name]) {
          test.setTimeout(slow[name] + 60_000);
          await expect.poll(async () => (await records(page, 'details')).length, { timeout: slow[name] }).toBe(1);
        }
        await waitForDetails(page);
        await shelf(page).getByRole('heading').getByRole('link').first().click();
        // A page of the book, of the original, or a reason. Never an endless wait.
        const answer = pageStatus(page).or(original(page).locator('canvas')).or(page.getByRole('alert')).or(page.locator('.reflow-message'));
        // The slow one takes minutes, see docs/agents/hardening.md. A reader has to be able to leave it.
        const leave = page.getByRole('button', { name: /^(Cancel|Back to library)$/ });
        await expect((slow[name] ? answer.or(leave) : answer).filter({ visible: true }).first()).toBeVisible({ timeout: 25_000 });
        if (slow[name] && await leave.first().isVisible()) await leave.first().click();
      }
      // The same tab can still add and read a normal book.
      await openLibrary(page);
      await chooser(page).setInputFiles(fixture('single-column.pdf'));
      await expect(bookCalled(page, 'A Walk Before Dawn').or(bookCalled(page, 'single-column'))).toBeVisible({ timeout: 25_000 });
      await guarded.check();
    });
  }
});

/** Measures from now on for how long the page did not answer, in milliseconds. */
async function watchAnswers(page: Page) {
  await page.evaluate(() => {
    const seen = window as unknown as { __longest: number };
    let last = performance.now();
    seen.__longest = 0;
    setInterval(() => {
      seen.__longest = Math.max(seen.__longest, performance.now() - last);
      last = performance.now();
    }, 50);
  });
  return () => page.evaluate(() => (window as unknown as { __longest: number }).__longest);
}

test('a page with states nested without end gets a plain cover, and the app answers all the time', async ({ page }) => {
  await openLibrary(page);
  const longest = await watchAnswers(page);
  await chooser(page).setInputFiles(pdf('nested.pdf', nestedPdf(20_000)));
  await expect(shelf(page)).toHaveCount(1, { timeout: 20_000 });
  await waitForDetails(page);
  await expect(shelf(page).locator('.library-cover')).toBeVisible();
  await expect(shelf(page).locator('img')).toHaveCount(0);
  // Generous for a busy machine. Without a limit it is 14 seconds and more.
  expect(await longest()).toBeLessThan(4000);
});

test('such a page keeps its text when it is opened, and says that its picture could not be read', async ({ page }) => {
  // PDF.js reads the text in its worker, which takes most of the time.
  test.setTimeout(180_000);
  await openLibrary(page);
  const longest = await watchAnswers(page);
  await openPdf(page, pdf('nested.pdf', nestedPicturePdf(20_000)));
  await expect(original(page).getByText('Page 1 could not be drawn.')).toBeVisible({ timeout: 60_000 });
  await showBook(page, 120_000);
  await expect(stage(page)).toContainText('line 12.');
  await expect(stage(page)).toContainText(/text in a picture could not be read and may be missing/i);
  expect(await longest()).toBeLessThan(4000);
});

test.describe('own pictures and sounds', () => {
  const fakes = [
    { name: 'drawing.png', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" onload="window.__ran=1"><image href="https://${outsideHost}/a.png"/></svg>`) },
    { name: 'page.jpg', buffer: Buffer.from(`<!doctype html>${markup}`) },
    { name: 'both.png', buffer: Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from(markup)]) },
  ];

  test('a cover that is not a picture is refused', async ({ page }) => {
    const guarded = await guard(page);
    await openLibrary(page);
    await chooser(page).setInputFiles(pdf('cover.pdf', plainPdf('A book that gets a cover')));
    await waitForDetails(page);
    const heading = shelf(page).getByRole('heading').first();
    await expect(heading).toHaveText(/\S/, { useInnerText: true });
    await openDetails(page, await heading.innerText());
    const picture = page.locator('.library-details-side .library-cover img');
    const before = await picture.getAttribute('src').catch(() => null);
    for (const { name, buffer } of fakes) {
      await page.getByLabel('Choose a picture').setInputFiles({ name, mimeType: 'image/png', buffer });
      await expect(page.getByRole('alert')).toBeVisible();
      expect(await picture.getAttribute('src').catch(() => null)).toBe(before);
    }
    await guarded.check();
  });

  test('a scene takes no page, drawing or program as its picture or sound', async ({ page }) => {
    const guarded = await guard(page);
    await open(page, 'scene.pdf', plainPdf('A book with a scene'));
    await showBook(page);
    const panel = await openPanel(page, 'Scene');
    const [pictures, sounds] = [panel.getByRole('region', { name: 'Picture', exact: true }), panel.getByRole('region', { name: 'Sound', exact: true })];
    for (const { name, buffer } of fakes) {
      await pictures.getByLabel('Add your own picture').setInputFiles({ name, mimeType: 'image/png', buffer });
      await expect(pictures.getByRole('alert')).toBeVisible();
    }
    for (const [name, buffer] of [['song.mp3', Buffer.from(`<html>${markup}`)], ['program.wav', Buffer.from('MZ\x90\x00 This program cannot be run', 'latin1')]] as const) {
      await sounds.getByLabel('Add your own sound').setInputFiles({ name, mimeType: 'audio/mpeg', buffer });
      await expect(sounds.getByRole('alert')).toContainText('This is not a sound that can be used here');
    }
    await guarded.check();
  });
});

test.describe('the host', () => {
  test('sends a strict policy with every page and file', async ({ request }) => {
    for (const path of ['/', '/app', '/help', '/privacy', '/licences', '/reader-lab-sw.js', '/manifest.webmanifest', '/licenses/THIRD-PARTY.txt']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      const headers = response.headers();
      const policy = Object.fromEntries((headers['content-security-policy'] ?? '').split(';').map((rule) => {
        const [name = '', ...values] = rule.trim().split(/\s+/);
        return [name, values];
      }));
      expect(policy['default-src'], path).toEqual(["'none'"]);
      expect(policy['script-src'], path).toEqual(["'self'", "'wasm-unsafe-eval'"]);
      for (const name of ['object-src', 'base-uri', 'frame-ancestors']) expect(policy[name], `${path} ${name}`).toEqual(["'none'"]);
      expect(policy['form-action'], path).toEqual(["'self'"]);
      // No other host, not even by a wildcard or a bare protocol.
      for (const value of Object.values(policy).flat()) expect(["'none'", "'self'", "'wasm-unsafe-eval'", "'unsafe-inline'", 'blob:', 'data:'], path).toContain(value);
      expect(Object.entries(policy).filter(([, values]) => values.includes("'unsafe-inline'")).map(([name]) => name)).toEqual(['style-src']);
      expect(headers['x-content-type-options'], path).toBe('nosniff');
      expect(headers['referrer-policy'], path).toBe('no-referrer');
      expect(headers['permissions-policy'], path).toContain('camera=()');
      expect(headers['cross-origin-opener-policy'], path).toBe('same-origin');
      expect(headers['strict-transport-security'], path).toMatch(/^max-age=\d{8}/);
    }
  });

  test('has the right type for each file, keeps only named files for long, and has no page for a wrong address', async ({ page, request }) => {
    await page.goto('/app');
    const script = await page.locator('script[type=module][src]').first().getAttribute('src');
    const asset = await request.get(script!);
    expect(asset.headers()['cache-control']).toContain('immutable');
    expect(asset.headers()['content-type']).toContain('javascript');
    expect((await request.get('/reader-lab-sw.js')).headers()['cache-control']).toBe('no-cache');
    // The host must not write anything into a page, because the offline files are checked by their hash.
    for (const path of ['/', '/app', '/help', '/privacy', '/licences']) expect((await request.get(path)).headers()['cache-control'], path).toMatch(/must-revalidate.*no-transform/);
    for (const path of ['/app', '/', '/manifest.webmanifest']) expect((await request.get(path)).headers()['cache-control'] ?? '', path).not.toContain('immutable');
    for (const path of ['/assets/missing.js', '/_headers', '/missing', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/.git/config']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      // The page for a wrong address, never the app or the landing page, and not kept in the place of a script.
      const body = await response.text();
      expect(body, path).toContain('<h1>There is no page here</h1>');
      expect(body, path).not.toMatch(/<script|id="root"/);
      expect(response.headers()['cache-control'] ?? '', path).not.toMatch(/immutable|max-age=[1-9]/);
    }
  });

  test('blocks a script and an outside request that were put into the page', async ({ page }) => {
    await page.goto('/app');
    const blocked = await page.evaluate(async (host) => {
      const directives: string[] = [];
      document.addEventListener('securitypolicyviolation', ({ effectiveDirective }) => directives.push(effectiveDirective));
      const script = document.createElement('script');
      script.textContent = 'window.__ran = 1';
      document.body.append(script);
      const frame = document.createElement('iframe');
      frame.src = `https://${host}/`;
      document.body.append(frame);
      new Image().src = `https://${host}/pixel.png`;
      await fetch(`https://${host}/`, { mode: 'no-cors' }).catch(() => undefined);
      await new Promise((resolve) => { setTimeout(resolve, 300); });
      return { ran: '__ran' in window, directives: [...new Set(directives)].sort() };
    }, outsideHost);
    expect(blocked).toEqual({ ran: false, directives: ['connect-src', 'frame-src', 'img-src', 'script-src-elem'] });
  });
});
