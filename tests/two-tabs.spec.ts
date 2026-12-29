import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import type { StoredBook } from '../apps/web/src/storage/library-db';
import type { BookDetails } from '../apps/web/src/storage/library-records';
import type { Annotation } from '../apps/web/src/storage/reading';
import { addBook, openDetails, openLibrary, setPreparation } from './library-page';
import { announcement, chooser, fixture, marks, openSample, pageStatus, records, selectWithMouse, settled, showBook, showOriginal, stage } from './reader-page';
import { makePdf, prosePage } from './reading-pdfs';

// The same records in two tabs of one browser: what one tab writes must not be lost to what the other one still shows.
test.describe.configure({ timeout: 90_000 });

const field = (page: Page) => page.getByRole('region', { name: /^(Add|Edit) note$/ }).getByRole('textbox');
const save = (page: Page) => page.getByRole('region', { name: /^(Add|Edit) note$/ }).getByRole('button', { name: 'Save', exact: true }).click();

async function editNote(page: Page, index = 0) {
  await settled(page);
  await marks(page).nth(index).click();
  await page.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: /^(Add|Edit) note$/ }).click();
  await expect(field(page)).toBeVisible();
}

test.describe('a note in the reader', () => {
  const stored = (page: Page) => records<Annotation>(page, 'annotations');

  /** Two tabs with the same book, and one highlight with a note. */
  async function start(page: Page, context: BrowserContext) {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
    await editNote(page);
    await field(page).fill('First thought');
    await save(page);
    await expect(field(page)).toHaveCount(0);
    const other = await context.newPage();
    await other.goto(page.url());
    await showBook(other);
    return other;
  }

  test('keeps the text of another tab when only the colour is changed here', async ({ page, context }) => {
    const other = await start(page, context);
    await editNote(page);
    await editNote(other);
    await field(other).fill('Second thought, from the other tab');
    await save(other);
    await expect.poll(async () => (await stored(page))[0]?.note).toBe('Second thought, from the other tab');
    // The form shows what is stored now.
    await expect(field(page)).toHaveValue('Second thought, from the other tab');
    await page.getByRole('radio', { name: 'Green' }).check();
    await save(page);
    await expect(field(page)).toHaveCount(0);
    expect(await stored(page)).toMatchObject([{ note: 'Second thought, from the other tab', color: 'green' }]);
  });

  test('keeps the colour of another tab when only the text is changed here', async ({ page, context }) => {
    const other = await start(page, context);
    await editNote(page);
    await field(page).fill('First thought, and more');
    await editNote(other);
    await other.getByRole('radio', { name: 'Pink' }).check();
    await save(other);
    await expect(page.getByRole('radio', { name: 'Pink' })).toBeChecked();
    await save(page);
    await expect(field(page)).toHaveCount(0);
    expect(await stored(page)).toMatchObject([{ note: 'First thought, and more', color: 'pink' }]);
  });

  test('says when its text was changed in both tabs, and offers the other one', async ({ page, context }) => {
    const other = await start(page, context);
    await editNote(page);
    await field(page).fill('Mine');
    await editNote(other);
    await field(other).fill('Theirs');
    await save(other);
    await expect(page.getByText('This note was changed in another tab.')).toBeVisible();
    await expect(field(page)).toHaveValue('Mine');
    await page.getByRole('button', { name: 'Use the other text' }).click();
    await expect(field(page)).toHaveValue('Theirs');
    await expect(page.getByText('This note was changed in another tab.')).toHaveCount(0);
  });

  test('gives unfinished text back without the colour that was chosen anew since', async ({ page, context }) => {
    const other = await start(page, context);
    await editNote(page);
    await field(page).fill('Mine, unfinished');
    await expect(page.getByText('An unfinished copy is kept')).toBeVisible();
    await page.close();
    await settled(other);
    await marks(other).click();
    await other.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: 'Blue' }).click();
    await expect(marks(other)).toHaveAttribute('data-color', 'blue');
    await editNote(other);
    await expect(field(other)).toHaveValue('Mine, unfinished');
    await expect(other.getByRole('radio', { name: 'Blue' })).toBeChecked();
    await save(other);
    await expect(field(other)).toHaveCount(0);
    expect(await stored(other)).toMatchObject([{ note: 'Mine, unfinished', color: 'blue' }]);
  });
});

test('what is typed here stays kept when another tab discards its text for the same words', async ({ page, context }) => {
  const begin = async (tab: Page) => {
    await settled(tab);
    await selectWithMouse(tab, 'dark one', 'corner of');
    await tab.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Add note' }).click();
    await expect(field(tab)).toBeVisible();
  };
  await openSample(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await showBook(other);
  await begin(other);
  await begin(page);
  await field(page).fill('Typed in the first tab');
  await expect(page.getByText('An unfinished copy is kept')).toBeVisible();
  await field(other).fill('Typed in the second tab');
  await expect(other.getByText('An unfinished copy is kept')).toBeVisible();
  await other.getByRole('button', { name: 'Cancel' }).click();
  await other.getByRole('button', { name: 'Discard' }).click();
  await expect(field(other)).toHaveCount(0);
  const kept = async () => (await records<{ id: string; value: { note: string }[] }>(page, 'preferences')).find(({ id }) => id.endsWith(':note:new'))?.value.map(({ note }) => note);
  await expect.poll(kept).toEqual(['Typed in the first tab']);
  await page.reload();
  await showBook(page);
  await begin(page);
  await expect(field(page)).toHaveValue('Typed in the first tab');
});

test('what is typed for one highlight never goes to another one', async ({ page }) => {
  await openSample(page);
  for (const [first, last, note] of [['dark one', 'corner of', 'On the street'], ['counted', 'counted', 'On the count']] as const) {
    await settled(page);
    await selectWithMouse(page, first, last);
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Add note' }).click();
    await field(page).fill(note);
    await save(page);
    await expect(field(page)).toHaveCount(0);
  }
  await editNote(page, 0);
  await field(page).fill('Typed for the first one');
  await editNote(page, 1);
  await expect(field(page)).toHaveValue(/^On the (street|count)$/);
  await save(page);
  await expect(field(page)).toHaveCount(0);
  expect((await records<Annotation>(page, 'annotations')).map(({ note }) => note).sort()).toEqual(['On the count', 'On the street']);
  // It waits at its own highlight.
  await editNote(page, 0);
  await expect(field(page)).toHaveValue('Typed for the first one');
});

test('title and author keep what is typed here and what is saved in another tab', async ({ page, context }) => {
  await openLibrary(page);
  await setPreparation(page, false);
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  await openDetails(page, 'single-column');
  const title = (tab: Page) => tab.getByRole('textbox', { name: 'Title' });
  const other = await context.newPage();
  await other.goto(page.url());
  await title(page).fill('My own title');
  await other.getByLabel('Author').fill('Mara Ellwood');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Author')).toHaveValue('Mara Ellwood');
  await expect(title(page)).toHaveValue('My own title');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => records<BookDetails>(page, 'details')).toMatchObject([{ title: 'My own title', author: 'Mara Ellwood' }]);

  // The same field in both.
  await title(page).fill('Mine');
  await title(other).fill('Theirs');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('This was changed in another tab.')).toBeVisible();
  await expect(title(page)).toHaveValue('Mine');
  await page.getByRole('button', { name: 'Use the other text' }).click();
  await expect(title(page)).toHaveValue('Theirs');
});

test('how the library is shown and how it is sorted do not undo each other', async ({ page, context }) => {
  await openLibrary(page);
  await setPreparation(page, false);
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  const other = await context.newPage();
  await openLibrary(other);
  await expect(other.getByRole('combobox', { name: 'Sort' })).toBeVisible();
  await page.getByRole('radio', { name: 'List' }).check({ force: true });
  const view = async () => (await records<{ id: string; value: unknown }>(page, 'preferences')).find(({ id }) => id === 'library-view')?.value;
  await expect.poll(view).toMatchObject({ view: 'list' });
  await other.getByRole('combobox', { name: 'Sort' }).selectOption({ index: 1 });
  await expect.poll(async () => (await view() as { order: string }).order).not.toBe('recent');
  expect(await view()).toMatchObject({ view: 'list' });
});

test('a collection keeps the name from another tab when it is not changed here, and says so when it is', async ({ page, context }) => {
  await openLibrary(page);
  await setPreparation(page, false);
  await addBook(page, fixture('single-column.pdf'), 'single-column.pdf');
  const dialog = (tab: Page) => tab.getByRole('dialog');
  const name = (tab: Page) => dialog(tab).getByLabel('Name', { exact: true });
  const save = (tab: Page) => dialog(tab).getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Collections and tags' }).click();
  await dialog(page).getByLabel('New collection').fill('Evenings');
  await dialog(page).getByRole('button', { name: 'Create' }).first().click();
  await dialog(page).getByRole('button', { name: 'Rename Evenings' }).click();
  const other = await context.newPage();
  await openLibrary(other);
  await other.getByRole('button', { name: 'Collections and tags' }).click();
  await dialog(other).getByRole('button', { name: 'Rename Evenings' }).click();
  await name(other).fill('Mornings');
  await save(other);
  await expect(name(page)).toHaveValue('Mornings');
  await save(page);
  await expect(dialog(page).getByRole('heading', { name: 'Mornings' })).toBeVisible();
  expect(await records(page, 'collections')).toMatchObject([{ name: 'Mornings' }]);

  await dialog(page).getByRole('button', { name: 'Rename Mornings' }).click();
  await name(page).fill('Nights');
  await dialog(other).getByRole('button', { name: 'Rename Mornings' }).click();
  await name(other).fill('Noons');
  await save(other);
  await expect(dialog(page)).toContainText('It was renamed to Noons in another tab.');
  await expect(name(page)).toHaveValue('Nights');
});

test('how the original pages lie and how they are turned do not undo each other', async ({ page, context }) => {
  await openSample(page);
  await showOriginal(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Layout')).toBeVisible();
  const shown = async () => (await records<{ id: string; value: { original?: object } }>(page, 'preferences')).find(({ id }) => /^book:[^:]+$/.test(id))?.value.original;
  await page.getByLabel('Layout').selectOption('Two pages');
  await expect.poll(shown).toMatchObject({ layout: 'double' });
  await other.getByRole('button', { name: 'Rotate' }).click();
  await expect.poll(shown).toMatchObject({ turns: 1 });
  expect(await shown()).toMatchObject({ layout: 'double' });
});

test.describe('texts of closed books', () => {
  const box = (page: Page) => page.getByRole('checkbox', { name: 'Prepare books in the background' });
  const nextPage = async (page: Page, name: string) => (await records<StoredBook>(page, 'books')).find((book) => book.name === name)?.text.nextPage;
  const isWorking = (page: Page) => expect(page.getByText('The text is being prepared.')).toBeVisible({ timeout: 20_000 });
  const isPaused = (page: Page) => expect(page.getByText('The text is prepared when the app is less busy.')).toBeVisible({ timeout: 20_000 });

  test('follow the switch and “Prepare now” of every tab, and go on in another when the working one is closed', async ({ page, context }) => {
    // The first tab has the lock for this work.
    await openLibrary(page);
    await setPreparation(page, false);
    for (const name of ['single-column', 'two-column']) await addBook(page, fixture(`${name}.pdf`), `${name}.pdf`);
    const other = await context.newPage();
    await openLibrary(other);
    await expect(box(other)).not.toBeChecked();
    await openDetails(other, 'single-column');
    await other.getByRole('button', { name: 'Prepare now' }).click();
    await expect(other.getByText('Text ready')).toBeVisible({ timeout: 20_000 });
    expect(await nextPage(page, 'two-column.pdf')).toBe(0);

    await page.close();
    await other.getByRole('link', { name: 'Library' }).first().click();
    await openDetails(other, 'two-column');
    await other.getByRole('button', { name: 'Prepare now' }).click();
    await expect(other.getByText('Text ready')).toBeVisible({ timeout: 20_000 });
  });

  test('wait while another tab reads or adds files, and only as long as it does', async ({ page, context }) => {
    test.setTimeout(180_000);
    await openLibrary(page);
    await setPreparation(page, false);
    await addBook(page, fixture('novel.pdf'), 'novel.pdf');
    const [novel] = await records<StoredBook>(page, 'books');
    await chooser(page).setInputFiles(makePdf('long.pdf', Array.from({ length: 900 }, (_, index) => prosePage(index))));
    await expect(announcement(page, 'Added long.pdf.')).toBeAttached({ timeout: 60_000 });
    const read = async () => {
      const tab = await context.newPage();
      await tab.addInitScript(() => {
        const locks = navigator.locks;
        const request = locks.request.bind(locks) as (...all: unknown[]) => Promise<unknown>;
        // Adding files stops before the first copy until the test says so.
        Object.assign(locks, {
          request: async (name: string, ...rest: unknown[]) => {
            if (name.startsWith('reader-waiting:')) await (window as unknown as { held?: Promise<void> }).held;
            return request(name, ...rest);
          },
        });
      });
      await tab.goto(`/app#reader/${novel!.id}`);
      await showBook(tab);
      return tab;
    };
    const touch = (tab: Page) => stage(tab).hover({ position: { x: 40 + Math.floor(Math.random() * 60), y: 200 } });
    const setVisible = (tab: Page, state: 'visible' | 'hidden') => tab.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);

    const other = await read();
    await openDetails(page, 'long');
    await page.getByRole('button', { name: 'Prepare now' }).click();
    await touch(other);
    await isPaused(page);
    const before = await nextPage(page, 'long.pdf');
    for (let turn = 0; turn < 3; turn += 1) {
      const status = await pageStatus(other).textContent();
      await other.getByRole('button', { name: 'Next' }).click();
      await expect(pageStatus(other)).not.toHaveText(status!);
    }
    expect(await nextPage(page, 'long.pdf')).toBe(before);

    // Nobody touches the book any more, although its tab is open.
    await isWorking(page);
    await touch(other);
    await isPaused(page);
    // The tab goes to the background.
    await setVisible(other, 'hidden');
    await isWorking(page);
    await setVisible(other, 'visible');
    await touch(other);
    await isPaused(page);
    // The tab ends without a word.
    await other.close({ runBeforeUnload: false });
    await isWorking(page);

    const adding = await read();
    await adding.evaluate(() => { Object.assign(window, { held: new Promise((resolve) => { Object.assign(window, { letGo: resolve }); }) }); });
    await adding.getByRole('button', { name: 'Back to library' }).first().click();
    await isWorking(page);
    await chooser(adding).setInputFiles(fixture('single-column.pdf'));
    await isPaused(page);
    await adding.evaluate(() => (window as unknown as { letGo(): void }).letGo());
    await expect(announcement(adding, 'Added single-column.pdf.')).toBeAttached();
    await isWorking(page);
  });
});
