import { displayName } from '../file-name';
import { announce } from './changes';
import { explain, toStorageError } from './errors';
import type { StorageErrorCode } from './errors';
import type { ImportProgress } from './import-file';
import type { StoredBook } from './library-db';
import { checkStoredBook } from './storage-jobs';

export type Message = {
  tone: 'info' | 'error';
  text: string;
  /** Set when the message belongs to the file of one stored book. */
  bookId?: string;
};
export type Activity = {
  /** The stored file whose bytes are compared with what was added. */
  checking: { name: string; progress: ImportProgress | null; isStopping: boolean } | null;
  message: Message | null;
};

// Work outlives the page of the book, so switching views does not cancel a check.
let activity: Activity = { checking: null, message: null };
let controller: AbortController | undefined;
const listeners = new Set<() => void>();

function update(change: Partial<Activity>) {
  activity = { ...activity, ...change };
  for (const listener of listeners) listener();
}

/** Books were added, removed or repaired, or something was found out about a file. */
export const libraryChanged = () => announce({ kind: 'library' });

export const getActivity = () => activity;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const showMessage = (message: Message | null) => update({ message });

const failure = (code: StorageErrorCode, name: string, bookId: string): Message => ({ tone: 'error', text: explain(code, displayName(name)), bookId });

async function check({ id, name }: StoredBook, signal: AbortSignal): Promise<Message> {
  try {
    const isIntact = await checkStoredBook(id, {
      signal,
      onProgress: (progress) => { if (activity.checking) update({ checking: { ...activity.checking, progress } }); },
    });
    return isIntact ? { tone: 'info', text: `${displayName(name)} matches the original.` } : failure('damaged', name, id);
  } catch (error) {
    const { code } = toStorageError(error);
    return code === 'cancelled' ? { tone: 'info', text: 'Check cancelled.' } : failure(code, name, id);
  }
}

/** Compares every byte of a stored file. One at a time. */
export async function startCheck(book: StoredBook) {
  if (activity.checking) return;
  controller = new AbortController();
  update({ checking: { name: book.name, progress: null, isStopping: false }, message: null });
  update({ message: await check(book, controller.signal), checking: null });
  libraryChanged();
}

export function cancelCheck() {
  if (activity.checking) update({ checking: { ...activity.checking, isStopping: true } });
  controller?.abort();
}
