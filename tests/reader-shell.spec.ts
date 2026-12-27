import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Annotation } from '../apps/web/src/storage/reading';
import {
  changeText, choose, closeBook, closePanel, marks, message, openPanel, openSample, original, originalStatus, pageStatus, records, selectWithMouse,
  settled, showOriginal, shownPages, stage,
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

  test('the book has the whole window, and the way back leads to the books', async ({ page }) => {
    await openSample(page);
    await expect(page.getByRole('navigation', { name: 'Views' })).toBeHidden();
    const box = (await reader(page).boundingBox())!;
    expect(box).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
    expect(await page.title()).not.toContain('novel');
    await closeBook(page);
    await expect(page.getByRole('heading', { name: 'Books on this device' })).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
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
    for (const name of ['Contents', 'Highlights', 'Appearance', 'About this text'] as const) {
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
    const panel = await openPanel(page, 'Highlights');
    await panel.getByRole('button', { name: 'Go to' }).click();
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

  test('a selection becomes a highlight in a colour, which is changed and removed at its place', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'dark one', 'corner of');
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await expect(menu.getByRole('button')).toHaveText(['Highlight', '', '', '', 'Copy']);
    await menu.getByRole('button', { name: 'Green' }).click();
    await expect(marks(page)).toHaveAttribute('data-color', 'green');

    await marks(page).click();
    const own = page.getByRole('toolbar', { name: 'Highlight' });
    await expect(own.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');
    await own.getByRole('button', { name: 'Blue' }).click();
    await expect(marks(page)).toHaveAttribute('data-color', 'blue');

    expect(await records<Annotation>(page, 'annotations')).toMatchObject([{ color: 'blue' }]);

    await page.reload();
    await expect(marks(page)).toHaveAttribute('data-color', 'blue');
    await marks(page).click();
    await own.getByRole('button', { name: 'Remove highlight' }).click();
    await expect(marks(page)).toHaveCount(0);
    expect(await records(page, 'annotations')).toEqual([]);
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
  const panel = await openPanel(page, 'Highlights');
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Go to' }).click();
  await expect(originalStatus(page)).toHaveText(/^Original page 2 of/);
  await expect(original(page).locator('.original-highlight').first()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(tools(page).getByRole('button', { name: 'Highlights (1)' })).toBeFocused();
});

test('a book that is better in the original opens there, says why, and can be read as a book all the same', async ({ page }) => {
  // Without the model for recognition its scans cannot be read.
  await page.route('**/*traineddata*', (route) => route.abort());
  await page.goto('/app#reader');
  await page.getByLabel('Open a PDF').setInputFiles(makePdf('scans.pdf', ['scan', 'scan', 'scan', prosePage(3)]));
  const read = page.getByRole('button', { name: 'Read as a book anyway' });
  await expect(read).toBeVisible({ timeout: 40_000 });
  await expect(original(page)).toBeVisible();
  await expect(page.getByRole('note')).toHaveText(
    'This scan is hard to read, so many words of the text may be wrong. That is why the original pages open first.',
  );
  await page.screenshot({ path: test.info().outputPath('advice.png') });
  await read.click();
  await expect(pageStatus(page)).toBeVisible();
  // Somebody who chose the book is not sent back.
  await page.reload();
  await expect(pageStatus(page)).toBeVisible();
});

test('a text that was stopped can be continued from the book', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/app#reader');
  // The scans take long enough to read the first pages and stop.
  const pages = Array.from({ length: 40 }, (_, index) => (index >= 20 && index < 26 ? 'scan' as const : prosePage(index)));
  await page.getByLabel('Open a PDF').setInputFiles(makePdf('long.pdf', pages));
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
