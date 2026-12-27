import type { PageInterval } from '../progress/pages';
import { mergeIntervals } from '../progress/pages';
import type { DatedStretch } from '../progress/reading-clock';
import { begun, continued, sessionFor } from '../progress/sessions';
import { announce } from './changes';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { ReadingCoverage, ReadingSession } from './library-records';
import { assertStored } from './reading';

export async function getAllSessions(): Promise<ReadingSession[]> {
  const sessions = await result<ReadingSession[]>((await libraryDatabase()).transaction('sessions').objectStore('sessions').getAll());
  return sessions.sort((a, b) => b.startedAt - a.startedAt);
}

export type ReadingUpdate = {
  stretches: readonly DatedStretch[];
  pages: readonly PageInterval[];
  pageCount: number;
  chapters?: PageInterval[];
};

/** Adds reading time and pages in one transaction. What is stored is only ever added to, so tabs cannot undo each other. */
export async function saveReading(bookId: string, { stretches, pages, pageCount, chapters }: ReadingUpdate) {
  await writeLibrary(['books', 'sessions', 'coverage'], async (transaction) => {
    await assertStored(transaction, bookId);
    const store = transaction.objectStore('sessions');
    const sessions = stretches.length > 0 ? await result<ReadingSession[]>(store.index('bookId').getAll(bookId)) : [];
    for (const stretch of stretches) {
      const open = sessionFor(sessions, stretch);
      const session = open ? continued(open, stretch) : begun(crypto.randomUUID(), bookId, stretch);
      if (open) sessions.splice(sessions.indexOf(open), 1);
      sessions.push(session);
      store.put(session);
    }
    if (pageCount <= 0 || (pages.length === 0 && !chapters)) return;
    const coverage = transaction.objectStore('coverage');
    const saved = await result<ReadingCoverage | undefined>(coverage.get(bookId));
    const known = chapters ?? saved?.chapters;
    coverage.put({
      bookId, pages: mergeIntervals([...saved?.pages ?? [], ...pages]), pageCount, ...(known && { chapters: known }), updatedAt: Date.now(),
    } satisfies ReadingCoverage);
  }, 'relaxed');
  announce({ kind: 'progress', bookId });
}

/** Removes the reading time and the pages read of one book, or of all. The place in the book stays. */
export async function deleteHistory(bookId: string | null) {
  await writeLibrary(['sessions', 'coverage'], async (transaction) => {
    const sessions = transaction.objectStore('sessions');
    const coverage = transaction.objectStore('coverage');
    if (bookId === null) {
      sessions.clear();
      coverage.clear();
      return;
    }
    coverage.delete(bookId);
    for (const key of await result(sessions.index('bookId').getAllKeys(bookId))) sessions.delete(key);
  });
  announce({ kind: 'progress', bookId, isDeleted: true });
}
