import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const staysInside = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('has one address for each section and brings it into view', async ({ page }) => {
  await page.goto('/app#settings/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy', level: 2 })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Privacy', level: 2 })).toBeInViewport();
  const links = page.getByRole('navigation', { name: 'Sections' }).getByRole('link');
  await expect(links).toHaveCount(11);
  for (const link of await links.all()) {
    const id = (await link.getAttribute('href'))!.replace('#settings/', '');
    await expect(page.locator(`section#${id}`).getByRole('heading', { level: 2 })).toHaveText((await link.textContent())!);
  }
  await links.filter({ hasText: 'Diagnostics' }).click();
  await expect(page.getByRole('heading', { name: 'Diagnostics', level: 2 })).toBeInViewport();
});

test('keeps the theme and the reading settings', async ({ page }) => {
  await page.goto('/app#settings/appearance');
  await page.getByRole('group', { name: 'Theme of the app' }).getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('.settings-reading').getByRole('radio', { name: 'Scroll' }).check();
  await expect.poll(async () => JSON.stringify(await page.evaluate(async () => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const request = open.result.transaction('preferences').objectStore('preferences').get('reader');
    await new Promise((resolve) => { request.onsuccess = resolve; });
    open.result.close();
    return request.result;
  }))).toContain('scroll');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.settings-reading').getByRole('radio', { name: 'Scroll' })).toBeChecked();
});

test('fits a 360 pixel screen with large enough targets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/app#settings');
  await expect(page.locator('#about')).toBeVisible();
  await staysInside(page);
  for (const link of await page.getByRole('navigation', { name: 'Sections' }).getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
