import { expect, test } from 'vitest';
import type { SourcePage } from './model.ts';
import { findChangedPages, isPartDue, reconstructPart, reconstructWhileReading } from './reconstruct-parts.ts';
import type { DocumentPart } from './reconstruct-parts.ts';
import { reconstruct } from './reconstruct.ts';
import { column, page, prose, run, texts } from './test-pages.ts';

const letters = 'abcdefghijklmnopqrstuvwxyz';
/** Each page has two paragraphs with words of its own, and the second one ends on the next page. */
const book = (count: number) => Array.from({ length: count }, (_, pageIndex) => {
  const name = `${letters[Math.floor(pageIndex / 26)]}${letters[pageIndex % 26]}`;
  const own = (part: string) => prose.map((line) => line.replace(/^\w+/, (word) => `${word} ${part}${name}`));
  return page([
    run('THE FERRY', 60, 30, { size: 7 }), run(`and so ended ${name}.`, 60, 80, { runWidth: 80, size: 7 }), ...column(60, 93, own('q')).map((line, index) => ({ ...line, bbox: index ? line.bbox : [0.175, line.bbox[1], line.bbox[2], line.bbox[3]] as typeof line.bbox })),
    ...column(60, 540, own('z').slice(0, 2)), run(String(pageIndex + 1), 200, 580, { size: 7 }),
  ], { pageIndex });
});

async function* arriving(pages: SourcePage[]) {
  for (const own of pages) yield own;
}

test('a long book is handed over in growing parts, and the last one is what the whole gives', async () => {
  const pages = book(50);
  const parts: DocumentPart[] = [];
  for await (const part of reconstructWhileReading(arriving(pages), pages.length)) parts.push(part);
  expect(parts.map(({ pagesRead, isFinal }) => [pagesRead, isFinal])).toEqual([[12, false], [24, false], [48, false], [50, true]]);
  expect(parts.at(-1)!.document).toEqual(reconstruct(pages));
  expect(new Set(parts.map(({ document }) => document.revisionId)).size).toBe(4);
});

test('a part holds only pages whose text is all there', () => {
  const pages = book(12);
  const { document, completePages } = reconstructPart(pages, 30);
  // The last paragraph of page 11 runs on into page 12, so page 11 is not ready. The one of page 10 is whole.
  expect(completePages).toBe(10);
  expect(document.coverage.map(({ pageIndex }) => pageIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(texts(document).at(-1)).toMatch(/^The zaj .* and so ended ak\.$/);
  expect(texts(document)).not.toContain('THE FERRY');
});

test('a footnote below a paragraph that goes on stays with its page', () => {
  const note = (pageIndex: number) => [run('1', 60, 566, { size: 4 }), run(`Note of page ${pageIndex + 1}.`, 66, 568, { size: 6 })];
  const pages = book(12).map((own, pageIndex) => ({ ...own, runs: [...own.runs, ...note(pageIndex)] }));
  const { document, completePages } = reconstructPart(pages, 30);
  const all = texts(document).join('\n');
  expect(completePages).toBe(10);
  for (let index = 1; index <= 10; index += 1) expect(all).toContain(`Note of page ${index}.`);
  expect(all).not.toContain('Note of page 11.');
});

test('there is no part while no page of it is whole', async () => {
  const line = (pageIndex: number, index: number) => `and so the boat ${letters[pageIndex]}${letters[index]} went on along the quay to the`;
  const open = (count: number) => Array.from({ length: count }, (_, pageIndex) =>
    page(Array.from({ length: 24 }, (_, index) => run(line(pageIndex, index), 60, 80 + index * 13, { runWidth: 280 })), { pageIndex }));
  const blank = Array.from({ length: 11 }, (_, pageIndex) => page([], { pageIndex }));
  for (const pages of [open(2), open(12), [...blank, page(column(60, 80), { pageIndex: 11 })]]) {
    const { completePages, document } = reconstructPart(pages, 60);
    expect([completePages, document.blocks, document.coverage]).toEqual([0, [], []]);
  }
  const parts: DocumentPart[] = [];
  for await (const part of reconstructWhileReading(arriving(open(12)), 60)) parts.push(part);
  expect(parts.map(({ isFinal }) => isFinal)).toEqual([true]);
});

test('a part says that the original pages are the better start when its own pages show it', () => {
  const formulas = (count: number) => Array.from({ length: count }, (_, pageIndex) => page([
    ...column(60, 60), run('x = y + z', 170, 200, { size: 10, runWidth: 60 }), run('(1)', 330, 200), ...column(60, 240),
  ], { pageIndex }));
  expect(reconstructPart(formulas(12), 60).document.advice?.reasons).toContain('mathematics');
  // Three pages could be all the formulas there are.
  expect(reconstructPart(formulas(4), 60).document).not.toHaveProperty('advice');
  expect(reconstructPart(book(12), 60).document).not.toHaveProperty('advice');
});

test('a book that ends early is still complete', async () => {
  const pages = book(3);
  const parts: DocumentPart[] = [];
  for await (const part of reconstructWhileReading(arriving(pages), 40)) parts.push(part);
  expect(parts).toEqual([{ document: reconstruct(pages), pagesRead: 3, completePages: 3, isFinal: true }]);
});

test('parts are due when the number of pages has doubled', () => {
  expect(Array.from({ length: 100 }, (_, index) => index + 1).filter((done) => isPartDue(done, 100))).toEqual([12, 24, 48, 96, 100]);
});

test('only pages that read differently have changed', () => {
  const pages = book(24);
  const early = reconstructPart(pages.slice(0, 12), 24).document;
  // The paragraph that ran into the last page was missing before.
  expect(findChangedPages(early, reconstruct(pages))).toEqual(Array.from({ length: 14 }, (_, index) => index + 10));
  expect(findChangedPages(early, early)).toEqual([]);
});
