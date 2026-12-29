// Test-only page: notes, statistics, corrections and the reading time with a mock book. See serve.ts and docs/agents/notes.md.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../style.css';
import { CorrectionForm } from '../../corrections/correction-form';
import { CorrectionReview } from '../../corrections/correction-review';
import { useCorrections } from '../../corrections/use-corrections';
import { isTextBlock } from '../../document/model';
import type { Locator, TextBlock } from '../../document/model';
import { onPlaceWanted, takePlace } from '../../go-to';
import StatsView from '../../progress/stats-view';
import { useReadingSession } from '../../progress/use-reading-session';
import { createLocator, pageLocator, resolveLocator } from '../../reflow/locator';
import { bookOf, viewOf } from '../../route';
import { onAnyChange } from '../../storage/changes';
import { writeLibrary } from '../../storage/library-db';
import { addAnnotation, changeAnnotation, deleteAnnotation, getAnnotations, restoreAnnotation } from '../../storage/reading';
import type { Annotation } from '../../storage/reading';
import { NoteForm } from '../note-form';
import NotesPanel from '../notes-panel';
import NotesView from '../notes-view';
import { chapters, pageCount, sampleBook } from './sample-book';

const query = new URLSearchParams(location.search);
const extracted = sampleBook(query.has('improved'));

const api = {
  /** Puts records into any stores, as the app would have saved them. */
  seed: (records: Record<string, unknown[]>) => writeLibrary(Object.keys(records), (transaction) => {
    for (const [name, values] of Object.entries(records)) for (const value of values) transaction.objectStore(name).put(value);
  }),
  locate: (blockIndex: number, words: string) => {
    const block = extracted.blocks[blockIndex] as TextBlock;
    const start = block.text.indexOf(words);
    return createLocator(extracted, [{ blockId: block.id, start, end: start + words.length }]);
  },
};
declare global { interface Window { notesDemo: typeof api } }
window.notesDemo = api;

function useAnnotations(bookId: string) {
  const [annotations, setAnnotations] = useState<readonly Annotation[]>([]);
  useEffect(() => {
    const load = () => { getAnnotations(bookId).then(setAnnotations, () => undefined); };
    load();
    return onAnyChange(({ kind }) => { if (kind === 'annotations') load(); });
  }, [bookId]);
  return annotations;
}

function MockReader({ bookId, isShown }: { bookId: string; isShown: boolean }) {
  const [page, setPage] = useState(0);
  const [noting, setNoting] = useState<Locator | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const annotations = useAnnotations(bookId);
  const corrections = useCorrections(bookId, extracted);
  const text = corrections.document ?? extracted;
  const { problem } = useReadingSession({ bookId, isShown, pages: [page], pageCount, chapters });
  const items = useMemo(() => annotations.map((annotation) => ({ annotation, state: resolveLocator(text, annotation.locator).status })), [annotations, text]);

  useEffect(() => {
    const take = () => {
      const place = takePlace(bookId);
      if (place) setPage(place.locator.source[0]?.pageIndex ?? 0);
    };
    take();
    return onPlaceWanted(take);
  }, [bookId]);

  const block = text.blocks.find(({ id }) => id === correcting);
  const shown = text.blocks[page];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', gap: '2rem' }}>
      <section aria-label="Book" style={{ margin: 0 }}>
        <h2>A walk along the river</h2>
        <div className="controls">
          <button type="button" onClick={() => setPage(Math.max(0, page - 1))}>Previous page</button>
          <button type="button" onClick={() => setPage(Math.min(pageCount - 1, page + 1))}>Next page</button>
          <button type="button" onClick={() => setPage(pageCount - 1)}>Last page</button>
        </div>
        <p role="status">Page {page + 1} of {pageCount}</p>
        <p className="demo-text">{shown && isTextBlock(shown) ? shown.text : 'An empty page.'}</p>
        {shown && (
          <div className="controls">
            <button type="button" onClick={() => setNoting(createLocator(text, [{ blockId: shown.id, start: 0, end: 24 }]))}>Note on the first words</button>
            <button type="button" onClick={() => setCorrecting(shown.id)}>Correct this passage</button>
          </div>
        )}
        {problem && <p role="alert">{problem}</p>}
        {noting && (
          <NoteForm
            key={noting.quote.exact} quote={noting.quote.exact} color="yellow" draft={{ place: bookId, annotationId: null }} onCancel={() => setNoting(null)}
            onSave={async (value) => {
              await addAnnotation(bookId, { kind: 'highlight', locator: noting, ...value });
              setNoting(null);
            }}
          />
        )}
        {block && isTextBlock(block) && (
          <CorrectionForm
            key={block.id} block={block} correction={corrections.placed?.get(block.id)?.[0] ?? null} onCancel={() => setCorrecting(null)}
            onSave={async (wording) => { await corrections.save(block.id, wording); setCorrecting(null); }}
            onUndo={async () => { const correction = corrections.placed?.get(block.id)?.[0]; if (correction) await corrections.undo(correction.id); }}
            onRestore={async () => { const correction = corrections.placed?.get(block.id)?.[0]; if (correction) await corrections.restore(correction); }}
          />
        )}
        <CorrectionReview document={extracted} unplaced={corrections.unplaced} onUse={corrections.useHere} onDelete={corrections.restore} onGoTo={({ source }) => setPage(source[0]?.pageIndex ?? 0)} />
      </section>
      <section aria-label="Notes" style={{ margin: 0, maxInlineSize: '24rem' }}>
        <NotesPanel
          items={items} onGoTo={({ locator }) => setPage(locator.source[0]?.pageIndex ?? 0)}
          onChange={async (id, change) => { await changeAnnotation(id, change); }} onRemove={deleteAnnotation} onRestore={restoreAnnotation}
          onAddBookmark={async () => { await addAnnotation(bookId, { kind: 'bookmark', locator: pageLocator(page) }); }}
          chapterOf={({ locator }) => ((locator.source[0]?.pageIndex ?? 0) >= 3 ? 'The mill' : 'A walk along the river')}
        />
      </section>
    </div>
  );
}

function Demo() {
  const [hash, setHash] = useState(location.hash);
  const [bookId, setBookId] = useState(bookOf(location.hash));
  useEffect(() => {
    const onChange = () => {
      setHash(location.hash);
      setBookId((before) => bookOf(location.hash) ?? before);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const view = viewOf(hash);
  return (
    <>
      <header className="lab-header"><nav aria-label="Views"><a href="#notes">Notes</a><a href="#stats">Statistics</a>{bookId && <a href={`#reader/${bookId}`}>Book</a>}</nav></header>
      <main>
        {/* An open book stays mounted behind the other views, as in the app. */}
        {bookId && <div hidden={view !== 'reader'}><MockReader key={bookId} bookId={bookId} isShown={view === 'reader'} /></div>}
        {view === 'notes' && <NotesView />}
        {view === 'stats' && <StatsView />}
      </main>
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
