import { describe, expect, it } from 'vitest';
import type { SourcePage, TextRun } from '../document/model';
import { buildText, packText, unpackText } from './build-text';
import { copiedText } from './copied-text';
import { isPartWorthwhile } from './text-parts';

const width = 480;
const height = 640;
function run(text: string, x: number, y: number, size = 11, extra: Partial<TextRun> = {}): TextRun {
  return { text, origin: 'digital', fontSize: size / height, bbox: [x / width, y / height, (x + text.length * size * 0.5) / width, (y + size) / height], ...extra };
}
const sentence = 'The ferry left before the fog had lifted from the water and nobody saw it';
function page(pageIndex: number, title?: string): SourcePage {
  return {
    pageIndex, width, height, graphics: [], warnings: [],
    runs: [
      ...(title ? [run(title, 40, 40, 20, { bold: true })] : []),
      ...Array.from({ length: 30 }, (_, line) => run(line % 6 === 5 ? `It was page ${pageIndex + 1}, part ${line}.` : sentence, 40, 80 + line * 15)),
    ],
  };
}
const pages = Array.from({ length: 14 }, (_, index) => page(index, index % 5 === 0 ? `Chapter of page ${index + 1}` : undefined));

describe('the text of a book', () => {
  it('has chapters from the headings, or from the table of contents of the file', () => {
    expect(buildText({ pages })!.text.chapters.map(({ title, pageIndex, inferred }) => [title, pageIndex, inferred])).toEqual([
      ['Chapter of page 1', 0, true], ['Chapter of page 6', 5, true], ['Chapter of page 11', 10, true],
    ]);
    const outline = [{ title: 'The harbour', level: 1, pageIndex: 0 }, { title: 'The ferry', level: 1, pageIndex: 7 }];
    expect(buildText({ pages, outline })!.text.chapters.map(({ title, pageIndex, inferred }) => [title, pageIndex, inferred])).toEqual([
      ['The harbour', 0, false], ['The ferry', 7, false],
    ]);
  });

  it('is only good for now while pages are missing, and says which ones it holds', () => {
    const { text } = buildText({ pages, pageCount: 40 })!;
    expect(text.soFar).toEqual({ pages: 13, pageCount: 40 });
    expect(Math.max(...text.document.blocks.flatMap(({ sources }) => sources.map(({ pageIndex }) => pageIndex)))).toBe(12);
    expect(buildText({ pages })!.text.soFar).toBeNull();
  });

  it('does not count a page whose last paragraph is still open, and is nothing without a whole page', () => {
    const open = (pageIndex: number): SourcePage => ({
      ...page(pageIndex), runs: Array.from({ length: 36 }, (_, line) => run(`on page ${pageIndex} in line ${line} the ferry left before the fog had lifted from the water`, 40, 80 + line * 15)),
    });
    expect(buildText({ pages: [...pages.slice(0, 11), open(11), open(12), open(13)], pageCount: 40 })!.text.soFar).toEqual({ pages: 11, pageCount: 40 });
    expect(buildText({ pages: [open(0), open(1)], pageCount: 40 })).toBeNull();
    expect(buildText({ pages: [], pageCount: 0 })!.text.document.blocks).toEqual([]);
  });

  it('says why the original pages are the better start', () => {
    const poor = pages.map((source) => ({ ...source, warnings: ['ocr-failed' as const] }));
    expect(buildText({ pages: poor })!.text.advice?.text).toBe('This scan is hard to read, so many words of the text may be wrong.');
    expect(buildText({ pages })!.text.advice).toBeNull();
    // A part says so too when its pages are enough to tell.
    expect(buildText({ pages: poor, pageCount: 40 })!.text.advice).not.toBeNull();
    expect(buildText({ pages: poor.slice(0, 3), pageCount: 40 })!.text.advice).toBeNull();
  });
});

describe('a part of a long book', () => {
  const wants = (pagesRead: number, builtPages = 0, msSinceLast = 60_000, pageCount = 1000) => isPartWorthwhile({ pagesRead, pageCount, builtPages, msSinceLast });
  it('comes early and then for twice the pages', () => {
    expect([11, 12, 700, 800].map((count) => wants(count))).toEqual([false, true, true, false]);
    expect([13, 23, 24].map((count) => wants(count, 12))).toEqual([false, false, true]);
  });
  it('is not made when it would be replaced at once', () => {
    expect(wants(24, 12, 3000)).toBe(false);
    expect(wants(12, 0, 60_000, 14)).toBe(false);
  });
});

describe('copied text', () => {
  const source = [{ pageIndex: 0, bbox: [0, 0, 1, 1] as const, start: 0, end: 0 }];
  const text = (id: string, words: string, more = {}) => ({ id, type: 'paragraph' as const, text: words, sources: source, origin: 'digital' as const, confidence: null, ...more });
  const all = (blocks: ReturnType<typeof text>[]) => copiedText({ blocks }, blocks.map(({ id, text: { length } }) => ({ blockId: id, start: 0, end: length })));
  it('has an empty line between paragraphs and keeps the lines of a poem', () => {
    expect(all([
      text('a', 'Prose.'), text('b', 'One line\nand another', { lines: [{ start: 0, indent: 0 }, { start: 9, indent: 1 }] }),
      text('c', 'a third', { lines: [{ start: 0, indent: 0 }], continuesLines: true }), text('d', 'Prose again.'),
    ])).toBe('Prose.\n\nOne line\nand another\na third\n\nProse again.');
  });
  it('has the words of small pictures, and a mark for one that nobody can read', () => {
    const inlineRegions = [
      { at: 4, bbox: [0, 0, 1, 1] as const, pageIndex: 0, kind: 'fraction' as const, extractedText: '3/4' },
      { at: 15, bbox: [0, 0, 1, 1] as const, pageIndex: 0, kind: 'icon' as const },
    ];
    expect(all([text('a', 'Add cup of oil ', { inlineRegions })])).toBe('Add 3/4 cup of oil \uFFFC');
    expect(copiedText({ blocks: [text('a', 'Add cup of oil ', { inlineRegions })] }, [{ blockId: 'a', start: 4, end: 7 }])).toBe('3/4 cup');
  });

  it('survives being stored', () => {
    const built = buildText({ pages: pages.map((source, index) => (index === 3 ? { ...source, warnings: ['uncertain-order'] } : source)) })!;
    expect(built.text.facts.startNotices.size).toBe(1);
    expect(unpackText(packText(built))).toEqual(built);
  });
});
