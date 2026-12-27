import { useCallback, useEffect, useRef, useState } from 'react';
import { onFileWanted, takeFile } from '../go-to';
import { bookHash, bookOf, viewOf } from '../route';
import { explain, toStorageError } from '../storage/errors';
import { getBook } from '../storage/journal';
import { useStorageStart } from '../storage/use-storage-start';
import { storedFile, temporaryFile } from './book-file';
import type { BookFile } from './book-file';
import { BookView, Problem } from './book-view';
import { ReaderState, useWholeWindow } from './reader-frame';
import { readerTexts as texts } from './reader-texts';
import './reader.css';
import './reader-shell.css';

type Book = { kind: 'stored'; id: string } | { kind: 'temporary'; file: BookFile };
type Shown = Book & { key: number };

const isReaderShown = () => viewOf(window.location.hash) === 'reader';

/** The open book. Books are chosen in the library, where this leads when there is none to show. */
export default function ReaderPanel() {
  const [shown, setShown] = useState<Shown | null>(() => {
    const id = bookOf(window.location.hash);
    return id ? { kind: 'stored', id, key: 0 } : null;
  });
  const [isCurrent, setIsCurrent] = useState(isReaderShown);
  const opened = useRef(shown);
  const steps = useRef(0);

  const show = useCallback((book: Book | null) => {
    steps.current += 1;
    const value = book && { ...book, key: steps.current };
    opened.current = value;
    setShown(value);
  }, []);

  useEffect(() => {
    // A file to read once has no address of its own. It has to be taken before the address is followed.
    const take = () => {
      const file = takeFile();
      if (file) show({ kind: 'temporary', file: temporaryFile(file) });
    };
    let wasReader = isReaderShown();
    const follow = () => {
      const isReader = isReaderShown();
      setIsCurrent(isReader);
      // The library is where books are closed. Behind every other view the open one waits.
      if (viewOf(window.location.hash) === 'library' && opened.current) show(null);
      const id = bookOf(window.location.hash);
      const openId = opened.current?.kind === 'stored' ? opened.current.id : null;
      if (isReader && id && id !== openId) show({ kind: 'stored', id });
      // The address of the reader alone comes back to the open book. Chosen again, it leads to all books.
      if (isReader && !id && openId && !wasReader) window.history.replaceState(null, '', bookHash(openId));
      // Replaced, or the way back in the browser would lead here again and again.
      else if (isReader && !id && (openId || !opened.current)) window.location.replace('#library');
      wasReader = isReader;
    };
    take();
    // The address may have changed between the first render and now.
    follow();
    window.addEventListener('hashchange', follow);
    const stopTaking = onFileWanted(take);
    return () => {
      window.removeEventListener('hashchange', follow);
      stopTaking();
    };
  }, [show]);

  // Such a book and its notes are only in this tab, so a restart has to wait. See findBlockers.
  const isTemporary = shown?.kind === 'temporary';
  useEffect(() => {
    if (!isTemporary) return;
    const { dataset } = document.documentElement;
    dataset.temporaryBook = '';
    return () => { delete dataset.temporaryBook; };
  }, [isTemporary]);

  /** The library closes the book, see above. So the way back in the browser leads to this book again. */
  function close() {
    window.location.hash = '#library';
  }

  if (!shown) return null;
  if (shown.kind === 'temporary') return <BookView key={shown.key} file={shown.file} isCurrent={isCurrent} onClose={close} onReplaced={close} />;
  return <StoredBookView key={shown.key} id={shown.id} isCurrent={isCurrent} onClose={close} onReplaced={() => show({ kind: 'stored', id: shown.id })} />;
}

type Looked = { file: BookFile } | { problem: string };

/** Looks up the book behind an address, which may be old or from another device. */
function StoredBookView({ id, onReplaced, ...view }: {
  id: string;
  isCurrent: boolean;
  onClose: () => void;
  onReplaced: () => void;
}) {
  // The app can start here, and then nothing else has opened the library yet.
  const storage = useStorageStart();
  const [looked, setLooked] = useState<Looked>();
  const replaced = useRef(onReplaced);
  replaced.current = onReplaced;
  const isReady = storage.state === 'ready';

  useEffect(() => {
    if (!isReady) return;
    let isActive = true;
    getBook(id).then(
      (book) => { if (isActive) setLooked(book ? { file: storedFile(book) } : { problem: texts.notHere }); },
      (error: unknown) => { if (isActive) setLooked({ problem: explain(toStorageError(error).code, 'This book') }); },
    );
    return () => { isActive = false; };
  }, [id, isReady]);

  const whenReplaced = useCallback(() => replaced.current(), []);
  useWholeWindow(view.isCurrent);
  // Goes on by itself when an older tab was in the way and is closed.
  if (storage.state === 'failed') return <Problem title="" text={explain(storage.code, '')} onBack={view.onClose} />;
  if (!looked) return <ReaderState title="" onBack={view.onClose}><p role="status">{texts.opening}</p></ReaderState>;
  if ('problem' in looked) return <Problem title="" text={looked.problem} onBack={view.onClose} />;
  return <BookView {...view} file={looked.file} onReplaced={whenReplaced} />;
}
