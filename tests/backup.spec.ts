import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, firefox, test, webkit } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { serveBackupDemo } from '../apps/web/src/backup/demo/serve.ts';
import {
  addBook, button, bytesOf, canonical, choose, chosenFile, dump, linesOf, mockPicker, openDemo, part, patchDirectory, putRecords, repack, saveBackup, textOf, toLines,
  unpack, withoutPicker,
} from './backup-page';
import type { Content, Dump } from './backup-page';
import { addBook as addToLibrary, openBook, openDetails, openLibrary, waitForDetails } from './library-page';
import { fixture, records, showBook } from './reader-page';

// The backup on its own page. The last test uses the finished app.
let demo: Awaited<ReturnType<typeof serveBackupDemo>>;
test.beforeAll(async ({ headless }, { project, workerIndex }) => {
  void headless;
  demo = await serveBackupDemo(join(project.outputDir, `backup-demo-${workerIndex}`));
});
test.afterAll(async () => { await demo.close(); });

const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const ids = {
  collection: uuid(1), tag: uuid(2), cover: uuid(3), sound: uuid(4), highlight: uuid(5), bookmark: uuid(6), correction: uuid(7), session: uuid(8), otherNote: uuid(9), otherCollection: uuid(10),
};
const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const day = 24 * 60 * 60 * 1000;
const picture = 'image/png,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const sound = `audio/wav,${Buffer.from('RIFF____WAVEfmt a little rain').toString('base64')}`;

const locator = (pageIndex: number, exact: string) => ({
  revisionId: 'r1', ranges: [{ blockId: 'b1', start: 0, end: exact.length }], quote: { exact, prefix: '', suffix: '' }, source: [{ pageIndex, boxes: [[0.1, 0.2, 0.9, 0.25]] }],
});
const scenes = {
  version: 1, mix: { picture: 'rain', tint: 'candle', strength: 30, sound: `own:${ids.sound}`, volume: 50 }, muted: false, still: true, playsHidden: false, presets: [],
  files: [{ id: ids.sound, kind: 'sound', name: 'My rain', seconds: 3 }],
};

/** The name of a file that a closed tab did not get to. */
const waitingFile = (name: string) => ({ id: `waiting:${uuid(22)}`, names: [name], startedAt: 1, updatedAt: 1 });

/** Something in every store that belongs to the reader. */
const everything = (first: string, second: string, files: Map<string, unknown>) => ({
  collections: [{ id: ids.collection, name: 'Poetry „ü“', createdAt: 1, updatedAt: 2 }],
  tags: [{ id: ids.tag, name: 'Later', key: 'later', createdAt: 1, updatedAt: 2 }],
  details: [{
    bookId: first, title: 'My <b>title</b>', author: null, foundTitle: 'Found', foundAuthor: 'Somebody', foundIn: files.get(first), coverId: ids.cover, isOwnCover: true,
    isFavorite: true, status: 'reading', collectionIds: [ids.collection], tagIds: [ids.tag], lastOpenedAt: 5000, updatedAt: 6000,
    changedAt: { title: 5500, isFavorite: 5600, status: 5700, cover: 5800 },
  }],
  annotations: [
    { id: ids.highlight, bookId: first, kind: 'highlight', locator: locator(0, 'Rain softened the path'), color: 'green', note: 'A note\nwith two lines', createdAt: 10, updatedAt: 20, changedAt: { color: 10, note: 20 } },
    { id: ids.bookmark, bookId: second, kind: 'bookmark', locator: locator(0, ''), createdAt: 11, updatedAt: 11 },
  ],
  positions: [{ bookId: first, mode: 'text', locator: locator(0, 'softened'), updatedAt: 30, adviceSeen: true }],
  sessions: [{ id: ids.session, bookId: first, startedAt: 1000, endedAt: 90_000, activeMs: 60_000, localDate: '2026-12-20', timeZone: 'Asia/Kathmandu' }],
  coverage: [{ bookId: first, pages: [[0, 1]], pageCount: 1, chapters: [[0, 1]], updatedAt: 40 }],
  corrections: [{ id: ids.correction, bookId: first, locator: locator(0, 'teh path'), text: 'the path', history: [{ text: 'th path', at: 3 }], createdAt: 1, updatedAt: 4 }],
  preferences: [
    { id: 'reader-settings', value: { fontSize: 21, nested: [1, null, { a: 'b' }] }, updatedAt: 50 },
    { id: `book:${first}`, value: { fontSize: 25 }, updatedAt: 51 },
    { id: 'scenes', value: scenes, updatedAt: 52 },
    // These belong to the device.
    { id: 'background-text', value: [{ id: first, place: 1, count: 2 }], updatedAt: 53 },
    { id: 'dictionary', value: { online: true }, updatedAt: 54 },
  ],
  assets: [
    { id: ids.cover, kind: 'cover', bookId: first, createdAt: 60, file: picture },
    { id: ids.sound, kind: 'scene', createdAt: 61, file: sound },
    { id: uuid(20), kind: 'text', bookId: first, createdAt: 62, file: 'application/json,e30=' },
  ],
  drafts: [{ id: uuid(21), text: 'unsent', diagnostics: null, createdAt: 1, updatedAt: 1 }, waitingFile('waiting-here.pdf')],
});

async function fill(page: Page) {
  const first = await addBook(page, 'single-column.pdf');
  const second = await addBook(page, 'two-column.pdf');
  const files = new Map((await dump(page)).books!.map(({ id, fileId }) => [String(id), fileId]));
  await putRecords(page, everything(first, second, files));
  await page.reload();
  return { first, second };
}

const ofDevice = ['background-text', 'dictionary', 'backup-since'];

/** The dump of a library as it is expected on another device. */
const shared = ({ preferences = [], assets = [], ...rest }: Dump) => canonical({
  ...rest, preferences: preferences.filter(({ id }) => !ofDevice.includes(String(id))), assets: assets.filter(({ kind }) => kind !== 'text'),
});

/** A library with something of everything and its backup. Made once for each worker. */
let source: Promise<{ backup: Uint8Array<ArrayBuffer>; library: Dump; first: string; second: string; content: Content }> | undefined;
const makeSource = (browser: Browser) => source ??= (async () => {
  const page = await browser.newPage();
  await mockPicker(page);
  await openDemo(page, demo.url);
  const books = await fill(page);
  const library = await dump(page);
  const backup = await saveBackup(page);
  await page.context().close();
  return { ...books, library, backup, content: await unpack(backup) };
})();

const restoring = (page: Page) => part(page, 'Restore a backup');
const status = (page: Page) => restoring(page).getByRole('status');
const problem = (page: Page) => restoring(page).getByRole('alert');
const value = (page: Page, name: string) => restoring(page).locator('dl > div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

async function check(page: Page, bytes: Uint8Array) {
  await choose(page, bytes);
  await expect(status(page)).toHaveText('The backup is complete and undamaged.', { timeout: 30_000 });
}

test.describe('a round trip', () => {
  test('gives a new device the same library, record by record and byte by byte', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup, library } = await makeSource(browser);
    await openDemo(page, demo.url);
    await check(page, backup);
    await expect(value(page, 'Books')).toHaveText('2, all new here');
    await expect(value(page, 'Notes and highlights')).toHaveText('2, all new here');
    await expect(value(page, 'Space needed')).toContainText('free');
    await restoring(page).getByText('Show the books').click();
    await expect(restoring(page).getByRole('listitem').filter({ hasText: 'My <b>title</b>' })).toContainText('New');
    // Looking at a backup writes nothing.
    expect((await dump(page)).books).toEqual([]);
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toHaveText('Done. Added 2 books and 2 notes and highlights.', { timeout: 40_000 });
    const restored = await dump(page);
    expect(shared(restored)).toEqual(shared(library));
    expect(restored.files).toHaveLength(2);
    expect(restored.preferences!.map(({ id }) => id).sort()).toEqual([...library.preferences!.map(({ id }) => id).filter((id) => !ofDevice.includes(String(id))), 'backup-since'].sort());
    // Nothing is left to do or to remove for the next start.
    await page.reload();
    await page.evaluate(() => window.backupDemo.recover());
    expect(shared(await dump(page))).toEqual(shared(library));
  });

  test('keeps every kind of page, whatever the PDF', async ({ page, browser }) => {
    test.setTimeout(180_000);
    await mockPicker(page);
    await openDemo(page, demo.url);
    for (const name of ['annotations.pdf', 'borrowed-fonts.pdf', 'marks.pdf', 'photo-text.pdf', 'rotated-crop.pdf', 'rows.pdf', 'titles.pdf', 'damaged.pdf', 'password.pdf', 'academic.pdf']) {
      // A PDF that cannot be prepared is stored all the same.
      await addBook(page, name).catch(() => undefined);
    }
    const library = await dump(page);
    expect(library.books).toHaveLength(10);
    const backup = await saveBackup(page);
    const other = await (await browser.newContext()).newPage();
    await openDemo(other, demo.url);
    await check(other, backup);
    await expect(restoring(other).getByText('could not be understood')).toHaveCount(0);
    await button(restoring(other), 'Restore').click();
    await expect(status(other)).toContainText('Done. Added 10 books', { timeout: 60_000 });
    expect(shared(await dump(other))).toEqual(shared(library));
    await other.context().close();
  });

  test('without the prepared text is smaller, and says that the text comes later', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup, library } = await makeSource(browser);
    await mockPicker(page);
    await openDemo(page, demo.url);
    await fill(page);
    await page.getByLabel(/^Make a smaller file/).check();
    const small = await saveBackup(page);
    expect(small.length).toBeLessThan(backup.length);
    expect([...(await unpack(small)).keys()].filter((path) => path.startsWith('pages/'))).toEqual([]);
    const other = await (await browser.newContext()).newPage();
    await openDemo(other, demo.url);
    await check(other, small);
    await expect(restoring(other).getByText('This is a smaller backup without prepared text.')).toBeVisible();
    await button(restoring(other), 'Restore').click();
    await expect(status(other)).toContainText('Done.', { timeout: 40_000 });
    await expect(restoring(other).getByText('Some text is still prepared in the background.')).toBeVisible();
    const restored = await dump(other);
    expect(restored.pages).toEqual([]);
    expect(restored.books!.map(({ text }) => text)).toEqual([0, 0].map((zero) => ({ extraction: zero, ocr: zero, nextPage: zero, savedPages: zero, failedPages: [] })));
    // Two libraries made from the same files have other ids, so only the files are compared.
    expect(restored.files!.map(({ sha256 }) => sha256).sort()).toEqual(library.files!.map(({ sha256 }) => sha256).sort());
    await other.context().close();
  });

  test('is a file that people can use: PDFs as they are, a readme, one manifest', async ({ browser }) => {
    test.setTimeout(120_000);
    const { content, library } = await makeSource(browser);
    const manifest = JSON.parse(textOf(content, 'manifest.json')) as { format: string; formatVersion: number; counts: Record<string, number>; entries: { path: string }[] };
    expect(manifest).toMatchObject({ format: 'offline-reader-backup', formatVersion: 1, hasPages: true, missingOriginals: [], counts: { books: 2, annotations: 2, preferences: 3, assets: 2 } });
    expect(manifest.entries.map(({ path }) => path).sort()).toEqual([...content.keys()].filter((path) => path !== 'manifest.json').sort());
    for (const { sha256 } of library.books!) expect(textOf(content, `originals/${String(sha256)}.pdf`)).toMatch(/^%PDF-/);
    expect(textOf(content, 'README.txt')).toContain('not encrypted');
    // Nothing about this device, its searches or its half-done work.
    const all = [...content].filter(([path]) => !path.startsWith('originals/')).map(([path]) => path + textOf(content, path)).join('\n');
    for (const secret of ['background-text', 'unsent', 'waiting-here', 'fileId', '"online"', 'restore-running']) expect(all).not.toContain(secret);
  });
});

test.describe('saving', () => {
  test('is only called saved when the browser confirmed it', async ({ page }) => {
    test.setTimeout(90_000);
    await withoutPicker(page);
    await openDemo(page, demo.url);
    await addBook(page, 'single-column.pdf');
    await expect(page.getByText('You have no backup yet.')).toBeVisible();
    await expect(page.getByText('This browser collects the backup before it downloads it.')).toBeVisible();
    const waiting = page.waitForEvent('download');
    await button(part(page, 'Save a backup'), 'Save a backup').click();
    const download = await waiting;
    expect(download.suggestedFilename()).toMatch(/^library-backup-\d{4}-\d\d-\d\d\.zip$/);
    await expect(part(page, 'Save a backup').getByRole('status')).toContainText('Download started with 1 book');
    await expect(page.getByText(/^Last backup: download started on/)).toBeVisible();
    await expect(page.getByText('Backup saved')).toHaveCount(0);
    expect([...(await unpack(new Uint8Array(await readFile(await download.path())))).keys()]).toContain('manifest.json');
    expect((await dump(page)).backups).toMatchObject([{ kind: 'full', status: 'started' }]);
  });

  test('leaves no file and no record when it is cancelled, and an older backup stays whole', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await mockPicker(page);
    await openDemo(page, demo.url);
    await fill(page);
    // A slow disk.
    await page.route('**/backup-worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `const write = FileSystemWritableFileStream.prototype.write; FileSystemWritableFileStream.prototype.write = async function (data) { await new Promise((resolve) => setTimeout(resolve, 150)); return write.call(this, data); };\n${await response.text()}` });
    });
    const saving = part(page, 'Save a backup');
    await button(saving, 'Save a backup').click();
    await expect(saving.getByRole('progressbar', { name: 'Backup progress' })).toBeVisible();
    await button(saving, 'Cancel').click();
    await expect(saving.getByRole('status')).toHaveText('Cancelled. No backup was saved.', { timeout: 20_000 });
    expect(await chosenFile(page)).toBeNull();
    expect((await dump(page)).backups).toEqual([]);

    // The same place again, with an older backup in it.
    await page.evaluate(async (text) => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('chosen.zip', { create: true });
      const writable = await (handle as unknown as { createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }> }).createWritable();
      await writable.write(text);
      await writable.close();
    }, `older ${backup.length}`);
    await button(saving, 'Save a backup').click();
    await expect(saving.getByRole('progressbar', { name: 'Backup progress' })).toBeVisible();
    await button(saving, 'Cancel').click();
    await expect(saving.getByRole('status')).toHaveText('Cancelled. No backup was saved.', { timeout: 20_000 });
    expect(new TextDecoder().decode((await chosenFile(page))!)).toBe(`older ${backup.length}`);
  });

  test('holds one moment: a book that goes meanwhile is left out as a whole', async ({ page }) => {
    test.setTimeout(120_000);
    await mockPicker(page);
    await openDemo(page, demo.url);
    const { first, second } = await fill(page);
    // The first book is read, then the second one and a note of the first one change.
    await page.route('**/backup-worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `const write = FileSystemWritableFileStream.prototype.write; let count = 0; FileSystemWritableFileStream.prototype.write = async function (data) { if ((count += 1) === 1) { const channel = new BroadcastChannel('test'); channel.postMessage('writing'); await new Promise((resolve) => { channel.onmessage = resolve; }); } return write.call(this, data); };\n${await response.text()}` });
    });
    const writing = page.evaluate(() => new Promise((resolve) => { new BroadcastChannel('test').onmessage = resolve; }).then(() => undefined));
    const saving = part(page, 'Save a backup');
    await button(saving, 'Save a backup').click();
    await writing;
    const order = (await dump(page)).books!.map(({ id }) => id);
    const [now, later] = order[0] === first ? [first, second] : [second, first];
    await page.evaluate(async (bookId) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction(['books', 'collections'], 'readwrite');
      const book = transaction.objectStore('books').get(bookId);
      book.onsuccess = () => {
        transaction.objectStore('books').delete(bookId);
        void navigator.storage.getDirectory().then((root) => root.getDirectoryHandle('reader-files')).then((folder) => folder.removeEntry((book.result as { fileId: string }).fileId));
      };
      transaction.objectStore('collections').put({ id: '00000000-0000-4000-8000-000000000099', name: 'Too late', createdAt: 1, updatedAt: 1 });
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
      await new Promise((resolve) => { setTimeout(resolve, 300); });
      new BroadcastChannel('test').postMessage('go on');
    }, later);
    await expect(saving.getByRole('status')).toContainText('Backup saved with 1 book', { timeout: 30_000 });
    const content = await unpack((await chosenFile(page))!);
    expect(linesOf(content, 'records/books.jsonl').map(({ id }) => id)).toEqual([now]);
    for (const kind of ['annotations', 'positions', 'details', 'sessions', 'coverage', 'corrections']) {
      expect(linesOf(content, `records/${kind}.jsonl`).filter(({ bookId }) => bookId === later), kind).toEqual([]);
    }
    expect(textOf(content, 'records/preferences.jsonl')).not.toContain(later);
    expect(textOf(content, 'records/collections.jsonl')).not.toContain('Too late');
    expect([...content.keys()].filter((path) => path.startsWith('originals/'))).toHaveLength(1);
  });

  test('says which PDFs it could not include, and a restore keeps their notes', async ({ page, browser }) => {
    test.setTimeout(120_000);
    await mockPicker(page);
    await openDemo(page, demo.url);
    const { first } = await fill(page);
    const { books = [] } = await dump(page);
    await page.evaluate(async (fileId) => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('reader-files');
      const handle = await folder.getFileHandle(fileId);
      const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
      bytes[200] = (bytes[200] ?? 0) ^ 0xff;
      const writable = await (handle as unknown as { createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }> }).createWritable();
      await writable.write(bytes);
      await writable.close();
    }, String(books.find(({ id }) => id === first)?.fileId));
    const backup = await saveBackup(page);
    await expect(part(page, 'Save a backup').getByText('One PDF is missing or damaged on this device')).toBeVisible();

    const other = await (await browser.newContext()).newPage();
    await openDemo(other, demo.url);
    await check(other, backup);
    await expect(restoring(other).getByText('The PDF of one book is not in this backup.')).toBeVisible();
    await button(restoring(other), 'Restore').click();
    await expect(status(other)).toContainText('Done. Added 2 books', { timeout: 40_000 });
    const restored = await dump(other);
    expect(restored.files).toHaveLength(1);
    expect(restored.annotations).toHaveLength(2);
    // Adding the PDF again gives the book its file back.
    await addBook(other, 'single-column.pdf', false);
    const repaired = await dump(other);
    expect(repaired.books).toHaveLength(2);
    expect(repaired.files).toHaveLength(2);
    expect(repaired.annotations).toHaveLength(2);
    await other.context().close();
  });
});

test.describe('adding to a library', () => {
  /** This device has the first book too, under another id, with its own opinion about everything. */
  async function fillMine(page: Page, updatedAt: number) {
    const own = await addBook(page, 'single-column.pdf');
    const extra = await addBook(page, 'rows.pdf', false);
    await putRecords(page, {
      collections: [{ id: ids.otherCollection, name: 'poetry „ü“', createdAt: 9, updatedAt }],
      details: [{
        bookId: own, title: 'Mine', author: null, foundTitle: null, foundAuthor: null, coverId: null, isOwnCover: false, isFavorite: false, status: null,
        collectionIds: [], tagIds: [], lastOpenedAt: 1, updatedAt,
      }],
      annotations: [
        // The same words, marked here on its own.
        { id: ids.otherNote, bookId: own, kind: 'highlight', locator: locator(0, 'Rain softened the path'), color: 'pink', note: 'Mine', createdAt: 1, updatedAt },
        { id: ids.highlight, bookId: extra, kind: 'highlight', locator: locator(0, 'something else'), createdAt: 1, updatedAt },
      ],
      positions: [{ bookId: own, mode: 'original', locator: locator(0, ''), updatedAt }],
      coverage: [{ bookId: own, pages: [[2, 3]], pageCount: 1, updatedAt }],
    });
    await page.reload();
    return { own, extra };
  }

  for (const [choice, updatedAt, wins] of [
    ['Use the newest', 1, 'theirs'], ['Use the newest', 1e12, 'mine'], ['Keep mine', 1, 'mine'], ['Take the ones from the backup', 1e12, 'theirs'],
  ] as const) {
    test(`${choice}, when mine is ${updatedAt === 1 ? 'older' : 'newer'}`, async ({ page, browser }) => {
      test.setTimeout(120_000);
      const { backup } = await makeSource(browser);
      await openDemo(page, demo.url);
      const { own, extra } = await fillMine(page, updatedAt);
      const before = await dump(page);
      await check(page, backup);
      await expect(value(page, 'Books')).toHaveText('2, 1 new here');
      await expect(restoring(page).getByText(/^Different here and in the backup:/)).toHaveText(/1 title or book detail, 1 reading place/);
      await restoring(page).getByLabel(choice).check();
      await button(restoring(page), 'Restore').click();
      await expect(status(page)).toContainText('Done. Added 1 book', { timeout: 40_000 });
      const after = await dump(page);
      expect(after.books).toHaveLength(3);
      expect(after.files).toHaveLength(3);
      // What was here stays as it was, under its own id.
      for (const id of [own, extra]) expect(after.books).toContainEqual(before.books!.find((book) => book.id === id));
      const details = after.details!.find(({ bookId }) => bookId === own);
      expect(details).toMatchObject({ title: wins === 'theirs' ? 'My <b>title</b>' : 'Mine', lastOpenedAt: 5000, tagIds: [ids.tag], collectionIds: [ids.otherCollection], coverId: ids.cover });
      expect(after.collections).toHaveLength(1);
      expect(after.positions!.find(({ bookId }) => bookId === own)).toMatchObject({ mode: wins === 'theirs' ? 'text' : 'original' });
      expect(after.coverage!.find(({ bookId }) => bookId === own)).toMatchObject({ pages: [[0, 1], [2, 3]] });
      // Two different notes on the same words are both kept, and an id that is taken here gets a new one.
      const notes = after.annotations!.filter(({ bookId }) => bookId === own).map(({ note }) => note).sort();
      expect(notes).toEqual(['A note\nwith two lines', 'Mine']);
      expect(after.annotations!.find(({ id }) => id === ids.highlight)).toMatchObject({ bookId: extra });
      expect(after.annotations).toHaveLength(4);

      // The same backup again changes nothing.
      await page.reload();
      await check(page, backup);
      await expect(value(page, 'Books')).toHaveText('2, all here already');
    });
  }

  test('twice adds nothing', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    for (const text of ['Done. Added 2 books and 2 notes and highlights.', 'Done. Everything in the backup was here already.']) {
      await check(page, backup);
      await button(restoring(page), 'Restore').click();
      await expect(status(page)).toHaveText(text, { timeout: 40_000 });
      await button(restoring(page), 'Reload').click();
      await page.waitForFunction(() => 'backupDemo' in window);
    }
    const { library } = await makeSource(browser);
    expect(shared(await dump(page))).toEqual(shared(library));
  });

  test('gives a damaged book its file back', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup, library } = await makeSource(browser);
    await openDemo(page, demo.url);
    await check(page, backup);
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done.', { timeout: 40_000 });
    await page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('reader-files');
      for await (const handle of (folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values()) await folder.removeEntry(handle.name);
    });
    await page.reload();
    await check(page, backup);
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done.', { timeout: 40_000 });
    // The library looks for a title and a cover in a new file again.
    const withoutFound = (dumped: Dump) => shared({ ...dumped, details: dumped.details!.map((record) => ({ ...record, foundIn: null })) });
    expect(withoutFound(await dump(page))).toEqual(withoutFound(library));
  });
});

test.describe('replacing a library', () => {
  test('needs a second step, and leaves exactly the backup', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup, library } = await makeSource(browser);
    await openDemo(page, demo.url);
    const own = await addBook(page, 'single-column.pdf');
    await addBook(page, 'rows.pdf', false);
    await putRecords(page, {
      annotations: [{ id: uuid(50), bookId: own, kind: 'highlight', locator: locator(0, 'mine'), createdAt: 1, updatedAt: 1e13 }],
      preferences: [{ id: 'only-here', value: 1, updatedAt: 1 }, { id: 'dictionary', value: { online: false }, updatedAt: 1 }],
      search: [{ bookId: own, part: 0, value: 'old' }],
      drafts: [{ id: 'feedback', text: 'unsent', diagnostics: null, createdAt: 1, updatedAt: 1 }, waitingFile('private.pdf')],
    });
    const before = canonical(await dump(page));
    await check(page, backup);
    await restoring(page).getByLabel(/^Replace this library/).check();
    await button(restoring(page), 'Replace…').click();
    const dialog = page.getByRole('dialog', { name: 'Replace this library?' });
    await expect(dialog).toContainText('This removes 2 books, 1 note or highlight and your settings from this device.');
    await expect(dialog.getByLabel('I want to replace everything on this device')).toBeFocused();
    // Nothing happens before the second step, or without it.
    await button(dialog, 'Replace library').click({ force: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button(restoring(page), 'Replace…')).toBeFocused();
    expect(canonical(await dump(page))).toEqual(before);

    await button(restoring(page), 'Replace…').click();
    await dialog.getByLabel('I want to replace everything on this device').check();
    await button(dialog, 'Replace library').click();
    await expect(status(page)).toHaveText('Done. Your library now has 2 books from the backup.', { timeout: 40_000 });
    const after = await dump(page);
    expect(shared(after)).toEqual(shared(library));
    expect(after.search).toEqual([]);
    // The names of files belong to the library that is gone. The unsent message does not.
    expect(after.drafts!.map(({ id }) => id)).toEqual(['feedback']);
    expect(after.preferences!.find(({ id }) => id === 'dictionary')).toMatchObject({ value: { online: false } });
  });
});

test.describe('the library changes while the reader decides', () => {
  const title = (bookId: string, words: string, at: number) => ({
    bookId, title: words, author: null, foundTitle: null, foundAuthor: null, coverId: null, isOwnCover: false, isFavorite: false, status: null,
    collectionIds: [], tagIds: [], lastOpenedAt: null, updatedAt: at, changedAt: { title: at },
  });
  const dialog = (page: Page) => page.getByRole('dialog', { name: 'Replace this library?' });
  const changed = 'Your library changed after this was shown, so nothing was restored. Look at it once more, then decide.';
  /** Holds the restore after its last look at the library, until the returned function is called. */
  async function holdRestore(page: Page) {
    await page.route('**/backup-worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `const channel = new BroadcastChannel('test'); const digest = Blob.prototype.arrayBuffer; let isRestoring = false; let waiting; addEventListener('message', ({ data }) => { isRestoring = data.type === 'restore'; waiting = undefined; }); Blob.prototype.arrayBuffer = async function () { if (isRestoring) await (waiting ??= new Promise((resolve) => { channel.onmessage = resolve; channel.postMessage('waiting'); })); return digest.call(this); };\n${await response.text()}` });
    });
    await page.reload();
    return {
      /** Call it before the restore begins, and wait for the promise in it afterwards. */
      listen: async () => {
        await page.evaluate(() => { Object.assign(window, { restoreWaits: new Promise((resolve) => { new BroadcastChannel('test').onmessage = resolve; }).then(() => undefined) }); });
        return () => page.evaluate(() => (window as unknown as { restoreWaits: Promise<void> }).restoreWaits);
      },
      goOn: () => page.evaluate(() => { new BroadcastChannel('test').postMessage('go on'); }),
    };
  }
  async function confirm(page: Page) {
    await dialog(page).getByLabel('I want to replace everything on this device').check();
    await button(dialog(page), 'Replace library').click();
  }

  test('replacing asks with the counts of this moment, also when the library was empty before', async ({ context, page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    await check(page, backup);
    await restoring(page).getByLabel(/^Replace this library/).check();
    await expect(button(restoring(page), 'Restore')).toBeVisible();
    const second = await context.newPage();
    await openDemo(second, demo.url);
    await addBook(second, 'rows.pdf', false);
    await button(restoring(page), 'Restore').click();
    await expect(dialog(page)).toContainText('This removes 1 book from this device.');
    await page.keyboard.press('Escape');
    await addBook(second, 'titles.pdf', false);
    await button(restoring(page), 'Replace…').click();
    await expect(dialog(page)).toContainText('This removes 2 books from this device.');
    expect((await dump(page)).books).toHaveLength(2);
  });

  test('replacing a library without books asks too when it holds anything else', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    await putRecords(page, {
      collections: [{ id: uuid(80), name: 'My plan', createdAt: 1, updatedAt: 1 }], tags: [{ id: uuid(81), name: 'Soon', key: 'soon', createdAt: 1 }],
      assets: [{ id: uuid(82), kind: 'scene', createdAt: 1, file: sound }], preferences: [{ id: 'reader-settings', value: { fontSize: 30 }, updatedAt: 1 }],
    });
    await check(page, backup);
    await restoring(page).getByLabel(/^Replace this library/).check();
    await button(restoring(page), 'Replace…').click();
    await expect(dialog(page)).toContainText('This removes 1 collection, 1 tag, 1 picture or sound of your own and your settings from this device.');
  });

  test('replacing stops when something was added after the second step', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    const own = await addBook(page, 'rows.pdf', false);
    const { listen, goOn } = await holdRestore(page);
    await check(page, backup);
    await restoring(page).getByLabel(/^Replace this library/).check();
    await button(restoring(page), 'Replace…').click();
    const waits = await listen();
    await confirm(page);
    await waits();
    await putRecords(page, { annotations: [{ id: uuid(83), bookId: own, kind: 'highlight', locator: locator(0, 'new'), note: 'Written just now', createdAt: 1, updatedAt: 1 }] });
    // The settings hold the mark of the running restore until it stops.
    const before = canonical(await dump(page), ['preferences']);
    await goOn();
    await expect(problem(page)).toHaveText(changed, { timeout: 30_000 });
    expect(canonical(await dump(page), ['preferences'])).toEqual(before);
    expect((await dump(page)).preferences).toEqual([]);

    // The reader sees the new count, still has the same choice, and can go on without choosing the file again.
    await button(restoring(page), 'Replace…').click();
    await expect(dialog(page)).toContainText('This removes 1 book and 1 note or highlight from this device.');
    const waitsAgain = await listen();
    await confirm(page);
    await waitsAgain();
    await goOn();
    await expect(status(page)).toHaveText('Done. Your library now has 2 books from the backup.', { timeout: 40_000 });
    expect((await dump(page)).annotations!.map(({ note }) => note)).not.toContain('Written just now');
  });

  test('adding keeps a title that was changed meanwhile, and does not mind a new note', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    const own = await addBook(page, 'single-column.pdf');
    await putRecords(page, { details: [title(own, 'Mine', 1e12)] });
    const { listen, goOn } = await holdRestore(page);
    await check(page, backup);
    await restoring(page).getByLabel('Take the ones from the backup').check();
    let waits = await listen();
    await button(restoring(page), 'Restore').click();
    await waits();
    await putRecords(page, { details: [title(own, 'Mine, but better', 2e12)] });
    await goOn();
    await expect(problem(page)).toHaveText(changed, { timeout: 30_000 });
    const after = await dump(page);
    expect(after.books).toHaveLength(1);
    expect(after.details).toMatchObject([{ title: 'Mine, but better' }]);
    await expect(restoring(page).getByLabel('Take the ones from the backup')).toBeChecked();

    waits = await listen();
    await button(restoring(page), 'Restore').click();
    await waits();
    await putRecords(page, { annotations: [{ id: uuid(84), bookId: own, kind: 'highlight', locator: locator(0, 'new'), note: 'Written just now', createdAt: 1, updatedAt: 1 }] });
    await goOn();
    await expect(status(page)).toContainText('Done. Added 1 book', { timeout: 40_000 });
    const restored = await dump(page);
    expect(restored.annotations!.map(({ note }) => note)).toContain('Written just now');
    expect(restored.details!.find(({ bookId }) => bookId === own)).toMatchObject({ title: 'My <b>title</b>' });
  });
});

const evil = { id: uuid(70), name: 'evil', createdAt: 1, updatedAt: 1 };
const change = (path: string, edit: (records: Record<string, unknown>[], first: string) => unknown[]) => (content: Content) => {
  content.set(path, toLines(edit(linesOf(content, path), String(linesOf(content, 'records/books.jsonl')[0]?.id))));
};
type Attack = { name: string; make: (content: Content, backup: Uint8Array<ArrayBuffer>) => Promise<Uint8Array> | Uint8Array; text: string };
const reasons = {
  unsafe: 'It has content that this app never puts into a backup, so it was not opened.', damaged: 'The file is damaged or incomplete.', other: 'This file is no backup of this app.',
  newer: 'It was made by a newer version of this app.', large: 'It is larger than any backup of this app can be.',
};
const withFile = (path: string) => (content: Content) => repack(content, { change: (files) => files.set(path, bytesOf('evil')) });
const originalOf = (content: Content) => [...content.keys()].find((path) => path.startsWith('originals/'))!;

const attacks: Attack[] = [
  { name: 'a path that leaves the folder', make: withFile('../../evil.pdf'), text: reasons.unsafe },
  { name: 'an absolute path', make: withFile('/etc/passwd'), text: reasons.unsafe },
  { name: 'a Windows path', make: withFile('C:\\Windows\\evil.dll'), text: reasons.unsafe },
  { name: 'a file that no backup has', make: withFile('extra/evil.html'), text: reasons.unsafe },
  { name: 'a link', make: (_, backup) => patchDirectory(backup, 'README.txt', (view, at) => view.setUint32(at + 38, 0o120777 * 0x10000, true)), text: reasons.unsafe },
  { name: 'one name twice', make: (content) => repack(content, { list: (entry) => (entry.path === 'README.txt' ? [entry, entry] : [entry]) }), text: reasons.unsafe },
  {
    name: 'two names for the same bytes',
    make: (content) => repack(content, { list: (entry) => (entry.path === 'README.txt' ? [entry, { ...entry, path: `assets/${uuid(3)}` }] : [entry]), change: (files) => files.delete(`assets/${uuid(3)}`) }), text: reasons.unsafe,
  },
  { name: 'a bomb that unpacks to more than it says', make: (content) => {
    const bomb = repack(content, { change: (files) => files.set('records/tags.jsonl', new Uint8Array(200_000_000).fill(0x20)) });
    return bomb.then((bytes) => patchDirectory(bytes, 'records/tags.jsonl', (view, at) => view.setUint32(at + 24, 1000, true)));
  }, text: reasons.damaged },
  { name: 'records without an end', make: (content) => repack(content, { change: (files) => files.set('records/tags.jsonl', new Uint8Array(280_000_000).fill(0x20)) }), text: reasons.large },
  { name: 'a wrong size', make: (_, backup) => patchDirectory(backup, 'records/books.jsonl', (view, at) => view.setUint32(at + 24, view.getUint32(at + 24, true) + 1, true)), text: reasons.damaged },
  { name: 'a wrong checksum of the archive', make: (_, backup) => patchDirectory(backup, 'records/books.jsonl', (view, at) => view.setUint32(at + 16, 1, true)), text: reasons.damaged },
  { name: 'a wrong fingerprint in the manifest', make: (content) => repack(content, { manifest: ({ entries }) => { entries.find(({ path }) => path === 'records/details.jsonl')!.sha256 = '0'.repeat(64); } }), text: reasons.damaged },
  { name: 'a wrong count', make: (content) => repack(content, { manifest: ({ counts }) => { counts.annotations = 9; } }), text: reasons.damaged },
  { name: 'half of the file', make: (_, backup) => backup.slice(0, Math.floor(backup.length / 2)), text: reasons.damaged },
  { name: 'a claim of a million files', make: (_, backup) => {
    const copy = backup.slice();
    const view = new DataView(copy.buffer);
    view.setUint16(copy.length - 22 + 8, 60_000, true);
    view.setUint16(copy.length - 22 + 10, 60_000, true);
    return copy;
  }, text: reasons.damaged },
  { name: 'a changed byte inside a PDF', make: (_, backup) => {
    const copy = backup.slice();
    const at = Buffer.from(copy).indexOf('%PDF-') + 300;
    copy[at] = (copy[at] ?? 0) ^ 1;
    return copy;
  }, text: reasons.damaged },
  { name: 'a PDF under the fingerprint of another', make: (content) => repack(content, { change: (files) => files.set(originalOf(files), bytesOf('%PDF-1.7 another one')) }), text: reasons.damaged },
  { name: 'a program instead of a PDF', make: (content) => {
    const bytes = bytesOf('MZ this is a program');
    const sha256 = hashOf(bytes);
    return repack(content, { change: (files) => {
      const path = originalOf(files);
      const old = path.slice('originals/'.length, -'.pdf'.length);
      files.delete(path);
      files.set(`originals/${sha256}.pdf`, bytes);
      change('records/books.jsonl', (books) => books.map((book) => (book.sha256 === old ? { ...book, sha256, size: bytes.length } : book)))(files);
    } });
  }, text: reasons.unsafe },
  { name: 'a newer format', make: (content) => repack(content, { manifest: (manifest) => { manifest.formatVersion = 2; } }), text: reasons.newer },
  { name: 'another kind of archive', make: (content) => repack(content, { change: (files) => files.delete('manifest.json') }), text: reasons.other },
  { name: 'no archive at all', make: () => bytesOf('just some text that somebody renamed'), text: reasons.other },
  { name: 'an empty file', make: () => new Uint8Array(), text: reasons.other },
];

test.describe('a backup that somebody made to do harm', () => {
  test('is refused before anything is written', async ({ page, browser }) => {
    test.setTimeout(240_000);
    const { content, backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    const before = canonical(await dump(page));
    for (const { name, make, text } of attacks) {
      await test.step(name, async () => {
        const bytes = await make(content, backup);
        await choose(page, bytes);
        await expect(problem(page), name).toHaveText(new RegExp(`^This backup cannot be used\\. ${text.replaceAll('.', '\\.')}`), { timeout: 30_000 });
        await expect(button(restoring(page), 'Restore'), name).toHaveCount(0);
        // The message of the last file has to go before the next one is chosen.
        await page.reload();
        await page.waitForFunction(() => 'backupDemo' in window);
      });
    }
    expect(canonical(await dump(page))).toEqual(before);
  });

  test('cannot bring records that the app would not write', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { content, first, library } = await makeSource(browser);
    const bad = await repack(content, { change: (files) => {
      const add = (path: string, ...extra: unknown[]) => change(path, (records) => [...records, ...extra])(files);
      add('records/collections.jsonl', { ...evil, id: '../evil' }, { ...evil, name: 7 }, { ...evil, id: uuid(71), extra: '<script>', updatedAt: 8.65e15 });
      add('records/preferences.jsonl', { id: 'dictionary', value: { online: true }, updatedAt: 1e13 }, { id: 'restore-running', value: true, updatedAt: 1 });
      add('records/annotations.jsonl',
        { id: uuid(72), bookId: uuid(73), kind: 'highlight', locator: locator(0, 'of no book'), createdAt: 1, updatedAt: 1 },
        { id: uuid(74), bookId: first, kind: 'script', locator: locator(0, 'x'), createdAt: 1, updatedAt: 1 });
      add('records/assets.jsonl', { id: uuid(75), kind: 'cover', bookId: first, type: 'text/html', size: 25, createdAt: 1 });
      files.set(`assets/${uuid(75)}`, bytesOf('<script>alert(1)</script>'));
      // JSON.stringify leaves this name out, so it is written by hand.
      files.set('records/preferences.jsonl', bytesOf(`${textOf(files, 'records/preferences.jsonl')}{"id":"reader-settings-2","value":{"__proto__":{"isAdmin":true}},"updatedAt":1}\n{"id":"a","value":{"constructor":{"prototype":{"isAdmin":true}}},"updatedAt":1}\n`));
    } });
    await openDemo(page, demo.url);
    await check(page, bad);
    await expect(restoring(page).getByText('7 entries could not be understood and are left out.')).toBeVisible();
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done. Added 2 books', { timeout: 40_000 });
    const restored = await dump(page);
    expect(shared(restored)).toEqual(shared(library));
    expect(restored.preferences!.some(({ id }) => id === 'dictionary')).toBe(false);
    expect(await page.evaluate(() => 'isAdmin' in {})).toBe(false);
  });

  test('never decides what kind of file a picture is', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { content } = await makeSource(browser);
    const bad = await repack(content, { change: change('records/assets.jsonl', (assets) => assets.map((asset) => ({ ...asset, type: 'text/html' }))) });
    await openDemo(page, demo.url);
    await check(page, bad);
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done.', { timeout: 40_000 });
    expect((await dump(page)).assets!.map(({ type }) => type).sort()).toEqual(['audio/wav', 'image/png']);
  });
});

test.describe('a restore that does not reach its end', () => {
  /** Makes the copying slow enough to do something in the middle of it. */
  const slowCopies = (page: Page, ms: number) => page.route('**/backup-worker*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `const digest = Blob.prototype.arrayBuffer; let isRestoring = false; addEventListener('message', ({ data }) => { isRestoring = data.type === 'restore'; }); Blob.prototype.arrayBuffer = async function () { if (isRestoring) await new Promise((resolve) => setTimeout(resolve, ${ms})); return digest.call(this); };\n${await response.text()}` });
  });

  async function begin(page: Page, backup: Uint8Array, mode: 'merge' | 'replace') {
    await check(page, backup);
    if (mode === 'replace') {
      await restoring(page).getByLabel(/^Replace this library/).check();
      await button(restoring(page), 'Replace…').click();
      await page.getByLabel('I want to replace everything on this device').check();
      await button(page.getByRole('dialog'), 'Replace library').click();
    } else {
      await button(restoring(page), 'Restore').click();
    }
  }

  for (const mode of ['merge', 'replace'] as const) {
    test(`${mode}: the tab is closed in the middle`, async ({ context, page, browser }) => {
      test.setTimeout(120_000);
      const { content } = await makeSource(browser);
      await openDemo(page, demo.url);
      await fill(page);
      await addBook(page, 'rows.pdf', false);
      // One PDF that this device does not have, so that there is something to copy.
      const other = await repack(content, { change: (files) => {
        const path = originalOf(files);
        const bytes = new Uint8Array([...files.get(path)!, ...bytesOf('% another copy\n')]);
        files.delete(path);
        const sha256 = hashOf(bytes);
        files.set(`originals/${sha256}.pdf`, bytes);
        change('records/books.jsonl', (books) => books.map((book) => (path.includes(String(book.sha256)) ? { ...book, sha256, size: bytes.length } : book)))(files);
      } });
      const before = canonical(await dump(page));
      await slowCopies(page, 1500);
      await page.reload();
      await begin(page, other, mode);
      await expect(status(page)).toHaveText('Copying the books. Your library has not changed yet.');
      await expect.poll(async () => (await dump(page)).preferences!.some(({ id }) => id === 'restore-running')).toBe(true);
      await page.close({ runBeforeUnload: false });

      const next = await context.newPage();
      await openDemo(next, demo.url);
      await expect(restoring(next).getByRole('status').first()).toHaveText('The last restore was cut off before it finished. Your library is as it was before.');
      await next.evaluate(() => window.backupDemo.recover());
      expect(canonical(await dump(next))).toEqual(before);
      // It is said once.
      await next.reload();
      await expect(button(restoring(next), 'Choose a backup file')).toBeVisible();
      await expect(next.getByText('The last restore was cut off')).toHaveCount(0);
    });
  }

  test('is cancelled', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await slowCopies(page, 800);
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    const before = canonical(await dump(page));
    await begin(page, backup, 'replace');
    await expect(status(page)).toHaveText('Copying the books. Your library has not changed yet.');
    await button(restoring(page), 'Cancel').click();
    await expect(status(page)).toHaveText('Cancelled. Your library is as it was before.', { timeout: 20_000 });
    expect(canonical(await dump(page))).toEqual(before);
  });

  test('runs out of space', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    // The disk fills up after the check for free space: the browser refuses the write.
    await page.route('**/backup-worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `const write = FileSystemSyncAccessHandle.prototype.write; let written = 0; FileSystemSyncAccessHandle.prototype.write = function (data, options) { written += data.byteLength; if (written > 3000) throw new DOMException('full', 'QuotaExceededError'); return write.call(this, data, options); };\n${await response.text()}` });
    });
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    const before = canonical(await dump(page));
    for (const mode of ['merge', 'replace'] as const) {
      await begin(page, backup, mode);
      await expect(problem(page)).toHaveText('The restore did not work. Your library is as it was before. There is not enough space on this device. Free some space or delete books, then try again.', { timeout: 30_000 });
      expect(canonical(await dump(page))).toEqual(before);
    }
  });

  test('fills the real storage of the browser', async ({ page, context, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    const before = canonical(await dump(page));
    await check(page, backup);
    const { usage = 0 } = await page.evaluate(() => navigator.storage.estimate());
    const session = await context.newCDPSession(page);
    // The browser enforces this limit, but still tells the page the old one.
    await session.send('Storage.overrideQuotaForOrigin', { origin: new URL(demo.url).origin, quotaSize: usage + 1000 });
    await button(restoring(page), 'Restore').click();
    await expect(problem(page)).toContainText('There is not enough space on this device.', { timeout: 30_000 });
    expect(canonical(await dump(page))).toEqual(before);
  });

  test('does not begin when the space is too small', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await page.route('**/backup-worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `StorageManager.prototype.estimate = async () => ({ quota: 30_000, usage: 10_000 });\n${await response.text()}` });
    });
    await openDemo(page, demo.url);
    await choose(page, backup);
    await expect(problem(page)).toContainText('This does not fit.', { timeout: 30_000 });
    await expect(value(page, 'Space needed')).toContainText('of 20 KB free');
    await expect(button(restoring(page), 'Restore')).toBeDisabled();
  });

  test('or a backup says so when another tab is at it', async ({ context, page, browser }) => {
    test.setTimeout(120_000);
    const { backup } = await makeSource(browser);
    await openDemo(page, demo.url);
    const second = await context.newPage();
    await openDemo(second, demo.url);
    await second.evaluate(() => { void navigator.locks.request('reader-backup', () => new Promise(() => undefined)); });
    await begin(page, backup, 'merge');
    await expect(problem(page)).toContainText('Another backup or restore is running, perhaps in another tab.');
    expect((await dump(page)).books).toEqual([]);
  });
});

test.describe('the reminder', () => {
  const reminder = (page: Page) => page.getByRole('complementary', { name: 'Backup' });

  test('comes when it is time, and can be put off, changed and turned off', async ({ page }) => {
    test.setTimeout(90_000);
    await mockPicker(page);
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    await page.reload();
    await expect(page.getByLabel('Remind me in the library when my last backup is older than')).toHaveValue('30');
    await expect(reminder(page)).toHaveCount(0);

    const age = (days: number) => page.evaluate(async (at) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction(['books', 'backups', 'preferences'], 'readwrite');
      for (const [name, field] of [['books', 'addedAt'], ['backups', 'at']] as const) {
        const request = transaction.objectStore(name).openCursor();
        request.onsuccess = () => {
          request.result?.update({ ...request.result.value, [field]: at });
          request.result?.continue();
        };
      }
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    }, Date.now() - days * day);
    await age(31);
    await page.reload();
    await expect(reminder(page)).toContainText('Your library has no backup yet.');
    await button(reminder(page), 'Not now').click();
    await expect(reminder(page)).toHaveCount(0);
    await expect.poll(async () => (await dump(page)).preferences!.length).toBe(1);
    await page.reload();
    await expect(button(part(page, 'Save a backup'), 'Save a backup')).toBeEnabled();
    await expect(reminder(page)).toHaveCount(0);

    // Another choice counts from now, and a backup ends it.
    await page.getByLabel('Remind me in the library when my last backup is older than').selectOption('7');
    await expect(reminder(page)).toBeVisible();
    await expect(reminder(page).getByRole('link', { name: 'Go to backup' })).toHaveAttribute('href', '#settings/backup');
    await saveBackup(page);
    await expect(reminder(page)).toHaveCount(0);
    await expect(page.getByText(/^Last backup: \w+ \d+, \d{4}, /)).toBeVisible();
    await page.getByText('Earlier backups').click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Whole library' })).toHaveCount(1);
    await age(8);
    await page.reload();
    await expect(reminder(page)).toContainText('Your last backup is 8 days old.');
    await page.getByLabel('Remind me in the library when my last backup is older than').selectOption('Never remind me');
    await expect(reminder(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('Remind me in the library when my last backup is older than')).toHaveValue('0');
    await expect(reminder(page)).toHaveCount(0);
  });
});

test.describe('the reminder after a restore', () => {
  const reminder = (page: Page) => page.getByRole('complementary', { name: 'Backup' });
  const old = (content: Content) => repack(content, { change: change('records/books.jsonl', (books) => books.map((book) => ({ ...book, addedAt: Date.now() - 200 * day }))) });

  test('does not come for old books that were just restored', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { content } = await makeSource(browser);
    await openDemo(page, demo.url);
    await check(page, await old(content));
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done. Added 2 books', { timeout: 40_000 });
    await page.reload();
    await expect(page.getByText('You have no backup yet.')).toBeVisible();
    await expect(reminder(page)).toHaveCount(0);
  });

  test('still comes for books that were here for long without a backup', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { content } = await makeSource(browser);
    await openDemo(page, demo.url);
    await addBook(page, 'rows.pdf', false);
    const [book] = (await dump(page)).books!;
    await putRecords(page, { books: [{ ...book, addedAt: Date.now() - 40 * day }] });
    await check(page, await old(content));
    await button(restoring(page), 'Restore').click();
    await expect(status(page)).toContainText('Done. Added 2 books', { timeout: 40_000 });
    await page.reload();
    await expect(reminder(page)).toContainText('Your library has no backup yet.');
  });
});

// WebKit has private files only with a profile on the disk.
for (const [name, engine] of Object.entries({ firefox, webkit })) {
  test(`${name}: restores a backup of another browser, and downloads one that the other can read`, async ({ page, browser }) => {
    test.setTimeout(240_000);
    const { backup, library } = await makeSource(browser);
    const folder = await mkdtemp(join(tmpdir(), 'reader-backup-'));
    const context = await engine.launchPersistentContext(folder, { acceptDownloads: true });
    try {
      const other = await context.newPage();
      await openDemo(other, demo.url);
      await check(other, backup);
      await button(restoring(other), 'Restore').click();
      await expect(status(other)).toHaveText('Done. Added 2 books and 2 notes and highlights.', { timeout: 60_000 });
      // Where a browser keeps the PDFs is its own matter. What is in them is not.
      const restored = await dump(other);
      expect(shared({ ...restored, books: restored.books!.map((book) => ({ ...book, store: 'opfs' })) })).toEqual(shared(library));

      const waiting = other.waitForEvent('download', { timeout: 60_000 });
      await button(part(other, 'Save a backup'), 'Save a backup').click();
      const downloaded = new Uint8Array(await readFile(await (await waiting).path()));
      await expect(part(other, 'Save a backup').getByRole('status')).toContainText('Download started with 2 books');
      await openDemo(page, demo.url);
      await check(page, downloaded);
      await button(restoring(page), 'Restore').click();
      await expect(status(page)).toHaveText('Done. Added 2 books and 2 notes and highlights.', { timeout: 60_000 });
      expect(shared(await dump(page))).toEqual(shared(library));
    } finally {
      await context.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
    }
  });
}

test('a title and a cover that the reader chose stay when the other device has only looked at the same PDF', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const file = fixture('single-column.pdf');
  type Details = { title: string | null; author: string | null; isFavorite: boolean };
  await mockPicker(page);
  await openLibrary(page);
  await addToLibrary(page, file, 'single-column.pdf');
  await openDetails(page, 'single-column');
  await page.getByRole('textbox', { name: 'Title' }).fill('My own title');
  await page.getByLabel('Author').fill('My own author');
  await button(page, 'Save').click();
  await expect.poll(async () => (await records<Details>(page, 'details'))[0]?.title).toBe('My own title');
  await page.goto('/app#settings/backup');
  const backup = await saveBackup(page);

  // The other device adds and opens the book later, so everything that the app wrote there is newer.
  const other = await (await browser.newContext()).newPage();
  await openLibrary(other);
  await addToLibrary(other, file, 'single-column.pdf');
  await openBook(other, 'single-column');
  await showBook(other);
  await waitForDetails(other);
  await other.goto('/app#settings/backup');
  await check(other, backup);
  await expect(restoring(other).getByText(/title or book detail/)).toHaveCount(0);
  await expect(restoring(other).getByLabel(/^Add to this library/)).toBeChecked();
  await button(restoring(other), 'Restore').click();
  await expect(status(other)).toContainText('Done.', { timeout: 40_000 });
  expect(await records<Details>(other, 'details')).toMatchObject([{ title: 'My own title', author: 'My own author' }]);
  await other.goto('/app#library');
  await expect(other.getByRole('heading', { name: 'My own title' }).first()).toBeVisible();
  await other.context().close();
});

test('works in the finished app, with its security rules', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { backup, library } = await makeSource(browser);
  const blocked: string[] = [];
  page.on('console', (message) => { if (/Content Security Policy/.test(message.text())) blocked.push(message.text()); });
  await mockPicker(page);
  await page.goto('/app#settings/backup');
  await expect(page.getByRole('heading', { name: 'Backup', level: 2 })).toBeFocused();
  await check(page, backup);
  await button(restoring(page), 'Restore').click();
  await expect(status(page)).toContainText('Done. Added 2 books', { timeout: 40_000 });
  await button(restoring(page), 'Reload').click();
  await expect(page.getByRole('heading', { name: 'Backup', level: 2 })).toBeVisible();
  await page.goto('/app#library');
  await expect(page.getByText('My <b>title</b>').first()).toBeVisible();
  await page.goto('/app#settings/backup');
  const again = await unpack(await saveBackup(page));
  const books = linesOf(again, 'records/books.jsonl').map(({ sha256 }) => sha256).sort();
  expect(books).toEqual(library.books!.map(({ sha256 }) => sha256).sort());
  expect(linesOf(again, 'records/annotations.jsonl')).toEqual(expect.arrayContaining(library.annotations!));
  expect(blocked).toEqual([]);
});
