import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { abortable } from './abortable.ts';
import { extractSourcePage } from './extract-page.ts';
import type { ReflowDocument, SourcePage } from './model.ts';
import { DamageCheck } from './page-damage.ts';
import { reconstruct } from './reconstruct.ts';

/** Stands for a page that cannot be read. One damaged page must not cost the reader the rest of the book. */
export function unreadablePage(pageIndex: number): SourcePage {
  return {
    pageIndex, width: 612, height: 792, runs: [], graphics: [],
    warnings: ['text-unreadable', 'graphics-unreadable', 'page-damaged'],
  };
}

/** Improves one extracted page, for example with OCR, before the whole document is reconstructed. */
export type RefinePage = (page: PDFPageProxy, sourcePage: SourcePage, signal: AbortSignal) => Promise<SourcePage>;

export type SourceRead = {
  page: SourcePage;
  /** The page could not be read at all, and `page` only stands for it. */
  failed: boolean;
};

type ReadOptions = {
  refine?: RefinePage | undefined;
  /** Which pages to read, in this order. All of them by default. The next one is asked for while the last one is read. */
  indexes?: Iterable<number> | AsyncIterable<number>;
  /** Shared by several runs over one file, because it copies pages in groups. */
  damage?: DamageCheck;
};

/**
 * Reads pages in order. While one page is refined, the next one is extracted: PDF.js decodes its
 * scan in a worker of its own, which would wait otherwise. Never more than two pages are in memory.
 * PDF.js can be too busy to notice that it was cancelled, so nothing waits for it.
 */
export async function* readSourcePages(
  pdf: PDFDocumentProxy, signal: AbortSignal,
  { refine, indexes = Array.from({ length: pdf.numPages }, (_, index) => index), damage = new DamageCheck(pdf) }: ReadOptions = {},
): AsyncGenerator<SourceRead> {
  async function extract(index: number) {
    try {
      const page = await abortable(pdf.getPage(index + 1), signal);
      const source = await abortable(extractSourcePage(page, signal), signal);
      for (const warning of await abortable(damage.warningsFor(source), signal)) {
        if (!source.warnings.includes(warning)) source.warnings.push(warning);
      }
      return { page, source };
    } catch {
      signal.throwIfAborted();
      return { page: null, source: unreadablePage(index) };
    }
  }
  async function* extractAll() {
    for await (const index of indexes) yield await extract(index);
  }
  const extracted = extractAll();
  const prepare = () => {
    const next = extracted.next();
    // Nobody may be waiting for this page when reading is cancelled.
    next.catch(() => {});
    return next;
  };
  for (let next = prepare(); ;) {
    const { done, value } = await next;
    signal.throwIfAborted();
    if (done) return;
    next = prepare();
    const { page, source } = value;
    let read: SourceRead = { page: source, failed: page === null };
    try {
      if (page && refine) read = { page: await abortable(refine(page, source, signal), signal), failed: false };
      page?.cleanup();
    } catch {
      signal.throwIfAborted();
      read = { page: unreadablePage(source.pageIndex), failed: true };
    }
    yield read;
  }
}

export async function loadReflowDocument(
  pdf: PDFDocumentProxy,
  signal: AbortSignal,
  onPage?: (done: number, total: number) => void,
  refine?: RefinePage,
): Promise<ReflowDocument> {
  const pages: SourcePage[] = [];
  for await (const { page } of readSourcePages(pdf, signal, { refine })) {
    pages.push(page);
    onPage?.(pages.length, pdf.numPages);
  }
  return reconstruct(pages);
}
