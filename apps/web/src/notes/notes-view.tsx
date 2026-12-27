import { useMemo, useState } from 'react';
import { goToPlace } from '../go-to';
import { changeAnnotation, deleteAnnotation, restoreAnnotation } from '../storage/reading';
import { ExportSection } from './export-section';
import { NoteFilters } from './note-filters';
import { filterNotes, groupByBook, noFilter } from './note-items';
import './notes.css';
import { NotesList } from './notes-list';
import { texts } from './texts';
import { UndoBar } from './undo-bar';
import { useAllNotes } from './use-all-notes';
import { useUndo } from './use-undo';

/** The notes of all books. */
export default function NotesView() {
  const { notes, hasFailed, load } = useAllNotes();
  const [filter, setFilter] = useState(noFilter);
  const undo = useUndo();
  const groups = useMemo(() => groupByBook(notes?.items ?? []), [notes]);
  const labelOf = (bookId: string) => notes?.labels.get(bookId);
  const titleOf = (bookId: string) => labelOf(bookId)?.title ?? texts.unknownBook;
  const books = groups.map(({ bookId }) => ({ id: bookId, title: titleOf(bookId) })).sort((a, b) => a.title.localeCompare(b.title));
  // The book of the filter is gone with its last note.
  const bookId = books.some(({ id }) => id === filter.bookId) ? filter.bookId : null;
  const shown = useMemo(() => groupByBook(filterNotes(notes?.items ?? [], { ...filter, bookId })), [notes, filter, bookId]);
  const shownCount = shown.reduce((sum, { items }) => sum + items.length, 0);
  const isEmpty = notes !== null && notes.items.length === 0;

  return (
    <section className="notes notes-view" aria-labelledby="notes-title">
      <h2 id="notes-title" className="notes-focus" tabIndex={-1}>{texts.title}</h2>
      <p className="notes-hint">{texts.intro}</p>
      {hasFailed && <div role="alert"><p>{texts.loadFailed}</p><button type="button" onClick={() => void load()}>{texts.tryAgain}</button></div>}
      {!notes && !hasFailed && <p role="status">{texts.loading}</p>}
      {isEmpty && (
        <div className="notes-empty">
          <h3>{texts.emptyTitle}</h3>
          <p>{texts.empty}</p>
          <p><a href="#library">{texts.toLibrary}</a></p>
        </div>
      )}
      {notes && !isEmpty && (
        <>
          <NoteFilters filter={{ ...filter, bookId }} books={books} shown={shownCount} total={notes.items.length} onChange={setFilter} />
          <ExportSection
            title={bookId && titleOf(bookId)} about={bookId ? texts.exportBook(titleOf(bookId)) : texts.exportAll}
            load={() => groups.filter((group) => bookId === null || group.bookId === bookId).map((group) => {
              const { title = texts.unknownBook, author = null, pageCount = null, sha256 = null } = labelOf(group.bookId) ?? {};
              return { title, author, pageCount, sha256, annotations: group.items.map(({ annotation }) => annotation) };
            })}
          />
          {shown.map((group) => (
            <section key={group.bookId} aria-labelledby={`notes-${group.bookId}`}>
              <h3 id={`notes-${group.bookId}`}>{titleOf(group.bookId)}</h3>
              <NotesList
                items={group.items} label={titleOf(group.bookId)} undo={undo}
                onGoTo={({ locator }) => goToPlace(group.bookId, locator)}
                onChange={async (id, change) => { await changeAnnotation(id, change); }}
                onRemove={deleteAnnotation} onRestore={restoreAnnotation}
              />
            </section>
          ))}
        </>
      )}
      <UndoBar undo={undo} />
    </section>
  );
}
