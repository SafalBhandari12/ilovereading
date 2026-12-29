import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { addBook, openBook } from './library-page';
import { announcement, changeRecords, choose, fixture, openEmptyLibrary, openLibrary, openPanel, records, showBook } from './reader-page';

// What one tab does to settings and to the search has to reach the others, and none may undo what another one did.
test.describe.configure({ timeout: 90_000 });

type Scene = { files: { id: string }[]; presets: { name: string; mix: { picture: string } }[]; mix: { picture: string; tint: string } };
const setting = async <T>(page: Page, id: string) => (await records<{ id: string; value: T }>(page, 'preferences')).find((each) => each.id === id)?.value;
const files = async (page: Page) => (await records<{ id: string; kind: string }>(page, 'assets')).filter(({ kind }) => kind === 'scene').map(({ id }) => id);

/** The same book in two tabs, each with a panel open. */
async function openTwice(page: Page, context: BrowserContext, panel: 'Scene' | 'Appearance') {
  await openEmptyLibrary(page);
  await addBook(page, fixture('novel.pdf'), 'novel');
  await openBook(page, /./);
  await showBook(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await showBook(other);
  return { other, here: await openPanel(page, panel), there: await openPanel(other, panel) };
}

async function addPicture(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
    canvas.getContext('2d')!.fillRect(0, 0, 400, 300);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.getByLabel('Add your own picture').setInputFiles({ name: 'my wall.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  await expect(page.getByText('was added and chosen')).toBeVisible();
}

async function savePreset(page: Page, name: string) {
  await page.getByLabel('Name for the current mix').fill(name);
  await page.locator('.scene-presets').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`“${name}” was saved.`)).toBeVisible();
}

test('presets and own pictures of one tab stay when another tab changes the scene', async ({ page, context }) => {
  const { other, there } = await openTwice(page, context, 'Scene');
  await addPicture(page);
  await savePreset(page, 'Evening');
  // The other tab shows them without a reload.
  await expect(other.locator('.scene-presets').getByRole('button', { name: 'Evening', exact: true })).toBeVisible();
  await expect(other.locator('.scene-backdrop[data-scene="own"] img[data-loaded]')).toBeVisible();
  await choose(there, 'Candle');
  await savePreset(other, 'Late');
  await expect.poll(async () => (await setting<Scene>(page, 'scene'))?.presets.map(({ name }) => name)).toEqual(['Evening', 'Late']);
  const stored = (await setting<Scene>(page, 'scene'))!;
  expect(stored.files).toHaveLength(1);
  expect(stored.mix).toMatchObject({ tint: 'candle', picture: `own:${stored.files[0]!.id}` });

  // An old file with a name is not cleared away when a book is opened.
  await changeRecords(page, 'assets', { createdAt: 0 });
  await page.reload();
  await showBook(page);
  await openPanel(page, 'Scene');
  await expect(page.locator('.scene-presets li')).toHaveCount(2);
  await expect(page.locator('.scene-backdrop[data-scene="own"] img[data-loaded]')).toBeVisible();
  expect(await files(page)).toEqual([stored.files[0]!.id]);
});

test('a picture that is removed in one tab is named by no setting of another one', async ({ page, context }) => {
  const { other } = await openTwice(page, context, 'Scene');
  await addPicture(page);
  await expect(other.getByRole('button', { name: 'Remove my wall' })).toBeVisible();
  // At the same moment one tab removes the picture and the other one keeps it in a preset.
  await other.getByLabel('Name for the current mix').fill('Wall');
  await Promise.all([
    page.getByRole('button', { name: 'Remove my wall' }).evaluate((button: HTMLElement) => button.click()),
    other.locator('.scene-presets').getByRole('button', { name: 'Save', exact: true }).evaluate((button: HTMLElement) => button.click()),
  ]);
  await expect.poll(() => files(page)).toEqual([]);
  await expect(other.locator('.scene-presets li')).toHaveCount(1);
  await expect.poll(async () => JSON.stringify(await setting(page, 'scene'))).toContain('Wall');
  expect(JSON.stringify(await setting(page, 'scene'))).not.toContain('own:');
  await expect(other.locator('.scene-backdrop')).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Remove my wall' })).toHaveCount(0);
});

test('the settings for reading follow in another tab, and none is lost', async ({ page, context }) => {
  const { other, here, there } = await openTwice(page, context, 'Appearance');
  await choose(here, 'Sepia');
  await expect(there.getByRole('radio', { name: 'Sepia', exact: true })).toBeChecked();
  await expect(other.locator('.reflow-reader')).toHaveAttribute('data-tone', 'sepia');
  await Promise.all([choose(here, 'Large'), choose(there, 'Scroll')]);
  await expect.poll(async () => JSON.stringify(await setting(page, 'reader'))).toMatch(/(?=.*"sepia")(?=.*"margins":"wide")(?=.*"scroll")/);
  await expect(here.getByRole('radio', { name: 'Scroll', exact: true })).toBeChecked();
});

test('how the library is shown follows in another tab', async ({ page, context }) => {
  await openEmptyLibrary(page);
  await addBook(page, fixture('novel.pdf'), 'novel');
  const other = await context.newPage();
  await openLibrary(other);
  const sorting = (tab: Page) => tab.getByRole('combobox', { name: 'Sort by' });
  const before = await sorting(other).inputValue();
  await sorting(page).selectOption({ label: 'Title' });
  await expect(sorting(other)).not.toHaveValue(before);
  await expect(sorting(other)).toHaveValue(await sorting(page).inputValue());
});

test('the offer of the tour goes in every tab when it was answered in one', async ({ page, context }) => {
  await openEmptyLibrary(page);
  const other = await context.newPage();
  await openLibrary(other);
  const offer = (tab: Page) => tab.locator('.tour-invite');
  await expect(offer(other)).toBeVisible();
  await offer(page).getByRole('button', { name: 'Not now' }).click();
  await expect(offer(page)).toBeHidden();
  await expect(offer(other)).toBeHidden();
});

test('a yes to online lookups that was taken back in one tab holds in all of them', async ({ page, context }) => {
  const requests: string[] = [];
  context.on('request', (request) => { if (request.url().includes('/shards/')) requests.push(request.url()); });
  await page.goto('/app#dictionary');
  const lookUp = async (word: string) => {
    await page.getByLabel('Word', { exact: true }).fill(word);
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
  };
  await lookUp('river');
  await page.getByRole('button', { name: 'Look up online from now on' }).click();
  await expect(page.getByRole('heading', { name: 'river', level: 3, exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  const other = await context.newPage();
  await other.goto('/app#settings/packs');
  const box = other.getByRole('checkbox', { name: 'Look up words online while the dictionary is not saved' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect.poll(() => setting(other, 'dictionary')).toEqual({ online: false });
  await lookUp('mountain');
  await expect(page.getByRole('heading', { name: 'The dictionary is not on this device yet' })).toBeVisible();
  expect(requests).toHaveLength(1);
});

test('a search in the library finds a book as soon as another tab has made it searchable', async ({ page, context }) => {
  await openEmptyLibrary(page);
  await addBook(page, fixture('single-column.pdf'), 'single-column');
  const other = await context.newPage();
  await openLibrary(other);
  await other.getByRole('searchbox', { name: 'Search books' }).fill('harbour');
  await expect(announcement(other, 'No results').first()).toBeVisible();
  await addBook(page, fixture('novel.pdf'), 'novel');
  await expect(other.locator('.search-hit').first()).toContainText('harbour', { timeout: 60_000, ignoreCase: true });
  await expect(other.getByText('not searchable yet')).toHaveCount(0);

  // All indexes are deleted and built again. The results come back without a word being typed.
  await page.goto('/app#settings/storage');
  await page.getByRole('button', { name: 'Build the search index again' }).click();
  await expect(page.getByText('The search index is ready.')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await records<{ part: number }>(page, 'search')).filter(({ part }) => part === 0).length).toBe(2);
  await expect(other.locator('.search-hit').first()).toBeVisible();
});
