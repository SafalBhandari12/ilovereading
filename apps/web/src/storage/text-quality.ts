import type { PageWarning } from '../document/model';
import { result } from './idb';
import { libraryDatabase, pagesOf } from './library-db';
import type { SavedPage } from './library-db';

/** Warnings that make a page worth comparing with the original. */
const doubts: readonly PageWarning[] = [
  'low-confidence-ocr', 'uncertain-order', 'possible-garbled-text', 'meaning-marks-lost', 'prose-in-picture', 'page-damaged', 'text-truncated',
];

export type TextQuality = { recognized: number; doubtful: number[] };

const pagesAtOnce = 50;

/** Looks through the prepared pages of a book, a group at a time. Failed pages are listed with the book itself. */
export async function readTextQuality(bookId: string, signal: AbortSignal): Promise<TextQuality> {
  const database = await libraryDatabase();
  const quality: TextQuality = { recognized: 0, doubtful: [] };
  for (let range = pagesOf(bookId); ;) {
    const group = await result<SavedPage[]>(database.transaction('pages').objectStore('pages').getAll(range, pagesAtOnce));
    signal.throwIfAborted();
    for (const { page, pageIndex, ocr, failed } of group) {
      if (ocr !== null && !failed) quality.recognized += 1;
      if (!failed && page.warnings.some((warning) => doubts.includes(warning))) quality.doubtful.push(pageIndex);
    }
    const last = group.at(-1);
    if (!last || group.length < pagesAtOnce) return quality;
    range = IDBKeyRange.bound([bookId, last.pageIndex], [bookId, Infinity], true);
  }
}
