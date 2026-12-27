import { describe, expect, test } from 'vitest';
import type { GraphicRegion, TextRun } from './model.ts';
import { box, expectComplete, page, run, text, texts } from './test-pages.ts';

type Options = Partial<TextRun> & { size?: number; runWidth?: number };
const rule = (x0: number, y: number, x1: number): GraphicRegion => ({ kind: 'vector', bbox: box(x0, y, x1, y + 0.5) });
/** Lines from margin to margin, where `last` ends the last of them. */
const fill = (count: number, x: number, y: number, last: string, { runWidth = 150, size = 8, pitch = 10, first, ...rest }: Options & { pitch?: number; first?: string } = {}) =>
  Array.from({ length: count }, (_, index) => {
    const words = index === 0 && first !== undefined ? first : `the boat number ${'abcdefghijklmnopqrstuvwxyz'[index]} came along the quay and`;
    return run(index === count - 1 ? last : words, x, y + index * pitch, { runWidth, size, ...rest });
  });

describe('text in columns', () => {
  test('is read to its end before a list that begins below both of them', () => {
    const document = expectComplete([page([
      ...fill(14, 40, 60, 'and since the sails of the ships are not', { first: 'The harbour was built for boats of every' }),
      ...fill(14, 210, 60, 'and nobody came back.', { first: 'strictly alike, each was drawn on its own' }),
      run('Sources', 40, 225, { size: 9, bold: true, runWidth: 40 }),
      ...['1. Harlow J (1910) Boats of the coast.', '2. Marsh T (1922) The old quay.', '3. Reed A (1931) Sails and ropes.'].map((own, index) => run(own, 40, 240 + index * 8, { size: 6, runWidth: 120 })),
      ...['4. Stone P (1940) A book of knots.', '5. Wells R (1951) Lamps on the pier.', '6. Young B (1963) The last ferry.'].map((own, index) => run(own, 210, 240 + index * 8, { size: 6, runWidth: 120 })),
    ])]);
    const all = texts(document).join(' ');
    expect(all).toContain('the ships are not strictly alike');
    expect(all.indexOf('nobody came back')).toBeLessThan(all.indexOf('Sources'));
    expect(all.indexOf('3. Reed')).toBeLessThan(all.indexOf('4. Stone'));
    expect(document.coverage[0]!.warnings).toEqual([]);
  });

  test('does not part the labels beside a wide text above it', () => {
    const labels = [['Written by:', 82], ['Anna Marsh', 90], ['Read by:', 101], ['Tom Reed of the', 109], ['old harbour', 117], ['Ben Stone', 125]] as const;
    const document = expectComplete([page([
      ...labels.map(([own, y]) => run(own, 40, y, { size: 6, runWidth: 40 })),
      ...fill(6, 120, 80, 'and that is all we know about the boats of this coast and the people.', { runWidth: 240, pitch: 13, first: 'Boats are the oldest things in the harbour, and this is what we know:' }),
      ...fill(14, 40, 190, 'and since the sails of the ships are not', { first: 'The harbour was built for boats of every' }),
      ...fill(14, 210, 190, 'and nobody came back.', { first: 'strictly alike, each was drawn on its own' }),
    ])]);
    const all = texts(document).join(' ');
    expect(all).toMatch(/Written by: Anna Marsh Read by: Tom Reed of the old harbour Ben Stone Boats are/);
    expect(all).toContain('the ships are not strictly alike');
  });

  test('keeps the short last line of a large title with it', () => {
    const document = expectComplete([page([
      run('A practical account of boats and of', 40, 60, { size: 16, runWidth: 300 }),
      run('Harbours', 40, 80, { size: 16, runWidth: 60 }),
      ...fill(14, 40, 120, 'and since the sails of the ships are not', { first: 'The harbour was built for boats of every' }),
      ...fill(14, 210, 120, 'and nobody came back.', { first: 'strictly alike, each was drawn on its own' }),
    ])]);
    expect(texts(document)[0]).toBe('A practical account of boats and of Harbours');
  });

  test.each([
    { name: 'hang below its text', number: 40, further: 49 },
    { name: 'go back to the edge', number: 47, further: 40 },
  ])('does not take the numbers of footnotes for a column where the further lines $name', ({ number, further }) => {
    const notes = [1, 2, 3, 4, 5, 6].flatMap((note) => {
      const y = 260 + note * 13 + Math.max(0, note - 4) * 10;
      if (note < 4) return [run(String(note), number, y - 0.5, { size: 4.5, runWidth: 2.6 }), run(`The old book, page ${note}.`, number + 9, y, { size: 8, runWidth: 90 })];
      return [
        run(String(note), number, y - 0.5, { size: 4.5, runWidth: 2.6 }),
        run(`The keeper of light ${note} wrote all of this down in the`, number + 9, y, { size: 8, runWidth: 311 - number }),
        run('old book of the harbour.', further, y + 10, { size: 8, runWidth: 90 }),
      ];
    });
    const paragraphs = [60, 100, 140, 180].flatMap((y) => [
      run('A boat came along the quay in the morning and it', 48, y, { size: 10, runWidth: 272 }),
      run('went back to the sea before anybody saw it at', 40, y + 12, { size: 10, runWidth: 280 }), run('all.', 40, y + 24, { size: 10, runWidth: 16 }),
    ]);
    const all = texts(expectComplete([page([...paragraphs, ...notes])]));
    expect(all).toHaveLength(10);
    expect(all[7]).toBe('4 The keeper of light 4 wrote all of this down in the old book of the harbour.');
  });

  test('leaves the number of its formula to it, not to the table in the next column', () => {
    const cells = [['Boat', 'Crew', 'Sails'], ['1.0', '2.0', '3.0'], ['4.0', '5.0', '6.0'], ['7.0', '8.0', '9.0'], ['1.5', '2.5', '3.5']];
    const document = expectComplete([page([
      ...fill(10, 40, 60, 'and we can count the sails with this rule:', { first: 'The harbour was built for boats of every' }),
      run('s = 2b', 100, 180, { size: 8, runWidth: 28 }), run('(17)', 187, 180, { size: 8, runWidth: 14 }),
      ...fill(8, 40, 210, 'and nobody came back.'),
      ...fill(8, 210, 60, 'and that was the end of it.'),
      ...cells.flatMap((row, line) => row.map((own, column) => run(own, 212 + column * 55, 162 + line * 14, { size: 8, runWidth: 18 }))),
    ], { graphics: [rule(210, 150, 360), rule(210, 167, 360), rule(210, 224, 360)] })]);
    const table = document.blocks.find((own) => own.type === 'region' && own.kind === 'table');
    expect(table).toBeDefined();
    expect(text(table!)).not.toContain('(17)');
    const all = texts(document).join(' ');
    expect(all.indexOf('(17)')).toBeLessThan(all.indexOf('nobody came back'));
    expect(all.indexOf('nobody came back')).toBeLessThan(all.indexOf('the end of it'));
  });
});

describe('formulas', () => {
  const sentence = (y: number) => fill(3, 40, y, 'and that is all.', { runWidth: 300, size: 10, pitch: 13 });
  const maths = { fontName: 'CMMI10' } as const;

  test('with a root below the bar of a fraction stay whole', () => {
    // What stands under the root begins further below the bar of the fraction than a plain number would.
    const parts = [
      run('Boats d', 62, 134, { runWidth: 38 }), run('=', 104, 134, { ...maths, runWidth: 8 }), run('9 − 2', 160, 127, { ...maths, runWidth: 24 }),
      run('√', 118, 141.5, { ...maths, runWidth: 8 }), run('4 + 3 × 7 − 1 + 6 × 2', 126, 144, { ...maths, runWidth: 100 }),
    ];
    const document = expectComplete([page([...sentence(60), ...parts, ...sentence(180)], { graphics: [rule(118, 131, 227), rule(126, 133, 227)] })]);
    const pictures = document.blocks.flatMap((block) => block.type === 'region' ? [block.sources[0]!.bbox] : (block.inlineRegions ?? []).map(({ bbox }) => bbox));
    expect(pictures).toHaveLength(1);
    const [, top, right, bottom] = pictures[0]!;
    expect(top * 600).toBeLessThan(120);
    expect(bottom * 600).toBeGreaterThan(144);
    expect(right * 400).toBeGreaterThan(225);
    expect(texts(document).filter((own) => !own.startsWith('[equation]')).join(' ')).not.toMatch(/[4697]/);
  });

  test('keep the words between their tall brackets', () => {
    const bracket = (codes: string, x: number) => [...codes].map((part, index) => run(part, x, 122 + index * 9, { fontName: 'CMEX10', runWidth: 5 }));
    const document = expectComplete([page([
      ...sentence(60),
      run('B(n) =', 80, 141, { ...maths, runWidth: 30 }), ...bracket('⎧⎪⎨⎪⎩', 114), ...bracket('⎫⎪⎬⎪⎭', 262),
      run('n : there is a boat, and it sails such that', 119, 122, { runWidth: 143 }),
      run('n ≤ c · b', 140, 141, { ...maths, runWidth: 50 }), run('for each b such that b ≥ z', 140, 158, { ...maths, runWidth: 100 }),
      ...sentence(200),
    ])]);
    const regions = document.blocks.filter(({ type }) => type === 'region');
    expect(regions).toHaveLength(1);
    expect(text(regions[0]!)).toContain('there is a boat');
    expect(document.coverage[0]!.warnings).toEqual([]);
  });

  test('beside each other whose numbers count on are read across without a note', () => {
    const rows = [[['(1) six boats at the quay', 40, 110], ['(2) ten sails', 190, 60]], [['(3) two ropes', 40, 60], ['(4) one lamp', 130, 70], ['(5) no crew', 235, 60]]] as const;
    const document = expectComplete([page([...sentence(60), ...rows.flatMap((row, line) => row.map(([own, x, runWidth]) => run(own, x, 120 + line * 24, { runWidth }))), ...sentence(200)])]);
    const all = texts(document).join(' ');
    expect(all.match(/\(\d\)/g)).toEqual(['(1)', '(2)', '(3)', '(4)', '(5)']);
    expect(document.coverage[0]!.warnings).toEqual([]);
  });
});
