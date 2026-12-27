// Test-only page: the search before and apart from the reader. See serve.ts and tests/search.spec.ts.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../style.css';
import { findChapters } from '../../document/chapters';
import type { Locator, ReflowDocument } from '../../document/model';
import { reconstruct } from '../../document/reconstruct';
import { resolveLocator } from '../../reflow/locator';
import { deleteBookData, writeLibrary } from '../../storage/library-db';
import { deleteIndexes, readCorrections, readIndexState, readIndexStates, saveIndex, sourceKey } from '../../storage/search-records';
import LibrarySearch from '../library-search';
import { toStoredParts } from '../passages';
import { parseQuery } from '../query';
import SearchPanel from '../search-panel';
import { searchLibrary } from '../client';
import { updateAllSearchIndexes, updateSearchIndex } from '../update-index';
import { madeUpBook, madeUpDocument, madeUpPages, storeBook } from './made-up-books';

const places: { bookId: string | null; locator: Locator }[] = [];

/** Stores books with a finished index, which is much quicker than the way through their pages. */
async function addIndexed(count: number, pageCount: number) {
  for (let index = 0; index < count; index += 1) {
    const book = madeUpBook(`indexed-${index}`, `Novel ${index + 1}.pdf`, pageCount);
    await storeBook(book);
    const document = madeUpDocument(index + 1, pageCount);
    await saveIndex(book.id, sourceKey(book, await readCorrections(book.id)), toStoredParts(document, findChapters(document)));
  }
}

async function measure(input: string) {
  const start = performance.now();
  const found = await searchLibrary(parseQuery(input), 10, 3);
  return { ms: performance.now() - start, total: found?.total ?? -1, books: found?.books.length ?? -1 };
}

const api = {
  places, addIndexed, measure, updateSearchIndex, updateAllSearchIndexes, deleteIndexes, readIndexState, readIndexStates,
  addBook: (id: string, name: string, pageCount: number, sentence?: string, failedPages: number[] = []) => (
    storeBook(madeUpBook(id, name, pageCount, true, failedPages), madeUpPages(id.length + pageCount, pageCount, sentence))
  ),
  addUnprepared: (id: string, name: string) => storeBook(madeUpBook(id, name, 10, false)),
  removeBook: (id: string) => writeLibrary(['books', 'positions', 'details', 'coverage', 'pages', 'search', 'annotations', 'sessions', 'corrections', 'assets', 'preferences'], async (transaction) => {
    transaction.objectStore('books').delete(id);
    await deleteBookData(transaction, id);
  }),
  resolve: (document: ReflowDocument, locator: Locator) => resolveLocator(document, locator),
  open: (() => undefined) as (document: ReflowDocument | null, bookId?: string | null) => void,
  documentOf: (pageCount: number, sentence?: string) => reconstruct(madeUpPages(7, pageCount, sentence)),
};
declare global { interface Window { searchDemo: typeof api } }

function Demo() {
  const [opened, setOpened] = useState<{ document: ReflowDocument | null; bookId: string | null } | null>(null);
  api.open = (document, bookId = null) => setOpened({ document, bookId });
  window.searchDemo = api;
  if (!opened) {
    return <main><h2>Search</h2><LibrarySearch onGoTo={(bookId, locator) => places.push({ bookId, locator })} /></main>;
  }
  return (
    <main>
      <aside aria-label="Search" style={{ inlineSize: 'min(24rem, 100%)', blockSize: '80vh', overflowY: 'auto', background: 'var(--surface-raised)', padding: '1rem', boxSizing: 'border-box' }}>
        <SearchPanel document={opened.document} bookId={opened.bookId} onGoTo={(locator) => places.push({ bookId: opened.bookId, locator })} />
      </aside>
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
