import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import { noteDraftPreference as draftId } from './library-records';
import { assertStored } from './reading';
import type { HighlightColor } from './reading';

/**
 * What was typed into a note and not saved yet. Kept as a preference: one for each
 * annotation, and one list, newest first, for the passages of a book that have no record so far.
 */
export type NoteDraft = {
  quote: string; note: string; color: HighlightColor; at: number;
  /** What was saved when the writing began, to tell what the reader changed and what another tab did. */
  base?: { note: string; color: HighlightColor };
};

/** Where the drafts of a book are: stored under its id, or in memory for a book that is not stored. */
export type DraftPlace = string | Map<string | null, readonly NoteDraft[]>;

/** More unfinished notes than this in one book push out the oldest. */
const maxUnfinished = 5;
const belongsTo = /^book:(.+?):note:/;

const isNoteDraft = (value: unknown): value is NoteDraft => (
  typeof value === 'object' && value !== null && 'note' in value && typeof value.note === 'string' && 'quote' in value && typeof value.quote === 'string'
);

const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isNoteDraft) : []);

/** Drafts of one annotation, or of all passages of the book that have none yet. */
export async function getNoteDrafts(place: DraftPlace, annotationId: string | null): Promise<readonly NoteDraft[]> {
  if (typeof place !== 'string') return place.get(annotationId) ?? [];
  const store = (await libraryDatabase()).transaction('preferences').objectStore('preferences');
  return listOf((await result<{ value: unknown } | undefined>(store.get(draftId(place, annotationId))))?.value);
}

function withDraft(drafts: readonly NoteDraft[], annotationId: string | null, quote: string, draft: Omit<NoteDraft, 'quote' | 'at'> | null) {
  const others = drafts.filter((other) => annotationId === null && other.quote !== quote);
  return draft ? [{ ...draft, quote, at: Date.now() }, ...others].slice(0, maxUnfinished) : others;
}

/** Replaces the draft for the same words. Null removes it. */
export async function saveNoteDraft(place: DraftPlace, annotationId: string | null, quote: string, draft: Omit<NoteDraft, 'quote' | 'at'> | null) {
  if (typeof place !== 'string') {
    place.set(annotationId, withDraft(place.get(annotationId) ?? [], annotationId, quote, draft));
    return;
  }
  await writeLibrary(['books', 'preferences'], async (transaction) => {
    const store = transaction.objectStore('preferences');
    const id = draftId(place, annotationId);
    if (draft) await assertStored(transaction, place);
    const value = withDraft(listOf((await result<{ value: unknown } | undefined>(store.get(id)))?.value), annotationId, quote, draft);
    if (value.length > 0) store.put({ id, value, updatedAt: Date.now() });
    else store.delete(id);
  });
}

/** Drafts and marks of books that were deleted. Their text must not stay behind. */
export function clearLeftNotes() {
  return writeLibrary(['books', 'preferences'], async (transaction) => {
    const store = transaction.objectStore('preferences');
    const books = new Set(await result(transaction.objectStore('books').getAllKeys()));
    for (const key of await result(store.getAllKeys(IDBKeyRange.bound('book:', 'book:\uffff')))) {
      const bookId = belongsTo.exec(String(key))?.[1];
      if (bookId && !books.has(bookId)) store.delete(key);
    }
  });
}

const missingId = (bookId: string) => `book:${bookId}:note:missing`;

/** Which annotations had no place in the text when the book was last open. Only an open book can tell. */
export function saveMissingPlaces(bookId: string, ids: readonly string[]) {
  return writeLibrary(['books', 'preferences'], async (transaction) => {
    await assertStored(transaction, bookId);
    const store = transaction.objectStore('preferences');
    if (ids.length > 0) store.put({ id: missingId(bookId), value: ids, updatedAt: Date.now() });
    else store.delete(missingId(bookId));
  });
}

export async function getMissingPlaces(): Promise<Set<string>> {
  const store = (await libraryDatabase()).transaction('preferences').objectStore('preferences');
  const saved = await result<{ id: string; value: unknown }[]>(store.getAll(IDBKeyRange.bound('book:', 'book:\uffff')));
  return new Set(saved.filter(({ id }) => id.endsWith(':note:missing')).flatMap(({ value }) => (Array.isArray(value) ? value.map(String) : [])));
}
