import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent } from 'react';
import { bookHash, bookOf, viewOf } from '../route';
import { getActivity, showMessage, startImport, subscribe } from '../storage/activity';
import { CopyStatus } from '../storage/copy-status';
import { explain, toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { getBook } from '../storage/journal';
import { RecoveryNotice, StoredBooks } from '../storage/stored-books';
import { useStorageStart } from '../storage/use-storage-start';
import { canOpenUnstored, storedFile, temporaryFile } from './book-file';
import type { BookFile } from './book-file';
import { BookView, Problem } from './book-view';
import { ReaderState, useWholeWindow } from './reader-frame';
import { readerTexts as texts } from './reader-texts';
import './reader.css';
import './reader-shell.css';

const samples = [
  { name: 'Sample novel', url: '/fixtures/novel.pdf' },
  { name: 'Sample two-column paper', url: '/fixtures/two-column.pdf' },
];

const sampleMissing = 'The sample could not be loaded. Check your connection and try again.';

type Shown =
  /** `greeting` is said when the book opens, for example that the file was stored already. */
  | { kind: 'stored'; id: string; retry: boolean; greeting?: string | undefined; key: number }
  | { kind: 'temporary'; file: BookFile; key: number };

/** Failures that say something about the storage and nothing about the PDF. */
const storageFailures: readonly StorageErrorCode[] = ['quota', 'copy-mismatch', 'blocked', 'newer', 'io'];

export default function ReaderPanel() {
  const fileInput = useRef<HTMLInputElement>(null);
  const activity = useSyncExternalStore(subscribe, getActivity);
  const storage = useStorageStart();
  const [shown, setShown] = useState<Shown | null>(() => {
    const id = bookOf(window.location.hash);
    return id ? { kind: 'stored', id, retry: false, key: 0 } : null;
  });
  const [isNoticeRead, setIsNoticeRead] = useState(false);
  /** Names of files added since the start, whose interruption is no news any more. */
  const [added, setAdded] = useState<readonly string[]>([]);
  /** A file that could not be stored and can still be read once. */
  const [unstored, setUnstored] = useState<File | null>(null);
  const [isCurrent, setIsCurrent] = useState(() => viewOf(window.location.hash) === 'reader');
  const opened = useRef(shown);
  const steps = useRef(0);

  const show = useCallback((next: { kind: 'stored'; id: string; retry?: boolean; greeting?: string | undefined } | { kind: 'temporary'; file: BookFile } | null) => {
    steps.current += 1;
    const key = steps.current;
    const value: Shown | null = next && (next.kind === 'stored' ? { ...next, retry: next.retry ?? false, key } : { ...next, key });
    opened.current = value;
    setShown(value);
    setUnstored(null);
    // The address of another view stays, and gets the book when the reader comes back.
    const hash = bookHash(value?.kind === 'stored' ? value.id : null);
    if (viewOf(window.location.hash) === 'reader' && window.location.hash !== hash) window.location.hash = hash;
  }, []);

  useEffect(() => {
    let wasReader = viewOf(window.location.hash) === 'reader';
    const onHashChange = () => {
      const isReader = viewOf(window.location.hash) === 'reader';
      setIsCurrent(isReader);
      const id = bookOf(window.location.hash);
      const openId = opened.current?.kind === 'stored' ? opened.current.id : null;
      if (isReader && id && id !== openId) {
        showMessage(null);
        show({ kind: 'stored', id });
      } else if (isReader && !id && openId) {
        // “Reader” in the menu comes back to the open book. From the book itself this address leads to all books.
        if (wasReader) {
          showMessage(null);
          show(null);
        } else {
          window.history.replaceState(null, '', bookHash(openId));
        }
      }
      wasReader = isReader;
    };
    window.addEventListener('hashchange', onHashChange);
    // The address may have changed between the first render and now.
    onHashChange();
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [show]);

  const wasShown = useRef(shown !== null);
  useEffect(() => {
    // The list takes over from the button that is gone.
    if (wasShown.current && !shown) (document.getElementById('stored-books') ?? fileInput.current)?.focus();
    wasShown.current = shown !== null;
  }, [shown]);

  const isCopying = activity.copying !== null;

  const openFile = useCallback(async (file: File) => {
    const step = steps.current;
    const startedAt = Date.now();
    setUnstored(null);
    const result = await startImport(file);
    // Somebody who has opened another book meanwhile is not taken away from it.
    const isWaited = step === steps.current;
    if (!('failed' in result)) {
      setAdded((names) => [...names, file.name]);
      // That a book was added shows by itself. That it was here before does not.
      const greeting = result.addedAt < startedAt ? getActivity().message?.text : undefined;
      if (isWaited) show({ kind: 'stored', id: result.id, greeting });
    } else if (result.failed === 'unavailable' && isWaited) {
      showMessage({ tone: 'info', text: explain('unavailable', '') });
      show({ kind: 'temporary', file: temporaryFile(file) });
    } else if (storageFailures.includes(result.failed) && canOpenUnstored(file)) {
      setUnstored(file);
    }
  }, [show]);

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (file && !isCopying) void openFile(file);
    event.currentTarget.value = '';
  }

  async function openSample({ name, url }: typeof samples[number]) {
    if (isCopying) return;
    showMessage(null);
    let blob: Blob | undefined;
    try {
      const response = await fetch(url);
      if (response.ok) blob = await response.blob();
    } catch {
      // Said below.
    }
    if (blob) await openFile(new File([blob], `${name}.pdf`, { type: 'application/pdf' }));
    else showMessage({ tone: 'error', text: sampleMissing });
  }

  /** The address of the list closes a stored book, see above. So the way back in the browser leads to this book again. */
  function close() {
    showMessage(null);
    if (opened.current?.kind === 'stored') window.location.hash = bookHash(null);
    else show(null);
  }

  if (shown?.kind === 'temporary') {
    return (
      <BookView key={shown.key} file={shown.file} isCurrent={isCurrent} retriesFirst={false} onClose={close} onReplaced={close} />
    );
  }
  if (shown && storage.state === 'ready') {
    return (
      <StoredBookView
        key={shown.key} id={shown.id} isCurrent={isCurrent} retriesFirst={shown.retry} greeting={shown.greeting}
        onClose={close} onReplaced={() => show({ kind: 'stored', id: shown.id })}
      />
    );
  }

  return (
    <>
      <section className="reflow-view" aria-labelledby="reflow-title">
        <h2 id="reflow-title">Reader</h2>
        <p>Read a PDF as a book whose text fits your screen. The PDF is copied into this browser on this device. Nothing is uploaded, and your file is not changed.</p>
        <div className="controls">
          <label>
            Open a PDF
            {/* Never really disabled, because it has to keep its focus while a file is copied. */}
            <input
              ref={fileInput} type="file" accept="application/pdf,.pdf" aria-disabled={isCopying || undefined}
              onClick={(event) => { if (isCopying) event.preventDefault(); }}
              onChange={chooseFile}
            />
          </label>
          {samples.map((sample) => (
            <button key={sample.url} type="button" aria-disabled={isCopying || undefined} onClick={() => void openSample(sample)}>{sample.name}</button>
          ))}
        </div>
        <CopyStatus copying={activity.copying} message={activity.message} />
        {unstored && activity.message?.tone === 'error' && (
          <p className="controls">
            <button type="button" onClick={() => { showMessage(null); show({ kind: 'temporary', file: temporaryFile(unstored) }); }}>
              Read it without storing it
            </button>
          </p>
        )}
        {storage.state === 'ready' && !isNoticeRead && (
          <RecoveryNotice
            recovery={{ ...storage.recovery, discarded: storage.recovery.discarded.filter((name) => !added.includes(name)) }}
            onDismiss={() => setIsNoticeRead(true)}
          />
        )}
        {storage.state === 'failed' && (
          <p role="alert">
            {explain(storage.code, '')} You can still read a PDF of up to 32 MB here, but nothing will be kept.
          </p>
        )}
      </section>
      {!shown && storage.state === 'starting' && <p>Looking for stored books…</p>}
      {!shown && storage.state === 'ready' && (
        <StoredBooks
          activity={activity}
          onOpen={({ id }, retry) => {
            showMessage(null);
            show({ kind: 'stored', id, retry });
          }}
        />
      )}
    </>
  );
}

type Looked = { file: BookFile } | { problem: string };

/** Looks up the book behind an address, which may be old or from another device. */
function StoredBookView({ id, onReplaced, ...view }: {
  id: string;
  isCurrent: boolean;
  retriesFirst: boolean;
  greeting: string | undefined;
  onClose: () => void;
  onReplaced: () => void;
}) {
  const [looked, setLooked] = useState<Looked>();
  const replaced = useRef(onReplaced);
  replaced.current = onReplaced;

  useEffect(() => {
    let isActive = true;
    getBook(id).then(
      (book) => { if (isActive) setLooked(book ? { file: storedFile(book) } : { problem: texts.notHere }); },
      (error: unknown) => { if (isActive) setLooked({ problem: explain(toStorageError(error).code, 'This book') }); },
    );
    return () => { isActive = false; };
  }, [id]);

  const whenReplaced = useCallback(() => replaced.current(), []);
  useWholeWindow(view.isCurrent);
  if (!looked) return <ReaderState title="" onBack={view.onClose}><p role="status">{texts.opening}</p></ReaderState>;
  if ('problem' in looked) return <Problem title="" text={looked.problem} onBack={view.onClose} />;
  return <BookView {...view} file={looked.file} onReplaced={whenReplaced} />;
}
