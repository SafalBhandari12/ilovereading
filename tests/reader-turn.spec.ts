import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { changeText, choose, isWindowsWebkit, openSample, pageStatus, phraseBox, stage } from './reader-page';

test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const book = (page: Page) => page.locator('.reflow-book');
const turning = (page: Page) => page.locator('.reflow-book[data-turning]');

/** Takes hold of the right edge of the book and returns how to move and where the edges are. */
async function takeHold(page: Page) {
  const box = (await book(page).boundingBox())!;
  const y = box.y + box.height * 0.8;
  await page.mouse.move(box.x + box.width - 12, y);
  await page.mouse.down();
  return { box, y, to: (share: number, steps = 6) => page.mouse.move(box.x + box.width * (1 - share), y, { steps }) };
}

/** Where the lifted corner of the leaf is, seen on its back. */
const cornerX = (page: Page) => page.locator('.reflow-page[data-role="back"]').evaluate((back) => {
  let corner = back.querySelector<HTMLElement>('[data-test]');
  if (!corner) {
    corner = Object.assign(document.createElement('i'));
    corner!.dataset.test = '';
    corner!.style.cssText = 'position: absolute; inset-inline-start: 0; inset-block-end: 0; inline-size: 1px; block-size: 1px';
    back.append(corner!);
  }
  return corner!.getBoundingClientRect().x;
});

test('a page follows the mouse from its edge, waits, goes back and goes over', async ({ page }) => {
  await openSample(page);
  const { box, to } = await takeHold(page);
  await to(0.3);
  await expect(turning(page)).toHaveAttribute('data-turning', 'curl');
  const near = await cornerX(page);
  await to(0.6);
  const far = await cornerX(page);
  expect(far).toBeLessThan(near - box.width * 0.15);
  // It stays where it is held.
  await page.waitForTimeout(500);
  expect(await cornerX(page)).toBeCloseTo(far, 0);
  await to(0.1);
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(turning(page)).toHaveCount(0);
  await expect(pageStatus(page)).toContainText('Pages 1–2');

  await takeHold(page);
  await to(0.7);
  await page.mouse.up();
  await expect(turning(page)).toHaveCount(0);
  await expect(pageStatus(page)).toContainText('Pages 3–4');
});

test('Escape lets go of a page that is held', async ({ page }) => {
  await openSample(page);
  const { to } = await takeHold(page);
  await to(0.7);
  await expect(turning(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(turning(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(pageStatus(page)).toContainText('Pages 1–2');
});

test('a mouse on the text selects words and never turns the page', async ({ page }) => {
  await openSample(page);
  const from = await phraseBox(page, 'counted lamps');
  await page.mouse.move(from.right, from.middle);
  await page.mouse.down();
  await page.mouse.move(from.left - 300, from.middle + 90, { steps: 8 });
  await expect(turning(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString().length)).toBeGreaterThan(5);
  await expect(page.getByRole('toolbar', { name: 'Selected text' })).toBeVisible();
  await expect(pageStatus(page)).toContainText('Pages 1–2');
});

test('pages slide or change at once when the reader wants that', async ({ page }) => {
  await openSample(page);
  await changeText(page, (panel) => choose(panel, 'Slide'));
  await stage(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(turning(page)).toHaveAttribute('data-turning', 'slide');
  await expect(turning(page)).toHaveCount(0);
  await expect(pageStatus(page)).toContainText('Pages 3–4');

  await changeText(page, (panel) => panel.getByRole('group', { name: 'Page turn' }).getByRole('radio', { name: 'None' }).check({ force: true }));
  await page.evaluate(() => {
    const state = window as unknown as { turns: number };
    state.turns = 0;
    new MutationObserver((records) => {
      state.turns += records.filter(({ target }) => (target as HTMLElement).dataset.turning !== undefined).length;
    }).observe(document.querySelector('.reflow-stage')!, { subtree: true, attributes: true, attributeFilter: ['data-turning'] });
  });
  await stage(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).toContainText('Pages 5–6');
  expect(await page.evaluate(() => (window as unknown as { turns: number }).turns)).toBe(0);
});

test('the edges of the pages show how much has been read', async ({ page }) => {
  await openSample(page);
  const edges = () => book(page).evaluate((element) => (
    ['--edges-left', '--edges-right'].map((name) => parseFloat(getComputedStyle(element).getPropertyValue(name)))
  ));
  const [left, right] = await edges();
  expect(left!).toBeLessThan(right!);
  await stage(page).focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  const [leftAfter, rightAfter] = await edges();
  expect(leftAfter!).toBeGreaterThan(rightAfter!);
});

test('the sound of paper is off until it is wanted', async ({ page, browserName }) => {
  test.skip(isWindowsWebkit(browserName), 'The Windows build of WebKit has no Web Audio.');
  await page.addInitScript(() => {
    const state = window as unknown as { sounds: number };
    state.sounds = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      state.sounds += 1;
      Reflect.apply(start, this, args);
    };
  });
  const sounds = () => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
  await openSample(page);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  await expect(turning(page)).toHaveCount(0);
  expect(await sounds()).toBe(0);
  await changeText(page, (panel) => panel.getByRole('switch', { name: 'Sound of paper' }).check());
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(pageStatus(page)).toContainText('Pages 5–6');
  expect(await sounds()).toBe(1);
});

test('a turn is drawn without long pauses', async ({ page }) => {
  await openSample(page);
  await stage(page).focus();
  const frames: number[] = [];
  for (let turn = 0; turn < 3; turn += 1) {
    await page.evaluate(() => {
      const state = window as unknown as { frames: number[]; isWatching: boolean };
      state.frames = [];
      state.isWatching = true;
      let before: number | undefined;
      const watch = (now: number) => {
        if (before !== undefined && document.querySelector('.reflow-book[data-turning]')) state.frames.push(now - before);
        before = now;
        if (state.isWatching) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await page.keyboard.press('ArrowRight');
    await expect(turning(page)).toHaveCount(1);
    await expect(turning(page)).toHaveCount(0, { timeout: 20_000 });
    frames.push(...await page.evaluate(() => {
      const state = window as unknown as { frames: number[]; isWatching: boolean };
      state.isWatching = false;
      return state.frames;
    }));
  }
  frames.sort((a, b) => a - b);
  const [median, late] = [frames[Math.floor(frames.length / 2)]!, frames[Math.floor(frames.length * 0.95)]!];
  test.info().annotations.push({ type: 'timing', description: JSON.stringify({ count: frames.length, median, late }) });
  console.log('page turn', JSON.stringify({ count: frames.length, median, late, longest: frames.at(-1) }));
  // Without a graphics card every frame is painted by the processor. With one, a small laptop shows 60 a second.
  expect(median).toBeLessThan(150);
});

test('a page arrives even when the browser stops drawing', async ({ page }) => {
  await openSample(page);
  await stage(page).focus();
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).toContainText('Pages 3–4');
  await expect(turning(page)).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await expect(pageStatus(page)).toContainText('Pages 1–2');
});

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('an enlarged page is moved around and never turned, and a second finger ends a turn', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium lets a test send raw touches.');
    await openSample(page);
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
    await touch('touchStart', [[320, 420]]);
    for (const x of [300, 270, 240]) await touch('touchMove', [[x, 420]]);
    await expect(turning(page)).toHaveCount(1);
    await touch('touchStart', [[240, 420], [100, 500]]);
    await expect(turning(page)).toHaveCount(0);
    await touch('touchEnd', []);
    await expect(pageStatus(page)).toContainText('Page 1 of');

    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    await expect.poll(() => page.evaluate(() => visualViewport?.scale)).toBeGreaterThan(1.5);
    await touch('touchStart', [[320, 420]]);
    for (const x of [280, 220, 160, 100]) await touch('touchMove', [[x, 420]]);
    await touch('touchEnd', []);
    await page.waitForTimeout(400);
    await expect(turning(page)).toHaveCount(0);
    await expect(pageStatus(page)).toContainText('Page 1 of');
  });
});
