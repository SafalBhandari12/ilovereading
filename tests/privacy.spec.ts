import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addBook, openBook } from './library-page';
import { closePanel, marks, openPanel, pageStatus, records, selectWithMouse, settled, showWholeBook, showOriginal } from './reader-page';
import { makePdf } from './reading-pdfs';
import type { PdfPage } from './reading-pdfs';
import { builtAddresses, recordingServer } from './recording-server';
import type { Seen } from './recording-server';

test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1280, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

/** Words that stand nowhere else, so that one of them in a request can only come from the reader. */
const secret = {
  file: 'Quarrelsome Zebracorn ledger', heading: 'Vermilion Bramblewick', sentence: 'Ostrobothnian marmalade ripened', note: 'Pondskater reminder',
  query: 'marmalade', word: 'river', typed: 'lighthouse',
};
const line = (text: string, at: number) => ({ text, x: 60, y: 660 - at * 18, size: 12 });
const bookPage = (index: number): PdfPage => [
  { text: `${secret.heading} ${index + 1}`, x: 60, y: 720, size: 20, font: 'F2' },
  line(`${secret.sentence} beside the river while nobody watched the gate.`, 0),
  ...Array.from({ length: 14 }, (_, at) => line(`Line ${at + 1} of page ${index + 1} says that the ferry waited for the last passenger again.`, at + 1)),
];
const book = () => makePdf(`${secret.file}.pdf`, [0, 1, 2].map(bookPage));

/** What the wire may never carry, in any spelling that an address or a header could give it. */
async function traces(page: Page) {
  const [stored] = await records<{ id: string; fileId: string; sha256: string }>(page, 'books');
  const words = Object.values(secret).flatMap((text) => [text, ...text.split(' ')]).filter((word) => word.length > 4);
  return [...words, stored!.id, stored!.fileId, stored!.sha256].map((word) => word.toLowerCase());
}

function whole({ address, headers, body }: Seen) {
  let plain = address;
  try { plain = decodeURIComponent(address.replaceAll('+', ' ')); } catch { /* A broken address is compared as it is. */ }
  return `${address} ${plain} ${JSON.stringify(headers)} ${body}`.toLowerCase();
}

/** Every kind of use that touches the words of a book. */
async function useEverything(page: Page) {
  const path = test.info().outputPath(`${secret.file}.pdf`);
  await (await import('node:fs/promises')).writeFile(path, book().buffer);
  await addBook(page, path, `${secret.file}.pdf`);
  await openBook(page, secret.file);
  await showWholeBook(page);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(pageStatus(page)).toContainText(/Pages? 1/);

  await selectWithMouse(page, 'Ostrobothnian', 'ripened');
  await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Green' }).click();
  await marks(page).first().click();
  await page.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: 'Add note' }).click();
  const form = page.getByRole('region', { name: 'Add note' });
  await form.getByRole('textbox').fill(secret.note);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toHaveCount(0);
  await settled(page);

  const search = await openPanel(page, 'Search');
  await search.getByRole('searchbox').fill(secret.query);
  await search.getByRole('listitem').getByRole('button').first().click();
  await closePanel(search);

  await selectWithMouse(page, secret.word, secret.word);
  await page.getByRole('button', { name: 'Define' }).click();
  const card = page.getByRole('region', { name: secret.word, exact: true });
  const ask = card.getByRole('button', { name: 'Look up online from now on' });
  await expect(ask.or(card.getByText('A large natural stream', { exact: false }).first())).toBeVisible({ timeout: 20_000 });
  if (await ask.isVisible()) await ask.click();
  await expect(card.getByText(/stream/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await settled(page);

  await showOriginal(page);
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.evaluate(() => { location.hash = '#notes'; });
  await expect(page.getByText(secret.note)).toBeVisible();
  await page.getByText('Export', { exact: true }).click();
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Markdown/ }).click()]);

  await page.evaluate(() => { location.hash = '#dictionary'; });
  await page.getByLabel('Word', { exact: true }).fill(secret.typed);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: secret.typed, level: 3, exact: true })).toBeVisible();

  await page.evaluate(() => { location.hash = '#library'; });
  await page.getByRole('searchbox', { name: 'Search books' }).fill(secret.query);
  await expect(page.getByRole('main')).toContainText(secret.file);
  await page.evaluate(() => { location.hash = '#stats'; });
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible();

  await page.evaluate(() => { location.hash = '#settings/backup'; });
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a backup' }).click()]);
  expect(backup.suggestedFilename().toLowerCase()).not.toContain('zebracorn');
}

/** Without the save dialog a backup becomes a download, which a test can wait for. */
const withoutDialog = (page: Page) => page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });

function watchOutside(page: Page, origin: string) {
  const outside: string[] = [];
  page.context().on('request', (request) => {
    if (!/^(blob|data):/.test(request.url()) && new URL(request.url()).origin !== origin) outside.push(request.url());
  });
  return outside;
}

test('everything that a reader does stays on the device, apart from requests for files of the app', async ({ page, baseURL }) => {
  const server = await recordingServer(baseURL!);
  const outside = watchOutside(page, server.origin);
  await withoutDialog(page);
  await page.goto(`${server.origin}/app#library`);
  await useEverything(page);

  expect(outside).toEqual([]);
  expect(server.seen.length).toBeGreaterThan(20);
  const forbidden = await traces(page);
  const built = await builtAddresses();
  for (const request of server.seen) {
    expect(['GET', 'HEAD'], request.address).toContain(request.method);
    expect(request.body, request.address).toBe('');
    // The name of a file that does not exist could carry anything, in any spelling.
    expect(built.has(request.address), `${request.address} is a file of the build`).toBe(true);
    expect(request.headers.cookie).toBeUndefined();
    expect(request.headers.referer).toBeUndefined();
    expect(forbidden.filter((word) => whole(request).includes(word)), request.address).toEqual([]);
  }
  // Neither the address bar nor the title gives a book away to a history that is synced.
  expect(decodeURIComponent(page.url()).toLowerCase()).not.toContain('zebracorn');
  expect(await page.evaluate(() => document.cookie)).toBe('');
  await server.close();
});

test('nothing at all is asked for once the offline files are saved', async ({ page, baseURL }) => {
  const server = await recordingServer(baseURL!);
  const outside = watchOutside(page, server.origin);
  await withoutDialog(page);
  await page.goto(`${server.origin}/app#settings/offline`);
  const offline = page.getByRole('region', { name: 'Offline use' });
  await offline.getByRole('button', { name: 'Save for offline use' }).click();
  await expect(offline.getByRole('status').filter({ hasText: /^Ready to use offline\./ })).toBeVisible({ timeout: 90_000 });
  // From here the saved files answer.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.waitForTimeout(1500);
  server.seen.length = 0;

  await page.evaluate(() => { location.hash = '#library'; });
  await useEverything(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();

  expect(outside).toEqual([]);
  // The browser itself looks for a new version of the worker when a page opens. The privacy page says so.
  expect(server.seen.map(({ address }) => address).filter((address) => address !== '/reader-lab-sw.js')).toEqual([]);
  await server.close();
});
