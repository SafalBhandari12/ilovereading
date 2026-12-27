import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ReadingPosition } from '../apps/web/src/storage/reading';
import {
  changeText, chooser, choose, openEmptyReader, openPanel, openSample, original, originalStatus, pageStatus, records, reload, settled, showBook,
  showOriginal, stage,
} from './reader-page';
import { makePdf, prosePage } from './reading-pdfs';

test.describe.configure({ timeout: 90_000 });

const reader = (page: Page) => page.locator('.reflow-reader');
const viewButton = (page: Page, name: 'Original' | 'Book') => page.getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true });
const pages = (page: Page) => original(page).locator('.original-scroll');
const sheet = (page: Page, number: number) => original(page).getByRole('region', { name: `Page ${number}`, exact: true });
const storedPage = async (page: Page) => (await records<ReadingPosition>(page, 'positions'))[0]!.locator.source[0]!.pageIndex + 1;

async function goToOriginal(page: Page, number: number) {
  await original(page).getByRole('spinbutton', { name: 'Page' }).fill(String(number));
  await page.keyboard.press('Enter');
  await expect(originalStatus(page)).toContainText(`Original page ${number} of`);
}

async function backAndForth(page: Page) {
  await viewButton(page, 'Book').click();
  await expect(pageStatus(page)).toBeVisible();
  await settled(page);
  await viewButton(page, 'Original').click();
  await expect(original(page)).toBeVisible();
}

test.describe('the two views', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const [width, height] of [[1440, 900], [900, 800], [390, 844]] as const) {
    test(`keep the place when they are changed again and again, ${width} pixels wide`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openSample(page);
      await showOriginal(page);
      for (const number of [5, 9, 13]) {
        await goToOriginal(page, number);
        for (let change = 0; change < (number === 9 ? 10 : 2); change += 1) await backAndForth(page);
        await expect(originalStatus(page)).toContainText(`Original page ${number} of`);
        await expect.poll(() => storedPage(page)).toBe(number);
      }
      await reload(page);
      await expect(originalStatus(page)).toContainText('Original page 13 of');

      // And from the book, where a page of the PDF can begin in the middle.
      await viewButton(page, 'Book').click();
      await stage(page).focus();
      await page.keyboard.press('Home');
      for (let turn = 0; turn < 3; turn += 1) {
        const before = await pageStatus(page).textContent();
        await page.keyboard.press('ArrowRight');
        await expect(pageStatus(page)).not.toHaveText(before!);
      }
      const status = await pageStatus(page).textContent();
      for (let change = 0; change < 10; change += 1) {
        await viewButton(page, 'Original').click();
        await expect(original(page)).toBeVisible();
        await viewButton(page, 'Book').click();
        await expect(pageStatus(page)).toHaveText(status!);
      }
    });
  }

  test('an empty page of the PDF leads to the text after it, and back to itself', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openEmptyReader(page);
    await chooser(page).setInputFiles(makePdf('empty-page.pdf', Array.from({ length: 12 }, (_, index) => (index === 7 ? [] : prosePage(index)))));
    await showBook(page);
    await showOriginal(page);
    await goToOriginal(page, 8);
    await viewButton(page, 'Book').click();
    await expect(pageStatus(page)).toContainText(/PDF pages? .*9/);
    await viewButton(page, 'Original').click();
    await expect(originalStatus(page)).toContainText('Original page 8 of');
  });
});

/** Everything around the pages. */
const bars = ['.reader-top', '.reader-tools', '.original-header', '.original-bar'];
const isBare = (page: Page) => expect(reader(page)).toHaveAttribute('data-bare', 'true', { timeout: 10_000 });
const isDressed = (page: Page) => expect(reader(page)).not.toHaveAttribute('data-bare');
const firstPlace = (page: Page) => sheet(page, 1).evaluate((element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [x, y, width, height].map(Math.round);
});
/** Longer than the bars stay when nobody needs them. */
const wait = (page: Page) => page.clock.runFor(8000);

async function openOriginal(page: Page) {
  await page.clock.install();
  await openSample(page);
}

test.describe('bars over the original pages', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('hide while reading, leave the pages where they are, and come back as over the text', async ({ page }) => {
    await openOriginal(page);
    await changeText(page, (panel) => choose(panel, 'Hide while reading'));
    await showOriginal(page);
    await expect(sheet(page, 1).locator('canvas[data-drawn]')).toBeVisible();
    await page.mouse.move(640, 500);
    const before = await firstPlace(page);
    await isBare(page);
    for (const bar of bars) await expect(page.locator(bar)).toHaveCSS('opacity', '0');
    expect(await pages(page).evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(780);
    expect(await firstPlace(page)).toEqual(before);

    // The mouse, a click and the keyboard bring them back.
    await page.mouse.move(660, 520, { steps: 4 });
    await isDressed(page);
    expect(await firstPlace(page)).toEqual(before);
    await page.mouse.click(660, 520);
    await isBare(page);
    await page.mouse.click(660, 520);
    await isDressed(page);
    await isBare(page);
    await page.keyboard.press('Shift+Tab');
    await isDressed(page);
    await expect(original(page).getByRole('combobox', { name: 'Layout' })).toBeFocused();
    await wait(page);
    await isDressed(page);

    // Scrolling and zooming go on without them.
    await pages(page).focus();
    await isBare(page);
    await page.keyboard.press('+');
    await expect.poll(async () => (await firstPlace(page))[2]).not.toBe(before[2]);
    await page.mouse.wheel(0, 2500);
    await expect(originalStatus(page)).not.toContainText('Original page 1 of');
    await isBare(page);

    await page.keyboard.press('0');
    await page.keyboard.press('Home');
    await expect(originalStatus(page)).toContainText('Original page 1 of');
  });

  test('stay for a panel, page previews and selected words, which can all be reached', async ({ page }) => {
    await openOriginal(page);
    await changeText(page, (panel) => choose(panel, 'Hide while reading'));
    await showOriginal(page);
    const contents = await openPanel(page, 'Contents');
    await wait(page);
    await isDressed(page);
    // Beside a panel the bars stay, so nothing lies under them.
    await contents.getByRole('button', { name: /Chapter Three/ }).click();
    await expect(originalStatus(page)).toContainText('Original page 10 of');
    const header = (await original(page).locator('.original-header').boundingBox())!;
    await expect.poll(async () => (await sheet(page, 10).boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    await contents.getByRole('button', { name: 'Close', exact: true }).click();

    await original(page).getByRole('button', { name: 'Page previews' }).click();
    await wait(page);
    await isDressed(page);
    await original(page).getByRole('button', { name: 'Page previews' }).click();

    // The first line of the first page is under the bars. Scrolling up brings it out.
    await pages(page).focus();
    await page.keyboard.press('Home');
    await expect(originalStatus(page)).toContainText('Original page 1 of');
    await page.mouse.move(640, 500);
    await page.mouse.wheel(0, -2000);
    const bottom = await original(page).locator('.original-header').evaluate((element) => element.getBoundingClientRect().bottom);
    await expect.poll(async () => (await sheet(page, 1).boundingBox())!.y).toBeGreaterThanOrEqual(bottom);
    const word = original(page).locator('[data-page="1"] .original-text > span').first();
    const box = (await word.boundingBox())!;
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 6, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await expect(menu).toBeVisible();
    await wait(page);
    await isDressed(page);
    await menu.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(original(page).locator('.original-highlight').first()).toBeVisible();

    // A click on a highlight opens its menu and leaves the bars alone.
    await isBare(page);
    const mark = (await original(page).locator('.original-highlight').first().boundingBox())!;
    await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
    await expect(page.getByRole('toolbar', { name: 'Highlight' })).toBeVisible();
  });

  test('hide in full screen, and one page at a time fills the window', async ({ page }) => {
    await openOriginal(page);
    await page.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('Not here')); });
    await showOriginal(page);
    await page.getByRole('button', { name: 'Full screen' }).click();
    await original(page).getByRole('combobox', { name: 'Layout' }).selectOption({ label: 'One page' });
    await original(page).getByRole('combobox', { name: 'Zoom' }).selectOption({ label: 'Fit page' });
    await pages(page).focus();
    await page.mouse.move(640, 500);
    await isBare(page);
    const [, top, , height] = await firstPlace(page);
    expect(height!).toBeGreaterThan(740);
    expect(top!).toBeGreaterThanOrEqual(0);
    expect(top! + height!).toBeLessThanOrEqual(800);
    // The whole page is there, so the next key turns it.
    await page.keyboard.press('PageDown');
    await expect(originalStatus(page)).toContainText('Original page 2 of');
    await page.keyboard.press('PageUp');
    await expect(originalStatus(page)).toContainText('Original page 1 of');
    await page.keyboard.press('Escape');
    await expect(reader(page)).toHaveAttribute('data-controls', 'always');
    await isDressed(page);
  });
});

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true });

  test.skip(({ browserName }) => browserName === 'firefox', 'Playwright has no phones in Firefox.');

  test('gives its height to the original pages, and a tap brings the bars back', async ({ page }) => {
    await openOriginal(page);
    // The button that was tapped last must not keep the bars, in neither view.
    await isBare(page);
    await page.touchscreen.tap(370, 200);
    await page.getByRole('button', { name: 'Next' }).tap();
    await isBare(page);
    await page.touchscreen.tap(370, 200);
    await viewButton(page, 'Original').tap();
    await isBare(page);
    expect(await pages(page).evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(340);
    await page.touchscreen.tap(370, 200);
    await isDressed(page);
    for (const bar of bars) await expect(page.locator(bar)).toBeInViewport({ ratio: 0.9 });
    await page.touchscreen.tap(370, 250);
    await isBare(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(740);
  });

  test('a notice leaves with the bars, and its place belongs to the page again', async ({ page }) => {
    // Without the model for recognition the scans cannot be read, so the original opens and says why.
    await page.route('**/*traineddata*', (route) => route.abort());
    await openEmptyReader(page);
    await chooser(page).setInputFiles(makePdf('scans.pdf', ['scan', 'scan', 'scan', prosePage(3)]));
    const notice = page.getByRole('note').filter({ hasText: 'This scan is hard to read' });
    await expect(notice).toBeAttached({ timeout: 40_000 });
    if (await reader(page).getAttribute('data-bare')) await page.touchscreen.tap(370, 300);
    await isDressed(page);
    const row = page.locator('.reader-notices');
    const box = (await row.boundingBox())!;
    const [x, y] = [box.x + 40, box.y + box.height / 2];
    await isBare(page);
    await expect(notice).toHaveCSS('opacity', '0');
    await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect(await page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)?.closest('.original-body') !== null, [x, y])).toBe(true);
    await page.touchscreen.tap(x, y);
    await isDressed(page);
    await expect(notice).toHaveCSS('opacity', '1');
  });

  test('has room for the page number and the slider beside a panel', async ({ page }) => {
    await openSample(page);
    await openPanel(page, 'Appearance');
    await settled(page);
    const place = (await page.locator('.reflow-progress').boundingBox())!;
    const slider = (await page.locator('.reader-slider').boundingBox())!;
    const isApart = place.y + place.height <= slider.y + 1 || slider.y + slider.height <= place.y + 1
      || place.x + place.width <= slider.x + 1 || slider.x + slider.width <= place.x + 1;
    expect(isApart, JSON.stringify({ place, slider })).toBe(true);
    expect(slider.width).toBeGreaterThan(120);

    // The bars of the original pages have to fit there, too.
    await page.keyboard.press('Escape');
    await showOriginal(page);
    const panel = (await (await openPanel(page, 'Contents')).boundingBox())!;
    for (const control of await original(page).locator('.original-header, .original-bar').locator('button:visible, select, input').all()) {
      const box = (await control.boundingBox())!;
      expect(box.x, await control.innerText()).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(panel.x);
    }
  });
});
