import type { PDFDocumentProxy } from 'pdfjs-dist';
import { abortable } from '../document/abortable';
import { extractSourcePage } from '../document/extract-page';
import type { SourcePage } from '../document/model';
import { DamageCheck } from '../document/page-damage';
import { planOcr } from '../ocr/plan-ocr';
import type { recognizeSourcePage } from '../ocr/recognize-page';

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

/** One damaged page must not cost the reader the rest of the book. */
function unreadablePage(pageIndex: number): SourcePage {
  return {
    pageIndex, width: 612, height: 792, runs: [], graphics: [],
    warnings: ['text-unreadable', 'graphics-unreadable', 'page-damaged'],
  };
}

type Step = PageProgress['step'];

async function readPage(
  { pdf, damage, recognize }: { pdf: PDFDocumentProxy; damage: DamageCheck; recognize: typeof recognizeSourcePage },
  pageIndex: number, signal: AbortSignal, onStep: (step: Step) => void,
): Promise<ReadPage> {
  try {
    const page = await abortable(pdf.getPage(pageIndex + 1), signal);
    const extracted = await extractSourcePage(page, signal);
    for (const warning of await abortable(damage.warningsFor(extracted), signal)) {
      if (!extracted.warnings.includes(warning)) extracted.warnings.push(warning);
    }
    const plan = planOcr(extracted);
    if (plan.recognize) onStep(plan.reason === 'unread-image' ? 'picture' : 'scan');
    const read = await recognize(page, extracted, signal);
    page.cleanup();
    return { page: read, recognized: plan.recognize, failed: read.warnings.includes('ocr-failed') };
  } catch {
    signal.throwIfAborted();
    return { page: unreadablePage(pageIndex), recognized: false, failed: true };
  }
}

/**
 * The only place where a PDF becomes text. Reads the given pages one after another and hands
 * over each one before the next starts, so nothing but the current page is ever at risk.
 */
export async function readPages({ open, pages, firstDone, keep, signal, onProgress }: {
  /** Called again when PDF.js holds too much of the file. */
  open: () => Promise<Opened>;
  pages: readonly number[];
  /** How many pages were finished before this run. */
  firstDone: number;
  /** Returns true when a page is up to date already and need not be read. */
  keep: { isKept?: (pageIndex: number) => Promise<boolean>; save: (pageIndex: number, read: ReadPage) => Promise<void> };
  signal: AbortSignal;
  onProgress: (progress: PageProgress) => void;
}) {
  if (pages.length === 0) return;
  const { recognizeSourcePage: recognize } = await import('../ocr/recognize-page');
  let opened = await open();
  let damage = new DamageCheck(opened.pdf);
  const total = firstDone + pages.length;
  for (const [index, pageIndex] of pages.entries()) {
    signal.throwIfAborted();
    const report = (step: Step) => onProgress({ done: firstDone + index, total, pageIndex, pageCount: opened.pdf.numPages, step });
    report('reading');
    if (await keep.isKept?.(pageIndex)) continue;
    if (opened.isHeavy()) {
      opened = await open();
      damage = new DamageCheck(opened.pdf);
    }
    // PDF.js can be too busy to notice a cancelled request, so nothing waits for it.
    const read = await abortable(readPage({ pdf: opened.pdf, damage, recognize }, pageIndex, signal, report), signal);
    await keep.save(pageIndex, read);
  }
}
