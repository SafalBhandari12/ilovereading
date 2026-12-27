export const importLock = (id: string) => `reader-import-${id}`;
/** Shared by all tabs in which somebody reads at the moment, and by those that add files. */
export const readingLock = 'reader-reading';
export const addingLock = 'reader-adding';
export const processingLock = (bookId: string) => `reader-process-${bookId}`;

const abandonedAfterMs = 2 * 60_000;
export const heartbeatMs = 10_000;

/** Null in browsers without Web Locks. Callers then rely on the journal's own guards. */
function lockManager(): LockManager | null {
  return 'locks' in navigator ? navigator.locks : null;
}

export const hasLocks = () => lockManager() !== null;

/** Held for as long as `run` takes. The browser releases it if the tab or worker dies. */
export async function holding<T>(name: string, run: () => Promise<T>): Promise<T> {
  const locks = lockManager();
  return locks ? locks.request(name, run) : run();
}

/** Runs only when nobody holds the lock. Returns false when somebody does. */
export async function ifFree(name: string, run: () => Promise<void>): Promise<boolean> {
  const locks = lockManager();
  if (!locks) {
    await run();
    return true;
  }
  return locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await run();
    return true;
  });
}

/** How long a lock may be busy before anybody is told. This tab's own last run needs a moment to end. */
const quietWaitMs = 1000;

/** Waits its turn. The browser hands the lock over as soon as the other tab finishes or is closed. */
export async function whenFree(name: string, signal: AbortSignal, onWaiting: () => void, run: () => Promise<void>): Promise<void> {
  const locks = lockManager();
  if (!locks) return run();
  const timer = globalThis.setTimeout(onWaiting, quietWaitMs);
  try {
    await locks.request(name, { signal }, () => {
      globalThis.clearTimeout(timer);
      return run();
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Held together with other tabs until the returned function is called. The browser releases it if the tab dies. */
export function holdShared(name: string): () => void {
  let release: () => void = () => undefined;
  const isDone = new Promise<void>((resolve) => { release = resolve; });
  lockManager()?.request(name, { mode: 'shared' }, () => isDone).catch(() => undefined);
  return release;
}

/** Resolves once nobody holds the lock. Without Web Locks the caller has to look again after a moment. */
export async function whenUnused(name: string, signal: AbortSignal): Promise<void> {
  const locks = lockManager();
  if (locks) await locks.request(name, { signal }, () => undefined);
  else await new Promise((resolve) => { globalThis.setTimeout(resolve, 500); });
}

/** Without Web Locks, a journal entry counts as live while its owner keeps updating it. */
export function looksAbandoned(updatedAt: number, now: number) {
  return now - updatedAt > abandonedAfterMs;
}
