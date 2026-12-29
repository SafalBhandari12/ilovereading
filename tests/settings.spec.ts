import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { records } from './reader-page';

const staysInside = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('has one address for each section and brings it into view', async ({ page }) => {
  await page.goto('/app#settings/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy', level: 2 })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Privacy', level: 2 })).toBeInViewport();
  const links = page.getByRole('navigation', { name: 'Sections' }).getByRole('link');
  await expect(links).toHaveCount(13);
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

test('shows the facts before they are copied, with numbers but no names of books', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/app#library');
  await page.getByRole('button', { name: 'A short novel' }).click();
  await expect.poll(async () => (await records(page, 'books')).length, { timeout: 20_000 }).toBe(1);
  await page.goto('/app#settings/diagnostics');
  await expect(page.getByRole('button', { name: 'Copy' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the facts' }).press('Enter');
  const report = page.getByRole('textbox', { name: 'Facts about this app and browser' });
  // The button is gone, so the facts take the focus, and a screen reader reads them out.
  await expect(report).toBeFocused();
  await expect(report).toHaveValue(/Books: 1/);
  expect(await report.inputValue()).not.toMatch(/novel|sample|\.pdf/i);
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByText('Copied. Nothing was sent anywhere.')).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '')).toBe(await report.inputValue());
  // The help page says the same about them.
  await page.goto('/help');
  const help = page.getByRole('listitem').filter({ hasText: 'Settings, Diagnostics' });
  await expect(help).toContainText('how many books you have');
  await expect(help).toContainText('no titles');
  await expect(help).not.toContainText('nothing about your books');
});

test('the help page leads to the feedback form, and the privacy page says what becomes of it', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('listitem').filter({ hasText: 'feedback' }).first()).toContainText('until you delete it');
  await expect(page.getByRole('main')).toContainText('gives your message to GitHub');
  await page.goto('/help');
  await page.getByRole('main').getByRole('link', { name: 'Write feedback' }).click();
  await expect(page.getByLabel('Your message')).toBeVisible();
});

test('fits a 360 pixel screen with large enough targets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/app#settings');
  await expect(page.locator('#about')).toBeVisible();
  await staysInside(page);
  for (const link of await page.getByRole('navigation', { name: 'Sections' }).getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
