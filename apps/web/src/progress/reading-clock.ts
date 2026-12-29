import { dayOf, nextDayStart } from './days';
import type { Day } from './days';

/**
 * Two clocks. `steady` only ever moves forward and says how long something took. `wall` is the time of
 * day, which the user, the network or a time zone can move at any moment, so it is only for the diary.
 */
export type Moment = { steady: number; wall: number };

/** A stretch of reading without a pause, in wall time. */
export type Stretch = { from: number; to: number };

export type ReadingClock = {
  /** When the time was last counted. Null while nothing is counted. */
  last: Moment | null;
  /** Steady time of the last touch, key or scroll. */
  usedAt: number;
};

export const stoppedClock: ReadingClock = { last: null, usedAt: -Infinity };

/** The clock is read every few seconds. */
export const beatMs = 5000;
/** After a longer silence the page was frozen or the device slept, and nobody knows for how much of it. */
export const longestGapMs = 3 * beatMs;

/** Counts the time since the last call. It ends when nothing was touched for `idleMs`. */
export function count({ last, usedAt }: ReadingClock, now: Moment, idleMs: number): { clock: ReadingClock; read: Stretch | null } {
  if (!last) return { clock: { last: now, usedAt }, read: null };
  const passed = now.steady - last.steady;
  // On some systems the steady clock stands still during sleep, so the other one has to agree.
  const hasSlept = passed > longestGapMs || now.wall - last.wall - passed > longestGapMs;
  if (hasSlept) return { clock: { last: now, usedAt: -Infinity }, read: null };
  const counted = Math.min(passed, usedAt + idleMs - last.steady);
  const from = now.wall - passed;
  return { clock: { last: now, usedAt }, read: counted > 0 ? { from, to: from + counted } : null };
}

/** Adds a stretch and joins it with the last one when there is no pause between them. */
export function append(stretches: readonly Stretch[], next: Stretch): Stretch[] {
  const last = stretches.at(-1);
  // A change of the wall clock leaves a gap or an overlap, and then they stay apart.
  if (!last || Math.abs(next.from - last.to) > 50) return [...stretches, next];
  return [...stretches.slice(0, -1), { from: last.from, to: last.to + (next.to - next.from) }];
}

export type DatedStretch = Stretch & { localDate: Day; timeZone: string };

/** Cuts at midnight of the time zone, so each part belongs to one day. */
export function splitByDay({ from, to }: Stretch, timeZone: string): DatedStretch[] {
  const parts: DatedStretch[] = [];
  let start = from;
  while (dayOf(start, timeZone) !== dayOf(to, timeZone)) {
    const midnight = nextDayStart(start, timeZone);
    if (midnight >= to) break;
    parts.push({ from: start, to: midnight, localDate: dayOf(start, timeZone), timeZone });
    start = midnight;
  }
  return [...parts, { from: start, to, localDate: dayOf(start, timeZone), timeZone }];
}
