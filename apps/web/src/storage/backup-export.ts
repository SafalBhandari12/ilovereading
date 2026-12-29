import { appVersion, assetPath, formatName, formatVersion, limits, manifestPath, originalPath, pagesPath, readmePath, recordKinds, recordsPath } from './backup-format';
import type { Manifest, RecordKind } from './backup-format';
import { BackupError, toBackupError } from './backup-error';
import { copyLibrary, describeAsset, describeBook, savedPagesOf } from './backup-library';
import type { LibraryCopy } from './backup-library';
import type { BackupPage, BackupRecords } from './backup-records';
import { zipWriter } from './backup-zip-write';
import type { Bytes, WrittenEntry, ZipSink } from './backup-zip-write';
import { toStorageError } from './errors';
import { copyChunkBytes } from './import-file';
import { getBook } from './journal';
import type { StoredBook } from './library-db';
import { stores } from './stores';

export type BackupTarget = ZipSink & {
  /** Resolves when the browser says that everything is written. */
  close(): Promise<void>;
  /** Throws away what was written. */
  discard(): Promise<void>;
};

export type ExportProgress = { doneBooks: number; books: number; doneBytes: number; bytes: number };
export type ExportResult = { size: number; books: number; missingOriginals: string[] };
type Options = { hasPages: boolean; signal: AbortSignal; onProgress: (progress: ExportProgress) => void };

/** A guess for the progress bar. Nobody knows the size of prepared text before it is written. */
const usualPageBytes = 20_000;

const readme = `This file is a backup of your library.

To use it, open the app, go to Settings, then Backup, and choose "Restore a backup".

originals/  your PDF files, unchanged. You can open them with any PDF program.
records/    titles, collections, notes, reading places and settings, as JSON, one record per line.
pages/      text that was prepared for reading. The app can make it again.
assets/     covers, and your own pictures and sounds.

This file is not encrypted. Anybody who has it can read your books and notes.
`;

const encoder = new TextEncoder();
async function* once(bytes: Bytes) { if (bytes.byteLength > 0) yield bytes; }

/** Turns records into lines, a good handful at a time. */
async function* lines(records: Iterable<unknown> | AsyncIterable<unknown>): AsyncGenerator<Bytes> {
  let text = '';
  for await (const record of records) {
    text += `${JSON.stringify(record)}\n`;
    if (text.length > 512 * 1024) {
      yield encoder.encode(text);
      text = '';
    }
  }
  if (text) yield encoder.encode(text);
}

const fileFolder = 'reader-files';

/** The stored file itself, for a target that can refer to it. */
async function fileOf({ store, fileId }: StoredBook): Promise<Blob | undefined> {
  if (store !== 'opfs') return undefined;
  try {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(fileFolder);
    return await (await folder.getFileHandle(fileId)).getFile();
  } catch {
    return undefined;
  }
}

/**
 * Writes the library into one archive while the app goes on. The records are copied in one moment and
 * written last. A PDF never changes, so its file belongs to that moment too. A book that is deleted
 * while this runs is left out as a whole.
 */
export async function exportLibrary(target: BackupTarget, { hasPages, signal, onProgress }: Options): Promise<ExportResult> {
  try {
    const now = new Date();
    const library = await copyLibrary();
    const zip = zipWriter(target, now);
    const entries: WrittenEntry[] = [];
    const missingOriginals: string[] = [];
    const deleted = new Set<string>();
    const withPages = new Set<string>();
    const pagesOf = (book: StoredBook) => (hasPages ? book.text.savedPages : 0);
    const progress: ExportProgress = {
      doneBooks: 0, books: library.books.length, doneBytes: 0,
      bytes: library.books.reduce((sum, book) => sum + book.size + pagesOf(book) * usualPageBytes, 0),
    };
    const advance = (bytes: number) => {
      if (signal.aborted) throw new BackupError('cancelled');
      progress.doneBytes = Math.min(progress.bytes, progress.doneBytes + bytes);
      onProgress({ ...progress });
    };
    const add = async (path: string, content: AsyncIterable<Bytes>, options: Parameters<typeof zip.add>[2]) => {
      const { size, sha256, ...rest } = await zip.add(path, content, options);
      return { list: () => { zip.list({ size, sha256, ...rest }); entries.push({ path, size, sha256 }); }, size, sha256 };
    };

    /** Whether the PDF is in the archive now. The device's copy may be gone or damaged. */
    async function addOriginal(book: StoredBook): Promise<boolean> {
      async function* content() {
        for (let begin = 0; begin < book.size; begin += copyChunkBytes) {
          const chunk = await stores[book.store].read(book.fileId, begin, Math.min(begin + copyChunkBytes, book.size));
          advance(chunk.byteLength);
          yield chunk;
        }
      }
      const before = progress.doneBytes;
      try {
        const file = await fileOf(book);
        const written = await add(originalPath(book.sha256), content(), { size: book.size, file: file?.size === book.size ? file : undefined });
        if (written.sha256 !== book.sha256) return false;
        written.list();
        return true;
      } catch (error) {
        const { code } = toStorageError(error);
        if (code !== 'missing' && code !== 'damaged') throw error;
        progress.doneBytes = before;
        return false;
      }
    }

    async function addBook(copied: StoredBook) {
      let book: StoredBook | undefined = copied;
      while (!await addOriginal(book)) {
        const current: StoredBook | undefined = await getBook(book.id);
        if (!current) {
          deleted.add(copied.id);
          return;
        }
        // A repair in the meantime put a good file in its place.
        if (current.fileId === book.fileId) {
          missingOriginals.push(copied.sha256);
          break;
        }
        book = current;
      }
      if (pagesOf(copied) === 0) return;
      async function* content() {
        for await (const { bookId, ...page } of savedPagesOf(copied.id, copied.text.savedPages)) {
          void bookId;
          advance(usualPageBytes);
          yield page satisfies BackupPage;
        }
      }
      const written = await add(pagesPath(copied.id), lines(content()), { compress: true });
      if (written.size === 0 || written.size > limits.pagesBytes) return;
      written.list();
      withPages.add(copied.id);
    }

    advance(0);
    for (const book of library.books) {
      await addBook(book);
      progress.doneBooks += 1;
      advance(0);
    }
    const records = describe(library, deleted, withPages);
    for (const { id, blob } of library.assets) {
      if (!records.assets.some((asset) => asset.id === id)) continue;
      const content = async function* () { yield new Uint8Array(await blob.arrayBuffer()); };
      (await add(assetPath(id), content(), { size: blob.size })).list();
      advance(0);
    }
    let recordBytes = 0;
    for (const kind of recordKinds) {
      const written = await add(recordsPath(kind), lines(records[kind]), { compress: true });
      recordBytes += written.size;
      if (recordBytes > limits.recordBytes) throw new BackupError('too-large');
      written.list();
      advance(0);
    }
    (await add(readmePath, once(encoder.encode(readme)), {})).list();
    const manifest: Manifest = {
      format: formatName, formatVersion, appVersion, createdAt: now.getTime(), hasPages, missingOriginals, entries,
      counts: Object.fromEntries(recordKinds.map((kind) => [kind, records[kind].length])) as Record<RecordKind, number>,
    };
    zip.list(await zip.add(manifestPath, once(encoder.encode(JSON.stringify(manifest))), { compress: true }));
    const size = await zip.finish();
    if (signal.aborted) throw new BackupError('cancelled');
    await target.close();
    return { size, books: records.books.length, missingOriginals };
  } catch (error) {
    await target.discard().catch(() => undefined);
    throw toBackupError(error);
  }
}

/** The records without those of books that were deleted meanwhile. */
function describe(library: LibraryCopy, deleted: ReadonlySet<string>, withPages: ReadonlySet<string>): BackupRecords {
  const kept = <T extends { bookId?: string }>(records: readonly T[]) => records.filter(({ bookId }) => bookId === undefined || !deleted.has(bookId));
  return {
    books: library.books.filter(({ id }) => !deleted.has(id)).map((book) => describeBook(book, withPages.has(book.id))),
    collections: library.collections,
    tags: library.tags,
    details: kept(library.details),
    annotations: kept(library.annotations),
    positions: kept(library.positions),
    sessions: kept(library.sessions),
    coverage: kept(library.coverage),
    corrections: kept(library.corrections),
    preferences: library.preferences.filter(({ id }) => ![...deleted].some((bookId) => id.startsWith(`book:${bookId}`))),
    assets: kept(library.assets).map(describeAsset),
  };
}
