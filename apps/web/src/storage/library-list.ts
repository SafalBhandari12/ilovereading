import { result } from './idb';
import { libraryDatabase } from './library-db';
import type { StoredBook } from './library-db';
import type { BookDetails, Collection, ReadingCoverage, Tag } from './library-records';
import type { ReadingPosition } from './reading';

export type LibraryRecords = {
  books: StoredBook[];
  details: Map<string, BookDetails>;
  coverage: Map<string, ReadingCoverage>;
  positions: Map<string, ReadingPosition>;
  collections: Collection[];
  tags: Tag[];
};

const byBook = <T extends { bookId: string }>(records: T[]) => new Map(records.map((record) => [record.bookId, record]));

/** Everything the library shows about its books, from one moment. The files themselves are not looked at. */
export async function readLibrary(): Promise<LibraryRecords> {
  const names = ['books', 'details', 'coverage', 'positions', 'collections', 'tags'] as const;
  const transaction = (await libraryDatabase()).transaction(names);
  const all = <T>(name: typeof names[number]) => result<T[]>(transaction.objectStore(name).getAll());
  const [books, details, coverage, positions, collections, tags] = await Promise.all([
    all<StoredBook>('books'), all<BookDetails>('details'), all<ReadingCoverage>('coverage'),
    all<ReadingPosition>('positions'), all<Collection>('collections'), all<Tag>('tags'),
  ]);
  return { books, details: byBook(details), coverage: byBook(coverage), positions: byBook(positions), collections, tags };
}
