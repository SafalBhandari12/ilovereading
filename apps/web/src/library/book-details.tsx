import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bookHash } from '../route';
import { Icon } from '../shell/icons';
import { getActivity, showMessage, subscribe } from '../storage/activity';
import { CheckStatus } from '../storage/check-status';
import { changeDetails } from '../storage/details';
import { useBackground } from './background-work';
import { CoverEditor, DetailsForm, GroupChips, StatusChoice } from './details-edit';
import { FileSection, TextSection } from './details-file';
import { Cover } from './cover';
import { DeleteDialog } from './delete-dialog';
import { ImportPanel } from './import-panel';
import { leaveDeleted } from './list-place';
import { sayFailure } from './notice';
import { texts } from './texts';
import type { Library } from './use-library';

/** Everything about one book, and everything that can be done with it. */
export function BookDetailsPage({ id, library }: { id: string; library: Extract<Library, { state: 'ready' }> }) {
  const { books, collections, tags, health } = library;
  const activity = useSyncExternalStore(subscribe, getActivity);
  const background = useBackground();
  const heading = useRef<HTMLHeadingElement>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const shelfBook = books.find((book) => book.id === id);

  // The link that led here is gone.
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  // What was found out about another book does not belong here.
  useEffect(() => { if (!getActivity().checking) showMessage(null); }, []);

  const back = <a className="library-back" href="#library"><Icon name="back" />{texts.back}</a>;
  if (!shelfBook) {
    return <div className="library">{back}<div className="library-empty"><h2 ref={heading} tabIndex={-1}>{texts.notFound}</h2></div></div>;
  }
  const { title, author, details, isFavorite, progress, lastPage, book } = shelfBook;
  const fileHealth = health.get(id);
  const isThere = fileHealth !== 'missing' && fileHealth !== 'damaged' && !book.damaged;
  return (
    <div className="library library-details">
      {back}
      <div className="library-details-side">
        <Cover bookId={id} coverId={details?.coverId ?? null} title={title} author={author} />
        <CoverEditor book={shelfBook} />
      </div>
      <div className="library-details-main">
        <header>
          <h2 ref={heading} tabIndex={-1} dir="auto">{title}</h2>
          <p className="library-muted" dir="auto">{author ?? texts.unknownAuthor}</p>
          {progress.percent > 0 && <span className="library-bar" aria-hidden="true"><span style={{ inlineSize: `${progress.percent}%` }} /></span>}
          <p>
            {[
              texts.percentRead(progress.percent), lastPage !== null && book.pageCount !== null && texts.lastPage(lastPage + 1, book.pageCount),
            ].filter(Boolean).join(' · ')}
          </p>
          <div className="controls">
            {isThere && <a className="button library-read" href={bookHash(id)} aria-label={texts.openBook(title)}>{texts.read}</a>}
            <button
              type="button" aria-pressed={isFavorite}
              onClick={() => { changeDetails(id, { isFavorite: !isFavorite }).catch((error: unknown) => sayFailure(error, title)); }}
            >
              <Icon name="heart" isFilled={isFavorite} />{texts.favorite}
            </button>
          </div>
        </header>
        <ImportPanel />
        <CheckStatus {...activity} />
        <DetailsForm book={shelfBook} />
        <StatusChoice book={shelfBook} />
        <GroupChips kind="collection" book={shelfBook} groups={collections} />
        <GroupChips kind="tag" book={shelfBook} groups={tags} />
        <TextSection book={shelfBook} background={background} isThere={isThere} />
        <FileSection book={shelfBook} health={fileHealth} activity={activity} />
        <section>
          <button type="button" className="danger" onClick={() => setIsDeleting(true)}>{texts.deleteBook}</button>
        </section>
      </div>
      {isDeleting && (
        <DeleteDialog book={shelfBook} onClose={() => setIsDeleting(false)} onDeleted={() => { leaveDeleted(id); window.location.hash = 'library'; }} />
      )}
    </div>
  );
}
