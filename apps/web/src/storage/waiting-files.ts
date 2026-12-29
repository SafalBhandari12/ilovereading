import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { StoredBook } from './library-db';
import type { WaitingFiles } from './library-records';
import { hasLocks, holding, ifFree, looksAbandoned } from './locks';
import { newId } from './logical-id';

/*
 * The names of files that wait to be added, so that the next start can say which ones were left out when the
 * tab was closed. They are private: they are in the `drafts`, which no backup reads, and go with the library.
 */

const prefix = 'waiting:';
/** All lists of names in the `drafts`. */
export const waitingFiles = () => IDBKeyRange.bound(prefix, `${prefix}\uffff`);
const lockOf = (id: string) => `reader-${id}`;

/** Runs while the names are remembered. `remember` takes all names that are not finished yet. */
export function withRememberedNames(run: (remember: (names: readonly string[]) => void) => Promise<void>): Promise<void> {
  const id = prefix + newId();
  // Tells other tabs that these files are still being added.
  return holding(lockOf(id), async () => {
    const startedAt = Date.now();
    let last: Promise<unknown> = Promise.resolve();
    // Adding goes on without a list. Then nobody is told about files that were left out.
    const remember = (names: readonly string[]) => {
      last = last.then(() => writeLibrary(['drafts'], (transaction) => {
        const drafts = transaction.objectStore('drafts');
        if (names.length === 0) drafts.delete(id);
        else drafts.put({ id, names: [...names], startedAt, updatedAt: Date.now() } satisfies WaitingFiles);
      }, 'relaxed')).catch(() => undefined);
    };
    try {
      await run(remember);
    } finally {
      remember([]);
      await last;
    }
  });
}

/** Two files can have the same name, so each name on the right takes away only one. */
export function namesWithout(names: readonly string[], taken: readonly string[]): string[] {
  const rest = [...names];
  for (const name of taken) {
    const at = rest.indexOf(name);
    if (at !== -1) rest.splice(at, 1);
  }
  return rest;
}

/** Takes the names that a closed tab left behind. They are gone from the device after this, so they are said once. */
export async function takeWaitingNames(): Promise<string[]> {
  const drafts = (await libraryDatabase()).transaction('drafts').objectStore('drafts');
  const lists = await result<WaitingFiles[]>(drafts.getAll(waitingFiles()));
  const left: string[] = [];
  for (const { id, updatedAt } of lists) {
    if (!hasLocks() && !looksAbandoned(updatedAt, Date.now())) continue;
    await ifFree(lockOf(id), async () => {
      left.push(...await writeLibrary(['books', 'drafts'], async (transaction) => {
        const store = transaction.objectStore('drafts');
        const list = await result<WaitingFiles | undefined>(store.get(id));
        if (!list) return [];
        store.delete(id);
        // The tab can have been closed between the end of a copy and the end of its name here.
        const books = await result<StoredBook[]>(transaction.objectStore('books').getAll());
        return namesWithout(list.names, books.filter(({ addedAt }) => addedAt >= list.startedAt).map(({ name }) => name));
      }));
    });
  }
  return left;
}
