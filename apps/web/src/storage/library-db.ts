import type { SourcePage } from '../document/model';
import type { StoreKind } from './file-store';
import { lazyDatabase, write } from './idb';

/** Why PDF.js could not open a stored file. The file itself matches its import. */
export type BookProblem = 'password' | 'unreadable-pdf';

/**
 * How far the text of a book is. Pages are read in order, so one number says where to go on.
 * A new version of the code starts again at page 0 and replaces the old pages one by one.
 */
export type TextState = {
  /** Versions of the code that pages [0, nextPage) are up to date with. */
  extraction: number;
  ocr: number;
  nextPage: number;
  /** Pages [0, savedPages) have a result, perhaps of an older version. With all of them the book can be read. */
  savedPages: number;
  /** Zero-based pages that could not be read, or whose scan could not be recognized. */
  failedPages: number[];
};

/** A committed import. Books only ever appear here in one transaction with the end of their import. */
export type StoredBook = {
  id: string;
  fileId: string;
  store: StoreKind;
  name: string;
  size: number;
  sha256: string;
  addedAt: number;
  /** Null until PDF.js has opened the file once. */
  pageCount: number | null;
  /** Set when a full check found bytes that differ from the import. */
  damaged: boolean;
  problem: BookProblem | null;
  text: TextState;
};

export type PendingImport = {
  id: string;
  store: StoreKind;
  name: string;
  size: number;
  updatedAt: number;
} & ({ state: 'staged' } | { state: 'verified'; sha256: string });

export type VerifiedImport = PendingImport & { state: 'verified' };

/** One extracted page, with recognized text where the page needed it. */
export type SavedPage = {
  bookId: string;
  pageIndex: number;
  page: SourcePage;
  /** Version of the extraction that made it. */
  extraction: number;
  /** Version of the recognition that read it. Null when the page needed none. */
  ocr: number | null;
  failed: boolean;
};

export const noText: TextState = { extraction: 0, ocr: 0, nextPage: 0, savedPages: 0, failedPages: [] };

/** All results of one book in the `pages` store. */
export const pagesOf = (bookId: string) => IDBKeyRange.bound([bookId, 0], [bookId, Infinity]);

export const libraryName = 'reader-library';
export const libraryVersion = 2;

/** What version 1 stored for a book, as far as it changes. */
type BookV1 = Omit<StoredBook, 'problem' | 'text'> & {
  problem?: string | null;
  processedPages?: number;
  failedPages?: number;
  damagedPages?: number;
};

export function bookFromV1({ processedPages, failedPages, damagedPages, problem, ...book }: BookV1): StoredBook {
  void [processedPages, failedPages, damagedPages];
  return { ...book, problem: problem === 'password' || problem === 'unreadable-pdf' ? problem : null, text: noText };
}

export function upgradeLibrary(database: IDBDatabase, transaction: IDBTransaction, oldVersion: number) {
  if (oldVersion < 1) {
    database.createObjectStore('books', { keyPath: 'id' }).createIndex('sha256', 'sha256', { unique: true });
    database.createObjectStore('imports', { keyPath: 'id' });
  }
  if (oldVersion < 2) {
    // Version 1 kept plain text that no book can be built from. It is read again from the file.
    if (database.objectStoreNames.contains('pages')) database.deleteObjectStore('pages');
    database.createObjectStore('pages', { keyPath: ['bookId', 'pageIndex'] });
    database.createObjectStore('annotations', { keyPath: 'id' }).createIndex('bookId', 'bookId');
    database.createObjectStore('positions', { keyPath: 'bookId' });
    const books = transaction.objectStore('books').openCursor();
    books.onsuccess = () => {
      const cursor = books.result;
      if (!cursor) return;
      cursor.update(bookFromV1(cursor.value as BookV1));
      cursor.continue();
    };
  }
}

export const libraryDatabase = lazyDatabase(libraryName, libraryVersion, upgradeLibrary);

export async function writeLibrary<T>(
  names: string[], change: (transaction: IDBTransaction) => Promise<T> | T, durability?: 'strict' | 'relaxed',
): Promise<T> {
  return write(await libraryDatabase(), names, change, durability);
}
