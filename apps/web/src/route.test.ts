import { expect, it } from 'vitest';
import { bookHash, bookOf, viewOf } from './route';

it('reads the view and the book from an address, and writes it back', () => {
  expect([viewOf(''), viewOf('#dictionary'), viewOf('#reader/abc')]).toEqual(['', 'dictionary', 'reader']);
  expect([bookOf(''), bookOf('#reader'), bookOf('#reader/'), bookOf('#dictionary/abc'), bookOf('#reader/abc')])
    .toEqual([null, null, null, null, 'abc']);
  expect(bookOf(bookHash('abc'))).toBe('abc');
  expect(bookHash(null)).toBe('#reader');
});
