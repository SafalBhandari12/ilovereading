import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Locator, SourcePage } from '../document/model';
import { maxPdfBytes, readPdf } from '../pdf-source';
import { getPage, isReadable, isUpToDate } from '../storage/book-pages';
import { StorageError } from '../storage/errors';
import { assertPdf } from '../storage/import-file';
import type { StoredBook } from '../storage/library-db';
import { openStoredPdf } from '../storage/open-stored-pdf';
import { openOwnedPdf } from '../storage/owned-pdf';
import { getBook } from '../storage/journal';
import { prepareBook } from '../storage/prepare-book';
import type { PrepareOptions } from '../storage/prepare-book';
import { readPages } from '../storage/read-pages';
import { addAnnotation, changeAnnotation, deleteAnnotation, getAnnotations, getPosition, restoreAnnotation, savePosition } from '../storage/reading';
import type { Annotation, HighlightColor, NewAnnotation, ReadingMode, ReadingPosition } from '../storage/reading';
import type { DraftPlace } from '../storage/reading-notes';
import type { TextSource } from './text-worker';

export type OpenedPdf = {
  promise: Promise<PDFDocumentProxy>;
  close: () => void;
  /** PDF.js holds so much of the file that opening it again is worth it. */
  isHeavy: () => boolean;
};

export type TextStatus = {
  /** Every page has a result, so there is a text to show. */
  isReadable: boolean;
  isUpToDate: boolean;
  failedPages: number;
  /** Changes with the prepared pages, also when another tab reads them. */
  state: string;
};

export type PrepareRequest = PrepareOptions & {
  /** The PDF as the reader has it open. A stored book is opened a second time instead. */
  pdf: PDFDocumentProxy;
};

export type OpenRequest = { password: string | undefined; onReadError: (error: StorageError) => void };

export type AnnotationChange = { color?: HighlightColor; note?: string };

/** Everything the reader needs from a book, wherever it is. Nothing of a temporary book outlives the tab. */
export interface BookFile {
  /** Null for a book that is not stored. */
  readonly id: string | null;
  readonly name: string;
  /** Whether the stored book is still the one that was opened. */
  state(): Promise<'same' | 'replaced' | 'deleted'>;
  open(request: OpenRequest): Promise<OpenedPdf>;
  textStatus(): Promise<TextStatus>;
  /** Reads what is missing or out of date. Resolves to whether any page changed, also by another tab meanwhile. */
  prepare(request: PrepareRequest): Promise<boolean>;
  /** Where the prepared pages are. */
  textSource(): TextSource;
  /** One prepared page, whose recognized words lie over its picture. */
  page(pageIndex: number): Promise<SourcePage | undefined>;
  /** Where unfinished notes are kept. */
  readonly noteDrafts: DraftPlace;
  annotations(): Promise<Annotation[]>;
  addAnnotation(annotation: NewAnnotation): Promise<Annotation>;
  changeAnnotation(id: string, change: AnnotationChange): Promise<Annotation>;
  removeAnnotation(id: string): Promise<void>;
  /** Puts one back that was removed, as it was. */
  restoreAnnotation(annotation: Annotation): Promise<void>;
  position(): Promise<ReadingPosition | undefined>;
  savePosition(mode: ReadingMode, locator: Locator, adviceSeen: boolean): Promise<void>;
}

export function storedFile({ id, name, fileId }: StoredBook): BookFile {
  return {
    id,
    name,
    async state() {
      const book = await getBook(id);
      if (!book) return 'deleted';
      return book.fileId === fileId ? 'same' : 'replaced';
    },
    open: (request) => openStoredPdf(id, request),
    async textStatus() {
      const book = await getBook(id);
      return book
        ? { isReadable: isReadable(book), isUpToDate: isUpToDate(book), failedPages: book.text.failedPages.length, state: JSON.stringify(book.text) }
        : { isReadable: false, isUpToDate: false, failedPages: 0, state: '' };
    },
    prepare: (request) => prepareBook(id, request),
    textSource: () => ({ bookId: id }),
    page: async (pageIndex) => (await getPage(id, pageIndex))?.page,
    noteDrafts: id,
    annotations: () => getAnnotations(id),
    addAnnotation: (annotation) => addAnnotation(id, annotation),
    changeAnnotation,
    removeAnnotation: deleteAnnotation,
    restoreAnnotation,
    position: () => getPosition(id),
    savePosition: (mode, locator, adviceSeen) => savePosition(id, mode, locator, adviceSeen),
  };
}

/** Such a PDF is held in memory as a whole. */
const canOpenUnstored = (file: Blob) => file.size <= maxPdfBytes;

export function temporaryFile(file: File): BookFile {
  const pages = new Map<number, SourcePage>();
  const failed = new Set<number>();
  let pageCount = Infinity;
  const annotations = new Map<string, Annotation>();
  let annotationCount = 0;
  const isComplete = () => pages.size >= pageCount;
  return {
    id: null,
    name: file.name,
    state: async () => 'same',
    async open({ password }) {
      if (!canOpenUnstored(file)) throw new StorageError('too-large');
      await assertPdf(file);
      const { promise, close } = await openOwnedPdf({ data: await readPdf(file), ...(password === undefined ? {} : { password }) });
      return { promise, close, isHeavy: () => false };
    },
    textStatus: async () => ({ isReadable: isComplete(), isUpToDate: isComplete(), failedPages: failed.size, state: `${pages.size}: ${[...failed].join(' ')}` }),
    async prepare({ pdf, retry, signal, onProgress }) {
      pageCount = pdf.numPages;
      const missing = Array.from({ length: pageCount }, (_, index) => index).filter((index) => !pages.has(index));
      const wanted = missing.length > 0 ? missing : retry ? [...failed] : [];
      await readPages({
        open: async () => ({ pdf, isHeavy: () => false }),
        pages: wanted,
        firstDone: missing.length > 0 ? pages.size : 0,
        keep: {
          async save(pageIndex, read) {
            pages.set(pageIndex, read.page);
            if (read.failed) failed.add(pageIndex);
            else failed.delete(pageIndex);
          },
        },
        signal,
        onProgress,
      });
      return wanted.length > 0;
    },
    textSource: () => ({ pages: [...pages.values()].sort((a, b) => a.pageIndex - b.pageIndex) }),
    page: async (pageIndex) => pages.get(pageIndex),
    noteDrafts: new Map(),
    annotations: async () => [...annotations.values()],
    async addAnnotation(added) {
      const now = Date.now();
      annotationCount += 1;
      const annotation: Annotation = { ...added, id: `unstored-${annotationCount}`, bookId: '', createdAt: now, updatedAt: now };
      annotations.set(annotation.id, annotation);
      return annotation;
    },
    async changeAnnotation(id, { color, note }) {
      const saved = annotations.get(id);
      if (!saved) throw new StorageError('note-gone');
      const { note: oldNote, ...rest } = saved;
      const kept = note === undefined ? oldNote : note.trim();
      const changed: Annotation = { ...rest, ...(color && { color }), ...(kept && { note: kept }), updatedAt: Date.now() };
      annotations.set(id, changed);
      return changed;
    },
    removeAnnotation: async (id) => { annotations.delete(id); },
    restoreAnnotation: async (annotation) => { annotations.set(annotation.id, annotation); },
    position: async () => undefined,
    savePosition: async () => undefined,
  };
}
