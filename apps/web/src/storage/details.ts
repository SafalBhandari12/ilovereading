import { displayName } from '../file-name';
import { bytesOf } from './assets';
import type { FileBytes } from './assets';
import { announce } from './changes';
import { StorageError, toStorageError } from './errors';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { StoredBook } from './library-db';
import type { BookDetails, OwnField, StoredAsset } from './library-records';
import { newId } from './logical-id';

/** What the reader can change about a book. Collections and tags have their own functions, see collections.ts. */
export type DetailsChange = Partial<Pick<BookDetails, 'title' | 'author' | 'isFavorite' | 'status'>>;

export const noDetails = (bookId: string): BookDetails => ({
  bookId, title: null, author: null, foundTitle: null, foundAuthor: null, coverId: null, isOwnCover: false,
  isFavorite: false, status: null, collectionIds: [], tagIds: [], lastOpenedAt: null, updatedAt: 0,
});

/** The longest title or author that is kept. */
export const maxTextLength = 300;

/** One line without control characters. Null when nothing is left, which means: use what was found. */
export function cleanLine(text: string | null): string | null {
  const line = (text ?? '').normalize('NFC').replace(/[\p{Cc}\p{Zs}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  return [...line].slice(0, maxTextLength).join('').trim() || null;
}

/** The title to show for a book. Safe to put into a sentence. */
export function titleOf(book: Pick<StoredBook, 'name'>, details?: Pick<BookDetails, 'title' | 'foundTitle'> | null): string {
  return displayName(details?.title ?? details?.foundTitle ?? (book.name.replace(/\.pdf$/i, '').trim() || book.name));
}

export function authorOf(details?: Pick<BookDetails, 'author' | 'foundAuthor'> | null): string | null {
  const author = details?.author ?? details?.foundAuthor;
  return author ? displayName(author) : null;
}

/** Undefined until something was changed or found out about the book. */
export async function getDetails(bookId: string): Promise<BookDetails | undefined> {
  return result((await libraryDatabase()).transaction('details').objectStore('details').get(bookId));
}

export async function getAllDetails(): Promise<BookDetails[]> {
  return result((await libraryDatabase()).transaction('details').objectStore('details').getAll());
}

/** Changes the details of one book inside the caller's transaction, which needs `books` and `details`. */
export async function updateDetails(
  transaction: IDBTransaction, bookId: string, change: (details: BookDetails) => Partial<BookDetails>,
): Promise<BookDetails> {
  // A write that comes after the book was deleted, perhaps in another tab, must not leave a record behind.
  if (await result(transaction.objectStore('books').count(bookId)) === 0) throw new StorageError('deleted');
  const store = transaction.objectStore('details');
  const details = await result<BookDetails | undefined>(store.get(bookId)) ?? noDetails(bookId);
  const changed: BookDetails = { ...details, ...change(details), bookId, updatedAt: Date.now() };
  store.put(changed);
  return changed;
}

/** Marks fields as the reader's own choice. What the app finds or notes by itself must not come here. */
const chosenNow = ({ changedAt }: BookDetails, fields: readonly OwnField[]): Pick<BookDetails, 'changedAt'> => (
  fields.length === 0 ? {} : { changedAt: { ...changedAt, ...Object.fromEntries(fields.map((field) => [field, Date.now()])) } }
);

/** An empty title or author goes back to the one that was found in the file. */
export async function changeDetails(bookId: string, change: DetailsChange): Promise<BookDetails> {
  const clean = { ...change };
  if (clean.title !== undefined) clean.title = cleanLine(clean.title);
  if (clean.author !== undefined) clean.author = cleanLine(clean.author);
  const details = await writeLibrary(['books', 'details'], (transaction) => updateDetails(transaction, bookId, (before) => (
    { ...clean, ...chosenNow(before, (Object.keys(clean) as (keyof DetailsChange)[]).filter((field) => clean[field] !== before[field])) }
  )));
  announce({ kind: 'details' });
  return details;
}

/** Losing this with the power costs only the order of the shelf. */
export async function markOpened(bookId: string): Promise<void> {
  await writeLibrary(['books', 'details'], (transaction) => (
    updateDetails(transaction, bookId, () => ({ lastOpenedAt: Date.now() }))
  ), 'relaxed');
  announce({ kind: 'details' });
}

function putCover(transaction: IDBTransaction, bookId: string, { coverId }: BookDetails, cover: FileBytes | null): string | null {
  const assets = transaction.objectStore('assets');
  if (coverId) assets.delete(coverId);
  if (!cover) return null;
  const id = newId();
  assets.put({ id, kind: 'cover', bookId, ...cover, createdAt: Date.now() } satisfies StoredAsset);
  return id;
}

/** The reader's own picture, or null for a plain cover without one. */
export async function setOwnCover(bookId: string, blob: Blob | null): Promise<void> {
  const cover = blob && await bytesOf(blob);
  await writeLibrary(['books', 'details', 'assets'], (transaction) => updateDetails(transaction, bookId, (details) => (
    { coverId: putCover(transaction, bookId, details, cover), isOwnCover: true, ...chosenNow(details, ['cover']) }
  )));
  announce({ kind: 'details' });
}

/** Goes back to the first page of the PDF, which is drawn again in the background. */
export async function forgetOwnCover(bookId: string): Promise<void> {
  await writeLibrary(['books', 'details', 'assets'], (transaction) => updateDetails(transaction, bookId, (details) => (
    { coverId: putCover(transaction, bookId, details, null), isOwnCover: false, foundIn: null, ...chosenNow(details, ['cover']) }
  )));
  announce({ kind: 'details' });
}

export type Found = { title: string | null; author: string | null; cover: Blob | null };

/** Saves what one file says about itself. The reader's own words and cover stay. */
export async function saveFound(bookId: string, fileId: string, found: Found): Promise<void> {
  const save = (cover: FileBytes | null) => writeLibrary(['books', 'details', 'assets'], (transaction) => updateDetails(transaction, bookId, (details) => ({
    foundTitle: cleanLine(found.title),
    foundAuthor: cleanLine(found.author),
    foundIn: fileId,
    ...(!details.isOwnCover && { coverId: putCover(transaction, bookId, details, cover) }),
  })));
  const cover = found.cover && await bytesOf(found.cover).catch(() => null);
  try {
    await save(cover);
  } catch (error) {
    // A browser that refuses the picture, or has no room for it, can still keep the words.
    if (!cover || toStorageError(error).code === 'deleted') throw error;
    await save(null);
  }
  announce({ kind: 'details' });
}

export type BookContents = { highlights: number; bookmarks: number; corrections: number; sessions: number };

/** What the reader would lose with a book. */
export async function countContents(bookId: string): Promise<BookContents> {
  const transaction = (await libraryDatabase()).transaction(['annotations', 'corrections', 'sessions']);
  const [annotations, corrections, sessions] = await Promise.all([
    result<{ kind: string }[]>(transaction.objectStore('annotations').index('bookId').getAll(bookId)),
    result(transaction.objectStore('corrections').index('bookId').count(bookId)),
    result(transaction.objectStore('sessions').index('bookId').count(bookId)),
  ]);
  const bookmarks = annotations.filter(({ kind }) => kind === 'bookmark').length;
  return { highlights: annotations.length - bookmarks, bookmarks, corrections, sessions };
}
