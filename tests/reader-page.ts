import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { SavedPage } from '../apps/web/src/storage/library-db';

export const fixture = (name: string) => fileURLToPath(new URL(`../apps/web/public/fixtures/${name}`, import.meta.url));

export const chooser = (page: Page) => page.getByLabel('Open a PDF');
export const stage = (page: Page) => page.getByRole('group', { name: 'Book text' });
export const pageStatus = (page: Page) => page.locator('.reflow-progress').getByRole('status');
/** The pages of the PDF as they are. */
export const original = (page: Page) => page.getByRole('region', { name: 'Original pages' });
export const originalStatus = (page: Page) => original(page).getByRole('status').filter({ hasText: /^Original page \d/ });
export const books = (page: Page) => page.getByRole('list', { name: 'Stored books' }).getByRole('listitem');
export const bookNamed = (page: Page, name: string) => books(page).filter({ has: page.getByRole('heading', { name, exact: true }) });
export const announcement = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });

/** Opens the reader without any stored book, for tests that open the same PDF more than once. */
export async function openEmptyReader(page: Page) {
  const { origin } = new URL(test.info().project.use.baseURL!);
  // The app keeps its database open, so it has to go first.
  await page.goto('about:blank');
  const session = await page.context().newCDPSession(page);
  await session.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb,file_systems' });
  await session.detach();
  await page.goto('/app#reader');
}

/** Waits for the text, which only takes over by itself when it is ready within a few seconds. */
export async function showBook(page: Page, timeout = 30_000) {
  const read = page.getByRole('button', { name: 'Read as a book' });
  await expect(pageStatus(page).or(read).filter({ visible: true }).first()).toBeVisible({ timeout });
  if (await read.isVisible()) await read.click({ timeout: 2000 }).catch(() => undefined);
  await expect(pageStatus(page)).toBeVisible();
}

/** Waits for the text of the whole book. A long one can be read before that, up to where the text is ready. */
export async function showWholeBook(page: Page, timeout = 60_000) {
  await showBook(page, timeout);
  await expect(async () => {
    const newer = page.getByRole('button', { name: 'Show it' });
    if (await newer.isVisible()) await newer.click({ timeout: 1000 });
    await expect(page.locator('div.reflow-strip')).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout });
}

/** Turns pages until something stands on the pages that are shown. */
export async function turnTo(page: Page, wanted: Locator) {
  const shown = page.locator('.reflow-page:not([inert])').filter({ has: wanted });
  while (await shown.count() === 0) {
    const status = await pageStatus(page).textContent();
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).not.toHaveText(status!);
  }
}

export async function closeBook(page: Page) {
  await page.getByRole('button', { name: 'Close book' }).click();
  await expect(page.getByRole('heading', { name: 'Books on this device' })).toBeVisible();
}

/** Whether something dark is drawn on a canvas. */
export const hasInk = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => {
  const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
  return data.some((value, index) => index % 4 === 0 && value < 128 && data[index + 3] === 255);
});

export async function openStorage(page: Page) {
  await page.goto('/app#reader');
  await expect(page.getByRole('heading', { name: 'Storage on this device' })).toBeVisible();
}

/** What is really in the private file system, read without any app code. */
export function privateFiles(page: Page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('reader-files', { create: true });
    const entries = (directory as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values();
    const files: { name: string; size: number }[] = [];
    for await (const handle of entries) files.push({ name: handle.name, size: (await handle.getFile()).size });
    return files;
  });
}

export type StoreName = 'books' | 'imports' | 'pages' | 'annotations' | 'positions';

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
