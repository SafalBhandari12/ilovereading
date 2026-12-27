import type { ReadingCoverage, ReadingStatus } from '../storage/library-records';
import { countPages } from './pages';
import type { PageInterval } from './pages';

/**
 * A book counts as finished from this share of its pages on. Title pages, empty pages and an index
 * are rarely on screen long enough, so asking for every page would leave most books unfinished.
 */
export const finishedShare = 0.9;

export type Progress = { pagesRead: number; pageCount: number; percent: number };

/** What was read, not where the reader is: opening the last page adds at most that page. */
export function progressOf(coverage: Pick<ReadingCoverage, 'pages' | 'pageCount'> | null | undefined): Progress {
  const pageCount = coverage?.pageCount ?? 0;
  if (!coverage || pageCount <= 0) return { pagesRead: 0, pageCount: 0, percent: 0 };
  const pagesRead = countPages(coverage.pages, [0, pageCount]);
  // Neither 0% for a book that was begun nor 100% for one with a page left.
  const percent = pagesRead === 0 ? 0 : pagesRead === pageCount ? 100 : Math.min(99, Math.max(1, Math.round((pagesRead / pageCount) * 100)));
  return { pagesRead, pageCount, percent };
}

/** The reader's own choice wins. Without one the pages decide. */
export function statusOf(chosen: ReadingStatus | null | undefined, coverage: Pick<ReadingCoverage, 'pages' | 'pageCount'> | null | undefined): ReadingStatus {
  if (chosen) return chosen;
  const { pagesRead, pageCount } = progressOf(coverage);
  if (pagesRead === 0) return 'unread';
  return pagesRead >= pageCount * finishedShare ? 'finished' : 'reading';
}

export type ChapterStart = { pageIndex: number; level: number };

/**
 * The pages of each chapter. A chapter that begins in the middle of a page shares that page with the
 * one before, and only the later one counts it. Chapters on one page each get that page.
 */
export function chapterPages(chapters: readonly ChapterStart[], pageCount: number): PageInterval[] {
  return chapters.map(({ pageIndex, level }, index) => {
    const next = chapters.slice(index + 1).find((other) => other.level <= level);
    return [pageIndex, Math.max(pageIndex + 1, Math.min(next?.pageIndex ?? pageCount, pageCount))];
  });
}

export const isChapterRead = (range: PageInterval, read: readonly PageInterval[]) => (
  countPages(read, range) >= (range[1] - range[0]) * finishedShare
);

/** Only the outermost chapters, so that a section is not counted beside its own chapter. */
export function outermostChapters(chapters: readonly ChapterStart[], pageCount: number): PageInterval[] {
  const level = Math.min(...chapters.map((chapter) => chapter.level));
  return chapterPages(chapters.filter((chapter) => chapter.level === level), pageCount);
}

export function chaptersRead({ chapters = [], pages }: Pick<ReadingCoverage, 'chapters' | 'pages'>) {
  return { read: chapters.filter((range) => isChapterRead(range, pages)).length, total: chapters.length };
}
