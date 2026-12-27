import { useSyncExternalStore } from 'react';
import { libraryChanged } from '../storage/activity';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import type { ImportOutcome, ImportProgress } from '../storage/import-file';
import { addingLock, holdShared } from '../storage/locks';
import { askToKeepFiles } from '../storage/persistence';
import { importPdf } from '../storage/storage-jobs';
import { withRememberedNames } from '../storage/waiting-files';
import { forgetMissedFiles } from './missed-files';

export type ImportState =
  | { step: 'waiting' }
  | { step: 'working'; progress: ImportProgress | null; isStopping: boolean }
  | { step: 'stored'; outcome: ImportOutcome['outcome']; bookId: string; storedAs: string }
  /** The file is kept only for another try. */
  | { step: 'failed'; code: StorageErrorCode; file: File }
  /** Only ever the latest event. The item itself is gone. */
  | { step: 'cancelled' };
export type ImportItem = { key: number; name: string; size: number; state: ImportState };
/** `latest` is the last item that ended, for the announcement. */
export type ImportQueue = { items: readonly ImportItem[]; latest: ImportItem | null };

// Lives outside of the view, so that adding goes on while somebody reads.
let queue: ImportQueue = { items: [], latest: null };
const files = new Map<number, File>();
const listeners = new Set<() => void>();
let active: { key: number; name: string; stop: AbortController } | null = null;
let isRunning = false;
let lastKey = 0;
/** Set while files are added. */
let remember: (names: readonly string[]) => void = () => undefined;
const rememberWaiting = () => remember([...(active ? [active.name] : []), ...[...files.values()].map(({ name }) => name)]);

function update(change: Partial<ImportQueue>) {
  queue = { ...queue, ...change };
  for (const listener of listeners) listener();
}

const setState = (key: number, state: ImportState) => update({
  items: queue.items.map((item) => (item.key === key ? { ...item, state } : item)),
});

function finish(key: number, state: ImportState) {
  setState(key, state);
  update({ latest: queue.items.find((item) => item.key === key) ?? null });
}

export const isImporting = () => isRunning;

export function onImportChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useImportQueue = () => useSyncExternalStore(onImportChange, () => queue);

/** The browser asks before it closes the tab in the middle of a copy. */
const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

async function importOne(key: number, file: File) {
  const stop = new AbortController();
  active = { key, name: file.name, stop };
  setState(key, { step: 'working', progress: null, isStopping: false });
  try {
    const { outcome, book } = await importPdf(file, {
      signal: stop.signal,
      onProgress: (progress) => setState(key, { step: 'working', progress, isStopping: stop.signal.aborted }),
    });
    finish(key, { step: 'stored', outcome, bookId: book.id, storedAs: book.name });
    libraryChanged();
    if (outcome === 'added') await askToKeepFiles();
  } catch (error) {
    const { code } = toStorageError(error);
    if (code === 'cancelled') {
      const item = queue.items.find((other) => other.key === key);
      remove(key);
      if (item) update({ latest: { ...item, state: { step: 'cancelled' } } });
    } else finish(key, { step: 'failed', code, file });
  } finally {
    active = null;
  }
}

async function addWaiting(write: typeof remember) {
  remember = write;
  rememberWaiting();
  for (let next = files.entries().next(); !next.done; next = files.entries().next()) {
    const [key, file] = next.value;
    files.delete(key);
    await importOne(key, file);
    rememberWaiting();
  }
  remember = () => undefined;
}

async function run() {
  if (isRunning) return;
  isRunning = true;
  const release = holdShared(addingLock);
  window.addEventListener('beforeunload', askBeforeLeaving);
  // Files can come while the end of the last ones is written down.
  while (files.size > 0) await withRememberedNames(addWaiting);
  window.removeEventListener('beforeunload', askBeforeLeaving);
  isRunning = false;
  release();
  // Tells everybody who waits for the end.
  update({});
}

function remove(key: number) {
  if (files.delete(key)) rememberWaiting();
  update({ items: queue.items.filter((item) => item.key !== key) });
}

/** Copies the files into the library one after another. */
export function addFiles(added: readonly File[]) {
  const items = added.map((file): ImportItem => {
    lastKey += 1;
    files.set(lastKey, file);
    return { key: lastKey, name: file.name, size: file.size, state: { step: 'waiting' } };
  });
  update({ items: [...queue.items.filter(({ state }) => state.step !== 'stored'), ...items] });
  forgetMissedFiles(added.map(({ name }) => name));
  rememberWaiting();
  void run();
}

export function cancelImport(key: number) {
  if (active?.key !== key) return remove(key);
  active.stop.abort();
  const item = queue.items.find((other) => other.key === key);
  if (item?.state.step === 'working') setState(key, { ...item.state, isStopping: true });
}

export function cancelAll() {
  for (const key of [...files.keys()]) remove(key);
  if (active) cancelImport(active.key);
}

export function retryImport({ key, state }: ImportItem) {
  if (state.step !== 'failed') return;
  setState(key, { step: 'waiting' });
  files.set(key, state.file);
  rememberWaiting();
  void run();
}

export const clearFinished = () => update({
  items: queue.items.filter(({ state }) => state.step === 'waiting' || state.step === 'working'), latest: null,
});
export const dismissImport = (key: number) => remove(key);
/** A book that was deleted cannot be opened from here either. */
export const forgetImported = (bookId: string) => update({
  items: queue.items.filter(({ state }) => state.step !== 'stored' || state.bookId !== bookId), latest: null,
});
