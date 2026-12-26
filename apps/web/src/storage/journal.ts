import { StorageError } from './errors';
import type { StoreKind } from './file-store';
import { result } from './idb';
import { libraryDatabase, noText, pagesOf, writeLibrary } from './library-db';
import type { BookProblem, PendingImport, StoredBook, VerifiedImport } from './library-db';

export async function readJournal() {
  const transaction = (await libraryDatabase()).transaction(['books', 'imports'], 'readonly');
  const [books, imports] = await Promise.all([
    result<StoredBook[]>(transaction.objectStore('books').getAll()),
    result<PendingImport[]>(transaction.objectStore('imports').getAll()),
  ]);
  return { books: books.sort((a, b) => b.addedAt - a.addedAt), imports };
}

export async function getBook(id: string): Promise<StoredBook | undefined> {
  return result((await libraryDatabase()).transaction('books').objectStore('books').get(id));
}

export async function findBookByHash(sha256: string): Promise<StoredBook | undefined> {
  return result((await libraryDatabase()).transaction('books').objectStore('books').index('sha256').get(sha256));
}

export async function getImport(id: string): Promise<PendingImport | undefined> {
  return result((await libraryDatabase()).transaction('imports').objectStore('imports').get(id));
}

export function putImport(entry: PendingImport) {
  return writeLibrary(['imports'], (transaction) => { transaction.objectStore('imports').put(entry); });
}

export function deleteImport(id: string) {
  return writeLibrary(['imports'], (transaction) => { transaction.objectStore('imports').delete(id); });
}

export type Publication = {
  outcome: 'added' | 'duplicate' | 'repaired';
  book: StoredBook;
  /** A file that no record references any more. */
  unusedFileId: string | null;
  unusedStore: StoreKind;
};

/**
 * Ends an import. The lookup and the write share one transaction, so two tabs
 * finishing the same PDF get one book even without Web Locks. The staged file has to be
 * committed first, because a delete in another tab can turn a duplicate into the only copy.
 */
export function publishImport(entry: VerifiedImport, brokenFileId: string | null): Promise<Publication> {
  return writeLibrary(['books', 'imports', 'pages'], async (transaction): Promise<Publication> => {
    const books = transaction.objectStore('books');
    const existing: StoredBook | undefined = await result(books.index('sha256').get(entry.sha256));
    transaction.objectStore('imports').delete(entry.id);
    if (existing && existing.fileId !== brokenFileId) {
      return { outcome: 'duplicate', book: existing, unusedFileId: entry.id, unusedStore: entry.store };
    }
    const file = { fileId: entry.id, store: entry.store, size: entry.size, damaged: false, problem: null, pageCount: null, text: noText };
    if (existing) {
      // Damage can change text, so it is read again. The place and the highlights point at the original pages and stay.
      const book: StoredBook = { ...existing, ...file };
      books.put(book);
      transaction.objectStore('pages').delete(pagesOf(existing.id));
      return { outcome: 'repaired', book, unusedFileId: existing.fileId, unusedStore: existing.store };
    }
    const book: StoredBook = { id: crypto.randomUUID(), name: entry.name, sha256: entry.sha256, addedAt: Date.now(), ...file };
    books.put(book);
    return { outcome: 'added', book, unusedFileId: null, unusedStore: entry.store };
  });
}

/** Changes a book inside the caller's transaction. A write for a deleted book fails as a whole. */
export async function updateBook(transaction: IDBTransaction, id: string, change: (book: StoredBook) => Partial<StoredBook>) {
  const books = transaction.objectStore('books');
  const book: StoredBook | undefined = await result(books.get(id));
  if (!book) throw new StorageError('deleted');
  const changed: StoredBook = { ...book, ...change(book) };
  books.put(changed);
  return changed;
}

/** Saves what was found out about one stored file. A repair may have replaced it in the meantime. */
function setFinding(id: string, fileId: string, finding: Pick<Partial<StoredBook>, 'problem' | 'damaged'>) {
  return writeLibrary(['books'], (transaction) => updateBook(transaction, id, (book) => (
    book.fileId === fileId ? finding : {}
  )));
}

export const setProblem = (id: string, fileId: string, problem: BookProblem) => setFinding(id, fileId, { problem });
export const setDamaged = (id: string, fileId: string, damaged: boolean) => setFinding(id, fileId, { damaged });

/**
 * Removes everything that is known about a book in one transaction. Returns the deleted
 * record, whose file may be newer than the one the caller knew about.
 */
export function deleteBookRecord(id: string): Promise<StoredBook | undefined> {
  return writeLibrary(['books', 'pages', 'annotations', 'positions'], async (transaction) => {
    const books = transaction.objectStore('books');
    const deleted = await result<StoredBook | undefined>(books.get(id));
    books.delete(id);
    transaction.objectStore('pages').delete(pagesOf(id));
    transaction.objectStore('positions').delete(id);
    const annotations = transaction.objectStore('annotations');
    for (const key of await result(annotations.index('bookId').getAllKeys(id))) annotations.delete(key);
    return deleted;
  });
}
