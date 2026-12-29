import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { SavedPage } from '../apps/web/src/storage/library-db';

export const fixture = (name: string) => fileURLToPath(new URL(`../apps/web/public/fixtures/${name}`, import.meta.url));

/** Playwright's WebKit for Windows lacks parts that the one for macOS has. A test that needs them says which. */
export const isWindowsWebkit = (browserName: string) => browserName === 'webkit' && process.platform === 'win32';

/** The file of the dictionary with the entries around a word. */
export function shardOf(word: string) {
  const { shards } = JSON.parse(readFileSync(new URL('../apps/web/public/dictionary/en/manifest.json', import.meta.url), 'utf8')) as { shards: { first: string; path: string }[] };
  return `/dictionary/en/${shards.filter(({ first }) => first <= word).at(-1)!.path}`;
}

/** The hidden input behind “Add PDFs”. */
export const chooser = (page: Page) => page.getByLabel('Add PDFs');
/** What is being added and what became of it. */
export const queue = (page: Page) => page.getByRole('region', { name: /^(Adding|Added) books$/ });
export const stage = (page: Page) => page.getByRole('group', { name: 'Book text' });
export const pageStatus = (page: Page) => page.locator('.reflow-progress').getByRole('status');
/** The pages of the PDF as they are. */
export const original = (page: Page) => page.getByRole('region', { name: 'Original pages' });
export const originalStatus = (page: Page) => original(page).getByRole('status').filter({ hasText: /^Original page \d/ });
export const announcement = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });

/** A page of the same address without the app, which would open its database at once. */
export const quiet = '/licenses/THIRD-PARTY.txt';

export async function openLibrary(page: Page) {
  await page.goto('/app#library');
  await expect(page.getByRole('heading', { name: 'Storage on this device' })).toBeVisible();
}

/** Opens the library without any stored book, for tests that open the same PDF more than once. */
export async function openEmptyLibrary(page: Page) {
  await page.goto(quiet);
  const left = await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const request = indexedDB.deleteDatabase(name!);
      // Waits for a page that is still being closed.
      await new Promise((resolve, reject) => { request.onsuccess = resolve; request.onerror = () => reject(request.error!); });
    }
    // Playwright's WebKit has no private files on Windows, and then there are none to delete.
    const root = await navigator.storage?.getDirectory?.().catch(() => null);
    const names = async () => {
      const found: string[] = [];
      if (root) for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) found.push(name);
      return found;
    };
    for (const name of await names()) await root!.removeEntry(name, { recursive: true });
    return [...(await indexedDB.databases()).map(({ name }) => name), ...await names()];
  });
  expect(left).toEqual([]);
  await openLibrary(page);
}

type Chosen = Parameters<Locator['setInputFiles']>[0];

/** The way from a book that was just added into it. */
export const openAdded = (page: Page) => queue(page).getByRole('link', { name: /^Open / });

/** Adds one PDF in the library that is shown, and opens it from there. Does not wait for its pages or its text. */
export async function openPdf(page: Page, file: Chosen) {
  await chooser(page).setInputFiles(file);
  await openAdded(page).click({ timeout: 60_000 });
}

/**
 * Leaves the work on closed books to another tab, which never does it. For tests that watch how a book is
 * prepared by the reader, or that change its records by hand. Call it before the app is opened.
 */
export const withoutBackgroundWork = (page: Page) => page.addInitScript(() => {
  void navigator.locks?.request('reader-background', () => new Promise(() => undefined));
});

/** Waits for the text, which only takes over by itself when it is ready within a few seconds. */
export async function showBook(page: Page, timeout = 30_000) {
  const read = page.getByRole('button', { name: /^Read as a book/ });
  await expect(pageStatus(page).or(read).filter({ visible: true }).first()).toBeVisible({ timeout });
  if (await read.isVisible()) await read.click({ timeout: 2000 }).catch(() => undefined);
  await expect(pageStatus(page)).toBeVisible();
}

/** Reloads right after a move. WebKit can drop a write that is still under way then, the others finish it. */
export async function reload(page: Page) {
  if (page.context().browser()?.browserType().name() === 'webkit') await page.waitForTimeout(500);
  await page.reload();
}

const viewButton = (page: Page, name: 'Original' | 'Book') => page.getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true });

export async function showOriginal(page: Page) {
  await viewButton(page, 'Original').click();
  await expect(original(page)).toBeVisible();
}

/** Notes and the panel about the text carry a number in their name. */
export async function openPanel(page: Page, name: 'Contents' | 'Search' | 'Notes' | 'Appearance' | 'Scene' | 'About this text') {
  // Bars that have left come back with a click on the page.
  if (await page.locator('.reflow-reader[data-bare]').count() > 0) await stage(page).click();
  const tool = name === 'About this text' ? /^(About this text|Check text)/ : new RegExp(`^${name}`);
  await page.getByRole('navigation', { name: 'Reading tools' }).getByRole('button', { name: tool }).click();
  const panel = page.getByRole('region', { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

/** Waits until the book has been laid out for the room it has now. */
export async function settled(page: Page) {
  const layouts = () => page.evaluate(() => performance.getEntriesByName('reflow-layout').length);
  for (let before = -1, now = await layouts(); before !== now; now = await layouts()) {
    before = now;
    await page.waitForTimeout(400);
  }
}

/** Beside the book a panel takes room, so its pages are cut again when it goes. */
export async function closePanel(panel: Locator) {
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  await settled(panel.page());
}

/** Waits for the text of the whole book. A long one can be read before that, up to where the text is ready. */
export async function showWholeBook(page: Page, timeout = 60_000) {
  await showBook(page, timeout);
  await expect(async () => {
    const newer = page.getByRole('button', { name: 'Show it' });
    if (await newer.isVisible()) await newer.click({ timeout: 1000 });
    await expect(page.locator('.reflow-strip')).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout });
}

export const shownPages = (page: Page) => page.locator('.reflow-page:not([inert])');
export const message = (page: Page) => page.locator('.reflow-message');
export const marks = (page: Page) => page.locator('.reflow-page:not([inert]) mark');

/** What the library calls the two PDFs that come with the app. */
const sampleLabels = { 'Sample novel': 'A short novel', 'Sample two-column paper': 'A paper with two columns' } as const;

export async function openSample(page: Page, name: keyof typeof sampleLabels = 'Sample novel') {
  // Without the stored book, which would open at the place where it was left.
  await openEmptyLibrary(page);
  await page.getByRole('button', { name: sampleLabels[name] }).click();
  await openAdded(page).click();
  await showBook(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
}

export async function changeText(page: Page, change: (panel: Locator) => Promise<void>) {
  const panel = await openPanel(page, 'Appearance');
  await change(panel);
  await closePanel(panel);
}

/** Radio inputs sit invisibly over their labels. */
export const choose = (panel: Locator, name: string) => panel.getByRole('radio', { name, exact: true }).check({ force: true });

/** Client box of a phrase on the pages the reader can see. */
export async function phraseBox(page: Page, phrase: string) {
  // The pages can be laid out once more at this moment.
  const words = page.locator('.reflow-page:not([inert]) [data-block-id], .reflow-scroller [data-block-id]').filter({ hasText: phrase });
  await expect(words.first(), `“${phrase}” is on a visible page`).toBeVisible();
  const box = await page.evaluate((wanted) => {
    for (const element of document.querySelectorAll('[data-block-id]')) {
      if (element.closest('[inert]')) continue;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const at = node.data.indexOf(wanted);
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        // A phrase can go on in the next line.
        const last = [...range.getClientRects()].at(-1)!;
        return { left, right, top, bottom, middle: (top + bottom) / 2, end: { x: last.right, y: (last.top + last.bottom) / 2 } };
      }
    }
    return null;
  }, phrase);
  if (!box) throw new Error(`“${phrase}” is not on a visible page`);
  return box;
}

export async function selectWithMouse(page: Page, first: string, last: string) {
  const from = await phraseBox(page, first);
  const to = await phraseBox(page, last);
  await page.mouse.move(from.left + 1, from.middle);
  await page.mouse.down();
  await page.mouse.move(to.end.x - 1, to.end.y, { steps: 6 });
  await page.mouse.up();
}

/** Turns pages until something stands on the pages that are shown. */
export async function turnTo(page: Page, wanted: Locator) {
  const shown = shownPages(page).filter({ has: wanted });
  while (await shown.count() === 0) {
    const status = await pageStatus(page).textContent();
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).not.toHaveText(status!);
  }
}

/** Whether something dark is drawn on a canvas. */
export const hasInk = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => {
  const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
  return data.some((value, index) => index % 4 === 0 && value < 128 && data[index + 3] === 255);
});

/** Which files are really stored, in the private file system or in the database that replaces it, read without any app code. */
export function privateFiles(page: Page) {
  return page.evaluate(async () => {
    const files: { name: string; size: number }[] = [];
    // Playwright's WebKit has no private files on Windows.
    const directory = await navigator.storage.getDirectory().then((root) => root.getDirectoryHandle('reader-files', { create: true }), () => null);
    const entries = (directory as unknown as { values(): AsyncIterable<FileSystemFileHandle> } | null)?.values() ?? [];
    for await (const handle of entries) files.push({ name: handle.name, size: (await handle.getFile()).size });
    if (!(await indexedDB.databases()).some(({ name }) => name === 'reader-file-chunks')) return files;
    const open = indexedDB.open('reader-file-chunks');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const request = open.result.transaction('files').objectStore('files').getAll() as IDBRequest<{ id: string; size: number }[]>;
    await new Promise((resolve) => { request.onsuccess = resolve; });
    open.result.close();
    return [...files, ...request.result.map(({ id, size }) => ({ name: id, size }))];
  });
}

/** Every store with something about one book. */
export const bookStores = ['pages', 'annotations', 'positions', 'details', 'coverage', 'search', 'sessions', 'corrections', 'assets'] as const;
export type StoreName = 'books' | 'imports' | 'collections' | 'tags' | 'drafts' | 'preferences' | typeof bookStores[number];

/** All records of one store of the library, read without any app code. */
export function records<T>(page: Page, store: StoreName) {
  return page.evaluate(async (store) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const request = open.result.transaction(store).objectStore(store).getAll();
    await new Promise((resolve) => { request.onsuccess = resolve; });
    open.result.close();
    return request.result;
  }, store) as Promise<T[]>;
}

export const savedPages = (page: Page) => records<SavedPage>(page, 'pages');

/** Writes the same fields into every record of a store. */
export function changeRecords(page: Page, store: StoreName, change: Record<string, unknown>) {
  return page.evaluate(async ({ store, change }) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(store, 'readwrite');
    const request = transaction.objectStore(store).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.update({ ...cursor.value, ...change });
      cursor.continue();
    };
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
  }, { store, change });
}
