import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import type { Page, Request } from '@playwright/test';
import { fixture, openEmptyLibrary, openPdf, pageStatus, shardOf, showBook, stage } from './reader-page';

const shards = '**/dictionary/en/shards/*.bin';

const notHere = 'The dictionary is not on this device yet';

/** Opens the dictionary as somebody who has said yes to looking words up online. */
async function open(page: Page, { isAllowed = true } = {}) {
  await page.goto('/app#dictionary');
  await expect(page.getByRole('heading', { name: 'Dictionary', level: 2 })).toBeVisible();
  if (!isAllowed) return;
  await lookUp(page, 'river');
  await page.getByRole('button', { name: 'Look up online from now on' }).click();
  await expect(page.getByRole('heading', { name: notHere })).toHaveCount(0);
  await expect(headword(page, 'river')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dictionary', level: 2 })).toBeVisible();
}

async function lookUp(page: Page, word: string) {
  await page.getByLabel('Word', { exact: true }).fill(word);
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
}

const headword = (page: Page, name: string) => page.getByRole('heading', { name, level: 3, exact: true });

test('shows definitions by part of speech, the base form and the licence', async ({ page }) => {
  await open(page);
  await lookUp(page, 'ran');
  await expect(headword(page, 'run')).toBeVisible();
  await expect(page.getByText('Base form of “ran”')).toBeVisible();
  await expect(page.getByRole('heading', { level: 4 })).toHaveText(['verb']);
  await expect(page.getByText('move fast by using one\'s feet')).toBeVisible();
  await expect(page.getByText('WordNet 3.1, copyright 2011 by Princeton University', { exact: false })).toBeVisible();

  await lookUp(page, 'better');
  await expect(headword(page, 'better')).toBeVisible();
  await page.getByRole('navigation', { name: 'Entries on this page' }).getByRole('button', { name: 'good' }).click();
  await expect(headword(page, 'good')).toBeFocused();
  await expect(headword(page, 'good')).toBeInViewport();

  await lookUp(page, 'children’s');
  await expect(headword(page, 'child')).toBeVisible();

  await page.getByRole('link', { name: 'Read the full licence' }).click();
  await expect(page.getByText('Creative Commons Attribution 4.0 International', { exact: false }).first()).toBeVisible();
});

test('explains a word without an entry apart from a missing dictionary', async ({ page }) => {
  await open(page);
  await lookUp(page, 'brillig');
  await expect(headword(page, 'No entry for “brillig”')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  await lookUp(page, 'because');
  await expect(headword(page, '“because” is a grammar word')).toBeVisible();
});

test('says there is no word when the input has no letters', async ({ page }) => {
  await open(page);
  for (const input of ['😀', '“…”', '?!']) {
    await lookUp(page, input);
    await expect(headword(page, 'There is no word to look up')).toBeVisible();
    await expect(page.getByText('No entry for')).toHaveCount(0);
    await lookUp(page, 'tree');
    await expect(headword(page, 'tree')).toBeVisible();
  }
});

test('reports a missing pack and recovers on retry', async ({ page }) => {
  await open(page);
  await page.route('**/dictionary/en/**', (route) => route.fulfill({ status: 404, body: 'Not found' }));
  await page.reload();
  await lookUp(page, 'tree');
  await expect(headword(page, 'The dictionary is not available here')).toBeVisible();
  await expect(page.getByText('missing from this copy of the app')).toBeVisible();

  await page.unroute('**/dictionary/en/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(headword(page, 'tree')).toBeVisible();
  await expect(page.getByLabel('Word', { exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Read the full licence' })).toBeVisible();
});

test('reports a pack that cannot be reached', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('link', { name: 'Read the full licence' })).toBeVisible();
  await page.route(shards, (route) => route.abort('internetdisconnected'));
  await lookUp(page, 'tree');
  await expect(page.getByText('could not be downloaded')).toBeVisible();
});

test('shows nothing from a damaged shard', async ({ page }) => {
  const forged = gzipSync(`\n"tree"\t${JSON.stringify({ e: [['tree', 'n', [['forged definition', [], []]]]] })}`);
  await open(page);
  await page.route(shards, (route) => route.fulfill({ body: forged, contentType: 'application/octet-stream' }));
  await lookUp(page, 'tree');
  await expect(headword(page, 'The dictionary files are damaged')).toBeVisible();
  await expect(page.getByText('forged definition')).toHaveCount(0);

  await page.unroute(shards);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(headword(page, 'tree')).toBeVisible();
});

test('does not get the same damaged copy from the browser cache when trying again', async ({ page }) => {
  let requests = 0;
  await open(page);
  // Kept for a year by the browser, as the content hash in the address allows.
  await page.route(shards, async (route) => {
    requests += 1;
    if (requests > 1) return route.continue();
    return route.fulfill({
      body: 'damaged', contentType: 'application/octet-stream',
      headers: { 'cache-control': 'public, max-age=31536000, immutable' },
    });
  });
  await lookUp(page, 'tree');
  await expect(headword(page, 'The dictionary files are damaged')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(headword(page, 'tree')).toBeVisible();
  expect(requests).toBe(2);
});

test('requests only its own pack files and never sends the word', async ({ page, baseURL }) => {
  const requests: string[] = [];
  await open(page);
  await expect(page.getByRole('link', { name: 'Read the full licence' })).toBeVisible();
  page.on('request', (request) => requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`));
  for (const word of ['lighthouse', 'whispering', 'qwertyish']) {
    await lookUp(page, word);
    await expect(page.locator('.dictionary h3').first()).toContainText(word === 'whispering' ? 'whisper' : word);
  }
  expect(requests.length).toBeGreaterThan(0);
  const shardUrl = new RegExp(`^GET ${baseURL}/dictionary/en/shards/\\d{3}-[0-9a-f]{8}\\.bin $`);
  for (const request of requests) expect(request).toMatch(shardUrl);
});

test('asks before the first lookup, and until then sends nothing that hints at the word', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/shards/')) requests.push(request.url()); });
  await open(page, { isAllowed: false });
  await lookUp(page, 'lighthouse');
  await expect(page.getByRole('heading', { name: notHere })).toBeVisible();
  await expect(page.getByText('That hints at what you are reading.')).toBeVisible();
  await expect(page.locator('.dictionary').getByRole('status')).toHaveText(`${notHere}.`);
  expect(requests).toEqual([]);

  // The answer is kept, and can be taken back in the settings.
  await page.getByRole('button', { name: 'Look up online from now on' }).click();
  await expect(headword(page, 'lighthouse')).toBeVisible();
  expect(requests).toHaveLength(1);
  await page.reload();
  await lookUp(page, 'mountain');
  await expect(headword(page, 'mountain')).toBeVisible();
  await page.goto('/app#settings/packs');
  await page.getByRole('checkbox', { name: 'Look up words online while the dictionary is not saved' }).uncheck();
  await page.goto('/app#dictionary');
  await page.reload();
  await lookUp(page, 'forest');
  await expect(page.getByRole('heading', { name: notHere })).toBeVisible();
});

test('saves the dictionary first, and then needs no request at all', async ({ page, context }) => {
  test.setTimeout(60_000);
  await open(page, { isAllowed: false });
  await lookUp(page, 'lighthouse');
  await page.getByRole('button', { name: 'Save the dictionary (9.4 MB)' }).click();
  await expect(headword(page, 'lighthouse')).toBeVisible({ timeout: 30_000 });
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await context.setOffline(true);
  await lookUp(page, 'mountain');
  await expect(headword(page, 'mountain')).toBeVisible();
  expect(requests).toEqual([]);
  await context.setOffline(false);

  // A damaged file is found by its hash and replaced.
  await page.evaluate(async () => {
    const name = (await caches.keys()).find((each) => each.startsWith('reader-pack-dictionary'))!;
    const cache = await caches.open(name);
    const [file] = (await cache.keys()).filter(({ url }) => url.includes('/shards/'));
    await cache.put(file!, new Response('damaged'));
  });
  await page.goto('/app#settings/packs');
  await expect(page.locator('.packs-state').first()).toHaveText('On this device');
  await page.getByRole('button', { name: 'Check and repair' }).click();
  await expect(page.getByText('1 damaged file was replaced.')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.packs-state').first()).toHaveText('Not on this device');
  expect(await page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('reader-pack')))).toEqual([]);
});

/** Damages the saved files of the pack, or only the one with this word. */
async function damagePack(page: Page, path = '/shards/') {
  await page.evaluate(async (wanted) => {
    const name = (await caches.keys()).find((each) => each.startsWith('reader-pack-dictionary'))!;
    const cache = await caches.open(name);
    for (const file of await cache.keys()) if (file.url.includes(wanted)) await cache.put(file, new Response('damaged'));
  }, path);
}

test('a saved file that is damaged is never asked for alone without a yes', async ({ page }) => {
  test.setTimeout(90_000);
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/shards/')) requests.push(new URL(request.url()).pathname); });
  await open(page, { isAllowed: false });
  await lookUp(page, 'lighthouse');
  await page.getByRole('button', { name: /^Save the dictionary/ }).click();
  await expect(headword(page, 'lighthouse')).toBeVisible({ timeout: 30_000 });
  const all = new Set(requests).size;
  await damagePack(page, shardOf('mountain'));
  requests.length = 0;
  await page.reload();
  await lookUp(page, 'mountain');
  await expect(headword(page, 'The dictionary files are damaged')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  expect(requests).toEqual([]);

  // In a book it is the same.
  await page.setViewportSize({ width: 360, height: 740 });
  await openEmptyLibrary(page);
  await damagePack(page);
  await openPdf(page, fixture('novel.pdf'));
  await showBook(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  const word = await selectWord(page);
  await page.getByRole('button', { name: 'Define' }).click();
  const card = page.getByRole('dialog', { name: word });
  await expect(card.getByRole('heading', { name: 'The dictionary files are damaged' })).toBeVisible();
  expect(requests).toEqual([]);

  // All of it is saved again, so that no request stands out.
  await page.goto('/app#dictionary');
  await lookUp(page, 'mountain');
  await page.getByRole('button', { name: /^Save the dictionary again/ }).click();
  await expect(headword(page, 'mountain')).toBeVisible({ timeout: 30_000 });
  expect(new Set(requests).size).toBe(all);
  requests.length = 0;
  await lookUp(page, 'lighthouse');
  await expect(headword(page, 'lighthouse')).toBeVisible();

  await page.goto('/app#settings/packs');
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.packs-state').first()).toHaveText('Not on this device');
  await page.goto('/app#dictionary');
  await page.reload();
  await lookUp(page, 'mountain');
  await expect(page.getByRole('heading', { name: notHere })).toBeVisible();
  expect(requests).toEqual([]);
});

test('trying again is no yes', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/shards/')) requests.push(request.url()); });
  await page.route('**/dictionary/en/manifest.json', (route) => route.abort('internetdisconnected'));
  await open(page, { isAllowed: false });
  await lookUp(page, 'tree');
  await expect(headword(page, 'The dictionary is not available here')).toBeVisible();
  await page.unroute('**/dictionary/en/manifest.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: notHere })).toBeVisible();
  expect(requests).toEqual([]);
});

test('goes on with a download that was interrupted', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, { isAllowed: false });
  let served = 0;
  await page.route(shards, (route) => { served += 1; return served > 40 ? route.abort('internetdisconnected') : route.continue(); });
  await lookUp(page, 'lighthouse');
  await page.getByRole('button', { name: /^Save the dictionary/ }).click();
  await expect(page.getByText('What arrived is kept.')).toBeVisible({ timeout: 20_000 });
  await page.unroute(shards);
  // Half a dictionary is no yes either.
  await page.reload();
  let asked = 0;
  const count = (request: Request) => { if (request.url().includes('/shards/')) asked += 1; };
  page.on('request', count);
  await lookUp(page, 'zebra');
  await expect(page.getByRole('heading', { name: notHere })).toBeVisible();
  expect(asked).toBe(0);
  page.off('request', count);
  await lookUp(page, 'lighthouse');
  let more = 0;
  page.on('request', (request) => { if (request.url().includes('/shards/')) more += 1; });
  await page.getByRole('button', { name: /^Save the dictionary/ }).click();
  await expect(headword(page, 'lighthouse')).toBeVisible({ timeout: 30_000 });
  expect(more).toBeLessThan(210);
});

test('works from the keyboard and announces the result', async ({ page }) => {
  await open(page);
  const input = page.getByLabel('Word', { exact: true });
  await input.focus();
  await page.keyboard.type('run');
  await page.keyboard.press('Enter');
  await expect(page.locator('.dictionary').getByRole('status')).toHaveText(/^\d+ senses under run\.$/);
  await expect(input).toBeFocused();

  const more = page.getByRole('button', { name: /^Show all \d+ noun senses of run$/ });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  const fewer = page.getByRole('button', { name: 'Show fewer noun senses of run' });
  await expect(fewer).toBeFocused();
  await expect(fewer).toHaveAttribute('aria-expanded', 'true');
});

test('fits a 360 pixel screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  for (const word of ['run', 'blood-oxygenation level dependent functional magnetic resonance imaging']) {
    await lookUp(page, word);
    await expect(headword(page, word)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test('ships every pack file below the host limit', async ({ request }) => {
  const folder = new URL('../apps/web/public/dictionary/en/shards/', import.meta.url);
  const names = await readdir(folder);
  expect(names.length).toBeGreaterThan(100);
  for (const name of names) expect((await readFile(new URL(name, folder))).length).toBeLessThan(1024 * 1024);
  const served = await request.get(`/dictionary/en/shards/${names[0]}`);
  expect(served.headers()['content-encoding']).toBeUndefined();
  expect(await served.body()).toEqual(await readFile(new URL(names[0] ?? '', folder)));
});

test('explains a word that was selected in a book, and opens the dictionary with it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openEmptyLibrary(page);
  await openPdf(page, fixture('novel.pdf'));
  await showBook(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
  const word = await selectWord(page);
  await page.getByRole('button', { name: 'Define' }).click();
  const card = page.getByRole('dialog', { name: word });
  await expect(card).toBeFocused();
  await expect(card.getByRole('heading', { name: notHere })).toBeVisible();
  await card.getByRole('button', { name: 'Look up online from now on' }).click();
  await expect(card.getByRole('listitem').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await card.getByRole('button', { name: 'Open in the dictionary' }).click();
  await expect(page.getByLabel('Word', { exact: true })).toHaveValue(word);
});

/** Double-clicks the first long word of the page that is shown. */
async function selectWord(page: Page) {
  const place = await stage(page).evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const found = /\b[a-z]{6,}\b/.exec(walker.currentNode.textContent ?? '');
      if (!found) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, found.index);
      range.setEnd(walker.currentNode, found.index + found[0].length);
      const { x, y, width, height } = range.getBoundingClientRect();
      if (width > 0 && x > 0 && x + width < window.innerWidth) return { word: found[0], x: x + width / 2, y: y + height / 2 };
    }
    throw new Error('The page has no long word.');
  });
  await page.mouse.dblclick(place.x, place.y);
  return place.word;
}
