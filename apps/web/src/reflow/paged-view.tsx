import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, ReactNode, Ref } from 'react';
import type { BookLayout } from './layout-document';
import type { ReaderSettings, TurnStyle } from './settings';
import { dragCompletes, landedSpread, mountedPages, requestTurn } from './turn';
import type { Turn } from './turn';
import { drawCurl, drawSlide } from './turn-draw';
import type { PageRole, TurnDrawing } from './turn-draw';
import { arcAt, placeAt } from './turn-fold';
import type { Corner } from './turn-fold';

export type TurnHandle = {
  turn: (direction: 1 | -1) => void;
  /** Puts a turning page back. Returns false when nothing was turning. */
  cancel: () => boolean;
  /** Lands at once, because the reader goes somewhere else. A page that is still held does not count. */
  finish: () => void;
  /** Whether there is a page that way. */
  canTurn: (direction: 1 | -1) => boolean;
  /** Meanwhile no page can be used. */
  isTurning: () => boolean;
};

const turnTimes: Record<ReaderSettings['turnSpeed'], number> = { slow: 1100, medium: 700, fast: 380 };
const dragStart = 10;
/** How much longer than planned a turn may take. */
const graceMs = 800;
/** Beside the text, where a mouse takes hold of the page instead of starting a selection. */
const gripShare = 0.6;

type Press = {
  id: number;
  x: number;
  y: number;
  time: number;
  hadSelection: boolean;
  /** The mouse went down at the edge of the page. A finger may start anywhere. */
  isGrip: boolean;
  direction: 1 | -1 | null;
};

const hasSelection = () => {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed;
};
/** On an enlarged screen a finger moves the page around and never turns it. */
const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
const interactive = 'button, a, input, mark, [role="button"], .reflow-crop, .reflow-inline';
const ease = (share: number) => (share < 0.5 ? 2 * share * share : 1 - (2 - 2 * share) ** 2 / 2);

export function PagedView({ layout, spread, style, speed, bookmarked, onLand, onTurn, onRest, onTap, renderPage, ref }: {
  layout: BookLayout;
  spread: number;
  style: TurnStyle;
  speed: ReaderSettings['turnSpeed'];
  /** Pages with a ribbon. */
  bookmarked: ReadonlySet<number>;
  onLand: (spread: number) => void;
  /** A page starts to go over. */
  onTurn: () => void;
  /** The pages lie still, at the start and after each turn. */
  onRest: () => void;
  /** A tap or click that did nothing else. */
  onTap: () => void;
  renderPage: (page: number) => ReactNode;
  ref: Ref<TurnHandle>;
}) {
  const { pages, geometry } = layout;
  const { pagesPerSpread, pageWidth, pageHeight } = geometry;
  const bookWidth = pageWidth * pagesPerSpread;
  const spine = bookWidth - pageWidth;
  const size = { width: pageWidth, height: pageHeight };
  const spreadCount = Math.ceil(pages.length / pagesPerSpread);
  const desk = useRef<HTMLDivElement>(null);
  const book = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState<Turn | null>(null);
  const active = useRef<Turn | null>(null);
  const drawing = useRef<TurnDrawing>(null);
  const progress = useRef(0);
  const dragging = useRef(false);
  const corner = useRef<Corner>('bottom');
  const frame = useRef(0);
  const deadline = useRef(0);
  const press = useRef<Press | null>(null);

  const drawAt = (value: number, lift = 0) => {
    const x = placeAt(value, pageWidth);
    const arc = arcAt(x, size) + lift;
    progress.current = value;
    drawing.current?.draw(value, { x, y: corner.current === 'bottom' ? pageHeight - arc : arc });
  };
  /** How much higher the corner is than on its way over by itself. */
  const liftNow = () => {
    const place = drawing.current?.corner();
    if (!place) return 0;
    return (corner.current === 'bottom' ? pageHeight - place.y : place.y) - arcAt(place.x, size);
  };

  function clear() {
    cancelAnimationFrame(frame.current);
    window.clearTimeout(deadline.current);
    drawing.current?.clear();
    drawing.current = null;
    active.current = null;
    dragging.current = false;
    setTurn(null);
  }

  function land() {
    if (!active.current) return;
    const landed = landedSpread(active.current);
    clear();
    if (landed !== spread) onLand(landed);
  }

  function run() {
    cancelAnimationFrame(frame.current);
    window.clearTimeout(deadline.current);
    const from = progress.current;
    const lift = liftNow();
    const to = active.current?.target ?? 0;
    const duration = Math.max(160, turnTimes[speed] * (style === 'slide' ? 0.6 : 1) * Math.abs(to - from));
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = ease(elapsed);
      drawAt(from + (to - from) * eased, lift * (1 - eased));
      if (elapsed < 1) frame.current = requestAnimationFrame(step);
      else land();
    };
    frame.current = requestAnimationFrame(step);
    // A browser that has stopped drawing still has to get to the next page.
    deadline.current = window.setTimeout(land, duration + graceMs);
  }

  /** The page that holds the focus is about to become inert, and the arrow keys should go on working. */
  function keepFocus() {
    if (!book.current?.contains(document.activeElement)) return;
    book.current.closest<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  function begin(next: Turn, isDrag: boolean, from: Corner) {
    keepFocus();
    active.current = next;
    dragging.current = isDrag;
    corner.current = from;
    progress.current = next.target === 1 ? 0 : 1;
    setTurn(next);
  }

  function request(direction: 1 | -1) {
    if (dragging.current) return;
    const result = requestTurn(spread, spreadCount, active.current, direction);
    if (result.type === 'none') return;
    if (result.type === 'reverse') {
      active.current = { lower: active.current!.lower, target: result.target };
      run();
      return;
    }
    onTurn();
    if (style === 'none') {
      // A turn can still be under way when the setting changes.
      clear();
      keepFocus();
      onLand(landedSpread(result.turn));
      return;
    }
    if (result.type === 'finish-and-start') {
      clear();
      onLand(result.landed);
    }
    begin(result.turn, false, 'bottom');
  }

  function cancel() {
    if (!active.current) return false;
    const origin = active.current.lower === spread ? 0 : 1;
    active.current = { ...active.current, target: origin };
    dragging.current = false;
    press.current = null;
    run();
    return true;
  }

  function finish() {
    if (!dragging.current) return land();
    press.current = null;
    clear();
  }

  useImperativeHandle(ref, () => ({
    turn: request, cancel, finish, isTurning: () => active.current !== null,
    canTurn: (direction) => requestTurn(spread, spreadCount, active.current, direction).type !== 'none',
  }));
  const isResting = turn === null;
  useEffect(() => { if (isResting) onRest(); }, [isResting, onRest]);

  // The pages of a new turn exist only after React commits them.
  useLayoutEffect(() => {
    if (!turn || !book.current) return;
    drawing.current?.clear();
    drawing.current = style === 'slide' ? drawSlide(book.current, bookWidth, size) : drawCurl(book.current, size, corner.current);
    drawAt(progress.current);
    if (!dragging.current) run();
  }, [turn]);

  const latestLand = useRef(onLand);
  useLayoutEffect(() => { latestLand.current = onLand; });
  // A new layout replaces this view, and a turn already under way should still count.
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    window.clearTimeout(deadline.current);
    if (active.current && !dragging.current) latestLand.current(landedSpread(active.current));
  }, []);

  // Without this Chromium treats a quick swipe as a scroll that is still moving, and ignores
  // the next tap for about a second. React attaches touch listeners that cannot do it.
  useEffect(() => {
    const element = desk.current;
    if (!element) return;
    const claimSwipe = (event: TouchEvent) => {
      const start = press.current;
      const touch = event.touches[0];
      if (!start || !touch || event.touches.length > 1 || !event.cancelable || isZoomed()) return;
      // Dragging after a long press extends the selection, which belongs to the browser.
      if (start.hadSelection || hasSelection()) return;
      if (Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)) event.preventDefault();
    };
    element.addEventListener('touchmove', claimSwipe, { passive: false });
    return () => element.removeEventListener('touchmove', claimSwipe);
  }, []);

  /** Where a click turns the page: the desk and the margin beside the text. */
  function edgeOf(box: DOMRect) {
    return Math.max(44, geometry.marginInline + (box.width - bookWidth) / 2);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) {
      // A second finger means zooming.
      if (press.current?.direction != null) cancel();
      press.current = null;
      return;
    }
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const reach = (box.width - bookWidth) / 2 + geometry.marginInline * gripShare;
    const isGrip = event.pointerType !== 'touch' && !(event.target as Element).closest(interactive)
      && (event.clientX < box.left + reach || event.clientX > box.right - reach);
    press.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp,
      hadSelection: hasSelection(), isGrip, direction: null,
    };
  }

  /** The share of the way that the finger has gone from where it took hold to the other side. */
  function travelOf(start: Press, x: number) {
    const box = desk.current!.getBoundingClientRect();
    const middle = (box.left + box.right) / 2;
    const far = start.direction === 1 ? start.x - (middle - bookWidth / 2) : middle + bookWidth / 2 - start.x;
    const range = Math.max(far, bookWidth * 0.6);
    return Math.min(1, Math.max(0, ((start.x - x) * start.direction!) / range));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = press.current;
    if (!start || start.id !== event.pointerId || (event.pointerType !== 'touch' && !start.isGrip)) return;
    const dx = event.clientX - start.x;
    if (start.direction === null) {
      if (style === 'none' || active.current || start.hadSelection || hasSelection() || isZoomed()) return;
      if (Math.abs(dx) < dragStart || Math.abs(dx) < Math.abs(event.clientY - start.y) * 1.3) return;
      const direction = dx < 0 ? 1 : -1;
      const result = requestTurn(spread, spreadCount, null, direction);
      if (result.type !== 'start') return;
      start.direction = direction;
      event.currentTarget.setPointerCapture(event.pointerId);
      const box = event.currentTarget.getBoundingClientRect();
      onTurn();
      begin(result.turn, true, start.y < box.top + box.height * 0.4 ? 'top' : 'bottom');
    }
    if (!active.current) return;
    const travel = travelOf(start, event.clientX);
    const down = event.clientY - start.y;
    drawAt(start.direction === 1 ? travel : 1 - travel, (corner.current === 'bottom' ? -down : down) * 0.6);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = press.current;
    press.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const velocity = Math.abs(dx) / Math.max(1, event.timeStamp - start.time);
    if (start.direction !== null) {
      if (!active.current) return;
      const travelled = start.direction === 1 ? progress.current : 1 - progress.current;
      dragging.current = false;
      if (dragCompletes(travelled, velocity)) run();
      else cancel();
      return;
    }
    if (start.hadSelection || hasSelection() || isZoomed()) return;
    if (style === 'none' && (event.pointerType === 'touch' || start.isGrip) && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      request(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.hypot(dx, dy) > 6 || (event.target as Element).closest(interactive)) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left + edgeOf(box)) request(-1);
    else if (event.clientX > box.right - edgeOf(box)) request(1);
    else onTap();
  }

  function onPointerCancel() {
    const wasDragging = press.current?.direction != null;
    press.current = null;
    if (wasDragging) cancel();
  }

  const lower = turn?.lower;
  function placement(page: number): { side: 'left' | 'right'; role: PageRole | undefined; isVisible: boolean } {
    const side = pagesPerSpread === 2 && page % 2 === 1 ? 'right' : 'left';
    const pageSpread = Math.floor(page / pagesPerSpread);
    if (lower === undefined) return { side, role: undefined, isVisible: pageSpread === spread };
    const isVisible = pageSpread === lower || pageSpread === lower + 1;
    if (!isVisible) return { side, role: undefined, isVisible };
    if (style === 'slide') return { side, role: pageSpread === lower ? 'lower' : 'upper', isVisible };
    const front = (lower + 1) * pagesPerSpread - 1;
    const role = page === front ? 'front' : pagesPerSpread === 2 && page === front + 1 ? 'back' : pageSpread === lower ? 'still' : 'under';
    return { side, role, isVisible };
  }

  // The leaf is cut by a box that reaches far enough on every side, wherever the fold is.
  const reach = 2 * (pageWidth + pageHeight);
  const clipStyle: CSSProperties = {
    insetInlineStart: spine - reach, insetBlockStart: -reach, inlineSize: reach, blockSize: 2 * reach, transformOrigin: `${reach}px ${reach}px`,
  };
  const shadeStyle: CSSProperties = { inlineSize: pageWidth * 0.5, blockSize: 3 * pageHeight, insetBlockStart: -1.5 * pageHeight };
  const read = (spread + 1) / spreadCount;
  const thickness = Math.min(10, 2 + pages.length / 30);
  const edges = (share: number) => `${Math.round(thickness * share)}px`;
  const bookStyle = {
    inlineSize: bookWidth,
    blockSize: pageHeight,
    '--edges-left': edges(pagesPerSpread === 2 ? read : 0),
    '--edges-right': edges(1 - read),
  } as CSSProperties;

  return (
    <div
      ref={desk} className="reflow-desk" data-turns={style !== 'none' || undefined}
      // At the edge of the page the mouse takes hold of it, instead of selecting whatever is nearest.
      onMouseDown={(event) => {
        if (!press.current?.isGrip || press.current.hadSelection) return;
        event.preventDefault();
        event.currentTarget.closest<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
      }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
    >
      <div
        ref={book} className="reflow-book" style={bookStyle}
        data-spread={pagesPerSpread} data-turning={turn ? style : undefined}
      >
        <span className="reflow-edges" data-side="left" aria-hidden="true" />
        <span className="reflow-edges" data-side="right" aria-hidden="true" />
        {mountedPages(spread, pages.length, pagesPerSpread).map((page) => {
          const { side, role, isVisible } = placement(page);
          const isLeaf = role === 'front' || role === 'back';
          const isRight = side === 'right';
          return (
            <div key={page} className="reflow-clip" data-leaf={isLeaf ? role : undefined} style={isLeaf ? clipStyle : undefined}>
              <div className="reflow-unclip" style={isLeaf ? { insetInlineStart: reach, insetBlockStart: reach } : undefined}>
                {role === 'back' && <span className="reflow-cast" aria-hidden="true" style={{ inlineSize: pageWidth, blockSize: pageHeight, insetInlineStart: -pageWidth, transformOrigin: `${pageWidth}px 0` }} />}
                <div
                  data-page={page} data-side={side} className="reflow-page" data-role={role} inert={!isVisible || turn !== null}
                  style={{
                    inlineSize: pageWidth,
                    blockSize: pageHeight,
                    insetInlineStart: isLeaf ? (role === 'back' ? -pageWidth : 0) : isRight ? pageWidth : 0,
                    transformOrigin: role === 'back' ? `${pageWidth}px 0` : '0 0',
                    visibility: isVisible ? 'visible' : 'hidden',
                    paddingBlockStart: geometry.marginTop,
                    paddingInline: geometry.marginInline,
                  }}
                >
                  <div className="reflow-page-text reflow-text">{renderPage(page)}</div>
                  <span className="reflow-folio" aria-hidden="true">{page + 1}</span>
                  {bookmarked.has(page) && <span className="reflow-ribbon" aria-hidden="true" />}
                  <span className="reflow-shade" aria-hidden="true" style={role && role !== 'still' ? shadeStyle : undefined} />
                </div>
              </div>
            </div>
          );
        })}
        {turn && style === 'curl' && pagesPerSpread === 1 && (
          <div className="reflow-clip" data-leaf="back" style={clipStyle}>
            <div className="reflow-unclip" style={{ insetInlineStart: reach, insetBlockStart: reach }}>
              <span className="reflow-cast" aria-hidden="true" style={{ inlineSize: pageWidth, blockSize: pageHeight, insetInlineStart: -pageWidth, transformOrigin: `${pageWidth}px 0` }} />
              {/* The other side of a single page is blank paper. */}
              <div
                className="reflow-page reflow-blank" data-role="back" aria-hidden="true"
                style={{ inlineSize: pageWidth, blockSize: pageHeight, insetInlineStart: -pageWidth, transformOrigin: `${pageWidth}px 0` }}
              >
                <span className="reflow-shade" style={shadeStyle} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
