import { StorageError } from './errors';

export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Resolves when the transaction is committed, which is later than its last request. */
export function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new DOMException('Transaction aborted', 'UnknownError'));
  });
}

/** Runs one transaction. Everything in it is saved, or nothing is. Only a `relaxed` one can be lost with the power. */
export async function write<T>(
  database: IDBDatabase, names: string[], change: (transaction: IDBTransaction) => Promise<T> | T,
  durability: 'strict' | 'relaxed' = 'strict',
): Promise<T> {
  const transaction = database.transaction(names, 'readwrite', { durability });
  const finished = committed(transaction);
  let value: T;
  try {
    value = await change(transaction);
  } catch (error) {
    finished.catch(() => undefined);
    try {
      transaction.abort();
    } catch {
      // A failed request already aborted it.
    }
    throw error;
  }
  await finished;
  return value;
}

/** Runs inside the version change, so a failure leaves the old database as it was. */
export type Upgrade = (database: IDBDatabase, transaction: IDBTransaction, oldVersion: number) => void;

/**
 * Opens a database once per context and reopens it if the browser closes it. Fails as `blocked`
 * while a tab with an older version keeps the database open, and works again when that tab is gone.
 * A database of a newer version is refused by the browser and stays unchanged.
 */
export function lazyDatabase(name: string, version: number, upgrade: Upgrade) {
  let opened: Promise<IDBDatabase> | undefined;

  function open() {
    const request = indexedDB.open(name, version);
    const ready = new Promise<IDBDatabase>((resolve, reject) => {
      request.onupgradeneeded = ({ oldVersion }) => {
        if (request.transaction) upgrade(request.result, request.transaction, oldVersion);
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const forget = () => { opened = undefined; };
        database.onclose = forget;
        // A newer version in another tab must not have to wait for this one.
        database.onversionchange = () => {
          database.close();
          forget();
        };
        resolve(database);
      };
    });
    const unblocked = new Promise<IDBDatabase>((resolve, reject) => {
      ready.then(resolve, reject);
      request.onblocked = () => reject(new StorageError('blocked'));
    });
    unblocked.catch(() => undefined);
    // The browser goes on by itself once the other tab is closed.
    ready.then(() => { opened = ready; }, () => { opened = undefined; });
    return unblocked;
  }

  return () => (opened ??= open());
}
