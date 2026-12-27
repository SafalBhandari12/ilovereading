import type { Locator } from '../document/model';
import { StorageError } from './errors';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';

/**
 * Something the reader marked. The locator's page, boxes and quoted words say where it is.
 * Its block ids are only a hint, because they change with every improvement of the text.
 */
export type Annotation = {
  id: string;
  bookId: string;
  kind: 'highlight';
  locator: Locator;
  createdAt: number;
  updatedAt: number;
};

export type ReadingMode = 'text' | 'original';

/** One per book. On the original pages the locator names only the page. */
export type ReadingPosition = { bookId: string; mode: ReadingMode; locator: Locator; updatedAt: number };

/** A write that comes after the book was deleted, perhaps in another tab, must not leave a record behind. */
async function assertStored(transaction: IDBTransaction, bookId: string) {
  if (await result(transaction.objectStore('books').count(bookId)) === 0) throw new StorageError('deleted');
}

export async function getAnnotations(bookId: string): Promise<Annotation[]> {
  const store = (await libraryDatabase()).transaction('annotations').objectStore('annotations');
  const annotations = await result<Annotation[]>(store.index('bookId').getAll(bookId));
  return annotations.sort((a, b) => a.createdAt - b.createdAt);
}

export async function countAnnotations(bookId: string): Promise<number> {
  return result((await libraryDatabase()).transaction('annotations').objectStore('annotations').index('bookId').count(bookId));
}

/** Resolves when the highlight is on disk. Each one is a record of its own, so tabs cannot overwrite each other's. */
export async function addHighlight(bookId: string, locator: Locator): Promise<Annotation> {
  const now = Date.now();
  const annotation: Annotation = { id: crypto.randomUUID(), bookId, kind: 'highlight', locator, createdAt: now, updatedAt: now };
  await writeLibrary(['books', 'annotations'], async (transaction) => {
    await assertStored(transaction, bookId);
    transaction.objectStore('annotations').add(annotation);
  });
  return annotation;
}

export function deleteAnnotation(id: string) {
  return writeLibrary(['annotations'], (transaction) => { transaction.objectStore('annotations').delete(id); });
}

export async function getPosition(bookId: string): Promise<ReadingPosition | undefined> {
  return result((await libraryDatabase()).transaction('positions').objectStore('positions').get(bookId));
}

/** Written at every move, so it does not wait for the disk each time. */
export function savePosition(bookId: string, mode: ReadingMode, locator: Locator) {
  return writeLibrary(['books', 'positions'], async (transaction) => {
    await assertStored(transaction, bookId);
    transaction.objectStore('positions').put({ bookId, mode, locator, updatedAt: Date.now() } satisfies ReadingPosition);
  }, 'relaxed');
}
