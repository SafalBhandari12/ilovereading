import { useState } from 'react';
import type { ReadingSession } from '../storage/library-records';
import type { BookLabel } from '../storage/reading-books';
import { duration, texts } from './texts';

const pageSize = 10;

/** In the time zone the session was read in, so an evening stays an evening after a journey. */
function timeRange({ startedAt, endedAt, timeZone }: ReadingSession) {
  const format = new Intl.DateTimeFormat(undefined, { timeZone, hour: 'numeric', minute: '2-digit' });
  return format.formatRange(startedAt, endedAt);
}

export function SessionList({ sessions, labels }: { sessions: readonly ReadingSession[]; labels: ReadonlyMap<string, BookLabel> }) {
  const [shown, setShown] = useState(pageSize);
  if (sessions.length === 0) return <p className="stats-muted">{texts.noSessions}</p>;
  return (
    <>
      <table className="stats-sessions">
        <thead><tr><th scope="col">{texts.when}</th><th scope="col">{texts.book}</th><th scope="col">{texts.time}</th></tr></thead>
        <tbody>
          {sessions.slice(0, shown).map((session) => (
            <tr key={session.id}>
              <th scope="row">{texts.shortDay(session.localDate)} <span>{timeRange(session)}</span></th>
              <td>{labels.get(session.bookId)?.title ?? texts.deletedBook}</td>
              <td>{duration(session.activeMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="stats-buttons">
        <p role="status" className="stats-muted">{texts.shownSessions(Math.min(shown, sessions.length), sessions.length)}</p>
        {shown < sessions.length && <button type="button" onClick={() => setShown(shown + pageSize)}>{texts.moreSessions}</button>}
      </div>
    </>
  );
}
