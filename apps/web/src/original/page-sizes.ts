import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageSize } from './layout';

const letter: PageSize = { width: 612, height: 792, rotation: 0 };

type Sizes = { known: ReadonlyMap<number, PageSize>; usual: PageSize };

/** The size that most measured pages have is the best guess for the others. */
function usualSize(known: ReadonlyMap<number, PageSize>): PageSize {
  const counts = new Map<string, { size: PageSize; count: number }>();
  for (const size of known.values()) {
    const key = `${size.width} ${size.height}`;
    const same = counts.get(key);
    if (same) same.count += 1;
    else counts.set(key, { size, count: 1 });
  }
  return [...counts.values()].reduce((best, next) => (next.count > best.count ? next : best)).size;
}

/**
 * Sizes of the pages, read only for those that come near the screen. Asking for all of them would
 * read a large part of a big file.
 */
export function usePageSizes(pdf: PDFDocumentProxy) {
  const [sizes, setSizes] = useState<Sizes | null>(null);
  const known = useRef(new Map<number, PageSize>());
  const asked = useRef(new Set<number>());
  const document = useRef(pdf);
  document.current = pdf;

  // The same file can be opened again to free memory. Questions to the closed one stay without an answer.
  useEffect(() => { asked.current = new Set(known.current.keys()); }, [pdf]);

  const measure = useCallback(async (pages: readonly number[]) => {
    const source = document.current;
    const missing = pages.filter((pageIndex) => !asked.current.has(pageIndex) && pageIndex < source.numPages);
    if (missing.length === 0) return;
    for (const pageIndex of missing) asked.current.add(pageIndex);
    const found = await Promise.all(missing.map(async (pageIndex) => {
      try {
        const page = await source.getPage(pageIndex + 1);
        const { width, height } = page.getViewport({ scale: 1 });
        const isReal = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
        return [pageIndex, isReal ? { width, height, rotation: page.rotate } : letter] as const;
      } catch {
        return null;
      }
    }));
    if (source !== document.current) return;
    for (const entry of found) if (entry) known.current.set(...entry);
    // A page that cannot be read still needs a place, where it says so.
    const all = known.current.size > 0 ? new Map(known.current) : new Map([[missing[0]!, letter]]);
    setSizes({ known: all, usual: usualSize(all) });
  }, []);

  return { sizes, measure };
}
