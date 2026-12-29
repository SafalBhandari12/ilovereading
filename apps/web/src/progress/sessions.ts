import type { ReadingSession } from '../storage/library-records';
import type { DatedStretch } from './reading-clock';

/** Looking something up or answering the door does not begin a new session. */
export const longestPauseMs = 10 * 60_000;

/** Rounding can make one stretch begin a moment before the last one ended. */
const toleranceMs = 100;

/** The session a stretch goes on with. None after a long pause, a new day, or a clock that was moved back. */
export function sessionFor(sessions: readonly ReadingSession[], { from, localDate, timeZone }: DatedStretch): ReadingSession | undefined {
  return sessions.find((session) => session.localDate === localDate && session.timeZone === timeZone
    && from >= session.endedAt - toleranceMs && from - session.endedAt <= longestPauseMs);
}

export const continued = (session: ReadingSession, { from, to }: DatedStretch): ReadingSession => (
  { ...session, endedAt: Math.max(session.endedAt, Math.round(to)), activeMs: session.activeMs + Math.round(to - from) }
);

export const begun = (id: string, bookId: string, { from, to, localDate, timeZone }: DatedStretch): ReadingSession => (
  { id, bookId, startedAt: Math.round(from), endedAt: Math.round(to), activeMs: Math.round(to - from), localDate, timeZone }
);
