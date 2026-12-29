import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Annotation } from '../apps/web/src/storage/reading';
import {
  changeText, choose, closePanel, fixture, marks, message, openLibrary, openPanel, openPdf, openSample, original, originalStatus, pageStatus, records, selectWithMouse,
  settled, showBook, showOriginal, showWholeBook, shownPages, stage,
} from './reader-page';
import { makePdf, prosePage } from './reading-pdfs';

test.describe.configure({ timeout: 60_000 });

const reader = (page: Page) => page.locator('.reflow-reader');
const place = (page: Page) => page.getByRole('slider', { name: 'Place in the book' });
const tools = (page: Page) => page.getByRole('navigation', { name: 'Reading tools' });
const turning = (page: Page) => page.locator('.reflow-book[data-turning]');
const width = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test.describe('on a wide window', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the book has the whole window, and the way back leads to the library', async ({ page }) => {
    await openSample(page);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    const box = (await reader(page).boundingBox())!;
    expect(box).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
    expect(await page.title()).not.toContain('novel');
    await page.getByRole('button', { name: 'Back to library' }).click();
    await expect(page).toHaveURL(/#library$/);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(reader(page)).toHaveCount(0);
    // The way back in the browser opens the book again.
    await page.goBack();
    await expect(pageStatus(page)).toContainText('Pages 1–2');
  });

  test('the bar at the bottom says where a jump would lead, by mouse and by keyboard', async ({ page }) => {
    await openSample(page);
    await place(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await expect(place(page)).toHaveAttribute('aria-valuetext', /^Chapter .*, Pages 3–4 of \d+$/);
    await page.keyboard.press('End');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await expect(place(page)).toBeFocused();

    const box = (await place(page).boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 8, y);
    await page.mouse.down();
    const last = await pageStatus(page).textContent();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
    const bubble = page.locator('.reader-bubble');
    await expect(bubble).toContainText(/Chapter .*Pages \d+–\d+ of \d+/s);
    // Nothing moves before the bar is let go.
    await expect(pageStatus(page)).toHaveText(last!);
    const wanted = (/Pages \d+–\d+/.exec((await bubble.textContent())!))![0];
    await page.mouse.up();
    await expect(pageStatus(page)).toContainText(wanted);
    await expect(bubble).toHaveCount(0);

    // A jump can be taken back.
    await page.getByRole('button', { name: /^Back to page/ }).click();
    await expect(pageStatus(page)).toContainText('Pages 1–2');
    await expect(stage(page)).toBeFocused();
  });

  test('one panel stands beside the book, and Escape gives the focus back', async ({ page }) => {
    await openSample(page);
    for (const name of ['Contents', 'Search', 'Notes', 'Appearance', 'Scene', 'About this text'] as const) {
      const panel = await openPanel(page, name);
      await expect(page.locator('.reader-panel')).toHaveCount(1);
      const [side, book] = [(await panel.boundingBox())!, (await stage(page).boundingBox())!];
      expect(book.x + book.width).toBeLessThanOrEqual(side.x + 0.5);
      expect(await panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(tools(page).getByRole('button', { name })).toBeFocused();
    }
    await settled(page);
    await expect(pageStatus(page)).toContainText('Pages 1–2');
  });

  test('the contents show where the reader is and lead to every chapter', async ({ page }) => {
    await openSample(page);
    const panel = await openPanel(page, 'Contents');
    const entries = panel.getByRole('listitem').getByRole('button');
    expect(await entries.count()).toBeGreaterThan(2);
    const chapter = panel.getByRole('button', { name: /Chapter Three/ });
    await chapter.click();
    await expect(shownPages(page).getByRole('heading', { name: /Chapter Three/ })).toBeVisible();
    await expect(chapter).toHaveAttribute('aria-current', 'location');
    await expect(panel.locator('[aria-current]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Back to page 1$/ })).toBeVisible();

    // The original pages have the same contents.
    await closePanel(panel);
    await showOriginal(page);
    await openPanel(page, 'Contents');
    await panel.getByRole('button', { name: /Chapter One/ }).click();
    await expect(originalStatus(page)).toHaveText(/^Original page 2 of/);
  });

  test('a found word is shown at its place, with a way back', async ({ page }) => {
    await openSample(page);
    await page.keyboard.press('Control+f');
    const panel = page.getByRole('region', { name: 'Search', exact: true });
    await expect(panel.getByRole('searchbox')).toBeFocused();
    await page.keyboard.type('harbour');
    const found = panel.getByRole('listitem').getByRole('button').last();
    await expect(found).toBeVisible();
    await found.click();
    await expect.poll(() => page.evaluate(() => {
      const [range] = CSS.highlights.get('reader-found') ?? [];
      return range?.toString().toLowerCase();
    })).toBe('harbour');
    await page.getByRole('button', { name: /^Back to page 1$/ }).click();
    await expect(pageStatus(page)).toContainText('Pages 1–2');
  });

  test('a highlight that was chosen is shown at its place, with a way back', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page).first()).toBeVisible();
    for (const pages of ['3–4', '5–6']) {
      await page.keyboard.press('ArrowRight');
      await expect(pageStatus(page)).toContainText(`Pages ${pages}`);
    }
    await expect(marks(page)).toHaveCount(0);
    const panel = await openPanel(page, 'Notes');
    await panel.getByRole('button', { name: /^Go to this place/ }).click();
    await expect.poll(() => page.evaluate(() => {
      const [range] = CSS.highlights.get('reader-found') ?? [];
      return range?.toString();
    })).toContain('dark one');
    await expect(marks(page).first()).toBeVisible();
    await closePanel(panel);
    await page.getByRole('button', { name: 'Back to page 5' }).click();
    await expect(pageStatus(page)).toContainText('Pages 5–6');
  });

  test('bars that hide come back with the mouse and the keyboard, and never leave while they are used', async ({ page }) => {
    await openSample(page);
    await changeText(page, (panel) => choose(panel, 'Hide while reading'));
    const words = await shownPages(page).first().innerText();
    await stage(page).focus();
    await page.mouse.move(700, 400);
    await expect(reader(page)).toHaveAttribute('data-bare', 'true', { timeout: 8000 });
    for (const bar of ['.reader-bar', '.reflow-footer']) await expect(page.locator(bar)).toHaveCSS('opacity', '0');
    await page.mouse.move(720, 430, { steps: 4 });
    await expect(reader(page)).not.toHaveAttribute('data-bare');

    await expect(reader(page)).toHaveAttribute('data-bare', 'true', { timeout: 8000 });
    await page.keyboard.press('Shift+Tab');
    await expect(reader(page)).not.toHaveAttribute('data-bare');
    await page.waitForTimeout(4500);
    await expect(reader(page)).not.toHaveAttribute('data-bare');

    await stage(page).focus();
    const panel = await openPanel(page, 'Contents');
    await page.waitForTimeout(4500);
    await expect(panel).toBeVisible();
    await expect(reader(page)).not.toHaveAttribute('data-bare');
    await closePanel(panel);
    // Bars that come and go lie over the margins and never lay the book out again.
    expect(await shownPages(page).first().innerText()).toBe(words);
  });

  test('full screen is left with its button, and without support the controls hide instead', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Full screen' }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await page.mouse.move(600, 300, { steps: 3 });
    await page.getByRole('button', { name: 'Leave full screen' }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);

    await page.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('Not here')); });
    await page.getByRole('button', { name: 'Full screen' }).click();
    await expect(message(page)).toContainText('This browser has no full screen here');
    await expect(reader(page)).toHaveAttribute('data-controls', 'auto');
    await stage(page).focus();
    await page.keyboard.press('Escape');
    await expect(reader(page)).toHaveAttribute('data-controls', 'always');
  });

  test('a selection becomes a highlight in a colour, gets a note, and is changed at its place', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await expect(menu.getByRole('button')).toHaveText(['Highlight', '', '', '', 'Add note', 'Copy', 'Correct text']);
    await menu.getByRole('button', { name: 'Green' }).click();
    await expect(marks(page)).toHaveAttribute('data-color', 'green');

    await marks(page).click();
    const own = page.getByRole('toolbar', { name: 'Highlight' });
    await expect(own.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');
    await own.getByRole('button', { name: 'Blue' }).click();
    await expect(marks(page)).toHaveAttribute('data-color', 'blue');

    await marks(page).click();
    await own.getByRole('button', { name: 'Add note' }).click();
    const form = page.getByRole('region', { name: 'Add note' });
    await expect(form.getByRole('textbox')).toBeFocused();
    await page.keyboard.type('Remember this street.');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form).toHaveCount(0);
    await settled(page);
    expect(await records<Annotation>(page, 'annotations')).toMatchObject([{ color: 'blue', note: 'Remember this street.' }]);

    await page.reload();
    await expect(marks(page)).toHaveAttribute('data-color', 'blue');
    await marks(page).click();
    await own.getByRole('button', { name: 'Edit note' }).press('Enter');
    await expect(page.getByRole('region', { name: 'Edit note' }).getByRole('textbox')).toHaveValue('Remember this street.');
    await page.keyboard.press('Escape');
    await settled(page);
    await marks(page).click();
    await own.getByRole('button', { name: 'Remove highlight' }).click();
    await expect(marks(page)).toHaveCount(0);
    expect(await records(page, 'annotations')).toEqual([]);
  });

  test('a word can be looked up, and a passage corrected and put back', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'lamps', 'lamps');
    await page.getByRole('button', { name: 'Define' }).click();
    const card = page.getByRole('region', { name: 'lamps', exact: true });
    await expect(card).toContainText('dictionary');
    await expect(card.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(stage(page)).toBeFocused();
    await settled(page);

    await selectWithMouse(page, 'counted', 'counted');
    await page.getByRole('button', { name: 'Correct text' }).click();
    const form = page.getByRole('region', { name: 'Correct text' });
    // One title, that of the panel.
    await expect(form.getByRole('heading')).toHaveText(['Correct text', 'Preview']);
    const wording = form.getByRole('textbox');
    await wording.fill((await wording.inputValue()).replace('counted lamps', 'numbered lanterns'));
    await form.getByRole('button', { name: 'Save correction' }).click();
    await expect(form).toHaveCount(0);
    await expect(shownPages(page).filter({ hasText: 'numbered lanterns' })).toHaveCount(1);
    await page.reload();
    await expect(shownPages(page).filter({ hasText: 'numbered lanterns' })).toHaveCount(1);
  });

  test('a bookmark marks its page with a ribbon and is found again in the notes', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await expect(turning(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Bookmark this place' }).click();
    await expect(message(page)).toHaveText('Bookmark added.');
    await expect(shownPages(page).locator('.reflow-ribbon')).toBeVisible();
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(page.getByRole('button', { name: 'Bookmark this place' })).toBeVisible();

    await page.reload();
    const panel = await openPanel(page, 'Notes');
    // The record ends after a number of letters, what is shown at a whole word.
    const { exact, suffix } = (await records<Annotation>(page, 'annotations'))[0]!.locator.quote;
    const shown = (await panel.locator('blockquote').textContent())!;
    expect(shown).toMatch(/\p{L}…$/u);
    expect(exact.startsWith(shown.slice(0, -1))).toBe(true);
    expect((exact + suffix).charAt(shown.length - 1)).not.toMatch(/\p{L}/u);
    await panel.getByRole('button', { name: /^Go to this place: Bookmark/ }).click();
    await closePanel(panel);
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await page.getByRole('button', { name: 'Remove bookmark' }).click();
    await expect(shownPages(page).locator('.reflow-ribbon')).toHaveCount(0);
    expect(await records(page, 'annotations')).toEqual([]);
  });

  test('a bookmark that was set on an original page is seen in the book as well', async ({ page }) => {
    await openSample(page);
    await showOriginal(page);
    await page.getByRole('button', { name: 'Bookmark this place' }).click();
    await expect(message(page)).toHaveText('Bookmark added.');
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Book', exact: true }).click();
    await expect(shownPages(page).locator('.reflow-ribbon')).toBeVisible();
    await page.getByRole('button', { name: 'Remove bookmark' }).click();
    await expect(shownPages(page).locator('.reflow-ribbon')).toHaveCount(0);
    expect(await records(page, 'annotations')).toEqual([]);
  });

  test('a highlight that is removed with its note comes back whole, by mouse and by keyboard', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Add note' }).click();
    const form = page.getByRole('region', { name: 'Add note' });
    await form.getByRole('textbox').fill('Remember this street.');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form).toHaveCount(0);
    const before = await records<Annotation>(page, 'annotations');
    expect(before).toHaveLength(1);
    const remove = page.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: 'Remove highlight' });
    const undo = page.getByRole('button', { name: 'Undo' });

    await settled(page);
    await marks(page).click();
    await remove.click();
    await expect(message(page)).toHaveText('Highlight and its note removed.');
    await expect(marks(page)).toHaveCount(0);
    expect(await records(page, 'annotations')).toEqual([]);
    await undo.click();
    await expect(marks(page)).toHaveCount(1);
    expect(await records(page, 'annotations')).toEqual(before);
    await expect(undo).toHaveCount(0);

    await marks(page).click();
    await remove.press('Enter');
    await expect(undo).toBeFocused();
    await undo.press('Enter');
    await expect(marks(page)).toHaveCount(1);
    await expect(stage(page)).toBeFocused();
    expect(await records(page, 'annotations')).toEqual(before);
  });

  test('the bookmark button gives notes back, and every bookmark that it took away', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Bookmark this place' }).click();
    const button = page.getByRole('button', { name: 'Remove bookmark' });
    await button.click();
    // The same button sets it again.
    await expect(message(page)).toHaveText('Bookmark removed.');
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Bookmark this place' }).click();
    const panel = await openPanel(page, 'Notes');
    await panel.getByRole('button', { name: /^Add note/ }).click();
    await panel.getByRole('textbox', { name: 'Your note', exact: true }).fill('Start here again.');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(panel.getByText('Start here again.')).toBeVisible();
    await closePanel(panel);
    const [noted] = await records<Annotation>(page, 'annotations');
    await button.click();
    await expect(message(page)).toHaveText('Bookmark and its note removed.');
    expect(await records(page, 'annotations')).toEqual([]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(button).toBeVisible();
    expect(await records(page, 'annotations')).toEqual([noted]);

    await page.evaluate(async (copy) => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction('annotations', 'readwrite');
      transaction.objectStore('annotations').put(copy);
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    }, { ...noted!, id: 'second' });
    await page.reload();
    await button.click();
    await expect(message(page)).toHaveText('2 bookmarks and their notes removed.');
    expect(await records(page, 'annotations')).toEqual([]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(button).toBeVisible();
    await expect.poll(async () => (await records(page, 'annotations')).length).toBe(2);
  });

  test('a note on words that are highlighted already belongs to that highlight', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await menu.getByRole('button', { name: 'Green' }).click();
    await expect(marks(page)).toHaveAttribute('data-color', 'green');
    await selectWithMouse(page, 'dark one', 'corner of');
    await menu.getByRole('button', { name: 'Add note' }).click();
    const form = page.getByRole('region', { name: 'Add note' });
    await expect(form.getByRole('radio', { name: 'Green' })).toBeChecked();
    await form.getByRole('textbox').fill('Remember this street.');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form).toHaveCount(0);
    expect(await records<Annotation>(page, 'annotations')).toMatchObject([{ color: 'green', note: 'Remember this street.' }]);
  });

  test('a scene leaves room around the book, keeps the place and goes when it is switched off', async ({ page }) => {
    await openSample(page);
    for (let turn = 0; turn < 2; turn += 1) await page.getByRole('button', { name: 'Next' }).click();
    await expect(turning(page)).toHaveCount(0);
    const book = page.locator('.reflow-book');
    const before = (await book.boundingBox())!;
    const words = (await shownPages(page).first().locator('[data-block-id]').first().innerText()).slice(0, 20);
    let panel = await openPanel(page, 'Scene');
    await panel.getByRole('radio', { name: /Rainy evening/ }).check({ force: true });
    await expect(stage(page)).toHaveAttribute('data-scene', 'true');
    await closePanel(panel);
    const after = (await book.boundingBox())!;
    const area = (await stage(page).boundingBox())!;
    expect(after.height).toBeLessThan(before.height);
    expect(after.y - area.y).toBeGreaterThan(30);
    expect(after.x - area.x).toBeGreaterThan(100);
    await expect(shownPages(page).filter({ hasText: words }).first()).toBeVisible();

    await page.reload();
    await expect(stage(page)).toHaveAttribute('data-scene', 'true');
    panel = await openPanel(page, 'Scene');
    await panel.getByRole('radio', { name: 'None', exact: true }).first().check({ force: true });
    await expect(stage(page)).not.toHaveAttribute('data-scene');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a panel rises from the bottom above the tools, and a tap on the book closes it', async ({ page }) => {
    await openSample(page);
    const panel = await openPanel(page, 'Appearance');
    const [sheet, bar] = [(await panel.boundingBox())!, (await tools(page).boundingBox())!];
    expect(sheet.width).toBe(390);
    expect(sheet.y).toBeGreaterThan(60);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(bar.y + 1);
    await tools(page).getByRole('button', { name: 'Contents' }).tap();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.reader-panel')).toHaveCount(1);
    await page.touchscreen.tap(195, 80);
    await expect(page.locator('.reader-panel')).toHaveCount(0);

    // A chapter that was chosen is not left under the panel.
    await openPanel(page, 'Contents');
    await page.getByRole('region', { name: 'Contents' }).getByRole('button', { name: /Chapter Two/ }).tap();
    await expect(page.locator('.reader-panel')).toHaveCount(0);
    await expect(shownPages(page).getByRole('heading', { name: /Chapter Two/ })).toBeVisible();
  });

  test('a tap in the middle hides and shows the bars', async ({ page }) => {
    await openSample(page);
    await changeText(page, (panel) => choose(panel, 'Hide while reading'));
    await expect(reader(page)).toHaveAttribute('data-bare', 'true', { timeout: 8000 });
    for (const bar of ['.reader-top', '.reflow-footer', '.reader-tools']) await expect(page.locator(bar)).toHaveCSS('opacity', '0');
    await page.touchscreen.tap(195, 420);
    await expect(reader(page)).not.toHaveAttribute('data-bare');
    await page.touchscreen.tap(195, 420);
    await expect(reader(page)).toHaveAttribute('data-bare', 'true');
    await expect(pageStatus(page)).toContainText('Page 1 of');
  });

  test('turning the phone, larger text and the other view keep the place', async ({ page }) => {
    await openSample(page);
    for (const step of [2, 3, 4, 5]) {
      await page.getByRole('button', { name: 'Next' }).tap();
      await expect(pageStatus(page)).toContainText(`Page ${step} of`);
      await expect(turning(page)).toHaveCount(0);
    }
    const status = await pageStatus(page).textContent();
    const words = await shownPages(page).locator('[data-block-id]').first().evaluate((element) => element.textContent.trim().slice(0, 24));
    const here = shownPages(page).filter({ hasText: words }).first();
    await page.setViewportSize({ width: 844, height: 390 });
    await settled(page);
    await expect(here).toBeVisible();
    await changeText(page, (panel) => panel.getByRole('button', { name: 'Larger text' }).click());
    await expect(here).toBeVisible();
    await changeText(page, (panel) => panel.getByRole('button', { name: 'Smaller text' }).click());
    await page.setViewportSize({ width: 390, height: 844 });
    await settled(page);
    await showOriginal(page);
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Book' }).tap();
    await expect(pageStatus(page)).toHaveText(status!);
    expect(await shownPages(page).locator('[data-block-id]').first().evaluate((element) => element.textContent.trim().slice(0, 24))).toBe(words);
  });

  for (const [name, viewport] of Object.entries({
    'a small phone': { width: 360, height: 740 }, 'a phone': { width: 390, height: 844 }, 'a phone on its side': { width: 740, height: 360 },
  })) {
    test(`everything fits ${name} and can be touched`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openSample(page);
      const check = async () => {
        expect(await width(page)).toBeLessThanOrEqual(viewport.width);
        const bad = await page.locator('.reflow-reader button:visible').evaluateAll((buttons, right) => buttons.flatMap((button) => {
          const box = button.getBoundingClientRect();
          const isWrong = Math.min(box.width, box.height) < 43.5 || box.left < -0.5 || (box.right > right + 0.5);
          return isWrong ? [`${button.getAttribute('aria-label') ?? button.textContent}: ${Math.round(box.width)} by ${Math.round(box.height)} at ${Math.round(box.left)}`] : [];
        }), viewport.width);
        expect(bad).toEqual([]);
      };
      // On its side the bars leave after a while. Then they have no size to check.
      if (await page.locator('.reflow-reader[data-bare]').count() > 0) await stage(page).click();
      await check();
      for (const tool of ['Contents', 'Appearance'] as const) {
        await openPanel(page, tool);
        await check();
        await page.keyboard.press('Escape');
        await expect(page.locator('.reader-panel')).toHaveCount(0);
      }
    });
  }
});

test('the bar and the panels work in the original view as well', async ({ page }) => {
  await openSample(page);
  await selectWithMouse(page, 'dark one', 'corner of');
  await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
  await expect(marks(page).first()).toBeVisible();
  await showOriginal(page);
  await expect(tools(page).getByRole('button', { name: 'Appearance' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bookmark this place' }).click();
  await expect(message(page)).toHaveText('Bookmark added.');
  const panel = await openPanel(page, 'Notes');
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(original(page)).toBeVisible();
  await panel.getByRole('listitem').filter({ hasText: 'dark one' }).getByRole('button', { name: /^Go to/ }).click();
  await expect(originalStatus(page)).toHaveText(/^Original page 2 of/);
  await expect(original(page).locator('.original-highlight').first()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(tools(page).getByRole('button', { name: 'Notes (2)' })).toBeFocused();

  // Picture and light belong to the book view. The panel says so, instead of doing nothing.
  const hint = page.getByText('The original pages are shown without picture and light.');
  const scenes = await openPanel(page, 'Scene');
  await expect(hint).toBeVisible();
  await scenes.getByRole('radio', { name: /Rainy evening/ }).check({ force: true });
  await expect(scenes.getByRole('radio', { name: /Rainy evening/ })).toBeChecked();
  await expect(page.locator('.scene-backdrop')).toBeHidden();
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page.locator('.scene-backdrop')).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test('a book that is better in the original opens there, says why, and can be read as a book all the same', async ({ page }) => {
  // Without the model for recognition its scans cannot be read.
  await page.route('**/*traineddata*', (route) => route.abort());
  await openLibrary(page);
  await openPdf(page, makePdf('scans.pdf', ['scan', 'scan', 'scan', prosePage(3)]));
  const read = page.getByRole('button', { name: 'Read as a book anyway' });
  await expect(read).toBeVisible({ timeout: 40_000 });
  await expect(original(page)).toBeVisible();
  await expect(page.getByRole('note')).toHaveText(
    'This scan is hard to read, so many words of the text may be wrong. That is why the original pages open first.',
  );
  await page.screenshot({ path: test.info().outputPath('advice.png') });
  await read.click();
  await expect(pageStatus(page)).toBeVisible();
  // It is stored at once, but a reload in the same moment would be faster than the write.
  await expect.poll(async () => (await records<{ mode: string }>(page, 'positions')).map(({ mode }) => mode)).toEqual(['text']);
  // Somebody who chose the book is not sent back.
  await page.reload();
  await expect(pageStatus(page)).toBeVisible();
});

test('a text that was stopped can be continued from the book', async ({ page }) => {
  test.setTimeout(120_000);
  await openLibrary(page);
  // The scans take long enough to read the first pages and stop.
  const pages = Array.from({ length: 40 }, (_, index) => (index >= 20 && index < 26 ? 'scan' as const : prosePage(index)));
  await openPdf(page, makePdf('long.pdf', pages));
  const view = page.getByRole('group', { name: 'View' });
  await expect(pageStatus(page).or(view.getByRole('button', { name: 'Book', disabled: false })).first()).toBeVisible({ timeout: 40_000 });
  await view.getByRole('button', { name: 'Book' }).click();
  const about = await openPanel(page, 'About this text');
  await about.getByRole('button', { name: 'Stop' }).click();
  await closePanel(about);
  const strip = page.locator('.reflow-strip');
  await expect(strip).toContainText('Stopped. The pages read so far are kept.');
  await strip.getByRole('button', { name: 'Continue' }).click();
  await expect(strip.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  await expect.poll(async () => (await records<unknown>(page, 'pages')).length, { timeout: 90_000 }).toBe(40);
});

test('the notes of a book that is not stored say that they end with the tab', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto('/app#library');
  await page.getByLabel('Read a PDF once').setInputFiles(fixture('single-column.pdf'));
  await showBook(page);
  const panel = await openPanel(page, 'Notes');
  const lost = 'This book is not stored. What you mark here is lost when you close or reload this tab.';
  await expect(panel.getByText(lost)).toHaveText(lost);
  await closePanel(panel);
  await page.getByRole('button', { name: 'Bookmark this place' }).click();
  await openPanel(page, 'Notes');
  await expect(panel.getByText(lost)).toHaveText(`${lost} Export it to keep it.`);
  await panel.getByText('Export', { exact: true }).click();
  await expect(panel.getByRole('button', { name: /Markdown/ })).toBeVisible();
});

test('what is typed in a book that is not stored is there again after its panel was closed', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto('/app#library');
  await page.getByLabel('Read a PDF once').setInputFiles(fixture('novel.pdf'));
  await showBook(page);
  const form = page.getByRole('region', { name: 'Add note' });
  const begin = async () => {
    await settled(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Add note' }).click();
  };
  await begin();
  await form.getByRole('textbox').fill('An hour of thoughts');
  await expect(form.getByText('is kept while this book is open')).toBeVisible();
  await closePanel(form);
  await expect(message(page)).toContainText('Your note is not saved yet.');
  await begin();
  await expect(form.getByRole('textbox')).toHaveValue('An hour of thoughts');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toHaveCount(0);

  // The list of notes has the same form.
  const panel = await openPanel(page, 'Notes');
  await panel.getByRole('button', { name: /^Edit/ }).click();
  const text = panel.getByRole('textbox', { name: 'Your note', exact: true });
  await text.fill('An hour of thoughts, and one more');
  await closePanel(panel);
  await openPanel(page, 'Notes');
  await panel.getByRole('button', { name: /^Edit/ }).click();
  await expect(text).toHaveValue('An hour of thoughts, and one more');
});

test.describe('a search result on the original pages', () => {
  const found = (page: Page) => original(page).locator('.original-found');
  const searchPanel = (page: Page) => page.getByRole('region', { name: 'Search', exact: true });
  const results = (page: Page) => searchPanel(page).getByRole('listitem').getByRole('button');

  /** One mark, in sight, and on these words of that page. */
  async function expectMarked(page: Page, pageNumber: number, word: string) {
    await expect(found(page)).toHaveCount(1);
    await expect(found(page)).toBeInViewport({ ratio: 1 });
    const sheet = original(page).getByRole('region', { name: `Page ${pageNumber}`, exact: true });
    await expect(sheet.locator('.original-found')).toHaveCount(1);
    // Pixels between the ends of the mark and those of the nearest such word.
    await expect.poll(() => sheet.evaluate((element, word) => {
      const mark = element.querySelector('.original-found')!.getBoundingClientRect();
      const walker = document.createTreeWalker(element.querySelector('.original-text')!, NodeFilter.SHOW_TEXT);
      let nearest = Infinity;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent!.toLowerCase();
        for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + word.length);
          const box = range.getBoundingClientRect();
          const isOnLine = mark.top < (box.top + box.bottom) / 2 && mark.bottom > (box.top + box.bottom) / 2;
          if (isOnLine) nearest = Math.min(nearest, Math.max(Math.abs(mark.left - box.left), Math.abs(mark.right - box.right)));
        }
      }
      return nearest;
    }, word)).toBeLessThan(6);
  }

  test('is in sight and marked, until another one is chosen or the search is closed', async ({ page }) => {
    await openSample(page);
    await showOriginal(page);
    await page.keyboard.press('Control+f');
    await expect(searchPanel(page).getByRole('searchbox')).toBeFocused();
    await page.keyboard.type('harbour');
    await expect(results(page)).toHaveCount(4);
    await results(page).last().click();
    await expectMarked(page, 10, 'harbour');
    await results(page).first().click();
    await expectMarked(page, 2, 'harbour');
    // Looking around does not end the search.
    await original(page).getByRole('button', { name: 'Next' }).click();
    await original(page).getByRole('button', { name: 'Next' }).click();
    await expect(originalStatus(page)).toHaveText(/^Original page 4 /);
    await results(page).first().click();
    await expectMarked(page, 2, 'harbour');
    await closePanel(searchPanel(page));
    await expect(found(page)).toHaveCount(0);
    await expect(originalStatus(page)).toHaveText(/^Original page 2 /);

    // A chapter is a place, not a result.
    const contents = await openPanel(page, 'Contents');
    await contents.getByRole('button', { name: /Chapter Two/ }).click();
    await expect(originalStatus(page)).not.toHaveText(/^Original page 2 /);
    await expect(found(page)).toHaveCount(0);
  });

  test('is marked on a scan whose text was recognized', async ({ page }) => {
    test.setTimeout(120_000);
    await openLibrary(page);
    await openPdf(page, fixture('mixed-scan.pdf'));
    await showBook(page, 60_000);
    await showWholeBook(page);
    await showOriginal(page);
    await openPanel(page, 'Search');
    await searchPanel(page).getByRole('searchbox').fill('calm');
    await expect(results(page)).toHaveCount(2);
    await results(page).first().click();
    const pageNumber = Number(/page (\d+)/.exec(await originalStatus(page).innerText())![1]);
    await expect(original(page).getByRole('region', { name: `Page ${pageNumber}`, exact: true }).locator('.original-text')).toHaveAttribute('data-origin', 'stored');
    await expectMarked(page, pageNumber, 'calm');
  });

  test('comes from the search in all books too, and goes when its page is left', async ({ page }) => {
    await openSample(page);
    await showOriginal(page);
    await page.getByRole('button', { name: 'Back to library' }).click();
    await page.getByRole('searchbox', { name: 'Search books' }).fill('lantern');
    const inside = page.getByRole('region', { name: 'Inside your books' });
    await expect(page.getByText('No title, author, tag or collection matches.')).toBeVisible();
    // Even below the list of files that were just added.
    await expect(inside.getByText(/results? in 1 book$/)).toBeInViewport({ ratio: 1 });
    // The chapter stands under the words, not beside them.
    const starts = await inside.locator('.search-hit').first().evaluate((hit) => [...hit.children].map((each) => Math.round(each.getBoundingClientRect().left)));
    expect(starts).toEqual([starts[0], starts[0]]);
    await inside.getByRole('listitem').getByRole('button').first().click();
    await expectMarked(page, 10, 'lantern');
    for (let turn = 0; turn < 2; turn += 1) await original(page).getByRole('button', { name: 'Next' }).click();
    await expect(originalStatus(page)).toHaveText(/^Original page 12 /);
    await expect(found(page)).toHaveCount(0);
  });

  test('stays when the panel makes room for it on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSample(page);
    await showOriginal(page);
    await openPanel(page, 'Search');
    await searchPanel(page).getByRole('searchbox').fill('lantern');
    await results(page).first().click();
    await expect(searchPanel(page)).toHaveCount(0);
    await expectMarked(page, 10, 'lantern');
    await closePanel(await openPanel(page, 'Search'));
    await expect(found(page)).toHaveCount(0);
  });
});

test('reading is recorded only while the book is shown', async ({ page }) => {
  await page.clock.install();
  await openLibrary(page);
  await openPdf(page, fixture('single-column.pdf'));
  await page.clock.runFor(5000);
  await showBook(page);
  for (let step = 0; step < 6; step += 1) {
    await stage(page).press('Shift');
    await page.clock.runFor(10_000);
  }
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.clock.runFor(2000);
  await page.evaluate(() => { location.hash = '#stats'; });
  await page.clock.runFor(2000);
  await expect(page.getByRole('main')).toContainText(/1 min/);
});
