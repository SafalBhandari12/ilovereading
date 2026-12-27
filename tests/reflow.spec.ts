import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  changeText, choose, chooser, closePanel, fixture, hasInk, marks, message, openAdded, openEmptyLibrary, openLibrary, openPanel, openPdf, openSample, original, originalStatus, pageStatus,
  phraseBox, selectWithMouse, showBook, showOriginal, showWholeBook, shownPages, stage, withoutBackgroundWork,
} from './reader-page';
import { setPreparation } from './library-page';
import { writePdf } from './reflow-pdf';

const novel = fixture('novel.pdf');

async function openFixture(page: Page, name: string) {
  await openEmptyLibrary(page);
  await openPdf(page, fixture(name));
  await showBook(page);
  await expect(pageStatus(page)).toContainText(/Pages? 1/);
}

/** Goes on until something is on the pages that are shown. */
async function turnTo(page: Page, wanted: Locator) {
  for (let turn = 0; turn < 12 && !await wanted.first().isVisible(); turn += 1) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
  }
  await expect(wanted.first()).toBeVisible();
}

/** What copying the selection would put on the clipboard. */
const copiedText = (page: Page) => page.evaluate(() => {
  // Read from the event, because a test must not overwrite the real clipboard.
  let text = '';
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { setData: (_type: string, value: string) => { text = value; } } });
  document.querySelector('.reflow-stage [data-block-id]')!.dispatchEvent(event);
  return text;
});

/** First words of the first visible page. */
const firstWords = (page: Page) => shownPages(page).first().locator('[data-block-id]').first()
  .evaluate((element) => element.textContent.trim().slice(0, 24));

/** Numbered eight-line paragraphs, about 715 words a page, set in Helvetica. */
function longPdf(pageCount: number) {
  const vocabulary = 'the lamp burned low while rain crossed harbour and nobody on that narrow street spoke of ledger or tide until morning came again'.split(' ');
  let word = 0;
  const pages = Array.from({ length: pageCount }, (_, page) => {
    const lines = Array.from({ length: 48 }, (_, line) => {
      const isStart = line % 8 === 0;
      const isEnd = line % 8 === 7;
      let text = isStart ? `Page ${page + 1} part ${line / 8 + 1}` : vocabulary[(word += 7) % vocabulary.length]!;
      while (text.length < (isEnd ? 40 : isStart ? 82 : 86)) text += ` ${vocabulary[(word += 7) % vocabulary.length]!}`;
      return `BT /F1 11 Tf ${isStart ? 66 : 50} ${740 - line * 14} Td (${text}${isEnd ? '.' : ''}) Tj ET`;
    });
    return lines.join('\n');
  });
  return writePdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((content, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ]);
}

type LayoutTiming = { duration: number; pages: number; blocks: number; busy: number; longest: number };
const layoutTimings = (page: Page) => page.evaluate(() => performance.getEntriesByName('reflow-layout')
  .map((entry) => ({ duration: entry.duration, ...(entry as PerformanceMeasure).detail as Omit<LayoutTiming, 'duration'> })));

test.describe('reading a local PDF as a book', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a mouse highlight survives font, spacing, layout and window changes', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
    const external: string[] = [];
    await page.context().route('**/*', (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    await openLibrary(page);
    await openPdf(page, novel);
    await expect(pageStatus(page)).toContainText('Pages 1–2');

    const quote = 'dark one stood at the corner of Tallow Street, where the pavement dipped';
    await selectWithMouse(page, 'dark one stood', 'pavement dipped');
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await expect(menu).toBeVisible();
    await menu.getByRole('button', { name: 'Highlight' }).click();
    await expect(message(page)).toHaveText('Highlighted.');
    await expect(menu).toBeHidden();
    await expect(marks(page)).toHaveText([quote]);

    await changeText(page, async (panel) => {
      await panel.getByRole('button', { name: 'Larger text' }).click();
      await panel.getByRole('button', { name: 'Larger text' }).click();
      await choose(panel, 'Sans');
      await choose(panel, 'Open');
      await choose(panel, 'Dark');
    });
    await page.setViewportSize({ width: 700, height: 900 });
    await expect(pageStatus(page)).toContainText('Page 1 of');
    const wholeHighlight = async () => {
      const parts: string[] = [];
      for (let turn = 0; turn < 4 && parts.join('').length < quote.length; turn += 1) {
        parts.push(...await marks(page).allTextContents());
        if (parts.join('').length < quote.length) await page.getByRole('button', { name: 'Next' }).click();
        await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
      }
      return parts.join('');
    };
    expect(await wholeHighlight()).toBe(quote);

    await expect(page.getByRole('button', { name: 'Notes (1)' })).toBeVisible();
    const panel = await openPanel(page, 'Notes');
    await panel.getByRole('button', { name: /^Go to this place/ }).click();
    await closePanel(panel);
    await marks(page).first().click();
    await page.getByRole('button', { name: 'Remove highlight' }).click();
    await expect(marks(page)).toHaveCount(0);
    expect(external).toEqual([]);
  });

  test('a selection can cross paragraphs and facing pages, and copies as clean text', async ({ page }) => {
    await openSample(page);
    await selectWithMouse(page, 'brass door', 'chandler’s shop.');
    expect(await copiedText(page)).toBe('brass door afterwards.\n\n“You are late,” said a voice from the step of the chandler’s shop.');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveText(['brass door afterwards.', '“You are late,” said a voice from the step of the chandler’s shop.']);
    await expect(page.getByRole('button', { name: 'Notes (1)' })).toBeVisible();
  });

  test('the reading position is an anchor and does not drift', async ({ page }) => {
    await openSample(page);
    for (let turn = 0; turn < 3; turn += 1) await page.getByRole('button', { name: 'Next' }).click();
    await expect(pageStatus(page)).toContainText('Pages 7–8');
    await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
    const words = await firstWords(page);

    await changeText(page, async (panel) => {
      for (let step = 0; step < 4; step += 1) await panel.getByRole('button', { name: 'Larger text' }).click();
      await choose(panel, 'Sans');
    });
    await expect(shownPages(page).filter({ hasText: words }).first()).toBeVisible();
    await page.setViewportSize({ width: 420, height: 800 });
    await expect(pageStatus(page)).toContainText(/Page \d+ of/);
    await expect(shownPages(page).filter({ hasText: words })).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 800 });
    await changeText(page, (panel) => choose(panel, 'Scroll'));
    const box = await phraseBox(page, words);
    const area = (await stage(page).boundingBox())!;
    expect(box.top).toBeGreaterThanOrEqual(area.y);
    expect(box.bottom).toBeLessThan(area.y + 120);

    await changeText(page, async (panel) => {
      await choose(panel, 'Auto');
      await choose(panel, 'Serif');
      for (let step = 0; step < 4; step += 1) await panel.getByRole('button', { name: 'Smaller text' }).click();
    });
    await expect(pageStatus(page)).toContainText('Pages 7–8');
    expect(await firstWords(page)).toBe(words);
  });

  test('scrolling text keeps its place when half a line is left of a paragraph', async ({ page }) => {
    await openSample(page);
    await changeText(page, (panel) => choose(panel, 'Scroll'));
    const scroller = page.locator('.reflow-scroller');
    // A place counts from the middle of the margin above the text.
    const edge = await page.locator('.reflow-chunk').first().evaluate((chunk) => parseFloat(getComputedStyle(chunk).top) / 2);
    await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight / 2; });
    await page.waitForTimeout(300);
    const next = await scroller.evaluate((element, margin) => {
      const { top, bottom } = element.getBoundingClientRect();
      const blocks = [...element.querySelectorAll('p[data-block-id]')];
      const at = blocks.findIndex((block) => block.getBoundingClientRect().bottom > (top + bottom) / 2);
      const block = blocks[at]!;
      element.scrollTop += block.getBoundingClientRect().bottom - top - margin - parseFloat(getComputedStyle(block).lineHeight) * 0.3;
      return blocks[at + 1]!.getAttribute('data-block-id')!;
    }, edge);
    await page.waitForTimeout(300);
    await changeText(page, (panel) => panel.getByRole('button', { name: 'Larger text' }).click());
    const area = (await stage(page).boundingBox())!;
    const box = (await page.locator(`.reflow-scroller [data-block-id="${next}"]`).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(area.y);
    expect(box.y).toBeLessThan(area.y + 120);
  });

  test('page turns can be cancelled, reversed and clicked, and never run under a selection', async ({ page }) => {
    await openSample(page);
    const turning = page.locator('.reflow-book[data-turning]');
    await stage(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(turning).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(turning).toHaveCount(0);
    await expect(pageStatus(page)).toContainText('Pages 1–2');

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 5–6');
    await page.keyboard.press('Home');
    await expect(pageStatus(page)).toContainText('Pages 1–2');

    const area = (await stage(page).boundingBox())!;
    await page.mouse.click(area.x + area.width - 24, area.y + area.height / 2);
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await expect(turning).toHaveCount(0);
    await page.mouse.click(area.x + 24, area.y + area.height / 2);
    await expect(pageStatus(page)).toContainText('Pages 1–2');
    await expect(turning).toHaveCount(0);

    await selectWithMouse(page, 'dark one', 'corner of');
    await expect(page.getByRole('toolbar', { name: 'Selected text' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.mouse.click(area.x + area.width - 24, area.y + area.height / 2);
    await expect(page.getByRole('toolbar', { name: 'Selected text' })).toBeHidden();
    await expect(turning).toHaveCount(0);
    await expect(pageStatus(page)).toContainText('Pages 1–2');
  });

  test('text can be selected, highlighted and removed with the keyboard alone', async ({ page }) => {
    await openSample(page);
    await stage(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.reflow-keys')).toContainText('Hold Shift to select more');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('Lamplighter’s Ledger');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Highlight', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(marks(page)).toHaveText(['Lamplighter’s Ledger']);
    await expect(stage(page)).toBeFocused();
    await expect(pageStatus(page)).toContainText('Pages 1–2');

    await page.getByRole('button', { name: 'Notes (1)' }).press('Enter');
    await page.getByRole('region', { name: 'Notes' }).getByRole('button', { name: /^Delete/ }).press('Enter');
    await expect(marks(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('pictures come from the source page, which shows the same highlight', async ({ page }) => {
    await openSample(page, 'Sample two-column paper');
    await selectWithMouse(page, 'lose their shape', 'stay wet');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await showOriginal(page);
    await expect(originalStatus(page)).toHaveText('Original page 1 of 2');
    const overlay = original(page).locator('.original-highlight');
    await expect(overlay.first()).toBeVisible();
    // The highlight has to lie on printed words, not beside them.
    const ink = await original(page).getByRole('region', { name: 'Page 1', exact: true }).evaluate((element) => {
      const canvas = element.querySelector('canvas')!;
      const box = canvas.getBoundingClientRect();
      const context = canvas.getContext('2d')!;
      return [...element.querySelectorAll('.original-highlight')].map((mark) => {
        const area = mark.getBoundingClientRect();
        const scale = canvas.width / box.width;
        const { data } = context.getImageData(
          (area.left - box.left) * scale, (area.top - box.top) * scale, area.width * scale, area.height * scale,
        );
        let dark = 0;
        for (let index = 0; index < data.length; index += 4) if (data[index]! < 128) dark += 1;
        return dark / (data.length / 4);
      });
    });
    for (const share of ink) expect(share).toBeGreaterThan(0.05);
    await page.getByRole('button', { name: 'Read as a book' }).press('Enter');
    await expect(original(page)).toBeHidden();
    await expect(stage(page)).toBeFocused();

    await page.getByRole('button', { name: 'Next' }).click();
    const table = shownPages(page).getByRole('img', { name: /Table from PDF page \d, shown as a picture/ });
    await expect(table).toBeVisible();
    await expect.poll(() => hasInk(table)).toBe(true);
    await expect(await openPanel(page, 'About this text')).toContainText('shown as a picture of the original');
  });

  test('a long book stays responsive and mounts only nearby pages', async ({ page }) => {
    test.setTimeout(120_000);
    await openLibrary(page);
    await openPdf(page, { name: 'long.pdf', mimeType: 'application/pdf', buffer: longPdf(140) });
    await showWholeBook(page, 90_000);
    await expect(pageStatus(page)).toContainText('Pages 1–2');
    const words = await page.locator('.reflow-progress').textContent();
    await stage(page).focus();
    await page.keyboard.press('End');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await expect(pageStatus(page)).toContainText('PDF page 140');
    expect(await page.locator('.reflow-page').count()).toBeLessThanOrEqual(6);
    const last = await firstWords(page);

    await page.evaluate(() => {
      const state = window as unknown as { longestFrame: number };
      state.longestFrame = 0;
      let previous = performance.now();
      const watch = (now: number) => {
        state.longestFrame = Math.max(state.longestFrame, now - previous);
        previous = now;
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await changeText(page, async (panel) => { await panel.getByRole('button', { name: 'Larger text' }).click(); });
    await expect.poll(async () => (await layoutTimings(page)).length).toBeGreaterThan(1);
    await expect(shownPages(page).filter({ hasText: last }).first()).toBeVisible();
    const longestFrame = await page.evaluate(() => (window as unknown as { longestFrame: number }).longestFrame);
    const timings = await layoutTimings(page);
    test.info().annotations.push({ type: 'timing', description: JSON.stringify({ words, timings, longestFrame }) });
    console.log('long book', JSON.stringify({ words, timings, longestFrame }));
    expect(longestFrame).toBeLessThan(1000);
  });

  test('says what went wrong with an unreadable file and recovers', async ({ page }) => {
    await openLibrary(page);
    await chooser(page).setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
    await expect(page.getByRole('alert')).toHaveText('broken.pdf is not a PDF.');
    await expect(openAdded(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'A short novel' }).click();
    await openAdded(page).click();
    await expect(pageStatus(page)).toContainText('Pages 1–2');
  });
});

test('offers the original pages when the PDF opens but its text cannot be prepared', async ({ page }) => {
  await openLibrary(page);
  // The part of the app that prepares the text does not arrive.
  await page.route('**/assets/recognize-page*', (route) => route.abort());
  await openPdf(page, fixture('two-column.pdf'));
  await expect(page.getByRole('alert')).toHaveText('The PDF opened, but its text could not be prepared for reading as a book. You can still read the original pages.');
  await expect(original(page).getByRole('group', { name: 'Original page 1' })).toBeFocused();
  await expect.poll(() => hasInk(original(page).getByRole('img', { name: 'Original page 1' }))).toBe(true);
  await original(page).getByRole('button', { name: 'Next' }).press('Enter');
  await expect(originalStatus(page)).toHaveText('Original page 2 of 2');
  await expect(page.getByRole('button', { name: 'Read as a book' })).toHaveCount(0);

  // The part arrives after all, and what was missing is made up for.
  await page.unroute('**/assets/recognize-page*');
  await page.reload();
  await expect(originalStatus(page)).toHaveText('Original page 2 of 2');
  await showBook(page);
});

test('says that a file is damaged when it cannot be opened at all', async ({ page }) => {
  await openLibrary(page);
  await openPdf(page, fixture('corrupt.pdf'));
  await expect(page.getByRole('alert')).toHaveText('This PDF is damaged or incomplete, so it could not be opened. Try another copy of the file.');
});

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1280, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

  test('pages change at once and the setting explains why', async ({ page }) => {
    await openSample(page);
    await page.evaluate(() => {
      const state = window as unknown as { turned: boolean };
      new MutationObserver((records) => {
        if (records.some(({ target }) => (target as HTMLElement).dataset.turning !== undefined)) state.turned = true;
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-turning'] });
    });
    await stage(page).press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    expect(await page.evaluate(() => (window as unknown as { turned?: boolean }).turned)).toBeUndefined();
    const panel = await openPanel(page, 'Appearance');
    const turn = panel.getByRole('group', { name: 'Page turn' });
    await expect(turn.getByRole('radio', { name: 'None' })).toBeChecked();
    for (const name of ['Curl', 'Slide']) await expect(turn.getByRole('radio', { name })).toBeDisabled();
    await expect(panel).toContainText('Your device asks for reduced motion');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('swipes turn pages but never under a selection, and nothing overflows', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium lets a test send raw touches.');
    await openSample(page);
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y = 400) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: x === undefined ? [] : [{ x, y }],
    });
    const swipe = async (from: number, to: number) => {
      await touch('touchStart', from);
      for (let step = 1; step <= 6; step += 1) await touch('touchMove', from + (to - from) * step / 6);
    };
    const turning = page.locator('.reflow-book[data-turning]');

    await swipe(300, 80);
    await expect(turning).toHaveCount(1);
    await touch('touchEnd');
    await expect(pageStatus(page)).toContainText('Page 2 of');
    await expect(turning).toHaveCount(0);

    // A tap straight after a swipe has to work.
    await page.getByRole('button', { name: 'About this text' }).tap();
    await page.getByRole('region', { name: 'About this text' }).getByRole('button', { name: 'Close' }).tap();

    // Dragged out and back again, which must not turn the page.
    await swipe(300, 150);
    await touch('touchMove', 295);
    await page.waitForTimeout(400);
    await touch('touchEnd');
    await expect(turning).toHaveCount(0);
    await expect(pageStatus(page)).toContainText('Page 2 of');

    await swipe(80, 300);
    await touch('touchEnd');
    await expect(pageStatus(page)).toContainText('Page 1 of');
    await expect(turning).toHaveCount(0);

    // Headless browsers have no long-press selection, so a tap is followed by what the system would set.
    const word = await phraseBox(page, 'testing');
    await touch('touchStart', (word.left + word.right) / 2, word.middle);
    await touch('touchEnd');
    await page.evaluate(() => {
      const paragraph = [...document.querySelectorAll('.reflow-page:not([inert]) [data-block-id]')]
        .find((element) => element.textContent.includes('testing'))!;
      const start = paragraph.textContent.indexOf('testing');
      getSelection()!.setBaseAndExtent(paragraph.firstChild!, start, paragraph.firstChild!, start + 'testing'.length);
    });
    const menu = page.getByRole('toolbar', { name: 'Selected text' });
    await expect(menu).toBeVisible();
    expect((await menu.boundingBox())!.y).toBeGreaterThan(word.bottom);
    await swipe(300, 80);
    await touch('touchEnd');
    await expect(turning).toHaveCount(0);
    await expect(pageStatus(page)).toContainText('Page 1 of');
    // The browser keeps swipes over a selection, and then ignores taps for a second or, on a busy computer, longer.
    await expect(async () => {
      if (await marks(page).count() === 0) await menu.getByRole('button', { name: 'Highlight' }).tap({ timeout: 2_000 });
      await expect(marks(page)).toHaveText(['testing'], { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await changeText(page, async (panel) => {
      for (let step = 0; step < 5; step += 1) await panel.getByRole('button', { name: 'Larger text' }).click();
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});

test('reads scanned pages with OCR and places them with the digital text', async ({ page }) => {
  test.setTimeout(60_000);
  await openLibrary(page);
  await openPdf(page, fixture('mixed-scan.pdf'));
  await showBook(page, 45_000);
  await expect(pageStatus(page)).toContainText(/Pages? 1/, { timeout: 45_000 });
  await changeText(page, (panel) => choose(panel, 'Scroll'));
  const phrases = (await stage(page).innerText()).match(/The station is open|THE RIVER IS CALM|THE BRIDGE IS CLEAR|Field notes/g);
  const scan = ['THE RIVER IS CALM', 'THE BRIDGE IS CLEAR'];
  expect(phrases).toEqual(['The station is open', ...scan, 'Field notes', ...scan]);
});

const hasFocus = (page: Page) => page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body);
const appearance = (page: Page) => page.getByRole('region', { name: 'Appearance' });

/** Holds every animation at a chosen time, so that a frame in the middle of a turn can be examined. */
async function holdFrames(page: Page) {
  await page.evaluate(() => {
    const state = window as unknown as { frames: FrameRequestCallback[]; showFrame: (time: number) => void };
    state.frames = [];
    window.requestAnimationFrame = (callback) => state.frames.push(callback);
    state.showFrame = (time) => state.frames.splice(0).forEach((callback) => callback(time));
  });
  return (time: number) => page.evaluate((at) => (window as unknown as { showFrame: (time: number) => void }).showFrame(at), time);
}

test.describe('keyboard and focus', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('arrow keys turn pages right after opening, and focus never falls to the page body', async ({ page }) => {
    await openSample(page);
    await expect(stage(page)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(pageStatus(page)).toContainText('Pages 3–4');

    const next = page.getByRole('button', { name: 'Next' });
    await next.focus();
    for (let turn = 0; turn < 12 && await next.getAttribute('aria-disabled') === null; turn += 1) {
      await page.keyboard.press('Enter');
      await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
      expect(await hasFocus(page)).toBe(true);
    }
    await expect(next).toBeDisabled();
    await expect(next).toBeFocused();
    const last = await pageStatus(page).textContent();
    await page.keyboard.press('Enter');
    await expect(pageStatus(page)).toHaveText(last!);

    await page.getByRole('button', { name: 'Appearance' }).click();
    const larger = appearance(page).getByRole('button', { name: 'Larger text' });
    await larger.focus();
    for (let step = 0; step < 9; step += 1) await page.keyboard.press('Enter');
    await expect(larger).toBeDisabled();
    await expect(larger).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(appearance(page)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Appearance' })).toBeFocused();
  });

  test.describe('keys that come too early', () => {
    /** Presses keys in the moment in which the book takes the focus, from inside the page, so that no way there hides a gap. */
    const pressAtOnce = (page: Page, keys: string[]) => page.addInitScript((keys) => {
      const seen = window as unknown as { pagesThen?: string };
      document.addEventListener('focusin', ({ target }) => {
        if (seen.pagesThen !== undefined || !(target as Element).matches('.reflow-stage')) return;
        seen.pagesThen = document.querySelector('.reflow-progress [role="status"]')?.textContent ?? '';
        for (const key of keys) target!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
    }, keys);

    test('while a book opens, they turn its pages when these are there', async ({ page }) => {
      await openSample(page);
      await expect(pageStatus(page)).toContainText(/^Pages 1/);
      await pressAtOnce(page, ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']);
      await page.reload();
      await showBook(page);
      expect(await page.evaluate(() => (window as unknown as { pagesThen?: string }).pagesThen)).not.toMatch(/^Pages? \d/);
      await expect(pageStatus(page)).toContainText(/^Pages 5/);
      // Nothing is left over that would turn a page later.
      await page.waitForTimeout(1500);
      await expect(pageStatus(page)).toContainText(/^Pages 5/);
    });

    test('the end of a long book is its last page, not the last one that is ready', async ({ page }) => {
      test.setTimeout(120_000);
      await openEmptyLibrary(page);
      await openPdf(page, { name: 'long.pdf', mimeType: 'application/pdf', buffer: longPdf(120) });
      await showWholeBook(page, 90_000);
      await pressAtOnce(page, ['End']);
      await page.reload();
      await showBook(page);
      await expect(pageStatus(page)).toContainText(/^Pages? \d/, { timeout: 30_000 });
      await expect.poll(async () => {
        const [, last, count] = /(\d+) of (\d+)/.exec(await pageStatus(page).innerText()) ?? [];
        return last !== undefined && last === count;
      }).toBe(true);
    });

    test('Enter chooses a word although a page is still going over', async ({ page }) => {
      await openSample(page);
      await stage(page).focus();
      await page.evaluate(() => {
        for (const key of ['ArrowRight', 'Enter']) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
      await expect(pageStatus(page)).toContainText(/^Pages 3/);
      await expect.poll(() => page.evaluate(() => getSelection()?.toString() ?? '')).toMatch(/^\S+$/);
      const word = await page.evaluate(() => getSelection()!.toString());
      await expect(shownPages(page).first()).toContainText(word);
    });

    test('Escape forgets them', async ({ page }) => {
      await openSample(page);
      await pressAtOnce(page, ['ArrowRight', 'Escape']);
      await page.reload();
      await showBook(page);
      await expect(pageStatus(page)).toContainText(/^Pages 1/);
      await page.waitForTimeout(1500);
      await expect(pageStatus(page)).toContainText(/^Pages 1/);
    });

    test('letters after the first Ctrl+F are in the field', async ({ page }) => {
      await openSample(page);
      await stage(page).focus();
      // In the same moment, before anything could be loaded.
      const field = await page.evaluate(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
        return new Promise<string | null>((resolve) => { queueMicrotask(() => resolve(document.activeElement?.getAttribute('type') ?? null)); });
      });
      expect(field).toBe('search');
      await page.keyboard.type('lantern');
      await expect(page.getByRole('searchbox', { name: 'Search in this book' })).toHaveValue('lantern');
    });
  });

  test('removing highlights by keyboard keeps the focus in the panel, on the way back first', async ({ page }) => {
    await openSample(page);
    for (const [first, last] of [['Oriel Vance', 'counted lamps'], ['dark one', 'corner of']] as const) {
      await selectWithMouse(page, first, last);
      await page.getByRole('button', { name: 'Highlight', exact: true }).click();
      await expect(stage(page)).toBeFocused();
    }
    await expect(page.getByRole('button', { name: 'Notes (2)' })).toBeVisible();
    const panel = await openPanel(page, 'Notes');
    await panel.getByRole('button', { name: /^Delete/ }).first().press('Enter');
    await expect(marks(page)).toHaveCount(1);
    const undo = panel.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(marks(page)).toHaveCount(2);
    await expect.poll(() => panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    for (const left of [1, 0]) {
      await panel.getByRole('button', { name: /^Delete/ }).first().press('Enter');
      await expect(marks(page)).toHaveCount(left);
      await expect(undo).toBeFocused();
    }
  });

  test('a link on a page gives the focus back when its page turns or is laid out again', async ({ page }) => {
    await openSample(page, 'Sample two-column paper');
    await page.getByRole('button', { name: 'Next' }).click();
    const link = shownPages(page).getByRole('button', { name: /View original page \d/ }).first();
    await expect(link).toBeVisible();
    await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
    await link.focus();
    await page.keyboard.press('ArrowRight');
    await expect(stage(page)).toBeFocused();
    await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
    await link.focus();
    await page.setViewportSize({ width: 620, height: 800 });
    await expect(stage(page)).toBeFocused();

    await showOriginal(page);
    await original(page).getByRole('button', { name: 'Next', exact: true }).press('Enter');
    await expect(originalStatus(page)).toHaveText('Original page 2 of 2');
    expect(await hasFocus(page)).toBe(true);
    await page.getByRole('button', { name: 'Read as a book' }).press('Enter');
    await expect(original(page)).toBeHidden();
    expect(await hasFocus(page)).toBe(true);
  });

  test('the focus outline stands out on every paper in both colour schemes', async ({ page }) => {
    await openSample(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      for (const tone of ['Light', 'Sepia', 'Dark']) {
        await changeText(page, (panel) => choose(panel, tone));
        await stage(page).focus();
        await page.keyboard.press('Shift');
        const contrasts = await page.evaluate(() => {
          const luminance = (color: string) => {
            const [red, green, blue] = color.match(/[\d.]+/g)!.map(Number).map((value) => (
              value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4
            ));
            return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
          };
          const area = document.querySelector('.reflow-stage')!;
          const outline = luminance(getComputedStyle(area, '::after').borderTopColor);
          return [area, document.querySelector('.reflow-page')!].map((element) => {
            const back = luminance(getComputedStyle(element).backgroundColor);
            return (Math.max(outline, back) + 0.05) / (Math.min(outline, back) + 0.05);
          });
        });
        for (const contrast of contrasts) expect(contrast, `${tone} paper, ${colorScheme} scheme`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('the focus outline is drawn on top of the paper on every side', async ({ page }) => {
    // On a phone the paper reaches the edges of the reading area.
    await page.setViewportSize({ width: 360, height: 740 });
    await openLibrary(page);
    await page.getByRole('button', { name: 'A short novel' }).press('Enter');
    await openAdded(page).press('Enter');
    await expect(pageStatus(page)).toContainText('Page 1');
    await expect(stage(page)).toBeFocused();
    const box = (await stage(page).boundingBox())!;
    const png = await page.screenshot({ clip: box });
    const sides = await page.evaluate(async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const { width, height } = image;
      const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [[width / 2, 1], [width - 2, height / 2], [width / 2, height - 2], [1, height / 2]]
        .map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data.slice(0, 3)]);
    }, [...png]);
    expect(sides).toEqual(Array(4).fill([0x1d, 0x5f, 0x5a]));
  });

  test('the original page opens ready to be scrolled', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Original', exact: true }).press('Enter');
    await expect(originalStatus(page)).toHaveText(/^Original page 1 of /);
    const area = original(page).getByRole('group', { name: 'Original page 1' });
    await expect(area).toBeFocused();
    await original(page).getByRole('button', { name: 'Zoom in' }).click();
    await area.focus();
    await expect.poll(async () => {
      await page.keyboard.press('ArrowDown');
      return area.evaluate(({ scrollTop }) => scrollTop);
    }).toBeGreaterThan(0);
  });

  test('copying says what happened, and a failure stays until it is dismissed', async ({ page }) => {
    await openSample(page);
    await page.evaluate(() => {
      const state = window as unknown as { blocked: boolean };
      state.blocked = true;
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => (state.blocked ? Promise.reject(new Error('blocked')) : Promise.resolve()) },
      });
    });
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('button', { name: 'Copy' }).click();
    const toast = page.locator('.reflow-toast');
    await expect(toast).toHaveAttribute('data-kind', 'problem');
    await expect(message(page)).toHaveText('The browser blocked copying. Use its own copy command instead.');
    await page.waitForTimeout(3500);
    await expect(toast).toHaveAttribute('data-kind', 'problem');
    await toast.getByRole('button', { name: 'Dismiss' }).click();
    await expect(message(page)).toHaveText('');
    await expect(stage(page)).toBeFocused();

    await page.evaluate(() => { (window as unknown as { blocked: boolean }).blocked = false; });
    await selectWithMouse(page, 'dark one', 'corner of');
    await page.getByRole('button', { name: 'Copy' }).click();
    await expect(message(page)).toHaveText('Copied.');
    await expect(toast).toHaveAttribute('data-kind', 'brief');
    await expect(message(page)).toHaveText('', { timeout: 5000 });
  });
});

test.describe('how a book looks', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a turning leaf casts a shadow, is never cut off and only moves on the compositor', async ({ page }) => {
    await openSample(page);
    const showFrame = await holdFrames(page);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.reflow-cast')).toHaveCount(1);
    await showFrame(1000);
    await page.evaluate(() => {
      const state = window as unknown as { written: Set<string> };
      state.written = new Set();
      new MutationObserver((records) => records.forEach(({ attributeName, target }) => {
        if (attributeName !== 'style') state.written.add(attributeName!);
        else for (const name of (target as HTMLElement).style) state.written.add(name);
      })).observe(document.querySelector('.reflow-book')!, { subtree: true, attributes: true });
    });
    // The corner that is lifted, seen on the back of the leaf.
    await page.locator('.reflow-page[data-role="back"]').evaluate((back) => {
      const corner = Object.assign(document.createElement('i'), { id: 'corner' });
      corner.style.cssText = 'position: absolute; inset-inline-start: 0; inset-block-end: 0; inline-size: 1px; block-size: 1px';
      back.append(corner);
    });
    const area = (await stage(page).boundingBox())!;
    let before = Infinity;
    for (const time of [90, 180, 300, 400, 520, 620]) {
      await showFrame(1000 + time);
      const { leaves, shadow, corner } = await page.evaluate(() => {
        const { x, y } = document.querySelector('#corner')!.getBoundingClientRect();
        return {
          leaves: document.querySelectorAll('[data-leaf]').length,
          shadow: Number(getComputedStyle(document.querySelector('.reflow-cast')!).opacity),
          corner: { x, y },
        };
      });
      expect(leaves).toBe(2);
      expect(corner.y).toBeGreaterThan(area.y);
      expect(corner.y).toBeLessThanOrEqual(area.y + area.height);
      expect(corner.x).toBeGreaterThanOrEqual(area.x);
      expect(corner.x).toBeLessThan(before);
      before = corner.x;
      expect(shadow).toBeGreaterThan(0.2);
    }
    // Inline sizes set by React stay in the style attribute, so only the changing names are compared.
    const written = await page.evaluate(() => [...(window as unknown as { written: Set<string> }).written]);
    expect(written).not.toContain('--shade');
    expect(written).toEqual(expect.arrayContaining(['transform', 'opacity']));
    await showFrame(2000);
    await expect(pageStatus(page)).toContainText('Pages 3–4');
  });

  test('lines on facing pages are level, and chapters start on a new page', async ({ page }) => {
    for (const [name, spreads] of [['Sample novel', 6], ['Sample two-column paper', 3]] as const) {
      await openSample(page, name);
      for (let spread = 0; spread < spreads; spread += 1) {
        const offsets = await page.evaluate(() => {
          const line = parseFloat(getComputedStyle(document.querySelector('.reflow-page-text')!).lineHeight);
          return [...document.querySelectorAll('.reflow-page:not([inert])')].flatMap((shown) => {
            const top = shown.querySelector('.reflow-page-text')!.getBoundingClientRect().top;
            return [...shown.querySelectorAll('.reflow-paragraph, .reflow-listItem')].map((element) => {
              const distance = element.getBoundingClientRect().top - top;
              return Math.abs(distance / line - Math.round(distance / line)) * line;
            });
          });
        });
        expect(Math.max(0, ...offsets)).toBeLessThan(0.6);
        for (const chapter of await shownPages(page).getByRole('heading', { name: /^Chapter/ }).all()) {
          expect(await chapter.evaluate((element) => element.previousElementSibling)).toBeNull();
        }
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
      }
    }
  });

  test('captions stay between a picture and its link, and an equation keeps one row', async ({ page }) => {
    await openSample(page, 'Sample two-column paper');
    const equation = shownPages(page).locator('.reflow-region[data-action="beside"]');
    await turnTo(page, equation);
    const [picture, action] = await Promise.all([equation.locator('.reflow-crop').boundingBox(), equation.getByRole('button').boundingBox()]);
    expect(Math.abs(picture!.y + picture!.height / 2 - action!.y - action!.height / 2)).toBeLessThan(1);
    // Wrapped lines of a bullet start where its first line does.
    const bullet = shownPages(page).locator('.reflow-listItem', { hasText: 'balance returned' });
    await changeText(page, (panel) => choose(panel, 'Narrow'));
    await turnTo(page, bullet);
    const starts = await bullet.evaluate((item) => {
      const range = document.createRange();
      range.selectNodeContents(item.lastChild!);
      return [...range.getClientRects()].map(({ left }) => left);
    });
    expect(starts).toHaveLength(2);
    expect(Math.abs(starts[0]! - starts[1]!)).toBeLessThan(0.6);

    await changeText(page, (panel) => choose(panel, 'Comfortable'));
    await turnTo(page, shownPages(page).getByText('Figure 1. Water held'));
    const order = [
      shownPages(page).locator('.reflow-crop[data-kind="figure"]'), shownPages(page).getByText('Figure 1. Water held'),
      shownPages(page).getByRole('button', { name: 'View original page 2' }).last(),
    ];
    const boxes = await Promise.all(order.map((part) => part.boundingBox()));
    expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
    expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height);
  });

  test('raised, lowered and struck characters leave the lines where they are', async ({ page }) => {
    await openSample(page);
    const heights = await page.evaluate(() => {
      const paragraph = [...document.querySelectorAll('.reflow-paragraph')].find(({ textContent }) => textContent.includes('Tallow'))!;
      const measure = () => paragraph.getBoundingClientRect().height;
      const before = measure();
      for (const tag of ['sup', 'sub', 'del']) {
        const text = paragraph.lastChild as Text;
        const range = document.createRange();
        range.setStart(text, 4);
        range.setEnd(text, 6);
        range.surroundContents(document.createElement(tag));
      }
      return [before, measure()];
    });
    expect(heights[1]).toBe(heights[0]);
  });

  test('draws tick boxes and fractions inside their lines without changing the text', async ({ page }) => {
    await openFixture(page, 'marks.pdf');
    const book = shownPages(page).first();
    const block = (text: string) => book.locator('[data-block-id]').filter({ hasText: text });
    const lineHeight = await block('The gas is off').evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));

    const line = block('cup of oil');
    expect(await line.textContent()).toBe('Add cup of oil.');
    const fraction = line.getByRole('img', { name: /^Fraction, see original page/ });
    const [add, picture, cup] = [await phraseBox(page, 'Add'), (await fraction.boundingBox())!, await phraseBox(page, 'cup')];
    expect(picture.x).toBeGreaterThan(add.right);
    expect(picture.x + picture.width).toBeLessThan(cup.left);
    // Pictures never push lines apart.
    expect((await line.boundingBox())!.height).toBeCloseTo(lineHeight, 1);

    const boxes = book.getByRole('img', { name: 'Tick box, see original page', exact: true });
    await expect(boxes).toHaveCount(3);
    for (const [index, text] of ['The gas is off', 'The doors are locked', 'The lamp is lit'].entries()) {
      const item = block(text);
      expect(await item.textContent()).toBe(text);
      const [box, words] = [(await boxes.nth(index).boundingBox())!, await phraseBox(page, text)];
      expect(box.x + box.width).toBeLessThan(words.left);
      expect(Math.abs(box.y + box.height / 2 - words.middle)).toBeLessThan(lineHeight / 4);
      expect((await item.boundingBox())!.height).toBeCloseTo(lineHeight, 1);
    }
    for (const canvas of await book.locator('.reflow-inline canvas').all()) {
      await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => {
        const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
        return data.some((value, index) => index % 4 === 0 && value < 128 && data[index + 3] === 255);
      })).toBe(true);
    }

    await selectWithMouse(page, 'Add', 'of oil.');
    // The clipboard gets the words of the picture as well.
    expect(await copiedText(page)).toBe('Add 3/4 cup of oil.');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(marks(page)).toHaveText(['Add cup of oil.']);
    await expect(marks(page).getByRole('img')).toHaveCount(1);
    await expect(message(page)).toHaveText('');
    await boxes.first().click();
    await expect(originalStatus(page)).toHaveText('Original page 1 of 1');
  });

  test('says that words are crossed out, but does not copy or count that', async ({ page }) => {
    await openFixture(page, 'marks.pdf');
    const line = shownPages(page).locator('[data-block-id]').filter({ hasText: 'lock the gate' });
    await expect(line).toMatchAriaSnapshot(`
      - paragraph:
        - text: The keeper
        - deletion: /crossed out. may/
        - text: must lock the gate.
    `);
    expect(await line.textContent()).toBe('The keeper may must lock the gate.');
    await selectWithMouse(page, 'The keeper', 'lock the gate.');
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('The keeper may must lock the gate.');
    expect(await copiedText(page)).toBe('The keeper may must lock the gate.');
    await page.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect.poll(async () => (await marks(page).allTextContents()).join('')).toBe('The keeper may must lock the gate.');
  });

  test('says at the place itself what the text lacks', async ({ page }) => {
    await openFixture(page, 'annotations.pdf');
    await expect(shownPages(page).getByRole('note').first()).toContainText('PDF page 1');
    await openFixture(page, 'damaged.pdf');
    const notes = shownPages(page).getByRole('note');
    await expect(notes.filter({ hasText: 'PDF page 2 is damaged' })).toBeVisible();
    const last = notes.filter({ hasText: 'PDF page 4 is damaged' });
    await expect(last).toBeVisible();
    // Right below the text that breaks off, not only in a panel.
    const text = shownPages(page).locator('[data-block-id]').filter({ hasText: 'The ferryman counted the coins' });
    const [above, below] = [(await text.boundingBox())!, (await last.boundingBox())!];
    expect(below.y - (above.y + above.height)).toBeLessThan(60);
    await last.getByRole('button', { name: 'View original page 4' }).click();
    await expect(originalStatus(page)).toHaveText('Original page 4 of 4');
  });

  test('names all PDF pages of the visible spread', async ({ page }) => {
    await openSample(page, 'Sample two-column paper');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(pageStatus(page)).toContainText('Pages 3–4');
    await expect(pageStatus(page)).toContainText('PDF pages 1–2');
  });

  test('stays in place while another view is shown', async ({ page }) => {
    for (const layout of ['Auto', 'Scroll']) {
      await openSample(page);
      await changeText(page, (panel) => choose(panel, layout));
      await stage(page).focus();
      await page.keyboard.press('PageDown');
      await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
      await page.waitForTimeout(300);
      const status = await pageStatus(page).textContent();
      const layouts = (await layoutTimings(page)).length;
      const element = await stage(page).elementHandle();

      // As a link from outside or the back button of the browser would.
      await page.evaluate(() => { location.hash = '#dictionary'; });
      await expect(stage(page)).toBeHidden();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(300);
      await page.goBack();
      await expect(stage(page)).toBeVisible();
      await page.waitForTimeout(300);
      expect(await element!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(pageStatus(page)).toHaveText(status!);
      expect((await layoutTimings(page)).length).toBe(layouts);
      if (layout === 'Scroll') {
        expect(await page.locator('.reflow-scroller').evaluate(({ scrollTop }) => scrollTop)).toBeGreaterThan(100);
      }
    }
  });

  test('keeps spine, progress and an honest paper setting in forced colours', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openSample(page);
    const { spine, track, fill } = await page.evaluate(() => ({
      spine: getComputedStyle(document.querySelector('.reflow-book')!, '::before').borderInlineStartWidth,
      track: getComputedStyle(document.querySelector('.reflow-track')!).borderTopWidth,
      fill: getComputedStyle(document.querySelector('.reflow-track > span')!).backgroundColor,
    }));
    expect([spine, track]).toEqual(['1px', '1px']);
    expect(fill).not.toBe('rgba(0, 0, 0, 0)');
    await page.getByRole('button', { name: 'Appearance' }).click();
    await expect(appearance(page)).toContainText('Your device sets its own high-contrast colours');
  });
});

test.describe('on a narrow touch screen', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('a very long file name leaves everything in place', async ({ page }) => {
    const name = `${'The Extraordinarily Long and Winding Title of a Book '.repeat(3).slice(0, 129)}.pdf`;
    expect(name).toHaveLength(133);
    await openLibrary(page);
    await openPdf(page, { name, mimeType: 'application/pdf', buffer: readFileSync(novel) });
    await expect(pageStatus(page)).toContainText('Page 1 of');
    const outside = await page.evaluate(() => [...document.querySelectorAll('.reflow-reader, .reflow-reader button, .reflow-stage, .reflow-page:not([inert])')]
      .filter((element) => element.getBoundingClientRect().right > 360.5 || element.getBoundingClientRect().left < -0.5).length);
    expect(outside).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test('controls are large enough to touch, and the text panel shows that it goes on', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Appearance' }).tap();
    const panel = appearance(page);
    const more = panel.locator('.reader-panel-more');
    const body = panel.locator('.reader-panel-body');
    await expect(more).toBeVisible();
    const heights = await page.locator('.reflow-reader button:visible, .reflow-choice label').evaluateAll((elements) => (
      elements.map((element) => element.getBoundingClientRect().height)
    ));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    const reader = (await page.locator('.reflow-reader').boundingBox())!;
    expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(reader.height * 0.8 + 1);
    await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(more).toBeHidden();
    await expect(panel.getByRole('button', { name: 'Reset to standard' })).toBeInViewport();
  });

  test('a page shown as a picture can be enlarged', async ({ page }) => {
    // Without its model OCR fails, and the scan stays a picture.
    await page.route('**/*traineddata*', (route) => route.abort());
    await openLibrary(page);
    await openPdf(page, fixture('noisy-scan.pdf'));
    await showBook(page);
    await expect(pageStatus(page)).toContainText('Page 1 of 1', { timeout: 30_000 });
    const picture = shownPages(page).getByRole('img', { name: 'Whole page from PDF page 1, shown as a picture' });
    const fitted = (await picture.boundingBox())!.width;
    await page.getByRole('button', { name: 'Enlarge page 1' }).tap();
    // 1.5 times the 480 points of the PDF page, however narrow the screen is.
    await expect.poll(async () => (await original(page).getByRole('img').boundingBox())!.width).toBeCloseTo(720, 0);
    expect(fitted).toBeLessThan(360);
    await page.getByRole('button', { name: 'Read as a book' }).tap();
    await expect(original(page)).toBeHidden();
    await picture.tap();
    await expect(original(page)).toBeVisible();
  });

  test('large headings never split a word', async ({ page }) => {
    // 120 screens, and each waits for frames that a busy machine is slow to draw.
    test.setTimeout(120_000);
    for (const name of ['Sample novel', 'Sample two-column paper'] as const) {
      await openSample(page, name);
      await changeText(page, async (panel) => {
        const larger = panel.getByRole('button', { name: 'Larger text' });
        while (await larger.getAttribute('aria-disabled') === null) await larger.tap();
        await choose(panel, 'Scroll');
      });
      await stage(page).focus();
      const seen = new Set<string>();
      for (let step = 0; step < 60; step += 1) {
        const words = await page.locator('.reflow-scroller .reflow-heading').evaluateAll((headings) => headings.flatMap((heading) => {
          const node = heading.firstChild as Text;
          return [...node.data.matchAll(/[^\s-]+/g)].map((match) => {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            return { word: match[0], lines: range.getClientRects().length };
          });
        }));
        for (const { word, lines } of words) {
          seen.add(word);
          expect(lines, word).toBe(1);
        }
        await page.keyboard.press('PageDown');
        await page.waitForTimeout(30);
      }
      expect(seen.size).toBeGreaterThan(5);
    }
  });
});

test('a low window keeps a readable area, and its bars come back with a click', async ({ page }) => {
  // 1280 by 1024 at 400 % zoom.
  await page.setViewportSize({ width: 320, height: 256 });
  await openSample(page);
  const area = (await stage(page).boundingBox())!;
  expect(area.height).toBeGreaterThanOrEqual(256);
  // The bars lie over the book, so they leave it alone after a while.
  await expect(page.locator('.reflow-reader')).toHaveAttribute('data-bare', 'true');
  const lines = await shownPages(page).first().locator('.reflow-page-text').evaluate((element) => (
    element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)
  ));
  expect(lines).toBeGreaterThanOrEqual(4);
  await stage(page).click({ position: { x: 160, y: 120 } });
  await expect(page.getByRole('button', { name: 'Next' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a file that is given up or replaced takes its worker with it', async ({ page }) => {
  test.setTimeout(150_000);
  // PDF.js searches a damaged file from end to end, and does not listen while it does.
  const buffer = Buffer.from('1 0 obj\n<<\n'.repeat(2_600_000));
  buffer.write('%PDF-1.4\n');
  const path = test.info().outputPath('endless.pdf');
  writeFileSync(path, buffer);
  for (const { view, label } of [{ view: 'library', label: 'Add PDFs' }, { view: 'inspect', label: 'Local PDF' }]) {
    await page.goto('about:blank');
    await page.goto(`/app#${view}`);
    const isLibrary = view === 'library';
    const choose = page.getByLabel(label);
    if (isLibrary) await setPreparation(page, false);
    for (let turn = 0; turn < 3; turn += 1) {
      // The reader has the whole window, so another book means leaving this one.
      if (isLibrary && turn > 0) await page.getByRole('button', { name: 'Cancel' }).click();
      await choose.setInputFiles(path);
      if (isLibrary) {
        await expect(page.getByRole('progressbar', { name: 'Progress of endless.pdf' })).toBeVisible();
        await openAdded(page).click({ timeout: 20_000 });
        await expect(page.getByText('Opening PDF…')).toBeVisible();
      }
      await expect.poll(() => page.workers().length).toBeGreaterThan(0);
      await page.waitForTimeout(300);
    }
    // The library itself looks for a cover with one more, for at most half a minute.
    await expect.poll(() => page.workers().length, { timeout: isLibrary ? 40_000 : 5000 }).toBe(1);
    if (isLibrary) {
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect.poll(() => page.workers().length, { timeout: 5000 }).toBe(0);
    }
  }
});

test('says that a sample needs a connection when it is not saved', async ({ page }) => {
  await openLibrary(page);
  await page.route('**/fixtures/*.pdf', (route) => route.abort());
  await page.getByRole('button', { name: 'A short novel' }).click();
  await expect(page.getByRole('alert')).toHaveText('The sample could not be loaded. Check your connection and try again.');
});

test('reports each page as it starts and always says when text came from a scan', async ({ page }) => {
  test.setTimeout(60_000);
  await withoutBackgroundWork(page);
  await openLibrary(page);
  await page.evaluate(() => {
    const state = window as unknown as { steps: string[] };
    state.steps = [];
    new MutationObserver(() => {
      const opening = document.querySelector('.reflow-strip');
      const bar = opening?.querySelector('progress');
      const step = `${opening?.querySelector('p')?.textContent ?? ''} ${bar ? `${bar.value}/${bar.max}` : ''}`.trim();
      if (opening && state.steps.at(-1) !== step) state.steps.push(step);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await openPdf(page, fixture('clean-scan.pdf'));
  await showBook(page, 45_000);
  await expect(pageStatus(page)).toContainText('Page 1 of', { timeout: 45_000 });
  const steps = await page.evaluate(() => (window as unknown as { steps: string[] }).steps);
  expect(steps).toContain('Page 1 of 1 is a scan. Reading its text… 0/1');
  await expect(page.getByRole('button', { name: /^Check text/ })).toBeVisible();
  const panel = await openPanel(page, 'About this text');
  await expect(panel).toContainText('The text on PDF page 1 was read from a scan. It may contain mistakes.');
  await expect(panel).not.toContainText('All the text found');
  await expect(panel).not.toContainText(' ms');
});
