import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readSourcePages } from '../document/load-document';
import type { RefinePage } from '../document/load-document';
import type { SourcePage } from '../document/model';
import { DamageCheck } from '../document/page-damage';
import { planOcr } from '../ocr/plan-ocr';

export type PageProgress = {
  done: number;
  total: number;
  /** The page being read now, and how many the PDF has. */
  pageIndex: number;
  pageCount: number;
  /** A scan takes seconds, so the reader is told why. */
  step: 'reading' | 'scan' | 'picture';
};

export type ReadPage = {
  page: SourcePage;
  /** Whether text recognition ran, with or without success. */
  recognized: boolean;
  /** The page could not be read or its scan could not be recognized. */
  failed: boolean;
};

type Opened = { pdf: PDFDocumentProxy; isHeavy: () => boolean };

/**
 * The only place where a PDF becomes text. The pages are saved one after another in the given order.
 * While one is recognized and saved, only the drawing of the next one is prepared, so closing the tab
 * never costs more than the recognition of one page.
 */
export async function readPages({ open, pages, firstDone, keep, signal, onProgress }: {
  /** Called again when PDF.js holds too much of the file. */
  open: () => Promise<Opened>;
  pages: readonly number[];
  /** How many pages were finished before this run. */
  firstDone: number;
  keep: {
    /** Whether a page is up to date already and need not be read. Asked before the pages in front of it are saved. */
    isKept?: (pageIndex: number) => Promise<boolean>;
    /** Takes such a page over when its turn comes. */
    keepOld?: (pageIndex: number) => Promise<void>;
    save: (pageIndex: number, read: ReadPage) => Promise<void>;
  };
  signal: AbortSignal;
  onProgress: (progress: PageProgress) => void;
}) {
  if (pages.length === 0) return;
  const { recognizeSourcePage } = await import('../ocr/recognize-page');
  let opened = await open();
  let damage = new DamageCheck(opened.pdf);
  let done = 0;
  let recognized = false;
  const report = (step: PageProgress['step']) => {
    if (done < pages.length) onProgress({ done: firstDone + done, total: firstDone + pages.length, pageIndex: pages[done]!, pageCount: opened.pdf.numPages, step });
  };
  const isKept = async (at: number) => await keep.isKept?.(pages[at]!) ?? false;

  /** Pages to read in a row, up to one that is kept or until the file has to be opened again. */
  async function* nextPages(from: number) {
    for (let at = from; at < pages.length; at += 1) {
      if (at > from && (opened.isHeavy() || await isKept(at))) return;
      yield pages[at]!;
    }
  }

  const refine: RefinePage = async (page, source) => {
    const plan = planOcr(source);
    if (plan.recognize) report(plan.reason === 'unread-image' ? 'picture' : 'scan');
    const read = await recognizeSourcePage(page, source, signal);
    recognized = plan.recognize;
    return read;
  };

  while (done < pages.length) {
    signal.throwIfAborted();
    report('reading');
    if (await isKept(done)) {
      await keep.keepOld?.(pages[done]!);
      done += 1;
      continue;
    }
    if (opened.isHeavy()) {
      opened = await open();
      damage = new DamageCheck(opened.pdf);
    }
    for await (const { page, failed } of readSourcePages(opened.pdf, signal, { refine, damage, indexes: nextPages(done) })) {
      await keep.save(page.pageIndex, { page, recognized, failed: failed || page.warnings.includes('ocr-failed') });
      recognized = false;
      done += 1;
      report('reading');
    }
  }
}
