import { useEffect, useState } from 'react';
import { announce, onAnyChange } from '../storage/changes';
import type { StorageErrorCode } from '../storage/errors';
import { needsIndex, readIndexState, readIndexStates } from '../storage/search-records';
import { calmly, refreshMs } from './calmly';
import type { IndexReply } from './index-worker';

export type Indexing = {
  /** Books that wait for their index or get it now. */
  pending: ReadonlySet<string>;
  /** Books whose index could not be built, until somebody asks again. */
  failed: ReadonlyMap<string, StorageErrorCode>;
  /** Changes when an index was finished or deleted, in this tab or another one. During a long row of them only now and then. */
  revision: number;
};

let indexing: Indexing = { pending: new Set(), failed: new Map(), revision: 0 };
const listeners = new Set<() => void>();

function update(change: Partial<Indexing>) {
  indexing = { ...indexing, ...change };
  for (const listener of listeners) listener();
}

export const getIndexing = () => indexing;

export function subscribeIndexing(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Changes when the index of this one book was finished or deleted, in this tab or another one. */
export function useIndexRevision(bookId: string | null) {
  const [revision, setRevision] = useState(0);
  useEffect(() => onAnyChange((change) => {
    if (change.kind === 'index' && (change.bookId === null || change.bookId === bookId)) setRevision((count) => count + 1);
  }), [bookId]);
  return revision;
}

/** A worker of its own for each book, so that its memory is free again afterwards and searching never waits for it. */
function buildApart(bookId: string): Promise<IndexReply> {
  const worker = new Worker(new URL('./index-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<IndexReply>((resolve) => {
    worker.onmessage = ({ data }: MessageEvent<IndexReply>) => resolve(data);
    worker.onerror = (event) => {
      event.preventDefault();
      resolve({ failed: 'io' });
    };
    worker.postMessage(bookId);
  }).finally(() => worker.terminate());
}

function settle(bookId: string, failure: StorageErrorCode | null, isBuilt: boolean) {
  const pending = new Set(indexing.pending);
  const failed = new Map(indexing.failed);
  if (!waiting.has(bookId)) pending.delete(bookId);
  if (failure) failed.set(bookId, failure);
  else failed.delete(bookId);
  update({ pending, failed });
  if (isBuilt) announce({ kind: 'index', bookId });
}

const raiseRevision = calmly(refreshMs, () => update({ revision: indexing.revision + 1 }));

const waiting = new Map<string, Promise<void>>();
let queue: Promise<void> = Promise.resolve();

async function run(bookId: string) {
  // From here on a new change needs a new run.
  waiting.delete(bookId);
  try {
    const state = await readIndexState(bookId);
    if (!state || !needsIndex(state)) {
      settle(bookId, null, false);
      return;
    }
    const reply = await buildApart(bookId);
    // The book went away or changed meanwhile. Whoever changed it asks again.
    const isOutdated = 'failed' in reply && (reply.failed === 'deleted' || reply.failed === 'replaced');
    settle(bookId, 'failed' in reply && !isOutdated ? reply.failed : null, 'done' in reply);
  } catch {
    settle(bookId, 'io', false);
  }
}

/**
 * Makes a stored book searchable, or brings its index up to date. Call it whenever the text of a
 * book may have become ready or changed. It returns at once when nothing has to be done, runs one
 * book at a time in the background and never throws. Failures are shown where one searches.
 */
export function updateSearchIndex(bookId: string): Promise<void> {
  const planned = waiting.get(bookId);
  if (planned) return planned;
  const next = queue.then(() => run(bookId));
  waiting.set(bookId, next);
  queue = next;
  update({ pending: new Set([...indexing.pending, bookId]) });
  return next;
}

/** The books whose index has to be built. */
export async function booksWithoutIndex({ retry = false } = {}): Promise<string[]> {
  const states = await readIndexStates();
  return states.filter((state) => needsIndex(state) && (retry || !indexing.failed.has(state.book.id))).map(({ book }) => book.id);
}

/** The same for all books. Books that failed before are tried again only when asked to. */
export async function updateAllSearchIndexes(options?: { retry?: boolean }): Promise<void> {
  await Promise.all((await booksWithoutIndex(options)).map(updateSearchIndex));
}

// A tab that never looked at the search has nothing to do: the next search builds what is missing.
onAnyChange((change) => {
  if (change.kind === 'corrections') void updateSearchIndex(change.bookId);
  if (change.kind !== 'index') return;
  if (change.bookId !== null && indexing.failed.has(change.bookId)) {
    // Another tab could do it.
    const failed = new Map(indexing.failed);
    failed.delete(change.bookId);
    update({ failed });
  }
  raiseRevision();
});
