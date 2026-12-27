import type { Progress } from '../progress/progress';
import type { ReadingStatus } from '../storage/library-records';

/** What the library knows about one book, ready to be shown, searched and sorted. */
export type ShelfFacts = {
  id: string;
  title: string;
  author: string | null;
  status: ReadingStatus;
  progress: Progress;
  isFavorite: boolean;
  collectionIds: readonly string[];
  tagIds: readonly string[];
  addedAt: number;
  /** Null for a book that was never opened. */
  readAt: number | null;
  /** Folded title, author, tags and collections. */
  searchText: string;
};

export const sortOrders = ['recent', 'added', 'title', 'author', 'progress'] as const;
export type SortOrder = typeof sortOrders[number];

export type Filters = {
  query: string;
  status: ReadingStatus | 'all' | 'favorites';
  collectionId: string | null;
  tagId: string | null;
};

export const noFilters: Filters = { query: '', status: 'all', collectionId: null, tagId: null };

export const isFiltered = ({ query, status, collectionId, tagId }: Filters) => (
  query.trim() !== '' || status !== 'all' || collectionId !== null || tagId !== null
);

/** Accents, and the vowel points of Arabic and Hebrew. The signs of other scripts are letters and stay. */
const accents = /[\u0300-\u036f\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670]/g;
const lookAlikes: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', '’': "'", '‘': "'" };

/** One spelling for search: “Čapek” is found by “capek” and “STRASSE” by “straße”. */
export function fold(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(accents, '').replace(/[ßæœøđðþłı’‘]/g, (letter) => lookAlikes[letter] ?? letter)
    .replace(/\s+/g, ' ').trim();
}

export const searchTextOf = (parts: readonly (string | null | undefined)[]) => parts.filter(Boolean).map((part) => fold(part!)).join('\n');

export function matches(book: ShelfFacts, { query, status, collectionId, tagId }: Filters) {
  if (status === 'favorites' ? !book.isFavorite : status !== 'all' && book.status !== status) return false;
  if (collectionId && !book.collectionIds.includes(collectionId)) return false;
  if (tagId && !book.tagIds.includes(tagId)) return false;
  return fold(query).split(' ').every((word) => book.searchText.includes(word));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byTitle = (a: ShelfFacts, b: ShelfFacts) => collator.compare(a.title, b.title);
const newestFirst = (a: ShelfFacts, b: ShelfFacts) => b.addedAt - a.addedAt;

const comparisons: Record<SortOrder, (a: ShelfFacts, b: ShelfFacts) => number> = {
  title: byTitle,
  // Books without an author come last.
  author: (a, b) => Number(!a.author) - Number(!b.author) || collator.compare(a.author ?? '', b.author ?? '') || byTitle(a, b),
  recent: (a, b) => (b.readAt ?? 0) - (a.readAt ?? 0) || newestFirst(a, b),
  added: newestFirst,
  progress: (a, b) => b.progress.percent - a.progress.percent || byTitle(a, b),
};

export function findBooks<T extends ShelfFacts>(books: readonly T[], filters: Filters, order: SortOrder): T[] {
  return books.filter((book) => matches(book, filters)).sort(comparisons[order]);
}

/** Begun and not finished, last read first. */
export function booksToContinue<T extends ShelfFacts>(books: readonly T[], count: number): T[] {
  return books.filter(({ readAt, status }) => readAt !== null && status !== 'finished').sort(comparisons.recent).slice(0, count);
}
