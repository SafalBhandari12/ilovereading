import { useSyncExternalStore } from 'react';
import { StorageError, toStorageError } from './errors';
import type { StorageErrorCode } from './errors';
import { libraryDatabase } from './library-db';
import { recoverStorage } from './recover';
import type { Recovery } from './recover';

export type StorageStart =
  | { state: 'starting' }
  | { state: 'ready'; recovery: Recovery }
  | { state: 'failed'; code: StorageErrorCode };

const nothing: Recovery = { discarded: [], finished: [] };
const retryMs = 1000;

async function start(): Promise<StorageStart> {
  try {
    // Private files and locks exist only on secure origins.
    if (!window.isSecureContext) throw new StorageError('unavailable');
    await libraryDatabase();
  } catch (error) {
    return { state: 'failed', code: toStorageError(error).code };
  }
  // A step that fails here is tried again at the next start.
  return { state: 'ready', recovery: await recoverStorage().catch(() => nothing) };
}

let current: StorageStart = { state: 'starting' };
let hasBegun = false;
const listeners = new Set<() => void>();

function begin() {
  void start().then((next) => {
    current = next;
    for (const listener of listeners) listener();
    // Works by itself as soon as the tab in the way is closed.
    if (next.state === 'failed' && next.code === 'blocked') window.setTimeout(begin, retryMs);
  });
}

function subscribe(listener: () => void) {
  if (!hasBegun) {
    hasBegun = true;
    begin();
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Resolves when the library can be used. Never, when this browser cannot store anything. */
export function whenStorageIsReady(): Promise<void> {
  return new Promise((resolve) => {
    const look = () => {
      if (current.state !== 'ready') return;
      stop();
      resolve();
    };
    const stop = subscribe(look);
    look();
  });
}

/** Opens the library once for the whole app and finishes what a closed tab or a crash left behind. */
export const useStorageStart = (): StorageStart => useSyncExternalStore(subscribe, () => current);
