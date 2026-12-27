import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { Asset, StoredAsset } from './library-records';

/** The content of a file in the form that is stored. */
export type FileBytes = { bytes: ArrayBuffer; type: string };

/**
 * Private windows of WebKit refuse to store a Blob, so its bytes are stored. They have to be read before
 * the transaction begins, because it ends by itself while something else is awaited.
 */
export const bytesOf = async (blob: Blob): Promise<FileBytes> => ({ bytes: await blob.arrayBuffer(), type: blob.type });

/** Other fields of the record stay on it. */
export function openAsset(stored: StoredAsset): Asset {
  if ('blob' in stored) return stored;
  const { bytes, type, ...asset } = stored;
  return { ...asset, blob: new Blob([bytes], { type }) };
}

export async function getAsset(id: string): Promise<Asset | undefined> {
  const stored = await result<StoredAsset | undefined>((await libraryDatabase()).transaction('assets').objectStore('assets').get(id));
  return stored && openAsset(stored);
}

export async function putAsset({ blob, ...asset }: Asset) {
  const file = await bytesOf(blob);
  await writeLibrary(['assets'], (transaction) => { transaction.objectStore('assets').put({ ...asset, ...file } satisfies StoredAsset); });
}

export function deleteAsset(id: string) {
  return writeLibrary(['assets'], (transaction) => { transaction.objectStore('assets').delete(id); });
}
