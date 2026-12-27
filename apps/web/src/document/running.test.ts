import { expect, test } from 'vitest';
import type { GraphicRegion } from './model.ts';
import { box, column, expectComplete, page, prose, run, texts } from './test-pages.ts';

const names = 'amber birch cedar delta ember fjord grove heath'.split(' ');
const own = (name: string, start: string) => prose.map((line, index) => index ? line.replace(' ', ` ${name} `) : `${start} the ${name} left before the fog had`);
/** Pages of running text, eight unless there are more names, which go on from page to page. */
const book = (extra: (pageIndex: number) => ReturnType<typeof run>[], graphics: GraphicRegion[] = [], from = names) => from.map((name, pageIndex) => page([
  ...extra(pageIndex), ...column(60, 80, own(name, 'and so')), ...column(60, 200, own(name, 'Later').slice(0, 2)),
], { pageIndex, graphics }));
const read = (pages: ReturnType<typeof book>) => {
  const document = expectComplete(pages);
  return { all: texts(document).join(' '), excluded: document.coverage.map(({ excluded }) => excluded.map(({ text }) => text)) };
};

test('a running title can end in a slash and the number of the page', () => {
  const { all, excluded } = read(book((pageIndex) => [run(`A. Writer/The Ferry/${pageIndex + 1}`, 60, 560)]));
  expect(all).not.toContain('Writer');
  expect(excluded[4]).toEqual(['A. Writer/The Ferry/5']);
});

test('the title of a section beside the number of the page is no text', () => {
  const { all, excluded } = read(book((pageIndex) => [run(String(pageIndex + 11), 60, 30, { size: 8 }), run(`On the ${names[pageIndex]} and its uses`, 200, 30, { size: 8 })]));
  expect(all).not.toContain('uses');
  expect(excluded[2]).toEqual(['13', 'On the cedar and its uses']);
});

test('page numbers rise by two where only the right-hand pages were put into the file', () => {
  const { all } = read(book((pageIndex) => [run(String(pageIndex * 2 + 21), 200, 570, { size: 8 })]));
  expect(all).not.toMatch(/\d/);
});

test('a frame around every page is no picture', () => {
  const frame: GraphicRegion = { kind: 'vector', bbox: box(20, 15, 380, 585) };
  const document = expectComplete(book(() => [], [frame]));
  expect(document.blocks.filter(({ type }) => type === 'region')).toEqual([]);
});

test('a title over every page of a book of verse is a header, and so is a misread number beside it', () => {
  const lines = (name: string, count: number) => [`The ${name} burns low above the stair,`, `And no ${count} comes to trim the light;`, `The clock has told the ${name} air.`, `A ${name} is heard.`];
  const pages = Array.from({ length: 12 }, (_, pageIndex) => page([
    run('The Lamp', 150, 60), run(pageIndex % 2 ? 'I 7' : String(pageIndex + 10), 330, 60),
    ...lines(names[pageIndex % 8]!, pageIndex).map((line, index) => run(line, 60, 100 + index * 13 + pageIndex * 9)),
  ], { pageIndex }));
  const { all, excluded } = read(pages);
  expect(all).not.toMatch(/Lamp|I 7/);
  expect(excluded[3]).toEqual(['The Lamp', 'I 7']);
});

test('the title of a table that goes on over several pages stays above each part of it', () => {
  const { all, excluded } = read(book(() => [run('Table B-2.', 60, 24, { size: 9, bold: true }), run('Boats by Harbour and Year', 60, 36, { size: 9, bold: true })]));
  expect(all.match(/Table B-2\./g)).toHaveLength(8);
  expect(all.match(/Boats by Harbour and Year/g)).toHaveLength(8);
  expect(excluded.flat()).toEqual([]);
});

test('a note that every page repeats is not cut off inside its sentence', () => {
  const more = [...names, 'island', 'juniper', 'kelp', 'larch'];
  const { all } = read(book((pageIndex) => [
    run('Counted in boats of ten tons, as they lay in the harbour on the', 60, 24, { size: 7 }), run(`first of May, without the ${more[pageIndex]} and its crew.`, 60, 33, { size: 7 }),
  ], [], more));
  expect(all.match(/Counted in boats of ten tons, as they lay in the harbour on the first of May/g)).toHaveLength(12);
});
