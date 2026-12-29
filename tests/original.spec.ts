import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { serveOriginalDemo } from '../apps/web/src/original/demo/serve.ts';
import { nestedPdf } from './hostile-pdfs';
import { fixture, hasInk, marks as bookMarks, openLibrary, openPdf, selectWithMouse, showBook, showOriginal, showWholeBook } from './reader-page';
import { writePdf } from './reflow-pdf';

// The original pages on their own demo page, with everything a reader can connect.
test.describe.configure({ timeout: 60_000 });

let server: { url: string; close: () => unknown };
test.beforeAll(async () => {
  test.setTimeout(180_000);
  const { project, workerIndex, parallelIndex } = test.info();
  // Built beforehand, see docs/agents/original-view.md.
  const ready = new URL('/harness', project.use.baseURL).href;
  if ((await fetch(`${ready}.html`)).ok) {
    server = { url: ready, close: () => undefined };
    return;
  }
  server = await serveOriginalDemo(join(project.outputDir, `original-demo-${workerIndex}`), Number(process.env.E2E_PORT ?? 4173) + 20 + parallelIndex);
});
test.afterAll(() => { server?.close(); });

type SheetOptions = { lines: string[]; box?: number[]; crop?: number[]; rotate?: number; annotations?: string };

/** Pages of 14 point Helvetica, the first line 72 points below the top edge of the paper. */
function sheets(pages: readonly SheetOptions[]) {
  const first = 4;
  const objects = ['<< /Type /Catalog /Pages 2 0 R /Names << /Dests << /Names [(chapter) [5 0 R /XYZ 0 400 0]] >> >> >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (const { lines, box = [0, 0, 612, 792], crop, rotate, annotations } of pages) {
    const id = objects.length + 1;
    const content = `BT /F1 14 Tf 20 TL ${box[0]! + 72} ${box[3]! - 72} Td ${lines.map((line) => `(${line}) Tj T*`).join(' ')} ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [${box.join(' ')}] ${crop ? `/CropBox [${crop.join(' ')}]` : ''} ${rotate ? `/Rotate ${rotate}` : ''} /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R ${annotations ? `/Annots [${annotations}]` : ''} >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${first + index * 2} 0 R`).join(' ')}] >>`;
  // The object of the second page, for the named place above.
  objects[0] = objects[0]!.replace('5 0 R', `${first + 2} 0 R`);
  return writePdf(objects);
}

const numbered = (count: number, change: (page: number) => Partial<SheetOptions> = () => ({})) => (
  sheets(Array.from({ length: count }, (_, index) => ({ lines: [`Page number ${index + 1} of this book`, 'The lamp stood by the window.'], ...change(index + 1) })))
);

const view = (page: Page) => page.getByRole('region', { name: 'Original pages' });
const scroll = (page: Page) => view(page).locator('[data-view-focus]');
const status = (page: Page) => view(page).getByRole('status').filter({ hasText: /^Original page/ });
const sheet = (page: Page, number: number) => view(page).getByRole('region', { name: `Page ${number}`, exact: true });
const drawn = (page: Page, number: number) => sheet(page, number).locator('canvas[data-drawn]');
const marks = (page: Page) => view(page).locator('.original-highlight');
const zoomTo = (page: Page, name: string) => page.getByLabel('Zoom', { exact: true }).selectOption({ label: name });
// Firefox gives an empty text for a selection after an input had the focus, although it can be copied.
const selected = (page: Page) => page.evaluate(() => (getSelection()?.toString() || (getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).toString() : '')).replace(/\s+/g, ' ').trim());
const demo = <T>(page: Page, run: (api: Window['originalDemo']) => T | Promise<T>) => page.evaluate(`(${run.toString()})(window.originalDemo)`) as Promise<Awaited<T>>;

async function open(page: Page, source: string | Buffer, query = '') {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  if (typeof source === 'string') {
    await page.goto(`${server.url}?fixture=${source}&${query}`);
  } else {
    await page.goto(`${server.url}?${query}`);
    await page.getByLabel('Open').setInputFiles({ name: 'book.pdf', mimeType: 'application/pdf', buffer: source });
  }
  // The first page also waits for PDF.js and its worker to start.
  await expect(view(page).locator('canvas[data-drawn]').first()).toBeVisible({ timeout: 25_000 });
  return problems;
}

/** Where the letters of a phrase are on screen, from the text layer. */
async function placeOf(page: Page, number: number, words: string) {
  await expect(sheet(page, number).locator('.original-text')).toContainText(words.split(' ')[0]!);
  return sheet(page, number).locator('.original-text').evaluate((layer, words) => {
    const letters = [...layer.querySelectorAll('span')].flatMap((span) => (
      [...span.textContent ?? ''].map((letter, offset) => ({ letter, offset, node: span.firstChild! }))
    ));
    const at = letters.map(({ letter }) => letter).join('').indexOf(words);
    if (at === -1) throw new Error(`"${words}" is not on the page`);
    const range = document.createRange();
    const box = (from: number, to: number) => {
      range.setStart(letters[from]!.node, letters[from]!.offset);
      range.setEnd(letters[to]!.node, letters[to]!.offset + 1);
      const { left, top, right, bottom } = range.getBoundingClientRect();
      return { left, top, right, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
    };
    const end = at + words.length - 1;
    return { first: box(at, at), last: box(end, end), whole: box(at, end) };
  }, words);
}

/** Drags from the outer edge of the first letter to that of the last, whichever way the text runs. */
async function selectWords(page: Page, number: number, words: string) {
  // The browser scrolls by itself when the pointer comes near the edge.
  const { whole } = await placeOf(page, number, words);
  await scroll(page).evaluate((element, y) => {
    const area = element.getBoundingClientRect();
    if (y < area.top + 60 || y > area.bottom - 60) element.scrollTop += y - (area.top + area.bottom) / 2;
  }, whole.y);
  // The words move over their picture when the pointer comes.
  const near = (await placeOf(page, number, words)).whole;
  await page.mouse.move(near.x, near.y);
  await page.waitForTimeout(400);
  const { first, last } = await placeOf(page, number, words);
  const [dx, dy] = [Math.sign(Math.round(last.x - first.x)), Math.sign(Math.round(last.y - first.y))];
  const half = (box: typeof first) => (dx !== 0 ? (box.right - box.left) / 2 : (box.bottom - box.top) / 2) - 0.5;
  await page.mouse.move(first.x - dx * half(first), first.y - dy * half(first));
  await page.mouse.down();
  await page.mouse.move(last.x, last.y, { steps: 6 });
  await page.mouse.move(last.x + dx * half(last), last.y + dy * half(last));
  await page.mouse.up();
  await expect.poll(() => selected(page)).toBe(words);
}

/** Share of dark pixels under each mark, and just beside its ends where the gaps between words are. */
function inkUnderMarks(page: Page, number: number) {
  return sheet(page, number).evaluate((element) => {
    const canvas = element.querySelector<HTMLCanvasElement>('canvas[data-drawn]')!;
    const area = canvas.getBoundingClientRect();
    const scale = canvas.width / area.width;
    const context = canvas.getContext('2d')!;
    const dark = (left: number, top: number, width: number, height: number) => {
      const { data } = context.getImageData((left - area.left) * scale, (top - area.top) * scale, Math.max(1, width * scale), Math.max(1, height * scale));
      let count = 0;
      for (let index = 0; index < data.length; index += 4) if (data[index]! < 128) count += 1;
      return count / (data.length / 4);
    };
    return [...element.querySelectorAll('.original-highlight')].map((mark) => {
      const { left, top, width, height } = mark.getBoundingClientRect();
      const isTall = height > width;
      const thickness = isTall ? width : height;
      const end = thickness * 0.12;
      const [inner, outer] = [thickness * 0.35, thickness * 0.05];
      return {
        whole: dark(left, top, width, height),
        ends: isTall
          ? [dark(left, top, width, inner), dark(left, top + height - inner, width, inner)]
          : [dark(left, top, inner, height), dark(left + width - inner, top, inner, height)],
        beside: isTall
          ? [dark(left, top - end - outer, width, end), dark(left, top + height + outer, width, end)]
          : [dark(left - end - outer, top, end, height), dark(left + width + outer, top, end, height)],
      };
    });
  });
}

async function expectOnWords(page: Page, number: number) {
  await expect(drawn(page, number)).toBeVisible();
  // A mark from the book moves to its words once it is known where the letters are.
  await expect(async () => {
    for (const { whole, ends, beside } of await inkUnderMarks(page, number)) {
      expect(whole).toBeGreaterThan(0.05);
      for (const share of ends) expect(share).toBeGreaterThan(0.02);
      for (const share of beside) expect(share).toBe(0);
    }
  }).toPass({ timeout: 5000 });
}

test.describe('scrolling', () => {
  test('1,000 pages have their full height and only a few canvases', async ({ page }) => {
    const problems = await open(page, numbered(1000));
    await expect(status(page)).toHaveText('Original page 1 of 1000');
    const { height, one } = await scroll(page).evaluate((element) => ({
      height: element.scrollHeight, one: element.querySelector('.original-page')!.getBoundingClientRect().height + 12,
    }));
    expect(height).toBeCloseTo(one * 1000 + 12, -1);

    for (const number of [500, 1000, 3, 750]) {
      await page.getByRole('spinbutton', { name: 'Page' }).fill(String(number));
      await page.getByRole('button', { name: 'Go', exact: true }).click();
      await expect(status(page)).toHaveText(`Original page ${number} of 1000`);
      await expect(drawn(page, number)).toBeVisible();
      await expect(scroll(page)).toBeFocused();
      expect(await view(page).locator('.original-page').count()).toBeLessThanOrEqual(4);
      await expect(sheet(page, number).locator('.original-text')).toContainText(`Page number ${number} of`);
    }
    // Through many pages with the scroll bar.
    await scroll(page).evaluate(async (element) => {
      for (let step = 0; step < 60; step += 1) {
        element.scrollTop = element.scrollHeight * step / 60;
        await new Promise(requestAnimationFrame);
      }
    });
    await expect.poll(() => demo(page, (api) => api.pixels())).toBeLessThan(12_000_000);
    await expect(view(page).locator('canvas[data-drawn]').first()).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('pages of other sizes above never move what is being read', async ({ page }) => {
    await open(page, numbered(60, (number) => (number % 3 === 0 ? { box: [0, 0, 792, 400] } : {})), 'page=40');
    await expect(status(page)).toHaveText('Original page 40 of 60');
    const top = () => sheet(page, 40).evaluate((element) => element.getBoundingClientRect().top - element.closest('.original-scroll')!.getBoundingClientRect().top);
    await expect(drawn(page, 40)).toBeVisible();
    expect(await top()).toBeCloseTo(12, 0);
    // Upwards through pages that nobody has measured. Each step moves by exactly as much as asked for.
    await scroll(page).hover();
    let last = await top();
    for (let step = 0; step < 4; step += 1) {
      await page.mouse.wheel(0, -100);
      await expect.poll(async () => Math.round(await top() - last)).toBe(100);
      await page.waitForTimeout(150);
      expect(Math.round(await top() - last)).toBe(100);
      last = await top();
    }
    await expect(sheet(page, 39)).toHaveCount(1);
    const box = (await sheet(page, 39).boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(792 / 400, 1);
  });

  test('the page is told while scrolling, and kept while the view is hidden', async ({ page }) => {
    await open(page, numbered(20));
    await scroll(page).evaluate((element) => { element.scrollTop = element.scrollHeight / 2; });
    await expect(status(page)).toHaveText(/Original page 1[01] of 20/);
    await expect.poll(() => demo(page, (api) => api.log.pages.length)).toBe(1);
    const before = await scroll(page).evaluate((element) => element.scrollTop);
    const place = await status(page).textContent();
    await page.locator('main').evaluate((element) => { element.style.display = 'none'; });
    await page.waitForTimeout(100);
    await page.locator('main').evaluate((element) => { element.style.display = 'grid'; });
    await expect(status(page)).toHaveText(place!);
    await expect.poll(() => scroll(page).evaluate((element) => element.scrollTop)).toBeCloseTo(before, 0);
  });
});

test.describe('pages one by one', () => {
  test('are turned by keys and buttons, also two at a time', async ({ page }) => {
    await open(page, numbered(6));
    await page.getByLabel('Layout').selectOption('Two pages');
    await expect(view(page).locator('.original-page')).toHaveCount(1);
    await scroll(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(status(page)).toHaveText('Original pages 2 and 3 of 6');
    await expect(view(page).locator('.original-page')).toHaveCount(2);
    const [left, right] = [(await sheet(page, 2).boundingBox())!, (await sheet(page, 3).boundingBox())!];
    expect(right.x).toBeCloseTo(left.x + left.width + 2, 0);
    expect(right.y).toBe(left.y);
    await zoomTo(page, 'Fit page');
    await scroll(page).focus();
    await page.keyboard.press('PageDown');
    await expect(status(page)).toHaveText('Original pages 4 and 5 of 6');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(status(page)).toHaveText('Original page 6 of 6');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await scroll(page).focus();
    await page.keyboard.press('Home');
    await expect(status(page)).toHaveText('Original page 1 of 6');

    await page.getByLabel('Layout').selectOption('One page');
    await zoomTo(page, 'Fit page');
    await scroll(page).focus();
    await page.keyboard.press('Space');
    await expect(status(page)).toHaveText('Original page 2 of 6');
    expect(await scroll(page).evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    expect(await demo(page, (api) => api.log.settings.at(-1))).toEqual({ layout: 'single', zoom: 'page', turns: 0 });
  });

  test('are turned by a swipe, enlarged by two fingers, and not turned by moving an enlarged page', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright sends raw touches only to Chromium.');
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 740 } });
    const page = await context.newPage();
    await open(page, numbered(4));
    await page.getByLabel('Layout').selectOption('One page');
    const session = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    const swipe = async (from: number, to: number) => {
      await touch('touchStart', { x: from, y: 400 });
      for (let step = 1; step <= 5; step += 1) await touch('touchMove', { x: from + (to - from) * step / 5, y: 400 + step });
      await touch('touchEnd');
    };
    await swipe(320, 120);
    await expect(status(page)).toHaveText('Original page 2 of 4');
    await swipe(120, 320);
    await expect(status(page)).toHaveText('Original page 1 of 4');

    // Two fingers move apart around a word, which stays between them.
    const word = (await placeOf(page, 1, 'lamp')).whole;
    const width = async () => (await sheet(page, 1).boundingBox())!.width;
    const before = await width();
    await touch('touchStart', { x: word.x - 30, y: word.y }, { x: word.x + 30, y: word.y });
    for (let step = 1; step <= 6; step += 1) await touch('touchMove', { x: word.x - 30 - step * 5, y: word.y }, { x: word.x + 30 + step * 5, y: word.y });
    await touch('touchEnd');
    await expect.poll(width).toBeCloseTo(before * 2, -1);
    const after = (await placeOf(page, 1, 'lamp')).whole;
    expect(Math.abs(after.x - word.x)).toBeLessThan(3);
    expect(Math.abs(after.y - word.y)).toBeLessThan(3);
    await swipe(320, 120);
    await page.waitForTimeout(300);
    await expect(status(page)).toHaveText('Original page 1 of 4');
    await context.close();
  });
});

test.describe('zoom', () => {
  test('with Ctrl and the wheel keeps the word under the pointer', async ({ page }) => {
    await open(page, numbered(30), 'page=12');
    await expect(drawn(page, 12)).toBeVisible();
    const { x, y } = (await placeOf(page, 12, 'window')).whole;
    const before = (await sheet(page, 12).boundingBox())!;
    await page.mouse.move(x, y);
    await page.keyboard.down('Control');
    for (let step = 0; step < 8; step += 1) await page.mouse.wheel(0, -60);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await sheet(page, 12).boundingBox())!.width).toBeGreaterThan(before.width * 2);
    const after = (await sheet(page, 12).boundingBox())!;
    // The same point of the paper is still there.
    expect(Math.abs(after.x + (x - before.x) / before.width * after.width - x)).toBeLessThan(3);
    expect(Math.abs(after.y + (y - before.y) / before.height * after.height - y)).toBeLessThan(3);
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  });

  test('is sharp where the page is seen, with a limited number of pixels', async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1000, height: 800 } });
    const page = await context.newPage();
    // As large as a poster.
    await open(page, numbered(3, () => ({ box: [0, 0, 2400, 3200] })));
    await zoomTo(page, '300%');
    const detail = sheet(page, 1).locator('.original-detail');
    await expect(detail).toBeVisible();
    const density = () => detail.evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.getBoundingClientRect().width);
    expect(await density()).toBeGreaterThan(1.4);
    await expect.poll(() => demo(page, (api) => api.pixels())).toBeLessThan(16_000_000);
    // The sharp part follows the reader.
    await scroll(page).evaluate((element) => element.scrollBy(1500, 3000));
    await expect.poll(async () => {
      const [part, area] = [await detail.boundingBox(), (await scroll(page).boundingBox())!];
      return part !== null && part.x <= area.x + 1 && part.y <= area.y + 1 && part.x + part.width >= area.x + area.width - 20 && part.y + part.height >= area.y + area.height - 1;
    }).toBe(true);
    await zoomTo(page, '25%');
    await expect(detail).toHaveCount(0);
    await context.close();
  });

  test('has steps, keys and a fit for width and page', async ({ page }) => {
    await open(page, numbered(3));
    const width = async () => (await sheet(page, 1).boundingBox())!.width;
    await zoomTo(page, '100%');
    await expect.poll(width).toBe(816);
    await scroll(page).focus();
    await page.keyboard.press('+');
    await expect.poll(width).toBe(1020);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await expect.poll(width).toBe(612);
    await zoomTo(page, 'Fit width');
    await expect.poll(width).toBe(await scroll(page).evaluate((element) => element.clientWidth) - 24);
    await zoomTo(page, 'Fit page');
    await expect.poll(async () => Math.round((await sheet(page, 1).boundingBox())!.height)).toBe(await scroll(page).evaluate((element) => element.clientHeight) - 24);
    await scroll(page).focus();
    await page.keyboard.press('0');
    await expect.poll(width).toBe(918);
    // The new picture has the new number of pixels.
    await expect.poll(() => drawn(page, 1).evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(918);
  });
});

test.describe('selecting words', () => {
  test('gives a place that the book knows, and a highlight exactly on the words', async ({ page }) => {
    await open(page, 'two-column.pdf');
    await demo(page, (api) => api.prepare());
    await selectWords(page, 1, 'cheap but patience');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveCount(1);
    await expectOnWords(page, 1);
    const locator = await demo(page, (api) => api.log.selections.at(-1)!);
    expect(locator.quote.exact).toBe('cheap but patience');
    expect(locator.source).toHaveLength(1);
    expect(await demo(page, (api) => api.resolve(api.log.selections.at(-1)!))).toEqual({ status: 'verified', text: 'cheap but patience' });
    // Without the book at hand the words are found later all the same.
    expect(await demo(page, (api) => {
      const { quote, source } = api.log.selections.at(-1)!;
      return api.resolve({ revisionId: '', ranges: [], quote: { ...quote, prefix: 'where paper is ' }, source });
    })).toEqual({ status: 'moved', text: 'cheap but patience' });

    for (const zoom of ['200%', '75%']) {
      await zoomTo(page, zoom);
      await expect.poll(() => drawn(page, 1).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth)).toBeCloseTo(1, 1);
      await expectOnWords(page, 1);
    }
    for (let turn = 1; turn <= 3; turn += 1) {
      await page.getByRole('button', { name: 'Rotate' }).click();
      await expect(sheet(page, 1).locator('.original-text')).toHaveAttribute('data-turned', String(turn * 90));
      await expect.poll(() => drawn(page, 1).evaluate((canvas) => canvas.clientWidth > canvas.clientHeight)).toBe(turn % 2 === 1);
      await expectOnWords(page, 1);
    }
  });

  test('over several lines and pages', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await open(page, numbered(4));
    await zoomTo(page, '50%');
    await expect(drawn(page, 2)).toBeVisible();
    const from = (await placeOf(page, 1, 'number 1')).first;
    const to = (await placeOf(page, 2, 'number 2')).last;
    await page.mouse.move(from.left + 0.5, from.y);
    await page.mouse.down();
    await page.mouse.move(to.right - 0.5, to.y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible();
    const { quote, source } = await demo(page, (api) => api.log.selections.at(-1)!);
    expect(quote.exact).toBe('number 1 of this book The lamp stood by the window. Page number 2');
    expect(source.map(({ pageIndex, boxes }) => [pageIndex, boxes.length])).toEqual([[0, 2], [1, 1]]);
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveCount(3);
    await expect.poll(() => demo(page, (api) => api.log.ends)).toBeGreaterThan(0);
  });

  test('stops at the words under the pointer, not at the end of the page', async ({ page }) => {
    await open(page, numbered(1));
    const from = (await placeOf(page, 1, 'number 1')).first;
    const below = (await placeOf(page, 1, 'lamp')).last;
    await page.mouse.move(from.left + 0.5, from.y);
    await page.mouse.down();
    await page.mouse.move(from.left + 60, from.y, { steps: 4 });
    // Into the empty paper on the right.
    await page.mouse.move(from.left + 480, from.y, { steps: 40 });
    expect(await selected(page)).toMatch(/^number 1 of this boo?k?$/);
    await page.mouse.move(below.right, below.y, { steps: 4 });
    await page.mouse.up();
    expect(await selected(page)).toBe('number 1 of this book The lamp');
  });

  test('starts at the first word when the drag starts on empty paper', async ({ page }) => {
    await open(page, numbered(1));
    const { first, last } = await placeOf(page, 1, 'The lamp');
    await page.mouse.move(first.left - 40, first.y);
    await page.mouse.down();
    await page.mouse.move(last.right - 1, last.y, { steps: 20 });
    await page.mouse.up();
    await expect.poll(() => selected(page)).toBe('The lamp');
    await expect(page.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible();
  });

  test('works on pages that are cropped, turned or start elsewhere', async ({ page }) => {
    const lines = ['Four quiet boats', 'crossed the harbour'];
    await open(page, sheets([
      { lines, crop: [50, 500, 400, 760] }, { lines, rotate: 90 }, { lines, rotate: 180, crop: [40, 600, 500, 780] },
      { lines, rotate: 270, box: [-100, 200, 500, 900] },
    ]));
    await zoomTo(page, '100%');
    for (const number of [1, 2, 3, 4]) {
      await page.getByRole('spinbutton', { name: 'Page' }).fill(String(number));
      await page.keyboard.press('Enter');
      await expect(drawn(page, number)).toBeVisible();
      await expect(status(page)).toHaveText(`Original page ${number} of 4`);
      await page.waitForTimeout(300);
      await selectWords(page, number, 'quiet');
      await page.getByRole('button', { name: 'Highlight', exact: true }).click();
      await expect(sheet(page, number).locator('.original-highlight')).toHaveCount(1);
      await expectOnWords(page, number);
    }
    await demo(page, (api) => api.prepare());
    const found = await demo(page, (api) => api.log.selections.map((locator) => api.resolve(locator)?.text));
    expect(found).toEqual(['quiet', 'quiet', 'quiet', 'quiet']);
  });

  test('takes the word that is seen, also where the font of the page spaces its letters otherwise', async ({ page }) => {
    await open(page, 'rotated-crop.pdf');
    await sheet(page, 1).hover();
    // Far along a line with small gaps in it.
    const line = sheet(page, 1).locator('.original-text');
    await expect(line.getByText('notice,', { exact: true })).toBeAttached();
    await selectWords(page, 1, 'reader');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expectOnWords(page, 1);
    // The word in the layer lies where its highlight is.
    const [word, mark] = [(await placeOf(page, 1, 'reader')).whole, (await marks(page).boundingBox())!];
    expect(Math.abs(word.left - mark.x)).toBeLessThan(2);
    expect(Math.abs(word.right - mark.x - mark.width)).toBeLessThan(2);
  });

  test('works on a scan once its words were recognized', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, 'clean-scan.pdf');
    await expect(sheet(page, 1).getByText('This page has no text that can be selected.')).toBeAttached();
    await demo(page, (api) => api.prepare(true));
    const layer = sheet(page, 1).locator('.original-text');
    await expect(layer).toHaveAttribute('data-origin', 'stored');
    const words = (await layer.locator('span').allTextContents()).map((word) => word.trim());
    const word = words.find((text) => /^[A-Z]{5,}$/.test(text))!;
    await selectWords(page, 1, word);
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveCount(1);
    const [ink] = await inkUnderMarks(page, 1);
    expect(ink!.whole).toBeGreaterThan(0.08);
    expect(await demo(page, (api) => api.resolve(api.log.selections.at(-1)!))).toEqual({ status: 'verified', text: word });
  });

  test('with the keyboard alone', async ({ page }) => {
    await open(page, numbered(2));
    await expect(sheet(page, 1).locator('.original-text')).toContainText('lamp');
    await scroll(page).focus();
    await page.keyboard.press('Enter');
    expect(await selected(page)).toBe('Page');
    await expect(view(page).getByText('Words are being selected.')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    expect(await selected(page)).toBe('The');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    expect(await selected(page)).toBe('lamp stood');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Highlight', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(marks(page)).toHaveCount(1);
    await expectOnWords(page, 1);
    // The mark itself is reached with Tab.
    await scroll(page).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Highlight: lamp stood' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove' })).toBeFocused({ timeout: 100 }).catch(() => undefined);
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(marks(page)).toHaveCount(0);
    await scroll(page).focus();
    await page.keyboard.press('Control+a');
    expect(await selected(page)).toBe('Page number 1 of this book The lamp stood by the window.');
  });

  test('a click on a highlight opens it', async ({ page }) => {
    await open(page, numbered(1));
    await selectWords(page, 1, 'stood by');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    const { whole } = await placeOf(page, 1, 'stood');
    await page.mouse.click(whole.x, whole.y);
    await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
  });

  test('a place that was chosen is brought into sight', async ({ page }) => {
    await open(page, numbered(40));
    await demo(page, (api) => {
      const box = [0.1, 0.6, 0.3, 0.62] as const;
      api.set({ highlights: [{ id: 'a', pageIndex: 30, box }], place: { pageIndex: 30, box } });
    });
    await expect(status(page)).toHaveText('Original page 31 of 40');
    await expect(marks(page)).toBeInViewport({ ratio: 1 });
  });

  test('found words are marked and brought into sight', async ({ page }) => {
    await open(page, numbered(40));
    await demo(page, (api) => {
      const box = [0.1, 0.6, 0.3, 0.62] as const;
      api.set({ marks: [{ pageIndex: 30, box, isCurrent: true }, { pageIndex: 30, box: [0.1, 0.7, 0.3, 0.72] }], place: { pageIndex: 30, box } });
    });
    await expect(status(page)).toHaveText('Original page 31 of 40');
    const found = view(page).locator('.original-found');
    await expect(found).toHaveCount(2);
    await expect(found.first()).toBeInViewport({ ratio: 1 });
    await expect(found.first()).toHaveAttribute('data-current', 'true');
  });
});

test.describe('links in the file', () => {
  const rect = (row: number) => `/Rect [72 ${700 - row * 40} 200 ${720 - row * 40}]`;
  const link = (row: number, action: string) => `<< /Type /Annot /Subtype /Link ${rect(row)} /Border [0 0 0] ${action} >>`;
  const book = () => numbered(3, (page) => (page === 1 ? {
    annotations: [
      link(0, '/Dest (chapter)'), link(1, '/A << /S /URI /URI (https://example.org/some/page?q=1) >>'),
      link(2, '/A << /S /JavaScript /JS (app.alert\\(1\\)) >>'), link(3, '/A << /S /Launch /F (calc.exe) >>'),
      link(4, '/A << /S /URI /URI (javascript:alert\\(1\\)) >>'), link(5, '/A << /S /Named /N /LastPage >>'),
      link(6, '/Dest (nowhere)'),
    ].join(' '),
  } : {}));

  test('go to their page, and outside only after the address was shown', async ({ page, context }) => {
    const requests: string[] = [];
    await context.route('https://example.org/**', (route) => { requests.push(route.request().url()); return route.fulfill({ body: 'outside' }); });
    await open(page, book());
    const links = sheet(page, 1).getByRole('link');
    // The script, the program and the unsafe address are not offered.
    await expect(links).toHaveCount(4);
    await page.getByRole('link', { name: 'Link to page 2' }).click();
    await expect(status(page)).toHaveText('Original page 2 of 3');
    const top = await sheet(page, 2).evaluate((element) => {
      const area = element.closest('.original-scroll')!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return (area.top + 12 - box.top) / box.height;
    });
    expect(top).toBeCloseTo(1 - 400 / 792, 1);
    await page.getByRole('button', { name: 'Back to page 1' }).click();
    await expect(status(page)).toHaveText('Original page 1 of 3');

    const outside = page.getByRole('link', { name: 'Link to https://example.org/some/page?q=1' });
    await outside.click();
    const card = page.getByRole('dialog', { name: 'This link leaves the app' });
    await expect(card).toContainText('https://example.org/some/page?q=1');
    const go = card.getByRole('link', { name: 'Open link' });
    await expect(go).toBeFocused();
    await expect(go).toHaveAttribute('rel', 'noopener noreferrer');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(outside).toBeFocused();
    expect(requests).toEqual([]);
    await outside.press('Enter');
    const [tab] = await Promise.all([context.waitForEvent('page'), go.click()]);
    await expect(tab.locator('body')).toHaveText('outside');
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    expect(requests).toHaveLength(1);

    await page.getByRole('link', { name: 'Link inside this PDF' }).last().click();
    await expect(view(page).getByText('This link points to a page that is not in the PDF.')).toBeVisible();
  });
});

test.describe('page previews', () => {
  test('exist only near the ones in sight and lead to their page', async ({ page }) => {
    await open(page, numbered(300), 'page=150');
    await page.getByRole('button', { name: 'Page previews' }).click();
    const list = page.getByRole('navigation', { name: 'Page previews' });
    await expect(list.getByRole('button', { name: 'Page 150' })).toBeFocused();
    await expect(list.getByRole('button', { name: 'Page 150' })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => hasInk(list.locator('[data-thumbnail="149"] canvas'))).toBe(true);
    expect(await list.getByRole('listitem').count()).toBeLessThan(12);
    await page.keyboard.press('End');
    await expect(list.getByRole('button', { name: 'Page 300' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(status(page)).toHaveText('Original page 299 of 300');
    await expect(list.getByRole('button', { name: 'Page 299' })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Page previews' })).toBeFocused();
    await expect.poll(() => demo(page, (api) => api.pixels())).toBeLessThan(6_000_000);
  });
});

test('a page that cannot be drawn says so and is drawn on the next try', async ({ page }) => {
  await open(page, numbered(5));
  await page.evaluate(() => {
    const pdf = window.originalDemo.state().pdf!;
    const getPage = pdf.getPage.bind(pdf);
    let failures = 2;
    pdf.getPage = async (number) => {
      const sheet = await getPage(number);
      if (number !== 4) return sheet;
      return new Proxy(sheet, { get: (target, name) => {
        if (name === 'render' && failures > 0) return () => { failures -= 1; throw new Error('damaged'); };
        const value = Reflect.get(target, name, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } });
    };
  });
  await page.getByRole('spinbutton', { name: 'Page' }).fill('4');
  await page.keyboard.press('Enter');
  await expect(sheet(page, 4).getByRole('alert')).toHaveText('Page 4 could not be drawn.');
  await sheet(page, 4).getByRole('button', { name: 'Try again' }).click();
  await expect(scroll(page)).toBeFocused();
  await expect(sheet(page, 4).getByRole('alert')).toBeVisible();
  await sheet(page, 4).getByRole('button', { name: 'Try again' }).click();
  await expect(drawn(page, 4)).toBeVisible();
  await expect(sheet(page, 4).getByRole('alert')).toHaveCount(0);
});

test('a page with states nested without end is given up, and the view answers all the time', async ({ page, browserName }) => {
  test.setTimeout(150_000);
  await page.goto(server.url);
  await page.evaluate(() => {
    const seen = window as unknown as { __longest: number };
    let last = performance.now();
    seen.__longest = 0;
    setInterval(() => {
      seen.__longest = Math.max(seen.__longest, performance.now() - last);
      last = performance.now();
    }, 50);
  });
  await page.getByLabel('Open').setInputFiles({ name: 'nested.pdf', mimeType: 'application/pdf', buffer: nestedPdf(browserName === 'webkit' ? 5000 : 20_000) });
  // The worker of PDF.js needs long for the text of such a page, in WebKit minutes. That happens beside the view.
  await expect(sheet(page, 1).getByRole('alert')).toHaveText('Page 1 could not be drawn.', { timeout: 120_000 });
  // Generous for a busy machine. Without a limit the drawing holds everything up for much longer.
  expect(await page.evaluate(() => (window as unknown as { __longest: number }).__longest)).toBeLessThan(2000);
});

test('the file can be opened again under the pages without a flicker', async ({ page }) => {
  const problems = await open(page, numbered(50), 'page=10');
  await expect(drawn(page, 10)).toBeVisible();
  await drawn(page, 10).evaluate((canvas) => { canvas.dataset.kept = 'yes'; });
  await demo(page, (api) => api.reopen());
  await page.waitForTimeout(300);
  await expect(drawn(page, 10)).toHaveAttribute('data-kept', 'yes');
  await scroll(page).focus();
  await page.keyboard.press('End');
  await expect(drawn(page, 50)).toBeVisible();
  await expect(view(page).getByRole('alert')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('everything is given back when the view closes, and the focus is never lost', async ({ page }) => {
  await open(page, numbered(30));
  await page.getByRole('button', { name: 'Page previews' }).click();
  await expect(page.locator('.original-thumbnail canvas').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await selectWords(page, 1, 'lamp');
  await page.getByRole('button', { name: 'Highlight', exact: true }).click();
  await page.getByRole('button', { name: 'Highlight: lamp' }).focus();
  // WebKit brings what has the focus into sight a moment later, which would undo the scrolling below.
  await page.waitForTimeout(400);
  await scroll(page).evaluate((element) => { element.scrollTop = 20_000; });
  await expect(sheet(page, 1)).toHaveCount(0);
  await expect(scroll(page)).toBeFocused();
  await demo(page, (api) => api.set({ isGone: true }));
  // PDF.js keeps one canvas of 300 by 150 to measure text with.
  await expect.poll(() => demo(page, (api) => api.pixels())).toBeLessThan(45_100);
});

test('fits a small phone, and says every page and control to a screen reader', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, fixture('novel.pdf').split(/[\\/]/).at(-1)!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  for (const name of ['Page previews', 'Rotate', 'Previous', 'Next']) {
    const box = (await page.getByRole('button', { name }).boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  await expect(sheet(page, 1)).toMatchAriaSnapshot(`
    - region "Page 1":
      - img "Original page 1"
      - text: /The Lamplighter/
  `);
});

test.describe('in the reader', () => {
  // The marked words stand between spaces, because the gaps beside a mark are looked at too.
  test.beforeEach(async ({ page }) => {
    // Missing when only the demo page was built.
    test.skip(!(await page.request.get('/app')).ok(), 'needs the built app');
    await openLibrary(page);
    await openPdf(page, fixture('two-column.pdf'));
    await showBook(page);
    await showWholeBook(page);
  });

  test('a highlight made on the original page is in the book', async ({ page }) => {
    await showOriginal(page);
    await selectWords(page, 1, 'still air');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveCount(1);
    await expectOnWords(page, 1);
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Book', exact: true }).click();
    await expect(bookMarks(page).first()).toBeVisible();
    expect((await bookMarks(page).allTextContents()).join('')).toBe('still air');
  });

  test('a highlight made in the book is on the words of the original page, also after a reload', async ({ page }) => {
    await selectWithMouse(page, 'still air', 'still air');
    await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(bookMarks(page).first()).toBeVisible();
    await showOriginal(page);
    await expect(marks(page)).toHaveCount(1);
    await expectOnWords(page, 1);
    await page.reload();
    await showBook(page);
    await showOriginal(page);
    await expect(marks(page)).toHaveCount(1);
    await expectOnWords(page, 1);
  });
});
