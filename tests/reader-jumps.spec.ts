import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ReadingPosition } from '../apps/web/src/storage/reading';
import {
  choose, closeBook, marks, openPanel, openSample, original, originalStatus, pageStatus, records, reload, selectWithMouse, settled, showOriginal,
  shownPages, stage,
} from './reader-page';

// What happens to a page that is still going over when the reader goes somewhere else. Time stands still
// meanwhile, so each test acts in the middle of a turn, however slow the computer is.
test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const turning = (page: Page) => page.locator('.reflow-book[data-turning]');
const viewButton = (page: Page, name: 'Original' | 'Book') => page.getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true });
const bodyText = (page: Page) => shownPages(page).first().locator('[data-block-id]').first();
const storedPlace = async (page: Page) => {
  const [{ mode, locator }] = await records<ReadingPosition>(page, 'positions') as [ReadingPosition];
  return { mode, pdfPage: locator.source[0]!.pageIndex + 1 };
};

async function openBook(page: Page) {
  await page.clock.install();
  await openSample(page);
  await stage(page).focus();
}

const holdTime = async (page: Page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

/** Begins a turn and stops the time a little later. */
async function beginTurn(page: Page, begin: () => Promise<void>) {
  await holdTime(page);
  await begin();
  await expect(turning(page)).toHaveCount(1);
  await page.clock.runFor(150);
  await expect(turning(page)).toHaveCount(1);
}

/** Lets more time go by than any turn takes. */
async function endTurn(page: Page) {
  await page.clock.runFor(3000);
  await expect(turning(page)).toHaveCount(0);
  await page.clock.resume();
}

async function goTo(page: Page, key: 'Home' | 'End' | 'ArrowRight', status: string) {
  await stage(page).focus();
  await page.keyboard.press(key);
  await expect(pageStatus(page)).toContainText(status);
  await expect(turning(page)).toHaveCount(0);
}

test('Home and End during a turn lead to the first and the last page', async ({ page }) => {
  await openBook(page);
  await beginTurn(page, () => page.keyboard.press('ArrowRight'));
  await page.keyboard.press('End');
  await endTurn(page);
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  const last = await pageStatus(page).textContent();
  await reload(page);
  await expect(pageStatus(page)).toHaveText(last!);

  await stage(page).focus();
  await beginTurn(page, () => page.keyboard.press('ArrowLeft'));
  await page.keyboard.press('Home');
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 1–2');
  // From the page that the turn began on, too.
  await beginTurn(page, () => page.keyboard.press('ArrowRight'));
  await page.keyboard.press('Home');
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 1–2');
});

test('the bar at the bottom works during a turn, and its way back leads to the page that was turned to', async ({ page }) => {
  await openBook(page);
  const box = (await page.getByRole('slider', { name: 'Place in the book' }).boundingBox())!;
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 7–8');

  const back = page.getByRole('button', { name: 'Back to page 3' });
  await beginTurn(page, () => page.getByRole('button', { name: 'Previous' }).click());
  await back.click();
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 3–4');
});

test('a chapter and a highlight that are chosen during a turn are shown', async ({ page }) => {
  await openBook(page);
  await selectWithMouse(page, 'dark one', 'corner of');
  await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
  await expect(marks(page).first()).toBeVisible();
  const contents = await openPanel(page, 'Contents');
  await settled(page);
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await contents.getByRole('button', { name: /Chapter Three/ }).click();
  await endTurn(page);
  await expect(shownPages(page).getByRole('heading', { name: /Chapter Three/ })).toBeVisible();

  const highlights = await openPanel(page, 'Highlights');
  await beginTurn(page, () => page.getByRole('button', { name: 'Previous' }).click());
  await highlights.getByRole('button', { name: 'Go to' }).click();
  await endTurn(page);
  await expect(marks(page).first()).toBeVisible();
});

test('a jump takes a page away that is held or was just let go', async ({ page }) => {
  await openBook(page);
  const book = (await page.locator('.reflow-book').boundingBox())!;
  const y = book.y + book.height * 0.8;
  const drag = async () => {
    await page.mouse.move(book.x + book.width - 12, y);
    await page.mouse.down();
    await page.mouse.move(book.x + book.width * 0.35, y, { steps: 6 });
  };
  await beginTurn(page, drag);
  await page.keyboard.press('End');
  await page.mouse.up();
  await endTurn(page);
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();

  await goTo(page, 'Home', 'Pages 1–2');
  await beginTurn(page, async () => {
    await drag();
    await page.mouse.up();
  });
  await page.keyboard.press('End');
  await endTurn(page);
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
});

test('quick turns are all counted, also with a jump between them', async ({ page }) => {
  await openBook(page);
  await beginTurn(page, async () => { for (let turn = 0; turn < 3; turn += 1) await page.keyboard.press('ArrowRight'); });
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 7–8');
  await beginTurn(page, () => page.keyboard.press('ArrowLeft'));
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 3–4');
});

test('new settings during a turn keep the page that was turned to', async ({ page }) => {
  await openBook(page);
  const panel = await openPanel(page, 'Appearance');
  await settled(page);
  await goTo(page, 'ArrowRight', 'Pages 3–4');
  const words = (await bodyText(page).textContent())!.trim().slice(0, 40);
  await goTo(page, 'Home', 'Pages 1–2');
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await panel.getByRole('button', { name: 'Larger text' }).click();
  await endTurn(page);
  await settled(page);
  await expect(shownPages(page).filter({ hasText: words }).first()).toBeVisible();

  // Without a turn to look at, the next key must not fall behind the one before it.
  await goTo(page, 'Home', 'Pages 1–2');
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await choose(panel, 'None');
  await page.getByRole('button', { name: 'Next' }).click();
  await endTurn(page);
  await expect(pageStatus(page)).toContainText('Pages 5–6');
});

test('the other view during a turn is the one that is stored', async ({ page }) => {
  await openBook(page);
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await viewButton(page, 'Original').click();
  await endTurn(page);
  await expect(original(page)).toBeVisible();
  const shown = (await originalStatus(page).textContent())!;
  await expect.poll(() => storedPlace(page)).toEqual({ mode: 'original', pdfPage: Number(/\d+/.exec(shown)![0]) });
  // The page that was turned to is the one that was left.
  await viewButton(page, 'Book').click();
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  await expect.poll(async () => (await storedPlace(page)).mode).toBe('text');

  await showOriginal(page);
  await expect.poll(async () => (await storedPlace(page)).mode).toBe('original');
  await reload(page);
  await expect(originalStatus(page)).toHaveText(shown);
  const number = Number(/\d+/.exec((await originalStatus(page).textContent())!)![0]);
  await holdTime(page);
  await original(page).getByRole('button', { name: 'Next' }).click();
  await viewButton(page, 'Book').click();
  await page.clock.runFor(3000);
  await page.clock.resume();
  await expect(original(page)).toBeHidden();
  await expect.poll(() => storedPlace(page)).toEqual({ mode: 'text', pdfPage: number + 1 });
  await reload(page);
  await expect(pageStatus(page)).toBeVisible();
});

test('a book that is closed during a turn opens at the page that was turned to', async ({ page }) => {
  await openBook(page);
  await beginTurn(page, () => page.getByRole('button', { name: 'Next' }).click());
  await closeBook(page);
  await page.clock.runFor(3000);
  await page.clock.resume();
  await expect.poll(async () => (await storedPlace(page)).mode).toBe('text');
  await page.getByRole('list', { name: 'Stored books' }).getByRole('button', { name: 'Open' }).click();
  await expect(pageStatus(page)).toContainText('Pages 3–4');
});
