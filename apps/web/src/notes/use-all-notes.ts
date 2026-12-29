import { useCallback, useEffect, useState } from 'react';
import { onAnyChange } from '../storage/changes';
import { getAllAnnotations } from '../storage/reading';
import type { BookLabel } from '../storage/reading-books';
import { getBookLabels } from '../storage/reading-books';
import { clearLeftNotes, getMissingPlaces } from '../storage/reading-notes';
import type { NoteItem } from './note-items';

type AllNotes = { items: readonly NoteItem[]; labels: ReadonlyMap<string, BookLabel> };

/** The notes of all books, kept in step with every tab. */
export function useAllNotes() {
  const [notes, setNotes] = useState<AllNotes | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const [annotations, labels, missing] = await Promise.all([getAllAnnotations(), getBookLabels(), getMissingPlaces()]);
      setNotes({
        labels,
        items: annotations.filter(({ bookId }) => labels.has(bookId))
          .map((annotation) => ({ annotation, state: missing.has(annotation.id) ? 'unresolved' : 'unknown' })),
      });
      setHasFailed(false);
    } catch {
      setHasFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    clearLeftNotes().catch(() => undefined);
    return onAnyChange(({ kind }) => { if (kind === 'annotations' || kind === 'library' || kind === 'details') void load(); });
  }, [load]);
  return { notes, hasFailed, load };
}
