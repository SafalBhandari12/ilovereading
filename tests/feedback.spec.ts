import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { serveFeedbackDemo } from '../apps/web/src/feedback/demo/serve.ts';
import { PROJECT_PAGE } from '../apps/web/src/feedback/project';

let demo: Awaited<ReturnType<typeof serveFeedbackDemo>>;
test.beforeAll(async () => { demo = await serveFeedbackDemo(test.info().outputPath('feedback-demo')); });
test.afterAll(() => demo?.close());

const message = (page: Page) => page.getByLabel('Your message');
const facts = (page: Page) => page.getByLabel('Facts that will be added');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** Every request that leaves the page. The form has no reason to make one. */
function watchRequests(page: Page) {
  const outside: string[] = [];
  page.context().on('request', (request) => {
    if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(new URL(demo.url).origin)) outside.push(request.url());
  });
  return outside;
}

async function openForm(page: Page) {
  await page.goto(`${demo.url}#feedback`);
  await expect(page.getByRole('heading', { name: 'Feedback' })).toBeVisible();
}

const drafts = (page: Page) => page.evaluate(async () => {
  const open = indexedDB.open('reader-library');
  await new Promise((resolve) => { open.onsuccess = resolve; });
  const request = open.result.transaction('drafts').objectStore('drafts').getAll();
  await new Promise((resolve) => { request.onsuccess = resolve; });
  open.result.close();
  return request.result as { text: string; kind?: string; diagnostics: string | null }[];
});

test('the settings lead to the form', async ({ page }) => {
  await page.goto(demo.url);
  await page.getByRole('link', { name: 'Write feedback' }).click();
  await expect(message(page)).toBeVisible();
});

test('a draft stays on the device until it is deleted', async ({ page }) => {
  const outside = watchRequests(page);
  await openForm(page);
  await page.getByLabel('Idea').check();
  await message(page).fill('A larger page number, please.');
  await expect(status(page, 'Draft saved on this device.')).toBeVisible();
  expect(await drafts(page)).toMatchObject([{ kind: 'idea', text: 'A larger page number, please.', diagnostics: null }]);

  await page.reload();
  await expect(message(page)).toHaveValue('A larger page number, please.');
  await expect(page.getByLabel('Idea')).toBeChecked();

  // Typed and left at once, before the pause after which it is saved.
  await message(page).fill('A smaller one.');
  await page.evaluate(() => { location.hash = '#settings'; });
  await expect(message(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#feedback'; });
  await expect(message(page)).toHaveValue('A smaller one.');

  await message(page).pressSequentially(' Or not');
  await button(page, 'Delete the draft').click();
  await expect(status(page, 'The draft was deleted.')).toBeVisible();
  await expect(message(page)).toHaveValue('');
  await expect(message(page)).toBeFocused();
  await page.waitForTimeout(600);
  expect(await drafts(page)).toEqual([]);
  expect(outside).toEqual([]);
});

test.describe('in two tabs', () => {
  const saved = 'Draft saved on this device.';
  const stored = async (page: Page) => (await drafts(page)).map(({ text }) => text);
  /** The form in two tabs of one browser. */
  async function openTwo(page: Page) {
    const other = await page.context().newPage();
    await openForm(page);
    await openForm(other);
    return other;
  }
  /** Holds back what this tab wants to store, so that the other one can be faster. Returns what lets it go. */
  async function holdSaving(page: Page) {
    await page.evaluate(() => {
      const later = window.setTimeout.bind(window);
      const held: (() => void)[] = [];
      window.setTimeout = ((run: () => void, wait?: number, ...rest: unknown[]) => (
        wait === 400 ? held.push(run) : later(run, wait, ...rest)
      )) as typeof window.setTimeout;
      Object.assign(window, { letGo: () => { window.setTimeout = later as typeof window.setTimeout; for (const run of held) run(); } });
    });
    return () => page.evaluate(() => (window as unknown as { letGo(): void }).letGo());
  }

  test('a draft is shown in both, and a letter in one never replaces what the other has saved', async ({ page }) => {
    const other = await openTwo(page);
    await message(page).fill('A long report, written in the first tab.');
    await expect(status(page, saved)).toBeVisible();
    await expect(message(other)).toHaveValue('A long report, written in the first tab.');
    await expect(status(other, 'changed in another tab')).toBeVisible();

    await message(other).press('End');
    await message(other).pressSequentially(' x');
    await expect(status(other, saved)).toBeVisible();
    // The first tab does not go on saying that its own words are the saved ones.
    await expect(message(page)).toHaveValue('A long report, written in the first tab. x');
    await expect(status(page, 'changed in another tab')).toBeVisible();
    await expect(status(page, saved)).toHaveCount(0);
    await page.reload();
    await expect(message(page)).toHaveValue('A long report, written in the first tab. x');
  });

  test('a deleted draft does not come back', async ({ page }) => {
    const other = await openTwo(page);
    await message(page).fill('Private words');
    await expect(message(other)).toHaveValue('Private words');
    await button(page, 'Delete the draft').click();
    await expect(status(page, 'The draft was deleted.')).toBeVisible();
    await expect(message(other)).toHaveValue('');
    await expect(status(other, 'The draft was deleted in another tab.')).toBeVisible();

    await message(other).pressSequentially('y');
    await expect(status(other, saved)).toBeVisible();
    expect(await stored(page)).toEqual(['y']);
    await expect(message(page)).toHaveValue('y');
    await expect(status(page, 'The draft was deleted.')).toHaveCount(0);
  });

  test('text of both is kept until the reader has decided', async ({ page }) => {
    const other = await openTwo(page);
    let letGo = await holdSaving(other);
    await message(other).fill('Written here');
    await message(page).fill('Written there');
    await expect(status(page, saved)).toBeVisible();
    const asks = other.getByRole('alert').filter({ hasText: 'Your text is not saved.' });
    await expect(asks).toBeVisible();
    await letGo();
    // Typing goes on, and is still not saved over the other text.
    await message(other).pressSequentially(', and more');
    await expect(asks).toBeVisible();
    await expect(status(other, saved)).toHaveCount(0);
    // Another view and back.
    await other.evaluate(() => { location.hash = '#settings'; });
    await expect(message(other)).toHaveCount(0);
    await other.evaluate(() => { location.hash = '#feedback'; });
    await expect(message(other)).toHaveValue('Written here, and more');
    await expect(asks).toBeVisible();
    expect(await stored(page)).toEqual(['Written there']);

    await button(other, 'Keep this text').click();
    await expect(status(other, saved)).toBeVisible();
    await expect(message(other)).toBeFocused();
    await expect(message(page)).toHaveValue('Written here, and more');

    letGo = await holdSaving(other);
    await message(other).fill('Second thought here');
    await message(page).fill('Second thought there');
    await expect(asks).toBeVisible();
    await button(other, 'Use the other text').click();
    await expect(message(other)).toHaveValue('Second thought there');
    await expect(asks).toHaveCount(0);
    await letGo();
    expect(await stored(page)).toEqual(['Second thought there']);
  });

  test('deleting in one asks about text that is being written in the other', async ({ page }) => {
    const other = await openTwo(page);
    await message(page).fill('First words');
    await expect(message(other)).toHaveValue('First words');
    const letGo = await holdSaving(other);
    await message(other).fill('First words, and new ones');
    await button(page, 'Delete the draft').click();
    await expect(other.getByRole('alert').filter({ hasText: 'deleted in another tab' })).toBeVisible();
    await letGo();
    expect(await stored(page)).toEqual([]);
    await button(other, 'Save this text').click();
    await expect(status(other, saved)).toBeVisible();
    expect(await stored(page)).toEqual(['First words, and new ones']);
  });

  test('without news from the other tab nothing is replaced or deleted either', async ({ page }) => {
    await page.context().addInitScript(() => { BroadcastChannel.prototype.postMessage = () => undefined; });
    const other = await openTwo(page);
    await message(page).fill('Written first');
    await expect(status(page, saved)).toBeVisible();
    await message(other).fill('x');
    await expect(other.getByRole('alert').filter({ hasText: 'Your text is not saved.' })).toBeVisible();
    expect(await stored(page)).toEqual(['Written first']);
    await button(other, 'Keep this text').click();
    await expect(status(other, saved)).toBeVisible();
    // The first tab learns of it at the latest when somebody looks at it again.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(message(page)).toHaveValue('x');
    await message(other).fill('xy');
    await expect(status(other, saved)).toBeVisible();
    await button(page, 'Delete the draft').click();
    await expect(message(page)).toHaveValue('xy');
    expect(await stored(page)).toEqual(['xy']);
  });
});

test('a long paste stays complete, and one that is too long is refused with a reason', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test fill the clipboard.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const paste = async (field: Locator, text: string) => {
    await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
    await field.press('Control+End');
    await field.press('Control+v');
  };
  await openForm(page);
  const log = `${'line of a log\n'.repeat(1800)}THE END IS THE ERROR`;
  await paste(message(page), log);
  await expect(message(page)).toHaveValue(log);
  await page.getByLabel('Add facts about this app and browser').check();
  await expect(facts(page)).toBeVisible();
  const before = await facts(page).inputValue();
  await paste(facts(page), log);
  await expect(facts(page)).toHaveValue(before + log);
  await expect(status(page, 'Draft saved on this device.')).toBeVisible();
  expect(await drafts(page)).toMatchObject([{ text: log, diagnostics: before + log }]);

  const refused = page.getByRole('alert').filter({ hasText: 'nothing was added' });
  for (const [field, value] of [[message(page), log], [facts(page), before + log]] as const) {
    await paste(field, `${'x'.repeat(100_000 - value.length)}\n`);
    await expect(refused).toContainText('would have 100,001 characters, and it takes 100,000.');
    await expect(field).toHaveValue(value);
    await field.press('y');
    await expect(refused).toHaveCount(0);
    await expect(field).toHaveValue(`${value}y`);
  }

  const download = page.waitForEvent('download');
  await button(page, 'Save as a file').click();
  const file = await readFile(await (await download).path(), 'utf8');
  expect(file).toContain(`${log}y\n\nAbout the app`);
  expect(file).toContain(`${before}${log}y\n`);
});

test('deleting the draft ends everything that belongs to it', async ({ page }) => {
  let letGo: () => void = () => undefined;
  const isHeld = new Promise<void>((resolve) => { letGo = resolve; });
  // The check of the browser waits for this file, and does not give up while the test is slow.
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window) as (...input: unknown[]) => number;
    window.setTimeout = ((run: () => void, wait?: number, ...rest: unknown[]) => later(run, wait === 2500 ? 60_000 : wait, ...rest)) as typeof window.setTimeout;
  });
  await page.route(/capability-worker/, async (route) => { await isHeld; await route.continue(); });
  await openForm(page);
  await message(page).fill('Secret words');
  await expect(status(page, 'Draft saved on this device.')).toBeVisible();
  const box = page.getByLabel('Add facts about this app and browser');
  // The check ends its worker when it has the answer, and the facts would be on the page right after that.
  const isOver = new Promise<void>((resolve) => { page.on('worker', (worker) => worker.on('close', () => resolve())); });
  await box.check();
  await expect(status(page, 'Checking this browser…')).toBeVisible();
  await button(page, 'Report it in public…').click();
  await expect(page.getByRole('link', { name: 'Open the public form' })).toBeVisible();

  await button(page, 'Delete the draft').click();
  await expect(status(page, 'The draft was deleted.')).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(page.getByRole('link', { name: 'Open the public form' })).toHaveCount(0);
  letGo();
  await isOver;
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await expect(facts(page)).toHaveCount(0);
  await message(page).fill('New');
  await expect(status(page, 'Draft saved on this device.')).toBeVisible();
  expect(await drafts(page)).toMatchObject([{ text: 'New', diagnostics: null }]);
  await expect(page.getByRole('link', { name: 'Open the public form' })).toHaveCount(0);
  await expect(button(page, 'Report it in public…')).toHaveAttribute('aria-expanded', 'false');
});

test('says so when the draft cannot be stored, and never that it is saved', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...input: Parameters<typeof put>) {
      if (this.name === 'drafts') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, input);
    };
  });
  await openForm(page);
  await message(page).fill('Lost?');
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await expect(status(page, 'saved on this device')).toHaveCount(0);
  await expect(message(page)).toHaveValue('Lost?');
});

test('facts are left out until they are wanted, shown in full, and can be edited', async ({ page, context, browserName }) => {
  // Only Chromium lets a test read the clipboard. Elsewhere it reads what the page put there.
  const canRead = browserName === 'chromium';
  if (canRead) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  else await page.addInitScript(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => { await write(text); document.documentElement.dataset.copied = text; };
  });
  await openForm(page);
  await message(page).fill('The page stays white.');
  await expect(facts(page)).toHaveCount(0);

  await page.getByLabel('Add facts about this app and browser').check();
  await expect(facts(page)).toBeVisible();
  const lines = (await facts(page).inputValue()).split('\n');
  // A complete list. A new line has to be allowed here first.
  expect(lines.map((line) => line.split(':')[0])).toEqual([
    'App version', 'Browser', 'Screen', 'Window',
    'Secure connection', 'Drawing pages', 'Text recognition', 'Offline use', 'Work in the background', 'Saving data', 'Saving files',
  ]);

  await facts(page).fill('Browser: one of them');
  await button(page, 'Copy the text').click();
  await expect(status(page, 'Copied. The app sent nothing.')).toBeVisible();
  const copied = (await page.evaluate((reads) => (reads ? navigator.clipboard.readText() : document.documentElement.dataset.copied ?? ''), canRead)).replaceAll('\r\n', '\n');
  expect(copied).toBe('Kind: Problem\n\nThe page stays white.\n\nAbout the app and the browser:\n\n```text\nBrowser: one of them\n```');
  await page.getByText('Show the whole message').click();
  await expect(page.getByLabel('The whole message')).toHaveValue(copied);

  await page.getByLabel('Add facts about this app and browser').uncheck();
  await expect(page.getByLabel('The whole message')).toHaveValue('Kind: Problem\n\nThe page stays white.');
  // The message changed, so what was said about the copy is over.
  await expect(status(page, 'Copied')).toHaveCount(0);
});

test('without the clipboard the whole message is selected', async ({ page }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await openForm(page);
  await message(page).fill('Hello');
  await button(page, 'Copy the text').click();
  await expect(status(page, 'did not allow copying')).toBeVisible();
  const whole = page.getByLabel('The whole message');
  await expect(whole).toBeFocused();
  expect(await whole.evaluate((area: HTMLTextAreaElement) => area.selectionEnd - area.selectionStart)).toBe('Kind: Problem\n\nHello'.length);
});

test('saves the text as a file', async ({ page }) => {
  await openForm(page);
  await button(page, 'Save as a file').click();
  await expect(page.getByRole('alert')).toHaveText('Write your message first.');
  await expect(message(page)).toBeFocused();

  await message(page).fill('Grüße aus dem Zug');
  const download = page.waitForEvent('download');
  await button(page, 'Save as a file').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('feedback.txt');
  expect(await readFile(await file.path(), 'utf8')).toBe('Kind: Problem\n\nGrüße aus dem Zug\n');
  await expect(status(page, 'The download was started. The app sent nothing.')).toBeVisible();
});

test('the public form opens only after a warning and a click, and gets nothing else', async ({ page, context }) => {
  const outside = watchRequests(page);
  await context.route(`${new URL(PROJECT_PAGE).origin}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Form</title>' }));
  await openForm(page);
  await message(page).fill('It stops & “hangs” #1');
  await button(page, 'Report it in public…').click();
  await expect(page.getByRole('heading', { name: 'Everybody will be able to read this' })).toBeFocused();
  await expect(page.getByText('Opening the form already gives your message to GitHub.')).toBeVisible();
  expect(outside).toEqual([]);

  await button(page, 'Cancel').click();
  await expect(button(page, 'Report it in public…')).toBeFocused();
  await button(page, 'Report it in public…').press('Enter');
  const opened = context.waitForEvent('page');
  const request = context.waitForEvent('request', (sent) => sent.url().startsWith(PROJECT_PAGE));
  await page.getByRole('link', { name: 'Open the public form' }).click();
  const form = await opened;
  await form.waitForLoadState();
  expect((await request).headers().referer).toBeUndefined();
  expect(await form.evaluate(() => window.opener)).toBeNull();
  const address = new URL(form.url());
  expect(`${address.origin}${address.pathname}`).toBe(`${PROJECT_PAGE}/issues/new`);
  expect(address.searchParams.get('body')).toBe('Kind: Problem\n\nIt stops & “hangs” #1');
  expect(outside).toHaveLength(1);
  await expect(status(page, 'The app cannot see whether you submitted it.')).toBeVisible();
});

test('a message that is too long for an address is never cut', async ({ page }) => {
  await openForm(page);
  await message(page).fill('Many words. '.repeat(600));
  await button(page, 'Report it in public…').click();
  await expect(page.getByText('Your message is too long to be filled in for you.')).toBeVisible();
  const address = new URL((await page.getByRole('link', { name: 'Open the public form' }).getAttribute('href'))!);
  expect(address.searchParams.has('body')).toBe(false);
});

test('fits a small screen, and works at 200% text size', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openForm(page);
  await message(page).fill('Small');
  await page.getByLabel('Add facts about this app and browser').check();
  await expect(facts(page)).toBeVisible();
  await button(page, 'Report it in public…').click();
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
