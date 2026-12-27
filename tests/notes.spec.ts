import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { NotesFile } from '../apps/web/src/notes/export-notes.ts';
import type { Correction } from '../apps/web/src/storage/library-records.ts';
import type { Annotation } from '../apps/web/src/storage/reading.ts';
import { bookId, locate, open, seed, serve, stored, storedBook } from './notes-demo';

// Notes, highlights, bookmarks and corrections on their demo page.
test.describe.configure({ timeout: 60_000 });

let server: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => { server = await serve(test.info(), 'notes'); });
test.afterAll(() => server?.close());

const rows = (page: Page | Locator) => page.locator('.notes-row');
const row = (page: Page | Locator, words: string | RegExp) => rows(page).filter({ hasText: words });
const undoBar = (page: Page) => page.locator('.notes-undo');
const annotations = (page: Page) => stored<Annotation>(page, 'annotations');
const reader = `#reader/${bookId}`;

async function start(page: Page, hash = '#notes', query = '') {
  await open(page, server.url, '');
  const at = async (block: number, words: string) => (await locate(page, block, words))!;
  const base = { bookId, kind: 'highlight', createdAt: 1, updatedAt: 1 };
  await seed(page, server.url, hash, {
    books: [storedBook(bookId, 'A walk along the river.pdf'), storedBook('book-2', 'Harbours.pdf')],
    annotations: [
      { ...base, id: 'n1', color: 'yellow', locator: await at(1, 'the old miller') },
      { ...base, id: 'n2', color: 'blue', note: 'Why does the café close?', locator: await at(4, 'forty years') },
      { ...base, id: 'n3', kind: 'bookmark', locator: { revisionId: '', ranges: [], quote: { exact: '', prefix: '', suffix: '' }, source: [{ pageIndex: 6, boxes: [] }] } },
      { ...base, id: 'n4', bookId: 'book-2', color: 'pink', locator: await at(5, 'the church') },
    ],
  }, query);
}

test('finds notes by book, kind, colour and words', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('status').filter({ hasText: '4 entries' })).toBeVisible();
  await expect(row(page, 'the old miller')).toContainText('Yellow');
  await expect(row(page, 'the old miller')).toContainText('Page 2');

  await page.getByLabel('Colour').selectOption('Blue');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Why does the café close?');
  await page.getByRole('button', { name: 'Show everything' }).click();
  await page.getByLabel('Kind').selectOption('Bookmarks');
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel('Kind').selectOption('All kinds');
  await page.getByLabel('Book', { exact: true }).selectOption('Harbours');
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel('Book', { exact: true }).selectOption('All books');
  await page.getByLabel('Search in your notes').fill('CAFE');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: '1 of 4 entries' })).toBeVisible();
  await page.getByLabel('Search in your notes').fill('nothing like this');
  await expect(page.getByRole('status').filter({ hasText: 'Nothing matches these filters.' })).toBeVisible();
});

test('changes a note and its colour, and keeps both after a reload', async ({ page }) => {
  await start(page);
  await row(page, 'the old miller').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.getByLabel('Your note', { exact: true })).toBeFocused();
  await page.getByLabel('Your note', { exact: true }).fill('Who is he?');
  await page.getByRole('radio', { name: 'Green' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(page, 'Who is he?')).toContainText('Green');
  await expect(row(page, 'Who is he?').getByRole('button', { name: /^Edit/ })).toBeFocused();
  await page.reload();
  await expect(row(page, 'Who is he?')).toContainText('Green');
  expect((await annotations(page)).find(({ id }) => id === 'n1')).toMatchObject({ note: 'Who is he?', color: 'green' });
  // The saved note leaves no unfinished copy behind.
  expect(await stored(page, 'preferences')).toEqual([]);
});

test('says so when a note could not be saved, and keeps the text', async ({ page }) => {
  await start(page);
  await row(page, 'the old miller').getByRole('button', { name: /^Edit/ }).click();
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.getByLabel('Your note', { exact: true }).fill('A long thought');
  await expect(page.getByText('No unfinished copy could be kept.')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Your note was not saved. There is not enough browser storage. Delete a stored book or free up disk space, then try again.');
  await expect(page.getByLabel('Your note', { exact: true })).toHaveValue('A long thought');
});

test('deletes at once and brings back for a few seconds', async ({ page }) => {
  await page.clock.install();
  await start(page);
  await row(page, 'Why does').getByRole('button', { name: /^Delete/ }).click();
  await expect(undoBar(page)).toContainText('Note deleted.');
  expect((await annotations(page)).map(({ id }) => id)).not.toContain('n2');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(undoBar(page)).toContainText('Restored.');
  await expect(row(page, 'Why does')).toBeVisible();
  expect((await annotations(page)).find(({ id }) => id === 'n2')).toMatchObject({ note: 'Why does the café close?', color: 'blue', createdAt: 1 });

  // A keyboard is taken to Undo, which waits as long as it has the focus.
  await row(page, 'the church').getByRole('button', { name: /^Delete/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.clock.runFor(60_000);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.getByLabel('Search in your notes').focus();
  await page.clock.runFor(9000);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  expect(await annotations(page)).toHaveLength(3);
});

test('goes to the place in the book', async ({ page }) => {
  await start(page);
  await row(page, 'Why does').getByRole('button', { name: /^Go to this place/ }).click();
  await expect(page).toHaveURL(new RegExp(`${reader}$`));
  await expect(page.getByRole('status').filter({ hasText: 'Page 5 of 10' })).toBeVisible();
});

test('gives unfinished text back after the tab was closed', async ({ page, context }) => {
  await start(page);
  await row(page, 'the old miller').getByRole('button', { name: /^Edit/ }).click();
  await page.getByLabel('Your note', { exact: true }).fill('A very long note that took an hour');
  await expect(page.getByText('An unfinished copy is kept on this device')).toBeVisible();
  await page.close();

  const next = await context.newPage();
  await open(next, server.url, '#notes');
  await row(next, 'the old miller').getByRole('button', { name: /^Edit/ }).click();
  await expect(next.getByLabel('Your note', { exact: true })).toHaveValue('A very long note that took an hour');
  await expect(next.getByText('It is not saved yet.')).toBeVisible();
  // Escape asks first, and discarding forgets the copy.
  await next.keyboard.press('Escape');
  await next.getByRole('button', { name: 'Discard' }).click();
  await row(next, 'the old miller').getByRole('button', { name: /^Edit/ }).click();
  await expect(next.getByLabel('Your note', { exact: true })).toHaveValue('');
});

test('offers an unfinished note on a passage without a note', async ({ page }) => {
  await start(page, reader);
  await page.getByRole('button', { name: 'Note on the first words' }).click();
  await page.getByLabel('Your note', { exact: true }).fill('About the title');
  await expect(page.getByText('An unfinished copy is kept on this device')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.getByRole('button', { name: 'Note on the first words' }).click();
  await expect(page.getByText('You have an unfinished note on other words')).toContainText('A walk along the river');
  await page.getByRole('button', { name: 'Use its text here' }).click();
  await expect(page.getByLabel('Your note', { exact: true })).toHaveValue('About the title');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(page, 'About the title')).toContainText('page 2');
  await expect.poll(async () => (await stored<{ id: string }>(page, 'preferences')).filter(({ id }) => id.endsWith(':new'))).toEqual([]);
});

test('keeps two tabs in step', async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await open(other, server.url, '#notes');
  await row(page, 'Why does').getByRole('button', { name: /^Edit/ }).click();
  await page.getByLabel('Your note', { exact: true }).fill('Mine');
  await row(other, 'Why does').getByRole('button', { name: /^Edit/ }).click();
  await other.getByLabel('Your note', { exact: true }).fill('Theirs');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('This note was changed in another tab.')).toBeVisible();
  await expect(page.getByLabel('Your note', { exact: true })).toHaveValue('Mine');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(other, 'Mine')).toBeVisible();

  // Deleted over there while it is edited here: the text stays where it is.
  await row(page, 'Mine').getByRole('button', { name: /^Edit/ }).click();
  await page.getByLabel('Your note', { exact: true }).fill('Mine, and more');
  await row(other, 'Mine').getByRole('button', { name: /^Delete/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '3 entries' })).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('It was deleted, perhaps in another tab.');
  await expect(page.getByLabel('Your note', { exact: true })).toHaveValue('Mine, and more');
});

test('changes only what the reader changed, with the newest of the rest', async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await open(other, server.url, '#notes');
  const edit = (tab: Page) => row(tab, 'forty years').getByRole('button', { name: /^Edit/ }).click();
  const save = (tab: Page) => tab.getByRole('button', { name: 'Save', exact: true }).click();
  await edit(page);
  await page.getByLabel('Your note', { exact: true }).fill('Mine');
  await edit(other);
  await other.getByRole('radio', { name: 'Pink' }).check();
  await save(other);
  await expect(page.getByRole('radio', { name: 'Pink' })).toBeChecked();
  await save(page);
  await expect(row(page, 'Mine')).toContainText('Pink');

  // Two colours, of which one has to go.
  await edit(page);
  await page.getByRole('radio', { name: 'Green' }).check();
  await edit(other);
  await other.getByRole('radio', { name: 'Yellow' }).check();
  await save(other);
  await expect(page.getByText('The colour was changed in another tab to Yellow.')).toBeVisible();
  await save(page);
  await expect(row(page, 'Mine')).toContainText('Green');
});

test('exports one book or all as Markdown and JSON', async ({ page }) => {
  await start(page);
  await page.getByText('Export', { exact: true }).click();
  const download = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
  };
  const all = await download('JSON, for other programs');
  expect(all.name).toMatch(/^Notes - all books - \d{4}-\d\d-\d\d\.json$/);
  const file = JSON.parse(all.text) as NotesFile;
  expect(file).toMatchObject({ format: 'reader-notes', version: 1 });
  expect(file.books.flatMap(({ notes }) => notes)).toHaveLength(4);
  await expect(page.getByText('Download started. Your browser decides where the file goes.')).toBeVisible();

  await page.getByLabel('Book', { exact: true }).selectOption('A walk along the river');
  const one = await download('Markdown, to read');
  expect(one.name).toMatch(/^Notes - A walk along the river - .*\.md$/);
  expect(one.text).toContain('**Page 5 · Note · Blue**\n\n> forty years\n\nWhy does the café close?');
  expect(one.text).not.toContain('Harbours');
});

test('adds a bookmark, and forgets unfinished notes of a deleted book', async ({ page }) => {
  await start(page, reader);
  await page.getByRole('button', { name: 'Last page' }).click();
  await page.getByRole('button', { name: 'Bookmark this place' }).click();
  await expect(undoBar(page)).toContainText('Bookmark saved.');
  await expect(row(page, 'page 10')).toContainText('Bookmark');
  await seed(page, server.url, '#notes', { preferences: [{ id: 'book:gone:note:new', value: [], updatedAt: 1 }, { id: 'book:gone', value: 1, updatedAt: 1 }] });
  await expect(rows(page)).toHaveCount(5);
  await expect.poll(async () => (await stored<{ id: string }>(page, 'preferences')).map(({ id }) => id)).toEqual(['book:gone']);
});

test.describe('corrections', () => {
  const corrections = (page: Page) => stored<Correction>(page, 'corrections');
  const text = (page: Page) => page.locator('.demo-text');
  const correct = async (page: Page, wording: (before: string) => string) => {
    await page.getByRole('button', { name: 'Correct this passage' }).click();
    const box = page.getByLabel('Your wording');
    await box.fill(wording(await box.inputValue()));
    await page.getByRole('button', { name: 'Save correction' }).click();
    await expect(box).toBeHidden();
  };

  test('are saved, undone and restored, and mark only highlights whose words are gone', async ({ page }) => {
    await start(page, reader);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(text(page)).toHaveText(/^Tlie river/);
    await page.getByRole('button', { name: 'Correct this passage' }).click();
    await page.getByLabel('Your wording').fill('The river.\n\nIt runs.');
    await expect(page.locator('.correction-text')).toContainText('It runs.');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    expect(await corrections(page)).toEqual([]);

    await correct(page, (before) => before.replace('Tlie river', 'In the morning the river'));
    await expect(text(page)).toHaveText(/^In the morning the river runs/);
    await expect(row(page, 'the old miller')).not.toContainText('Not found in the text');

    await correct(page, (before) => before.replace('the old miller', 'the young miller'));
    await expect(row(page, 'the old miller')).toContainText('Not found in the text');
    // The list of all books knows it from here.
    await page.getByRole('link', { name: 'Notes', exact: true }).click();
    await expect(row(page.locator('.notes-view'), 'the old miller')).toContainText('Not found in the text');
    await page.getByRole('link', { name: 'Book', exact: true }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(text(page)).toContainText('the young miller');
    await page.getByRole('button', { name: 'Correct this passage' }).click();
    await page.getByText('Text from the PDF', { exact: true }).click();
    await page.getByRole('button', { name: 'Go back to the wording before' }).click();
    await expect(page.getByLabel('Your wording')).toHaveValue(/the old miller/);
    await expect(text(page)).toHaveText(/^In the morning the river runs.*the old miller/);
    await expect(row(page, 'the old miller')).not.toContainText('Not found in the text');

    await page.getByRole('button', { name: 'Restore the extracted text' }).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(text(page)).toHaveText(/^Tlie river/);
    expect(await corrections(page)).toEqual([]);
  });

  test('wait for a decision when the text is read differently', async ({ page }) => {
    await start(page, reader);
    await page.getByRole('button', { name: 'Next page' }).click();
    await correct(page, (before) => before.replace('Tlie river', 'The wide river'));
    await open(page, server.url, reader, '?improved');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(text(page)).toHaveText(/^The river/);
    const review = page.getByRole('region', { name: 'Corrections to check' });
    await expect(review).toContainText('The wide river');
    expect(await corrections(page)).toHaveLength(1);
    await review.getByRole('button', { name: 'Use my wording' }).click();
    await expect(review).toBeHidden();
    await expect(text(page)).toHaveText(/^The wide river/);
    // The other passages of the new version were not touched.
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(text(page)).toHaveText(/^In spring/);
  });
});

test('fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await start(page);
  await row(page, 'Why does').getByRole('button', { name: /^Edit/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const small = await page.locator('.notes button:visible, .notes select, .notes summary, .notes-colors label').evaluateAll((all) => all.filter((element) => element.getBoundingClientRect().height < 43.5).map((element) => element.textContent));
  expect(small).toEqual([]);
});

test('is part of the app', async ({ page }) => {
  await page.goto('/app#notes');
  await expect(page.getByRole('heading', { name: 'No notes yet' })).toBeVisible();
  await page.goto('/app#stats');
  await expect(page.getByRole('heading', { name: 'Nothing to show yet' })).toBeVisible();
});
