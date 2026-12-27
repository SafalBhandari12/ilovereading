import type { Locator } from '../document/model';
import { announce } from './changes';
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
  /** Absent in records from before there was a choice. */
  color?: HighlightColor;
  createdAt: number;
  updatedAt: number;
};

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

export type ReadingMode = 'text' | 'original';

/** One per book. On the original pages the locator names only the page. */
export type ReadingPosition = {
  bookId: string;
  mode: ReadingMode;
  locator: Locator;
  updatedAt: number;
  /** The reader has answered the advice to read the original pages of this book. */
  adviceSeen?: true;
};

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

export type NewAnnotation = { kind: Annotation['kind']; locator: Locator; color?: HighlightColor };

/**
 * Resolves when the record is on disk. Each one is a record of its own, so tabs cannot overwrite each other's.
 * Adding, changing and deleting tell the other tabs.
 */
export async function addAnnotation(bookId: string, { kind, locator, color }: NewAnnotation): Promise<Annotation> {
  const now = Date.now();
  const annotation: Annotation = {
    id: crypto.randomUUID(), bookId, kind, locator, ...(color && { color }), createdAt: now, updatedAt: now,
  };
  await writeLibrary(['books', 'annotations'], async (transaction) => {
    await assertStored(transaction, bookId);
    transaction.objectStore('annotations').add(annotation);
  });
  announce({ kind: 'annotations', bookId });
  return annotation;
}

/** Changes only what is given. */
export async function changeAnnotation(id: string, { color }: { color?: HighlightColor }): Promise<Annotation> {
  const changed = await writeLibrary(['annotations'], async (transaction) => {
    const store = transaction.objectStore('annotations');
    const saved = await result<Annotation | undefined>(store.get(id));
    if (!saved) throw new StorageError('note-gone');
    const next: Annotation = { ...saved, ...(color && { color }), updatedAt: Date.now() };
    store.put(next);
    return next;
  });
  announce({ kind: 'annotations', bookId: changed.bookId });
  return changed;
}

export async function deleteAnnotation(id: string) {
  const deleted = await writeLibrary(['annotations'], async (transaction) => {
    const store = transaction.objectStore('annotations');
    const saved = await result<Annotation | undefined>(store.get(id));
    store.delete(id);
    return saved;
  });
  if (deleted) announce({ kind: 'annotations', bookId: deleted.bookId });
}

export async function getPosition(bookId: string): Promise<ReadingPosition | undefined> {
  return result((await libraryDatabase()).transaction('positions').objectStore('positions').get(bookId));
}

/** Written at every move, so it does not wait for the disk each time. Another tab may have stored the answer to the advice. */
export function savePosition(bookId: string, mode: ReadingMode, locator: Locator, adviceSeen = false) {
  return writeLibrary(['books', 'positions'], async (transaction) => {
    const positions = transaction.objectStore('positions');
    // Asked together, because a closing tab may not wait for one more answer.
    const [saved] = await Promise.all([
      result<ReadingPosition | undefined>(positions.get(bookId)), assertStored(transaction, bookId),
    ]);
    const isSeen = adviceSeen || saved?.adviceSeen;
    positions.put({
      bookId, mode, locator, updatedAt: Date.now(), ...(isSeen ? { adviceSeen: true } : {}),
    } satisfies ReadingPosition);
    // Without this WebKit loses the place when the page goes right after a move.
    transaction.commit();
  }, 'relaxed');
}
