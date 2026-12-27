import { authorOf, titleOf } from './details';
import { result } from './idb';
import { libraryDatabase } from './library-db';
import type { StoredBook } from './library-db';
import type { BookDetails, ReadingStatus } from './library-records';

/** What notes and statistics need to know about a book. */
export type BookLabel = {
  id: string; title: string; author: string | null; sha256: string; pageCount: number | null;
  /** Chosen by the reader. */
  status: ReadingStatus | null;
};

export async function getBookLabels(): Promise<Map<string, BookLabel>> {
  const transaction = (await libraryDatabase()).transaction(['books', 'details']);
  const [books, details] = await Promise.all([
    result<StoredBook[]>(transaction.objectStore('books').getAll()),
    result<BookDetails[]>(transaction.objectStore('details').getAll()),
  ]);
  const byBook = new Map(details.map((entry) => [entry.bookId, entry]));
  return new Map(books.map((book) => {
    const saved = byBook.get(book.id);
    const { id, sha256, pageCount } = book;
    return [id, { id, title: titleOf(book, saved), author: authorOf(saved), sha256, pageCount, status: saved?.status ?? null }];
  }));
}
