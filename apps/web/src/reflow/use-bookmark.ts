import type { Locator, ReflowDocument } from '../document/model';
import type { Annotation } from '../storage/reading';
import { createPosition, pageLocator, resolvePosition } from './locator';
import { readerTexts as texts } from './reader-texts';
import type { useAnnotations } from './use-annotations';
import type { useMarkActions } from './use-mark-actions';
import type { Place } from './use-position';

/** The one bookmark button: it marks the place that is shown, or takes away the marks that are on it. */
export function useBookmark({ document, isText, position, pageIndex, annotations, shownIds, marks, run, removeMarks }: {
  document: ReflowDocument | null;
  isText: boolean;
  position: Place | null | undefined;
  pageIndex: number;
  annotations: readonly Annotation[];
  /** Bookmarks on the pages of the book that are shown. */
  shownIds: readonly string[];
  marks: ReturnType<typeof useAnnotations>;
  run: ReturnType<typeof useMarkActions>['run'];
  removeMarks: ReturnType<typeof useMarkActions>['removeMarks'];
}) {
  const here = annotations.filter(({ id, kind, locator }) => (
    isText ? shownIds.includes(id) : kind === 'bookmark' && locator.source[0]?.pageIndex === pageIndex
  ));

  function place(): Locator | null {
    if (!isText || !document) return pageLocator(pageIndex);
    const range = position ? resolvePosition(document, position.locator)?.range : undefined;
    const blockId = range?.blockId ?? document.blocks[0]?.id;
    return blockId === undefined ? null : createPosition(document, blockId, range?.start ?? 0);
  }

  function onToggle() {
    if (here.length > 0) {
      void removeMarks(here);
      return;
    }
    const locator = place();
    if (locator) void run(() => marks.add({ kind: 'bookmark', locator }), texts.bookmarkAdded);
  }

  return { isSet: here.length > 0, onToggle };
}
