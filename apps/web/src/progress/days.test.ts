import { describe, expect, it } from 'vitest';
import { addDays, dayOf, firstWeekday, nextDayStart, weekStart } from './days';

const at = (iso: string) => Date.parse(iso);
const hours = (from: number, to: number) => (to - from) / 3_600_000;

describe('days', () => {
  it('uses the calendar of the time zone', () => {
    expect(dayOf(at('2026-12-26T18:30:00Z'), 'Asia/Kathmandu')).toBe('2026-12-27');
    expect(dayOf(at('2026-12-26T18:30:00Z'), 'America/New_York')).toBe('2026-12-26');
  });

  it('finds midnight in a zone with an odd offset', () => {
    expect(nextDayStart(at('2026-12-26T10:00:00Z'), 'Asia/Kathmandu')).toBe(at('2026-12-26T18:15:00Z'));
  });

  it('knows that a day can have 23 or 25 hours', () => {
    const spring = at('2026-03-29T00:00:00+01:00');
    expect(hours(spring, nextDayStart(spring, 'Europe/Berlin'))).toBe(23);
    const autumn = at('2026-10-25T00:00:00+02:00');
    expect(hours(autumn, nextDayStart(autumn, 'Europe/Berlin'))).toBe(25);
  });

  it('copes with a day that does not begin at midnight', () => {
    // In Beirut the clocks go from 23:59 to 01:00.
    const evening = at('2026-03-28T22:00:00+02:00');
    const next = nextDayStart(evening, 'Asia/Beirut');
    expect(hours(evening, next)).toBe(2);
    expect(dayOf(next, 'Asia/Beirut')).toBe('2026-03-29');
  });

  it('counts days over months, years and changes of the clock', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
  });

  it('begins the week where the language does', () => {
    // 27 December 2026 is a Sunday.
    expect(weekStart('2026-12-27', 1)).toBe('2026-12-21');
    expect(weekStart('2026-12-27', 7)).toBe('2026-12-27');
    expect(weekStart('2027-01-02', 1)).toBe('2026-12-28');
    expect(firstWeekday('not a language!')).toBe(1);
  });
});
