import { bytesOf, getAsset } from './assets';
import { isUpToDate } from './book-pages';
import { result } from './idb';
import { getBook } from './journal';
import { writeLibrary } from './library-db';
import type { StoredBook } from './library-db';
import type { Asset, StoredAsset } from './library-records';

/**
 * The finished text of a book as it was built from its pages, so that a long book opens at once. It is
 * only a copy: it can be deleted at any time and is built again from the pages.
 */
type BuiltText<Kind = Asset> = Kind & { kind: 'text'; bookId: string; key: string };

const idOf = (bookId: string) => `text:${bookId}`;

/** Changes with the code that builds the text, with the file, and with every page that is read again. */
const keyOf = ({ fileId, pageCount, text }: StoredBook, builder: string) => JSON.stringify([builder, fileId, pageCount, text]);

/** `builder` names the code that made it. Null when there is no copy or it is out of date. */
export async function readBuiltText(bookId: string, builder: string): Promise<{ key: string; content: string | null } | null> {
  const book = await getBook(bookId);
  // While pages are read the text changes all the time.
  if (!book || !isUpToDate(book)) return null;
  const key = keyOf(book, builder);
  const saved = await getAsset(idOf(bookId)) as BuiltText | undefined;
  return { key, content: saved?.key === key ? await saved.blob.text() : null };
}

/** Saves the copy, unless the book was deleted or its pages have changed since they were read. */
export async function saveBuiltText(bookId: string, builder: string, key: string, content: string) {
  const file = await bytesOf(new Blob([content], { type: 'application/json' }));
  await writeLibrary(['books', 'assets'], async (transaction) => {
    const book = await result<StoredBook | undefined>(transaction.objectStore('books').get(bookId));
    if (!book || keyOf(book, builder) !== key) return;
    transaction.objectStore('assets').put({ id: idOf(bookId), kind: 'text', bookId, key, ...file, createdAt: Date.now() } satisfies BuiltText<StoredAsset>);
  }, 'relaxed');
}
