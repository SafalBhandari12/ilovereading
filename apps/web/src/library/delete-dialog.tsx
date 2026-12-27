import { useEffect, useState } from 'react';
import { libraryChanged } from '../storage/activity';
import { countContents } from '../storage/details';
import type { BookContents } from '../storage/details';
import { formatBytes } from '../storage/format';
import { deleteBook } from '../storage/recover';
import { Dialog } from './dialog';
import { forgetImported } from './import-queue';
import { say, sayFailure } from './notice';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

/** Asks before a book goes, and says what goes with it. */
export function DeleteDialog({ book: { id, book, title }, onClose, onDeleted }: {
  book: ShelfBook;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [contents, setContents] = useState<BookContents>();
  const [isDeleting, setIsDeleting] = useState(false);
  useEffect(() => { countContents(id).then(setContents, () => undefined); }, [id]);

  async function confirm() {
    setIsDeleting(true);
    try {
      await deleteBook(book);
      forgetImported(id);
      onDeleted();
      say(texts.deleted(title));
    } catch (error) {
      onClose();
      sayFailure(error, title);
    }
    libraryChanged();
  }

  const lines = [
    texts.deleteFile(formatBytes(book.size)),
    contents?.highlights && texts.deleteHighlights(contents.highlights),
    contents?.bookmarks && texts.deleteBookmarks(contents.bookmarks),
    contents?.corrections && texts.deleteCorrections(contents.corrections),
    contents?.sessions && texts.deleteHistory(contents.sessions),
    texts.deleteRest,
  ].filter((line): line is string => Boolean(line));
  return (
    <Dialog title={texts.deleteTitle} describedBy="library-delete" onClose={onClose}>
      <div id="library-delete">
        <p>{texts.deleteText(title)}</p>
        <p>{texts.deleteList}</p>
        <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      <div className="library-dialog-end">
        <button type="button" autoFocus onClick={onClose}>{texts.keep}</button>
        <button type="button" className="primary danger" disabled={isDeleting} onClick={() => void confirm()}>{texts.deleteBook}</button>
      </div>
    </Dialog>
  );
}
