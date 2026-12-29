import { bytesOf } from './assets';
import type { FileBytes } from './assets';
import { announce } from './changes';
import { assetPath, limits, originalPath, pagesPath } from './backup-format';
import { BackupError, toBackupError } from './backup-error';
import type { StoredPage } from './book-pages';
import { hasOriginal, pagesOfBackup } from './backup-check';
import type { CheckedBackup } from './backup-check';
import { backupSince, copyLibrary, describeAsset, holdingsOf, isOfDevice, readRecords, recordStores, restoreMark } from './backup-library';
import type { Holdings, LibraryCopy } from './backup-library';
import { planMerge, planReplace } from './backup-merge';
import type { Conflicts, ConflictChoice, LibraryRecords, MergePlan } from './backup-merge';
import type { BackupBook, BackupPage } from './backup-records';
import { readEntry } from './backup-zip-read';
import { result } from './idb';
import { hashChunks, matchesFingerprint } from './import-file';
import { getBook, updateBook } from './journal';
import { deleteBookData, noText, writeLibrary } from './library-db';
import type { StoredBook, TextState } from './library-db';
import type { Preference, StoredAsset } from './library-records';
import { hasLocks, importLock, processingLock } from './locks';
import { newId } from './logical-id';
import { opfsWritable } from './opfs-store';
import { bookHealth } from './recover';
import { opfsReachable, stores } from './stores';
import { waitingFiles } from './waiting-files';
import type { FileStore, StoreKind } from './file-store';

export type RestoreMode = 'merge' | 'replace';
/** What the reader had before them when they decided: the mark of the library, and the names of the conflicts. */
export type Seen = { library: string; differences: readonly string[] };
export type RestoreChoice = { mode: RestoreMode; conflicts: ConflictChoice; seen: Seen };
export type RestoreProgress = { step: 'copying' | 'saving' | 'text'; bytes: number; total: number };
export type RestoreResult = { books: number; annotations: number; hasTextLeft: boolean };

export type PreviewBook = { name: string; title: string | null; isHere: boolean; hasOriginal: boolean };
export type Preview = {
  createdAt: number;
  hasPages: boolean;
  unreadable: number;
  counts: { books: number; annotations: number; collections: number; sessions: number; corrections: number };
  /** Of this device, for the choice to replace it. */
  here: Holdings;
  books: PreviewBook[];
  added: MergePlan['added'];
  conflicts: Conflicts;
  differences: string[];
  /** Own scenes, pictures and sounds of the backup that an addition has no room for. */
  leftOut: number;
  /** Bytes that each way needs, and what the browser says is free. Null when it does not say. */
  needed: Record<RestoreMode, number>;
  free: number | null;
};

const safetyMarginBytes = 16 * 1024 * 1024;

const describeLibrary = (library: LibraryCopy): LibraryRecords => ({ ...library, assets: library.assets.map(describeAsset) });

async function freeSpace() {
  const { quota, usage } = await navigator.storage.estimate();
  return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
}

const sizeOf = ({ entries }: CheckedBackup, path: string) => entries.get(path)?.size ?? 0;

/** Compares a checked backup with this device. Writes nothing. */
export async function previewRestore(backup: CheckedBackup): Promise<Preview> {
  const library = await copyLibrary();
  const { records, manifest } = backup;
  const { added, conflicts, differences, leftOut } = planMerge(describeLibrary(library), records, 'newest');
  const here = new Map(library.books.map((book) => [book.sha256, book]));
  const titles = new Map(records.details.map(({ bookId, title, foundTitle }) => [bookId, title ?? foundTitle]));
  const healthy = new Set<string>();
  for (const book of library.books) if (await bookHealth(book) === 'ok') healthy.add(book.sha256);

  const rest = records.assets.reduce((sum, { size }) => sum + size, 0);
  const copied = (book: BackupBook) => (healthy.has(book.sha256) ? 0 : sizeOf(backup, originalPath(book.sha256)) + sizeOf(backup, pagesPath(book.id)));
  const needed = rest + records.books.reduce((sum, book) => sum + copied(book), 0);
  return {
    createdAt: manifest.createdAt,
    hasPages: manifest.hasPages,
    unreadable: backup.unreadable,
    counts: {
      books: records.books.length, annotations: records.annotations.length, collections: records.collections.length,
      sessions: records.sessions.length, corrections: records.corrections.length,
    },
    here: holdingsOf(library),
    books: records.books.map((book) => ({
      name: book.name, title: titles.get(book.id) ?? null, isHere: here.has(book.sha256), hasOriginal: hasOriginal(backup, book.sha256) || healthy.has(book.sha256),
    })),
    added, conflicts, differences, leftOut, free: await freeSpace(),
    // Files that are already here are used again, so both ways need the same.
    needed: { merge: needed, replace: needed },
  };
}

/** Takes a lock until the returned function is called. Null when somebody else has it and `ifAvailable` is set. */
function hold(name: string, ifAvailable: boolean) {
  return new Promise<(() => void) | null>((resolve, reject) => {
    navigator.locks.request(name, { ifAvailable }, (lock) => {
      if (!lock) return resolve(null);
      return new Promise<void>((release) => { resolve(release); });
    }).catch(reject);
  });
}

type StagedOriginal = { fileId: string; store: StoreKind };

/** Copies the PDFs that this device does not have. No record points at them yet, so nobody sees them. */
class Staging {
  readonly files = new Map<string, StagedOriginal>();
  readonly #releases: ((() => void) | null)[] = [];
  readonly #backup: CheckedBackup;
  readonly #store: FileStore;
  readonly #signal: AbortSignal;
  readonly #onBytes: (bytes: number) => void;

  constructor(backup: CheckedBackup, store: FileStore, signal: AbortSignal, onBytes: (bytes: number) => void) {
    this.#backup = backup;
    this.#store = store;
    this.#signal = signal;
    this.#onBytes = onBytes;
  }

  async add({ sha256, size }: BackupBook) {
    const { file, entries } = this.#backup;
    const entry = entries.get(originalPath(sha256));
    if (!entry || this.files.has(sha256)) return;
    const fileId = newId();
    // Recovery removes files without a record. This lock tells it that somebody still works on this one.
    this.#releases.push(await hold(importLock(fileId), false));
    this.files.set(sha256, { fileId, store: this.#store.kind });
    const staged = await this.#store.stage(fileId);
    try {
      for await (const chunk of readEntry(file, entry, this.#signal)) {
        await staged.write(chunk);
        this.#onBytes(chunk.byteLength);
      }
      if (await staged.flush() !== size) throw new BackupError('damaged');
      // What counts is what the device kept, not what was sent to it.
      const kept = await hashChunks(size, (begin, end) => staged.read(begin, end), () => undefined, this.#signal);
      if (kept !== sha256) throw new BackupError('failed');
    } finally {
      await staged.close();
    }
    await this.#store.commit(fileId);
  }

  /** Removes every copy that no record uses, and lets go of the rest. */
  async end(used: ReadonlySet<string>) {
    for (const { fileId, store } of this.files.values()) {
      // A copy that cannot be removed now is removed when the app starts again.
      if (!used.has(fileId)) await stores[store].remove(fileId).catch(() => undefined);
    }
    for (const release of this.#releases) release?.();
  }
}

type Published = { plan: MergePlan; used: Set<string>; unused: StagedOriginal[] };

/** Thrown inside the last transaction when another tab changed what the copies were made for. */
class NeedsCopies extends Error {
  readonly books: BackupBook[];
  constructor(books: BackupBook[]) {
    super();
    this.books = books;
  }
}

const allStores = [...recordStores, 'pages', 'search', 'drafts'];

/** Makes the restored library visible. Either everything in here is saved, or the library stays as it was. */
function publish(backup: CheckedBackup, { mode, conflicts, seen }: RestoreChoice, staging: Staging, trusted: ReadonlySet<string>, media: ReadonlyMap<string, FileBytes>) {
  return writeLibrary(allStores, async (transaction): Promise<Published> => {
    const library = await readRecords(transaction);
    const plan = mode === 'replace' ? planReplace(backup.records) : planMerge(describeLibrary(library), backup.records, conflicts);
    // Nothing else can write until this transaction ends, so what is looked at here is what goes.
    if (mode === 'replace' ? holdingsOf(library).mark !== seen.library : plan.replaced.some((name) => !seen.differences.includes(name))) throw new BackupError('changed');
    const here = new Map(library.books.map((book) => [book.sha256, book]));
    const missing = backup.records.books.filter(({ sha256 }) => (
      hasOriginal(backup, sha256) && !staging.files.has(sha256) && !trusted.has(here.get(sha256)?.fileId ?? '')
    ));
    if (missing.length > 0) throw new NeedsCopies(missing);

    const unused: StagedOriginal[] = [];
    const used = new Set<string>();
    const books = transaction.objectStore('books');
    const store = (name: string) => transaction.objectStore(name);
    /** Which stored file a book of the backup gets, and what is known about its text. */
    const place = (book: BackupBook, own: StoredBook | undefined): StoredBook => {
      const { problem, pageCount, ...rest } = book;
      const staged = staging.files.get(book.sha256);
      const isRepaired = own !== undefined && staged !== undefined;
      if (isRepaired) unused.push({ fileId: own.fileId, store: own.store });
      if (staged) used.add(staged.fileId);
      return {
        ...rest, problem: staged || !own ? problem : own.problem, pageCount: pageCount ?? own?.pageCount ?? null,
        ...(staged ?? (own ? { fileId: own.fileId, store: own.store } : { fileId: newId(), store: 'opfs' })),
        damaged: staged ? false : own?.damaged ?? false,
        text: own && !isRepaired ? own.text : noText,
      };
    };

    // Books from a backup have one, whatever their age. Those that were here without one still wait for theirs.
    const since = (await result<Preference | undefined>(store('preferences').get(backupSince)))?.value;
    const oldest = mode === 'replace' ? undefined : library.books.reduce<number | undefined>((first, { addedAt }) => Math.min(first ?? addedAt, addedAt), undefined);
    const ownSince = oldest === undefined ? Date.now() : Math.max(oldest, typeof since === 'number' ? since : 0);
    if (mode === 'replace') {
      const next = new Map(backup.records.books.map((book) => [book.sha256, book]));
      for (const old of library.books) {
        const stays = next.get(old.sha256)?.id === old.id;
        if (stays && !staging.files.has(old.sha256)) continue;
        await deleteBookData(transaction, old.id);
        if (!next.has(old.sha256)) unused.push({ fileId: old.fileId, store: old.store });
      }
      const ofDevice = (await result<Preference[]>(store('preferences').getAll())).filter(isOfDevice);
      for (const name of recordStores) store(name).clear();
      store('drafts').delete(waitingFiles());
      for (const preference of ofDevice) store('preferences').put(preference);
      for (const book of backup.records.books) {
        const own = here.get(book.sha256);
        const placed = place(book, own);
        // The pages of the old library are kept under the old id.
        books.put(own && own.id !== book.id ? { ...placed, text: noText } : placed);
      }
    } else {
      for (const book of plan.newBooks) books.put(place(book, undefined));
      for (const { sha256 } of backup.records.books) {
        const own = here.get(sha256);
        if (!own || !staging.files.has(sha256)) continue;
        const { fileId, store: kind } = place({ ...own }, own);
        // Like a repair: damage may have changed the text, so it is read again.
        books.put({ ...own, fileId, store: kind, damaged: false, problem: null, text: noText });
        store('pages').delete(IDBKeyRange.bound([own.id, 0], [own.id, Infinity]));
      }
    }

    for (const id of plan.deleteAssets) store('assets').delete(id);
    for (const { id, from, kind, bookId, createdAt } of plan.putAssets) {
      const file = media.get(from);
      if (file) store('assets').put({ id, kind, ...(bookId && { bookId }), ...file, createdAt } satisfies StoredAsset);
    }
    const files = new Map((await result<StoredBook[]>(books.getAll())).map(({ id, fileId }) => [id, fileId]));
    for (const [name, records] of Object.entries(plan.put)) for (const record of records) store(name).put(record);
    // The file has another name on every device, and it was searched for its title already.
    for (const details of plan.put.details) {
      if (details.foundIn) store('details').put({ ...details, foundIn: files.get(details.bookId) ?? null });
    }
    store('preferences').put({ id: backupSince, value: ownSince, updatedAt: Date.now() } satisfies Preference);
    // A tab that closes from here on has not cut anything off.
    store('preferences').delete(restoreMark);
    return { plan, used, unused };
  });
}

/** Reads the small files again and checks them again, because time has passed since the first check. */
async function readMedia(backup: CheckedBackup, signal: AbortSignal) {
  const media = new Map<string, FileBytes>();
  for (const { id, type, size } of backup.records.assets) {
    const entry = backup.entries.get(assetPath(id));
    if (!entry || size > limits.assetBytes) continue;
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for await (const part of readEntry(backup.file, entry, signal)) parts.push(part);
    media.set(id, await bytesOf(new Blob(parts, { type })));
  }
  return media;
}

const pagesAtOnce = 20;

/** What is known about the text of a book once the backup's pages [0, count) are saved too. */
export function textWith(own: TextState, theirs: TextState, count: number): TextState {
  if (count <= own.savedPages) return own;
  const isFresh = own.savedPages === 0;
  const isSameVersion = own.extraction === theirs.extraction && own.ocr === theirs.ocr;
  const versions = isFresh ? { extraction: theirs.extraction, ocr: theirs.ocr } : { extraction: own.extraction, ocr: own.ocr };
  const failed = theirs.failedPages.filter((pageIndex) => pageIndex >= own.savedPages && pageIndex < count);
  return {
    ...versions,
    nextPage: isFresh || (isSameVersion && own.nextPage === own.savedPages) ? Math.min(count, theirs.nextPage) : own.nextPage,
    savedPages: count,
    failedPages: [...new Set([...own.failedPages, ...failed])].sort((a, b) => a - b),
  };
}

/**
 * Adds prepared pages to a book that has fewer of them. It works like the preparation itself: each step
 * leaves a whole book, and what is missing after an interruption is prepared by the app.
 */
async function addPages(backup: CheckedBackup, book: BackupBook, bookId: string, signal: AbortSignal, onBytes: (bytes: number) => void) {
  const count = backup.pages.get(book.id) ?? 0;
  const own = await getBook(bookId);
  if (!own || own.text.savedPages >= count) return;
  let group: BackupPage[] = [];
  const save = () => writeLibrary(['books', 'pages'], async (transaction) => {
    let before = 0;
    await updateBook(transaction, bookId, ({ text }) => {
      before = text.savedPages;
      return { text: textWith(text, book.text, (group.at(-1)?.pageIndex ?? -1) + 1) };
    });
    for (const page of group) if (page.pageIndex >= before) transaction.objectStore('pages').put({ ...page, bookId } satisfies StoredPage);
  }, 'relaxed');
  const step = sizeOf(backup, pagesPath(book.id)) / Math.max(1, count);
  for await (const page of pagesOfBackup(backup, book.id, signal)) {
    group.push(page);
    onBytes(step);
    if (group.length < pagesAtOnce && page.pageIndex + 1 < count) continue;
    await save();
    group = [];
  }
}

export type RestoreOptions = { signal: AbortSignal; onProgress: (progress: RestoreProgress) => void };

async function bestStore(): Promise<FileStore> {
  return stores[await opfsReachable() && await opfsWritable() ? 'opfs' : 'indexeddb'];
}

/** Files of this device that can stand in for one of the backup, by the id of the file. */
async function trustedFiles(books: readonly StoredBook[], backup: CheckedBackup, mode: RestoreMode, signal: AbortSignal) {
  const wanted = new Set(backup.records.books.map(({ sha256 }) => sha256));
  const trusted = new Set<string>();
  for (const book of books) {
    if (!wanted.has(book.sha256) || await bookHealth(book) !== 'ok') continue;
    // The backup may be deleted after a replacement, so there the bytes have to be right, not only the size.
    const isGood = mode === 'merge' || await matchesFingerprint(book, { signal, onProgress: () => undefined }, 'checking').catch(() => false);
    if (signal.aborted) throw new BackupError('cancelled');
    if (isGood) trusted.add(book.fileId);
  }
  return trusted;
}

/**
 * Brings a checked backup into the library. PDFs are copied and verified first, invisible to the rest of
 * the app. Then one transaction publishes everything. Before it, the old library is untouched. After it,
 * only prepared pages are added, which the app could also make itself.
 */
export async function restoreBackup(backup: CheckedBackup, choice: RestoreChoice, { signal, onProgress }: RestoreOptions): Promise<RestoreResult> {
  if (!hasLocks()) throw new BackupError('unavailable');
  const { records } = backup;
  const library = await copyLibrary();
  // The transaction looks again. This saves the reader the wait for the copies.
  if (choice.mode === 'replace' && holdingsOf(library).mark !== choice.seen.library) throw new BackupError('changed');
  const trusted = await trustedFiles(library.books, backup, choice.mode, signal);
  const here = new Map(library.books.map((book) => [book.sha256, book]));
  const toCopy = records.books.filter(({ sha256 }) => !trusted.has(here.get(sha256)?.fileId ?? ''));
  const originalBytes = toCopy.reduce((sum, { sha256 }) => sum + sizeOf(backup, originalPath(sha256)), 0);
  const pageBytes = toCopy.reduce((sum, { id }) => sum + sizeOf(backup, pagesPath(id)), 0);
  const free = await freeSpace();
  if (free !== null && originalBytes + pageBytes + safetyMarginBytes > free) throw new BackupError('space');

  const progress: RestoreProgress = { step: 'copying', bytes: 0, total: originalBytes };
  const onBytes = (bytes: number) => {
    progress.bytes = Math.min(progress.total, progress.bytes + bytes);
    onProgress({ ...progress });
  };
  onBytes(0);
  const staging = new Staging(backup, await bestStore(), signal, onBytes);
  let published: Published | undefined;
  try {
    await writeLibrary(['preferences'], (transaction) => {
      transaction.objectStore('preferences').put({ id: restoreMark, value: true, updatedAt: Date.now() });
    });
    const media = await readMedia(backup, signal);
    let books = toCopy;
    while (!published) {
      for (const book of books) await staging.add(book);
      if (signal.aborted) throw new BackupError('cancelled');
      onProgress({ step: 'saving', bytes: 0, total: 0 });
      try {
        published = await publish(backup, choice, staging, trusted, media);
      } catch (error) {
        if (!(error instanceof NeedsCopies)) throw error;
        books = error.books;
      }
    }
  } catch (error) {
    throw toBackupError(error);
  } finally {
    await staging.end(published?.used ?? new Set());
    await clearRestoreMark().catch(() => undefined);
  }
  // The app would start to prepare the new books at once. It waits while somebody holds their locks.
  const toFill: { book: BackupBook; bookId: string; release: (() => void) | null }[] = [];
  for (const book of records.books) {
    const bookId = published.plan.bookIds.get(book.id);
    if (bookId && backup.pages.get(book.id)) toFill.push({ book, bookId, release: await hold(processingLock(bookId), true) });
  }
  for (const { fileId, store } of published.unused) await stores[store].remove(fileId).catch(() => undefined);
  announce({ kind: 'library' });
  announce({ kind: 'details' });
  announce({ kind: 'progress', bookId: null });
  for (const bookId of published.plan.bookIds.values()) {
    announce({ kind: 'annotations', bookId });
    announce({ kind: 'corrections', bookId });
    announce({ kind: 'correction-drafts', bookId });
  }

  // From here on the restore has succeeded. Nothing below can take that back.
  Object.assign(progress, { step: 'text', bytes: 0, total: records.books.reduce((sum, { id }) => sum + sizeOf(backup, pagesPath(id)), 0) });
  let hasTextLeft = !backup.manifest.hasPages;
  for (const { book, bookId, release } of toFill) {
    try {
      if (release) await addPages(backup, book, bookId, signal, onBytes);
      else hasTextLeft = true;
    } catch {
      hasTextLeft = true;
    }
    release?.();
  }
  announce({ kind: 'library' });
  return {
    books: choice.mode === 'replace' ? records.books.length : published.plan.newBooks.length,
    annotations: published.plan.added.annotations, hasTextLeft,
  };
}

export const clearRestoreMark = () => writeLibrary(['preferences'], (transaction) => { transaction.objectStore('preferences').delete(restoreMark); });
