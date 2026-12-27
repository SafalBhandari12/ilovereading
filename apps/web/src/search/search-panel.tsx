import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { findChapters } from '../document/chapters';
import type { Chapter } from '../document/chapters';
import type { Locator, ReflowDocument } from '../document/model';
import { sourcePageAt } from '../reflow/locator';
import { searchDocument, searchStoredBook } from './client';
import type { Excerpt } from './excerpt';
import { HitButton } from './hit';
import type { HitView } from './hit';
import { chaptersOf, placeOf, unreadPages } from './passages';
import { parseQuery, queryKey } from './query';
import type { Query } from './query';
import { SearchField } from './search-field';
import { texts } from './texts';
import { useAnswer } from './use-answer';
import { updateSearchIndex, useIndexRevision } from './update-index';
import './search.css';

type Result = HitView & Excerpt & { chapter: string | null; locate: () => Locator | null };
type Found = { total: number; results: Result[] } | 'missing';

/** Enough for anybody who goes through results one by one. */
const maxResults = 500;
const shownAtOnce = 50;

/** What was typed for the book that is open, so that closing the panel does not lose it. Never stored. */
let remembered: { book: string | ReflowDocument | null; input: string } = { book: null, input: '' };

async function findInDocument(document: ReflowDocument, chapters: readonly Chapter[], query: Query): Promise<Found | null> {
  const found = await searchDocument(document, query, maxResults);
  if (!found) return null;
  const { titles, ofBlock } = chaptersOf(document, chapters);
  return {
    total: found.total,
    results: found.hits.map(({ passage, ...excerpt }): Result => {
      const block = document.blocks[passage]!;
      const chapter = titles[ofBlock[passage]!] ?? null;
      return {
        ...excerpt, chapter, pageIndex: sourcePageAt(block, excerpt.start), isPicture: block.type === 'region',
        // Worked out when it is needed, because it takes a look at the whole book.
        locate: () => placeOf(document, block, excerpt.start, excerpt.end, chapter)?.locator ?? null,
      };
    }),
  };
}

async function findInStored(bookId: string, query: Query): Promise<Found | null> {
  const found = await searchStoredBook(bookId, query, maxResults);
  if (!found || found === 'missing') return found;
  return { total: found.total, results: found.hits.map(({ locator, ...hit }) => ({ ...hit, locate: () => locator })) };
}

export type SearchPanelProps = {
  /** Null for a book that is not stored. */
  bookId: string | null;
  /** Null while the text is not there, for example on the original pages. A stored index then answers, if there is one. */
  document: ReflowDocument | null;
  onGoTo: (locator: Locator) => void;
  /** With the table of contents of the file, if the reader has it. Otherwise headings name the chapters. */
  chapters?: readonly Chapter[];
  /** The document is only the first part of the book. */
  isPartial?: boolean;
};

/** Search inside the open book, for the side panel of the reader. */
export default function SearchPanel({ bookId, document, onGoTo, chapters, isPartial = false }: SearchPanelProps) {
  const book = bookId ?? document;
  const [input, setInput] = useState(() => (remembered.book === book ? remembered.input : ''));
  const [walk, setWalk] = useState<{ answer: Found | null; current: number; shown: number }>({ answer: null, current: -1, shown: shownAtOnce });
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const statusId = useId();
  const found = useMemo(() => (document ? chapters ?? findChapters(document) : []), [document, chapters]);
  const unread = useMemo(() => (document ? unreadPages(document) : []), [document]);

  const query = useMemo(() => parseQuery(input), [input]);
  const key = query.length > 0 ? `${document?.revisionId ?? 'stored'} ${document?.blocks.length ?? ''} ${queryKey(query)}` : '';
  const indexRevision = useIndexRevision(bookId);
  // A correction, here or in another tab, makes a new document. Without one the stored index can become ready or change.
  const { answer, isCurrent, isBusy, hasFailed, retry } = useAnswer<Found>(key, document ?? indexRevision, () => {
    if (document) return findInDocument(document, found, query);
    return bookId ? findInStored(bookId, query) : Promise.resolve('missing' as const);
  });

  useEffect(() => { remembered = { book, input }; }, [book, input]);
  useEffect(() => { if (bookId && document) void updateSearchIndex(bookId); }, [bookId, document]);
  useEffect(() => {
    // Moving through the tabs of the panel with the arrow keys must not end here.
    if (!window.document.activeElement?.matches('[role="tab"]')) field.current?.focus({ preventScroll: true });
  }, []);

  // Kept together with its answer. Resetting it after a new answer could undo a key that came first.
  const { current, shown } = walk.answer === answer ? walk : { current: -1, shown: shownAtOnce };
  const { total, results } = answer && answer !== 'missing' ? answer : { total: 0, results: [] };

  function go(index: number) {
    const locator = results[index]?.locate();
    if (!locator) return;
    setWalk({ answer, current: index, shown: Math.max(shown, index + 1) });
    onGoTo(locator);
  }

  function step(by: 1 | -1) {
    if (results.length === 0) return;
    const from = current === -1 && by === -1 ? 0 : current;
    go((from + by + results.length) % results.length);
  }

  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  function onFieldKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      // An answer to the words before these would lead to the wrong place.
      if (isCurrent) step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      list.current?.querySelector('button')?.focus();
    }
  }

  function onListKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const next = buttons.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    if (next < 0) field.current?.focus();
    else buttons[next]?.focus();
  }

  const groups: { chapter: string | null; results: { result: Result; index: number }[] }[] = [];
  results.slice(0, shown).forEach((result, index) => {
    const last = groups.at(-1);
    if (last && last.chapter === result.chapter) last.results.push({ result, index });
    else groups.push({ chapter: result.chapter, results: [{ result, index }] });
  });
  const hasChapters = results.some(({ chapter }) => chapter !== null);

  let status = '';
  if (isBusy) status = answer ? '' : texts.searching;
  else if (isCurrent && answer !== 'missing') status = total === 0 ? texts.noResults : texts.results(total);

  return (
    <div className="search-panel">
      <div className="search-top">
        <SearchField label={texts.bookLabel} value={input} onChange={setInput} onKeyDown={onFieldKey} inputRef={field} describedBy={statusId} />
        {(status || total > 0) && (
          <div className="search-bar">
            <p aria-hidden="true">{current >= 0 ? texts.position(current + 1, total) : status || texts.results(total)}</p>
            {total > 0 && (
              <div className="search-steps">
                <StepButton label={texts.previous} path="m6 15 6-6 6 6" onClick={() => step(-1)} />
                <StepButton label={texts.next} path="m6 9 6 6 6-6" onClick={() => step(1)} />
              </div>
            )}
          </div>
        )}
        <p id={statusId} role="status" className="visually-hidden">
          {current >= 0 ? `${texts.position(current + 1, total)}` : status}
        </p>
      </div>

      {hasFailed && <p role="alert" className="search-note">{texts.failed} <button type="button" onClick={retry}>{texts.retry}</button></p>}
      {(answer === 'missing' || (!document && !bookId)) && <p className="search-note">{texts.notReady}</p>}
      {document && isPartial && <p className="search-note">{texts.partial}</p>}
      {unread.length > 0 && <p className="search-note">{texts.unreadPages(unread)}</p>}
      {!input.trim() && <Hint />}
      {input.trim() && query.length === 0 && <p className="search-hint">{texts.noWords}</p>}
      {isCurrent && answer !== 'missing' && total === 0 && <p className="search-hint">{texts.noResultsHint}</p>}

      {results.length > 0 && (
        <div ref={list} className="search-results" role="group" aria-label={texts.resultList} aria-busy={isBusy || undefined} onKeyDown={onListKey}>
          {groups.map(({ chapter, results: inChapter }) => (
            <div key={inChapter[0]!.index} className="search-group">
              {hasChapters && <h4 dir="auto">{chapter ?? texts.noChapter}</h4>}
              <ul>
                {inChapter.map(({ result, index }) => (
                  <li key={index}><HitButton hit={result} isCurrent={index === current} onGo={() => go(index)} /></li>
                ))}
              </ul>
            </div>
          ))}
          {shown < results.length && (
            <button type="button" className="search-more" onClick={() => setWalk({ answer, current, shown: shown + shownAtOnce })}>{texts.more}</button>
          )}
          {total > results.length && shown >= results.length && <p className="search-hint">{texts.first(results.length)}</p>}
        </div>
      )}
    </div>
  );
}

function StepButton({ label, path, onClick }: { label: string; path: string; onClick: () => void }) {
  return (
    <button type="button" className="search-step" aria-label={label} title={label} onClick={onClick}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
    </button>
  );
}

function Hint() {
  return (
    <div className="search-hint">
      <p>{texts.hint}</p>
      <p>{texts.privacy}</p>
    </div>
  );
}
