import type { BookLabel } from '../storage/reading-books';
import type { ReadingCoverage, ReadingSession, ReadingStatus } from '../storage/library-records';
import { addDays, weekStart } from './days';
import type { Day } from './days';
import { chaptersRead, progressOf, statusOf } from './progress';
import type { Progress } from './progress';

export type DayTotal = { day: Day; ms: number };

export function totalsByDay(sessions: readonly ReadingSession[]): Map<Day, number> {
  const totals = new Map<Day, number>();
  for (const { localDate, activeMs } of sessions) totals.set(localDate, (totals.get(localDate) ?? 0) + activeMs);
  return totals;
}

/** The last `count` days up to today, also those without reading. */
export function lastDays(totals: ReadonlyMap<Day, number>, today: Day, count: number): DayTotal[] {
  return Array.from({ length: count }, (_, index) => {
    const day = addDays(today, index - count + 1);
    return { day, ms: totals.get(day) ?? 0 };
  });
}

export function overview(totals: ReadonlyMap<Day, number>, today: Day, firstWeekday: number) {
  const monday = weekStart(today, firstWeekday);
  let [week, all, days] = [0, 0, 0];
  for (const [day, ms] of totals) {
    all += ms;
    if (ms > 0) days += 1;
    // YYYY-MM-DD sorts like a date.
    if (day >= monday && day <= today) week += ms;
  }
  return { today: totals.get(today) ?? 0, week, all, days };
}

export type BookStats = {
  bookId: string; title: string; status: ReadingStatus; isChosen: boolean;
  progress: Progress; chapters: { read: number; total: number };
  ms: number; sessions: number; lastReadAt: number | null;
};

/** Books with a history or a status of their own, last read first. */
export function booksWithHistory(
  labels: ReadonlyMap<string, BookLabel>, sessions: readonly ReadingSession[], coverage: readonly ReadingCoverage[],
): BookStats[] {
  const covered = new Map(coverage.map((entry) => [entry.bookId, entry]));
  const byBook = new Map<string, ReadingSession[]>();
  for (const session of sessions) byBook.set(session.bookId, [...byBook.get(session.bookId) ?? [], session]);
  const stats = [...labels.values()].flatMap(({ id, title, status }): BookStats[] => {
    const own = byBook.get(id) ?? [];
    const pages = covered.get(id);
    if (own.length === 0 && !pages?.pages.length && status !== 'finished') return [];
    const derived = statusOf(status, pages);
    return [{
      // Time without a counted page is a beginning, too.
      bookId: id, title, status: derived === 'unread' && !status && own.length > 0 ? 'reading' : derived, isChosen: status !== null, progress: progressOf(pages),
      chapters: pages ? chaptersRead(pages) : { read: 0, total: 0 },
      ms: own.reduce((sum, { activeMs }) => sum + activeMs, 0), sessions: own.length,
      lastReadAt: own.length > 0 ? Math.max(...own.map(({ endedAt }) => endedAt)) : null,
    }];
  });
  return stats.sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || a.title.localeCompare(b.title));
}

/** A round step in minutes for the scale of a chart, and its highest line. */
export function chartScale(longestMs: number): { stepMinutes: number; topMinutes: number } {
  const minutes = longestMs / 60_000;
  const stepMinutes = [5, 10, 15, 30, 60, 120, 240, 480].find((step) => minutes <= step * 4) ?? 480;
  return { stepMinutes, topMinutes: Math.max(stepMinutes, Math.ceil(minutes / stepMinutes) * stepMinutes) };
}
