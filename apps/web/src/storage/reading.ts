import type { Locator } from '../document/model';
import { announce } from './changes';
import { StorageError } from './errors';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import { noteDraftPreference } from './library-records';

/**
 * Something the reader marked. The locator's page, boxes and quoted words say where it is.
 * Its block ids are only a hint, because they change with every improvement of the text.
 */
export type Annotation = {
  id: string;
  bookId: string;
  kind: 'highlight' | 'bookmark';
  locator: Locator;
  /** Of a highlight. Absent in records from before there was a choice. */
  color?: HighlightColor;
  /** What the reader wrote about it. */
  note?: string;
  createdAt: number;
  updatedAt: number;
  /** When the reader changed the colour or the note, also when they removed it. Absent as long as `updatedAt` says it for both. */
  changedAt?: { color?: number; note?: number };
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
export async function assertStored(transaction: IDBTransaction, bookId: string) {
  if (await result(transaction.objectStore('books').count(bookId)) === 0) throw new StorageError('deleted');
}

export async function getAnnotations(bookId: string): Promise<Annotation[]> {
  const store = (await libraryDatabase()).transaction('annotations').objectStore('annotations');
  const annotations = await result<Annotation[]>(store.index('bookId').getAll(bookId));
  return annotations.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getAllAnnotations(): Promise<Annotation[]> {
  return result((await libraryDatabase()).transaction('annotations').objectStore('annotations').getAll());
}

export type NewAnnotation = { kind: Annotation['kind']; locator: Locator; color?: HighlightColor; note?: string };

/**
 * Resolves when it is on disk. Each one is a record of its own, so tabs cannot overwrite each other's.
 * Adding, changing, restoring and deleting tell every open view, in this tab and in others. See onAnyChange.
 */
export async function addAnnotation(bookId: string, { kind, locator, color, note }: NewAnnotation): Promise<Annotation> {
  const now = Date.now();
  const annotation: Annotation = {
    id: crypto.randomUUID(), bookId, kind, locator, ...(color && { color }), ...(note?.trim() && { note: note.trim() }), createdAt: now, updatedAt: now,
  };
  await restoreAnnotation(annotation);
  return annotation;
}

/** Puts a deleted record back as it was. */
export async function restoreAnnotation(annotation: Annotation) {
  await writeLibrary(['books', 'annotations'], async (transaction) => {
    await assertStored(transaction, annotation.bookId);
    transaction.objectStore('annotations').put(annotation);
  });
  announce({ kind: 'annotations', bookId: annotation.bookId });
}

/** Changes only what is given, so a new colour in one tab keeps a new note from another. An empty note is removed. */
export async function changeAnnotation(id: string, { color, note }: { color?: HighlightColor; note?: string }): Promise<Annotation> {
  const changed = await writeLibrary(['annotations'], async (transaction) => {
    const store = transaction.objectStore('annotations');
    const saved = await result<Annotation | undefined>(store.get(id));
    if (!saved) throw new StorageError('note-gone');
    const now = Date.now();
    const next: Annotation = {
      ...saved, ...(color && { color }), updatedAt: now,
      changedAt: {
        ...(saved.color && { color: saved.updatedAt }), ...(saved.note && { note: saved.updatedAt }), ...saved.changedAt,
        ...(color && color !== saved.color && { color: now }), ...(note !== undefined && note.trim() !== (saved.note ?? '') && { note: now }),
      },
    };
    if (note?.trim()) next.note = note.trim();
    else if (note !== undefined) delete next.note;
    store.put(next);
    return next;
  });
  announce({ kind: 'annotations', bookId: changed.bookId });
  return changed;
}

export async function deleteAnnotation(id: string) {
  const deleted = await writeLibrary(['annotations', 'preferences'], async (transaction) => {
    const store = transaction.objectStore('annotations');
    const saved = await result<Annotation | undefined>(store.get(id));
    store.delete(id);
    if (saved) transaction.objectStore('preferences').delete(noteDraftPreference(saved.bookId, id));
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
