import { describe, expect, test } from 'vitest';
import type { GraphicRegion, NormBox, TextRun } from './model.ts';
import { box, column, expectComplete, inline, page, prose, run, texts } from './test-pages.ts';

const weight = (letter: string) => /[ijlftr.,:;'’|!]/.test(letter) ? 0.6 : /[\p{Lu}mw—]/u.test(letter) ? 1.45 : 1;
/** Recognized words whose boxes are as wide as their letters, in a face of the given breadth. */
function scanned(text: string, x: number, y: number, breadth = 1): TextRun[] {
  let at = x;
  return text.split(' ').map((word) => {
    const long = [...word].reduce((sum, letter) => sum + weight(letter), 0) * 5 * breadth;
    const placed = run(word, at, y, { origin: 'ocr', confidence: 94, runWidth: long });
    at += long + 3;
    return placed;
  });
}
/** Three lines of a story. The name keeps the pages apart, because what every page repeats is a header. */
const block = (y: number, name: string, last = '.') => [
  `So the ${name} ferry had left before the fog was gone from`,
  `the water and nobody in ${name} could say how many people it`,
  `had carried or where the ${name} lamps went out${last}`,
].flatMap((line, index) => scanned(line, 40, y + index * 13));
const scan = { graphics: [{ kind: 'image', bbox: [0, 0, 1, 1] }] as GraphicRegion[], unreadInk: [] as NormBox[] };
const picture = box(40, 110, 340, 250);
/** Enough text for the usual breadth of the letters to be known. */
const rest = ['amber', 'birch', 'cedar', 'delta'].map((name, index) => page([...block(60, name), ...block(140, name), ...block(220, name)], { pageIndex: index + 1, ...scan }));

describe('faces of a scan', () => {
  test('a caption in narrow type does not get into the sentence around it', () => {
    const pages = [page([
      ...block(60, 'grey', ' while'), ...scanned('One way to tie a boat to the quay when the', 40, 262, 0.89), ...scanned('water is high.', 40, 275, 0.89),
      ...scanned('the harbour bell went on until the morning came to the town.', 40, 310), ...block(330, 'blue'),
    ], { ...scan, unreadInk: [picture] }), ...rest];
    const document = expectComplete(pages);
    expect(document.blocks.find(({ type }) => type === 'caption')).toMatchObject({ text: 'One way to tie a boat to the quay when the water is high.' });
    expect(texts(document).join(' ')).toMatch(/went out while the harbour bell went on/);
  });

  test('a caption in two columns is read column by column', () => {
    const [left, right] = [['Boats that lie on the sand', 'at low water, near the', 'old quay of the town;'], ['and on the right, how they', 'all leave it on the day when', 'the water is back.']];
    const pages = [page([
      ...block(60, 'grey'), ...left.flatMap((line, index) => scanned(line, 40, 262 + index * 12, 0.84)), ...right.flatMap((line, index) => scanned(line, 200, 262 + index * 12, 0.84)), ...block(330, 'blue'),
    ], { ...scan, unreadInk: [picture] }), ...rest];
    expect(expectComplete(pages).blocks.find(({ type }) => type === 'caption')).toMatchObject({ text: [...left, ...right].join(' ') });
  });

  test('a title in wide type is a heading and not the end of the text above it', () => {
    const pages = [page([...block(60, 'grey', ''), ...scanned('How the boats of the harbour are built', 40, 118, 1.2), ...block(145, 'blue')], scan), ...rest];
    const document = expectComplete(pages);
    expect(document.blocks.filter(({ type }) => type === 'heading')).toMatchObject([{ text: 'How the boats of the harbour are built' }]);
    expect(document.blocks.slice(0, 3).map(({ type }) => type)).toEqual(['paragraph', 'heading', 'paragraph']);
  });
});

describe('close print', () => {
  test('raised numbers that open their lines do not tie them to the lines above', () => {
    const places = ['Harbour Office of the Northern Towns, 12 Quay Street, Norhaven', 'School of Boats and Bells, 7 Hill Road, Osterby, near the river', 'House of the Ten Towns, 3 Market Square, Vestrand, on the coast'];
    // Centred lines, whose number ends where the text of the line above begins.
    const lines = places.flatMap((place, index) => [
      run(String(index + 15), 60 + index * 2.8, 96 + index * 9.1, { size: 6, runWidth: 5.6 }), run(place, 68.5 + index * 2.8, 100 + index * 9.1, { size: 8 }),
    ]);
    expect(texts(expectComplete([page([...lines, ...column(60, 200), ...column(60, 260)])])).join('\n').replaceAll('\n', ' '))
      .toContain(places.map((place, index) => `${index + 15} ${place}`).join(' '));
  });

  test('a text that ends in a colon before a table is complete', () => {
    const table: GraphicRegion = { kind: 'vector', bbox: box(60, 150, 220, 200) };
    const cells = [['boats', '12', '15'], ['crews', '31', '36']].flatMap((row, index) => row.map((cell, at) => run(cell, 70 + at * 50, 168 + index * 14, { size: 7 })));
    const document = expectComplete([page([
      ...column(60, 100, [prose[0]!, prose[1]!, 'passengers there were in the years before the war:']), ...cells,
      ...column(60, 220, ['When the harbour opened, they all came back to the', ...prose.slice(1)]),
      // In a text that sets its paragraphs in, a line without a space in front goes on.
      ...[290, 340, 390, 440].flatMap((y) => column(60, y).map((line, index) => index ? line : run(prose[0]!, 70, y, { runWidth: 140, size: 7 }))),
    ], { graphics: [table] })]);
    expect(texts(document)[0]).toMatch(/before the war:$/);
  });
});

describe('signs that text cannot hold', () => {
  const root: GraphicRegion = { kind: 'vector', bbox: box(152, 90, 171.5, 102.5) };

  test('a root that is drawn around a number is shown with it', () => {
    const line = [run('The mast is as long as', 40, 100), run('27', 160, 100), run('boats laid side by side, or a little less.', 176, 100)];
    const document = expectComplete([page([...line, ...column(40, 140)], { graphics: [root] })]);
    expect(inline(document)).toEqual([['fraction', 23]]);
    expect(texts(document)[0]).not.toContain('27');
  });

  test('a tint behind a number is not', () => {
    const line = [run('The mast is as long as', 40, 100), run('27', 160, 100), run('boats laid side by side, or a little less.', 176, 100)];
    const document = expectComplete([page([...line, ...column(40, 140)], { graphics: [{ kind: 'vector', bbox: box(156, 90, 174, 102.5) }] })]);
    expect(texts(document)[0]).toContain('as long as 27 boats');
  });

  test('a low sign stays in its line where the next column has a line at its height', () => {
    const line = [run('The sun has a mass of', 40, 100), run('M', 151, 100), run('e', 156.5, 103.5, { size: 7, unsure: true }), run('; the moon has less.', 161, 100)];
    const document = expectComplete([page([...line, ...column(40, 113), ...column(40, 160), ...column(270, 105.4), ...column(270, 160)])]);
    expect(texts(document)[0]).toMatch(/^The sun has a mass of M ?; the moon has less\./);
    expect(inline(document)).toHaveLength(1);
    expect(document.blocks.some(({ type }) => type === 'region')).toBe(false);
  });

  test('a private sign between words is shown as it is printed, and one before a line is a bullet', () => {
    const sentence = [run('The change is small', 40, 100), run('\uF088', 139, 100), run('and nobody saw it at the time.', 150, 100)];
    const document = expectComplete([page([...sentence, ...column(40, 140)])]);
    expect(inline(document)).toEqual([['icon', 20]]);
    expect(document.coverage[0]!.warnings).toEqual([]);
    const list = expectComplete([page([run('\uF0B7', 40, 100), run('The boats are counted every week.', 52, 100), ...column(40, 140)])]);
    expect(inline(list)).toEqual([]);
  });
});
