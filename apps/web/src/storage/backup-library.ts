import { openAsset } from './assets';
import type { StoredPage } from './book-pages';
import { result } from './idb';
import { libraryDatabase, noText, pagesOf } from './library-db';
import type { StoredBook } from './library-db';
import type { Asset, Preference, StoredAsset } from './library-records';
import type { BackupAsset, BackupBook, BackupRecords } from './backup-records';

/** Everything of the library that a backup holds, except for the files and the prepared pages. */
export type LibraryCopy = Omit<BackupRecords, 'books' | 'assets'> & { books: StoredBook[]; assets: Asset[] };

export const recordStores = [
  'books', 'collections', 'tags', 'details', 'annotations', 'positions', 'sessions', 'coverage', 'corrections', 'preferences', 'assets',
] as const satisfies (keyof LibraryCopy)[];

/** Held while a backup or a restore runs, in any tab. */
export const backupLock = 'reader-backup';

/** Set while a restore runs. */
export const restoreMark = 'restore-running';

/** Since when the library of this device could have had a backup of its own. Books that came out of one are older. */
export const backupSince = 'backup-since';

/**
 * Settings that stay on their device. Some say how far its work is. The one of the dictionary allows
 * requests to the server, and only a person can allow that, never a file.
 */
export const isOfDevice = ({ id }: Pick<Preference, 'id'>) => id === restoreMark || id === backupSince || id === 'dictionary' || id.startsWith('background-');

/** What the app notes by itself and not at the reader's wish: how far the tour is, and which notes had no place in the text. */
export const isOwnFinding = (id: string) => id === 'onboarding' || id.endsWith(':note:missing');

/** What a library holds of its reader. `mark` is another text as soon as any of it changed. */
export type Holdings = {
  books: number; notes: number; corrections: number; collections: number; tags: number; files: number; hasSettings: boolean;
  isEmpty: boolean; mark: string;
};

/** Leaves out what changes without a decision: prepared text, found titles, covers of page 1, and the traces of reading. */
export function holdingsOf({ books, details, annotations, corrections, collections, tags, preferences, assets }: LibraryCopy): Holdings {
  const own = details.map(({ bookId, title, author, isFavorite, status, isOwnCover, coverId, collectionIds, tagIds }) => (
    [bookId, title, author, isFavorite, status, isOwnCover, isOwnCover && coverId, collectionIds, tagIds]
  )).filter(([, title, author, isFavorite, status, isOwnCover, , inCollections, withTags]) => (
    title !== null || author !== null || isFavorite || status !== null || isOwnCover || (inCollections as string[]).length + (withTags as string[]).length > 0
  ));
  const settings = preferences.filter(({ id }) => !isOwnFinding(id));
  const files = assets.filter(({ kind }) => kind === 'scene').map(({ id }) => id);
  const changes = (records: readonly { id: string; updatedAt: number }[]) => records.map(({ id, updatedAt }) => [id, updatedAt]);
  const mark = [
    books.map(({ id }) => id), own, changes(annotations), changes(corrections), changes(settings), files, [...collections, ...tags].map(({ id, name }) => [id, name]),
  ];
  return {
    books: books.length, notes: annotations.length, corrections: corrections.length, collections: collections.length, tags: tags.length, files: files.length,
    hasSettings: settings.some(({ id }) => !id.startsWith('book:')), isEmpty: mark.every((part) => part.length === 0), mark: JSON.stringify(mark),
  };
}

/** Reads all records inside one transaction, so that they belong to the same moment. */
export async function readRecords(transaction: IDBTransaction): Promise<LibraryCopy> {
  const all = await Promise.all(recordStores.map((name) => result<unknown[]>(transaction.objectStore(name).getAll())));
  const copy = Object.fromEntries(recordStores.map((name, index) => [name, all[index]])) as Omit<LibraryCopy, 'assets'> & { assets: StoredAsset[] };
  return {
    ...copy,
    preferences: copy.preferences.filter((preference) => !isOfDevice(preference)),
    assets: copy.assets.filter(({ kind }) => kind !== 'text').map(openAsset),
  };
}

export async function copyLibrary(): Promise<LibraryCopy> {
  return readRecords((await libraryDatabase()).transaction([...recordStores], 'readonly'));
}

export function describeBook({ id, name, size, sha256, addedAt, pageCount, problem, text }: StoredBook, hasPages: boolean): BackupBook {
  return { id, name, size, sha256, addedAt, pageCount, problem, text: hasPages ? text : noText };
}

export function describeAsset({ blob, ...asset }: Asset): BackupAsset {
  return { ...asset, type: blob.type, size: blob.size };
}

const pagesAtOnce = 20;

/** The prepared pages [0, count) of a book. Stops at the first one that is gone. */
export async function* savedPagesOf(bookId: string, count: number): AsyncGenerator<StoredPage> {
  const database = await libraryDatabase();
  let next = 0;
  for (let range = pagesOf(bookId); next < count;) {
    const group = await result<StoredPage[]>(database.transaction('pages').objectStore('pages').getAll(range, pagesAtOnce));
    for (const page of group) {
      if (page.pageIndex !== next || next >= count) return;
      next += 1;
      yield page;
    }
    if (group.length < pagesAtOnce) return;
    range = IDBKeyRange.bound([bookId, next], [bookId, Infinity]);
  }
}
