import { expect, test } from 'vitest';
import { hasManyDoubtfulWords, hasMisreading } from './misreadings.ts';
import { reconstruct } from './reconstruct.ts';
import { box, page, prose, words } from './test-pages.ts';

const read = (text: string, confidence?: number, at?: string) => text.split(' ').map((word) =>
  ({ text: word, origin: 'ocr' as const, fontSize: 0.02, bbox: box(0, 0, 10, 10), confidence: word === at ? confidence! : 94 }));
const once = () => false;

test('a plain word that recognition doubts was likely misread', () => {
  expect(hasMisreading(read('the grey ferrv left early', 27, 'ferrv'), once)).toBe(true);
  expect(hasMisreading(read('the grey ferry left early', 60, 'ferry'), once)).toBe(false);
});

test('several words of one page that recognition half doubts were not all read well', () => {
  const doubted = (...words: string[]) => read('the grey ferrv left early with lis crew and a veedy sail').map((own) => words.includes(own.text) ? { ...own, confidence: 60 } : own);
  expect(hasManyDoubtfulWords(doubted('ferrv', 'lis', 'veedy'))).toBe(true);
  expect(hasManyDoubtfulWords(doubted('ferrv', 'lis'))).toBe(false);
});

test('names, capitals, apostrophes and broken words are doubted without a reason', () => {
  for (const word of ["season's", 'HARBOUR', 'Anselm', 'har-', '“']) expect(hasMisreading(read(`the old ${word} left early`, 5, word), once)).toBe(false);
});

test('a figure in place of a letter is found inside a sentence', () => {
  expect(hasMisreading(read('that was 2 memorable day', 84, '2'), once)).toBe(true);
  expect(hasMisreading(read('that was 2 days later', 95, '2'), once)).toBe(false);
  expect(hasMisreading(read('the noise L8 always heard'), once)).toBe(true);
  expect(hasMisreading(read('the noise L8 always heard'), (word) => word === 'L8')).toBe(false);
  expect(hasMisreading(read('as Table A1 shows below'), (word) => word === 'Table')).toBe(false);
});

test('the page of such a word tells the reader to expect mistakes', () => {
  const scan = (line: string) => page([...words(prose[0]!, 40, 100), ...words(line, 40, 114), ...words(prose[2]!, 40, 128)], { graphics: [{ kind: 'image', bbox: [0, 0, 1, 1] }] });
  expect(reconstruct([scan('water, and nobody L8 able to say how many')]).coverage[0]!.warnings).toEqual(['low-confidence-ocr']);
  expect(reconstruct([scan('water, and nobody was able to say how many')]).coverage[0]!.warnings).toEqual([]);
});
