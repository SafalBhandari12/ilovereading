import type { BackupTarget } from './backup-export';
import { BackupError } from './backup-error';
import type { Bytes } from './backup-zip-write';

// These exist in Chromium but not in the DOM typings the project compiles against.
type WritableHandle = FileSystemFileHandle & {
  createWritable(): Promise<{ write(bytes: Bytes): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
  remove?: () => Promise<void>;
};

/** Writes into the file that the reader chose. The browser shows the new content there only after `close`. */
export async function fileTarget(chosen: FileSystemFileHandle): Promise<BackupTarget> {
  const handle = chosen as WritableHandle;
  const writable = await handle.createWritable();
  let size = 0;
  return {
    async write(bytes) {
      await writable.write(bytes);
      size += bytes.byteLength;
    },
    async close() {
      await writable.close();
      if ((await handle.getFile()).size !== size) throw new BackupError('file');
    },
    async discard() {
      await writable.abort().catch(() => undefined);
      // Choosing a new name makes an empty file. An earlier backup that was chosen has content and stays.
      if ((await handle.getFile()).size === 0) await handle.remove?.();
    },
  };
}

const partBytes = 8 * 1024 * 1024;

/**
 * Collects the archive as a list of parts for an ordinary download. Stored PDFs are only referred to,
 * so they need no memory and no second place on the disk until the browser writes the download.
 */
export function downloadTarget(): BackupTarget & { result(): Blob } {
  let parts: Blob[] = [];
  let pending: Bytes[] = [];
  let pendingBytes = 0;
  function pack() {
    // The browser can move a blob out of memory, unlike an array.
    if (pendingBytes > 0) parts.push(new Blob(pending));
    pending = [];
    pendingBytes = 0;
  }
  return {
    async write(bytes) {
      pending.push(bytes);
      pendingBytes += bytes.byteLength;
      if (pendingBytes >= partBytes) pack();
    },
    writeFile(file) {
      pack();
      parts.push(file);
    },
    close: async () => pack(),
    async discard() { parts = []; },
    result: () => new Blob(parts, { type: 'application/zip' }),
  };
}
