import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { Locator } from '../document/model';
import { goToPlace } from '../go-to';
import { bookHash } from '../route';
import { Icon } from '../shell/icons';
import { onAnyChange } from '../storage/changes';
import { getAllDetails, titleOf } from '../storage/details';
import type { BookDetails } from '../storage/library-records';
import { calmly, refreshMs } from './calmly';
import { searchLibrary, searchStoredBook } from './client';
import { HitButton } from './hit';
import { parseQuery, queryKey } from './query';
import type { Query } from './query';
import { SearchField } from './search-field';
import type { BookHits, LibraryHits, StoredHit } from './search-worker';
import { texts } from './texts';
import { useAnswer } from './use-answer';
import { getIndexing, subscribeIndexing, updateAllSearchIndexes } from './update-index';
import './search.css';

const booksAtOnce = 10;
const hitsPerBook = 3;
const hitsInBook = 200;

/** Never stored, only kept while the app is open, so that coming back from a book shows the same results. */
let remembered = '';

function useTitles() {
  const [details, setDetails] = useState<ReadonlyMap<string, BookDetails>>(new Map());
  useEffect(() => {
    let isActive = true;
    const read = () => {
      getAllDetails().then(
        (all) => { if (isActive) setDetails(new Map(all.map((each) => [each.bookId, each]))); },
        // The file names are still there to tell the books apart.
        () => undefined,
      );
    };
    read();
    const stop = onAnyChange(({ kind }) => { if (kind === 'library' || kind === 'details') read(); });
    return () => {
      isActive = false;
      stop();
    };
  }, []);
  return (bookId: string, name: string) => titleOf({ name }, details.get(bookId));
}

/** Changes when the shelf does, in this tab or another one. While many books are added only now and then. */
function useLibraryRevision() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const raise = calmly(refreshMs, () => setRevision((count) => count + 1));
    return onAnyChange(({ kind }) => { if (kind === 'library') raise(); });
  }, []);
  return revision;
}

/**
 * Keeps what the reader looks at in its place when the same words are searched again: books that are shown stay
 * in their order, new ones come after them, and an unchanged book stays the same object, so that its opened list stays open.
 */
function useSteadySearch(question: string, query: Query, shownBooks: number) {
  const last = useRef<{ question: string; books: readonly BookHits[] }>({ question: '', books: [] });
  return async () => {
    const before = last.current.question === question ? last.current.books : [];
    const found = await searchLibrary(query, shownBooks, hitsPerBook, before.slice(0, shownBooks).map(({ bookId }) => bookId));
    if (!found) return null;
    const known = new Map(before.map((book) => [book.bookId, book]));
    const books = found.books.map((book) => {
      const same = known.get(book.bookId);
      return same && JSON.stringify(same) === JSON.stringify(book) ? same : book;
    });
    last.current = { question, books };
    return { ...found, books };
  };
}

export type LibrarySearchProps = {
  /** What to look for, when the page around has the field. Without it there is one here. */
  query?: string;
  onGoTo?: (bookId: string, locator: Locator) => void;
};

const goToMatch = (bookId: string, locator: Locator) => goToPlace(bookId, locator, true);

/** Search inside all stored books. */
export default function LibrarySearch({ query: given, onGoTo = goToMatch }: LibrarySearchProps) {
  const [typed, setTyped] = useState(remembered);
  const [shownBooks, setShownBooks] = useState(booksAtOnce);
  const input = given ?? typed;
  const query = useMemo(() => parseQuery(input), [input]);
  const indexing = useSyncExternalStore(subscribeIndexing, getIndexing);
  const libraryRevision = useLibraryRevision();
  const title = useTitles();

  useEffect(() => { if (given === undefined) remembered = typed; }, [given, typed]);
  // Books that were prepared before there was a search, or in another tab, get their index now.
  useEffect(() => { updateAllSearchIndexes().catch(() => undefined); }, [libraryRevision]);
  useEffect(() => setShownBooks(booksAtOnce), [input]);

  const question = query.length > 0 ? queryKey(query) : '';
  const search = useSteadySearch(question, query, shownBooks);
  const { answer, isCurrent, isBusy, hasFailed, retry } = useAnswer<LibraryHits>(
    question && `${question} ${shownBooks}`, `${indexing.revision} ${libraryRevision}`, search,
  );

  let status = '';
  if (isBusy && !answer) status = texts.searching;
  else if (isCurrent && answer) status = answer.total === 0 ? texts.noResults : texts.resultsInBooks(answer.total, answer.books.length);
  const isEmpty = answer !== null && answer.searched + answer.notSearched.length === 0;

  return (
    <div className="search-library">
      {given === undefined && <SearchField label={texts.libraryLabel} value={typed} onChange={setTyped} />}
      <p role="status" className="search-count">{isEmpty ? texts.noBooks : status}</p>
      {hasFailed && <p role="alert" className="search-note">{texts.failed} <button type="button" onClick={retry}>{texts.retry}</button></p>}
      {input.trim() && query.length === 0 && <p className="search-hint">{texts.noWords}</p>}
      {!input.trim() && given === undefined && <div className="search-hint"><p>{texts.hint}</p><p>{texts.privacy}</p></div>}
      {answer && <Coverage question={question} answer={answer} title={title} failed={indexing.failed} pending={indexing.pending} />}
      {isCurrent && answer?.total === 0 && !isEmpty && <p className="search-hint">{texts.noResultsHint}</p>}
      {answer?.books.slice(0, shownBooks).map((book) => (
        <BookResults
          key={book.bookId} book={book} title={title(book.bookId, answer.names.get(book.bookId) ?? '')} query={query}
          onGoTo={(locator) => onGoTo(book.bookId, locator)}
        />
      ))}
      {answer && answer.books.length > shownBooks && (
        <button type="button" className="search-more" onClick={() => setShownBooks(shownBooks + booksAtOnce)}>
          {texts.moreBooks(answer.books.length - shownBooks)}
        </button>
      )}
    </div>
  );
}

function BookResults({ book, title, query, onGoTo }: { book: BookHits; title: string; query: Query; onGoTo: (locator: Locator) => void }) {
  const [all, setAll] = useState<{ book: BookHits; hits: StoredHit[]; total: number } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const headingId = useId();
  // Results for other words belong to another answer.
  const isExpanded = all?.book === book;
  const { hits, total } = isExpanded ? all : book;

  async function expand() {
    setHasFailed(false);
    try {
      const found = await searchStoredBook(book.bookId, query, hitsInBook);
      if (found && found !== 'missing') setAll({ book, hits: found.hits, total: found.total });
      else if (found === 'missing') setHasFailed(true);
    } catch {
      setHasFailed(true);
    }
  }

  return (
    <section className="search-book" aria-labelledby={headingId}>
      <header>
        <h3 id={headingId} dir="auto">{title}</h3>
        <span>{texts.results(total)}</span>
      </header>
      <ul>
        {hits.map((hit, index) => (
          <li key={index}><HitButton hit={hit} chapter={hit.chapter} onGo={() => onGoTo(hit.locator)} /></li>
        ))}
      </ul>
      {hasFailed && <p role="alert" className="search-note">{texts.failed}</p>}
      {book.total > book.hits.length && (
        <button type="button" className="search-more" aria-expanded={isExpanded} onClick={() => { if (isExpanded) setAll(null); else void expand(); }}>
          {isExpanded ? texts.fewerInBook : texts.allInBook(total)}<span className="visually-hidden">{texts.inTitle(title)}</span>
        </button>
      )}
      {isExpanded && total > hits.length && <p className="search-hint">{texts.first(hits.length)}</p>}
    </section>
  );
}

/** Says which books and pages the results leave out. */
function Coverage({ question, answer: { notSearched, incomplete }, title, failed, pending }: {
  question: string;
  answer: LibraryHits;
  title: (bookId: string, name: string) => string;
  failed: ReadonlyMap<string, unknown>;
  pending: ReadonlySet<string>;
}) {
  const link = ({ bookId, name }: { bookId: string; name: string }, more?: string) => (
    <li key={bookId}><a href={bookHash(bookId)} dir="auto">{title(bookId, name)}</a>{more && <span> · {more}</span>}</li>
  );
  const unprepared = notSearched.filter(({ reason }) => reason === 'unprepared');
  const broken = notSearched.filter(({ bookId, reason }) => reason === 'unindexed' && failed.has(bookId) && !pending.has(bookId));
  const building = notSearched.length - unprepared.length - broken.length;
  // When a line goes, the results below stay where they are, because somebody may be reaching for one.
  const box = useRef<HTMLDivElement>(null);
  const room = useRef({ question, height: 0 });
  if (room.current.question !== question) room.current = { question, height: 0 };
  useLayoutEffect(() => {
    if (box.current && !box.current.querySelector('details[open]')) room.current.height = box.current.offsetHeight;
  });
  if (notSearched.length + incomplete.length === 0 && room.current.height === 0) return null;
  return (
    <div ref={box} className="search-coverage" style={{ minBlockSize: room.current.height }}>
      {building > 0 && <p role="status">{texts.indexing(building)}</p>}
      {unprepared.length > 0 && <Missing title={texts.notSearchable(unprepared.length)} hint={texts.notSearchableHint}>{unprepared.map((book) => link(book))}</Missing>}
      {broken.length > 0 && (
        <Missing
          title={texts.notIndexed(broken.length)} hint={texts.notIndexedHint}
          action={<button type="button" onClick={() => void updateAllSearchIndexes({ retry: true }).catch(() => undefined)}>{texts.retry}</button>}
        >
          {broken.map((book) => link(book))}
        </Missing>
      )}
      {incomplete.length > 0 && (
        <Missing title={texts.incomplete(incomplete.length)} hint={texts.incompleteHint}>
          {incomplete.map((book) => link(book, texts.incompletePages(book.pages)))}
        </Missing>
      )}
    </div>
  );
}

function Missing({ title, hint, action, children }: { title: string; hint: string; action?: ReactNode; children: ReactNode }) {
  return (
    <details>
      <summary><Icon name="warning" />{title}</summary>
      <p>{hint}</p>
      <ul>{children}</ul>
      {action}
    </details>
  );
}
