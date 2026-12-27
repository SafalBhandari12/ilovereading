import type { TextRange } from '../document/model';
import { domFromRange } from './dom-selection';

/** `reader-found` is a place somebody went to, `reader-held` the words that a note is being written for. */
export type PaintName = 'reader-found' | 'reader-held';

/** Marks text without changing the page, so that lines cannot move. Browsers without this show no mark. */
export function paintRanges(name: PaintName, root: HTMLElement | null, ranges: readonly TextRange[] | null) {
  if (!('highlights' in CSS)) return;
  CSS.highlights.delete(name);
  const painted = root && ranges ? ranges.flatMap((range) => visibleParts(root, range)) : [];
  if (painted.length > 0) CSS.highlights.set(name, new Highlight(...painted));
}

/** A paragraph can be cut by a page, and only the parts on screen have text to mark. */
function visibleParts(root: HTMLElement, { blockId, start, end }: TextRange): Range[] {
  const parts = [...root.querySelectorAll<HTMLElement>('[data-block-id]')]
    .filter((element) => element.dataset.blockId === blockId && !element.closest('[inert]'));
  return parts.flatMap((element) => {
    const from = Math.max(start, Number(element.dataset.start));
    const to = Math.min(end, Number(element.dataset.end));
    const range = to > from ? domFromRange(root, { blockId, start: from, end: to }) : null;
    return range ? [range] : [];
  });
}
