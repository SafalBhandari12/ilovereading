import { describe, expect, test } from 'vitest';
import { adviseOn } from './advice.ts';
import { textWithPictures } from './copy-text.ts';
import type { Block, GraphicRegion, PageCoverage, TextBlock, TextRun } from './model.ts';
import { box, column, expectComplete, height, inline, page, prose, run, texts, width } from './test-pages.ts';
import { findTallSigns } from './tall-signs.ts';
import type { Glyph } from './read-operators.ts';
import { findFontsOfOneSign, readMisnamed, readOfficeSigns } from './text.ts';

const maths = { fontName: 'CMMI10' };
/** A sign as extraction gives it, with a box as tall as its ink. */
const tall = (sign: string, x: number, top: number, bottom: number): TextRun => ({
  text: sign, origin: 'digital', fontName: 'CMEX10', fontSize: 10 / height, bbox: [x / width, top / height, (x + 10) / width, bottom / height],
});
const rule = (x0: number, y: number, x1: number): GraphicRegion => ({ kind: 'vector', bbox: box(x0, y, x1, y + 0.6) });
const kinds = (blocks: readonly Block[]) => blocks.map((block) => block.type === 'region' ? block.kind : block.type);
const above = column(60, 80);
const below = column(60, 220);

describe('displayed formulas', () => {
  const sum = [run('F(x) =', 100, 160, maths), tall('∑', 136, 145, 171), run('n=1', 134, 179, { size: 6, ...maths }), run('N', 138, 142, { size: 6, ...maths }), run('a(n) + b', 150, 160, maths)];

  test('stay whole with their tall signs and bounds', () => {
    const document = expectComplete([page([...above, ...sum, run('(4)', 330, 160), ...below])]);
    expect(kinds(document.blocks)).toEqual(['paragraph', 'equation', 'paragraph']);
    expect(texts(document)[0]).toBe(prose.join(' '));
    const { bbox } = document.blocks[1]!.sources[0]!;
    expect(bbox[1] * height).toBeLessThan(142);
    expect(bbox[3] * height).toBeGreaterThan(175);
    expect(bbox[2] * width).toBeGreaterThan(340);
  });

  test('take the steps of a calculation with them', () => {
    const steps = [run('f(a) = (a + b) c', 100, 150, maths), run('= ac + bc', 122, 168, maths), run('≤ 2c', 122, 186, maths)];
    expect(kinds(expectComplete([page([...above, ...steps, ...below])]).blocks)).toEqual(['paragraph', 'equation', 'paragraph']);
  });

  test('do not take lines of text, list items or program code', () => {
    const items = [run('(a) x = 1', 60, 150, maths), run('(b) y = 2', 60, 163, maths)];
    expect(kinds(expectComplete([page([...above, ...items, ...below])]).blocks)).not.toContain('equation');
    const code = ['x = 1', 'y = x + 2'].map((line, index) => run(line, 60, 150 + index * 13, { fontName: 'Courier', monospaced: true }));
    expect(kinds(expectComplete([page([...above, ...code, ...below])]).blocks)).not.toContain('equation');
  });
});

describe('tall signs', () => {
  const glyph = { font: 'f1', drawnAs: 'P', text: '∑' } as Glyph;
  const named = (own: Glyph) => own.text;

  test('are measured by their ink', () => {
    expect(findTallSigns('∑', [glyph], () => ({ bottom: -1.4, top: 0 }) as never, named)).toMatchObject([{ text: '∑', extent: [-1.4, 0] }]);
  });

  test('keep their usual box when they are no higher than the text, or nobody can measure them', () => {
    expect(findTallSigns('∑', [glyph], () => ({ bottom: -0.2, top: 0.8 }) as never, named)).toBeNull();
    expect(findTallSigns('∑', [glyph], () => null, named)).toBeNull();
    expect(findTallSigns('sum', ['s', 'u', 'm'].map((text) => ({ ...glyph, text })), () => ({ bottom: -2, top: 0 }) as never, named)).toBeNull();
  });
});

test('a sum that its font keeps under the code of a letter is a tall sign', () => {
  const glyph = { font: 'f1', drawnAs: 'X', text: 'X' } as Glyph;
  expect(findTallSigns('X', [glyph], () => ({ bottom: -1.4, top: 0 }) as never, () => '∑')).toMatchObject([{ text: '∑' }]);
});

test('the ends of a diagram stay with its arrows', () => {
  const arrows: GraphicRegion = { kind: 'vector', bbox: box(180, 100, 240, 145) };
  const [before, after] = [column(60, 60), column(60, 170)];
  const document = expectComplete([page([...before, run('A', 168, 125), run('B', 243, 125), ...after], { graphics: [arrows] })]);
  expect(texts(document)).toEqual([prose.join(' '), expect.stringMatching(/^\[figure\] A\s+B$/), prose.join(' ')]);
});

test('bounds over and under each other at the start of a line stay in it', () => {
  const small = { size: 6 };
  const document = expectComplete([page([
    run('The error of the measured rate can amount to a value of', 60, 100, { runWidth: 260 }),
    run('+7', 60, 109.5, { ...small, runWidth: 8 }), run('−8', 60, 116.5, { ...small, runWidth: 8 }), run('percent for the first of the two methods that we', 69, 113, { runWidth: 251 }),
    run('compared, and is far smaller for the second method.', 60, 126, { runWidth: 240 }),
  ])]);
  expect(texts(document)).toEqual([expect.stringMatching(/a value of \+7\s?−8\s?percent for the first/)]);
});

describe('tables', () => {
  const cells = (y: number, own: readonly string[]) => own.map((cell, index) => run(cell, 70 + index * 90, y, { size: 9 }));
  const grid = [120, 140, 160, 180].map((y) => rule(66, y, 330)).concat([66, 154, 242, 330].map((x) => ({ kind: 'vector', bbox: box(x, 120, x + 0.6, 180) })));

  test('keep the row that stands above their lines', () => {
    const rows = [...cells(114, ['', 'Northern', 'Southern'].slice(1)).map((own) => ({ ...own, bbox: [own.bbox[0] + 90 / width, own.bbox[1], own.bbox[2] + 90 / width, own.bbox[3]] as typeof own.bbox })),
      ...cells(133, ['Wheat', '12.4', '10.9']), ...cells(153, ['Barley', '8.1', '7.7']), ...cells(173, ['Oats', '4.0', '3.2'])];
    const document = expectComplete([page([...column(60, 60), ...rows, ...column(60, 220)], { graphics: grid })]);
    expect(kinds(document.blocks)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(texts(document)[1]).toContain('Northern');
  });

  test('beside the text do not join its lines', () => {
    const lines = Array.from({ length: 9 }, (_, index) => run(`${prose[index % 3]!} ${'abcdefghi'[index]}`, 40, 80 + index * 13, { runWidth: 220, size: 8 }));
    const figures = [['1800', '5.3'], ['1850', '23.2'], ['1900', '76.0'], ['1950', '151.3'], ['2000', '281.4']].flatMap(([year, count], index) =>
      [run(year!, 290, 93 + index * 13, { size: 7 }), run(count!, 330, 93 + index * 13, { size: 7 })]);
    const document = expectComplete([page([...lines, ...figures])]);
    expect(kinds(document.blocks).filter((kind) => kind === 'table')).toHaveLength(1);
    expect(texts(document).filter((text) => !text.startsWith('[table]')).join(' ')).not.toMatch(/\d/);
  });
});

test('a blank to fill in keeps its place in the sentence', () => {
  const document = expectComplete([page([...column(60, 80), run('A noun names a', 60, 140), run('or a thing.', 180, 140), ...column(60, 170)], { graphics: [rule(133, 140, 177)] })]);
  const block = document.blocks.find((own) => own.type !== 'region' && own.text.includes('noun')) as TextBlock;
  expect(textWithPictures(block)).toContain('A noun names a ___ or a thing.');
});

describe('copied text', () => {
  const block = (inlineRegions: TextBlock['inlineRegions']) => ({ text: 'Take of a cup.', inlineRegions: inlineRegions! });
  const picture = { bbox: box(0, 0, 1, 1), pageIndex: 0, kind: 'icon' } as const;

  test('says what a picture says, and marks one that nobody can read', () => {
    expect(textWithPictures(block([{ ...picture, at: 5, extractedText: '1/2' }]))).toBe('Take 1/2 of a cup.');
    expect(textWithPictures(block([{ ...picture, at: 5 }]))).toBe('Take \uFFFC of a cup.');
    expect(textWithPictures(block([{ ...picture, at: 14 }]))).toBe('Take of a cup.\uFFFC');
  });

  test('of a part has only the pictures in it', () => {
    expect(textWithPictures(block([{ ...picture, at: 5, extractedText: '1/2' }]), 0, 4)).toBe('Take');
    expect(textWithPictures({ text: 'Plain.' }, 0, 5)).toBe('Plain');
  });
});

describe('signs without a proper name', () => {
  test('of a mathematics font are copied as what they mean, when that is known', () => {
    expect(['¼', 'þ', '1ð2Þ', 'q'].map(readMisnamed)).toEqual(['=', '+', '1(2)', '']);
  });

  test('of office fonts are the bullets and arrows they show', () => {
    expect(readOfficeSigns('\uF0A7', 'Wingdings')).toBe('▪ ');
    expect(readOfficeSigns('a \uF0E0 b', 'Wingdings-Regular')).toBe('a → b');
    expect(readOfficeSigns('\uF0A7', 'Unknown')).toBe('\uF0A7');
  });

  test('that stand before a number every time are no figures', () => {
    const line = (at: number, count: string) => [run('a mean of', 60, at), run('6', 108, at, { runWidth: 6, fontName: 'Unnamed' }), run(`${count} birds`, 117, at)];
    const document = expectComplete([page([...line(100, '1.3'), ...line(112, '28.7'), ...line(124, '4')])]);
    expect(texts(document).join(' ')).not.toContain('6');
    expect(inline(document).filter((own) => own?.[0] === 'icon')).toHaveLength(3);
    const runs = (text: string, next: string) => [1, 2, 3].flatMap(() => [{ text, fontName: 'Unnamed' }, { text: next, fontName: 'Serif' }]);
    expect(findFontsOfOneSign(runs('6', '1.3 million'))).toEqual(['Unnamed']);
    expect(findFontsOfOneSign(runs('6', 'birds'))).toEqual([]);
    expect(findFontsOfOneSign(runs('16', '1.3'))).toEqual([]);
  });

  test('stand as pictures between words, without a note', () => {
    const document = expectComplete([page([run('a margin', 60, 100), run('\u000F', 103, 100, { runWidth: 5 }), run('ensures that', 112, 100)])]);
    expect(texts(document)).toEqual(['a margin ensures that']);
    expect(inline(document)).toEqual([['icon', 9]]);
    expect(document.coverage[0]!.warnings).toEqual([]);
  });
});

describe('advice', () => {
  const region = (pageIndex: number, kind: 'equation' | 'page', extractedText = '') => ({ type: 'region', kind, extractedText, sources: [{ pageIndex }] }) as unknown as Block;
  const textOf = (pageIndex: number, text = 'some words of text') => ({ type: 'paragraph', text, sources: [{ pageIndex }] }) as unknown as Block;
  const pages = (count: number, warnings: PageCoverage['warnings'] = []) => Array.from({ length: count }, (_, pageIndex) => ({ pageIndex, warnings }) as unknown as PageCoverage);

  test('is given for mathematics, and not for a book with a few formulas', () => {
    const own = [0, 1, 2, 3, 4, 5].map((index) => textOf(index));
    expect(adviseOn([...own, region(0, 'equation'), region(1, 'equation'), region(4, 'equation')], pages(6))).toEqual({ view: 'original', reasons: ['mathematics'] });
    expect(adviseOn([...own, region(0, 'equation'), region(1, 'equation')], pages(6))).toBeNull();
  });

  test('is given when most words are in pictures, or most pages cannot be trusted', () => {
    expect(adviseOn([textOf(0, 'few'), region(1, 'page', 'many more words in here')], pages(2))?.reasons).toEqual(['mostly-pictures']);
    expect(adviseOn([textOf(0)], pages(5, ['low-confidence-ocr']))?.reasons).toEqual(['poor-scan']);
    expect(adviseOn([textOf(0)], pages(5, ['uncertain-order']))?.reasons).toEqual(['uncertain-order']);
    expect(adviseOn([textOf(0)], pages(5))).toBeNull();
  });
});

test('a title in bold that ends inside the second line of its paragraph is not cut', () => {
  const bold = { bold: true, size: 7 };
  const document = expectComplete([page([
    ...column(60, 60), run('6.2. Methods for which products can be rapidly evalu-', 60, 120, { ...bold, runWidth: 150 }),
    run('ated.', 60, 133, { ...bold, runWidth: 16 }), run('In many of the problems the cost is far', 80, 133, { size: 7, runWidth: 130 }), ...column(60, 146),
  ])]);
  expect(texts(document)[1]).toMatch(/^6\.2\. Methods for which products can be rapidly evaluated\. In many/);
});

test('the last word of a paragraph beside a drawing is no part of the drawing', () => {
  const drawing: GraphicRegion = { kind: 'image', bbox: box(88, 119, 380, 200) };
  const beside = ['The mixture for all work below the ground', 'has to be made with clean sand and with no', 'more water than it takes to make the whole', 'of it wet.'];
  const document = expectComplete([page(beside.map((line, index) => run(line, 30, 90 + index * 13)), { graphics: [drawing] })]);
  expect(texts(document)).toContain(beside.join(' '));
});

test('a web address that is broken at the end of a line stays whole, and a whole one ends there', () => {
  const lines = (...own: string[]) => texts(expectComplete([page(own.map((line, index) => run(line, 30, 90 + index * 13)))])).join(' | ');
  expect(lines('The data and the notes are kept at https://data.example.org/survey/', 'tables/2019.html and can be read there by all who want to')).toContain('https://data.example.org/survey/tables/2019.html and can');
  expect(lines('The data and the notes are kept, as was said, at https://doi.', 'org/10.5066/F7TB15 and can be read there by all who want to')).toContain('https://doi.org/10.5066/F7TB15 and can');
  expect(lines('The data and all of the notes are kept at https://data.example.org/', 'and can be read there by all who want to know more of it')).toContain('https://data.example.org/ and can');
  expect(lines('The data and the notes are at https://data.example.org/a.html.', 'and/or in the library, where they can be read by all of us')).toContain('a.html. and/or');
});

test('the scale beside a chart belongs to it, also when its legend looks like a table', () => {
  const frame: GraphicRegion = { kind: 'vector', bbox: box(100, 150, 300, 300) };
  const legend = [['ATLAS', 'Data', 'WW'], ['Total', 'WZ', 'Top'], ['Other', 'Jets', 'Rest']].flatMap((row, line) => row.map((name, index) => run(name, 120 + index * 60, 170 + line * 12)));
  const scale = [30, 20, 10, 0].map((value, index) => run(String(value), 85, 160 + index * 40, { size: 8 }));
  const document = expectComplete([page([...column(60, 60), ...legend, ...scale, ...column(60, 340)], { graphics: [frame] })]);
  expect(document.blocks.map((block) => block.type === 'region' ? block.kind : block.type)).toEqual(['paragraph', 'figure', 'paragraph']);
});
