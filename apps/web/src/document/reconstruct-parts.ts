import { adviseOn } from './advice.ts';
import type { Block, ReflowDocument, SourcePage } from './model.ts';
import { reconstruct } from './reconstruct.ts';

/**
 * A book as far as it can be read. What a page looks like depends on the whole book: its running
 * titles, its type sizes, the words that its broken lines are joined with. A part is therefore
 * provisional until the last page is known. The final part is exactly what reconstruct() returns.
 */
export type DocumentPart = {
  /** Holds whole blocks only. It has a revision of its own, so positions in it are carried over as after any new revision. */
  document: ReflowDocument;
  /** How many pages were read for it. While more follow, that is more than it holds. */
  pagesRead: number;
  /**
   * The first pages of the book, all of whose text is in the document, with their footnotes. The
   * coverage lists just these. The last paragraph of the last one can end on the page after it.
   * At 0 the document is empty and there is nothing to show yet.
   */
  completePages: number;
  isFinal: boolean;
};

/** Enough pages to know a running title and the size of the text. */
const firstPart = 12;

/** Whether a part should be made after this many pages. The steps double, so all of them together cost one to two times as much as the final one. */
export function isPartDue(pagesRead: number, pageCount: number) {
  if (pagesRead >= pageCount) return true;
  const step = pagesRead / firstPart;
  return step >= 1 && Number.isInteger(Math.log2(step));
}

/** A cover, a title page and a few tables prove nothing about the book behind them. */
const leastPagesForAdvice = 6;

const pagesOf = (block: Block) => block.sources.map(({ pageIndex }) => pageIndex);

/** Rebuilds the pages read so far, in order from the start of the book. */
export function reconstructPart(pages: readonly SourcePage[], pageCount: number): DocumentPart {
  const document = reconstruct([...pages]);
  const pagesRead = pages.length;
  if (pagesRead >= pageCount) return { document, pagesRead, completePages: pagesRead, isFinal: true };
  // The last paragraph may go on, and so may everything on its page that depends on what follows.
  const last = pages.at(-1)?.pageIndex ?? 0;
  const open = document.blocks.filter((block) => Math.max(...pagesOf(block)) >= last);
  // A page is not complete when a paragraph on it is still open.
  const end = Math.min(last, ...open.flatMap(pagesOf));
  const blocks = document.blocks.filter((block) => Math.min(...pagesOf(block)) < end);
  // Pages without any text are no reason to open an empty book.
  const coverage = blocks.length > 0 ? document.coverage.filter(({ pageIndex }) => pageIndex < end) : [];
  const part: ReflowDocument = { ...document, revisionId: `${document.revisionId}-part${pagesRead}`, blocks, coverage };
  const advice = coverage.length >= leastPagesForAdvice ? adviseOn(blocks, coverage) : null;
  if (advice) part.advice = advice;
  else delete part.advice;
  return { document: part, pagesRead, completePages: coverage.length, isFinal: false };
}

/** Hands over the book in growing parts while its pages arrive. A part without text is left out. The last one is final, and always comes. */
export async function* reconstructWhileReading(pages: AsyncIterable<SourcePage>, pageCount: number): AsyncGenerator<DocumentPart> {
  const read: SourcePage[] = [];
  for await (const page of pages) {
    read.push(page);
    if (read.length >= pageCount || !isPartDue(read.length, pageCount)) continue;
    const part = reconstructPart(read, pageCount);
    if (part.completePages > 0) yield part;
  }
  // A book that ends early is as complete as it will ever be.
  yield reconstructPart(read, read.length);
}

/** The pages that read differently in the later document, so that the others can stay as they are. */
export function findChangedPages(before: ReflowDocument, after: ReflowDocument): number[] {
  const contentOf = ({ blocks }: ReflowDocument) => {
    const pages = new Map<number, string[]>();
    for (const block of blocks) {
      const content = JSON.stringify(block);
      for (const page of new Set(block.sources.map(({ pageIndex }) => pageIndex))) pages.set(page, [...pages.get(page) ?? [], content]);
    }
    return pages;
  };
  const [old, current] = [contentOf(before), contentOf(after)];
  return [...new Set([...old.keys(), ...current.keys()])].sort((a, b) => a - b)
    .filter((page) => old.get(page)?.join('\n') !== current.get(page)?.join('\n'));
}
