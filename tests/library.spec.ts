import { readFile, rm, writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { StoredBook } from '../apps/web/src/storage/library-db';
import type { BookDetails } from '../apps/web/src/storage/library-records';
import { addBook, backToLibrary, bookCalled, chooser, openBook, openDetails, openLibrary, queue, setPreparation, shelf, waitForDetails } from './library-page';
import { announcement, changeRecords, fixture, pageStatus, privateFiles, quiet, records } from './reader-page';
import { writePdf } from './reflow-pdf';

test.describe.configure({ timeout: 60_000 });

const pdfFile = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });

/** One page with a line of text, and a title and an author in its properties. */
function smallBook({ title = '', author = '', line = 'Some words.' }: { title?: string; author?: string; line?: string }) {
  const content = line && `BT /F1 40 Tf 60 600 Td (${line}) Tj ET`;
  const pdf = writePdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, `<< /Title (${title}) /Author (${author}) >>`,
  ]);
  return Buffer.from(pdf.toString('latin1').replace('/Root 1 0 R', '/Root 1 0 R /Info 5 0 R'), 'latin1');
}

const titles = (page: Page) => shelf(page).getByRole('heading').allTextContents();
const detailsOfAll = (page: Page) => records<BookDetails>(page, 'details');
const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search books' });

test.describe('adding books', () => {
  test('starts empty and offers real books to try', async ({ page }) => {
    await page.goto('/app');
    await expect(page).toHaveTitle('Library – Offline Reader');
    await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
    await page.getByRole('button', { name: 'A short novel' }).click();
    await expect(announcement(page, 'Added Sample novel.pdf.')).toBeAttached();
    await expect(shelf(page)).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Your library is empty' })).toHaveCount(0);
  });

  test('adds many files, says what became of each one, and finds titles and covers', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles([
      pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore', author: 'Mara Ellwood' })),
      pdfFile('b.pdf', smallBook({ title: 'Microsoft Word - draft7.doc', author: 'user', line: 'Other words.' })),
      pdfFile('blank.pdf', smallBook({ line: '' })),
      pdfFile('again.pdf', smallBook({ title: 'The Quiet Shore', author: 'Mara Ellwood' })),
      pdfFile('letter.pdf', Buffer.from('Not a PDF.')),
    ]);
    await expect(queue(page)).toContainText('5 of 5 done, 1 file not added');
    const row = (name: string) => queue(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
    await expect(row('a.pdf')).toContainText('Added');
    // Said aloud, the word on the link has to find it.
    await expect(row('a.pdf').getByRole('link', { name: 'Open' })).toHaveAccessibleName('Open a.pdf');
    await expect(row('again.pdf')).toContainText('Already in the library');
    await expect(row('letter.pdf')).toContainText('letter.pdf is not a PDF.');
    // The one that needs a decision comes first.
    await expect(queue(page).getByRole('heading', { level: 3 }).first()).toHaveText('letter.pdf');
    await waitForDetails(page);
    await expect(bookCalled(page, 'The Quiet Shore')).toContainText('Mara Ellwood');
    // What a program left there is not a title, and an empty page is not a cover.
    await expect(bookCalled(page, 'b')).toBeVisible();
    await expect(bookCalled(page, 'The Quiet Shore').locator('img')).toBeVisible();
    await expect(bookCalled(page, 'blank').locator('img')).toHaveCount(0);
    await queue(page).getByRole('button', { name: 'Clear' }).click();
    await expect(queue(page)).toHaveCount(0);
    const covers = await page.evaluate(async () => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const request = open.result.transaction('assets').objectStore('assets').getAll();
      await new Promise((resolve) => { request.onsuccess = resolve; });
      open.result.close();
      return (request.result as { bytes: ArrayBuffer; type: string }[]).map(({ bytes, type }) => [type, bytes.byteLength] as const);
    });
    expect(covers).toHaveLength(2);
    for (const [type, size] of covers) {
      expect(type).toBe('image/webp');
      expect(size).toBeLessThan(100_000);
    }
  });

  test('cancels one waiting file, then everything', async ({ page }, testInfo) => {
    await openLibrary(page);
    // Takes longer to copy than two clicks do.
    const large = testInfo.outputPath('one.pdf');
    await writeFile(large, Buffer.concat([smallBook({}), Buffer.alloc(150_000_000, 1)]));
    await chooser(page).setInputFiles([large, fixture('single-column.pdf')]);
    await queue(page).getByRole('button', { name: 'Cancel single-column.pdf' }).click();
    await expect(queue(page).getByRole('listitem')).toHaveCount(1);
    await queue(page).getByRole('button', { name: 'Cancel all' }).click();
    await expect(announcement(page, 'Cancelled. one.pdf was not added.')).toBeVisible({ timeout: 15_000 });
    await rm(large);
    await expect(queue(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
    expect(await privateFiles(page)).toEqual([]);
  });

  test('says once after a restart which waiting files were not added, and takes them again', async ({ page, context }, testInfo) => {
    await openLibrary(page);
    const large = testInfo.outputPath('long.pdf');
    await writeFile(large, Buffer.concat([smallBook({}), Buffer.alloc(150_000_000, 1)]));
    const waiting = [pdfFile('first.pdf', smallBook({ title: 'First' })), pdfFile('second.pdf', smallBook({ title: 'Second' }))];
    await chooser(page).setInputFiles([fixture('single-column.pdf'), large, fixture('two-column.pdf')]);
    await expect(queue(page)).toContainText('1 of 3 done');
    await chooser(page).setInputFiles(waiting);
    await expect.poll(async () => (await records<{ names: string[] }>(page, 'drafts')).map(({ names }) => names)).toEqual([['long.pdf', 'two-column.pdf', 'first.pdf', 'second.pdf']]);
    // Another tab knows that these are still being added.
    const other = await context.newPage();
    await openLibrary(other);
    const notice = (tab: Page) => tab.getByText(/The app was closed before/);
    await expect(shelf(other)).toHaveCount(1);
    await expect(notice(other)).toHaveCount(0);
    await other.close();
    await page.close({ runBeforeUnload: false });

    const next = await context.newPage();
    // The browser can need seconds to end a tab in the middle of a copy. Until then its files count as being added.
    await next.goto(quiet);
    await expect.poll(() => next.evaluate(async () => (await navigator.locks.query()).held!.length), { timeout: 20_000 }).toBe(0);
    await rm(large);
    await openLibrary(next);
    // The one in the middle of its copy has its own words, and the finished one is in the library.
    await expect(announcement(next, 'Adding long.pdf was interrupted')).toBeVisible();
    await expect(notice(next)).toHaveText('The app was closed before these 3 files were added. Choose them again to add them.');
    const missed = next.locator('.library-missed');
    await expect(missed.getByRole('listitem')).toHaveText(['two-column.pdf', 'first.pdf', 'second.pdf']);
    expect(await records(next, 'drafts')).toEqual([]);
    expect(next.url()).not.toMatch(/first|second/);

    await next.getByLabel('Choose again').setInputFiles(waiting);
    await expect(shelf(next)).toHaveCount(3);
    await expect(missed.getByRole('listitem')).toHaveText(['two-column.pdf']);
    await missed.getByRole('button', { name: 'Dismiss' }).click();
    await expect(missed).toHaveCount(0);
    await expect(next.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeFocused();
    await expect.poll(() => records(next, 'drafts')).toEqual([]);
    await next.reload();
    await expect(shelf(next)).toHaveCount(3);
    await expect(notice(next)).toHaveCount(0);
  });

  test('takes files that are dropped on the page', async ({ page }) => {
    await openLibrary(page);
    const bytes = [...smallBook({ title: 'Dropped' })];
    const drop = (type: string) => page.evaluate(({ type, bytes }) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], 'dropped.pdf', { type: 'application/pdf' }));
      document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }, { type, bytes });
    await drop('dragenter');
    await expect(page.getByText('Drop your PDFs to add them')).toBeVisible();
    await drop('drop');
    await expect(page.getByText('Drop your PDFs to add them')).toHaveCount(0);
    await expect(bookCalled(page, 'Dropped')).toBeVisible();
  });

  test('goes on while another view is used, and says so in the menu', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles(Array.from({ length: 2 }, (_, index) => (
      pdfFile(`${index}.pdf`, Buffer.concat([smallBook({ title: `Volume ${index}` }), Buffer.alloc(24_000_000, index + 1)]))
    )));
    await page.getByRole('link', { name: /^Dictionary/ }).click();
    await expect(page.getByRole('link', { name: /^Library\s?, Adding books$/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await expect(queue(page)).toContainText('2 of 2 done');
    await expect(shelf(page)).toHaveCount(2);
  });
});

test('forms say when they hold something that is not saved', async ({ page }) => {
  await openLibrary(page);
  const unsaved = page.locator('[data-unsaved="true"]');
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  await openDetails(page, 'single-column');
  const title = page.getByRole('textbox', { name: 'Title' });
  await expect(unsaved).toHaveCount(0);
  await title.fill('Mine');
  await expect(unsaved).toHaveCount(1);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(unsaved).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Library' }).click();

  await page.getByRole('button', { name: 'Collections and tags' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New collection').fill('Poems');
  await expect(unsaved).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Create' }).first().click();
  await expect(dialog.getByRole('button', { name: 'Rename Poems' })).toBeVisible();
  await expect(unsaved).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Rename Poems' }).click();
  await expect(unsaved).toHaveCount(0);
  await dialog.getByLabel('Name', { exact: true }).fill('Poetry');
  await expect(unsaved).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(unsaved).toHaveCount(0);
});

test.describe('finding books', () => {
  async function addShelf(page: Page) {
    await openLibrary(page);
    await setPreparation(page, false);
    await chooser(page).setInputFiles(['Alpha', 'Beta', 'Gamma'].map((title) => pdfFile(`${title}.pdf`, smallBook({ title, line: title }))));
    await expect(queue(page)).toContainText('3 of 3 done');
    await waitForDetails(page);
    await expect(bookCalled(page, 'Gamma')).toBeVisible();
  }

  test('searches without caring about accents, filters, sorts, and remembers the view', async ({ page }) => {
    await addShelf(page);
    await openDetails(page, 'Alpha');
    await page.getByRole('textbox', { name: 'Title' }).fill('Válka s mloky');
    await page.getByLabel('Author').fill('Karel Čapek');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(announcement(page, 'Saved.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Reading status' }).selectOption({ label: 'Finished' });
    await page.getByRole('main').getByRole('link', { name: 'Library' }).click();

    await searchBox(page).fill('capek VALKA');
    await expect(page.getByText('1 of 3 books')).toBeVisible();
    expect(await titles(page)).toEqual(['Válka s mloky']);
    await searchBox(page).fill('nothing like it');
    await page.getByRole('button', { name: 'Show all books' }).click();
    await expect(shelf(page)).toHaveCount(3);

    await page.getByRole('radio', { name: 'Finished' }).check({ force: true });
    await expect(shelf(page)).toHaveCount(1);
    await page.getByRole('radio', { name: 'All', exact: true }).check({ force: true });
    await page.getByRole('button', { name: 'Add Beta to favourites' }).click();
    await page.getByRole('radio', { name: 'Favourites' }).check({ force: true });
    await expect.poll(() => titles(page)).toEqual(['Beta']);
    await page.getByRole('radio', { name: 'All', exact: true }).check({ force: true });

    await page.getByRole('combobox', { name: 'Sort by' }).selectOption({ label: 'Title' });
    await expect.poll(() => titles(page)).toEqual(['Beta', 'Gamma', 'Válka s mloky']);
    await page.getByRole('radio', { name: 'List' }).check({ force: true });
    // The list shows before the choice is stored.
    await expect.poll(async () => (await records<{ id: string; value: unknown }>(page, 'preferences')).find(({ id }) => id === 'library-view')?.value).toEqual({ view: 'list', order: 'title' });
    await page.reload();
    await expect(page.getByRole('radio', { name: 'List' })).toBeChecked();
    expect(await titles(page)).toEqual(['Beta', 'Gamma', 'Válka s mloky']);
  });

  test('puts many books into a collection, renames and deletes it, and keeps the books', async ({ page }) => {
    await addShelf(page);
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    for (const title of ['Alpha', 'Beta']) await page.getByRole('checkbox', { name: `Select ${title}` }).check();
    await page.getByRole('button', { name: 'Add to a collection' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('New collection').fill('  Night   reading ');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Night reading' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('combobox', { name: 'Collection' }).selectOption({ label: 'Night reading' });
    await expect(shelf(page)).toHaveCount(2);

    await page.getByRole('button', { name: 'Collections and tags' }).click();
    await dialog.getByLabel('New tag').fill('Poetry');
    await dialog.getByRole('button', { name: 'Create' }).last().click();
    await dialog.getByRole('button', { name: 'Rename Night reading' }).click();
    await dialog.getByLabel('Name', { exact: true }).fill('Evenings');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await dialog.getByRole('button', { name: 'Delete Evenings' }).click();
    await expect(dialog).toContainText('Delete Evenings? The 2 books in it will stay in your library.');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await expect(dialog).toContainText('No collections yet.');
    await dialog.getByRole('button', { name: 'Close' }).click();
    // The filter goes with its collection.
    await expect(shelf(page)).toHaveCount(3);
    expect((await detailsOfAll(page)).flatMap(({ collectionIds }) => collectionIds)).toEqual([]);
    expect(await records(page, 'collections')).toEqual([]);
    expect(await records(page, 'tags')).toMatchObject([{ name: 'Poetry', key: 'poetry' }]);
  });

  /** Books without files, enough to scroll. */
  async function addMany(page: Page, count: number) {
    await openLibrary(page);
    await setPreparation(page, false);
    await page.evaluate(async (books) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction(['books', 'details'], 'readwrite');
      for (let index = 0; index < books; index += 1) {
        const id = `book-${index}`;
        transaction.objectStore('books').put({
          id, fileId: id, store: 'opfs', name: `Book ${index}.pdf`, size: 1000, sha256: id, addedAt: index, pageCount: 10, damaged: false, problem: null,
          text: { extraction: 0, ocr: 0, nextPage: 0, savedPages: 0, failedPages: [] },
        });
        transaction.objectStore('details').put({
          bookId: id, title: `Volume ${index}`, author: `Author ${index % 80}`, foundTitle: null, foundAuthor: null, foundIn: id, coverId: null, isOwnCover: false,
          isFavorite: false, status: null, collectionIds: [], tagIds: [], lastOpenedAt: null, updatedAt: 0,
        });
      }
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    }, count);
    await page.reload();
    await expect(shelf(page)).toHaveCount(count);
  }

  test('goes back from a book to the same place in the list, with the focus on the book', async ({ page }) => {
    await addMany(page, 300);
    const link = (title: string) => page.getByRole('link', { name: `Details of ${title}`, exact: true });
    // The rows get their real height only when they are drawn, so the place counts at the click and not before.
    await page.evaluate(() => document.addEventListener('click', ({ target }) => {
      const place = (target as Element).closest('.library-books a')?.getBoundingClientRect();
      if (place) document.documentElement.dataset.before = String(place.top);
    }, true));
    const isBack = async (title: string) => {
      await expect(link(title)).toBeFocused();
      await expect.poll(() => link(title).evaluate((element) => (
        Math.abs(element.getBoundingClientRect().top - Number(document.documentElement.dataset.before))
      ))).toBeLessThanOrEqual(2);
    };
    await openDetails(page, 'Volume 120');
    expect(await page.evaluate(() => Number(document.documentElement.dataset.before))).toBeGreaterThan(0);
    await page.goBack();
    await isBack('Volume 120');
    await openDetails(page, 'Volume 120');
    await page.locator('.library-back').click();
    await isBack('Volume 120');

    // The one after it takes its place. The newest books come first.
    await openDetails(page, 'Volume 120');
    await page.getByRole('button', { name: 'Delete this book' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete this book' }).click();
    await expect(shelf(page)).toHaveCount(299);
    await isBack('Volume 119');

    // Another view and back is no way out of a book, so the heading does not lose the focus to one.
    await page.getByRole('navigation').getByRole('link', { name: 'Notes' }).click();
    await page.getByRole('navigation').getByRole('link', { name: 'Library' }).click();
    await expect(shelf(page)).toHaveCount(299);
    await expect(link('Volume 119')).not.toBeFocused();
  });

  test('gives the focus back after reading, to the book when it can be seen', async ({ page }) => {
    await addMany(page, 60);
    // A book that was begun is there twice.
    const isBack = () => expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('href'))).toBe('#reader/book-59');
    const read = async (title: string) => {
      await openBook(page, title);
      await expect(page.locator('.reflow-reader')).toBeVisible();
    };
    await read('Volume 59');
    await page.getByRole('button', { name: 'Back to library' }).first().click();
    await isBack();
    await read('Volume 59');
    await page.goBack();
    await isBack();
    // Another view behind the book.
    await read('Volume 59');
    await page.evaluate(() => { window.location.hash = '#settings'; });
    await expect(page.locator('#content')).toBeFocused();
  });

  test('has a place for the focus after the last book and after selecting', async ({ page }) => {
    await openLibrary(page);
    await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toBeFocused();
    await openDetails(page, 'single-column');
    await page.getByRole('button', { name: 'Delete this book' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete this book' }).click();
    await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeFocused();
  });

  test('shows 1,000 books quickly', async ({ page }) => {
    await openLibrary(page);
    await setPreparation(page, false);
    await page.evaluate(async () => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction(['books', 'details'], 'readwrite');
      for (let index = 0; index < 1000; index += 1) {
        const id = crypto.randomUUID();
        transaction.objectStore('books').put({
          id, fileId: crypto.randomUUID(), store: 'opfs', name: `Book ${index}.pdf`, size: 1000, sha256: id, addedAt: index, pageCount: 10, damaged: false, problem: null,
          text: { extraction: 0, ocr: 0, nextPage: 0, savedPages: 0, failedPages: [] },
        });
        transaction.objectStore('details').put({
          bookId: id, title: `Volume number ${index}`, author: `Author ${index % 80}`, foundTitle: null, foundAuthor: null, coverId: null, isOwnCover: false,
          isFavorite: false, status: null, collectionIds: [], tagIds: [], lastOpenedAt: null, updatedAt: 0,
        });
      }
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    });
    await page.reload();
    await expect(shelf(page)).toHaveCount(1000);
    const before = Date.now();
    await searchBox(page).fill('number 999');
    await expect(shelf(page)).toHaveCount(1);
    const searchMs = Date.now() - before;
    test.info().annotations.push({ type: 'search in 1,000 books, ms', description: String(searchMs) });
    // Generous, because other work may be running on the machine.
    expect(searchMs).toBeLessThan(3000);
  });
});

test.describe('one book', () => {
  test('changes title, author and cover, and goes back to what the PDF says', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore', author: 'Mara Ellwood' })));
    await waitForDetails(page);
    await openDetails(page, 'The Quiet Shore');
    // The address and the title of the page give nothing away.
    await expect(page).toHaveURL(/#library\/[0-9a-f-]{36}$/);
    await expect(page).toHaveTitle('Library – Offline Reader');
    await page.getByRole('textbox', { name: 'Title' }).fill('My\u202e own title');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My own title', level: 2 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My own title', level: 2 })).toBeVisible();
    await page.getByRole('textbox', { name: 'Title' }).fill('');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'The Quiet Shore', level: 2 })).toBeVisible();

    const picture = page.locator('.library-details-side .library-cover img');
    const pageCover = await picture.getAttribute('src');
    const choose = page.getByLabel('Choose a picture');
    await choose.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
    await expect(page.getByRole('alert')).toContainText('This is not a picture that can be used here.');
    const png = Buffer.from(await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3000;
      canvas.height = 1000;
      canvas.getContext('2d')!.fillRect(0, 0, 1500, 1000);
      const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png'); });
      return [...new Uint8Array(await blob!.arrayBuffer())];
    }));
    await choose.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
    await expect(announcement(page, 'The cover was changed.')).toBeVisible();
    await expect(picture).not.toHaveAttribute('src', pageCover!);
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(420);
    expect(await records(page, 'assets')).toHaveLength(1);
    await page.getByRole('button', { name: 'Plain cover' }).click();
    await expect(picture).toHaveCount(0);
    expect(await records(page, 'assets')).toHaveLength(0);
    await page.getByRole('button', { name: 'Use page 1' }).click();
    await expect(picture).toBeVisible();
  });

  test('keeps the title when the browser refuses to store its cover', async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function refuse(this: IDBObjectStore, value: { kind?: string }, ...rest) {
        if (value.kind === 'cover') throw new DOMException('No room for this', 'QuotaExceededError');
        return put.call(this, value, ...rest);
      };
    });
    await openLibrary(page);
    await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore', author: 'Mara Ellwood' })));
    await expect(shelf(page)).toHaveCount(1);
    await waitForDetails(page);
    await expect(bookCalled(page, 'The Quiet Shore')).toContainText('Mara Ellwood');
    await expect(bookCalled(page, 'The Quiet Shore').locator('img')).toHaveCount(0);
    expect(await records(page, 'assets')).toEqual([]);
  });

  test('still shows a cover that an older version stored as a Blob', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'This browser never stored one here.');
    await openLibrary(page);
    await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore' })));
    await expect(shelf(page)).toHaveCount(1);
    await waitForDetails(page);
    await page.goto(quiet);
    await page.evaluate(async () => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const store = open.result.transaction('assets', 'readwrite').objectStore('assets');
      const request = store.getAll() as IDBRequest<{ kind: string; bytes: ArrayBuffer; type: string }[]>;
      await new Promise((resolve) => { request.onsuccess = resolve; });
      const { bytes, type, ...cover } = request.result.find(({ kind }) => kind === 'cover')!;
      const put = store.put({ ...cover, blob: new Blob([bytes], { type }) });
      await new Promise((resolve) => { put.onsuccess = resolve; });
      open.result.close();
    });
    await openLibrary(page);
    const picture = bookCalled(page, 'The Quiet Shore').locator('img');
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(300);
  });

  test('gives back the PDF byte for byte', async ({ page }) => {
    await openLibrary(page);
    await addBook(page, fixture('novel.pdf'), 'novel.pdf');
    await openDetails(page, 'novel');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a copy of the PDF' }).click()]);
    expect(download.suggestedFilename()).toBe('novel.pdf');
    expect((await readFile(await download.path())).equals(await readFile(fixture('novel.pdf')))).toBe(true);
    await expect(announcement(page, 'The browser was asked to save the PDF.')).toBeVisible();
  });

  test('deletes a book with everything that belongs to it, after saying what that is', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore' })));
    await waitForDetails(page);
    await expect.poll(async () => (await records(page, 'pages')).length, { timeout: 30_000 }).toBe(1);
    await openDetails(page, 'The Quiet Shore');
    // By keyboard, because Safari never gives the focus to a button that is clicked.
    await page.getByRole('button', { name: 'Delete this book' }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Delete this book?' });
    await expect(dialog).toContainText('The stored PDF');
    await expect(dialog.getByRole('button', { name: 'Keep book' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Delete this book' })).toBeFocused();
    await page.getByRole('button', { name: 'Delete this book' }).click();
    await dialog.getByRole('button', { name: 'Delete this book' }).click();
    await expect(announcement(page, 'Deleted The Quiet Shore.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
    for (const store of ['books', 'details', 'pages', 'assets'] as const) expect(await records(page, store)).toEqual([]);
    expect(await privateFiles(page)).toEqual([]);
  });

  test('says so when the address names a book that is not here', async ({ page }) => {
    await page.goto('/app#library/00000000-0000-4000-8000-000000000000');
    await expect(page.getByText('This book is not in the library on this device.')).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Library' }).click();
    await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeVisible();
  });
});

test.describe('preparing texts in the background', () => {
  const ready = (page: Page, name: string) => expect.poll(async () => {
    const book = (await records<StoredBook>(page, 'books')).find((stored) => stored.name === name);
    return book ? book.text.nextPage : -1;
  }, { timeout: 40_000 });

  test('reads new books one by one without opening them, and leaves locked ones out', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles([fixture('password.pdf'), fixture('single-column.pdf'), fixture('two-column.pdf')]);
    await ready(page, 'single-column.pdf').toBe(2);
    await ready(page, 'two-column.pdf').toBeGreaterThan(0);
    await ready(page, 'password.pdf').toBe(0);
    await expect(bookCalled(page, 'password')).toContainText('Password');
    await openDetails(page, 'single-column');
    await expect(page.getByText('Text ready')).toBeVisible();
    await page.getByRole('button', { name: 'Check the pages' }).click();
    await expect(page.getByText('No page has a known problem.')).toBeVisible();
  });

  test('stops when it is switched off, and still reads a book that is asked for', async ({ page }) => {
    await openLibrary(page);
    await setPreparation(page, false);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Prepare books in the background' })).not.toBeChecked();
    await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
    await openDetails(page, 'single-column');
    await expect(page.getByText('Text is prepared when you open it')).toBeVisible();
    await page.waitForTimeout(1500);
    await ready(page, 'single-column.pdf').toBe(0);
    await page.getByRole('button', { name: 'Prepare now' }).click();
    await ready(page, 'single-column.pdf').toBe(2);
    await expect(page.getByText('Text ready')).toBeVisible();
  });

  test('shows the switch at once, and puts it back when the choice cannot be stored', async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function refuse(this: IDBObjectStore, value: { id?: string }, ...rest) {
        if (value.id === 'preparation' && 'isFull' in window) throw new DOMException('No room for this', 'QuotaExceededError');
        return put.call(this, value, ...rest);
      };
    });
    await openLibrary(page);
    const box = page.getByRole('checkbox', { name: 'Prepare books in the background' });
    const choose = () => box.evaluate((element: HTMLInputElement) => { element.click(); return element.checked; });
    expect(await choose()).toBe(false);
    await setPreparation(page, false);
    await expect(page.locator('.shell-notice')).toHaveText('');

    await page.evaluate(() => Object.assign(window, { isFull: true }));
    expect(await choose()).toBe(true);
    await expect(page.getByRole('alert')).toContainText('This could not be saved.');
    await expect(box).not.toBeChecked();
    await page.reload();
    await expect(box).not.toBeChecked();
  });

  test('goes on with a book after short visits, however many there were', async ({ page }) => {
    let last = 0;
    /** Only one that was written since the visit before. */
    const attempt = async () => {
      const saved = (await records<{ id: string; value: { count: number }[]; updatedAt: number }>(page, 'preferences')).find(({ id }) => id === 'background-text');
      if (!saved || saved.updatedAt <= last || saved.value[0]?.count !== 1) return undefined;
      last = saved.updatedAt;
      return 1;
    };
    await openLibrary(page);
    await addBook(page, fixture('noisy-scan.pdf'), 'noisy-scan.pdf');
    for (let visit = 1; visit <= 5; visit += 1) {
      // Closed as soon as the work began, before there is a page.
      await expect.poll(attempt, { message: `visit ${visit}`, intervals: [50] }).toBe(1);
      await page.reload();
      await expect(shelf(page)).toHaveCount(1);
    }
    await expect(shelf(page).getByText('Text could not be prepared')).toHaveCount(0);
    await ready(page, 'noisy-scan.pdf').toBeGreaterThan(0);
  });

  test('leaves a book alone after three crashes, and says so on its card', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can be told to crash.');
    await openLibrary(page);
    await setPreparation(page, false);
    await addBook(page, fixture('noisy-scan.pdf'), 'noisy-scan.pdf');
    await setPreparation(page, true);
    let tab = page;
    for (let crash = 1; crash <= 3; crash += 1) {
      await expect.poll(async () => (await records<{ id: string; value: { count: number }[] }>(tab, 'preferences')).find(({ id }) => id === 'background-text')?.value[0]?.count, { intervals: [50] }).toBe(crash);
      const crashed = tab.waitForEvent('crash');
      void (await context.newCDPSession(tab)).send('Page.crash').catch(() => undefined);
      await crashed;
      const next = await context.newPage();
      await tab.close();
      tab = next;
      await openLibrary(tab);
    }
    await expect(shelf(tab).getByText('Text could not be prepared')).toBeVisible();
  });

  test('leaves a book alone that ended the app again and again', async ({ page }) => {
    await openLibrary(page);
    await setPreparation(page, false);
    await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
    const [book] = await records<StoredBook>(page, 'books');
    // What three crashes at the first page leave behind.
    await page.evaluate(async (id) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction('preferences', 'readwrite');
      transaction.objectStore('preferences').put({ id: 'background-text', value: [{ id, place: 0, count: 3 }], updatedAt: 0 });
      transaction.objectStore('preferences').delete('preparation');
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    }, book!.id);
    await page.reload();
    await openDetails(page, 'single-column');
    await expect(page.getByText('The text could not be prepared.')).toBeVisible();
    await ready(page, 'single-column.pdf').toBe(0);
    await page.getByRole('button', { name: 'Prepare now' }).click();
    await ready(page, 'single-column.pdf').toBe(2);
  });
});

test('a book that was prepared in the background can be searched without opening it', async ({ page }) => {
  await openLibrary(page);
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  const indexes = () => page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const count = open.result.transaction('search').objectStore('search').count();
    await new Promise((resolve) => { count.onsuccess = resolve; });
    open.result.close();
    return count.result;
  });
  await expect.poll(indexes, { timeout: 30_000 }).toBeGreaterThan(0);
  await searchBox(page).fill('softened');
  await expect(page.getByRole('region', { name: 'Inside your books' })).toContainText('softened the path');

  // A book from before there was a search gets its index while the library is open, before anybody searches.
  await page.goto('/licenses/THIRD-PARTY.txt');
  await page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction('search', 'readwrite');
    transaction.objectStore('search').clear();
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
  });
  expect(await indexes()).toBe(0);
  await openLibrary(page);
  await expect.poll(indexes, { timeout: 30_000 }).toBeGreaterThan(0);
});

test('a book whose text came up by itself has no reading place, and is not called begun', async ({ page }) => {
  await openLibrary(page);
  await chooser(page).setInputFiles(['Alpha', 'Beta'].map((title) => pdfFile(`${title}.pdf`, smallBook({ title, line: title }))));
  await waitForDetails(page);
  await openBook(page, 'Alpha');
  await expect(pageStatus(page)).toBeVisible({ timeout: 20_000 });
  await backToLibrary(page);
  expect(await records(page, 'positions')).toEqual([]);

  await page.getByRole('combobox', { name: 'Sort by' }).selectOption({ label: 'Last read' });
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Beta']);
  await page.getByRole('radio', { name: 'Reading' }).check({ force: true });
  await expect(shelf(page)).toHaveCount(0);
  await page.getByRole('radio', { name: 'All', exact: true }).check({ force: true });
  await openDetails(page, 'Alpha');
  await expect(page.getByText('0% read')).toBeVisible();
  await expect(page.getByText(/Last on page/)).toHaveCount(0);
});

test('the offer of the tour stays in its place while the first book is added', async ({ page }) => {
  await openLibrary(page);
  const invite = page.locator('.tour-invite');
  await expect(invite).toBeVisible();
  await invite.evaluate((element) => { element.dataset.same = 'yes'; });
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  await expect(shelf(page)).toHaveCount(1);
  await expect(invite).toHaveAttribute('data-same', 'yes');
});

test('another tab sees every change', async ({ page, context }) => {
  await openLibrary(page);
  const other = await context.newPage();
  await openLibrary(other);
  await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'The Quiet Shore' })));
  await expect(bookCalled(other, 'The Quiet Shore')).toBeVisible();
  await bookCalled(other, 'The Quiet Shore').hover();
  await other.getByRole('button', { name: 'Add The Quiet Shore to favourites' }).click();
  await expect(page.getByRole('button', { name: 'Remove The Quiet Shore from favourites' })).toBeVisible();
});

test('warns when little space is left', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(StorageManager.prototype, 'estimate', { value: async () => ({ quota: 1_000_000_000, usage: 900_000_000 }) });
  });
  await openLibrary(page);
  await setPreparation(page, false);
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  await expect(page.getByRole('note')).toContainText('Only about 100 MB is left for this app.');
});

test('explains a browser that cannot store books, and still reads one', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto('/app');
  await expect(page.getByRole('alert')).toContainText('does not let the app store files here');
  await expect(page.getByRole('button', { name: 'Read a PDF once' })).toBeVisible();
});

test('shows a reload button when the records cannot be read, and works again', async ({ page }) => {
  await page.addInitScript(() => {
    const { getAll } = IDBObjectStore.prototype;
    let isBroken = true;
    Object.defineProperty(window, 'repair', { value: () => { isBroken = false; } });
    IDBObjectStore.prototype.getAll = function getAllOrFail(...parameters: Parameters<typeof getAll>) {
      if (isBroken && this.name === 'coverage') throw new DOMException('Broken', 'UnknownError');
      return getAll.apply(this, parameters);
    };
  });
  await page.goto('/app');
  await expect(page.getByRole('alert')).toContainText('Your books could not be loaded.');
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
});

test('the library works with the keyboard and fits a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openLibrary(page);
  await setPreparation(page, false);
  await chooser(page).setInputFiles(pdfFile('a.pdf', smallBook({ title: 'averyverylongword'.repeat(10), author: 'x'.repeat(90) })));
  await waitForDetails(page);
  await changeRecords(page, 'details', { isFavorite: true });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await fits();
  await page.getByRole('radio', { name: 'Covers' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'List' })).toBeChecked();
  await fits();
  await page.getByRole('button', { name: 'Collections and tags' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await fits();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Collections and tags' })).toBeFocused();
  await page.getByRole('link', { name: /^Details of/ }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible();
  await fits();
});

test('a long name without spaces breaks in every view', async ({ page }) => {
  const name = 'Smith_and_Jones_2021_Introduction_to_Computational_Linguistics_2nd_Edition_final_v3';
  await openLibrary(page);
  await chooser(page).setInputFiles(pdfFile(`${name}.pdf`, smallBook({})));
  await waitForDetails(page);
  const [book] = await records<StoredBook>(page, 'books');
  await page.evaluate(async ({ bookId, long }) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(['annotations', 'sessions', 'coverage', 'details', 'collections', 'tags'], 'readwrite');
    const put = (store: string, value: unknown) => transaction.objectStore(store).put(value);
    const source = [{ pageIndex: 0, boxes: [] }];
    put('annotations', { id: 'a', bookId, kind: 'highlight', color: 'yellow', note: long, createdAt: 1, updatedAt: 1, locator: { revisionId: '', ranges: [], quote: { exact: long, prefix: '', suffix: '' }, source } });
    put('sessions', { id: 's', bookId, startedAt: Date.now() - 600_000, endedAt: Date.now(), activeMs: 600_000, localDate: new Date().toISOString().slice(0, 10), timeZone: 'UTC' });
    put('coverage', { bookId, pages: [[0, 1]], pageCount: 2, updatedAt: 1 });
    put('collections', { id: 'c', name: long.slice(0, 60), createdAt: 1, updatedAt: 1 });
    put('tags', { id: 't', name: long.slice(0, 60), key: long.slice(0, 60).toLowerCase(), createdAt: 1 });
    const details = transaction.objectStore('details').get(bookId);
    details.onsuccess = () => put('details', { ...details.result, author: long, collectionIds: ['c'], tagIds: ['t'], lastOpenedAt: 1 });
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = reject; });
    open.result.close();
  }, { bookId: book!.id, long: name });

  /** What sticks out of the window. Text that ends with “…” is meant to be cut. */
  const tooWide = () => page.evaluate(() => {
    const isCut = (element: Element | null): boolean => {
      if (!element) return false;
      const { textOverflow, webkitLineClamp, overflowX } = getComputedStyle(element);
      return textOverflow === 'ellipsis' || webkitLineClamp !== 'none' || overflowX === 'auto' || overflowX === 'scroll' || isCut(element.parentElement);
    };
    return [...document.querySelectorAll('body *')].filter((element) => {
      const { right, left, width } = element.getBoundingClientRect();
      return width > 1 && (right > document.documentElement.clientWidth + 1 || left < -1) && !element.closest('.shell-skip, .reflow-hidden, [inert]') && !isCut(element.parentElement);
    }).map((element) => `${element.tagName} ${element.className}`).slice(0, 5);
  });
  for (const width of [768, 360]) {
    await page.setViewportSize({ width, height: 740 });
    const fits = async (where: string) => {
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${where} at ${width}` }).toBe(width);
      expect(await tooWide(), `${where} at ${width}`).toEqual([]);
    };
    await page.goto('/app#library');
    await page.reload();
    await expect(shelf(page)).toHaveCount(1);
    for (const view of ['List', 'Covers']) {
      await page.getByRole('radio', { name: view }).check({ force: true });
      await fits(view);
    }
    await page.getByRole('button', { name: 'Collections and tags' }).click();
    await fits('collections');
    await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).first().click();
    await fits('deleting a collection');
    await page.keyboard.press('Escape');
    await page.goto(`/app#library/${book!.id}`);
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
    await fits('details');
    await page.getByRole('button', { name: 'Delete this book' }).click();
    await fits('the question before deleting');
    await page.getByRole('dialog').getByRole('button', { name: 'Keep book' }).click();
    for (const [view, there] of [['notes', page.locator('.notes-row')], ['stats', page.locator('.stats-tiles')], ['settings', page.getByRole('heading', { name: 'Settings', level: 2 })]] as const) {
      await page.goto(`/app#${view}`);
      await expect(there.first()).toBeVisible();
      await fits(view);
    }
    await page.goto(`/app#reader/${book!.id}`);
    await expect(page.locator('.reader-top')).toContainText('Smith_and');
    await fits('the reader');
    await page.getByRole('navigation', { name: 'Reading tools' }).getByRole('button', { name: /^Notes/ }).click();
    await expect(page.locator('.reader-panel .notes-row')).toBeVisible();
    await fits('the notes of the book');
  }
});
