import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { bookNamed, closeBook, fixture, openEmptyReader, original, pageStatus, stage, turnTo } from './reader-page';
import { footnotePdf, formulasPdf, longNotePdf, makePdf, poem, poemPdf, prosePage } from './reading-pdfs';

const shownPages = (page: Page) => page.locator('.reflow-page:not([inert])');
const lines = (page: Page) => shownPages(page).locator('.reflow-line');

type Chosen = Parameters<Locator['setInputFiles']>[0];

async function open(page: Page, file: Chosen) {
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(file);
  await expect(pageStatus(page)).toContainText(/Pages? 1\D/, { timeout: 30_000 });
}

async function changeText(page: Page, change: (panel: Locator) => Promise<void>) {
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Text and layout' });
  await change(panel);
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();
}

/** Where words stand on the screen. */
async function boxOf(page: Page, text: string) {
  const box = await stage(page).evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(text);
      if (at < 0 || node.parentElement!.closest('[inert]')) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const [first] = range.getClientRects();
      if (first) return { left: first.left, right: first.right, middle: (first.top + first.bottom) / 2 };
    }
    return null;
  }, text);
  if (!box) throw new Error(`"${text}" is not on the screen`);
  return box;
}

async function select(page: Page, from: string, to: string) {
  const [first, last] = [await boxOf(page, from), await boxOf(page, to)];
  await page.mouse.move(first.left + 1, first.middle);
  await page.mouse.down();
  await page.mouse.move(last.right - 1, last.middle, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('toolbar', { name: 'Selected text' })).toBeVisible();
}

/** What copying the selection would put on the clipboard. A test must not overwrite the real one. */
const copied = (page: Page) => page.evaluate(() => {
  let text = '';
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { setData: (_type: string, value: string) => { text = value; } } });
  document.querySelector('.reflow-page:not([inert]) [data-block-id]')!.dispatchEvent(event);
  return text;
});

test.describe('verse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const [first, second, third] = poem;

  test('keeps its lines and indents, and copies them line by line', async ({ page }) => {
    await open(page, poemPdf());
    const texts = await lines(page).allTextContents();
    expect(texts.slice(0, 4).map((text) => text.trim())).toEqual(first);
    // The printed page ended inside the second stanza, which is nothing the reader has to see.
    const gaps = await lines(page).evaluateAll((all) => all.slice(4, 9).map((line, index) => {
      const before = all[index + 3]!.getBoundingClientRect();
      return Math.round((line.getBoundingClientRect().top - before.bottom) / before.height * 10) / 10;
    }));
    expect(gaps[0]).toBeGreaterThan(0.2);
    expect(gaps.slice(1, 4)).toEqual([0, 0, 0]);
    expect(gaps[4]).toBeGreaterThan(0.2);
    const [plain, setIn] = [await boxOf(page, 'The lamp burns'), await boxOf(page, 'And no one comes')];
    expect(setIn.left - plain.left).toBeGreaterThan(15);

    await select(page, 'The clock has told', 'That fell upon');
    expect(await copied(page)).toBe(`${first[2]}\n${first[3]}\n\n${second[0]}\nThat fell upon`);
    await page.keyboard.press('Escape');

    await select(page, 'I listened', 'come at all.');
    expect(await copied(page)).toBe(`${second[2]}\n${second[3]}`);
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(stage(page).locator('mark')).toHaveText([new RegExp(second[2]!), second[3]!]);
  });

  test('wraps a long line further in, and loses no line at a page end', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, poemPdf());
    await changeText(page, async (panel) => {
      for (let step = 0; step < 4; step += 1) await panel.getByRole('button', { name: 'Larger text' }).click();
    });
    await stage(page).focus();
    await page.keyboard.press('Home');
    await expect(pageStatus(page)).toContainText(/Page 1\D/);
    const wrapped = await lines(page).filter({ hasText: 'The lamp burns low' }).first().evaluate((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      return [...range.getClientRects()].map(({ left }) => Math.round(left));
    });
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.at(-1)!).toBeGreaterThan(wrapped[0]!);

    let text = '';
    for (let turn = 0; turn < 40; turn += 1) {
      text += (await lines(page).allTextContents()).join(' ');
      const overflow = await shownPages(page).evaluate((element) => {
        const area = element.querySelector('.reflow-page-text')!.getBoundingClientRect();
        return [...element.querySelectorAll('.reflow-line')].some((line) => {
          const { right, bottom } = line.getBoundingClientRect();
          return right > area.right + 1 || bottom > area.bottom + 1;
        });
      });
      expect(overflow).toBe(false);
      if (await page.getByRole('button', { name: 'Next' }).getAttribute('aria-disabled')) break;
      const status = await pageStatus(page).textContent();
      await page.keyboard.press('ArrowRight');
      await expect(pageStatus(page)).not.toHaveText(status!);
    }
    const words = (value: string) => value.replace(/\s+/g, '');
    expect(words(text)).toBe(words([...first, ...second, ...third, ...first, ...third].join('')));
  });
});

test.describe('footnotes', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const note = 'The log is lost. A copy of it was found in the church.';

  test('the mark shows its note, with a mouse and with the keyboard', async ({ page }) => {
    await open(page, footnotePdf());
    const mark = page.getByRole('button', { name: 'Show footnote 1' });
    const card = page.getByRole('dialog', { name: 'Footnote 1' });
    await turnTo(page, mark);
    const before = await pageStatus(page).textContent();

    await mark.click();
    await expect(card).toContainText(note);
    await expect(card.locator('p')).toHaveText(note);
    await expect(card).toBeFocused();
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card).toBeHidden();
    await expect(mark).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toHaveText(before!);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(mark).toBeFocused();

    await mark.click();
    await expect(card).toBeVisible();
    await mark.click();
    await expect(card).toBeHidden();
    await expect(pageStatus(page)).toHaveText(before!);
  });

  test('the card opens again at once after it was closed', async ({ page }) => {
    await open(page, footnotePdf());
    const mark = page.getByRole('button', { name: 'Show footnote 1' });
    const card = page.getByRole('dialog', { name: 'Footnote 1' });
    await turnTo(page, mark);
    await mark.click();
    await card.getByRole('button', { name: 'Close' }).evaluate((close: HTMLButtonElement) => {
      close.click();
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(300);
    await expect(card).toBeVisible();
    await expect(card).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(mark).toBeFocused();
  });

  test('the card stays inside a small window', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, footnotePdf());
    const mark = page.getByRole('button', { name: 'Show footnote 1' });
    await turnTo(page, mark);
    await mark.click();
    const card = page.getByRole('dialog', { name: 'Footnote 1' });
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.y + box.height).toBeLessThanOrEqual(640);
  });

  test('the card shows every paragraph of its note, and none of the next', async ({ page }) => {
    await open(page, longNotePdf(3));
    const mark = page.getByRole('button', { name: 'Show footnote 1' });
    await turnTo(page, mark);
    await mark.click();
    const card = page.getByRole('dialog', { name: 'Footnote 1' });
    for (const part of [1, 2, 3]) await expect(card).toContainText(`Here ends part ${part}.`);
    await expect(card).not.toContainText('slept until nine');
  });

  test('a long note scrolls in its card with the keyboard, and can always be closed', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, longNotePdf(9));
    const mark = page.getByRole('button', { name: 'Show footnote 1' });
    await turnTo(page, mark);
    await mark.click();
    const card = page.getByRole('dialog', { name: 'Footnote 1' });
    const close = card.getByRole('button', { name: 'Close' });
    const last = card.getByText('Here ends part 9.');
    await expect(last).toBeAttached();
    await expect(last).not.toBeInViewport();
    await expect(close).toBeInViewport({ ratio: 1 });
    for (let press = 0; press < 12; press += 1) await page.keyboard.press('PageDown');
    await expect(last).toBeInViewport();
    await expect(card).toBeVisible();
    await expect(close).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(card).toBeHidden();
  });

  test('its mark is copied with the sentence', async ({ page }) => {
    await open(page, footnotePdf());
    await turnTo(page, page.getByText('wrote the hour'));
    await select(page, 'wrote the hour', 'went down');
    expect(await copied(page)).toBe('wrote the hour in the log 1 and went down');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('a book of formulas opens with its original pages and says why', async ({ page }) => {
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(formulasPdf());
  await expect(page.getByText('This book has many formulas, and only its original pages show all of them exactly.')).toBeVisible({ timeout: 30_000 });
  await expect(original(page)).toBeVisible();
  await page.getByRole('button', { name: 'Read as a book' }).click();
  await expect(pageStatus(page)).toContainText(/Pages? 1\D/);
  await expect(page.getByText('only its original pages show all of them')).toHaveCount(0);

  // The choice of the reader counts from now on.
  await page.reload();
  await expect(pageStatus(page)).toContainText(/Pages? 1\D/, { timeout: 15_000 });
  await closeBook(page);
  await bookNamed(page, 'formulas.pdf').getByRole('button', { name: 'Open' }).click();
  await expect(pageStatus(page)).toContainText(/Pages? 1\D/, { timeout: 15_000 });
});

test('a sign that is shown as a picture is copied as words', async ({ page }) => {
  await open(page, fixture('marks.pdf'));
  await select(page, 'Add', 'of oil.');
  expect(await copied(page)).toBe('Add 3/4 cup of oil.');
});

test('a prepared book of formulas still opens with its original pages when nobody has chosen', async ({ page }) => {
  await openEmptyReader(page);
  await page.getByLabel('Open a PDF').setInputFiles(formulasPdf());
  await expect(page.getByText('This book has many formulas')).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByText('This book has many formulas')).toBeVisible({ timeout: 15_000 });
  await expect(original(page)).toBeVisible();
});

test('chapters come from the table of contents of the PDF', async ({ page }) => {
  await open(page, makePdf('chapters.pdf', [
    prosePage(0, { heading: 'Morning' }), prosePage(1), prosePage(2, { heading: 'Evening' }), prosePage(3),
  ], [{ title: 'Morning', page: 0 }, { title: 'Evening', page: 2 }]));
  await page.getByRole('button', { name: 'Chapters' }).click();
  const chapters = page.getByRole('region', { name: 'Chapters' });
  await expect(chapters.getByRole('button')).toContainText([/Morning/, /Evening/]);
  await chapters.getByRole('button', { name: /Evening/ }).click();
  await expect(shownPages(page).getByRole('heading', { name: 'Evening' })).toBeVisible();
  await expect(chapters).toBeHidden();
  await expect(stage(page)).toBeFocused();
});

test('a book without chapters has no list of them', async ({ page }) => {
  await open(page, makePdf('plain.pdf', [prosePage(0), prosePage(1)]));
  await expect(page.getByRole('button', { name: 'Chapters' })).toHaveCount(0);
});
