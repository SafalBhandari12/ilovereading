import { useCallback, useEffect, useRef, useState } from 'react';
import type { HighlightColor } from '../storage/reading';
import { getNoteDrafts, saveNoteDraft } from '../storage/reading-notes';
import type { DraftPlace, NoteDraft } from '../storage/reading-notes';
import { useUnfinished } from '../unfinished-text';

/** What a draft belongs to. `annotationId` is null for a passage without a note so far. */
export type DraftTarget = { place: DraftPlace; annotationId: string | null };
export type NoteContent = { note: string; color: HighlightColor };

/**
 * Keeps an unfinished note, see useUnfinished, and finds the one from before. `stored` is the note as it
 * is saved now. Without a target nothing is kept.
 */
export function useNoteDraft(target: DraftTarget | undefined, quote: string, content: Omit<NoteDraft, 'quote' | 'at'> | null, stored: NoteContent, onFound: (draft: NoteDraft) => void, onLeft?: (isKept: boolean) => void) {
  const [others, setOthers] = useState<readonly NoteDraft[]>([]);
  const place = target?.place;
  const annotationId = target?.annotationId ?? null;
  const { state, settle, found } = useUnfinished({
    content, revision: JSON.stringify(stored), onLeft,
    keep: place === undefined ? undefined : (next) => saveNoteDraft(place, annotationId, quote, next),
  });
  const tell = useRef(onFound);
  tell.current = onFound;

  useEffect(() => {
    if (!place) return;
    let isActive = true;
    getNoteDrafts(place, annotationId).then((drafts) => {
      if (!isActive) return;
      const own = drafts.find((draft) => annotationId !== null || draft.quote === quote);
      if (own) {
        found({ note: own.note, color: own.color, ...(own.base && { base: own.base }) });
        tell.current(own);
      }
      setOthers(annotationId === null ? drafts.filter((draft) => draft !== own) : []);
    }, () => undefined);
    return () => { isActive = false; };
  }, [place, annotationId, quote, found]);

  const drop = useCallback((draft: NoteDraft) => {
    setOthers((all) => all.filter((other) => other !== draft));
    if (place) void saveNoteDraft(place, null, draft.quote, null).catch(() => undefined);
  }, [place]);

  return { state, others, drop, settle };
}
