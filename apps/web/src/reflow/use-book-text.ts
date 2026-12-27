import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { displayName } from '../file-name';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import type { PageProgress } from '../storage/read-pages';
import type { BookFile, TextStatus } from './book-file';
import { openText } from './open-book';
import type { BookText } from './open-book';

export type Preparation =
  /** Looking up what is stored. */
  | { phase: 'checking' }
  | { phase: 'reading'; progress: PageProgress | null }
  | { phase: 'arranging' }
  /** Another tab reads the pages of this book. */
  | { phase: 'waiting' }
  | { phase: 'stopped' }
  | { phase: 'failed'; message: string }
  | { phase: 'done' };

const generalFailure = 'The PDF opened, but its text could not be prepared for reading as a book. You can still read the original pages.';
/** Failures whose own sentence helps more than the general one. */
const explained: readonly StorageErrorCode[] = ['quota', 'missing', 'damaged', 'replaced', 'deleted', 'busy', 'newer', 'blocked'];

/** Prepares the text of an open book in the background, or loads it when that was done before. */
export function useBookText(file: BookFile, pdf: PDFDocumentProxy | null, password: string | undefined, retriesFirst: boolean) {
  const [text, setText] = useState<BookText | null>(null);
  /** Changes when the text is replaced by a newer one. */
  const [textVersion, setTextVersion] = useState(0);
  /** A better text that waits until the reader asks for it, because it would replace the pages being read. */
  const [newer, setNewer] = useState<BookText | null>(null);
  const [status, setStatus] = useState<TextStatus | null>(null);
  const [preparation, setPreparation] = useState<Preparation>({ phase: 'checking' });
  const [run, setRun] = useState({ count: 0, retry: retriesFirst });
  const controller = useRef<AbortController>(undefined);
  const hasText = useRef(false);
  // The PDF is opened again from time to time, which must not start the work over.
  const latest = useRef({ pdf, password });
  latest.current = { pdf, password };
  const isOpen = pdf !== null;

  useEffect(() => {
    if (!isOpen) return;
    const own = new AbortController();
    controller.current = own;
    const { signal } = own;
    let isGone = false;
    const report = (next: Preparation) => { if (!isGone && !signal.aborted) setPreparation(next); };

    const build = () => openText(file.textSource(), latest.current.pdf!, signal);

    async function prepare() {
      const before = await file.textStatus();
      signal.throwIfAborted();
      setStatus(before);
      if (before.isReadable && !hasText.current) {
        report({ phase: 'arranging' });
        const loaded = await build();
        signal.throwIfAborted();
        hasText.current = true;
        setText(loaded);
      }
      if (before.isUpToDate && !(run.retry && before.failedPages > 0)) return;
      report({ phase: 'reading', progress: null });
      const hasChanged = await file.prepare({
        pdf: latest.current.pdf!, password: latest.current.password, retry: run.retry, signal,
        onProgress: (progress) => report({ phase: 'reading', progress }),
        onWaiting: () => report({ phase: 'waiting' }),
      });
      signal.throwIfAborted();
      setStatus(await file.textStatus());
      if (hasText.current && !hasChanged) return;
      report({ phase: 'arranging' });
      const built = await build();
      signal.throwIfAborted();
      if (hasText.current) setNewer(built);
      else setText(built);
      hasText.current = true;
    }

    setPreparation({ phase: 'checking' });
    prepare().then(() => report({ phase: 'done' })).catch((cause: unknown) => {
      const { code } = toStorageError(cause);
      if (signal.aborted) return;
      report({ phase: 'failed', message: explained.includes(code) ? explainUnsaved(code, displayName(file.name)) : generalFailure });
    });
    return () => {
      isGone = true;
      own.abort();
    };
  }, [file, isOpen, run]);

  const stop = useCallback(() => {
    controller.current?.abort();
    setPreparation({ phase: 'stopped' });
  }, []);
  const start = useCallback((retry: boolean) => setRun(({ count }) => ({ count: count + 1, retry })), []);
  const showNewer = useCallback(() => {
    setText((current) => newer ?? current);
    setTextVersion((version) => version + 1);
    setNewer(null);
  }, [newer]);

  return { text, textVersion, newer, status, preparation, stop, start, showNewer };
}
