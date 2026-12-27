import { useEffect, useMemo, useState } from 'react';
import { ActionButton } from '../action-button';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Annotation, HighlightColor } from '../storage/reading';
import { saveMissingPlaces } from '../storage/reading-notes';
import type { DraftPlace } from '../storage/reading-notes';
import { NoteFilters } from './note-filters';
import { filterNotes, isWholePage, noFilter, sortByPlace } from './note-items';
import type { NoteItem, PlaceState } from './note-items';
import './notes.css';
import { NotesList } from './notes-list';
import { texts } from './texts';
import { UndoBar } from './undo-bar';
import { useUndo } from './use-undo';

/**
 * The notes of the open book. The reader keeps them and says which ones have a place in the text.
 * `unknown` is right while the text, or the page of an entry, is not ready.
 */
export default function NotesPanel({ items, onGoTo, onChange, onRemove, onAddBookmark, onRestore, chapterOf, isKept = true, drafts, onLeft }: {
  items: { annotation: Annotation; state: PlaceState }[];
  onGoTo: (annotation: Annotation) => void;
  onChange: (id: string, change: { color?: HighlightColor; note?: string }) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onAddBookmark?: () => Promise<void>;
  /** Puts a deleted entry back as it was, see restoreAnnotation. Without it there is no undo. */
  onRestore?: (annotation: Annotation) => Promise<void>;
  /** The chapter an entry is in, where the reader knows the chapters. */
  chapterOf?: (annotation: Annotation) => string | null;
  /** False for a temporary book, whose notes end with the tab. */
  isKept?: boolean;
  /** Where unfinished notes are kept, for a book that is not stored. */
  drafts?: DraftPlace;
  /** Runs when a form is closed around text that is not saved. */
  onLeft?: (isKept: boolean) => void;
}) {
  const [filter, setFilter] = useState(noFilter);
  const undo = useUndo();
  const sorted = useMemo(() => sortByPlace(items.map((item): NoteItem => (
    isWholePage(item.annotation) ? { ...item, state: 'verified' } : item
  ))), [items]);
  const shown = useMemo(() => filterNotes(sorted, filter), [sorted, filter]);
  const bookId = items[0]?.annotation.bookId ?? '';
  const missing = sorted.filter(({ state }) => state === 'unresolved').map(({ annotation }) => annotation.id).sort().join(' ');

  // The list of all books cannot look into a text, so it is told here. A text that is not there yet has nothing to tell.
  const isKnown = items.every(({ state }) => state !== 'unknown');
  useEffect(() => { if (bookId && isKnown) saveMissingPlaces(bookId, missing ? missing.split(' ') : []).catch(() => undefined); }, [bookId, missing, isKnown]);

  const addBookmark = async () => {
    try {
      await onAddBookmark?.();
      undo.show(texts.bookmarkAdded);
    } catch (error) {
      undo.show(texts.notAdded(explainUnsaved(toStorageError(error).code, texts.thisBook)));
    }
  };

  return (
    <div className="notes notes-panel">
      {!isKept && <p className="notes-hint">{texts.notKept}</p>}
      {onAddBookmark && <ActionButton className="notes-focus" onClick={() => void addBookmark()}>{texts.addBookmark}</ActionButton>}
      {items.length === 0 ? <p className={onAddBookmark ? undefined : 'notes-focus'} tabIndex={-1}>{texts.emptyPanel}</p> : (
        <>
          <NoteFilters filter={filter} shown={shown.length} total={items.length} onChange={setFilter} />
          <NotesList items={shown} label={texts.title} undo={undo} onGoTo={onGoTo} onChange={onChange} onRemove={onRemove} onRestore={onRestore} chapterOf={chapterOf} drafts={drafts} onLeft={onLeft} />
        </>
      )}
      <UndoBar undo={undo} />
    </div>
  );
}
