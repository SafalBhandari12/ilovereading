import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openBook, openLibrary, shelf } from './library-page';
import { fixture, openAdded, original, originalStatus, pageStatus, showBook } from './reader-page';

test('production build runs browser capabilities on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/app#device');
  await expect(page.getByRole('heading', { name: 'Offline Reader', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Check this browser' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'This browser' }).getByRole('status')).toHaveText('All checks finished.');
  await expect(page.getByRole('region', { name: 'This browser' }).locator('dd')).toHaveText(Array<string>(7).fill('Available'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

/** An open book fills the window, so the way to the other views is the address or the library. */
const go = (page: Page, view: string) => page.evaluate((hash) => { window.location.hash = hash; }, view);

async function openNovel(page: Page) {
  await openLibrary(page);
  await page.getByRole('button', { name: 'A short novel' }).click();
  await openAdded(page).click();
  await showBook(page);
}

async function lookUp(page: Page, word: string) {
  await go(page, 'dictionary');
  await page.getByLabel('Word', { exact: true }).fill(word);
  await page.keyboard.press('Enter');
  const isAsked = page.getByRole('button', { name: 'Look up online from now on' });
  const found = page.getByRole('heading', { name: word, level: 3, exact: true });
  await expect(isAsked.or(found)).toBeVisible();
  if (await isAsked.isVisible()) await isAsked.click();
  await expect(found).toBeVisible();
}

test('an open book keeps its place while another view is used', async ({ page }) => {
  const opened: string[] = [];
  page.on('request', (request) => { if (request.url().endsWith('.pdf')) opened.push(request.url()); });
  await openNovel(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  const stage = page.getByRole('group', { name: 'Book text' });
  for (let turn = 0; turn < 3; turn += 1) {
    const before = await pageStatus(page).textContent();
    await stage.press('ArrowRight');
    await expect(pageStatus(page)).not.toHaveText(before ?? '');
  }
  const place = await pageStatus(page).textContent() ?? '';
  const text = () => page.locator('.reflow-page:not([inert])').allInnerTexts();
  const words = await text();
  expect(opened).toHaveLength(1);

  await lookUp(page, 'river');
  await expect(stage).toBeHidden();
  // Neither keys nor focus may reach the hidden book.
  await page.getByRole('heading', { name: 'Dictionary', level: 2 }).click();
  for (const key of ['ArrowRight', 'ArrowRight', 'End', ' ']) await page.keyboard.press(key);
  const visited = await page.evaluate(() => {
    const focusable = document.querySelectorAll<HTMLElement>('main [hidden] :is(button, input, [tabindex])');
    return [...focusable].filter((element) => { element.focus(); return document.activeElement === element; }).length;
  });
  expect(visited).toBe(0);
  await go(page, 'device');
  await expect(page.getByRole('button', { name: 'Check this browser' })).toBeVisible();

  await go(page, 'reader');
  await expect(pageStatus(page)).toHaveText(place);
  await expect.poll(text).toEqual(words);
  expect(opened).toHaveLength(1);
  await expect(page.getByRole('heading', { name: 'Dictionary', level: 2 })).toHaveCount(0);
  // The keys turn pages at once, without finding the book again.
  await expect(stage).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).not.toHaveText(place);
});

test('coming back to a view finds it where it was left', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await openLibrary(page);
  await page.evaluate(() => window.scrollTo(0, 120));
  const top = await page.evaluate(() => window.scrollY);
  expect(top).toBeGreaterThan(0);
  // Clicking a link in the menu would scroll to the menu first.
  await go(page, 'dictionary');
  await expect(page.getByLabel('Word', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await go(page, 'library');
  await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
});

test('returning to an open book does not move the window', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await openNovel(page);
  const top = await page.evaluate(() => window.scrollY);
  await go(page, 'dictionary');
  await expect(page.getByLabel('Word', { exact: true })).toBeVisible();
  await go(page, 'reader');
  await expect(page.getByRole('group', { name: 'Book text' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(top);
});

test('the menu stays on one line on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/app');
  const boxes = await page.getByRole('navigation', { name: 'Main' }).getByRole('link')
    .evaluateAll((links) => links.map((link) => link.getBoundingClientRect()).map(({ top, width, height }) => ({ top, width, height })));
  expect(boxes).toHaveLength(5);
  expect(new Set(boxes.map(({ top }) => top)).size).toBe(1);
  for (const { width, height } of boxes) expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('the menu leads to every view and says where one is', async ({ page }) => {
  await page.goto('/app');
  const menu = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Library', 'Notes', 'Statistics', 'Dictionary', 'Settings']) {
    await menu.getByRole('link', { name }).click();
    await expect(page.getByRole('main').getByRole('heading', { name: new RegExp(`^${name === 'Statistics' ? '(Statistics|Reading)' : name}`), level: 2 })).toBeVisible();
    await expect(menu.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    await expect(menu.locator('[aria-current]')).toHaveCount(1);
    await expect(page).toHaveTitle(`${name} – Offline Reader`);
  }
  await page.goBack();
  await expect(page).toHaveTitle('Dictionary – Offline Reader');
});

test('the state of the offline files is at the end of the menu, on every view', async ({ page }) => {
  const chip = page.getByRole('banner').getByRole('link', { name: 'Save for offline use' });
  for (const [width, height] of [[1440, 900], [768, 1024]] as const) {
    await page.setViewportSize({ width, height });
    for (const view of ['library', 'notes', 'dictionary', 'feedback']) {
      await page.goto(`/app#${view}`);
      await expect(chip).toBeVisible();
      const [box, last] = [(await chip.boundingBox())!, (await page.getByRole('navigation', { name: 'Main' }).getByRole('link').last().boundingBox())!];
      expect(box.y).toBeGreaterThan(last.y + last.height);
      expect(height - box.y - box.height).toBeLessThan(40);
    }
  }
  await chip.click();
  await expect(page.getByRole('heading', { name: 'Offline use', level: 2 })).toBeFocused();
  // A window that is too low for the menu can be scrolled to its end.
  await page.setViewportSize({ width: 900, height: 280 });
  await chip.focus();
  await expect(chip).toBeInViewport({ ratio: 1 });
  // The bar of a phone has no room for it.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('banner').getByRole('link', { name: 'Library' })).toBeVisible();
  await expect(chip).toBeHidden();
});

test('the settings lead to the form for feedback', async ({ page }) => {
  await page.goto('/app#settings/feedback');
  await expect(page.getByRole('heading', { name: 'Feedback', level: 2 })).toBeFocused();
  await page.getByRole('link', { name: 'Write feedback' }).click();
  await expect(page).toHaveURL(/#feedback$/);
  await expect(page).toHaveTitle('Feedback – Offline Reader');
  await expect(page.getByLabel('Your message')).toBeVisible();
});

test('the first link leads past the menu', async ({ page }) => {
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeVisible();
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(page.locator((await skip.getAttribute('href'))!)).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#content')).toBeFocused();
});

test('neither the title nor the address names the open book', async ({ page }) => {
  await openLibrary(page);
  await page.getByLabel('Add PDFs').setInputFiles(fixture('novel.pdf'));
  await expect(shelf(page)).toHaveCount(1);
  const name = await shelf(page).getByRole('heading').innerText();
  await openBook(page, name);
  await showBook(page);
  await expect(page).toHaveTitle('Reading – Offline Reader');
  await expect(page).toHaveURL(/\/app#reader\/[0-9a-f-]{36}$/);
});

test('the colours follow the choice of the reader in every tab, from the first paint', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/app#settings');
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'light' });
  await other.goto('/app');
  const background = (tab: Page) => tab.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background(other);
  await page.locator('label', { has: page.locator('input[name="theme"]') }).filter({ hasText: 'Dark' }).click();
  await expect.poll(() => background(page)).not.toBe(light);
  const dark = await background(page);
  await expect.poll(() => background(other)).toBe(dark);
  await other.reload();
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await background(other)).toBe(dark);
});

test('a view that cannot be loaded says so and leaves the others alone', async ({ page }) => {
  await page.route(/stats-view.*\.js$/, (route) => route.abort());
  await page.goto('/app#stats');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute(/stats-view.*\.js$/);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
});

test('a book that finishes opening in the background does not take the focus', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: 'A short novel' }).click();
  await openAdded(page).click();
  // The reader has begun with the book. It goes on behind the other view.
  await expect(page.locator('.reflow-reader')).toBeAttached();
  await go(page, 'dictionary');
  const word = page.getByLabel('Word', { exact: true });
  await word.fill('river');
  await expect(page.locator('.reflow-reader [data-view-focus]').first()).toBeAttached({ timeout: 20_000 });
  await expect(word).toBeFocused();
  await lookUp(page, 'river');

  await go(page, 'reader');
  await showBook(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  await expect(page.locator('.reflow-page:not([inert])').first()).toContainText('The Lamplighter’s Ledger');
});

test('the original pages stay where they are while another view is used', async ({ page }) => {
  await openNovel(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  await page.getByRole('button', { name: 'Original' }).click();
  await original(page).getByRole('button', { name: 'Next' }).click();
  await expect(originalStatus(page)).toContainText('Original page 2 of');
  await page.evaluate(() => { window.location.hash = 'dictionary'; });
  await expect(original(page)).toBeHidden();
  await page.getByLabel('Word', { exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Word', { exact: true })).toBeFocused();
  await go(page, 'reader');
  await expect(originalStatus(page)).toContainText('Original page 2 of');
});

test('a book read by scrolling keeps its place too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openNovel(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  await page.getByRole('button', { name: 'Appearance' }).click();
  const panel = page.getByRole('region', { name: 'Appearance' }).or(page.getByRole('dialog', { name: 'Appearance' }));
  await panel.getByRole('radio', { name: 'Scroll', exact: true }).check({ force: true });
  await panel.getByRole('button', { name: 'Close' }).click();
  const stage = page.getByRole('group', { name: 'Book text' });
  for (let turn = 0; turn < 4; turn += 1) {
    await stage.press('PageDown');
    await page.waitForTimeout(400);
  }
  /** The first paragraph in sight and where it stands. */
  const place = () => stage.evaluate((element) => {
    const { top } = element.getBoundingClientRect();
    const first = [...element.querySelectorAll('[data-block-id]')]
      .find((block) => block.getBoundingClientRect().bottom > top + 1);
    return { id: first?.getAttribute('data-block-id'), top: Math.round((first?.getBoundingClientRect().top ?? 0) - top) };
  });
  const before = await place();
  const status = await pageStatus(page).textContent() ?? '';
  expect(status).not.toMatch(/^Page 1 /);

  await lookUp(page, 'river');
  await go(page, 'reader');
  await expect(pageStatus(page)).toHaveText(status);
  await expect.poll(place).toEqual(before);
});

test('the icons and the manifest that the app names exist', async ({ page, request }) => {
  await page.goto('/app');
  const links = await page.locator('link:is([rel="icon"], [rel="apple-touch-icon"], [rel="manifest"])').evaluateAll((all) => all.map((link) => (link as HTMLLinkElement).href));
  expect(links).toHaveLength(3);
  for (const link of links) expect((await request.get(link)).status(), link).toBe(200);
});
