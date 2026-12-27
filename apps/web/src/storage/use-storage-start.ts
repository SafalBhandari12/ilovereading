import { useEffect, useState } from 'react';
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

/** Opens the library once and finishes what a closed tab or a crash left behind. */
export function useStorageStart(): StorageStart {
  const [current, setCurrent] = useState<StorageStart>({ state: 'starting' });
  useEffect(() => {
    let isActive = true;
    let timer = 0;
    const run = () => void start().then((next) => {
      if (!isActive) return;
      setCurrent(next);
      // Works by itself as soon as the tab in the way is closed.
      if (next.state === 'failed' && next.code === 'blocked') timer = window.setTimeout(run, retryMs);
    });
    run();
    return () => {
      isActive = false;
      window.clearTimeout(timer);
    };
  }, []);
  return current;
}
