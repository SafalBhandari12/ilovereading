import type { Correction, SearchPart } from './library-records';
import { announce } from './changes';
import { StorageError } from './errors';
import { result } from './idb';
import { libraryDatabase, pagesOf, writeLibrary } from './library-db';
import type { StoredBook } from './library-db';

/**
 * Version of everything in the search store. Raise it when the parts or the way words are cut
 * change, and also when a better reconstruction should reach the books that are already searchable.
 */
export const indexFormat = 2;

/** Part 0 of every index. The other parts belong to search/. */
export type IndexHeader = {
  format: number;
  /** What the index was built from. Another key means that the text has changed since. */
  key: string;
  parts: number;
  builtAt: number;
};

export type IndexState =
  /** `isCurrent` is false when the text has changed since. The old index still finds most of it. */
  | { state: 'searchable'; isCurrent: boolean; key: string }
  /** The text is there and only the index is missing. */
  | { state: 'unindexed' }
  /** The text of the book was never read to the end. */
  | { state: 'unprepared' };

export type BookIndexState = IndexState & { book: StoredBook };

/** Changes with everything that can change the text of a book. */
export function sourceKey({ fileId, text }: StoredBook, corrections: readonly Pick<Correction, 'updatedAt'>[]) {
  const edited = Math.max(0, ...corrections.map(({ updatedAt }) => updatedAt));
  return [
    indexFormat, fileId, text.extraction, text.ocr, text.nextPage, text.failedPages.join(','), corrections.length, edited,
  ].join('|');
}

function isHeader(value: unknown): value is IndexHeader {
  return typeof value === 'object' && value !== null && (value as IndexHeader).format === indexFormat
    && typeof (value as IndexHeader).key === 'string' && Number.isSafeInteger((value as IndexHeader).parts);
}

const stores = ['books', 'corrections', 'search'];

async function stateOf(transaction: IDBTransaction, book: StoredBook): Promise<BookIndexState> {
  const [corrections, part] = await Promise.all([
    result<Correction[]>(transaction.objectStore('corrections').index('bookId').getAll(book.id)),
    result<SearchPart | undefined>(transaction.objectStore('search').get([book.id, 0])),
  ]);
  const { pageCount, text } = book;
  if (isHeader(part?.value)) {
    const { key } = part.value;
    return { book, state: 'searchable', isCurrent: key === sourceKey(book, corrections), key };
  }
  return { book, state: pageCount !== null && text.savedPages >= pageCount ? 'unindexed' : 'unprepared' };
}

/** What can be searched and what cannot. All books come from one moment. */
export async function readIndexStates(): Promise<BookIndexState[]> {
  const transaction = (await libraryDatabase()).transaction(stores);
  const books = await result<StoredBook[]>(transaction.objectStore('books').getAll());
  return Promise.all(books.map((book) => stateOf(transaction, book)));
}

export async function readIndexState(bookId: string): Promise<BookIndexState | null> {
  const transaction = (await libraryDatabase()).transaction(stores);
  const book = await result<StoredBook | undefined>(transaction.objectStore('books').get(bookId));
  return book ? stateOf(transaction, book) : null;
}

/** Whether an index should be built now. A text that is just being read again is worth the wait. */
export function needsIndex(state: BookIndexState) {
  if (state.state === 'unprepared') return false;
  if (state.state === 'unindexed') return true;
  const { pageCount, text } = state.book;
  return !state.isCurrent && text.nextPage >= (pageCount ?? Infinity);
}

export async function readCorrections(bookId: string): Promise<Correction[]> {
  const store = (await libraryDatabase()).transaction('corrections').objectStore('corrections');
  return result(store.index('bookId').getAll(bookId));
}

/** Parts [from, to] of an index, without its header. */
export async function readIndexParts(bookId: string, from: number, to = from): Promise<unknown[]> {
  const store = (await libraryDatabase()).transaction('search').objectStore('search');
  const parts = await result<SearchPart[]>(store.getAll(IDBKeyRange.bound([bookId, from], [bookId, to])));
  return parts.map(({ value }) => value);
}

/** Replaces the index of a book as a whole. Fails when the book was deleted or its text has changed meanwhile. */
export function saveIndex(bookId: string, key: string, parts: readonly unknown[]) {
  return writeLibrary(stores, async (transaction) => {
    const book = await result<StoredBook | undefined>(transaction.objectStore('books').get(bookId));
    if (!book) throw new StorageError('deleted');
    const corrections = await result<Correction[]>(transaction.objectStore('corrections').index('bookId').getAll(bookId));
    if (sourceKey(book, corrections) !== key) throw new StorageError('replaced');
    const search = transaction.objectStore('search');
    search.delete(pagesOf(bookId));
    const header: IndexHeader = { format: indexFormat, key, parts: parts.length, builtAt: Date.now() };
    [header, ...parts].forEach((value, part) => search.put({ bookId, part, value } satisfies SearchPart));
  }, 'relaxed');
}

/** Nothing is lost by this: every index is built again from the pages of its book. */
export async function deleteIndexes() {
  await writeLibrary(['search'], (transaction) => { transaction.objectStore('search').clear(); });
  announce({ kind: 'index', bookId: null });
}

