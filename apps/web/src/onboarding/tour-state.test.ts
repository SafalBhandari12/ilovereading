import { expect, test } from 'vitest';
import { repaired } from './tour-state';

test('offers the tour when nothing useful was saved', () => {
  for (const saved of [undefined, null, 'done', {}, { status: 'other', step: -1 }]) expect(repaired(saved)).toEqual({ status: 'new', step: 0 });
});

test('goes on where the tour was left', () => {
  expect(repaired({ version: 1, status: 'left', step: 4 })).toEqual({ status: 'left', step: 4 });
  expect(repaired({ version: 1, status: 'done', step: 1.5 })).toEqual({ status: 'done', step: 0 });
});
