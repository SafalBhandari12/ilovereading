import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { serveTourDemo } from '../apps/web/src/onboarding/demo/serve.ts';
import { records } from './reader-page';

const tour = (page: Page) => page.getByRole('dialog', { name: 'Tour of Offline Reader' });
const step = (page: Page, number: number) => tour(page).getByRole('heading', { name: `Step ${number} of 8` });
const next = (page: Page) => tour(page).getByRole('button', { name: 'Next' });

async function openHelp(page: Page) {
  await page.goto('/app#settings/help');
  await expect(page.getByRole('heading', { name: 'Help', level: 2 })).toBeFocused();
}

const staysInside = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.describe('tour', () => {
  test('leads through every step with something to try, by keyboard only', async ({ page }) => {
    await openHelp(page);
    await page.getByRole('button', { name: 'Start the tour' }).focus();
    await page.keyboard.press('Enter');
    await expect(step(page, 1)).toBeFocused();

    await next(page).press('Enter');
    await expect(step(page, 2)).toBeFocused();
    await tour(page).getByRole('radio', { name: 'Connected', exact: true }).press('ArrowRight');
    await expect(tour(page).getByRole('status')).toHaveText('Your book is still open.');

    await next(page).press('Enter');
    await next(page).press('Enter');
    await expect(step(page, 4)).toBeFocused();
    await tour(page).getByRole('slider', { name: 'Size of the text' }).press('End');
    await expect(tour(page).getByRole('radio', { name: 'Book', exact: true })).toBeChecked();
    await expect(tour(page).locator('.tour-paper')).toHaveCSS('font-size', '30px');

    await next(page).press('Enter');
    await tour(page).getByRole('radio', { name: 'Dark' }).press('Space');
    await tour(page).getByRole('radio', { name: 'None' }).press('Space');
    await expect(tour(page).locator('.tour-paper')).toHaveCSS('background-color', 'rgb(30, 31, 33)');

    await next(page).press('Enter');
    const sentence = tour(page).getByRole('button', { name: 'Nobody had asked' });
    await sentence.press('Enter');
    await expect(sentence).toHaveAttribute('aria-pressed', 'true');
    await tour(page).getByLabel('Your note').fill('Who was it?');

    await next(page).press('Enter');
    await tour(page).getByLabel('Search in this text').fill('NOBODY');
    await expect(tour(page).locator('mark')).toHaveCount(2);
    await tour(page).getByRole('button', { name: 'ebb' }).press('Enter');
    await expect(tour(page).getByText('a gradual decline')).toBeVisible();

    await next(page).press('Enter');
    await expect(step(page, 8)).toBeFocused();
    await tour(page).getByRole('slider', { name: 'Place in the book' }).press('End');
    await expect(tour(page).getByText('100% read')).toBeVisible();
    await tour(page).getByRole('button', { name: 'Back' }).press('Enter');
    await expect(step(page, 7)).toBeFocused();
    await next(page).press('Enter');
    await tour(page).getByRole('button', { name: 'Finish' }).press('Enter');
    await expect(tour(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start the tour' })).toBeFocused();
    // What was tried is gone, and the notes of the reader are untouched.
    expect(await records(page, 'annotations')).toEqual([]);
  });

  test('can be left at any step, goes on there later, and can start over', async ({ page }) => {
    await openHelp(page);
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await next(page).click();
    await next(page).click();
    await expect(step(page, 3)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tour(page)).toHaveCount(0);
    // A page that is reloaded at the same moment can lose what it is just writing.
    await expect.poll(async () => (await records<{ id: string; value: { status: string; step: number } }>(page, 'preferences')).find(({ id }) => id === 'onboarding')?.value).toMatchObject({ status: 'left', step: 2 });

    await page.reload();
    await page.getByRole('button', { name: 'Go on with the tour' }).click();
    await expect(step(page, 3)).toBeVisible();
    await tour(page).getByRole('button', { name: 'Skip the tour' }).click();
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await expect(step(page, 1)).toBeVisible();
  });

  test('really adds a sample, and says so only when it is stored', async ({ page }) => {
    await openHelp(page);
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await next(page).click();
    await next(page).click();
    await tour(page).getByRole('button', { name: 'A short novel' }).click();
    await expect(tour(page).getByText('It is in your library now.')).toBeVisible({ timeout: 20_000 });
    expect(await records(page, 'books')).toHaveLength(1);
  });

  test('links to the real settings and closes on the way', async ({ page }) => {
    await openHelp(page);
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await next(page).click();
    await tour(page).getByRole('link', { name: 'Save the app for offline use' }).click();
    await expect(tour(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Offline use', level: 2 })).toBeInViewport();
  });

  test('fits a 360 pixel screen without motion', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openHelp(page);
    await page.getByRole('button', { name: 'Start the tour' }).click();
    for (let number = 1; number <= 8; number += 1) {
      await expect(step(page, number)).toBeVisible();
      const size = await tour(page).locator('.tour-body').evaluate((body) => [body.scrollWidth, body.clientWidth, body.getAnimations({ subtree: true }).length]);
      expect(size[0]).toBeLessThanOrEqual(size[1]!);
      expect(size[2]).toBe(0);
      if (number < 8) await next(page).click();
    }
  });
});

test.describe('invitation', () => {
  let demo: Awaited<ReturnType<typeof serveTourDemo>>;
  test.beforeAll(async () => {
    test.setTimeout(90_000);
    demo = await serveTourDemo(fileURLToPath(new URL(`../test-results/tour-demo-${test.info().workerIndex}`, import.meta.url)));
  });
  test.afterAll(() => demo?.close());

  test('is an offer that never opens by itself and does not come back', async ({ page }) => {
    await page.goto(demo.url);
    await expect(page.getByRole('complementary', { name: 'New here?' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByText('New here?')).toBeHidden();
    await page.reload();
    await expect(page.getByText('The books are below.')).toBeVisible();
    await expect(page.getByText('New here?')).toHaveCount(0);
  });

  test('keeps the tour open while a book is added', async ({ page }) => {
    await page.goto(demo.url);
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await next(page).click();
    await next(page).click();
    await tour(page).getByRole('button', { name: 'A short novel' }).click();
    await expect(tour(page).getByText('It is in your library now.')).toBeVisible({ timeout: 20_000 });
    await tour(page).getByRole('button', { name: 'Close the tour' }).click();
    await expect(page.getByText('New here?')).toBeHidden();
  });
});

test.describe('landing page', () => {
  test('is a page without scripts that leads to the reader and shows its picture quickly', async ({ page }) => {
    const failed: string[] = [];
    page.on('response', (response) => { if (response.status() >= 400) failed.push(response.url()); });
    page.on('console', (message) => { if (message.type() === 'error') failed.push(message.text()); });
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.addInitScript(() => {
      new PerformanceObserver((list) => { (window as unknown as { shownAt: number }).shownAt = list.getEntries().at(-1)!.startTime; })
        .observe({ type: 'largest-contentful-paint', buffered: true });
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Read your PDFs like books');
    await expect(page.locator('script')).toHaveCount(0);
    expect(requests.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
    expect(failed).toEqual([]);
    // On this machine, without a network in between.
    expect(await page.evaluate(() => (window as unknown as { shownAt: number }).shownAt)).toBeLessThan(2500);
    await page.getByRole('link', { name: 'Open the reader' }).first().click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  });

  test('has pages for help, privacy and licences whose links all work', async ({ page, request }) => {
    const links = new Set<string>();
    for (const path of ['/', '/help', '/privacy', '/licences']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      for (const href of await page.locator('a[href^="/"]').evaluateAll((all) => all.map((link) => link.getAttribute('href')!))) links.add(href);
    }
    for (const href of links) expect((await request.get(href)).status(), href).toBe(200);
  });

  test('fits a 360 pixel screen in both themes', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      for (const path of ['/', '/help', '/privacy', '/licences']) {
        await page.goto(path);
        await staysInside(page);
      }
    }
  });

  test('can be installed as an app', async ({ request }) => {
    const manifest = await (await request.get('/manifest.webmanifest')).json() as { start_url: string; icons: { src: string; sizes: string }[] };
    expect(manifest.start_url).toBe('/app');
    for (const { src, sizes } of manifest.icons) {
      const bytes = await (await request.get(src)).body();
      // The size in the header of the PNG is the size that the manifest promises.
      if (src.endsWith('.png')) expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(sizes);
    }
  });
});
