import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { displayName } from '../file-name';
import { updateSearchIndex } from '../search/update-index';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import type { PageProgress } from '../storage/read-pages';
import type { BookFile, TextStatus } from './book-file';
import { openText } from './open-book';
import type { BookText } from './open-book';
import { isPartWorthwhile } from './text-parts';
import type { TextPart } from './text-worker';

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

/** The best text that was built, whether it is shown or waits. */
type Built = {
  pagesRead: number;
  /** What was stored when the whole text was built, see `state` of the status. Null for a part. */
  state: string | null;
};

/**
 * Prepares the text of an open book in the background, or loads it when that was done before. While a long
 * book is read for the first time, the pages so far become a text of their own, see `soFar` of the text.
 */
export function useBookText(file: BookFile, pdf: PDFDocumentProxy | null, password: string | undefined) {
  const [text, setText] = useState<BookText | null>(null);
  /** Changes when the text is replaced by a newer one. */
  const [textVersion, setTextVersion] = useState(0);
  /** A better or longer text that waits, because it would replace the pages being read. */
  const [newer, setNewer] = useState<BookText | null>(null);
  const [status, setStatus] = useState<TextStatus | null>(null);
  const [preparation, setPreparation] = useState<Preparation>({ phase: 'checking' });
  const [run, setRun] = useState({ count: 0, retry: false });
  const reading = useRef<AbortController>(undefined);
  const built = useRef<Built | null>(null);
  // The PDF is opened again from time to time, which must not start the work over.
  const latest = useRef({ pdf, password });
  latest.current = { pdf, password };
  const isOpen = pdf !== null;

  useEffect(() => {
    if (!isOpen) return;
    const open = new AbortController();
    const { signal } = open;
    const own = new AbortController();
    reading.current = own;
    const parts = new AbortController();
    let isBuildingPart = false;
    /** Pages of the last part that was tried. Not every part holds something to read. */
    let triedPages = built.current?.pagesRead ?? 0;
    let lastPartAt = 0;
    let soFar: TextPart | null = null;
    const isWhole = () => built.current !== null && built.current.state !== null;
    const report = (next: Preparation) => { if (!own.signal.aborted) setPreparation(next); };

    /** With the status of the pages for the whole text, or with the pages read so far for a part. */
    const build = async (from: TextStatus | TextPart, ends: AbortSignal) => {
      const part = 'state' in from ? null : from;
      const next = await openText(file.textSource(), latest.current.pdf!, ends, part);
      ends.throwIfAborted();
      if (!next) return;
      if (built.current) setNewer(next);
      else setText(next);
      built.current = { pagesRead: part?.pagesRead ?? Infinity, state: 'state' in from ? from.state : null };
    };

    async function buildPart(part: TextPart) {
      if (isBuildingPart) return;
      isBuildingPart = true;
      triedPages = part.pagesRead;
      // Without this part the reader waits for the next one.
      await build(part, AbortSignal.any([signal, parts.signal])).catch(() => undefined);
      isBuildingPart = false;
      lastPartAt = performance.now();
    }

    function onProgress(progress: PageProgress) {
      report({ phase: 'reading', progress });
      if (isWhole()) return;
      soFar = { pagesRead: progress.done, pageCount: progress.pageCount };
      const isDue = isPartWorthwhile({ ...soFar, builtPages: triedPages, msSinceLast: performance.now() - lastPartAt });
      if (isDue) void buildPart(soFar);
    }

    async function prepare() {
      const before = await file.textStatus();
      own.signal.throwIfAborted();
      setStatus(before);
      // The text on screen may be older than the pages, because another tab has read them again.
      if (before.isReadable && (before.isUpToDate ? built.current?.state !== before.state : !isWhole())) {
        report({ phase: 'arranging' });
        await build(before, own.signal);
      }
      if (before.isUpToDate && !(run.retry && before.failedPages > 0)) return;
      report({ phase: 'reading', progress: null });
      await file.prepare({
        pdf: latest.current.pdf!, password: latest.current.password, retry: run.retry, signal: own.signal,
        onProgress, onWaiting: () => report({ phase: 'waiting' }),
      });
      own.signal.throwIfAborted();
      const after = await file.textStatus();
      own.signal.throwIfAborted();
      setStatus(after);
      parts.abort();
      if (built.current?.state === after.state) return;
      report({ phase: 'arranging' });
      await build(after, own.signal);
    }

    setPreparation({ phase: 'checking' });
    prepare().then(() => {
      report({ phase: 'done' });
      if (file.id !== null) void updateSearchIndex(file.id);
    }).catch((cause: unknown) => {
      if (signal.aborted) return;
      const { code } = toStorageError(cause);
      report({ phase: 'failed', message: explained.includes(code) ? explainUnsaved(code, displayName(file.name)) : generalFailure });
      // What was read before it ended is worth reading.
      if (soFar && soFar.pagesRead > Math.max(1, triedPages) && !isWhole()) void buildPart(soFar);
    });
    return () => {
      open.abort();
      own.abort();
    };
  }, [file, isOpen, run]);

  const stop = useCallback(() => {
    reading.current?.abort();
    setPreparation({ phase: 'stopped' });
  }, []);
  const start = useCallback((retry: boolean) => setRun(({ count }) => ({ count: count + 1, retry })), []);
  const showNewer = useCallback(() => {
    if (!newer) return;
    setText(newer);
    setTextVersion((version) => version + 1);
    setNewer(null);
  }, [newer]);
  const heldPages = text ? text.soFar?.pages ?? Infinity : 0;
  /** Whether the text on offer holds this page of the PDF. */
  const reaches = useCallback((pageIndex: number) => pageIndex < heldPages, [heldPages]);

  return { text, textVersion, newer, status, preparation, stop, start, showNewer, reaches };
}
