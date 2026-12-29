import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Correction } from '../apps/web/src/storage/library-records';
import { message, openPanel, openSample, records, selectWithMouse, settled, showBook, shownPages, turnTo } from './reader-page';

// A corrected wording that was typed and not saved is kept, however the form is left.
test.describe.configure({ timeout: 90_000 });

const form = (page: Page) => page.getByRole('region', { name: 'Correct text' });
const wording = (page: Page) => form(page).getByRole('textbox');
const kept = (page: Page) => page.getByRole('region', { name: 'Unfinished corrections' });
const drafts = async (page: Page) => (await records<{ id: string; value: unknown }>(page, 'preferences')).filter(({ id }) => id.includes(':correction:'));

const isStored = (page: Page, words: string) => expect.poll(async () => JSON.stringify(await drafts(page))).toContain(words);

async function correct(page: Page, word = 'counted') {
  await settled(page);
  await selectWithMouse(page, word, word);
  await page.getByRole('button', { name: 'Correct text' }).click();
  await expect(wording(page)).toBeVisible();
}

const write = async (page: Page, to: string) => wording(page).fill((await wording(page).inputValue()).replace(/counted lamps|numbered \S+/, to));

test('is kept however the form is left, and found again at the passage and under “About this text”', async ({ page, context }) => {
  await openSample(page);
  const address = page.url();
  await correct(page);
  await write(page, 'numbered lamps');
  // At once, without waiting for the pause after which it is written.
  await form(page).getByRole('button', { name: 'Close' }).click();
  await expect(message(page)).toContainText('Your wording is not saved yet.');
  await expect(page.getByRole('button', { name: 'Check text (1)' })).toBeVisible();
  await correct(page);
  await expect(wording(page)).toHaveValue(/numbered lamps/);
  await expect(form(page)).toContainText('This is unfinished text from before.');

  const goOn = async (tab: Page, words: string) => {
    await settled(tab);
    await openPanel(tab, 'About this text');
    await expect(kept(tab)).toContainText(words);
    await kept(tab).getByRole('button', { name: 'Go on writing' }).click();
    await expect(wording(tab)).toHaveValue(new RegExp(words));
  };
  await write(page, 'numbered tools');
  await page.getByRole('navigation', { name: 'Reading tools' }).getByRole('button', { name: 'Contents' }).click();
  await expect(form(page)).toHaveCount(0);
  await goOn(page, 'numbered tools');

  await write(page, 'numbered keys');
  await page.keyboard.press('Escape');
  await expect(form(page)).toHaveCount(0);
  await goOn(page, 'numbered keys');

  await write(page, 'numbered books');
  await page.getByRole('button', { name: 'Back to library' }).first().click();
  await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeVisible();
  await page.goBack();
  await expect(shownPages(page).first()).toBeVisible();
  if (await form(page).count() === 0) await goOn(page, 'numbered books');
  await expect(wording(page)).toHaveValue(/numbered books/);

  await write(page, 'numbered reloads');
  await isStored(page, 'numbered reloads');
  await page.reload();
  await showBook(page);
  await goOn(page, 'numbered reloads');

  await write(page, 'numbered tabs');
  await isStored(page, 'numbered tabs');
  await page.close();
  const next = await context.newPage();
  await next.goto(address);
  await showBook(next);
  await goOn(next, 'numbered tabs');

  // Saved, it is no longer unfinished.
  await form(next).getByRole('button', { name: 'Save correction' }).click();
  await expect(form(next)).toHaveCount(0);
  await expect(shownPages(next).filter({ hasText: 'numbered tabs' })).toHaveCount(1);
  await expect(next.getByRole('button', { name: 'About this text' })).toBeVisible();
  expect(await drafts(next)).toEqual([]);
  expect((await records<Correction>(next, 'corrections')).map(({ history }) => history)).toEqual([[]]);
});

test('goes when it is discarded, and when it is deleted from the list', async ({ page }) => {
  await openSample(page);
  await correct(page);
  await write(page, 'numbered lamps');
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(form(page)).toContainText('Discard what you wrote?');
  await form(page).getByRole('button', { name: 'Discard' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect.poll(() => drafts(page)).toEqual([]);
  await expect(page.getByRole('button', { name: 'About this text' })).toBeVisible();

  await correct(page);
  await expect(wording(page)).toHaveValue(/counted lamps/);
  await write(page, 'numbered lamps');
  await form(page).getByRole('button', { name: 'Close' }).click();
  await openPanel(page, 'About this text');
  await kept(page).getByRole('button', { name: 'Delete' }).click();
  await expect(kept(page)).toHaveCount(0);
  await expect.poll(() => drafts(page)).toEqual([]);
});

test('says when the passage was corrected in another tab since, also when it is opened again', async ({ page, context }) => {
  await openSample(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await showBook(other);
  await correct(page);
  await write(page, 'numbered lamps');
  await expect(form(page)).toContainText('An unfinished copy is kept');
  await correct(other);
  await form(other).getByRole('button', { name: 'Go back to the wording in the book' }).click();
  await write(other, 'numbered lanterns');
  await form(other).getByRole('button', { name: 'Save correction' }).click();
  await expect(form(other)).toHaveCount(0);

  await expect(form(page)).toContainText('This passage was changed in another tab.');
  await expect(wording(page)).toHaveValue(/numbered lamps/);
  await form(page).getByRole('button', { name: 'Close' }).click();
  await openPanel(page, 'About this text');
  await kept(page).getByRole('button', { name: 'Go on writing' }).click();
  await expect(wording(page)).toHaveValue(/numbered lamps/);
  await expect(form(page)).toContainText('This passage was changed in another tab.');
});

test('asks when no copy can be kept', async ({ page }) => {
  await openSample(page);
  await correct(page);
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await write(page, 'numbered lamps');
  await expect(form(page)).toContainText('No unfinished copy could be kept.');
  await page.keyboard.press('Escape');
  await expect(form(page)).toContainText('Discard what you wrote?');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('is kept when the page is tapped', async ({ page }) => {
    await openSample(page);
    await turnTo(page, page.getByText('counted lamps'));
    await correct(page);
    await write(page, 'numbered lamps');
    await page.touchscreen.tap(195, 80);
    await expect(form(page)).toHaveCount(0);
    await openPanel(page, 'About this text');
    await expect(kept(page)).toContainText('numbered lamps');
  });
});
