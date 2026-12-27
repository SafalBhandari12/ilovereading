import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import type { Locator } from '../apps/web/src/document/model';
import type { StoreName } from './reader-page';
import { serveNotesDemo } from '../apps/web/src/notes/demo/serve.ts';

// The demo page of notes, statistics and corrections, used until and beside the reader itself.

export const serve = ({ project, workerIndex }: TestInfo, name: string) => serveNotesDemo(join(project.outputDir, `${name}-demo-${workerIndex}`));

export const bookId = 'book-1';
export const storedBook = (id: string, name: string) => ({
  id, fileId: id, store: 'opfs', name, size: 1, sha256: `sha-${id}`, addedAt: 1, pageCount: 10, damaged: false, problem: null,
  text: { extraction: 1, ocr: 1, nextPage: 10, savedPages: 10, failedPages: [] },
});

export async function open(page: Page, url: string, hash: string, query = '') {
  await page.goto(`${url}${query}${hash}`);
  await page.waitForFunction(() => 'notesDemo' in window);
}

/** Stores records without the views, then loads the page again. */
export async function seed(page: Page, url: string, hash: string, records: Record<string, unknown[]>, query = '') {
  await open(page, url, '');
  await page.evaluate((all) => window.notesDemo.seed(all), records);
  await page.goto('about:blank');
  await open(page, url, hash, query);
}

export const locate = (page: Page, block: number, words: string): Promise<Locator | null> => (
  page.evaluate(([at, text]) => window.notesDemo.locate(at, text), [block, words] as const)
);

export function stored<T>(page: Page, store: StoreName | 'sessions' | 'coverage' | 'corrections' | 'preferences') {
  return page.evaluate(async (name) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const request = open.result.transaction(name).objectStore(name).getAll();
    await new Promise((resolve) => { request.onsuccess = resolve; });
    open.result.close();
    return request.result;
  }, store) as Promise<T[]>;
}
