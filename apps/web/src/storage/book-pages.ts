import type { OutlineEntry } from '../document/chapters';
import { StorageError } from './errors';
import { result } from './idb';
import { updateBook } from './journal';
import { libraryDatabase, writeLibrary } from './library-db';
import type { SavedPage, StoredBook, TextState } from './library-db';

/**
 * Versions of the code that reads pages. Raise `extraction` when document/extract-page.ts finds
 * something else in the same file, and `ocr` when recognition or its preparation changes.
 * Changes to reconstruct.ts need nothing here: a stored built text only counts for the code that built it, see built-texts.ts.
 */
export const textVersions = { extraction: 2, ocr: 2 };

/** The first page of a book also keeps the table of contents of the file, so that no list of books has to load it. */
export type StoredPage = SavedPage & { outline?: OutlineEntry[] };

/** Scanned pages are read again only for a new recognition, because each one takes seconds. */
export const isCurrent = ({ extraction, ocr }: SavedPage) => (
  ocr === null ? extraction === textVersions.extraction : ocr === textVersions.ocr
);

export const isReadable = ({ pageCount, text }: StoredBook) => pageCount !== null && text.savedPages >= pageCount;
export const isUpToDate = ({ pageCount, text }: StoredBook) => (
  pageCount !== null && text.nextPage >= pageCount
  && text.extraction === textVersions.extraction && text.ocr === textVersions.ocr
);

/** Records what opening the file showed, and starts a new pass over its pages when the code has changed since the last one. */
export function beginText(bookId: string, fileId: string, pageCount: number, isProtected: boolean): Promise<StoredBook> {
  return writeLibrary(['books'], (transaction) => updateBook(transaction, bookId, ({ fileId: current, text }) => {
    if (current !== fileId) throw new StorageError('replaced');
    const isSameVersion = text.extraction === textVersions.extraction && text.ocr === textVersions.ocr;
    return { pageCount, problem: isProtected ? 'password' : null, text: isSameVersion ? text : { ...text, ...textVersions, nextPage: 0 } };
  }));
}

/** Null when the page is the turn of another tab, which can only happen without Web Locks. */
export function advance({ nextPage, savedPages, failedPages, ...versions }: TextState, pageIndex: number, failed: boolean): TextState | null {
  if (pageIndex !== nextPage && !failedPages.includes(pageIndex)) return null;
  const others = failedPages.filter((index) => index !== pageIndex);
  const next = pageIndex === nextPage ? nextPage + 1 : nextPage;
  return {
    ...versions,
    nextPage: next,
    savedPages: Math.max(savedPages, next),
    failedPages: failed ? [...others, pageIndex].sort((a, b) => a - b) : others,
  };
}

/** Saves one page and moves the resume point in the same transaction. */
export function savePage(saved: StoredPage, fileId: string): Promise<StoredBook> {
  const { bookId, pageIndex, failed } = saved;
  return writeLibrary(['books', 'pages'], async (transaction) => {
    const book = await updateBook(transaction, bookId, ({ fileId: current, text }) => {
      if (current !== fileId) throw new StorageError('replaced');
      const next = advance(text, pageIndex, failed);
      if (!next) throw new StorageError('busy');
      return { text: next };
    });
    transaction.objectStore('pages').put(saved);
    return book;
  });
}

export async function getPage(bookId: string, pageIndex: number): Promise<StoredPage | undefined> {
  return result((await libraryDatabase()).transaction('pages').objectStore('pages').get([bookId, pageIndex]));
}

/** The browser hands over one group at a time, because a long book can be larger than it moves in one piece. */
const pagesAtOnce = 50;

/** The pages of a book in order, or only the first ones. */
export async function getPages(bookId: string, count = Infinity): Promise<StoredPage[]> {
  const database = await libraryDatabase();
  const pages: StoredPage[] = [];
  for (let range = IDBKeyRange.bound([bookId, 0], [bookId, count], false, true); ;) {
    const group = await result<StoredPage[]>(database.transaction('pages').objectStore('pages').getAll(range, pagesAtOnce));
    pages.push(...group);
    const last = group.at(-1);
    if (!last || group.length < pagesAtOnce) return pages;
    range = IDBKeyRange.bound([bookId, last.pageIndex], [bookId, count], true, true);
  }
}
