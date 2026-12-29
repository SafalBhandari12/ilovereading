import { bookHash } from '../route';
import { Cover } from './cover';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

/** The books last read, with the way back to the page. */
export function ContinueShelf({ books }: { books: readonly ShelfBook[] }) {
  return (
    <section className="library-continue" aria-labelledby="library-continue">
      <h2 id="library-continue">{texts.continueReading}</h2>
      <ul>
        {books.map(({ id, title, author, details, progress, lastPage, book }) => (
          <li key={id}>
            <Cover bookId={id} coverId={details?.coverId ?? null} title={title} author={author} />
            <div>
              <h3 dir="auto"><a href={bookHash(id)} title={title}>{title}</a></h3>
              {author && <p className="library-book-author" dir="auto">{author}</p>}
              {lastPage !== null && book.pageCount !== null && <p>{texts.lastPage(lastPage + 1, book.pageCount)}</p>}
              <span className="library-bar" aria-hidden="true"><span style={{ inlineSize: `${progress.percent}%` }} /></span>
              <p>{texts.percentRead(progress.percent)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
