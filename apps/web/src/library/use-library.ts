import { useEffect, useSyncExternalStore } from 'react';
import { progressOf, statusOf } from '../progress/progress';
import { onAnyChange } from '../storage/changes';
import { authorOf, titleOf } from '../storage/details';
import type { StoredBook } from '../storage/library-db';
import type { BookDetails, Collection, Tag } from '../storage/library-records';
import { readLibrary } from '../storage/library-list';
import type { LibraryRecords } from '../storage/library-list';
import { bookHealth } from '../storage/recover';
import type { BookHealth } from '../storage/recover';
import { searchTextOf } from './find-books';
import type { ShelfFacts } from './find-books';

export type ShelfBook = ShelfFacts & {
  book: StoredBook;
  details: BookDetails | undefined;
  /** Where the reader was last, zero-based. */
  lastPage: number | null;
  /** Everything above in one string, so that an unchanged book is not drawn again. */
  signature: string;
};
export type Library =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; books: readonly ShelfBook[]; collections: readonly Collection[]; tags: readonly Tag[]; health: ReadonlyMap<string, BookHealth> };

// Kept between visits, so that coming back to the library shows it at once.
let library: Library = { state: 'loading' };
const listeners = new Set<() => void>();

function set(next: Library) {
  library = next;
  for (const listener of listeners) listener();
}

const byName = <T extends { name: string }>(groups: T[]) => groups.sort((a, b) => a.name.localeCompare(b.name));

function shelfBooks({ books, details, coverage, positions, collections, tags }: LibraryRecords, previous: ReadonlyMap<string, ShelfBook>): ShelfBook[] {
  const names = new Map([...collections, ...tags].map(({ id, name }) => [id, name]));
  return books.map((book) => {
    const own = details.get(book.id);
    const covered = coverage.get(book.id);
    const position = positions.get(book.id);
    const groups = [...own?.collectionIds ?? [], ...own?.tagIds ?? []].map((id) => names.get(id));
    const signature = JSON.stringify([book, own, covered, position?.updatedAt, groups]);
    const old = previous.get(book.id);
    if (old?.signature === signature) return old;
    const title = titleOf(book, own);
    const author = authorOf(own);
    return {
      id: book.id, book, details: own, title, author,
      status: statusOf(own?.status, covered), progress: progressOf(covered),
      isFavorite: own?.isFavorite ?? false, collectionIds: own?.collectionIds ?? [], tagIds: own?.tagIds ?? [],
      addedAt: book.addedAt, readAt: Math.max(own?.lastOpenedAt ?? 0, position?.updatedAt ?? 0) || null,
      lastPage: position?.locator.source[0]?.pageIndex ?? null,
      searchText: searchTextOf([title, author, ...groups]), signature,
    };
  });
}

let isReading = false;
let isStale = false;

/** Reads the records again. Calls during a read lead to one more read, not to many. */
export async function refreshLibrary(): Promise<void> {
  isStale = true;
  if (isReading) return;
  isReading = true;
  try {
    while (isStale) {
      isStale = false;
      const records = await readLibrary();
      const previous = library.state === 'ready' ? library : null;
      set({
        state: 'ready',
        books: shelfBooks(records, new Map(previous?.books.map((book) => [book.id, book]))),
        collections: byName(records.collections), tags: byName(records.tags), health: previous?.health ?? new Map(),
      });
    }
  } catch {
    if (library.state !== 'ready') set({ state: 'failed' });
  } finally {
    isReading = false;
  }
}

const filesAtOnce = 8;
let checks = 0;

/** Looks for the files after the list is shown, because that takes a while with many books. */
async function checkFiles() {
  checks += 1;
  const check = checks;
  if (library.state !== 'ready') return;
  const waiting = library.books.map(({ book }) => book);
  const health = new Map<string, BookHealth>();
  await Promise.all(Array.from({ length: filesAtOnce }, async () => {
    for (let book = waiting.shift(); book && check === checks; book = waiting.shift()) health.set(book.id, await bookHealth(book));
  }));
  if (check === checks && library.state === 'ready') set({ ...library, health });
}

const refreshAll = () => refreshLibrary().then(checkFiles);

let isListening = false;
function subscribe(listener: () => void) {
  if (!isListening) {
    isListening = true;
    onAnyChange(({ kind }) => {
      if (kind === 'library') void refreshAll();
      else if (kind === 'details') void refreshLibrary();
    });
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The books of this device. Call where the library is shown, because each mount looks again. */
export function useLibrary(isReady: boolean): Library {
  const current = useSyncExternalStore(subscribe, () => library);
  useEffect(() => { if (isReady) void refreshAll(); }, [isReady]);
  return current;
}
