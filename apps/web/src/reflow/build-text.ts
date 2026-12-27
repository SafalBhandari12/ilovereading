import { findChapters } from '../document/chapters';
import type { Chapter, OutlineEntry } from '../document/chapters';
import type { ReflowDocument, SourcePage } from '../document/model';
import { reconstructPart } from '../document/reconstruct-parts';
import { bookFacts } from './book-facts';
import type { BookFacts } from './book-facts';
import { bookTexts } from './book-texts';
import type { SourcePageSize } from './source-geometry';

export type BookText = {
  document: ReflowDocument;
  facts: BookFacts;
  chapters: Chapter[];
  /** Why the original pages are the better start for this book. Null for most books, and for a part that cannot tell yet. */
  advice: { text: string } | null;
  /** Set while more pages are read: the text holds all of PDF pages 1 to `pages` and can still change. */
  soFar: { pages: number; pageCount: number } | null;
};

/** `unmeasured` are pages with pictures whose size only the PDF knows, because reading them failed. */
export type BuiltText = { text: BookText; unmeasured: number[] };

export type BookPages = {
  pages: readonly SourcePage[];
  /** The table of contents of the file. */
  outline?: readonly OutlineEntry[] | undefined;
  /** How many pages the PDF has. More than there are pages makes a text that is only good for now. */
  pageCount?: number | undefined;
};

/** The size as displayed, which the saved page already knows. */
function sizeOf({ width, height, rotation = 0 }: SourcePage): SourcePageSize {
  return rotation % 180 === 0 ? { width, height, rotation } : { width: height, height: width, rotation };
}

const isUnreadable = ({ warnings }: SourcePage) => warnings.includes('text-unreadable') && warnings.includes('graphics-unreadable');

/** Null when the pages so far hold nothing that is ready to read. A whole book always has a text, even an empty one. */
export function buildText({ pages, outline = [], pageCount = pages.length }: BookPages): BuiltText | null {
  const { document, completePages, isFinal } = reconstructPart(pages, pageCount);
  if (!isFinal && completePages === 0) return null;
  const picturePages = new Set(document.blocks.flatMap((block) => (
    (block.type === 'region' ? block.sources : block.inlineRegions ?? []).map(({ pageIndex }) => pageIndex)
  )));
  const shown = pages.filter(({ pageIndex }) => picturePages.has(pageIndex));
  const pageSizes = new Map(shown.filter((page) => !isUnreadable(page)).map((page) => [page.pageIndex, sizeOf(page)]));
  const chapters = findChapters(document, outline);
  return {
    text: {
      document, chapters, facts: bookFacts(document, pageSizes, chapters.map(({ pageIndex }) => pageIndex)),
      advice: document.advice ? { text: bookTexts.advice(document.advice.reasons) } : null,
      soFar: isFinal ? null : { pages: completePages, pageCount },
    },
    unmeasured: shown.filter(isUnreadable).map(({ pageIndex }) => pageIndex),
  };
}

/** JSON has no maps and sets. */
export function packText({ text, unmeasured }: BuiltText): string {
  const { pageSizes, startNotices, notices, apart } = text.facts;
  return JSON.stringify({ text: { ...text, facts: { pageSizes: [...pageSizes], startNotices: [...startNotices], notices: [...notices], apart: [...apart] } }, unmeasured });
}

export function unpackText(content: string): BuiltText {
  const { text, unmeasured } = JSON.parse(content) as BuiltText;
  const { pageSizes, startNotices, notices, apart } = text.facts;
  return { text: { ...text, facts: { pageSizes: new Map(pageSizes), startNotices: new Map(startNotices), notices: new Map(notices), apart: new Set(apart) } }, unmeasured };
}
