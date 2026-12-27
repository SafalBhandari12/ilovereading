import { useCallback, useEffect, useState } from 'react';
import { onAnyChange } from '../storage/changes';
import { getAllCoverage } from '../storage/coverage';
import type { ReadingCoverage, ReadingSession } from '../storage/library-records';
import { getBookLabels } from '../storage/reading-books';
import type { BookLabel } from '../storage/reading-books';
import { getAllSessions } from '../storage/sessions';
import { currentTimeZone, dayOf } from './days';
import type { Day } from './days';

export type History = { labels: ReadonlyMap<string, BookLabel>; sessions: readonly ReadingSession[]; coverage: readonly ReadingCoverage[] };

/** Everything the statistics are made of, kept in step with reading in any tab. */
export function useHistory() {
  const [history, setHistory] = useState<History | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const [labels, sessions, coverage] = await Promise.all([getBookLabels(), getAllSessions(), getAllCoverage()]);
      setHistory({ labels, sessions: sessions.filter(({ bookId }) => labels.has(bookId)), coverage });
      setHasFailed(false);
    } catch {
      setHasFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    return onAnyChange(({ kind }) => { if (kind === 'progress' || kind === 'library' || kind === 'details') void load(); });
  }, [load]);
  return { history, hasFailed, load };
}

const today = () => dayOf(Date.now(), currentTimeZone());

/** Changes when the day does, also for a page that stays open over midnight. */
export function useToday(): Day {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const check = () => setDay(today());
    const timer = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}
