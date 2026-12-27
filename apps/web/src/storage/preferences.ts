import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { Preference } from './library-records';

/** The value as it was saved, perhaps by another version. The caller checks it. */
export async function readPreference(id: string): Promise<unknown> {
  const saved = await result<Preference | undefined>((await libraryDatabase()).transaction('preferences').objectStore('preferences').get(id));
  return saved?.value;
}

export function savePreference(id: string, value: unknown) {
  return writeLibrary(['preferences'], (transaction) => {
    transaction.objectStore('preferences').put({ id, value, updatedAt: Date.now() } satisfies Preference);
  });
}
