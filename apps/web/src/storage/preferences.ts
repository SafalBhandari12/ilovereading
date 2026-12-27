import { announce, onRemoteChange } from './changes';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { Preference } from './library-records';

/** The value as it was saved, perhaps by another version. The caller checks it. */
export async function readPreference(id: string): Promise<unknown> {
  const saved = await result<Preference | undefined>((await libraryDatabase()).transaction('preferences').objectStore('preferences').get(id));
  return saved?.value;
}

/**
 * Reads, changes and writes a setting in one transaction, so that two tabs never undo each other's changes,
 * and tells the other tabs. Returns what is stored now.
 */
export async function changePreference<T>(id: string, change: (stored: unknown) => T): Promise<T> {
  const value = await writeLibrary(['preferences'], async (transaction) => {
    const store = transaction.objectStore('preferences');
    const next = change((await result<Preference | undefined>(store.get(id)))?.value);
    store.put({ id, value: next, updatedAt: Date.now() } satisfies Preference);
    return next;
  });
  announce({ kind: 'setting', id });
  return value;
}

/** Calls the listener when another tab has changed this setting. Returns a function that stops it. */
export const onPreferenceChange = (id: string, listener: () => void) => onRemoteChange((change) => {
  if (change.kind === 'setting' && change.id === id) listener();
});

export function savePreference(id: string, value: unknown) {
  return writeLibrary(['preferences'], (transaction) => {
    transaction.objectStore('preferences').put({ id, value, updatedAt: Date.now() } satisfies Preference);
  });
}

export function deletePreference(id: string) {
  return writeLibrary(['preferences'], (transaction) => { transaction.objectStore('preferences').delete(id); });
}
