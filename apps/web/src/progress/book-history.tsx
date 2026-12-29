import { bookHash } from '../route';
import { DeleteHistory } from './delete-history';
import type { BookStats } from './stats';
import { duration, texts } from './texts';

export function BookHistory({ books, onDelete }: { books: readonly BookStats[]; onDelete: (book: BookStats) => Promise<boolean> }) {
  return (
    <ul className="stats-books">
      {books.map((book) => {
        const { bookId, title, status, isChosen, progress, chapters, ms, sessions } = book;
        return (
          <li key={bookId}>
            <div className="stats-book-title">
              <h4><a href={bookHash(bookId)}>{title}</a></h4>
              <span className="stats-status">{texts.status[status]}{isChosen && <small> ({texts.chosen})</small>}</span>
            </div>
            <div className="stats-progress">
              <progress max={100} value={progress.percent} aria-label={texts.progressOf(title)} />
              <span aria-hidden="true">{texts.percent(progress.percent)}</span>
            </div>
            <ul className="stats-facts">
              <li>{progress.pagesRead > 0 ? texts.pagesRead(progress.pagesRead, progress.pageCount) : texts.noPages}</li>
              {chapters.total > 1 && <li>{texts.chaptersRead(chapters.read, chapters.total)}</li>}
              <li>{ms > 0 ? duration(ms) : texts.noTime}</li>
              {sessions > 0 && <li>{texts.sessionCount(sessions)}</li>}
            </ul>
            {(sessions > 0 || progress.pagesRead > 0) && (
              <DeleteHistory
                label={texts.deleteBook} name={texts.deleteBookOf(title)} question={texts.confirmBook(title)}
                onDelete={() => onDelete(book)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
