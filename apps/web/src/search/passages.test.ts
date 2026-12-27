import { describe, expect, it } from 'vitest';
import type { Block, ReflowDocument } from '../document/model.ts';
import { createLocator, resolveLocator } from '../reflow/locator.ts';
import { excerptsOf } from './excerpt.ts';
import { chaptersOf, passageOf, placeOf, toDocument, toStoredParts, unreadPages } from './passages.ts';
import type { StoredPassages } from './passages.ts';
import { parseQuery } from './query.ts';
import { findMatches } from './word-index.ts';

const lines = ['The keeper lit the lamp at dusk. ', 'Rain came over the grey water, ', 'and nobody spoke of the boat.'];

/** A book of 400 paragraphs of three lines, a chapter every hundred and a table at the end. */
function makeBook(): ReflowDocument {
  const blocks = Array.from({ length: 400 }, (_, index): Block => {
    const text = `${lines.join('')} Number ${index}. ${'More words follow here. '.repeat(20)}`;
    let at = 0;
    const sources = [...lines, text.slice(lines.join('').length)].map((line, row) => {
      const start = at;
      at += line.length;
      return { pageIndex: Math.floor(index / 4), bbox: [0.1, 0.1 + (index % 4) * 0.2 + row * 0.03, 0.9, 0.12 + (index % 4) * 0.2 + row * 0.03] as const, start, end: at };
    });
    const base = { id: `b${index}`, sources, origin: 'digital', confidence: null } as const;
    return index % 100 === 0
      ? { ...base, type: 'heading', level: 1, text }
      : { ...base, type: 'paragraph', text };
  });
  blocks.push({
    id: 'table', type: 'region', kind: 'table', extractedText: 'Tide table high low', origin: 'rendered-source', confidence: null,
    sources: [{ pageIndex: 100, bbox: [0.1, 0.1, 0.9, 0.5], start: 0, end: 0 }],
  });
  return { formatVersion: 1, revisionId: 'r1', blocks, coverage: [] };
}

describe('stored parts', () => {
  const book = makeBook();
  const chapters = [0, 100, 200, 300].map((index) => (
    { id: `c${index}`, title: `Chapter ${index / 100 + 1}`, level: 1, startBlockId: `b${index}`, pageIndex: index / 4, inferred: true }
  ));
  const [words, ...chunks] = toStoredParts(book, chapters);

  /** What the search worker does for one match. */
  function placeFromParts(passage: number, input: string) {
    const query = parseQuery(input);
    const match = findMatches(words.index, query, 10_000).matches.find((each) => each.passage === passage)!;
    const chunk = words.chunkStarts.filter((start) => start <= passage).length - 1;
    const first = Math.max(0, chunk - 1);
    const { document, chapters: ofBlock } = toDocument(words, chunks.slice(first, chunk + 2) as StoredPassages[]);
    const at = passage - words.chunkStarts[first]!;
    const block = document.blocks[at]!;
    const [excerpt] = excerptsOf(passageOf(block), query, [match]);
    return placeOf(document, block, excerpt!.start, excerpt!.end, words.chapters[ofBlock[at]!] ?? null);
  }

  it('cuts the book into parts that together are the whole', () => {
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.flatMap(({ ids }) => ids)).toEqual(book.blocks.map(({ id }) => id));
  });

  it('gives the same place as the whole book, also at the edges of a part', () => {
    const edges = words.chunkStarts.flatMap((start) => [start, start - 1]).filter((index) => index >= 0);
    for (const passage of [...edges, 0, 1, 399]) {
      const place = placeFromParts(passage, '"over the grey"')!;
      const { text } = book.blocks[passage] as { text: string };
      const start = text.indexOf('over the grey');
      const whole = createLocator(book, [{ blockId: `b${passage}`, start, end: start + 13 }])!;
      expect(place.locator.ranges).toEqual(whole.ranges);
      expect(place.locator.quote).toEqual(whole.quote);
      expect(resolveLocator(book, place.locator)).toEqual({ status: 'verified', ranges: whole.ranges });
      expect(place.pageIndex).toBe(Math.floor(passage / 4));
      expect(place.chapter).toBe(`Chapter ${Math.floor(passage / 100) + 1}`);
    }
  });

  it('leads to a table by its picture', () => {
    const place = placeFromParts(400, 'tide')!;
    expect(place.isPicture).toBe(true);
    expect(resolveLocator(book, place.locator)).toEqual({ status: 'verified', ranges: [{ blockId: 'table', start: 0, end: 0 }] });
  });

  it('names no chapter before the first one', () => {
    expect(chaptersOf(book, chapters.slice(1)).ofBlock.slice(98, 102)).toEqual([-1, -1, 0, 0]);
  });
});

it('knows the pages that nobody could read', () => {
  const page = { totalRuns: 0, inBlocks: 0, inRegions: 0, excluded: [] };
  expect(unreadPages({ formatVersion: 1, revisionId: '', blocks: [], coverage: [
    { ...page, pageIndex: 0, warnings: ['ocr-failed'] },
    { ...page, pageIndex: 1, warnings: ['low-confidence-ocr'] },
    { ...page, pageIndex: 2, warnings: ['text-unreadable', 'graphics-unreadable'] },
  ] })).toEqual([0, 2]);
});
