import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { addBook, openDetails, openLibrary, shelf } from './library-page';
import {
  choose, closePanel, fixture, marks, openPanel, openSample, original, pageStatus, records, selectWithMouse, settled, showBook, showOriginal, stage,
} from './reader-page';

test.describe.configure({ timeout: 120_000 });

const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * One line for each fault, with the first places where it was found. The order of the headings is not
 * asked of the text of a book: a page can begin with a heading of any level, as its author wrote it.
 */
async function faults(page: Page, where: string) {
  const all = await new AxeBuilder({ page }).withTags(rules).disableRules('heading-order').analyze();
  const headings = await new AxeBuilder({ page }).withRules('heading-order').exclude('.reflow-page').analyze();
  const violations = [...all.violations, ...headings.violations];
  return violations.map(({ id, impact, nodes }) => (
    `${where}: ${id} (${impact}) ×${nodes.length} ${nodes.slice(0, 3).map(({ target, any }) => `${target.join(' ')} ${any[0]?.message ?? ''}`).join(' | ')}`
  ));
}

const go = async (page: Page, hash: string, heading: string | RegExp) => {
  await page.evaluate((to) => { location.hash = to; }, hash);
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
};

async function libraryWithBook(page: Page) {
  await openLibrary(page);
  await addBook(page, fixture('novel.pdf'), 'novel.pdf');
}

/** The form with facts, the whole message and the warning before the public page. */
async function fillFeedback(page: Page) {
  await page.getByLabel('Your message').fill(`It stops when I turn a page ${'averyverylongword'.repeat(8)}`);
  await page.getByLabel('Add facts about this app and browser').check();
  await expect(page.getByLabel('Facts that will be added')).toBeVisible();
  await page.getByText('Show the whole message').click();
  await page.getByRole('button', { name: 'Report it in public…' }).click();
  await expect(page.getByRole('link', { name: 'Open the public form' })).toBeVisible();
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} colours`, () => {
    test.use({ colorScheme, viewport: { width: 1280, height: 860 }, contextOptions: { reducedMotion: 'reduce' } });

    test('the public pages have no known fault', async ({ page }) => {
      const found: string[] = [];
      for (const path of ['/', '/help', '/privacy', '/licences', '/nothing-here']) {
        await page.goto(path);
        found.push(...await faults(page, path));
      }
      expect(found).toEqual([]);
    });

    test('the views and their dialogs have no known fault', async ({ page }) => {
      const found: string[] = [];
      await openLibrary(page);
      found.push(...await faults(page, 'empty library'));
      await addBook(page, fixture('novel.pdf'), 'novel.pdf');
      found.push(...await faults(page, 'library'));
      await page.getByRole('button', { name: 'Collections and tags' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      found.push(...await faults(page, 'collections dialog'));
      await page.keyboard.press('Escape');
      await openDetails(page, await shelf(page).getByRole('heading').first().innerText());
      found.push(...await faults(page, 'details'));
      await page.getByRole('button', { name: 'Delete this book' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      found.push(...await faults(page, 'delete dialog'));
      await page.keyboard.press('Escape');
      for (const [hash, heading] of [['#notes', 'Notes and highlights'], ['#stats', 'Statistics'], ['#dictionary', 'Dictionary'], ['#settings', 'Settings'], ['#feedback', 'Feedback'], ['#inspect', 'Inspect a PDF'], ['#device', 'This browser']] as const) {
        await go(page, hash, heading);
        await page.waitForTimeout(300);
        found.push(...await faults(page, hash));
      }
      await go(page, '#feedback', 'Feedback');
      await fillFeedback(page);
      found.push(...await faults(page, 'feedback with everything open'));
      await go(page, '#settings/help', 'Help');
      await page.getByRole('button', { name: 'Start the tour' }).click();
      await expect(page.getByRole('dialog', { name: /^Tour of/ })).toBeVisible();
      found.push(...await faults(page, 'tour'));
      expect(found).toEqual([]);
    });

    test('the reader, its panels and its menus have no known fault', async ({ page }) => {
      const found: string[] = [];
      await openSample(page);
      found.push(...await faults(page, 'book'));
      for (const name of ['Contents', 'Search', 'Notes', 'Appearance', 'Scene', 'About this text'] as const) {
        const panel = await openPanel(page, name);
        found.push(...await faults(page, `panel ${name}`));
        await closePanel(panel);
      }
      await selectWithMouse(page, 'dark one', 'corner of');
      const menu = page.getByRole('toolbar', { name: 'Selected text' });
      await expect(menu).toBeVisible();
      found.push(...await faults(page, 'selection menu'));
      await menu.getByRole('button', { name: 'Highlight' }).click();
      await marks(page).first().click();
      await page.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: 'Add note' }).click();
      await expect(page.getByRole('region', { name: 'Add note' })).toBeVisible();
      found.push(...await faults(page, 'note form'));
      await page.keyboard.press('Escape');
      await settled(page);
      await selectWithMouse(page, 'lamps', 'lamps');
      await page.getByRole('button', { name: 'Define' }).click();
      await expect(page.getByRole('region', { name: 'lamps', exact: true })).toBeVisible();
      found.push(...await faults(page, 'definition'));
      await page.keyboard.press('Escape');
      await showOriginal(page);
      await expect(original(page).locator('canvas').first()).toBeVisible();
      found.push(...await faults(page, 'original pages'));
      expect(found).toEqual([]);
    });
  });
}

test('import, read, highlight, note, search and settings work with the keyboard alone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLibrary(page);
  const focused = () => page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    return element.getAttribute('aria-label') ?? (element as HTMLInputElement).labels?.[0]?.innerText ?? element.innerText;
  });
  /** Goes there as a person would. Fails when the way is endless. */
  const tabTo = async (name: RegExp, limit = 60) => {
    for (let step = 0; step < limit; step += 1) {
      await page.keyboard.press('Tab');
      if (name.test((await focused()).trim())) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('Skip to content');
  await page.keyboard.press('Enter');
  await tabTo(/^Add PDFs/);
  const chosen = page.waitForEvent('filechooser', { timeout: 15_000 });
  // The browser has to know first that the test answers for the person.
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  const files = await chosen;
  await files.setFiles(fixture('novel.pdf'));
  const book = shelf(page).getByRole('heading').getByRole('link').first();
  await expect(book).toBeVisible({ timeout: 30_000 });
  await book.focus();
  await page.keyboard.press('Enter');
  await showBook(page);
  await expect(stage(page)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(pageStatus(page)).not.toContainText(/Pages? 1\b/);
  await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
  await settled(page);

  // A word is chosen, marked and gets a note.
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('toolbar', { name: 'Selected text' }).locator(':focus')).toHaveCount(1);
  await tabTo(/^Add note$/, 12);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Add note' }).getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Written without a mouse');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await records<{ note?: string }>(page, 'annotations')).map(({ note }) => note)).toEqual(['Written without a mouse']);

  await page.keyboard.press('Control+f');
  await expect(page.getByRole('searchbox', { name: 'Search in this book' })).toBeFocused();
  await page.keyboard.type('harbour');
  const results = page.getByRole('region', { name: 'Search', exact: true }).getByRole('listitem').getByRole('button');
  await expect(results.first()).toBeVisible();
  await tabTo(/harbour/i, 12);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Back to page/ })).toBeVisible();

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to library' }).press('Enter');
  await tabTo(/^Settings$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  await page.getByRole('radio', { name: 'Dark' }).first().focus();
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test.describe('large text and zoom', () => {
  // 1280 pixels at 400%, which WCAG 1.4.10 asks for, and 200% of a laptop.
  for (const viewport of [{ width: 320, height: 256 }, { width: 640, height: 400 }]) {
    test(`every view fits ${viewport.width} by ${viewport.height} without scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await libraryWithBook(page);
      await page.setViewportSize(viewport);
      const wide: string[] = [];
      const check = async (where: string) => {
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (extra > 0) wide.push(`${where} by ${extra} px`);
      };
      for (const path of ['/', '/help', '/privacy', '/licences', '/nothing-here', '/app#library', '/app#notes', '/app#stats', '/app#dictionary', '/app#settings', '/app#device', '/app#inspect', '/app#feedback']) {
        await page.goto(path);
        await page.waitForTimeout(400);
        await check(path);
      }
      await fillFeedback(page);
      await check('feedback with everything open');
      await openSample(page);
      await check('book');
      // A person has to be able to read in what is left of the window.
      const room = (await stage(page).boundingBox())!;
      expect(room.height, 'room for the text').toBeGreaterThan(viewport.height / 3);
      await openPanel(page, 'Appearance');
      await check('panel Appearance');
      await page.keyboard.press('Escape');
      await showOriginal(page);
      await check('original pages');
      expect(wide).toEqual([]);
    });
  }

  test('text at twice its size does not hide any control', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await libraryWithBook(page);
    // The setting of the browser itself, which media queries follow too.
    const session = await page.context().newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    const cut: string[] = [];
    for (const view of ['#library', '#notes', '#stats', '#dictionary', '#settings', '#device', '#inspect', '#feedback']) {
      await page.goto(`/app${view}`);
      await page.waitForTimeout(400);
      if (view === '#feedback') await fillFeedback(page);
      expect(await page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, window.matchMedia('(min-width: 41rem)').matches])).toEqual(['32px', false]);
      cut.push(...await page.evaluate((where) => [...document.querySelectorAll<HTMLElement>('button, a, select, input:not([type=file]), h2')].flatMap((element) => {
        if (!element.checkVisibility() || element.closest('.visually-hidden, .shell-skip')) return [];
        const box = element.getBoundingClientRect();
        const isCut = box.right > window.innerWidth + 1 || (element.matches('button, a') && element.scrollWidth > element.clientWidth + 2 && getComputedStyle(element).overflowX === 'hidden');
        return isCut ? [`${where} ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40)}`] : [];
      }), view));
    }
    expect(cut).toEqual([]);
  });
});

test('with the colours of the system the focus, the choice and a highlight can still be seen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await openSample(page);
  await selectWithMouse(page, 'dark one', 'corner of');
  await page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Highlight' }).click();
  const look = await marks(page).first().evaluate((mark) => {
    const [own, around] = [getComputedStyle(mark), getComputedStyle(mark.closest('.reflow-page')!)];
    return { differs: own.backgroundColor !== around.backgroundColor || own.textDecorationLine !== 'none' || own.outlineStyle !== 'none' || own.borderBottomStyle !== 'none' };
  });
  expect(look.differs).toBe(true);
  // What is chosen differs from what is not, by more than the colours that the system has replaced.
  const differs = (choice: Locator, other: Locator) => Promise.all([choice, other].map((option) => option.evaluate((element) => {
    const { backgroundColor, outlineStyle, outlineColor, borderColor } = getComputedStyle(element);
    return JSON.stringify({ backgroundColor, outlineStyle, outlineColor, borderColor });
  }))).then(([chosen, rest]) => chosen !== rest);
  const appearance = await openPanel(page, 'Appearance');
  const turns = appearance.getByRole('group', { name: 'Page turn' });
  expect(await differs(turns.locator('input:checked + span'), turns.locator('input:not(:checked) + span').first()), 'choice in the reader').toBe(true);
  await page.goto('/app#settings/appearance');
  const themes = page.getByRole('group', { name: 'Theme of the app' });
  await expect(themes.getByRole('radio', { name: 'Like the device' })).toBeChecked();
  expect(await differs(themes.locator('label:has(:checked)'), themes.locator('label:not(:has(:checked))').first()), 'choice in the settings').toBe(true);
  for (const view of ['#library', '#settings']) {
    await page.goto(`/app${view}`);
    await page.waitForTimeout(400);
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('Tab');
    // The title of a book draws it around the whole card.
    const outlines = await page.evaluate(() => [null, '::after'].map((part) => {
      const style = getComputedStyle(document.activeElement!, part);
      return part && style.content === 'none' ? '' : `${style.outlineStyle} ${style.outlineWidth}`;
    }).join('\n'));
    expect(outlines, view).toMatch(/^(solid|auto|double|dashed) [1-9]/m);
  }
});

/**
 * What moves while a page is turned and while a scene is on. Pages are turned by a script and not by an
 * animation of the browser, so a mark on the book tells it.
 */
async function motionIn(page: Page) {
  await openSample(page);
  await page.evaluate(() => {
    const book = document.querySelector('.reflow-book')!;
    new MutationObserver(() => { book.toggleAttribute('data-has-turned', true); }).observe(book, { attributes: true, attributeFilter: ['data-turning'] });
  });
  const animations = () => page.evaluate(() => document.getAnimations().filter((animation) => {
    const { duration = 0 } = animation.effect?.getComputedTiming() ?? {};
    const moves = (animation.effect as KeyframeEffect | null)?.getKeyframes().some((frame) => 'transform' in frame || 'translate' in frame || 'rotate' in frame);
    return animation.playState === 'running' && Number(duration) > 50 && moves;
  }).length);
  const before = await pageStatus(page).textContent();
  await page.getByRole('button', { name: 'Next' }).click();
  const whileTurning = await animations();
  await expect(pageStatus(page)).not.toHaveText(before!);
  await expect(page.locator('.reflow-book[data-turning]')).toHaveCount(0);
  const hasTurned = await page.locator('.reflow-book[data-has-turned]').count() > 0;
  const panel = await openPanel(page, 'Scene');
  const withPanel = await animations();
  await choose(panel, 'Rainy evening').catch(() => panel.getByRole('radio', { name: /Rainy evening/ }).check({ force: true }));
  await expect(page.locator('.scene-backdrop')).toBeAttached();
  await page.waitForTimeout(500);
  return { hasTurned, whileTurning, withPanel, inScene: await animations() };
}

test('with less motion asked for, nothing turns, slides or drifts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await motionIn(page)).toEqual({ hasTurned: false, whileTurning: 0, withPanel: 0, inScene: 0 });
});

// Without this the test above could look at the wrong place and pass.
test('without that wish the same places do move', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { hasTurned, inScene } = await motionIn(page);
  expect(hasTurned).toBe(true);
  expect(inScene).toBeGreaterThan(0);
});
