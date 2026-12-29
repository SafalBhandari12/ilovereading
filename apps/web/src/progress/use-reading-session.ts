import { useEffect, useMemo, useRef, useState } from 'react';
import { onAnyChange } from '../storage/changes';
import { toStorageError } from '../storage/errors';
import { saveReading } from '../storage/sessions';
import { currentTimeZone } from './days';
import { outermostChapters } from './progress';
import type { ChapterStart } from './progress';
import { beatMs } from './reading-clock';
import { defaultIdleMinutes, readIdleMinutes } from './reading-time-setting';
import { createTracker } from './reading-tracker';
import type { Tracker } from './reading-tracker';
import { readingTurn } from './reading-turn';
import { texts } from './texts';

const signsOfUse = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
/** A moving pointer reports many times a second. */
const useEveryMs = 1000;

const now = () => ({ steady: performance.now(), wall: Date.now() });

/** Counts while the page is visible and `setShown` says that the book is. */
function trackBook(bookId: string, pageCount: number, onSaved: (error: unknown) => void) {
  let idleMinutes = defaultIdleMinutes;
  let isShown = false;
  let lastUse = -Infinity;
  let timer: number | undefined;
  const tracker = createTracker(pageCount, {
    now, timeZone: currentTimeZone, idleMs: () => idleMinutes * 60_000,
    save: (update) => saveReading(bookId, update), onSaved,
  });

  const stop = (isLost = false) => {
    window.clearInterval(timer);
    return tracker.isRunning() ? tracker.stop(isLost) : tracker.flush();
  };
  const turn = readingTurn(() => {
    tracker.start();
    window.clearInterval(timer);
    timer = window.setInterval(tracker.beat, beatMs);
  }, () => { void stop(true); });

  const canCount = () => isShown && document.visibilityState === 'visible';
  const update = () => {
    if (canCount()) turn.take();
    else {
      void stop();
      turn.leave();
    }
  };
  const onUse = () => {
    if (!canCount() || performance.now() - lastUse < useEveryMs) return;
    lastUse = performance.now();
    if (tracker.isRunning()) tracker.use();
    else turn.take();
  };
  const onHide = () => {
    void stop();
    turn.leave();
  };
  const loadSetting = () => { readIdleMinutes().then((minutes) => { idleMinutes = minutes; }, () => undefined); };

  loadSetting();
  const stopListening = onAnyChange((change) => {
    if (change.kind !== 'progress') return;
    if (change.isDeleted && (change.bookId === null || change.bookId === bookId)) tracker.forget();
    if (change.bookId === null) loadSetting();
  });
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', update);
  for (const name of signsOfUse) window.addEventListener(name, onUse, { capture: true, passive: true });

  return {
    tracker,
    setShown(next: boolean) {
      isShown = next;
      update();
    },
    end() {
      onHide();
      stopListening();
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', update);
      for (const name of signsOfUse) window.removeEventListener(name, onUse, { capture: true });
    },
  };
}

/**
 * Records reading time and pages read of the open book. `pages` are the zero-based original pages on
 * screen. Nothing is recorded for a temporary book, whose id is null. Pass `chapters` once they are
 * known, so that the statistics can count them.
 */
export function useReadingSession({ bookId, isShown, pages, pageCount, chapters }: {
  bookId: string | null;
  isShown: boolean;
  pages: readonly number[];
  pageCount: number;
  chapters?: readonly ChapterStart[];
}): { problem: string | null } {
  const [problem, setProblem] = useState<string | null>(null);
  const tracking = useRef<{ tracker: Tracker; setShown: (isShown: boolean) => void } | null>(null);
  const pageKey = pages.join(',');
  // Callers may build a new array at every render.
  const chapterKey = useMemo(() => JSON.stringify(chapters?.map(({ pageIndex, level }) => ({ pageIndex, level })) ?? []), [chapters]);

  useEffect(() => {
    if (bookId === null || pageCount <= 0) return;
    const book = trackBook(bookId, pageCount, (error) => {
      // The reader itself says it when the book is gone.
      setProblem(error === null || toStorageError(error).code === 'deleted' ? null : texts.timeNotSaved);
    });
    tracking.current = book;
    return () => {
      book.end();
      tracking.current = null;
      setProblem(null);
    };
  }, [bookId, pageCount]);

  useEffect(() => {
    const starts = JSON.parse(chapterKey) as ChapterStart[];
    if (starts.length > 0) tracking.current?.tracker.setChapters(outermostChapters(starts, pageCount));
  }, [bookId, pageCount, chapterKey]);

  // Before the next effect, so that the time so far goes to the pages that were on screen.
  useEffect(() => {
    tracking.current?.tracker.setPages(pageKey ? pageKey.split(',').map(Number) : []);
  }, [bookId, pageCount, pageKey]);

  useEffect(() => { tracking.current?.setShown(isShown); }, [bookId, pageCount, isShown]);

  return { problem };
}
