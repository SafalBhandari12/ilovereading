import { beginText, getPage, isCurrent, isUpToDate, savePage, textVersions } from './book-pages';
import { StorageError, toStorageError } from './errors';
import { getBook } from './journal';
import type { SavedPage } from './library-db';
import { processingLock, whenFree } from './locks';
import { openStoredPdf } from './open-stored-pdf';
import type { StoredPdf } from './open-stored-pdf';
import { readPages } from './read-pages';
import type { PageProgress, ReadPage } from './read-pages';
import { abortable } from '../document/abortable';
import { readOutline } from '../document/chapters';

export type PrepareOptions = {
  signal: AbortSignal;
  password?: string | undefined;
  /** Also read pages again that failed before. */
  retry: boolean;
  onProgress: (progress: PageProgress) => void;
  /** Another tab is reading the same book. This one goes on when that tab ends or is closed. */
  onWaiting: () => void;
};

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);

/** What to store for a page. A result that was fine is never replaced by a failure. */
export function savedPage(bookId: string, { page, recognized, failed }: ReadPage, old: SavedPage | undefined): SavedPage {
  if (failed && old && !old.failed) return { ...old, extraction: textVersions.extraction, ocr: old.ocr === null ? null : textVersions.ocr };
  return { bookId, pageIndex: page.pageIndex, page, extraction: textVersions.extraction, ocr: recognized ? textVersions.ocr : null, failed };
}

async function preparePages(bookId: string, { signal, password, retry, onProgress }: PrepareOptions): Promise<boolean> {
  const known = await getBook(bookId);
  if (!known) throw new StorageError('deleted');
  // There was something to do when this was asked for, so another tab has done it.
  if (isUpToDate(known) && !(retry && known.text.failedPages.length > 0)) return true;

  let stored: StoredPdf | undefined;
  let readError: StorageError | undefined;
  let hasChanged: boolean;
  async function open() {
    stored?.close();
    const opened = await openStoredPdf(bookId, { password, onReadError: (error) => { readError = error; } });
    stored = opened;
    return { fileId: opened.fileId, pdf: await abortable(opened.promise, signal), isHeavy: opened.isHeavy };
  }
  try {
    const first = await open();
    const { fileId, pdf: { numPages } } = first;
    const { nextPage, savedPages, failedPages } = (await beginText(bookId, fileId, numPages, password !== undefined)).text;
    // Another tab may have read the first part.
    hasChanged = nextPage > 0 && nextPage < numPages;
    // The table of contents of the file is stored with the first page.
    const outline = nextPage === 0 ? readOutline(first.pdf, signal) : null;
    outline?.catch(() => undefined);
    let isFirst = true;
    await readPages({
      open: async () => {
        if (!isFirst) return open();
        isFirst = false;
        return first;
      },
      pages: [...range(nextPage, numPages), ...(retry ? failedPages.filter((pageIndex) => pageIndex < nextPage) : [])],
      firstDone: nextPage < numPages ? nextPage : 0,
      keep: {
        async isKept(pageIndex) {
          if (pageIndex < nextPage || pageIndex >= savedPages) return false;
          const old = await getPage(bookId, pageIndex);
          return old !== undefined && !old.failed && isCurrent(old);
        },
        async keepOld(pageIndex) {
          const old = await getPage(bookId, pageIndex);
          if (!old) throw new StorageError('io');
          await savePage(pageIndex === 0 ? { ...old, outline: await outline ?? [] } : old, fileId);
        },
        async save(pageIndex, read) {
          // An unreadable store is not an unreadable page.
          if (readError) throw readError;
          const old = pageIndex < savedPages ? await getPage(bookId, pageIndex) : undefined;
          const saved = savedPage(bookId, read, old);
          await savePage(pageIndex === 0 ? { ...saved, outline: await outline ?? old?.outline ?? [] } : saved, fileId);
          hasChanged = true;
        },
      },
      signal,
      onProgress,
    });
    return hasChanged;
  } catch (cause) {
    if (signal.aborted) throw new StorageError('cancelled', { cause });
    const book = await getBook(bookId).catch(() => undefined);
    // A repair takes the old file away, which looks like a lost one from here.
    if (stored && book && book.fileId !== stored.fileId) throw new StorageError('replaced', { cause });
    throw readError ?? toStorageError(cause);
  } finally {
    stored?.close();
  }
}

/**
 * Reads the pages of a stored book that have no result yet, or one of an older version, and
 * saves each of them at once. Resolves to whether any page changed, also when another tab did it in the
 * meantime. Aborting keeps every finished page.
 */
export async function prepareBook(bookId: string, options: PrepareOptions): Promise<boolean> {
  let hasChanged = false;
  // The browser can keep a closed tab for many seconds, and another one waits for its lock.
  const leaving = new AbortController();
  const leave = ({ persisted }: PageTransitionEvent) => { if (!persisted) leaving.abort(); };
  window.addEventListener('pagehide', leave);
  const signal = AbortSignal.any([options.signal, leaving.signal]);
  try {
    await whenFree(processingLock(bookId), signal, options.onWaiting, async () => {
      hasChanged = await preparePages(bookId, { ...options, signal });
    });
  } catch (error) {
    throw toStorageError(error);
  } finally {
    window.removeEventListener('pagehide', leave);
  }
  return hasChanged;
}
