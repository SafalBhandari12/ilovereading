import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ReadingCoverage, ReadingSession } from '../apps/web/src/storage/library-records.ts';
import { bookId, open, seed, serve, stored, storedBook } from './notes-demo';

// Reading time and pages read on the demo page, with a clock that the test moves.
test.describe.configure({ timeout: 60_000 });
test.use({ timezoneId: 'Europe/Berlin', locale: 'en-GB' });

let server: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => { server = await serve(test.info(), 'progress'); });
test.afterAll(() => server?.close());

const reader = `#reader/${bookId}`;
const minute = 60_000;
const books = [storedBook(bookId, 'A walk along the river.pdf'), storedBook('book-2', 'Harbours.pdf')];
const sessions = async (page: Page) => (await stored<ReadingSession>(page, 'sessions')).sort((a, b) => a.startedAt - b.startedAt);
const total = async (page: Page) => (await sessions(page)).reduce((sum, { activeMs }) => sum + activeMs, 0);
const minutes = async (page: Page) => Math.round(await total(page) / 6000) / 10;

async function read(page: Page, time: string, hash = reader) {
  await page.clock.install({ time });
  await seed(page, server.url, hash, { books });
}

/** Reads for a while and touches the page now and then. */
async function readFor(page: Page, ms: number) {
  for (let passed = 0; passed < ms; passed += minute) {
    await page.mouse.move(100 + (passed / minute) % 50, 300);
    await page.clock.runFor(Math.min(minute, ms - passed));
  }
}

const setVisible = (page: Page, state: 'visible' | 'hidden') => page.evaluate((value) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

/** The lock goes from tab to tab in real time, so the clocks of the test have to wait for it. */
async function expectToCount(page: Page, other: Page) {
  const isCounting = (tab: Page) => tab.evaluate(() => navigator.locks.request('who-am-i', async () => {
    const { held = [] } = await navigator.locks.query();
    const clientOf = (name: string) => held.find((lock) => lock.name === name)?.clientId;
    return clientOf('reader-reading-time') === clientOf('who-am-i');
  }));
  await expect.poll(() => isCounting(page)).toBe(true);
  await expect.poll(() => isCounting(other)).toBe(false);
}

test('counts while the book is shown and used', async ({ page }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await readFor(page, 3 * minute);
  // Saved without closing anything.
  await expect.poll(() => minutes(page)).toBeCloseTo(3, 0);

  await setVisible(page, 'hidden');
  await expect.poll(() => minutes(page)).toBeCloseTo(3, 0);
  await page.clock.runFor(4 * minute);
  await setVisible(page, 'visible');
  await readFor(page, minute);
  await page.getByRole('link', { name: 'Statistics' }).click();
  await page.clock.runFor(4 * minute);
  await page.getByRole('link', { name: 'Book' }).click();
  await readFor(page, minute);
  await setVisible(page, 'hidden');
  await expect.poll(() => minutes(page)).toBeCloseTo(5, 0);
  // Pauses of a few minutes do not split a session.
  const [session, ...others] = await sessions(page);
  expect(others).toEqual([]);
  expect(session).toMatchObject({ bookId, localDate: '2026-12-26', timeZone: 'Europe/Berlin' });
  expect(session!.endedAt - session!.startedAt).toBeGreaterThan(12 * minute);
});

test('stops when nobody touches the page, and after a sleep', async ({ page }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await page.mouse.move(100, 300);
  await page.clock.runFor(20 * minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(5, 0);
  await page.mouse.move(120, 320);
  await page.clock.runFor(minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(6, 0);
  // Closing the lid: the clock jumps, and timers fire once.
  await page.clock.fastForward('08:00:00');
  await page.clock.runFor(minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(6, 0);
  await page.mouse.move(140, 340);
  await page.clock.runFor(minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(7, 0);
  expect((await sessions(page)).length).toBeGreaterThan(1);
});

test('uses the idle time that was chosen', async ({ page }) => {
  await read(page, '2026-12-26T10:00:00+01:00', '#stats');
  await page.getByText('How this is counted').click();
  await page.getByLabel('Stop counting when nothing was touched for').selectOption('1 minute');
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await page.goto('about:blank');
  await open(page, server.url, reader);
  await page.mouse.move(100, 300);
  await page.clock.runFor(10 * minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(1, 0);
});

test('splits a session at midnight', async ({ page }) => {
  await read(page, '2026-12-26T23:57:00+01:00');
  await readFor(page, 6 * minute);
  await setVisible(page, 'hidden');
  await expect.poll(async () => (await sessions(page)).map(({ localDate, activeMs }) => [localDate, Math.round(activeMs / minute)]))
    .toEqual([['2026-12-26', 3], ['2026-12-27', 3]]);
  const [before, after] = await sessions(page);
  expect(before!.endedAt).toBe(Date.parse('2026-12-27T00:00:00+01:00'));
  expect(after!.startedAt).toBe(before!.endedAt);
});

test('never counts the same time in two tabs', async ({ page, context }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await readFor(page, minute);
  const other = await context.newPage();
  // The clock belongs to the context, so it moves both tabs at once.
  await open(other, server.url, '#reader/book-2');
  // The new tab was used last, so the first one has stopped although both are visible.
  await other.mouse.move(100, 300);
  await expectToCount(other, page);
  await expect.poll(() => minutes(page)).toBeCloseTo(1, 0);
  await page.clock.runFor(2 * minute);
  await expect.poll(() => minutes(page)).toBeCloseTo(3, 0);
  const byBook = async (id: string) => (await sessions(page)).filter((session) => session.bookId === id).reduce((sum, { activeMs }) => sum + activeMs, 0) / minute;
  expect(await byBook(bookId)).toBeCloseTo(1, 0);
  expect(await byBook('book-2')).toBeCloseTo(2, 0);

  // Using the first one again takes the counting back. Closing a tab frees it.
  await page.mouse.move(200, 300);
  await expectToCount(page, other);
  await page.clock.runFor(minute);
  await expect.poll(() => byBook(bookId)).toBeCloseTo(2, 0);
  expect(await byBook('book-2')).toBeCloseTo(2, 0);
  await other.close();
});

test('forgets what is not stored yet when the history is deleted in another tab', async ({ page, context }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await readFor(page, minute);
  // Less than the time after which it is stored.
  await page.clock.runFor(20_000);
  const other = await context.newPage();
  await open(other, server.url, '#stats');
  await other.getByRole('button', { name: 'Delete history of A walk along the river' }).click();
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(other.getByRole('status').filter({ hasText: 'The history of A walk along the river was deleted.' })).toBeVisible();
  await setVisible(page, 'hidden');
  await setVisible(page, 'visible');
  // Reading goes on and counts from here.
  await page.mouse.move(150, 300);
  await expectToCount(page, other);
  await readFor(page, minute);
  await setVisible(page, 'hidden');
  await expect.poll(() => minutes(page)).toBeCloseTo(1, 0);
  expect(await total(page)).toBeLessThan(minute + 5000);
});

test('counts pages that were read, not pages that were passed', async ({ page }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await page.clock.runFor(15_000);
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.clock.runFor(1000);
  await page.getByRole('button', { name: 'Last page' }).click();
  await page.clock.runFor(20_000);
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByText('2 of 10 pages read')).toBeVisible();
  await expect(page.getByText('Finished', { exact: true })).toBeHidden();
  expect((await stored<ReadingCoverage>(page, 'coverage'))[0]).toMatchObject({ pages: [[0, 1], [9, 10]], pageCount: 10, chapters: [[0, 3], [3, 10]] });

  await page.getByRole('link', { name: 'Book' }).click();
  for (let count = 0; count < 9; count += 1) {
    await page.clock.runFor(10_000);
    await page.getByRole('button', { name: 'Previous page' }).click();
  }
  await page.clock.runFor(10_000);
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByText('10 of 10 pages read')).toBeVisible();
  await expect(page.getByText('2 of 2 chapters read')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Finished books' }).getByRole('link', { name: 'A walk along the river' })).toBeVisible();
});

test('says so when the time could not be saved, and saves it later', async ({ page }) => {
  await read(page, '2026-12-26T10:00:00+01:00');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    Object.assign(window, { repair: () => { IDBObjectStore.prototype.put = put; } });
  });
  await readFor(page, minute);
  await expect(page.getByRole('alert')).toContainText('Your reading time could not be saved.');
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await readFor(page, minute);
  await expect(page.getByRole('alert')).toBeHidden();
  await expect.poll(() => minutes(page)).toBeCloseTo(2, 0);
});

test.describe('statistics', () => {
  const session = (id: string, book: string, day: string, count: number) => ({
    id, bookId: book, startedAt: Date.parse(`${day}T20:00:00+01:00`), endedAt: Date.parse(`${day}T20:00:00+01:00`) + count * minute,
    activeMs: count * minute, localDate: day, timeZone: 'Europe/Berlin',
  });

  test('show totals, days, books and sessions, and delete them', async ({ page }) => {
    await page.clock.install({ time: '2026-12-26T21:00:00+01:00' });
    await seed(page, server.url, '#stats', {
      books,
      sessions: [session('a', bookId, '2026-12-26', 20), session('b', 'book-2', '2026-12-24', 70), session('c', bookId, '2026-12-01', 5)],
      coverage: [{ bookId, pages: [[0, 5]], pageCount: 10, updatedAt: 1 }],
      details: [{ bookId: 'book-2', title: 'Old harbours', status: 'finished' }],
    });
    const tiles = page.locator('.stats-tiles');
    await expect(tiles).toContainText('Today20 min');
    await expect(tiles).toContainText('This week1 h 30 min');
    await expect(tiles).toContainText('All time1 h 35 min');
    await expect(page.getByRole('img', { name: /Bar chart of reading time in the last 14 days, 1 h 30 min in all/ })).toBeVisible();
    await page.getByText('Show as a table').click();
    await expect(page.getByRole('row', { name: /Thursday, December 24, 2026/ })).toContainText('1 h 10 min');
    await page.getByLabel('Days to show').selectOption('Last 30 days');
    await expect(page.locator('.stats-details').first().getByRole('row')).toHaveCount(31);
    await expect(page.getByRole('region', { name: 'Finished books' })).toContainText('Old harbours');
    await expect(page.getByRole('region', { name: 'Finished books' })).toContainText('set by you');

    await page.getByRole('button', { name: 'Delete history of A walk along the river' }).click();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await sessions(page)).toHaveLength(3);
    await page.getByRole('button', { name: 'Delete history of A walk along the river' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'The history of A walk along the river was deleted.' })).toBeVisible();
    expect((await sessions(page)).map(({ id }) => id)).toEqual(['b']);
    expect(await stored(page, 'coverage')).toEqual([]);

    await page.getByRole('button', { name: 'Delete all history' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'All history was deleted.' })).toBeVisible();
    expect(await sessions(page)).toEqual([]);
    expect(await stored(page, 'books')).toHaveLength(2);
  });

  test('say what to do when there is nothing yet', async ({ page }) => {
    await open(page, server.url, '#stats');
    await expect(page.getByRole('heading', { name: 'Nothing to show yet' })).toBeVisible();
  });

  test('fit a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page, server.url, '#stats', { books, sessions: [session('a', bookId, '2026-12-26', 20)] });
    await expect(page.locator('.stats-tiles')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});
