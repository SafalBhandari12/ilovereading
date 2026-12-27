import { describe, expect, it } from 'vitest';
import type { NormBox, SourcePage, TextRun } from '../document/model';
import { resolveLocator } from '../reflow/locator';
import { sampleDocument } from '../reflow/test-support';
import { safeAddress } from './links';
import { locatorOf, placeInBook } from './page-locator';
import { boxesOf, fitToWords, joinLines } from './page-text';
import type { PageText } from './page-text';
import { placeRuns } from './stored-text';

/** A page of one column whose characters are all equally wide. */
function pageOf(lines: readonly string[], pageIndex = 0): PageText {
  let text = '';
  const pieces = lines.map((line, row) => {
    const start = text.length;
    text += `${line}\n`;
    const boxBetween = (from: number, to: number): NormBox => [0.1 + from * 0.01, 0.1 + row * 0.02, 0.1 + to * 0.01, 0.115 + row * 0.02];
    return { node: null as unknown as Text, text: line, start, direction: 0 as const, boxBetween };
  });
  return { pageIndex, origin: 'file', width: 600, height: 800, text, pieces, makeExact: async () => undefined, refit: () => undefined };
}

const select = (page: PageText, words: string) => {
  const from = page.text.indexOf(words);
  if (from === -1) throw new Error('Not on the page');
  return { page, from, to: from + words.length };
};

const page = pageOf(['The rain came early that year. Mira clo-', 'sed the shutters and waited. The rain', 'came early.']);

describe('words from a page', () => {
  it('joins lines and keeps the hyphen of a cut word', () => {
    expect(joinLines('clo-\nsed the\n shutters')).toBe('clo-sed the shutters');
    expect(joinLines('1914 -\n1918')).toBe('1914 - 1918');
  });

  it('gives one box for each line', () => {
    expect(boxesOf(select(page, 'Mira clo-\nsed the'))).toEqual([
      [0.1 + 31 * 0.01, 0.1, 0.1 + 40 * 0.01, 0.115], [0.1, 0.1 + 0.02, 0.1 + 7 * 0.01, 0.115 + 0.02],
    ]);
  });

  it('moves a box from the book to the words it means', () => {
    const [first, second] = boxesOf(select(page, 'Mira clo-\nsed the')) as [NormBox, NormBox];
    const off = ([a, b, c, d]: NormBox, start: number, end: number): NormBox => [a + start, b, c + end, d];
    // The book has no hyphen in the word that the line cut.
    expect(fitToWords(page, off(first, 0.008, -0.013), 'Mira closed the')).toEqual(first);
    expect(fitToWords(page, off(second, 0, 0.012), 'Mira closed the')).toEqual(second);
    // A part of a word is only kept where the quote begins or ends.
    const [part] = boxesOf(select(page, 'ain came ear')) as [NormBox];
    expect(fitToWords(page, off(part, 0.004, 0.004), 'ain came ear')).toEqual(part);
    // Other words, and words that are too far away, change nothing.
    expect(fitToWords(page, first, 'Quiet boats')).toEqual(first);
    const far: NormBox = [0.7, 0.1, 0.8, 0.115];
    expect(fitToWords(page, far, 'The rain')).toEqual(far);
  });

  it('records the words with what stands around them', () => {
    expect(locatorOf([select(page, 'Mira clo-\nsed ')])?.quote).toEqual({
      exact: 'Mira clo-sed', prefix: 'The rain came early that year. ', suffix: ' the shutters and waited. The ra',
    });
    expect(locatorOf([select(page, ' ')])).toBeNull();
  });
});

describe('the same words in the book', () => {
  const book = sampleDocument([
    { id: 'one', text: 'The rain came early that year. Mira closed the shutters and waited. The rain came early.' },
  ]);
  // The sample book has no real boxes. Only the words can decide here.
  const place = (words: string) => {
    const locator = locatorOf([select(page, words)])!;
    return placeInBook(book, { ...locator, source: [] });
  };

  it.each([
    ['Mira clo-\nsed the', 'Mira closed the'],
    ['clo-', 'clo'],
    ['clo', 'clo'],
    ['sed the shutters', 'sed the shutters'],
  ])('finds %j', (words, exact) => {
    const placed = place(words);
    expect(placed.quote.exact).toBe(exact);
    expect(placed.revisionId).toBe(book.revisionId);
    expect(resolveLocator(book, placed).status).toBe('verified');
  });

  it('leaves words alone that the book does not have', () => {
    const other = pageOf(['Nobody said anything.']);
    const locator = locatorOf([select(other, 'said')])!;
    expect(placeInBook(book, locator)).toBe(locator);
  });
});

describe('recognized words', () => {
  const word = (text: string, bbox: NormBox): TextRun => ({ text, bbox, origin: 'ocr', fontSize: 0.02 });
  const scan = (runs: TextRun[], rotation?: 90 | 180 | 270): SourcePage => ({
    pageIndex: 0, width: 600, height: 800, runs, graphics: [], warnings: [], ...(rotation ? { rotation } : {}),
  });

  it('stand in lines', () => {
    const placed = placeRuns(scan([
      word('One', [0.1, 0.1, 0.2, 0.12]), word('two', [0.22, 0.1, 0.3, 0.12]), word('three', [0.1, 0.14, 0.25, 0.16]),
    ]));
    expect(placed.map(({ direction, endsLine }) => [direction, endsLine])).toEqual([[0, false], [0, true], [0, true]]);
    expect(placed[0]).toMatchObject({ left: 60, top: 80 });
  });

  it('show by their order which way a sideways scan is read', () => {
    const down = placeRuns(scan([word('One', [0.5, 0.1, 0.53, 0.2]), word('two', [0.5, 0.22, 0.53, 0.3])]));
    expect(down.map(({ direction }) => direction)).toEqual([90, 90]);
    expect(down[0]!.left).toBeCloseTo(318);
    expect(down[0]!.length).toBeCloseTo(80);
    const up = placeRuns(scan([word('One', [0.5, 0.8, 0.53, 0.9]), word('two', [0.5, 0.7, 0.53, 0.78])]));
    expect(up.map(({ direction }) => direction)).toEqual([270, 270]);
    expect(placeRuns(scan([word('Alone', [0.5, 0.8, 0.53, 0.9])], 90))[0]!.direction).toBe(270);
  });
});

describe('addresses in a file', () => {
  it('offers websites and mail only', () => {
    expect(safeAddress('https://example.org/a?b=c')).toBe('https://example.org/a?b=c');
    expect(safeAddress('mailto:a@example.org')).toBe('mailto:a@example.org');
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'blob:https://example.org/1', 'page two', undefined]) {
      expect(safeAddress(bad)).toBeNull();
    }
  });
});
