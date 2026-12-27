import type { PDFDocumentProxy } from 'pdfjs-dist';
import { describe, expect, test } from 'vitest';
import { findChapters, readOutline } from './chapters.ts';
import type { OutlineEntry } from './chapters.ts';
import type { Block, SourcePage, TextBlock } from './model.ts';
import { reconstruct } from './reconstruct.ts';
import { column, page, run } from './test-pages.ts';

const block = (id: string, type: TextBlock['type'], text: string, pageIndex = 0, y = 0.1, extra: Partial<TextBlock> = {}) => ({
  id, type, text, origin: 'digital', confidence: null, ...(type === 'heading' ? { level: 1 } : {}),
  sources: [{ pageIndex, start: 0, end: text.length, bbox: [0.1, y, 0.8, y + 0.03] }], ...extra,
}) as Block;
const summary = (blocks: Block[], outline?: OutlineEntry[]) =>
  findChapters({ blocks }, outline).map(({ title, level, startBlockId }) => [title, level, startBlockId]);

describe('chapters from headings', () => {
  test('take a number and the name below it as one title', () => {
    const blocks = [
      block('a', 'paragraph', 'For my sister.'), block('b', 'heading', 'CHAPTER I', 1), block('c', 'heading', 'The Ferry', 1, 0.15), block('d', 'paragraph', 'It left early.', 1, 0.3),
      block('e', 'heading', 'CHAPTER II', 4), block('f', 'paragraph', 'It came back.', 4, 0.3),
    ];
    expect(summary(blocks)).toEqual([['CHAPTER I. The Ferry', 1, 'b'], ['CHAPTER II', 1, 'e']]);
    expect(findChapters({ blocks })[0]).toMatchObject({ pageIndex: 1, inferred: true });
  });

  test('join a title that takes two lines, and keep two titles apart', () => {
    const long = [block('a', 'heading', '2.1 The Common Processes', 0, 0.1), block('b', 'heading', 'and the Engine', 0, 0.135), block('c', 'heading', '2.2 Use', 0, 0.17)];
    expect(summary(long)).toEqual([['2.1 The Common Processes and the Engine', 1, 'a'], ['2.2 Use', 1, 'c']]);
  });

  test('leave out blots that recognition took for large type', () => {
    const read = { origin: 'ocr' } as const;
    expect(summary([block('a', 'heading', 'XN', 0, 0.1, read), block('b', 'heading', '58', 1, 0.1, read), block('c', 'heading', 'mummy.', 2, 0.1, read), block('d', 'heading', 'The Cyclone', 3, 0.1, read)]))
      .toEqual([['The Cyclone', 1, 'd']]);
  });

  test('leave out bold sentences, bullets and lines of a list of contents', () => {
    const blocks = [
      block('a', 'heading', 'The Harbour'), block('b', 'heading', '• The harbour took in more boats than in any year before the war.'),
      block('c', 'heading', 'In the second year the number of boats that came in every week fell to'), block('d', 'paragraph', 'nine, and nobody knew why.'),
      block('e', 'heading', 'The boats that were counted are those of the ten towns on the coast.3'), block('f', 'heading', 'boats (see the second part).'),
      block('g', 'heading', 'It then looks like this:'), block('h', 'heading', 'Boats and Towns . . 16'), block('i', 'heading', 'boat.name'), block('j', 'heading', 'The Boats of the Ten Towns on the Coast of the North'),
    ];
    expect(summary(blocks).map(([title]) => title)).toEqual(['The Harbour', 'boat.name', 'The Boats of the Ten Towns on the Coast of the North']);
  });

  test('leave out the names of tables, the labels of pictures and page headers of a scan', () => {
    const read = { origin: 'ocr' } as const;
    const figure = { id: 'x', type: 'region', kind: 'figure', extractedText: '', origin: 'rendered-source', confidence: null, sources: [{ pageIndex: 2, start: 0, end: 0, bbox: [0.4, 0.3, 0.9, 0.8] }] } as Block;
    const small = (id: string, title: string, y: number, x = 0.1): Block => ({ ...block(id, 'heading', title, 2, y, read), sources: [{ pageIndex: 2, start: 0, end: title.length, bbox: [x, y, x + 0.2, y + 0.03] }] });
    const blocks = [
      block('a', 'caption', 'Table 4.'), block('b', 'heading', 'Boats by Harbour'), block('c', 'heading', 'THE FERRY 75', 1, 0.05, read), block('d', 'heading', 'The Return', 1, 0.3, read),
      figure, small('e', 'MAST', 0.4), small('f', 'RUDDER', 0.5, 0.6), small('g', 'Parts of a boat', 0.6),
    ];
    expect(summary(blocks).map(([title]) => title)).toEqual(['The Return', 'Parts of a boat']);
  });

  test('leave out a number that is only shown as a picture', () => {
    const inlineRegions = [{ kind: 'icon', at: 8, extractedText: '', source: { pageIndex: 0, bbox: [0, 0, 0.1, 0.1] } }] as unknown as TextBlock['inlineRegions'] & object;
    expect(summary([block('a', 'heading', 'CHAPTER : THE FERRY', 0, 0.1, { inlineRegions }), block('b', 'heading', 'CHAPTER :', 1, 0.1, { inlineRegions })])).toEqual([['THE FERRY', 1, 'a']]);
  });

  test('come from a real page', () => {
    const chapter = (pageIndex: number, title: string): SourcePage => page([run(title, 60, 80, { size: 18 }), ...column(60, 130), ...column(60, 180)], { pageIndex });
    const document = reconstruct([chapter(0, 'The Ferry'), chapter(1, 'The Return')]);
    expect(findChapters(document).map(({ title }) => title)).toEqual(['The Ferry', 'The Return']);
  });

  test('do not come from a page that lists them', () => {
    const contents = ['The Ferry . . . . . . . . 3', 'The Return . . . . . . . . 9'].map((line, index) => run(line, 60, 100 + index * 16, { size: 10, bold: true }));
    expect(findChapters(reconstruct([page([...contents, ...column(60, 200), ...column(60, 260), ...column(60, 320)])]))).toEqual([]);
  });
});

describe('chapters from the outline of the file', () => {
  const blocks = [
    block('a', 'heading', '1 Introduction', 0), block('b', 'paragraph', 'Text.', 0, 0.2), block('c', 'paragraph', '3.14', 1), block('d', 'heading', '1.1 Methods', 1, 0.5),
    block('e', 'paragraph', 'Text.', 1, 0.6), block('f', 'paragraph', 'Tables', 2), block('g', 'paragraph', 'Text.', 3),
  ];

  test('start at the words of their title, or else at their place on the page', () => {
    const outline = [
      { title: 'Introduction', level: 2, pageIndex: 0, top: 0.05 }, { title: 'Methods', level: 3, pageIndex: 1, top: 0 }, { title: 'Tables', level: 3, pageIndex: 2 },
      { title: 'What the file calls otherwise', level: 2, pageIndex: 1, top: 0.6 },
    ];
    expect(summary(blocks, outline)).toEqual([['Introduction', 1, 'a'], ['Methods', 2, 'd'], ['What the file calls otherwise', 1, 'e'], ['Tables', 2, 'f']]);
    expect(findChapters({ blocks }, outline).every(({ inferred }) => !inferred)).toBe(true);
  });

  test('are ignored when it only lists the pages', () => {
    const outline = [0, 1, 2, 3].map((pageIndex) => ({ title: `Page ${pageIndex + 1}`, level: 1, pageIndex }));
    expect(findChapters({ blocks }, outline)[0]).toMatchObject({ title: '1 Introduction', inferred: true });
  });

  test('are read with their places, and broken entries are left out', async () => {
    const view = [0, 0, 600, 800];
    const pdf = {
      numPages: 9,
      getOutline: async () => [
        { title: ' One\u0000 ', dest: [{ num: 4, gen: 0 }, { name: 'XYZ' }, 0, 600, null], items: [{ title: 'Inside', dest: 'named', items: [] }] },
        { title: 'Lost', dest: 'unknown', items: [] }, { title: 'A link', dest: null, items: [] }, { title: 'Beyond', dest: [99, { name: 'Fit' }], items: [] },
      ],
      getDestination: async (name: string) => name === 'named' ? [2, { name: 'Fit' }] : null,
      getPageIndex: async () => 1,
      getPage: async () => ({ view }),
    } as unknown as PDFDocumentProxy;
    expect(await readOutline(pdf, new AbortController().signal)).toEqual([{ title: 'One', level: 1, pageIndex: 1, top: 0.25 }, { title: 'Inside', level: 2, pageIndex: 2 }]);
    const turned = { ...pdf, getOutline: async () => [{ title: 'The \u202eyrreF\u202c \u2067Crossing', dest: 'named', items: [] }] } as unknown as PDFDocumentProxy;
    expect(await readOutline(turned, new AbortController().signal)).toEqual([{ title: 'The yrreF Crossing', level: 1, pageIndex: 2 }]);
    const none = { ...pdf, getOutline: async () => null } as unknown as PDFDocumentProxy;
    expect(await readOutline(none, new AbortController().signal)).toEqual([]);
  });
});

describe('footnotes', () => {
  const raised = (text: string, x: number, y: number) => run(text, x, y - 4, { size: 5 });
  const note = (mark: string, words: string, y: number) => [raised(mark, 60, y), run(words, 64, y, { size: 7 })];
  const body = (y: number, mark: string) => [run('The harbour was closed that winter', 60, y), raised(mark, 230, y), run('and nobody asked why.', 238, y)];

  test('link a mark to the note with the same mark on its page', () => {
    const { blocks } = reconstruct([page([...body(100, '1'), ...body(140, '2'), ...note('1', 'See the harbour books.', 500), ...note('2', 'The town clerk did.', 512)])]);
    const links = blocks.flatMap((own) => own.type === 'region' ? [] : (own.notes ?? []).map(({ start, end, blockId }) => [own.text.slice(start, end), (blocks.find(({ id }) => id === blockId) as TextBlock).text]));
    expect(links).toEqual([['1', '1 See the harbour books.'], ['2', '2 The town clerk did.']]);
  });

  test('are not called by the power of a unit', () => {
    const measured = (before: string) => reconstruct([page([run(before, 60, 100, { runWidth: 140 }), raised('2', 201, 100), run('and was cleaned before the test.', 209, 100, { runWidth: 150 }), ...note('2', 'See the harbour books.', 500)])]);
    for (const unit of ['14 cm', '3 mm', '20 km', '5 in', '8 TeV', '9 m']) expect(measured(`The plate had ${unit}`).blocks.filter((own) => 'notes' in own)).toEqual([]);
    for (const word of ['a hole in', 'a new film', 'some gum']) expect(measured(`The plate had ${word}`).blocks.filter((own) => 'notes' in own)).toHaveLength(1);
  });

  test('stay without a link when the answer is not certain', () => {
    const twice = reconstruct([page([...body(100, '1'), ...body(140, '1'), ...note('1', 'See the harbour books.', 500)])]);
    const elsewhere = reconstruct([page(body(100, '1')), page(note('1', 'See the harbour books.', 500), { pageIndex: 1 })]);
    for (const { blocks } of [twice, elsewhere]) expect(blocks.filter((own) => 'notes' in own)).toEqual([]);
  });
});
