import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { serveSearchDemo } from '../apps/web/src/search/demo/serve.ts';

// The search on a page of its own, with made-up books in the real library database.
test.describe.configure({ timeout: 60_000 });

let server: Awaited<ReturnType<typeof serveSearchDemo>>;
test.beforeAll(async () => {
  const { project, workerIndex } = test.info();
  server = await serveSearchDemo(join(project.outputDir, `search-demo-${workerIndex}`));
});
test.afterAll(() => server?.close());

const sentence = 'the Zebracorn’s café was of\u00adﬁcially closed to-day.';

async function open(page: Page) {
  await page.goto(server.url);
  await page.waitForFunction(() => 'searchDemo' in window);
}
const field = (page: Page) => page.getByRole('searchbox');
const hits = (page: Page) => page.locator('.search-hit');

test.describe('in the library', () => {
  test('builds the index from the pages of each book and finds text in all of them', async ({ page }) => {
    await open(page);
    await page.evaluate(async (text) => {
      await window.searchDemo.addBook('one', 'First.pdf', 20, text);
      await window.searchDemo.addBook('second', 'Second.pdf', 10, text);
      await window.searchDemo.addBook('third', 'Third.pdf', 10);
    }, sentence);
    // As after a visit from before there was a search.
    await page.reload();
    await field(page).fill('zebracorn');
    await expect(page.getByRole('status').filter({ hasText: '6 results in 2 books' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['First', 'Second']);
    await expect(hits(page).first()).toContainText('Zebracorn’s café');
    await expect(hits(page).first()).toContainText('Page 3');
    await expect(page.locator('mark').first()).toHaveText('Zebracorn');

    for (const query of ['"CAFE WAS"', 'officially', 'today', 'to-day', '“was officially closed”', 'closed zebra']) {
      await field(page).fill(query);
      await expect(page.getByRole('status').filter({ hasText: '6 results in 2 books' }), query).toBeVisible();
    }
    await field(page).fill('"closed officially"');
    await expect(page.getByRole('status').filter({ hasText: 'No results' })).toBeVisible();
  });

  test('shows all results of a book and goes to the place', async ({ page }) => {
    await open(page);
    await page.evaluate((text) => window.searchDemo.addBook('one', 'First.pdf', 40, text), sentence);
    await page.reload();
    await field(page).fill('zebracorn');
    await expect(hits(page)).toHaveCount(3);
    const all = page.getByRole('button', { name: 'Show all 8 in this book' });
    await all.click();
    await expect(hits(page)).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'Show fewer' })).toBeFocused();
    await hits(page).nth(5).click();
    const place = await page.evaluate(() => window.searchDemo.places.at(-1)!);
    expect(place.bookId).toBe('one');
    expect(place.locator.source.map(({ pageIndex }) => pageIndex)).toEqual([27]);
    expect(place.locator.quote.exact).toBe('Zebracorn');
    expect(place.locator.source[0]!.boxes).toHaveLength(1);
  });

  test('names the books and pages that are left out', async ({ page }) => {
    await open(page);
    await page.evaluate(async () => {
      await window.searchDemo.addBook('partly', 'Partly.pdf', 10, 'the zebracorn', [3, 4]);
      for (const name of ['Alpha', 'Beta', 'Gamma']) await window.searchDemo.addUnprepared(name, `${name}.pdf`);
    });
    await page.reload();
    await field(page).fill('zebracorn');
    const banner = page.getByText('3 books are not searchable yet');
    await expect(banner).toBeVisible();
    await expect(page.getByRole('link', { name: 'Beta' })).toBeHidden();
    await banner.click();
    await expect(page.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '#reader/Beta');
    await page.getByText('1 book is only partly searchable').click();
    await expect(page.getByText('2 pages are missing')).toBeVisible();
  });

  test('keeps the index up to date and lets it go with the book', async ({ page }) => {
    await open(page);
    const state = () => page.evaluate(async () => (await window.searchDemo.readIndexState('one'))?.state ?? null);
    await page.evaluate((text) => window.searchDemo.addBook('one', 'First.pdf', 10, text), sentence);
    expect(await state()).toBe('unindexed');
    await page.evaluate(() => window.searchDemo.updateSearchIndex('one'));
    expect(await state()).toBe('searchable');
    // The text was read again, with another result.
    await page.evaluate(() => window.searchDemo.addBook('one', 'First.pdf', 10, 'the Quagmirial', [9]));
    expect(await page.evaluate(() => window.searchDemo.readIndexState('one'))).toMatchObject({ state: 'searchable', isCurrent: false });
    await page.evaluate(() => window.searchDemo.updateSearchIndex('one'));
    await field(page).fill('quagmirial');
    await expect(hits(page)).toHaveCount(2);
    await field(page).fill('zebracorn');
    await expect(page.getByRole('status').filter({ hasText: 'No results' })).toBeVisible();

    await page.evaluate(() => window.searchDemo.deleteIndexes());
    await page.evaluate(() => window.searchDemo.updateAllSearchIndexes());
    expect(await state()).toBe('searchable');
    await page.evaluate(() => window.searchDemo.removeBook('one'));
    expect(await page.evaluate(() => window.searchDemo.readIndexStates())).toEqual([]);
    const left = await page.evaluate(async () => {
      const open = indexedDB.open('reader-library');
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const count = open.result.transaction('search').objectStore('search').count();
      await new Promise((resolve) => { count.onsuccess = resolve; });
      return count.result;
    });
    expect(left).toBe(0);
  });

  test('answers within half a second in a library of 50 novels, without holding up the typing', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.searchDemo.addIndexed(50, 280));
    await page.reload();
    await page.waitForFunction(() => 'searchDemo' in window);
    await page.evaluate(() => window.searchDemo.measure('warm'));
    const times: number[] = [];
    for (const query of ['ba', 'the', '"of the"', 'mo the', 'ba re the']) {
      const { ms, total } = await page.evaluate((text) => window.searchDemo.measure(text), query);
      expect(total).toBeGreaterThan(0);
      times.push(ms);
    }
    test.info().annotations.push({ type: 'ms', description: times.map(Math.round).join(', ') });
    expect(Math.max(...times)).toBeLessThan(500);

    await page.evaluate(() => {
      const long: number[] = [];
      new PerformanceObserver((list) => long.push(...list.getEntries().map(({ duration }) => duration))).observe({ type: 'longtask' });
      Object.assign(window, { long });
    });
    await field(page).pressSequentially('the and bade', { delay: 60 });
    await expect(page.locator('.search-book').first()).toBeVisible();
    const longest = await page.evaluate(() => Math.max(0, ...(window as unknown as { long: number[] }).long));
    expect(longest).toBeLessThan(200);
  });
});

test.describe('in two tabs', () => {
  /** How often the page asked its worker to go through all books. */
  const searches = (page: Page) => page.evaluate(() => (window as unknown as { searches: number }).searches);

  /** The other tab, which changes the indexes. */
  async function openBoth(page: Page, context: BrowserContext) {
    await page.addInitScript(() => {
      const counter = Object.assign(window, { searches: 0 });
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: { kind?: string } | null, options?: object) {
        if (message?.kind === 'library') counter.searches += 1;
        post.call(this, message, options);
      };
    });
    const other = await context.newPage();
    await open(other);
    return other;
  }

  test('results follow many books that another tab makes searchable, and nothing moves', async ({ page, context }) => {
    await page.setViewportSize({ width: 1000, height: 420 });
    const other = await openBoth(page, context);
    const add = (id: string, pages: number) => other.evaluate(async ({ id, pages, text }) => {
      await window.searchDemo.addBook(id, `${id}.pdf`, pages, text);
      await window.searchDemo.updateSearchIndex(id);
    }, { id, pages, text: sentence });
    await add('first', 40);
    await add('second', 10);
    await open(page);
    await field(page).fill('zebracorn');
    await page.getByRole('button', { name: 'Show all 8 in this book' }).click();
    await expect(hits(page)).toHaveCount(10);
    const chosen = hits(page).nth(8);
    await expect(chosen).toContainText('Page 3');
    await chosen.scrollIntoViewIfNeeded();
    await chosen.focus();
    const before = (await chosen.boundingBox())!;
    const asked = await searches(page);

    // Each of them has more matches than the second book, so a new search alone would put them above it.
    const start = Date.now();
    for (let count = 0; count < 12; count += 1) await add(`book${count}`, 20);
    await expect(page.getByRole('status').filter({ hasText: '58 results in 14 books' })).toBeVisible({ timeout: 20_000 });
    await expect(chosen).toBeFocused();
    expect(await chosen.boundingBox()).toEqual(before);
    await expect(page.getByRole('heading', { level: 3 }).nth(1)).toHaveText('second');
    // At once, then every three seconds, and once more after the last.
    expect(await searches(page) - asked).toBeLessThanOrEqual(2 + Math.ceil((Date.now() - start) / 3000));

    await other.evaluate(() => window.searchDemo.deleteIndexes());
    await expect(page.getByRole('status').filter({ hasText: 'No results' })).toBeVisible();
    await other.evaluate(() => window.searchDemo.updateAllSearchIndexes());
    await expect(page.getByRole('status').filter({ hasText: '58 results in 14 books' })).toBeVisible({ timeout: 20_000 });
  });

  test('the open book can be searched as soon as another tab has made its index', async ({ page, context }) => {
    const other = await openBoth(page, context);
    await open(page);
    await page.evaluate(() => window.searchDemo.open(null, 'one'));
    // Not before both libraries were opened, because each of them would make the index.
    await other.evaluate((text) => window.searchDemo.addBook('one', 'First.pdf', 20, text), sentence);
    await field(page).fill('zebracorn');
    await expect(page.getByText('This book cannot be searched yet.')).toBeVisible();
    await other.evaluate(() => window.searchDemo.updateSearchIndex('one'));
    await expect(hits(page)).toHaveCount(4);
    // More pages were read, and the index was built again.
    await other.evaluate(async (text) => {
      await window.searchDemo.addBook('one', 'First.pdf', 30, text);
      await window.searchDemo.updateSearchIndex('one');
    }, sentence);
    await expect(hits(page)).toHaveCount(6);
  });
});

test.describe('in the open book', () => {
  async function openBook(page: Page) {
    await open(page);
    await page.evaluate((text) => {
      window.searchDemo.open(window.searchDemo.documentOf(40, text));
    }, sentence);
    await expect(field(page)).toBeFocused();
  }
  const place = (page: Page) => page.evaluate(() => window.searchDemo.places.map(({ locator }) => locator.source[0]?.pageIndex));

  test('goes from result to result with the keyboard', async ({ page }) => {
    await openBook(page);
    await page.keyboard.type('zebracorn');
    await expect(page.getByRole('status')).toHaveText('8 results');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('2 of 8');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('status')).toHaveText('8 of 8');
    expect(await place(page)).toEqual([2, 7, 2, 37]);
    await expect(page.locator('.search-hit[aria-current]')).toBeInViewport();

    await page.getByRole('button', { name: 'Next result' }).click();
    await expect(page.getByRole('status')).toHaveText('1 of 8');
    await field(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(hits(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(hits(page).nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(field(page)).toBeFocused();
  });

  test('leads to places that the reader can find in the same document', async ({ page }) => {
    await open(page);
    const statuses = await page.evaluate(async (text) => {
      const document = window.searchDemo.documentOf(40, text);
      window.searchDemo.open(document);
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      const input = window.document.querySelector<HTMLInputElement>('[type=search]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'officially closed');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      while (!window.document.querySelector('.search-hit')) await new Promise((resolve) => { setTimeout(resolve, 50); });
      for (const hit of window.document.querySelectorAll<HTMLElement>('.search-hit')) hit.click();
      return window.searchDemo.places.map(({ locator }) => window.searchDemo.resolve(document, locator).status);
    }, sentence);
    expect(statuses).toEqual(Array.from({ length: 8 }, () => 'verified'));
  });

  test('uses the stored index while the text is not there', async ({ page }) => {
    await open(page);
    await page.evaluate(async (text) => {
      await window.searchDemo.addBook('one', 'First.pdf', 20, text);
      window.searchDemo.open(null, 'one');
    }, sentence);
    await field(page).fill('zebracorn');
    await expect(page.getByText('This book cannot be searched yet.')).toBeVisible();
    await page.evaluate(() => window.searchDemo.updateSearchIndex('one'));
    await field(page).fill('zebracorn café');
    await expect(hits(page)).toHaveCount(4);
  });

  test('fits a narrow panel and says what is not searched', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openBook(page);
    await field(page).fill('the');
    await expect(hits(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await field(page).fill('?!');
    await expect(page.getByText('Type at least one letter or number.')).toBeVisible();
  });
});
