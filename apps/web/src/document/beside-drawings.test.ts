import { expect, test } from 'vitest';
import type { TextBlock } from './model.ts';
import { reconstruct } from './reconstruct.ts';
import { box, expectComplete, height, page, texts, width, words } from './test-pages.ts';

const scan = { kind: 'image', bbox: [0, 0, 1, 1] } as const;
const passage = ['The silver shoes are yours and', 'you have them to wear. And', 'she reached down and picked up', 'the shoes and after shaking the', 'dust out of them handed them'];
const above = ['It was late in the evening when they met, and the', 'road was empty all the way down to the old bridge.'];
const runs = (own: readonly string[], y: number, confidence = 93) => own.flatMap((line, index) => words(line, 40, y + index * 13, { confidence }));
/** A drawing on the right, whose rectangle holds the last word of the longer lines. */
const drawing = box(170, 190, 380, 330);

test('lines that reach into the corner of a drawing stay text, and the drawing is shown whole', () => {
  const document = expectComplete([page([...runs(above, 60), ...runs(passage, 200)], { graphics: [scan], unreadInk: [drawing] })]);
  expect(texts(document).filter((text) => !text.startsWith('['))).toEqual([above.join(' '), passage.join(' ')]);
  const figure = document.blocks.find(({ type }) => type === 'region')!;
  expect(figure.sources[0]!.bbox[0] * width).toBeLessThanOrEqual(170);
  expect(figure.sources[0]!.bbox[3] * height).toBeGreaterThanOrEqual(330);
  expect(document.coverage[0]!.warnings).toEqual([]);
});

test('when recognition is not sure of the words in the drawing, the passage is shown as a picture', () => {
  const own = [...runs(above, 60), ...runs(passage, 200)].map((run) => run.bbox[0] * width > 165 && run.bbox[1] * height > 180 ? { ...run, confidence: 61 } : run);
  const { blocks, coverage } = expectComplete([page(own, { graphics: [scan], unreadInk: [drawing] })]);
  expect(blocks.some((block) => block.type === 'region' && block.extractedText.includes('silver shoes'))).toBe(true);
  expect(coverage[0]!.warnings).toEqual(['prose-in-picture']);
});

test('badly read words in a line of text keep their place as a small picture', () => {
  const line = above.flatMap((text, index) => words(text, 40, 60 + index * 13, { confidence: 93 }));
  const at = line.findIndex(({ text }) => text === 'evening');
  const [left, top, right, bottom] = line[at]!.bbox;
  const own = line.map((run, index) => index === at ? { ...run, text: 'evcnlng', confidence: 31 } : run);
  const document = expectComplete([page(own, { graphics: [scan], unreadInk: [[left, top, right, bottom]] })]);
  const [first] = document.blocks;
  expect(texts(document)).toEqual([above.join(' ').replace('evening ', '')]);
  expect(first).toMatchObject({ inlineRegions: [{ kind: 'icon', at: 'It was late in the '.length }] });
  expect((first as TextBlock).inlineRegions![0]!.extractedText).toBeUndefined();
});

test('the empty back of a plate is no page that could not be read', () => {
  const blank = page([], { pageIndex: 1, graphics: [scan], unreadInk: [], warnings: ['ocr-required', 'low-confidence-ocr'] });
  const document = reconstruct([page(runs(above, 60)), blank, page(runs(passage, 60), { pageIndex: 2 })]);
  expect(document.coverage.map(({ warnings }) => warnings)).toEqual([[], [], []]);
  expect(document.blocks[1]).toMatchObject({ type: 'region', kind: 'page' });
  // Ink that nobody read is another matter.
  expect(reconstruct([{ ...blank, unreadInk: [box(100, 100, 300, 400)] }]).coverage[0]!.warnings).toContain('ocr-required');
});
