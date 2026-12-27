import type { NormBox } from '../document/model';
import type { OriginalLayout, OriginalZoom } from './types';

/** Points of a page after the page's own rotation. */
export type PageSize = { width: number; height: number; rotation: number };
export type Area = { width: number; height: number };
/** How much of the area lies under bars at its two ends while these are shown. */
export type Covered = { top: number; bottom: number };
/** Where a page lies in the scrolled content, in CSS pixels, and how many of them a point takes. */
export type PageBox = { pageIndex: number; left: number; top: number; width: number; height: number; scale: number };

/** `large` is what "Enlarge this page" in the book opens with. */
export type ViewZoom = OriginalZoom | 'large';

export const pixelsPerPoint = 96 / 72;
export const zoomSteps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6] as const;
const [minZoom, maxZoom] = [0.1, 6];
/** Type stops growing here when the width is fitted by itself, in pixels per point. */
const comfortableScale = 1.5;
/** Browsers stop placing things correctly somewhere beyond this height. */
const maxContentHeight = 15_000_000;

export const edge = 12;
const gap = 12;
const spine = 2;

const isTurned = (turns: number) => turns % 2 === 1;

/** A page as shown, with the reader's own quarter turns. */
export function shownSize({ width, height }: PageSize, turns: number): Area {
  return isTurned(turns) ? { width: height, height: width } : { width, height };
}

export const rotationOf = ({ rotation }: PageSize, turns: number) => (((rotation + turns * 90) % 360) + 360) % 360;

/** Turns a box on the page as shown back into the box on the unrotated page. */
export function sourceBox([xMin, yMin, xMax, yMax]: NormBox, rotation: number): NormBox {
  switch (rotation) {
    case 90: return [yMin, 1 - xMax, yMax, 1 - xMin];
    case 180: return [1 - xMax, 1 - yMax, 1 - xMin, 1 - yMin];
    case 270: return [1 - yMax, xMin, 1 - yMin, xMax];
    default: return [xMin, yMin, xMax, yMax];
  }
}

export function clampZoom(zoom: number, pageCount: number, pageHeight: number) {
  const highest = Math.min(maxZoom, maxContentHeight / (Math.max(1, pageCount) * pageHeight * pixelsPerPoint));
  return Math.min(Math.max(zoom, minZoom), highest);
}

function scaleOf(page: Area, room: Area, zoom: ViewZoom) {
  if (typeof zoom === 'number') return zoom * pixelsPerPoint;
  const width = Math.max(1, room.width) / page.width;
  if (zoom === 'width') return width;
  if (zoom === 'page') return Math.min(width, Math.max(1, room.height) / page.height);
  const fitted = Math.min(width, comfortableScale);
  return zoom === 'large' ? Math.max(fitted * 1.8, comfortableScale) : fitted;
}

/** Pages that are shown together. In the two-page layout the first page stands alone, as the cover of a book does. */
export function pagesBeside(pageIndex: number, pageCount: number, layout: OriginalLayout): number[] {
  if (layout !== 'double' || pageIndex === 0) return [pageIndex];
  const left = pageIndex % 2 === 1 ? pageIndex : pageIndex - 1;
  return left + 1 < pageCount ? [left, left + 1] : [left];
}

export type ViewLayout = {
  width: number;
  height: number;
  /** Null for a page that this layout does not show now. */
  boxOf: (pageIndex: number) => PageBox | null;
  /** Pages that touch this part of the content, in order. */
  pagesBetween: (top: number, bottom: number) => number[];
  /**
   * How far the content is scrolled at its beginning and at its end. Beyond them is only the empty room
   * that lets the first and the last lines come out from under the bars.
   */
  rest: { from: number; to: number };
};

export type LayoutRequest = {
  pageCount: number;
  sizeOf: (pageIndex: number) => PageSize;
  area: Area;
  covered?: Covered | undefined;
  zoom: ViewZoom;
  turns: number;
  layout: OriginalLayout;
  /** Decides which pages the paged layouts show. */
  pageIndex: number;
};

const nothing: Covered = { top: 0, bottom: 0 };

function restOf(height: number, area: Area, covered: Covered) {
  return { from: covered.top, to: Math.max(covered.top, height - covered.bottom - area.height) };
}

export function layOut(request: LayoutRequest): ViewLayout {
  return request.layout === 'scroll' ? layOutColumn(request) : layOutSpread(request);
}

function layOutColumn({ pageCount, sizeOf, area, covered = nothing, zoom, turns }: LayoutRequest): ViewLayout {
  const tops = new Float64Array(pageCount + 1);
  const room = { width: area.width - 2 * edge, height: area.height - 2 * edge };
  const measure = (pageIndex: number) => {
    const size = shownSize(sizeOf(pageIndex), turns);
    const scale = scaleOf(size, room, zoom);
    return { scale, width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
  };
  let widest = 0;
  let top = covered.top + edge;
  for (let index = 0; index < pageCount; index += 1) {
    const { width, height } = measure(index);
    tops[index] = top;
    top += height + gap;
    widest = Math.max(widest, width);
  }
  tops[pageCount] = top;
  const column = top - gap + edge - covered.top;
  const content = { width: Math.max(area.width, widest + 2 * edge), height: Math.max(area.height, column) + covered.top + covered.bottom };
  // Few low pages stand in the middle.
  const shift = Math.max(0, (area.height - column) / 2);

  const boxOf = (pageIndex: number) => {
    if (pageIndex < 0 || pageIndex >= pageCount) return null;
    const { scale, width, height } = measure(pageIndex);
    return { pageIndex, left: Math.round((content.width - width) / 2), top: tops[pageIndex]! + shift, width, height, scale };
  };
  return {
    ...content,
    rest: restOf(content.height, area, covered),
    boxOf,
    pagesBetween(from, to) {
      let low = 0;
      let high = pageCount - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (tops[middle]! + shift <= from) low = middle;
        else high = middle - 1;
      }
      const pages: number[] = [];
      for (let index = low; index < pageCount && tops[index]! + shift < to; index += 1) {
        // The gap below a page belongs to nobody.
        if (tops[index + 1]! + shift - gap > from) pages.push(index);
      }
      return pages;
    },
  };
}

function layOutSpread({ pageCount, sizeOf, area, covered = nothing, zoom, turns, layout, pageIndex }: LayoutRequest): ViewLayout {
  const pages = pagesBeside(pageIndex, pageCount, layout);
  const columns = layout === 'double' ? 2 : 1;
  const room = { width: (area.width - 2 * edge - (columns - 1) * spine) / columns, height: area.height - 2 * edge };
  const sizes = pages.map((index) => {
    const size = shownSize(sizeOf(index), turns);
    const scale = scaleOf(size, room, zoom);
    return { scale, width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
  });
  const total = sizes.reduce((sum, { width }) => sum + width, 0) + (sizes.length - 1) * spine;
  const tallest = Math.max(...sizes.map(({ height }) => height));
  const width = Math.max(area.width, total + 2 * edge);
  const inner = Math.max(area.height, tallest + 2 * edge);
  const height = inner + covered.top + covered.bottom;
  let left = Math.round((width - total) / 2);
  const boxes = sizes.map((size, index) => {
    const box = { pageIndex: pages[index]!, left, top: covered.top + Math.round((inner - size.height) / 2), ...size };
    left += size.width + spine;
    return box;
  });
  return {
    width,
    height,
    rest: restOf(height, area, covered),
    boxOf: (index) => boxes.find((box) => box.pageIndex === index) ?? null,
    pagesBetween: (from, to) => boxes.filter((box) => box.top < to && box.top + box.height > from).map((box) => box.pageIndex),
  };
}

/** A point of a page, 0 to 1 on the page as shown, and where in the window onto the pages it is. */
export type Anchor = {
  pageIndex: number; x: number; y: number; viewX: number; viewY: number;
  /** The view stays within the ends of the content, unless the reader has scrolled beyond them. */
  isWithin?: boolean;
};

/** What lies at a point of the view, or nearest to it. */
export function anchorAt(layout: ViewLayout, scroll: { left: number; top: number }, viewX: number, viewY: number): Anchor | null {
  const [x, y] = [scroll.left + viewX, scroll.top + viewY];
  const near = layout.pagesBetween(y - gap, y + gap);
  const boxes = near.flatMap((pageIndex) => layout.boxOf(pageIndex) ?? []);
  const distance = (box: PageBox) => (
    Math.max(box.left - x, x - box.left - box.width, 0) + Math.max(box.top - y, y - box.top - box.height, 0)
  );
  const box = boxes.sort((a, b) => distance(a) - distance(b))[0];
  if (!box) return null;
  const isWithin = scroll.top >= layout.rest.from - 1 && scroll.top <= layout.rest.to + 1;
  return { pageIndex: box.pageIndex, x: (x - box.left) / box.width, y: (y - box.top) / box.height, viewX, viewY, isWithin };
}

/** The scroll position that puts an anchor back where it was. */
export function scrollFor(layout: ViewLayout, { pageIndex, x, y, viewX, viewY, isWithin }: Anchor): { left: number; top: number } | null {
  const box = layout.boxOf(pageIndex);
  if (!box) return null;
  const top = box.top + y * box.height - viewY;
  return { left: box.left + x * box.width - viewX, top: isWithin ? Math.min(layout.rest.to, Math.max(layout.rest.from, top)) : top };
}

/** The page that takes most of the view. Both ends of the book count as its first and last page. */
export function mainPage(layout: ViewLayout, scrollTop: number, area: Area): number | null {
  const pages = layout.pagesBetween(scrollTop, scrollTop + area.height);
  if (pages.length === 0) return null;
  if (scrollTop <= layout.rest.from + 1) return pages[0]!;
  if (scrollTop >= layout.rest.to - 1) return pages.at(-1)!;
  let best = { pageIndex: pages[0]!, shown: 0 };
  for (const pageIndex of pages) {
    const box = layout.boxOf(pageIndex)!;
    const shown = Math.min(box.top + box.height, scrollTop + area.height) - Math.max(box.top, scrollTop);
    if (shown > best.shown + 1) best = { pageIndex, shown };
  }
  return best.pageIndex;
}

/** The next larger or smaller step from any zoom. */
export function nextZoom(zoom: number, direction: 1 | -1) {
  const steps = direction === 1 ? zoomSteps : [...zoomSteps].reverse();
  return steps.find((step) => (step - zoom) * direction > 0.01) ?? zoom;
}
