import { displayName } from '../file-name';
import { announce, onRemoteChange } from './changes';
import { explain, toStorageError } from './errors';
import type { StorageErrorCode } from './errors';
import type { ImportProgress } from './import-file';
import type { StoredBook } from './library-db';
import { askToKeepFiles } from './persistence';
import { deleteBook } from './recover';
import { checkStoredBook, importPdf } from './storage-jobs';

export type Message = {
  tone: 'info' | 'error';
  text: string;
  /** Set when the message belongs in the row of one stored book. */
  bookId?: string;
};
export type Activity = {
  copying: { name: string; purpose: 'import' | 'check'; progress: ImportProgress | null; cancelling: boolean } | null;
  message: Message | null;
  /** Changes whenever the stored library changed, in this tab or another one. */
  revision: number;
};

// Work outlives the panel, so switching views does not cancel an import.
let activity: Activity = { copying: null, message: null, revision: 0 };
let copyController: AbortController | undefined;
const listeners = new Set<() => void>();

function update(change: Partial<Activity>) {
  activity = { ...activity, ...change };
  for (const listener of listeners) listener();
}

onRemoteChange(({ kind }) => { if (kind === 'library') update({ revision: activity.revision + 1 }); });

export function libraryChanged(change: Partial<Activity> = {}) {
  update({ ...change, revision: activity.revision + 1 });
  announce({ kind: 'library' });
}

export const getActivity = () => activity;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const showMessage = (message: Message | null) => update({ message });

const failure = (code: StorageErrorCode, name: string, bookId?: string): Message => (
  { tone: 'error', text: explain(code, displayName(name)), ...(bookId && { bookId }) }
);

const outcomeText = {
  added: (name: string) => `Added ${name}.`,
  duplicate: (name: string) => `This PDF is already stored as ${name}. Nothing was added.`,
  repaired: (name: string) => `Repaired the stored copy of ${name}. Its text is read again.`,
};

type CopyOptions = { signal: AbortSignal; onProgress: (progress: ImportProgress) => void };
export type Failure = { failed: StorageErrorCode };

/** Runs one copy or check at a time. */
async function copy<T>(purpose: 'import' | 'check', { name, bookId }: { name: string; bookId?: string }, run: (
  options: CopyOptions,
) => Promise<{ value: T; message: Message }>): Promise<T | Failure> {
  if (activity.copying) return { failed: 'cancelled' };
  copyController = new AbortController();
  update({ copying: { name, purpose, progress: null, cancelling: false }, message: null });
  try {
    const { value, message } = await run({
      signal: copyController.signal,
      onProgress: (progress) => {
        if (activity.copying) update({ copying: { ...activity.copying, progress } });
      },
    });
    libraryChanged({ copying: null, message });
    return value;
  } catch (error) {
    const { code } = toStorageError(error);
    const stoppedText = purpose === 'import' ? `Cancelled. ${displayName(name)} was not added.` : 'Check cancelled.';
    libraryChanged({
      copying: null, message: code === 'cancelled' ? { tone: 'info', text: stoppedText } : failure(code, name, bookId),
    });
    return { failed: code };
  }
}

/** Stores a PDF, or finds the stored book of the same file. */
export function startImport(file: File): Promise<StoredBook | Failure> {
  return copy('import', file, async (options) => {
    const { outcome, book } = await importPdf(file, options);
    if (outcome === 'added') await askToKeepFiles();
    return { value: book, message: { tone: 'info', text: outcomeText[outcome](displayName(book.name)) } };
  });
}

export async function startCheck({ id, name }: StoredBook) {
  await copy('check', { name, bookId: id }, async (options) => {
    const intact = await checkStoredBook(id, options);
    return {
      value: intact,
      message: intact
        ? { tone: 'info', text: `${displayName(name)} matches the original.` }
        : failure('damaged', name, id),
    };
  });
}

export function cancelCopy() {
  if (activity.copying) update({ copying: { ...activity.copying, cancelling: true } });
  copyController?.abort();
}

export async function removeBook(book: StoredBook) {
  try {
    await deleteBook(book);
    libraryChanged({ message: { tone: 'info', text: `Deleted ${displayName(book.name)}.` } });
  } catch (error) {
    libraryChanged({ message: failure(toStorageError(error).code, book.name, book.id) });
  }
}
