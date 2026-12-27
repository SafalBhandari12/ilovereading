/** A day as YYYY-MM-DD. */
export type Day = string;

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string) {
  const known = formats.get(timeZone);
  if (known) return known;
  const format = new Intl.DateTimeFormat('en-US', { timeZone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' });
  formats.set(timeZone, format);
  return format;
}

/** The date on a calendar in that time zone. */
export function dayOf(at: number, timeZone: string): Day {
  const parts = Object.fromEntries(formatFor(timeZone).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${parts.year!.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

export const currentTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const longestDayMs = 26 * 3_600_000;

/**
 * The first moment of the next day. Found by asking the calendar, because a day can have 23 or 25
 * hours and need not begin at 00:00.
 */
export function nextDayStart(at: number, timeZone: string): number {
  const today = dayOf(at, timeZone);
  let [before, after] = [at, at + longestDayMs];
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (dayOf(middle, timeZone) === today) before = middle;
    else after = middle;
  }
  return after;
}

/** Moves on the calendar only, so changes of the clock play no part. */
export function addDays(day: Day, count: number): Day {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** `firstWeekday` is 1 for Monday to 7 for Sunday. */
export function weekStart(day: Day, firstWeekday: number): Day {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  return addDays(day, -((weekday - firstWeekday + 7) % 7));
}

/** What the language of the browser says. Monday where the browser does not know. */
export function firstWeekday(language: string): number {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  } catch {
    return 1;
  }
}
