import { OPS } from 'pdfjs-dist';
import { expect, it } from 'vitest';
import { depthLimit, maxDrawingDepth } from './draw-limit';

const draw = (fnArray: number[]) => {
  const filter = depthLimit();
  return fnArray.every((_, index) => filter(index, { fnArray }));
};
const many = (count: number, ...steps: number[]) => Array.from({ length: count }, () => steps).flat();

it('lets a long page through whose states are closed again', () => {
  expect(draw(many(50_000, OPS.save, OPS.fill, OPS.restore))).toBe(true);
  expect(draw(many(maxDrawingDepth, OPS.save))).toBe(true);
  // More closed than opened gives no room for a deeper page later.
  expect(() => draw([...many(5000, OPS.restore), ...many(maxDrawingDepth + 1, OPS.save)])).toThrow();
});

it('stops at states, groups and forms that are nested without end', () => {
  expect(() => draw(many(maxDrawingDepth + 1, OPS.save))).toThrow();
  expect(() => draw(many(maxDrawingDepth, OPS.save, OPS.beginGroup))).toThrow();
  expect(() => draw(many(maxDrawingDepth, OPS.paintFormXObjectBegin, OPS.save, OPS.restore, OPS.save))).toThrow();
});
