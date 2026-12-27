import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SavedPage, StoredBook } from '../apps/web/src/storage/library-db';
import type { Annotation, ReadingPosition } from '../apps/web/src/storage/reading';
import {
  announcement, bookNamed, books, bookStores, changeRecords, choose, chooser, closeBook, fixture, hasInk, isWindowsWebkit, openPanel, openStorage, original,
  originalStatus, pageStatus, privateFiles, quiet, records, reload, savedPages, showBook, showOriginal, showWholeBook, stage,
} from './reader-page';

type LargePdf = { path: string; bytes: number };
const generator: {
  writeLargePdf(path: string, options: { pageCount: number; imageSide: number }): Promise<LargePdf>;
} = await import(new URL('../scripts/large-pdf.mjs', import.meta.url).href);

const novel = fixture('novel.pdf');
const small = fixture('single-column.pdf');
const smallText = 'Rain softened the path to the old bridge.';

let directory: string;
/** Over the limit of a file that is not stored. */
let large: LargePdf;
/** Takes long enough to be interrupted. */
let manyPages: LargePdf;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  directory = await mkdtemp(join(tmpdir(), 'rq-'));
  large = await generator.writeLargePdf(join(directory, 'large.pdf'), { pageCount: 3, imageSide: 2000 });
  manyPages = await generator.writeLargePdf(join(directory, 'many-pages.pdf'), { pageCount: 400, imageSide: 0 });
});
test.afterAll(async () => { await rm(directory, { recursive: true, force: true, maxRetries: 5 }); });
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1280, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const marks = (page: Page) => page.locator('.reflow-page:not([inert]) mark');
const message = (page: Page) => page.locator('.reflow-message');
const strip = (page: Page) => page.locator('.reflow-strip');
const bookIn = async (page: Page) => (await records<StoredBook>(page, 'books'))[0]!;

async function openPdf(page: Page, file: Parameters<ReturnType<typeof chooser>['setInputFiles']>[0], timeout?: number) {
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(file);
  await showBook(page, timeout);
}

/** Goes some pages into the open book and returns what the reader sees there. */
async function readOn(page: Page, turns: number) {
  for (let turn = 0; turn < turns; turn += 1) {
    const before = await pageStatus(page).textContent();
    await stage(page).press('ArrowRight');
    await expect(pageStatus(page)).not.toHaveText(before!);
  }
  return await pageStatus(page).textContent() ?? '';
}

/** Highlights words that stand in one text node of a visible page. */
async function highlight(page: Page, words: string) {
  await expect(page.locator('.reflow-page:not([inert])').filter({ hasText: words }).first()).toBeVisible();
  await page.evaluate((words) => {
    for (const element of document.querySelectorAll('.reflow-page:not([inert]) [data-block-id]')) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const at = node.data.indexOf(words);
        if (at === -1) continue;
        getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
        return;
      }
    }
    throw new Error('Those words are not on a visible page.');
  }, words);
  await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight' }).click();
}

/** Remembers the page each text recognition was for, across reloads. */
async function watchRecognitions(page: Page) {
  const seen: string[] = [];
  await page.exposeFunction('onRecognition', (during: string) => { seen.push(during); });
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function postMessage(this: Worker, data: unknown, ...rest: unknown[]) {
      if ((data as { action?: string } | null)?.action === 'recognize') {
        const during = document.querySelector('.reflow-strip p')?.textContent ?? '';
        void (window as unknown as { onRecognition: (during: string) => void }).onRecognition(during);
      }
      return Reflect.apply(send, this, [data, ...rest]);
    } as typeof send;
  });
  return seen;
}

test('a reload comes back to the open book and the place in it', async ({ page }) => {
  await openPdf(page, novel);
  await expect(page).toHaveURL(/#reader\/[0-9a-f-]{36}$/);
  const place = await readOn(page, 3);
  const words = await page.locator('.reflow-page:not([inert])').allInnerTexts();
  await reload(page);
  await expect(pageStatus(page)).toHaveText(place);
  expect(await page.locator('.reflow-page:not([inert])').allInnerTexts()).toEqual(words);

  // The place in the original pages is kept as well.
  await showOriginal(page);
  await page.getByRole('spinbutton', { name: 'Page' }).fill('9');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(originalStatus(page)).toHaveText(/^Original page 9 of/);
  await reload(page);
  await expect(originalStatus(page)).toHaveText(/^Original page 9 of/);
  await page.getByRole('button', { name: 'Read as a book' }).click();
  await expect(pageStatus(page)).toContainText(/PDF pages \d+–(9|1\d)/);

  // Without the address, the list of books leads to the same place.
  const left = await pageStatus(page).textContent();
  await page.goto('about:blank');
  await openStorage(page);
  await expect(books(page)).toContainText(/novel\.pdf.*13 pages.*Ready to read as a book\./s);
  await books(page).getByRole('button', { name: 'Open' }).click();
  await expect(pageStatus(page)).toHaveText(left!);

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Books on this device' })).toBeVisible();
});

test('an address of a book that is not here says so', async ({ page }) => {
  await page.goto('/app#reader/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('alert')).toHaveText('This book is not stored on this device.');
  await closeBook(page);
  await expect(page.getByText('No books are stored yet.')).toBeVisible();
});

test('the same PDF opens the stored book at its place', async ({ page }) => {
  await openPdf(page, novel);
  const place = await readOn(page, 2);
  await closeBook(page);
  await chooser(page).setInputFiles({ name: 'another name.pdf', mimeType: 'application/pdf', buffer: await readFile(novel) });
  await expect(announcement(page, 'This PDF is already stored as novel.pdf. Nothing was added.')).toBeVisible();
  await expect(pageStatus(page)).toHaveText(place);
  await closeBook(page);
  await expect(books(page)).toHaveCount(1);
});

test('highlights survive a reload and a text whose blocks were numbered anew', async ({ page }) => {
  await openPdf(page, novel);
  const words = 'at the corner of Tallow Street';
  await highlight(page, words);
  await expect(message(page)).toHaveText('Highlighted.');
  const [saved] = await records<Annotation>(page, 'annotations');
  expect(saved).toMatchObject({ kind: 'highlight', locator: { quote: { exact: words }, source: [{ pageIndex: 1 }] } });
  await page.reload();
  await expect(marks(page)).toHaveText([words]);

  // As if another version had made it: its ids and offsets now mean something else.
  await changeRecords(page, 'annotations', {
    locator: { ...saved!.locator, revisionId: 'older', ranges: [{ blockId: saved!.locator.ranges[0]!.blockId, start: 0, end: words.length }] },
  });
  await page.reload();
  await expect(marks(page)).toHaveText([words]);

  // Words that are gone from the text are shown as unplaced, never put on something similar.
  await changeRecords(page, 'annotations', {
    locator: { ...saved!.locator, quote: { ...saved!.locator.quote, exact: 'at the corner of Mallow Street' } },
  });
  await page.reload();
  const panel = await openPanel(page, 'Highlights');
  await expect(panel).toContainText('These words were not found in this version of the text');
  await expect(marks(page)).toHaveCount(0);
  await panel.getByRole('button', { name: 'View original page 2' }).click();
  await expect(originalStatus(page)).toHaveText(/^Original page 2 of/);
  await expect(original(page).locator('.original-highlight').first()).toBeVisible();
  await page.getByRole('button', { name: 'Read as a book' }).click();
  await panel.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('button', { name: 'Highlights', exact: true })).toBeVisible();
  expect(await records(page, 'annotations')).toEqual([]);
});

test('a new version of the extraction reads the book again while the old text is read', async ({ page }) => {
  const recognitions = await watchRecognitions(page);
  await openPdf(page, fixture('mixed-scan.pdf'), 45_000);
  await closeBook(page);
  expect(recognitions.length).toBeGreaterThan(0);
  recognitions.length = 0;
  const pages = await savedPages(page);
  // What an older extraction would have left: the first line of the digital pages is missing.
  await page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(['books', 'pages'], 'readwrite');
    transaction.objectStore('books').openCursor().onsuccess = ({ target }) => {
      const cursor = (target as IDBRequest<IDBCursorWithValue | null>).result;
      cursor?.update({ ...cursor.value, text: { ...cursor.value.text, extraction: 0 } });
    };
    transaction.objectStore('pages').openCursor().onsuccess = ({ target }) => {
      const cursor = (target as IDBRequest<IDBCursorWithValue | null>).result;
      if (!cursor) return;
      const { page, ocr } = cursor.value;
      cursor.update({ ...cursor.value, extraction: 0, page: { ...page, runs: ocr === null ? page.runs.slice(1) : page.runs } });
      cursor.continue();
    };
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
  });
  await expect(books(page)).toBeVisible();
  await page.reload();
  await expect(books(page)).toContainText('Its text is improved when you open it.');
  await books(page).getByRole('button', { name: 'Open' }).click();
  await expect(stage(page)).toBeVisible();
  await expect(strip(page)).toContainText('A better version of the text is ready.');
  await strip(page).getByRole('button', { name: 'Show it' }).click();
  await expect(strip(page)).toHaveCount(0);
  await expect(stage(page)).toContainText('The station is open');
  // Scans keep their recognized text, which only depends on the version of the recognition.
  expect(recognitions).toEqual([]);
  expect((await savedPages(page)).map(({ page: { runs } }) => runs.length)).toEqual(pages.map(({ page: { runs } }) => runs.length));
  expect(await bookIn(page)).toMatchObject({ text: { extraction: 2, nextPage: pages.length, savedPages: pages.length } });
});

test('interrupted preparation goes on without recognizing a finished page again', async ({ page }) => {
  const recognitions = await watchRecognitions(page);
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(fixture('scan-formats.pdf'));
  await expect.poll(async () => (await savedPages(page)).length, { intervals: [50] }).toBeGreaterThan(0);
  const [first] = await savedPages(page);
  expect(first).toMatchObject({ pageIndex: 0, ocr: 2, failed: false });
  await page.reload();
  const kept = (await savedPages(page)).length;
  expect(kept).toBeLessThan(4);
  recognitions.length = 0;
  await expect(original(page)).toBeVisible();
  await showBook(page, 60_000);
  expect(recognitions.length).toBeGreaterThan(0);
  for (const during of recognitions) expect(Number(/Page (\d+) of 4/.exec(during)?.[1])).toBeGreaterThan(kept);
  await expect(stage(page)).toContainText('THE RIVER IS CALM');
  expect((await savedPages(page))[0]).toEqual(first);

  // A finished book opens as a book, without any recognition at all.
  recognitions.length = 0;
  await page.reload();
  await expect(pageStatus(page)).toContainText('Page');
  await expect(original(page)).toHaveCount(0);
  expect(recognitions).toEqual([]);
});

test('stops and continues preparing the text on request', async ({ page }) => {
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(manyPages.path);
  await strip(page).getByRole('button', { name: 'Stop' }).click();
  await expect(strip(page)).toContainText('Stopped. The pages read so far are kept.');
  await page.waitForTimeout(300);
  const { nextPage } = (await bookIn(page)).text;
  expect(nextPage).toBeLessThan(400);
  await page.waitForTimeout(300);
  expect((await bookIn(page)).text.nextPage).toBe(nextPage);
  // Pages read before must not be read again.
  await changeRecords(page, 'pages', { failed: false, marker: true });
  await strip(page).getByRole('button', { name: 'Continue' }).click();
  await showWholeBook(page);
  const pages = await savedPages(page);
  expect(pages).toHaveLength(400);
  expect(pages.filter((saved) => 'marker' in saved)).toHaveLength(nextPage);
});

test('reads pages again whose scan could not be recognized', async ({ page }) => {
  await page.route('**/*traineddata*', (route) => route.abort());
  await openPdf(page, fixture('clean-scan.pdf'));
  await expect(strip(page)).toContainText('1 page could not be read. The original page shows what is missing.');
  await page.unroute('**/*traineddata*');
  await page.reload();
  await expect(pageStatus(page)).toBeVisible();
  // Not by itself, because it may fail each time.
  await strip(page).getByRole('button', { name: 'Read it again' }).click();
  await strip(page).getByRole('button', { name: 'Show it' }).click({ timeout: 45_000 });
  await expect(stage(page)).toContainText('THE RIVER IS CALM');
  await expect(strip(page)).toHaveCount(0);
  expect(await bookIn(page)).toMatchObject({ text: { failedPages: [] } });
});

test('the original is read while the text is prepared, and stays until the reader leaves it', async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/*traineddata*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(fixture('scan-formats.pdf'));
  await expect(strip(page)).toContainText('Page 1 of 4 is a scan. Reading its text…');
  await expect(page.getByRole('progressbar', { name: 'Pages read' })).toHaveAttribute('max', '4');
  await expect.poll(() => hasInk(original(page).getByRole('img', { name: 'Original page 1' }))).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(originalStatus(page)).toHaveText('Original page 2 of 4');
  await expect(page.getByRole('button', { name: 'Read as a book' })).toHaveCount(0);

  release();
  const read = page.getByRole('button', { name: 'Read as a book' });
  await expect(read).toBeVisible({ timeout: 60_000 });
  await expect(strip(page)).toContainText('The text is ready.');
  await page.waitForTimeout(500);
  await expect(originalStatus(page)).toHaveText('Original page 2 of 4');
  await read.press('Enter');
  await expect(pageStatus(page)).toContainText('PDF page');
  await expect(stage(page)).toBeFocused();
});

test('a text that is ready at once opens by itself', async ({ page }) => {
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(small);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
});

test('opens and reads a PDF over 32 MB', async ({ page }) => {
  expect(large.bytes).toBeGreaterThan(32 * 1024 * 1024);
  await page.goto('/app#reader');
  await chooser(page).setInputFiles(large.path);
  await expect(original(page).getByRole('region', { name: 'Page 1', exact: true }).locator('canvas[data-drawn]')).toBeVisible({ timeout: 45_000 });
  await showBook(page, 60_000);
  await expect(stage(page)).toContainText('Page 1 of 3');
});

test.describe('a PDF with a password', () => {
  const form = (page: Page) => page.getByRole('form', { name: 'password.pdf needs a password' });
  const field = (page: Page) => page.getByLabel('Password of this PDF');

  test('asks again after a wrong one, and at each opening, and keeps it nowhere', async ({ page }) => {
    const logged: string[] = [];
    page.on('console', (entry) => logged.push(entry.text()));
    const sent: string[] = [];
    page.on('request', (request) => sent.push(`${request.url()} ${request.postData() ?? ''}`));
    await page.goto('/app#reader');
    await chooser(page).setInputFiles(fixture('password.pdf'));
    await expect(field(page)).toBeFocused();
    await expect(form(page)).toContainText('is never stored, so you are asked again the next time you open this book');
    await field(page).fill('candle');
    await page.keyboard.press('Enter');
    await expect(form(page).getByRole('alert')).toHaveText('That is not the password of this PDF. Try again.');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).toHaveAccessibleDescription(/not the password/);
    // The same wrong password again gets an answer too.
    await field(page).fill('candle');
    await page.keyboard.press('Enter');
    await expect(form(page).getByRole('alert')).toBeVisible();
    await field(page).fill('lantern');
    await page.keyboard.press('Enter');
    await showBook(page);
    await expect(stage(page)).toContainText('The Locked Drawer');

    await page.reload();
    await field(page).fill('lantern');
    await form(page).getByRole('button', { name: 'Open' }).click();
    await expect(stage(page)).toContainText('The Locked Drawer');

    const kept = JSON.stringify([
      ...await Promise.all((['books', 'imports', 'pages', 'annotations', 'positions'] as const).map((store) => records(page, store))),
      await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, location.href, JSON.stringify(history.state)]),
    ]);
    for (const secret of ['lantern', 'candle']) {
      expect(kept).not.toContain(secret);
      expect([...logged, ...sent].join('\n')).not.toContain(secret);
    }
  });

  test('can be left alone', async ({ page }) => {
    await page.goto('/app#reader');
    await chooser(page).setInputFiles(fixture('password.pdf'));
    await form(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#reader$/);
    await expect(books(page)).toContainText('Asks for its password each time you open it.');
  });
});

test('deleting a book removes everything that belongs to it, also in another tab', async ({ page, context, browserName }) => {
  test.skip(isWindowsWebkit(browserName), 'The Windows build of WebKit has no private files.');
  await openPdf(page, novel);
  await highlight(page, 'at the corner of');
  await expect(message(page)).toHaveText('Highlighted.');
  await readOn(page, 1);
  await expect.poll(async () => (await records(page, 'positions')).length).toBe(1);

  const other = await context.newPage();
  await openStorage(other);
  // Every store that keeps something about a book has a record of this one, and one of another book.
  const { id } = await bookIn(other);
  const settings = (bookId: string) => [`book:${bookId}`, `book:${bookId}:part`];
  await other.evaluate(async ({ ids, stores, settings }) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction([...stores, 'preferences'], 'readwrite');
    for (const bookId of ids) {
      for (const store of stores) transaction.objectStore(store).put({ id: `${store} of ${bookId}`, bookId, pageIndex: 999, part: 0 });
    }
    for (const setting of settings) transaction.objectStore('preferences').put({ id: setting, value: 1, updatedAt: 1 });
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
  }, { ids: [id, 'another'], stores: bookStores, settings: [...settings(id), ...settings('another'), 'reader'] });

  await books(other).getByRole('button', { name: 'Delete' }).click();
  const dialog = other.getByRole('dialog', { name: 'Delete this book?' });
  await expect(dialog).toContainText('The stored copy of novel.pdf, its prepared text, your place in it and your 2 highlights will be removed');
  await dialog.getByRole('button', { name: 'Delete book' }).click();
  await expect(announcement(other, 'Deleted novel.pdf.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('novel.pdf was deleted in another tab.');
  await page.waitForTimeout(500);
  for (const store of ['books', 'imports'] as const) expect(await records(other, store)).toEqual([]);
  for (const store of bookStores) expect(await records(other, store), store).toMatchObject([{ bookId: 'another' }]);
  expect((await records<{ id: string }>(other, 'preferences')).map(({ id }) => id)).toEqual([...settings('another'), 'reader']);
  expect(await privateFiles(other)).toEqual([]);
});

test('a reload comes back to the original pages when they were chosen', async ({ page }) => {
  await openPdf(page, novel);
  await showOriginal(page);
  await expect(originalStatus(page)).toContainText('Original page 1');
  await expect.poll(async () => (await records<ReadingPosition>(page, 'positions'))[0]?.mode).toBe('original');
  await page.reload();
  await expect(originalStatus(page)).toContainText('Original page 1');
});

test('a reload comes back to the text after a look at the original page', async ({ page }) => {
  await openPdf(page, novel);
  await showOriginal(page);
  await expect(originalStatus(page)).toContainText('Original page 1');
  await showBook(page);
  await expect.poll(async () => (await records<ReadingPosition>(page, 'positions'))[0]?.mode).toBe('text');
  await page.reload();
  await expect(pageStatus(page)).toContainText('Page');
});

test('says when a highlight could not be saved', async ({ page }) => {
  await openPdf(page, novel);
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  await highlight(page, 'at the corner of');
  await expect(message(page)).toContainText('The highlight was not saved. There is not enough browser storage.');
  await expect(marks(page)).toHaveCount(0);
  await expect(page.locator('.reflow-toast')).toHaveAttribute('data-kind', 'problem');
});

test.describe('two tabs', () => {
  test('keep each other’s highlights', async ({ page, context }) => {
    await openPdf(page, novel);
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(pageStatus(other)).toContainText(/Pages? 1/);
    await highlight(page, 'at the corner of');
    await expect(marks(other)).toHaveText(['at the corner of']);
    await highlight(other, 'counted lamps');
    await expect(marks(page)).toHaveCount(2);
    await Promise.all([page.reload(), other.reload()]);
    for (const tab of [page, other]) await expect(tab.getByRole('button', { name: 'Highlights (2)' })).toBeVisible();
  });

  test('prepare a book only once, and the second goes on when the first is closed', async ({ page, context }) => {
    await page.goto('/app#reader');
    await chooser(page).setInputFiles(manyPages.path);
    await expect.poll(async () => (await bookIn(page))?.text.nextPage ?? 0).toBeGreaterThan(3);
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(strip(other)).toContainText('Another tab is preparing the text of this book. You can go on reading here.');
    await expect(original(other).getByRole('region', { name: 'Page 1', exact: true }).locator('canvas[data-drawn]')).toBeVisible();
    await original(other).getByRole('button', { name: 'Next' }).click();
    await expect(originalStatus(other)).toHaveText('Original page 2 of 400');
    await page.close();
    await expect(strip(other)).toContainText('Preparing the text. Page');
    await showWholeBook(other);
    const pages = await records<SavedPage>(other, 'pages');
    expect(pages.map(({ pageIndex }) => pageIndex)).toEqual(Array.from({ length: 400 }, (_, index) => index));
  });
});

test('a tab that waited offers the text that another tab improved', async ({ page, context }) => {
  test.setTimeout(150_000);
  await openPdf(page, manyPages.path, 60_000);
  await showWholeBook(page);
  const book = await bookIn(page);
  await changeRecords(page, 'books', { text: { ...book.text, extraction: 0, nextPage: 0 } });
  await changeRecords(page, 'pages', { extraction: 0 });
  const other = await context.newPage();
  await page.goto('about:blank');
  await Promise.all([page, other].map((tab) => tab.goto(`/app#reader/${book.id}`)));
  await expect(page.getByRole('button', { name: 'Show it' })).toBeVisible({ timeout: 60_000 });
  await expect(other.getByRole('button', { name: 'Show it' })).toBeVisible({ timeout: 60_000 });
});

for (const blocked of ['indexedDB', 'isSecureContext'] as const) {
  test(`reads without storing when ${blocked === 'indexedDB' ? 'IndexedDB is blocked' : 'the origin is not secure'}, and says so`, async ({ page }) => {
    await page.addInitScript((blocked) => {
      if (blocked === 'isSecureContext') {
        Object.defineProperty(window, 'isSecureContext', { value: false });
        return;
      }
      Object.defineProperty(IDBFactory.prototype, 'open', {
        value: () => { throw new DOMException('Blocked', 'SecurityError'); },
      });
    }, blocked);
    await page.goto('/app#reader');
    await expect(page.getByRole('alert')).toHaveText(
      'This browser does not let the app store files here. Private browsing can cause this. You can still read a PDF of up to 32 MB here, but nothing will be kept.',
    );
    await expect(page.getByText('No books are stored yet.')).toHaveCount(0);
    await chooser(page).setInputFiles(small);
    await showBook(page);
    await expect(stage(page)).toContainText(smallText);
    await expect(page.getByRole('note').filter({ hasText: 'This book is not stored.' })).toContainText(
      'This book is not stored. Your place and your highlights are lost when you close or reload this tab.',
    );
    await highlight(page, 'Rain softened');
    await expect(marks(page)).toHaveText(['Rain softened']);
    await expect(page.getByRole('button', { name: 'Highlights (1)' })).toBeVisible();
    await expect(await openPanel(page, 'Highlights')).toContainText('Kept only until you close or reload this tab.');
    await expect(page).toHaveURL(/#reader$/);
    await page.getByRole('button', { name: 'Back to your books' }).click();
    await expect(stage(page)).toHaveCount(0);

    await chooser(page).setInputFiles(large.path);
    await expect(page.getByRole('alert').filter({ hasText: 'large.pdf' })).toHaveText('large.pdf is too large to open without storing it. The limit is 32 MB.');
  });
}

test('offers to read a PDF without storing it when the storage is full', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test limit the storage.');
  await openStorage(page);
  const session = await context.newCDPSession(page);
  await session.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: 1000 });
  await chooser(page).setInputFiles(small);
  await expect(page.getByRole('alert')).toContainText('not enough browser storage');
  await page.getByRole('button', { name: 'Read it without storing it' }).click();
  await showBook(page);
  await expect(page.getByRole('note').filter({ hasText: 'This book is not stored.' })).toBeVisible();
});

/** The library exactly as version 1 of the app made it, with one book whose file is in place. */
async function makeVersion1(page: Page, keepOpen = false) {
  await page.goto(quiet);
  const bytes = await readFile(small);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await page.evaluate(async ({ bytes, sha256, keepOpen }) => {
    const fileId = crypto.randomUUID();
    const files = await (await navigator.storage.getDirectory()).getDirectoryHandle('reader-files', { create: true });
    const writer = await (await files.getFileHandle(fileId, { create: true })).createWritable();
    await writer.write(new Uint8Array(bytes));
    await writer.close();
    const open = indexedDB.open('reader-library', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('books', { keyPath: 'id' }).createIndex('sha256', 'sha256', { unique: true });
      open.result.createObjectStore('imports', { keyPath: 'id' });
      open.result.createObjectStore('pages');
    };
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(['books', 'pages'], 'readwrite');
    transaction.objectStore('books').add({
      id: 'old-book', fileId, store: 'opfs', name: 'old.pdf', size: bytes.length, sha256, addedAt: 5, pageCount: 2,
      processedPages: 2, failedPages: 0, damagedPages: 0, damaged: false, problem: null,
    });
    transaction.objectStore('pages').add({ status: 'text', text: 'plain', truncated: false }, ['old-book', 0]);
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    // Version 1 did not let go of its database for a newer one until it was closed.
    if (keepOpen) (window as unknown as { library: IDBDatabase }).library = open.result;
    else open.result.close();
  }, { bytes: [...bytes], sha256, keepOpen });
}

test('takes over the library of version 1 with its files', async ({ page, browserName }) => {
  test.skip(isWindowsWebkit(browserName), 'The Windows build of WebKit has no private files.');
  await makeVersion1(page);
  await openStorage(page);
  await expect(books(page)).toContainText('old.pdf');
  await expect(books(page)).toContainText('Its text is prepared when you open it.');
  expect(await records(page, 'pages')).toEqual([]);
  await books(page).getByRole('button', { name: 'Open' }).click();
  await showBook(page);
  await expect(stage(page)).toContainText(smallText);
  expect(await bookIn(page)).toMatchObject({ id: 'old-book', addedAt: 5, text: { nextPage: 2, savedPages: 2, failedPages: [] } });
  expect(await bookIn(page)).not.toHaveProperty('processedPages');
  expect(await savedPages(page)).toHaveLength(2);
});

test('takes over the library of version 2 with its text, its highlights and its place', async ({ page }) => {
  await openPdf(page, novel);
  const words = 'at the corner of Tallow Street';
  await highlight(page, words);
  await expect(marks(page)).toHaveText([words]);
  const place = await readOn(page, 2);
  await expect.poll(async () => (await records<ReadingPosition>(page, 'positions'))[0]?.mode).toBe('text');
  const address = page.url();
  await page.goto(quiet);
  // The same records in a library exactly as version 2 of the app made it. There a highlight had no colour.
  await page.evaluate(async () => {
    const done = (request: IDBRequest) => new Promise((resolve) => { request.onsuccess = resolve; });
    const open = indexedDB.open('reader-library');
    await done(open);
    const kept = new Map<string, unknown[]>();
    for (const store of ['books', 'pages', 'annotations', 'positions']) {
      const request = open.result.transaction(store).objectStore(store).getAll();
      await done(request);
      kept.set(store, request.result);
    }
    open.result.close();
    await done(indexedDB.deleteDatabase('reader-library'));
    const old = indexedDB.open('reader-library', 2);
    old.onupgradeneeded = () => {
      old.result.createObjectStore('books', { keyPath: 'id' }).createIndex('sha256', 'sha256', { unique: true });
      old.result.createObjectStore('imports', { keyPath: 'id' });
      old.result.createObjectStore('pages', { keyPath: ['bookId', 'pageIndex'] });
      old.result.createObjectStore('annotations', { keyPath: 'id' }).createIndex('bookId', 'bookId');
      old.result.createObjectStore('positions', { keyPath: 'bookId' });
    };
    await done(old);
    const transaction = old.result.transaction([...kept.keys()], 'readwrite');
    for (const [store, all] of kept) {
      for (const record of all as { color?: string }[]) {
        delete record.color;
        transaction.objectStore(store).add(record);
      }
    }
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    old.result.close();
  });
  const pages = await savedPages(page);
  expect(pages.length).toBeGreaterThan(0);

  await page.goto(address);
  await expect(pageStatus(page)).toHaveText(place);
  await expect(page.getByRole('button', { name: 'Highlights (1)' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(marks(page)).toHaveText([words]);
  await expect(marks(page)).toHaveAttribute('data-color', 'yellow');
  expect(await savedPages(page)).toEqual(pages);
  const library = await page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const found = { version: open.result.version, stores: [...open.result.objectStoreNames] };
    open.result.close();
    return found;
  });
  expect(library).toEqual({
    version: 3,
    stores: [...bookStores, 'books', 'imports', 'preferences', 'collections', 'tags', 'backups', 'drafts'].sort(),
  });
  // The new stores can be used at once.
  const panel = await openPanel(page, 'Appearance');
  await choose(panel, 'Sepia');
  await expect.poll(async () => (await records<{ id: string }>(page, 'preferences')).map(({ id }) => id)).toEqual(['reader']);
});

test('waits for a tab with the old version and goes on when that is closed', async ({ page, context, browserName }) => {
  test.skip(isWindowsWebkit(browserName), 'The Windows build of WebKit has no private files.');
  await makeVersion1(page, true);
  const other = await context.newPage();
  await other.goto('/app#reader');
  await expect(other.getByRole('alert')).toContainText('Another tab still uses an older version of this app. Close that tab to go on here.');
  await page.close();
  await expect(books(other)).toContainText('old.pdf');
  await expect(other.getByRole('alert')).toHaveCount(0);
});

test('leaves the library of a newer version alone', async ({ page, browserName }) => {
  test.skip(isWindowsWebkit(browserName), 'The Windows build of WebKit has no private files.');
  await makeVersion1(page);
  await openStorage(page);
  await page.goto(quiet);
  await page.evaluate(async () => {
    const open = indexedDB.open('reader-library', 4);
    open.onupgradeneeded = () => { open.result.createObjectStore('future'); };
    await new Promise((resolve) => { open.onsuccess = resolve; });
    open.result.close();
  });
  await page.goto('/app#reader');
  await expect(page.getByRole('alert')).toContainText('The stored books were saved by a newer version of this app.');
  await expect(page.getByRole('list', { name: 'Stored books' })).toHaveCount(0);
  await chooser(page).setInputFiles(novel);
  await expect(page.getByRole('alert').first()).toContainText('newer version');
  expect(await privateFiles(page)).toHaveLength(1);
  expect(await page.evaluate(async () => (await indexedDB.databases()).find(({ name }) => name === 'reader-library')?.version)).toBe(4);
  expect(await records(page, 'books')).toHaveLength(1);
});

test('asks for lasting storage only after the first book and says what the browser answered', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { asked: number };
    state.asked = 0;
    StorageManager.prototype.persisted = () => Promise.resolve(false);
    StorageManager.prototype.persist = () => {
      state.asked += 1;
      return Promise.resolve(false);
    };
  });
  const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
  await openStorage(page);
  expect(await asked()).toBe(0);
  await chooser(page).setInputFiles(small);
  await showBook(page);
  expect(await asked()).toBe(1);
  await closeBook(page);
  await expect(page.getByText('The browser may remove stored books when the device runs low on space. Keep your originals.')).toBeVisible();
  await page.getByRole('button', { name: 'Ask the browser to keep books' }).click();
  await expect(page.getByText('The browser did not agree.')).toBeVisible();
});

test('a book opens where it was left when its place is no longer in the text', async ({ page }) => {
  await openPdf(page, novel);
  await readOn(page, 4);
  await expect.poll(async () => (await records<ReadingPosition>(page, 'positions'))[0]?.locator.quote.exact.length ?? 0).toBeGreaterThan(0);
  const [position] = await records<ReadingPosition>(page, 'positions');
  const pdfPage = position!.locator.source[0]!.pageIndex + 1;
  await page.goto(quiet);
  await changeRecords(page, 'positions', {
    locator: { ...position!.locator, ranges: [], quote: { ...position!.locator.quote, exact: 'words of another version' } },
  });
  await page.goto(`/app#reader/${position!.bookId}`);
  await expect(pageStatus(page)).toContainText(new RegExp(`PDF pages? (?:\\d+–)?${pdfPage}(?:–|$|\\D)`));
  await expect(bookNamed(page, 'novel.pdf')).toHaveCount(0);
});
