import { StorageError } from '../storage/errors';
import type { ReadingUpdate } from '../storage/sessions';
import { pagesAsIntervals } from './pages';
import type { PageInterval } from './pages';
import { append, count, splitByDay, stoppedClock } from './reading-clock';
import type { Moment, Stretch } from './reading-clock';

/** A page has to be on screen this long to count as read. Two pages side by side share the time. */
export const pageReadMs = 8000;
/** What is lost at most when the tab dies. */
export const checkpointMs = 30_000;

export type TrackerOptions = {
  now: () => Moment;
  timeZone: () => string;
  idleMs: () => number;
  save: (update: ReadingUpdate) => Promise<void>;
  /** After each write. Null when it went well. */
  onSaved: (error: unknown) => void;
};

/** Counts one open book. It knows nothing of the browser, so that tests can move its clock. */
export function createTracker(pageCount: number, { now, timeZone, idleMs, save, onSaved }: TrackerOptions) {
  let clock = stoppedClock;
  let pages: readonly number[] = [];
  let chapters: PageInterval[] | undefined;
  let stretches: Stretch[] = [];
  let read = new Set<number>();
  let savedAt = now().steady;
  let saving = Promise.resolve();
  let isGone = false;
  /** The chapters are stored with the pages, so they have to be stored again after those were deleted. */
  let knownChapters: PageInterval[] | undefined;
  let areChaptersLost = false;
  let deletions = 0;
  const shownFor = new Map<number, number>();

  function addPageTime(ms: number) {
    for (const page of pages) {
      const before = shownFor.get(page) ?? 0;
      const after = before + ms / pages.length;
      shownFor.set(page, after);
      if (before < pageReadMs && after >= pageReadMs) read.add(page);
    }
  }

  async function write() {
    if (isGone || (stretches.length === 0 && read.size === 0 && !chapters)) return;
    if (areChaptersLost) chapters ??= knownChapters;
    areChaptersLost = false;
    const before = deletions;
    const [ownStretches, ownPages, ownChapters] = [stretches, read, chapters];
    [stretches, read, chapters] = [[], new Set(), undefined];
    try {
      await save({
        stretches: ownStretches.flatMap((stretch) => splitByDay(stretch, timeZone())),
        pages: pagesAsIntervals(ownPages), pageCount, ...(ownChapters && { chapters: ownChapters }),
      });
      onSaved(null);
    } catch (error) {
      isGone = error instanceof StorageError && error.code === 'deleted';
      // Kept for the next try, unless the reader has deleted it in the meantime.
      if (before === deletions) {
        stretches = [...ownStretches, ...stretches];
        read = new Set([...ownPages, ...read]);
      }
      chapters ??= ownChapters;
      onSaved(error);
    }
  }

  /** One write at a time, so a failed one goes back in order. */
  function flush() {
    savedAt = now().steady;
    saving = saving.then(write);
    return saving;
  }

  function beat() {
    if (!clock.last) return;
    const counted = count(clock, now(), idleMs());
    clock = counted.clock;
    if (!counted.read) return;
    stretches = append(stretches, counted.read);
    addPageTime(counted.read.to - counted.read.from);
    if (now().steady - savedAt >= checkpointMs) void flush();
  }

  return {
    beat,
    flush,
    isRunning: () => clock.last !== null,
    /** Begins to count. Opening or coming back to a book is a use of it. */
    start() {
      const moment = now();
      clock = { last: moment, usedAt: moment.steady };
    },
    /** `isLost` leaves out the time since the last beat, because another tab may have it. */
    stop(isLost = false) {
      if (!isLost) beat();
      clock = stoppedClock;
      return flush();
    },
    /** A touch, a key or a scroll. */
    use() {
      beat();
      if (clock.last) clock = { ...clock, usedAt: now().steady };
    },
    setPages(next: readonly number[]) {
      beat();
      pages = [...new Set(next)];
    },
    setChapters(next: PageInterval[]) {
      chapters = next;
      knownChapters = next;
    },
    /** The history of the book was deleted. What is not written yet belongs to it, and reading counts from now. */
    forget() {
      deletions += 1;
      [stretches, read] = [[], new Set()];
      shownFor.clear();
      areChaptersLost = knownChapters !== undefined;
      if (clock.last) clock = { ...clock, last: now() };
    },
  };
}

export type Tracker = ReturnType<typeof createTracker>;
