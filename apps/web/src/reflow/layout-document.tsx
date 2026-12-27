import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { isTextBlock } from '../document/model';
import type { Block, ReflowDocument } from '../document/model';
import { FactsContext } from './book-context';
import type { BookFacts } from './book-facts';
import { PageContent } from './page-content';
import { chapterStarts, createChunker, createPaginator, joinsNext, keepsWithNext, marksLoss, wholeBlock } from './paginate';
import type { BookPage, Fragment, MeasuredBlock } from './paginate';
import { typography } from './settings';
import type { Geometry, ReaderSettings } from './settings';
import { regionActionSize } from './source-geometry';
import { evenLines, measureLines, offsetBelow } from './text-lines';

export type BookLayout = {
  /** New for every layout, because page elements are not reused between layouts. */
  id: number;
  pages: BookPage[];
  /** Top of each page in the scrolling view, plus the total height. */
  offsets: number[];
  geometry: Geometry;
  settings: ReaderSettings;
  /** Only some pages from the reading place on, shown while the whole book is laid out. Their numbers mean nothing yet. */
  isPartial?: true;
};

/** Where the first pages of a long book are wanted before all of them are ready. */
export type FirstPages = {
  place: { blockIndex: number; offset: number };
  show: (layout: BookLayout) => void;
};

type Paginator = { pages: BookPage[]; add: (block: MeasuredBlock) => void; finish: () => BookPage[] };

let layoutCount = 0;

/** About one frame of work before the browser gets a turn. */
const batchCharacters = 12_000;

/** Shorter books are laid out before anyone could look at their first pages. */
const longBook = 200_000;
/** Enough to turn a few pages until the rest is ready. */
const firstPageCount = 8;

/** Lets the browser draw and take input. Timers would wait 4 ms each time, which adds up to a second in a long book. */
const nextTask = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

/** A picture's link after its caption, and notices, stay on the same page as the end of the block. */
function heightBelow(element: Element) {
  let height = 0;
  for (let next = element.nextElementSibling; next && !next.matches('ul, [data-block-index], [data-notice]'); next = next.nextElementSibling) {
    height += next.getBoundingClientRect().height;
  }
  return height;
}

const lengthOf = (blocks: readonly Block[]) => blocks.reduce((sum, block) => sum + (isTextBlock(block) ? block.text.length : 0), 0);

/** Measures real rendered blocks in a hidden column and cuts them into pages. */
export async function layoutDocument({ document: book, host, geometry, settings, facts, signal, first }: {
  document: ReflowDocument;
  host: HTMLElement;
  geometry: Geometry;
  settings: ReaderSettings;
  facts: BookFacts;
  signal: AbortSignal;
  first?: FirstPages | undefined;
}): Promise<BookLayout> {
  const started = performance.now();
  await document.fonts.ready;
  signal.throwIfAborted();
  const { blocks } = book;
  const area = { width: geometry.contentWidth, height: geometry.contentHeight };
  const newPaginator = () => (geometry.mode === 'scroll'
    ? createChunker(geometry.pageHeight)
    : createPaginator(geometry.contentHeight, geometry.line));
  const starts = chapterStarts(blocks);
  const isMark = (index: number) => marksLoss(blocks, index);
  const holdsMark = (index: number) => isMark(index + 1) && (isMark(index) || isTextBlock(blocks[index]!));
  /** A mark that no running text holds, because it follows a picture or a heading, stays with the text below. */
  const staysWithNext = (index: number) => keepsWithNext(blocks, index)
    || (isMark(index) && index < blocks.length - 1 && !['paragraph', 'listItem', 'caption'].includes(blocks[index - 1]?.type ?? ''));

  const column = document.createElement('div');
  column.className = 'reflow-measure reflow-text';
  column.setAttribute('aria-hidden', 'true');
  column.style.inlineSize = `${area.width}px`;
  for (const [name, value] of Object.entries(typography(settings, geometry))) column.style.setProperty(name, value);
  host.append(column);
  const root = createRoot(column);
  let busy = 0;
  let longest = 0;

  /** Measures one batch of blocks from `from` on and hands them to the paginator. Returns the block after them. */
  function measureBatch(from: number, startOffset: number, paginator: Paginator) {
    const batchStart = performance.now();
    const fragments: Fragment[] = [];
    let characters = 0;
    let next = from;
    // A batch never ends on a block that is placed only once the next one is measured.
    while (next < blocks.length && (characters < batchCharacters || staysWithNext(next - 1) || holdsMark(next - 1))) {
      const block = blocks[next]!;
      const isCut = next === from && startOffset > 0;
      fragments.push(...(isCut ? [{ ...wholeBlock(blocks, next, facts).at(-1)!, start: startOffset, isStart: false }] : wholeBlock(blocks, next, facts)));
      characters += (isTextBlock(block) ? block.text.length : 0) + 40;
      next += 1;
    }
    flushSync(() => root.render(
      <FactsContext value={facts}>
        <div key={`${from}:${startOffset}`}><PageContent blocks={blocks} fragments={fragments} area={area} /></div>
      </FactsContext>,
    ));
    // A hidden reader has no sizes to measure. It is laid out when it is shown again.
    if (column.getClientRects().length === 0) throw new DOMException('The reader is hidden.', 'AbortError');
    const elements = [...column.querySelectorAll<HTMLElement>('[data-block-index], [data-notice]')];
    elements.forEach((element, index) => {
      const { blockIndex, start, end, notice } = fragments[index]!;
      const block = blocks[blockIndex]!;
      const textHeight = element.getBoundingClientRect().height;
      const height = textHeight + heightBelow(element);
      const gap = parseFloat(getComputedStyle(element).marginTop) || 0;
      const startsPage = starts.has(blockIndex);
      if (notice) {
        paginator.add({
          blockIndex, gap, height: textHeight, length: 0, keepWithNext: true, joinsNext: false, startsPage, lines: null, offsetAtLine: () => 0,
          notice: { compactHeight: regionActionSize },
        });
        return;
      }
      let lines: number[] | undefined;
      const measuredLines = () => {
        if (lines) return lines;
        const isBody = block.type === 'paragraph' || block.type === 'listItem';
        lines = (isBody ? evenLines(textHeight, geometry.line) : null) ?? measureLines(element);
        if (lines.length > 0) lines[lines.length - 1] = height;
        return lines;
      };
      paginator.add({
        blockIndex,
        gap,
        height,
        start,
        length: end,
        keepWithNext: staysWithNext(blockIndex) && !starts.has(blockIndex + 1),
        holdsNext: holdsMark(blockIndex),
        joinsNext: joinsNext(blocks, blockIndex) && !starts.has(blockIndex + 1),
        startsPage,
        lines: end > 0 ? measuredLines : null,
        offsetAtLine: (line) => start + offsetBelow(element, measuredLines()[line - 1] ?? 0),
      });
    });
    const elapsed = performance.now() - batchStart;
    busy += elapsed;
    longest = Math.max(longest, elapsed);
    return next;
  }

  function toLayout(pages: BookPage[]): BookLayout {
    const offsets = [0];
    for (const page of pages) offsets.push(offsets.at(-1)! + page.height);
    layoutCount += 1;
    return { id: layoutCount, pages, offsets, geometry, settings };
  }

  /**
   * Pages from the reading place on. The place is the top of the page that was read last, so they are cut
   * where the whole layout cuts them, and nothing moves when that takes over.
   */
  async function layoutFirst({ place, show }: FirstPages) {
    const paginator = newPaginator();
    // The scrolling view expects whole blocks.
    let offset = geometry.mode === 'scroll' || !isTextBlock(blocks[place.blockIndex]!) ? 0 : place.offset;
    let next = place.blockIndex;
    while (next < blocks.length && paginator.pages.length < firstPageCount) {
      next = measureBatch(next, offset, paginator);
      offset = 0;
      await nextTask();
      signal.throwIfAborted();
    }
    const pages = next < blocks.length ? [...paginator.pages] : paginator.finish();
    if (pages.length > 0) show({ ...toLayout(pages), isPartial: true });
  }

  try {
    if (first && blocks[first.place.blockIndex] && lengthOf(blocks) > longBook) await layoutFirst(first);
    const paginator = newPaginator();
    for (let next = 0; next < blocks.length;) {
      next = measureBatch(next, 0, paginator);
      if (next < blocks.length) await nextTask();
      signal.throwIfAborted();
    }
    const layout = toLayout(paginator.finish());
    const total = performance.now() - started;
    // Wall time, time spent laying out, and the longest stretch without yielding.
    performance.measure('reflow-layout', {
      start: started,
      end: started + total,
      detail: { pages: layout.pages.length, blocks: blocks.length, busy, longest },
    });
    return layout;
  } finally {
    // React refuses to unmount a root while another root is rendering.
    setTimeout(() => root.unmount(), 0);
    column.remove();
  }
}
