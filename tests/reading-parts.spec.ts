import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  bookNamed, changeRecords, closeBook, closePanel, openEmptyReader, openPanel, openStorage, original, originalStatus, pageStatus, quiet, records, reload,
  savedPages, showBook, showOriginal, stage,
} from './reader-page';
import { formulaPage, formulasPdf, makePdf, prosePage, runningPage } from './reading-pdfs';
import type { PdfPage } from './reading-pdfs';

const shownPages = (page: Page) => page.locator('.reflow-page:not([inert])');
const view = (page: Page) => page.getByRole('group', { name: 'View' });
const strip = (page: Page) => page.locator('.reflow-strip');
type Asset = { id: string; kind: string; bookId: string; key: string };
const builtTexts = async (page: Page) => (await records<Asset>(page, 'assets')).filter(({ kind }) => kind === 'text');

/** The scans are slow to read, which leaves time to read the pages before them. */
const longBook = (pageCount: number, isScan: (index: number) => boolean) => makePdf('long.pdf', (
  Array.from({ length: pageCount }, (_, index): PdfPage => (isScan(index) ? 'scan' : prosePage(index)))
));

/** The first words of the pages on screen. More text can move a page end by a line, but not take these words away. */
const firstLine = (page: Page) => shownPages(page).first().locator('[data-block-id]').first().evaluate((element) => element.textContent.trim().slice(0, 40));
/** The pages of the whole book are counted, and not only those of a part. */
const allLaidOut = /of \d+ · PDF/;
const partLaidOut = /of \d+ so far · PDF/;
const readPages = async (page: Page) => (await savedPages(page)).length;

test.describe('a long book while it is prepared', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('can be read before its last page is, and keeps the place when the rest arrives', async ({ page }) => {
    test.setTimeout(120_000);
    await openEmptyReader(page);
    const pageCount = 60;
    await page.getByLabel('Open a PDF').setInputFiles(longBook(pageCount, (index) => index >= 20 && index < 26));
    await expect(pageStatus(page).or(view(page).getByRole('button', { name: 'Book', disabled: false })).first()).toBeVisible({ timeout: 40_000 });
    await view(page).getByRole('button', { name: 'Book' }).click();
    await expect(pageStatus(page)).toContainText(/Pages? 1\D/);
    const partial = await readPages(page);
    expect(partial).toBeGreaterThanOrEqual(12);
    expect(partial).toBeLessThan(pageCount);

    for (let turn = 0; turn < 3; turn += 1) {
      const status = await pageStatus(page).textContent();
      await page.keyboard.press('ArrowRight');
      await expect(pageStatus(page)).not.toHaveText(status!);
    }
    const [place, status] = [await firstLine(page), await pageStatus(page).textContent()];
    expect(status).not.toContain(`of ${pageCount * 4}`);

    // The finished text waits until it is asked for, because this reader is in the middle of a page.
    await expect.poll(() => readPages(page), { timeout: 90_000 }).toBe(pageCount);
    await expect(strip(page)).toContainText('The text of the whole book is ready.', { timeout: 30_000 });
    expect(await firstLine(page)).toBe(place);
    expect(await pageStatus(page).textContent()).toBe(status);

    await strip(page).getByRole('button', { name: 'Show it' }).click();
    await expect(pageStatus(page)).not.toHaveText(status!);
    await expect(shownPages(page).filter({ hasText: place })).toHaveCount(1);
    await expect(strip(page)).toHaveCount(0);
    await page.keyboard.press('End');
    await expect(pageStatus(page)).toContainText(`PDF page ${pageCount}`);
  });

  test('says which pages are not ready yet, and goes on by itself at the end of the part', async ({ page }) => {
    test.setTimeout(120_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(longBook(60, (index) => index >= 14 && index < 20));
    await expect(view(page).getByRole('button', { name: 'Book', disabled: false })).toBeVisible({ timeout: 40_000 });
    await view(page).getByRole('button', { name: 'Book' }).click();
    await expect(pageStatus(page)).toContainText(/Pages? 1\D/);
    await page.keyboard.press('End');
    await expect(pageStatus(page)).toContainText(/PDF pages? 1\d/);
    const status = await pageStatus(page).textContent();
    const place = await firstLine(page);

    await expect(strip(page)).toContainText(/Pages 1 to \d+ are ready to read as a book\./);
    const ready = Number(/Pages 1 to (\d+) are/.exec((await strip(page).textContent())!)![1]);
    expect(status).toContain('so far');
    const about = await openPanel(page, 'About this text');
    await expect(about).toContainText(`This is only about pages 1 to ${ready} of 60. The other pages are not ready as text yet.`);
    await expect(about).not.toContainText('in the PDF is included');
    await closePanel(about);

    // A page after the part has no text to go to.
    await showOriginal(page);
    await original(page).getByLabel('Page', { exact: true }).fill('40');
    await original(page).getByRole('button', { name: 'Go', exact: true }).click();
    await expect(originalStatus(page)).toHaveText('Original page 40 of 60');
    await expect(page.getByText(/^Page 40 is not ready as text yet\. Pages 1 to \d+ are\.$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Read as a book' })).toHaveCount(0);
    await expect(view(page).getByRole('button', { name: 'Book', disabled: true })).toBeVisible();
    await original(page).getByLabel('Page', { exact: true }).fill(String(ready));
    await original(page).getByRole('button', { name: 'Go', exact: true }).click();
    await page.getByRole('button', { name: 'Read as a book' }).click();
    // Nobody had to ask: this was the last page of the part.
    await expect(pageStatus(page)).not.toHaveText(status!, { timeout: 90_000 });
    await expect(shownPages(page).filter({ hasText: place })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Next' })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

test.describe('the pages of a part', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  /** Waits for a scan, which takes long enough to stop at it. */
  async function stopAtScan(page: Page, pages: readonly PdfPage[]) {
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(makePdf('long.pdf', pages));
    await expect(strip(page)).toContainText('is a scan. Reading its text', { timeout: 30_000 });
    // The text can come by itself before that, and then the button is in the panel about it. When it comes in
    // the milliseconds of the press, the press is lost.
    await expect(async () => {
      if (await pageStatus(page).isVisible()) {
        const about = await openPanel(page, 'About this text');
        await about.getByRole('button', { name: 'Stop' }).click({ timeout: 2000 });
        await closePanel(about);
      } else {
        await strip(page).getByRole('button', { name: 'Stop' }).click({ timeout: 2000 });
      }
      await expect(strip(page)).toContainText('Stopped.', { timeout: 2000 });
    }).toPass({ timeout: 20_000 });
  }

  test('hold everything that is on the pages called ready', async ({ page }) => {
    test.setTimeout(90_000);
    // One paragraph runs from page 10 to the end of page 12, and each of these pages has a footnote.
    await stopAtScan(page, Array.from({ length: 40 }, (_, index) => (index >= 12 ? 'scan' : index >= 9 ? runningPage(index, { note: true }) : prosePage(index))));
    await showBook(page);
    await expect(strip(page)).toContainText(/Pages 1 to \d+ are ready to read as a book\./);
    const ready = Number(/Pages 1 to (\d+) are/.exec((await strip(page).textContent())!)![1]);
    expect(ready).toBe(9);
    await expect(pageStatus(page)).toContainText(partLaidOut);
    let text = '';
    await stage(page).focus();
    await page.keyboard.press('Home');
    for (let turn = 0; turn < 60; turn += 1) {
      text += ` ${(await shownPages(page).allInnerTexts()).join(' ')}`;
      if (await page.getByRole('button', { name: 'Next' }).getAttribute('aria-disabled')) break;
      const status = await pageStatus(page).textContent();
      await page.keyboard.press('ArrowRight');
      await expect(pageStatus(page)).not.toHaveText(status!);
    }
    for (let index = 0; index < ready; index += 1) for (const part of [1, 8]) expect(text).toContain(`Page ${index + 1} part ${part}`);
    expect(text).not.toMatch(/on page 1\d|The log of page/);

    const about = await openPanel(page, 'About this text');
    await expect(about).toContainText('This is only about pages 1 to 9 of 40. The other pages are not ready as text yet.');
    await expect(about).toContainText('All the text found on these pages is included.');
  });

  test('are no empty book when nothing on them is finished', async ({ page }) => {
    test.setTimeout(90_000);
    await stopAtScan(page, Array.from({ length: 20 }, (_, index) => (index >= 2 ? 'scan' : runningPage(index))));
    // Time for a part that must not come.
    await page.waitForTimeout(2000);
    await expect(original(page)).toBeVisible();
    await expect(strip(page)).toContainText('Stopped. The pages read so far are kept.');
    await expect(page.getByText(/ready to read as a book|No text was found/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Read as a book' })).toHaveCount(0);
  });

  test('have a way back from the original of the page after them', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 360, height: 640 });
    // The last paragraph of page 12 ends on page 13, where another one starts that is still open.
    const turning = runningPage(12).map((words, line) => (
      line === 5 ? { ...words, text: `${words.text.slice(0, 40)}.` } : line === 6 ? { ...words, x: 66, text: `The next one ${words.text.slice(0, 70)}` } : words
    ));
    await stopAtScan(page, Array.from({ length: 40 }, (_, index) => (
      index >= 14 ? 'scan' : index === 12 ? turning : index >= 11 ? runningPage(index) : prosePage(index)
    )));
    await showBook(page);
    const showIt = strip(page).getByRole('button', { name: 'Show it' });
    await expect(showIt.or(strip(page).filter({ hasText: 'Pages 1 to 12 are' }))).toBeVisible();
    if (await showIt.isVisible()) await showIt.click();
    await expect(strip(page)).toContainText('Pages 1 to 12 are ready to read as a book.');
    await expect(pageStatus(page)).toContainText(partLaidOut);
    await page.keyboard.press('End');
    await expect(pageStatus(page)).toContainText(/PDF page 13$/);
    const status = await pageStatus(page).textContent();
    await showOriginal(page);
    await expect(originalStatus(page)).toHaveText('Original page 13 of 40');
    await page.getByRole('button', { name: 'Read as a book' }).click();
    await expect(pageStatus(page)).toHaveText(status!);

    await showOriginal(page);
    await original(page).getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Page 14 is not ready as text yet. Pages 1 to 12 are.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Read as a book' })).toHaveCount(0);
  });
});

test.describe('advice for a long book', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const reason = 'This book has many formulas, and only its original pages show all of them exactly.';
  const allRead = (page: Page, count: number) => expect.poll(() => readPages(page), { timeout: 60_000 }).toBe(count);

  test('opens it with the original pages, also when its first pages were shown as text', async ({ page }) => {
    test.setTimeout(90_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(formulasPdf(60));
    await allRead(page, 60);
    await expect(page.getByRole('button', { name: 'Read as a book' })).toBeVisible({ timeout: 30_000 });
    await expect(original(page)).toBeVisible();
    const why = page.getByRole('note').filter({ hasText: reason });
    await expect(why).toContainText('That is why the original pages open first.');
    await reload(page);
    await expect(why).toBeVisible({ timeout: 20_000 });
    await expect(original(page)).toBeVisible();

    await page.getByRole('button', { name: 'Read as a book' }).click();
    await expect(pageStatus(page)).toContainText(/Pages? 1\D/);
    await expect(page.getByText(reason)).toHaveCount(0);
    await reload(page);
    await expect(pageStatus(page)).toContainText(/Pages? 1\D/, { timeout: 20_000 });
    await expect(page.getByText(reason)).toHaveCount(0);
  });

  /** Its formulas come after the first part, which can say nothing about them. */
  const lateFormulas = () => makePdf('late.pdf', Array.from({ length: 80 }, (_, index) => (
    index < 14 ? prosePage(index) : index < 20 ? 'scan' : formulaPage(index)
  )));

  test('tells somebody who already reads, once, and leaves the page alone', async ({ page }) => {
    test.setTimeout(150_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(lateFormulas());
    await showBook(page, 40_000);
    await expect(pageStatus(page)).toContainText(partLaidOut);
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    const place = await firstLine(page);
    await allRead(page, 80);
    const why = page.getByRole('note').filter({ hasText: reason });
    await expect(why).toBeVisible({ timeout: 30_000 });
    await expect(why).not.toContainText('open first');
    expect(await firstLine(page)).toBe(place);

    // Nobody has answered, so it is still there after a reload.
    await reload(page);
    await expect(why).toBeVisible({ timeout: 20_000 });
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await why.getByRole('button', { name: 'Show the original pages' }).click();
    await expect(originalStatus(page)).toHaveText(/^Original page [12] of 80$/);
    await expect(page.getByText(reason)).toHaveCount(0);
    await page.getByRole('button', { name: 'Read as a book' }).click();
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await reload(page);
    await expect(pageStatus(page)).toContainText('Pages 3–4', { timeout: 20_000 });
    await expect(page.getByText(reason)).toHaveCount(0);
    // It can still be looked up.
    await expect(await openPanel(page, 'About this text')).toContainText(reason);
  });

  for (const how of ['closed', 'reloaded'] as const) {
    test(`leaves somebody alone who ${how} the book while it was prepared`, async ({ page }) => {
      test.setTimeout(150_000);
      await openEmptyReader(page);
      await page.getByLabel('Open a PDF').setInputFiles(lateFormulas());
      await showBook(page, 40_000);
      await expect(pageStatus(page)).toContainText(partLaidOut);
      await page.keyboard.press('ArrowRight');
      await expect(pageStatus(page)).toContainText('Pages 3–4');
      const place = await firstLine(page);
      expect(await readPages(page)).toBeLessThan(80);
      if (how === 'reloaded') await reload(page);
      else {
        await closeBook(page);
        await bookNamed(page, 'late.pdf').getByRole('button', { name: 'Open' }).click();
      }
      const why = page.getByRole('note').filter({ hasText: reason });
      await expect(why).toBeVisible({ timeout: 90_000 });
      await expect(why).not.toContainText('open first');
      await expect(original(page)).toHaveCount(0);
      expect(await firstLine(page)).toBe(place);
    });
  }

  test('stays answered when another tab turns a page', async ({ page, context }) => {
    test.setTimeout(90_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(formulasPdf());
    await page.getByRole('button', { name: 'Read as a book' }).click({ timeout: 30_000 });
    await expect(pageStatus(page)).toContainText(allLaidOut);
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await changeRecords(page, 'positions', { adviceSeen: undefined });
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.getByRole('note').filter({ hasText: reason })).toBeVisible({ timeout: 30_000 });
    await changeRecords(page, 'positions', { adviceSeen: true });
    await other.keyboard.press('ArrowRight');
    await expect(pageStatus(other)).toContainText('Pages 5–6');
    await expect.poll(async () => (await records<{ adviceSeen?: true }>(page, 'positions')).map((own) => own.adviceSeen)).toEqual([true]);
    await reload(other);
    await expect(pageStatus(other)).toContainText('Pages 5–6', { timeout: 20_000 });
    await expect(other.getByText(reason)).toHaveCount(0);
  });

  test('is taken back when the whole book does not bear it out', async ({ page }) => {
    test.setTimeout(150_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(makePdf('early.pdf', Array.from({ length: 120 }, (_, index) => (
      index < 14 ? formulaPage(index) : index < 20 ? 'scan' : prosePage(index)
    ))));
    const why = page.getByRole('note').filter({ hasText: reason });
    // The first pages show it, so nothing of the text comes up by itself.
    await expect(why).toBeVisible({ timeout: 40_000 });
    await expect(original(page)).toBeVisible();
    expect(await readPages(page)).toBeLessThan(120);
    await allRead(page, 120);
    await expect(strip(page).filter({ hasText: 'The text is ready.' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(reason)).toHaveCount(0);
    await reload(page);
    await expect(pageStatus(page)).toContainText(/Pages? 1\D/, { timeout: 20_000 });
    await expect(page.getByText(reason)).toHaveCount(0);
  });

  test('can be declined, and the keys go on turning pages', async ({ page }) => {
    test.setTimeout(90_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(formulasPdf());
    await page.getByRole('button', { name: 'Read as a book' }).click({ timeout: 30_000 });
    await expect(pageStatus(page)).toContainText(allLaidOut);
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await closeBook(page);
    // As if the book had been read before there was any advice.
    await changeRecords(page, 'positions', { adviceSeen: undefined });
    await bookNamed(page, 'formulas.pdf').getByRole('button', { name: 'Open' }).click();
    const why = page.getByRole('note').filter({ hasText: reason });
    await why.getByRole('button', { name: 'Keep reading here' }).click({ timeout: 20_000 });
    await expect(why).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 5–6');
    await reload(page);
    await expect(pageStatus(page)).toContainText('Pages 5–6', { timeout: 20_000 });
    await expect(page.getByText(reason)).toHaveCount(0);
  });
});

test('a long book prepared by an older version keeps its place while its pages are read again', async ({ page }) => {
  test.setTimeout(90_000);
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(longBook(60, () => false));
  await expect.poll(() => readPages(page), { timeout: 40_000 }).toBe(60);
  await expect(pageStatus(page)).toBeVisible();
  const showIt = strip(page).getByRole('button', { name: 'Show it' });
  await expect(strip(page).filter({ hasText: 'Arranging' })).toHaveCount(0);
  if (await showIt.isVisible()) await showIt.click();
  await expect(pageStatus(page)).toContainText(allLaidOut);
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  const place = await firstLine(page);

  await closeBook(page);
  await changeRecords(page, 'pages', { extraction: 1, ocr: 1 });
  await changeRecords(page, 'books', { text: { extraction: 1, ocr: 1, nextPage: 60, savedPages: 60, failedPages: [] } });
  await page.reload();
  await expect(bookNamed(page, 'long.pdf')).toContainText('Its text is improved when you open it.');
  await bookNamed(page, 'long.pdf').getByRole('button', { name: 'Open' }).click();
  await expect(pageStatus(page)).toContainText('Pages 3–4', { timeout: 30_000 });
  expect(await firstLine(page)).toBe(place);
  await expect.poll(async () => (await savedPages(page)).filter(({ extraction }) => extraction === 2).length, { timeout: 30_000 }).toBe(60);
  await expect(strip(page)).toContainText('A better version of the text is ready.', { timeout: 20_000 });
  expect(await firstLine(page)).toBe(place);
  await showIt.click();
  await expect(strip(page)).toHaveCount(0);
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  expect(await firstLine(page)).toBe(place);
});

test('a long book opens again from its built text, which is deleted with it', async ({ page }) => {
  test.setTimeout(90_000);
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(longBook(60, () => false));
  await expect(pageStatus(page)).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await builtTexts(page)).length, { timeout: 30_000 }).toBe(1);
  const [saved] = await builtTexts(page);
  if (await strip(page).getByRole('button', { name: 'Show it' }).isVisible()) await strip(page).getByRole('button', { name: 'Show it' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  const place = await firstLine(page);

  // The pages are not needed for a text that is built.
  await page.reload();
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  expect(await firstLine(page)).toBe(place);
  expect((await builtTexts(page))[0]!.key).toBe(saved!.key);

  // Pages of an older extraction are read again, and the text built from them does not count any more.
  await page.goto(quiet);
  await changeRecords(page, 'pages', { extraction: 1, ocr: 1 });
  await changeRecords(page, 'books', { text: { extraction: 1, ocr: 1, nextPage: 60, savedPages: 60, failedPages: [] } });
  await openStorage(page);
  await bookNamed(page, 'long.pdf').getByRole('button', { name: 'Open' }).click();
  await expect(pageStatus(page)).toContainText('Pages 3–4', { timeout: 30_000 });
  expect(await firstLine(page)).toBe(place);
  await expect.poll(async () => (await savedPages(page)).filter(({ extraction }) => extraction === 2).length, { timeout: 30_000 }).toBe(60);

  await expect.poll(async () => (await builtTexts(page)).length).toBe(1);
  // Without its pages only the built text can show the book.
  await changeRecords(page, 'pages', { page: null });
  await page.reload();
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  expect(await firstLine(page)).toBe(place);

  await page.goto(quiet);
  await openStorage(page);
  await bookNamed(page, 'long.pdf').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete book' }).click();
  await expect.poll(async () => (await records(page, 'books')).length).toBe(0);
  expect(await builtTexts(page)).toEqual([]);
});

test('a kept copy of the text that is damaged is built again', async ({ page }) => {
  test.setTimeout(90_000);
  type Copy = Asset & { bytes: ArrayBuffer };
  const size = async () => (await page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const request = open.result.transaction('assets').objectStore('assets').getAll();
    await new Promise((resolve) => { request.onsuccess = resolve; });
    open.result.close();
    return (request.result as { bytes: ArrayBuffer }[]).map(({ bytes }) => bytes.byteLength);
  }))[0];
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(longBook(45, () => false));
  await expect(pageStatus(page)).toBeVisible({ timeout: 40_000 });
  await expect.poll(size, { timeout: 30_000 }).toBeGreaterThan(1000);
  const whole = await size();
  // Half of it, and something that is whole but no text.
  for (const damage of ['cut', 'empty'] as const) {
    await page.goto(quiet);
    await page.evaluate(async (damage) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction('assets', 'readwrite');
      const store = transaction.objectStore('assets');
      const request = store.getAll();
      request.onsuccess = () => {
        const [copy] = request.result as Copy[];
        store.put({ ...copy, bytes: damage === 'cut' ? copy!.bytes.slice(0, 1000) : new TextEncoder().encode('{}').buffer });
      };
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    }, damage);
    await page.goto('/app#reader');
    await bookNamed(page, 'long.pdf').getByRole('button', { name: 'Open' }).click();
    await showBook(page);
    await expect(shownPages(page).first()).toContainText('Page 1 part 1');
    await expect.poll(size, { timeout: 30_000 }).toBe(whole);
  }
});

test.describe('another tab has read the pages again', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  /** Changes the stored book as if an earlier visit had left it so. */
  const changeStored = (page: Page, change: { failedPage: number } | { extraction: number }) => page.evaluate(async (change) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(['books', 'pages'], 'readwrite');
    for (const store of ['books', 'pages']) {
      transaction.objectStore(store).openCursor().onsuccess = ({ target }) => {
        const cursor = (target as IDBRequest<IDBCursorWithValue | null>).result;
        if (!cursor) return;
        const { value } = cursor;
        if ('extraction' in change) cursor.update(store === 'books' ? { ...value, text: { ...value.text, ...change } } : { ...value, ...change });
        else if (store === 'books') cursor.update({ ...value, text: { ...value.text, failedPages: [change.failedPage] } });
        else if (value.pageIndex === change.failedPage) cursor.update({ ...value, failed: true, page: { ...value.page, runs: [] } });
        cursor.continue();
      };
    }
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
  }, change);

  test('“Read it again” offers the text with the page that the other tab has read', async ({ page, context }) => {
    test.setTimeout(90_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(makePdf('three.pdf', [prosePage(0), prosePage(1), prosePage(2)]));
    await expect(pageStatus(page)).toBeVisible({ timeout: 30_000 });
    await changeStored(page, { failedPage: 1 });
    await page.reload();
    const other = await context.newPage();
    await other.goto(page.url());
    for (const tab of [page, other]) await expect(strip(tab)).toContainText('1 page could not be read.', { timeout: 20_000 });

    await page.bringToFront();
    await strip(page).getByRole('button', { name: 'Read it again' }).click();
    await expect(strip(page)).toContainText('A better version of the text is ready.', { timeout: 20_000 });
    await other.bringToFront();
    await strip(other).getByRole('button', { name: 'Read it again' }).click();
    await strip(other).getByRole('button', { name: 'Show it' }).click({ timeout: 20_000 });
    await other.keyboard.press('ArrowRight');
    await expect(shownPages(other).filter({ hasText: 'Page 2 part' }).first()).toBeVisible();
  });

  test('“Continue” offers the text that the other tab has finished', async ({ page, context }) => {
    test.setTimeout(120_000);
    await openEmptyReader(page);
    await page.getByLabel('Open a PDF').setInputFiles(makePdf('older.pdf', Array.from({ length: 90 }, (_, index) => prosePage(index))));
    await expect.poll(async () => (await savedPages(page)).length, { timeout: 60_000 }).toBe(90);
    await expect(pageStatus(page)).toBeVisible();
    await changeStored(page, { extraction: 0 });
    await page.reload();
    await expect(pageStatus(page)).toBeVisible({ timeout: 20_000 });
    const about = await openPanel(page, 'About this text');
    await about.getByRole('button', { name: 'Stop' }).click();
    const isRead = async () => (await savedPages(page)).filter(({ extraction }) => extraction > 0).length;
    expect(await isRead()).toBeLessThan(90);

    const other = await context.newPage();
    await other.goto(page.url());
    await expect.poll(isRead, { timeout: 60_000 }).toBe(90);
    await page.bringToFront();
    await about.getByRole('button', { name: 'Continue' }).click();
    await expect(about.getByRole('button', { name: 'Show it' })).toBeVisible({ timeout: 20_000 });
  });
});
