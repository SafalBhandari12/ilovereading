import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { BookLayout } from './layout-document';
import { pageAt } from './paginate';
import { offsetBelow, textNodeAt } from './text-lines';

export type Place = { blockIndex: number; offset: number };
export type ScrollHandle = {
  scrollByScreen: (direction: 1 | -1) => void;
  scrollByLine: (direction: 1 | -1) => void;
  scrollToEnd: (end: 'first' | 'last') => void;
};

const overscan = 1;

const hasSelection = () => window.getSelection()?.isCollapsed === false;

function chunkAt(offsets: readonly number[], top: number) {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle]! <= top) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

/** What is on screen: from the first place to the last block, and how far down the text that is. */
export type ScrolledTo = { place: Place; lastBlock: number; share: number };

export function ScrollView({ layout, place, onPlace, onShown, onTap, renderPage, ref }: {
  layout: BookLayout;
  /** Where to start. Later changes come from scrolling and do not move the view. */
  place: Place;
  onPlace: (place: Place) => void;
  onShown: (shown: ScrolledTo) => void;
  /** A tap or click that did nothing else. */
  onTap: () => void;
  renderPage: (page: number) => ReactNode;
  ref: Ref<ScrollHandle>;
}) {
  const { pages, offsets, geometry } = layout;
  const scroller = useRef<HTMLDivElement>(null);
  const [start] = useState(place);
  const startChunk = pageAt(pages, start.blockIndex, start.offset);
  const [shown, setShown] = useState({ first: startChunk - overscan, last: startChunk + overscan + 1 });
  const settledTop = useRef<number | null>(null);
  const lastTop = useRef(0);
  const pressed = useRef<{ x: number; y: number; hadSelection: boolean } | null>(null);

  useImperativeHandle(ref, () => ({
    scrollByScreen(direction) {
      const element = scroller.current;
      element?.scrollBy({ top: direction * element.clientHeight * 0.88 });
    },
    scrollByLine(direction) {
      scroller.current?.scrollBy({ top: direction * geometry.line * 2 });
    },
    scrollToEnd(end) {
      const element = scroller.current;
      element?.scrollTo({ top: end === 'first' ? 0 : element.scrollHeight });
    },
  }));

  useLayoutEffect(() => {
    const element = scroller.current;
    const block = element?.querySelector<HTMLElement>(`[data-block-index="${start.blockIndex}"]`);
    if (!element || !block) return;
    const isFirst = start.blockIndex === 0 && start.offset === 0;
    // Who starts at a block has not seen the notice before it.
    const notice = start.offset === 0 ? element.querySelector(`[data-notice="${start.blockIndex}"]`) : null;
    let top = (notice ?? block).getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
    if (start.offset > 0) top += lineTop(block, start.offset);
    element.scrollTop = isFirst ? 0 : top - geometry.marginTop / 2;
    settledTop.current = element.scrollTop;
    lastTop.current = element.scrollTop;
  }, [start, geometry]);

  // Some browsers forget how far a hidden element was scrolled.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let wasHidden = false;
    const observer = new ResizeObserver(() => {
      const isHidden = element.clientHeight === 0;
      if (wasHidden && !isHidden) element.scrollTop = lastTop.current;
      wasHidden = isHidden;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function report(element: HTMLElement) {
    const area = element.getBoundingClientRect();
    const edge = area.top + geometry.marginTop / 2;
    const reach = element.scrollHeight - element.clientHeight;
    let first: Place | null = null;
    let lastBlock = 0;
    for (const block of element.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const box = block.getBoundingClientRect();
      const blockIndex = Number(block.dataset.blockIndex);
      if (first && box.top >= area.bottom) break;
      lastBlock = blockIndex;
      if (first || box.bottom <= edge + 4) continue;
      const isCut = block.dataset.blockId !== undefined && box.top < edge;
      const offset = isCut ? offsetBelow(block, edge - box.top) : 0;
      // Only the lower half of its last line is left. A place needs words, so it is the next block.
      if (offset > 0 && offset >= block.textContent.length) continue;
      first = { blockIndex, offset };
    }
    if (!first) return;
    onShown({ place: first, lastBlock, share: reach > 0 ? Math.min(1, element.scrollTop / reach) : 1 });
    // Restoring the position also fires a scroll event, and must not redefine the position.
    if (settledTop.current !== null && Math.abs(settledTop.current - element.scrollTop) < 2) return;
    settledTop.current = null;
    onPlace(first);
  }

  // A long jump lands on pages that are mounted only after this render.
  useLayoutEffect(() => { if (scroller.current) report(scroller.current); }, [shown]);

  const visible = pages.slice(Math.max(0, shown.first), shown.last + 1);
  const firstShown = Math.max(0, shown.first);

  return (
    <div
      ref={scroller} className="reflow-scroller" tabIndex={-1}
      onPointerDown={({ clientX: x, clientY: y }) => { pressed.current = { x, y, hadSelection: hasSelection() }; }}
      onPointerUp={({ clientX, clientY, target }) => {
        const start = pressed.current;
        pressed.current = null;
        if (!start || start.hadSelection || hasSelection() || Math.hypot(clientX - start.x, clientY - start.y) > 6) return;
        if (!(target as Element).closest('button, a, mark, [role="button"], .reflow-crop, .reflow-inline')) onTap();
      }}
      onScroll={(event) => {
        const element = event.currentTarget;
        if (element.clientHeight === 0) return;
        lastTop.current = element.scrollTop;
        const top = element.scrollTop - geometry.marginTop;
        const first = chunkAt(offsets, top) - overscan;
        const last = chunkAt(offsets, top + element.clientHeight) + overscan;
        setShown((previous) => (previous.first === first && previous.last === last ? previous : { first, last }));
        report(element);
      }}
    >
      <div
        className="reflow-sheet"
        style={{
          inlineSize: geometry.pageWidth,
          blockSize: offsets.at(-1)! + geometry.marginTop + geometry.marginBottom,
        }}
      >
        {visible.map((page, index) => {
          const number = firstShown + index;
          return (
            <div
              key={number} className="reflow-chunk reflow-text"
              style={{
                insetBlockStart: offsets[number]! + geometry.marginTop,
                insetInline: geometry.marginInline,
              }}
            >
              {renderPage(number)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function lineTop(element: HTMLElement, offset: number) {
  const point = textNodeAt(element, offset);
  if (!point) return 0;
  const range = document.createRange();
  range.setStart(point.node, point.offset);
  range.setEnd(point.node, Math.min(point.offset + 1, point.node.length));
  return range.getBoundingClientRect().top - element.getBoundingClientRect().top;
}
