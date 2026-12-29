import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  changeText, choose, closePanel, fixture, message, openPanel, openPdf, openSample, pageStatus, settled, showBook, shownPages, stage,
} from './reader-page';
import { backToLibrary } from './library-page';

test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1280, height: 860 }, contextOptions: { reducedMotion: 'reduce' } });

const reader = (page: Page) => page.locator('.reflow-reader');
const paragraph = (page: Page) => shownPages(page).locator('.reflow-paragraph').nth(1);
const style = (part: Locator, name: string) => part.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), name);
const choice = (panel: Locator, group: string, name: string) => panel.getByRole('group', { name: group, exact: true }).getByRole('radio', { name, exact: true });
const pick = (panel: Locator, group: string, name: string) => choice(panel, group, name).check({ force: true });

/** The stored value of one id, read and written without any app code. */
const preference = (page: Page, id: string) => page.evaluate(async (id) => {
  const open = indexedDB.open('reader-library');
  await new Promise((resolve) => { open.onsuccess = resolve; });
  const request = open.result.transaction('preferences').objectStore('preferences').get(id);
  await new Promise((resolve) => { request.onsuccess = resolve; });
  open.result.close();
  return (request.result as { value: unknown } | undefined)?.value;
}, id);
const setPreference = (page: Page, id: string, value: unknown) => page.evaluate(async ({ id, value }) => {
  const open = indexedDB.open('reader-library');
  await new Promise((resolve) => { open.onsuccess = resolve; });
  const transaction = open.result.transaction('preferences', 'readwrite');
  transaction.objectStore('preferences').put({ id, value, updatedAt: 1 });
  await new Promise((resolve) => { transaction.oncomplete = resolve; });
  open.result.close();
}, { id, value });

test('every choice shows at once and is there again after a reload', async ({ page }) => {
  await openSample(page);
  const panel = await openPanel(page, 'Appearance');
  // The panel takes room from the book, which is laid out again.
  await settled(page);
  const plain = { width: (await shownPages(page).first().boundingBox())!.width, padding: await style(shownPages(page).first(), 'padding-left') };
  await panel.getByRole('button', { name: 'Larger text' }).click();
  for (const [group, name] of [
    ['Font', 'Mono'], ['Line spacing', 'Airy'], ['Letter spacing', 'Looser'], ['Paragraphs', 'With space'], ['Alignment', 'Both sides'],
    ['Paper', 'Sepia'], ['Layout', 'One page'], ['Margins', 'Large'], ['Page width', 'Narrow'],
  ] as const) await pick(panel, group, name);
  await panel.getByRole('switch', { name: 'Paper texture' }).uncheck();

  const check = async () => {
    await settled(page);
    await expect(pageStatus(page)).toContainText(/^Page 1 of/);
    await page.keyboard.press('End');
    const text = shownPages(page).locator('.reflow-paragraph').first();
    await expect(text).toBeVisible();
    expect(await style(text, 'font-size')).toBe('20px');
    expect(await style(text, 'font-family')).toContain('monospace');
    expect(await style(text, 'line-height')).toBe('42px');
    expect(await style(text, 'letter-spacing')).toBe('1.4px');
    expect(await style(text, 'text-align')).toBe('justify');
    expect(await style(shownPages(page).first(), 'background-image')).toBe('none');
    await expect(reader(page)).toHaveAttribute('data-tone', 'sepia');
    expect((await shownPages(page).first().boundingBox())!.width).not.toBe(plain.width);
    expect(await style(shownPages(page).first(), 'padding-left')).not.toBe(plain.padding);
    await page.keyboard.press('Home');
  };
  await closePanel(panel);
  await stage(page).focus();
  await check();
  await page.reload();
  await expect(stage(page)).toBeFocused();
  await check();

  await openPanel(page, 'Appearance');
  await panel.getByRole('button', { name: 'Reset to standard' }).click();
  await expect(choice(panel, 'Font', 'Serif')).toBeChecked();
  await expect(choice(panel, 'Paper', 'Light')).toBeChecked();
  await expect.poll(() => preference(page, 'reader')).toEqual({ version: 1, settings: {} });
});

test('a book can have settings of its own, which others never see', async ({ page }) => {
  await openSample(page);
  const panel = await openPanel(page, 'Appearance');
  await pick(panel, 'Paper', 'Sepia');
  const own = panel.getByRole('switch', { name: 'This book only' });
  await own.check();
  await expect(choice(panel, 'Paper', 'Sepia')).toBeChecked();
  await pick(panel, 'Paper', 'Dark');
  await pick(panel, 'Font', 'Sans');
  await closePanel(panel);
  await page.reload();
  await expect(reader(page)).toHaveAttribute('data-tone', 'dark');
  const address = page.url();

  await backToLibrary(page);
  await openPdf(page, fixture('single-column.pdf'));
  await showBook(page);
  await expect(reader(page)).toHaveAttribute('data-tone', 'sepia');
  await openPanel(page, 'Appearance');
  await expect(own).not.toBeChecked();
  await expect(choice(panel, 'Font', 'Serif')).toBeChecked();

  await page.goto(address);
  await expect(reader(page)).toHaveAttribute('data-tone', 'dark');
  if (!await panel.isVisible()) await openPanel(page, 'Appearance');
  await panel.getByRole('button', { name: 'Reset this book' }).click();
  await expect(reader(page)).toHaveAttribute('data-tone', 'sepia');
  await expect(own).toBeChecked();
  await own.uncheck();
  await expect(choice(panel, 'Paper', 'Sepia')).toBeChecked();
});

test('own colours are checked, with a way out of what cannot be read', async ({ page }) => {
  await openSample(page);
  const panel = await openPanel(page, 'Appearance');
  await pick(panel, 'Paper', 'My colours');
  await expect(panel).toContainText(/Contrast \d+\.\d to 1\. Good to read\./);
  await panel.getByLabel('Paper colour').fill('#777777');
  await panel.getByLabel('Text colour').fill('#888888');
  await expect(panel.getByRole('status').filter({ hasText: 'Contrast' })).toContainText('This is hard to read.');
  await expect(paragraph(page)).toHaveCSS('color', 'rgb(136, 136, 136)');
  await panel.getByRole('button', { name: 'Use readable colours' }).click();
  await expect(panel).toContainText('Good to read.');

  // Dark paper gets light controls on it, whatever the app looks like.
  await panel.getByLabel('Paper colour').fill('#0b1220');
  await panel.getByLabel('Text colour').fill('#d7e0ee');
  await expect(reader(page)).toHaveAttribute('data-tone', 'dark');
  await expect(shownPages(page).first()).toHaveCSS('background-color', 'rgb(11, 18, 32)');
});

test('the paper and the theme of the app are two things', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await openSample(page);
  await changeText(page, (panel) => choose(panel, 'Dark'));
  await page.getByRole('button', { name: 'Back to library' }).click();
  await expect(page).toHaveURL(/#library$/);
  const luminance = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillStyle = getComputedStyle(document.body).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[0]!;
  });
  expect(luminance).toBeGreaterThan(200);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goBack();
  await expect(reader(page)).toHaveAttribute('data-tone', 'dark');
  await changeText(page, (panel) => choose(panel, 'Light'));
  await expect(reader(page)).toHaveAttribute('data-tone', 'light');
});

test('damaged settings cost only the values that are damaged', async ({ page }) => {
  await openSample(page);
  await setPreference(page, 'reader', { version: 9, settings: { size: 25, family: 'comic', tone: 'sepia', leading: 'wide', texture: 3 } });
  await page.reload();
  await expect(reader(page)).toHaveAttribute('data-tone', 'sepia');
  await expect(paragraph(page)).toHaveCSS('font-size', '25px');
  for (const broken of ['text', 7, null, { settings: [] }]) {
    await setPreference(page, 'reader', broken);
    await page.reload();
    await expect(stage(page)).toBeVisible();
    await expect(paragraph(page)).toHaveCSS('font-size', '18px');
  }
});

test('says when a choice could not be kept, and uses it all the same', async ({ page }) => {
  await openSample(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args) {
      if (this.name === 'preferences') throw new DOMException('Full', 'QuotaExceededError');
      return Reflect.apply(put, this, args) as IDBRequest<IDBValidKey>;
    };
  });
  await changeText(page, (panel) => choose(panel, 'Sepia'));
  await expect(reader(page)).toHaveAttribute('data-tone', 'sepia');
  await expect(page.getByRole('alert')).toContainText('This setting was not saved and lasts until you close the book.');
});

test('offers a font for dyslexia only when the device has one', async ({ page }) => {
  await openSample(page);
  const panel = await openPanel(page, 'Appearance');
  const has = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    const measure = (font: string) => {
      context.font = `40px ${font}`;
      return context.measureText('mmmiiiWWW').width;
    };
    return ['OpenDyslexic', 'Atkinson Hyperlegible', 'Atkinson Hyperlegible Next', 'Lexend', 'Comic Sans MS', 'Comic Sans', 'Trebuchet MS', 'Verdana']
      .some((name) => measure(`"${name}", monospace`) !== measure('monospace') || measure(`"${name}", serif`) !== measure('serif'));
  });
  await expect(choice(panel, 'Font', 'Dyslexia-friendly')).toHaveCount(has ? 1 : 0);
  if (!has) return;
  await pick(panel, 'Font', 'Dyslexia-friendly');
  await expect(panel).toContainText(/Uses .+, which is on this device\./);
  await expect(message(page)).toHaveText('');
});
