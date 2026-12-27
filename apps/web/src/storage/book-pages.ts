import { StorageError } from './errors';
import { result } from './idb';
import { updateBook } from './journal';
import { libraryDatabase, pagesOf, writeLibrary } from './library-db';
import type { SavedPage, StoredBook, TextState } from './library-db';

/**
 * Versions of the code that reads pages. Raise `extraction` when document/extract-page.ts finds
 * something else in the same file, and `ocr` when recognition or its preparation changes.
 * Building the book from its pages is not stored, so changes to reconstruct.ts need nothing here.
 */
export const textVersions = { extraction: 1, ocr: 1 };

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
export function savePage(saved: SavedPage, fileId: string): Promise<StoredBook> {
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

export async function getPage(bookId: string, pageIndex: number): Promise<SavedPage | undefined> {
  return result((await libraryDatabase()).transaction('pages').objectStore('pages').get([bookId, pageIndex]));
}

/** The browser hands over one group at a time, because a long book can be larger than it moves in one piece. */
const pagesAtOnce = 50;

export async function getPages(bookId: string): Promise<SavedPage[]> {
  const database = await libraryDatabase();
  const pages: SavedPage[] = [];
  for (let range = pagesOf(bookId); ;) {
    const group = await result<SavedPage[]>(database.transaction('pages').objectStore('pages').getAll(range, pagesAtOnce));
    pages.push(...group);
    const last = group.at(-1);
    if (!last || group.length < pagesAtOnce) return pages;
    range = IDBKeyRange.bound([bookId, last.pageIndex], [bookId, Infinity], true);
  }
}
