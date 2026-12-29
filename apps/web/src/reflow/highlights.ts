import type { Locator, NormBox, ReflowDocument, TextRange } from '../document/model';
import type { Annotation, HighlightColor } from '../storage/reading';
import { resolveLocator, resolvePosition } from './locator';
import type { Resolution } from './locator';

export type Highlight = Pick<Annotation, 'id' | 'locator'> & Partial<Pick<Annotation, 'kind' | 'color' | 'note'>>;

/** `ranges` is null when the words cannot be placed in this text. `pageIndex` still says where they were. */
export type PlacedHighlight = {
  id: string;
  kind: Annotation['kind'];
  text: string;
  color: HighlightColor;
  hasNote: boolean;
  state: Resolution['status'];
  ranges: TextRange[] | null;
  pageIndex: number | null;
};

const isPageOnly = ({ quote, ranges }: Locator) => quote.exact === '' && ranges.length === 0;

/** Keeps highlights that cannot be placed, so the reader can see and remove them. */
export function placeHighlights(document: ReflowDocument, highlights: readonly Highlight[]): PlacedHighlight[] {
  return highlights.map(({ id, locator, kind = 'highlight', color = 'yellow', note }) => {
    const resolution = resolveLocator(document, locator);
    // A bookmark on a whole original page is shown where the text of that page begins.
    const start = kind === 'bookmark' && isPageOnly(locator) ? resolvePosition(document, locator)?.range : undefined;
    return {
      id, kind, color,
      text: locator.quote.exact,
      hasNote: Boolean(note),
      // A mark on a whole original page never named words, so it lost nothing.
      state: resolution.status === 'unresolved' && isPageOnly(locator) ? 'verified' : resolution.status,
      ranges: start ? [start] : resolution.status === 'unresolved' ? null : resolution.ranges,
      pageIndex: locator.source[0]?.pageIndex ?? null,
    };
  });
}

export type SourceHighlight = { id: string; pageIndex: number; box: NormBox; color: HighlightColor; text: string; hasNote: boolean };

/** The original pages never change, so there a highlight stands exactly where it was made. */
export function highlightsOnPages(highlights: readonly Highlight[]): SourceHighlight[] {
  return highlights.filter(({ kind }) => kind !== 'bookmark').flatMap(({ id, locator, color = 'yellow', note }) => (
    locator.source.flatMap(({ pageIndex, boxes }) => boxes.map((box) => (
      { id, pageIndex, box, color, text: locator.quote.exact, hasNote: Boolean(note) }
    )))
  ));
}
