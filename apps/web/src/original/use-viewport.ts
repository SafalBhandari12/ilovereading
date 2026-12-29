import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { displayBox } from '../reflow/source-geometry';
import { anchorAt, clampZoom, edge, layOut, mainPage, pagesBeside, pixelsPerPoint, rotationOf, scrollFor, shownSize } from './layout';
import type { Anchor, Area, Covered, ViewLayout, ViewZoom } from './layout';
import { usePageSizes } from './page-sizes';
import type { OriginalLayout, OriginalPlace } from './types';

export type ViewState = { layout: OriginalLayout; zoom: ViewZoom; turns: 0 | 1 | 2 | 3 };
type Scroll = { left: number; top: number };

/** A place further away than this many screens is shown at once. */
const nearScreens = 1.5;
const moveMs = 220;
/** Zoom steps that follow each other this quickly are one movement. A slow device needs long for one. */
const gestureMs = 1500;
/** After this long without movement the reader is looking. */
const settleMs = 120;

const prefersStillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** Bars that stand beside the pages cover nothing. The offsets do not change while a bar moves out of sight. */
function coveredOf(scroller: HTMLElement): Covered {
  const body = scroller.closest<HTMLElement>('.original-body');
  const view = scroller.closest('.original');
  const [header, bar] = [view?.querySelector<HTMLElement>('.original-header'), view?.querySelector<HTMLElement>('.original-bar')];
  if (!body || !header || !bar) return { top: 0, bottom: 0 };
  // Offsets are rounded, so bars beside the pages can seem to reach over them by a pixel.
  const over = (pixels: number) => (pixels > 1 ? pixels : 0);
  return {
    top: over(header.offsetTop + header.offsetHeight - body.offsetTop),
    bottom: over(body.offsetTop + body.offsetHeight - bar.offsetTop),
  };
}

/** Size of the scrolling area. While the view is hidden the last one stays, so nothing is laid out for nothing. */
function useArea(scroller: RefObject<HTMLElement | null>, onShown: () => void) {
  const [area, setArea] = useState<(Area & { covered: Covered }) | null>(null);
  const wasHidden = useRef(false);
  const read = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const { clientWidth: width, clientHeight: height } = element;
    if (width === 0 || height === 0) {
      wasHidden.current = true;
      return;
    }
    const covered = coveredOf(element);
    setArea((previous) => (
      previous?.width === width && previous.height === height && previous.covered.top === covered.top && previous.covered.bottom === covered.bottom
        ? previous : { width, height, covered }
    ));
    if (wasHidden.current) onShown();
    wasHidden.current = false;
  }, [scroller, onShown]);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [scroller, read]);
  // A notice that comes or goes moves the bars without a change of the area.
  useLayoutEffect(read);
  return area;
}

/**
 * Which pages are where. One anchor, a point of a page and its place in the window, is kept
 * through every change of the layout: another zoom, another window size, or a page above that
 * turned out to have another size. That is why nothing jumps.
 */
export function useViewport({ pdf, scroller, start, initial, onCurrent }: {
  pdf: PDFDocumentProxy;
  scroller: RefObject<HTMLDivElement | null>;
  start: number;
  initial: ViewState;
  /** The page being read changed. `isJump` is false while scrolling. */
  onCurrent: (pageIndex: number, isJump: boolean) => void;
}) {
  const pageCount = pdf.numPages;
  const [view, setView] = useState(initial);
  const [current, setCurrent] = useState(Math.min(Math.max(0, start), pageCount - 1));
  /** Counts up when the anchor has to be applied although the layout is the same. */
  const [moves, setMoves] = useState(0);
  const [near, setNear] = useState<readonly number[]>([]);
  const [settled, setSettled] = useState<Scroll>({ left: 0, top: 0 });
  const { sizes, measure } = usePageSizes(pdf);
  const area = useArea(scroller, useCallback(() => setMoves((count) => count + 1), []));

  const anchor = useRef<Anchor | null>(null);
  /** A box asked for before the view had a size, for example when a book opens at a found word. */
  const waiting = useRef<{ place: OriginalPlace; align: 'top' | 'middle' } | null>(null);
  const currentPage = useRef(current);
  /** Where the view was put by itself. A scroll event for this place says nothing about the reader. */
  const placed = useRef<Scroll | null>(null);
  const wantsSmooth = useRef(false);
  const animation = useRef(0);
  /** The point that a zoom under way holds on to. */
  const grip = useRef<{ anchor: Anchor; at: number } | null>(null);
  const speed = useRef({ top: 0, at: 0, isFast: false });

  useEffect(() => { void measure([currentPage.current]); }, [measure, pdf]);

  // The paged layouts depend on the page, the column does not.
  const shownPage = view.layout === 'scroll' ? 0 : current;
  const layout = useMemo<ViewLayout | null>(() => (sizes && area ? layOut({
    pageCount, area, covered: area.covered, zoom: view.zoom, turns: view.turns, layout: view.layout, pageIndex: shownPage,
    sizeOf: (pageIndex) => sizes.known.get(pageIndex) ?? sizes.usual,
  }) : null), [sizes, area, pageCount, view, shownPage]);

  const latest = useRef({ layout, area, view, sizes, onCurrent });
  latest.current = { layout, area, view, sizes, onCurrent };

  const makeCurrent = useCallback((pageIndex: number, isJump: boolean) => {
    if (pageIndex === currentPage.current) return;
    currentPage.current = pageIndex;
    setCurrent(pageIndex);
    latest.current.onCurrent(pageIndex, isJump);
  }, []);

  const readNear = useCallback(() => {
    const { layout, area } = latest.current;
    const element = scroller.current;
    if (!layout || !area || !element) return;
    const margin = area.height / 2;
    const pages = layout.pagesBetween(element.scrollTop - margin, element.scrollTop + area.height + margin);
    setNear((previous) => (sameList(previous, pages) ? previous : pages));
    void measure(pages);
  }, [measure, scroller]);

  const putAt = useCallback((left: number, top: number) => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTo({ left, top, behavior: 'instant' });
    placed.current = { left: element.scrollLeft, top: element.scrollTop };
  }, [scroller]);

  const stopMoving = useCallback(() => {
    window.cancelAnimationFrame(animation.current);
    animation.current = 0;
  }, []);

  /** Slides to the anchor. Its place is worked out in every frame, because pages on the way may change their size. */
  const slide = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const [from, began] = [element.scrollTop, performance.now()];
    const step = (now: number) => {
      const target = latest.current.layout && anchor.current && scrollFor(latest.current.layout, anchor.current);
      const share = Math.min(1, Math.max(0, (now - began) / moveMs));
      if (target) putAt(target.left, from + (target.top - from) * (1 - (1 - share) ** 3));
      readNear();
      animation.current = share < 1 && target ? window.requestAnimationFrame(step) : 0;
    };
    animation.current = window.requestAnimationFrame(step);
  }, [putAt, readNear, scroller]);

  useLayoutEffect(() => {
    if (!layout || !area) return;
    anchor.current ??= { pageIndex: currentPage.current, x: 0.5, y: 0, viewX: area.width / 2, viewY: edge, isWithin: true };
    const target = scrollFor(layout, anchor.current);
    const isSmooth = wantsSmooth.current && Math.abs((scroller.current?.scrollTop ?? 0) - (target?.top ?? 0)) < area.height * nearScreens;
    wantsSmooth.current = false;
    if (isSmooth) slide();
    else if (!animation.current && target) putAt(target.left, target.top);
    readNear();
    const element = scroller.current;
    if (element && !animation.current) setSettled({ left: element.scrollLeft, top: element.scrollTop });
  }, [layout, area, moves, putAt, readNear, slide, scroller]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let timer = 0;
    const onScroll = () => {
      const { layout, area } = latest.current;
      // A hidden element reports the top of the book.
      if (!layout || !area || element.clientWidth === 0) return;
      const now = performance.now();
      const { top, at } = speed.current;
      const isFast = Math.abs(element.scrollTop - top) > area.height * Math.max(0.5, (now - at) / 100);
      speed.current = { top: element.scrollTop, at: now, isFast };
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        speed.current.isFast = false;
        setSettled({ left: element.scrollLeft, top: element.scrollTop });
      }, settleMs);
      readNear();
      const isOwn = placed.current !== null
        && Math.abs(placed.current.top - element.scrollTop) <= 1 && Math.abs(placed.current.left - element.scrollLeft) <= 1;
      if (isOwn || animation.current) return;
      placed.current = null;
      anchor.current = anchorAt(layout, { left: element.scrollLeft, top: element.scrollTop }, area.width / 2, area.height / 3);
      const main = mainPage(layout, element.scrollTop, area);
      if (main !== null && latest.current.view.layout === 'scroll') makeCurrent(main, false);
    };
    /** The reader takes over from a slide that is under way. */
    const onTakeOver = () => {
      if (!animation.current) return;
      stopMoving();
      placed.current = null;
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    element.addEventListener('wheel', onTakeOver, { passive: true });
    element.addEventListener('pointerdown', onTakeOver, { passive: true });
    return () => {
      window.clearTimeout(timer);
      stopMoving();
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('wheel', onTakeOver);
      element.removeEventListener('pointerdown', onTakeOver);
    };
  }, [makeCurrent, readNear, scroller, stopMoving]);

  /** `align` says whether the box goes to the top, as for a chapter, or into the middle, as for a found word. */
  const goTo = useCallback(async ({ pageIndex, box }: OriginalPlace, { align = 'middle', isSmooth = false }: { align?: 'top' | 'middle'; isSmooth?: boolean } = {}) => {
    const { area, sizes, view } = latest.current;
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount) return;
    stopMoving();
    waiting.current = box && !area ? { place: { pageIndex, box }, align } : null;
    const width = area?.width ?? 0;
    const target: Anchor = { pageIndex, x: anchor.current?.x ?? 0.5, y: 0, viewX: anchor.current?.viewX ?? width / 2, viewY: edge, isWithin: true };
    if (box && area) {
      const [xMin, yMin, xMax, yMax] = displayBox(box, rotationOf(sizes?.known.get(pageIndex) ?? { width: 1, height: 1, rotation: 0 }, view.turns));
      target.y = align === 'top' ? yMin : (yMin + yMax) / 2;
      if (align === 'middle') Object.assign(target, { x: (xMin + xMax) / 2, viewX: width / 2, viewY: area.height / 3, isWithin: false });
    }
    anchor.current = target;
    wantsSmooth.current = isSmooth && view.layout === 'scroll' && !prefersStillness();
    setMoves((count) => count + 1);
    makeCurrent(pageIndex, true);
    if (!box || sizes?.known.has(pageIndex)) return;
    // Which way up the page stands is only known once it was read.
    await measure([pageIndex]);
    if (anchor.current !== target) return;
    const size = latest.current.sizes?.known.get(pageIndex);
    if (size && size.rotation !== 0) void goTo({ pageIndex, box }, { align });
  }, [makeCurrent, measure, pageCount, stopMoving]);

  useLayoutEffect(() => {
    if (area && waiting.current) void goTo(waiting.current.place, { align: waiting.current.align });
  }, [area, goTo]);

  /** To the next or previous page, or two pages when two are shown. */
  const turn = useCallback((direction: 1 | -1) => {
    const beside = pagesBeside(currentPage.current, pageCount, latest.current.view.layout);
    const wanted = direction === 1 ? beside.at(-1)! + 1 : beside[0]! - 1;
    if (wanted < 0 || wanted >= pageCount) return false;
    void goTo({ pageIndex: pagesBeside(wanted, pageCount, latest.current.view.layout)[0]! }, { isSmooth: true });
    return true;
  }, [goTo, pageCount]);

  /** Zoom of the page being read, as a share of its real size. */
  const zoomNow = useCallback(() => {
    if (typeof latest.current.view.zoom === 'number') return latest.current.view.zoom;
    const box = latest.current.layout?.boxOf(currentPage.current);
    return box ? box.scale / pixelsPerPoint : 1;
  }, []);

  /** Keeps what is under `point`, measured from the corner of the area, where it is. */
  const zoomTo = useCallback((zoom: ViewZoom, point?: { x: number; y: number }) => {
    const { layout, area, sizes, view } = latest.current;
    const element = scroller.current;
    if (!layout || !area || !sizes || !element) return;
    stopMoving();
    const size = shownSize(sizes.known.get(currentPage.current) ?? sizes.usual, view.turns);
    const next = typeof zoom === 'number' ? clampZoom(zoom, view.layout === 'scroll' ? pageCount : 1, size.height) : zoom;
    if (next === view.zoom) return;
    const [viewX, viewY] = [point?.x ?? area.width / 2, point?.y ?? area.height / 3];
    const now = performance.now();
    // A narrow page stands in the middle and slides away from the pointer until it fills the view.
    // The point from the start of the movement is therefore kept, not what is under the pointer now.
    const isSameGrip = point && grip.current?.anchor === anchor.current && grip.current && now - grip.current.at < gestureMs
      && Math.hypot(viewX - grip.current.anchor.viewX, viewY - grip.current.anchor.viewY) < 40;
    const found = isSameGrip
      ? { ...grip.current!.anchor, viewX, viewY }
      : anchorAt(layout, { left: element.scrollLeft, top: element.scrollTop }, viewX, viewY);
    anchor.current = found ?? anchor.current;
    grip.current = point && found ? { anchor: found, at: now } : null;
    // Several steps can come before React has rendered the first one.
    latest.current.view = { ...view, zoom: next };
    setView((previous) => ({ ...previous, zoom: next }));
  }, [pageCount, scroller, stopMoving]);

  /** Another arrangement starts at the top of the page being read. */
  const arrange = useCallback((change: Partial<Pick<ViewState, 'layout' | 'turns'>>) => {
    stopMoving();
    anchor.current = null;
    setView((previous) => ({ ...previous, ...change }));
  }, [stopMoving]);

  const isFast = useCallback(() => speed.current.isFast, []);

  return { view, area, layout, sizes, current, near, settled, goTo, turn, zoomTo, zoomNow, arrange, isFast };
}

export type Viewport = ReturnType<typeof useViewport>;
