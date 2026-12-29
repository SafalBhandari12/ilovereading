import { describe, expect, it } from 'vitest';
import { displayBox } from '../reflow/source-geometry';
import { anchorAt, clampZoom, edge, layOut, mainPage, nextZoom, pagesBeside, scrollFor, sourceBox } from './layout';
import type { LayoutRequest, PageSize } from './layout';

const letter: PageSize = { width: 612, height: 792, rotation: 0 };
const wide: PageSize = { width: 792, height: 612, rotation: 0 };
const area = { width: 824, height: 700 };
const request = (change: Partial<LayoutRequest> = {}): LayoutRequest => ({
  pageCount: 1000, sizeOf: () => letter, area, zoom: 'width', turns: 0, layout: 'scroll', pageIndex: 0, ...change,
});

describe('a column of pages', () => {
  it('fits every page to the width and adds up their heights', () => {
    const layout = layOut(request({ pageCount: 3, sizeOf: (page) => (page === 1 ? wide : letter) }));
    const [first, second, third] = [0, 1, 2].map((page) => layout.boxOf(page)!);
    expect([first!.width, second!.width, third!.width]).toEqual([800, 800, 800]);
    expect(first!.top).toBe(edge);
    expect(second!.top).toBe(first!.top + first!.height + 12);
    expect(second!.height).toBe(Math.round(800 * 612 / 792));
    expect(layout.height).toBe(third!.top + third!.height + edge);
    expect(layout.boxOf(3)).toBeNull();
  });

  it('leaves room under bars that lie over the pages, and starts and ends between them', () => {
    const covered = { top: 150, bottom: 60 };
    for (const layout of ['scroll', 'single'] as const) {
      const plain = layOut(request({ layout, pageCount: 3, zoom: 'page' }));
      const under = layOut(request({ layout, pageCount: 3, zoom: 'page', covered }));
      expect(under.boxOf(0)).toEqual({ ...plain.boxOf(0)!, top: plain.boxOf(0)!.top + 150 });
      expect(under.height).toBe(plain.height + 210);
      expect(under.rest).toEqual({ from: 150, to: plain.rest.to + 150 });
      const start = { pageIndex: 0, x: 0, y: 0, viewX: 0, viewY: edge };
      expect(scrollFor(under, { ...start, isWithin: true })!.top).toBe(150);
      // A reader may look at what lies under a bar.
      expect(scrollFor(under, { ...start, viewY: edge + 150 })!.top).toBe(0);
      expect(mainPage(under, 0, area)).toBe(0);
    }
    const column = layOut(request({ pageCount: 3, covered }));
    const last = scrollFor(column, { pageIndex: 2, x: 0, y: 1, viewX: 0, viewY: edge, isWithin: true })!;
    expect(last.top).toBe(column.rest.to);
    expect(mainPage(column, last.top, area)).toBe(2);
  });

  it('finds the pages of a part, without the gaps between them', () => {
    const layout = layOut(request());
    const box = layout.boxOf(500)!;
    expect(layout.pagesBetween(box.top + 1, box.top + 2)).toEqual([500]);
    expect(layout.pagesBetween(box.top - 1, box.top + 1)).toEqual([500]);
    expect(layout.pagesBetween(box.top - 13, box.top + 1)).toEqual([499, 500]);
    expect(layout.pagesBetween(0, 1e9)).toHaveLength(1000);
    expect(layout.pagesBetween(-500, 5)).toEqual([]);
  });

  it('stops growing at a comfortable size unless asked for the full width', () => {
    const big = { width: 2000, height: 900 };
    expect(layOut(request({ area: big, zoom: 'auto' })).boxOf(0)!.width).toBe(918);
    expect(layOut(request({ area: big, zoom: 'width' })).boxOf(0)!.width).toBe(1976);
    expect(layOut(request({ area: big, zoom: 'page' })).boxOf(0)!.height).toBe(876);
    expect(layOut(request({ area: big, zoom: 1 })).boxOf(0)!.width).toBe(816);
  });

  it('keeps a point where it is when the pages above turn out to be of another size', () => {
    const before = layOut(request());
    const scroll = { left: 0, top: before.boxOf(700)!.top + 321 };
    const anchor = anchorAt(before, scroll, 400, 200)!;
    expect(anchor.pageIndex).toBe(700);
    const after = layOut(request({ sizeOf: (page) => (page % 2 === 0 && page < 600 ? wide : letter) }));
    const moved = scrollFor(after, anchor)!;
    expect(moved.top).not.toBe(scroll.top);
    expect(moved.top - after.boxOf(700)!.top).toBeCloseTo(321, 6);
  });

  it('keeps the point under the pointer through a zoom', () => {
    const before = layOut(request({ zoom: 1 }));
    const scroll = { left: 0, top: before.boxOf(3)!.top + 100 };
    const pointer = { x: 610, y: 444 };
    const anchor = anchorAt(before, scroll, pointer.x, pointer.y)!;
    const after = layOut(request({ zoom: 3 }));
    const moved = scrollFor(after, anchor)!;
    const there = anchorAt(after, moved, pointer.x, pointer.y)!;
    expect(there.pageIndex).toBe(anchor.pageIndex);
    expect(there.x).toBeCloseTo(anchor.x, 9);
    expect(there.y).toBeCloseTo(anchor.y, 9);
  });

  it('counts both ends of the book as its first and last page', () => {
    const layout = layOut(request({ pageCount: 3, zoom: 0.5 }));
    const end = layout.height - area.height;
    expect(mainPage(layout, 0, area)).toBe(0);
    expect(mainPage(layout, end, area)).toBe(2);
    expect(mainPage(layout, layout.boxOf(1)!.top - 60, area)).toBe(1);
  });
});

describe('pages one by one', () => {
  it('shows two pages side by side after the cover', () => {
    expect(pagesBeside(0, 6, 'double')).toEqual([0]);
    expect(pagesBeside(2, 6, 'double')).toEqual([1, 2]);
    expect(pagesBeside(5, 6, 'double')).toEqual([5]);
    expect(pagesBeside(5, 6, 'single')).toEqual([5]);
    const layout = layOut(request({ layout: 'double', zoom: 'page', pageIndex: 4 }));
    const [left, right] = [layout.boxOf(3)!, layout.boxOf(4)!];
    expect(right.left).toBe(left.left + left.width + 2);
    expect(left.top).toBe(right.top);
    expect(layout.boxOf(5)).toBeNull();
    expect(layout.width).toBe(area.width);
    expect(layout.height).toBe(area.height);
  });
});

describe('rotation', () => {
  it('turns a box and back', () => {
    const box = [0.1, 0.2, 0.4, 0.25] as const;
    for (const rotation of [0, 90, 180, 270]) {
      sourceBox(displayBox(box, rotation), rotation).forEach((value, side) => expect(value).toBeCloseTo(box[side]!, 12));
    }
  });

  it('swaps the sides of a page for a quarter turn', () => {
    const box = layOut(request({ turns: 1, zoom: 1 })).boxOf(0)!;
    expect([box.width, box.height]).toEqual([1056, 816]);
  });
});

describe('zoom', () => {
  it('goes to the next step from anywhere', () => {
    expect(nextZoom(1.1, 1)).toBe(1.25);
    expect(nextZoom(1.25, 1)).toBe(1.5);
    expect(nextZoom(1.1, -1)).toBe(1);
    expect(nextZoom(0.1, -1)).toBe(0.1);
    expect(nextZoom(6, 1)).toBe(6);
  });

  it('never makes the pages higher than browsers can place', () => {
    expect(clampZoom(20, 10, 792)).toBe(6);
    expect(clampZoom(6, 20_000, 792) * 20_000 * 792 * 96 / 72).toBeLessThanOrEqual(15_000_001);
    expect(clampZoom(0.001, 10, 792)).toBe(0.1);
  });
});
