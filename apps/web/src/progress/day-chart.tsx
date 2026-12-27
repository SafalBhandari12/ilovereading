import { useState } from 'react';
import { chartScale } from './stats';
import type { DayTotal } from './stats';
import { duration, texts } from './texts';

/** One bar per day. The numbers are also in a table, for everybody who cannot see or point at a bar. */
export function DayChart({ days }: { days: readonly DayTotal[] }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const longest = Math.max(...days.map(({ ms }) => ms));
  const total = days.reduce((sum, { ms }) => sum + ms, 0);
  const { stepMinutes, topMinutes } = chartScale(longest);
  const marks = Array.from({ length: topMinutes / stepMinutes + 1 }, (_, index) => index * stepMinutes);
  const shown = days.find(({ day }) => day === pointed);
  const middle = Math.floor((days.length - 1) / 2);

  return (
    <>
      {total === 0 ? <p className="stats-muted">{texts.noneInRange(days.length)}</p> : (
        <figure className="stats-chart" onPointerLeave={() => setPointed(null)}>
          <p className="stats-readout" aria-hidden="true">
            {shown && <><strong>{duration(shown.ms)}</strong> {texts.longDay(shown.day)}</>}
          </p>
          <div className="stats-plot" role="img" aria-label={texts.chart(days.length, duration(total))}>
            <div className="stats-scale">
              {marks.map((minutes) => (
                <span key={minutes} style={{ insetBlockEnd: `${(minutes / topMinutes) * 100}%` }}><span>{texts.scaleMark(minutes)}</span></span>
              ))}
            </div>
            <div className="stats-bars" data-many={days.length > 40 || undefined}>
              {days.map(({ day, ms }) => (
                <div key={day} data-pointed={day === pointed || undefined} onPointerEnter={() => setPointed(day)} onPointerDown={() => setPointed(day)}>
                  {ms > 0 && <span style={{ blockSize: `max(2px, ${(ms / 60_000 / topMinutes) * 100}%)` }} />}
                </div>
              ))}
            </div>
            <div className="stats-days">
              <span>{texts.shortDay(days[0]!.day)}</span>
              <span className="stats-middle-day" style={{ insetInlineStart: `${((middle + .5) / days.length) * 100}%` }}>{texts.shortDay(days[middle]!.day)}</span>
              <span>{texts.shortDay(days.at(-1)!.day)}</span>
            </div>
          </div>
        </figure>
      )}
      {total > 0 && (
        <details className="stats-details">
          <summary>{texts.asTable}</summary>
          <table>
            <thead><tr><th scope="col">{texts.day}</th><th scope="col">{texts.time}</th></tr></thead>
            <tbody>
              {[...days].reverse().map(({ day, ms }) => (
                <tr key={day}><th scope="row">{texts.longDay(day)}</th><td>{duration(ms)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}
