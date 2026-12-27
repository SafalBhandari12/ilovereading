import { useMemo, useRef, useState } from 'react';
import { useKeepFocus } from '../keep-focus';
import { deleteHistory } from '../storage/sessions';
import { BookHistory } from './book-history';
import { DayChart } from './day-chart';
import { firstWeekday } from './days';
import { DeleteHistory } from './delete-history';
import { IdleSetting } from './idle-setting';
import { SessionList } from './session-list';
import { booksWithHistory, lastDays, overview, totalsByDay } from './stats';
import './stats.css';
import { duration, texts } from './texts';
import { useHistory, useToday } from './use-history';
import type { History } from './use-history';

const ranges = [14, 30, 90] as const;

export default function StatsView() {
  const { history, hasFailed, load } = useHistory();
  const [message, setMessage] = useState('');
  const root = useRef<HTMLElement>(null);
  useKeepFocus(root);

  const remove = async (bookId: string | null, done: string) => {
    setMessage('');
    try {
      await deleteHistory(bookId);
      await load();
      setMessage(done);
      return true;
    } catch {
      setMessage(texts.deleteFailed);
      return false;
    }
  };

  return (
    <section ref={root} className="stats" aria-labelledby="stats-title">
      <h2 id="stats-title" tabIndex={-1}>{texts.title}</h2>
      <p className="stats-muted">{texts.intro}</p>
      <p role="status">{message}</p>
      {hasFailed && (
        <div role="alert" className="stats-buttons"><p>{texts.loadFailed}</p><button type="button" onClick={() => void load()}>{texts.tryAgain}</button></div>
      )}
      {!history && !hasFailed && <p role="status">{texts.loading}</p>}
      {history && <Statistics history={history} onRemove={remove} />}
      <details className="stats-details stats-how">
        <summary>{texts.howTitle}</summary>
        <ul>{texts.how.map((line) => <li key={line}>{line}</li>)}</ul>
        <IdleSetting />
      </details>
    </section>
  );
}

function Statistics({ history, onRemove }: { history: History; onRemove: (bookId: string | null, done: string) => Promise<boolean> }) {
  const { labels, sessions, coverage } = history;
  const today = useToday();
  const [range, setRange] = useState<number>(ranges[0]);
  const totals = useMemo(() => totalsByDay(sessions), [sessions]);
  const books = useMemo(() => booksWithHistory(labels, sessions, coverage), [labels, sessions, coverage]);
  const sums = overview(totals, today, firstWeekday(navigator.language));
  const finished = books.filter(({ status }) => status === 'finished');
  const others = books.filter(({ status }) => status !== 'finished');

  if (books.length === 0) {
    return (
      <div className="stats-empty">
        <h3>{texts.emptyTitle}</h3>
        <p>{texts.empty}</p>
        <p><a href="#library">{texts.toLibrary}</a></p>
      </div>
    );
  }
  const removeBook = ({ bookId, title }: { bookId: string; title: string }) => onRemove(bookId, texts.deletedBookHistory(title));
  return (
    <>
      <dl className="stats-tiles">
        <div><dt>{texts.today}</dt><dd>{duration(sums.today)}</dd></div>
        <div><dt>{texts.week}</dt><dd>{duration(sums.week)}</dd></div>
        <div><dt>{texts.all}</dt><dd>{duration(sums.all)} {sums.days > 0 && <small>{texts.daysRead(sums.days)}</small>}</dd></div>
      </dl>

      <section aria-labelledby="stats-history">
        <div className="stats-heading">
          <h3 id="stats-history">{texts.history}</h3>
          <select aria-label={texts.range} value={range} onChange={(event) => setRange(Number(event.target.value))}>
            {ranges.map((count) => <option key={count} value={count}>{texts.lastDays(count)}</option>)}
          </select>
        </div>
        <DayChart days={lastDays(totals, today, range)} />
      </section>

      {others.length > 0 && (
        <section aria-labelledby="stats-books">
          <h3 id="stats-books">{texts.books}</h3>
          <BookHistory books={others} onDelete={removeBook} />
        </section>
      )}
      <section aria-labelledby="stats-finished">
        <h3 id="stats-finished">{texts.finishedBooks}</h3>
        {finished.length > 0 ? <BookHistory books={finished} onDelete={removeBook} /> : <p className="stats-muted">{texts.noFinished}</p>}
      </section>
      <section aria-labelledby="stats-sessions">
        <h3 id="stats-sessions">{texts.sessions}</h3>
        <SessionList sessions={sessions} labels={labels} />
      </section>
      <DeleteHistory label={texts.deleteAll} question={texts.confirmAll} onDelete={() => onRemove(null, texts.deletedAll)} />
    </>
  );
}
