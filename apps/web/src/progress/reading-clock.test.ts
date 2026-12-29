import { describe, expect, it } from 'vitest';
import type { ReadingSession } from '../storage/library-records';
import { append, beatMs, count, splitByDay, stoppedClock } from './reading-clock';
import type { Moment, ReadingClock, Stretch } from './reading-clock';
import { begun, continued, longestPauseMs, sessionFor } from './sessions';

const idleMs = 5 * 60_000;
const noon = Date.parse('2026-12-26T12:00:00Z');
const moment = (steady: number, wall = noon + steady): Moment => ({ steady, wall });
const running = (usedAt = 0): ReadingClock => ({ last: moment(0), usedAt });

describe('counting', () => {
  it('does not count before it was started', () => {
    expect(count(stoppedClock, moment(5000), idleMs).read).toBeNull();
  });

  it('counts what passed since the last time', () => {
    expect(count(running(), moment(5000), idleMs).read).toEqual({ from: noon, to: noon + 5000 });
  });

  it('stops at the end of the idle time, in the middle of a beat', () => {
    const clock: ReadingClock = { last: moment(idleMs - 2000), usedAt: 0 };
    expect(count(clock, moment(idleMs + 3000), idleMs).read).toEqual({ from: noon + idleMs - 2000, to: noon + idleMs });
    expect(count({ last: moment(idleMs + 3000), usedAt: 0 }, moment(idleMs + 8000), idleMs).read).toBeNull();
  });

  it('counts nothing of a sleep and waits for a touch', () => {
    const slept = count(running(), moment(8 * 3_600_000), idleMs);
    expect(slept.read).toBeNull();
    expect(count(slept.clock, moment(8 * 3_600_000 + 5000), idleMs).read).toBeNull();
  });

  it('notices a sleep during which the steady clock stood still', () => {
    const slept = count(running(), moment(5000, noon + 3_600_000), idleMs);
    expect(slept.read).toBeNull();
    expect(slept.clock.usedAt).toBe(-Infinity);
  });

  it('counts right when the clock is moved back', () => {
    const { read } = count(running(), moment(5000, noon - 3_600_000), idleMs);
    expect(read!.to - read!.from).toBe(5000);
    expect(read!.to).toBe(noon - 3_600_000);
  });
});

describe('stretches', () => {
  it('grow while nothing lies between them', () => {
    const joined = [0, 1, 2].reduce<Stretch[]>((all, beat) => append(all, { from: noon + beat * beatMs + 0.4, to: noon + (beat + 1) * beatMs }), []);
    expect(joined).toHaveLength(1);
  });

  it('stay apart over a pause and when the clock moved back', () => {
    const first = [{ from: noon, to: noon + 5000 }];
    expect(append(first, { from: noon + 60_000, to: noon + 65_000 })).toHaveLength(2);
    expect(append(first, { from: noon - 60_000, to: noon - 55_000 })).toHaveLength(2);
  });

  it('are cut at midnight of the time zone', () => {
    const midnight = Date.parse('2026-12-27T00:00:00+05:45');
    expect(splitByDay({ from: midnight - 60_000, to: midnight + 120_000 }, 'Asia/Kathmandu')).toEqual([
      { from: midnight - 60_000, to: midnight, localDate: '2026-12-26', timeZone: 'Asia/Kathmandu' },
      { from: midnight, to: midnight + 120_000, localDate: '2026-12-27', timeZone: 'Asia/Kathmandu' },
    ]);
    expect(splitByDay({ from: midnight - 60_000, to: midnight }, 'Asia/Kathmandu')).toHaveLength(1);
  });

  it('keep their length in the hour that comes twice', () => {
    // From 02:30 summer time to 02:30 winter time in Berlin is one hour, on one day.
    const from = Date.parse('2026-10-25T02:30:00+02:00');
    const parts = splitByDay({ from, to: Date.parse('2026-10-25T02:30:00+01:00') }, 'Europe/Berlin');
    expect(parts.map(({ from, to }) => to - from)).toEqual([3_600_000]);
  });
});

describe('sessions', () => {
  const zone = 'Europe/Berlin';
  const stretch = (from: number, to: number, localDate = '2026-12-26', timeZone = zone) => ({ from, to, localDate, timeZone });
  const session: ReadingSession = begun('a', 'book', stretch(noon, noon + 60_000));

  it('go on after a short pause without counting it', () => {
    const next = stretch(noon + 180_000, noon + 200_000);
    expect(sessionFor([session], next)).toBe(session);
    expect(continued(session, next)).toMatchObject({ startedAt: noon, endedAt: noon + 200_000, activeMs: 80_000 });
  });

  it('end with a long pause, a new day or another time zone', () => {
    const late = noon + 60_000 + longestPauseMs + 1;
    expect(sessionFor([session], stretch(late, late + 1000))).toBeUndefined();
    expect(sessionFor([session], stretch(noon + 61_000, noon + 62_000, '2026-12-27'))).toBeUndefined();
    expect(sessionFor([session], stretch(noon + 61_000, noon + 62_000, '2026-12-26', 'UTC'))).toBeUndefined();
  });

  it('begin anew when the clock was moved back into one of them', () => {
    const back = stretch(noon + 30_000, noon + 40_000);
    expect(sessionFor([session], back)).toBeUndefined();
    const second = begun('b', 'book', back);
    expect(sessionFor([session, second], stretch(noon + 40_000, noon + 45_000))).toBe(second);
  });
});
