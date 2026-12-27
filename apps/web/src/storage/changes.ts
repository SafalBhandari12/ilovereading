import type { StorageErrorCode } from './errors';

/** What one tab tells the others after it has saved something. Never any content. */
export type Change =
  /** A setting that all tabs share, by the id of its record in the store `preferences`. */
  | { kind: 'setting'; id: string }
  /** The search index of a book was built, or with null all of them were deleted. */
  | { kind: 'index'; bookId: string | null }
  /** Books were added, removed or repaired. */
  | { kind: 'library' }
  /** The unfinished feedback was stored or deleted. */
  | { kind: 'feedback-draft' }
  /** Titles, covers, collections, tags or states of books changed. */
  | { kind: 'details' }
  /** The tab that prepares texts in the background tells the others how far it is, what failed and what was asked for. */
  | { kind: 'preparing'; work: { bookId: string; done: number; total: number } | null; isPaused: boolean; failed: [bookId: string, code: StorageErrorCode][]; asked: string[] }
  /** Asks that tab for the text of a book, or with null only for what it has to tell. */
  | { kind: 'prepare'; bookId: string | null }
  | { kind: 'annotations'; bookId: string }
  | { kind: 'corrections'; bookId: string }
  /** What is being typed into a correction. It is not in the text yet. */
  | { kind: 'correction-drafts'; bookId: string }
  /** An unfinished copy was removed. A form that still has text for the same place keeps it once more. */
  | { kind: 'copy-removed' }
  /** Reading time and pages read. Null when it is about more than one book. */
  | { kind: 'progress'; bookId: string | null; isDeleted?: true };

const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('reader-storage') : null;

const localListeners = new Set<(change: Change) => void>();

export function announce(change: Change) {
  channel?.postMessage(change);
  for (const listener of localListeners) listener(change);
}

/** Calls the listener for changes made in other tabs. Returns a function that stops it. */
export function onRemoteChange(listener: (change: Change) => void) {
  const receive = ({ data }: MessageEvent<Change>) => listener(data);
  channel?.addEventListener('message', receive);
  return () => channel?.removeEventListener('message', receive);
}

/** The same, and also for changes made in this tab. */
export function onAnyChange(listener: (change: Change) => void) {
  localListeners.add(listener);
  const stop = onRemoteChange(listener);
  return () => {
    localListeners.delete(listener);
    stop();
  };
}
