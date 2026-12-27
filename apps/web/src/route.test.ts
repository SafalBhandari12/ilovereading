import { expect, it } from 'vitest';
import { bookHash, bookOf, detailsHash, detailsOf, viewOf } from './route';

it('reads the view and the book from an address, and writes it back', () => {
  expect([viewOf(''), viewOf('#dictionary'), viewOf('#reader/abc')]).toEqual(['', 'dictionary', 'reader']);
  expect([bookOf(''), bookOf('#reader'), bookOf('#reader/'), bookOf('#dictionary/abc'), bookOf('#reader/abc')])
    .toEqual([null, null, null, null, 'abc']);
  expect(bookOf(bookHash('abc'))).toBe('abc');
  expect(bookHash(null)).toBe('#reader');
});

it('keeps the details of a book apart from the book itself', () => {
  expect([detailsOf(''), detailsOf('#library'), detailsOf('#library/'), detailsOf('#reader/abc'), detailsOf(detailsHash('abc'))])
    .toEqual([null, null, null, null, 'abc']);
  expect(viewOf(detailsHash('abc'))).toBe('library');
});
