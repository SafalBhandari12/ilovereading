import { memo } from 'react';
import { bookHash, detailsHash } from '../route';
import { Icon } from '../shell/icons';
import { changeDetails } from '../storage/details';
import { Cover } from './cover';
import { sayFailure } from './notice';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

export type ItemProps = {
  book: ShelfBook;
  view: 'grid' | 'list';
  /** One short line under the title. */
  note: string | null;
  isProblem: boolean;
  /** Null when books are not being selected. */
  isSelected: boolean | null;
  onSelect: (id: string) => void;
};

function toggleFavorite({ id, isFavorite, title }: ShelfBook) {
  changeDetails(id, { isFavorite: !isFavorite }).catch((error: unknown) => sayFailure(error, title));
}

/** One book in the grid or in the list. Its title is the link, and the link covers the whole item. */
export const BookItem = memo(function BookItem({ book, view, note, isProblem, isSelected, onSelect }: ItemProps) {
  const { id, title, author, progress, isFavorite, status, details } = book;
  const isBegun = progress.percent > 0 && status !== 'finished';
  const words = status === 'finished' ? texts.status.finished : isBegun ? texts.percentRead(progress.percent) : null;
  return (
    <li className="library-book" data-view={view} data-selected={isSelected || undefined}>
      <div className="library-book-cover">
        <Cover bookId={id} coverId={details?.coverId ?? null} title={title} author={author} />
        {isBegun && view === 'grid' && <span className="library-bar" aria-hidden="true"><span style={{ inlineSize: `${progress.percent}%` }} /></span>}
        {isSelected !== null && (
          <input type="checkbox" checked={isSelected} aria-label={texts.selectBook(title)} onChange={() => onSelect(id)} />
        )}
      </div>
      <div className="library-book-text">
        <h3 dir="auto">{isSelected === null ? <a href={bookHash(id)} title={title}>{title}</a> : <span title={title}>{title}</span>}</h3>
        {author && <p className="library-book-author" dir="auto" title={author}>{author}</p>}
        {words && <p className="library-book-state">{words}</p>}
        {note && <p className="library-book-note" data-tone={isProblem ? 'problem' : undefined}>{isProblem && <Icon name="warning" />}{note}</p>}
      </div>
      {isSelected === null && (
        <div className="library-book-actions">
          <button
            type="button" className="library-icon-button" aria-pressed={isFavorite}
            aria-label={isFavorite ? texts.removeFavorite(title) : texts.addFavorite(title)} onClick={() => toggleFavorite(book)}
          >
            <Icon name="heart" isFilled={isFavorite} />
          </button>
          <a className="library-icon-button" href={detailsHash(id)} aria-label={texts.detailsOf(title)} title={texts.details}><Icon name="more" /></a>
        </div>
      )}
    </li>
  );
});
