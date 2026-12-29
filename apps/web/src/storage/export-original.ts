import { StorageError } from './errors';
import type { StoredBook } from './library-db';
import { stores } from './stores';

const chunkBytes = 4 * 1024 * 1024;

/** The PDF as it was added. Each part becomes a blob at once, so that the browser can keep it outside of memory. */
export async function readOriginal({ store, fileId, size }: StoredBook, signal: AbortSignal): Promise<Blob> {
  const file = await stores[store].stat(fileId);
  if (!file) throw new StorageError('missing');
  if (file.size !== size) throw new StorageError('damaged');
  const parts: Blob[] = [];
  for (let begin = 0; begin < size; begin += chunkBytes) {
    signal.throwIfAborted();
    parts.push(new Blob([await stores[store].read(fileId, begin, Math.min(begin + chunkBytes, size))]));
  }
  return new Blob(parts, { type: 'application/pdf' });
}
