import { OPS } from 'pdfjs-dist';
import { expect, test } from 'vitest';
import { findPlainScan } from './plain-scan.ts';
import { readOperators } from './read-operators.ts';

const crop = [0, 0, 600, 800] as const;
type Step = [operator: number, ...args: unknown[]];
const scanOf = (...steps: Step[]) => {
  const operators = { fnArray: steps.map(([operator]) => operator), argsArray: steps.map(([, ...args]) => args) };
  return findPlainScan(operators, readOperators(operators, crop));
};
const picture = (name: string): Step[] => [[OPS.save], [OPS.transform, 600, 0, 0, 800, 0, 0], [OPS.paintImageXObject, name, 1200, 1600], [OPS.restore]];
const glyph = { unicode: 'a', width: 500 };
const words = (mode: number): Step[] => [[OPS.beginText], [OPS.setTextRenderingMode, mode], [OPS.setFont, 'f1', 10], [OPS.showText, [glyph]], [OPS.endText]];

test('a page of nothing but its scan can be drawn from the decoded pictures', () => {
  const matrix = [600, 0, 0, 800, 0, 0];
  expect(scanOf(...picture('img_1'))).toEqual([{ picture: 'img_1', matrix }]);
  // The paper and the ink on it, with the words that recognition left behind them.
  expect(scanOf(...picture('img_1'), [OPS.setGState, [['SMask', false], ['ca', 1]]], ...picture('img_2'), ...words(3))).toEqual([{ picture: 'img_1', matrix }, { picture: 'img_2', matrix }]);
});

test('anything else on the page needs the usual way', () => {
  expect(scanOf()).toBeNull();
  expect(scanOf(...picture('img_1'), ...words(0))).toBeNull();
  expect(scanOf([OPS.setGState, [['ca', 0.5]]], ...picture('img_1'))).toBeNull();
  expect(scanOf([OPS.setGState, [['BM', 'multiply']]], ...picture('img_1'))).toBeNull();
  // White paint that hides a part of the scan.
  expect(scanOf(...picture('img_1'), [OPS.setFillRGBColor, '#ffffff'], [OPS.constructPath, OPS.fill, [null], [0, 0, 100, 100]])).toBeNull();
  expect(scanOf(...picture('img_1'), [OPS.paintImageMaskXObject, { data: 'mask_1' }])).toBeNull();
});
