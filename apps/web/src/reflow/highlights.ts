import type { Locator, NormBox, ReflowDocument, TextRange } from '../document/model';
import { resolveLocator } from './locator';

export type Highlight = { id: string; locator: Locator };

/** `ranges` is null when the words cannot be placed in this text. `pageIndex` still says where they were. */
export type PlacedHighlight = { id: string; text: string; ranges: TextRange[] | null; pageIndex: number | null };

/** Keeps highlights that cannot be placed, so the reader can see and remove them. */
export function placeHighlights(document: ReflowDocument, highlights: readonly Highlight[]): PlacedHighlight[] {
  return highlights.map(({ id, locator }) => {
    const resolution = resolveLocator(document, locator);
    return {
      id,
      text: locator.quote.exact,
      ranges: resolution.status === 'unresolved' ? null : resolution.ranges,
      pageIndex: locator.source[0]?.pageIndex ?? null,
    };
  });
}

export type SourceHighlight = { id: string; pageIndex: number; box: NormBox };

/** The original pages never change, so there a highlight stands exactly where it was made. */
export function highlightsOnPages(highlights: readonly Highlight[]): SourceHighlight[] {
  return highlights.flatMap(({ id, locator }) => (
    locator.source.flatMap(({ pageIndex, boxes }) => boxes.map((box) => ({ id, pageIndex, box })))
  ));
}
