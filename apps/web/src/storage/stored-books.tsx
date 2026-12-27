import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import { useKeepFocus } from '../keep-focus';
import { removeBook, startCheck } from './activity';
import type { Activity } from './activity';
import { isReadable, isUpToDate } from './book-pages';
import { explain } from './errors';
import { formatBytes, formatCount, plural } from './format';
import type { StoredBook } from './library-db';
import { countAnnotations } from './reading';
import { listLibrary } from './recover';
import type { LibraryEntry, Recovery } from './recover';
import { StorageUse } from './storage-use';
import './storage.css';

/** The books on this device, with what can be done about each file. The full library comes later. */
export function StoredBooks({ activity, onOpen }: {
  activity: Activity;
  /** `retry` also reads pages again that failed before. */
  onOpen: (book: StoredBook, retry: boolean) => void;
}) {
  const { copying, revision } = activity;
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [entries, setEntries] = useState<LibraryEntry[] | 'failed'>();
  const [toDelete, setToDelete] = useState<StoredBook>();
  useKeepFocus(panel);

  useEffect(() => {
    let active = true;
    listLibrary().then(
      (listed) => { if (active) setEntries(listed); },
      () => { if (active) setEntries('failed'); },
    );
    return () => { active = false; };
  }, [revision]);

  return (
    <section ref={panel} className="storage" aria-labelledby="stored-books">
      <h2 id="stored-books" ref={heading} tabIndex={-1}>Books on this device</h2>
      {!entries && <p>Looking for stored books…</p>}
      {entries === 'failed' && <p role="alert">The stored books could not be listed. Reload to try again.</p>}
      {Array.isArray(entries) && entries.length === 0 && !copying && (
        <p className="storage-muted">No books are stored yet.</p>
      )}
      {Array.isArray(entries) && entries.length > 0 && (
        <ul className="storage-list" aria-label="Stored books">
          {entries.map((entry) => (
            <BookItem
              key={entry.book.id} entry={entry} activity={activity}
              onOpen={(retry) => onOpen(entry.book, retry)} onDelete={() => setToDelete(entry.book)}
            />
          ))}
        </ul>
      )}
      {toDelete && (
        <DeleteDialog
          book={toDelete}
          onCancel={() => setToDelete(undefined)}
          onConfirm={() => {
            setToDelete(undefined);
            void removeBook(toDelete);
            heading.current?.focus();
          }}
        />
      )}
      <StorageUse revision={revision} />
    </section>
  );
}

const isStored = ({ health }: LibraryEntry) => health === 'ok' || health === 'unknown';

function lastingProblem({ book, health }: LibraryEntry) {
  if (health === 'unknown') return 'The browser could not look up the stored copy. Reload to try again.';
  if (health !== 'ok') return explain(health, displayName(book.name));
  return book.problem === 'unreadable-pdf' ? explain(book.problem, displayName(book.name)) : null;
}

function textStatus(book: StoredBook) {
  const { pageCount, text } = book;
  if (pageCount === null || book.problem === 'unreadable-pdf') return null;
  if (isReadable(book)) {
    return isUpToDate(book) ? 'Ready to read as a book.' : 'Ready to read as a book. Its text is improved when you open it.';
  }
  if (text.savedPages === 0) return 'Its text is prepared when you open it.';
  return `Text prepared for ${formatCount(text.savedPages)} of ${plural(pageCount, 'page')}. It goes on when you open the book.`;
}

function BookItem({ entry, activity: { message, copying }, onOpen, onDelete }: {
  entry: LibraryEntry;
  activity: Activity;
  onOpen: (retry: boolean) => void;
  onDelete: () => void;
}) {
  const { book } = entry;
  const labelId = `book-${book.id}`;
  const newProblem = message?.tone === 'error' && message.bookId === book.id ? message.text : null;
  const problem = newProblem ?? lastingProblem(entry);
  const failed = book.text.failedPages.length;
  return (
    <li>
      <h3 id={labelId} tabIndex={-1}>{displayName(book.name)}</h3>
      <p className="storage-muted">
        {formatBytes(book.size)}{book.pageCount !== null && `, ${plural(book.pageCount, 'page')}`}
      </p>
      {problem && <p className="storage-error" role={newProblem ? 'alert' : undefined}>{problem}</p>}
      {isStored(entry) && textStatus(book) && <p>{textStatus(book)}</p>}
      {isStored(entry) && failed > 0 && <p>{plural(failed, 'page')} could not be read.</p>}
      {book.problem === 'password' && <p>{explain('password', '')}</p>}
      <div className="controls" role="group" aria-labelledby={labelId}>
        {isStored(entry) && (
          <button key="open" type="button" onClick={() => onOpen(false)}>{book.problem === 'unreadable-pdf' ? 'Try again' : 'Open'}</button>
        )}
        {isStored(entry) && failed > 0 && (
          <button key="retry" type="button" onClick={() => onOpen(true)}>Read {failed === 1 ? 'that page' : 'those pages'} again</button>
        )}
        {isStored(entry) && (
          <ActionButton key="check" disabled={copying !== null} onClick={() => void startCheck(book)}>Check file</ActionButton>
        )}
        <ActionButton key="delete" className="danger" onClick={onDelete}>Delete</ActionButton>
      </div>
    </li>
  );
}

function DeleteDialog({ book, onCancel, onConfirm }: {
  book: StoredBook;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [highlights, setHighlights] = useState(0);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { countAnnotations(book.id).then(setHighlights, () => undefined); }, [book.id]);
  return (
    <dialog ref={dialog} className="storage-dialog" aria-labelledby="delete-title" aria-describedby="delete-text" onClose={onCancel}>
      <h3 id="delete-title">Delete this book?</h3>
      <p id="delete-text">
        The stored copy of {displayName(book.name)}, its prepared text, your place in it
        {highlights > 0 ? ` and your ${plural(highlights, 'highlight')}` : ' and any highlights'} will
        be removed from this browser. This cannot be undone. Your original file is not affected.
      </p>
      <div className="controls">
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>Keep book</button>
        <button type="button" className="primary danger" onClick={onConfirm}>Delete book</button>
      </div>
    </dialog>
  );
}

export function RecoveryNotice({ recovery, onDismiss }: { recovery: Recovery; onDismiss: () => void }) {
  if (recovery.discarded.length + recovery.finished.length === 0) return null;
  return (
    <div className="storage-notice" role="status">
      {recovery.discarded.map((name, index) => (
        <p key={`d${index}`}>Adding {displayName(name)} was interrupted, so the partial copy was removed. Add it again to store it.</p>
      ))}
      {recovery.finished.map((name, index) => (
        <p key={`f${index}`}>Adding {displayName(name)} was interrupted at the last step. It is now stored.</p>
      ))}
      <button type="button" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
