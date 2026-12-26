import { describe, expect, test } from 'vitest';
import type { TextBlock, TextRun } from './model.ts';
import { reconstruct } from './reconstruct.ts';
import { column, expectComplete, page, prose, run, texts } from './test-pages.ts';

type Options = Partial<TextRun> & { size?: number; runWidth?: number };
const lines = (own: readonly string[], x: number, y: number, options: Options = {}) => own.map((line, index) => run(line, x, y + index * 13, { size: 9, ...options }));
const linesOf = (block: unknown) => {
  const { text, lines: own = [] } = block as TextBlock;
  return own.map(({ start, indent }, index) => ({ text: text.slice(start, own[index + 1]?.start ?? text.length).replace(/\n$/, ''), indent: Math.round(indent * 2) / 2 }));
};

const stanza = ['The lamp burns low above the stair,', 'And no one comes to trim the light;', 'The clock has told the empty air', 'Its hours, and will not count the night.'];
const second = ['A step is heard, or was it rain', 'That fell upon the garden wall?', 'I listened, and it came again,', 'And then it did not come at all.'];
const tale = ['When the letter came she read it standing at the window', 'and then once more by the fire, where the light was good,', 'and at the end she laughed and gave it to her brother, who', 'could make nothing of it and asked whether it was a joke.'];
const long = (y: number) => lines(tale, 40, y, { runWidth: 320 });

describe('verse', () => {
  test('keeps each line of a poem, and one block for each stanza', () => {
    const document = expectComplete([page([...lines(stanza, 60, 100), ...lines(second, 60, 170)])]);
    expect(texts(document)).toEqual([stanza.join('\n'), second.join('\n')]);
    expect(linesOf(document.blocks[0])).toEqual(stanza.map((text) => ({ text, indent: 0 })));
    expect(document.coverage[0]!.warnings).toEqual([]);
  });

  const mariner = [
    ['It is an ancient Mariner,', 'And he stoppeth one of three.', '’By thy long grey beard and glittering eye,', 'Now wherefore stopp’st thou me?'],
    ['The Bridegroom’s doors are opened wide,', 'And I am next of kin;', 'The guests are met, the feast is set:', 'May’st hear the merry din.’'],
    ['He holds him with his skinny hand,', '’There was a ship,’ quoth he.', '’Hold off! unhand me, grey-beard loon!’', 'Eftsoons his hand dropt he.'],
    ['He holds him with his glittering eye,', 'The Wedding-Guest stood still,', 'And listens like a three years’ child:', 'The Mariner hath his will.'],
  ];

  test.each(['’', '‘', '\''])('is found when lines open with the mark %s', (mark) => {
    const own = mariner.map((lines) => lines.map((line) => line.replace(/^’/, mark)));
    const runs = own.flatMap((lines, at) => lines.map((line, index) => run(line, index % 2 ? 75 : 60, 60 + at * 70 + index * 13, { size: 9 })));
    expect(texts(expectComplete([page(runs)]))).toEqual(own.map((lines) => lines.join('\n')));
  });

  test.each([
    ['’Tis the voice of the Lobster; I heard him declare,', 'You have baked me too brown, I must sugar my hair.', 'As a duck with its eyelids, so he with his nose', 'Trims his belt and his buttons, and turns out his toes.'],
    ['’Twas brillig, and the slithy toves', 'Did gyre and gimble in the wabe:', 'All mimsy were the borogoves,', 'And the mome raths outgrabe.'],
  ])('is found between paragraphs when it opens with “%s”', (...own) => {
    const document = expectComplete([page([...long(60), ...lines(own, 40, 125), ...long(190)])]);
    expect(texts(document)).toEqual([tale.join(' '), own.join('\n'), tale.join(' ')]);
  });

  test.each([['»', '«'], ['«\u00A0', '\u00A0»'], ['«', '»'], ['»', '»'], ['„', '“'], ['‚', '‘'], ['”', '”'], ['“', '”'], ['’', '’']])('is not a dialogue in %s%s', (open, close) => {
    const said = (words: string) => [`${open}${words}${close}`];
    const paragraphs = [
      ['Der Regen hatte aufgehört, als Karl die Tür zum Garten', 'öffnete. Auf dem Tisch stand noch das Geschirr.'],
      said('Wem gehört die Katze?'), said('Keine Ahnung.'), said('War sie gestern schon da?'), said('Nein.'), said('Dann fragen wir im Dorf.'),
      ['Sie lachte. Dann nahm sie den Mantel vom Haken und', 'ging voraus, den Weg am Bach entlang bis zu dem Haus,', 'in dem die Kinder im Sommer gespielt hatten.'],
    ];
    let y = 60;
    const runs = paragraphs.flatMap((lines) => lines.map((line, index) => run(line, index ? 40 : 52, (y += 13), { size: 9, ...(index < lines.length - 1 ? { runWidth: index ? 290 : 278 } : {}) })));
    const document = expectComplete([page(runs)]);
    expect(texts(document)).toEqual(paragraphs.map((lines) => lines.join(' ').replace(/\u00A0/g, ' ')));
    expect(document.blocks.some((block) => 'lines' in block)).toBe(false);
  });

  test('keeps the indents of its lines', () => {
    const own = stanza.map((line, index) => run(line, index % 2 ? 78 : 60, 100 + index * 13, { size: 9 }));
    expect(linesOf(expectComplete([page([...own, ...lines(second, 60, 170)])]).blocks[0]).map(({ indent }) => indent)).toEqual([0, 2, 0, 2]);
  });

  test('is found between paragraphs, which stay as they are', () => {
    const document = expectComplete([page([...long(60), ...lines(stanza, 90, 130), ...long(200)])]);
    expect(texts(document)).toEqual([tale.join(' '), stanza.join('\n'), tale.join(' ')]);
    expect(document.blocks.map((block) => 'lines' in block)).toEqual([false, true, false]);
  });

  test('a stanza that a page interrupts goes on without a gap', () => {
    const document = reconstruct([
      page([...lines(stanza, 60, 100), ...lines(['The boat was heavy, and the tide', 'Was out beyond the bar, and slow', 'To turn, and nothing on that side'], 60, 170)]),
      page([...lines(['Of all the bay could make it go.', 'We left the oars, the net, the rope.'], 60, 60), ...lines(stanza, 60, 130)], { pageIndex: 1 }),
    ]);
    expect(document.blocks.map((block) => 'continuesLines' in block)).toEqual([false, false, true, false]);
  });

  test('numbers that count the lines stand in no line', () => {
    const own = [...stanza, ...second, ...stanza, ...second];
    const pages = [0, 1, 2].map((pageIndex) => page([
      ...lines(own, 60, 80), ...own.flatMap((_, index) => (pageIndex * 16 + index + 1) % 5 ? [] : [run(String(pageIndex * 16 + index + 1), 330, 80 + index * 13, { size: 8 })]),
    ], { pageIndex }));
    const document = expectComplete(pages);
    expect(texts(document).join('\n')).not.toMatch(/\d/);
    expect(document.coverage[0]!.excluded).toMatchObject([{ text: '5', isLineNumber: true }, { text: '10', isLineNumber: true }, { text: '15', isLineNumber: true }]);
  });

  test('keeps its lines where long ones fill the page and short ones end a sentence', () => {
    const own = Array.from({ length: 6 }, (_, index) => [
      run(`The lamp burns low above the ${'stair door wall gate roof yard'.split(' ')[index]} and all the long road to the sea is dark,`, 60, 80 + index * 26, { size: 9, runWidth: 290 }),
      run('And no one comes to trim the light;', index % 2 ? 60 : 75, 93 + index * 26, { size: 9, runWidth: 150 }),
    ]);
    const { blocks } = expectComplete([page([...own.flat(), ...long(300)])]);
    expect(blocks.map((block) => 'lines' in block)).toEqual([true, false]);
    expect(linesOf(blocks[0]).map(({ indent }) => indent)).toEqual([0, 1.5, 0, 0, 0, 1.5, 0, 0, 0, 1.5, 0, 0]);
  });

  test('is not seen in works and names whose lines begin with a capital by chance', () => {
    const works = ['We thank the friends of the Harbour, the Museum of the', 'Coast, the Old Library, Anna Marsh, Tom Reed and the', 'Keeper of Boats, the Society of Knots, the Guild of', 'The Sailors, Ben Stone of the North Quay, and the', 'Old Bakers, who gave us a new boat and then the', 'keeper of the harbour books, and all who read them.'];
    const thanks = works.map((own, index) => run(own, 40, 130 + index * 13, { size: 9, runWidth: index % 2 ? 300 : 320 }));
    expect(expectComplete([page([...long(60), ...thanks, ...long(240)])]).blocks.filter((block) => 'lines' in block)).toEqual([]);
  });

  test('is not seen in paragraphs, lists of terms and lists of items', () => {
    const terms = ['Anchor: a weight that holds a ship at its place on the', 'ground of the sea', 'Bilge: the lowest part of a ship, where the water', 'gathers', 'Cleat: a fitting to which a rope is made fast on deck', 'or on a mast'];
    const items = ['• Two pounds of flour', '• A pinch of salt', '• Water from the well', '• Yeast'];
    for (const own of [terms, items]) {
      const document = expectComplete([page([...long(60), ...lines(own, 40, 130), ...long(240)])]);
      expect(document.blocks.filter((block) => 'lines' in block)).toEqual([]);
    }
    expect(expectComplete([page(column(60, 100))]).blocks[0]).not.toHaveProperty('lines');
  });
});

describe('drama', () => {
  const speeches = [
    ['ANNA', 'You came too late. The gate is barred,', 'And all who had a key are gone.'],
    ['MARTIN', 'Then give me yours. The night is hard', 'And I have walked it here alone.'],
    ['ANNA', 'I gave it to the man who guards', 'The bridge. You passed him at the stone.'],
    ['OLD KEEPER', 'He passed me, and he did not speak.', 'I took him for a ghost, or worse.'],
  ];
  const scene = (pageIndex: number) => page([0, 1].flatMap((round) => speeches.flatMap(([name, ...own], index) => {
    const y = 60 + (round * speeches.length + index) * 56;
    return [run(name!, 60, y, { size: 9 }), ...lines(own, 60, y + 13)];
  })), { pageIndex });

  test('a name above its verse is no line of it', () => {
    const document = expectComplete([scene(0), scene(1)]);
    const own = texts(document);
    expect(own[0]).toBe(speeches[0]!.join('\n'));
    expect(own).toHaveLength(16);
    expect(document.blocks.filter(({ type }) => type === 'heading')).toEqual([]);
    expect(document.coverage.flatMap(({ warnings }) => warnings)).toEqual([]);
  });

  test('a line that two characters share stays with its speaker, however far to the right it goes on', () => {
    const speech = (name: string, start: string, x: number, next: string, y: number) => [run(name, 60, y, { size: 9, runWidth: name.length * 5 }), run(start, x, y, { size: 9 }), ...lines([next], 72, y + 13, { runWidth: 210 })];
    const shared = (pageIndex: number) => page([
      ...speech('ANNA.', 'You came too late', 100, 'And all who had a key to this old gate are gone.', 60),
      ...speech('MARTIN.', 'Then give me', 210, 'The one you hold. The night is hard and long.', 90),
      ...speech('ANNA.', 'I gave it', 230, 'Away this morning to the man who guards the bridge.', 120),
      ...speech('ANNA (turning).', 'He took it', 215, 'And never said a word to me about the stone.', 150),
      ...speech('KEEPER.', 'He passed', 222, 'Me at the stone, and yet he did not speak a word.', 180),
      ...speech('MARTIN.', 'I took him for a ghost', 115, 'Or something worse that walks here in the night.', 210),
      ...speech('ANNA.', 'So be it.', 160, 'We wait until the morning opens every gate.', 240),
    ], { pageIndex });
    const document = expectComplete([0, 1, 2, 3].map(shared));
    const all = texts(document).join('\n');
    for (const own of ['MARTIN. Then give me\nThe one you hold.', 'ANNA. I gave it\nAway this morning', 'ANNA (turning). He took it\nAnd never', 'KEEPER. He passed\nMe at the stone']) expect(all).toContain(own);
    expect(document.coverage.flatMap(({ warnings }) => warnings)).toEqual([]);
  });

  test('a name in one column does not take the line beside it in the next', () => {
    const side = (x: number) => [0, 1, 2, 3].flatMap((round) => [run(round % 2 ? 'ANNA.' : 'MARTIN.', x, 60 + round * 56, { size: 9 }), ...lines(['And all who had a key', 'to it are gone, she said,', 'and so we wait for him.'], x, 73 + round * 56, { runWidth: 130 })]);
    const pages = [0, 1, 2].map((pageIndex) => page([...side(40), ...side(220).map((own) => ({ ...own, bbox: [own.bbox[0], own.bbox[1] - 26 / 600, own.bbox[2], own.bbox[3] - 26 / 600] as typeof own.bbox }))], { pageIndex }));
    expect(texts(expectComplete(pages)).join('\n')).not.toMatch(/(?:ANNA|MARTIN)\. (?:to it|and so|And all)/);
  });

  test('a stage direction at the margin does not make the order doubtful', () => {
    const own = scene(0);
    const directions = [86, 198, 310].map((y) => run('She exits.', 300, y, { size: 9, italic: true }));
    expect(expectComplete([{ ...own, runs: [...own.runs, ...directions] }, scene(1)]).coverage[0]!.warnings).toEqual([]);
  });
});

test('paragraphs whose last line is full are no hanging entries', () => {
  // Each paragraph is set in by its first line, and the line before it ends at the margin with a full stop.
  const own = [0, 1, 2, 3].flatMap((index) => [
    run(`Morning ${'one two three four'.split(' ')[index]} began with wind and`, 70, 60 + index * 52, { runWidth: 280, size: 9 }),
    ...prose.map((line, at) => run(line, 60, 73 + index * 52 + at * 13, { runWidth: 290, size: 9 })),
  ]);
  expect(texts(expectComplete([page(own)]))).toHaveLength(4);
});

test('a poem in italics begins a block of its own after an upright line', () => {
  const italic = { italic: true };
  const document = expectComplete([page([...long(60), ...lines(['He named this one as the best:'], 40, 112), ...lines(stanza.slice(0, 1), 40, 125, italic), ...long(151)])]);
  expect(texts(document)[1]).toBe(stanza[0]);
});

describe('numbers in the margin that count no lines', () => {
  const entry = (value: number, x: number, y: number, count: number, first = 'The boat left the harbour in the spring of') => [
    run(String(value), 40, y, { size: 9 }), ...Array.from({ length: count }, (_, index) => run(index === 0 ? first : index === count - 1 ? 'and nobody came back.' : tale[index % 3]!, x, y + index * 13, { size: 9, runWidth: index === count - 1 ? 100 : 290 })),
  ];
  const kept = (pages: ReturnType<typeof page>[]) => {
    const document = expectComplete(pages);
    expect(document.coverage.flatMap(({ excluded }) => excluded)).toEqual([]);
    return texts(document).join(' ');
  };

  test.each([
    { name: 'years', values: [1900, 1905, 1910, 1915, 1920, 1925, 1930, 1935], count: 5 },
    { name: 'years of ten lines each', values: [1900, 1910, 1920, 1930, 1940, 1950], count: 10 },
    { name: 'minutes', values: [5, 10, 15, 20], count: 5 },
  ])('stay in the text when they are $name', ({ values, count }) => {
    const perPage = Math.floor(40 / count);
    const pages = Array.from({ length: Math.ceil(values.length / perPage) }, (_, pageIndex) =>
      page(values.slice(pageIndex * perPage, (pageIndex + 1) * perPage).flatMap((value, index) => entry(value, 80, 60 + index * (count * 13 + 4), count)), { pageIndex }));
    const all = kept(pages);
    for (const value of values) expect(all).toContain(String(value));
  });

  test.each([
    { step: 10, from: 1900, counts: [10, 12, 11, 13, 14, 10, 12, 11], perPage: 4 },
    { step: 5, from: 1950, counts: [5, 6, 7, 5, 6, 7, 5, 6, 7, 6, 5, 6], perPage: 6 },
    { step: 10, from: 850, counts: [10, 12, 11, 13, 14, 10, 12, 11], perPage: 4 },
    { step: 10, from: 860, counts: [10, 12, 11, 13, 14, 10, 12, 11], perPage: 4, hasComma: true },
  ])('stay when an entry begins with a small letter or ends with a comma, every $step years from $from', ({ step, from, counts, perPage, hasComma }) => {
    const pages = [0, 1].map((pageIndex) => {
      let y = 60;
      return page(counts.slice(pageIndex * perPage, (pageIndex + 1) * perPage).flatMap((count, index) => {
        const at = pageIndex * perPage + index;
        const own = entry(from + at * step, 80, y, count, at === 3 && !hasComma ? 'the ferry left the harbour in the spring of' : undefined)
          .map((line) => (at === 2 && hasComma ? { ...line, text: line.text.replace(/\.$/, ',') } : line));
        y += count * 11 + 4;
        return own.map((line, row) => (row < 2 ? line : { ...line, bbox: [line.bbox[0], line.bbox[1] - (row - 1) * 2 / 600, line.bbox[2], line.bbox[3] - (row - 1) * 2 / 600] as typeof line.bbox }));
      }), { pageIndex });
    });
    const all = kept(pages);
    for (const at of counts.keys()) expect(all).toContain(String(from + at * step));
  });

  test('stay when they are verses, of two lines each', () => {
    const all = kept([page(Array.from({ length: 12 }, (_, index) => entry(index + 1, 80, 60 + index * 30, 2, 'and the people went out from the city to the river')).flat())]);
    for (let verse = 1; verse <= 12; verse += 1) expect(all).toMatch(new RegExp(`(?:^| )${verse} `));
  });

  test('stay when they are endnotes in type as large as the text', () => {
    const notes = (from: number, pageIndex: number) => page(Array.from({ length: 10 }, (_, index) => [
      run(String(from + index), from + index > 9 ? 40 : 42.5, 57 + index * 40, { size: 5 }), run(`See the ${tale[index % 4]!.split(' ')[2]} of the old house and the`, 52, 60 + index * 40, { size: 9, runWidth: 300 }), run('books that were kept there.', 52, 73 + index * 40, { size: 9 }),
    ]).flat(), { pageIndex });
    const all = kept([page([...long(60), ...long(130)]), notes(1, 1), notes(11, 2), notes(21, 3)]);
    for (const value of [1, 12, 30]) expect(all).toMatch(new RegExp(`(?:^| )${value} See`));
  });

  test('stay when small numbers in the text call for them', () => {
    let count = 0;
    const pages = [0, 1, 2, 3].map((pageIndex) => page([60, 130, 200].flatMap((y) => {
      count += 1;
      return [...long(y), run(String(count), 370, y, { size: 5 })];
    }), { pageIndex }));
    const called = page([...long(60), run('5', 362, 56, { size: 5 })], { pageIndex: 4 });
    expect(expectComplete([...pages, called]).coverage.flatMap(({ excluded }) => excluded)).toEqual([]);
  });

  test('do not follow from the lines that another page counts', () => {
    const own = [...stanza, ...second, ...stanza, ...second];
    const counted = [0, 1].map((pageIndex) => page([...lines(own, 60, 80), ...[5, 10, 15].map((value) => run(String(value), value > 9 ? 40 : 44.5, 80 + (value - 1) * 13, { size: 9 }))], { pageIndex }));
    const years = page([1915, 1930, 1945].flatMap((value, index) => entry(value, 80, 60 + index * 72, 5)), { pageIndex: 2 });
    const document = expectComplete([...counted, years]);
    expect(document.coverage.map(({ excluded }) => excluded.map(({ text }) => text))).toEqual([['5', '10', '15'], ['5', '10', '15'], []]);
  });
});

test('small numbers in the margin that count the paragraphs of a book are left out', () => {
  let count = 0;
  const pages = [0, 1, 2, 3].map((pageIndex) => page([60, 130, 200].flatMap((y) => {
    count += 1;
    return [...long(y), run(String(count), 370, y, { size: 5 })];
  }), { pageIndex }));
  const document = expectComplete(pages);
  expect(document.blocks.every((block) => block.type === 'paragraph' && !/\d/.test(block.text))).toBe(true);
  expect(document.coverage.flatMap(({ excluded }) => excluded).filter(({ isLineNumber, isParagraphNumber }) => isLineNumber && isParagraphNumber)).toHaveLength(12);
});

test('the numbers of footnotes stay, whether or not a mark in the text calls them', () => {
  const pages = (called: boolean) => [0, 1, 2, 3].map((pageIndex) => page([
    ...long(60), ...long(130), ...long(200), ...long(270),
    ...[1, 2, 3].flatMap((note) => {
      const [value, y] = [String(pageIndex * 3 + note), 400 + note * 12];
      return [...(called ? [run(value, 362, 60 + (note - 1) * 70, { size: 5 })] : []), run(value, 40, y - 1, { size: 4.5 }), run(`See the ${tale[note]!.split(' ')[2]} of the ${tale[pageIndex]!.split(' ')[1]} in the old house.`, 50, y, { size: called ? 9 : 7 })];
    }),
  ], { pageIndex }));
  for (const called of [true, false]) {
    const document = expectComplete(pages(called));
    expect(document.coverage.flatMap(({ excluded }) => excluded)).toEqual([]);
    for (let note = 1; note <= 12; note += 1) expect(texts(document).some((text) => text.startsWith(String(note)))).toBe(true);
  }
});

test('in a book of verse the longest lines and the end of a play\'s speech keep their lines', () => {
  const long = ['The wind that shook the harbour lights and drove the sea', 'Against the wall where all the fishing boats were tied'];
  const pages = [0, 1, 2, 3].map((pageIndex) => page([
    ...lines(stanza, 60, 80), ...lines(second, 60, 150), ...lines(stanza, 60, 220), ...lines(long, 60, 290, { runWidth: 250 }),
  ], { pageIndex }));
  const own = expectComplete(pages).blocks.map((block) => 'lines' in block ? linesOf(block).map(({ text }) => text) : []);
  expect(own.filter((block) => block.join() === long.join())).toHaveLength(4);
});

test('the name of a speaker counts although recognition took small capitals for small letters', () => {
  const speech = (name: string, y: number) => [run(name, 150, y, { size: 9 }), run('Too wise by half, and too much wisdom brings', 60, y + 13, { size: 9 }), run('Trouble, I find.', 60, y + 26, { size: 9 })];
  const pages = [0, 1, 2, 3].map((pageIndex) => page([
    ...speech('PILATE.', 60), ...speech('LoNGINUS.', 120), ...speech('PRocULA.', 180), ...speech('LONGINUS.', 240),
  ], { pageIndex }));
  const document = expectComplete(pages);
  expect(document.blocks.every((block) => 'lines' in block)).toBe(true);
  expect(texts(document)[1]).toBe('LoNGINUS.\nToo wise by half, and too much wisdom brings\nTrouble, I find.');
});

test('the steps of an algorithm keep their numbers', () => {
  const steps = ['Draw a new sample', 'and keep it', 'for each of them', 'compute the norm', 'and stop', 'when it is small'];
  const own = steps.flatMap((step, index) => [run(String(index + 1), 44, 100 + index * 13, { size: 6 }), run(step, 60, 100 + index * 13)]);
  const document = expectComplete([page([...own, ...long(220), ...long(290), ...long(360), ...long(430)])]);
  expect(document.coverage[0]!.excluded).toEqual([]);
});
