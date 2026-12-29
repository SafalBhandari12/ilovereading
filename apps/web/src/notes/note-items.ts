import type { Annotation, HighlightColor } from '../storage/reading';

export const highlightColors = ['yellow', 'green', 'blue', 'pink'] as const satisfies readonly HighlightColor[];

/** `unresolved`: the words are not at their place in the text any more. `unknown`: only an open book can tell. */
export type PlaceState = 'verified' | 'moved' | 'unresolved' | 'unknown';
export type NoteItem = { annotation: Annotation; state: PlaceState };

/** A highlight with something written about it is a note. A bookmark stays one. */
export type NoteKind = 'highlight' | 'note' | 'bookmark';
export const noteKinds = ['note', 'highlight', 'bookmark'] as const satisfies readonly NoteKind[];

export function kindOf({ kind, note }: Pick<Annotation, 'kind' | 'note'>): NoteKind {
  if (kind === 'bookmark') return 'bookmark';
  return note?.trim() ? 'note' : 'highlight';
}

/** Highlights from before there was a choice are yellow. A bookmark has no colour. */
export const colorOf = ({ kind, color }: Pick<Annotation, 'kind' | 'color'>): HighlightColor | null => (kind === 'bookmark' ? null : color ?? 'yellow');

/** The page as people count it. */
export function pageOf({ locator }: Pick<Annotation, 'locator'>): number | null {
  const index = locator.source[0]?.pageIndex;
  return index === undefined ? null : index + 1;
}

/** A bookmark on an original page has no words that could be missing. */
export const isWholePage = ({ locator: { quote, source } }: Pick<Annotation, 'locator'>) => !quote.exact && source.every(({ boxes }) => boxes.length === 0);

export type NoteFilter = { bookId: string | null; kind: NoteKind | null; color: HighlightColor | null; text: string };
export const noFilter: NoteFilter = { bookId: null, kind: null, color: null, text: '' };

/** Without accents and capitals, and with every kind of space as one. */
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

export function filterNotes<T extends { annotation: Annotation }>(items: readonly T[], { bookId, kind, color, text }: NoteFilter): T[] {
  const words = plain(text);
  return items.filter(({ annotation }) => (
    (bookId === null || annotation.bookId === bookId)
    && (kind === null || kindOf(annotation) === kind)
    && (color === null || colorOf(annotation) === color)
    && (!words || plain(`${annotation.locator.quote.exact}\n${annotation.note ?? ''}`).includes(words))
  ));
}

/** The order of the book: page, then height on the page. Without a place, last. */
export function sortByPlace<T extends { annotation: Annotation }>(items: readonly T[]): T[] {
  const place = ({ locator }: Annotation) => locator.source[0]?.pageIndex ?? Infinity;
  const top = ({ locator }: Annotation) => locator.source[0]?.boxes[0]?.[1] ?? 0;
  return [...items].sort(({ annotation: a }, { annotation: b }) => (
    // Infinity minus itself is not a number.
    (place(a) === place(b) ? 0 : place(a) - place(b)) || top(a) - top(b) || a.createdAt - b.createdAt
  ));
}

/** The books with the latest change first. */
export function groupByBook<T extends { annotation: Annotation }>(items: readonly T[]): { bookId: string; items: T[] }[] {
  const groups = new Map<string, { latest: number; items: T[] }>();
  for (const item of items) {
    const { bookId, updatedAt } = item.annotation;
    const group = groups.get(bookId) ?? { latest: 0, items: [] };
    group.items.push(item);
    group.latest = Math.max(group.latest, updatedAt);
    groups.set(bookId, group);
  }
  return [...groups].sort(([, a], [, b]) => b.latest - a.latest).map(([bookId, group]) => ({ bookId, items: sortByPlace(group.items) }));
}

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** The start of a text, without the word that would be cut at `end`. */
function endAtWord(text: string, end: number) {
  const cut = words.segment(text).containing(end)?.index ?? end;
  return text.slice(0, cut).replace(/[\s.,;:\u2010-\u2015-]+$/u, '') || text.slice(0, end);
}

/**
 * The words of a note as they are shown. A bookmark keeps a fixed number of letters from its place on,
 * so its last word can be cut in the record. It is left out here, and the record stays as it is.
 */
export function wordsOf({ kind, locator: { quote: { exact, suffix } } }: Pick<Annotation, 'kind' | 'locator'>, length = Infinity): string {
  if (kind !== 'bookmark') return length < exact.length ? shorten(exact, length) : exact;
  // Passages are joined with a line break.
  const isWhole = exact.length <= length && /^[^\S\n]*(?:\n|$)/.test(suffix);
  return !exact || isWhole ? exact : `${endAtWord(exact + suffix, Math.min(exact.length, length))}…`;
}

export function shorten(text: string, length: number) {
  const characters = [...text.replace(/\s+/g, ' ').trim()];
  return characters.length <= length ? characters.join('') : `${characters.slice(0, length).join('').trimEnd()}…`;
}
