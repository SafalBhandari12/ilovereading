import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { StoredBook } from '../apps/web/src/storage/library-db';
import { announcement, chooser, records } from './reader-page';

export { chooser, openLibrary, queue } from './reader-page';

export const shelf = (page: Page) => page.getByRole('list', { name: 'All books' }).getByRole('listitem');
/** A book by the title that the library shows. */
export const bookCalled = (page: Page, title: string) => shelf(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });

/** Waits until every book has its title and cover, and its page count if it can be opened. */
export async function waitForDetails(page: Page) {
  await expect.poll(async () => {
    const [books, details] = [await records<StoredBook>(page, 'books'), await records<{ bookId: string; foundIn?: string }>(page, 'details')];
    // Not before there is a book.
    return books.length > 0 && books.every(({ id, fileId }) => details.some(({ bookId, foundIn }) => bookId === id && foundIn === fileId));
  }, { timeout: 30_000 }).toBe(true);
}

export async function addBook(page: Page, path: string, name: string) {
  await chooser(page).setInputFiles(path);
  await expect(announcement(page, `Added ${name}.`)).toBeAttached({ timeout: 60_000 });
  await waitForDetails(page);
}

export async function openDetails(page: Page, title: string) {
  await page.getByRole('link', { name: `Details of ${title}` }).click();
  await expect(page.getByRole('heading', { name: title, level: 2 })).toBeFocused();
}

export async function setPreparation(page: Page, isOn: boolean) {
  await page.getByRole('checkbox', { name: 'Prepare books in the background' }).setChecked(isOn);
  // The box shows the choice before it is stored.
  await expect.poll(async () => (await records<{ id: string; value: unknown }>(page, 'preferences')).find(({ id }) => id === 'preparation')?.value ?? { isOn: true }).toEqual({ isOn });
}

/** Opens a book in the reader, from its place on the shelf. */
export const openBook = (page: Page, title: string | RegExp) => (
  shelf(page).getByRole('heading', { name: title, exact: true }).getByRole('link').click()
);

/** The way back that the reader offers. */
export async function backToLibrary(page: Page) {
  await page.getByRole('button', { name: 'Back to library' }).first().click();
  await expect(page.getByRole('heading', { name: 'Library', level: 2, exact: true })).toBeVisible();
}
