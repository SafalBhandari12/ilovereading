import type { NormBox, ReflowDocument, TextRange } from '../document/model';
import type { Annotation, HighlightColor } from '../storage/reading';
import { resolveLocator } from './locator';
import type { Resolution } from './locator';

export type Highlight = Pick<Annotation, 'id' | 'locator'> & Partial<Pick<Annotation, 'color'>>;

/** `ranges` is null when the words cannot be placed in this text. `pageIndex` still says where they were. */
export type PlacedHighlight = {
  id: string;
  text: string;
  color: HighlightColor;
  state: Resolution['status'];
  ranges: TextRange[] | null;
  pageIndex: number | null;
};

/** Keeps highlights that cannot be placed, so the reader can see and remove them. */
export function placeHighlights(document: ReflowDocument, highlights: readonly Highlight[]): PlacedHighlight[] {
  return highlights.map(({ id, locator, color = 'yellow' }) => {
    const resolution = resolveLocator(document, locator);
    return {
      id, color,
      text: locator.quote.exact,
      state: resolution.status,
      ranges: resolution.status === 'unresolved' ? null : resolution.ranges,
      pageIndex: locator.source[0]?.pageIndex ?? null,
    };
  });
}

export type SourceHighlight = { id: string; pageIndex: number; box: NormBox; color: HighlightColor; text: string };

/** The original pages never change, so there a highlight stands exactly where it was made. */
export function highlightsOnPages(highlights: readonly Highlight[]): SourceHighlight[] {
  return highlights.flatMap(({ id, locator, color = 'yellow' }) => (
    locator.source.flatMap(({ pageIndex, boxes }) => boxes.map((box) => ({ id, pageIndex, box, color, text: locator.quote.exact })))
  ));
}
