import type { Chapter } from '../document/chapters.ts';
import { isTextBlock } from '../document/model.ts';
import type { Block, Locator, PageWarning, ReflowDocument, SourceSpan } from '../document/model.ts';
import { createLocator, createPosition } from '../reflow/locator.ts';
import { buildWordIndex } from './word-index.ts';
import type { WordIndex } from './word-index.ts';

/** What a block says. Text inside a picture or a table counts too, because the reader can see it. */
export const passageOf = (block: Block) => (isTextBlock(block) ? block.text : block.extractedText);

/** Where a match is, for the list of results and for going there. */
export type Place = {
  locator: Locator;
  pageIndex: number | null;
  chapter: string | null;
  isPicture: boolean;
};

export function placeOf(document: ReflowDocument, block: Block, start: number, end: number, chapter: string | null): Place | null {
  const isPicture = !isTextBlock(block);
  const locator = isPicture ? createPosition(document, block.id, 0) : createLocator(document, [{ blockId: block.id, start, end }]);
  return locator && { locator, pageIndex: locator.source[0]?.pageIndex ?? null, chapter, isPicture };
}

/** The chapter that each block belongs to, as an index into `titles`, or -1 before the first one. */
export function chaptersOf(document: ReflowDocument, chapters: readonly Chapter[]) {
  const titles: string[] = [];
  const byStart = new Map<string, number>();
  for (const { startBlockId, title } of chapters) byStart.set(startBlockId, titles.push(title) - 1);
  let current = -1;
  return { titles, ofBlock: document.blocks.map(({ id }) => (current = byStart.get(id) ?? current)) };
}

const unread: readonly PageWarning[] = ['ocr-failed', 'ocr-required', 'text-unreadable'];

/** Zero-based pages whose text nobody could read, so no search finds it. */
export const unreadPages = ({ coverage }: ReflowDocument) => (
  coverage.filter(({ warnings }) => unread.some((warning) => warnings.includes(warning))).map(({ pageIndex }) => pageIndex)
);

/** Part 1 of a stored index: enough to count matches. */
export type StoredWords = {
  index: WordIndex;
  revisionId: string;
  chapters: string[];
  /** The first passage of each of the parts that follow. */
  chunkStarts: number[];
};

/** A few pages of the book, for excerpts and places. The boxes of a whole book would be too many small objects. */
export type StoredPassages = {
  ids: string[];
  texts: string[];
  /** 1 for a picture or a table. */
  pictures: Uint8Array<ArrayBuffer>;
  chapters: Int32Array<ArrayBuffer>;
  spanCounts: Uint32Array<ArrayBuffer>;
  /** Seven numbers for each span: page, box, start and end. */
  spans: Float32Array<ArrayBuffer>;
};

const chunkLength = 24_000;
const numbersPerSpan = 7;

function toChunk(blocks: readonly Block[], chapters: readonly number[]): StoredPassages {
  const spans = blocks.flatMap(({ sources }) => sources.flatMap(({ pageIndex, bbox, start, end }) => [pageIndex, ...bbox, start, end]));
  return {
    ids: blocks.map(({ id }) => id),
    texts: blocks.map(passageOf),
    pictures: Uint8Array.from(blocks, (block) => (isTextBlock(block) ? 0 : 1)),
    chapters: Int32Array.from(chapters),
    spanCounts: Uint32Array.from(blocks, ({ sources }) => sources.length),
    spans: Float32Array.from(spans),
  };
}

export function toStoredParts(document: ReflowDocument, chapters: readonly Chapter[]): [StoredWords, ...StoredPassages[]] {
  const { blocks, revisionId } = document;
  const { titles, ofBlock } = chaptersOf(document, chapters);
  const chunkStarts: number[] = [];
  let length = Infinity;
  blocks.forEach((block, index) => {
    if (length >= chunkLength) {
      chunkStarts.push(index);
      length = 0;
    }
    length += passageOf(block).length;
  });
  const chunks = chunkStarts.map((start, at) => {
    const end = chunkStarts[at + 1] ?? blocks.length;
    return toChunk(blocks.slice(start, end), ofBlock.slice(start, end));
  });
  return [{ index: buildWordIndex(blocks.map(passageOf)), revisionId, chapters: titles, chunkStarts }, ...chunks];
}

function toBlocks({ ids, texts, pictures, spanCounts, spans }: StoredPassages): Block[] {
  let at = 0;
  return ids.map((id, index): Block => {
    const sources: SourceSpan[] = [];
    for (let count = 0; count < spanCounts[index]!; count += 1, at += numbersPerSpan) {
      const [pageIndex, left, top, right, bottom, start, end] = spans.subarray(at, at + numbersPerSpan) as unknown as
        [number, number, number, number, number, number, number];
      sources.push({ pageIndex, bbox: [left, top, right, bottom], start, end });
    }
    const base = { id, sources, origin: 'digital', confidence: null } as const;
    return pictures[index]
      ? { ...base, type: 'region', kind: 'unknown', extractedText: texts[index]! }
      : { ...base, type: 'paragraph', text: texts[index]! };
  });
}

/** Neighbouring parts of a book as a small document, whose places are the same as in the whole one. */
export function toDocument({ revisionId }: StoredWords, chunks: readonly StoredPassages[]) {
  const document: ReflowDocument = { formatVersion: 1, revisionId, blocks: chunks.flatMap(toBlocks), coverage: [] };
  return { document, chapters: chunks.flatMap(({ chapters }) => [...chapters]) };
}
