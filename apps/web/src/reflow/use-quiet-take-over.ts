import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { BookText } from './build-text';

/** Less text than this ahead means that the reader is about to need more. */
const pagesAhead = 3;

const isSelecting = () => window.getSelection()?.isCollapsed === false;
const isWriting = () => document.activeElement?.matches('input, textarea') ?? false;
const chances = ['visibilitychange', 'selectionchange', 'focusout'] as const;

/**
 * Replaces the text of a book that is still being read by a longer one when that interrupts nobody:
 * while the original pages are shown, in a hidden tab, before the first page was touched, or when the reader
 * comes to the end of the text so far.
 * A whole text is never replaced here, only on request.
 */
export function useQuietTakeOver({ text, newer, isReading, isUntouched, pageIndex, showNewer }: {
  text: BookText | null;
  newer: BookText | null;
  /** The text is on screen, and not the original pages. */
  isReading: boolean;
  isUntouched: RefObject<boolean>;
  /** The PDF page being read. */
  pageIndex: number;
  showNewer: () => void;
}) {
  const soFar = text?.soFar;
  const isWaiting = newer !== null && soFar != null;
  const isNearEnd = soFar != null && pageIndex >= soFar.pages - pagesAhead;

  useEffect(() => {
    if (!isWaiting) return;
    const take = () => {
      const isQuiet = isNearEnd || document.hidden || (pageIndex === 0 && isUntouched.current);
      if (!isReading || (isQuiet && !isSelecting() && !isWriting())) showNewer();
    };
    take();
    for (const chance of chances) document.addEventListener(chance, take);
    return () => { for (const chance of chances) document.removeEventListener(chance, take); };
  }, [isWaiting, isReading, isUntouched, isNearEnd, pageIndex, showNewer]);
}
