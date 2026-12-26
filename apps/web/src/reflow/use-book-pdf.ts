import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { displayName } from '../file-name';
import { explain, toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import type { BookFile, OpenedPdf } from './book-file';

export type BookPdf =
  | { phase: 'opening' }
  | { phase: 'locked'; isWrong: boolean }
  | { phase: 'failed'; message: string }
  /** `problem` is set when the file stops being readable while it is open. */
  | { phase: 'open'; pdf: PDFDocumentProxy; problem: string | null };

const messages: Partial<Record<StorageErrorCode, string>> = {
  'unreadable-pdf': 'This PDF is damaged or incomplete, so it could not be opened. Try another copy of the file.',
};

/** Opens the PDF of a book and keeps it open. The password stays in this hook and goes away with it. */
export function useBookPdf(file: BookFile) {
  const [state, setState] = useState<BookPdf>({ phase: 'opening' });
  const [password, setPassword] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const openAgain = useRef<() => void>(() => undefined);

  useEffect(() => {
    let isClosed = false;
    let current: OpenedPdf | undefined;
    let next: OpenedPdf | undefined;
    const tell = (code: StorageErrorCode) => messages[code] ?? explain(code, displayName(file.name));

    /** Replaces the open document as soon as the new one is ready. */
    async function open() {
      const opened = await file.open({
        password,
        onReadError: ({ code }) => {
          if (!isClosed) setState((previous) => (previous.phase === 'open' ? { ...previous, problem: tell(code) } : previous));
        },
      });
      if (isClosed) return opened.close();
      next = opened;
      try {
        const pdf = await opened.promise;
        if (isClosed) return;
        setState({ phase: 'open', pdf, problem: null });
        current?.close();
        current = opened;
      } finally {
        if (current !== opened) opened.close();
        next = undefined;
      }
    }

    open().catch((cause: unknown) => {
      if (isClosed) return;
      const { code } = toStorageError(cause, 'unreadable-pdf');
      if (code === 'password' || code === 'wrong-password') setState({ phase: 'locked', isWrong: code === 'wrong-password' });
      else setState({ phase: 'failed', message: tell(code) });
    });

    openAgain.current = () => {
      // The old document goes on serving if the file cannot be opened again.
      if (!next && current?.isHeavy()) open().catch(() => undefined);
    };

    return () => {
      isClosed = true;
      openAgain.current = () => undefined;
      next?.close();
      current?.close();
    };
  }, [file, password, attempt]);

  const unlock = useCallback((next: string) => {
    setState({ phase: 'opening' });
    setPassword(next);
    // The same wrong password again is still an answer that needs a reply.
    setAttempt((count) => count + 1);
  }, []);

  /** Call when the reader moves on. PDF.js keeps every part of the file it has read. */
  const freeMemory = useCallback(() => openAgain.current(), []);

  return { state, password, unlock, freeMemory };
}
