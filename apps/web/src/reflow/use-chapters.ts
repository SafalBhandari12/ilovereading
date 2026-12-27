import { useMemo } from 'react';
import type { ReflowDocument } from '../document/model';
import type { BookLayout } from './layout-document';
import { resolvePosition } from './locator';
import type { BookText } from './open-book';
import { pageAt } from './paginate';
import { chapterOfPage } from './reader-panels';
import { readerTexts as texts } from './reader-texts';
import type { Place } from './use-position';

const noChapters: BookText['chapters'] = [];
const blockIndexes = (document: ReflowDocument | null) => new Map(document?.blocks.map(({ id }, index) => [id, index]));

/** The chapters with the pages they start on as the book is laid out now, and the one that is being read. */
export function useChapters({ text, document, layout, isText, position, pageIndex }: {
  text: BookText | null;
  document: ReflowDocument | null;
  layout: BookLayout | null;
  isText: boolean;
  position: Place | null | undefined;
  /** The page of the PDF that is shown when the original is. */
  pageIndex: number;
}) {
  const chapters = text?.chapters ?? noChapters;
  const indexes = useMemo(() => blockIndexes(document), [document]);

  const entries = useMemo(() => {
    const pages = isText && layout && !layout.isPartial && layout.geometry.mode === 'paged' ? layout.pages : null;
    return chapters.map(({ id, title, level, startBlockId, pageIndex: pdfPage }) => {
      const block = indexes.get(startBlockId);
      return {
        id, title, level,
        page: pages && block !== undefined ? texts.chapterPage(pageAt(pages, block, 0) + 1) : texts.chapterPdfPage(pdfPage + 1),
      };
    });
  }, [chapters, indexes, isText, layout]);

  const current = useMemo(() => {
    if (!isText || !document) return chapterOfPage(chapters, pageIndex);
    const range = position ? resolvePosition(document, position.locator)?.range : undefined;
    const at = indexes.get(range?.blockId ?? '') ?? 0;
    return chapters.filter(({ startBlockId }) => (indexes.get(startBlockId) ?? Infinity) <= at).at(-1) ?? null;
  }, [chapters, document, indexes, isText, pageIndex, position]);

  return { chapters, entries, current };
}
