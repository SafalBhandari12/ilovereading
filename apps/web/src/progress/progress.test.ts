import { describe, expect, it } from 'vitest';
import type { ReadingSession } from '../storage/library-records';
import type { BookLabel } from '../storage/reading-books';
import { countPages, mergeIntervals, pagesAsIntervals } from './pages';
import { chapterPages, chaptersRead, outermostChapters, progressOf, statusOf } from './progress';
import { booksWithHistory, chartScale, lastDays, overview, totalsByDay } from './stats';
import { duration } from './texts';

const range = (start: number, end: number): [number, number] => [start, end];

describe('pages', () => {
  it('merges what overlaps or touches', () => {
    expect(mergeIntervals([range(5, 7), range(0, 2), range(2, 3), range(6, 9), range(4, 4)])).toEqual([[0, 3], [5, 9]]);
    expect(pagesAsIntervals([4, 2, 3, 9])).toEqual([[2, 5], [9, 10]]);
    expect(countPages([range(0, 3), range(5, 9)], range(2, 6))).toBe(2);
  });
});

describe('progress', () => {
  it('does not finish a book by a jump to its end', () => {
    const coverage = { pages: [range(0, 1), range(299, 300)], pageCount: 300 };
    expect(progressOf(coverage)).toMatchObject({ pagesRead: 2, percent: 1 });
    expect(statusOf(null, coverage)).toBe('reading');
  });

  it('finishes with nine tenths, and shows 100% only for all pages', () => {
    expect(statusOf(null, { pages: [range(1, 10)], pageCount: 10 })).toBe('finished');
    expect(progressOf({ pages: [range(0, 999)], pageCount: 1000 }).percent).toBe(99);
    expect(progressOf({ pages: [range(0, 1000)], pageCount: 1000 }).percent).toBe(100);
  });

  it('lets the choice of the reader win', () => {
    expect(statusOf('unread', { pages: [range(0, 10)], pageCount: 10 })).toBe('unread');
    expect(statusOf('finished', undefined)).toBe('finished');
    expect(statusOf(undefined, undefined)).toBe('unread');
  });

  it('knows the pages of chapters and sections', () => {
    const chapters = [{ pageIndex: 2, level: 1 }, { pageIndex: 4, level: 2 }, { pageIndex: 9, level: 1 }, { pageIndex: 9, level: 1 }];
    expect(chapterPages(chapters, 20)).toEqual([[2, 9], [4, 9], [9, 10], [9, 20]]);
    const outer = outermostChapters(chapters, 20);
    expect(outer).toEqual([[2, 9], [9, 10], [9, 20]]);
    expect(chaptersRead({ chapters: outer, pages: [range(2, 10)] })).toEqual({ read: 2, total: 3 });
    expect(outermostChapters([], 20)).toEqual([]);
  });
});

describe('statistics', () => {
  const session = (bookId: string, localDate: string, minutes: number): ReadingSession => ({
    id: `${bookId}-${localDate}`, bookId, startedAt: Date.parse(localDate), endedAt: Date.parse(localDate) + minutes * 60_000,
    activeMs: minutes * 60_000, localDate, timeZone: 'UTC',
  });
  const sessions = [session('a', '2026-12-20', 10), session('a', '2026-12-21', 20), session('b', '2026-12-26', 5)];
  const label = (id: string, status: BookLabel['status'] = null): [string, BookLabel] => (
    [id, { id, title: id.toUpperCase(), author: null, sha256: '', pageCount: 10, status }]
  );

  it('adds up today, this week and everything', () => {
    expect(overview(totalsByDay(sessions), '2026-12-26', 1)).toEqual({ today: 300_000, week: 1_500_000, all: 2_100_000, days: 3 });
  });

  it('shows days without reading', () => {
    expect(lastDays(totalsByDay(sessions), '2026-12-22', 3).map(({ ms }) => ms / 60_000)).toEqual([10, 20, 0]);
  });

  it('lists books that were read or marked as finished, not the others', () => {
    const books = booksWithHistory(new Map([label('a'), label('b'), label('c', 'finished'), label('d')]), sessions, []);
    expect(books.map(({ title, status }) => [title, status])).toEqual([['B', 'reading'], ['A', 'reading'], ['C', 'finished']]);
  });

  it('chooses round steps for the chart', () => {
    expect(chartScale(12 * 60_000)).toEqual({ stepMinutes: 5, topMinutes: 15 });
    expect(chartScale(130 * 60_000)).toEqual({ stepMinutes: 60, topMinutes: 180 });
    expect(chartScale(0)).toEqual({ stepMinutes: 5, topMinutes: 5 });
  });

  it('writes durations in words', () => {
    expect([0, 20_000, 60_000, 3_600_000, 5_430_000].map(duration)).toEqual(['0 min', 'Under 1 min', '1 min', '1 h', '1 h 30 min']);
  });
});
