import { useEffect, useRef } from 'react';
import type { OriginalMark } from '../original/types';

/** Takes the marks of a search result from the original pages when they are no longer what the reader looks for. */
export function useMatchMarks({ marks, isSearching, shownPages, onClear }: {
  marks: readonly OriginalMark[];
  /** The search panel is open. */
  isSearching: boolean;
  /** The original pages on screen. */
  shownPages: readonly number[];
  onClear: () => void;
}) {
  const before = useRef({ marks, isSearching });
  useEffect(() => {
    const { marks: old, isSearching: wasSearching } = before.current;
    before.current = { marks, isSearching };
    // On a phone the panel closes because a result was chosen. Then the marks are new and stay.
    if (wasSearching && !isSearching && marks === old) onClear();
  }, [marks, isSearching, onClear]);

  // Without the panel nothing says when the search is over, so they go when their page has been left.
  const seen = useRef<readonly OriginalMark[] | null>(null);
  useEffect(() => {
    if (isSearching || marks.length === 0) return;
    if (marks.some(({ pageIndex }) => shownPages.includes(pageIndex))) seen.current = marks;
    else if (seen.current === marks) onClear();
  }, [marks, isSearching, shownPages, onClear]);
}
